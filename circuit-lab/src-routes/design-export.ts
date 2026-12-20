export const VALID_DESIGN_STATES = ['draft', 'ran', 'failed'] as const;
export const VALID_DESIGN_SORTS = ['updated_desc', 'updated_asc', 'title_asc', 'parts_desc', 'runs_desc'] as const;

import { Router, type Request, type Response } from 'express';
import { requireUuid } from './data-dir';
import { getDesign, listDesigns, type DesignRow, type QueryablePool } from './design-store';
import type { CircuitPart, CircuitWire } from './circuit-contract';

export type DesignStateFilter = (typeof VALID_DESIGN_STATES)[number];
export type DesignSortKey = (typeof VALID_DESIGN_SORTS)[number];

export interface DesignExportFilters {
  state: DesignStateFilter | null;
  q: string;
  sort: DesignSortKey;
}

export interface PartExportFilters {
  type: string | null;
  q: string;
}

export interface DesignSummaryItem {
  designId: string;
  title: string;
  state: DesignStateFilter;
  partCount: number;
  wireCount: number;
  runCount: number;
  hasBoard: boolean;
  simStopS: number | null;
  warningCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface DesignPortfolioSummary {
  total: number;
  filteredCount: number;
  byState: Record<DesignStateFilter, number>;
  totalParts: number;
  totalWires: number;
  totalRuns: number;
  withBoardCount: number;
}

export interface DesignExportDeps {
  pool: QueryablePool;
  callerSub: (req: Request) => string | null;
}

const DESIGN_CSV_COLUMNS = [
  'design_id', 'title', 'state', 'part_count', 'wire_count', 'run_count',
  'has_board', 'sim_stop_s', 'warning_count', 'created_at', 'updated_at',
] as const;

const PART_CSV_COLUMNS = ['part_id', 'type', 'label', 'x', 'y', 'rotation_deg', 'properties'] as const;
const PART_TYPE_RE = /^[a-z0-9_-]{1,40}$/;
const DESIGN_QUERY_KEYS = new Set(['state', 'q', 'sort']);
const PART_QUERY_KEYS = new Set(['type', 'q']);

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

/** @description Parse and validate portfolio query filters with strict allowlist and sort validation. */
export function parseDesignExportFilters(query: Record<string, unknown>): {
  ok: true;
  filters: DesignExportFilters;
} | { ok: false; error: string } {
  const unknown = rejectUnknownKeys(query, DESIGN_QUERY_KEYS);
  if (unknown) return { ok: false, error: unknown };
  const s = singleQuery(query, 'state');
  if (!s.ok) return s;
  const qRes = singleQuery(query, 'q');
  if (!qRes.ok) return qRes;
  const sortRes = singleQuery(query, 'sort');
  if (!sortRes.ok) return sortRes;
  const rawState = s.value.trim().toLowerCase();
  const q = qRes.value.trim();
  const rawSort = sortRes.value.trim().toLowerCase();
  if (q.length > 120) return { ok: false, error: 'q must be 120 characters or fewer' };
  let state: DesignStateFilter | null = null;
  if (rawState && rawState !== 'all') {
    if (!(VALID_DESIGN_STATES as readonly string[]).includes(rawState)) {
      return { ok: false, error: `state must be one of: ${VALID_DESIGN_STATES.join(', ')}` };
    }
    state = rawState as DesignStateFilter;
  }
  const sort = (rawSort || 'updated_desc') as DesignSortKey;
  if (!(VALID_DESIGN_SORTS as readonly string[]).includes(sort)) {
    return { ok: false, error: `sort must be one of: ${VALID_DESIGN_SORTS.join(', ')}` };
  }
  return { ok: true, filters: { state, q, sort } };
}

/** @description Parse and validate per-design parts export filters with strict allowlist. */
export function parsePartsExportFilters(query: Record<string, unknown>): {
  ok: true;
  filters: PartExportFilters;
} | { ok: false; error: string } {
  const unknown = rejectUnknownKeys(query, PART_QUERY_KEYS);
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
    if (!PART_TYPE_RE.test(rawType)) return { ok: false, error: 'type must be a valid part type slug' };
    type = rawType;
  }
  return { ok: true, filters: { type, q } };
}

