
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Router, type Request, type Response } from 'express';
import { ContractError } from './feature-contract';
import { modelDir, requireUuid } from './data-dir';
import { getModel, updateModel, type ModelRow, type QueryablePool } from './model-store';

export type PackageDataReader = (pkg: string, name: string) => Promise<unknown>;

export interface AutomatedRetrievalPolicy {
  readonly enabled: false;
  readonly vendor: string;
  readonly reason: string;
}

export interface BoughtPartSpec {
  readonly id: string;
  readonly kind: 'bought';
  readonly category: string;
  readonly name: string;
  readonly dimensionsMm: Readonly<Record<string, number>>;
  readonly massG: number;
  readonly approxUsd: number;
  readonly source: string;
  readonly sourceUrl: string;
}

export interface BoughtCatalogView {
  readonly available: boolean;
  readonly source: 'native' | 'sibling' | 'unavailable';
  readonly reason: string | null;
  readonly automatedRetrieval: AutomatedRetrievalPolicy;
  readonly parts: readonly BoughtPartSpec[];
}

export interface StepAttachmentMeta {
  readonly filename: string;
  readonly bytes: number;
  readonly sha256: string;
  readonly attachedAt: string;
}

export interface StoredBoughtPart {
  readonly partId: string;
  readonly qty: number;
  readonly notes?: string;
  readonly snapshot: {
    readonly name: string;
    readonly category: string;
    readonly dimensionsMm: Record<string, number>;
    readonly massG: number;
    readonly approxUsd: number;
    readonly source: string;
    readonly sourceUrl: string;
  };
  readonly step?: StepAttachmentMeta;
}

export interface BomLineRow {
  readonly kind: 'printed' | 'bought';
  readonly id: string;
  readonly name: string;
  readonly category: string;
  readonly qty: number;
  readonly dimensionsMm: Record<string, number>;
  readonly unitMassG: number | null;
  readonly totalMassG: number | null;
  readonly unitApproxUsd: number | null;
  readonly totalApproxUsd: number | null;
  readonly source: string;
  readonly sourceUrl: string | null;
  readonly notes: string;
  readonly stepAttached: boolean;
  readonly step: StepAttachmentMeta | null;
  readonly stepUrl: string | null;
}

export interface ModelBomResult {
  readonly modelId: string;
  readonly modelTitle: string;
  readonly revision: number;
  readonly catalogAvailable: boolean;
  readonly automatedRetrieval: AutomatedRetrievalPolicy;
  readonly rows: readonly BomLineRow[];
  readonly totals: {
    readonly printedCount: number;
    readonly boughtLineCount: number;
    readonly boughtQty: number;
    readonly stepAttachedCount: number;
    readonly totalMassG: number;
    readonly totalApproxUsd: number;
  };
}

export const MAX_BOUGHT_STEP_BYTES = 16 * 1024 * 1024;
const PART_ID_RE = /^[a-z0-9][a-z0-9-]{1,63}$/;
const DEFAULT_AUTOMATED_POLICY: AutomatedRetrievalPolicy = Object.freeze({
  enabled: false as const,
  vendor: 'McMaster-Carr',
  reason: 'Customer-approved API requires a business account, client certificate, and per-product subscription; manual person-downloaded STEP upload is used instead.',
});

/** @description Wrap the native kernel `ctx.intent('package.data.read')` port when present. */
export function nativePackageDataReader(ctx: Record<string, unknown> | undefined): PackageDataReader | undefined {
  const intent = ctx && typeof ctx.intent === 'function' ? (ctx.intent as (name: string, input: unknown) => Promise<unknown>) : null;
  if (!intent) return undefined;
  return async (pkg: string, name: string): Promise<unknown> => intent('package.data.read', { package: pkg, name });
}

