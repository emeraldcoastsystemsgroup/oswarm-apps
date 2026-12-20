/**
 * -----------------------------------------------------------------------------
 * @module travel-export
 */

export const WATCH_EXPORT_FILENAME_CSV = 'travel-watches.csv';

export type WatchKindFilter = 'all' | 'flight' | 'hotel' | 'car';
export type WatchStatusFilter = 'all' | 'active' | 'tripped';

export interface WatchFilters {
  kind: WatchKindFilter;
  status: WatchStatusFilter;
  q: string;
}

export interface NormalizedWatch {
  watchId: string;
  kind: 'flight' | 'hotel' | 'car';
  status: string;
  routeKey: string;
  routeLabel: string;
  startDate: string | null;
  endDate: string | null;
  cabin: string | null;
  pax: number | null;
  lastPriceCents: number | null;
  targetPriceCents: number | null;
  currency: string;
  createdAt: string | null;
}

export interface WatchSummary {
  totalWatches: number;
  activeCount: number;
  trippedCount: number;
  upcomingCount: number;
  pastCount: number;
  underTargetCount: number;
  totalTargetCents: number;
  totalLastSeenCents: number;
  savingsVsTargetCents: number;
  nextTripDate: string | null;
  nextTripLabel: string | null;
  byKind: { flight: number; hotel: number; car: number };
}

export interface SearchFilters {
  kind: WatchKindFilter;
  q: string;
  limit: number;
}

export interface NormalizedSearch {
  searchId: string;
  kind: 'flight' | 'hotel' | 'car';
  routeKey: string;
  routeLabel: string;
  origin: string | null;
  destination: string | null;
  city: string | null;
  startDate: string | null;
  endDate: string | null;
  cabin: string | null;
  cabinCode: string | null;
  bestPriceCents: number | null;
  currency: string;
  createdAt: string | null;
}

export interface SearchSummary {
  totalSearches: number;
  uniqueRoutes: number;
  lowestPriceCents: number | null;
  averagePriceCents: number | null;
  latestSearchAt: string | null;
  byKind: { flight: number; hotel: number; car: number };
}

interface RouterLike {
  get(path: string, handler: any): unknown;
}

interface PoolLike {
  query(sql: string, params?: unknown[]): Promise<{ rows: Record<string, any>[] }>;
}

type TravellerWrap = (
  fn: (req: any, res: any, userSub: string) => Promise<void>,
) => any;

const ISO_DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const ALLOWED_WATCH_KEYS = new Set(['kind', 'status', 'q']);
const ALLOWED_SEARCH_KEYS = new Set(['kind', 'q', 'limit']);
const OVERRIDE_HEADERS = [
  'x-oshal-owner', 'x-owner', 'x-user-sub', 'x-caller-sub',
  'x-actor-sub', 'x-forwarded-user', 'x-impersonate-user',
] as const;
const CABIN_LABELS: Record<string, string> = {
  economy: 'Economy',
  premium_economy: 'Premium economy',
  business: 'Business',
  first: 'First',
};

export function hasOverrideHeader(req: { headers?: Record<string, unknown> }): boolean {
  const headers = req && req.headers ? req.headers : {};
  return OVERRIDE_HEADERS.some((name) => {
    const val = headers[name];
    return val !== undefined && String(val).trim() !== '';
  });
}

export function scrubTravelText(value: unknown): string {
  return String(value ?? '')
    .replace(/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [redacted]')
    .replace(/\bduffel_(?:live|test)_[A-Za-z0-9_-]{8,}\b/gi, '[redacted-duffel]')
    .replace(/\b(?:token|api_key|booking_token|secret)\s*[:=]\s*[^\s,;]+/gi, '[redacted-secret]');
}

function assertAllowedQuery(query: Record<string, unknown>, allowed: Set<string>): void {
  for (const [key, val] of Object.entries(query || {})) {
    if (!allowed.has(key)) throw Object.assign(new Error('unsupported_query_param'), { status: 400 });
    if (Array.isArray(val)) throw Object.assign(new Error('duplicate_query_param'), { status: 400 });
  }
}

function clipText(value: unknown, cap = 160): string {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, cap);
}

