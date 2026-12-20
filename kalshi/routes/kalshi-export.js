"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CALLER_OVERRIDE_HEADERS = exports.ALERTS_EXPORT_SCHEMA = exports.MARKETS_EXPORT_SCHEMA = void 0;
exports.findCallerOverrideHeader = findCallerOverrideHeader;
exports.validateSummaryQuery = validateSummaryQuery;
exports.validateMarketsExportQuery = validateMarketsExportQuery;
exports.validateAlertsExportQuery = validateAlertsExportQuery;
exports.textCsvCell = textCsvCell;
exports.filterAndSortMarkets = filterAndSortMarkets;
exports.summarizeMarketsByCategory = summarizeMarketsByCategory;
exports.marketsToCsv = marketsToCsv;
exports.alertsToCsv = alertsToCsv;
exports.buildMarketsJsonExport = buildMarketsJsonExport;
exports.buildAlertsJsonExport = buildAlertsJsonExport;
const kalshi_scan_config_1 = require("./kalshi-scan-config");
const FORMULA_PREFIX_RE = /^[\s\u0000]*[=+\-@\t\r]/;
const DQUOTE = String.fromCharCode(34);
const SQUOTE = String.fromCharCode(39);
exports.MARKETS_EXPORT_SCHEMA = 'oshal.kalshi.markets.v1';
exports.ALERTS_EXPORT_SCHEMA = 'oshal.kalshi.alerts.v1';
exports.CALLER_OVERRIDE_HEADERS = [
    'x-oshal-user-sub',
    'x-user-sub',
    'x-owner-sub',
    'x-forwarded-user',
    'x-tenant-id',
    'x-act-as',
];
const MARKETS_QUERY_KEYS = new Set(['format', 'q', 'category', 'verdict', 'sort', 'limit']);
const ALERTS_QUERY_KEYS = new Set(['format', 'limit']);
const VALID_VERDICTS = new Set(['all', 'playable', 'fold', 'not-evaluable']);
const VALID_SORTS = new Set(['verdict', 'closes', 'edge', 'volume']);
const RATING_RANK = {
    monster: 0,
    strong: 1,
    playable: 2,
    fold: 3,
    'not-evaluable': 4,
};
/**
 * @description Return the first present caller-override header name if the client attempted to spoof identity or tenant scope.
 * @param headers - Request headers map.
 * @returns Matching override header name or null.
 */
function findCallerOverrideHeader(headers) {
    if (!headers || typeof headers !== 'object')
        return null;
    const lowered = new Map();
    for (const [key, val] of Object.entries(headers))
        lowered.set(key.toLowerCase(), val);
    for (const forbidden of exports.CALLER_OVERRIDE_HEADERS) {
        const val = lowered.get(forbidden);
        if (typeof val === 'string' && val.trim().length > 0)
            return forbidden;
        if (Array.isArray(val) && val.some((entry) => typeof entry === 'string' && entry.trim().length > 0)) {
            return forbidden;
        }
    }
    return null;
}
function checkAllowedKeys(query, allowed) {
    if (!query || typeof query !== 'object')
        return { ok: true };
    for (const [key, val] of Object.entries(query)) {
        if (!allowed.has(key))
            return { ok: false, error: 'unsupported query parameter' };
        if (Array.isArray(val))
            return { ok: false, error: 'duplicate query parameter' };
    }
    return { ok: true };
}
function parseLimit(raw, fallback, max) {
    if (raw === undefined || raw === null || String(raw).trim() === '')
        return { ok: true, value: fallback };
    const n = Number(raw);
    if (!Number.isFinite(n) || n < 1)
        return { ok: false };
    return { ok: true, value: Math.min(max, Math.round(n)) };
}
/**
 * @description Reject any unexpected query parameter on GET or HEAD /markets/summary.
 * @param query - Express query map.
 * @returns Validation result.
 */
function validateSummaryQuery(query) {
    return checkAllowedKeys(query, new Set());
}
/**
 * @description Strictly validate allowlisted query parameters on GET or HEAD /markets/export.
 * @param query - Express query map.
 * @returns Validated export query or error.
 */
