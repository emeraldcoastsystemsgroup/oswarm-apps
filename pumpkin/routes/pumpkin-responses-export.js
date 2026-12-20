"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.VALID_PUMPKIN_SORTS = exports.VALID_PUMPKIN_EXPRESSIONS = exports.VALID_PUMPKIN_SOURCES = void 0;
exports.parsePumpkinResponseFilters = parsePumpkinResponseFilters;
exports.sortPumpkinResponses = sortPumpkinResponses;
exports.filterPumpkinResponses = filterPumpkinResponses;
exports.projectPumpkinResponse = projectPumpkinResponse;
exports.summarizePumpkinResponses = summarizePumpkinResponses;
exports.csvCell = csvCell;
exports.pumpkinResponsesToCsv = pumpkinResponsesToCsv;
exports.buildPumpkinResponsesJsonExport = buildPumpkinResponsesJsonExport;
exports.registerPumpkinResponsesExportRoutes = registerPumpkinResponsesExportRoutes;
exports.VALID_PUMPKIN_SOURCES = ['mimic', 'autonomous', 'manual'];
exports.VALID_PUMPKIN_EXPRESSIONS = [
    'neutral', 'happy', 'mischief', 'spooky', 'angry', 'laugh', 'surprised',
];
exports.VALID_PUMPKIN_SORTS = ['pinned_desc', 'plays_desc', 'updated_desc', 'say_asc'];
const node_fs_1 = __importDefault(require("node:fs"));
const ALLOWED_FILTER_KEYS = new Set(['source', 'expression', 'pinned', 'q', 'sort']);
const MAX_QUERY_LEN = 120;
const CSV_COLUMNS = [
    'id', 'say', 'expression', 'intensity', 'source', 'pinned', 'play_count', 'created_at', 'updated_at',
];
function singleStringParam(query, key) {
    const raw = query?.[key];
    if (raw === undefined || raw === null)
        return { ok: true, value: '' };
    if (typeof raw !== 'string')
        return { ok: false };
    return { ok: true, value: raw };
}
function parseOptionalBool(raw) {
    const s = raw.trim().toLowerCase();
    if (!s)
        return { ok: true, value: null };
    if (s === 'true' || s === '1' || s === 'yes')
        return { ok: true, value: true };
    if (s === 'false' || s === '0' || s === 'no')
        return { ok: true, value: false };
    return { ok: false };
}
/** Parse and validate query filters and sort order fail-closed with a strict allowlist. */
function parsePumpkinResponseFilters(query) {
    const input = query && typeof query === 'object' ? query : {};
    for (const key of Object.keys(input)) {
        if (!ALLOWED_FILTER_KEYS.has(key))
            return { ok: false, error: 'invalid_query' };
    }
    const srcP = singleStringParam(input, 'source');
    if (!srcP.ok)
        return { ok: false, error: 'invalid_source' };
    const sourceRaw = srcP.value.trim().toLowerCase();
    if (sourceRaw && !exports.VALID_PUMPKIN_SOURCES.includes(sourceRaw)) {
        return { ok: false, error: 'invalid_source' };
    }
    const exprP = singleStringParam(input, 'expression');
    if (!exprP.ok)
        return { ok: false, error: 'invalid_expression' };
    const exprRaw = exprP.value.trim().toLowerCase();
    if (exprRaw && !exports.VALID_PUMPKIN_EXPRESSIONS.includes(exprRaw)) {
        return { ok: false, error: 'invalid_expression' };
    }
    const pinP = singleStringParam(input, 'pinned');
    if (!pinP.ok)
        return { ok: false, error: 'invalid_pinned' };
    const pinnedParsed = parseOptionalBool(pinP.value);
    if (!pinnedParsed.ok)
        return { ok: false, error: 'invalid_pinned' };
    const qP = singleStringParam(input, 'q');
    if (!qP.ok)
        return { ok: false, error: 'invalid_query' };
    const q = qP.value.trim();
    if (q.length > MAX_QUERY_LEN)
        return { ok: false, error: 'invalid_query' };
    const sortP = singleStringParam(input, 'sort');
    if (!sortP.ok)
        return { ok: false, error: 'invalid_sort' };
    const sort = (sortP.value.trim().toLowerCase() || 'pinned_desc');
    if (!exports.VALID_PUMPKIN_SORTS.includes(sort)) {
        return { ok: false, error: 'invalid_sort' };
    }
    return {
        ok: true,
        filters: {
            source: sourceRaw,
            expression: exprRaw,
            pinned: pinnedParsed.value,
            q,
            sort,
        },
    };
}
function isoValue(raw) {
    if (raw instanceof Date)
        return raw.toISOString();
    return raw == null ? '' : String(raw);
}
/** Deterministically sort saved owner lines by the validated sort key. */
function sortPumpkinResponses(rows, sort = 'pinned_desc') {
    const copy = [...(Array.isArray(rows) ? rows : [])];
    const byUpdatedDesc = (a, b) => isoValue(b.updatedAt ?? b.createdAt).localeCompare(isoValue(a.updatedAt ?? a.createdAt))
        || String(a.say ?? '').localeCompare(String(b.say ?? ''), undefined, { sensitivity: 'base' })
        || String(a.id ?? '').localeCompare(String(b.id ?? ''));
    if (sort === 'updated_desc')
        return copy.sort(byUpdatedDesc);
    if (sort === 'say_asc') {
        return copy.sort((a, b) => String(a.say ?? '').localeCompare(String(b.say ?? ''), undefined, { sensitivity: 'base' })
            || byUpdatedDesc(a, b));
    }
    if (sort === 'plays_desc') {
        const plays = (r) => Math.max(0, Math.round(Number(r.playCount) || 0));
        return copy.sort((a, b) => (plays(b) - plays(a)) || ((b.pinned === true ? 1 : 0) - (a.pinned === true ? 1 : 0)) || byUpdatedDesc(a, b));
    }
    return copy.sort((a, b) => ((b.pinned === true ? 1 : 0) - (a.pinned === true ? 1 : 0)) || byUpdatedDesc(a, b));
}
/** Filter and sort saved owner lines by source, expression, pinned flag, keyword, and sort key. */
function filterPumpkinResponses(rows, filters) {
    const needle = filters.q.toLowerCase();
    const matched = rows.filter((row) => {
        const src = String(row.source ?? '').trim().toLowerCase();
        const expr = String(row.expression ?? '').trim().toLowerCase();
        const isPinned = row.pinned === true;
        if (filters.source && src !== filters.source)
            return false;
        if (filters.expression && expr !== filters.expression)
            return false;
        if (filters.pinned !== null && isPinned !== filters.pinned)
            return false;
        if (!needle)
            return true;
        return `${row.say ?? ''} ${src} ${expr} ${row.id ?? ''}`.toLowerCase().includes(needle);
    });
    return sortPumpkinResponses(matched, filters.sort ?? 'pinned_desc');
}
/** Project one saved line into a credential-free, owner-free export record. */
function projectPumpkinResponse(row) {
    const intensity = Number(row.intensity);
    return {
        id: String(row.id ?? ''),
        say: String(row.say ?? ''),
        expression: String(row.expression ?? 'neutral'),
        intensity: Number.isFinite(intensity) ? intensity : null,
        source: String(row.source ?? ''),
        pinned: row.pinned === true,
        playCount: Math.max(0, Math.round(Number(row.playCount) || 0)),
        createdAt: isoValue(row.createdAt),
        updatedAt: isoValue(row.updatedAt),
    };
}
/** Summarize saved line counts, play counts, top played line, and source/expression breakdowns. */
function summarizePumpkinResponses(rows) {
    const bySource = { mimic: 0, autonomous: 0, manual: 0, other: 0 };
    const byExpression = {
        neutral: 0, happy: 0, mischief: 0, spooky: 0, angry: 0, laugh: 0, surprised: 0, other: 0,
    };
    let pinnedCount = 0;
    let totalPlays = 0;
    let topPlayed = null;
    for (const row of rows) {
        if (row.pinned === true)
            pinnedCount += 1;
        const src = String(row.source ?? '').trim().toLowerCase();
        if (src in bySource && src !== 'other')
            bySource[src] += 1;
        else
            bySource.other += 1;
        const expr = String(row.expression ?? '').trim().toLowerCase();
        if (expr in byExpression && expr !== 'other')
            byExpression[expr] += 1;
        else
            byExpression.other += 1;
        const plays = Math.max(0, Math.round(Number(row.playCount) || 0));
        totalPlays += plays;
        if (plays > 0 && (!topPlayed || plays > topPlayed.playCount)) {
            topPlayed = { id: String(row.id ?? ''), say: String(row.say ?? ''), playCount: plays };
        }
    }
    return {
        total: rows.length,
        pinnedCount,
        unpinnedCount: rows.length - pinnedCount,
        totalPlays,
        topPlayed,
        bySource,
        byExpression,
    };
}
/** Format one RFC-4180 CSV cell and neutralize spreadsheet formula prefixes. */
function csvCell(value) {
    if (value === null || value === undefined)
        return '';
    let text = String(value);
    if (/^[\s\u0000-\u001f]*[=+\-@\t\r]/.test(text))
        text = `'${text}`;
    if (/[",\r\n]/.test(text))
        return `"${text.replace(/"/g, '""')}"`;
    return text;
}
function rowToCsvLine(row) {
    const p = projectPumpkinResponse(row);
    const values = {
        id: p.id,
        say: p.say,
        expression: p.expression,
        intensity: p.intensity ?? '',
        source: p.source,
        pinned: p.pinned ? 'true' : 'false',
        play_count: p.playCount,
        created_at: p.createdAt,
        updated_at: p.updatedAt,
    };
    return CSV_COLUMNS.map((col) => csvCell(values[col])).join(',');
}
/** Serialize saved Pumpkin lines to RFC-4180 CRLF CSV. */
function pumpkinResponsesToCsv(rows) {
    const header = CSV_COLUMNS.join(',');
    return `${[header, ...rows.map(rowToCsvLine)].join('\r\n')}\r\n`;
}
/** Build the credential-free JSON attachment envelope for saved Pumpkin lines. */
function buildPumpkinResponsesJsonExport(allRows, filteredRows, filters, exportedAt = new Date().toISOString()) {
    return {
        schemaVersion: 1,
        app: 'pumpkin',
        exportedAt,
        filters,
        total: allRows.length,
        matched: filteredRows.length,
        summary: summarizePumpkinResponses(filteredRows),
        responses: filteredRows.map(projectPumpkinResponse),
    };
}
function sendPrivatePayload(req, res, mime, body, forceHead, filename) {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', mime);
    if (filename)
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Length', String(Buffer.byteLength(body, 'utf8')));
    if (forceHead || String(req.method || 'GET').toUpperCase() === 'HEAD') {
        res.status(200).end();
        return;
    }
    res.status(200).send(body);
}
function makeSummaryHandler(deps, forceHead) {
    return deps.withSub(async (req, res, sub) => {
        res.setHeader('Cache-Control', 'private, no-store');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        const parsed = parsePumpkinResponseFilters(req.query);
        if (!parsed.ok) {
            res.status(400).json({ error: parsed.error });
            return;
        }
        const filtered = filterPumpkinResponses(await deps.listOwnerResponses(sub), parsed.filters);
        const payload = {
            filters: parsed.filters,
            summary: summarizePumpkinResponses(filtered),
            responses: filtered.map(projectPumpkinResponse),
        };
        sendPrivatePayload(req, res, 'application/json; charset=utf-8', JSON.stringify(payload), forceHead);
    });
}
function makeExportHandler(deps, kind, forceHead) {
    return deps.withSub(async (req, res, sub) => {
        res.setHeader('Cache-Control', 'private, no-store');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        const parsed = parsePumpkinResponseFilters(req.query);
        if (!parsed.ok) {
            res.status(400).json({ error: parsed.error });
            return;
        }
        const allRows = await deps.listOwnerResponses(sub);
        const filtered = filterPumpkinResponses(allRows, parsed.filters);
        if (kind === 'csv') {
            sendPrivatePayload(req, res, 'text/csv; charset=utf-8', pumpkinResponsesToCsv(filtered), forceHead, 'pumpkin-responses.csv');
            return;
        }
        const body = `${JSON.stringify(buildPumpkinResponsesJsonExport(allRows, filtered, parsed.filters), null, 2)}\n`;
        sendPrivatePayload(req, res, 'application/json; charset=utf-8', body, forceHead, 'pumpkin-responses.json');
    });
}
/** Mount owner-scoped GET/HEAD /responses/summary, /responses/export.csv, /responses/export.json, and asset module route. */
function registerPumpkinResponsesExportRoutes(router, deps) {
    router.get('/assets/pumpkin-responses-export.mjs', (_req, res) => {
        const file = deps.resolveToolFile('pumpkin-responses-export.mjs');
        if (!node_fs_1.default.existsSync(file)) {
            res.status(404).send('Module not found');
            return;
        }
        res.type('application/javascript; charset=utf-8').send(node_fs_1.default.readFileSync(file, 'utf8'));
    });
    const bind = (route, fn) => {
        router.get(route, fn(false));
        if (typeof router.head === 'function')
            router.head(route, fn(true));
    };
    bind('/responses/summary', (h) => makeSummaryHandler(deps, h));
    bind('/responses/export.csv', (h) => makeExportHandler(deps, 'csv', h));
    bind('/responses/export.json', (h) => makeExportHandler(deps, 'json', h));
}