function parseQueryJson(raw: unknown): Record<string, any> {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw as Record<string, any>;
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
    } catch {
      return {};
    }
  }
  return {};
}

function toCents(value: unknown): number | null {
  if (value == null || value === '') return null;
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return null;
  return Math.round(num * 100);
}

function toIsoDay(value: unknown): string | null {
  const s = clipText(value, 10);
  if (!ISO_DAY_RE.test(s)) return null;
  const d = new Date(`${s}T00:00:00Z`);
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === s ? s : null;
}

function toIsoInstant(value: unknown): string | null {
  if (value == null || value === '') return null;
  const d = new Date(String(value));
  return Number.isFinite(d.getTime()) ? d.toISOString() : null;
}

function routeLabelFor(kind: 'flight' | 'hotel' | 'car', q: Record<string, any>, fallback: string): string {
  if (kind === 'flight') {
    const o = clipText(q.origin, 8).toUpperCase();
    const d = clipText(q.destination, 8).toUpperCase();
    if (o && d) return `${o} -> ${d}`;
  } else {
    const city = clipText(q.city, 80);
    if (city) return `${kind === 'hotel' ? 'Hotel' : 'Car'} in ${city}`;
  }
  return clipText(fallback, 80) || 'Watched trip';
}

export function normalizeWatch(row: Record<string, any>): NormalizedWatch {
  const rawKind = String(row.kind || 'flight').toLowerCase();
  const kind: 'flight' | 'hotel' | 'car' = rawKind === 'hotel' || rawKind === 'car' ? rawKind : 'flight';
  const q = parseQueryJson(row.query);
  const startDate = toIsoDay(q.departDate || q.checkIn || q.pickupDate);
  const endDate = toIsoDay(q.returnDate || q.checkOut || q.dropoffDate);
  const cabinRaw = clipText(q.cabin || q.carClass, 32);
  const paxNum = Number(q.pax);
  return {
    watchId: clipText(row.watch_id, 64),
    kind,
    status: clipText(row.status || 'active', 24).toLowerCase() || 'active',
    routeKey: clipText(row.route_key, 120),
    routeLabel: routeLabelFor(kind, q, String(row.route_key || '')),
    startDate,
    endDate,
    cabin: cabinRaw ? (CABIN_LABELS[cabinRaw] || cabinRaw) : null,
    pax: Number.isInteger(paxNum) && paxNum > 0 ? paxNum : null,
    lastPriceCents: toCents(row.last_price),
    targetPriceCents: toCents(row.target_price),
    currency: clipText(row.currency || 'USD', 8).toUpperCase() || 'USD',
    createdAt: toIsoInstant(row.created_at),
  };
}

export function parseWatchFilters(query: Record<string, unknown>): WatchFilters {
  assertAllowedQuery(query || {}, ALLOWED_WATCH_KEYS);
  const kindRaw = String(query.kind ?? 'all').trim().toLowerCase();
  if (kindRaw !== 'all' && kindRaw !== 'flight' && kindRaw !== 'hotel' && kindRaw !== 'car') {
    throw Object.assign(new Error('invalid_kind'), { status: 400 });
  }
  const statusRaw = String(query.status ?? 'all').trim().toLowerCase();
  if (statusRaw !== 'all' && statusRaw !== 'active' && statusRaw !== 'tripped') {
    throw Object.assign(new Error('invalid_status'), { status: 400 });
  }
  return { kind: kindRaw, status: statusRaw, q: clipText(query.q ?? '', 120) };
}

export function filterWatches(rows: Record<string, any>[], filters: WatchFilters): NormalizedWatch[] {
  const needle = filters.q.toLowerCase();
  return rows.map(normalizeWatch).filter((w) => {
    if (filters.kind !== 'all' && w.kind !== filters.kind) return false;
    if (filters.status !== 'all' && w.status !== filters.status) return false;
    if (!needle) return true;
    const hay = [w.routeLabel, w.routeKey, w.startDate, w.endDate, w.cabin, w.status, w.kind]
      .filter(Boolean).join(' ').toLowerCase();
    return hay.includes(needle);
  });
}

