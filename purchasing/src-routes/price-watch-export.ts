
import { formatCents } from './cart-totals';
import type { WatchView } from './price-watch-store';

export type WatchStatusFilter = 'active' | 'stopped' | 'all';

export interface WatchExportFilters {
  status: WatchStatusFilter;
  q: string;
  belowTargetOnly: boolean;
}

export interface WatchExportRow {
  watchId: string;
  title: string;
  productId: string;
  variant: string;
  status: 'active' | 'stopped';
  retailer: string;
  seller: string | null;
  targetCents: number | null;
  targetFormatted: string | null;
  lastAmountCents: number | null;
  lastAmountFormatted: string | null;
  currency: string | null;
  availability: string | null;
  atOrBelowTarget: boolean | null;
  location: string | null;
  checkedAt: string | null;
  lastVerifiedAt: string | null;
  url: string | null;
}

export interface WatchSummary {
  totalWatches: number;
  filteredCount: number;
  activeCount: number;
  stoppedCount: number;
  pricedCount: number;
  unquotedCount: number;
  targetSetCount: number;
  atOrBelowTargetCount: number;
  totalCurrentCents: number;
  totalTargetCents: number;
  potentialSavingsCents: number;
  note: string;
}

export interface WatchExportSnapshot {
  format: 'shopping-price-watches-v1';
  exportedAt: string;
  filters: WatchExportFilters;
  summary: WatchSummary;
  watches: WatchExportRow[];
}

const SPOOF_KEYS = new Set([
  'user_sub', 'usersub', 'owner', 'ownersub', 'owner_sub', 'tenant', 'tenantid', 'tenant_id', 'issuer', 'workspace',
]);

/** Reject caller-supplied identity or tenant scope overrides in query/body objects. */
export function findScopeSpoofKey(query: Record<string, unknown> | undefined | null): string | null {
  if (!query || typeof query !== 'object') return null;
  for (const key of Object.keys(query)) {
    const val = query[key];
    if (SPOOF_KEYS.has(key.toLowerCase()) && val !== undefined && val !== null && String(val).trim() !== '') {
      return key;
    }
  }
  return null;
}

/** Validate and normalize price-watch filter query parameters. */
export function parseWatchExportFilters(
  query: Record<string, unknown> | undefined | null,
): { ok: true; filters: WatchExportFilters } | { ok: false; error: string; message: string } {
  const spoof = findScopeSpoofKey(query);
  if (spoof) {
    return {
      ok: false,
      error: 'scope_override_forbidden',
      message: `Caller-supplied scope override "${spoof}" is not permitted.`,
    };
  }
  const rawStatus = String(query?.status ?? 'active').trim().toLowerCase() || 'active';
  if (rawStatus !== 'active' && rawStatus !== 'stopped' && rawStatus !== 'all') {
    return { ok: false, error: 'invalid_status', message: 'status must be active, stopped, or all.' };
  }
  const rawBelow = String(query?.belowTarget ?? '').trim().toLowerCase();
  if (rawBelow !== '' && rawBelow !== 'true' && rawBelow !== 'false' && rawBelow !== '1' && rawBelow !== '0') {
    return { ok: false, error: 'invalid_below_target', message: 'belowTarget must be true or false.' };
  }
  const q = String(query?.q ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);
  return { ok: true, filters: { status: rawStatus, q, belowTargetOnly: rawBelow === 'true' || rawBelow === '1' } };
}

/** Accept only http(s) URLs in exported rows so javascript:/data: links never leak. */
function safeHttpUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!/^https?:\/\/\S+$/i.test(trimmed)) return null;
  return trimmed;
}

/** Exact integer-cent check whether a watch's last verified price meets or beats its target. */
export function isAtOrBelowTarget(watch: WatchView): boolean | null {
  const amount = watch.lastVerified?.amountCents;
  if (amount == null || watch.targetCents == null) return null;
  return amount <= watch.targetCents;
}

/** Project one WatchView through an explicit non-secret allowlist for summaries and exports. */
export function sanitizeWatchExportRow(watch: WatchView): WatchExportRow {
  const lastAmount = watch.lastVerified?.amountCents ?? null;
  const target = watch.targetCents ?? null;
  return {
    watchId: String(watch.watchId || ''),
    title: String(watch.title || ''),
    productId: String(watch.productId || ''),
    variant: String(watch.variant || ''),
    status: watch.status === 'stopped' ? 'stopped' : 'active',
    retailer: String(watch.retailer || 'walmart'),
    seller: watch.seller ?? null,
    targetCents: target,
    targetFormatted: target === null ? null : formatCents(target),
    lastAmountCents: lastAmount,
    lastAmountFormatted: lastAmount === null ? null : formatCents(lastAmount),
    currency: watch.lastVerified?.currency ?? null,
    availability: watch.lastVerified?.availability ?? null,
    atOrBelowTarget: isAtOrBelowTarget(watch),
    location: watch.location ?? null,
    checkedAt: watch.checkedAt ?? null,
    lastVerifiedAt: watch.lastVerified?.checkedAt ?? null,
    url: safeHttpUrl(watch.lastVerified?.url),
  };
}

