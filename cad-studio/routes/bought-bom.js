"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.MAX_BOUGHT_STEP_BYTES = void 0;
exports.nativePackageDataReader = nativePackageDataReader;
exports.loadBoughtPartsCatalogAsync = loadBoughtPartsCatalogAsync;
exports.parseBoughtPartId = parseBoughtPartId;
exports.parseBoughtQuantity = parseBoughtQuantity;
exports.validateStepAttachment = validateStepAttachment;
exports.boughtStepFile = boughtStepFile;
exports.storeBoughtStep = storeBoughtStep;
exports.removeBoughtStep = removeBoughtStep;
exports.readStoredBoughtParts = readStoredBoughtParts;
exports.buildModelBom = buildModelBom;
exports.createBoughtBomRoutes = createBoughtBomRoutes;
const node_crypto_1 = __importDefault(require("node:crypto"));
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
const express_1 = require("express");
const feature_contract_1 = require("./feature-contract");
const data_dir_1 = require("./data-dir");
const model_store_1 = require("./model-store");
exports.MAX_BOUGHT_STEP_BYTES = 16 * 1024 * 1024;
const PART_ID_RE = /^[a-z0-9][a-z0-9-]{1,63}$/;
const DEFAULT_AUTOMATED_POLICY = Object.freeze({
    enabled: false,
    vendor: 'McMaster-Carr',
    reason: 'Customer-approved API requires a business account, client certificate, and per-product subscription; manual person-downloaded STEP upload is used instead.',
});
/** @description Wrap the native kernel `ctx.intent('package.data.read')` port when present. */
function nativePackageDataReader(ctx) {
    const intent = ctx && typeof ctx.intent === 'function' ? ctx.intent : null;
    if (!intent)
        return undefined;
    return async (pkg, name) => intent('package.data.read', { package: pkg, name });
}
function parseBoughtRow(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw))
        return null;
    const r = raw;
    if (typeof r.id !== 'string' || !PART_ID_RE.test(r.id) || r.kind !== 'bought')
        return null;
    if (typeof r.name !== 'string' || !r.name.trim() || typeof r.category !== 'string' || !r.category.trim())
        return null;
    if (typeof r.massG !== 'number' || !Number.isFinite(r.massG) || r.massG <= 0)
        return null;
    if (typeof r.approxUsd !== 'number' || !Number.isFinite(r.approxUsd) || r.approxUsd <= 0)
        return null;
    if (typeof r.source !== 'string' || !r.source.trim() || typeof r.sourceUrl !== 'string' || !r.sourceUrl.startsWith('https://'))
        return null;
    if (!r.dimensionsMm || typeof r.dimensionsMm !== 'object' || Array.isArray(r.dimensionsMm))
        return null;
    const dims = {};
    for (const [k, v] of Object.entries(r.dimensionsMm)) {
        if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0)
            return null;
        dims[k] = v;
    }
    if (!Object.keys(dims).length)
        return null;
    return Object.freeze({
        id: r.id, kind: 'bought', category: r.category.trim(), name: r.name.trim(),
        dimensionsMm: Object.freeze(dims), massG: r.massG, approxUsd: r.approxUsd,
        source: r.source.trim(), sourceUrl: r.sourceUrl.trim(),
    });
}
function parseCatalogPayload(payload, source) {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
        return { available: false, source: 'unavailable', reason: 'Circuit Lab bought-parts catalog payload is invalid.', automatedRetrieval: DEFAULT_AUTOMATED_POLICY, parts: [] };
    }
    const obj = payload;
    const auto = obj.automatedRetrieval;
    const policy = auto && auto.enabled === false && typeof auto.vendor === 'string' && typeof auto.reason === 'string'
        ? Object.freeze({ enabled: false, vendor: auto.vendor, reason: auto.reason })
        : DEFAULT_AUTOMATED_POLICY;
    const rawParts = Array.isArray(obj.parts) ? obj.parts : [];
    const parts = rawParts.map(parseBoughtRow).filter((p) => p !== null);
    if (!parts.length) {
        return { available: false, source: 'unavailable', reason: 'Circuit Lab bought-parts catalog contained no valid rows.', automatedRetrieval: policy, parts: [] };
    }
    return { available: true, source, reason: null, automatedRetrieval: policy, parts: Object.freeze(parts) };
}
/** @description Load Circuit Lab's bought-parts catalog natively via `package.data.read` or via sibling file outside the native sandbox. */
async function loadBoughtPartsCatalogAsync(opts = {}) {
    if (opts.readPackageData) {
        try {
            const payload = await opts.readPackageData('circuit-lab', 'bought-parts-catalog');
            return parseCatalogPayload(payload, 'native');
        }
        catch (error) {
            const reason = error instanceof Error ? error.message : 'Circuit Lab bought-parts catalog is unavailable.';
            return { available: false, source: 'unavailable', reason, automatedRetrieval: DEFAULT_AUTOMATED_POLICY, parts: [] };
        }
    }
    const pkgDir = opts.appPackageDir || node_path_1.default.resolve(__dirname, '..');
    const sibling = node_path_1.default.resolve(pkgDir, '..', 'circuit-lab', 'catalog', 'bought-parts.json');
    if (!node_fs_1.default.existsSync(sibling)) {
        return { available: false, source: 'unavailable', reason: 'Circuit Lab is not installed beside CAD Studio.', automatedRetrieval: DEFAULT_AUTOMATED_POLICY, parts: [] };
    }
    try {
        return parseCatalogPayload(JSON.parse(node_fs_1.default.readFileSync(sibling, 'utf8')), 'sibling');
    }
    catch (error) {
        const reason = error instanceof Error ? error.message : 'Circuit Lab bought-parts catalog could not be read.';
        return { available: false, source: 'unavailable', reason, automatedRetrieval: DEFAULT_AUTOMATED_POLICY, parts: [] };
    }
}
function parseBoughtPartId(raw) {
    const id = String(raw ?? '').trim();
    if (!PART_ID_RE.test(id))
        throw new feature_contract_1.ContractError('partId must be a valid bought-part identifier', 'partId');
    return id;
}
function parseBoughtQuantity(raw) {
    const qty = raw === undefined ? 1 : Number(raw);
    if (!Number.isInteger(qty) || qty < 1 || qty > 1000)
        throw new feature_contract_1.ContractError('qty must be an integer between 1 and 1000', 'qty');
    return qty;
}
/** @description Validate a person-downloaded ISO-10303-21 STEP file before persisting it on the model's bought part. */
function validateStepAttachment(filename, stepBase64) {
    const baseName = node_path_1.default.basename(String(filename ?? '').trim()).replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 120);
    if (!baseName || !/\.(step|stp)$/i.test(baseName)) {
        throw new feature_contract_1.ContractError('STEP attachment filename must end in .step or .stp', 'filename');
    }
    if (typeof stepBase64 !== 'string' || !stepBase64.trim()) {
        throw new feature_contract_1.ContractError('stepBase64 must be a non-empty base64-encoded STEP file', 'stepBase64');
    }
    const cleaned = stepBase64.replace(/\s+/g, '');
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(cleaned) || cleaned.length % 4 !== 0) {
        throw new feature_contract_1.ContractError('stepBase64 is not valid base64', 'stepBase64');
    }
    const bytes = Buffer.from(cleaned, 'base64');
    if (!bytes.length || bytes.length > exports.MAX_BOUGHT_STEP_BYTES) {
        throw new feature_contract_1.ContractError(`STEP attachment must be between 1 byte and ${exports.MAX_BOUGHT_STEP_BYTES} bytes`, 'stepBase64');
    }
    const head = bytes.subarray(0, Math.min(bytes.length, 4096)).toString('utf8');
    const tail = bytes.subarray(Math.max(0, bytes.length - 1024)).toString('utf8');
    if (!head.includes('ISO-10303-21;') || !head.includes('HEADER;') || !bytes.includes('DATA;') || !tail.includes('END-ISO-10303-21;')) {
        throw new feature_contract_1.ContractError('Uploaded file is not a valid ISO-10303-21 STEP document', 'stepBase64');
    }
    const sha256 = node_crypto_1.default.createHash('sha256').update(bytes).digest('hex');
    return { filename: baseName, bytes, sha256 };
}
function boughtStepFile(dataRoot, sub, modelId, partId) {
    const cleanId = parseBoughtPartId(partId);
    const root = node_path_1.default.join((0, data_dir_1.modelDir)(dataRoot, sub, modelId), 'bought-steps');
    const file = node_path_1.default.resolve(root, `${cleanId}.step`);
    if (!file.startsWith(node_path_1.default.resolve(root) + node_path_1.default.sep))
        throw new feature_contract_1.ContractError('Invalid bought part STEP path', 'partId');
    return file;
}
function storeBoughtStep(dataRoot, sub, modelId, partId, bytes) {
    const file = boughtStepFile(dataRoot, sub, modelId, partId);
    node_fs_1.default.mkdirSync(node_path_1.default.dirname(file), { recursive: true, mode: 0o700 });
    node_fs_1.default.writeFileSync(file, bytes, { mode: 0o600 });
    return file;
}
function removeBoughtStep(dataRoot, sub, modelId, partId) {
    const file = boughtStepFile(dataRoot, sub, modelId, partId);
    node_fs_1.default.rmSync(file, { force: true });
}
function readStoredBoughtParts(model) {
    const list = model.settings?.boughtParts;
    if (!Array.isArray(list))
        return [];
    return list.filter((item) => Boolean(item && typeof item === 'object' && typeof item.partId === 'string'));
}
function round2(n) { return Math.round(n * 100) / 100; }
function printedBomRow(model) {
    const report = model.report;
    const size = report?.extentsMm?.size;
    const dims = Array.isArray(size) && size.length === 3 && size.every((n) => typeof n === 'number' && Number.isFinite(n))
        ? { x: round2(size[0]), y: round2(size[1]), z: round2(size[2]) }
        : {};
    const mass = typeof report?.massG === 'number' && Number.isFinite(report.massG) ? round2(report.massG) : null;
    const stepUrl = model.revision > 0 ? `/api/cad-studio/models/${encodeURIComponent(model.model_id)}/artifacts/step?revision=${model.revision}&download=1` : null;
    return {
        kind: 'printed', id: model.model_id, name: model.title, category: 'printed-part', qty: 1,
        dimensionsMm: dims, unitMassG: mass, totalMassG: mass, unitApproxUsd: null, totalApproxUsd: null,
        source: model.revision > 0 ? `CAD Studio revision ${model.revision}` : 'CAD Studio draft (not built yet)',
        sourceUrl: null, notes: '', stepAttached: model.revision > 0, step: null, stepUrl,
    };
}
/** @description Build the unified printed + bought Bill of Materials for a CAD Studio model. */
function buildModelBom(model, catalog, dataRoot, sub) {
    const byId = new Map(catalog.parts.map((p) => [p.id, p]));
    const printed = printedBomRow(model);
    const rows = [printed];
    let boughtQty = 0;
    let stepAttachedCount = 0;
    let totalMassG = printed.totalMassG ?? 0;
    let totalApproxUsd = 0;
    for (const stored of readStoredBoughtParts(model)) {
        const live = byId.get(stored.partId);
        const meta = live ?? stored.snapshot;
        const qty = Number.isInteger(stored.qty) && stored.qty > 0 ? stored.qty : 1;
        const lineMass = round2(meta.massG * qty);
        const lineUsd = round2(meta.approxUsd * qty);
        const file = boughtStepFile(dataRoot, sub, model.model_id, stored.partId);
        const attached = Boolean(stored.step && node_fs_1.default.existsSync(file));
        boughtQty += qty;
        if (attached)
            stepAttachedCount += 1;
        totalMassG += lineMass;
        totalApproxUsd += lineUsd;
        rows.push({
            kind: 'bought', id: stored.partId, name: meta.name, category: meta.category, qty,
            dimensionsMm: { ...meta.dimensionsMm }, unitMassG: meta.massG, totalMassG: lineMass,
            unitApproxUsd: meta.approxUsd, totalApproxUsd: lineUsd, source: meta.source, sourceUrl: meta.sourceUrl,
            notes: stored.notes || '', stepAttached: attached, step: attached ? (stored.step ?? null) : null,
            stepUrl: attached ? `/api/cad-studio/models/${encodeURIComponent(model.model_id)}/bom/bought/${encodeURIComponent(stored.partId)}/step` : null,
        });
    }
    return {
        modelId: model.model_id, modelTitle: model.title, revision: model.revision,
        catalogAvailable: catalog.available, automatedRetrieval: catalog.automatedRetrieval,
        rows,
        totals: {
            printedCount: 1, boughtLineCount: rows.length - 1, boughtQty, stepAttachedCount,
            totalMassG: round2(totalMassG), totalApproxUsd: round2(totalApproxUsd),
        },
    };
}
function refuseBom(res, error) {
    if (error instanceof feature_contract_1.ContractError) {
        res.status(400).json({ error: 'invalid_input', field: error.field, message: error.message });
        return true;
    }
    if (error instanceof RangeError) {
        res.status(400).json({ error: 'invalid_id', message: error.message });
        return true;
    }
    return false;
}
function upsertBoughtRow(existing, spec, qty, notes) {
    const snapshot = { name: spec.name, category: spec.category, dimensionsMm: { ...spec.dimensionsMm }, massG: spec.massG, approxUsd: spec.approxUsd, source: spec.source, sourceUrl: spec.sourceUrl };
    const idx = existing.findIndex((row) => row.partId === spec.id);
    const next = [...existing];
    const prev = idx >= 0 ? existing[idx] : undefined;
    const entry = { partId: spec.id, qty, notes, snapshot, ...(prev?.step ? { step: prev.step } : {}) };
    if (idx >= 0)
        next[idx] = entry;
    else
        next.push(entry);
    return next;
}
async function requireOwnedModel(deps, req, res) {
    const sub = deps.callerSub(req);
    if (!sub) {
        res.status(401).json({ error: 'not_authenticated' });
        return null;
    }
    try {
        const model = await (0, model_store_1.getModel)(deps.pool, sub, (0, data_dir_1.requireUuid)(String(req.params.modelId ?? '')));
        if (!model) {
            res.status(404).json({ error: 'model_not_found' });
            return null;
        }
        return { sub, model };
    }
    catch (error) {
        if (!refuseBom(res, error))
            res.status(500).json({ error: 'load_failed' });
        return null;
    }
}
async function handleAddBought(deps, loadCatalog, req, res) {
    const ctx = await requireOwnedModel(deps, req, res);
    if (!ctx)
        return;
    const body = (req.body ?? {});
    try {
        const partId = parseBoughtPartId(body.partId);
        const qty = parseBoughtQuantity(body.qty);
        const notes = String(body.notes ?? '').replace(/\s+/g, ' ').trim().slice(0, 240);
        const catalog = await loadCatalog();
        if (!catalog.available) {
            res.status(503).json({ error: 'bought_catalog_unavailable', message: catalog.reason || 'Circuit Lab bought-parts catalog is unavailable.' });
            return;
        }
        const spec = catalog.parts.find((p) => p.id === partId);
        if (!spec) {
            res.status(404).json({ error: 'bought_part_not_found', partId, message: `Unknown bought part: ${partId}` });
            return;
        }
        const boughtParts = upsertBoughtRow(readStoredBoughtParts(ctx.model), spec, qty, notes);
        const updated = (await (0, model_store_1.updateModel)(deps.pool, ctx.sub, ctx.model.model_id, { settings: { ...ctx.model.settings, boughtParts } })) ?? ctx.model;
        res.status(200).json({ bom: buildModelBom(updated, catalog, deps.dataRoot, ctx.sub) });
    }
    catch (error) {
        if (!refuseBom(res, error))
            res.status(500).json({ error: 'bom_update_failed' });
    }
}
async function handleDeleteBought(deps, loadCatalog, req, res) {
    const ctx = await requireOwnedModel(deps, req, res);
    if (!ctx)
        return;
    try {
        const partId = parseBoughtPartId(req.params.partId);
        const current = readStoredBoughtParts(ctx.model);
        const next = current.filter((row) => row.partId !== partId);
        if (next.length === current.length) {
            res.status(404).json({ error: 'bought_part_not_in_bom', partId });
            return;
        }
        removeBoughtStep(deps.dataRoot, ctx.sub, ctx.model.model_id, partId);
        const updated = (await (0, model_store_1.updateModel)(deps.pool, ctx.sub, ctx.model.model_id, { settings: { ...ctx.model.settings, boughtParts: next } })) ?? ctx.model;
        res.json({ bom: buildModelBom(updated, await loadCatalog(), deps.dataRoot, ctx.sub) });
    }
    catch (error) {
        if (!refuseBom(res, error))
            res.status(500).json({ error: 'bom_delete_failed' });
    }
}
async function handleAttachStep(deps, loadCatalog, req, res) {
    const ctx = await requireOwnedModel(deps, req, res);
    if (!ctx)
        return;
    const body = (req.body ?? {});
    try {
        const partId = parseBoughtPartId(req.params.partId);
        const current = readStoredBoughtParts(ctx.model);
        const idx = current.findIndex((row) => row.partId === partId);
        if (idx < 0) {
            res.status(404).json({ error: 'bought_part_not_in_bom', partId, message: 'Add the bought part to this design before attaching a STEP file.' });
            return;
        }
        const validated = validateStepAttachment(body.filename, body.stepBase64);
        storeBoughtStep(deps.dataRoot, ctx.sub, ctx.model.model_id, partId, validated.bytes);
        const step = { filename: validated.filename, bytes: validated.bytes.length, sha256: validated.sha256, attachedAt: new Date().toISOString() };
        const next = current.map((row, i) => (i === idx ? { ...row, step } : row));
        const updated = (await (0, model_store_1.updateModel)(deps.pool, ctx.sub, ctx.model.model_id, { settings: { ...ctx.model.settings, boughtParts: next } })) ?? ctx.model;
        res.status(201).json({ attachment: step, bom: buildModelBom(updated, await loadCatalog(), deps.dataRoot, ctx.sub) });
    }
    catch (error) {
        if (!refuseBom(res, error))
            res.status(500).json({ error: 'step_attach_failed' });
    }
}
async function handleDownloadStep(deps, req, res) {
    const ctx = await requireOwnedModel(deps, req, res);
    if (!ctx)
        return;
    try {
        const partId = parseBoughtPartId(req.params.partId);
        const row = readStoredBoughtParts(ctx.model).find((item) => item.partId === partId);
        const file = boughtStepFile(deps.dataRoot, ctx.sub, ctx.model.model_id, partId);
        if (!row?.step || !node_fs_1.default.existsSync(file)) {
            res.status(404).json({ error: 'step_attachment_not_found' });
            return;
        }
        res.setHeader('Cache-Control', 'private, no-store');
        res.setHeader('Content-Disposition', `attachment; filename="${row.step.filename}"`);
        res.type('application/step');
        res.sendFile(file);
    }
    catch (error) {
        if (!refuseBom(res, error))
            res.status(500).json({ error: 'step_download_failed' });
    }
}
/** @description Mount owner-scoped bought-parts catalog and combined printed+bought BOM routes under /api/cad-studio. */
function createBoughtBomRoutes(deps) {
    const router = (0, express_1.Router)();
    const loadCatalog = () => loadBoughtPartsCatalogAsync({ appPackageDir: deps.appPackageDir, readPackageData: deps.readPackageData });
    router.get('/bought-catalog', async (req, res) => {
        if (!deps.callerSub(req)) {
            res.status(401).json({ error: 'not_authenticated' });
            return;
        }
        res.setHeader('Cache-Control', 'private, no-store');
        res.json(await loadCatalog());
    });
    router.get('/models/:modelId/bom', async (req, res) => {
        const ctx = await requireOwnedModel(deps, req, res);
        if (!ctx)
            return;
        res.setHeader('Cache-Control', 'private, no-store');
        res.json(buildModelBom(ctx.model, await loadCatalog(), deps.dataRoot, ctx.sub));
    });
    router.post('/models/:modelId/bom/bought', (req, res) => { void handleAddBought(deps, loadCatalog, req, res); });
    router.delete('/models/:modelId/bom/bought/:partId', (req, res) => { void handleDeleteBought(deps, loadCatalog, req, res); });
    router.post('/models/:modelId/bom/bought/:partId/step', (req, res) => { void handleAttachStep(deps, loadCatalog, req, res); });
    router.get('/models/:modelId/bom/bought/:partId/step', (req, res) => { void handleDownloadStep(deps, req, res); });
    return router;
}
//# sourceMappingURL=bought-bom.js.map