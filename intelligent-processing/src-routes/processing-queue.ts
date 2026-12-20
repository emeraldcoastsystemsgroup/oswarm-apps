
import { Router, type Request, type Response } from 'express';

/** The ticket type this package registers; the kernel's port lists no other. */
const QUEUE = 'intelligent-processing';
/** The most tickets the kernel's ticket port returns in one listing. */
const LIMIT = 200;
/** How many of the newest tickets the answer lists one by one. */
const SHOWN = 25;
/** Statuses the kernel is finished with; every other ticket is open. */
const CLOSED = new Set(['done', 'failed', 'cancelled']);
/** Statuses that wait on someone outside the workflow: the queue screen's "Waiting on a person". */
const WAITING = new Set(['awaiting_approval', 'blocked']);
export const VALID_QUEUE_FILTERS = ['open', 'attention', 'closed', 'all'] as const;
export const VALID_QUEUE_STATUSES = ['draft', 'queued', 'running', 'awaiting_approval', 'blocked', 'done', 'failed', 'cancelled'] as const;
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
const ALLOWED_QUERY_KEYS = new Set(['filter', 'status', 'phase', 'q']);
const PHASE_RE = /^[a-z0-9_-]{1,40}$/;
const CONTROL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const FORMULA_LEAD_RE = /^[\u0000-\u0020\u00A0\u1680\u2000-\u200D\u2028\u2029\u202F\u205F\u3000\uFEFF]*[=+\-@\t\r\n]/;
const SECRET_RE = /\b(bearer\s+[a-z0-9._~+/=-]{8,}|(?:api[_-]?key|token|secret|password)\s*[:=]\s*[^\s,;]+)/gi;
const CSV_COLUMNS = ['ticket_id', 'status', 'phase', 'state', 'filed_at', 'last_moved_at'] as const;

export type QueueFilterMode = (typeof VALID_QUEUE_FILTERS)[number];

export interface QueueExportFilters {
  filter: QueueFilterMode;
  status: string | null;
  phase: string | null;
  q: string;
}

export interface ProjectedQueueTicket {
  ticketId: string;
  status: string;
  phase: string | null;
  state: string;
  filedAt: string | null;
  filed: string | null;
  lastMovedAt: string | null;
  lastMoved: string | null;
}

/** One ticket as the kernel's ticket port projects it. */
interface PortTicket {
  ticketId?: unknown;
  id?: unknown;
  ticketType?: unknown;
  status?: unknown;
  position?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
}

interface QueueContext {
  ticketService?: {
    listTickets(filter: { ticketType: string; limit: number }): Promise<PortTicket[]>;
  };
}

