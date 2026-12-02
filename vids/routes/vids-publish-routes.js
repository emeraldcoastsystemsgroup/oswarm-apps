"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.exportsKept = exports.NATIVE_EXPORT_DETAIL = void 0;
exports.registerVidsPublishRoutes = registerVidsPublishRoutes;
const multer_1 = __importDefault(require("multer"));
const node_crypto_1 = require("node:crypto");
const node_fs_1 = require("node:fs");
const promises_1 = require("node:fs/promises");
const node_async_hooks_1 = require("node:async_hooks");
const node_os_1 = require("node:os");
const authz_1 = require("@/shared/middleware/authz");
const multipart_identity_1 = require("@/shared/middleware/multipart-identity");
const logger_1 = require("@/shared/logger");
const vids_artifacts_1 = require("./vids-artifacts");
const vids_artifact_files_1 = require("./vids-artifact-files");
Object.defineProperty(exports, "exportsKept", { enumerable: true, get: function () { return vids_artifact_files_1.exportsKept; } });
const logger = (0, logger_1.createChildLogger)({ module: 'vids-publication' });
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const owner = (req) => req.exportOwner;
const job = (req) => String(req.params.jobId);
function refusal(res, error) {
    if (error instanceof vids_artifacts_1.ArtifactRefusal) {
        res.status(error.status).json({ error: error.code });
        return;
    }
    logger.warn({ type: error instanceof Error ? error.name : 'UnknownError' }, 'Vids artifact operation failed');
    if (!res.headersSent)
        res.status(503).json({ error: 'artifact_storage_unavailable' });
    else
        res.destroy();
}
function uploadParser(ownerSub) {
    return (0, multer_1.default)({ storage: multer_1.default.diskStorage({
            destination: (0, vids_artifact_files_1.usesNativeStorage)() ? (0, node_os_1.tmpdir)()
                : (_req, _file, done) => { void (0, vids_artifact_files_1.ensureArtifactRoot)(ownerSub).then((root) => done(null, root), (error) => done(error, '')); },
            filename: (_req, _file, done) => done(null, `${(0, node_crypto_1.randomUUID)()}.upload`),
        }), limits: { fileSize: (0, vids_artifact_files_1.exportByteLimit)(), files: 1, fields: 0, parts: 1 },
        fileFilter: (_req, file, done) => file.mimetype === 'video/mp4' ? done(null, true) : done(new vids_artifacts_1.ArtifactRefusal(415, 'mp4_export_required')),
    }).single('file');
}
async function attachExport(ctx, req, res) {
    const uploaded = req.file?.path;
    if (!uploaded) {
        res.status(400).json({ error: 'one_file_required' });
        return;
    }
    const id = (0, node_crypto_1.randomUUID)();
    const savedPath = (0, vids_artifact_files_1.artifactPath)(id, owner(req));
    let durableFile = false;
    try {
        let checked;
        try {
            checked = await (0, vids_artifact_files_1.inspectVideo)(uploaded);
        }
        catch {
            throw new vids_artifacts_1.ArtifactRefusal(415, 'complete_mp4_video_required');
        }
        if (checked.byteLength > (0, vids_artifact_files_1.exportByteLimit)())
            throw new vids_artifacts_1.ArtifactRefusal(413, 'LIMIT_FILE_SIZE');
        if ((0, vids_artifact_files_1.usesNativeStorage)()) {
            await (0, vids_artifact_files_1.ensureArtifactRoot)(owner(req));
            await (0, promises_1.copyFile)(uploaded, savedPath, node_fs_1.constants.COPYFILE_EXCL);
        }
        else {
            await (0, promises_1.link)(uploaded, savedPath);
        }
        // The immutable file exists before the row commits. An uncertain commit leaves private bytes
        // in place rather than deleting an export that may have committed. No row means no serving.
        durableFile = true;
        const row = await (0, vids_artifacts_1.saveArtifact)(ctx, owner(req), job(req), id, checked.sha256, checked.byteLength);
        res.status(201).json({ artifact: (0, vids_artifacts_1.artifactView)(row) });
    }
    catch (error) {
        if (durableFile && error instanceof vids_artifacts_1.ArtifactRefusal)
            await (0, promises_1.unlink)(savedPath).catch(() => undefined);
        refusal(res, error);
    }
    finally {
        await (0, promises_1.unlink)(uploaded).catch(() => undefined);
    }
}
/** @description Where the export routes live under the Vids router. */
const BASE = '/jobs/:jobId/artifact';
/** @description Why attaching an export is refused in the native sandbox, in words. */
exports.NATIVE_EXPORT_DETAIL = 'Video exports cannot be kept on this installation yet: it has no lasting file store for Vids, so an attached MP4 would be lost when the request ends. Nothing was uploaded or saved.';
/** @description The exact-owner guard every export route runs first. */
function ownerGuard(req, res, next) {
    const sub = (0, authz_1.getCaller)(req).sub ?? (0, authz_1.getTrustedServiceUserSub)(req);
    if (!sub) {
        res.status(401).json({ error: 'user_identity_required' });
        return;
    }
    if (!uuid.test(job(req))) {
        res.status(404).json({ error: 'job_not_found' });
        return;
    }
    req.exportOwner = sub;
    res.set('Cache-Control', 'private, no-store');
    next();
}
/** @description What the page needs to offer (or not offer) an attach control. */
function attachState() {
    return (0, vids_artifact_files_1.exportsKept)() ? { available: true, maxBytes: (0, vids_artifact_files_1.exportByteLimit)() } : { available: false, detail: exports.NATIVE_EXPORT_DETAIL };
}
/**
 * @description Register the owner's export routes on the Vids router at their full paths. A sub-router mounted at
 * a parameterised use() path is never reached on the native kernel, whose bridge router matches use() paths literally.
 * @param router - The Vids router (after its identity middleware).
 * @param ctx - The package context.
 * @returns Nothing; the routes are added to `router`.
 */
