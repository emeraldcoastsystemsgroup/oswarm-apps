export const VALID_PUMPKIN_SOURCES = ['mimic', 'autonomous', 'manual'] as const;

export const VALID_PUMPKIN_EXPRESSIONS = [
  'neutral', 'happy', 'mischief', 'spooky', 'angry', 'laugh', 'surprised',
] as const;

export const VALID_PUMPKIN_SORTS = ['pinned_desc', 'plays_desc', 'updated_desc', 'say_asc'] as const;

type Request = import('express').Request;
type Response = import('express').Response;
type RequestHandler = import('express').RequestHandler;
type Router = import('express').Router;

import fs from 'node:fs';

export type PumpkinSource = (typeof VALID_PUMPKIN_SOURCES)[number];
export type PumpkinExpr = (typeof VALID_PUMPKIN_EXPRESSIONS)[number];
export type PumpkinSortKey = (typeof VALID_PUMPKIN_SORTS)[number];

export interface PumpkinResponseFilters {
  source: PumpkinSource | '';
  expression: PumpkinExpr | '';
  pinned: boolean | null;
  q: string;
  sort: PumpkinSortKey;
}

export interface PumpkinResponseRecord {
  id?: unknown;
  say?: unknown;
  expression?: unknown;
  intensity?: unknown;
  source?: unknown;
  pinned?: unknown;
  playCount?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ProjectedPumpkinResponse {
  id: string;
  say: string;
  expression: string;
  intensity: number | null;
  source: string;
  pinned: boolean;
  playCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface PumpkinResponsesSummary {
  total: number;
  pinnedCount: number;
  unpinnedCount: number;
  totalPlays: number;
  topPlayed: { id: string; say: string; playCount: number } | null;
  bySource: Record<PumpkinSource | 'other', number>;
  byExpression: Record<PumpkinExpr | 'other', number>;
}

export interface PumpkinResponsesExportDeps {
  withSub: (fn: (req: Request, res: Response, sub: string) => Promise<void> | void) => RequestHandler;
  listOwnerResponses: (sub: string) => Promise<PumpkinResponseRecord[]>;
  resolveToolFile: (filename: string) => string;
}

const ALLOWED_FILTER_KEYS = new Set(['source', 'expression', 'pinned', 'q', 'sort']);
const MAX_QUERY_LEN = 120;
const CSV_COLUMNS = [
  'id', 'say', 'expression', 'intensity', 'source', 'pinned', 'play_count', 'created_at', 'updated_at',
] as const;

function singleStringParam(
  query: Record<string, unknown> | undefined,
  key: string,
): { ok: true; value: string } | { ok: false } {
  const raw = query?.[key];
  if (raw === undefined || raw === null) return { ok: true, value: '' };
  if (typeof raw !== 'string') return { ok: false };
  return { ok: true, value: raw };
}

function parseOptionalBool(raw: string): { ok: true; value: boolean | null } | { ok: false } {
  const s = raw.trim().toLowerCase();
  if (!s) return { ok: true, value: null };
  if (s === 'true' || s === '1' || s === 'yes') return { ok: true, value: true };
  if (s === 'false' || s === '0' || s === 'no') return { ok: true, value: false };
  return { ok: false };
}

/** Parse and validate query filters and sort order fail-closed with a strict allowlist. */
export function parsePumpkinResponseFilters(
  query: Record<string, unknown> | undefined,
): { ok: true; filters: PumpkinResponseFilters } | { ok: false; error: string } {
  const input = query && typeof query === 'object' ? query : {};
  for (const key of Object.keys(input)) {
    if (!ALLOWED_FILTER_KEYS.has(key)) return { ok: false, error: 'invalid_query' };
  }
  const srcP = singleStringParam(input, 'source');
  if (!srcP.ok) return { ok: false, error: 'invalid_source' };
  const sourceRaw = srcP.value.trim().toLowerCase();
  if (sourceRaw && !(VALID_PUMPKIN_SOURCES as readonly string[]).includes(sourceRaw)) {
    return { ok: false, error: 'invalid_source' };
  }
  const exprP = singleStringParam(input, 'expression');
  if (!exprP.ok) return { ok: false, error: 'invalid_expression' };
  const exprRaw = exprP.value.trim().toLowerCase();
  if (exprRaw && !(VALID_PUMPKIN_EXPRESSIONS as readonly string[]).includes(exprRaw)) {
    return { ok: false, error: 'invalid_expression' };
  }
  const pinP = singleStringParam(input, 'pinned');
  if (!pinP.ok) return { ok: false, error: 'invalid_pinned' };
  const pinnedParsed = parseOptionalBool(pinP.value);
  if (!pinnedParsed.ok) return { ok: false, error: 'invalid_pinned' };
  const qP = singleStringParam(input, 'q');
  if (!qP.ok) return { ok: false, error: 'invalid_query' };
  const q = qP.value.trim();
  if (q.length > MAX_QUERY_LEN) return { ok: false, error: 'invalid_query' };
  const sortP = singleStringParam(input, 'sort');
  if (!sortP.ok) return { ok: false, error: 'invalid_sort' };
  const sort = (sortP.value.trim().toLowerCase() || 'pinned_desc') as PumpkinSortKey;
  if (!(VALID_PUMPKIN_SORTS as readonly string[]).includes(sort)) {
    return { ok: false, error: 'invalid_sort' };
  }
  return {
    ok: true,
    filters: {
      source: sourceRaw as PumpkinSource | '',
      expression: exprRaw as PumpkinExpr | '',
      pinned: pinnedParsed.value,
      q,
      sort,
    },
  };
}

function isoValue(raw: unknown): string {
  if (raw instanceof Date) return raw.toISOString();
  return raw == null ? '' : String(raw);
}

/** Deterministically sort saved owner lines by the validated sort key. */
export function sortPumpkinResponses(
  rows: PumpkinResponseRecord[],
  sort: PumpkinSortKey = 'pinned_desc',
): PumpkinResponseRecord[] {
  const copy = [...(Array.isArray(rows) ? rows : [])];
  const byUpdatedDesc = (a: PumpkinResponseRecord, b: PumpkinResponseRecord): number =>
    isoValue(b.updatedAt ?? b.createdAt).localeCompare(isoValue(a.updatedAt ?? a.createdAt))
    || String(a.say ?? '').localeCompare(String(b.say ?? ''), undefined, { sensitivity: 'base' })
    || String(a.id ?? '').localeCompare(String(b.id ?? ''));
  if (sort === 'updated_desc') return copy.sort(byUpdatedDesc);
  if (sort === 'say_asc') {
    return copy.sort((a, b) =>
      String(a.say ?? '').localeCompare(String(b.say ?? ''), undefined, { sensitivity: 'base' })
      || byUpdatedDesc(a, b),
    );
  }
  if (sort === 'plays_desc') {
    const plays = (r: PumpkinResponseRecord) => Math.max(0, Math.round(Number(r.playCount) || 0));
    return copy.sort((a, b) => (plays(b) - plays(a)) || ((b.pinned === true ? 1 : 0) - (a.pinned === true ? 1 : 0)) || byUpdatedDesc(a, b));
  }
  return copy.sort((a, b) => ((b.pinned === true ? 1 : 0) - (a.pinned === true ? 1 : 0)) || byUpdatedDesc(a, b));
}

/** Filter and sort saved owner lines by source, expression, pinned flag, keyword, and sort key. */
export function filterPumpkinResponses(
  rows: PumpkinResponseRecord[],
  filters: Pick<PumpkinResponseFilters, 'source' | 'expression' | 'pinned' | 'q'> & { sort?: PumpkinSortKey },
): PumpkinResponseRecord[] {
  const needle = filters.q.toLowerCase();
  const matched = rows.filter((row) => {
    const src = String(row.source ?? '').trim().toLowerCase();
    const expr = String(row.expression ?? '').trim().toLowerCase();
    const isPinned = row.pinned === true;
    if (filters.source && src !== filters.source) return false;
    if (filters.expression && expr !== filters.expression) return false;
    if (filters.pinned !== null && isPinned !== filters.pinned) return false;
    if (!needle) return true;
    return `${row.say ?? ''} ${src} ${expr} ${row.id ?? ''}`.toLowerCase().includes(needle);
  });
  return sortPumpkinResponses(matched, filters.sort ?? 'pinned_desc');
}

/** Project one saved line into a credential-free, owner-free export record. */
export function projectPumpkinResponse(row: PumpkinResponseRecord): ProjectedPumpkinResponse {
  const intensity = Number(row.intensity);
  return {
    id: String(row.id ?? ''),
    say: String(row.say ?? ''),
    expression: String(row.expression ?? 'neutral'),
    intensity: Number.isFinite(intensity) ? intensity : null,
    source: String(row.source ?? ''),
    pinned: row.pinned === true,
    playCount: Math.max(0, Math.round(Number(row.playCount) || 0)),
    createdAt: isoValue(row.createdAt),
    updatedAt: isoValue(row.updatedAt),
  };
}

/** Summarize saved line counts, play counts, top played line, and source/expression breakdowns. */
export function summarizePumpkinResponses(rows: PumpkinResponseRecord[]): PumpkinResponsesSummary {
  const bySource: Record<PumpkinSource | 'other', number> = { mimic: 0, autonomous: 0, manual: 0, other: 0 };
  const byExpression: Record<PumpkinExpr | 'other', number> = {
    neutral: 0, happy: 0, mischief: 0, spooky: 0, angry: 0, laugh: 0, surprised: 0, other: 0,
  };
  let pinnedCount = 0;
  let totalPlays = 0;
  let topPlayed: PumpkinResponsesSummary['topPlayed'] = null;

  for (const row of rows) {
    if (row.pinned === true) pinnedCount += 1;
    const src = String(row.source ?? '').trim().toLowerCase();
    if (src in bySource && src !== 'other') bySource[src as PumpkinSource] += 1;
    else bySource.other += 1;
    const expr = String(row.expression ?? '').trim().toLowerCase();
    if (expr in byExpression && expr !== 'other') byExpression[expr as PumpkinExpr] += 1;
    else byExpression.other += 1;
    const plays = Math.max(0, Math.round(Number(row.playCount) || 0));
    totalPlays += plays;
    if (plays > 0 && (!topPlayed || plays > topPlayed.playCount)) {
      topPlayed = { id: String(row.id ?? ''), say: String(row.say ?? ''), playCount: plays };
    }
  }

  return {
    total: rows.length,
    pinnedCount,
    unpinnedCount: rows.length - pinnedCount,
    totalPlays,
    topPlayed,
    bySource,
    byExpression,
  };
}

/** Format one RFC-4180 CSV cell and neutralize spreadsheet formula prefixes. */
export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let text = String(value);
  if (/^[\s\u0000-\u001f]*[=+\-@\t\r]/.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

function rowToCsvLine(row: PumpkinResponseRecord): string {
  const p = projectPumpkinResponse(row);
  const values: Record<(typeof CSV_COLUMNS)[number], unknown> = {
    id: p.id,
    say: p.say,
    expression: p.expression,
    intensity: p.intensity ?? '',
    source: p.source,
    pinned: p.pinned ? 'true' : 'false',
    play_count: p.playCount,
    created_at: p.createdAt,
    updated_at: p.updatedAt,
  };
  return CSV_COLUMNS.map((col) => csvCell(values[col])).join(',');
}

/** Serialize saved Pumpkin lines to RFC-4180 CRLF CSV. */
export function pumpkinResponsesToCsv(rows: PumpkinResponseRecord[]): string {
  const header = CSV_COLUMNS.join(',');
  return `${[header, ...rows.map(rowToCsvLine)].join('\r\n')}\r\n`;
}

/** Build the credential-free JSON attachment envelope for saved Pumpkin lines. */
export function buildPumpkinResponsesJsonExport(
  allRows: PumpkinResponseRecord[],
  filteredRows: PumpkinResponseRecord[],
  filters: PumpkinResponseFilters,
  exportedAt = new Date().toISOString(),
): Record<string, unknown> {
  return {
    schemaVersion: 1,
    app: 'pumpkin',
    exportedAt,
    filters,
    total: allRows.length,
    matched: filteredRows.length,
    summary: summarizePumpkinResponses(filteredRows),
    responses: filteredRows.map(projectPumpkinResponse),
  };
}

function sendPrivatePayload(
  req: Request,
  res: Response,
  mime: string,
  body: string,
  forceHead: boolean,
  filename?: string,
): void {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Type', mime);
  if (filename) res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Content-Length', String(Buffer.byteLength(body, 'utf8')));
  if (forceHead || String(req.method || 'GET').toUpperCase() === 'HEAD') {
    res.status(200).end();
    return;
  }
  res.status(200).send(body);
}

function makeSummaryHandler(deps: PumpkinResponsesExportDeps, forceHead: boolean): RequestHandler {
  return deps.withSub(async (req, res, sub) => {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const parsed = parsePumpkinResponseFilters(req.query as Record<string, unknown>);
    if (!parsed.ok) { res.status(400).json({ error: parsed.error }); return; }
    const filtered = filterPumpkinResponses(await deps.listOwnerResponses(sub), parsed.filters);
    const payload = {
      filters: parsed.filters,
      summary: summarizePumpkinResponses(filtered),
      responses: filtered.map(projectPumpkinResponse),
    };
    sendPrivatePayload(req, res, 'application/json; charset=utf-8', JSON.stringify(payload), forceHead);
  });
}

function makeExportHandler(deps: PumpkinResponsesExportDeps, kind: 'csv' | 'json', forceHead: boolean): RequestHandler {
  return deps.withSub(async (req, res, sub) => {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const parsed = parsePumpkinResponseFilters(req.query as Record<string, unknown>);
    if (!parsed.ok) { res.status(400).json({ error: parsed.error }); return; }
    const allRows = await deps.listOwnerResponses(sub);
    const filtered = filterPumpkinResponses(allRows, parsed.filters);
    if (kind === 'csv') {
      sendPrivatePayload(req, res, 'text/csv; charset=utf-8', pumpkinResponsesToCsv(filtered), forceHead, 'pumpkin-responses.csv');
      return;
    }
    const body = `${JSON.stringify(buildPumpkinResponsesJsonExport(allRows, filtered, parsed.filters), null, 2)}\n`;
    sendPrivatePayload(req, res, 'application/json; charset=utf-8', body, forceHead, 'pumpkin-responses.json');
  });
}

/** Mount owner-scoped GET/HEAD /responses/summary, /responses/export.csv, /responses/export.json, and asset module route. */
export function registerPumpkinResponsesExportRoutes(router: Router, deps: PumpkinResponsesExportDeps): void {
  router.get('/assets/pumpkin-responses-export.mjs', (_req: Request, res: Response) => {
    const file = deps.resolveToolFile('pumpkin-responses-export.mjs');
    if (!fs.existsSync(file)) { res.status(404).send('Module not found'); return; }
    res.type('application/javascript; charset=utf-8').send(fs.readFileSync(file, 'utf8'));
  });
  const bind = (route: string, fn: (head: boolean) => RequestHandler): void => {
    router.get(route, fn(false));
    if (typeof router.head === 'function') router.head(route, fn(true));
  };
  bind('/responses/summary', (h) => makeSummaryHandler(deps, h));
  bind('/responses/export.csv', (h) => makeExportHandler(deps, 'csv', h));
  bind('/responses/export.json', (h) => makeExportHandler(deps, 'json', h));
}
