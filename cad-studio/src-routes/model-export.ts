export const VALID_MODEL_STATES = ['draft', 'built', 'failed'] as const;
export const VALID_BASE_KINDS = ['box', 'cylinder', 'sketch', 'mesh'] as const;
export const VALID_MODEL_SORTS = ['updated_desc', 'updated_asc', 'title_asc', 'features_desc', 'revisions_desc', 'volume_desc'] as const;

import { Router, type Request, type Response } from 'express';
import { requireUuid } from './data-dir';
import { getModel, listModels, type ModelRow, type QueryablePool } from './model-store';
import type { CadFeature } from './feature-contract';

export type ModelStateFilter = (typeof VALID_MODEL_STATES)[number];
export type BaseKindFilter = (typeof VALID_BASE_KINDS)[number];
export type ModelSortKey = (typeof VALID_MODEL_SORTS)[number];

export interface ModelExportFilters {
  state: ModelStateFilter | null;
  baseKind: BaseKindFilter | null;
  q: string;
  sort: ModelSortKey;
}

export interface FeatureExportFilters {
  type: string | null;
  q: string;
}

export interface ModelSummaryItem {
  modelId: string;
  title: string;
  state: ModelStateFilter;
  baseKind: string;
  featureCount: number;
  revision: number;
  volumeMm3: number | null;
  bboxXMm: number | null;
  bboxYMm: number | null;
  bboxZMm: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface ModelPortfolioSummary {
  total: number;
  filteredCount: number;
  byState: Record<ModelStateFilter, number>;
  totalFeatures: number;
  totalRevisions: number;
  builtWithVolumeCount: number;
}

export interface ModelExportDeps {
  pool: QueryablePool;
  callerSub: (req: Request) => string | null;
}

const MODEL_CSV_COLUMNS = [
  'model_id', 'title', 'state', 'base_kind', 'feature_count', 'revision',
  'volume_mm3', 'bbox_x_mm', 'bbox_y_mm', 'bbox_z_mm', 'created_at', 'updated_at',
] as const;

const FEATURE_CSV_COLUMNS = [
  'index', 'feature_id', 'type', 'label', 'enabled', 'status', 'elapsed_ms', 'parameters',
] as const;

const FEATURE_TYPE_RE = /^[a-z0-9_-]{1,40}$/;
const MODEL_QUERY_KEYS = new Set(['state', 'baseKind', 'q', 'sort']);
const FEATURE_QUERY_KEYS = new Set(['type', 'q']);

function singleQuery(query: Record<string, unknown>, key: string): { ok: true; value: string } | { ok: false; error: string } {
  const raw = query[key];
  if (raw === undefined || raw === null) return { ok: true, value: '' };
  if (Array.isArray(raw)) return { ok: false, error: `${key} must be a single value` };
  if (typeof raw !== 'string') return { ok: false, error: `${key} must be a string` };
  return { ok: true, value: raw };
}

function rejectUnknownKeys(query: Record<string, unknown>, allowed: Set<string>): string | null {
  for (const key of Object.keys(query || {})) {
    if (!allowed.has(key)) return `unsupported query parameter: ${key}`;
  }
  return null;
}

function finiteNum(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** @description Parse and validate CAD model portfolio filter & sort query parameters strictly. */
export function parseModelExportFilters(query: Record<string, unknown>): {
  ok: true;
  filters: ModelExportFilters;
} | { ok: false; error: string } {
  const unknown = rejectUnknownKeys(query, MODEL_QUERY_KEYS);
  if (unknown) return { ok: false, error: unknown };
  const sRes = singleQuery(query, 'state');
  if (!sRes.ok) return sRes;
  const kRes = singleQuery(query, 'baseKind');
  if (!kRes.ok) return kRes;
  const qRes = singleQuery(query, 'q');
  if (!qRes.ok) return qRes;
  const sortRes = singleQuery(query, 'sort');
  if (!sortRes.ok) return sortRes;
  const rawState = sRes.value.trim().toLowerCase();
  const rawKind = kRes.value.trim().toLowerCase();
  const q = qRes.value.trim();
  const rawSort = sortRes.value.trim().toLowerCase();
  if (q.length > 120) return { ok: false, error: 'q must be 120 characters or fewer' };
  let state: ModelStateFilter | null = null;
  if (rawState && rawState !== 'all') {
    if (!(VALID_MODEL_STATES as readonly string[]).includes(rawState)) {
      return { ok: false, error: `state must be one of: ${VALID_MODEL_STATES.join(', ')}` };
    }
    state = rawState as ModelStateFilter;
  }
  let baseKind: BaseKindFilter | null = null;
  if (rawKind && rawKind !== 'all') {
    if (!(VALID_BASE_KINDS as readonly string[]).includes(rawKind)) {
      return { ok: false, error: `baseKind must be one of: ${VALID_BASE_KINDS.join(', ')}` };
    }
    baseKind = rawKind as BaseKindFilter;
  }
  const sort = (rawSort || 'updated_desc') as ModelSortKey;
  if (!(VALID_MODEL_SORTS as readonly string[]).includes(sort)) {
    return { ok: false, error: `sort must be one of: ${VALID_MODEL_SORTS.join(', ')}` };
  }
  return { ok: true, filters: { state, baseKind, q, sort } };
}

/** @description Parse and validate per-model feature export filters strictly. */
export function parseFeatureExportFilters(query: Record<string, unknown>): {
  ok: true;
  filters: FeatureExportFilters;
} | { ok: false; error: string } {
  const unknown = rejectUnknownKeys(query, FEATURE_QUERY_KEYS);
  if (unknown) return { ok: false, error: unknown };
  const tRes = singleQuery(query, 'type');
  if (!tRes.ok) return tRes;
  const qRes = singleQuery(query, 'q');
  if (!qRes.ok) return qRes;
  const rawType = tRes.value.trim().toLowerCase();
  const q = qRes.value.trim();
  if (q.length > 120) return { ok: false, error: 'q must be 120 characters or fewer' };
  let type: string | null = null;
  if (rawType && rawType !== 'all') {
    if (!FEATURE_TYPE_RE.test(rawType)) return { ok: false, error: 'type must be a valid feature type slug' };
    type = rawType;
  }
  return { ok: true, filters: { type, q } };
}

/** @description Project a persisted CAD model row into a compact portfolio summary item. */
export function toModelSummaryItem(row: ModelRow): ModelSummaryItem {
  const report = (row.report || {}) as Record<string, unknown>;
  const bbox = (report.bbox || report.extentsMm || {}) as Record<string, unknown>;
  const sizeArr = Array.isArray(bbox.size) ? bbox.size : null;
  const state: ModelStateFilter = (VALID_MODEL_STATES as readonly string[]).includes(row.state)
    ? row.state : 'draft';
  const bx = finiteNum(bbox.sizeX ?? bbox.x ?? (sizeArr ? sizeArr[0] : null));
  const by = finiteNum(bbox.sizeY ?? bbox.y ?? (sizeArr ? sizeArr[1] : null));
  const bz = finiteNum(bbox.sizeZ ?? bbox.z ?? (sizeArr ? sizeArr[2] : null));
  return {
    modelId: row.model_id,
    title: row.title,
    state,
    baseKind: String(row.base?.kind ?? 'box'),
    featureCount: Array.isArray(row.features) ? row.features.length : 0,
    revision: Number(row.revision) || 0,
    volumeMm3: finiteNum(report.volumeMm3),
    bboxXMm: bx,
    bboxYMm: by,
    bboxZMm: bz,
    createdAt: String(row.created_at ?? ''),
    updatedAt: String(row.updated_at ?? ''),
  };
}

/** @description Deterministically sort CAD model summaries by the validated sort key. */
export function sortModelSummaries(
  items: readonly ModelSummaryItem[],
  sort: ModelSortKey = 'updated_desc',
): ModelSummaryItem[] {
  const copy = [...items];
  const byUpdatedDesc = (a: ModelSummaryItem, b: ModelSummaryItem): number =>
    b.updatedAt.localeCompare(a.updatedAt) || a.title.localeCompare(b.title) || a.modelId.localeCompare(b.modelId);
  if (sort === 'updated_asc') return copy.sort((a, b) => -byUpdatedDesc(a, b));
  if (sort === 'title_asc') {
    return copy.sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }) || byUpdatedDesc(a, b));
  }
  if (sort === 'features_desc') return copy.sort((a, b) => (b.featureCount - a.featureCount) || byUpdatedDesc(a, b));
  if (sort === 'revisions_desc') return copy.sort((a, b) => (b.revision - a.revision) || byUpdatedDesc(a, b));
  if (sort === 'volume_desc') {
    return copy.sort((a, b) => ((b.volumeMm3 ?? -1) - (a.volumeMm3 ?? -1)) || byUpdatedDesc(a, b));
  }
  return copy.sort(byUpdatedDesc);
}

