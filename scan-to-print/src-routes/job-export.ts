
import type { Router, Request, Response } from 'express';
import { type JobRow, type QueryablePool, listJobs } from './job-store';

export const VALID_JOB_STATES = ['capturing', 'reconstructed', 'failed'] as const;
export const VALID_SOURCE_KINDS = ['photos', 'video', 'pointcloud'] as const;
export const VALID_JOB_SORTS = ['updated_desc', 'updated_asc', 'title_asc', 'triangles_desc'] as const;

export type JobSortKey = (typeof VALID_JOB_SORTS)[number];

const FORMULA_PREFIX_RE = /^[\s\u0000]*[=+\-@\t\r]/;
const FAILURE_MAX = 240;
const SUMMARY_QUERY_KEYS = new Set(['state', 'sourceKind', 'q', 'sort', 'printableOnly']);
const EXPORT_QUERY_KEYS = new Set(['format', 'state', 'sourceKind', 'q', 'sort', 'printableOnly']);

export interface JobFilterSpec {
  state: string;
  sourceKind: string;
  q: string;
  sort: JobSortKey;
  printableOnly: boolean;
}

export interface ScanJobsSummary {
  totalJobs: number;
  countsByState: Record<string, number>;
  countsBySource: Record<string, number>;
  reconstructedCount: number;
  printableCount: number;
  reviewRequiredCount: number;
  totalTriangles: number;
}

/**
 * @description Escape one CSV cell per RFC-4180 and neutralize spreadsheet formula triggers.
 * @param value - Raw cell value.
 * @returns Safe RFC-4180 CSV field.
 */
export function textCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const safe = FORMULA_PREFIX_RE.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

function singleParam(
  query: Record<string, unknown> | undefined, key: string,
): { ok: true; value: string } | { ok: false; error: string } {
  const raw = query?.[key];
  if (raw === undefined || raw === null) return { ok: true, value: '' };
  if (Array.isArray(raw)) return { ok: false, error: `${key} must be a single value` };
  if (typeof raw !== 'string') return { ok: false, error: `${key} must be a string` };
  return { ok: true, value: raw };
}

function checkAllowedKeys(query: Record<string, unknown> | undefined, allowed: Set<string>): string | null {
  for (const key of Object.keys(query || {})) {
    if (!allowed.has(key)) return `unsupported query parameter: ${key}`;
  }
  return null;
}

/**
 * @description Validate optional query filters and sort order for summary and export endpoints.
 * @param query - Raw Express query map.
 * @param allowedKeys - Strict allowlist of permitted query parameter names.
 * @returns Parsed filter spec or validation error.
 */
export function parseJobListFilters(
  query: Record<string, unknown> | undefined,
  allowedKeys: Set<string> = SUMMARY_QUERY_KEYS,
): { ok: true; filters: JobFilterSpec } | { ok: false; error: string } {
  const unknown = checkAllowedKeys(query, allowedKeys);
  if (unknown) return { ok: false, error: unknown };
  const s = singleParam(query, 'state');
  if (!s.ok) return s;
  const k = singleParam(query, 'sourceKind');
  if (!k.ok) return k;
  const qRes = singleParam(query, 'q');
  if (!qRes.ok) return qRes;
  const sortRes = singleParam(query, 'sort');
  if (!sortRes.ok) return sortRes;
  const prRes = singleParam(query, 'printableOnly');
  if (!prRes.ok) return prRes;
  const state = s.value.trim().toLowerCase();
  const sourceKind = k.value.trim().toLowerCase();
  const q = qRes.value.trim();
  const rawSort = sortRes.value.trim().toLowerCase();
  const rawPrintable = prRes.value.trim().toLowerCase();
  if (q.length > 120) return { ok: false, error: 'q must be 120 characters or fewer' };
  if (state && !(VALID_JOB_STATES as readonly string[]).includes(state)) {
    return { ok: false, error: 'state must be capturing, reconstructed, or failed' };
  }
  if (sourceKind && !(VALID_SOURCE_KINDS as readonly string[]).includes(sourceKind)) {
    return { ok: false, error: 'sourceKind must be photos, video, or pointcloud' };
  }
  const sort = (rawSort || 'updated_desc') as JobSortKey;
  if (!(VALID_JOB_SORTS as readonly string[]).includes(sort)) {
    return { ok: false, error: `sort must be one of: ${VALID_JOB_SORTS.join(', ')}` };
  }
  if (rawPrintable && rawPrintable !== 'true' && rawPrintable !== 'false' && rawPrintable !== '1' && rawPrintable !== '0') {
    return { ok: false, error: 'printableOnly must be true or false' };
  }
  const printableOnly = rawPrintable === 'true' || rawPrintable === '1';
  return { ok: true, filters: { state, sourceKind, q, sort, printableOnly } };
}