function summarizeWatchRows(filtered: readonly WatchExportRow[], totalWatches: number): WatchSummary {
  let activeCount = 0;
  let stoppedCount = 0;
  let pricedCount = 0;
  let unquotedCount = 0;
  let targetSetCount = 0;
  let atOrBelowTargetCount = 0;
  let totalCurrentCents = 0;
  let totalTargetCents = 0;
  let potentialSavingsCents = 0;
  for (const row of filtered) {
    if (row.status === 'active') activeCount += 1;
    else stoppedCount += 1;
    if (row.lastAmountCents !== null) { pricedCount += 1; totalCurrentCents += row.lastAmountCents; }
    else unquotedCount += 1;
    if (row.targetCents !== null) { targetSetCount += 1; totalTargetCents += row.targetCents; }
    if (row.atOrBelowTarget === true) atOrBelowTargetCount += 1;
    if (row.lastAmountCents !== null && row.targetCents !== null && row.lastAmountCents > row.targetCents) {
      potentialSavingsCents += row.lastAmountCents - row.targetCents;
    }
  }
  return {
    totalWatches, filteredCount: filtered.length, activeCount, stoppedCount, pricedCount, unquotedCount,
    targetSetCount, atOrBelowTargetCount, totalCurrentCents, totalTargetCents, potentialSavingsCents,
    note: 'Verified catalog quotes only — unquoted watches never invent a price.',
  };
}

/** Filter owner watches and compute integer-cent summary statistics. */
export function filterAndSummarizeWatches(
  watches: readonly WatchView[],
  filters: WatchExportFilters,
): { summary: WatchSummary; watches: WatchExportRow[] } {
  const rows = (watches || []).map(sanitizeWatchExportRow);
  const needle = filters.q.toLowerCase();
  const filtered = rows.filter((row) => {
    if (filters.status !== 'all' && row.status !== filters.status) return false;
    if (filters.belowTargetOnly && row.atOrBelowTarget !== true) return false;
    if (!needle) return true;
    return [row.title, row.variant, row.productId, row.seller || '', row.location || '', row.retailer]
      .some((field) => field.toLowerCase().includes(needle));
  });
  return { watches: filtered, summary: summarizeWatchRows(filtered, rows.length) };
}

/** Escape one CSV cell and neutralize spreadsheet formula prefixes (=, +, -, @, tab, CR). */
export function watchCsvCell(value: unknown): string {
  const text = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** Build a formula-safe RFC-4180 CSV export of sanitized price watches. */
export function watchesToCsv(watches: readonly WatchExportRow[]): string {
  const header = 'watch_id,title,product_id,variant,status,retailer,seller,target_price,last_price,currency,availability,at_or_below_target,location,last_checked_at,url';
  const lines = (watches || []).map((w) => [
    watchCsvCell(w.watchId),
    watchCsvCell(w.title),
    watchCsvCell(w.productId),
    watchCsvCell(w.variant),
    watchCsvCell(w.status),
    watchCsvCell(w.retailer),
    watchCsvCell(w.seller ?? ''),
    w.targetFormatted ?? '',
    w.lastAmountFormatted ?? '',
    watchCsvCell(w.currency ?? ''),
    watchCsvCell(w.availability ?? ''),
    w.atOrBelowTarget === null ? '' : String(w.atOrBelowTarget),
    watchCsvCell(w.location ?? ''),
    watchCsvCell(w.checkedAt ?? ''),
    watchCsvCell(w.url ?? ''),
  ].join(','));
  return [header, ...lines].join('\r\n');
}

/** Build a credential-free JSON export snapshot for price watches. */
export function buildWatchExportSnapshot(
  watches: readonly WatchExportRow[],
  summary: WatchSummary,
  filters: WatchExportFilters,
  exportedAt: string = new Date().toISOString(),
): WatchExportSnapshot {
  return { format: 'shopping-price-watches-v1', exportedAt, filters, summary, watches: [...watches] };
}
