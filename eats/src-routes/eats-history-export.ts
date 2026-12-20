/**
 * -----------------------------------------------------------------------------
 * @module eats-history-export
 */

export const EATS_EXPORT_FILENAME = 'eats-opened-history.csv';
export const EATS_EXPORT_JSON_FILENAME = 'eats-opened-history.json';
export const EATS_EXPORT_MD_FILENAME = 'eats-opened-history.md';

export interface EatsHistoryFilters {
  days: number | null;
  q: string;
  repeatOnly: boolean;
}

export interface EatsOrderRow {
  store_id?: string | null;
  store_name?: string | null;
  total?: string | number | null;
  handoff_url?: string | null;
  created_at?: string | Date | null;
}

export interface EatsStoreCount {
  storeName: string;
  count: number;
  lastOpenedAt: string | null;
}

export interface EatsHistorySummary {
  totalOpened: number;
  uniqueRestaurants: number;
  repeatRestaurants: number;
  topRestaurant: { storeName: string; count: number } | null;
  mostRecentAt: string | null;
  topStores: EatsStoreCount[];
}

interface RouterLike {
  get(path: string, handler: any): unknown;
}

interface PoolLike {
  query(sql: string, params?: unknown[]): Promise<{ rows: EatsOrderRow[] }>;
}

type DinerWrap = (fn: (req: any, res: any, sub: string) => Promise<void>) => any;

const MAX_DAYS = 365;
const MAX_QUERY_LEN = 120;
const ALLOWED_EATS_KEYS = new Set(['days', 'q', 'repeatOnly']);
const OVERRIDE_HEADERS = [
  'x-oshal-owner', 'x-owner', 'x-user-sub', 'x-caller-sub',
  'x-actor-sub', 'x-forwarded-user', 'x-impersonate-user',
] as const;

export function hasOverrideHeader(req: { headers?: Record<string, unknown> }): boolean {
  const headers = req && req.headers ? req.headers : {};
  return OVERRIDE_HEADERS.some((name) => {
    const val = headers[name];
    return val !== undefined && String(val).trim() !== '';
  });
}

export function scrubEatsText(value: unknown): string {
  return String(value ?? '')
    .replace(/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [redacted]')
    .replace(/\b(?:token|api_key|secret|key)\s*[:=]\s*[^\s,&;]+/gi, '[redacted-secret]');
}

function clipText(value: unknown, cap = 200): string {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, cap);
}

function isoInstant(value: unknown): string | null {
  if (value == null || value === '') return null;
  const d = new Date(String(value));
  return Number.isFinite(d.getTime()) ? d.toISOString() : null;
}

function parseBoolFlag(raw: unknown, field: string): boolean {
  if (raw == null || String(raw).trim() === '') return false;
  const s = String(raw).trim().toLowerCase();
  if (s === 'true' || s === '1') return true;
  if (s === 'false' || s === '0') return false;
  throw Object.assign(new Error(`invalid_${field}`), { status: 400 });
}

function rejectArrayParam(raw: unknown, field: string): void {
  if (Array.isArray(raw)) throw Object.assign(new Error(`invalid_${field}`), { status: 400 });
}

export function parseEatsHistoryFilters(query: Record<string, unknown>): EatsHistoryFilters {
  for (const key of Object.keys(query || {})) {
    if (!ALLOWED_EATS_KEYS.has(key)) throw Object.assign(new Error('unsupported_query_param'), { status: 400 });
  }
  rejectArrayParam(query.days, 'days');
  rejectArrayParam(query.q, 'q');
  rejectArrayParam(query.repeatOnly, 'repeatOnly');
  let days: number | null = null;
  if (query.days != null && String(query.days).trim() !== '') {
    const n = Number(String(query.days).trim());
    if (!Number.isInteger(n) || n < 1 || n > MAX_DAYS) {
      throw Object.assign(new Error('invalid_days'), { status: 400 });
    }
    days = n;
  }
  const q = clipText(query.q ?? '', MAX_QUERY_LEN);
  const repeatOnly = parseBoolFlag(query.repeatOnly, 'repeatOnly');
  return { days, q, repeatOnly };
}

function storeKeyOf(row: EatsOrderRow): string {
  const name = clipText(row.store_name, 160).toLowerCase();
  return name || clipText(row.store_id, 64).toLowerCase() || 'unknown';
}