function parseBoughtRow(raw: unknown): BoughtPartSpec | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || !PART_ID_RE.test(r.id) || r.kind !== 'bought') return null;
  if (typeof r.name !== 'string' || !r.name.trim() || typeof r.category !== 'string' || !r.category.trim()) return null;
  if (typeof r.massG !== 'number' || !Number.isFinite(r.massG) || r.massG <= 0) return null;
  if (typeof r.approxUsd !== 'number' || !Number.isFinite(r.approxUsd) || r.approxUsd <= 0) return null;
  if (typeof r.source !== 'string' || !r.source.trim() || typeof r.sourceUrl !== 'string' || !r.sourceUrl.startsWith('https://')) return null;
  if (!r.dimensionsMm || typeof r.dimensionsMm !== 'object' || Array.isArray(r.dimensionsMm)) return null;
  const dims: Record<string, number> = {};
  for (const [k, v] of Object.entries(r.dimensionsMm as Record<string, unknown>)) {
    if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) return null;
    dims[k] = v;
  }
  if (!Object.keys(dims).length) return null;
  return Object.freeze({
    id: r.id, kind: 'bought' as const, category: r.category.trim(), name: r.name.trim(),
    dimensionsMm: Object.freeze(dims), massG: r.massG, approxUsd: r.approxUsd,
    source: r.source.trim(), sourceUrl: r.sourceUrl.trim(),
  });
}

function parseCatalogPayload(payload: unknown, source: 'native' | 'sibling'): BoughtCatalogView {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { available: false, source: 'unavailable', reason: 'Circuit Lab bought-parts catalog payload is invalid.', automatedRetrieval: DEFAULT_AUTOMATED_POLICY, parts: [] };
  }
  const obj = payload as Record<string, unknown>;
  const auto = obj.automatedRetrieval as Record<string, unknown> | undefined;
  const policy: AutomatedRetrievalPolicy = auto && auto.enabled === false && typeof auto.vendor === 'string' && typeof auto.reason === 'string'
    ? Object.freeze({ enabled: false as const, vendor: auto.vendor, reason: auto.reason })
    : DEFAULT_AUTOMATED_POLICY;
  const rawParts = Array.isArray(obj.parts) ? obj.parts : [];
  const parts = rawParts.map(parseBoughtRow).filter((p): p is BoughtPartSpec => p !== null);
  if (!parts.length) {
    return { available: false, source: 'unavailable', reason: 'Circuit Lab bought-parts catalog contained no valid rows.', automatedRetrieval: policy, parts: [] };
  }
  return { available: true, source, reason: null, automatedRetrieval: policy, parts: Object.freeze(parts) };
}

/** @description Load Circuit Lab's bought-parts catalog natively via `package.data.read` or via sibling file outside the native sandbox. */
export async function loadBoughtPartsCatalogAsync(opts: { appPackageDir?: string; readPackageData?: PackageDataReader } = {}): Promise<BoughtCatalogView> {
  if (opts.readPackageData) {
    try {
      const payload = await opts.readPackageData('circuit-lab', 'bought-parts-catalog');
      return parseCatalogPayload(payload, 'native');
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'Circuit Lab bought-parts catalog is unavailable.';
      return { available: false, source: 'unavailable', reason, automatedRetrieval: DEFAULT_AUTOMATED_POLICY, parts: [] };
    }
  }
  const pkgDir = opts.appPackageDir || path.resolve(__dirname, '..');
  const sibling = path.resolve(pkgDir, '..', 'circuit-lab', 'catalog', 'bought-parts.json');
  if (!fs.existsSync(sibling)) {
    return { available: false, source: 'unavailable', reason: 'Circuit Lab is not installed beside CAD Studio.', automatedRetrieval: DEFAULT_AUTOMATED_POLICY, parts: [] };
  }
  try {
    return parseCatalogPayload(JSON.parse(fs.readFileSync(sibling, 'utf8')), 'sibling');
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'Circuit Lab bought-parts catalog could not be read.';
    return { available: false, source: 'unavailable', reason, automatedRetrieval: DEFAULT_AUTOMATED_POLICY, parts: [] };
  }
}

export function parseBoughtPartId(raw: unknown): string {
  const id = String(raw ?? '').trim();
  if (!PART_ID_RE.test(id)) throw new ContractError('partId must be a valid bought-part identifier', 'partId');
  return id;
}

export function parseBoughtQuantity(raw: unknown): number {
  const qty = raw === undefined ? 1 : Number(raw);
  if (!Number.isInteger(qty) || qty < 1 || qty > 1000) throw new ContractError('qty must be an integer between 1 and 1000', 'qty');
  return qty;
}