/**
 * @description Deterministically sort scan jobs by the validated sort key.
 * @param jobs - Scan job rows.
 * @param sort - Validated sort key.
 * @returns New sorted array.
 */
export function sortScanJobs(jobs: JobRow[], sort: JobSortKey = 'updated_desc'): JobRow[] {
  const copy = [...(Array.isArray(jobs) ? jobs : [])];
  const byUpdatedDesc = (a: JobRow, b: JobRow): number =>
    String(b.updated_at || '').localeCompare(String(a.updated_at || ''))
    || String(a.title || '').localeCompare(String(b.title || ''))
    || String(a.job_id || '').localeCompare(String(b.job_id || ''));
  if (sort === 'updated_asc') return copy.sort((a, b) => -byUpdatedDesc(a, b));
  if (sort === 'title_asc') {
    return copy.sort((a, b) =>
      String(a.title || '').localeCompare(String(b.title || ''), undefined, { sensitivity: 'base' })
      || byUpdatedDesc(a, b),
    );
  }
  if (sort === 'triangles_desc') {
    return copy.sort((a, b) => (reportFields(b.report).triangles - reportFields(a.report).triangles) || byUpdatedDesc(a, b));
  }
  return copy.sort(byUpdatedDesc);
}

/**
 * @description Filter and sort caller-owned scan jobs by state, sourceKind, printability, text query, and sort order.
 * @param jobs - Caller's scan job rows.
 * @param filters - Validated filter spec.
 * @returns Matching sorted scan job rows.
 */
export function filterScanJobs(jobs: JobRow[], filters: JobFilterSpec): JobRow[] {
  const needle = filters.q.toLowerCase();
  const matched = (Array.isArray(jobs) ? jobs : []).filter((job) => {
    if (filters.state && job.state !== filters.state) return false;
    if (filters.sourceKind && job.source_kind !== filters.sourceKind) return false;
    if (filters.printableOnly && !reportFields(job.report).printable) return false;
    if (!needle) return true;
    const hay = `${job.title || ''} ${job.job_id || ''} ${job.state || ''} ${job.source_kind || ''} ${job.failure_reason || ''}`.toLowerCase();
    return hay.includes(needle);
  });
  return sortScanJobs(matched, filters.sort);
}

function reportFields(report: Record<string, unknown> | null) {
  const r = report && typeof report === 'object' ? report : null;
  const size = r && typeof r.sizeMm === 'object' && r.sizeMm ? r.sizeMm as Record<string, unknown> : null;
  const conf = r && typeof r.confidence === 'object' && r.confidence ? r.confidence as Record<string, unknown> : null;
  const cov = conf && typeof conf.coverage === 'object' && conf.coverage ? conf.coverage as Record<string, unknown> : null;
  const rec = r && typeof r.reconciliation === 'object' && r.reconciliation ? r.reconciliation as Record<string, unknown> : null;
  const triangles = r ? Number(r.triangleCount ?? r.triangles ?? 0) : 0;
  return {
    printable: Boolean(r && r.printable === true),
    requiresReview: Boolean((conf && conf.requiresReview === true) || (rec && rec.requiresReview === true)),
    confidenceLevel: conf && typeof conf.level === 'string' ? conf.level : '',
    coveragePct: cov && Number.isFinite(Number(cov.coveragePct)) ? Number(cov.coveragePct) : null,
    xMm: size && Number.isFinite(Number(size.x)) ? Number(size.x) : null,
    yMm: size && Number.isFinite(Number(size.y)) ? Number(size.y) : null,
    zMm: size && Number.isFinite(Number(size.z)) ? Number(size.z) : null,
    triangles: Number.isFinite(triangles) ? triangles : 0,
  };
}

