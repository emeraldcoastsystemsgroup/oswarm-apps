/**
 * -----------------------------------------------------------------------------
 * @module recap-history
 */

export const HISTORY_MAX_DAYS = 90;

export type RecapStatusFilter = 'all' | 'recorded' | 'missed';
export type HistoryReadFormat = 'history' | 'summary' | 'csv' | 'json' | 'md';

export interface HistoryFilters {
  days: number;
  from: string | null;
  to: string | null;
  status: RecapStatusFilter;
  q: string;
}

export interface RecapSessionRow {
  sessionDay: string;
  status: 'recorded' | 'missed';
  recapAt: string | null;
  summary: string;
}

export interface RecapCoverageSummary {
  totalSessions: number;
  recordedCount: number;
  missedCount: number;
  coveragePct: number | null;
  currentRecordedStreak: number;
  longestRecordedStreak: number;
  latestRecapAt: string | null;
}

interface RouterLike {
  get(path: string, handler: (req: any, res: any) => void): unknown;
  head?(path: string, handler: (req: any, res: any) => void): unknown;
}

interface PoolContextLike {
  pool: { query(arg: any): Promise<{ rows?: any[] }> };
}

const ISO_DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DAYS = HISTORY_MAX_DAYS;
const MAX_SPAN_DAYS = 180;
const MAX_QUERY_LEN = 120;
const ALLOWED_KEYS = new Set(['days', 'from', 'to', 'status', 'q']);
const FORMULA_LEAD = /^(?:[\s\u00a0\u200b\ufeff]*[=+\-@]|[\t\r])/;
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;
const ET_NOW = "($2::timestamptz AT TIME ZONE 'America/New_York')::date";
const REPORT_FILTER = "j.kind='report' AND j.source='daily-report'";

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

export function hasCallerOverrideHeader(headers: unknown): boolean {
  if (!headers || typeof headers !== 'object') return false;
  const map = headers as Record<string, unknown>;
  for (const key of Object.keys(map)) {
    if (OVERRIDE_HEADER_SET.has(key.toLowerCase()) && map[key] != null) return true;
  }
  return false;
}

function badQuery(code: string): Error & { status: number } {
  return Object.assign(new Error(code), { status: 400 });
}

function scalarParam(query: Record<string, unknown>, key: string): string | undefined {
  const val = query[key];
  if (val === undefined || val === null) return undefined;
  if (typeof val !== 'string') throw badQuery(`invalid_${key}`);
  return val;
}

function clipText(value: unknown, cap = 400): string {
  return String(value ?? '').replace(CONTROL, '').replace(/\s+/g, ' ').trim().slice(0, cap);
}

function isoInstant(value: unknown): string | null {
  if (value == null || value === '') return null;
  const d = new Date(String(value));
  return Number.isFinite(d.getTime()) ? d.toISOString() : null;
}

function parseIsoDay(raw: string | undefined, field: string): string | null {
  if (raw == null || raw.trim() === '') return null;
  const text = raw.trim();
  if (!ISO_DAY_RE.test(text)) throw badQuery(`invalid_${field}`);
  const parsed = new Date(`${text}T00:00:00Z`);
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== text) {
    throw badQuery(`invalid_${field}`);
  }
  return text;
}

function daysBetween(fromDay: string, toDay: string): number {
  const a = Date.parse(`${fromDay}T00:00:00Z`);
  const b = Date.parse(`${toDay}T00:00:00Z`);
  return Math.round((b - a) / 86_400_000);
}

export function parseHistoryFilters(query: Record<string, unknown>): HistoryFilters {
  if (query !== undefined && query !== null && (typeof query !== 'object' || Array.isArray(query))) {
    throw badQuery('invalid_query');
  }
  const raw = query && typeof query === 'object' ? query : {};
  for (const key of Object.keys(raw)) {
    if (!ALLOWED_KEYS.has(key)) throw badQuery(`unsupported_param_${key}`);
  }
  const rawDays = scalarParam(raw, 'days');
  let days = 30;
  if (rawDays !== undefined && rawDays.trim() !== '') {
    const n = Number(rawDays.trim());
    if (!Number.isInteger(n) || n < 1 || n > MAX_DAYS) throw badQuery('invalid_days');
    days = n;
  }
  const from = parseIsoDay(scalarParam(raw, 'from'), 'from');
  const to = parseIsoDay(scalarParam(raw, 'to'), 'to');
  if (from && to) {
    const span = daysBetween(from, to);
    if (span < 0 || span > MAX_SPAN_DAYS) throw badQuery('invalid_date_range');
  }
  const rawStatus = (scalarParam(raw, 'status') ?? 'all').trim().toLowerCase();
  if (rawStatus !== 'all' && rawStatus !== 'recorded' && rawStatus !== 'missed') {
    throw badQuery('invalid_status');
  }
  const q = clipText(scalarParam(raw, 'q') ?? '', MAX_QUERY_LEN);
  return { days, from, to, status: rawStatus, q };
}

