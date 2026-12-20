import type { Request, Response, Router } from 'express';
import { investigationRecords } from './investigations';

export const VALID_INVESTIGATION_STATES = [
  'creating', 'queued', 'running', 'awaiting_approval', 'blocked', 'done', 'failed', 'cancelled', 'deduped',
] as const;
export const VALID_SEVERITIES = ['critical', 'warning', 'info'] as const;
export const CALLER_OVERRIDE_HEADERS = [
  'x-caller-id',
  'x-tenant-id',
  'x-oshal-user',
  'x-oshal-subject',
  'x-user-id',
  'x-forwarded-user',
  'x-remote-user',
  'x-impersonate-user',
  'x-act-as',
] as const;
const ALLOWED_QUERY_KEYS = new Set(['state', 'severity', 'q']);
const CONTROL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const FORMULA_LEAD_RE = /^[\u0000-\u0020\u00A0\u1680\u2000-\u200D\u2028\u2029\u202F\u205F\u3000\uFEFF]*[=+\-@\t\r\n]/;
const SECRET_RE = /\b(bearer\s+[a-z0-9._~+/=-]{8,}|(?:api[_-]?key|token|secret|password)\s*[:=]\s*[^\s,;]+)/gi;

export type InvestigationStateFilter = (typeof VALID_INVESTIGATION_STATES)[number];
export type SeverityFilter = (typeof VALID_SEVERITIES)[number];

export interface InvestigationExportFilters {
  state: InvestigationStateFilter | null;
  severity: SeverityFilter | null;
  q: string;
}

export interface ProjectedInvestigationRow {
  investigationId: string;
  ticketId: string;
  state: string;
  ticketStatus: string;
  ticketUnavailable: boolean;
  alertType: string;
  severity: string;
  environment: string;
  resourceKind: string;
  resourceId: string;
  createdAt: string;
  executionAuthorized: false;
}

export interface InvestigationExportSummary {
  total: number;
  filteredCount: number;
  truncated: boolean;
  byState: Record<string, number>;
  bySeverity: Record<string, number>;
  unavailableTicketCount: number;
  executionAuthorized: false;
}

const CSV_COLUMNS = [
  'investigation_id', 'ticket_id', 'state', 'ticket_status', 'alert_type',
  'severity', 'environment', 'resource_kind', 'resource_id', 'created_at', 'execution_authorized',
] as const;

function fail(status: number, message: string): never {
  throw Object.assign(new Error(message), { status });
}

/** @description Detect any non-empty caller-identity override header. */
export function hasCallerOverrideHeader(headers: Record<string, unknown> | undefined): boolean {
  if (!headers || typeof headers !== 'object') return false;
  for (const [key, raw] of Object.entries(headers)) {
    if (!(CALLER_OVERRIDE_HEADERS as readonly string[]).includes(key.toLowerCase())) continue;
    const value = Array.isArray(raw) ? raw.join(',') : String(raw ?? '');
    if (value.trim().length > 0) return true;
  }
  return false;
}

/** @description Refuse caller-identity override headers fail-closed with 403. */
export function assertNoCallerOverride(headers: Record<string, unknown> | undefined): void {
  if (hasCallerOverrideHeader(headers)) fail(403, 'caller_override_refused');
}

/** @description Strip C0 control bytes and redact accidental credential fragments. */
export function scrubSecretText(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  return raw.replace(CONTROL_RE, '').replace(SECRET_RE, '[REDACTED]');
}

function scalarQuery(raw: unknown, field: string): string {
  if (raw === undefined || raw === null) return '';
  if (typeof raw !== 'string') fail(400, `${field} must be a single string.`);
  return raw.trim();
}

/** @description Parse and validate Operations investigation export filter parameters strictly. */
export function parseInvestigationExportFilters(query: Record<string, unknown>): InvestigationExportFilters {
  const src = query && typeof query === 'object' && !Array.isArray(query) ? query : {};
  for (const key of Object.keys(src)) {
    if (!ALLOWED_QUERY_KEYS.has(key)) fail(400, `unsupported parameter: ${key}.`);
  }
  const rawState = scalarQuery(src.state, 'state').toLowerCase();
  const rawSeverity = scalarQuery(src.severity, 'severity').toLowerCase();
  const q = scalarQuery(src.q, 'q');
  if (q.length > 120) fail(400, 'q must be 120 characters or fewer.');
  let state: InvestigationStateFilter | null = null;
  if (rawState && rawState !== 'all') {
    if (!(VALID_INVESTIGATION_STATES as readonly string[]).includes(rawState)) {
      fail(400, `state must be one of: ${VALID_INVESTIGATION_STATES.join(', ')}.`);
    }
    state = rawState as InvestigationStateFilter;
  }
  let severity: SeverityFilter | null = null;
  if (rawSeverity && rawSeverity !== 'all') {
    if (!(VALID_SEVERITIES as readonly string[]).includes(rawSeverity)) {
      fail(400, `severity must be one of: ${VALID_SEVERITIES.join(', ')}.`);
    }
    severity = rawSeverity as SeverityFilter;
  }
  return { state, severity, q };
}

