import { Router, json, type Request, type Response, type NextFunction, type RequestHandler } from 'express';
import multer from 'multer';
import sharp from 'sharp';
import { AsyncResource } from 'node:async_hooks';
import { resolve } from 'node:path';
import { ProjectError, PROJECT_ASSET_PREFIX, PROJECT_LIMITS, type ProjectContext, type ProjectOwner } from './create-project-types';
import { projectId, baseRevision, exactFields, projectInput, validateDocument, loadProjectValidator, loadProjectAgent, type ProjectValidator } from './create-project-validation';
import { parseExportImageOptions, renderProjectRaster, type ExportImageOptions } from './create-raster-export';
import { parseSelectRegionArgs, registerRegionToolRoutes } from './create-region-tools-routes';
import { registerFontRoutes } from './create-font-routes';
import { registerStockRoutes } from './create-stock-routes';
import { registerVisualInspectRoutes } from './create-visual-inspect-routes';
import { CreateProjectStore } from './create-project-store';
import { registerCreateProjectAuthorization, requireProjectAccess, projectPermissions, type ProjectAction } from './create-project-authorization';
import { projectAssetRoot, saveProjectImage, readProjectImage, removeProjectImage } from './create-project-assets';
import { registerBrandKitRoutes, requireBrandAccess, loadBrandModule } from './create-brand-kit-routes';
import { CreateBrandKitStore } from './create-brand-kit-store';
import { registerPsdRoutes } from './create-psd-routes';
import { registerRegionEditRoutes, type RegionEditDependencies, type RegionEditSettings } from './create-region-edit-routes';

interface RouteEnvironment { ctx: ProjectContext; store: CreateProjectStore; validator: Promise<ProjectValidator>; dataRoot: string }
type ProjectWork = (req: Request, res: Response, owner: ProjectOwner) => Promise<void>;
const bodyParser = json({ limit: PROJECT_LIMITS.documentBytes + 4096, strict: true });

/** Personal projects never accept a caller-selected shared tenant or owner scope. */
function personalOnly(req: Request): void {
  if (Object.keys(req.query).some(key => /tenant|owner|issuer|subject/i.test(key))
    || req.header('x-oshal-tenant-id') || req.header('x-tenant-id')) throw new ProjectError(400, 'project_personal_scope_only');
}

function sendError(res: Response, error: unknown): void {
  if (res.headersSent) return;
  const typed = error instanceof ProjectError ? error : null;
  res.status(typed?.status ?? 503).json(typed?.detail ? { error: typed.code, detail: typed.detail } : { error: typed?.code ?? 'project_service_unavailable' });
}
/** The editor validator's own sentence ("Use a hex color or transparent"), so a concierge can correct its next call; nothing else is repeated. */
function reason(error: unknown): string | undefined {
  return error instanceof TypeError ? error.message.slice(0, 200) : undefined;
}

/** Authorize before decoding request bodies or doing any persistence work. */
function admit(env: RouteEnvironment, action: ProjectAction): RequestHandler {
  return (req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    Promise.resolve().then(() => { if (typeof env.ctx.pool?.connect !== 'function') throw new ProjectError(503, 'project_store_unavailable'); personalOnly(req); }).then(() => requireProjectAccess(env.ctx, action))
      .then(() => next()).catch(error => sendError(res, error));
  };
}

function handler(env: RouteEnvironment, action: ProjectAction, work: ProjectWork): RequestHandler {
  return (req, res) => {
    requireProjectAccess(env.ctx, action).then(owner => work(req, res, owner)).catch(error => sendError(res, error));
  };
}
function confirm(env: RouteEnvironment, action: ProjectAction, owner: ProjectOwner): () => Promise<void> {
  return async () => { await requireProjectAccess(env.ctx, action, owner); };
}

/** Lists expose metadata only; document and history reads require the current owner's read permission. */
function projectReads(router: Router, env: RouteEnvironment): void {
  router.get('/home-summary', admit(env, 'read'), handler(env, 'read', async (_req, res, owner) => {
    const result = await env.store.summary(owner); await confirm(env, 'read', owner)();
    res.json({ items: result.projects.map(project => ({ text: project.title, detail: `Layered image · updated ${project.updatedAt}`,
      actions: [{ tool: 'create-editor', query: `project=${project.id}` }] })), metrics: [{ label: 'Image projects', value: String(result.count) }] });
  }));
  router.get('/projects', admit(env, 'read'), handler(env, 'read', async (_req, res, owner) => {
    const projects = await env.store.list(owner); await confirm(env, 'read', owner)(); res.json({ projects });
  }));
  router.get('/projects/:id', admit(env, 'read'), handler(env, 'read', async (req, res, owner) => {
    const project = await env.store.get(owner, projectId(req.params.id)); await confirm(env, 'read', owner)(); res.json({ project });
  }));
  router.get('/projects/:id/revisions', admit(env, 'read'), handler(env, 'read', async (req, res, owner) => {
    const revisions = await env.store.revisions(owner, projectId(req.params.id)); await confirm(env, 'read', owner)(); res.json({ revisions });
  }));
  router.get('/projects/:id/revisions/:revision', admit(env, 'read'), handler(env, 'read', async (req, res, owner) => {
    const number = typeof req.params.revision === 'string' && /^\d+$/.test(req.params.revision) ? Number(req.params.revision) : NaN;
    const project = await env.store.get(owner, projectId(req.params.id), baseRevision(number)); await confirm(env, 'read', owner)(); res.json({ project });
  }));
  router.get('/projects/:id/export', admit(env, 'export'), handler(env, 'export', async (req, res, owner) => {
    const project = await env.store.get(owner, projectId(req.params.id)); await confirm(env, 'export', owner)(); res.json({ document: project.document });
  }));
}