/**
 * @description Compute caller-scoped Scan to Print pipeline summary metrics.
 * @param jobs - Filtered caller scan jobs.
 * @returns Aggregate counts by state, source lane, printability, review status, and triangle total.
 */
export function summarizeScanJobs(jobs: JobRow[]): ScanJobsSummary {
  const countsByState: Record<string, number> = Object.fromEntries(VALID_JOB_STATES.map((s) => [s, 0]));
  const countsBySource: Record<string, number> = Object.fromEntries(VALID_SOURCE_KINDS.map((s) => [s, 0]));
  let reconstructedCount = 0;
  let printableCount = 0;
  let reviewRequiredCount = 0;
  let totalTriangles = 0;

  for (const job of Array.isArray(jobs) ? jobs : []) {
    if (Object.prototype.hasOwnProperty.call(countsByState, job.state)) countsByState[job.state] += 1;
    if (Object.prototype.hasOwnProperty.call(countsBySource, job.source_kind)) countsBySource[job.source_kind] += 1;
    if (job.state === 'reconstructed') reconstructedCount += 1;
    const f = reportFields(job.report);
    if (f.printable) printableCount += 1;
    if (f.requiresReview) reviewRequiredCount += 1;
    totalTriangles += f.triangles;
  }

  return {
    totalJobs: Array.isArray(jobs) ? jobs.length : 0,
    countsByState,
    countsBySource,
    reconstructedCount,
    printableCount,
    reviewRequiredCount,
    totalTriangles,
  };
}

/**
 * @description Project scan jobs into a credential-free JSON export payload (no owner_sub or printer secrets).
 * @param jobs - Filtered caller scan jobs.
 * @returns Export payload with summary and projected jobs.
 */
export function scanJobsToJsonPayload(jobs: JobRow[]): Record<string, unknown> {
  const list = Array.isArray(jobs) ? jobs : [];
  return {
    generatedAt: new Date().toISOString(),
    exported: list.length,
    summary: summarizeScanJobs(list),
    jobs: list.map((job) => {
      const f = reportFields(job.report);
      return {
        jobId: job.job_id,
        title: job.title,
        state: job.state,
        sourceKind: job.source_kind,
        printable: f.printable,
        requiresReview: f.requiresReview,
        confidenceLevel: f.confidenceLevel || null,
        coveragePct: f.coveragePct,
        extentsMm: f.xMm !== null && f.yMm !== null && f.zMm !== null ? { x: f.xMm, y: f.yMm, z: f.zMm } : null,
        triangles: f.triangles,
        failureReason: job.failure_reason ?? null,
        createdAt: job.created_at,
        updatedAt: job.updated_at,
      };
    }),
  };
}

/**
 * @description Serialize caller-owned scan jobs as formula-safe RFC-4180 CSV.
 * @param jobs - Filtered caller scan jobs.
 * @returns UTF-8 CSV payload.
 */