export function summarizeWatches(watches: NormalizedWatch[], todayIso?: string): WatchSummary {
  const today = todayIso && ISO_DAY_RE.test(todayIso) ? todayIso : new Date().toISOString().slice(0, 10);
  const summary: WatchSummary = {
    totalWatches: watches.length,
    activeCount: 0,
    trippedCount: 0,
    upcomingCount: 0,
    pastCount: 0,
    underTargetCount: 0,
    totalTargetCents: 0,
    totalLastSeenCents: 0,
    savingsVsTargetCents: 0,
    nextTripDate: null,
    nextTripLabel: null,
    byKind: { flight: 0, hotel: 0, car: 0 },
  };
  for (const w of watches) {
    summary.byKind[w.kind] += 1;
    if (w.status === 'tripped') summary.trippedCount += 1;
    else summary.activeCount += 1;
    if (w.targetPriceCents !== null) summary.totalTargetCents += w.targetPriceCents;
    if (w.lastPriceCents !== null) summary.totalLastSeenCents += w.lastPriceCents;
    if (w.targetPriceCents !== null && w.lastPriceCents !== null && w.lastPriceCents <= w.targetPriceCents) {
      summary.underTargetCount += 1;
      summary.savingsVsTargetCents += w.targetPriceCents - w.lastPriceCents;
    }
    if (!w.startDate) continue;
    if (w.startDate < today) { summary.pastCount += 1; continue; }
    summary.upcomingCount += 1;
    if (!summary.nextTripDate || w.startDate < summary.nextTripDate) {
      summary.nextTripDate = w.startDate;
      summary.nextTripLabel = w.routeLabel;
    }
  }
  return summary;
}

function formatDollars(cents: number | null): string {
  return cents === null ? '' : (cents / 100).toFixed(2);
}

export function csvCell(value: unknown): string {
  const raw = String(value ?? '');
  const trimmedLead = raw.replace(/^ +/, '');
  const safe = /^[=+\-@\t\r]/.test(raw) || /^[=+\-@\t\r]/.test(trimmedLead) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function watchesToCsv(watches: NormalizedWatch[]): string {
  const header = [
    'watch_id', 'kind', 'status', 'route', 'start_date', 'end_date',
    'cabin', 'pax', 'last_price', 'target_price', 'currency', 'created_at',
  ].join(',');
  const lines = watches.map((w) => [
    csvCell(w.watchId),
    csvCell(w.kind),
    csvCell(w.status),
    csvCell(w.routeLabel),
    csvCell(w.startDate ?? ''),
    csvCell(w.endDate ?? ''),
    csvCell(w.cabin ?? ''),
    csvCell(w.pax ?? ''),
    csvCell(formatDollars(w.lastPriceCents)),
    csvCell(formatDollars(w.targetPriceCents)),
    csvCell(w.currency),
    csvCell(w.createdAt ?? ''),
  ].join(','));
  return [header, ...lines].join('\r\n') + '\r\n';
}

function icsEscape(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/;/g, '\\;').replace(/,/g, '\\,');
}