/** Save/delete reject stale base revisions while holding the exact project row lock. */
function projectWrites(router: Router, env: RouteEnvironment): void {
  const agent = loadProjectAgent(env.ctx.appPackageDir ?? resolve(__dirname, '..'));
  router.get('/editing-contract', admit(env, 'view'), handler(env, 'view', async (_req, res) => {
    res.json((await agent).editingContract());
  }));
  router.post('/agent-projects', admit(env, 'create'), bodyParser, handler(env, 'create', async (req, res, owner) => {
    exactFields(req.body, ['title', 'width', 'height', 'background', 'operations']);
    if (Buffer.byteLength(JSON.stringify(req.body)) > 16384) throw new ProjectError(413, 'project_operations_too_large');
    const { operations, ...blank } = req.body;
    let document;
    try { const tools = await agent; document = tools.blankProject(blank); if (operations !== undefined) document = tools.applyAgentOperations(document, operations); }
    catch (error) { throw new ProjectError(400, 'invalid_project_document', reason(error)); }
    const input = projectInput({ title: req.body.title, document }, await env.validator);
    const project = await env.store.create(owner, input, confirm(env, 'create', owner)); res.status(201).json({ project });
  }));
  router.post('/projects/:id/operations', admit(env, 'change'), admit(env, 'read'), bodyParser, handler(env, 'change', async (req, res, owner) => {
    exactFields(req.body, ['id', 'baseRevision', 'operations']);
    const id = projectId(req.params.id), expected = baseRevision(req.body.baseRevision);
    if (req.body.id !== undefined && projectId(req.body.id) !== id) throw new ProjectError(400, 'invalid_project_id');
    if (Buffer.byteLength(JSON.stringify(req.body)) > 16384) throw new ProjectError(413, 'project_operations_too_large');
    await requireProjectAccess(env.ctx, 'read', owner);
    const current = await env.store.get(owner, id);
    if (current.revision !== expected) throw new ProjectError(409, 'project_revision_conflict');
    let document; try { document = (await agent).applyAgentOperations(current.document, req.body.operations); }
    catch (error) { throw new ProjectError(400, 'invalid_project_operations', reason(error)); }
    const input = projectInput({ title: document.name, document }, await env.validator);
    const project = await env.store.save(owner, id, expected, input, async () => {
      await requireProjectAccess(env.ctx, 'read', owner); await requireProjectAccess(env.ctx, 'change', owner);
    });
    res.status(201).json({ project });
  }));
  router.post('/projects', admit(env, 'create'), bodyParser, handler(env, 'create', async (req, res, owner) => {
    const input = projectInput(req.body, await env.validator);
    const project = await env.store.create(owner, input, confirm(env, 'create', owner)); res.status(201).json({ project });
  }));
  router.post('/projects/:id/revisions', admit(env, 'change'), bodyParser, handler(env, 'change', async (req, res, owner) => {
    const input = projectInput(req.body, await env.validator, true);
    const project = await env.store.save(owner, projectId(req.params.id), baseRevision(req.body.baseRevision), input, confirm(env, 'change', owner)); res.status(201).json({ project });
  }));
  router.delete('/projects/:id', admit(env, 'delete'), bodyParser, handler(env, 'delete', async (req, res, owner) => {
    const id = projectId(req.params.id);
    exactFields(req.body, ['id', 'baseRevision']);
    if (req.body.id !== undefined && projectId(req.body.id) !== id) throw new ProjectError(400, 'invalid_project_id');
    await env.store.delete(owner, id, baseRevision(req.body.baseRevision), confirm(env, 'delete', owner)); res.status(204).end();
  }));
}

function projectParityWrites(router: Router, env: RouteEnvironment): void {
  const pkgDir = env.ctx.appPackageDir ?? resolve(__dirname, '..');
  const brandStore = new CreateBrandKitStore(env.store);
  const brandModule = loadBrandModule(pkgDir);
  const admitBrandRead: RequestHandler = (_req, res, next) => {
    requireBrandAccess(env.ctx, 'read').then(() => next()).catch(error => sendError(res, error));
  };
  router.post('/projects/:id/revisions/restore', admit(env, 'change'), admit(env, 'read'), bodyParser, handler(env, 'change', async (req, res, owner) => {
    const body = req.body ?? {};
    exactFields(body, ['id', 'revision', 'baseRevision']);
    const id = projectId(req.params.id);
    if (body.id !== undefined && projectId(body.id) !== id) throw new ProjectError(400, 'invalid_project_id');
    const target = body.revision === undefined ? undefined : baseRevision(body.revision);
    const expected = body.baseRevision === undefined ? undefined : baseRevision(body.baseRevision);
    await requireProjectAccess(env.ctx, 'read', owner);
    const validate = await env.validator;
    const restored = await env.store.restoreRevision(owner, id, target, expected,
      doc => validateDocument(doc, validate),
      async () => { await requireProjectAccess(env.ctx, 'read', owner); await requireProjectAccess(env.ctx, 'change', owner); });
    res.status(201).json(restored);
  }));
  router.post('/projects/:id/apply-brand', admit(env, 'change'), admit(env, 'read'), admitBrandRead, bodyParser, handler(env, 'change', async (req, res, owner) => {
    const body = req.body ?? {};
    exactFields(body, ['id', 'baseRevision']);
    const id = projectId(req.params.id);
    if (body.id !== undefined && projectId(body.id) !== id) throw new ProjectError(400, 'invalid_project_id');
    const expected = body.baseRevision === undefined ? undefined : baseRevision(body.baseRevision);
    await requireProjectAccess(env.ctx, 'read', owner); await requireBrandAccess(env.ctx, 'read', owner);
    const brandRecord = await brandStore.get(owner);
    if (!brandRecord) throw new ProjectError(404, 'brand_kit_not_found', 'Save a brand kit before applying it to a project');
    const current = await env.store.get(owner, id);
    if (expected !== undefined && current.revision !== expected) throw new ProjectError(409, 'project_revision_conflict');
    const { applyBrandToProject } = await brandModule;
    let applied;
    try { applied = applyBrandToProject(current.document, brandRecord.kit); }
    catch (error) { throw new ProjectError(400, 'invalid_project_document', reason(error)); }
    const input = projectInput({ title: String(applied.project.name ?? current.title), document: applied.project }, await env.validator);
    const project = await env.store.save(owner, id, current.revision, input, async () => {
      await requireProjectAccess(env.ctx, 'read', owner); await requireProjectAccess(env.ctx, 'change', owner); await requireBrandAccess(env.ctx, 'read', owner);
    });
    res.status(201).json({ project, changes: applied.changes, brandKitRevision: brandRecord.revision });
  }));
}

