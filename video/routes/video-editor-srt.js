"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerSrtRoutes = registerSrtRoutes;
const node_crypto_1 = require("node:crypto");
const node_fs_1 = require("node:fs");
const node_path_1 = require("node:path");
const node_url_1 = require("node:url");
const video_editor_types_1 = require("./video-editor-types");
const video_authorization_1 = require("./video-authorization");
const video_editor_http_1 = require("./video-editor-http");
const video_editor_validation_1 = require("./video-editor-validation");
/** Import one shipped tools/editor ESM module pinned by its content SHA-256. */
function importPinnedModule(packageDir, relPath) {
    const file = (0, node_path_1.resolve)(packageDir, relPath);
    const url = (0, node_url_1.pathToFileURL)(file);
    url.searchParams.set('revision', (0, node_crypto_1.createHash)('sha256').update((0, node_fs_1.readFileSync)(file)).digest('hex'));
    return import(url.href);
}
/** Stream native SubRip (.srt) attachment with private no-store headers for GET or HEAD. */
function sendSrtAttachment(res, title, srt, filename, headOnly) {
    const bytes = Buffer.byteLength(srt, 'utf8');
    res.setHeader('Content-Type', 'application/x-subrip; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Length', String(bytes));
    if (headOnly) {
        res.status(200).end();
        return;
    }
    res.status(200).send(srt);
}
/** Parse and merge SRT import request body against the loaded owned project document. */
async function buildImportedDocument(req, currentDoc, srtMod, framesMod) {
    const body = req.body;
    if (typeof body.srt !== 'string')
        throw new video_editor_types_1.EditorError(400, 'invalid_video_edit_srt');
    if (Buffer.byteLength(body.srt, 'utf8') > srtMod.SRT_MAX_BYTES)
        throw new video_editor_types_1.EditorError(413, 'video_edit_srt_too_large');
    const mode = body.mode === undefined ? 'replace' : body.mode;
    if (mode !== 'replace' && mode !== 'append')
        throw new video_editor_types_1.EditorError(400, 'invalid_video_edit_srt');
    const totalFrames = framesMod.timelineFrames(currentDoc);
    let parsed;
    let merged;
    try {
        parsed = srtMod.parseSrtToCaptions(body.srt, { totalFrames });
        const existing = Array.isArray(currentDoc.captions)
            ? currentDoc.captions : [];
        merged = srtMod.mergeImportedCaptions(existing, parsed.cues, mode);
    }
    catch {
        throw new video_editor_types_1.EditorError(400, 'invalid_video_edit_srt');
    }
    const document = { ...currentDoc, captions: merged };
    return {
        document, importedCount: parsed.cues.length, totalCues: merged.length,
        skippedAfterEnd: parsed.skippedAfterEnd, clampedCount: parsed.clampedCount,
    };
}
/**
 * @description Mount SRT subtitle export (JSON + native .srt GET/HEAD attachment) and import routes
 * on the existing /api/video editor router behind own-scoped editor permissions.
 * @param router - Editor Express router. @param env - Shared route environment.
 */
function registerSrtRoutes(router, env) {
    const pkgDir = env.ctx.appPackageDir ?? (0, node_path_1.resolve)(__dirname, '..');
    const srtModPromise = importPinnedModule(pkgDir, 'tools/editor/srt-captions.mjs');
    const framesModPromise = importPinnedModule(pkgDir, 'tools/editor/timeline-validation.mjs');
    router.get('/editor/projects/:id/captions', (0, video_editor_http_1.admit)(env, 'read'), (0, video_editor_http_1.handler)(env, 'read', async (req, res, owner) => {
        const project = await env.store.get(owner, (0, video_editor_validation_1.editorId)(req.params.id));
        await (0, video_editor_http_1.confirm)(env, 'read', owner)();
        const srtMod = await srtModPromise;
        const captions = project.document.captions ?? [];
        res.json({
            projectId: project.id, title: project.title, revision: project.revision,
            cueCount: Array.isArray(captions) ? captions.length : 0,
            filename: srtMod.srtFilename(project.title), srt: srtMod.formatCaptionsAsSrt(captions),
        });
    }));
    const serveSrt = (headOnly) => (0, video_editor_http_1.handler)(env, 'read', async (req, res, owner) => {
        const project = await env.store.get(owner, (0, video_editor_validation_1.editorId)(req.params.id));
        await (0, video_editor_http_1.confirm)(env, 'read', owner)();
        const srtMod = await srtModPromise;
        const captions = project.document.captions ?? [];
        sendSrtAttachment(res, project.title, srtMod.formatCaptionsAsSrt(captions), srtMod.srtFilename(project.title), headOnly);
    });
    router.get('/editor/projects/:id/captions.srt', (0, video_editor_http_1.admit)(env, 'read'), serveSrt(false));
    if (typeof router.head === 'function') {
        router.head('/editor/projects/:id/captions.srt', (0, video_editor_http_1.admit)(env, 'read'), serveSrt(true));
    }
    router.post('/editor/projects/:id/captions/import-srt', (0, video_editor_http_1.admit)(env, 'change'), (0, video_editor_http_1.admit)(env, 'read'), video_editor_http_1.bodyParser, (0, video_editor_http_1.handler)(env, 'change', async (req, res, owner) => {
        (0, video_editor_validation_1.exactFields)(req.body, ['id', 'baseRevision', 'srt', 'mode']);
        const id = (0, video_editor_validation_1.editorId)(req.params.id);
        const expected = (0, video_editor_validation_1.baseRevision)(req.body.baseRevision);
        if (req.body.id !== undefined && (0, video_editor_validation_1.editorId)(req.body.id) !== id)
            throw new video_editor_types_1.EditorError(400, 'invalid_video_edit_id');
        await (0, video_authorization_1.requireEditorAccess)(env.ctx, 'read', owner);
        const current = await env.store.get(owner, id);
        if (current.revision !== expected)
            throw new video_editor_types_1.EditorError(409, 'video_edit_revision_conflict');
        const built = await buildImportedDocument(req, current.document, await srtModPromise, await framesModPromise);
        const input = (0, video_editor_validation_1.projectInput)({ title: current.document.name, document: built.document }, await env.validator);
        const project = await env.store.save(owner, id, expected, input, async () => {
            await (0, video_authorization_1.requireEditorAccess)(env.ctx, 'read', owner);
            await (0, video_authorization_1.requireEditorAccess)(env.ctx, 'change', owner);
        });
        res.status(201).json({
            project, importedCount: built.importedCount, totalCues: built.totalCues,
            skippedAfterEnd: built.skippedAfterEnd, clampedCount: built.clampedCount,
        });
    }));
}
