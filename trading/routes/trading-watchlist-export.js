"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.parseWatchlistFilters = parseWatchlistFilters;
exports.normalizeWatchlistRows = normalizeWatchlistRows;
exports.filterAndSortWatchlist = filterAndSortWatchlist;
exports.summarizeWatchlist = summarizeWatchlist;
exports.csvSafeCell = csvSafeCell;
exports.formatWatchlistCsv = formatWatchlistCsv;
exports.formatWatchlistJson = formatWatchlistJson;
exports.registerTradingWatchlistExportRoutes = registerTradingWatchlistExportRoutes;

const VALID_SORTS = new Set(['added_desc', 'added_asc', 'symbol_asc', 'symbol_desc']);
const MAX_QUERY_LEN = 64;
const defaultLogger = {
    error(meta, msg) {
        console.error(msg, meta);
    },
};

/** Extract the authenticated person's subject without importing order-authority helpers. */
function ownerSub(req) {
    const sub = req.oidc?.user?.sub || req.oidc?.user?.oid || req.oshalCallerSub;
    return sub ? String(sub) : null;
}

/** Parse and validate read-only filter/sort query parameters. */
function parseWatchlistFilters(query = {}) {
    const rawQ = query.q === undefined || query.q === null ? '' : String(query.q).trim();
    if (rawQ.length > MAX_QUERY_LEN)
        return { ok: false, message: `Search filter q must be at most ${MAX_QUERY_LEN} characters.` };
    const rawHasNote = String(query.hasNote ?? '').trim().toLowerCase();
    let hasNote = 'all';
    if (rawHasNote === '' || rawHasNote === 'all')
        hasNote = 'all';
    else if (rawHasNote === 'with' || rawHasNote === 'true' || rawHasNote === '1' || rawHasNote === 'yes')
        hasNote = 'with';
    else if (rawHasNote === 'without' || rawHasNote === 'false' || rawHasNote === '0' || rawHasNote === 'no')
        hasNote = 'without';
    else
        return { ok: false, message: 'hasNote must be all, with, without, true, or false.' };
    const rawSort = String(query.sort ?? '').trim().toLowerCase() || 'added_desc';
    if (!VALID_SORTS.has(rawSort)) {
        return { ok: false, message: 'sort must be added_desc, added_asc, symbol_asc, or symbol_desc.' };
    }
    return { ok: true, filters: { q: rawQ, hasNote, sort: rawSort } };
}

/** Normalize raw SQL watchlist rows into strictly credential-free public fields. */
function normalizeWatchlistRows(rows) {
    return (Array.isArray(rows) ? rows : [])
        .map((row) => {
        const symbol = String(row.symbol || '').trim().toUpperCase();
        if (!symbol)
            return null;
        const rawNote = row.note === undefined || row.note === null ? null : String(row.note).trim();
        const rawAdded = row.added_at ?? row.addedAt ?? null;
        const addedAt = rawAdded instanceof Date ? rawAdded.toISOString() : (rawAdded ? String(rawAdded) : null);
        return { symbol, note: rawNote || null, addedAt };
    })
        .filter((item) => Boolean(item));
}

/** Compare two watchlist rows according to the chosen deterministic sort order. */
function compareWatchlist(a, b, sort) {
    const ta = a.addedAt ? Date.parse(a.addedAt) : 0;
    const tb = b.addedAt ? Date.parse(b.addedAt) : 0;
    if (sort === 'symbol_asc')
        return a.symbol.localeCompare(b.symbol);
    if (sort === 'symbol_desc')
        return b.symbol.localeCompare(a.symbol);
    if (sort === 'added_asc')
        return (ta - tb) || a.symbol.localeCompare(b.symbol);
    return (tb - ta) || a.symbol.localeCompare(b.symbol);
}

/** Filter and sort normalized watchlist rows deterministically. */
function filterAndSortWatchlist(items, filters) {
    const needle = filters.q.toLowerCase();
    return items
        .filter((item) => {
        if (filters.hasNote === 'with' && !item.note)
            return false;
        if (filters.hasNote === 'without' && item.note)
            return false;
        if (!needle)
            return true;
        return item.symbol.toLowerCase().includes(needle) || String(item.note || '').toLowerCase().includes(needle);
    })
        .slice()
        .sort((a, b) => compareWatchlist(a, b, filters.sort));
}

/** Build the owner-scoped read-only summary envelope for the watchlist. */
function summarizeWatchlist(allItems, filters) {
    const matched = filterAndSortWatchlist(allItems, filters);
    const withNotesCount = allItems.filter((item) => Boolean(item.note)).length;
    const latestAddedAt = allItems.reduce((latest, item) => {
        if (!item.addedAt)
            return latest;
        if (!latest)
            return item.addedAt;
        return Date.parse(item.addedAt) > Date.parse(latest) ? item.addedAt : latest;
    }, null);
    return {
        ok: true,
        readOnly: true,
        totalCount: allItems.length,
        matchedCount: matched.length,
        withNotesCount,
        withoutNotesCount: allItems.length - withNotesCount,
        latestAddedAt,
        filters,
        items: matched,
    };
}

