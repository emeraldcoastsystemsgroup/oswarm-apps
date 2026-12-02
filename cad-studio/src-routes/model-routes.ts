/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ                 | AUTHOR                      | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com   | Initial creation — the model API the surface, the concierge's
 *                     |                             | tools and any MCP client all drive: models (create with a
 *                     |                             | base, list, read, rename, delete), the feature list (add,
 *                     |                             | update, remove, move, replace), rebuild, restore a revision
 *                     |                             | (undo), artifacts (STEP, STL, SVG views, report) and a mesh
 *                     |                             | base upload. Every write validates against the feature
 *                     |                             | contract first and then rebuilds through the engine, answering
 *                     |                             | with the model AND the build outcome so an iterating caller
 *                     |                             | sees a refused feature or a stalled engine in the same reply.
 * 2 | maintainer@emeraldcoastsystemsgroup.com   | BACKLOG B5: POST /models/:id/cancel stops the owner's running
 *                     |                             | rebuild (the connection is closed mid-rebuild, the bridge kills
 *                     |                             | the worker) and answers once the part is recorded at its last
 *                     |                             | good revision; settings.featureBudgetMs is validated by field.
 * 3 | maintainer@emeraldcoastsystemsgroup.com   | A create whose first build fails leaves no part behind: the row
 *                     |                             | and its files are removed and the reply carries the build
 *                     |                             | outcome with `model: null`, so a stopped engine no longer
 *                     |                             | fills the list with empty failed parts.
 * 4 | maintainer@emeraldcoastsystemsgroup.com   | 0.5.0: synthesize Wavefront OBJ + MTL, 3MF OPC ZIP, glTF 2.0 GLB,
 *                     |                             | and Apple USDZ mesh artifacts from each built revision's STL
 *                     |                             | alongside STEP, STL, hidden-line SVGs and the kernel report
 *                     |                             | (RP-CAD-03, RP-CAD-04).
 * 5 | maintainer@emeraldcoastsystemsgroup.com   | 0.5.2 (BACKLOG B3): add caller-scoped GET /artifacts (ADR-139
 *                     |                             | artifacts.provides) listing built revision STL/STEP/3MF/OBJ
 *                     |                             | outputs for the shared picker and Scan to Print handoff.
 * 6 | maintainer@emeraldcoastsystemsgroup.com   | Expose exact saved binary attachments and an authenticated HEAD preflight for the CAD editor.
 */

import fs from 'node:fs';
import { Router, type Request, type Response } from 'express';
import multer from 'multer';
import { createChildLogger } from '@/shared/logger';
import { ContractError, validateBase, validateFeature, validateFeatureBudget, validateFeatureList, type CadFeature } from './feature-contract';
import { ARTIFACT_TYPES, artifactPath, isArtifactKey, modelDir, requireUuid, revisionDir, type ArtifactKey } from './data-dir';
import { createModel, deleteModel, getModel, getRevision, listModels, listRevisions, updateModel, type ModelRow, type QueryablePool } from './model-store';
import { buildStatus, cancelRebuild, rebuildModel, storeMeshBase, type BuildOutcome, type RebuildDeps } from './rebuild-service';
import { fromStl, to3mf, toGlb, toMtl, toObj, toUsdz } from './mesh-formats';

const logger = createChildLogger({ module: 'cad-studio-model-routes' });
export const UPLOAD_LIMITS = Object.freeze({ meshBytes: 64 * 1024 * 1024 });
const BASE = '/api/cad-studio';

/** @description What the model router needs from its host. */
export interface ModelRouteDeps extends RebuildDeps {
  pool: QueryablePool;
  callerSub: (req: Request) => string | null;
}

type ModelRequest = Request & { cadSub?: string; cadModel?: ModelRow };

const DERIVED_MESH_TYPES: Readonly<Record<string, string>> = Object.freeze({
  obj: 'model/obj; charset=utf-8',
  mtl: 'model/mtl; charset=utf-8',
  '3mf': 'model/3mf',
  glb: 'model/gltf-binary',
  usdz: 'model/vnd.usdz+zip',
});

