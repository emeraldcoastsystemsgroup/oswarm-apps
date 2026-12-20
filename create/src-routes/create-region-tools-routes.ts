/**
 * Owner-scoped active region session handoff and region-to-mask routes
 * (CREATE-TOOL-CREATE-27: Selections as a tool).
 *
 * Keeps the drawn on-screen region outline strictly owner-scoped and out of the
 * passive read-only surface bridge, while letting the concierge read the exact
 * outline via GET /projects/:id/active-region and apply it non-destructively via
 * approval-held POST /projects/:id/mask-region matching Mask from selected region.
 *
 */
import { type RequestHandler, type Router } from 'express';
import { ProjectError, PROJECT_ASSET_PREFIX, type ProjectContext, type ProjectDocument, type ProjectOwner } from './create-project-types';
import { baseRevision, exactFields, loadProjectAgent, projectId, projectInput, type ProjectValidator } from './create-project-validation';
import { requireProjectAccess } from './create-project-authorization';
import type { CreateProjectStore } from './create-project-store';

export interface RegionRoutesEnv {
  ctx: ProjectContext;
  store: CreateProjectStore;
  validator: Promise<ProjectValidator>;
  dataRoot: string;
  activeRegions?: Map<string, Record<string, unknown>>;
}

export interface RegionRoutesHelpers {
  admit: (action: 'view' | 'read' | 'create' | 'change' | 'delete' | 'export' | 'generate') => RequestHandler;
  handler: (action: 'view' | 'read' | 'create' | 'change' | 'delete' | 'export' | 'generate', fn: (req: any, res: any, owner: ProjectOwner) => Promise<void>) => RequestHandler;
  bodyParser: RequestHandler;
  readAssetRgba: (owner: ProjectOwner, assetUuid: string) => Promise<{ data: Uint8Array; width: number; height: number }>;
  reason: (error: unknown) => string | undefined;
}

const MAX_ACTIVE_REGIONS = 128;
const SELECT_MODES = ['subject', 'point', 'box', 'ellipse', 'lasso', 'whole'] as const;
const MASK_ACTIONS = ['replace', 'add', 'subtract', 'intersect'] as const;

function parsePoint(raw: unknown, maxCoord: number, label: string): { x: number; y: number } {
  exactFields(raw, ['x', 'y']);
  const { x, y } = raw;
  if (typeof x !== 'number' || !Number.isFinite(x) || x < 0 || x > maxCoord || typeof y !== 'number' || !Number.isFinite(y) || y < 0 || y > maxCoord) {
    throw new ProjectError(400, 'invalid_project_document', `${label} x and y must be between 0 and ${maxCoord}`);
  }
  return { x, y };
}

function parseBounds(raw: unknown, maxCoord: number): { x: number; y: number; w: number; h: number } {
  exactFields(raw, ['x', 'y', 'w', 'h']);
  const { x, y, w, h } = raw;
  if ([x, y, w, h].some(v => typeof v !== 'number' || !Number.isFinite(v))
    || (x as number) < 0 || (y as number) < 0 || (w as number) <= 0 || (h as number) <= 0
    || (x as number) > maxCoord || (y as number) > maxCoord || (w as number) > maxCoord || (h as number) > maxCoord) {
    throw new ProjectError(400, 'invalid_project_document', `Selection bounds x, y, w, h must be within 0..${maxCoord}`);
  }
  return { x: x as number, y: y as number, w: w as number, h: h as number };
}

