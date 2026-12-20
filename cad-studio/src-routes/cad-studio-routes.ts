
import fs from 'node:fs';
import path from 'node:path';
import { Router, type Request, type RequestHandler, type Response } from 'express';
import { createChildLogger } from '@/shared/logger';
import type { AppContext } from '@/app/composition/app-context';
import { ContractError, describeContract, FEATURE_INPUT_SCHEMA } from './feature-contract';
import { engineBuildHash } from './engine-build-hash';
import { DEFAULT_ENGINE_ADDR, EngineClient, parseEngineAddr, type NativeExchange } from './engine-client';
import { resolveDataRoot } from './data-dir';
import { createModelRoutes, UPLOAD_LIMITS } from './model-routes';
import { buildPartTemplate, listPartTemplates } from './part-templates';
import { createBoughtBomRoutes, nativePackageDataReader, type PackageDataReader } from './bought-bom';
import { createScanReferenceRoutes } from './scan-reference';
import { createAssemblyRoutes } from './assemblies-drawings';
import { createReviewAnalysisRoutes } from './review-analysis';
import { createModelExportRoutes } from './model-export';
import { createCadPrintRoutes } from './print-handoff';
import { DEFAULT_SETTINGS, EXPORT_VIEWS } from './rebuild-service';

const logger = createChildLogger({ module: 'cad-studio-routes' });
const SURFACE_SCRIPTS = ['cad-studio.js', 'cad-studio-gl.js', 'cad-viewport-tools.js', 'cad-templates-ui.js', 'cad-bom-ui.js', 'cad-scan-ref-ui.js', 'cad-assembly-ui.js', 'cad-review-ui.js', 'cad-export-ui.mjs', 'editor-foundation-adapter.mjs'] as const;
const LOAD_TIME_PACKAGE_DIR = process.env.OSHAL_APP_PACKAGE_DIR || '';
/** The native kernel restores the caller's files here for each request and checkpoints them after a write. */
export const NATIVE_DATA_ROOT = '/tmp/cad-store';
const NATIVE_INSTALL_HINT = 'This application prepares its engine automatically when opened or used.';

/** @description True inside the native kernel's sandbox: its pool is the kernel's scoped document store. */
export function nativeContext(ctx: AppContext): boolean {
  return (ctx.pool as unknown as { storageModel?: unknown }).storageModel === 'kernel-scoped-documents';
}

/** @description The engine client: the kernel's engine.exchange intent natively, the TCP bridge otherwise. */
function engineClient(ctx: AppContext, env: Record<string, string | undefined>, expectedBuildHash: string | null): EngineClient {
  const addr = parseEngineAddr(env.CAD_STUDIO_ENGINE_ADDR || DEFAULT_ENGINE_ADDR);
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

/** @description Optional overrides for specs, on top of the framework's per-package context. */
export interface CadStudioRouteOpts {
  dataRoot?: string;
  env?: Record<string, string | undefined>;
  /** A pre-built engine client (specs hand in one bound to a fake bridge). */
  engine?: EngineClient;
  engineBuild?: string | null;
  rebuildTimeoutMs?: number;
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
  return `docker exec ${api} sh /app/workspace-shared/deployed-apps/cad-studio/engine/install-engine.sh`;
}

/**
 * @description Build the `/api/cad-studio` router.
 * @param ctx - The per-package AppContext (ADR-085 D10) — `pool` and `appPackageDir` are read.
 * @param opts - Spec overrides; see {@link CadStudioRouteOpts}.
 * @returns The composed router.
 */
export function createCadStudioRoutes(ctx: AppContext, opts: CadStudioRouteOpts = {}): Router {
  const env = opts.env ?? (process.env as Record<string, string | undefined>);
  const native = nativeContext(ctx);
  const dataRoot = opts.dataRoot ?? (native ? NATIVE_DATA_ROOT : resolveDataRoot(env));
  const appPackageDir = ctx.appPackageDir;
  const engineDir = packageFile(appPackageDir, 'engine');
  const packageBuild = opts.engineBuild !== undefined ? opts.engineBuild : native ? null : engineBuildHash(engineDir);
  const engine = opts.engine ?? engineClient(ctx, env, packageBuild);
  const router = Router();

  const surface = packageFile(appPackageDir, 'tools', 'cad-studio.html');
  logger.info({ surface, appPackageDir, dataRoot, engine: engine.status().address, engineBuild: packageBuild }, 'Resolved the cad-studio surface');
  router.get('/app', serveFile(surface, 'html'));
  const assets = Router();
  for (const file of SURFACE_SCRIPTS) assets.get(`/${file}`, serveFile(packageFile(appPackageDir, 'tools', file), 'application/javascript'));
  router.use('/assets', assets);

  router.get('/capabilities', async (_req: Request, res: Response) => {
    try {
      const readiness = await engine.refreshStatus();
      res.json({
        app: 'cad-studio', kernel: 'OCCT via CadQuery (engine container)', contract: describeContract(), featureInputSchema: FEATURE_INPUT_SCHEMA,
        templates: listPartTemplates(),
        exports: { formats: ['step', 'stl', 'obj', 'mtl', '3mf', 'glb', 'usdz', 'svg', 'report'], views: EXPORT_VIEWS }, defaults: DEFAULT_SETTINGS, upload: UPLOAD_LIMITS,
        engine: readiness,
      });
    } catch (_error) { res.status(503).json({ error: 'engine_status_unavailable', message: 'Engine readiness is unavailable. Try again shortly.' }); }
  });

  router.get('/templates', (_req: Request, res: Response) => {
    res.json({ templates: listPartTemplates() });
  });

  router.post('/templates/:templateId/preview', (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    try {
      const built = buildPartTemplate(req.params.templateId, body.params ?? body.templateParams, body.title);
      res.json(built);
    } catch (error) {
      if (error instanceof ContractError) {
        const status = error.field === 'templateId' ? 404 : 400;
        res.status(status).json({ error: status === 404 ? 'template_not_found' : 'invalid_template_params', field: error.field, message: error.message });
        return;
      }
      logger.error({ err: error }, 'Preview template failed');
      res.status(500).json({ error: 'template_preview_failed' });
    }
  });

  const readPackageData = opts.readPackageData ?? nativePackageDataReader(ctx as unknown as Record<string, unknown>);
  router.use(createBoughtBomRoutes({ pool: ctx.pool, dataRoot, callerSub, appPackageDir, readPackageData }));
  router.use(createScanReferenceRoutes({ pool: ctx.pool, engine, dataRoot, get engineBuild() { return packageBuild ?? engine.status().buildHash; }, callerSub, timeoutMs: opts.rebuildTimeoutMs }));
  router.use(createAssemblyRoutes({ pool: ctx.pool, dataRoot, callerSub }));
  router.use(createReviewAnalysisRoutes({ pool: ctx.pool, dataRoot, callerSub }));
  router.use(createModelExportRoutes({ pool: ctx.pool, callerSub }));
  router.use(createCadPrintRoutes({ pool: ctx.pool, dataRoot, callerSub }));
  // Natively the build a revision records is the one the engine reported, since the sandbox holds no engine sources.
  router.use(createModelRoutes({ pool: ctx.pool, engine, dataRoot, get engineBuild() { return packageBuild ?? engine.status().buildHash; }, callerSub, timeoutMs: opts.rebuildTimeoutMs }));
  return router;
}
