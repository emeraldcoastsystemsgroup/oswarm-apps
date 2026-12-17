"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SCENE_RESOURCE = void 0;
exports.registerSceneStudioAuthorization = registerSceneStudioAuthorization;
const logger_1 = require("@/shared/logger");
const logger = (0, logger_1.createChildLogger)({ module: 'scene-studio-authorization' });
/** @description The one resource authorization.yaml declares. */
exports.SCENE_RESOURCE = 'scene';
/**
 * @description Register the catalog's resource adapter. The kernel accepts adapters only while the
 * package activates and one registration covers the whole application, so only the route entry
 * factory (scene-studio-routes.ts) calls this. A context without the kernel's authorization port
 * (an isolated route test) has nothing to register.
 * @param ctx - Package context from the route mounter.
 * @returns Nothing; a refusal from the kernel propagates so a protected activation fails loudly.
 */
function registerSceneStudioAuthorization(ctx) {
    if (!ctx.authorization)
        return;
    ctx.authorization.registerResource(exports.SCENE_RESOURCE, { authorize: async ({ actor }) => actor.isActive === true });
    logger.info({ resource: exports.SCENE_RESOURCE }, 'Registered the Scene Studio authorization resource');
}
//# sourceMappingURL=scene-authorization.js.map