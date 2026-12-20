"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerStockRoutes = registerStockRoutes;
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
const node_path_1 = require("node:path");
const node_url_1 = require("node:url");
const sharp_1 = __importDefault(require("sharp"));
const create_project_types_1 = require("./create-project-types");
const create_project_validation_1 = require("./create-project-validation");
const create_project_authorization_1 = require("./create-project-authorization");
const create_project_assets_1 = require("./create-project-assets");
const catalogCache = new Map();
function loadStockCatalog(packageRoot) {
    const file = (0, node_path_1.resolve)(packageRoot, 'tools', 'editor', 'stock-catalog.mjs');
    let loaded = catalogCache.get(file);
    if (!loaded) {
        const url = (0, node_url_1.pathToFileURL)(file);
        loaded = import(url.href);
        catalogCache.set(file, loaded);
    }
    return loaded;
}
function parsePlaceStockOptions(body) {
    (0, create_project_validation_1.exactFields)(body, ['id', 'stockId', 'baseRevision', 'name', 'fit', 'x', 'y', 'w', 'h', 'opacity']);
    const stockId = typeof body.stockId === 'string' ? body.stockId.trim() : '';
    if (!stockId || !/^[a-z0-9-]{2,80}$/.test(stockId)) {
        throw new create_project_types_1.ProjectError(400, 'invalid_stock_id', 'stockId must be a valid stock catalog identifier');
    }
    const expectedRev = body.baseRevision === undefined ? undefined : (0, create_project_validation_1.baseRevision)(body.baseRevision);
    if (body.name !== undefined && (typeof body.name !== 'string' || !body.name.trim() || body.name.trim().length > 120)) {
        throw new create_project_types_1.ProjectError(400, 'invalid_project_document', 'Layer name must be 1 to 120 characters');
    }
    if (body.fit !== undefined && !['contain', 'cover', 'natural'].includes(String(body.fit))) {
        throw new create_project_types_1.ProjectError(400, 'invalid_project_document', 'Fit mode must be contain, cover, or natural');
    }
    for (const k of ['x', 'y', 'w', 'h', 'opacity']) {
        if (body[k] !== undefined && (typeof body[k] !== 'number' || !Number.isFinite(body[k]))) {
            throw new create_project_types_1.ProjectError(400, 'invalid_project_document', `${k} must be a finite number`);
        }
    }
    return {
        stockId, expectedRev,
        name: body.name,
        fit: body.fit,
        x: body.x, y: body.y,
        w: body.w, h: body.h,
        opacity: body.opacity,
    };
}
function parseSearchQuery(queryObj) {
    const rawQ = queryObj.query ?? queryObj.q ?? '';
    const query = typeof rawQ === 'string' ? rawQ.trim().slice(0, 120) : '';
    const rawCat = queryObj.category ?? '';
    const category = typeof rawCat === 'string' ? rawCat.trim().toLowerCase().slice(0, 40) : '';
    const rawLimit = queryObj.limit;
    let limit = 24;
    if (rawLimit !== undefined && rawLimit !== '') {
        const n = Number(rawLimit);
        if (!Number.isFinite(n) || n < 1 || n > 50)
            throw new create_project_types_1.ProjectError(400, 'invalid_stock_query', 'limit must be between 1 and 50');
        limit = Math.trunc(n);
    }
    return { query, category, limit };
}
/** Register stock catalog search, preview, and owner-scoped placement routes. */
function registerStockRoutes(router, env, helpers, packageRoot) {
    const catalog = loadStockCatalog(packageRoot);
    const agent = (0, create_project_validation_1.loadProjectAgent)(packageRoot);
    router.get('/stock', helpers.admit('view'), helpers.handler('view', async (req, res) => {
        const mod = await catalog;
        const { query, category, limit } = parseSearchQuery((req.query ?? {}));
        if (category && !mod.STOCK_CATEGORIES.includes(category)) {
            throw new create_project_types_1.ProjectError(400, 'invalid_stock_category', `Category must be one of: ${mod.STOCK_CATEGORIES.join(', ')}`);
        }
        const items = mod.searchStockCatalog({ query, category, limit });
        res.json({ items, categories: mod.STOCK_CATEGORIES, count: items.length, license: mod.STOCK_LICENSE });
    }));
    router.get('/stock/:stockId/preview', helpers.admit('view'), helpers.handler('view', async (req, res) => {
        const mod = await catalog;
        const id = String(req.params.stockId ?? '').trim();
        const item = mod.getStockItem(id);
        if (!item)
            throw new create_project_types_1.ProjectError(404, 'stock_not_found', 'Stock image was not found');
        const svg = mod.renderStockSvg(item.id);
        res.set('X-Content-Type-Options', 'nosniff')
            .set('Content-Security-Policy', 'sandbox')
            .set('Cache-Control', 'private, max-age=3600')
            .type('image/svg+xml; charset=utf-8')
            .send(svg);
    }));
    router.post('/projects/:id/place-stock', helpers.admit('read'), helpers.admit('change'), helpers.bodyParser, helpers.handler('change', async (req, res, owner) => {
        const body = (req.body ?? {});
        const id = (0, create_project_validation_1.projectId)(req.params.id);
        if (body.id !== undefined && (0, create_project_validation_1.projectId)(body.id) !== id)
            throw new create_project_types_1.ProjectError(400, 'invalid_project_id');
        const opts = parsePlaceStockOptions(body);
        const mod = await catalog;
        const item = mod.getStockItem(opts.stockId);
        if (!item)
            throw new create_project_types_1.ProjectError(404, 'stock_not_found', 'Stock image was not found');
        await (0, create_project_authorization_1.requireProjectAccess)(env.ctx, 'read', owner);
        const current = await env.store.get(owner, id);
        if (opts.expectedRev !== undefined && current.revision !== opts.expectedRev)
            throw new create_project_types_1.ProjectError(409, 'project_revision_conflict');
        const pngBuffer = await (0, sharp_1.default)(Buffer.from(mod.renderStockSvg(item.id), 'utf8')).png().toBuffer();
        const confirmChange = async () => {
            await (0, create_project_authorization_1.requireProjectAccess)(env.ctx, 'read', owner);
            await (0, create_project_authorization_1.requireProjectAccess)(env.ctx, 'change', owner);
        };
        const asset = await (0, create_project_assets_1.saveProjectImage)(env.dataRoot, env.store, owner, pngBuffer, confirmChange);
        const attribution = mod.stockAttribution(item);
        let placed;
        try {
            placed = (await agent).placeOwnedImageForAgent(current.document, asset, {
                name: opts.name ?? item.title, fit: opts.fit, x: opts.x, y: opts.y, w: opts.w, h: opts.h, opacity: opts.opacity, attribution,
            });
        }
        catch (error) {
            throw new create_project_types_1.ProjectError(400, 'invalid_project_document', helpers.reason(error));
        }
        const input = (0, create_project_validation_1.projectInput)({ title: String(placed.document.name ?? current.title), document: placed.document }, await env.validator);
        const project = await env.store.save(owner, id, opts.expectedRev ?? current.revision, input, confirmChange);
        res.status(201).json({ project, layerId: placed.layerId, assetKey: placed.assetKey, asset, attribution });
    }));
}
