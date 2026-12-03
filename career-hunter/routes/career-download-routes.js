"use strict";
/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.34 (the lead, 2026-12-02, CATALOG-CAREER-MASTER-DATA-DOWNLOAD-001 and CATALOG-CAREER-PROFESSIONAL-DOWNLOAD-002: inside the cockpit Download my data and the Professional résumé said "Saved" and saved nothing): files the browser saves as protected same-origin attachments, the way AI Office 2.20.22 and Publishing 0.5.17 deliver theirs inside the cockpit's frame. GET /master-record/download answers the caller's whole data as its Markdown file; POST /downloads keeps a résumé file the page fetched and verified for ten minutes in the caller's own folder and answers its link; GET /downloads/:token answers that file. Each reads and writes only the caller's own folder.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.34 (CATALOG-CAREER-WORKER-CONFIG-DOWNLOAD-005): the Career browser worker's private configuration (lib/career-worker-setup.js). GET /worker-setup names the registration Career made for the caller last, without its credential, so the page removes it before making a new one; POST /worker-setup keeps a new registration's configuration; GET /worker-setup/config answers it as an attachment, to the caller only, for three minutes, never cached; POST /worker-setup/handed drops the credential once the page handed the browser the file; POST /worker-setup/forget forgets a registration the page removed because its file could not be delivered. No route logs or returns the credential but the download itself.
 */
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerCareerDownloadRoutes = registerCareerDownloadRoutes;
/**
 * Browser downloads as protected attachments.
 * @module career-download-routes
 */
const fs_1 = __importDefault(require("fs"));
const logger_1 = require("@/shared/logger");
const career_user_store_1 = require("./career-user-store");
const masterRecord = require('../lib/career-master-record');
const files = require('../lib/career-download-files');
const worker = require('../lib/career-worker-setup');
const logger = (0, logger_1.createChildLogger)({ module: 'career-download-routes' });
/** GET /master-record/download: the caller's whole data as the Markdown file Download my data saves. */
function downloadMasterRecord(req, res) {
    const userSub = (0, career_user_store_1.callerSub)(req);
    if (!userSub) {
        res.status(401).json({ error: 'unauthorized' });
        return;
    }
    try {
        const whole = masterRecord.readMasterRecord((0, career_user_store_1.findUserPaths)(userSub));
        if (!whole.present) {
            res.status(404).json({ error: 'Career has no data of yours to download yet.' });
            return;
        }
        files.sendAttachment(res, `career-data-${whole.asOf.slice(0, 10)}.md`, Buffer.from(whole.markdown, 'utf8'));
    }
    catch (err) {
        const status = err.status === 503 ? 503 : 500;
        logger.error({ err, userSub }, 'master record download failed');
        res.status(status).json({ error: status === 503 ? err.message : 'Your data could not be read.' });
    }
}
/** POST /downloads {name, kind, base64, sha256}: keep a verified résumé file for the browser to save, and answer its link. */
function keepDownload(req, res) {
    const userSub = (0, career_user_store_1.callerSub)(req);
    if (!userSub) {
        res.status(401).json({ error: 'unauthorized' });
        return;
    }
    try {
        const kept = files.keep(fs_1.default, (0, career_user_store_1.userPaths)(userSub).userDir, req.body || {}, Date.now());
        res.setHeader('Cache-Control', 'private, no-store');
        res.json({ ok: true, url: `/api/career-hunter/downloads/${kept.token}`, name: kept.name, bytes: kept.bytes, sha256: kept.sha256 });
    }
    catch (err) {
        const status = err.status;
        if (status === 400 || status === 413) {
            res.status(status).json({ error: err.message });
            return;
        }
        logger.error({ err, userSub }, 'browser download could not be kept');
        res.status(500).json({ error: 'The file could not be handed to your browser. Try again.' });
    }
}
/** GET /downloads/:token: a kept résumé file of the caller's, as an attachment. */
function serveDownload(req, res) {
    const userSub = (0, career_user_store_1.callerSub)(req);
    if (!userSub) {
        res.status(401).json({ error: 'unauthorized' });
        return;
    }
    try {
        const kept = files.read(fs_1.default, (0, career_user_store_1.userPaths)(userSub).userDir, String(req.params.token || ''), Date.now());
        if (!kept) {
            res.status(404).json({ error: 'That download has expired. Download the file again.' });
            return;
        }
        files.sendAttachment(res, kept.name, kept.data);
    }
    catch (err) {
        logger.error({ err, userSub }, 'browser download could not be read');
        res.status(500).json({ error: 'The file could not be read. Download it again.' });
    }
}
/** One worker setup route over the caller's own folder; a refusal is words, an unexpected failure is logged without the body. */
function workerRoute(what, handle) {
    return (req, res) => {
        const userSub = (0, career_user_store_1.callerSub)(req);
        if (!userSub) {
            res.status(401).json({ error: 'unauthorized' });
            return;
        }
        res.setHeader('Cache-Control', 'private, no-store');
        try {
            handle((0, career_user_store_1.userPaths)(userSub).userDir, req, res);
        }
        catch (err) {
            const status = err.status;
            if (status === 400) {
                res.status(400).json({ error: err.message });
                return;
            }
            logger.error({ userSub, what, code: err.code }, 'worker setup failed');
            res.status(500).json({ error: 'The worker setup could not be saved. Try again.' });
        }
    };
}
const workerPending = workerRoute('pending', (dir, _req, res) => { res.json({ pending: worker.pending(fs_1.default, dir) }); });
const workerKeep = workerRoute('keep', (dir, req, res) => {
    const origin = typeof req.headers?.origin === 'string' ? req.headers.origin : '';
    const kept = worker.keep(fs_1.default, dir, req.body?.config, origin, Date.now());
    res.json({ ok: true, nodeId: kept.nodeId, url: '/api/career-hunter/worker-setup/config' });
});
const workerConfig = workerRoute('config', (dir, _req, res) => {
    const config = worker.config(fs_1.default, dir, Date.now());
    if (!config) {
        res.status(404).json({ error: 'This configuration is no longer available. Press Create and connect worker again.' });
        return;
    }
    files.sendAttachment(res, 'career-browser-worker.json', Buffer.from(JSON.stringify(config, null, 2) + '\n', 'utf8'));
});
const workerHanded = workerRoute('handed', (dir, _req, res) => { res.json({ ok: worker.handed(fs_1.default, dir, Date.now()) }); });
const workerForget = workerRoute('forget', (dir, req, res) => { worker.forget(fs_1.default, dir, String(req.body?.nodeId || '')); res.json({ ok: true }); });
/**
 * @description Registers the attachment routes on the authenticated Career router.
 * @param router - The Career router mounted at /api/career-hunter.
 * @returns Nothing.
 */
function registerCareerDownloadRoutes(router) {
    router.get('/master-record/download', downloadMasterRecord);
    router.post('/downloads', keepDownload);
    router.get('/downloads/:token', serveDownload);
    router.get('/worker-setup', workerPending);
    router.post('/worker-setup', workerKeep);
    router.get('/worker-setup/config', workerConfig);
    router.post('/worker-setup/handed', workerHanded);
    router.post('/worker-setup/forget', workerForget);
}
//# sourceMappingURL=career-download-routes.js.map