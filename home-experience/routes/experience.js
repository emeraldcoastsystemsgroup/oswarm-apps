"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.createExperienceRoutes = createExperienceRoutes;
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
const express_1 = require("express");
/** Fail-closed own-scope read check for the Home experience application resource. */
async function authorizeHome(params) {
    const actor = params?.actor;
    const grant = params?.grant;
    const fields = params?.fields;
    return Boolean(actor && actor.isActive === true
        && typeof actor.sub === 'string' && actor.sub.trim()
        && typeof actor.issuer === 'string' && actor.issuer.trim()
        && grant && grant.scope === 'own'
        && Array.isArray(fields) && fields.length === 0);
}
/** @description Mount only the declared Home entry, readiness root, and assets; grants and business records are outside this package.
 * @param ctx Trusted package context, including its activation-only authorization port.
 * @returns The package router. */
function createExperienceRoutes(ctx) {
    if (!ctx || !ctx.authorization || !ctx.appPackageDir)
        throw new Error('Home requires experience hosting and application authorization');
    ctx.authorization.registerResource('application', { authorize: authorizeHome });
    const root = node_fs_1.default.realpathSync(node_path_1.default.join(ctx.appPackageDir, 'ui'));
    const router = (0, express_1.Router)();
    const send = (filename) => (_req, res) => {
        res.set('Cache-Control', 'private, no-store');
        res.set('X-Content-Type-Options', 'nosniff');
        try {
            const file = node_fs_1.default.realpathSync(node_path_1.default.join(root, filename));
            if (!file.startsWith(root + node_path_1.default.sep) || !node_fs_1.default.statSync(file).isFile())
                throw new Error('Asset unavailable');
            res.sendFile(file, error => { if (error && !res.headersSent)
                res.status(503).json({ error: 'experience_asset_unavailable' }); });
        }
        catch {
            res.status(503).json({ error: 'experience_asset_unavailable' });
        }
    };
    router.get('/', (_req, res) => {
        res.set('Cache-Control', 'private, no-store');
        res.set('X-Content-Type-Options', 'nosniff');
        res.status(200).json({ ok: true, experience: 'home-experience', entry: '/api/home-experience/app' });
    });
    router.get('/app', send('index.html'));
    router.get('/assets/config.js', send('config.js'));
    router.get('/assets/home-attention.js', send('home-attention.js'));
    router.get('/assets/homebase.css', send('homebase.css'));
    return router;
}
//# sourceMappingURL=experience.js.map
