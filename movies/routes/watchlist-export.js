"use strict";
/**
 * -----------------------------------------------------------------------------
 * @module watchlist-export
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.WATCHLIST_EXPORT_JSON_FILENAME = exports.WATCHLIST_EXPORT_FILENAME = void 0;
exports.parseWatchlistFilters = parseWatchlistFilters;
exports.filterAndSortWatchlist = filterAndSortWatchlist;
exports.summarizeWatchlist = summarizeWatchlist;
exports.csvCell = csvCell;
exports.watchlistToCsv = watchlistToCsv;
exports.sanitizeWatchlistItemForExport = sanitizeWatchlistItemForExport;
exports.watchlistToExportPayload = watchlistToExportPayload;
exports.registerWatchlistExportRoutes = registerWatchlistExportRoutes;
exports.WATCHLIST_EXPORT_FILENAME = 'movies-watchlist.csv';
exports.WATCHLIST_EXPORT_JSON_FILENAME = 'movies-watchlist.json';
function clipText(value, cap = 200) {
    return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, cap);
}
function isoInstant(value) {
    if (value == null || value === '')
        return null;
    const d = new Date(String(value));
    return Number.isFinite(d.getTime()) ? d.toISOString() : null;
}
function normalizedStatus(value) {
    return String(value ?? '').trim().toLowerCase() === 'watched' ? 'watched' : 'want';
}
function normalizedMediaType(value) {
    return String(value ?? '').trim().toLowerCase() === 'tv' ? 'tv' : 'movie';
}
function rejectArrayParam(raw, field) {
    if (Array.isArray(raw))
        throw Object.assign(new Error(`invalid_${field}`), { status: 400 });
}
function parseWatchlistFilters(query) {
    rejectArrayParam(query.type, 'type');
    rejectArrayParam(query.status, 'status');
    rejectArrayParam(query.sort, 'sort');
    rejectArrayParam(query.q, 'q');
    const typeRaw = String(query.type ?? 'all').trim().toLowerCase();
    if (typeRaw !== 'all' && typeRaw !== 'movie' && typeRaw !== 'tv') {
        throw Object.assign(new Error('invalid_type'), { status: 400 });
    }
    const statusRaw = String(query.status ?? 'all').trim().toLowerCase();
    if (statusRaw !== 'all' && statusRaw !== 'want' && statusRaw !== 'watched') {
        throw Object.assign(new Error('invalid_status'), { status: 400 });
    }
    const sortRaw = String(query.sort ?? 'newest').trim().toLowerCase();
    if (sortRaw !== 'newest' && sortRaw !== 'title' && sortRaw !== 'year_desc' && sortRaw !== 'year_asc') {
        throw Object.assign(new Error('invalid_sort'), { status: 400 });
    }
    return { type: typeRaw, status: statusRaw, sort: sortRaw, q: clipText(query.q ?? '', 120) };
}
function yearNumber(value) {
    const m = /^(\d{4})/.exec(String(value ?? '').trim());
    return m ? Number(m[1]) : 0;
}
function filterAndSortWatchlist(rows, filters) {
    const needle = filters.q.toLowerCase();
    const filtered = rows.filter((row) => {
        const type = normalizedMediaType(row.media_type);
        const status = normalizedStatus(row.status);
        if (filters.type !== 'all' && type !== filters.type)
            return false;
        if (filters.status !== 'all' && status !== filters.status)
            return false;
        if (!needle)
            return true;
        const hay = [row.title, row.year, type, status].filter(Boolean).join(' ').toLowerCase();
        return hay.includes(needle);
    });
    const copy = [...filtered];
    if (filters.sort === 'title') {
        copy.sort((a, b) => clipText(a.title).localeCompare(clipText(b.title)));
    }
    else if (filters.sort === 'year_desc') {
        copy.sort((a, b) => yearNumber(b.year) - yearNumber(a.year) || clipText(a.title).localeCompare(clipText(b.title)));
    }
    else if (filters.sort === 'year_asc') {
        copy.sort((a, b) => (yearNumber(a.year) || 9999) - (yearNumber(b.year) || 9999) || clipText(a.title).localeCompare(clipText(b.title)));
    }
    return copy;
}
function summarizeWatchlist(rows) {
    const summary = {
        totalCount: rows.length,
        wantCount: 0,
        watchedCount: 0,
        movieCount: 0,
        tvCount: 0,
        completionPct: null,
    };
    for (const row of rows) {
        if (normalizedStatus(row.status) === 'watched')
            summary.watchedCount += 1;
        else
            summary.wantCount += 1;
        if (normalizedMediaType(row.media_type) === 'tv')
            summary.tvCount += 1;
        else
            summary.movieCount += 1;
    }
    summary.completionPct = summary.totalCount === 0
        ? null
        : Math.round((summary.watchedCount / summary.totalCount) * 1000) / 10;
    return summary;
}
function csvCell(value) {
    const raw = String(value ?? '');
    const trimmedLead = raw.replace(/^ +/, '');
    const safe = /^[=+\-@\t\r]/.test(raw) || /^[=+\-@\t\r]/.test(trimmedLead) ? `'${raw}` : raw;
    return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}
function watchlistToCsv(rows) {
    const header = ['title', 'media_type', 'year', 'status', 'tmdb_id', 'tmdb_url', 'added_at'].join(',');
    const lines = rows.map((row) => [
        csvCell(clipText(row.title, 200)),
        csvCell(normalizedMediaType(row.media_type)),
        csvCell(clipText(row.year, 10)),
        csvCell(normalizedStatus(row.status)),
        csvCell(row.tmdb_id ?? ''),
        csvCell(clipText(row.tmdb_url, 400)),
        csvCell(isoInstant(row.created_at) ?? ''),
    ].join(','));
    return [header, ...lines].join('\r\n') + '\r\n';
}
function sanitizeWatchlistItemForExport(row) {
    const numId = Number(row.tmdb_id);
    return {
        rowId: clipText(row.row_id, 64),
        itemKey: clipText(row.item_key, 64),
        mediaType: normalizedMediaType(row.media_type),
        tmdbId: Number.isFinite(numId) && numId > 0 ? numId : null,
        title: clipText(row.title, 200),
        year: clipText(row.year, 10),
        status: normalizedStatus(row.status),
        tmdbUrl: clipText(row.tmdb_url, 400),
        addedAt: isoInstant(row.created_at),
    };
}
function watchlistToExportPayload(allRows, filteredRows, filters, exportedAt = new Date().toISOString()) {
    return {
        exportedAt,
        filters,
        summary: summarizeWatchlist(allRows),
        filteredSummary: summarizeWatchlist(filteredRows),
        items: filteredRows.map(sanitizeWatchlistItemForExport),
    };
}
function setPrivateHeaders(res) {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
}
async function readFilteredWatchlist(pool, sub, req, res) {
    let filters;
    try {
        filters = parseWatchlistFilters((req.query || {}));
    }
    catch (err) {
        res.status(err?.status || 400).json({ error: String(err?.message || 'invalid_query') });
        return null;
    }
    const allRows = (await pool.query(`SELECT * FROM movies_watchlist WHERE user_sub = $1 ORDER BY created_at DESC`, [sub])).rows || [];
    return { filters, allRows, items: filterAndSortWatchlist(allRows, filters) };
}
function registerWatchlistExportRoutes(router, pool, viewer) {
    router.patch('/watchlist/:rowId', viewer(async (req, res, sub) => {
        const rawStatus = String(req.body?.status ?? '').trim().toLowerCase();
        if (rawStatus !== 'want' && rawStatus !== 'watched') {
            res.status(400).json({ error: 'invalid_status' });
            return;
        }
        const updated = await pool.query(`UPDATE movies_watchlist SET status = $1 WHERE row_id = $2 AND user_sub = $3 RETURNING row_id`, [rawStatus, req.params.rowId, sub]);
        if (!updated.rows || !updated.rows.length) {
            res.status(404).json({ error: 'not_found' });
            return;
        }
        const rows = (await pool.query(`SELECT * FROM movies_watchlist WHERE user_sub = $1 ORDER BY created_at DESC`, [sub])).rows || [];
        res.json({ items: rows });
    }));
    router.get('/watchlist/summary', viewer(async (req, res, sub) => {
        setPrivateHeaders(res);
        const loaded = await readFilteredWatchlist(pool, sub, req, res);
        if (!loaded)
            return;
        res.json({
            filters: loaded.filters,
            summary: summarizeWatchlist(loaded.allRows),
            filteredSummary: summarizeWatchlist(loaded.items),
            items: loaded.items,
        });
    }));
    router.get('/watchlist/export.csv', viewer(async (req, res, sub) => {
        setPrivateHeaders(res);
        const loaded = await readFilteredWatchlist(pool, sub, req, res);
        if (!loaded)
            return;
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${exports.WATCHLIST_EXPORT_FILENAME}"`);
        res.status(200).send(watchlistToCsv(loaded.items));
    }));
    router.get('/watchlist/export.json', viewer(async (req, res, sub) => {
        setPrivateHeaders(res);
        const loaded = await readFilteredWatchlist(pool, sub, req, res);
        if (!loaded)
            return;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${exports.WATCHLIST_EXPORT_JSON_FILENAME}"`);
        res.status(200).send(JSON.stringify(watchlistToExportPayload(loaded.allRows, loaded.items, loaded.filters), null, 2) + '\n');
    }));
}