interface Caller {
  oidc?: { user?: { sub?: unknown } };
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

/** @description Strip C0 control characters and redact accidental credential fragments. */
export function scrubSecretText(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  return raw.replace(CONTROL_RE, '').replace(SECRET_RE, '[REDACTED]');
}

/** Milliseconds since the epoch, or null when the port gave no usable time. */
function millis(value: unknown): number | null {
  const parsed = typeof value === 'number' ? value : typeof value === 'string' ? Date.parse(value) : NaN;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

/** How long ago a time was, in words, or null when it is not recorded. */
function ago(at: number | null, now: number): string | null {
  if (at === null) return null;
  const minutes = Math.max(0, Math.round((now - at) / 60000));
  if (minutes < 1) return 'just now';
  if (minutes < 90) return `${minutes} minute${minutes === 1 ? '' : 's'} ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 36) return `${hours} hours ago`;
  return `${Math.round(hours / 24)} days ago`;
}

/** The workflow phase a ticket has reached, or null before its first dispatch and after its last. */
function phaseOf(position: unknown): string | null {
  const name = position && typeof position === 'object' ? (position as { name?: unknown }).name : null;
  return typeof name === 'string' && name.trim() ? scrubSecretText(name.trim()) : null;
}

/** What a ticket's status and phase mean, in words a person reads. */
function stateOf(status: string, phase: string | null): string {
  const at = phase ? ` the ${phase} phase` : '';
  switch (status) {
    case 'draft': return 'a draft, not yet submitted';
    case 'queued': return phase ? `queued for${at}` : 'queued, waiting for its first phase';
    case 'running': return phase ? `in${at}` : 'running';
    case 'awaiting_approval': return phase ? `waiting on a person to approve${at}` : 'waiting on a person to approve its next phase';
    case 'blocked': return `blocked${phase ? ` at${at}` : ''}: something it needs is not loaded or not reachable`;
    case 'done': return 'done';
    case 'failed': return phase ? `failed in${at}` : 'failed';
    case 'cancelled': return 'cancelled';
    default: return 'in a state this queue does not recognise';
  }
}

/** A count with its noun, singular or plural. */
function counted(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

function projectTicketRow(ticket: PortTicket, now: number) {
  const status = typeof ticket.status === 'string' ? ticket.status : 'unknown';
  const phase = phaseOf(ticket.position);
  const filed = millis(ticket.createdAt);
  const moved = millis(ticket.updatedAt);
  return {
    ticketId: scrubSecretText(ticket.ticketId || ticket.id || ''),
    status,
    phase,
    state: stateOf(status, phase),
    filedAt: filed === null ? null : new Date(filed).toISOString(),
    filed: ago(filed, now),
    lastMovedAt: moved === null ? null : new Date(moved).toISOString(),
    lastMoved: ago(moved, now),
    sortKey: moved ?? filed ?? 0,
    filedKey: filed ?? 0,
  };
}

/**
 * @description The concierge's answer about the caller's tickets on this queue: counts, the newest tickets and one
 *   summary sentence. Pure, so the route and its tests share it.
 */
export function queueSummary(tickets: PortTicket[], now: number) {
  const mine = (Array.isArray(tickets) ? tickets : []).filter((ticket) => ticket && ticket.ticketType === QUEUE);
  const byStatus: Record<string, number> = {};
  const rows = mine.map((ticket) => projectTicketRow(ticket, now)).sort((a, b) => b.sortKey - a.sortKey);
  for (const row of rows) byStatus[row.status] = (byStatus[row.status] || 0) + 1;
  const counts = {
    total: rows.length,
    open: rows.filter((row) => !CLOSED.has(row.status)).length,
    waitingOnPerson: rows.filter((row) => WAITING.has(row.status)).length,
    failed: byStatus.failed || 0,
    done: byStatus.done || 0,
    cancelled: byStatus.cancelled || 0,
  };
  const truncated = rows.length >= LIMIT;
  let summary = 'No tickets on this queue yet. An alert filed on the Intelligent Processing screen opens one.';
  if (rows.length) {
    const newest = rows.reduce((best, row) => (row.filedKey > best.filedKey ? row : best), rows[0]);
    summary = `${counted(counts.total, 'ticket')} on this queue: ${counts.open} open (${counts.waitingOnPerson} waiting on a person), `
      + `${counts.failed} failed, ${counts.done} done${counts.cancelled ? `, ${counts.cancelled} cancelled` : ''}. `
      + `The most recently filed was filed ${newest.filed ?? 'at a time not recorded'} and is ${newest.state}.`
      + (truncated ? ` These counts cover the newest ${LIMIT} tickets.` : '');
  }
  return {
    asOf: new Date(now).toISOString(),
    queue: QUEUE,
    summary,
    counts,
    byStatus,
    tickets: rows.slice(0, SHOWN).map(({ sortKey: _sort, filedKey: _filed, ...row }) => row),
    truncated,
    titles: 'not carried: the kernel ticket port gives each ticket\'s status, phase and times only; the Intelligent Processing screen shows each alert\'s title',
    open: 'Intelligent Processing',
    source: 'your own tickets on this queue, read from the kernel; nothing was run, filed or approved',
    executionAuthorized: false,
  };
}

function scalarQuery(raw: unknown, field: string): { ok: true; value: string } | { ok: false; error: string } {
  if (raw === undefined || raw === null) return { ok: true, value: '' };
  if (typeof raw !== 'string') return { ok: false, error: `${field} must be a single string` };
  return { ok: true, value: raw.trim() };
}

/** @description Parse and validate queue export filter query parameters strictly. */
export function parseQueueExportFilters(query: Record<string, unknown>): {
  ok: true;
  filters: QueueExportFilters;
} | { ok: false; error: string } {
  const src = query && typeof query === 'object' && !Array.isArray(query) ? query : {};
  for (const key of Object.keys(src)) {
    if (!ALLOWED_QUERY_KEYS.has(key)) return { ok: false, error: `unsupported parameter: ${key}` };
  }
  const f = scalarQuery(src.filter, 'filter');
  const s = scalarQuery(src.status, 'status');
  const p = scalarQuery(src.phase, 'phase');
  const q = scalarQuery(src.q, 'q');
  for (const res of [f, s, p, q]) if (!res.ok) return res;
  const rawFilter = f.value.toLowerCase() || 'all';
  const rawStatus = s.value.toLowerCase();
  const rawPhase = p.value.toLowerCase();
  if (q.value.length > 120) return { ok: false, error: 'q must be 120 characters or fewer' };
  if (!(VALID_QUEUE_FILTERS as readonly string[]).includes(rawFilter)) {
    return { ok: false, error: `filter must be one of: ${VALID_QUEUE_FILTERS.join(', ')}` };
  }
  let status: string | null = null;
  if (rawStatus && rawStatus !== 'all') {
    if (!(VALID_QUEUE_STATUSES as readonly string[]).includes(rawStatus)) {
      return { ok: false, error: `status must be one of: ${VALID_QUEUE_STATUSES.join(', ')}` };
    }
    status = rawStatus;
  }
  let phase: string | null = null;
  if (rawPhase && rawPhase !== 'all') {
    if (!PHASE_RE.test(rawPhase)) return { ok: false, error: 'phase must be a valid phase slug' };
    phase = rawPhase;
  }
  return { ok: true, filters: { filter: rawFilter as QueueFilterMode, status, phase, q: q.value } };
}

function projectAllQueueRows(tickets: PortTicket[], now: number): ProjectedQueueTicket[] {
  const mine = (Array.isArray(tickets) ? tickets : []).filter((ticket) => ticket && ticket.ticketType === QUEUE);
  return mine
    .map((ticket) => projectTicketRow(ticket, now))
    .sort((a, b) => b.sortKey - a.sortKey)
    .map(({ sortKey: _s, filedKey: _f, ...row }) => row);
}

/** @description Filter projected queue tickets by bucket, status, phase, and search query. */
export function filterQueueRows(
  rows: readonly ProjectedQueueTicket[],
  filters: QueueExportFilters,
): ProjectedQueueTicket[] {
  const needle = filters.q.toLowerCase();
  return rows.filter((row) => {
    if (filters.filter === 'open' && CLOSED.has(row.status)) return false;
    if (filters.filter === 'attention' && !WAITING.has(row.status) && row.status !== 'failed') return false;
    if (filters.filter === 'closed' && !CLOSED.has(row.status)) return false;
    if (filters.status && row.status !== filters.status) return false;
    if (filters.phase && (row.phase || '').toLowerCase() !== filters.phase) return false;
    if (!needle) return true;
    const hay = `${row.ticketId} ${row.status} ${row.phase || ''} ${row.state}`.toLowerCase();
    return hay.includes(needle);
  });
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

/** @description Serialize filtered queue tickets into formula-safe CRLF RFC-4180 CSV. */
export function queueRowsToCsv(rows: readonly ProjectedQueueTicket[]): string {
  const lines: string[] = [CSV_COLUMNS.join(',')];
  for (const row of rows) {
    lines.push([row.ticketId, row.status, row.phase ?? '', row.state, row.filedAt ?? '', row.lastMovedAt ?? ''].map(csvCell).join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}

/** @description Serialize filtered queue summary and tickets into Markdown. */
export function queueRowsToMarkdown(payload: ReturnType<typeof filteredQueuePayload>): string {
  const f = payload.filters;
  const c = payload.counts;
  const lines = [
    '# Intelligent Processing Queue Export',
    '',
    `- Filter: filter=${mdCell(f.filter)}, status=${mdCell(f.status || 'all')}, phase=${mdCell(f.phase || 'all')}, q=${mdCell(f.q || '(none)')}`,
    `- Counts: ${c.total} total (${c.open} open, ${c.waitingOnPerson} waiting, ${c.failed} failed, ${c.done} done, ${c.cancelled} cancelled), matched ${payload.filteredCount}`,
    '',
    '| Ticket ID | Status | Phase | State | Filed At | Last Moved At |',
    '|---|---|---|---|---|---|',
  ];
  if (!payload.tickets.length) {
    lines.push('| (none) | - | - | - | - | - |');
  } else {
    for (const row of payload.tickets) {
      lines.push(`| ${mdCell(row.ticketId)} | ${mdCell(row.status)} | ${mdCell(row.phase ?? '—')} | ${mdCell(row.state)} | ${mdCell(row.filedAt ?? '—')} | ${mdCell(row.lastMovedAt ?? '—')} |`);
    }
  }
  return `${lines.join('\n')}\n`;
}

/** @description Build filtered queue summary payload (shared by /summary, /export.json, and /export.md). */
export function filteredQueuePayload(tickets: PortTicket[], filters: QueueExportFilters, now: number) {
  const base = queueSummary(tickets, now);
  const allRows = projectAllQueueRows(tickets, now);
  const filtered = filterQueueRows(allRows, filters);
  const byPhase: Record<string, number> = {};
  for (const row of allRows) {
    const key = row.phase || 'none';
    byPhase[key] = (byPhase[key] || 0) + 1;
  }
  return {
    asOf: base.asOf,
    queue: base.queue,
    summary: base.summary,
    counts: base.counts,
    byStatus: base.byStatus,
    byPhase,
    filteredCount: filtered.length,
    filters,
    tickets: filtered,
    truncated: base.truncated,
    executionAuthorized: false,
  };
}

function sendSerialized(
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

async function readCallerTickets(ctx: QueueContext, req: Request, res: Response): Promise<PortTicket[] | null> {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (hasCallerOverrideHeader(req.headers as Record<string, unknown>)) {
    res.status(403).json({ error: 'caller_override_refused' });
    return null;
  }
  const sub = (req as unknown as Caller).oidc?.user?.sub;
  if (typeof sub !== 'string' || !sub.trim()) {
    res.status(401).json({ error: 'not_authenticated' });
    return null;
  }
  if (!ctx.ticketService || typeof ctx.ticketService.listTickets !== 'function') {
    res.status(503).json({ error: 'queue_unavailable', summary: 'The queue cannot be read here: the kernel ticket port is not available.' });
    return null;
  }
  try {
    return await ctx.ticketService.listTickets({ ticketType: QUEUE, limit: LIMIT });
  } catch (error) {
    const detail = scrubSecretText(error instanceof Error ? error.message : String(error));
    res.status(502).json({ error: 'queue_unavailable', summary: 'The queue could not be read just now.', detail: detail.slice(0, 200) });
    return null;
  }
}

async function handleRootRead(ctx: QueueContext, req: Request, res: Response, headOnly: boolean): Promise<void> {
  const tickets = await readCallerTickets(ctx, req, res);
  if (!tickets) return;
  const body = JSON.stringify(queueSummary(tickets, Date.now()));
  sendSerialized(res, { contentType: 'application/json; charset=utf-8', body, headOnly });
}

async function handleFilteredExport(
  ctx: QueueContext,
  req: Request,
  res: Response,
  format: 'summary' | 'csv' | 'json' | 'md',
  headOnly: boolean,
): Promise<void> {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (hasCallerOverrideHeader(req.headers as Record<string, unknown>)) {
    res.status(403).json({ error: 'caller_override_refused' });
    return;
  }
  const parsed = parseQueueExportFilters((req.query || {}) as Record<string, unknown>);
  if (!parsed.ok) { res.status(400).json({ error: parsed.error }); return; }
  const tickets = await readCallerTickets(ctx, req, res);
  if (!tickets) return;
  const payload = filteredQueuePayload(tickets, parsed.filters, Date.now());
  if (format === 'summary') {
    sendSerialized(res, { contentType: 'application/json; charset=utf-8', body: JSON.stringify(payload), headOnly });
    return;
  }
  if (format === 'csv') {
    sendSerialized(res, { contentType: 'text/csv; charset=utf-8', filename: 'intelligent-processing-queue.csv', body: queueRowsToCsv(payload.tickets), headOnly });
    return;
  }
  if (format === 'md') {
    sendSerialized(res, { contentType: 'text/markdown; charset=utf-8', filename: 'intelligent-processing-queue.md', body: queueRowsToMarkdown(payload), headOnly });
    return;
  }
  sendSerialized(res, { contentType: 'application/json; charset=utf-8', filename: 'intelligent-processing-queue.json', body: `${JSON.stringify(payload, null, 2)}\n`, headOnly });
}

/**
 * @description The queue read the concierge's processing-queue tool calls. It reads the caller's own tickets of this
 *   package's ticket type through the kernel's ticket port and nothing else.
 */
export function createProcessingQueueRoutes(ctx: QueueContext): Router {
  const router = Router();
  router.get('/', (req, res) => { void handleRootRead(ctx, req, res, false); });
  router.head('/', (req, res) => { void handleRootRead(ctx, req, res, true); });
  for (const [routePath, fmt] of [
    ['/summary', 'summary'],
    ['/export.csv', 'csv'],
    ['/export.json', 'json'],
    ['/export.md', 'md'],
  ] as const) {
    router.get(routePath, (req, res) => { void handleFilteredExport(ctx, req, res, fmt, false); });
    router.head(routePath, (req, res) => { void handleFilteredExport(ctx, req, res, fmt, true); });
  }
  return router;
}
