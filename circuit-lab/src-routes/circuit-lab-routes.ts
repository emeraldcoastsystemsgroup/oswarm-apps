
import fs from 'node:fs';
import path from 'node:path';
import { Router, type Request, type RequestHandler, type Response } from 'express';
import { createChildLogger } from '@/shared/logger';
import type { AppContext } from '@/app/composition/app-context';
import { describeContract, DRIVER_TYPES } from './circuit-contract';
import { BOUGHT_CATEGORIES, listBoughtParts, loadBoughtCatalog } from './bought-catalog';
import { listDrivers, loadDriverCatalog, loadDriverCatalogAsync, nativePackageDataReader, type PackageDataReader } from './driver-catalog';
import { engineBuildHash } from './engine-build-hash';
import { DEFAULT_ENGINE_ADDR, EngineClient, parseEngineAddr, type NativeExchange } from './engine-client';
import { resolveDataRoot } from './data-dir';
import { createDesignExportRoutes } from './design-export';
import { createDesignRoutes } from './design-routes';
import { findExample, listExamples } from './examples';
import { findExampleEvaluation } from './example-evaluations';

const logger = createChildLogger({ module: 'circuit-lab-routes' });
const SURFACE_SCRIPTS = ['circuit-lab.js', 'circuit-lab-canvas.js', 'circuit-lab-geometry.js', 'circuit-lab-plot.js', 'circuit-lab-board-model.js', 'circuit-lab-board.js', 'circuit-lab-export.mjs'] as const;
const LOAD_TIME_PACKAGE_DIR = process.env.OSHAL_APP_PACKAGE_DIR || '';

/** @description Resolve the authenticated caller's sub (oidc session, or the mounter's service-rail sub). */
export function callerSub(req: Request): string | null {
  const r = req as unknown as { oidc?: { user?: { sub?: string; oid?: string } }; oshalCallerSub?: string };
  return r.oidc?.user?.sub || r.oidc?.user?.oid || r.oshalCallerSub || null;
}

function packageFile(appPackageDir: string | undefined, ...rel: string[]): string {
  const candidates = [appPackageDir ? path.join(appPackageDir, ...rel) : '', LOAD_TIME_PACKAGE_DIR ? path.join(LOAD_TIME_PACKAGE_DIR, ...rel) : '', path.resolve(__dirname, '..', ...rel)].filter(Boolean);
  return candidates.find((c) => fs.existsSync(c)) || candidates[candidates.length - 1];
}

function serveFile(filePath: string, contentType: 'html' | 'application/javascript'): RequestHandler {
  return (_req: Request, res: Response): void => {
    try {
      const source = fs.readFileSync(filePath, 'utf8');
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.type(contentType).send(source);
    } catch (error) {
      logger.error({ err: error, filePath }, 'Bundled surface file is not readable');
      res.status(404).json({ error: 'surface_file_not_found' });
    }
  };
}

/** The native kernel restores the caller's files here for each request and checkpoints them after a write. */
export const NATIVE_DATA_ROOT = '/tmp/circuit-store';
const NATIVE_INSTALL_HINT = 'This application prepares its engine automatically when opened or used.';

/** @description True inside the native kernel's sandbox: its pool is the kernel's scoped document store. */
export function nativeContext(ctx: AppContext): boolean {
  return (ctx.pool as unknown as { storageModel?: unknown }).storageModel === 'kernel-scoped-documents';
}