/** @description Filter and sort CAD model summary items by state, base kind, query text, and sort order. */
export function filterModelSummaries(
  items: readonly ModelSummaryItem[],
  filters: ModelExportFilters,
): ModelSummaryItem[] {
  const needle = filters.q.toLowerCase();
  const matched = items.filter((item) => {
    if (filters.state && item.state !== filters.state) return false;
    if (filters.baseKind && item.baseKind.toLowerCase() !== filters.baseKind) return false;
    if (!needle) return true;
    const hay = `${item.modelId} ${item.title} ${item.state} ${item.baseKind}`.toLowerCase();
    return hay.includes(needle);
  });
  return sortModelSummaries(matched, filters.sort);
}

/** @description Summarize an owner's CAD model portfolio. */
export function summarizeModelPortfolio(
  allItems: readonly ModelSummaryItem[],
  filteredItems: readonly ModelSummaryItem[],
): ModelPortfolioSummary {
  const byState: Record<ModelStateFilter, number> = { draft: 0, built: 0, failed: 0 };
  let totalFeatures = 0;
  let totalRevisions = 0;
  let builtWithVolumeCount = 0;
  for (const item of allItems) {
    byState[item.state] += 1;
    totalFeatures += item.featureCount;
    totalRevisions += item.revision;
    if (item.state === 'built' && item.volumeMm3 !== null) builtWithVolumeCount += 1;
  }
  return {
    total: allItems.length,
    filteredCount: filteredItems.length,
    byState,
    totalFeatures,
    totalRevisions,
    builtWithVolumeCount,
  };
}