function projectResizeRoute(router: Router, env: RouteEnvironment): void {
  const agent = loadProjectAgent(env.ctx.appPackageDir ?? resolve(__dirname, '..'));
  router.post('/projects/:id/resize-formats', admit(env, 'create'), admit(env, 'read'), bodyParser, handler(env, 'create', async (req, res, owner) => {
    const body = req.body ?? {};
    exactFields(body, ['id', 'formats']);
    const id = projectId(req.params.id);
    if (body.id !== undefined && projectId(body.id) !== id) throw new ProjectError(400, 'invalid_project_id');
    if (!Array.isArray(body.formats) || body.formats.length < 1 || body.formats.length > 8) {
      throw new ProjectError(400, 'invalid_resize_formats', 'Choose 1 to 8 target formats');
    }
    await requireProjectAccess(env.ctx, 'read', owner);
    const current = await env.store.get(owner, id);
    let documents;
    try { documents = (await agent).resizeFormatsForAgent(current.document, body.formats); }
    catch (error) { throw new ProjectError(400, 'invalid_resize_formats', reason(error)); }
    const validate = await env.validator;
    const inputs = documents.map(document => projectInput({ title: String(document.name ?? current.title), document }, validate));
    const projects = [];
    for (const input of inputs) {
      projects.push(await env.store.create(owner, input, async () => {
        await requireProjectAccess(env.ctx, 'read', owner); await requireProjectAccess(env.ctx, 'create', owner);
      }));
    }
    res.status(201).json({ sourceProjectId: id, projects });
  }));
}

function projectTemplateRoutes(router: Router, env: RouteEnvironment): void {
  const agent = loadProjectAgent(env.ctx.appPackageDir ?? resolve(__dirname, '..'));
  const brandStore = new CreateBrandKitStore(env.store);
  router.get('/templates', admit(env, 'view'), handler(env, 'view', async (_req, res) => {
    const templates = (await agent).listTemplatesForAgent();
    res.json({ templates, count: templates.length });
  }));
  router.post('/templates/:id/projects', admit(env, 'create'), bodyParser, handler(env, 'create', async (req, res, owner) => {
    const body = req.body ?? {};
    exactFields(body, ['id', 'title', 'applyBrand']);
    const templateId = String(req.params.id ?? '');
    if (body.id !== undefined && body.id !== templateId) throw new ProjectError(400, 'invalid_template_id');
    if (body.applyBrand !== undefined && typeof body.applyBrand !== 'boolean') throw new ProjectError(400, 'invalid_template_options');
    if (body.title !== undefined && (typeof body.title !== 'string' || !body.title.trim() || body.title.trim().length > PROJECT_LIMITS.title)) {
      throw new ProjectError(400, 'invalid_project_title');
    }
    const tools = await agent;
    if (!tools.listTemplatesForAgent().some(item => item.id === templateId)) throw new ProjectError(400, 'invalid_template_id', 'Choose an available image template');
    const applyBrand = body.applyBrand !== false;
    let brandRecord: { kit: unknown; revision: number } | null = null;
    if (applyBrand) {
      try { await requireBrandAccess(env.ctx, 'read', owner); brandRecord = await brandStore.get(owner); }
      catch { brandRecord = null; }
    }
    let document;
    try { document = tools.templateProjectForAgent(templateId, { title: body.title as string | undefined, applyBrand, brandKit: brandRecord?.kit }); }
    catch (error) { throw new ProjectError(400, 'invalid_project_document', reason(error)); }
    const input = projectInput({ title: String(document.name), document }, await env.validator);
    const project = await env.store.create(owner, input, confirm(env, 'create', owner));
    res.status(201).json({ project, templateId, branded: Boolean(applyBrand && brandRecord?.kit), brandKitRevision: brandRecord?.revision ?? null });
  }));
}

function parsePlaceImageOptions(body: Record<string, unknown>) {
  exactFields(body, ['id', 'baseRevision', 'assetId', 'name', 'x', 'y', 'w', 'h', 'opacity', 'fit']);
  const assetId = projectId(body.assetId);
  const expectedRev = body.baseRevision === undefined ? undefined : baseRevision(body.baseRevision);
  if (body.name !== undefined && (typeof body.name !== 'string' || !body.name.trim() || body.name.trim().length > 120)) {
    throw new ProjectError(400, 'invalid_project_document', 'Layer name must be 1 to 120 characters');
  }
  if (body.fit !== undefined && !['contain', 'cover', 'natural'].includes(String(body.fit))) {
    throw new ProjectError(400, 'invalid_project_document', 'Fit mode must be contain, cover, or natural');
  }
  for (const [k, min, max] of [['x', -8192, 8192], ['y', -8192, 8192], ['w', 1, 8192], ['h', 1, 8192], ['opacity', 0, 1]] as const) {
    if (body[k] !== undefined && (typeof body[k] !== 'number' || !Number.isFinite(body[k]) || (body[k] as number) < min || (body[k] as number) > max)) {
      throw new ProjectError(400, 'invalid_project_document', `${k} is out of range`);
    }
  }
  return {
    assetId, expectedRev,
    options: {
      name: body.name as string | undefined, fit: body.fit as string | undefined,
      x: body.x as number | undefined, y: body.y as number | undefined,
      w: body.w as number | undefined, h: body.h as number | undefined,
      opacity: body.opacity as number | undefined,
    },
  };
}

