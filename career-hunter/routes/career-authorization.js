"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CAREER_RESOURCE = void 0;
exports.registerCareerAuthorization = registerCareerAuthorization;
const logger_1 = require("@/shared/logger");
const logger = (0, logger_1.createChildLogger)({ module: 'career-authorization' });
/** The one resource `authorization.yaml` declares. */
exports.CAREER_RESOURCE = 'career';
/**
 * @description Register the catalog's resource adapter. The kernel accepts adapters only while the
 * package is activating, so every route factory that may be the first (or only) one mounted calls
 * this; re-registration within one activation replaces the same adapter. A package context without
 * the kernel's authorization port (an isolated route test) has nothing to register.
 * @param ctx - Package context from the route mounter.
 * @returns Nothing; a refusal from the kernel propagates so a strict activation fails loudly.
 */
function registerCareerAuthorization(ctx) {
    if (!ctx.authorization)
        return;
    ctx.authorization.registerResource(exports.CAREER_RESOURCE, { authorize: async ({ actor }) => actor.isActive === true });
    logger.info({ resource: exports.CAREER_RESOURCE }, 'career authorization resource registered');
}
//# sourceMappingURL=career-authorization.js.map