/** @description Validate a person-downloaded ISO-10303-21 STEP file before persisting it on the model's bought part. */
export function validateStepAttachment(filename: unknown, stepBase64: unknown): { filename: string; bytes: Buffer; sha256: string } {
  const baseName = path.basename(String(filename ?? '').trim()).replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 120);
  if (!baseName || !/\.(step|stp)$/i.test(baseName)) {
    throw new ContractError('STEP attachment filename must end in .step or .stp', 'filename');
  }
  if (typeof stepBase64 !== 'string' || !stepBase64.trim()) {
    throw new ContractError('stepBase64 must be a non-empty base64-encoded STEP file', 'stepBase64');
  }
  const cleaned = stepBase64.replace(/\s+/g, '');
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(cleaned) || cleaned.length % 4 !== 0) {
    throw new ContractError('stepBase64 is not valid base64', 'stepBase64');
  }
  const bytes = Buffer.from(cleaned, 'base64');
  if (!bytes.length || bytes.length > MAX_BOUGHT_STEP_BYTES) {
    throw new ContractError(`STEP attachment must be between 1 byte and ${MAX_BOUGHT_STEP_BYTES} bytes`, 'stepBase64');
  }
  const head = bytes.subarray(0, Math.min(bytes.length, 4096)).toString('utf8');
  const tail = bytes.subarray(Math.max(0, bytes.length - 1024)).toString('utf8');
  if (!head.includes('ISO-10303-21;') || !head.includes('HEADER;') || !bytes.includes('DATA;') || !tail.includes('END-ISO-10303-21;')) {
    throw new ContractError('Uploaded file is not a valid ISO-10303-21 STEP document', 'stepBase64');
  }
  const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
  return { filename: baseName, bytes, sha256 };
}

export function boughtStepFile(dataRoot: string, sub: string, modelId: string, partId: string): string {
  const cleanId = parseBoughtPartId(partId);
  const root = path.join(modelDir(dataRoot, sub, modelId), 'bought-steps');
  const file = path.resolve(root, `${cleanId}.step`);
  if (!file.startsWith(path.resolve(root) + path.sep)) throw new ContractError('Invalid bought part STEP path', 'partId');
  return file;
}

export function storeBoughtStep(dataRoot: string, sub: string, modelId: string, partId: string, bytes: Buffer): string {
  const file = boughtStepFile(dataRoot, sub, modelId, partId);
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  fs.writeFileSync(file, bytes, { mode: 0o600 });
  return file;
}

export function removeBoughtStep(dataRoot: string, sub: string, modelId: string, partId: string): void {
  const file = boughtStepFile(dataRoot, sub, modelId, partId);
  fs.rmSync(file, { force: true });
}

export function readStoredBoughtParts(model: ModelRow): StoredBoughtPart[] {
  const list = (model.settings as Record<string, unknown> | undefined)?.boughtParts;
  if (!Array.isArray(list)) return [];
  return list.filter((item): item is StoredBoughtPart => Boolean(item && typeof item === 'object' && typeof (item as StoredBoughtPart).partId === 'string'));
}

function round2(n: number): number { return Math.round(n * 100) / 100; }

