/**
 * Curated CC0 licensed stock image discovery, preview, and owner-scoped placement
 * routes (CREATE-TOOL-CREATE-22: Stock photos and graphics).
 *
 * Renders curated CC0 1.0 artwork locally via sharp into genuine owner-scoped
 * project assets (create_project_assets) and persists structured attribution
 * metadata directly on the placed image asset so license and credit stay attached
 * across save, reopen, copy/paste, export, and concierge reads.
 *
 */
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { type RequestHandler, type Router } from 'express';
import sharp from 'sharp';
import { ProjectError, type ProjectContext, type ProjectOwner } from './create-project-types';
import { baseRevision, exactFields, loadProjectAgent, projectId, projectInput, type ProjectValidator } from './create-project-validation';
import { requireProjectAccess } from './create-project-authorization';
import { saveProjectImage } from './create-project-assets';
import type { CreateProjectStore } from './create-project-store';

export interface StockRoutesEnv {
  ctx: ProjectContext;
  store: CreateProjectStore;
  validator: Promise<ProjectValidator>;
  dataRoot: string;
}

export interface StockRoutesHelpers {
  admit: (action: 'view' | 'read' | 'create' | 'change' | 'delete' | 'export' | 'generate') => RequestHandler;
  handler: (action: 'view' | 'read' | 'create' | 'change' | 'delete' | 'export' | 'generate', fn: (req: any, res: any, owner: ProjectOwner) => Promise<void>) => RequestHandler;
  bodyParser: RequestHandler;
  reason: (error: unknown) => string | undefined;
}

interface StockCatalogModule {
  STOCK_CATEGORIES: readonly string[];
  STOCK_LICENSE: Record<string, string>;
  searchStockCatalog: (opts?: { query?: string; category?: string; limit?: number }) => Array<Record<string, unknown>>;
  getStockItem: (id: string) => { id: string; title: string; category: string; width: number; height: number } | null;
  stockAttribution: (item: { id: string; title: string }) => Record<string, string>;
  renderStockSvg: (id: string) => string;
}

const catalogCache = new Map<string, Promise<StockCatalogModule>>();

function loadStockCatalog(packageRoot: string): Promise<StockCatalogModule> {
  const file = resolve(packageRoot, 'tools', 'editor', 'stock-catalog.mjs');
  let loaded = catalogCache.get(file);
  if (!loaded) {
    const url = pathToFileURL(file);
    loaded = import(url.href) as Promise<StockCatalogModule>;
    catalogCache.set(file, loaded);
  }
  return loaded;
}

function parsePlaceStockOptions(body: Record<string, unknown>) {
  exactFields(body, ['id', 'stockId', 'baseRevision', 'name', 'fit', 'x', 'y', 'w', 'h', 'opacity']);
  const stockId = typeof body.stockId === 'string' ? body.stockId.trim() : '';
  if (!stockId || !/^[a-z0-9-]{2,80}$/.test(stockId)) {
    throw new ProjectError(400, 'invalid_stock_id', 'stockId must be a valid stock catalog identifier');
  }
  const expectedRev = body.baseRevision === undefined ? undefined : baseRevision(body.baseRevision);
  if (body.name !== undefined && (typeof body.name !== 'string' || !body.name.trim() || body.name.trim().length > 120)) {
    throw new ProjectError(400, 'invalid_project_document', 'Layer name must be 1 to 120 characters');
  }
  if (body.fit !== undefined && !['contain', 'cover', 'natural'].includes(String(body.fit))) {
    throw new ProjectError(400, 'invalid_project_document', 'Fit mode must be contain, cover, or natural');
  }
  for (const k of ['x', 'y', 'w', 'h', 'opacity'] as const) {
    if (body[k] !== undefined && (typeof body[k] !== 'number' || !Number.isFinite(body[k]))) {
      throw new ProjectError(400, 'invalid_project_document', `${k} must be a finite number`);
    }
  }
  return {
    stockId, expectedRev,
    name: body.name as string | undefined,
    fit: body.fit as 'contain' | 'cover' | 'natural' | undefined,
    x: body.x as number | undefined, y: body.y as number | undefined,
    w: body.w as number | undefined, h: body.h as number | undefined,
    opacity: body.opacity as number | undefined,
  };
}