/** @description The engine client: the kernel's engine.exchange intent natively, the TCP bridge otherwise. */
function engineClient(ctx: AppContext, env: Record<string, string | undefined>, expectedBuildHash: string | null): EngineClient {
  const addr = parseEngineAddr(env.CIRCUIT_LAB_ENGINE_ADDR || DEFAULT_ENGINE_ADDR);
  if (!nativeContext(ctx)) return new EngineClient({ host: addr.host, port: addr.port, expectedBuildHash, installHint: installHint(env) });
  const intent = (ctx as AppContext & { intent?: (name: string, input: unknown) => Promise<unknown> }).intent;
  return new EngineClient({ host: addr.host, port: addr.port, expectedBuildHash: null, installHint: NATIVE_INSTALL_HINT,
    readStatus: async () => {
      if (typeof intent !== 'function') throw new Error('the kernel intent port is unavailable');
      return intent('engine.status', {});
    },
    exchange: async (request, timeoutMs) => {
      if (typeof intent !== 'function') throw new Error('the kernel intent port is unavailable');
      return (await intent('engine.exchange', { request, timeoutMs })) as NativeExchange;
    } });
}

/** @description Optional overrides for specs, on top of the framework's per-package context. */
export interface CircuitLabRouteOpts {
  dataRoot?: string;
  env?: Record<string, string | undefined>;
  /** A pre-built engine client (specs hand in one bound to a fake bridge). */
  engine?: EngineClient;
  engineBuild?: string | null;
  runTimeoutMs?: number;
  /** Optional native package-data reader override (defaults to `ctx.intent` when present). */
  readPackageData?: PackageDataReader;
}

/**
 * @description The install command the surface and /capabilities print when the engine is down.
 * @param env - Environment (OSHAL_API_CONTAINER names the api container when known).
 * @returns The exact command.
 */
export function installHint(env: Record<string, string | undefined>): string {
  const api = (env.OSHAL_API_CONTAINER || env.HOSTNAME || '<api-container>').trim();
  return `docker exec ${api} sh /app/workspace-shared/deployed-apps/circuit-lab/engine/install-engine.sh`;
}

/**
 * @description Build the `/api/circuit-lab` router.
 * @param ctx - The per-package AppContext (ADR-085 D10) — `pool` and `appPackageDir` are read.
 * @param opts - Spec overrides; see {@link CircuitLabRouteOpts}.
 * @returns The composed router.
 */
