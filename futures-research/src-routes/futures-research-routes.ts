
import fs from 'node:fs';
import path from 'node:path';
import { Router, type Request, type Response } from 'express';

const PACKAGE_VERSION = '1.2.2';
const EXPORT_SCHEMA = 'oshal.futures-research.queue.v1';
const QUEUE_TYPE = 'futures-research';
const MAX_TICKET_FETCH = 100;
const MAX_QUEUE_SHOWN = 25;
const SUPPORTED_ROOTS = ['/MES', '/MNQ', '/ES', '/NQ', '/CL', '/GC'];
const CLOSED_STATUSES = new Set(['done', 'completed', 'failed', 'cancelled']);
const WAITING_STATUSES = new Set(['awaiting_approval', 'blocked']);
const VALID_STATUS_FILTERS = ['all', 'open', 'awaiting_review', 'running', 'completed', 'failed'] as const;
const VALID_STATUS_SET = new Set<string>(VALID_STATUS_FILTERS);
const OVERVIEW_ALLOWED_QUERY_KEYS = new Set<string>(['status', 'q']);
const EXPORT_ALLOWED_QUERY_KEYS = new Set<string>(['status', 'q', 'format']);
const FORMULA_PREFIX_RE = /^[\s\u0000]*[=+\-@\t\r]/;
export const CALLER_OVERRIDE_HEADERS = [
  'x-oshal-user-sub',
  'x-user-sub',
  'x-owner-sub',
  'x-forwarded-user',
  'x-tenant-id',
  'x-act-as',
] as const;

const UI_ASSETS: Record<string, { file: string; contentType: string }> = {
  '/futures-research.css': { file: 'futures-research.css', contentType: 'text/css; charset=utf-8' },
  '/futures-research.js': { file: 'futures-research.js', contentType: 'text/javascript; charset=utf-8' },
};

