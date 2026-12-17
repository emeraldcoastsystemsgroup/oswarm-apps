"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SCAN_RESOURCE = void 0;
exports.registerScanToPrintAuthorization = registerScanToPrintAuthorization;
const logger_1 = require("@/shared/logger");
const logger = (0, logger_1.createChildLogger)({ module: 'scan-to-print-authorization' });
/** @description The one resource authorization.yaml declares. */
exports.SCAN_RESOURCE = 'scan';
/**
 * @description Register the catalog's resource adapter. The kernel accepts adapters only while the
 * package activates and one registration covers the whole application, so only the route entry
 * factory (scan-to-print-routes.ts) calls this. A context without the kernel's authorization port
 * (an isolated route test) has nothing to register.
 * @param ctx - Package context from the route mounter.
 * @returns Nothing; a refusal from the kernel propagates so a protected activation fails loudly.
 */
function registerScanToPrintAuthorization(ctx) {
    if (!ctx.authorization)
        return;
    ctx.authorization.registerResource(exports.SCAN_RESOURCE, { authorize: async ({ actor }) => actor.isActive === true });
    logger.info({ resource: exports.SCAN_RESOURCE }, 'Registered the Scan to Print authorization resource');
}
//# sourceMappingURL=scan-authorization.js.map