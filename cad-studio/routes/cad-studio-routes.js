"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.NATIVE_DATA_ROOT = void 0;
exports.nativeContext = nativeContext;
exports.callerSub = callerSub;
exports.installHint = installHint;
exports.createCadStudioRoutes = createCadStudioRoutes;
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
const express_1 = require("express");
const logger_1 = require("@/shared/logger");
const feature_contract_1 = require("./feature-contract");
const engine_build_hash_1 = require("./engine-build-hash");
const engine_client_1 = require("./engine-client");
const data_dir_1 = require("./data-dir");
const model_routes_1 = require("./model-routes");
const part_templates_1 = require("./part-templates");
const bought_bom_1 = require("./bought-bom");
const scan_reference_1 = require("./scan-reference");
const assemblies_drawings_1 = require("./assemblies-drawings");
const review_analysis_1 = require("./review-analysis");
const model_export_1 = require("./model-export");
const print_handoff_1 = require("./print-handoff");
const rebuild_service_1 = require("./rebuild-service");
const logger = (0, logger_1.createChildLogger)({ module: 'cad-studio-routes' });
const SURFACE_SCRIPTS = ['cad-studio.js', 'cad-studio-gl.js', 'cad-viewport-tools.js', 'cad-templates-ui.js', 'cad-bom-ui.js', 'cad-scan-ref-ui.js', 'cad-assembly-ui.js', 'cad-review-ui.js', 'cad-export-ui.mjs', 'editor-foundation-adapter.mjs'];
const LOAD_TIME_PACKAGE_DIR = process.env.OSHAL_APP_PACKAGE_DIR || '';
/** The native kernel restores the caller's files here for each request and checkpoints them after a write. */
exports.NATIVE_DATA_ROOT = '/tmp/cad-store';
const NATIVE_INSTALL_HINT = 'This application prepares its engine automatically when opened or used.';
/** @description True inside the native kernel's sandbox: its pool is the kernel's scoped document store. */
function nativeContext(ctx) {
    return ctx.pool.storageModel === 'kernel-scoped-documents';
}
/** @description The engine client: the kernel's engine.exchange intent natively, the TCP bridge otherwise. */
function engineClient(ctx, env, expectedBuildHash) {
    const addr = (0, engine_client_1.parseEngineAddr)(env.CAD_STUDIO_ENGINE_ADDR || engine_client_1.DEFAULT_ENGINE_ADDR);
    if (!nativeContext(ctx))
        return new engine_client_1.EngineClient({ host: addr.host, port: addr.port, expectedBuildHash, installHint: installHint(env) });
    const intent = ctx.intent;
    return new engine_client_1.EngineClient({ host: addr.host, port: addr.port, expectedBuildHash: null, installHint: NATIVE_INSTALL_HINT,
        readStatus: async () => {
            if (typeof intent !== 'function')
                throw new Error('the kernel intent port is unavailable');
            return intent('engine.status', {});
        },
        exchange: async (request, timeoutMs) => {
            if (typeof intent !== 'function')
                throw new Error('the kernel intent port is unavailable');
            return (await intent('engine.exchange', { request, timeoutMs }));
        } });
}
/** @description Resolve the authenticated caller's sub (oidc session, or the mounter's service-rail sub). */
function callerSub(req) {
    const r = req;
    return r.oidc?.user?.sub || r.oidc?.user?.oid || r.oshalCallerSub || null;
}
function packageFile(appPackageDir, ...rel) {
    const candidates = [appPackageDir ? node_path_1.default.join(appPackageDir, ...rel) : '', LOAD_TIME_PACKAGE_DIR ? node_path_1.default.join(LOAD_TIME_PACKAGE_DIR, ...rel) : '', node_path_1.default.resolve(__dirname, '..', ...rel)].filter(Boolean);
    return candidates.find((c) => node_fs_1.default.existsSync(c)) || candidates[candidates.length - 1];
}
function serveFile(filePath, contentType) {
    return (_req, res) => {
        try {
            const source = node_fs_1.default.readFileSync(filePath, 'utf8');
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
            res.setHeader('X-Content-Type-Options', 'nosniff');
            res.type(contentType).send(source);
        }
        catch (error) {
            logger.error({ err: error, filePath }, 'Bundled surface file is not readable');
            res.status(404).json({ error: 'surface_file_not_found' });
        }
    };
}
/**
 * @description The install command the surface and /capabilities print when the engine is down.
 * @param env - Environment (OSHAL_API_CONTAINER names the api container when known).
 * @returns The exact command.
 */