function nextCalendarDay(isoDay: string): string {
  const d = new Date(`${isoDay}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

function icsStamp(isoInstant: string): string {
  return isoInstant.replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

export function watchesToIcs(watches: NormalizedWatch[], nowIso?: string): string {
  const stamp = icsStamp(nowIso && !Number.isNaN(Date.parse(nowIso)) ? new Date(nowIso).toISOString() : new Date().toISOString());
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//OSHAL//Travel Fare Watches//EN',
    'CALSCALE:GREGORIAN',
  ];
  for (const w of watches) {
    if (!w.startDate) continue;
    const endInclusive = w.endDate && w.endDate >= w.startDate ? w.endDate : w.startDate;
    const dtStart = w.startDate.replace(/-/g, '');
    const dtEnd = nextCalendarDay(endInclusive).replace(/-/g, '');
    const uidPart = (w.watchId || `${w.kind}-${dtStart}`).replace(/[^a-zA-Z0-9._-]/g, '-');
    const details = [
      `Kind: ${w.kind}`,
      `Status: ${w.status}`,
      w.cabin ? `Cabin: ${w.cabin}` : null,
      w.lastPriceCents !== null ? `Last seen: $${formatDollars(w.lastPriceCents)} ${w.currency}` : null,
      w.targetPriceCents !== null ? `Target: $${formatDollars(w.targetPriceCents)} ${w.currency}` : null,
    ].filter(Boolean).join(' | ');
    lines.push(
      'BEGIN:VEVENT',
      `UID:travel-watch-${uidPart}@oshal.local`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${dtStart}`,
      `DTEND;VALUE=DATE:${dtEnd}`,
      `SUMMARY:${icsEscape(`Travel watch: ${w.routeLabel}`)}`,
      `DESCRIPTION:${icsEscape(details)}`,
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}

async function loadFilteredWatches(
  pool: PoolLike,
  sub: string,
  req: any,
  res: any,
): Promise<{ filters: WatchFilters; items: NormalizedWatch[] } | null> {
  if (hasOverrideHeader(req)) {
    res.status(400).json({ error: 'caller_override_refused' });
    return null;
  }
  let filters: WatchFilters;
  try {
    filters = parseWatchFilters((req.query || {}) as Record<string, unknown>);
  } catch (err: any) {
    res.status(err?.status || 400).json({ error: String(err?.message || 'invalid_query') });
    return null;
  }
  const rows = (await pool.query(`SELECT * FROM travel_watches WHERE user_sub = $1 ORDER BY created_at DESC`, [sub])).rows;
  return { filters, items: filterWatches(rows, filters) };
}

export function parseSearchFilters(query: Record<string, unknown>): SearchFilters {
  assertAllowedQuery(query || {}, ALLOWED_SEARCH_KEYS);
  const kindRaw = String(query.kind ?? 'all').trim().toLowerCase();
  if (kindRaw !== 'all' && kindRaw !== 'flight' && kindRaw !== 'hotel' && kindRaw !== 'car') {
    throw Object.assign(new Error('invalid_kind'), { status: 400 });
  }
  let limit = 20;
  if (query.limit !== undefined && query.limit !== '') {
    const parsed = Number(query.limit);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 100) {
      throw Object.assign(new Error('invalid_limit'), { status: 400 });
    }
    limit = parsed;
  }
  return { kind: kindRaw, q: clipText(query.q ?? '', 120), limit };
}

export function normalizeSearch(row: Record<string, any>): NormalizedSearch {
  const rawKind = String(row.kind || 'flight').toLowerCase();
  const kind: 'flight' | 'hotel' | 'car' = rawKind === 'hotel' || rawKind === 'car' ? rawKind : 'flight';
  const q = parseQueryJson(row.query);
  const origin = clipText(q.origin, 8).toUpperCase() || null;
  const destination = clipText(q.destination, 8).toUpperCase() || null;
  const city = clipText(q.city, 80) || null;
  const cabinCode = clipText(q.cabin || q.carClass, 32).toLowerCase() || null;
  return {
    searchId: clipText(row.search_id, 64),
    kind,
    routeKey: clipText(row.route_key, 120),
    routeLabel: routeLabelFor(kind, q, String(row.route_key || '')),
    origin,
    destination,
    city,
    startDate: toIsoDay(q.departDate || q.checkIn || q.pickupDate),
    endDate: toIsoDay(q.returnDate || q.checkOut || q.dropoffDate),
    cabin: cabinCode ? (CABIN_LABELS[cabinCode] || cabinCode) : null,
    cabinCode,
    bestPriceCents: toCents(row.best_price),
    currency: clipText(row.currency || 'USD', 8).toUpperCase() || 'USD',
    createdAt: toIsoInstant(row.created_at),
  };
}

