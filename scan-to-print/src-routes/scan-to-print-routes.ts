
import { Router, type Request, type Response } from 'express';
import path from 'node:path';
import { createChildLogger } from '@/shared/logger';
import type { AppContext } from '@/app/composition/app-context';
import { serveSurfaceFile, surfaceFile } from './surface-files';
import { resolveDataRoot } from './data-dir';
import { type JobRouteDeps, UPLOAD_LIMITS, createJobRoutes } from './job-routes';
import { createMeshEditRoutes } from './mesh-edit-routes';
import { createShareRoutes } from './share-routes';
import { createExchangeRoutes } from './exchange-routes';
import { effectiveUploadLimits } from './upload-limits';
import { type PrintRouteDeps, createPrintRoutes } from './print-routes';
import { createPrintServiceRouter } from './service-routes';
import { registerScanToPrintAuthorization } from './scan-authorization';
import { registerPrintTools } from './print-tools';
import { type SlicerEngineOptions, SLICER_ENGINE_ADDR_ENV, isEngineGcodeConfigured, parseSlicerAddr, slicerEngineBuildHash, slicerInstallHint } from './printing/slicer-engine';
import type { BambuIo } from './printing/bambu-lan';
import { VIEW_NAMES } from './engine/grid/views';
import { RECONSTRUCTION_LIMITS } from './engine/pipeline';
import { PRINT_CHECK_LIMITS } from './engine/grid/print-checks';
import { FIDUCIAL_LIMITS } from './engine/raster/fiducial';
import { DEPTH_UPLOAD_LIMITS } from './engine/grid/depth-decode';
import { PRINTER_KINDS } from './engine/print/printer-adapters';
import { GCODE_PROFILES, GCODE_SLICE_LIMITS, resolveSlicerBackend } from './engine/print/slicer';
import { resolveFfmpeg } from './image-ingest';

const logger = createChildLogger({ module: 'scan-to-print-routes' });

/** @description The scripts the surface loads, served from one `/assets` mount. */
const SURFACE_SCRIPTS = ['scan-to-print.js', 'scan-to-print-gl.js', 'scan-to-print-camera.js', 'scan-to-print-tools.js'] as const;

/**
 * @description Resolve the authenticated caller's sub. The mount is `auth: oidc`; a service-rail
 * caller resolved by the mounter arrives as `oshalCallerSub` and is honoured too.
 * @param req - The request.
 * @returns The sub, or null when the request carries no identity.
 */
export function callerSub(req: Request): string | null {
  const r = req as unknown as { oidc?: { user?: { sub?: string; oid?: string } }; oshalCallerSub?: string };
  return r.oidc?.user?.sub || r.oidc?.user?.oid || r.oshalCallerSub || null;
}

/** @description Optional overrides for specs, on top of the framework's per-package context. */
export interface ScanToPrintRouteOpts {
  /** Job-file root override. */
  dataRoot?: string;
  /** Environment override. */
  env?: Record<string, string | undefined>;
  /** Network client override for printer hosts. */
  fetchImpl?: PrintRouteDeps['fetchImpl'];
  /** Process runner override for ffmpeg and the slicer. */
  execFile?: JobRouteDeps['execFile'];
  /** Slicer engine socket factory (specs). */
  slicerConnect?: SlicerEngineOptions['connect'];
  /** Slicer engine native exchange seam (specs). */
  slicerExchange?: SlicerEngineOptions['exchange'];
  /** Bambu printer socket seam (specs). */
  bambuIo?: BambuIo;
}

/**
 * @description The slicer engine this package's routes dial: the configured address, the build
 * hash of the engine tree shipped beside these routes, and the command that installs it here.
 * @param appPackageDir - The deployed package directory.
 * @param env - Environment (SCAN_TO_PRINT_ENGINE_ADDR).
 * @param connect - Socket factory override.
 * @returns Engine options.
 */
export function slicerEngineOptions(appPackageDir: string, env: Record<string, string | undefined>, connect?: SlicerEngineOptions['connect']): SlicerEngineOptions {
  const engineDir = path.join(appPackageDir, 'engine');
  // A malformed address must not stop the app from mounting (every other printer kind still works):
  // it is carried as an error every slicer request reports.
  let address: { host: string; port: number } = { host: '', port: 0 };
  let addrError: string | undefined;
  try { address = parseSlicerAddr(env[SLICER_ENGINE_ADDR_ENV]); } catch (error) {
    addrError = error instanceof Error ? error.message : String(error);
    logger.error({ err: error, variable: SLICER_ENGINE_ADDR_ENV }, 'Slicer engine address is invalid; Bambu slicing will report it');
  }
  return { ...address, expectedBuildHash: slicerEngineBuildHash(engineDir), installHint: slicerInstallHint(engineDir), ...(addrError ? { addrError } : {}), ...(connect ? { connect } : {}) };
}

