"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.callerSub = callerSub;
exports.slicerEngineOptions = slicerEngineOptions;
exports.capabilitiesOf = capabilitiesOf;
exports.createScanToPrintServiceRoutes = createScanToPrintServiceRoutes;
exports.createScanToPrintRoutes = createScanToPrintRoutes;
const express_1 = require("express");
const node_path_1 = __importDefault(require("node:path"));
const logger_1 = require("@/shared/logger");
const surface_files_1 = require("./surface-files");
const data_dir_1 = require("./data-dir");
const job_routes_1 = require("./job-routes");
const mesh_edit_routes_1 = require("./mesh-edit-routes");
const share_routes_1 = require("./share-routes");
const exchange_routes_1 = require("./exchange-routes");
const upload_limits_1 = require("./upload-limits");
const print_routes_1 = require("./print-routes");
const service_routes_1 = require("./service-routes");
const scan_authorization_1 = require("./scan-authorization");
const print_tools_1 = require("./print-tools");
const slicer_engine_1 = require("./printing/slicer-engine");
const views_1 = require("./engine/grid/views");
const pipeline_1 = require("./engine/pipeline");
const print_checks_1 = require("./engine/grid/print-checks");
const fiducial_1 = require("./engine/raster/fiducial");
const depth_decode_1 = require("./engine/grid/depth-decode");
const printer_adapters_1 = require("./engine/print/printer-adapters");
const slicer_1 = require("./engine/print/slicer");
const image_ingest_1 = require("./image-ingest");
const logger = (0, logger_1.createChildLogger)({ module: 'scan-to-print-routes' });
/** @description The scripts the surface loads, served from one `/assets` mount. */
const SURFACE_SCRIPTS = ['scan-to-print.js', 'scan-to-print-gl.js', 'scan-to-print-camera.js', 'scan-to-print-tools.js'];
/**
 * @description Resolve the authenticated caller's sub. The mount is `auth: oidc`; a service-rail
 * caller resolved by the mounter arrives as `oshalCallerSub` and is honoured too.
 * @param req - The request.
 * @returns The sub, or null when the request carries no identity.
 */
function callerSub(req) {
    const r = req;
    return r.oidc?.user?.sub || r.oidc?.user?.oid || r.oshalCallerSub || null;
}
/**
 * @description The slicer engine this package's routes dial: the configured address, the build
 * hash of the engine tree shipped beside these routes, and the command that installs it here.
 * @param appPackageDir - The deployed package directory.
 * @param env - Environment (SCAN_TO_PRINT_ENGINE_ADDR).
 * @param connect - Socket factory override.
 * @returns Engine options.
 */
function slicerEngineOptions(appPackageDir, env, connect) {
    const engineDir = node_path_1.default.join(appPackageDir, 'engine');
    // A malformed address must not stop the app from mounting (every other printer kind still works):
    // it is carried as an error every slicer request reports.
    let address = { host: '', port: 0 };
    let addrError;
    try {
        address = (0, slicer_engine_1.parseSlicerAddr)(env[slicer_engine_1.SLICER_ENGINE_ADDR_ENV]);
    }
    catch (error) {
        addrError = error instanceof Error ? error.message : String(error);
        logger.error({ err: error, variable: slicer_engine_1.SLICER_ENGINE_ADDR_ENV }, 'Slicer engine address is invalid; Bambu slicing will report it');
    }
    return { ...address, expectedBuildHash: (0, slicer_engine_1.slicerEngineBuildHash)(engineDir), installHint: (0, slicer_engine_1.slicerInstallHint)(engineDir), ...(addrError ? { addrError } : {}), ...(connect ? { connect } : {}) };
}
/** On the native kernel a package has no network: the slicer engine is reached through the kernel's engine.exchange intent. */
function nativeSlicer(ctx, options) {
    if (ctx.pool.storageModel !== 'kernel-scoped-documents')
        return options;
    const intent = ctx.intent;
    return { ...options, installHint: 'on the kernel host run scan-to-print/engine/install-engine.sh and pin the engine in OSHAL_PACKAGE_ENGINES',
        exchange: async (request, timeoutMs) => {
            if (typeof intent !== 'function')
                throw new Error('the kernel intent port is unavailable');
            return (await intent('engine.exchange', { request, timeoutMs }));
        } };
}
/** @description The dependencies the person's print routes and the print service share. */
function printDeps(ctx, opts) {
    const env = opts.env ?? process.env;
    const baseSlicer = nativeSlicer(ctx, slicerEngineOptions(ctx.appPackageDir ?? '', env, opts.slicerConnect));
    const slicer = opts.slicerExchange ? { ...baseSlicer, exchange: opts.slicerExchange } : baseSlicer;
    return {
        context: ctx.authorization ? ctx : undefined, pool: ctx.pool, dataRoot: opts.dataRoot ?? (0, data_dir_1.resolveDataRoot)(env), env, callerSub, execFile: opts.execFile, fetchImpl: opts.fetchImpl,
        slicer, bambuIo: opts.bambuIo,
    };
}
/**
 * @description What this swarm's Scan to Print can do: views, lanes, limits, printer kinds, the slicer
 * engine and the print service. One answer for GET /capabilities and the scan-to-print-capabilities tool.
 * @param env - Environment (ffmpeg, slicer).
 * @param deps - The print dependencies (slicer engine options).
 * @returns The capabilities document.
 */