function printedBomRow(model: ModelRow): BomLineRow {
  const report = model.report as Record<string, unknown> | null;
  const size = (report?.extentsMm as { size?: unknown } | undefined)?.size;
  const dims: Record<string, number> = Array.isArray(size) && size.length === 3 && size.every((n) => typeof n === 'number' && Number.isFinite(n))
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
export function buildModelBom(model: ModelRow, catalog: BoughtCatalogView, dataRoot: string, sub: string): ModelBomResult {
  const byId = new Map(catalog.parts.map((p) => [p.id, p]));
  const printed = printedBomRow(model);
  const rows: BomLineRow[] = [printed];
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
    const attached = Boolean(stored.step && fs.existsSync(file));
    boughtQty += qty;
    if (attached) stepAttachedCount += 1;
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

export interface BoughtBomRouteDeps {
  pool: QueryablePool;
  dataRoot: string;
  callerSub: (req: Request) => string | null;
  appPackageDir?: string;
  readPackageData?: PackageDataReader;
}

type BomRequest = Request & { cadSub?: string; cadModel?: ModelRow };

function refuseBom(res: Response, error: unknown): boolean {
  if (error instanceof ContractError) { res.status(400).json({ error: 'invalid_input', field: error.field, message: error.message }); return true; }
  if (error instanceof RangeError) { res.status(400).json({ error: 'invalid_id', message: error.message }); return true; }
  return false;
}

function upsertBoughtRow(existing: StoredBoughtPart[], spec: BoughtPartSpec, qty: number, notes: string): StoredBoughtPart[] {
  const snapshot = { name: spec.name, category: spec.category, dimensionsMm: { ...spec.dimensionsMm }, massG: spec.massG, approxUsd: spec.approxUsd, source: spec.source, sourceUrl: spec.sourceUrl };
  const idx = existing.findIndex((row) => row.partId === spec.id);
  const next = [...existing];
  const prev = idx >= 0 ? existing[idx] : undefined;
  const entry: StoredBoughtPart = { partId: spec.id, qty, notes, snapshot, ...(prev?.step ? { step: prev.step } : {}) };
  if (idx >= 0) next[idx] = entry;
  else next.push(entry);
  return next;
}

async function requireOwnedModel(deps: BoughtBomRouteDeps, req: BomRequest, res: Response): Promise<{ sub: string; model: ModelRow } | null> {
  const sub = deps.callerSub(req);
  if (!sub) { res.status(401).json({ error: 'not_authenticated' }); return null; }
  try {
    const model = await getModel(deps.pool, sub, requireUuid(String(req.params.modelId ?? '')));
    if (!model) { res.status(404).json({ error: 'model_not_found' }); return null; }
    return { sub, model };
  } catch (error) {
    if (!refuseBom(res, error)) res.status(500).json({ error: 'load_failed' });
    return null;
  }
}

async function handleAddBought(deps: BoughtBomRouteDeps, loadCatalog: () => Promise<BoughtCatalogView>, req: BomRequest, res: Response): Promise<void> {
  const ctx = await requireOwnedModel(deps, req, res);
  if (!ctx) return;
  const body = (req.body ?? {}) as Record<string, unknown>;
  try {
    const partId = parseBoughtPartId(body.partId);
    const qty = parseBoughtQuantity(body.qty);
    const notes = String(body.notes ?? '').replace(/\s+/g, ' ').trim().slice(0, 240);
    const catalog = await loadCatalog();
    if (!catalog.available) { res.status(503).json({ error: 'bought_catalog_unavailable', message: catalog.reason || 'Circuit Lab bought-parts catalog is unavailable.' }); return; }
    const spec = catalog.parts.find((p) => p.id === partId);
    if (!spec) { res.status(404).json({ error: 'bought_part_not_found', partId, message: `Unknown bought part: ${partId}` }); return; }
    const boughtParts = upsertBoughtRow(readStoredBoughtParts(ctx.model), spec, qty, notes);
    const updated = (await updateModel(deps.pool, ctx.sub, ctx.model.model_id, { settings: { ...ctx.model.settings, boughtParts } })) ?? ctx.model;
    res.status(200).json({ bom: buildModelBom(updated, catalog, deps.dataRoot, ctx.sub) });
  } catch (error) {
    if (!refuseBom(res, error)) res.status(500).json({ error: 'bom_update_failed' });
  }
}

async function handleDeleteBought(deps: BoughtBomRouteDeps, loadCatalog: () => Promise<BoughtCatalogView>, req: BomRequest, res: Response): Promise<void> {
  const ctx = await requireOwnedModel(deps, req, res);
  if (!ctx) return;
  try {
    const partId = parseBoughtPartId(req.params.partId);
    const current = readStoredBoughtParts(ctx.model);
    const next = current.filter((row) => row.partId !== partId);
    if (next.length === current.length) { res.status(404).json({ error: 'bought_part_not_in_bom', partId }); return; }
    removeBoughtStep(deps.dataRoot, ctx.sub, ctx.model.model_id, partId);
    const updated = (await updateModel(deps.pool, ctx.sub, ctx.model.model_id, { settings: { ...ctx.model.settings, boughtParts: next } })) ?? ctx.model;
    res.json({ bom: buildModelBom(updated, await loadCatalog(), deps.dataRoot, ctx.sub) });
  } catch (error) {
    if (!refuseBom(res, error)) res.status(500).json({ error: 'bom_delete_failed' });
  }
}

async function handleAttachStep(deps: BoughtBomRouteDeps, loadCatalog: () => Promise<BoughtCatalogView>, req: BomRequest, res: Response): Promise<void> {
  const ctx = await requireOwnedModel(deps, req, res);
  if (!ctx) return;
  const body = (req.body ?? {}) as Record<string, unknown>;
  try {
    const partId = parseBoughtPartId(req.params.partId);
    const current = readStoredBoughtParts(ctx.model);
    const idx = current.findIndex((row) => row.partId === partId);
    if (idx < 0) { res.status(404).json({ error: 'bought_part_not_in_bom', partId, message: 'Add the bought part to this design before attaching a STEP file.' }); return; }
    const validated = validateStepAttachment(body.filename, body.stepBase64);
    storeBoughtStep(deps.dataRoot, ctx.sub, ctx.model.model_id, partId, validated.bytes);
    const step: StepAttachmentMeta = { filename: validated.filename, bytes: validated.bytes.length, sha256: validated.sha256, attachedAt: new Date().toISOString() };
    const next = current.map((row, i) => (i === idx ? { ...row, step } : row));
    const updated = (await updateModel(deps.pool, ctx.sub, ctx.model.model_id, { settings: { ...ctx.model.settings, boughtParts: next } })) ?? ctx.model;
    res.status(201).json({ attachment: step, bom: buildModelBom(updated, await loadCatalog(), deps.dataRoot, ctx.sub) });
  } catch (error) {
    if (!refuseBom(res, error)) res.status(500).json({ error: 'step_attach_failed' });
  }
}

async function handleDownloadStep(deps: BoughtBomRouteDeps, req: BomRequest, res: Response): Promise<void> {
  const ctx = await requireOwnedModel(deps, req, res);
  if (!ctx) return;
  try {
    const partId = parseBoughtPartId(req.params.partId);
    const row = readStoredBoughtParts(ctx.model).find((item) => item.partId === partId);
    const file = boughtStepFile(deps.dataRoot, ctx.sub, ctx.model.model_id, partId);
    if (!row?.step || !fs.existsSync(file)) { res.status(404).json({ error: 'step_attachment_not_found' }); return; }
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Disposition', `attachment; filename="${row.step.filename}"`);
    res.type('application/step');
    res.sendFile(file);
  } catch (error) {
    if (!refuseBom(res, error)) res.status(500).json({ error: 'step_download_failed' });
  }
}

/** @description Mount owner-scoped bought-parts catalog and combined printed+bought BOM routes under /api/cad-studio. */
export function createBoughtBomRoutes(deps: BoughtBomRouteDeps): Router {
  const router = Router();
  const loadCatalog = () => loadBoughtPartsCatalogAsync({ appPackageDir: deps.appPackageDir, readPackageData: deps.readPackageData });

  router.get('/bought-catalog', async (req: Request, res: Response) => {
    if (!deps.callerSub(req)) { res.status(401).json({ error: 'not_authenticated' }); return; }
    res.setHeader('Cache-Control', 'private, no-store');
    res.json(await loadCatalog());
  });
  router.get('/models/:modelId/bom', async (req: BomRequest, res: Response) => {
    const ctx = await requireOwnedModel(deps, req, res);
    if (!ctx) return;
    res.setHeader('Cache-Control', 'private, no-store');
    res.json(buildModelBom(ctx.model, await loadCatalog(), deps.dataRoot, ctx.sub));
  });
  router.post('/models/:modelId/bom/bought', (req, res) => { void handleAddBought(deps, loadCatalog, req as BomRequest, res); });
  router.delete('/models/:modelId/bom/bought/:partId', (req, res) => { void handleDeleteBought(deps, loadCatalog, req as BomRequest, res); });
  router.post('/models/:modelId/bom/bought/:partId/step', (req, res) => { void handleAttachStep(deps, loadCatalog, req as BomRequest, res); });
  router.get('/models/:modelId/bom/bought/:partId/step', (req, res) => { void handleDownloadStep(deps, req as BomRequest, res); });

  return router;
}