/** Validate shared selection arguments (subject, point, box, ellipse, lasso, whole) before any DB work. */
export function parseSelectRegionArgs(body: Record<string, unknown>, allowOptionalMode = false) {
  const mode = body.mode === undefined ? (allowOptionalMode ? undefined : 'subject') : String(body.mode);
  if (mode !== undefined && !(SELECT_MODES as readonly string[]).includes(mode)) {
    throw new ProjectError(400, 'invalid_project_document', 'Selection mode must be subject, point, box, ellipse, lasso, or whole');
  }
  if (body.layerId !== undefined && (typeof body.layerId !== 'string' || !body.layerId.trim() || body.layerId.length > 100)) {
    throw new ProjectError(400, 'invalid_project_document', 'Layer id must be 1 to 100 characters');
  }
  if (body.tolerance !== undefined && (typeof body.tolerance !== 'number' || !Number.isFinite(body.tolerance) || body.tolerance < 1 || body.tolerance > 100)) {
    throw new ProjectError(400, 'invalid_project_document', 'Tolerance must be between 1 and 100');
  }
  if (body.normalized !== undefined && typeof body.normalized !== 'boolean') {
    throw new ProjectError(400, 'invalid_project_document', 'normalized must be a boolean');
  }
  const normalized = Boolean(body.normalized), maxCoord = normalized ? 1 : 8192;
  if (mode === 'point') parsePoint({ x: body.x, y: body.y }, maxCoord, 'Point');
  const bounds = (mode === 'box' || mode === 'ellipse') ? parseBounds(body.bounds, maxCoord) : undefined;
  let points: Array<{ x: number; y: number }> | undefined;
  if (mode === 'lasso' || (mode === undefined && body.points !== undefined)) {
    if (!Array.isArray(body.points) || body.points.length < 3 || body.points.length > 256) {
      throw new ProjectError(400, 'invalid_project_document', 'Lasso selection requires 3 to 256 points');
    }
    points = body.points.map(pt => parsePoint(pt, maxCoord, 'Lasso point'));
  }
  return {
    layerId: body.layerId as string | undefined, mode, bounds, points,
    x: body.x as number | undefined, y: body.y as number | undefined,
    normalized, tolerance: body.tolerance as number | undefined,
  };
}

/** Validate POST /projects/:id/mask-region payload before any persistence query. */
export function parseMaskRegionOptions(body: Record<string, unknown>) {
  exactFields(body, ['id', 'layerId', 'baseRevision', 'useActiveRegion', 'mode', 'bounds', 'points', 'x', 'y', 'normalized', 'tolerance', 'action', 'feather', 'inverted']);
  const expectedRev = body.baseRevision === undefined ? undefined : baseRevision(body.baseRevision);
  if (body.useActiveRegion !== undefined && typeof body.useActiveRegion !== 'boolean') {
    throw new ProjectError(400, 'invalid_project_document', 'useActiveRegion must be a boolean');
  }
  const action = body.action === undefined ? 'replace' : String(body.action);
  if (!(MASK_ACTIONS as readonly string[]).includes(action)) {
    throw new ProjectError(400, 'invalid_project_document', 'Mask action must be replace, add, subtract, or intersect');
  }
  if (body.feather !== undefined && (typeof body.feather !== 'number' || !Number.isFinite(body.feather) || body.feather < 0 || body.feather > 64)) {
    throw new ProjectError(400, 'invalid_project_document', 'Mask feather must be between 0 and 64');
  }
  if (body.inverted !== undefined && typeof body.inverted !== 'boolean') {
    throw new ProjectError(400, 'invalid_project_document', 'inverted must be a boolean');
  }
  const sel = parseSelectRegionArgs(body, true);
  return {
    ...sel, expectedRev, action,
    useActiveRegion: body.useActiveRegion !== undefined ? Boolean(body.useActiveRegion) : (!sel.mode && !sel.points),
    feather: body.feather as number | undefined,
    inverted: body.inverted as boolean | undefined,
  };
}

export function ownerRegionKey(owner: ProjectOwner, id: string): string {
  return `${owner.issuer}\0${owner.sub}\0${id}`;
}

function storeActiveRegion(map: Map<string, Record<string, unknown>>, key: string, selection: Record<string, unknown>): void {
  map.delete(key);
  map.set(key, selection);
  while (map.size > MAX_ACTIVE_REGIONS) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
}