function capabilitiesOf(env, deps) {
    let ffmpeg;
    try {
        const f = (0, image_ingest_1.resolveFfmpeg)(env);
        ffmpeg = { configured: true, fps: f.fps, maxFrames: f.maxFrames };
    }
    catch (error) {
        ffmpeg = { configured: false, error: error instanceof Error ? error.message : String(error) };
    }
    const engineConfigured = (0, slicer_engine_1.isEngineGcodeConfigured)(deps.slicer, env);
    const slicer = (0, slicer_1.resolveSlicerBackend)(env, engineConfigured);
    return {
        app: 'scan-to-print', views: views_1.VIEW_NAMES, lanes: ['silhouettes', 'pointcloud', 'depth'], limits: pipeline_1.RECONSTRUCTION_LIMITS, printCheck: print_checks_1.PRINT_CHECK_LIMITS, symmetryAxes: ['x', 'y'], fiducial: { min: fiducial_1.FIDUCIAL_LIMITS.fiducialMmMin, max: fiducial_1.FIDUCIAL_LIMITS.fiducialMmMax }, upload: (0, upload_limits_1.effectiveUploadLimits)(job_routes_1.UPLOAD_LIMITS, env),
        exports: ['stl', 'obj', 'glb', 'usdz', 'svg', 'report', 'gcode'],
        depth: depth_decode_1.DEPTH_UPLOAD_LIMITS, printers: { kinds: printer_adapters_1.PRINTER_KINDS, slicerConfigured: slicer.configured, slicerBackend: slicer.backend }, video: ffmpeg,
        printService: { mountPath: '/api/scan-to-print/service', startsOnlyWhenPrinterAutoStart: true },
        slicerEngine: { address: `${deps.slicer.host}:${deps.slicer.port}`, expectedBuildHash: deps.slicer.expectedBuildHash, installHint: deps.slicer.installHint, configured: engineConfigured, gcodeProfiles: slicer_1.GCODE_PROFILES, gcodeLimits: slicer_1.GCODE_SLICE_LIMITS },
    };
}
/**
 * @description Build the `/api/scan-to-print/service` router — the swarm print service.
 * @param ctx - The per-package AppContext.
 * @param opts - Spec overrides.
 * @returns The print service router.
 */
function createScanToPrintServiceRoutes(ctx, opts = {}) {
    return (0, service_routes_1.createPrintServiceRouter)(printDeps(ctx, opts));
}
/**
 * @description Build the `/api/scan-to-print` router.
 * @param ctx - The per-package AppContext (ADR-085 D10) — `pool` and `appPackageDir` are read.
 * @param opts - Spec overrides; see {@link ScanToPrintRouteOpts}.
 * @returns The composed router.
 */
function createScanToPrintRoutes(ctx, opts = {}) {
    const env = opts.env ?? process.env;
    const dataRoot = opts.dataRoot ?? (0, data_dir_1.resolveDataRoot)(env);
    const appPackageDir = ctx.appPackageDir;
    const router = (0, express_1.Router)();
    const surface = (0, surface_files_1.surfaceFile)(appPackageDir, 'scan-to-print.html');
    logger.info({ surface, appPackageDir, dataRoot }, 'Resolved the scan-to-print surface');
    router.get('/app', (0, surface_files_1.serveSurfaceFile)(surface, 'html'));
    const assets = (0, express_1.Router)();
    for (const file of SURFACE_SCRIPTS)
        assets.get(`/${file}`, (0, surface_files_1.serveSurfaceFile)((0, surface_files_1.surfaceFile)(appPackageDir, file), 'application/javascript'));
    router.use('/assets', assets);
    const deps = printDeps(ctx, { ...opts, env, dataRoot });
    router.get('/capabilities', (_req, res) => { res.json(capabilitiesOf(env, deps)); });
    (0, scan_authorization_1.registerScanToPrintAuthorization)(ctx);
    (0, print_tools_1.registerPrintTools)(ctx, { ...deps, capabilities: () => capabilitiesOf(env, deps) });
    router.use((0, exchange_routes_1.createExchangeRoutes)(deps));
    router.use((0, job_routes_1.createJobRoutes)(deps));
    router.use((0, mesh_edit_routes_1.createMeshEditRoutes)(deps));
    router.use((0, share_routes_1.createShareRoutes)(deps));
    router.use((0, print_routes_1.createPrintRoutes)(deps));
    return router;
}
//# sourceMappingURL=scan-to-print-routes.js.map