export function filterSearches(rows: Record<string, any>[], filters: SearchFilters): NormalizedSearch[] {
  const needle = filters.q.toLowerCase();
  return rows.map(normalizeSearch).filter((s) => {
    if (filters.kind !== 'all' && s.kind !== filters.kind) return false;
    if (!needle) return true;
    const hay = [s.routeLabel, s.routeKey, s.origin, s.destination, s.city, s.startDate, s.endDate, s.cabin, s.kind]
      .filter(Boolean).join(' ').toLowerCase();
    return hay.includes(needle);
  }).slice(0, filters.limit);
}

export function summarizeSearches(items: NormalizedSearch[]): SearchSummary {
  const routes = new Set<string>();
  const byKind = { flight: 0, hotel: 0, car: 0 };
  let lowest: number | null = null;
  let sumCents = 0;
  let priced = 0;
  let latest: string | null = null;
  for (const s of items) {
    byKind[s.kind] += 1;
    routes.add(s.routeKey || s.routeLabel);
    if (s.bestPriceCents !== null) {
      sumCents += s.bestPriceCents;
      priced += 1;
      if (lowest === null || s.bestPriceCents < lowest) lowest = s.bestPriceCents;
    }
    if (s.createdAt && (!latest || s.createdAt > latest)) latest = s.createdAt;
  }
  return {
    totalSearches: items.length,
    uniqueRoutes: routes.size,
    lowestPriceCents: lowest,
    averagePriceCents: priced > 0 ? Math.round(sumCents / priced) : null,
    latestSearchAt: latest,
    byKind,
  };
}

export function searchesToCsv(items: NormalizedSearch[]): string {
  const header = ['search_id', 'kind', 'route', 'start_date', 'end_date', 'cabin', 'best_price', 'currency', 'created_at'].join(',');
  const lines = items.map((s) => [
    csvCell(s.searchId),
    csvCell(s.kind),
    csvCell(s.routeLabel),
    csvCell(s.startDate ?? ''),
    csvCell(s.endDate ?? ''),
    csvCell(s.cabin ?? ''),
    csvCell(formatDollars(s.bestPriceCents)),
    csvCell(s.currency),
    csvCell(s.createdAt ?? ''),
  ].join(','));
  return [header, ...lines].join('\r\n') + '\r\n';
}

async function loadFilteredSearches(
  pool: PoolLike,
  sub: string,
  req: any,
  res: any,
): Promise<{ filters: SearchFilters; items: NormalizedSearch[] } | null> {
  if (hasOverrideHeader(req)) {
    res.status(400).json({ error: 'caller_override_refused' });
    return null;
  }
  let filters: SearchFilters;
  try {
    filters = parseSearchFilters((req.query || {}) as Record<string, unknown>);
  } catch (err: any) {
    res.status(err?.status || 400).json({ error: String(err?.message || 'invalid_query') });
    return null;
  }
  const rows = (await pool.query(`SELECT * FROM travel_searches WHERE user_sub = $1 ORDER BY created_at DESC LIMIT 200`, [sub])).rows;
  return { filters, items: filterSearches(rows, filters) };
}

function mdCell(value: unknown): string {
  return scrubTravelText(value ?? '—').replace(/\r\n|\r|\n/g, ' ').replace(/\|/g, '\\|').trim() || '—';
}

export function buildWatchesJsonExport(
  items: NormalizedWatch[],
  filters: WatchFilters,
  exportedAt = new Date().toISOString(),
): Record<string, unknown> {
  const safe = items.map((w) => ({
    ...w,
    routeKey: scrubTravelText(w.routeKey),
    routeLabel: scrubTravelText(w.routeLabel),
    cabin: w.cabin ? scrubTravelText(w.cabin) : null,
  }));
  return {
    schemaVersion: 1,
    app: 'travel',
    exportedAt,
    filters,
    summary: summarizeWatches(safe),
    watches: safe,
  };
}