export function summarizeEatsHistory(orders: EatsOrderRow[]): EatsHistorySummary {
  const counts = new Map<string, EatsStoreCount>();
  let mostRecentAt: string | null = null;
  for (const row of orders) {
    const at = isoInstant(row.created_at);
    if (at && (!mostRecentAt || at > mostRecentAt)) mostRecentAt = at;
    const key = storeKeyOf(row);
    const label = clipText(row.store_name, 160) || 'A restaurant';
    const prev = counts.get(key);
    if (!prev) {
      counts.set(key, { storeName: label, count: 1, lastOpenedAt: at });
    } else {
      prev.count += 1;
      if (at && (!prev.lastOpenedAt || at > prev.lastOpenedAt)) prev.lastOpenedAt = at;
    }
  }
  const ranked = [...counts.values()].sort((a, b) =>
    b.count - a.count
    || String(b.lastOpenedAt || '').localeCompare(String(a.lastOpenedAt || ''))
    || a.storeName.localeCompare(b.storeName));
  const repeatRestaurants = ranked.filter((s) => s.count >= 2).length;
  const topRestaurant = ranked.length ? { storeName: ranked[0].storeName, count: ranked[0].count } : null;
  return {
    totalOpened: orders.length,
    uniqueRestaurants: counts.size,
    repeatRestaurants,
    topRestaurant,
    mostRecentAt,
    topStores: ranked.slice(0, 5),
  };
}

export function filterEatsHistory(
  orders: EatsOrderRow[],
  filters: EatsHistoryFilters,
  nowMs = Date.now(),
): EatsOrderRow[] {
  const cutoffMs = filters.days !== null ? nowMs - filters.days * 86_400_000 : null;
  const needle = filters.q.toLowerCase();
  const inWindow = orders.filter((row) => {
    if (cutoffMs !== null) {
      const at = isoInstant(row.created_at);
      if (!at || Date.parse(at) < cutoffMs) return false;
    }
    if (!needle) return true;
    const name = clipText(row.store_name, 160).toLowerCase();
    const id = clipText(row.store_id, 64).toLowerCase();
    return name.includes(needle) || id.includes(needle);
  });
  if (!filters.repeatOnly) return inWindow;
  const freq = new Map<string, number>();
  for (const row of inWindow) {
    const key = storeKeyOf(row);
    freq.set(key, (freq.get(key) || 0) + 1);
  }
  return inWindow.filter((row) => (freq.get(storeKeyOf(row)) || 0) >= 2);
}