export function scanJobsToCsv(jobs: JobRow[]): string {
  const header = [
    'job_id', 'title', 'state', 'source_kind', 'printable', 'requires_review',
    'confidence_level', 'coverage_pct', 'size_x_mm', 'size_y_mm', 'size_z_mm',
    'triangles', 'updated_at', 'failure_reason',
  ];
  const lines = [header.join(',')];
  for (const job of Array.isArray(jobs) ? jobs : []) {
    const f = reportFields(job.report);
    const reason = String(job.failure_reason || '').replace(/\s+/g, ' ').trim().slice(0, FAILURE_MAX);
    lines.push([
      textCsvCell(job.job_id),
      textCsvCell(job.title),
      textCsvCell(job.state),
      textCsvCell(job.source_kind),
      textCsvCell(f.printable ? 'true' : 'false'),
      textCsvCell(f.requiresReview ? 'true' : 'false'),
      textCsvCell(f.confidenceLevel),
      textCsvCell(f.coveragePct === null ? '' : f.coveragePct),
      textCsvCell(f.xMm === null ? '' : f.xMm.toFixed(2)),
      textCsvCell(f.yMm === null ? '' : f.yMm.toFixed(2)),
      textCsvCell(f.zMm === null ? '' : f.zMm.toFixed(2)),
      textCsvCell(f.triangles),
      textCsvCell(job.updated_at || ''),
      textCsvCell(reason),
    ].join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}

type ExportRequest = Request & { scanSub?: string };

async function sendJobsExport(
  pool: QueryablePool, req: ExportRequest, res: Response, forceHead: boolean,
): Promise<void> {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (!req.scanSub) { res.status(401).json({ error: 'not_authenticated' }); return; }
  const fmtParam = singleParam(req.query as Record<string, unknown>, 'format');
  if (!fmtParam.ok) { res.status(400).json({ error: 'unsupported_format', message: fmtParam.error }); return; }
  const format = fmtParam.value.trim().toLowerCase() || 'csv';
  if (format !== 'csv' && format !== 'json') {
    res.status(400).json({ error: 'unsupported_format', message: 'Use format=csv or format=json.' });
    return;
  }
  const parsed = parseJobListFilters(req.query as Record<string, unknown>, EXPORT_QUERY_KEYS);
  if (!parsed.ok) { res.status(400).json({ error: 'invalid_filter', message: parsed.error }); return; }
  try {
    const filtered = filterScanJobs(await listJobs(pool, req.scanSub), parsed.filters);
    const body = format === 'csv'
      ? scanJobsToCsv(filtered)
      : JSON.stringify({ ...scanJobsToJsonPayload(filtered), filters: parsed.filters }, null, 2);
    res.setHeader('Content-Type', format === 'csv' ? 'text/csv; charset=utf-8' : 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="scan-to-print-jobs.${format}"`);
    res.setHeader('Content-Length', String(Buffer.byteLength(body, 'utf8')));
    if (forceHead || req.method === 'HEAD') { res.status(200).end(); return; }
    res.status(200).send(body);
  } catch {
    res.status(500).json({ error: 'export_failed' });
  }
}

async function sendJobsSummary(
  pool: QueryablePool, req: ExportRequest, res: Response, forceHead: boolean,
): Promise<void> {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (!req.scanSub) { res.status(401).json({ error: 'not_authenticated' }); return; }
  const parsed = parseJobListFilters(req.query as Record<string, unknown>, SUMMARY_QUERY_KEYS);
  if (!parsed.ok) { res.status(400).json({ error: 'invalid_filter', message: parsed.error }); return; }
  try {
    const filtered = filterScanJobs(await listJobs(pool, req.scanSub), parsed.filters);
    const payload = { generatedAt: new Date().toISOString(), filters: parsed.filters, ...summarizeScanJobs(filtered) };
    if (forceHead || req.method === 'HEAD') {
      const body = JSON.stringify(payload);
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Length', String(Buffer.byteLength(body, 'utf8')));
      res.status(200).end();
      return;
    }
    res.json(payload);
  } catch {
    res.status(500).json({ error: 'summary_failed' });
  }
}

/**
 * @description Register owner-scoped GET/HEAD /summary and GET/HEAD /exports/jobs before /jobs/:jobId.
 * @param router - Scan jobs Express router.
 * @param pool - Owner-RLS database pool.
 */
export function registerJobSummaryAndExport(router: Router, pool: QueryablePool): void {
  if (typeof router.head === 'function') router.head('/summary', (req: ExportRequest, res: Response) => sendJobsSummary(pool, req, res, true));
  router.get('/summary', (req: ExportRequest, res: Response) => sendJobsSummary(pool, req, res, false));
  if (typeof router.head === 'function') router.head('/exports/jobs', (req: ExportRequest, res: Response) => sendJobsExport(pool, req, res, true));
  router.get('/exports/jobs', (req: ExportRequest, res: Response) => sendJobsExport(pool, req, res, false));
}
