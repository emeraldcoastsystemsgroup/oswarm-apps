"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CALLER_OVERRIDE_HEADERS = exports.VALID_SEVERITIES = exports.VALID_INVESTIGATION_STATES = void 0;
exports.hasCallerOverrideHeader = hasCallerOverrideHeader;
exports.assertNoCallerOverride = assertNoCallerOverride;
exports.scrubSecretText = scrubSecretText;
exports.parseInvestigationExportFilters = parseInvestigationExportFilters;
exports.projectInvestigationRow = projectInvestigationRow;
exports.filterInvestigationRows = filterInvestigationRows;
exports.summarizeInvestigations = summarizeInvestigations;
exports.csvCell = csvCell;
exports.mdCell = mdCell;
exports.investigationsToCsv = investigationsToCsv;
exports.investigationsToMarkdown = investigationsToMarkdown;
exports.loadFilteredInvestigations = loadFilteredInvestigations;
exports.registerInvestigationExportRoutes = registerInvestigationExportRoutes;
const investigations_1 = require("./investigations");
exports.VALID_INVESTIGATION_STATES = [
    'creating', 'queued', 'running', 'awaiting_approval', 'blocked', 'done', 'failed', 'cancelled', 'deduped',
];
exports.VALID_SEVERITIES = ['critical', 'warning', 'info'];
exports.CALLER_OVERRIDE_HEADERS = [
    'x-caller-id',
    'x-tenant-id',
    'x-oshal-user',
    'x-oshal-subject',
    'x-user-id',
    'x-forwarded-user',
    'x-remote-user',
    'x-impersonate-user',
    'x-act-as',
];
const ALLOWED_QUERY_KEYS = new Set(['state', 'severity', 'q']);
const CONTROL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const FORMULA_LEAD_RE = /^[\u0000-\u0020\u00A0\u1680\u2000-\u200D\u2028\u2029\u202F\u205F\u3000\uFEFF]*[=+\-@\t\r\n]/;
const SECRET_RE = /\b(bearer\s+[a-z0-9._~+/=-]{8,}|(?:api[_-]?key|token|secret|password)\s*[:=]\s*[^\s,;]+)/gi;
const CSV_COLUMNS = [
    'investigation_id', 'ticket_id', 'state', 'ticket_status', 'alert_type',
    'severity', 'environment', 'resource_kind', 'resource_id', 'created_at', 'execution_authorized',
];
function fail(status, message) {
    throw Object.assign(new Error(message), { status });
}
/** @description Detect any non-empty caller-identity override header. */
function hasCallerOverrideHeader(headers) {
    if (!headers || typeof headers !== 'object')
        return false;
    for (const [key, raw] of Object.entries(headers)) {
        if (!exports.CALLER_OVERRIDE_HEADERS.includes(key.toLowerCase()))
            continue;
        const value = Array.isArray(raw) ? raw.join(',') : String(raw ?? '');
        if (value.trim().length > 0)
            return true;
    }
    return false;
}
/** @description Refuse caller-identity override headers fail-closed with 403. */
function assertNoCallerOverride(headers) {
    if (hasCallerOverrideHeader(headers))
        fail(403, 'caller_override_refused');
}
/** @description Strip C0 control bytes and redact accidental credential fragments. */
function scrubSecretText(value) {
    const raw = value === null || value === undefined ? '' : String(value);
    return raw.replace(CONTROL_RE, '').replace(SECRET_RE, '[REDACTED]');
}
function scalarQuery(raw, field) {
    if (raw === undefined || raw === null)
        return '';
    if (typeof raw !== 'string')
        fail(400, `${field} must be a single string.`);
    return raw.trim();
}
/** @description Parse and validate Operations investigation export filter parameters strictly. */
function parseInvestigationExportFilters(query) {
    const src = query && typeof query === 'object' && !Array.isArray(query) ? query : {};
    for (const key of Object.keys(src)) {
        if (!ALLOWED_QUERY_KEYS.has(key))
            fail(400, `unsupported parameter: ${key}.`);
    }
    const rawState = scalarQuery(src.state, 'state').toLowerCase();
    const rawSeverity = scalarQuery(src.severity, 'severity').toLowerCase();
    const q = scalarQuery(src.q, 'q');
    if (q.length > 120)
        fail(400, 'q must be 120 characters or fewer.');
    let state = null;
    if (rawState && rawState !== 'all') {
        if (!exports.VALID_INVESTIGATION_STATES.includes(rawState)) {
            fail(400, `state must be one of: ${exports.VALID_INVESTIGATION_STATES.join(', ')}.`);
        }
        state = rawState;
    }
    let severity = null;
    if (rawSeverity && rawSeverity !== 'all') {
        if (!exports.VALID_SEVERITIES.includes(rawSeverity)) {
            fail(400, `severity must be one of: ${exports.VALID_SEVERITIES.join(', ')}.`);
        }
        severity = rawSeverity;
    }
    return { state, severity, q };
}
/** @description Project one owner-scoped investigation record into bounded non-secret export fields. */
function projectInvestigationRow(item) {
    const ticket = item.ticket && typeof item.ticket === 'object' ? item.ticket : null;
    const alert = item.alert && typeof item.alert === 'object' ? item.alert : null;
    const resource = alert?.resource && typeof alert.resource === 'object' ? alert.resource : null;
    const ticketStatus = typeof ticket?.status === 'string' ? scrubSecretText(ticket.status) : '';
    const state = ticketStatus || (typeof item.state === 'string' ? scrubSecretText(item.state) : 'unknown');
    return {
        investigationId: scrubSecretText(item.id ?? ''),
        ticketId: scrubSecretText(item.ticketId ?? ''),
        state,
        ticketStatus: ticketStatus || (item.ticketUnavailable ? 'unavailable' : ''),
        ticketUnavailable: item.ticketUnavailable === true,
        alertType: typeof alert?.alertType === 'string' ? scrubSecretText(alert.alertType) : '',
        severity: typeof alert?.severity === 'string' ? scrubSecretText(alert.severity).toLowerCase() : '',
        environment: typeof alert?.environment === 'string' ? scrubSecretText(alert.environment) : '',
        resourceKind: typeof resource?.kind === 'string' ? scrubSecretText(resource.kind) : '',
        resourceId: typeof resource?.id === 'string' ? scrubSecretText(resource.id) : '',
        createdAt: typeof item.createdAt === 'string' ? scrubSecretText(item.createdAt) : '',
        executionAuthorized: false,
    };
}
/** @description Filter projected investigation rows by state, severity, and free-text query. */
function filterInvestigationRows(rows, filters) {
    const needle = filters.q.toLowerCase();
    return rows.filter((row) => {
        if (filters.state && row.state.toLowerCase() !== filters.state && row.ticketStatus.toLowerCase() !== filters.state)
            return false;
        if (filters.severity && row.severity.toLowerCase() !== filters.severity)
            return false;
        if (!needle)
            return true;
        const hay = `${row.investigationId} ${row.ticketId} ${row.state} ${row.alertType} ${row.severity} ${row.environment} ${row.resourceKind} ${row.resourceId}`.toLowerCase();
        return hay.includes(needle);
    });
}
/** @description Summarize owner-scoped investigations across states and severities. */
function summarizeInvestigations(allRows, filteredRows, truncated) {
    const byState = {};
    const bySeverity = {};
    let unavailableTicketCount = 0;
    for (const row of allRows) {
        const sKey = row.state || 'unknown';
        byState[sKey] = (byState[sKey] || 0) + 1;
        const sevKey = row.severity || 'unspecified';
        bySeverity[sevKey] = (bySeverity[sevKey] || 0) + 1;
        if (row.ticketUnavailable)
            unavailableTicketCount += 1;
    }
    return {
        total: allRows.length,
        filteredCount: filteredRows.length,
        truncated,
        byState,
        bySeverity,
        unavailableTicketCount,
        executionAuthorized: false,
    };
}
/** @description Escape one RFC-4180 CSV cell with leading-whitespace/NUL/NBSP/ZWSP/BOM formula neutralization. */
function csvCell(value) {
    const cleaned = scrubSecretText(value).replace(/\r\n|\r|\n/g, ' ');
    const safe = FORMULA_LEAD_RE.test(cleaned) ? `'${cleaned}` : cleaned;
    return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}