function projectPlaceImageRoute(router: Router, env: RouteEnvironment): void {
  const agent = loadProjectAgent(env.ctx.appPackageDir ?? resolve(__dirname, '..'));
  router.post('/projects/:id/place-image', admit(env, 'read'), admit(env, 'change'), bodyParser, handler(env, 'change', async (req, res, owner) => {
    const body = req.body ?? {};
    const id = projectId(req.params.id);
    if (body.id !== undefined && projectId(body.id) !== id) throw new ProjectError(400, 'invalid_project_id');
    const { assetId, expectedRev, options } = parsePlaceImageOptions(body);
    await requireProjectAccess(env.ctx, 'read', owner);
    const current = await env.store.get(owner, id);
    if (expectedRev !== undefined && current.revision !== expectedRev) throw new ProjectError(409, 'project_revision_conflict');
    const ownedAsset = await env.store.getAsset(owner, assetId);
    let placed;
    try { placed = (await agent).placeOwnedImageForAgent(current.document, ownedAsset, options); }
    catch (error) { throw new ProjectError(400, 'invalid_project_document', reason(error)); }
    const input = projectInput({ title: String(placed.document.name ?? current.title), document: placed.document }, await env.validator);
    const project = await env.store.save(owner, id, expectedRev ?? current.revision, input, async () => {
      await requireProjectAccess(env.ctx, 'read', owner); await requireProjectAccess(env.ctx, 'change', owner);
    });
    res.status(201).json({ project, layerId: placed.layerId, assetId: ownedAsset.id, assetKey: placed.assetKey });
  }));
}

function projectFileRoutes(router: Router, env: RouteEnvironment): void {
  const agent = loadProjectAgent(env.ctx.appPackageDir ?? resolve(__dirname, '..'));
  router.post('/projects/import', admit(env, 'create'), bodyParser, handler(env, 'create', async (req, res, owner) => {
    const body = req.body ?? {};
    exactFields(body, ['document', 'title']);
    if (body.title !== undefined && (typeof body.title !== 'string' || !body.title.trim() || body.title.trim().length > PROJECT_LIMITS.title)) {
      throw new ProjectError(400, 'invalid_project_title');
    }
    let document;
    try { document = (await agent).importProjectForAgent(body.document, { title: body.title as string | undefined }); }
    catch (error) { throw new ProjectError(400, 'invalid_project_document', reason(error)); }
    const input = projectInput({ title: String(document.name), document }, await env.validator);
    const project = await env.store.create(owner, input, confirm(env, 'create', owner));
    res.status(201).json({ project });
  }));
  router.post('/projects/:id/copy', admit(env, 'read'), admit(env, 'create'), bodyParser, handler(env, 'create', async (req, res, owner) => {
    const body = req.body ?? {};
    const id = projectId(req.params.id);
    exactFields(body, ['id', 'title']);
    if (body.id !== undefined && projectId(body.id) !== id) throw new ProjectError(400, 'invalid_project_id');
    if (body.title !== undefined && (typeof body.title !== 'string' || !body.title.trim() || body.title.trim().length > PROJECT_LIMITS.title)) {
      throw new ProjectError(400, 'invalid_project_title');
    }
    await requireProjectAccess(env.ctx, 'read', owner);
    const current = await env.store.get(owner, id);
    let document;
    try { document = (await agent).copyProjectForAgent(current.document, { title: body.title as string | undefined }); }
    catch (error) { throw new ProjectError(400, 'invalid_project_document', reason(error)); }
    const input = projectInput({ title: String(document.name), document }, await env.validator);
    const project = await env.store.create(owner, input, async () => {
      await requireProjectAccess(env.ctx, 'read', owner); await requireProjectAccess(env.ctx, 'create', owner);
    });
    res.status(201).json({ sourceProjectId: id, project });
  }));
  router.get('/projects/:id/export-svg', admit(env, 'export'), admit(env, 'read'), handler(env, 'export', async (req, res, owner) => {
    await requireProjectAccess(env.ctx, 'read', owner);
    const current = await env.store.get(owner, projectId(req.params.id));
    let svg;
    try { svg = (await agent).exportProjectSvgForAgent(current.document); }
    catch (error) { throw new ProjectError(400, 'svg_export_unsupported', reason(error)); }
    await requireProjectAccess(env.ctx, 'read', owner); await requireProjectAccess(env.ctx, 'export', owner);
    res.json({ projectId: current.id, title: current.title, revision: current.revision, mimeType: 'image/svg+xml', svg });
  }));
}