/** @description Format a feature's parameter object deterministically for CSV export. */
export function formatFeatureParams(params: Record<string, unknown> | null | undefined): string {
  if (!params || typeof params !== 'object') return '';
  return Object.entries(params)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v ?? '')}`)
    .join('; ');
}

/** @description Escape one RFC-4180 CSV cell with spreadsheet formula neutralization. */
export function csvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const cleaned = raw.replace(/\r\n|\r|\n/g, ' ');
  const safe = /^[=+\-@\t]/.test(cleaned.trimStart()) ? `'${cleaned}` : cleaned;
  return /[",]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** @description Serialize filtered CAD models into CRLF RFC-4180 CSV. */
export function modelsToCsv(items: readonly ModelSummaryItem[]): string {
  const lines: string[] = [MODEL_CSV_COLUMNS.join(',')];
  for (const item of items) {
    lines.push([
      item.modelId,
      item.title,
      item.state,
      item.baseKind,
      item.featureCount,
      item.revision,
      item.volumeMm3 === null ? '' : item.volumeMm3.toFixed(3),
      item.bboxXMm === null ? '' : item.bboxXMm.toFixed(3),
      item.bboxYMm === null ? '' : item.bboxYMm.toFixed(3),
      item.bboxZMm === null ? '' : item.bboxZMm.toFixed(3),
      item.createdAt,
      item.updatedAt,
    ].map(csvCell).join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}

/** @description Serialize one model's filtered parametric features with per-feature status & timing. */
export function modelFeaturesToCsv(
  features: readonly CadFeature[],
  featureStatus: ReadonlyArray<Record<string, unknown>> | null | undefined,
  filters: FeatureExportFilters,
): string {
  const statusById = new Map<string, Record<string, unknown>>();
  for (const entry of featureStatus || []) {
    const fid = typeof entry.id === 'string' ? entry.id : typeof entry.featureId === 'string' ? entry.featureId : '';
    if (fid) statusById.set(fid, entry);
  }
  const needle = filters.q.toLowerCase();
  const lines: string[] = [FEATURE_CSV_COLUMNS.join(',')];
  features.forEach((feat, idx) => {
    if (filters.type && feat.type.toLowerCase() !== filters.type) return;
    const paramText = formatFeatureParams(feat.params as Record<string, unknown>);
    if (needle && !`${feat.id} ${feat.type} ${feat.label || ''} ${paramText}`.toLowerCase().includes(needle)) return;
    const st = statusById.get(feat.id) || (featureStatus && featureStatus[idx]) || {};
    const statusLabel = st.ok === true ? 'ok' : st.code ? String(st.code) : st.ok === false ? 'failed' : 'pending';
    const ms = finiteNum(st.ms);
    lines.push([
      idx + 1,
      feat.id,
      feat.type,
      feat.label || '',
      feat.enabled === false ? 'false' : 'true',
      statusLabel,
      ms === null ? '' : ms.toFixed(1),
      paramText,
    ].map(csvCell).join(','));
  });
  return `${lines.join('\r\n')}\r\n`;
}

/** @description Build allowlisted owner-free JSON payload for the filtered CAD portfolio. */
export function buildModelsJsonExport(
  allItems: readonly ModelSummaryItem[],
  filteredItems: readonly ModelSummaryItem[],
  filters: ModelExportFilters,
  exportedAt = new Date().toISOString(),
): Record<string, unknown> {
  return {
    exported: 'oshal.cad-studio.models',
    exportedAt,
    filters,
    summary: summarizeModelPortfolio(allItems, filteredItems),
    models: filteredItems,
  };
}

function projectExportFeature(feat: CadFeature): Record<string, unknown> {
  return {
    id: String(feat.id ?? ''),
    type: String(feat.type ?? ''),
    label: String(feat.label ?? ''),
    enabled: feat.enabled !== false,
    params: feat.params && typeof feat.params === 'object' ? { ...feat.params } : {},
  };
}

/** @description Build allowlisted owner-free JSON parametric tree export for a single CAD model. */
export function buildModelDetailJsonExport(
  row: ModelRow,
  exportedAt = new Date().toISOString(),
): Record<string, unknown> {
  const summary = toModelSummaryItem(row);
  const features = Array.isArray(row.features) ? row.features : [];
  const featuresByType: Record<string, number> = {};
  for (const feat of features) {
    const key = String(feat.type || 'unknown').toLowerCase();
    featuresByType[key] = (featuresByType[key] || 0) + 1;
  }
  const base = row.base && typeof row.base === 'object' ? { ...row.base } : { kind: 'box' };
  return {
    exported: 'oshal.cad-studio.model',
    exportedAt,
    model: {
      ...summary,
      base,
      featuresByType,
      features: features.map(projectExportFeature),
    },
  };
}

function requireCaller(deps: ModelExportDeps, req: Request, res: Response): string | null {
  const sub = deps.callerSub(req);
  if (!sub) { res.status(401).json({ error: 'not_authenticated' }); return null; }
  return sub;
}

function sendAttachment(req: Request, res: Response, filename: string, mime: string, body: string): void {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.type(mime);
  if (String(req.method || 'GET').toUpperCase() === 'HEAD') {
    res.status(200).end();
    return;
  }
  res.send(body);
}

async function handleModelsSummary(deps: ModelExportDeps, req: Request, res: Response): Promise<void> {
  const sub = requireCaller(deps, req, res);
  if (!sub) return;
  const parsed = parseModelExportFilters((req.query || {}) as Record<string, unknown>);
  if (!parsed.ok) { res.status(400).json({ error: parsed.error }); return; }
  try {
    const allItems = (await listModels(deps.pool, sub)).map(toModelSummaryItem);
    const filtered = filterModelSummaries(allItems, parsed.filters);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (String(req.method || 'GET').toUpperCase() === 'HEAD') {
      res.type('application/json; charset=utf-8').status(200).end();
      return;
    }
    res.json({ ...summarizeModelPortfolio(allItems, filtered), filters: parsed.filters, models: filtered });
  } catch {
    res.status(500).json({ error: 'summary_failed' });
  }
}

async function handleModelsExport(deps: ModelExportDeps, req: Request, res: Response, kind: 'csv' | 'json'): Promise<void> {
  const sub = requireCaller(deps, req, res);
  if (!sub) return;
  const parsed = parseModelExportFilters((req.query || {}) as Record<string, unknown>);
  if (!parsed.ok) { res.status(400).json({ error: parsed.error }); return; }
  try {
    const allItems = (await listModels(deps.pool, sub)).map(toModelSummaryItem);
    const filtered = filterModelSummaries(allItems, parsed.filters);
    if (kind === 'csv') {
      sendAttachment(req, res, 'cad-studio-models.csv', 'text/csv; charset=utf-8', modelsToCsv(filtered));
      return;
    }
    const payload = JSON.stringify(buildModelsJsonExport(allItems, filtered, parsed.filters), null, 2);
    sendAttachment(req, res, 'cad-studio-models.json', 'application/json; charset=utf-8', payload);
  } catch {
    res.status(500).json({ error: 'export_failed' });
  }
}

async function handleModelFeaturesCsv(deps: ModelExportDeps, req: Request, res: Response): Promise<void> {
  const sub = requireCaller(deps, req, res);
  if (!sub) return;
  const parsed = parseFeatureExportFilters((req.query || {}) as Record<string, unknown>);
  if (!parsed.ok) { res.status(400).json({ error: parsed.error }); return; }
  let modelId: string;
  try { modelId = requireUuid(String(req.params.modelId || '')); }
  catch (err) { res.status(400).json({ error: 'invalid_id', message: (err as Error).message }); return; }
  try {
    const model = await getModel(deps.pool, sub, modelId);
    if (!model) { res.status(404).json({ error: 'model_not_found' }); return; }
    const csv = modelFeaturesToCsv(Array.isArray(model.features) ? model.features : [], model.feature_status, parsed.filters);
    sendAttachment(req, res, 'cad-studio-features.csv', 'text/csv; charset=utf-8', csv);
  } catch {
    res.status(500).json({ error: 'export_failed' });
  }
}

async function handleModelDetailJson(deps: ModelExportDeps, req: Request, res: Response): Promise<void> {
  const sub = requireCaller(deps, req, res);
  if (!sub) return;
  const unknown = rejectUnknownKeys((req.query || {}) as Record<string, unknown>, new Set());
  if (unknown) { res.status(400).json({ error: unknown }); return; }
  let modelId: string;
  try { modelId = requireUuid(String(req.params.modelId || '')); }
  catch (err) { res.status(400).json({ error: 'invalid_id', message: (err as Error).message }); return; }
  try {
    const model = await getModel(deps.pool, sub, modelId);
    if (!model) { res.status(404).json({ error: 'model_not_found' }); return; }
    const payload = JSON.stringify(buildModelDetailJsonExport(model), null, 2);
    sendAttachment(req, res, 'cad-studio-model.json', 'application/json; charset=utf-8', payload);
  } catch {
    res.status(500).json({ error: 'export_failed' });
  }
}

/** @description Build owner-scoped CAD portfolio summary, CSV & JSON export router (mount BEFORE createModelRoutes). */
export function createModelExportRoutes(deps: ModelExportDeps): Router {
  const router = Router();
  const bind = (route: string, fn: (req: Request, res: Response) => Promise<void>): void => {
    router.get(route, (req: Request, res: Response) => { void fn(req, res); });
    if (typeof router.head === 'function') {
      router.head(route, (req: Request, res: Response) => { void fn(req, res); });
    }
  };
  bind('/models/summary', (req, res) => handleModelsSummary(deps, req, res));
  bind('/models/export.csv', (req, res) => handleModelsExport(deps, req, res, 'csv'));
  bind('/models/export.json', (req, res) => handleModelsExport(deps, req, res, 'json'));
  bind('/models/:modelId/features/export.csv', (req, res) => handleModelFeaturesCsv(deps, req, res));
  bind('/models/:modelId/export.json', (req, res) => handleModelDetailJson(deps, req, res));
  return router;
}
