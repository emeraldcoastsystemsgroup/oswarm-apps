"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.parseSelectRegionArgs = parseSelectRegionArgs;
exports.parseMaskRegionOptions = parseMaskRegionOptions;
exports.ownerRegionKey = ownerRegionKey;
exports.registerRegionToolRoutes = registerRegionToolRoutes;
const create_project_types_1 = require("./create-project-types");
const create_project_validation_1 = require("./create-project-validation");
const create_project_authorization_1 = require("./create-project-authorization");
const MAX_ACTIVE_REGIONS = 128;
const SELECT_MODES = ['subject', 'point', 'box', 'ellipse', 'lasso', 'whole'];
const MASK_ACTIONS = ['replace', 'add', 'subtract', 'intersect'];
function parsePoint(raw, maxCoord, label) {
    (0, create_project_validation_1.exactFields)(raw, ['x', 'y']);
    const { x, y } = raw;
    if (typeof x !== 'number' || !Number.isFinite(x) || x < 0 || x > maxCoord || typeof y !== 'number' || !Number.isFinite(y) || y < 0 || y > maxCoord) {
        throw new create_project_types_1.ProjectError(400, 'invalid_project_document', `${label} x and y must be between 0 and ${maxCoord}`);
    }
    return { x, y };
}
function parseBounds(raw, maxCoord) {
    (0, create_project_validation_1.exactFields)(raw, ['x', 'y', 'w', 'h']);
    const { x, y, w, h } = raw;
    if ([x, y, w, h].some(v => typeof v !== 'number' || !Number.isFinite(v))
        || x < 0 || y < 0 || w <= 0 || h <= 0
        || x > maxCoord || y > maxCoord || w > maxCoord || h > maxCoord) {
        throw new create_project_types_1.ProjectError(400, 'invalid_project_document', `Selection bounds x, y, w, h must be within 0..${maxCoord}`);
    }
    return { x: x, y: y, w: w, h: h };
}
/** Validate shared selection arguments (subject, point, box, ellipse, lasso, whole) before any DB work. */
function parseSelectRegionArgs(body, allowOptionalMode = false) {
    const mode = body.mode === undefined ? (allowOptionalMode ? undefined : 'subject') : String(body.mode);
    if (mode !== undefined && !SELECT_MODES.includes(mode)) {
        throw new create_project_types_1.ProjectError(400, 'invalid_project_document', 'Selection mode must be subject, point, box, ellipse, lasso, or whole');
    }
    if (body.layerId !== undefined && (typeof body.layerId !== 'string' || !body.layerId.trim() || body.layerId.length > 100)) {
        throw new create_project_types_1.ProjectError(400, 'invalid_project_document', 'Layer id must be 1 to 100 characters');
    }
    if (body.tolerance !== undefined && (typeof body.tolerance !== 'number' || !Number.isFinite(body.tolerance) || body.tolerance < 1 || body.tolerance > 100)) {
        throw new create_project_types_1.ProjectError(400, 'invalid_project_document', 'Tolerance must be between 1 and 100');
    }
    if (body.normalized !== undefined && typeof body.normalized !== 'boolean') {
        throw new create_project_types_1.ProjectError(400, 'invalid_project_document', 'normalized must be a boolean');
    }
    const normalized = Boolean(body.normalized), maxCoord = normalized ? 1 : 8192;
    if (mode === 'point')
        parsePoint({ x: body.x, y: body.y }, maxCoord, 'Point');
    const bounds = (mode === 'box' || mode === 'ellipse') ? parseBounds(body.bounds, maxCoord) : undefined;
    let points;
    if (mode === 'lasso' || (mode === undefined && body.points !== undefined)) {
        if (!Array.isArray(body.points) || body.points.length < 3 || body.points.length > 256) {
            throw new create_project_types_1.ProjectError(400, 'invalid_project_document', 'Lasso selection requires 3 to 256 points');
        }
        points = body.points.map(pt => parsePoint(pt, maxCoord, 'Lasso point'));
    }
    return {
        layerId: body.layerId, mode, bounds, points,
        x: body.x, y: body.y,
        normalized, tolerance: body.tolerance,
    };
}
/** Validate POST /projects/:id/mask-region payload before any persistence query. */
function parseMaskRegionOptions(body) {
    (0, create_project_validation_1.exactFields)(body, ['id', 'layerId', 'baseRevision', 'useActiveRegion', 'mode', 'bounds', 'points', 'x', 'y', 'normalized', 'tolerance', 'action', 'feather', 'inverted']);
    const expectedRev = body.baseRevision === undefined ? undefined : (0, create_project_validation_1.baseRevision)(body.baseRevision);
    if (body.useActiveRegion !== undefined && typeof body.useActiveRegion !== 'boolean') {
        throw new create_project_types_1.ProjectError(400, 'invalid_project_document', 'useActiveRegion must be a boolean');
    }
    const action = body.action === undefined ? 'replace' : String(body.action);
    if (!MASK_ACTIONS.includes(action)) {
        throw new create_project_types_1.ProjectError(400, 'invalid_project_document', 'Mask action must be replace, add, subtract, or intersect');
    }
    if (body.feather !== undefined && (typeof body.feather !== 'number' || !Number.isFinite(body.feather) || body.feather < 0 || body.feather > 64)) {
        throw new create_project_types_1.ProjectError(400, 'invalid_project_document', 'Mask feather must be between 0 and 64');
    }
    if (body.inverted !== undefined && typeof body.inverted !== 'boolean') {
        throw new create_project_types_1.ProjectError(400, 'invalid_project_document', 'inverted must be a boolean');
    }
    const sel = parseSelectRegionArgs(body, true);
    return {
        ...sel, expectedRev, action,
        useActiveRegion: body.useActiveRegion !== undefined ? Boolean(body.useActiveRegion) : (!sel.mode && !sel.points),
        feather: body.feather,
        inverted: body.inverted,
    };
}
function ownerRegionKey(owner, id) {
    return `${owner.issuer}\0${owner.sub}\0${id}`;
}
function storeActiveRegion(map, key, selection) {
    map.delete(key);
    map.set(key, selection);
    while (map.size > MAX_ACTIVE_REGIONS) {
        const oldest = map.keys().next().value;
        if (oldest !== undefined)
            map.delete(oldest);
    }
}
/** Register owner-scoped /projects/:id/active-region and /projects/:id/mask-region routes. */
function registerRegionToolRoutes(router, env, h, packageDir) {
    const agent = (0, create_project_validation_1.loadProjectAgent)(packageDir);
    const activeRegions = env.activeRegions ?? new Map();
    router.put('/projects/:id/active-region', h.admit('read'), h.bodyParser, h.handler('read', async (req, res, owner) => {
        const id = (0, create_project_validation_1.projectId)(req.params.id);
        const body = req.body ?? {};
        (0, create_project_validation_1.exactFields)(body, ['selection']);
        const current = await env.store.get(owner, id);
        const tools = await agent;
        let resolved;
        try {
            resolved = tools.resolveSelection(current.document, body.selection);
        }
        catch (error) {
            throw new create_project_types_1.ProjectError(400, 'invalid_project_document', h.reason(error));
        }
        storeActiveRegion(activeRegions, ownerRegionKey(owner, id), resolved.selection);
        res.json({ active: true, ready: true, projectId: id, revision: current.revision, layerId: resolved.layer.id, summary: tools.selectionSummary(resolved.selection) });
    }));
    router.get('/projects/:id/active-region', h.admit('read'), h.handler('read', async (req, res, owner) => {
        const id = (0, create_project_validation_1.projectId)(req.params.id);
        const current = await env.store.get(owner, id);
        const saved = activeRegions.get(ownerRegionKey(owner, id));
        if (!saved) {
            res.json({ active: false, ready: false, projectId: id, revision: current.revision, selection: null });
            return;
        }
        const tools = await agent;
        try {
            const resolved = tools.resolveSelection(current.document, saved);
            res.json({ active: true, ready: true, projectId: id, revision: current.revision, layerId: resolved.layer.id, summary: tools.selectionSummary(resolved.selection), selection: resolved.selection });
        }
        catch (error) {
            res.json({ active: true, ready: false, projectId: id, revision: current.revision, issue: h.reason(error) ?? 'Selection is stale', selection: null });
        }
    }));
    router.delete('/projects/:id/active-region', h.admit('read'), h.handler('read', async (req, res, owner) => {
        const id = (0, create_project_validation_1.projectId)(req.params.id);
        await env.store.get(owner, id);
        activeRegions.delete(ownerRegionKey(owner, id));
        res.json({ active: false, projectId: id });
    }));
    router.post('/projects/:id/mask-region', h.admit('read'), h.admit('change'), h.bodyParser, h.handler('change', async (req, res, owner) => {
        const body = req.body ?? {};
        const id = (0, create_project_validation_1.projectId)(req.params.id);
        if (body.id !== undefined && (0, create_project_validation_1.projectId)(body.id) !== id)
            throw new create_project_types_1.ProjectError(400, 'invalid_project_id');
        const opts = parseMaskRegionOptions(body);
        await (0, create_project_authorization_1.requireProjectAccess)(env.ctx, 'read', owner);
        const current = await env.store.get(owner, id);
        if (opts.expectedRev !== undefined && current.revision !== opts.expectedRev)
            throw new create_project_types_1.ProjectError(409, 'project_revision_conflict');
        const tools = await agent;
        let selection;
        if (opts.useActiveRegion && !opts.mode && !opts.points) {
            const saved = activeRegions.get(ownerRegionKey(owner, id));
            if (!saved)
                throw new create_project_types_1.ProjectError(400, 'no_active_region', 'Draw a region on the image first, or provide mode/bounds/points');
            selection = saved;
        }
        else {
            const mode = opts.mode ?? 'lasso';
            let rgba = null, rw = 0, rh = 0;
            if (mode === 'subject' || mode === 'point') {
                let resolved;
                try {
                    resolved = tools.resolveBackgroundLayer(current.document, opts.layerId);
                }
                catch (error) {
                    throw new create_project_types_1.ProjectError(400, 'invalid_project_document', h.reason(error));
                }
                if (!resolved.asset.src.startsWith(create_project_types_1.PROJECT_ASSET_PREFIX))
                    throw new create_project_types_1.ProjectError(400, 'invalid_project_asset');
                const decoded = await h.readAssetRgba(owner, (0, create_project_validation_1.projectId)(resolved.asset.src.slice(create_project_types_1.PROJECT_ASSET_PREFIX.length)));
                rgba = decoded.data;
                rw = decoded.width;
                rh = decoded.height;
            }
            try {
                selection = tools.selectRegionForAgent(current.document, opts.layerId, rgba, rw, rh, { ...opts, mode }).selection;
            }
            catch (error) {
                throw new create_project_types_1.ProjectError(400, 'invalid_project_document', h.reason(error));
            }
        }
        let result;
        try {
            result = tools.maskRegionForAgent(current.document, opts.layerId, selection, { action: opts.action, feather: opts.feather, inverted: opts.inverted });
        }
        catch (error) {
            throw new create_project_types_1.ProjectError(400, 'invalid_project_document', h.reason(error));
        }
        const input = (0, create_project_validation_1.projectInput)({ title: String(result.document.name ?? current.title), document: result.document }, await env.validator);
        const project = await env.store.save(owner, id, opts.expectedRev ?? current.revision, input, async () => {
            await (0, create_project_authorization_1.requireProjectAccess)(env.ctx, 'read', owner);
            await (0, create_project_authorization_1.requireProjectAccess)(env.ctx, 'change', owner);
        });
        res.status(201).json({ project, layerId: result.layerId, action: result.action, pointsCount: result.pointsCount, feather: result.feather, inverted: result.inverted });
    }));
}