export function summarizeRecapHistory(sessions: RecapSessionRow[]): RecapCoverageSummary {
  const totalSessions = sessions.length;
  let recordedCount = 0;
  let missedCount = 0;
  let currentRecordedStreak = 0;
  let streakOpen = true;
  let longestRecordedStreak = 0;
  let activeRun = 0;
  let latestRecapAt: string | null = null;
  for (const row of sessions) {
    if (row.status === 'recorded') {
      recordedCount += 1;
      activeRun += 1;
      if (activeRun > longestRecordedStreak) longestRecordedStreak = activeRun;
      if (streakOpen) currentRecordedStreak += 1;
      if (row.recapAt && (!latestRecapAt || row.recapAt > latestRecapAt)) latestRecapAt = row.recapAt;
    } else {
      missedCount += 1;
      streakOpen = false;
      activeRun = 0;
    }
  }
  const coveragePct = totalSessions === 0 ? null : Math.round((recordedCount / totalSessions) * 1000) / 10;
  return { totalSessions, recordedCount, missedCount, coveragePct, currentRecordedStreak, longestRecordedStreak, latestRecapAt };
}

export function applyHistoryFilters(
  sessions: RecapSessionRow[],
  filters: Pick<HistoryFilters, 'status' | 'q'>,
): RecapSessionRow[] {
  const needle = filters.q.toLowerCase();
  return sessions.filter((row) => {
    if (filters.status !== 'all' && row.status !== filters.status) return false;
    if (!needle) return true;
    return row.sessionDay.toLowerCase().includes(needle)
      || row.status.includes(needle)
      || row.summary.toLowerCase().includes(needle);
  });
}