function parseRemoveBackgroundOptions(body: Record<string, unknown>) {
  exactFields(body, ['id', 'layerId', 'baseRevision', 'tolerance', 'feather']);
  const expectedRev = body.baseRevision === undefined ? undefined : baseRevision(body.baseRevision);
  if (body.layerId !== undefined && (typeof body.layerId !== 'string' || !body.layerId.trim() || body.layerId.length > 100)) {
    throw new ProjectError(400, 'invalid_project_document', 'Layer id must be 1 to 100 characters');
  }
  if (body.tolerance !== undefined && (typeof body.tolerance !== 'number' || !Number.isFinite(body.tolerance) || body.tolerance < 1 || body.tolerance > 100)) {
    throw new ProjectError(400, 'invalid_project_document', 'Tolerance must be between 1 and 100');
  }
  if (body.feather !== undefined && (typeof body.feather !== 'number' || !Number.isFinite(body.feather) || body.feather < 0 || body.feather > 16)) {
    throw new ProjectError(400, 'invalid_project_document', 'Feather must be between 0 and 16');
  }
  return {
    layerId: body.layerId as string | undefined, expectedRev,
    tolerance: body.tolerance as number | undefined, feather: body.feather as number | undefined,
  };
}

function projectRemoveBackgroundRoute(router: Router, env: RouteEnvironment): void {
  const agent = loadProjectAgent(env.ctx.appPackageDir ?? resolve(__dirname, '..'));
  router.post('/projects/:id/remove-background', admit(env, 'read'), admit(env, 'change'), bodyParser, handler(env, 'change', async (req, res, owner) => {
    const body = req.body ?? {};
    const id = projectId(req.params.id);
    if (body.id !== undefined && projectId(body.id) !== id) throw new ProjectError(400, 'invalid_project_id');
    const { layerId, expectedRev, tolerance, feather } = parseRemoveBackgroundOptions(body);
    await requireProjectAccess(env.ctx, 'read', owner);
    const current = await env.store.get(owner, id);
    if (expectedRev !== undefined && current.revision !== expectedRev) throw new ProjectError(409, 'project_revision_conflict');
    const tools = await agent;
    let resolved;
    try { resolved = tools.resolveBackgroundLayer(current.document, layerId); }
    catch (error) { throw new ProjectError(400, 'invalid_project_document', reason(error)); }
    if (!resolved.asset.src.startsWith(PROJECT_ASSET_PREFIX)) throw new ProjectError(400, 'invalid_project_asset');
    const assetUuid = projectId(resolved.asset.src.slice(PROJECT_ASSET_PREFIX.length));
    const bytes = await readProjectImage(env.dataRoot, env.store, owner, assetUuid);
    const decoded = await sharp(bytes, { limitInputPixels: PROJECT_LIMITS.pixels })
      .resize(512, 512, { fit: 'inside', withoutEnlargement: true })
      .ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    let result;
    try {
      result = tools.removeBackgroundForAgent(current.document, resolved.layer.id, new Uint8Array(decoded.data), decoded.info.width, decoded.info.height, { tolerance, feather });
    } catch (error) { throw new ProjectError(400, 'invalid_project_document', reason(error)); }
    const input = projectInput({ title: String(result.document.name ?? current.title), document: result.document }, await env.validator);
    const project = await env.store.save(owner, id, expectedRev ?? current.revision, input, async () => {
      await requireProjectAccess(env.ctx, 'read', owner); await requireProjectAccess(env.ctx, 'change', owner);
    });
    res.status(201).json({ project, layerId: result.layerId, backgroundRemovedRatio: result.backgroundRemovedRatio, pointsCount: result.pointsCount });
  }));
}

function parseSelectRegionOptions(body: Record<string, unknown>) {
  exactFields(body, ['id', 'layerId', 'mode', 'bounds', 'points', 'x', 'y', 'normalized', 'tolerance']);
  return parseSelectRegionArgs(body, false);
}

function projectSelectRegionRoute(router: Router, env: RouteEnvironment): void {
  const agent = loadProjectAgent(env.ctx.appPackageDir ?? resolve(__dirname, '..'));
  router.post('/projects/:id/select-region', admit(env, 'read'), bodyParser, handler(env, 'read', async (req, res, owner) => {
    const body = req.body ?? {};
    const id = projectId(req.params.id);
    if (body.id !== undefined && projectId(body.id) !== id) throw new ProjectError(400, 'invalid_project_id');
    const opts = parseSelectRegionOptions(body);
    const current = await env.store.get(owner, id);
    const tools = await agent;
    let resolved;
    try { resolved = tools.resolveBackgroundLayer(current.document, opts.layerId); }
    catch (error) { throw new ProjectError(400, 'invalid_project_document', reason(error)); }
    let rgba: Uint8Array | null = null, rw = 0, rh = 0;
    if (opts.mode === 'subject' || opts.mode === 'point') {
      if (!resolved.asset.src.startsWith(PROJECT_ASSET_PREFIX)) throw new ProjectError(400, 'invalid_project_asset');
      const assetUuid = projectId(resolved.asset.src.slice(PROJECT_ASSET_PREFIX.length));
      const bytes = await readProjectImage(env.dataRoot, env.store, owner, assetUuid);
      const decoded = await sharp(bytes, { limitInputPixels: PROJECT_LIMITS.pixels })
        .resize(512, 512, { fit: 'inside', withoutEnlargement: true })
        .ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      rgba = new Uint8Array(decoded.data); rw = decoded.info.width; rh = decoded.info.height;
    }
    let result;
    try {
      result = tools.selectRegionForAgent(current.document, resolved.layer.id, rgba, rw, rh, opts);
    } catch (error) { throw new ProjectError(400, 'invalid_project_document', reason(error)); }
    await confirm(env, 'read', owner)();
    res.json({ projectId: id, revision: current.revision, layerId: result.layerId, mode: result.mode, areaRatio: result.areaRatio, summary: result.summary, selection: result.selection });
  }));
}

function safeExportFilename(title: string, extension: string): string {
  const base = title.replace(/[^\p{L}\p{N} _-]/gu, '').trim().slice(0, 100) || 'image';
  return base + extension;
}