function registerVidsPublishRoutes(router, ctx) {
    router.get(BASE, ownerGuard, async (req, res) => {
        try {
            await (0, vids_artifacts_1.requireFinishedJob)(ctx, owner(req), job(req));
            res.json({ artifact: (0, vids_artifacts_1.artifactView)(await (0, vids_artifacts_1.ownedArtifact)(ctx, owner(req), job(req))), attach: attachState() });
        }
        catch (error) {
            refusal(res, error);
        }
    });
    router.get(`${BASE}/video.mp4`, ownerGuard, async (req, res) => {
        try {
            const row = await (0, vids_artifacts_1.ownedArtifact)(ctx, owner(req), job(req));
            if (!row) {
                res.status(404).end();
                return;
            }
            await (0, vids_artifact_files_1.serveVideo)(req, res, row, req.query?.transfer === 'artifact' ? undefined : 'owner-preview');
        }
        catch (error) {
            refusal(res, error);
        }
    });
    router.post(BASE, ownerGuard, async (req, res, next) => {
        try {
            await (0, vids_artifacts_1.requireFinishedJob)(ctx, owner(req), job(req));
            if (!(0, vids_artifact_files_1.exportsKept)()) {
                res.status(503).json({ error: 'export_storage_unavailable', detail: exports.NATIVE_EXPORT_DETAIL });
                return;
            }
            if (await (0, vids_artifacts_1.ownedArtifact)(ctx, owner(req), job(req))) {
                throw new vids_artifacts_1.ArtifactRefusal(409, 'export_already_attached');
            }
            next();
        }
        catch (error) {
            refusal(res, error);
        }
    }, (0, multipart_identity_1.preserveRequestIdentity)((req, res, next) => uploadParser(owner(req))(req, res, node_async_hooks_1.AsyncResource.bind((error) => {
        if (!error) {
            next();
            return;
        }
        if (error instanceof multer_1.default.MulterError) {
            res.status(error.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({ error: error.code, maxBytes: (0, vids_artifact_files_1.exportByteLimit)(),
                ...(error.code === 'LIMIT_FILE_SIZE' ? { detail: `Choose an MP4 up to ${(0, vids_artifact_files_1.exportByteLimit)() / 1048576} MiB.` } : {}),
            });
            return;
        }
        refusal(res, error);
    }))), (req, res) => { void attachExport(ctx, req, res); });
    registerControls(router, ctx);
}
function registerControls(router, ctx) {
    const confirm = (req, res, next) => {
        if (req.body?.confirm !== true) {
            res.status(428).json({ error: 'confirmation_required' });
            return;
        }
        next();
    };
    router.post(`${BASE}/publish`, ownerGuard, confirm, async (req, res) => {
        try {
            if (typeof req.body.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(req.body.sha256))
                throw new vids_artifacts_1.ArtifactRefusal(400, 'reviewed_digest_required');
            await (0, vids_artifacts_1.requireFinishedJob)(ctx, owner(req), job(req));
            const current = await (0, vids_artifacts_1.ownedArtifact)(ctx, owner(req), job(req));
            if (!current)
                throw new vids_artifacts_1.ArtifactRefusal(409, 'finished_export_required');
            const file = await (0, vids_artifact_files_1.inspectVideo)((0, vids_artifact_files_1.artifactPath)(current.artifact_id, owner(req)));
            if (file.sha256 !== current.sha256)
                throw new vids_artifacts_1.ArtifactRefusal(409, 'export_file_changed');
            res.json({ artifact: (0, vids_artifacts_1.artifactView)(await (0, vids_artifacts_1.publishArtifact)(ctx, owner(req), job(req), req.body.sha256)) });
        }
        catch (error) {
            refusal(res, error);
        }
    });
    router.post(`${BASE}/unpublish`, ownerGuard, confirm, async (req, res) => {
        try {
            res.json({ artifact: (0, vids_artifacts_1.artifactView)(await (0, vids_artifacts_1.unpublishArtifact)(ctx, owner(req), job(req))) });
        }
        catch (error) {
            refusal(res, error);
        }
    });
    router.delete(BASE, ownerGuard, confirm, async (req, res) => {
        try {
            const row = await (0, vids_artifacts_1.removeArtifact)(ctx, owner(req), job(req));
            await (0, promises_1.unlink)((0, vids_artifact_files_1.artifactPath)(row.artifact_id, owner(req))).catch(() => undefined);
            res.json({ removed: true });
        }
        catch (error) {
            refusal(res, error);
        }
    });
}