export function csvCell(value: unknown): string {
  const raw = String(value ?? '').replace(CONTROL, '').replace(/\r\n|\r|\n/g, ' ');
  const safe = FORMULA_LEAD.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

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

export function historyToCsv(sessions: RecapSessionRow[]): string {
  const header = ['session_day', 'status', 'recap_at', 'summary'].join(',');
  const lines = sessions.map((row) => [
    csvCell(row.sessionDay),
    csvCell(row.status),
    csvCell(row.recapAt ?? ''),
    csvCell(row.summary),
  ].join(','));
  return [header, ...lines].join('\r\n') + '\r\n';
}

export function historyToMarkdown(
  summary: RecapCoverageSummary,
  sessions: RecapSessionRow[],
  filters: HistoryFilters,
): string {
  const cov = summary.coveragePct === null ? '—' : `${summary.coveragePct}%`;
  const lines = [
    '# Daily Trade Recap History',
    '',
    `- Filter: days=${filters.days}, status=${mdCell(filters.status)}, q=${mdCell(filters.q || '(none)')}`,
    `- Coverage: ${cov} (${summary.recordedCount}/${summary.totalSessions} recorded, ${summary.missedCount} missed, streak ${summary.currentRecordedStreak}d / best ${summary.longestRecordedStreak}d)`,
    '',
    '| Session Day | Status | Recorded At | Summary |',
    '|---|---|---|---|',
  ];
  if (!sessions.length) {
    lines.push('| (none) | - | - | - |');
  } else {
    for (const row of sessions) {
      lines.push(`| ${mdCell(row.sessionDay)} | ${mdCell(row.status)} | ${mdCell(row.recapAt ?? '—')} | ${mdCell(row.summary)} |`);
    }
  }
  return `${lines.join('\n')}\n`;
}

function ownerSubject(req: any): string | null {
  const oidc = (req as any).oidc;
  const sub = oidc?.user?.sub || oidc?.user?.oid;
  if (!sub || oidc?.isAuthenticated?.() !== true) return null;
  return String(sub);
}

function buildHistoryQuery(filters: HistoryFilters, sub: string, now: Date): { text: string; values: unknown[] } {
  const values: unknown[] = [sub, now];
  const clauses = [`et_day < ${ET_NOW}`];
  if (filters.from) { values.push(filters.from); clauses.push(`et_day >= $${values.length}::date`); }
  if (filters.to) { values.push(filters.to); clauses.push(`et_day <= $${values.length}::date`); }
  if (!filters.from && !filters.to) { values.push(filters.days); clauses.push(`et_day > (${ET_NOW} - $${values.length}::int)`); }
  const whereWindow = clauses.join(' AND ');
  const text =
    `SELECT to_char(e.et_day,'YYYY-MM-DD') AS session_day,`
    + ` (SELECT max(j.created_at) FROM oshal_trading_strategy_journal j WHERE j.user_sub = $1 AND ${REPORT_FILTER} AND j.et_day = e.et_day) AS recap_at,`
    + ` (SELECT left(j.summary,400) FROM oshal_trading_strategy_journal j WHERE j.user_sub = $1 AND ${REPORT_FILTER} AND j.et_day = e.et_day AND j.created_at IS NOT NULL ORDER BY j.created_at DESC, j.summary DESC LIMIT 1) AS recap_summary`
    + ` FROM (SELECT DISTINCT et_day FROM oshal_trading_daily_equity WHERE user_sub = $1 AND ${whereWindow}) e`
    + ` ORDER BY e.et_day DESC LIMIT ${MAX_SPAN_DAYS}`;
  return { text, values };
}

async function loadRecapHistory(
  ctx: PoolContextLike,
  sub: string,
  filters: HistoryFilters,
  now: Date,
): Promise<RecapSessionRow[]> {
  const { text, values } = buildHistoryQuery(filters, sub, now);
  const res = await ctx.pool.query({ text, values, query_timeout: 2000 } as any);
  return (res.rows || []).map((row: any): RecapSessionRow => {
    const recapAt = isoInstant(row.recap_at);
    return {
      sessionDay: clipText(row.session_day, 10),
      status: recapAt ? 'recorded' : 'missed',
      recapAt,
      summary: recapAt ? clipText(row.recap_summary, 400) : '',
    };
  });
}

function sendSerialized(
  res: any,
  opts: { contentType: string; body: string; headOnly: boolean; filename?: string; jsonObject?: unknown },
): void {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Type', opts.contentType);
  if (opts.filename) res.setHeader('Content-Disposition', `attachment; filename="${opts.filename}"`);
  res.setHeader('Content-Length', String(Buffer.byteLength(opts.body, 'utf8')));
  if (opts.headOnly) {
    if (typeof res.end === 'function') { res.status(200).end(); return; }
    res.status(200).send('');
    return;
  }
  if (opts.jsonObject !== undefined && !opts.filename) { res.status(200).json(opts.jsonObject); return; }
  res.status(200).send(opts.body);
}

function formatReadOutcome(
  format: HistoryReadFormat,
  filters: HistoryFilters,
  allSessions: RecapSessionRow[],
  filtered: RecapSessionRow[],
  asOf: string,
): { contentType: string; body: string; filename?: string; jsonObject?: unknown } {
  const summary = summarizeRecapHistory(allSessions);
  const filteredSummary = summarizeRecapHistory(filtered);
  if (format === 'csv') {
    return { contentType: 'text/csv; charset=utf-8', filename: 'daily-trade-recap-history.csv', body: historyToCsv(filtered) };
  }
  if (format === 'md') {
    return { contentType: 'text/markdown; charset=utf-8', filename: 'daily-trade-recap-history.md', body: historyToMarkdown(summary, filtered, filters) };
  }
  if (format === 'json') {
    const payload = { schema: 'daily-trade-recap.history.v1', filters, summary, filteredSummary, sessions: filtered, asOf };
    return { contentType: 'application/json; charset=utf-8', filename: 'daily-trade-recap-history.json', body: `${JSON.stringify(payload, null, 2)}\n` };
  }
  if (format === 'summary') {
    const payload = { schema: 'daily-trade-recap.summary.v1', filters, summary, filteredSummary, matchedSessions: filtered.length, asOf };
    return { contentType: 'application/json; charset=utf-8', body: JSON.stringify(payload), jsonObject: payload };
  }
  const payload = { filters, summary, filteredSummary, sessions: filtered, asOf };
  return { contentType: 'application/json; charset=utf-8', body: JSON.stringify(payload), jsonObject: payload };
}

async function handleHistoryRead(
  ctx: PoolContextLike,
  req: any,
  res: any,
  format: HistoryReadFormat,
  forceHead: boolean,
): Promise<void> {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (hasCallerOverrideHeader(req.headers)) {
    res.status(403).json({ error: 'caller_override_refused' });
    return;
  }
  const sub = ownerSubject(req);
  if (!sub) { res.status(401).json({ error: 'not_authenticated' }); return; }
  let filters: HistoryFilters;
  try {
    filters = parseHistoryFilters((req.query || {}) as Record<string, unknown>);
  } catch (err: any) {
    res.status(err?.status || 400).json({ error: String(err?.message || 'invalid_query') });
    return;
  }
  const now = new Date();
  let allSessions: RecapSessionRow[];
  try {
    allSessions = await loadRecapHistory(ctx, sub, filters, now);
  } catch {
    res.status(503).json({ error: 'history_unavailable' });
    return;
  }
  const filtered = applyHistoryFilters(allSessions, filters);
  const outcome = formatReadOutcome(format, filters, allSessions, filtered, now.toISOString());
  sendSerialized(res, { ...outcome, headOnly: forceHead || req.method === 'HEAD' });
}

export function registerRecapHistoryRoutes(router: RouterLike, ctx: PoolContextLike): void {
  const routes: Array<[string, HistoryReadFormat]> = [
    ['/history', 'history'],
    ['/summary', 'summary'],
    ['/export.csv', 'csv'],
    ['/export.json', 'json'],
    ['/export.md', 'md'],
  ];
  for (const [routePath, format] of routes) {
    router.get(routePath, (req, res) => { void handleHistoryRead(ctx, req, res, format, false); });
    if (typeof router.head === 'function') {
      router.head(routePath, (req, res) => { void handleHistoryRead(ctx, req, res, format, true); });
    }
  }
}