function installHint(env) {
    const api = (env.OSHAL_API_CONTAINER || env.HOSTNAME || '<api-container>').trim();
    return `docker exec ${api} sh /app/workspace-shared/deployed-apps/cad-studio/engine/install-engine.sh`;
}
/**
 * @description Build the `/api/cad-studio` router.
 * @param ctx - The per-package AppContext (ADR-085 D10) — `pool` and `appPackageDir` are read.
 * @param opts - Spec overrides; see {@link CadStudioRouteOpts}.
 * @returns The composed router.
 */
function createCadStudioRoutes(ctx, opts = {}) {
    const env = opts.env ?? process.env;
    const native = nativeContext(ctx);
    const dataRoot = opts.dataRoot ?? (native ? exports.NATIVE_DATA_ROOT : (0, data_dir_1.resolveDataRoot)(env));
    const appPackageDir = ctx.appPackageDir;
    const engineDir = packageFile(appPackageDir, 'engine');
    const packageBuild = opts.engineBuild !== undefined ? opts.engineBuild : native ? null : (0, engine_build_hash_1.engineBuildHash)(engineDir);
    const engine = opts.engine ?? engineClient(ctx, env, packageBuild);
    const router = (0, express_1.Router)();
    const surface = packageFile(appPackageDir, 'tools', 'cad-studio.html');
    logger.info({ surface, appPackageDir, dataRoot, engine: engine.status().address, engineBuild: packageBuild }, 'Resolved the cad-studio surface');
    router.get('/app', serveFile(surface, 'html'));
    const assets = (0, express_1.Router)();
    for (const file of SURFACE_SCRIPTS)
        assets.get(`/${file}`, serveFile(packageFile(appPackageDir, 'tools', file), 'application/javascript'));
    router.use('/assets', assets);
    router.get('/capabilities', async (_req, res) => {
        try {
            const readiness = await engine.refreshStatus();
            res.json({
                app: 'cad-studio', kernel: 'OCCT via CadQuery (engine container)', contract: (0, feature_contract_1.describeContract)(), featureInputSchema: feature_contract_1.FEATURE_INPUT_SCHEMA,
                templates: (0, part_templates_1.listPartTemplates)(),
                exports: { formats: ['step', 'stl', 'obj', 'mtl', '3mf', 'glb', 'usdz', 'svg', 'report'], views: rebuild_service_1.EXPORT_VIEWS }, defaults: rebuild_service_1.DEFAULT_SETTINGS, upload: model_routes_1.UPLOAD_LIMITS,
                engine: readiness,
            });
        }
        catch (_error) {
            res.status(503).json({ error: 'engine_status_unavailable', message: 'Engine readiness is unavailable. Try again shortly.' });
        }
    });
    router.get('/templates', (_req, res) => {
        res.json({ templates: (0, part_templates_1.listPartTemplates)() });
    });
    router.post('/templates/:templateId/preview', (req, res) => {
        const body = (req.body ?? {});
        try {
            const built = (0, part_templates_1.buildPartTemplate)(req.params.templateId, body.params ?? body.templateParams, body.title);
            res.json(built);
        }
        catch (error) {
            if (error instanceof feature_contract_1.ContractError) {
                const status = error.field === 'templateId' ? 404 : 400;
                res.status(status).json({ error: status === 404 ? 'template_not_found' : 'invalid_template_params', field: error.field, message: error.message });
                return;
            }
            logger.error({ err: error }, 'Preview template failed');
            res.status(500).json({ error: 'template_preview_failed' });
        }
    });
    const readPackageData = opts.readPackageData ?? (0, bought_bom_1.nativePackageDataReader)(ctx);
    router.use((0, bought_bom_1.createBoughtBomRoutes)({ pool: ctx.pool, dataRoot, callerSub, appPackageDir, readPackageData }));
    router.use((0, scan_reference_1.createScanReferenceRoutes)({ pool: ctx.pool, engine, dataRoot, get engineBuild() { return packageBuild ?? engine.status().buildHash; }, callerSub, timeoutMs: opts.rebuildTimeoutMs }));
    router.use((0, assemblies_drawings_1.createAssemblyRoutes)({ pool: ctx.pool, dataRoot, callerSub }));
    router.use((0, review_analysis_1.createReviewAnalysisRoutes)({ pool: ctx.pool, dataRoot, callerSub }));
    router.use((0, model_export_1.createModelExportRoutes)({ pool: ctx.pool, callerSub }));
    router.use((0, print_handoff_1.createCadPrintRoutes)({ pool: ctx.pool, dataRoot, callerSub }));
    // Natively the build a revision records is the one the engine reported, since the sandbox holds no engine sources.
    router.use((0, model_routes_1.createModelRoutes)({ pool: ctx.pool, engine, dataRoot, get engineBuild() { return packageBuild ?? engine.status().buildHash; }, callerSub, timeoutMs: opts.rebuildTimeoutMs }));
    return router;
}
