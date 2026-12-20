"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.findScopeSpoofKey = findScopeSpoofKey;
exports.parseWatchExportFilters = parseWatchExportFilters;
exports.isAtOrBelowTarget = isAtOrBelowTarget;
exports.sanitizeWatchExportRow = sanitizeWatchExportRow;
exports.filterAndSummarizeWatches = filterAndSummarizeWatches;
exports.watchCsvCell = watchCsvCell;
exports.watchesToCsv = watchesToCsv;
exports.buildWatchExportSnapshot = buildWatchExportSnapshot;
const cart_totals_1 = require("./cart-totals");
const SPOOF_KEYS = new Set([
    'user_sub', 'usersub', 'owner', 'ownersub', 'owner_sub', 'tenant', 'tenantid', 'tenant_id', 'issuer', 'workspace',
]);
/** Reject caller-supplied identity or tenant scope overrides in query/body objects. */
function findScopeSpoofKey(query) {
    if (!query || typeof query !== 'object')
        return null;
    for (const key of Object.keys(query)) {
        const val = query[key];
        if (SPOOF_KEYS.has(key.toLowerCase()) && val !== undefined && val !== null && String(val).trim() !== '') {
            return key;
        }
    }
    return null;
}
/** Validate and normalize price-watch filter query parameters. */
function parseWatchExportFilters(query) {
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
function safeHttpUrl(raw) {
    if (typeof raw !== 'string')
        return null;
    const trimmed = raw.trim();
    if (!/^https?:\/\/\S+$/i.test(trimmed))
        return null;
    return trimmed;
}
/** Exact integer-cent check whether a watch's last verified price meets or beats its target. */
function isAtOrBelowTarget(watch) {
    const amount = watch.lastVerified?.amountCents;
    if (amount == null || watch.targetCents == null)
        return null;
    return amount <= watch.targetCents;
}
/** Project one WatchView through an explicit non-secret allowlist for summaries and exports. */
function sanitizeWatchExportRow(watch) {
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
        targetFormatted: target === null ? null : (0, cart_totals_1.formatCents)(target),
        lastAmountCents: lastAmount,
        lastAmountFormatted: lastAmount === null ? null : (0, cart_totals_1.formatCents)(lastAmount),
        currency: watch.lastVerified?.currency ?? null,
        availability: watch.lastVerified?.availability ?? null,
        atOrBelowTarget: isAtOrBelowTarget(watch),
        location: watch.location ?? null,
        checkedAt: watch.checkedAt ?? null,
        lastVerifiedAt: watch.lastVerified?.checkedAt ?? null,
        url: safeHttpUrl(watch.lastVerified?.url),
    };
}
function summarizeWatchRows(filtered, totalWatches) {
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
function filterAndSummarizeWatches(watches, filters) {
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
function watchCsvCell(value) {
    const text = String(value ?? '');
    const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
    return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}
/** Build a formula-safe RFC-4180 CSV export of sanitized price watches. */
function watchesToCsv(watches) {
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
function buildWatchExportSnapshot(watches, summary, filters, exportedAt = new Date().toISOString()) {
    return { format: 'shopping-price-watches-v1', exportedAt, filters, summary, watches: [...watches] };
}
