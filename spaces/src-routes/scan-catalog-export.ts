/**
 * -----------------------------------------------------------------------------
 * @module scan-catalog-export
 */

import type { Request, Response, Router } from 'express';

const FORMULA_LEAD = /^(?:[\s\u00a0\u200b\ufeff]*[=+\-@]|[\t\r])/;
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;
const ALLOWED_KEYS = new Set(['status', 'provider', 'q']);
const VALID_STATUS = new Set(['all', 'ready', 'building', 'queued', 'reconstructing', 'failed']);
const VALID_PROVIDER = new Set(['all', 'import', 'sim', 'edge']);
const MAX_Q_LEN = 100;

export const CALLER_OVERRIDE_HEADERS: readonly string[] = Object.freeze([
  'x-user-id',
  'x-forwarded-user',
  'x-remote-user',
  'x-auth-user',
  'x-oshal-user',
  'x-oshal-user-id',
  'x-oshal-actor',
  'x-oshal-tenant',
  'x-oshal-tenant-id',
  'x-tenant-id',
  'x-actor-id',
  'x-impersonate-user',
  'x-caller-id',
]);
const OVERRIDE_HEADER_SET = new Set<string>(CALLER_OVERRIDE_HEADERS);

export interface ScanExportFilter {
  status: string;
  provider: string;
  q: string;
}

export type ParsedScanExportQuery =
  | { ok: true; filter: ScanExportFilter }
  | { ok: false; error: string };

export interface ProjectedScan {
  id: string;
  title: string;
  status: string;
  provider: string;
  sourceName: string;
  gaussianCount: number | null;
  sizeX: number | null;
  sizeY: number | null;
  sizeZ: number | null;
  updatedAt: string;
  createdAt: string;
  error: string;
}

export interface ScanJsonExport {
  exported: 'oshal.spaces.scans';
  filter: ScanExportFilter;
  total: number;
  matched: number;
  scans: ProjectedScan[];
}

export interface ScanCatalogSummary {
  schema: 'oshal.spaces.scans.summary.v1';
  filter: ScanExportFilter;
  total: number;
  matched: number;
  byStatus: { ready: number; building: number; failed: number };
  byProvider: { import: number; sim: number; edge: number };
  totalGaussians: number;
  latestUpdatedAt: string | null;
}

/** @description Check whether request headers contain any caller-identity or tenant override header. */
export function hasCallerOverrideHeader(headers: unknown): boolean {
  if (!headers || typeof headers !== 'object') return false;
  const map = headers as Record<string, unknown>;
  for (const key of Object.keys(map)) {
    if (OVERRIDE_HEADER_SET.has(key.toLowerCase()) && map[key] != null) return true;
  }
  return false;
}

