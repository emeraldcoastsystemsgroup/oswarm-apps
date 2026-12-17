"use strict";
/**
 * Study package routes: the import another application sends (action study-package-import), the class
 * page's study plan, Code drills, package quizzes, downloads and the progress read-back.
 *
 * -----------------------------------------------------------------------------
 *
 * @module education-study-package-routes
 */
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.createLittleMonstersStudyPackageRoutes = createLittleMonstersStudyPackageRoutes;
exports.createEducationStudyPackageRoutes = createEducationStudyPackageRoutes;
const fs_1 = __importDefault(require("fs"));
const express_1 = require("express");
const logger_1 = require("@/shared/logger");
const tool_routes_1 = require("@/app/routes/tool-routes");
const education_access_1 = require("./education-access");
const education_authorization_1 = require("./education-authorization");
const education_notes_pdf_1 = require("./education-notes-pdf");
const education_study_package_validate_1 = require("./education-study-package-validate");
const education_study_package_store_1 = require("./education-study-package-store");
const education_study_package_records_1 = require("./education-study-package-records");
const education_study_package_progress_1 = require("./education-study-package-progress");
const logger = (0, logger_1.createChildLogger)({ module: 'education-study-package-routes' });
const ARTIFACT_REF = /^art_[A-Za-z0-9_-]{8,200}$/;
function sendError(res, err, fallback) {
    if (err instanceof education_study_package_validate_1.StudyPackageInvalid) {
        res.status(400).json({ error: 'invalid_study_package', message: err.message, problems: err.problems });
        return;
    }
    if (err instanceof education_access_1.EducationAccessError) {
        res.status(err.status).json({ error: err.message });
        return;
    }
    logger.error({ err }, fallback);
    // As the class routes do: the caller's own request failed, so it is told why.
    res.status(500).json({ error: fallback, detail: err instanceof Error ? err.message.slice(0, 300) : undefined });
}
function callerSub(req) {
    const user = req.oidc?.user;
    const sub = user?.sub || user?.oid;
    if (!sub)
        throw new education_access_1.EducationAccessError('Not authenticated', 401);
    return String(sub);
}
function parseJson(buffer) {
    if (buffer.length > education_study_package_validate_1.MAX_PACKAGE_BYTES)
        throw new education_study_package_validate_1.StudyPackageInvalid([{ path: '(package)', message: 'is larger than 6 MiB' }]);
    try {
        return JSON.parse(buffer.toString('utf8'));
    }
    catch {
        throw new education_study_package_validate_1.StudyPackageInvalid([{ path: '(package)', message: 'is not valid JSON' }]);
    }
}
/** The package as sent: a multipart file, an artifact handle, or the JSON body itself. */
async function readPackage(req) {
    const file = req.file;
    if (file?.buffer)
        return { value: parseJson(file.buffer), bytes: file.buffer.length };
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const keys = Object.keys(body);
    if (typeof body.ref === 'string' && keys.every(k => k === 'ref' || k === 'kind')) {
        if (!ARTIFACT_REF.test(body.ref))
            throw new education_access_1.EducationAccessError('ref must be an artifact handle', 400);
        const { redeemArtifactViaRelay } = require('@/shared/artifact-exchange');
        const redeemed = await redeemArtifactViaRelay({ port: req.socket?.localPort, callerSub: callerSub(req), ref: body.ref, maxBytes: education_study_package_validate_1.MAX_PACKAGE_BYTES, request: req });
        if (!redeemed?.ok)
            throw new education_access_1.EducationAccessError(redeemed?.error || 'Artifact unavailable', redeemed?.status || 404);
        const buffer = redeemed.buffer || redeemed.bytes;
        return { value: parseJson(buffer), bytes: buffer.length };
    }
    return { value: body, bytes: Buffer.byteLength(JSON.stringify(body)) };
}
async function importPackage(ctx, req, res) {
    const started = Date.now();
    try {
        const actor = await (0, education_access_1.resolveAuthedStudent)(req, ctx.pool);
        const sent = await readPackage(req);
        const pkg = (0, education_study_package_validate_1.validateStudyPackage)(sent.value, sent.bytes);
        const result = await (0, education_study_package_store_1.importStudyPackage)(ctx, actor, pkg);
        if (result.created) {
            (0, tool_routes_1.registerDynamicToolUI)(`lm-class-${result.classId.substring(0, 8)}`, pkg.class.title, 'codicon codicon-book', result.classUrl, `class-tutor-${result.classId.substring(0, 8)}`);
        }
        logger.info({ classId: result.classId, created: result.created, topics: result.topics, ms: Date.now() - started }, 'Study package imported');
        res.status(result.created ? 201 : 200).json({ ok: true, ...result, title: pkg.class.title,
            message: `${result.created ? 'Study class ready' : 'Study class updated'}: ${pkg.class.title}` });
    }
    catch (err) {
        sendError(res, err, 'Study package import failed');
    }
}
async function progress(ctx, req, res) {
    try {
        const ref = String(req.query.ref || '').trim();
        if (!ref || ref.length > 200)
            throw new education_access_1.EducationAccessError('ref is required', 400);
        const actor = await (0, education_access_1.resolveAuthedStudent)(req, ctx.pool, { readOnly: true });
        const found = await (0, education_study_package_progress_1.packageProgress)(ctx.pool, actor, ref);
        if (!found) {
            res.status(404).json({ error: 'not_found', ref });
            return;
        }
        res.json(found);
    }
    catch (err) {
        sendError(res, err, 'Study progress could not be read');
    }
}
async function streamDownload(ctx, req, res) {
    try {
        const actor = await (0, education_access_1.resolveAuthedStudent)(req, ctx.pool, { readOnly: true });
        const row = await (0, education_study_package_progress_1.ownedDownload)(ctx.pool, actor, req.params.downloadId);
        const root = (0, education_study_package_records_1.lastingRoot)();
        const file = row && root ? (0, education_study_package_records_1.containedPath)(root, row.relpath) : null;
        if (!row || !file || !fs_1.default.existsSync(file)) {
            res.status(404).json({ error: 'Download not found' });
            return;
        }
        res.setHeader('Content-Type', row.media_type || 'application/octet-stream');
        res.setHeader('Cache-Control', 'private, no-store');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        const reply = res;
        if (typeof reply.lastingFile === 'function') {
            reply.lastingFile(row.relpath, { filename: row.name, inline: false });
            return;
        }
        res.attachment(row.name);
        fs_1.default.createReadStream(file).pipe(res);
    }
    catch (err) {
        sendError(res, err, 'Download failed');
    }
}
async function notesPdf(ctx, req, res) {
    try {
        const actor = await (0, education_access_1.resolveAuthedStudent)(req, ctx.pool, { readOnly: true });
        const notes = await (0, education_study_package_progress_1.notesForPdf)(ctx.pool, actor, req.query.classId);
        if (!notes) {
            res.status(404).json({ error: 'This class has no study notes' });
            return;
        }
        if (!notes.markdown.trim()) {
            res.status(409).json({ error: 'The topics of this class have no notes yet' });
            return;
        }
        const name = `${notes.title.replace(/[^\w.\- ]/g, '_').slice(0, 80) || 'study-notes'} - notes.pdf`;
        res.attachment(name);
        res.type('application/pdf');
        res.send((0, education_notes_pdf_1.renderNotesPdf)(notes.title, notes.markdown));
    }
    catch (err) {
        sendError(res, err, 'Notes PDF failed');
    }
}
/** Wrap a handler that answers JSON from the signed-in caller. */
function json(ctx, work, status = 200, readOnly = false) {
    return async (req, res) => {
        try {
            const actor = await (0, education_access_1.resolveAuthedStudent)(req, ctx.pool, { readOnly });
            const body = await work(actor, req);
            if (body === null) {
                res.status(404).json({ error: 'not_found' });
                return;
            }
            res.status(status).json(body);
        }
        catch (err) {
            sendError(res, err, 'Study request failed');
        }
    };
}
/** The import's body readers: a multipart file in the field package, up to 6 MiB. */
function packageUpload() {
    const multer = require('multer');
    return multer({ storage: multer.memoryStorage(), limits: { fileSize: education_study_package_validate_1.MAX_PACKAGE_BYTES, files: 1 } }).single('package');
}
/**
 * @description The import under the application's own path, /api/little-monsters/study-packages/import, which the
 * study-package-import artifact action names: the kernel lists a post action only under /api/<application>/.
 * @param ctx Package context.
 * @returns The router for the /api/little-monsters/study-packages mount.
 */