interface PortTicket {
  ticketId?: unknown;
  id?: unknown;
  ticketType?: unknown;
  kind?: unknown;
  title?: unknown;
  summary?: unknown;
  status?: unknown;
  position?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface FuturesResearchContext {
  appPackageDir?: string;
  ticketService?: {
    listTickets(filter: { ticketType: string; limit: number }): Promise<PortTicket[]>;
  };
}

interface CallerRequest {
  headers?: Record<string, unknown>;
  oidc?: {
    isAuthenticated?: () => boolean;
    user?: { sub?: unknown };
  };
}

export interface QueueRow {
  ticketId: string;
  status: string;
  phase: string | null;
  title: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface QueueFilter {
  status: string;
  q: string;
}

interface QueueProjection {
  counts: {
    total: number;
    open: number;
    awaitingReview: number;
    running: number;
    completed: number;
    failed: number;
  };
  queue: QueueRow[];
}

function resolvePackageRoot(ctx: FuturesResearchContext): string {
  if (ctx.appPackageDir && ctx.appPackageDir.trim()) {
    return fs.realpathSync(ctx.appPackageDir);
  }
  return fs.realpathSync(path.resolve(__dirname, '..'));
}

function readBoundedToolAsset(packageRoot: string, fileName: string): string {
  const toolsRoot = path.join(packageRoot, 'tools');
  const candidate = fs.realpathSync(path.join(toolsRoot, fileName));
  const rel = path.relative(toolsRoot, candidate);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error('tool asset escapes tools directory');
  }
  return fs.readFileSync(candidate, 'utf8');
}

interface HttpResponder {
  setHeader(name: string, value: string): unknown;
  status(code: number): { json(body: unknown): unknown };
}

/**
 * @description Return the first present caller-override header name if the client attempted to spoof identity or tenant scope.
 * @param headers - Request headers map.
 * @returns Matching override header name or null.
 */
export function findCallerOverrideHeader(headers: Record<string, unknown> | undefined): string | null {
  if (!headers || typeof headers !== 'object') return null;
  const lowered = new Map<string, unknown>();
  for (const [key, val] of Object.entries(headers)) {
    lowered.set(key.toLowerCase(), val);
  }
  for (const forbidden of CALLER_OVERRIDE_HEADERS) {
    const val = lowered.get(forbidden);
    if (typeof val === 'string' && val.trim().length > 0) return forbidden;
    if (Array.isArray(val) && val.some(entry => typeof entry === 'string' && entry.trim().length > 0)) {
      return forbidden;
    }
  }
  return null;
}

function requireCallerSub(req: unknown, res: HttpResponder): string | null {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  const callerReq = req as CallerRequest | null;
  const oidc = callerReq?.oidc;
  if (!oidc || typeof oidc.isAuthenticated !== 'function' || oidc.isAuthenticated() !== true) {
    res.status(401).json({ error: 'not_authenticated' });
    return null;
  }
  const sub = oidc.user?.sub;
  if (typeof sub !== 'string' || !sub.trim()) {
    res.status(401).json({ error: 'not_authenticated' });
    return null;
  }
  const overrideHeader = findCallerOverrideHeader(callerReq?.headers);
  if (overrideHeader) {
    res.status(400).json({ error: 'caller_override_header_rejected', header: overrideHeader });
    return null;
  }
  return sub.trim();
}

function isoOrNull(value: unknown): string | null {
  const ms = typeof value === 'number' ? value : typeof value === 'string' ? Date.parse(value) : NaN;
  return Number.isFinite(ms) && ms > 0 ? new Date(ms).toISOString() : null;
}

function singleQueryString(value: unknown): { ok: true; value: string } | { ok: false } {
  if (value === undefined || value === null) return { ok: true, value: '' };
  if (Array.isArray(value) || typeof value !== 'string') return { ok: false };
  return { ok: true, value };
}

/**
 * @description Parse and strictly validate allowlisted status and search query filters.
 * @param query - Express query map.
 * @param allowedKeys - Optional set of permitted query parameter names.
 * @returns Normalized filter or validation error.
 */
export function normalizeQueueFilter(
  query: Record<string, unknown> | undefined,
  allowedKeys: ReadonlySet<string> = OVERVIEW_ALLOWED_QUERY_KEYS,
): { ok: true; filter: QueueFilter } | { ok: false; error: string; param?: string } {
  if (query && typeof query === 'object') {
    for (const [key, val] of Object.entries(query)) {
      if (!allowedKeys.has(key)) {
        return { ok: false, error: 'unsupported_query_param', param: key };
      }
      if (Array.isArray(val)) {
        return { ok: false, error: 'invalid_query_param', param: key };
      }
    }
  }
  const statusParsed = singleQueryString(query?.status);
  if (!statusParsed.ok) return { ok: false, error: 'invalid_status_filter' };
  const status = statusParsed.value.trim().toLowerCase() || 'all';
  if (!VALID_STATUS_SET.has(status)) {
    return { ok: false, error: 'invalid_status_filter' };
  }
  const qParsed = singleQueryString(query?.q);
  if (!qParsed.ok) return { ok: false, error: 'invalid_query_param', param: 'q' };
  const q = qParsed.value.trim().slice(0, 80);
  return { ok: true, filter: { status, q } };
}

function matchesStatusFilter(status: string, filterStatus: string): boolean {
  if (filterStatus === 'all') return true;
  if (filterStatus === 'open') return !CLOSED_STATUSES.has(status);
  if (filterStatus === 'awaiting_review') return WAITING_STATUSES.has(status);
  if (filterStatus === 'running') return status === 'queued' || status === 'running';
  if (filterStatus === 'completed') return status === 'done' || status === 'completed';
  if (filterStatus === 'failed') return status === 'failed';
  return false;
}

/**
 * @description Filter projected futures-research queue rows by status bucket and search text.
 * @param queue - Projected queue rows.
 * @param filter - Normalized status and query string filter.
 * @returns Matching queue rows in original order.
 */
export function filterFuturesQueue(queue: QueueRow[], filter: QueueFilter): QueueRow[] {
  const needle = filter.q.toLowerCase();
  return (Array.isArray(queue) ? queue : []).filter(row => {
    if (!matchesStatusFilter(row.status, filter.status)) return false;
    if (!needle) return true;
    const hay = `${row.ticketId} ${row.status} ${row.phase || ''} ${row.title || ''}`.toLowerCase();
    return hay.includes(needle);
  });
}

function csvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const safe = FORMULA_PREFIX_RE.test(raw) ? `'${raw}` : raw;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

/**
 * @description Render caller-scoped queue rows as RFC-4180 CSV with spreadsheet formula neutralization.
 * @param rows - Filtered queue rows to export.
 * @returns UTF-8 CSV payload with header row.
 */
export function renderFuturesExportCsv(rows: QueueRow[]): string {
  const header = ['ticket_id', 'status', 'phase', 'title', 'created_at', 'updated_at', 'posture', 'execution_authorized'];
  const lines = [header.join(',')];
  for (const row of rows) {
    lines.push([
      row.ticketId,
      row.status,
      row.phase || '',
      row.title || '',
      row.createdAt || '',
      row.updatedAt || '',
      'research-only',
      'false',
    ].map(csvCell).join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}

function trimTitle(ticket: PortTicket): string | null {
  const raw = typeof ticket.title === 'string' && ticket.title.trim()
    ? ticket.title.trim()
    : typeof ticket.summary === 'string' && ticket.summary.trim()
      ? ticket.summary.trim()
      : '';
  return raw ? raw.slice(0, 160) : null;
}

/**
 * @description Project caller-scoped futures-research tickets into bounded counts and queue rows.
 * @param rawTickets - Tickets returned by the kernel ticket port.
 * @param maxRows - Maximum queue rows retained in the projected list.
 * @returns Normalized counts and newest queue items.
 */
export function projectFuturesQueue(rawTickets: PortTicket[], maxRows = MAX_QUEUE_SHOWN): QueueProjection {
  const mine = (Array.isArray(rawTickets) ? rawTickets : []).filter(
    t => t && (t.ticketType === QUEUE_TYPE || t.kind === QUEUE_TYPE),
  );
  const statusOf = (t: PortTicket) => (typeof t.status === 'string' && t.status.trim() ? t.status.trim() : 'queued');
  const counts = {
    total: mine.length,
    open: mine.filter(t => !CLOSED_STATUSES.has(statusOf(t))).length,
    awaitingReview: mine.filter(t => WAITING_STATUSES.has(statusOf(t))).length,
    running: mine.filter(t => ['queued', 'running'].includes(statusOf(t))).length,
    completed: mine.filter(t => ['done', 'completed'].includes(statusOf(t))).length,
    failed: mine.filter(t => statusOf(t) === 'failed').length,
  };
  const queue = mine.slice(0, maxRows).map(t => {
    const pos = t.position && typeof t.position === 'object' ? (t.position as { name?: unknown }).name : null;
    return {
      ticketId: String(t.ticketId || t.id || ''),
      status: statusOf(t),
      phase: typeof pos === 'string' && pos.trim() ? pos.trim() : null,
      title: trimTitle(t),
      createdAt: isoOrNull(t.createdAt),
      updatedAt: isoOrNull(t.updatedAt),
    };
  });
  return { counts, queue };
}

function buildOverviewSummary(counts: QueueProjection['counts']): string {
  if (counts.total === 0) {
    return 'No Futures Research review tickets are queued for your account yet. Walk-forward studies and forward calls remain research-only with zero live order placement.';
  }
  return `${counts.total} Futures Research ticket${counts.total === 1 ? '' : 's'}: ${counts.open} open (${counts.awaitingReview} awaiting review), ${counts.completed} completed, ${counts.failed} failed. Proposals require explicit adoption in Intelligent Trades.`;
}

function buildHomeSummaryBody(projection: QueueProjection) {
  const { counts } = projection;
  const tiles = [
    { id: 'open-reviews', label: 'Open reviews', value: String(counts.open), tone: counts.failed > 0 ? 'warn' : 'neutral' },
    { id: 'awaiting-review', label: 'Awaiting review', value: String(counts.awaitingReview), tone: counts.awaitingReview > 0 ? 'warn' : 'neutral' },
    { id: 'completed-reviews', label: 'Completed reviews', value: String(counts.completed), tone: counts.completed > 0 ? 'good' : 'neutral' },
    { id: 'order-authority', label: 'Order authority', value: 'Research only', tone: 'neutral' },
  ];
  const items: Array<{ text: string; tone: 'neutral' | 'warn' | 'good'; fix: string }> = [];
  if (counts.failed > 0) {
    items.push({ text: `${counts.failed} study review ticket${counts.failed === 1 ? '' : 's'} failed; inspect queue status in Futures Research.`, tone: 'warn', fix: 'futures-research-home' });
  }
  if (counts.awaitingReview > 0) {
    items.push({ text: `${counts.awaitingReview} study review ticket${counts.awaitingReview === 1 ? '' : 's'} awaiting human review.`, tone: 'warn', fix: 'futures-research-home' });
  }
  if (items.length === 0) {
    items.push({
      text: counts.total > 0
        ? `${counts.completed} completed and ${counts.running} active Futures Research review${counts.total === 1 ? '' : 's'}.`
        : 'No study review tickets queued yet. Walk-forward studies and forward calls remain research-only.',
      tone: 'neutral',
      fix: 'futures-research-home',
    });
  }
  return { partial: false, tiles, metrics: tiles, items: items.slice(0, 5) };
}

async function fetchCallerTickets(ctx: FuturesResearchContext): Promise<PortTicket[]> {
  return ctx.ticketService?.listTickets
    ? ctx.ticketService.listTickets({ ticketType: QUEUE_TYPE, limit: MAX_TICKET_FETCH })
    : [];
}

/**
 * @description Build a schema-versioned, credential-free JSON export payload for caller-scoped queue rows.
 * @param projection - Full caller queue projection.
 * @param filter - Normalized status and query filters.
 * @param queue - Filtered queue rows.
 * @param generatedAt - Optional ISO timestamp.
 * @returns Allowlisted JSON export envelope.
 */
export function buildFuturesExportPayload(
  projection: QueueProjection,
  filter: QueueFilter,
  queue: QueueRow[],
  generatedAt = new Date().toISOString(),
) {
  return {
    schema: EXPORT_SCHEMA,
    package: QUEUE_TYPE,
    version: PACKAGE_VERSION,
    posture: 'research-only' as const,
    executionAuthorized: false as const,
    generatedAt,
    filters: filter,
    counts: projection.counts,
    matched: queue.length,
    queue: queue.map(row => ({
      ticketId: row.ticketId,
      status: row.status,
      phase: row.phase,
      title: row.title,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    })),
  };
}

function sendFilterValidationError(
  res: Response,
  parsed: { ok: false; error: string; param?: string },
): void {
  if (parsed.error === 'invalid_status_filter') {
    res.status(400).json({ error: parsed.error, allowed: [...VALID_STATUS_FILTERS] });
    return;
  }
  res.status(400).json({ error: parsed.error, ...(parsed.param ? { param: parsed.param } : {}) });
}

async function handleOverview(
  req: Request,
  res: Response,
  ctx: FuturesResearchContext,
  headOnly: boolean,
): Promise<void> {
  if (!requireCallerSub(req, res)) return;
  const parsed = normalizeQueueFilter(req.query as Record<string, unknown>, OVERVIEW_ALLOWED_QUERY_KEYS);
  if (!parsed.ok) { sendFilterValidationError(res, parsed); return; }
  try {
    const projection = projectFuturesQueue(await fetchCallerTickets(ctx));
    const queue = filterFuturesQueue(projection.queue, parsed.filter);
    const body = JSON.stringify({
      package: QUEUE_TYPE,
      version: PACKAGE_VERSION,
      posture: 'research-only',
      executionAuthorized: false,
      supportedRoots: SUPPORTED_ROOTS,
      ticketPortAvailable: Boolean(ctx.ticketService?.listTickets),
      summary: buildOverviewSummary(projection.counts),
      counts: projection.counts,
      filters: parsed.filter,
      matched: queue.length,
      queue,
    });
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('X-Export-Count', String(queue.length));
    res.setHeader('Content-Length', String(Buffer.byteLength(body, 'utf8')));
    if (headOnly) { res.status(200).end(); return; }
    res.status(200).send(body);
  } catch {
    res.status(503).json({ error: 'overview_unavailable', summary: 'Futures Research queue could not be read right now.' });
  }
}

async function handleExport(req: Request, res: Response, ctx: FuturesResearchContext, headOnly: boolean): Promise<void> {
  if (!requireCallerSub(req, res)) return;
  const query = req.query as Record<string, unknown>;
  const parsed = normalizeQueueFilter(query, EXPORT_ALLOWED_QUERY_KEYS);
  if (!parsed.ok) { sendFilterValidationError(res, parsed); return; }
  const formatParsed = singleQueryString(query?.format);
  const format = formatParsed.ok ? (formatParsed.value.trim().toLowerCase() || 'csv') : '';
  if (format !== 'csv' && format !== 'json') {
    res.status(400).json({ error: 'invalid_export_format', allowed: ['csv', 'json'] });
    return;
  }
  try {
    const projection = projectFuturesQueue(await fetchCallerTickets(ctx), MAX_TICKET_FETCH);
    const queue = filterFuturesQueue(projection.queue, parsed.filter);
    const body = format === 'csv'
      ? renderFuturesExportCsv(queue)
      : JSON.stringify(buildFuturesExportPayload(projection, parsed.filter, queue), null, 2);
    const filename = format === 'csv' ? 'futures-research-queue.csv' : 'futures-research-queue.json';
    res.setHeader('Content-Type', format === 'csv' ? 'text/csv; charset=utf-8' : 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('X-Export-Count', String(queue.length));
    res.setHeader('Content-Length', String(Buffer.byteLength(body, 'utf8')));
    if (headOnly) { res.status(200).end(); return; }
    res.status(200).send(body);
  } catch {
    res.status(503).json({ error: 'export_unavailable' });
  }
}

function registerOverviewRoutes(router: Router, ctx: FuturesResearchContext): void {
  router.head('/overview', (req, res) => { void handleOverview(req, res, ctx, true); });
  router.get('/overview', (req, res) => { void handleOverview(req, res, ctx, false); });
  router.head('/export', (req, res) => { void handleExport(req, res, ctx, true); });
  router.get('/export', (req, res) => { void handleExport(req, res, ctx, false); });

  router.get('/home-summary', async (req, res) => {
    if (!requireCallerSub(req, res)) return;
    try {
      res.json(buildHomeSummaryBody(projectFuturesQueue(await fetchCallerTickets(ctx))));
    } catch {
      const unavailable = [{ id: 'open-reviews', label: 'Open reviews', value: 'Unavailable', tone: 'warn' }];
      res.status(503).json({ partial: true, tiles: unavailable, metrics: unavailable, items: [] });
    }
  });
}

/**
 * @description Create caller-authenticated routes for Futures Research's surface, concierge overview, export, and Today Home summary.
 * @param ctx - Package runtime context providing appPackageDir and optional kernel ticketService.
 * @returns Express router mounted at /api/futures-research.
 */
export function createFuturesResearchRoutes(ctx: FuturesResearchContext = {}): Router {
  const router = Router();
  const packageRoot = resolvePackageRoot(ctx);

  router.get('/', (req, res) => {
    if (!requireCallerSub(req, res)) return;
    res.type('text/html; charset=utf-8').send(readBoundedToolAsset(packageRoot, 'futures-research.html'));
  });
  router.get('/app', (req, res) => {
    if (!requireCallerSub(req, res)) return;
    res.type('text/html; charset=utf-8').send(readBoundedToolAsset(packageRoot, 'futures-research.html'));
  });

  for (const [routePath, asset] of Object.entries(UI_ASSETS)) {
    router.get(routePath, (req, res) => {
      if (!requireCallerSub(req, res)) return;
      res.type(asset.contentType).send(readBoundedToolAsset(packageRoot, asset.file));
    });
  }

  registerOverviewRoutes(router, ctx);
  return router;
}