function validateMarketsExportQuery(query) {
    const keys = checkAllowedKeys(query, MARKETS_QUERY_KEYS);
    if (!keys.ok)
        return keys;
    const rawFormat = String(query?.format ?? 'csv').trim().toLowerCase() || 'csv';
    if (rawFormat !== 'csv' && rawFormat !== 'json') {
        return { ok: false, error: 'unsupported export format — use csv or json' };
    }
    const verdict = String(query?.verdict ?? 'all').trim() || 'all';
    if (!VALID_VERDICTS.has(verdict))
        return { ok: false, error: 'invalid rating filter' };
    const sort = String(query?.sort ?? 'verdict').trim() || 'verdict';
    if (!VALID_SORTS.has(sort))
        return { ok: false, error: 'invalid sort order' };
    const limit = parseLimit(query?.limit, 500, 1500);
    if (!limit.ok)
        return { ok: false, error: 'invalid row limit' };
    return {
        ok: true,
        value: {
            format: rawFormat,
            q: String(query?.q ?? '').trim().slice(0, 80),
            category: String(query?.category ?? '').trim().slice(0, 80),
            verdict,
            sort,
            limit: limit.value,
        },
    };
}
/**
 * @description Strictly validate allowlisted query parameters on GET or HEAD /alerts/export.
 * @param query - Express query map.
 * @returns Validated export query or error.
 */
function validateAlertsExportQuery(query) {
    const keys = checkAllowedKeys(query, ALERTS_QUERY_KEYS);
    if (!keys.ok)
        return keys;
    const rawFormat = String(query?.format ?? 'csv').trim().toLowerCase() || 'csv';
    if (rawFormat !== 'csv' && rawFormat !== 'json') {
        return { ok: false, error: 'unsupported export format — use csv or json' };
    }
    const limit = parseLimit(query?.limit, 200, 500);
    if (!limit.ok)
        return { ok: false, error: 'invalid row limit' };
    return { ok: true, value: { format: rawFormat, limit: limit.value } };
}
function strengthOf(m) {
    return m.hand ? m.hand.strength : 'not-evaluable';
}
function quoteCsv(raw) {
    return raw.includes(DQUOTE) || /[,\n\r]/.test(raw)
        ? `${DQUOTE}${raw.split(DQUOTE).join(DQUOTE + DQUOTE)}${DQUOTE}`
        : raw;
}
/**
 * @description Format a text value for CSV with spreadsheet formula-injection neutralization.
 * @param value - Text cell value.
 * @returns Escaped RFC-4180 cell string.
 */
function textCsvCell(value) {
    const raw = value === null || value === undefined ? '' : String(value);
    const safe = FORMULA_PREFIX_RE.test(raw) ? SQUOTE + raw : raw;
    return quoteCsv(safe);
}
function numericCsvCell(value, digits) {
    const n = Number(value);
    return Number.isFinite(n) ? n.toFixed(digits) : '';
}
/**
 * @description Filter and sort open walked markets using the same rules across browse and export routes.
 * @param rows - Open browse rows from the current snapshot.
 * @param query - Optional q, category, verdict, and sort parameters.
 * @returns Filtered and sorted copy of the matching market rows.
 */
function filterAndSortMarkets(rows, query) {
    const q = String(query.q ?? '').trim().toLowerCase();
    const category = String(query.category ?? '').trim();
    const verdict = String(query.verdict ?? 'all');
    const sort = String(query.sort ?? 'verdict');
    const kept = rows.filter((m) => (!q || `${m.title} ${m.ticker} ${m.category}`.toLowerCase().includes(q))
        && (!category || m.category === category)
        && (verdict === 'all'
            || (verdict === 'playable' ? Boolean(m.hand) && m.hand.strength !== 'fold'
                : verdict === 'fold' ? strengthOf(m) === 'fold' : strengthOf(m) === 'not-evaluable')));
    const edge = (m) => (m.hand ? Number(m.hand.edgeNet) || 0 : -1);
    const closes = (m) => (m.closeTime ? Date.parse(m.closeTime) : Infinity);
    kept.sort(sort === 'edge' ? (a, b) => edge(b) - edge(a)
        : sort === 'volume' ? (a, b) => b.volume - a.volume
            : sort === 'closes' ? (a, b) => closes(a) - closes(b)
                : (a, b) => (RATING_RANK[strengthOf(a)] ?? 9) - (RATING_RANK[strengthOf(b)] ?? 9)
                    || (strengthOf(a) === 'not-evaluable' ? closes(a) - closes(b) : edge(b) - edge(a)));
    return kept;
}
/**
 * @description Aggregate open walked markets by category with edge counts, top net edge, and volume.
 * @param rows - Open browse rows from the current snapshot.
 * @returns Per-category breakdown sorted by edge count, volume, then category name.
 */