function parseSearchQuery(queryObj: Record<string, unknown>) {
  const rawQ = queryObj.query ?? queryObj.q ?? '';
  const query = typeof rawQ === 'string' ? rawQ.trim().slice(0, 120) : '';
  const rawCat = queryObj.category ?? '';
  const category = typeof rawCat === 'string' ? rawCat.trim().toLowerCase().slice(0, 40) : '';
  const rawLimit = queryObj.limit;
  let limit = 24;
  if (rawLimit !== undefined && rawLimit !== '') {
    const n = Number(rawLimit);
    if (!Number.isFinite(n) || n < 1 || n > 50) throw new ProjectError(400, 'invalid_stock_query', 'limit must be between 1 and 50');
    limit = Math.trunc(n);
  }
  return { query, category, limit };
}

/** Register stock catalog search, preview, and owner-scoped placement routes. */
export function registerStockRoutes(router: Router, env: StockRoutesEnv, helpers: StockRoutesHelpers, packageRoot: string): void {
  const catalog = loadStockCatalog(packageRoot);
  const agent = loadProjectAgent(packageRoot);

  router.get('/stock', helpers.admit('view'), helpers.handler('view', async (req, res) => {
    const mod = await catalog;
    const { query, category, limit } = parseSearchQuery((req.query ?? {}) as Record<string, unknown>);
    if (category && !mod.STOCK_CATEGORIES.includes(category)) {
      throw new ProjectError(400, 'invalid_stock_category', `Category must be one of: ${mod.STOCK_CATEGORIES.join(', ')}`);
    }
    const items = mod.searchStockCatalog({ query, category, limit });
    res.json({ items, categories: mod.STOCK_CATEGORIES, count: items.length, license: mod.STOCK_LICENSE });
  }));

  router.get('/stock/:stockId/preview', helpers.admit('view'), helpers.handler('view', async (req, res) => {
    const mod = await catalog;
    const id = String(req.params.stockId ?? '').trim();
    const item = mod.getStockItem(id);
    if (!item) throw new ProjectError(404, 'stock_not_found', 'Stock image was not found');
    const svg = mod.renderStockSvg(item.id);
    res.set('X-Content-Type-Options', 'nosniff')
      .set('Content-Security-Policy', 'sandbox')
      .set('Cache-Control', 'private, max-age=3600')
      .type('image/svg+xml; charset=utf-8')
      .send(svg);
  }));

  router.post('/projects/:id/place-stock', helpers.admit('read'), helpers.admit('change'), helpers.bodyParser, helpers.handler('change', async (req, res, owner) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const id = projectId(req.params.id);
    if (body.id !== undefined && projectId(body.id) !== id) throw new ProjectError(400, 'invalid_project_id');
    const opts = parsePlaceStockOptions(body);
    const mod = await catalog;
    const item = mod.getStockItem(opts.stockId);
    if (!item) throw new ProjectError(404, 'stock_not_found', 'Stock image was not found');

    await requireProjectAccess(env.ctx, 'read', owner);
    const current = await env.store.get(owner, id);
    if (opts.expectedRev !== undefined && current.revision !== opts.expectedRev) throw new ProjectError(409, 'project_revision_conflict');

    const pngBuffer = await sharp(Buffer.from(mod.renderStockSvg(item.id), 'utf8')).png().toBuffer();
    const confirmChange = async () => {
      await requireProjectAccess(env.ctx, 'read', owner);
      await requireProjectAccess(env.ctx, 'change', owner);
    };
    const asset = await saveProjectImage(env.dataRoot, env.store, owner, pngBuffer, confirmChange);
    const attribution = mod.stockAttribution(item);

    let placed;
    try {
      placed = (await agent).placeOwnedImageForAgent(current.document, asset, {
        name: opts.name ?? item.title, fit: opts.fit, x: opts.x, y: opts.y, w: opts.w, h: opts.h, opacity: opts.opacity, attribution,
      });
    } catch (error) { throw new ProjectError(400, 'invalid_project_document', helpers.reason(error)); }

    const input = projectInput({ title: String(placed.document.name ?? current.title), document: placed.document }, await env.validator);
    const project = await env.store.save(owner, id, opts.expectedRev ?? current.revision, input, confirmChange);
    res.status(201).json({ project, layerId: placed.layerId, assetKey: placed.assetKey, asset, attribution });
  }));
}