/** Register owner-scoped /projects/:id/active-region and /projects/:id/mask-region routes. */
export function registerRegionToolRoutes(router: Router, env: RegionRoutesEnv, h: RegionRoutesHelpers, packageDir: string): void {
  const agent = loadProjectAgent(packageDir);
  const activeRegions = env.activeRegions ?? new Map<string, Record<string, unknown>>();

  router.put('/projects/:id/active-region', h.admit('read'), h.bodyParser, h.handler('read', async (req, res, owner) => {
    const id = projectId(req.params.id);
    const body = req.body ?? {};
    exactFields(body, ['selection']);
    const current = await env.store.get(owner, id);
    const tools = await agent;
    let resolved;
    try { resolved = tools.resolveSelection(current.document, body.selection); }
    catch (error) { throw new ProjectError(400, 'invalid_project_document', h.reason(error)); }
    storeActiveRegion(activeRegions, ownerRegionKey(owner, id), resolved.selection);
    res.json({ active: true, ready: true, projectId: id, revision: current.revision, layerId: resolved.layer.id, summary: tools.selectionSummary(resolved.selection) });
  }));

  router.get('/projects/:id/active-region', h.admit('read'), h.handler('read', async (req, res, owner) => {
    const id = projectId(req.params.id);
    const current = await env.store.get(owner, id);
    const saved = activeRegions.get(ownerRegionKey(owner, id));
    if (!saved) { res.json({ active: false, ready: false, projectId: id, revision: current.revision, selection: null }); return; }
    const tools = await agent;
    try {
      const resolved = tools.resolveSelection(current.document, saved);
      res.json({ active: true, ready: true, projectId: id, revision: current.revision, layerId: resolved.layer.id, summary: tools.selectionSummary(resolved.selection), selection: resolved.selection });
    } catch (error) {
      res.json({ active: true, ready: false, projectId: id, revision: current.revision, issue: h.reason(error) ?? 'Selection is stale', selection: null });
    }
  }));

  router.delete('/projects/:id/active-region', h.admit('read'), h.handler('read', async (req, res, owner) => {
    const id = projectId(req.params.id);
    await env.store.get(owner, id);
    activeRegions.delete(ownerRegionKey(owner, id));
    res.json({ active: false, projectId: id });
  }));

  router.post('/projects/:id/mask-region', h.admit('read'), h.admit('change'), h.bodyParser, h.handler('change', async (req, res, owner) => {
    const body = req.body ?? {};
    const id = projectId(req.params.id);
    if (body.id !== undefined && projectId(body.id) !== id) throw new ProjectError(400, 'invalid_project_id');
    const opts = parseMaskRegionOptions(body);
    await requireProjectAccess(env.ctx, 'read', owner);
    const current = await env.store.get(owner, id);
    if (opts.expectedRev !== undefined && current.revision !== opts.expectedRev) throw new ProjectError(409, 'project_revision_conflict');
    const tools = await agent;
    let selection: Record<string, unknown>;
    if (opts.useActiveRegion && !opts.mode && !opts.points) {
      const saved = activeRegions.get(ownerRegionKey(owner, id));
      if (!saved) throw new ProjectError(400, 'no_active_region', 'Draw a region on the image first, or provide mode/bounds/points');
      selection = saved;
    } else {
      const mode = opts.mode ?? 'lasso';
      let rgba: Uint8Array | null = null, rw = 0, rh = 0;
      if (mode === 'subject' || mode === 'point') {
        let resolved;
        try { resolved = tools.resolveBackgroundLayer(current.document, opts.layerId); }
        catch (error) { throw new ProjectError(400, 'invalid_project_document', h.reason(error)); }
        if (!resolved.asset.src.startsWith(PROJECT_ASSET_PREFIX)) throw new ProjectError(400, 'invalid_project_asset');
        const decoded = await h.readAssetRgba(owner, projectId(resolved.asset.src.slice(PROJECT_ASSET_PREFIX.length)));
        rgba = decoded.data; rw = decoded.width; rh = decoded.height;
      }
      try {
        selection = tools.selectRegionForAgent(current.document, opts.layerId, rgba, rw, rh, { ...opts, mode }).selection;
      } catch (error) { throw new ProjectError(400, 'invalid_project_document', h.reason(error)); }
    }
    let result;
    try { result = tools.maskRegionForAgent(current.document, opts.layerId, selection, { action: opts.action, feather: opts.feather, inverted: opts.inverted }); }
    catch (error) { throw new ProjectError(400, 'invalid_project_document', h.reason(error)); }
    const input = projectInput({ title: String(result.document.name ?? current.title), document: result.document }, await env.validator);
    const project = await env.store.save(owner, id, opts.expectedRev ?? current.revision, input, async () => {
      await requireProjectAccess(env.ctx, 'read', owner); await requireProjectAccess(env.ctx, 'change', owner);
    });
    res.status(201).json({ project, layerId: result.layerId, action: result.action, pointsCount: result.pointsCount, feather: result.feather, inverted: result.inverted });
  }));
}
