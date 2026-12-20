"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerVisualInspectRoutes = registerVisualInspectRoutes;
/**
 * Consent-gated, owner-only bounded visual inspection route
 * (CREATE-TOOL-CREATE-28: The assistant can see the picture).
 *
 * Renders a bounded (<= 512 px) owner-only composite of the saved project via sharp
 * and measures actual WCAG 2.1 text contrast against the exact rendered pixels
 * beneath each visible text layer, returning both the deterministic pixel findings
 * and the bounded owner-only PNG snapshot for vision-capable assistants — strictly
 * requiring explicit per-request consent: true and [project.view, project.read].
 *
 */
const node_crypto_1 = require("node:crypto");
const node_path_1 = require("node:path");
const node_url_1 = require("node:url");
const sharp_1 = __importDefault(require("sharp"));
const create_project_types_1 = require("./create-project-types");
const create_project_validation_1 = require("./create-project-validation");
const create_project_authorization_1 = require("./create-project-authorization");
const create_project_assets_1 = require("./create-project-assets");
const create_raster_export_1 = require("./create-raster-export");
const visualCache = new Map();
function loadVisualInspect(packageRoot) {
    const file = (0, node_path_1.resolve)(packageRoot, 'tools', 'editor', 'visual-inspect.mjs');
    let loaded = visualCache.get(file);
    if (!loaded) {
        const url = (0, node_url_1.pathToFileURL)(file);
        loaded = import(url.href);
        visualCache.set(file, loaded);
    }
    return loaded;
}
function parseVisualInspectInput(body) {
    (0, create_project_validation_1.exactFields)(body, ['id', 'baseRevision', 'consent', 'question', 'maxDimension', 'includeImage']);
    if (body.consent !== true) {
        throw new create_project_types_1.ProjectError(400, 'visual_inspect_consent_required', 'Visual inspection requires explicit consent: true before rendering project pixels');
    }
    const expectedRev = body.baseRevision === undefined ? undefined : (0, create_project_validation_1.baseRevision)(body.baseRevision);
    const question = body.question === undefined ? '' : String(body.question).trim();
    if (question.length > 400)
        throw new create_project_types_1.ProjectError(400, 'invalid_visual_inspect_request', 'Question must be at most 400 characters');
    let maxDimension = 512;
    if (body.maxDimension !== undefined) {
        const n = Number(body.maxDimension);
        if (!Number.isInteger(n) || n < 64 || n > 512) {
            throw new create_project_types_1.ProjectError(400, 'invalid_visual_inspect_request', 'maxDimension must be an integer between 64 and 512');
        }
        maxDimension = n;
    }
    if (body.includeImage !== undefined && typeof body.includeImage !== 'boolean') {
        throw new create_project_types_1.ProjectError(400, 'invalid_visual_inspect_request', 'includeImage must be a boolean');
    }
    return { expectedRev, question, maxDimension, includeImage: body.includeImage !== false };
}
function boundedDims(docW, docH, maxDim) {
    const longest = Math.max(1, docW, docH);
    if (longest <= maxDim)
        return { width: Math.max(1, Math.round(docW)), height: Math.max(1, Math.round(docH)) };
    const s = maxDim / longest;
    return { width: Math.max(1, Math.round(docW * s)), height: Math.max(1, Math.round(docH * s)) };
}
async function renderRgba(doc, dims, deps) {
    const rendered = await (0, create_raster_export_1.renderProjectRaster)(doc, { format: 'png', quality: 92, width: dims.width, height: dims.height }, deps);
    const raw = await (0, sharp_1.default)(rendered.bytes).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    return { bytes: rendered.bytes, sha256: rendered.sha256, rgba: new Uint8Array(raw.data), width: raw.info.width, height: raw.info.height };
}
function visibleTextTargets(doc) {
    const layers = (Array.isArray(doc.layers) ? doc.layers : []);
    const childIds = new Set();
    for (const l of layers)
        if (l.type === 'group' && Array.isArray(l.children))
            for (const cid of l.children)
                childIds.add(String(cid));
    const out = [];
    for (let i = 0; i < layers.length && out.length < 16; i++) {
        const l = layers[i];
        if (l.type === 'text' && l.visible !== false && !childIds.has(String(l.id)))
            out.push({ layer: l, index: i });
    }
    return out;
}
/** Register consent-gated owner-only visual inspection route (POST /projects/:id/visual-inspect). */
function registerVisualInspectRoutes(router, env, helpers, packageRoot) {
    const visual = loadVisualInspect(packageRoot);
    const agent = (0, create_project_validation_1.loadProjectAgent)(packageRoot);
    router.post('/projects/:id/visual-inspect', helpers.admit('read'), helpers.bodyParser, helpers.handler('read', async (req, res, owner) => {
        const body = (req.body ?? {});
        const id = (0, create_project_validation_1.projectId)(req.params.id);
        if (body.id !== undefined && (0, create_project_validation_1.projectId)(body.id) !== id)
            throw new create_project_types_1.ProjectError(400, 'invalid_project_id');
        const opts = parseVisualInspectInput(body);
        const current = await env.store.get(owner, id);
        if (opts.expectedRev !== undefined && current.revision !== opts.expectedRev)
            throw new create_project_types_1.ProjectError(409, 'project_revision_conflict');
        await (0, create_project_authorization_1.requireProjectAccess)(env.ctx, 'read', owner);
        const doc = current.document;
        const tools = await agent;
        const mod = await visual;
        const dims = boundedDims(Number(doc.width), Number(doc.height), opts.maxDimension);
        const assetCache = new Map();
        const deps = {
            exportSvg: (d) => tools.exportProjectSvgForAgent(d),
            readAsset: async (uuid) => {
                if (!assetCache.has(uuid))
                    assetCache.set(uuid, await (0, create_project_assets_1.readProjectImage)(env.dataRoot, env.store, owner, uuid));
                return assetCache.get(uuid);
            },
            applyRetouch: tools.applyRetouchStrokes,
            applyTransformWarp: tools.applyLayerTransformWarp,
        };
        const full = await renderRgba(doc, dims, deps);
        const allLayers = (Array.isArray(doc.layers) ? doc.layers : []);
        const textReadability = [];
        for (const target of visibleTextTargets(doc)) {
            const belowDoc = { ...doc, layers: allLayers.slice(0, target.index) };
            const below = await renderRgba(belowDoc, { width: full.width, height: full.height }, deps);
            textReadability.push(mod.evaluateTextReadability(target.layer, doc, below.rgba, full.width, full.height));
        }
        const composition = mod.analyzeVisualComposition(full.rgba, full.width, full.height);
        const summary = mod.summarizeVisualInspection({ textReadability, composition, question: opts.question });
        await (0, create_project_authorization_1.requireProjectAccess)(env.ctx, 'read', owner);
        const sha = full.sha256 || (0, node_crypto_1.createHash)('sha256').update(full.bytes).digest('hex');
        const renderSnapshot = opts.includeImage
            ? {
                mimeType: 'image/png',
                width: full.width,
                height: full.height,
                bytes: full.bytes.length,
                sha256: sha,
                dataUrl: `data:image/png;base64,${full.bytes.toString('base64')}`,
            }
            : null;
        res.json({
            projectId: id,
            revision: current.revision,
            consentVerified: true,
            dimensions: { width: Number(doc.width), height: Number(doc.height) },
            renderedDimensions: { width: full.width, height: full.height },
            question: opts.question || null,
            ...summary,
            textReadability,
            composition,
            ...(renderSnapshot ? { renderSnapshot } : {}),
        });
    }));
}