/** @description Project one owner-scoped investigation record into bounded non-secret export fields. */
export function projectInvestigationRow(item: Record<string, unknown>): ProjectedInvestigationRow {
  const ticket = item.ticket && typeof item.ticket === 'object' ? (item.ticket as Record<string, unknown>) : null;
  const alert = item.alert && typeof item.alert === 'object' ? (item.alert as Record<string, unknown>) : null;
  const resource = alert?.resource && typeof alert.resource === 'object' ? (alert.resource as Record<string, unknown>) : null;
  const ticketStatus = typeof ticket?.status === 'string' ? scrubSecretText(ticket.status) : '';
  const state = ticketStatus || (typeof item.state === 'string' ? scrubSecretText(item.state) : 'unknown');
  return {
    investigationId: scrubSecretText(item.id ?? ''),
    ticketId: scrubSecretText(item.ticketId ?? ''),
    state,
    ticketStatus: ticketStatus || (item.ticketUnavailable ? 'unavailable' : ''),
    ticketUnavailable: item.ticketUnavailable === true,
    alertType: typeof alert?.alertType === 'string' ? scrubSecretText(alert.alertType) : '',
    severity: typeof alert?.severity === 'string' ? scrubSecretText(alert.severity).toLowerCase() : '',
    environment: typeof alert?.environment === 'string' ? scrubSecretText(alert.environment) : '',
    resourceKind: typeof resource?.kind === 'string' ? scrubSecretText(resource.kind) : '',
    resourceId: typeof resource?.id === 'string' ? scrubSecretText(resource.id) : '',
    createdAt: typeof item.createdAt === 'string' ? scrubSecretText(item.createdAt) : '',
    executionAuthorized: false,
  };
}

/** @description Filter projected investigation rows by state, severity, and free-text query. */
export function filterInvestigationRows(
  rows: readonly ProjectedInvestigationRow[],
  filters: InvestigationExportFilters,
): ProjectedInvestigationRow[] {
  const needle = filters.q.toLowerCase();
  return rows.filter((row) => {
    if (filters.state && row.state.toLowerCase() !== filters.state && row.ticketStatus.toLowerCase() !== filters.state) return false;
    if (filters.severity && row.severity.toLowerCase() !== filters.severity) return false;
    if (!needle) return true;
    const hay = `${row.investigationId} ${row.ticketId} ${row.state} ${row.alertType} ${row.severity} ${row.environment} ${row.resourceKind} ${row.resourceId}`.toLowerCase();
    return hay.includes(needle);
  });
}

/** @description Summarize owner-scoped investigations across states and severities. */
export function summarizeInvestigations(
  allRows: readonly ProjectedInvestigationRow[],
  filteredRows: readonly ProjectedInvestigationRow[],
  truncated: boolean,
): InvestigationExportSummary {
  const byState: Record<string, number> = {};
  const bySeverity: Record<string, number> = {};
  let unavailableTicketCount = 0;
  for (const row of allRows) {
    const sKey = row.state || 'unknown';
    byState[sKey] = (byState[sKey] || 0) + 1;
    const sevKey = row.severity || 'unspecified';
    bySeverity[sevKey] = (bySeverity[sevKey] || 0) + 1;
    if (row.ticketUnavailable) unavailableTicketCount += 1;
  }
  return {
    total: allRows.length,
    filteredCount: filteredRows.length,
    truncated,
    byState,
    bySeverity,
    unavailableTicketCount,
    executionAuthorized: false,
  };
}

