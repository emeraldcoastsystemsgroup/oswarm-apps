"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.VALID_EXPORT_FORMATS = exports.VALID_RENDER_STYLES = exports.VALID_RENDER_STATUSES = void 0;
exports.parseRenderExportFilters = parseRenderExportFilters;
exports.filterRenderJobs = filterRenderJobs;
exports.summarizeRenderJobs = summarizeRenderJobs;
exports.csvCell = csvCell;
exports.renderJobsToCsv = renderJobsToCsv;
exports.renderJobsToSafeJson = renderJobsToSafeJson;
exports.handleRenderSummary = handleRenderSummary;
exports.handleRenderExport = handleRenderExport;
const render_auth_1 = require("./render-auth");
const render_store_1 = require("./render-store");
const render_types_1 = require("./render-types");
exports.VALID_RENDER_STATUSES = ['done', 'failed'];
exports.VALID_RENDER_STYLES = ['my-brand', render_types_1.OPEN_SWARM_KIT.brandStyle];
exports.VALID_EXPORT_FORMATS = ['csv', 'json'];
const CSV_COLUMNS = [
    'id', 'title', 'status', 'brand_mode', 'brand_style', 'brand_name',
    'aspect', 'duration_sec', 'music', 'file_bytes', 'renderer', 'created_at', 'updated_at',
];
function dataDirOf(ctx) {
    return typeof ctx?.brandGraphicsDataDir === 'string' ? ctx.brandGraphicsDataDir : undefined;
}
/** Validate query filters for Brand Graphics render summary and export routes. */
function parseRenderExportFilters(query) {
    const statusRaw = String(query.status ?? '').trim().toLowerCase();
    if (statusRaw && !exports.VALID_RENDER_STATUSES.includes(statusRaw)) {
        return { ok: false, error: 'invalid_status' };
    }
    const aspectRaw = String(query.aspect ?? '').trim();
    if (aspectRaw && !render_types_1.ASPECT_CHOICES.includes(aspectRaw)) {
        return { ok: false, error: 'invalid_aspect' };
    }
    const styleRaw = String(query.brandStyle ?? '').trim().toLowerCase();
    if (styleRaw && !exports.VALID_RENDER_STYLES.includes(styleRaw)) {
        return { ok: false, error: 'invalid_brand_style' };
    }
    const q = String(query.q ?? '').trim().slice(0, 120);
    return {
        ok: true,
        filters: {
            status: statusRaw,
            aspect: aspectRaw,
            brandStyle: styleRaw,
            q,
        },
    };
}
/** Filter owner render jobs by status, aspect ratio, brand style, and search keyword. */
function filterRenderJobs(jobs, filters) {
    const needle = filters.q.toLowerCase();
    return jobs.filter((job) => {
        if (filters.status && job.status !== filters.status)
            return false;
        if (filters.aspect && job.aspect !== filters.aspect)
            return false;
        if (filters.brandStyle && job.brandStyle !== filters.brandStyle)
            return false;
        if (!needle)
            return true;
        const hay = `${job.title ?? ''} ${job.brief ?? ''} ${job.brandKit?.brandName ?? ''} ${job.music ?? ''} ${job.brandMode ?? ''} ${job.aspect ?? ''} ${job.status ?? ''}`.toLowerCase();
        return hay.includes(needle);
    });
}
/** Compute deterministic aggregate counts, byte total, and duration total over owner render jobs. */
function summarizeRenderJobs(jobs) {
    const byStatus = { done: 0, failed: 0 };
    const byAspect = { '16:9': 0, '9:16': 0, '1:1': 0 };
    const byBrandStyle = Object.fromEntries(exports.VALID_RENDER_STYLES.map((s) => [s, 0]));
    let totalBytes = 0;
    let totalDurationSec = 0;
    for (const job of jobs) {
        if (job.status === 'done' || job.status === 'failed')
            byStatus[job.status] += 1;
        if (job.aspect in byAspect)
            byAspect[job.aspect] += 1;
        if (job.brandStyle in byBrandStyle)
            byBrandStyle[job.brandStyle] += 1;
        totalBytes += Number.isFinite(job.fileBytes) ? Math.max(0, job.fileBytes) : 0;
        totalDurationSec += Number.isFinite(job.durationSec) ? Math.max(0, job.durationSec) : 0;
    }
    return {
        total: jobs.length,
        doneCount: byStatus.done,
        failedCount: byStatus.failed,
        totalBytes,
        totalDurationSec,
        byStatus,
        byAspect,
        byBrandStyle,
    };
}
/** Format one RFC-4180 CSV cell while neutralizing spreadsheet formula injection prefixes. */
function csvCell(value) {
    if (value === null || value === undefined)
        return '';
    let text = String(value);
    if (/^[\s]*[=+\-@\t\r]/.test(text))
        text = `'${text}`;
    if (/[",\r\n]/.test(text))
        return `"${text.replace(/"/g, '""')}"`;
    return text;
}
function renderRowToCsvLine(job) {
    const values = {
        id: job.id ?? '',
        title: job.title ?? '',
        status: job.status ?? '',
        brand_mode: job.brandMode ?? '',
        brand_style: job.brandStyle ?? '',
        brand_name: job.brandKit?.brandName ?? '',
        aspect: job.aspect ?? '',
        duration_sec: job.durationSec ?? 0,
        music: job.music ?? '',
        file_bytes: job.fileBytes ?? 0,
        renderer: job.renderer ?? '',
        created_at: job.createdAt ?? '',
        updated_at: job.updatedAt ?? '',
    };
    return CSV_COLUMNS.map((col) => csvCell(values[col])).join(',');
}
/** Serialize owner render records to RFC-4180 CRLF CSV. */
function renderJobsToCsv(jobs) {
    const header = CSV_COLUMNS.join(',');
    return `${[header, ...jobs.map(renderRowToCsvLine)].join('\r\n')}\r\n`;
}
/** Build a credential-free JSON export document over owner render records. */
function renderJobsToSafeJson(jobs, filters, summary, exportedAt = new Date().toISOString()) {
    return {
        schema: 'brand-graphics-renders-export/1',
        exportedAt,
        filters,
        summary,
        renders: jobs.map((job) => ({
            id: job.id,
            title: job.title,
            status: job.status,
            brandMode: job.brandMode,
            brandStyle: job.brandStyle,
            brandName: job.brandKit?.brandName ?? '',
            aspect: job.aspect,
            width: job.width,
            height: job.height,
            durationSec: job.durationSec,
            music: job.music,
            format: job.format,
            fileName: job.fileName,
            fileBytes: job.fileBytes,
            renderer: job.renderer,
            createdAt: job.createdAt,
            updatedAt: job.updatedAt,
        })),
    };
}
/** Handle GET/HEAD /api/brand-graphics/render-summary for the authenticated owner. */
async function handleRenderSummary(ctx, req, res) {
    const owner = await (0, render_auth_1.requireRenderOwner)(ctx, req, ['app.open', 'legacy.read']);
    const parsed = parseRenderExportFilters(req.query);
    if (!parsed.ok)
        throw new render_types_1.RenderError(400, parsed.error, `Unsupported filter value (${parsed.error}).`);
    const jobs = filterRenderJobs((0, render_store_1.listRenderJobs)(owner, dataDirOf(ctx)), parsed.filters);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.json({ ok: true, filters: parsed.filters, summary: summarizeRenderJobs(jobs), jobs });
}
/** Handle GET/HEAD /api/brand-graphics/render-export?format=csv|json for the authenticated owner. */
async function handleRenderExport(ctx, req, res) {
    const owner = await (0, render_auth_1.requireRenderOwner)(ctx, req, ['app.open', 'legacy.read']);
    const formatRaw = String(req.query.format ?? 'csv').trim().toLowerCase() || 'csv';
    if (!exports.VALID_EXPORT_FORMATS.includes(formatRaw)) {
        throw new render_types_1.RenderError(400, 'invalid_format', 'Export format must be csv or json.');
    }
    const parsed = parseRenderExportFilters(req.query);
    if (!parsed.ok)
        throw new render_types_1.RenderError(400, parsed.error, `Unsupported filter value (${parsed.error}).`);
    const jobs = filterRenderJobs((0, render_store_1.listRenderJobs)(owner, dataDirOf(ctx)), parsed.filters);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (formatRaw === 'json') {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="brand-graphics-renders.json"');
        res.send(`${JSON.stringify(renderJobsToSafeJson(jobs, parsed.filters, summarizeRenderJobs(jobs)), null, 2)}\n`);
        return;
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="brand-graphics-renders.csv"');
    res.send(renderJobsToCsv(jobs));
}