function createLittleMonstersStudyPackageRoutes(ctx) {
    (0, education_authorization_1.registerEducationAuthorization)(ctx);
    const router = (0, express_1.Router)();
    router.post('/import', packageUpload(), (req, res) => importPackage(ctx, req, res));
    return router;
}
/** Register the study-package routes on the /api/education mount. */
function createEducationStudyPackageRoutes(ctx) {
    const router = (0, express_1.Router)();
    router.post('/study-packages/import', packageUpload(), (req, res) => importPackage(ctx, req, res));
    router.get('/study-packages/progress', (req, res) => progress(ctx, req, res));
    router.get('/study-packages/class', json(ctx, (actor, req) => (0, education_study_package_progress_1.classStudyView)(ctx.pool, actor, req.query.classId), 200, true));
    router.post('/study-packages/topics/:topicId/quiz', json(ctx, (actor, req) => (0, education_study_package_progress_1.startTopicQuiz)(ctx.pool, actor, req.params.topicId), 201));
    router.post('/study-packages/topics/:topicId/studied', json(ctx, (actor, req) => (0, education_study_package_progress_1.recordTopicStudied)(ctx, actor, req.params.topicId)));
    router.get('/study-packages/drills', json(ctx, (actor, req) => (0, education_study_package_progress_1.listDrills)(ctx.pool, actor, req.query.classId), 200, true));
    router.get('/study-packages/drills/:drillId', json(ctx, (actor, req) => (0, education_study_package_progress_1.getDrill)(ctx.pool, actor, req.params.drillId), 200, true));
    router.post('/study-packages/drills/:drillId/done', json(ctx, (actor, req) => (0, education_study_package_progress_1.recordDrillDone)(ctx, actor, req.params.drillId, req.body?.result)));
    router.get('/study-packages/downloads/:downloadId', (req, res) => streamDownload(ctx, req, res));
    router.get('/study-packages/notes-pdf', (req, res) => notesPdf(ctx, req, res));
    return router;
}