function projectExportImageRoutes(router: Router, env: RouteEnvironment): void {
  const agent = loadProjectAgent(env.ctx.appPackageDir ?? resolve(__dirname, '..'));
  const renderOwned = async (owner: ProjectOwner, id: string, opts: ExportImageOptions) => {
    await requireProjectAccess(env.ctx, 'read', owner);
    const current = await env.store.get(owner, id);
    const tools = await agent;
    const out = await renderProjectRaster(current.document, opts, {
      exportSvg: doc => tools.exportProjectSvgForAgent(doc),
      readAsset: assetUuid => readProjectImage(env.dataRoot, env.store, owner, assetUuid),
      applyRetouch: (data, width, height, strokes) => tools.applyRetouchStrokes(data, width, height, strokes),
      applyTransformWarp: (data, width, height, wOpts) => tools.applyLayerTransformWarp(data, width, height, wOpts),
      buildPdf: (jpeg, width, height, title) => tools.buildPdfFromJpeg(jpeg, width, height, title),
      buildPsd: (width, height, merged, layers) => tools.buildPsdFromLayers(width, height, merged, layers),
    });
    await requireProjectAccess(env.ctx, 'read', owner); await requireProjectAccess(env.ctx, 'export', owner);
    return { current, out, filename: safeExportFilename(current.title, out.extension) };
  };
  router.post('/projects/:id/export-image', admit(env, 'export'), admit(env, 'read'), bodyParser, handler(env, 'export', async (req, res, owner) => {
    const body = req.body ?? {};
    const id = projectId(req.params.id);
    exactFields(body, ['id', 'format', 'scale', 'width', 'height', 'quality']);
    if (body.id !== undefined && projectId(body.id) !== id) throw new ProjectError(400, 'invalid_project_id');
    const opts = parseExportImageOptions(body, false);
    const { current, out, filename } = await renderOwned(owner, id, opts);
    const q = new URLSearchParams({ format: out.format, width: String(out.width), height: String(out.height), quality: String(opts.quality) });
    res.json({
      projectId: current.id, title: current.title, revision: current.revision,
      format: out.format, mimeType: out.mimeType, filename,
      width: out.width, height: out.height, quality: opts.quality,
      bytes: out.bytes.length, sha256: out.sha256,
      downloadPath: `/api/create/projects/${current.id}/export-image?${q.toString()}`,
    });
  }));
  router.get('/projects/:id/export-image', admit(env, 'export'), admit(env, 'read'), handler(env, 'export', async (req, res, owner) => {
    const id = projectId(req.params.id);
    const queryObj = Object.fromEntries(Object.entries(req.query).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));
    exactFields(queryObj, ['format', 'scale', 'width', 'height', 'quality']);
    const opts = parseExportImageOptions(queryObj, true);
    const { out, filename } = await renderOwned(owner, id, opts);
    const safeDisp = filename.replace(/["\\\r\n]/g, '');
    res.set('X-Content-Type-Options', 'nosniff')
      .set('X-Create-Export-Sha256', out.sha256)
      .set('Content-Disposition', `attachment; filename="${safeDisp}"`)
      .type(out.mimeType)
      .send(out.bytes);
  }));
}

function parseRetouchPoint(raw: unknown, maxCoord: number, label: string): { x: number; y: number } {
  exactFields(raw, ['x', 'y']);
  const { x, y } = raw;
  if (typeof x !== 'number' || !Number.isFinite(x) || x < 0 || x > maxCoord
    || typeof y !== 'number' || !Number.isFinite(y) || y < 0 || y > maxCoord) {
    throw new ProjectError(400, 'invalid_project_document', `${label} x and y must be between 0 and ${maxCoord}`);
  }
  return { x, y };
}

function parseRetouchOptions(body: Record<string, unknown>) {
  exactFields(body, ['id', 'layerId', 'baseRevision', 'action', 'radius', 'points', 'source', 'normalized']);
  const action = body.action === undefined ? 'heal' : String(body.action);
  if (!['heal', 'clone', 'clear'].includes(action)) throw new ProjectError(400, 'invalid_project_document', 'Retouch action must be heal, clone, or clear');
  const expectedRev = body.baseRevision === undefined ? undefined : baseRevision(body.baseRevision);
  if (body.layerId !== undefined && (typeof body.layerId !== 'string' || !body.layerId.trim() || body.layerId.length > 100)) {
    throw new ProjectError(400, 'invalid_project_document', 'Layer id must be 1 to 100 characters');
  }
  if (body.normalized !== undefined && typeof body.normalized !== 'boolean') {
    throw new ProjectError(400, 'invalid_project_document', 'normalized must be a boolean');
  }
  if (body.radius !== undefined && (typeof body.radius !== 'number' || !Number.isFinite(body.radius) || body.radius < 1 || body.radius > 128)) {
    throw new ProjectError(400, 'invalid_project_document', 'Retouch brush radius must be between 1 and 128');
  }
  const normalized = Boolean(body.normalized), maxCoord = normalized ? 1 : 8192;
  let points: Array<{ x: number; y: number }> | undefined;
  let source: { x: number; y: number } | undefined;
  if (action !== 'clear') {
    if (!Array.isArray(body.points) || body.points.length < 1 || body.points.length > 128) {
      throw new ProjectError(400, 'invalid_project_document', 'Retouch requires 1 to 128 stroke points');
    }
    points = body.points.map(pt => parseRetouchPoint(pt, maxCoord, 'Retouch point'));
    if (action === 'clone') source = parseRetouchPoint(body.source, maxCoord, 'Clone source');
    else if (body.source !== undefined) throw new ProjectError(400, 'invalid_project_document', 'Spot heal does not accept a clone source');
  }
  return { layerId: body.layerId as string | undefined, expectedRev, action, radius: body.radius as number | undefined, points, source, normalized };
}

function projectRetouchRoute(router: Router, env: RouteEnvironment): void {
  const agent = loadProjectAgent(env.ctx.appPackageDir ?? resolve(__dirname, '..'));
  router.post('/projects/:id/retouch', admit(env, 'read'), admit(env, 'change'), bodyParser, handler(env, 'change', async (req, res, owner) => {
    const body = req.body ?? {};
    const id = projectId(req.params.id);
    if (body.id !== undefined && projectId(body.id) !== id) throw new ProjectError(400, 'invalid_project_id');
    const opts = parseRetouchOptions(body);
    await requireProjectAccess(env.ctx, 'read', owner);
    const current = await env.store.get(owner, id);
    if (opts.expectedRev !== undefined && current.revision !== opts.expectedRev) throw new ProjectError(409, 'project_revision_conflict');
    let result;
    try { result = (await agent).retouchImageForAgent(current.document, opts.layerId, opts); }
    catch (error) { throw new ProjectError(400, 'invalid_project_document', reason(error)); }
    const input = projectInput({ title: String(result.document.name ?? current.title), document: result.document }, await env.validator);
    const project = await env.store.save(owner, id, opts.expectedRev ?? current.revision, input, async () => {
      await requireProjectAccess(env.ctx, 'read', owner); await requireProjectAccess(env.ctx, 'change', owner);
    });
    res.status(201).json({ project, layerId: result.layerId, action: result.action, strokeCount: result.strokeCount });
  }));
}

function parseTransformLayerOptions(body: Record<string, unknown>) {
  exactFields(body, ['id', 'layerId', 'baseRevision', 'skewX', 'skewY', 'perspective', 'warp', 'reset']);
  const expectedRev = body.baseRevision === undefined ? undefined : baseRevision(body.baseRevision);
  if (body.layerId !== undefined && (typeof body.layerId !== 'string' || !body.layerId.trim() || body.layerId.length > 100)) {
    throw new ProjectError(400, 'invalid_project_document', 'Layer id must be 1 to 100 characters');
  }
  if (body.reset !== undefined && typeof body.reset !== 'boolean') {
    throw new ProjectError(400, 'invalid_project_document', 'reset must be a boolean');
  }
  for (const k of ['skewX', 'skewY'] as const) {
    if (body[k] !== undefined && body[k] !== null && (typeof body[k] !== 'number' || !Number.isFinite(body[k]) || (body[k] as number) < -60 || (body[k] as number) > 60)) {
      throw new ProjectError(400, 'invalid_project_document', `${k} must be between -60 and 60`);
    }
  }
  if (body.warp !== undefined && body.warp !== null) {
    exactFields(body.warp, ['style', 'bend']);
    const w = body.warp as Record<string, unknown>;
    if (w.style !== 'none' && w.style !== '' && !['arc', 'flag', 'bulge', 'wave'].includes(String(w.style))) {
      throw new ProjectError(400, 'invalid_project_document', 'Unsupported warp style');
    }
    if (w.bend !== undefined && (typeof w.bend !== 'number' || !Number.isFinite(w.bend) || w.bend < -100 || w.bend > 100)) {
      throw new ProjectError(400, 'invalid_project_document', 'Warp bend must be between -100 and 100');
    }
  }
  if (body.perspective !== undefined && body.perspective !== null) {
    exactFields(body.perspective, ['tl', 'tr', 'br', 'bl']);
    for (const c of ['tl', 'tr', 'br', 'bl'] as const) {
      const pt = (body.perspective as Record<string, unknown>)[c];
      if (pt === undefined) continue;
      exactFields(pt, ['x', 'y']);
      const { x, y } = pt;
      if (typeof x !== 'number' || !Number.isFinite(x) || x < -0.45 || x > 0.45 || typeof y !== 'number' || !Number.isFinite(y) || y < -0.45 || y > 0.45) {
        throw new ProjectError(400, 'invalid_project_document', `Perspective ${c} x and y must be between -0.45 and 0.45`);
      }
    }
  }
  if (!body.reset && body.skewX === undefined && body.skewY === undefined && body.perspective === undefined && body.warp === undefined) {
    throw new ProjectError(400, 'invalid_project_document', 'Specify skewX, skewY, perspective, warp, or reset');
  }
  return {
    layerId: body.layerId as string | undefined, expectedRev, reset: Boolean(body.reset),
    skewX: body.skewX as number | undefined, skewY: body.skewY as number | undefined,
    perspective: body.perspective, warp: body.warp,
  };
}

function projectTransformLayerRoute(router: Router, env: RouteEnvironment): void {
  const agent = loadProjectAgent(env.ctx.appPackageDir ?? resolve(__dirname, '..'));
  router.post('/projects/:id/transform-layer', admit(env, 'read'), admit(env, 'change'), bodyParser, handler(env, 'change', async (req, res, owner) => {
    const body = req.body ?? {};
    const id = projectId(req.params.id);
    if (body.id !== undefined && projectId(body.id) !== id) throw new ProjectError(400, 'invalid_project_id');
    const opts = parseTransformLayerOptions(body);
    await requireProjectAccess(env.ctx, 'read', owner);
    const current = await env.store.get(owner, id);
    if (opts.expectedRev !== undefined && current.revision !== opts.expectedRev) throw new ProjectError(409, 'project_revision_conflict');
    let result;
    try { result = (await agent).transformLayerForAgent(current.document, opts.layerId, opts); }
    catch (error) { throw new ProjectError(400, 'invalid_project_document', reason(error)); }
    const input = projectInput({ title: String(result.document.name ?? current.title), document: result.document }, await env.validator);
    const project = await env.store.save(owner, id, opts.expectedRev ?? current.revision, input, async () => {
      await requireProjectAccess(env.ctx, 'read', owner); await requireProjectAccess(env.ctx, 'change', owner);
    });
    res.status(201).json({ project, layerId: result.layerId, skewX: result.skewX, skewY: result.skewY, perspective: result.perspective, warp: result.warp });
  }));
}

function projectAssets(router: Router, env: RouteEnvironment): void {
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: PROJECT_LIMITS.imageBytes, files: 1, fields: 0, parts: 2 } }).single('image');
  const decodeImage: RequestHandler = (req, res, next) => upload(req, res, AsyncResource.bind(next));
  router.get('/project-assets', admit(env, 'read'), handler(env, 'read', async (_req, res, owner) => {
    const assets = await env.store.listAssets(owner);
    await confirm(env, 'read', owner)();
    res.json({ assets, count: assets.length });
  }));
  router.post('/project-assets', admit(env, 'upload'), decodeImage, handler(env, 'upload', async (req, res, owner) => {
    if (!req.file) throw new ProjectError(400, 'project_image_required');
    const asset = await saveProjectImage(env.dataRoot, env.store, owner, req.file.buffer, confirm(env, 'upload', owner)); res.status(201).json({ asset });
  }));
  router.get('/project-assets/:id', admit(env, 'read'), handler(env, 'read', async (req, res, owner) => {
    const bytes = await readProjectImage(env.dataRoot, env.store, owner, projectId(req.params.id)); await confirm(env, 'read', owner)();
    res.set('X-Content-Type-Options', 'nosniff').type('image/png').send(bytes);
  }));
  router.post('/project-assets/cleanup', admit(env, 'delete'), bodyParser, handler(env, 'delete', async (req, res, owner) => {
    exactFields(req.body ?? {}, []);
    const deleted = await env.store.cleanupAssets(owner, id => removeProjectImage(env.dataRoot, owner, id), confirm(env, 'delete', owner)); res.json({ deleted });
  }));
}

