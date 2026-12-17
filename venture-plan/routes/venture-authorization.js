"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.VENTURE_RESOURCE = void 0;
exports.registerVentureAuthorization = registerVentureAuthorization;
const logger_1 = require("@/shared/logger");
const logger = (0, logger_1.createChildLogger)({ module: 'venture-authorization' });
/** The one resource `authorization.yaml` declares. */
exports.VENTURE_RESOURCE = 'venture';
/**
 * @description Register the catalog's resource adapter. The kernel accepts adapters only while the
 * package is activating, and one registration covers the whole application, so the small tick
 * router's factory (venture-rebaseline-routes.ts) calls this: every activation mounts it, and a
 * protected package's activation fails if any of its route factories does. A package context
 * without the kernel's authorization port (an isolated route test) has nothing to register.
 * @param ctx - Package context from the route mounter.
 * @returns Nothing; a refusal from the kernel propagates so a strict activation fails loudly.
 */
function registerVentureAuthorization(ctx) {
    if (!ctx.authorization)
        return;
    ctx.authorization.registerResource(exports.VENTURE_RESOURCE, { authorize: async ({ actor }) => actor.isActive === true });
    logger.info({ resource: exports.VENTURE_RESOURCE }, 'venture authorization resource registered');
}
//# sourceMappingURL=venture-authorization.js.map