/** @description Escape one RFC-4180 CSV cell with leading-whitespace/NUL/NBSP/ZWSP/BOM formula neutralization. */
export function csvCell(value: unknown): string {
  const cleaned = scrubSecretText(value).replace(/\r\n|\r|\n/g, ' ');
  const safe = FORMULA_LEAD_RE.test(cleaned) ? `'${cleaned}` : cleaned;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** @description Escape one Markdown table cell cleanly. */
export function mdCell(value: unknown): string {
  return scrubSecretText(value)
    .replace(/\r\n|\r|\n/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\|/g, '\\|')
    .replace(/`/g, '\\`')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .trim();
}

/** @description Serialize filtered investigation records into formula-safe CRLF RFC-4180 CSV. */
export function investigationsToCsv(rows: readonly ProjectedInvestigationRow[]): string {
  const lines: string[] = [CSV_COLUMNS.join(',')];
  for (const row of rows) {
    lines.push([
      row.investigationId,
      row.ticketId,
      row.state,
      row.ticketStatus,
      row.alertType,
      row.severity,
      row.environment,
      row.resourceKind,
      row.resourceId,
      row.createdAt,
      'false',
    ].map(csvCell).join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}

/** @description Serialize filtered investigation records and summary into Markdown. */
export function investigationsToMarkdown(
  summary: InvestigationExportSummary,
  rows: readonly ProjectedInvestigationRow[],
  filters: InvestigationExportFilters,
): string {
  const lines = [
    '# Intelligent Operations Investigations Export',
    '',
    `- Filter: state=${mdCell(filters.state || 'all')}, severity=${mdCell(filters.severity || 'all')}, q=${mdCell(filters.q || '(none)')}`,
    `- Totals: ${summary.total} total, ${summary.filteredCount} matched, executionAuthorized=false`,
    '',
    '| Investigation | Ticket | State | Severity | Alert Type | Environment | Resource | Created At |',
    '|---|---|---|---|---|---|---|---|',
  ];
  if (!rows.length) {
    lines.push('| (none) | - | - | - | - | - | - | - |');
  } else {
    for (const row of rows) {
      const resource = [row.resourceKind, row.resourceId].filter(Boolean).join(':');
      lines.push(
        `| ${mdCell(row.investigationId)} | ${mdCell(row.ticketId)} | ${mdCell(row.state)} | ${mdCell(row.severity || '—')} `
        + `| ${mdCell(row.alertType)} | ${mdCell(row.environment)} | ${mdCell(resource || '—')} | ${mdCell(row.createdAt || '—')} |`,
      );
    }
  }
  return `${lines.join('\n')}\n`;
}

/** @description Load, filter, and summarize the verified caller's own investigation records. */
export async function loadFilteredInvestigations(
  ctx: unknown,
  owner: unknown,
  query: Record<string, unknown>,
): Promise<{
  summary: InvestigationExportSummary;
  rows: ProjectedInvestigationRow[];
  filters: InvestigationExportFilters;
}> {
  const filters = parseInvestigationExportFilters(query || {});
  const page = await investigationRecords(ctx, owner);
  const allRows = (Array.isArray(page.items) ? page.items : []).map((item) => projectInvestigationRow(item as Record<string, unknown>));
  const rows = filterInvestigationRows(allRows, filters);
  const summary = summarizeInvestigations(allRows, rows, page.truncated === true);
  return { summary, rows, filters };
}

function sendExportResponse(
  res: Response,
  opts: { contentType: string; body: string; filename?: string; headOnly: boolean },
): void {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Type', opts.contentType);
  if (opts.filename) res.setHeader('Content-Disposition', `attachment; filename="${opts.filename}"`);
  res.setHeader('Content-Length', String(Buffer.byteLength(opts.body, 'utf8')));
  if (opts.headOnly) { res.status(200).end(); return; }
  res.status(200).send(opts.body);
}

type RouteWrap = (fn: (req: Request, res: Response) => Promise<void>) => (req: Request, res: Response) => Promise<void>;

async function runExportEndpoint(
  ctx: unknown,
  req: Request,
  res: Response,
  format: 'summary' | 'csv' | 'json' | 'md',
  headOnly: boolean,
): Promise<void> {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  assertNoCallerOverride(req.headers as Record<string, unknown>);
  const sub = (req as unknown as { oidc?: { user?: { sub?: unknown } } }).oidc?.user?.sub;
  const out = await loadFilteredInvestigations(ctx, sub, (req.query || {}) as Record<string, unknown>);
  if (format === 'summary') {
    const body = JSON.stringify({ ...out.summary, filters: out.filters, items: out.rows });
    sendExportResponse(res, { contentType: 'application/json; charset=utf-8', body, headOnly });
    return;
  }
  if (format === 'csv') {
    sendExportResponse(res, {
      contentType: 'text/csv; charset=utf-8',
      filename: 'intelligent-operations-investigations.csv',
      body: investigationsToCsv(out.rows),
      headOnly,
    });
    return;
  }
  if (format === 'md') {
    sendExportResponse(res, {
      contentType: 'text/markdown; charset=utf-8',
      filename: 'intelligent-operations-investigations.md',
      body: investigationsToMarkdown(out.summary, out.rows, out.filters),
      headOnly,
    });
    return;
  }
  const body = `${JSON.stringify({ ...out.summary, filters: out.filters, items: out.rows }, null, 2)}\n`;
  sendExportResponse(res, {
    contentType: 'application/json; charset=utf-8',
    filename: 'intelligent-operations-investigations.json',
    body,
    headOnly,
  });
}

/** @description Register GET and HEAD investigation summary and CSV/JSON/Markdown export endpoints. */
export function registerInvestigationExportRoutes(router: Router, ctx: unknown, handle: RouteWrap): void {
  for (const [routePath, format] of [
    ['/investigations/summary', 'summary'],
    ['/investigations/export.csv', 'csv'],
    ['/investigations/export.json', 'json'],
    ['/investigations/export.md', 'md'],
  ] as const) {
    router.get(routePath, handle(async (req, res) => runExportEndpoint(ctx, req, res, format, false)));
    router.head(routePath, handle(async (req, res) => runExportEndpoint(ctx, req, res, format, true)));
  }
}