const ARTIFACTS_PAGE_SIZE = 100;
const MAX_CURSOR_LEN = 4096;

interface ArtifactListItem {
  name: string;
  type: string;
  size?: number;
  source: string;
}

function parseArtifactCursor(raw: unknown): number {
  if (raw === undefined || raw === null || raw === '') return 0;
  const text = String(raw);
  if (text.length > MAX_CURSOR_LEN) throw new RangeError('cursor exceeds maximum length');
  try {
    const parsed = JSON.parse(Buffer.from(text, 'base64url').toString('utf8')) as { offset?: unknown };
    if (!Number.isInteger(parsed?.offset) || (parsed.offset as number) < 0) throw new RangeError('invalid cursor offset');
    return parsed.offset as number;
  } catch {
    throw new RangeError('invalid cursor');
  }
}

function modelArtifactItems(dataRoot: string, sub: string, model: ModelRow): ArtifactListItem[] {
  if (model.revision < 1) return [];
  const revDir = revisionDir(dataRoot, sub, model.model_id, model.revision);
  const stlFile = artifactPath(revDir, 'stl');
  if (!fs.existsSync(stlFile)) return [];
  const safeBase = model.title.replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'model';
  const stem = `${safeBase}-r${model.revision}`;
  const id = encodeURIComponent(model.model_id);
  const q = `?revision=${model.revision}`;
  const items: ArtifactListItem[] = [
    { name: `${stem}.stl`, type: 'model/stl', size: fs.statSync(stlFile).size, source: `${BASE}/models/${id}/artifacts/stl${q}` },
    { name: `${stem}.3mf`, type: 'model/3mf', source: `${BASE}/models/${id}/artifacts/3mf${q}` },
    { name: `${stem}.obj`, type: 'model/obj', source: `${BASE}/models/${id}/artifacts/obj${q}` },
  ];
  const stepFile = artifactPath(revDir, 'step');
  if (fs.existsSync(stepFile)) {
    items.push({ name: `${stem}.step`, type: 'model/step', size: fs.statSync(stepFile).size, source: `${BASE}/models/${id}/artifacts/step${q}` });
  }
  return items;
}

/** @description The model as the API returns it (a mesh base never carries its bytes). */
export function publicModel(model: ModelRow): Record<string, unknown> {
  const base = model.base.kind === 'mesh' ? { kind: 'mesh', bytes: model.base.bytes, sha256: model.base.sha256 } : model.base;
  const keys = ['step', 'stl', 'obj', 'mtl', '3mf', 'glb', 'usdz', 'svg-front', 'svg-top', 'svg-right', 'svg-iso', 'report'];
  const artifacts = model.revision > 0 ? Object.fromEntries(keys.map((k) => [k, `${BASE}/models/${model.model_id}/artifacts/${k}?revision=${model.revision}`])) : {};
  return { ...model, base, artifacts };
}

function sendDerivedMeshArtifact(res: Response, stlFile: string, model: ModelRow, revision: number, key: string, download: unknown): void {
  if (!fs.existsSync(stlFile)) { res.status(404).json({ error: 'artifact_not_found' }); return; }
  const safeBase = model.title.replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 60) || 'model';
  const fileStem = `${safeBase}-r${revision}`;
  res.setHeader('Cache-Control', 'private, no-store');
  res.type(download === '1' ? 'application/octet-stream' : DERIVED_MESH_TYPES[key]);
  if (download !== undefined || key === 'usdz') {
    res.setHeader('Content-Disposition', `${download !== undefined ? 'attachment' : 'inline'}; filename="${fileStem}.${key}"`);
  }
  if (key === 'mtl') { res.send(toMtl('cad_part_mat')); return; }
  const mesh = fromStl(new Uint8Array(fs.readFileSync(stlFile)));
  if (key === 'obj') { res.send(toObj(mesh, safeBase, `${fileStem}.mtl`)); return; }
  if (key === '3mf') { res.send(Buffer.from(to3mf(mesh, model.title))); return; }
  if (key === 'glb') { res.send(Buffer.from(toGlb(mesh, safeBase))); return; }
  res.send(Buffer.from(toUsdz(mesh, safeBase)));
}