/** @description Escape one CSV cell per RFC 4180 and neutralize leading-whitespace/NUL/BOM/formula leads. */
export function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? '' : String(value);
  text = text.replace(CONTROL, '').replace(/\r\n|\r|\n/g, ' ');
  if (FORMULA_LEAD.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

/** @description Escape a Markdown table cell against pipes, backticks, angle brackets, and control chars. */
export function mdCell(value: unknown): string {
  return String(value ?? '')
    .replace(CONTROL, '')
    .replace(/\r\n|\r|\n/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\|/g, '\\|')
    .replace(/`/g, '\\`')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .trim();
}

function singleQueryString(raw: unknown): string | null {
  if (raw === undefined || raw === null) return '';
  if (typeof raw === 'string') return raw;
  return null;
}

/** @description Validate allowlisted scan-export query parameters fail-closed. */
export function parseScanExportQuery(query: Record<string, unknown> | undefined): ParsedScanExportQuery {
  if (query !== undefined && query !== null && (typeof query !== 'object' || Array.isArray(query))) {
    return { ok: false, error: 'Query parameters must be a plain object.' };
  }
  const input = query && typeof query === 'object' ? query : {};
  for (const key of Object.keys(input)) {
    if (!ALLOWED_KEYS.has(key)) return { ok: false, error: `Unknown query parameter: ${key}` };
  }
  const rawStatus = singleQueryString(input.status);
  const rawProvider = singleQueryString(input.provider);
  const rawQ = singleQueryString(input.q);
  if (rawStatus === null || rawProvider === null || rawQ === null) {
    return { ok: false, error: 'Query parameters must be single strings.' };
  }
  const status = (rawStatus.trim().toLowerCase() || 'all');
  const provider = (rawProvider.trim().toLowerCase() || 'all');
  const q = rawQ.replace(CONTROL, '').trim();
  if (!VALID_STATUS.has(status)) return { ok: false, error: `Invalid status filter: ${status}` };
  if (!VALID_PROVIDER.has(provider)) return { ok: false, error: `Invalid provider filter: ${provider}` };
  if (q.length > MAX_Q_LEN) return { ok: false, error: `Search query must be ${MAX_Q_LEN} characters or fewer.` };
  return { ok: true, filter: { status, provider, q } };
}

function finiteOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function roundDim(value: unknown): number | null {
  const n = finiteOrNull(value);
  return n === null ? null : Math.round(n * 1000) / 1000;
}

/** @description Project one scan row into an owner-free, path-free export record. */
export function projectScanRecord(raw: Record<string, unknown>): ProjectedScan {
  const dims = raw.dimensions as { size?: unknown[] } | undefined;
  const size = Array.isArray(dims?.size) ? dims.size : [];
  return {
    id: typeof raw.id === 'string' ? raw.id : '',
    title: typeof raw.title === 'string' ? raw.title : '',
    status: typeof raw.status === 'string' ? raw.status : '',
    provider: typeof raw.provider === 'string' ? raw.provider : '',
    sourceName: typeof raw.sourceName === 'string' ? raw.sourceName : '',
    gaussianCount: finiteOrNull(raw.gaussianCount),
    sizeX: roundDim(size[0]),
    sizeY: roundDim(size[1]),
    sizeZ: roundDim(size[2]),
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : '',
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : '',
    error: typeof raw.error === 'string' ? raw.error : '',
  };
}

function matchesStatus(scanStatus: string, filterStatus: string): boolean {
  if (filterStatus === 'all') return true;
  if (filterStatus === 'building') return scanStatus === 'queued' || scanStatus === 'reconstructing';
  return scanStatus === filterStatus;
}

/** @description Filter projected scan rows by status, provider, and search query. */
export function filterScanCatalog(
  scans: readonly Record<string, unknown>[],
  filter: ScanExportFilter,
): ProjectedScan[] {
  const needle = filter.q.toLowerCase();
  return scans.map(projectScanRecord).filter((scan) => {
    if (!matchesStatus(scan.status.toLowerCase(), filter.status)) return false;
    if (filter.provider !== 'all' && scan.provider.toLowerCase() !== filter.provider) return false;
    if (!needle) return true;
    const hay = `${scan.title} ${scan.sourceName} ${scan.provider} ${scan.id}`.toLowerCase();
    return hay.includes(needle);
  });
}

/** @description Compute owner-free scan inventory rollup metrics for /scans/summary. */
export function buildScansSummary(
  scans: readonly Record<string, unknown>[],
  filter: ScanExportFilter,
): ScanCatalogSummary {
  const matched = filterScanCatalog(scans, filter);
  const byStatus = { ready: 0, building: 0, failed: 0 };
  const byProvider = { import: 0, sim: 0, edge: 0 };
  let totalGaussians = 0;
  let latestUpdatedAt: string | null = null;
  for (const s of matched) {
    const st = s.status.toLowerCase();
    if (st === 'ready') byStatus.ready += 1;
    else if (st === 'queued' || st === 'reconstructing') byStatus.building += 1;
    else if (st === 'failed') byStatus.failed += 1;
    const prov = s.provider.toLowerCase();
    if (prov === 'import' || prov === 'sim' || prov === 'edge') byProvider[prov] += 1;
    if (typeof s.gaussianCount === 'number') totalGaussians += s.gaussianCount;
    if (s.updatedAt && (!latestUpdatedAt || s.updatedAt > latestUpdatedAt)) latestUpdatedAt = s.updatedAt;
  }
  return {
    schema: 'oshal.spaces.scans.summary.v1',
    filter,
    total: scans.length,
    matched: matched.length,
    byStatus,
    byProvider,
    totalGaussians,
    latestUpdatedAt,
  };
}

const CSV_HEADER = [
  'id', 'title', 'status', 'provider', 'source_name',
  'gaussian_count', 'size_x', 'size_y', 'size_z', 'updated_at', 'error',
].join(',');

/** @description Serialize filtered scans into RFC 4180 formula-safe CSV. */
export function scansToCsv(scans: readonly Record<string, unknown>[], filter: ScanExportFilter): string {
  const rows = filterScanCatalog(scans, filter).map((s) => [
    s.id, s.title, s.status, s.provider, s.sourceName,
    s.gaussianCount ?? '', s.sizeX ?? '', s.sizeY ?? '', s.sizeZ ?? '',
    s.updatedAt, s.error,
  ].map(csvCell).join(','));
  return [CSV_HEADER, ...rows].join('\r\n') + '\r\n';
}

/** @description Serialize filtered scans into structured owner-free JSON export payload. */
export function buildScansJsonExport(
  scans: readonly Record<string, unknown>[],
  filter: ScanExportFilter,
): ScanJsonExport {
  const filtered = filterScanCatalog(scans, filter);
  return {
    exported: 'oshal.spaces.scans',
    filter,
    total: scans.length,
    matched: filtered.length,
    scans: filtered,
  };
}

/** @description Serialize filtered scans into an owner-free, injection-safe Markdown inventory report. */
export function scansToMarkdown(scans: readonly Record<string, unknown>[], filter: ScanExportFilter): string {
  const summary = buildScansSummary(scans, filter);
  const filtered = filterScanCatalog(scans, filter);
  const lines = [
    '# Spaces Scan Inventory',
    '',
    `- Filter: status=${mdCell(filter.status)}, provider=${mdCell(filter.provider)}, q=${mdCell(filter.q || '(none)')}`,
    `- Matched: ${summary.matched} of ${summary.total} scans (ready: ${summary.byStatus.ready}, building: ${summary.byStatus.building}, failed: ${summary.byStatus.failed})`,
    '',
    '| Title | Status | Provider | Source | Gaussians | Footprint (X x Y x Z) | Updated |',
    '|---|---|---|---|---:|---|---|',
  ];
  if (!filtered.length) {
    lines.push('| (none) | - | - | - | 0 | - | - |');
  } else {
    for (const s of filtered) {
      const dims = s.sizeX !== null && s.sizeY !== null && s.sizeZ !== null ? `${s.sizeX} x ${s.sizeY} x ${s.sizeZ}` : '-';
      lines.push(`| ${mdCell(s.title)} | ${mdCell(s.status)} | ${mdCell(s.provider)} | ${mdCell(s.sourceName)} | ${s.gaussianCount ?? 0} | ${mdCell(dims)} | ${mdCell(s.updatedAt)} |`);
    }
  }
  return `${lines.join('\n')}\n`;
}

function sendCatalogResponse(
  res: Response,
  opts: { contentType: string; body: string; headOnly: boolean; filename?: string },
): void {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Type', opts.contentType);
  if (opts.filename) res.setHeader('Content-Disposition', `attachment; filename="${opts.filename}"`);
  res.setHeader('Content-Length', String(Buffer.byteLength(opts.body, 'utf8')));
  if (opts.headOnly) { res.status(200).end(); return; }
  res.status(200).send(opts.body);
}

export interface MountScanCatalogOptions {
  resolveCaller: (req: Request) => string | null;
  listScans: (caller: string, req: Request) => Promise<readonly Record<string, unknown>[]>;
  onError?: (err: unknown, res: Response, kind: string) => void;
  unauthenticatedMessage?: string;
}

function makeCatalogHandler(
  opts: MountScanCatalogOptions,
  kind: 'summary' | 'csv' | 'json' | 'md',
  forceHead: boolean,
) {
  return async (req: Request, res: Response): Promise<void> => {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (hasCallerOverrideHeader(req.headers)) {
      res.status(403).json({ error: 'caller_override_refused' });
      return;
    }
    const caller = opts.resolveCaller(req);
    if (!caller) {
      res.status(401).json({ error: opts.unauthenticatedMessage || 'not_authenticated' });
      return;
    }
    const parsed = parseScanExportQuery(req.query as Record<string, unknown>);
    if ('error' in parsed) {
      res.status(400).json({ error: parsed.error });
      return;
    }
    try {
      const scans = await opts.listScans(caller, req);
      const headOnly = forceHead || req.method === 'HEAD';
      if (kind === 'summary') {
        sendCatalogResponse(res, {
          contentType: 'application/json; charset=utf-8',
          body: JSON.stringify(buildScansSummary(scans, parsed.filter)),
          headOnly,
        });
        return;
      }
      const meta = {
        csv: { mime: 'text/csv; charset=utf-8', file: 'spaces-scans.csv', body: scansToCsv(scans, parsed.filter) },
        json: { mime: 'application/json; charset=utf-8', file: 'spaces-scans.json', body: JSON.stringify(buildScansJsonExport(scans, parsed.filter), null, 2) },
        md: { mime: 'text/markdown; charset=utf-8', file: 'spaces-scans.md', body: scansToMarkdown(scans, parsed.filter) },
      }[kind];
      sendCatalogResponse(res, { contentType: meta.mime, body: meta.body, filename: meta.file, headOnly });
    } catch (err) {
      if (opts.onError) { opts.onError(err, res, kind); return; }
      res.status(500).json({ error: 'failed to export scans' });
    }
  };
}

/** @description Mount GET/HEAD /scans/summary, /scans/export.csv, /scans/export.json, and /scans/export.md. */
export function mountScanCatalogRoutes(router: Router, opts: MountScanCatalogOptions): void {
  const routes: Array<[string, 'summary' | 'csv' | 'json' | 'md']> = [
    ['/scans/summary', 'summary'],
    ['/scans/export.csv', 'csv'],
    ['/scans/export.json', 'json'],
    ['/scans/export.md', 'md'],
  ];
  for (const [routePath, kind] of routes) {
    router.get(routePath, makeCatalogHandler(opts, kind, false));
    router.head(routePath, makeCatalogHandler(opts, kind, true));
  }
}
