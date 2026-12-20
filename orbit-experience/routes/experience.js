"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.authorizeExperienceAccess = authorizeExperienceAccess;
exports.createExperienceRoutes = createExperienceRoutes;
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
const express_1 = require("express");
/**
 * @description Fail-closed authorization check for the experience `application` resource: admits only an active,
 * identified caller (non-empty string subject and issuer) holding an `own` grant with zero field selections.
 * @param input - Authorization decision context from the host runtime.
 * @returns True only when every invariant holds; false for any nullish or malformed input.
 */
function authorizeExperienceAccess(input) {
    if (!input || typeof input !== 'object')
        return false;
    const actor = input.actor;
    const grant = input.grant;
    if (!actor || typeof actor !== 'object' || !grant || typeof grant !== 'object')
        return false;
    if (actor.isActive !== true)
        return false;
    if (typeof actor.sub !== 'string' || actor.sub.trim().length === 0)
        return false;
    if (typeof actor.issuer !== 'string' || actor.issuer.trim().length === 0)
        return false;
    if (grant.scope !== 'own')
        return false;
    return Array.isArray(input.fields) && input.fields.length === 0;
}
/** @description Mount only the declared Orbit entry and assets; grants and business records are outside this package.
 * @param ctx Trusted package context, including its activation-only authorization port.
 * @returns The package router. */
function createExperienceRoutes(ctx) {
    if (!ctx || !ctx.authorization || typeof ctx.authorization.registerResource !== 'function' || !ctx.appPackageDir) {
        throw new Error('Orbit requires experience hosting and application authorization');
    }
    ctx.authorization.registerResource('application', {
        authorize: async (input) => authorizeExperienceAccess(input),
    });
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
    router.get('/app', send('index.html'));
    router.get('/assets/config.js', send('config.js'));
    router.get('/assets/styles.css', send('styles.css'));
    router.get('/assets/full-swarm.css', send('full-swarm.css'));
    return router;
}
//# sourceMappingURL=experience.js.map