/** @description Escape one Markdown table cell cleanly. */
function mdCell(value) {
    return scrubSecretText(value)
        .replace(/\r\n|\r|\n/g, ' ')
        .replace(/\\/g, '\\\\')
        .replace(/\|/g, '\\|')
        .replace(/`/g, '\\`')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .trim();
}
/** @description Serialize filtered investigation records into formula-safe CRLF RFC-4180 CSV. */
function investigationsToCsv(rows) {
    const lines = [CSV_COLUMNS.join(',')];
    for (const row of rows) {
        lines.push([
            row.investigationId,
            row.ticketId,
            row.state,
            row.ticketStatus,
            row.alertType,
            row.severity,
            row.environment,
            row.resourceKind,
            row.resourceId,
            row.createdAt,
            'false',
        ].map(csvCell).join(','));
    }
    return `${lines.join('\r\n')}\r\n`;
}
/** @description Serialize filtered investigation records and summary into Markdown. */
function investigationsToMarkdown(summary, rows, filters) {
    const lines = [
        '# Intelligent Operations Investigations Export',
        '',
        `- Filter: state=${mdCell(filters.state || 'all')}, severity=${mdCell(filters.severity || 'all')}, q=${mdCell(filters.q || '(none)')}`,
        `- Totals: ${summary.total} total, ${summary.filteredCount} matched, executionAuthorized=false`,
        '',
        '| Investigation | Ticket | State | Severity | Alert Type | Environment | Resource | Created At |',
        '|---|---|---|---|---|---|---|---|',
    ];
    if (!rows.length) {
        lines.push('| (none) | - | - | - | - | - | - | - |');
    }
    else {
        for (const row of rows) {
            const resource = [row.resourceKind, row.resourceId].filter(Boolean).join(':');
            lines.push(`| ${mdCell(row.investigationId)} | ${mdCell(row.ticketId)} | ${mdCell(row.state)} | ${mdCell(row.severity || '—')} `
                + `| ${mdCell(row.alertType)} | ${mdCell(row.environment)} | ${mdCell(resource || '—')} | ${mdCell(row.createdAt || '—')} |`);
        }
    }
    return `${lines.join('\n')}\n`;
}
/** @description Load, filter, and summarize the verified caller's own investigation records. */
async function loadFilteredInvestigations(ctx, owner, query) {
    const filters = parseInvestigationExportFilters(query || {});
    const page = await (0, investigations_1.investigationRecords)(ctx, owner);
    const allRows = (Array.isArray(page.items) ? page.items : []).map((item) => projectInvestigationRow(item));
    const rows = filterInvestigationRows(allRows, filters);
    const summary = summarizeInvestigations(allRows, rows, page.truncated === true);
    return { summary, rows, filters };
}
function sendExportResponse(res, opts) {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', opts.contentType);
    if (opts.filename)
        res.setHeader('Content-Disposition', `attachment; filename="${opts.filename}"`);
    res.setHeader('Content-Length', String(Buffer.byteLength(opts.body, 'utf8')));
    if (opts.headOnly) {
        res.status(200).end();
        return;
    }
    res.status(200).send(opts.body);
}
async function runExportEndpoint(ctx, req, res, format, headOnly) {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    assertNoCallerOverride(req.headers);
    const sub = req.oidc?.user?.sub;
    const out = await loadFilteredInvestigations(ctx, sub, (req.query || {}));
    if (format === 'summary') {
        const body = JSON.stringify({ ...out.summary, filters: out.filters, items: out.rows });
        sendExportResponse(res, { contentType: 'application/json; charset=utf-8', body, headOnly });
        return;
    }
    if (format === 'csv') {
        sendExportResponse(res, {
            contentType: 'text/csv; charset=utf-8',
            filename: 'intelligent-operations-investigations.csv',
            body: investigationsToCsv(out.rows),
            headOnly,
        });
        return;
    }
    if (format === 'md') {
        sendExportResponse(res, {
            contentType: 'text/markdown; charset=utf-8',
            filename: 'intelligent-operations-investigations.md',
            body: investigationsToMarkdown(out.summary, out.rows, out.filters),
            headOnly,
        });
        return;
    }
    const body = `${JSON.stringify({ ...out.summary, filters: out.filters, items: out.rows }, null, 2)}\n`;
    sendExportResponse(res, {
        contentType: 'application/json; charset=utf-8',
        filename: 'intelligent-operations-investigations.json',
        body,
        headOnly,
    });
}
/** @description Register GET and HEAD investigation summary and CSV/JSON/Markdown export endpoints. */
function registerInvestigationExportRoutes(router, ctx, handle) {
    for (const [routePath, format] of [
        ['/investigations/summary', 'summary'],
        ['/investigations/export.csv', 'csv'],
        ['/investigations/export.json', 'json'],
        ['/investigations/export.md', 'md'],
    ]) {
        router.get(routePath, handle(async (req, res) => runExportEndpoint(ctx, req, res, format, false)));
        router.head(routePath, handle(async (req, res) => runExportEndpoint(ctx, req, res, format, true)));
    }
}
