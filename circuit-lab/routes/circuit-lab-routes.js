"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.NATIVE_DATA_ROOT = void 0;
exports.callerSub = callerSub;
exports.nativeContext = nativeContext;
exports.installHint = installHint;
exports.createCircuitLabRoutes = createCircuitLabRoutes;
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
const express_1 = require("express");
const logger_1 = require("@/shared/logger");
const circuit_contract_1 = require("./circuit-contract");
const bought_catalog_1 = require("./bought-catalog");
const driver_catalog_1 = require("./driver-catalog");
const engine_build_hash_1 = require("./engine-build-hash");
const engine_client_1 = require("./engine-client");
const data_dir_1 = require("./data-dir");
const design_export_1 = require("./design-export");
const design_routes_1 = require("./design-routes");
const examples_1 = require("./examples");
const example_evaluations_1 = require("./example-evaluations");
const logger = (0, logger_1.createChildLogger)({ module: 'circuit-lab-routes' });
const SURFACE_SCRIPTS = ['circuit-lab.js', 'circuit-lab-canvas.js', 'circuit-lab-geometry.js', 'circuit-lab-plot.js', 'circuit-lab-board-model.js', 'circuit-lab-board.js', 'circuit-lab-export.mjs'];
const LOAD_TIME_PACKAGE_DIR = process.env.OSHAL_APP_PACKAGE_DIR || '';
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
/** The native kernel restores the caller's files here for each request and checkpoints them after a write. */
exports.NATIVE_DATA_ROOT = '/tmp/circuit-store';
const NATIVE_INSTALL_HINT = 'This application prepares its engine automatically when opened or used.';
/** @description True inside the native kernel's sandbox: its pool is the kernel's scoped document store. */
function nativeContext(ctx) {
    return ctx.pool.storageModel === 'kernel-scoped-documents';
}
/** @description The engine client: the kernel's engine.exchange intent natively, the TCP bridge otherwise. */
function engineClient(ctx, env, expectedBuildHash) {
    const addr = (0, engine_client_1.parseEngineAddr)(env.CIRCUIT_LAB_ENGINE_ADDR || engine_client_1.DEFAULT_ENGINE_ADDR);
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
/**
 * @description The install command the surface and /capabilities print when the engine is down.
 * @param env - Environment (OSHAL_API_CONTAINER names the api container when known).
 * @returns The exact command.
 */
function installHint(env) {
    const api = (env.OSHAL_API_CONTAINER || env.HOSTNAME || '<api-container>').trim();
    return `docker exec ${api} sh /app/workspace-shared/deployed-apps/circuit-lab/engine/install-engine.sh`;
}
/**
 * @description Build the `/api/circuit-lab` router.
 * @param ctx - The per-package AppContext (ADR-085 D10) — `pool` and `appPackageDir` are read.
 * @param opts - Spec overrides; see {@link CircuitLabRouteOpts}.
 * @returns The composed router.
 */
function createCircuitLabRoutes(ctx, opts = {}) {
    const env = opts.env ?? process.env;
    const native = nativeContext(ctx);
    const dataRoot = opts.dataRoot ?? (native ? exports.NATIVE_DATA_ROOT : (0, data_dir_1.resolveDataRoot)(env));
    const appPackageDir = ctx.appPackageDir;
    const engineDir = packageFile(appPackageDir, 'engine');
    const packageBuild = opts.engineBuild !== undefined ? opts.engineBuild : native ? null : (0, engine_build_hash_1.engineBuildHash)(engineDir);
    const engine = opts.engine ?? engineClient(ctx, env, packageBuild);
    const router = (0, express_1.Router)();
    const surface = packageFile(appPackageDir, 'tools', 'circuit-lab.html');
    logger.info({ surface, appPackageDir, dataRoot, engine: engine.status().address, engineBuild: packageBuild }, 'Resolved the circuit-lab surface');
    router.get('/app', serveFile(surface, 'html'));
    const assets = (0, express_1.Router)();
    for (const file of SURFACE_SCRIPTS)
        assets.get(`/${file}`, serveFile(packageFile(appPackageDir, 'tools', file), 'application/javascript'));
    router.use('/assets', assets);
    const catalogFile = packageFile(appPackageDir, 'catalog', 'drivers.json');
    const booted = (0, driver_catalog_1.loadDriverCatalog)(catalogFile);
    const boughtCatalogFile = packageFile(appPackageDir, 'catalog', 'bought-parts.json');
    const boughtCatalog = (0, bought_catalog_1.loadBoughtCatalog)(boughtCatalogFile);
    const readPackageData = opts.readPackageData ?? (0, driver_catalog_1.nativePackageDataReader)(ctx);
    logger.info({ drivers: booted.drivers.length, unresolved: booted.unresolved.length, boughtParts: boughtCatalog.parts.length, nativeCatalog: Boolean(readPackageData), catalogFile }, 'Loaded the shaft-driver and bought-parts catalogs');
    // A shared row's owner is a sibling package (or native dataExport provider) that may be installed
    // or uninstalled while this process runs, so the answer is re-read per call. A catalog this
    // package itself got wrong already failed the mount above; if the file becomes unreadable
    // afterwards the boot answer is served rather than a 500, and the reason is logged.
    const currentCatalog = async () => {
        try {
            return await (0, driver_catalog_1.loadDriverCatalogAsync)(catalogFile, { readPackageData });
        }
        catch (err) {
            logger.error({ err, catalogFile }, 'Re-reading the shaft-driver catalog failed; serving the catalog loaded at mount');
            return booted;
        }
    };
    router.get('/capabilities', async (_req, res) => {
        try {
            const readiness = await engine.refreshStatus();
            const catalog = await currentCatalog();
            res.json({ app: 'circuit-lab', solver: 'ngspice (engine container)', contract: (0, circuit_contract_1.describeContract)(), examples: (0, examples_1.listExamples)(), engine: readiness, catalog: { drivers: catalog.drivers.length, unresolved: catalog.unresolved, path: '/api/circuit-lab/catalog/drivers', boughtParts: boughtCatalog.parts.length, boughtPartsPath: '/api/circuit-lab/catalog/bought-parts', automatedRetrieval: boughtCatalog.automatedRetrieval } });
        }
        catch (_error) {
            res.status(503).json({ error: 'engine_status_unavailable', message: 'Engine readiness is unavailable. Try again shortly.' });
        }
    });
    router.get('/examples', (_req, res) => {
        const examples = (0, examples_1.listExamples)().map((ex) => {
            const evaluation = (0, example_evaluations_1.findExampleEvaluation)(ex.id);
            return evaluation ? { ...ex, hasEvaluation: true, evaluation } : { ...ex, hasEvaluation: false };
        });
        res.json({ examples });
    });
    router.get('/examples/:id/evaluation', (req, res) => {
        const id = String(req.params.id || '');
        const example = (0, examples_1.findExample)(id);
        if (!example) {
            res.status(404).json({ error: 'example_not_found', exampleId: id, message: `Unknown starter example: ${id}.` });
            return;
        }
        const evaluation = (0, example_evaluations_1.findExampleEvaluation)(example.id);
        if (!evaluation) {
            res.status(404).json({ error: 'evaluation_not_published', exampleId: example.id, message: `No engine evaluation is published for ${example.title}.` });
            return;
        }
        res.json({ exampleId: example.id, title: example.title, evaluation });
    });
    router.get('/catalog/drivers', async (req, res) => {
        const type = typeof req.query.type === 'string' ? req.query.type : undefined;
        if (type && !circuit_contract_1.DRIVER_TYPES.includes(type)) {
            res.status(400).json({ error: 'invalid_input', field: 'type', message: `type must be one of ${circuit_contract_1.DRIVER_TYPES.join(', ')}` });
            return;
        }
        const catalog = await currentCatalog();
        res.json({ drivers: (0, driver_catalog_1.listDrivers)(catalog.drivers, type), unresolved: catalog.unresolved.filter((u) => !type || u.type === type) });
    });
    router.get('/catalog/bought-parts', (req, res) => {
        const category = typeof req.query.category === 'string' ? req.query.category : undefined;
        if (category && !bought_catalog_1.BOUGHT_CATEGORIES.includes(category)) {
            res.status(400).json({ error: 'invalid_input', field: 'category', message: `category must be one of ${bought_catalog_1.BOUGHT_CATEGORIES.join(', ')}` });
            return;
        }
        res.json({
            schemaVersion: boughtCatalog.schemaVersion,
            automatedRetrieval: boughtCatalog.automatedRetrieval,
            parts: (0, bought_catalog_1.listBoughtParts)(boughtCatalog.parts, category),
        });
    });
    // Natively the build a run records is the one the engine reported, since the sandbox holds no engine sources.
    router.use((0, design_export_1.createDesignExportRoutes)({ pool: ctx.pool, callerSub }));
    router.use((0, design_routes_1.createDesignRoutes)({ pool: ctx.pool, engine, dataRoot, get engineBuild() { return packageBuild ?? engine.status().buildHash; }, callerSub, timeoutMs: opts.runTimeoutMs }));
    return router;
}