export function watchesToMarkdown(
  items: NormalizedWatch[],
  filters: WatchFilters,
  exportedAt = new Date().toISOString(),
): string {
  const s = summarizeWatches(items);
  const lines = [
    '# Travel — Saved Fare Watches Brief',
    '',
    `- Exported: ${exportedAt}`,
    `- Filter: kind=${filters.kind}, status=${filters.status}${filters.q ? `, q=${scrubTravelText(filters.q)}` : ''}`,
    `- Summary: ${s.totalWatches} watches (${s.activeCount} active, ${s.trippedCount} tripped, ${s.underTargetCount} at/under target; target total $${formatDollars(s.totalTargetCents) || '0.00'})`,
    '',
    '| Route | Type | Status | Dates | Cabin | Last Seen | Target |',
    '| --- | --- | --- | --- | --- | ---: | ---: |',
  ];
  if (!items.length) {
    lines.push('| _No matching watches_ | — | — | — | — | — | — |');
  } else {
    for (const w of items) {
      const dates = w.startDate ? (w.endDate ? `${w.startDate} to ${w.endDate}` : w.startDate) : '—';
      const last = w.lastPriceCents !== null ? `$${formatDollars(w.lastPriceCents)} ${w.currency}` : '—';
      const target = w.targetPriceCents !== null ? `$${formatDollars(w.targetPriceCents)} ${w.currency}` : '—';
      lines.push(`| ${mdCell(w.routeLabel)} | ${w.kind} | ${w.status} | ${dates} | ${mdCell(w.cabin || '—')} | ${last} | ${target} |`);
    }
  }
  return `${lines.join('\n')}\n`;
}

function registerWatchSnapshotRoutes(router: RouterLike, pool: PoolLike, traveller: TravellerWrap): void {
  router.get('/watches/export.json', traveller(async (req, res, sub) => {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const loaded = await loadFilteredWatches(pool, sub, req, res);
    if (!loaded) return;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="travel-watches.json"');
    res.status(200).send(`${JSON.stringify(buildWatchesJsonExport(loaded.items, loaded.filters), null, 2)}\n`);
  }));

  router.get('/watches/export.md', traveller(async (req, res, sub) => {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const loaded = await loadFilteredWatches(pool, sub, req, res);
    if (!loaded) return;
    res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="travel-watches.md"');
    res.status(200).send(watchesToMarkdown(loaded.items, loaded.filters));
  }));
}

function registerSearchExportRoutes(router: RouterLike, pool: PoolLike, traveller: TravellerWrap): void {
  router.get('/searches', traveller(async (req, res, sub) => {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const loaded = await loadFilteredSearches(pool, sub, req, res);
    if (!loaded) return;
    res.json({ filters: loaded.filters, summary: summarizeSearches(loaded.items), items: loaded.items });
  }));

  router.get('/searches/export.csv', traveller(async (req, res, sub) => {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const loaded = await loadFilteredSearches(pool, sub, req, res);
    if (!loaded) return;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="travel-searches.csv"');
    res.status(200).send(searchesToCsv(loaded.items));
  }));
}

export function registerTravelExportRoutes(router: RouterLike, pool: PoolLike, traveller: TravellerWrap): void {
  router.get('/watches/summary', traveller(async (req, res, sub) => {
    res.setHeader('Cache-Control', 'no-store');
    const loaded = await loadFilteredWatches(pool, sub, req, res);
    if (!loaded) return;
    res.json({ filters: loaded.filters, summary: summarizeWatches(loaded.items), items: loaded.items });
  }));

  router.get('/watches/export.csv', traveller(async (req, res, sub) => {
    res.setHeader('Cache-Control', 'no-store');
    const loaded = await loadFilteredWatches(pool, sub, req, res);
    if (!loaded) return;
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="travel-watches.csv"');
    res.status(200).send(watchesToCsv(loaded.items));
  }));

  router.get('/watches/export.ics', traveller(async (req, res, sub) => {
    res.setHeader('Cache-Control', 'no-store');
    const loaded = await loadFilteredWatches(pool, sub, req, res);
    if (!loaded) return;
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="travel-trips.ics"');
    res.status(200).send(watchesToIcs(loaded.items));
  }));

  registerWatchSnapshotRoutes(router, pool, traveller);
  registerSearchExportRoutes(router, pool, traveller);
}