function refuse(res: Response, error: unknown): boolean {
  if (error instanceof ContractError) { res.status(400).json({ error: 'invalid_input', field: error.field, message: error.message }); return true; }
  if (error instanceof RangeError) { res.status(400).json({ error: 'invalid_id', message: error.message }); return true; }
  return false;
}

function answer(res: Response, model: ModelRow, build: BuildOutcome, extra: Record<string, unknown> = {}): void {
  res.status(buildStatus(build)).json({ model: publicModel(model), build, ...extra });
}

function title(value: unknown, fallback: string): string {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
  return text || fallback;
}

/** Parse a feature body: either `{feature: {...}}` or the feature fields at the top level (tool calls). */
function featureBody(body: Record<string, unknown>): unknown {
  if (body.feature && typeof body.feature === 'object') return body.feature;
  const { modelId: _m, featureId: _f, ...rest } = body;
  return rest;
}

/**
 * @description Build the model router (mounted under the package's oidc mount).
 * @param deps - Pool, engine, data root, caller resolver.
 * @returns The router.
 */
export function createModelRoutes(deps: ModelRouteDeps): Router {
  const router = Router();
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: UPLOAD_LIMITS.meshBytes, files: 1 } });

  router.use((req: ModelRequest, res, next) => {
    const sub = deps.callerSub(req);
    if (!sub) { res.status(401).json({ error: 'not_authenticated' }); return; }
    req.cadSub = sub;
    next();
  });

  router.param('modelId', async (req: ModelRequest, res, next, value) => {
    try {
      const model = await getModel(deps.pool, req.cadSub as string, requireUuid(value));
      if (!model) { res.status(404).json({ error: 'model_not_found' }); return; }
      req.cadModel = model;
      next();
    } catch (error) {
      if (!refuse(res, error)) { logger.error({ err: error }, 'Load model failed'); res.status(500).json({ error: 'load_failed' }); }
    }
  });

  router.get('/models', async (req: ModelRequest, res) => {
    try { res.json({ models: (await listModels(deps.pool, req.cadSub as string)).map(publicModel) }); }
    catch (error) { logger.error({ err: error }, 'List models failed'); res.status(500).json({ error: 'list_failed' }); }
  });

  /** Remove a part whose creation did not complete: its row (revisions cascade) and its files. */
  async function discardCreated(sub: string, modelId: string): Promise<void> {
    try {
      await deleteModel(deps.pool, sub, modelId);
      fs.rmSync(modelDir(deps.dataRoot, sub, modelId), { recursive: true, force: true });
      logger.info({ modelId }, 'Discarded a part whose first build failed');
    } catch (error) { logger.error({ err: error, modelId }, 'Discarding a failed new part failed'); }
  }

  router.post('/models', async (req: ModelRequest, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    let createdId: string | null = null;
    try {
      const rawBase = body.base ?? { kind: 'box', sizeX: 40, sizeY: 40, sizeZ: 20 };
      let base = validateBase(rawBase);
      const features = body.features === undefined ? [] : validateFeatureList(body.features);
      const source = body.source && typeof body.source === 'object' && !Array.isArray(body.source) ? (body.source as Record<string, unknown>) : {};
      const settings = body.settings && typeof body.settings === 'object' && !Array.isArray(body.settings) ? (body.settings as Record<string, unknown>) : {};
      const stored = await createModel(deps.pool, req.cadSub as string, { title: title(body.title, 'Untitled part'), base: base.kind === 'mesh' ? { kind: 'mesh' } : base, features, source, settings });
      createdId = stored.model_id;
      let model = stored;
      if (base.kind === 'mesh') {
        base = storeMeshBase(deps.dataRoot, req.cadSub as string, stored.model_id, Buffer.from(String(base.stl), 'base64'));
        model = (await updateModel(deps.pool, req.cadSub as string, stored.model_id, { base })) ?? stored;
      }
      const built = await rebuildModel(deps, model);
      if (!built.build.ok) {
        await discardCreated(req.cadSub as string, stored.model_id);
        res.status(buildStatus(built.build)).json({ model: null, build: built.build });
        return;
      }
      res.status(201).json({ model: publicModel(built.model), build: built.build });
    } catch (error) {
      if (createdId) await discardCreated(req.cadSub as string, createdId);
      if (!refuse(res, error)) { logger.error({ err: error }, 'Create model failed'); res.status(500).json({ error: 'create_failed' }); }
    }
  });

  router.get('/models/:modelId', async (req: ModelRequest, res) => {
    const model = req.cadModel as ModelRow;
    try { res.json({ model: publicModel(model), revisions: await listRevisions(deps.pool, req.cadSub as string, model.model_id), engine: deps.engine.status() }); }
    catch (error) { logger.error({ err: error, modelId: model.model_id }, 'Read model failed'); res.status(500).json({ error: 'read_failed' }); }
  });

  router.patch('/models/:modelId', async (req: ModelRequest, res) => {
    const model = req.cadModel as ModelRow;
    const body = (req.body ?? {}) as Record<string, unknown>;
    try {
      const patch: { title?: string; base?: ModelRow['base']; settings?: Record<string, unknown> } = {};
      if (body.title !== undefined) patch.title = title(body.title, model.title);
      if (body.base !== undefined) {
        const base = validateBase(body.base);
        patch.base = base.kind === 'mesh' ? storeMeshBase(deps.dataRoot, req.cadSub as string, model.model_id, Buffer.from(String(base.stl), 'base64')) : base;
      }
      if (body.settings !== undefined) {
        if (!body.settings || typeof body.settings !== 'object' || Array.isArray(body.settings)) throw new ContractError('settings must be an object', 'settings');
        const settings = body.settings as Record<string, unknown>;
        if (settings.featureBudgetMs !== undefined) validateFeatureBudget(settings.featureBudgetMs);
        patch.settings = { ...model.settings, ...settings };
      }
      const updated = (await updateModel(deps.pool, req.cadSub as string, model.model_id, patch)) ?? model;
      if (patch.base === undefined && patch.settings === undefined) { res.json({ model: publicModel(updated), build: { ok: true, ms: 0 } }); return; }
      const built = await rebuildModel(deps, updated);
      answer(res, built.model, built.build);
    } catch (error) {
      if (!refuse(res, error)) { logger.error({ err: error, modelId: model.model_id }, 'Update model failed'); res.status(500).json({ error: 'update_failed' }); }
    }
  });

  router.delete('/models/:modelId', async (req: ModelRequest, res) => {
    const model = req.cadModel as ModelRow;
    try {
      await deleteModel(deps.pool, req.cadSub as string, model.model_id);
      fs.rmSync(modelDir(deps.dataRoot, req.cadSub as string, model.model_id), { recursive: true, force: true });
      res.json({ deleted: model.model_id });
    } catch (error) { logger.error({ err: error, modelId: model.model_id }, 'Delete model failed'); res.status(500).json({ error: 'delete_failed' }); }
  });

  /** Replace the feature list, then rebuild. */
  async function applyList(req: ModelRequest, res: Response, features: CadFeature[], extra: Record<string, unknown> = {}): Promise<void> {
    const model = req.cadModel as ModelRow;
    const updated = (await updateModel(deps.pool, req.cadSub as string, model.model_id, { features })) ?? model;
    const built = await rebuildModel(deps, updated);
    answer(res, built.model, built.build, extra);
  }

  router.post('/models/:modelId/features', async (req: ModelRequest, res) => {
    const model = req.cadModel as ModelRow;
    try {
      const feature = validateFeature(featureBody((req.body ?? {}) as Record<string, unknown>));
      if (model.features.some((f) => f.id === feature.id)) throw new ContractError(`feature id ${feature.id} already exists`, 'id');
      await applyList(req, res, [...model.features, feature], { feature });
    } catch (error) {
      if (!refuse(res, error)) { logger.error({ err: error, modelId: model.model_id }, 'Add feature failed'); res.status(500).json({ error: 'feature_failed' }); }
    }
  });

  router.put('/models/:modelId/features', async (req: ModelRequest, res) => {
    const model = req.cadModel as ModelRow;
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      await applyList(req, res, validateFeatureList(body.features));
    } catch (error) {
      if (!refuse(res, error)) { logger.error({ err: error, modelId: model.model_id }, 'Replace features failed'); res.status(500).json({ error: 'feature_failed' }); }
    }
  });

  router.patch('/models/:modelId/features/:featureId', async (req: ModelRequest, res) => {
    const model = req.cadModel as ModelRow;
    try {
      const index = model.features.findIndex((f) => f.id === req.params.featureId);
      if (index < 0) { res.status(404).json({ error: 'feature_not_found' }); return; }
      const current = model.features[index];
      const body = featureBody((req.body ?? {}) as Record<string, unknown>) as Record<string, unknown>;
      const merged = { ...current, ...body, params: body.params === undefined ? current.params : (body.params && typeof body.params === 'object' && body.merge !== false ? { ...current.params, ...(body.params as Record<string, unknown>) } : body.params) };
      delete (merged as Record<string, unknown>).merge;
      const feature = validateFeature(merged, current.id);
      const features = model.features.slice();
      features[index] = feature;
      await applyList(req, res, features, { feature });
    } catch (error) {
      if (!refuse(res, error)) { logger.error({ err: error, modelId: model.model_id }, 'Update feature failed'); res.status(500).json({ error: 'feature_failed' }); }
    }
  });

  router.delete('/models/:modelId/features/:featureId', async (req: ModelRequest, res) => {
    const model = req.cadModel as ModelRow;
    try {
      const features = model.features.filter((f) => f.id !== req.params.featureId);
      if (features.length === model.features.length) { res.status(404).json({ error: 'feature_not_found' }); return; }
      await applyList(req, res, features, { removed: req.params.featureId });
    } catch (error) {
      if (!refuse(res, error)) { logger.error({ err: error, modelId: model.model_id }, 'Remove feature failed'); res.status(500).json({ error: 'feature_failed' }); }
    }
  });

  router.post('/models/:modelId/features/:featureId/move', async (req: ModelRequest, res) => {
    const model = req.cadModel as ModelRow;
    try {
      const from = model.features.findIndex((f) => f.id === req.params.featureId);
      if (from < 0) { res.status(404).json({ error: 'feature_not_found' }); return; }
      const to = Number(((req.body ?? {}) as Record<string, unknown>).to);
      if (!Number.isInteger(to) || to < 0 || to >= model.features.length) throw new ContractError(`to must be an index 0..${model.features.length - 1}`, 'to');
      const features = model.features.slice();
      const [moved] = features.splice(from, 1);
      features.splice(to, 0, moved);
      await applyList(req, res, features, { moved: moved.id, to });
    } catch (error) {
      if (!refuse(res, error)) { logger.error({ err: error, modelId: model.model_id }, 'Move feature failed'); res.status(500).json({ error: 'feature_failed' }); }
    }
  });

  router.post('/models/:modelId/rebuild', async (req: ModelRequest, res) => {
    const built = await rebuildModel(deps, req.cadModel as ModelRow);
    answer(res, built.model, built.build);
  });

  /** Stop this part's running rebuild; the reply is the part as recorded (its last good revision). */
  router.post('/models/:modelId/cancel', async (req: ModelRequest, res) => {
    const model = req.cadModel as ModelRow;
    try {
      const stage = await cancelRebuild(deps, req.cadSub as string, model.model_id);
      const row = (await getModel(deps.pool, req.cadSub as string, model.model_id)) ?? model;
      res.json({ cancelled: stage !== null, stage, lastGoodRevision: row.revision, model: publicModel(row) });
    } catch (error) { logger.error({ err: error, modelId: model.model_id }, 'Cancel rebuild failed'); res.status(500).json({ error: 'cancel_failed' }); }
  });

  router.post('/models/:modelId/restore', async (req: ModelRequest, res) => {
    const model = req.cadModel as ModelRow;
    try {
      const revision = Number(((req.body ?? {}) as Record<string, unknown>).revision);
      if (!Number.isInteger(revision) || revision < 1) throw new ContractError('revision must be a built revision number', 'revision');
      const row = await getRevision(deps.pool, req.cadSub as string, model.model_id, revision);
      if (!row) { res.status(404).json({ error: 'revision_not_found' }); return; }
      await applyList(req, res, validateFeatureList(row.features), { restoredFrom: revision });
    } catch (error) {
      if (!refuse(res, error)) { logger.error({ err: error, modelId: model.model_id }, 'Restore failed'); res.status(500).json({ error: 'restore_failed' }); }
    }
  });

  router.post('/models/:modelId/base/mesh', upload.single('stl'), async (req: ModelRequest, res) => {
    const model = req.cadModel as ModelRow;
    try {
      if (!req.file || !req.file.buffer.length) { res.status(400).json({ error: 'no_stl' }); return; }
      const base = storeMeshBase(deps.dataRoot, req.cadSub as string, model.model_id, req.file.buffer);
      const updated = (await updateModel(deps.pool, req.cadSub as string, model.model_id, { base })) ?? model;
      const built = await rebuildModel(deps, updated);
      answer(res, built.model, built.build);
    } catch (error) {
      if (!refuse(res, error)) { logger.error({ err: error, modelId: model.model_id }, 'Mesh base upload failed'); res.status(500).json({ error: 'mesh_failed' }); }
    }
  });

  router.get('/artifacts', async (req: ModelRequest, res: Response) => {
    try {
      const offset = parseArtifactCursor(req.query?.cursor);
      const models = await listModels(deps.pool, req.cadSub as string);
      const all: ArtifactListItem[] = [];
      for (const model of models) all.push(...modelArtifactItems(deps.dataRoot, req.cadSub as string, model));
      const items = all.slice(offset, offset + ARTIFACTS_PAGE_SIZE);
      const nextOffset = offset + items.length;
      const nextCursor = nextOffset < all.length ? Buffer.from(JSON.stringify({ offset: nextOffset }), 'utf8').toString('base64url') : null;
      res.setHeader('Cache-Control', 'private, no-store');
      res.json({ items, folders: [], nextCursor });
    } catch (error) {
      if (error instanceof RangeError) { res.status(400).json({ error: 'invalid_cursor', message: error.message }); return; }
      logger.error({ err: error }, 'Artifact listing failed');
      res.status(500).json({ error: 'artifacts_list_failed' });
    }
  });

  router.get('/models/:modelId/artifacts/:key', (req: ModelRequest, res) => {
    const model = req.cadModel as ModelRow;
    const key = req.params.key;
    const derived = Object.prototype.hasOwnProperty.call(DERIVED_MESH_TYPES, key);
    if (!isArtifactKey(key) && !derived) { res.status(404).json({ error: 'unknown_artifact' }); return; }
    const revision = req.query.revision === undefined ? model.revision : Number(req.query.revision);
    if (!Number.isInteger(revision) || revision < 1 || revision > model.revision) { res.status(404).json({ error: 'revision_not_found' }); return; }
    const revDir = revisionDir(deps.dataRoot, req.cadSub as string, model.model_id, revision);
    const file = artifactPath(revDir, derived ? 'stl' : key as ArtifactKey);
    const binary = req.query.download === '1';
    if (binary && req.method === 'HEAD') {
      const saved = fs.statSync(file, { throwIfNoEntry: false });
      if (!saved?.isFile() || !saved.size) { res.status(404).json({ error: 'artifact_not_found' }); return; }
      res.setHeader('Cache-Control', 'private, no-store');
      res.type('application/octet-stream').end();
      return;
    }
    if (derived) {
      sendDerivedMeshArtifact(res, file, model, revision, key, req.query.download);
      return;
    }
    if (!fs.existsSync(file)) { res.status(404).json({ error: 'artifact_not_found' }); return; }
    res.setHeader('Cache-Control', 'private, no-store');
    res.type(binary ? 'application/octet-stream' : ARTIFACT_TYPES[key as ArtifactKey]);
    if (req.query.download !== undefined) res.setHeader('Content-Disposition', `attachment; filename="${model.title.replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 60) || 'model'}-r${revision}.${key.startsWith('svg') ? 'svg' : key === 'report' ? 'json' : key}"`);
    res.sendFile(file);
  });

  return router;
}