function summarizeMarketsByCategory(rows) {
    const byCategory = new Map();
    for (const m of rows) {
        const category = (m.category && m.category.trim()) ? m.category.trim() : 'Unknown';
        let acc = byCategory.get(category);
        if (!acc) {
            acc = { category, total: 0, withEdge: 0, noEdge: 0, noEstimate: 0, bestEdge: null, bestRank: 9, bestStrength: 'not-evaluable', totalVolume: 0 };
            byCategory.set(category, acc);
        }
        const st = strengthOf(m);
        acc.total += 1;
        acc.totalVolume += Number.isFinite(Number(m.volume)) ? Number(m.volume) : 0;
        if (st === 'not-evaluable')
            acc.noEstimate += 1;
        else if (st === 'fold')
            acc.noEdge += 1;
        else
            acc.withEdge += 1;
        const r = RATING_RANK[st] ?? 9;
        if (r < acc.bestRank) {
            acc.bestRank = r;
            acc.bestStrength = st;
        }
        if (m.hand && Number.isFinite(Number(m.hand.edgeNet))) {
            const edgeCents = Number((Number(m.hand.edgeNet) * 100).toFixed(1));
            if (acc.bestEdge === null || edgeCents > acc.bestEdge)
                acc.bestEdge = edgeCents;
        }
    }
    return Array.from(byCategory.values())
        .sort((a, b) => b.withEdge - a.withEdge || b.totalVolume - a.totalVolume || a.category.localeCompare(b.category))
        .map((acc) => ({
        category: acc.category,
        total: acc.total,
        withEdge: acc.withEdge,
        noEdge: acc.noEdge,
        noEstimate: acc.noEstimate,
        bestEdgeCents: acc.bestEdge,
        bestRating: (0, kalshi_scan_config_1.edgeWord)(acc.bestStrength),
        totalVolume: Math.round(acc.totalVolume),
    }));
}
/**
 * @description Render open markets as RFC-4180 CSV with plain-word ratings and formula neutralization.
 * @param rows - Filtered open market rows.
 * @returns UTF-8 CSV payload.
 */
function marketsToCsv(rows) {
    const header = [
        'ticker', 'title', 'category', 'rating', 'side',
        'yes_ask_cents', 'no_ask_cents', 'true_prob_pct', 'net_edge_cents',
        'volume', 'liquidity_usd', 'close_time',
    ];
    const lines = [header.join(',')];
    for (const m of rows) {
        const st = strengthOf(m);
        lines.push([
            textCsvCell(m.ticker),
            textCsvCell(m.title),
            textCsvCell(m.category),
            textCsvCell((0, kalshi_scan_config_1.edgeWord)(st)),
            textCsvCell(m.hand ? String(m.hand.side).toUpperCase() : ''),
            numericCsvCell(m.yesAsk > 0 ? m.yesAsk * 100 : NaN, 1),
            numericCsvCell(m.noAsk > 0 ? m.noAsk * 100 : NaN, 1),
            numericCsvCell(m.hand ? m.hand.trueProb * 100 : NaN, 1),
            numericCsvCell(m.hand ? m.hand.edgeNet * 100 : NaN, 1),
            numericCsvCell(m.volume, 0),
            numericCsvCell(m.liquidity, 2),
            textCsvCell(m.closeTime || ''),
        ].join(','));
    }
    return `${lines.join('\r\n')}\r\n`;
}
function alertOutcomeLabel(row) {
    if (row.settled !== true)
        return 'open';
    if (row.won === true)
        return 'WIN';
    if (row.won === false)
        return 'LOSS';
    return 'settled';
}
/**
 * @description Render caller-scoped alert history as RFC-4180 CSV with plain-word ratings and formula neutralization.
 * @param alerts - Caller's recorded alerts.
 * @returns UTF-8 CSV payload.
 */