export function createCircuitLabRoutes(ctx: AppContext, opts: CircuitLabRouteOpts = {}): Router {
  const env = opts.env ?? (process.env as Record<string, string | undefined>);
  const native = nativeContext(ctx);
  const dataRoot = opts.dataRoot ?? (native ? NATIVE_DATA_ROOT : resolveDataRoot(env));
  const appPackageDir = ctx.appPackageDir;
  const engineDir = packageFile(appPackageDir, 'engine');
  const packageBuild = opts.engineBuild !== undefined ? opts.engineBuild : native ? null : engineBuildHash(engineDir);
  const engine = opts.engine ?? engineClient(ctx, env, packageBuild);
  const router = Router();

  const surface = packageFile(appPackageDir, 'tools', 'circuit-lab.html');
  logger.info({ surface, appPackageDir, dataRoot, engine: engine.status().address, engineBuild: packageBuild }, 'Resolved the circuit-lab surface');
  router.get('/app', serveFile(surface, 'html'));
  const assets = Router();
  for (const file of SURFACE_SCRIPTS) assets.get(`/${file}`, serveFile(packageFile(appPackageDir, 'tools', file), 'application/javascript'));
  router.use('/assets', assets);

  const catalogFile = packageFile(appPackageDir, 'catalog', 'drivers.json');
  const booted = loadDriverCatalog(catalogFile);
  const boughtCatalogFile = packageFile(appPackageDir, 'catalog', 'bought-parts.json');
  const boughtCatalog = loadBoughtCatalog(boughtCatalogFile);
  const readPackageData = opts.readPackageData ?? nativePackageDataReader(ctx as unknown as Record<string, unknown>);
  logger.info({ drivers: booted.drivers.length, unresolved: booted.unresolved.length, boughtParts: boughtCatalog.parts.length, nativeCatalog: Boolean(readPackageData), catalogFile }, 'Loaded the shaft-driver and bought-parts catalogs');

  // A shared row's owner is a sibling package (or native dataExport provider) that may be installed
  // or uninstalled while this process runs, so the answer is re-read per call. A catalog this
  // package itself got wrong already failed the mount above; if the file becomes unreadable
  // afterwards the boot answer is served rather than a 500, and the reason is logged.
  const currentCatalog = async (): Promise<ReturnType<typeof loadDriverCatalog>> => {
    try {
      return await loadDriverCatalogAsync(catalogFile, { readPackageData });
    } catch (err) {
      logger.error({ err, catalogFile }, 'Re-reading the shaft-driver catalog failed; serving the catalog loaded at mount');
      return booted;
    }
  };

  router.get('/capabilities', async (_req: Request, res: Response) => {
    try {
      const readiness = await engine.refreshStatus();
      const catalog = await currentCatalog();
      res.json({ app: 'circuit-lab', solver: 'ngspice (engine container)', contract: describeContract(), examples: listExamples(), engine: readiness, catalog: { drivers: catalog.drivers.length, unresolved: catalog.unresolved, path: '/api/circuit-lab/catalog/drivers', boughtParts: boughtCatalog.parts.length, boughtPartsPath: '/api/circuit-lab/catalog/bought-parts', automatedRetrieval: boughtCatalog.automatedRetrieval } });
    } catch (_error) { res.status(503).json({ error: 'engine_status_unavailable', message: 'Engine readiness is unavailable. Try again shortly.' }); }
  });
  router.get('/examples', (_req: Request, res: Response) => {
    const examples = listExamples().map((ex) => {
      const evaluation = findExampleEvaluation(ex.id);
      return evaluation ? { ...ex, hasEvaluation: true, evaluation } : { ...ex, hasEvaluation: false };
    });
    res.json({ examples });
  });
  router.get('/examples/:id/evaluation', (req: Request, res: Response) => {
    const id = String(req.params.id || '');
    const example = findExample(id);
    if (!example) {
      res.status(404).json({ error: 'example_not_found', exampleId: id, message: `Unknown starter example: ${id}.` });
      return;
    }
    const evaluation = findExampleEvaluation(example.id);
    if (!evaluation) {
      res.status(404).json({ error: 'evaluation_not_published', exampleId: example.id, message: `No engine evaluation is published for ${example.title}.` });
      return;
    }
    res.json({ exampleId: example.id, title: example.title, evaluation });
  });
  router.get('/catalog/drivers', async (req: Request, res: Response) => {
    const type = typeof req.query.type === 'string' ? req.query.type : undefined;
    if (type && !DRIVER_TYPES.includes(type)) { res.status(400).json({ error: 'invalid_input', field: 'type', message: `type must be one of ${DRIVER_TYPES.join(', ')}` }); return; }
    const catalog = await currentCatalog();
    res.json({ drivers: listDrivers(catalog.drivers, type), unresolved: catalog.unresolved.filter((u) => !type || u.type === type) });
  });
  router.get('/catalog/bought-parts', (req: Request, res: Response) => {
    const category = typeof req.query.category === 'string' ? req.query.category : undefined;
    if (category && !(BOUGHT_CATEGORIES as readonly string[]).includes(category)) {
      res.status(400).json({ error: 'invalid_input', field: 'category', message: `category must be one of ${BOUGHT_CATEGORIES.join(', ')}` });
      return;
    }
    res.json({
      schemaVersion: boughtCatalog.schemaVersion,
      automatedRetrieval: boughtCatalog.automatedRetrieval,
      parts: listBoughtParts(boughtCatalog.parts, category),
    });
  });

  // Natively the build a run records is the one the engine reported, since the sandbox holds no engine sources.
  router.use(createDesignExportRoutes({ pool: ctx.pool, callerSub }));
  router.use(createDesignRoutes({ pool: ctx.pool, engine, dataRoot, get engineBuild() { return packageBuild ?? engine.status().buildHash; }, callerSub, timeoutMs: opts.runTimeoutMs }));
  return router;
}