/** Mount separately from the retained Create static routes; initialization performs no database writes. */
export function createCreateProjectRoutes(ctx: ProjectContext, options: { dataRoot?: string; regionEdits?: { dependencies?: RegionEditDependencies; settings?: RegionEditSettings } } = {}): Router {
  registerCreateProjectAuthorization(ctx);
  const router = Router();
  const activeRegions = new Map<string, Record<string, unknown>>();
  const env = { ctx, store: new CreateProjectStore(ctx.pool), dataRoot: options.dataRoot ?? projectAssetRoot(),
    validator: loadProjectValidator(ctx.appPackageDir ?? resolve(__dirname, '..')) };
  router.get('/permissions', admit(env, 'view'), handler(env, 'view', async (_req, res) => { res.json({ permissions: await projectPermissions(ctx), activeRegion: true, fonts: true }); }));
  projectReads(router, env); projectWrites(router, env); projectParityWrites(router, env); projectResizeRoute(router, env); projectTemplateRoutes(router, env); projectPlaceImageRoute(router, env); projectFileRoutes(router, env); projectRemoveBackgroundRoute(router, env); projectSelectRegionRoute(router, env); projectExportImageRoutes(router, env); projectRetouchRoute(router, env); projectTransformLayerRoute(router, env); projectAssets(router, env);
  registerFontRoutes(router, env, {
    admit: action => admit(env, action),
    handler: (action, fn) => handler(env, action, fn),
    bodyParser,
    reason,
  }, ctx.appPackageDir ?? resolve(__dirname, '..'));
  registerStockRoutes(router, env, {
    admit: action => admit(env, action),
    handler: (action, fn) => handler(env, action, fn),
    bodyParser,
    reason,
  }, ctx.appPackageDir ?? resolve(__dirname, '..'));
  registerVisualInspectRoutes(router, env, {
    admit: action => admit(env, action),
    handler: (action, fn) => handler(env, action, fn),
    bodyParser,
  }, ctx.appPackageDir ?? resolve(__dirname, '..'));
  registerRegionToolRoutes(router, { ...env, activeRegions }, {
    admit: action => admit(env, action),
    handler: (action, fn) => handler(env, action, fn),
    bodyParser,
    readAssetRgba: async (owner, assetUuid) => {
      const bytes = await readProjectImage(env.dataRoot, env.store, owner, assetUuid);
      const decoded = await sharp(bytes, { limitInputPixels: PROJECT_LIMITS.pixels }).resize(512, 512, { fit: 'inside', withoutEnlargement: true }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      return { data: new Uint8Array(decoded.data), width: decoded.info.width, height: decoded.info.height };
    },
    reason,
  }, ctx.appPackageDir ?? resolve(__dirname, '..'));
  registerPsdRoutes(router, { ...env, ctx: { ...ctx, appPackageDir: ctx.appPackageDir ?? resolve(__dirname, '..') }, guards: { personalOnly, sendError } });
  registerBrandKitRoutes(router, { ctx, projects: env.store, dataRoot: env.dataRoot, guards: { personalOnly, sendError } });
  registerRegionEditRoutes(router, { ctx, projects: env.store, dataRoot: env.dataRoot, guards: { personalOnly, sendError }, validator: env.validator,
    dependencies: options.regionEdits?.dependencies, settings: options.regionEdits?.settings, activeRegions });
  router.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (error instanceof multer.MulterError) return sendError(res, new ProjectError(error.code === 'LIMIT_FILE_SIZE' ? 413 : 400, 'invalid_project_upload'));
    if (error && typeof error === 'object' && 'status' in error && (error.status === 400 || error.status === 413)) return sendError(res, new ProjectError(error.status, 'invalid_project_body'));
    sendError(res, error);
  });
  return router;
}

/** Optional composition helper for an existing package router. */
export function registerCreateProjectRoutes(router: Router, ctx: ProjectContext): void { router.use(createCreateProjectRoutes(ctx)); }