function alertsToCsv(alerts) {
    const header = [
        'announced_at', 'ticker', 'title', 'rating', 'side',
        'net_edge_cents', 'outcome', 'pnl_per_contract_usd', 'channel', 'delivered',
    ];
    const lines = [header.join(',')];
    for (const a of alerts) {
        const detail = a.detail && typeof a.detail === 'object' ? a.detail : {};
        const edgeVal = Number(a.edge_net);
        lines.push([
            textCsvCell(a.created_at || ''),
            textCsvCell(a.ticker || ''),
            textCsvCell(detail.title || a.ticker || ''),
            textCsvCell(a.strength ? (0, kalshi_scan_config_1.edgeWord)(String(a.strength)) : (0, kalshi_scan_config_1.edgeWord)('not-evaluable')),
            textCsvCell(detail.side ? String(detail.side).toUpperCase() : ''),
            numericCsvCell(Number.isFinite(edgeVal) ? edgeVal * 100 : NaN, 1),
            textCsvCell(alertOutcomeLabel(a)),
            numericCsvCell(a.settled === true ? a.pnl_per_contract : NaN, 3),
            textCsvCell(a.channel || 'none'),
            a.delivered ? 'true' : 'false',
        ].join(','));
    }
    return `${lines.join('\r\n')}\r\n`;
}
/**
 * @description Build a schema-versioned, credential-free JSON projection of open markets with plain-word ratings.
 * @param rows - Filtered open market rows.
 * @param generatedAt - Snapshot ISO timestamp or null.
 * @param awaitingFirstScan - Whether no snapshot has been produced yet.
 * @returns Allowlisted JSON export envelope.
 */
function buildMarketsJsonExport(rows, generatedAt, awaitingFirstScan) {
    return {
        schema: exports.MARKETS_EXPORT_SCHEMA,
        generatedAt,
        awaitingFirstScan,
        exported: rows.length,
        categories: summarizeMarketsByCategory(rows),
        markets: rows.map((m) => ({
            ticker: m.ticker,
            title: m.title,
            category: m.category,
            closeTime: m.closeTime ?? null,
            rating: (0, kalshi_scan_config_1.edgeWord)(strengthOf(m)),
            side: m.hand ? String(m.hand.side).toUpperCase() : null,
            yesAskCents: m.yesAsk > 0 ? Number((m.yesAsk * 100).toFixed(1)) : null,
            noAskCents: m.noAsk > 0 ? Number((m.noAsk * 100).toFixed(1)) : null,
            trueProbPct: m.hand ? Number((m.hand.trueProb * 100).toFixed(1)) : null,
            netEdgeCents: m.hand ? Number((m.hand.edgeNet * 100).toFixed(1)) : null,
            volume: Number.isFinite(Number(m.volume)) ? Math.round(Number(m.volume)) : 0,
            liquidityUsd: Number.isFinite(Number(m.liquidity)) ? Number(Number(m.liquidity).toFixed(2)) : 0,
        })),
    };
}
/**
 * @description Build a schema-versioned, credential-free JSON projection of caller-scoped alerts with plain-word ratings.
 * @param alerts - Caller's recorded alerts.
 * @param record - Caller's settlement record summary.
 * @param generatedAt - Optional ISO timestamp.
 * @returns Allowlisted JSON export envelope with no caller subject or credential fields.
 */
function buildAlertsJsonExport(alerts, record, generatedAt = new Date().toISOString()) {
    return {
        schema: exports.ALERTS_EXPORT_SCHEMA,
        generatedAt,
        exported: alerts.length,
        record,
        alerts: alerts.map((a) => {
            const detail = a.detail && typeof a.detail === 'object' ? a.detail : {};
            const edgeVal = Number(a.edge_net);
            return {
                announcedAt: a.created_at ?? null,
                ticker: String(a.ticker ?? ''),
                title: String(detail.title ?? a.ticker ?? ''),
                rating: a.strength ? (0, kalshi_scan_config_1.edgeWord)(String(a.strength)) : (0, kalshi_scan_config_1.edgeWord)('not-evaluable'),
                side: detail.side ? String(detail.side).toUpperCase() : null,
                netEdgeCents: Number.isFinite(edgeVal) ? Number((edgeVal * 100).toFixed(1)) : null,
                outcome: alertOutcomeLabel(a),
                pnlPerContractUsd: a.settled === true && Number.isFinite(Number(a.pnl_per_contract))
                    ? Number(Number(a.pnl_per_contract).toFixed(3))
                    : null,
                channel: String(a.channel || 'none'),
                delivered: Boolean(a.delivered),
            };
        }),
    };
}