/** @description Project a persisted circuit design row into a compact portfolio summary item. */
export function toDesignSummaryItem(row: DesignRow): DesignSummaryItem {
  const parts = Array.isArray(row.parts) ? row.parts : [];
  const wires = Array.isArray(row.wires) ? row.wires : [];
  const warnings = Array.isArray(row.report?.warnings) ? row.report.warnings : [];
  const simStop = typeof row.sim?.stopSeconds === 'number' && Number.isFinite(row.sim.stopSeconds)
    ? row.sim.stopSeconds : null;
  const state: DesignStateFilter = (VALID_DESIGN_STATES as readonly string[]).includes(row.state)
    ? row.state : 'draft';
  return {
    designId: row.design_id,
    title: row.title,
    state,
    partCount: parts.length,
    wireCount: wires.length,
    runCount: Number(row.run_count) || 0,
    hasBoard: Boolean(row.board),
    simStopS: simStop,
    warningCount: warnings.length,
    createdAt: String(row.created_at ?? ''),
    updatedAt: String(row.updated_at ?? ''),
  };
}

/** @description Deterministically sort design summaries using the validated sort key. */
export function sortDesignSummaries(
  items: readonly DesignSummaryItem[],
  sort: DesignSortKey = 'updated_desc',
): DesignSummaryItem[] {
  const copy = [...items];
  const byUpdatedDesc = (a: DesignSummaryItem, b: DesignSummaryItem): number =>
    b.updatedAt.localeCompare(a.updatedAt) || a.title.localeCompare(b.title) || a.designId.localeCompare(b.designId);
  if (sort === 'updated_asc') return copy.sort((a, b) => -byUpdatedDesc(a, b));
  if (sort === 'title_asc') {
    return copy.sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }) || byUpdatedDesc(a, b));
  }
  if (sort === 'parts_desc') return copy.sort((a, b) => (b.partCount - a.partCount) || byUpdatedDesc(a, b));
  if (sort === 'runs_desc') return copy.sort((a, b) => (b.runCount - a.runCount) || byUpdatedDesc(a, b));
  return copy.sort(byUpdatedDesc);
}

/** @description Filter and sort portfolio summary items by state, free-text query, and sort order. */
export function filterDesignSummaries(
  items: readonly DesignSummaryItem[],
  filters: DesignExportFilters,
): DesignSummaryItem[] {
  const needle = filters.q.toLowerCase();
  const matched = items.filter((item) => {
    if (filters.state && item.state !== filters.state) return false;
    if (!needle) return true;
    const hay = `${item.designId} ${item.title} ${item.state}`.toLowerCase();
    return hay.includes(needle);
  });
  return sortDesignSummaries(matched, filters.sort);
}

/** @description Summarize an owner's circuit design portfolio. */
export function summarizeDesignPortfolio(
  allItems: readonly DesignSummaryItem[],
  filteredItems: readonly DesignSummaryItem[],
): DesignPortfolioSummary {
  const byState: Record<DesignStateFilter, number> = { draft: 0, ran: 0, failed: 0 };
  let totalParts = 0;
  let totalWires = 0;
  let totalRuns = 0;
  let withBoardCount = 0;
  for (const item of allItems) {
    byState[item.state] += 1;
    totalParts += item.partCount;
    totalWires += item.wireCount;
    totalRuns += item.runCount;
    if (item.hasBoard) withBoardCount += 1;
  }
  return {
    total: allItems.length,
    filteredCount: filteredItems.length,
    byState,
    totalParts,
    totalWires,
    totalRuns,
    withBoardCount,
  };
}

/** @description Format a part's props object cleanly for spreadsheet export. */
export function formatPartProps(props: Record<string, unknown> | null | undefined): string {
  if (!props || typeof props !== 'object') return '';
  const entries = Object.entries(props).sort(([a], [b]) => a.localeCompare(b));
  return entries.map(([k, v]) => {
    if (k === 'sketch' && typeof v === 'string' && v.length > 48) return `sketch=<${v.length} chars>`;
    return `${k}=${v === null || v === undefined ? '' : String(v)}`;
  }).join('; ');
}

/** @description Filter circuit parts by type and free-text query. */
export function filterDesignParts(
  parts: readonly CircuitPart[],
  filters: PartExportFilters,
): CircuitPart[] {
  const needle = filters.q.toLowerCase();
  return parts.filter((part) => {
    if (filters.type && part.type.toLowerCase() !== filters.type) return false;
    if (!needle) return true;
    const hay = `${part.id} ${part.type} ${part.label || ''} ${formatPartProps(part.props)}`.toLowerCase();
    return hay.includes(needle);
  });
}

