import { Router, type Request, type Response } from 'express';
import multer from 'multer';
import { extname } from 'node:path';
import { CaptureError, NativeCaptureStore } from './native-capture-store';
import { MAX_MODEL_BYTES } from './native-import-format';
import { mountScanCatalogRoutes } from './scan-catalog-export';

const utf8 = (value: string) => value.trim().replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 120);
const upload = multer({ storage: multer.memoryStorage(), limits: {fileSize: MAX_MODEL_BYTES, files: 1} }).single('model');
const format = (name: string) => {
  const extension = extname(name).toLowerCase();
  if (extension !== '.ply' && extension !== '.splat') throw new CaptureError(400, 'Choose a PLY or SPLAT capture.');
  return extension;
};

export function nativeCaptureRoot(service: unknown): string | null {
  const state = (service as {availability?: {native?: boolean; reason?: string}}).availability;
  return state?.native === true && state.reason === 'no_reconstruction_engine'
    ? process.env.OSHAL_PACKAGE_DATA_DIR || null : null;
}

export function nativeCaptureStore(req: Request, root: string): NativeCaptureStore {
  const user = (req as Request & {oidc?: {user?: {principalId?: string}}}).oidc?.user;
  if (!user?.principalId) throw new CaptureError(401, 'Sign in to open your scans.');
  return new NativeCaptureStore(root, user.principalId);
}

const owned = (root: string, handle: (store: NativeCaptureStore, req: Request, res: Response) => Promise<void>) =>
  async (req: Request, res: Response): Promise<void> => {
    try { await handle(nativeCaptureStore(req, root), req, res); } catch (error) {
      const refused = error instanceof CaptureError ? error
        : new CaptureError(503, 'Spaces could not open its capture storage. Try again.');
      res.status(refused.status).json({error: refused.message});
    }
  };

function readUpload(req: Request, res: Response): Promise<void> {
  return new Promise((resolve, reject) => upload(req, res, error => {
    if (!error) return resolve();
    return reject(error.code === 'LIMIT_FILE_SIZE'
      ? new CaptureError(413, 'Captures must be 8 MiB or smaller.')
      : new CaptureError(400, 'Choose one PLY or SPLAT capture.'));
  }));
}

const idOf = (req: Request) => String(req.params.id);
const unavailable = {native: true, configured: false, reason: 'no_reconstruction_engine',
  detail: 'This installation can import a finished 3D capture. Video reconstruction and guided capture need a connected scan engine.',
  importConfigured: true, maxImportBytes: MAX_MODEL_BYTES, sceneExportConfigured: false};

function modelResponse(root: string, original: boolean) {
  return owned(root, async (store, req, res) => {
    const id = idOf(req);
    const model = await store.bytes(id, original);
    if (!model) { res.status(404).json({error: 'Capture not found.'}); return; }
    res.set({
      'Content-Type': 'application/octet-stream',
      'Content-Length': String(model.bytes.length),
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    if (original) {
      res.set('Content-Disposition', `attachment; filename="scan-${id}${model.extension}"`);
      res.set('X-Spaces-Geometry-Kind', 'source');
    }
    res.send(model.bytes);
  });
}

function mountNativeCatalog(router: Router, root: string): void {
  mountScanCatalogRoutes(router, {
    resolveCaller: (req) => {
      const user = (req as Request & {oidc?: {user?: {principalId?: string}}}).oidc?.user;
      return user?.principalId ? String(user.principalId) : null;
    },
    listScans: async (caller) => (await new NativeCaptureStore(root, caller).list()) as unknown as Record<string, unknown>[],
    unauthenticatedMessage: 'Sign in to open your scans.',
    onError: (err, res) => {
      const refused = err instanceof CaptureError ? err
        : new CaptureError(503, 'Spaces could not open its capture storage. Try again.');
      res.status(refused.status).json({ error: refused.message });
    },
  });
}

export function createNativeCaptureRoutes(root: string): Router {
  const router = Router();
  router.get('/scans', owned(root, async (store, _req, res) => {
    res.set('Cache-Control', 'private, no-store').json({scans: await store.list(), ...unavailable});
  }));
  mountNativeCatalog(router, root);
  router.post('/scans/import', owned(root, async (store, req, res) => {
    await readUpload(req, res);
    const file = req.file;
    if (!file?.buffer) throw new CaptureError(400, 'Choose a 3D capture file.');
    const sourceName = utf8(file.originalname);
    const title = typeof req.body?.title === 'string' ? utf8(req.body.title) : '';
    const scan = await store.import({ bytes: file.buffer, extension: format(sourceName), sourceName, title: title || sourceName });
    res.status(201).json({scan, anchor: {anchored: false, reason: 'no_capture_session'}});
  }));
  router.get('/scans/:id', owned(root, async (store, req, res) => {
    const scan = await store.get(idOf(req));
    if (!scan) { res.status(404).json({error: 'Capture not found.'}); return; }
    res.set('Cache-Control', 'private, no-store').json({scan});
  }));
  router.get('/scans/:id/artifact', modelResponse(root, false));
  router.get('/scans/:id/geometry', modelResponse(root, true));
  router.get('/scans/:id/dimensions', owned(root, async (store, req, res) => {
    const scan = await store.get(idOf(req));
    if (!scan) { res.status(404).json({error: 'Capture not found.'}); return; }
    res.set('Cache-Control', 'private, no-store').json({dimensions: {...scan.dimensions, unit: 'relative', scaleSource: 'capture'}});
  }));
  router.get('/scans/:id/poses', owned(root, async (_store, _req, res) => {
    res.status(404).json({error: 'No poses are stored for imported captures.'});
  }));
  router.delete('/scans/:id', owned(root, async (store, req, res) => {
    if (!await store.remove(idOf(req))) { res.status(404).json({error: 'Capture not found.'}); return; }
    res.json({deleted: true});
  }));
  return router;
}

export async function nativeCaptureSummary(req: Request, res: Response, root: string): Promise<void> {
  return owned(root, async (store, _req, res) => {
    const scans = await store.list();
    const metrics = [
      {id: 'scans-active', label: 'Scans in progress', value: '0'},
      {id: 'scans-failed', label: 'Failed scans', value: '0'},
      {id: 'scans-ready', label: 'Ready imports / captures', value: String(scans.length)},
      {id: 'sim-ready', label: 'Ready simulations', value: '0'},
    ];
    const items = scans.slice(0, 3).map(scan => ({
      text: scan.title, detail: `ready / import / ${scan.updatedAt}`, tone: 'neutral', fix: 'spaces-viewer',
      actions: [{integration: 'prepare-document', context: {
        title: scan.title, notes: `Saved 3D capture with ${scan.gaussianCount} gaussians.`,
      }}],
    }));
    res.set('Cache-Control', 'private, no-store').json({metrics, tiles: metrics, items, asOf: new Date().toISOString(), partial: false});
  })(req, res);
}