/** Escape one CSV cell per RFC-4180 while neutralizing spreadsheet formula prefixes. */
function csvSafeCell(value) {
    const raw = value === undefined || value === null ? '' : String(value);
    const safe = /^[ \t\r\n]*[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
    return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/** Serialize filtered watchlist items to formula-safe RFC-4180 CSV with CRLF line endings. */
function formatWatchlistCsv(items) {
    const lines = ['symbol,note,added_at'];
    for (const item of items) {
        lines.push([csvSafeCell(item.symbol), csvSafeCell(item.note ?? ''), csvSafeCell(item.addedAt ?? '')].join(','));
    }
    return `${lines.join('\r\n')}\r\n`;
}

/** Serialize filtered watchlist items to credential-free JSON export payload. */
function formatWatchlistJson(items, filters, exportedAt) {
    return `${JSON.stringify({ exportedAt, readOnly: true, count: items.length, filters, items }, null, 2)}\n`;
}

/** Apply strict private no-store read-only headers. */
function setReadOnlyHeaders(res) {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
}

/** Query the authenticated owner's watchlist rows cleanly. */
async function readOwnerWatchlist(ctx, sub) {
    const { rows } = await ctx.pool.query('SELECT symbol, note, added_at FROM oshal_trading_watchlist WHERE user_sub = $1 ORDER BY added_at DESC', [sub]);
    return normalizeWatchlistRows(rows);
}

/** Handle GET and HEAD for /watchlist/summary. */
async function handleWatchlistSummary(req, res, ctx, logger, headOnly) {
    setReadOnlyHeaders(res);
    const sub = ownerSub(req);
    if (!sub) {
        res.status(401).json({ error: 'not_authenticated' });
        return;
    }
    const parsed = parseWatchlistFilters(req.query || {});
    if (!parsed.ok) {
        res.status(400).json({ error: 'invalid_filter', message: parsed.message });
        return;
    }
    try {
        const allItems = await readOwnerWatchlist(ctx, sub);
        const payload = summarizeWatchlist(allItems, parsed.filters);
        const body = JSON.stringify(payload);
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Content-Length', String(Buffer.byteLength(body, 'utf8')));
        if (headOnly) {
            res.status(200).end();
            return;
        }
        res.status(200).send(body);
    }
    catch (err) {
        logger.error({ err, sub }, 'trading watchlist summary query failed');
        res.status(503).json({ error: err?.message || 'database unavailable' });
    }
}

/** Handle GET and HEAD for /watchlist/export. */
async function handleWatchlistExport(req, res, ctx, logger, headOnly) {
    setReadOnlyHeaders(res);
    const sub = ownerSub(req);
    if (!sub) {
        res.status(401).json({ error: 'not_authenticated' });
        return;
    }
    const query = req.query || {};
    const format = String(query.format ?? 'csv').trim().toLowerCase() || 'csv';
    if (format !== 'csv' && format !== 'json') {
        res.status(400).json({ error: 'invalid_format', message: 'format must be csv or json.' });
        return;
    }
    const parsed = parseWatchlistFilters(query);
    if (!parsed.ok) {
        res.status(400).json({ error: 'invalid_filter', message: parsed.message });
        return;
    }
    try {
        const allItems = await readOwnerWatchlist(ctx, sub);
        const matched = filterAndSortWatchlist(allItems, parsed.filters);
        const body = format === 'json'
            ? formatWatchlistJson(matched, parsed.filters, new Date().toISOString())
            : formatWatchlistCsv(matched);
        const filename = format === 'json' ? 'intelligent-trades-watchlist.json' : 'intelligent-trades-watchlist.csv';
        res.setHeader('Content-Type', format === 'json' ? 'application/json; charset=utf-8' : 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        res.setHeader('Content-Length', String(Buffer.byteLength(body, 'utf8')));
        if (headOnly) {
            res.status(200).end();
            return;
        }
        res.status(200).send(body);
    }
    catch (err) {
        logger.error({ err, sub, format }, 'trading watchlist export query failed');
        res.status(503).json({ error: err?.message || 'database unavailable' });
    }
}

/** Register strictly read-only GET/HEAD watchlist summary and attachment export routes on /api/trading. */
function registerTradingWatchlistExportRoutes(router, ctx, logger = defaultLogger) {
    router.get('/watchlist/summary', async (req, res) => handleWatchlistSummary(req, res, ctx, logger, false));
    router.head('/watchlist/summary', async (req, res) => handleWatchlistSummary(req, res, ctx, logger, true));
    router.get('/watchlist/export', async (req, res) => handleWatchlistExport(req, res, ctx, logger, false));
    router.head('/watchlist/export', async (req, res) => handleWatchlistExport(req, res, ctx, logger, true));
}