/** @description Escape one RFC-4180 CSV cell with spreadsheet formula neutralization. */
export function csvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const cleaned = raw.replace(/\r\n|\r|\n/g, ' ');
  const safe = /^[=+\-@\t]/.test(cleaned.trimStart()) ? `'${cleaned}` : cleaned;
  return /[",]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** @description Serialize filtered circuit designs into CRLF RFC-4180 CSV. */
export function designsToCsv(items: readonly DesignSummaryItem[]): string {
  const lines: string[] = [DESIGN_CSV_COLUMNS.join(',')];
  for (const item of items) {
    lines.push([
      item.designId,
      item.title,
      item.state,
      item.partCount,
      item.wireCount,
      item.runCount,
      item.hasBoard ? 'true' : 'false',
      item.simStopS === null ? '' : item.simStopS,
      item.warningCount,
      item.createdAt,
      item.updatedAt,
    ].map(csvCell).join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}

/** @description Serialize filtered circuit parts into CRLF RFC-4180 CSV. */
export function designPartsToCsv(parts: readonly CircuitPart[]): string {
  const lines: string[] = [PART_CSV_COLUMNS.join(',')];
  for (const part of parts) {
    lines.push([
      part.id,
      part.type,
      part.label || '',
      part.x,
      part.y,
      part.rotation,
      formatPartProps(part.props),
    ].map(csvCell).join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}

/** @description Build allowlisted owner-free JSON payload for the filtered circuit portfolio. */
export function buildDesignsJsonExport(
  allItems: readonly DesignSummaryItem[],
  filteredItems: readonly DesignSummaryItem[],
  filters: DesignExportFilters,
  exportedAt = new Date().toISOString(),
): Record<string, unknown> {
  return {
    exported: 'oshal.circuit-lab.designs',
    exportedAt,
    filters,
    summary: summarizeDesignPortfolio(allItems, filteredItems),
    designs: filteredItems,
  };
}

function projectExportPart(part: CircuitPart): Record<string, unknown> {
  return {
    id: String(part.id ?? ''),
    type: String(part.type ?? ''),
    label: String(part.label ?? ''),
    x: Number(part.x) || 0,
    y: Number(part.y) || 0,
    rotation: Number(part.rotation) || 0,
    props: part.props && typeof part.props === 'object' ? { ...part.props } : {},
  };
}

function projectExportWire(wire: CircuitWire): Record<string, unknown> {
  return {
    id: String(wire.id ?? ''),
    kind: String(wire.kind || 'electrical'),
    from: wire.from ? { part: String(wire.from.part ?? ''), pin: String(wire.from.pin ?? '') } : null,
    to: wire.to ? { part: String(wire.to.part ?? ''), pin: String(wire.to.pin ?? '') } : null,
  };
}

/** @description Build allowlisted owner-free JSON schematic + BOM export for a single circuit design. */
export function buildDesignDetailJsonExport(
  row: DesignRow,
  exportedAt = new Date().toISOString(),
): Record<string, unknown> {
  const summary = toDesignSummaryItem(row);
  const parts = Array.isArray(row.parts) ? row.parts : [];
  const wires = Array.isArray(row.wires) ? row.wires : [];
  const partsByType: Record<string, number> = {};
  for (const part of parts) {
    const key = String(part.type || 'unknown').toLowerCase();
    partsByType[key] = (partsByType[key] || 0) + 1;
  }
  const wiresByKind: Record<string, number> = {};
  for (const wire of wires) {
    const key = String(wire.kind || 'electrical').toLowerCase();
    wiresByKind[key] = (wiresByKind[key] || 0) + 1;
  }
  const warnings = Array.isArray(row.report?.warnings) ? row.report.warnings.map(String) : [];
  return {
    exported: 'oshal.circuit-lab.design',
    exportedAt,
    design: {
      ...summary,
      partsByType,
      wiresByKind,
      warnings,
      parts: parts.map(projectExportPart),
      wires: wires.map(projectExportWire),
    },
  };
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

function requireCaller(deps: DesignExportDeps, req: Request, res: Response): string | null {
  const sub = deps.callerSub(req);
  if (!sub) { res.status(401).json({ error: 'not_authenticated' }); return null; }
  return sub;
}

async function handleDesignsSummary(deps: DesignExportDeps, req: Request, res: Response): Promise<void> {
  const sub = requireCaller(deps, req, res);
  if (!sub) return;
  const parsed = parseDesignExportFilters((req.query || {}) as Record<string, unknown>);
  if (!parsed.ok) { res.status(400).json({ error: parsed.error }); return; }
  try {
    const allItems = (await listDesigns(deps.pool, sub)).map(toDesignSummaryItem);
    const filtered = filterDesignSummaries(allItems, parsed.filters);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (String(req.method || 'GET').toUpperCase() === 'HEAD') {
      res.type('application/json; charset=utf-8').status(200).end();
      return;
    }
    res.json({ ...summarizeDesignPortfolio(allItems, filtered), filters: parsed.filters, designs: filtered });
  } catch {
    res.status(500).json({ error: 'summary_failed' });
  }
}

async function handleDesignsExport(deps: DesignExportDeps, req: Request, res: Response, kind: 'csv' | 'json'): Promise<void> {
  const sub = requireCaller(deps, req, res);
  if (!sub) return;
  const parsed = parseDesignExportFilters((req.query || {}) as Record<string, unknown>);
  if (!parsed.ok) { res.status(400).json({ error: parsed.error }); return; }
  try {
    const allItems = (await listDesigns(deps.pool, sub)).map(toDesignSummaryItem);
    const filtered = filterDesignSummaries(allItems, parsed.filters);
    if (kind === 'csv') {
      sendAttachment(req, res, 'circuit-lab-designs.csv', 'text/csv; charset=utf-8', designsToCsv(filtered));
      return;
    }
    const payload = JSON.stringify(buildDesignsJsonExport(allItems, filtered, parsed.filters), null, 2);
    sendAttachment(req, res, 'circuit-lab-designs.json', 'application/json; charset=utf-8', payload);
  } catch {
    res.status(500).json({ error: 'export_failed' });
  }
}

async function handleDesignPartsCsv(deps: DesignExportDeps, req: Request, res: Response): Promise<void> {
  const sub = requireCaller(deps, req, res);
  if (!sub) return;
  const parsed = parsePartsExportFilters((req.query || {}) as Record<string, unknown>);
  if (!parsed.ok) { res.status(400).json({ error: parsed.error }); return; }
  let designId: string;
  try { designId = requireUuid(String(req.params.designId || '')); }
  catch (err) { res.status(400).json({ error: 'invalid_id', message: (err as Error).message }); return; }
  try {
    const design = await getDesign(deps.pool, sub, designId);
    if (!design) { res.status(404).json({ error: 'design_not_found' }); return; }
    const filtered = filterDesignParts(Array.isArray(design.parts) ? design.parts : [], parsed.filters);
    sendAttachment(req, res, 'circuit-lab-parts.csv', 'text/csv; charset=utf-8', designPartsToCsv(filtered));
  } catch {
    res.status(500).json({ error: 'export_failed' });
  }
}

async function handleDesignDetailJson(deps: DesignExportDeps, req: Request, res: Response): Promise<void> {
  const sub = requireCaller(deps, req, res);
  if (!sub) return;
  const unknown = rejectUnknownKeys((req.query || {}) as Record<string, unknown>, new Set());
  if (unknown) { res.status(400).json({ error: unknown }); return; }
  let designId: string;
  try { designId = requireUuid(String(req.params.designId || '')); }
  catch (err) { res.status(400).json({ error: 'invalid_id', message: (err as Error).message }); return; }
  try {
    const design = await getDesign(deps.pool, sub, designId);
    if (!design) { res.status(404).json({ error: 'design_not_found' }); return; }
    const payload = JSON.stringify(buildDesignDetailJsonExport(design), null, 2);
    sendAttachment(req, res, 'circuit-lab-design.json', 'application/json; charset=utf-8', payload);
  } catch {
    res.status(500).json({ error: 'export_failed' });
  }
}

/** @description Build owner-scoped portfolio summary, CSV & JSON export router (mount BEFORE createDesignRoutes). */
export function createDesignExportRoutes(deps: DesignExportDeps): Router {
  const router = Router();
  const bind = (route: string, fn: (req: Request, res: Response) => Promise<void>): void => {
    router.get(route, (req: Request, res: Response) => { void fn(req, res); });
    if (typeof router.head === 'function') {
      router.head(route, (req: Request, res: Response) => { void fn(req, res); });
    }
  };
  bind('/designs/summary', (req, res) => handleDesignsSummary(deps, req, res));
  bind('/designs/export.csv', (req, res) => handleDesignsExport(deps, req, res, 'csv'));
  bind('/designs/export.json', (req, res) => handleDesignsExport(deps, req, res, 'json'));
  bind('/designs/:designId/parts/export.csv', (req, res) => handleDesignPartsCsv(deps, req, res));
  bind('/designs/:designId/export.json', (req, res) => handleDesignDetailJson(deps, req, res));
  return router;
}