/** On the native kernel a package has no network: the slicer engine is reached through the kernel's engine.exchange intent. */
function nativeSlicer(ctx: AppContext, options: SlicerEngineOptions): SlicerEngineOptions {
  if ((ctx.pool as unknown as { storageModel?: unknown }).storageModel !== 'kernel-scoped-documents') return options;
  const intent = (ctx as unknown as { intent?: (name: string, input: unknown) => Promise<unknown> }).intent;
  return { ...options, installHint: 'on the kernel host run scan-to-print/engine/install-engine.sh and pin the engine in OSHAL_PACKAGE_ENGINES',
    exchange: async (request, timeoutMs) => {
      if (typeof intent !== 'function') throw new Error('the kernel intent port is unavailable');
      return (await intent('engine.exchange', { request, timeoutMs })) as { hello?: unknown; reply?: unknown };
    } };
}

/** @description The dependencies the person's print routes and the print service share. */
function printDeps(ctx: AppContext, opts: ScanToPrintRouteOpts): PrintRouteDeps & JobRouteDeps {
  const env = opts.env ?? (process.env as Record<string, string | undefined>);
  const baseSlicer = nativeSlicer(ctx, slicerEngineOptions(ctx.appPackageDir ?? '', env, opts.slicerConnect));
  const slicer = opts.slicerExchange ? { ...baseSlicer, exchange: opts.slicerExchange } : baseSlicer;
  return {
    context:ctx.authorization?ctx:undefined,pool: ctx.pool, dataRoot: opts.dataRoot ?? resolveDataRoot(env), env, callerSub, execFile: opts.execFile, fetchImpl: opts.fetchImpl,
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
export function capabilitiesOf(env: Record<string, string | undefined>, deps: PrintRouteDeps): Record<string, unknown> {
  let ffmpeg: { configured: boolean; fps?: number; maxFrames?: number; error?: string };
  try { const f = resolveFfmpeg(env); ffmpeg = { configured: true, fps: f.fps, maxFrames: f.maxFrames }; } catch (error) { ffmpeg = { configured: false, error: error instanceof Error ? error.message : String(error) }; }
  const engineConfigured = isEngineGcodeConfigured(deps.slicer, env);
  const slicer = resolveSlicerBackend(env, engineConfigured);
  return {
    app: 'scan-to-print', views: VIEW_NAMES, lanes: ['silhouettes', 'pointcloud', 'depth'], limits: RECONSTRUCTION_LIMITS, printCheck: PRINT_CHECK_LIMITS, symmetryAxes: ['x', 'y'], fiducial: { min: FIDUCIAL_LIMITS.fiducialMmMin, max: FIDUCIAL_LIMITS.fiducialMmMax }, upload: effectiveUploadLimits(UPLOAD_LIMITS, env),
    exports: ['stl', 'obj', 'glb', 'usdz', 'svg', 'report', 'gcode'],
    depth: DEPTH_UPLOAD_LIMITS, printers: { kinds: PRINTER_KINDS, slicerConfigured: slicer.configured, slicerBackend: slicer.backend }, video: ffmpeg,
    printService: { mountPath: '/api/scan-to-print/service', startsOnlyWhenPrinterAutoStart: true },
    slicerEngine: { address: `${deps.slicer.host}:${deps.slicer.port}`, expectedBuildHash: deps.slicer.expectedBuildHash, installHint: deps.slicer.installHint, configured: engineConfigured, gcodeProfiles: GCODE_PROFILES, gcodeLimits: GCODE_SLICE_LIMITS },
  };
}

/**
 * @description Build the `/api/scan-to-print/service` router — the swarm print service.
 * @param ctx - The per-package AppContext.
 * @param opts - Spec overrides.
 * @returns The print service router.
 */
export function createScanToPrintServiceRoutes(ctx: AppContext, opts: ScanToPrintRouteOpts = {}): Router {
  return createPrintServiceRouter(printDeps(ctx, opts));
}

/**
 * @description Build the `/api/scan-to-print` router.
 * @param ctx - The per-package AppContext (ADR-085 D10) — `pool` and `appPackageDir` are read.
 * @param opts - Spec overrides; see {@link ScanToPrintRouteOpts}.
 * @returns The composed router.
 */
export function createScanToPrintRoutes(ctx: AppContext, opts: ScanToPrintRouteOpts = {}): Router {
  const env = opts.env ?? (process.env as Record<string, string | undefined>);
  const dataRoot = opts.dataRoot ?? resolveDataRoot(env);
  const appPackageDir = ctx.appPackageDir;
  const router = Router();

  const surface = surfaceFile(appPackageDir, 'scan-to-print.html');
  logger.info({ surface, appPackageDir, dataRoot }, 'Resolved the scan-to-print surface');
  router.get('/app', serveSurfaceFile(surface, 'html'));
  const assets = Router();
  for (const file of SURFACE_SCRIPTS) assets.get(`/${file}`, serveSurfaceFile(surfaceFile(appPackageDir, file), 'application/javascript'));
  router.use('/assets', assets);

  const deps = printDeps(ctx, { ...opts, env, dataRoot });
  router.get('/capabilities', (_req: Request, res: Response) => { res.json(capabilitiesOf(env, deps)); });
  registerScanToPrintAuthorization(ctx);
  registerPrintTools(ctx, { ...deps, capabilities: () => capabilitiesOf(env, deps) });

  router.use(createExchangeRoutes(deps));
  router.use(createJobRoutes(deps));
  router.use(createMeshEditRoutes(deps));
  router.use(createShareRoutes(deps));
  router.use(createPrintRoutes(deps));
  return router;
}
