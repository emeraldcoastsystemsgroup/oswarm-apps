"use strict";
/**
 * -----------------------------------------------------------------------------
 * @module portrait-export
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.csvCell = csvCell;
exports.formatIso = formatIso;
exports.parseCost = parseCost;
exports.parsePortraitExportFilter = parsePortraitExportFilter;
exports.sortPortraits = sortPortraits;
exports.filterPortraits = filterPortraits;
exports.summarizePortraits = summarizePortraits;
exports.portraitsToCsv = portraitsToCsv;
exports.buildPortraitsJsonExport = buildPortraitsJsonExport;
const FORMULA_LEAD = /^[\s\u0000-\u001f]*[=+\-@\t\r]/;
const ALLOWED_KEYS = new Set(['mode', 'status', 'sort', 'q']);
const VALID_MODES = new Set(['', 'professional', 'character', 'group']);
const VALID_STATUSES = new Set(['', 'done', 'failed', 'queued', 'generating']);
const VALID_SORTS = new Set(['newest', 'oldest', 'title', 'cost_desc']);
/** Escape a CSV text cell per RFC 4180 and neutralize spreadsheet formula triggers. */
function csvCell(value) {
    let text = value === null || value === undefined ? '' : String(value);
    if (FORMULA_LEAD.test(text))
        text = `'${text}`;
    if (/[",\r\n]/.test(text))
        return `"${text.replace(/"/g, '""')}"`;
    return text;
}
/** Format a timestamp safely as ISO-8601. */
function formatIso(value) {
    if (!value)
        return '';
    if (value instanceof Date)
        return Number.isFinite(value.getTime()) ? value.toISOString() : '';
    const dt = new Date(String(value));
    return Number.isFinite(dt.getTime()) ? dt.toISOString() : String(value);
}
/** Parse a finite non-negative cost value when present, else null. */
function parseCost(value) {
    if (value === null || value === undefined || String(value).trim() === '')
        return null;
    const n = Number(value);
    return Number.isFinite(n) && n >= 0 ? Math.round(n * 1_000_000) / 1_000_000 : null;
}
/** Validate query parameters for read-only gallery export routes. */
function parsePortraitExportFilter(query) {
    const src = query && typeof query === 'object' ? query : {};
    for (const key of Object.keys(src)) {
        if (!ALLOWED_KEYS.has(key)) {
            return { ok: false, error: 'invalid_portrait_filter', message: `Unsupported filter parameter: ${key}` };
        }
        if (Array.isArray(src[key]) || (src[key] !== undefined && src[key] !== null && typeof src[key] !== 'string')) {
            return { ok: false, error: 'invalid_portrait_filter', message: `Filter ${key} must be a single string value.` };
        }
    }
    const mode = String(src.mode || '').trim().toLowerCase();
    if (!VALID_MODES.has(mode)) {
        return { ok: false, error: 'invalid_portrait_filter', message: 'mode must be professional, character, or group.' };
    }
    const status = String(src.status || '').trim().toLowerCase();
    if (!VALID_STATUSES.has(status)) {
        return { ok: false, error: 'invalid_portrait_filter', message: 'status must be done, failed, queued, or generating.' };
    }
    const sort = String(src.sort || 'newest').trim().toLowerCase() || 'newest';
    if (!VALID_SORTS.has(sort)) {
        return { ok: false, error: 'invalid_portrait_filter', message: 'sort must be newest, oldest, title, or cost_desc.' };
    }
    const q = String(src.q || '').trim();
    if (q.length > 120) {
        return { ok: false, error: 'invalid_portrait_filter', message: 'q must be 120 characters or fewer.' };
    }
    return { ok: true, mode: mode, status: status, sort: sort, q };
}
/** Deterministically sort portrait rows by newest, oldest, title, or highest known cost. */
function sortPortraits(rows, sort = 'newest') {
    const copy = [...rows];
    const byId = (a, b) => String(a.portrait_id || '').localeCompare(String(b.portrait_id || ''));
    if (sort === 'oldest') {
        copy.sort((a, b) => formatIso(a.created_at).localeCompare(formatIso(b.created_at)) || String(a.title || '').localeCompare(String(b.title || '')) || byId(a, b));
    }
    else if (sort === 'title') {
        copy.sort((a, b) => String(a.title || '').localeCompare(String(b.title || '')) || formatIso(b.created_at).localeCompare(formatIso(a.created_at)) || byId(a, b));
    }
    else if (sort === 'cost_desc') {
        copy.sort((a, b) => (parseCost(b.cost_usd) ?? -1) - (parseCost(a.cost_usd) ?? -1) || formatIso(b.created_at).localeCompare(formatIso(a.created_at)) || byId(a, b));
    }
    else {
        copy.sort((a, b) => formatIso(b.created_at).localeCompare(formatIso(a.created_at)) || String(a.title || '').localeCompare(String(b.title || '')) || byId(a, b));
    }
    return copy;
}
/** Filter portrait rows by mode, status, and case-insensitive substring q across title, style, mode, and model. */
function filterPortraits(rows, filter) {
    const mode = String(filter.mode || '').trim().toLowerCase();
    const status = String(filter.status || '').trim().toLowerCase();
    const q = String(filter.q || '').trim().toLowerCase();
    return rows.filter((row) => {
        if (mode && String(row.mode || '').trim().toLowerCase() !== mode)
            return false;
        if (status && String(row.status || '').trim().toLowerCase() !== status)
            return false;
        if (!q)
            return true;
        const hay = [row.title, row.style, row.mode, row.model, row.status].map((v) => String(v || '').toLowerCase()).join(' ');
        return hay.includes(q);
    });
}
/** Summarize portrait counts and known vendor costs honestly without inventing missing costs. */
function summarizePortraits(rows) {
    let done = 0;
    let failed = 0;
    let pending = 0;
    const byMode = { professional: 0, character: 0, group: 0 };
    let knownCostCount = 0;
    let totalCost = 0;
    for (const row of rows) {
        const st = String(row.status || '').toLowerCase();
        if (st === 'done')
            done += 1;
        else if (st === 'failed')
            failed += 1;
        else
            pending += 1;
        const m = String(row.mode || '').toLowerCase();
        if (m === 'professional' || m === 'character' || m === 'group')
            byMode[m] += 1;
        const cost = parseCost(row.cost_usd);
        if (cost !== null) {
            knownCostCount += 1;
            totalCost += cost;
        }
    }
    return {
        total: rows.length,
        done,
        failed,
        pending,
        byMode,
        knownCostCount,
        totalCostUsd: knownCostCount > 0 ? Math.round(totalCost * 10000) / 10000 : null,
    };
}
/** Format portraits as formula-safe RFC 4180 CSV with clean numeric subject/cost columns and zero filesystem paths. */
function portraitsToCsv(rows) {
    const lines = ['Created At,Title,Mode,Style,Status,Subjects,Model,Cost USD,Image Path'];
    for (const row of rows) {
        const cost = parseCost(row.cost_usd);
        const subj = Number.isInteger(Number(row.subjects)) && Number(row.subjects) > 0 ? String(Number(row.subjects)) : '';
        const imgPath = row.status === 'done' && row.portrait_id
            ? `/api/portrait-studio/portraits/${encodeURIComponent(String(row.portrait_id))}/image`
            : '';
        lines.push([
            csvCell(formatIso(row.created_at)),
            csvCell(row.title || ''),
            csvCell(row.mode || ''),
            csvCell(row.style || ''),
            csvCell(row.status || ''),
            subj,
            csvCell(row.model || ''),
            cost === null ? '' : cost.toFixed(4),
            csvCell(imgPath),
        ].join(','));
    }
    return `${lines.join('\r\n')}\r\n`;
}
/** Build a strictly allowlisted, filesystem-path-free and secret-free JSON gallery export. */
function buildPortraitsJsonExport(rows, filter, exportedAt) {
    return {
        exportedAt: exportedAt || new Date().toISOString(),
        filter: { mode: filter.mode, status: filter.status, sort: filter.sort || 'newest', q: filter.q },
        summary: summarizePortraits(rows),
        portraits: rows.map((row) => ({
            portraitId: String(row.portrait_id || ''),
            title: String(row.title || ''),
            mode: String(row.mode || ''),
            style: String(row.style || ''),
            status: String(row.status || ''),
            subjects: Number.isInteger(Number(row.subjects)) && Number(row.subjects) > 0 ? Number(row.subjects) : null,
            model: row.model ? String(row.model) : null,
            costUsd: parseCost(row.cost_usd),
            hasSource: Boolean(row.has_source),
            createdAt: formatIso(row.created_at) || null,
            imageUrl: row.status === 'done' && row.portrait_id
                ? `/api/portrait-studio/portraits/${encodeURIComponent(String(row.portrait_id))}/image`
                : null,
        })),
    };
}