export function csvCell(value: unknown): string {
  const raw = String(value ?? '');
  const trimmedLead = raw.replace(/^ +/, '');
  const safe = /^[=+\-@\t\r]/.test(raw) || /^[=+\-@\t\r]/.test(trimmedLead) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function ordersToCsv(orders: EatsOrderRow[]): string {
  const header = ['opened_at', 'restaurant', 'place_id', 'handoff_url'].join(',');
  const lines = orders.map((row) => [
    csvCell(isoInstant(row.created_at) ?? ''),
    csvCell(clipText(row.store_name, 160)),
    csvCell(clipText(row.store_id, 64)),
    csvCell(clipText(row.handoff_url, 1000)),
  ].join(','));
  return [header, ...lines].join('\r\n') + '\r\n';
}

export interface SanitizedEatsOrder {
  openedAt: string | null;
  restaurant: string;
  placeId: string;
  handoffUrl: string;
}

export function sanitizeOrderForExport(row: EatsOrderRow): SanitizedEatsOrder {
  return {
    openedAt: isoInstant(row.created_at),
    restaurant: scrubEatsText(clipText(row.store_name, 160)) || 'A restaurant',
    placeId: clipText(row.store_id, 64),
    handoffUrl: scrubEatsText(clipText(row.handoff_url, 1000)),
  };
}

function mdCell(value: unknown): string {
  return scrubEatsText(value ?? '—').replace(/\r\n|\r|\n/g, ' ').replace(/\|/g, '\\|').trim() || '—';
}

export function ordersToMarkdown(
  orders: EatsOrderRow[],
  filters: EatsHistoryFilters,
  exportedAt = new Date().toISOString(),
): string {
  const s = summarizeEatsHistory(orders);
  const lines = [
    '# Eats — Opened-in-Uber-Eats Hand-Off Brief',
    '',
    `- Exported: ${exportedAt}`,
    `- Filter: days=${filters.days ?? 'all'}, repeatOnly=${filters.repeatOnly}${filters.q ? `, q=${scrubEatsText(filters.q)}` : ''}`,
    `- Summary: ${s.totalOpened} opened hand-offs across ${s.uniqueRestaurants} places (${s.repeatRestaurants} repeat spots${s.topRestaurant ? `, top: ${scrubEatsText(s.topRestaurant.storeName)} (${s.topRestaurant.count}x)` : ''})`,
    '',
    '| Opened At | Restaurant | Place ID |',
    '| --- | --- | --- |',
  ];
  if (!orders.length) {
    lines.push('| — | _No matching places_ | — |');
  } else {
    for (const row of orders) {
      const safe = sanitizeOrderForExport(row);
      lines.push(`| ${safe.openedAt || '—'} | ${mdCell(safe.restaurant)} | ${mdCell(safe.placeId || '—')} |`);
    }
  }
  return `${lines.join('\n')}\n`;
}

export function ordersToExportPayload(
  orders: EatsOrderRow[],
  filters: EatsHistoryFilters,
  exportedAt = new Date().toISOString(),
): Record<string, unknown> {
  return {
    exportedAt,
    filters,
    summary: summarizeEatsHistory(orders),
    orders: orders.map(sanitizeOrderForExport),
  };
}

function setPrivateHeaders(res: any): void {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
}

async function readFilteredOrders(
  pool: PoolLike,
  sub: string,
  req: any,
  res: any,
): Promise<{ filters: EatsHistoryFilters; allOrders: EatsOrderRow[]; orders: EatsOrderRow[] } | null> {
  if (hasOverrideHeader(req)) {
    res.status(400).json({ error: 'caller_override_refused' });
    return null;
  }
  let filters: EatsHistoryFilters;
  try {
    filters = parseEatsHistoryFilters((req.query || {}) as Record<string, unknown>);
  } catch (err: any) {
    res.status(err?.status || 400).json({ error: String(err?.message || 'invalid_query') });
    return null;
  }
  const r = await pool.query(
    `SELECT store_id, store_name, total, handoff_url, created_at
       FROM eats_orders
      WHERE user_sub = $1
      ORDER BY created_at DESC
      LIMIT 200`,
    [sub],
  );
  const allOrders = r.rows || [];
  return { filters, allOrders, orders: filterEatsHistory(allOrders, filters) };
}

export function registerEatsHistoryExportRoutes(router: RouterLike, pool: PoolLike, diner: DinerWrap): void {
  router.get('/orders/summary', diner(async (req, res, sub) => {
    setPrivateHeaders(res);
    const loaded = await readFilteredOrders(pool, sub, req, res);
    if (!loaded) return;
    res.json({
      filters: loaded.filters,
      summary: summarizeEatsHistory(loaded.orders),
      allSummary: summarizeEatsHistory(loaded.allOrders),
      orders: loaded.orders,
    });
  }));

  router.get('/orders/export.csv', diner(async (req, res, sub) => {
    setPrivateHeaders(res);
    const loaded = await readFilteredOrders(pool, sub, req, res);
    if (!loaded) return;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${EATS_EXPORT_FILENAME}"`);
    res.status(200).send(ordersToCsv(loaded.orders));
  }));

  router.get('/orders/export.json', diner(async (req, res, sub) => {
    setPrivateHeaders(res);
    const loaded = await readFilteredOrders(pool, sub, req, res);
    if (!loaded) return;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${EATS_EXPORT_JSON_FILENAME}"`);
    res.status(200).send(JSON.stringify(ordersToExportPayload(loaded.orders, loaded.filters), null, 2) + '\n');
  }));

  router.get('/orders/export.md', diner(async (req, res, sub) => {
    setPrivateHeaders(res);
    const loaded = await readFilteredOrders(pool, sub, req, res);
    if (!loaded) return;
    res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${EATS_EXPORT_MD_FILENAME}"`);
    res.status(200).send(ordersToMarkdown(loaded.orders, loaded.filters));
  }));
}
