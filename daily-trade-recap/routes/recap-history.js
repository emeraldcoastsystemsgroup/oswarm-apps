"use strict";
/**
 * -----------------------------------------------------------------------------
 * @module recap-history
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.CALLER_OVERRIDE_HEADERS = exports.HISTORY_MAX_DAYS = void 0;
exports.hasCallerOverrideHeader = hasCallerOverrideHeader;
exports.parseHistoryFilters = parseHistoryFilters;
exports.summarizeRecapHistory = summarizeRecapHistory;
exports.applyHistoryFilters = applyHistoryFilters;
exports.csvCell = csvCell;
exports.mdCell = mdCell;
exports.historyToCsv = historyToCsv;
exports.historyToMarkdown = historyToMarkdown;
exports.registerRecapHistoryRoutes = registerRecapHistoryRoutes;
exports.HISTORY_MAX_DAYS = 90;
const ISO_DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DAYS = exports.HISTORY_MAX_DAYS;
const MAX_SPAN_DAYS = 180;
const MAX_QUERY_LEN = 120;
const ALLOWED_KEYS = new Set(['days', 'from', 'to', 'status', 'q']);
const FORMULA_LEAD = /^(?:[\s\u00a0\u200b\ufeff]*[=+\-@]|[\t\r])/;
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;
const ET_NOW = "($2::timestamptz AT TIME ZONE 'America/New_York')::date";
const REPORT_FILTER = "j.kind='report' AND j.source='daily-report'";
exports.CALLER_OVERRIDE_HEADERS = Object.freeze([
    'x-user-id',
    'x-forwarded-user',
    'x-remote-user',
    'x-auth-user',
    'x-oshal-user',
    'x-oshal-user-id',
    'x-oshal-actor',
    'x-oshal-tenant',
    'x-oshal-tenant-id',
    'x-tenant-id',
    'x-actor-id',
    'x-impersonate-user',
    'x-caller-id',
]);
const OVERRIDE_HEADER_SET = new Set(exports.CALLER_OVERRIDE_HEADERS);
function hasCallerOverrideHeader(headers) {
    if (!headers || typeof headers !== 'object')
        return false;
    for (const key of Object.keys(headers)) {
        if (OVERRIDE_HEADER_SET.has(key.toLowerCase()) && headers[key] != null)
            return true;
    }
    return false;
}
function badQuery(code) {
    return Object.assign(new Error(code), { status: 400 });
}
function scalarParam(query, key) {
    const val = query[key];
    if (val === undefined || val === null)
        return undefined;
    if (typeof val !== 'string')
        throw badQuery(`invalid_${key}`);
    return val;
}
function clipText(value, cap = 400) {
    return String(value ?? '').replace(CONTROL, '').replace(/\s+/g, ' ').trim().slice(0, cap);
}
function isoInstant(value) {
    if (value == null || value === '')
        return null;
    const d = new Date(String(value));
    return Number.isFinite(d.getTime()) ? d.toISOString() : null;
}
function parseIsoDay(raw, field) {
    if (raw == null || raw.trim() === '')
        return null;
    const text = raw.trim();
    if (!ISO_DAY_RE.test(text))
        throw badQuery(`invalid_${field}`);
    const parsed = new Date(`${text}T00:00:00Z`);
    if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== text) {
        throw badQuery(`invalid_${field}`);
    }
    return text;
}
function daysBetween(fromDay, toDay) {
    const a = Date.parse(`${fromDay}T00:00:00Z`);
    const b = Date.parse(`${toDay}T00:00:00Z`);
    return Math.round((b - a) / 86_400_000);
}
function parseHistoryFilters(query) {
    if (query !== undefined && query !== null && (typeof query !== 'object' || Array.isArray(query))) {
        throw badQuery('invalid_query');
    }
    const raw = query && typeof query === 'object' ? query : {};
    for (const key of Object.keys(raw)) {
        if (!ALLOWED_KEYS.has(key))
            throw badQuery(`unsupported_param_${key}`);
    }
    const rawDays = scalarParam(raw, 'days');
    let days = 30;
    if (rawDays !== undefined && rawDays.trim() !== '') {
        const n = Number(rawDays.trim());
        if (!Number.isInteger(n) || n < 1 || n > MAX_DAYS)
            throw badQuery('invalid_days');
        days = n;
    }
    const from = parseIsoDay(scalarParam(raw, 'from'), 'from');
    const to = parseIsoDay(scalarParam(raw, 'to'), 'to');
    if (from && to) {
        const span = daysBetween(from, to);
        if (span < 0 || span > MAX_SPAN_DAYS)
            throw badQuery('invalid_date_range');
    }
    const rawStatus = (scalarParam(raw, 'status') ?? 'all').trim().toLowerCase();
    if (rawStatus !== 'all' && rawStatus !== 'recorded' && rawStatus !== 'missed') {
        throw badQuery('invalid_status');
    }
    const q = clipText(scalarParam(raw, 'q') ?? '', MAX_QUERY_LEN);
    return { days, from, to, status: rawStatus, q };
}
function summarizeRecapHistory(sessions) {
    const totalSessions = sessions.length;
    let recordedCount = 0;
    let missedCount = 0;
    let currentRecordedStreak = 0;
    let streakOpen = true;
    let longestRecordedStreak = 0;
    let activeRun = 0;
    let latestRecapAt = null;
    for (const row of sessions) {
        if (row.status === 'recorded') {
            recordedCount += 1;
            activeRun += 1;
            if (activeRun > longestRecordedStreak)
                longestRecordedStreak = activeRun;
            if (streakOpen)
                currentRecordedStreak += 1;
            if (row.recapAt && (!latestRecapAt || row.recapAt > latestRecapAt))
                latestRecapAt = row.recapAt;
        }
        else {
            missedCount += 1;
            streakOpen = false;
            activeRun = 0;
        }
    }
    const coveragePct = totalSessions === 0 ? null : Math.round((recordedCount / totalSessions) * 1000) / 10;
    return { totalSessions, recordedCount, missedCount, coveragePct, currentRecordedStreak, longestRecordedStreak, latestRecapAt };
}
function applyHistoryFilters(sessions, filters) {
    const needle = filters.q.toLowerCase();
    return sessions.filter((row) => {
        if (filters.status !== 'all' && row.status !== filters.status)
            return false;
        if (!needle)
            return true;
        return row.sessionDay.toLowerCase().includes(needle)
            || row.status.includes(needle)
            || row.summary.toLowerCase().includes(needle);
    });
}
function csvCell(value) {
    const raw = String(value ?? '').replace(CONTROL, '').replace(/\r\n|\r|\n/g, ' ');
    const safe = FORMULA_LEAD.test(raw) ? `'${raw}` : raw;
    return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}
function mdCell(value) {
    return String(value ?? '')
        .replace(CONTROL, '')
        .replace(/\r\n|\r|\n/g, ' ')
        .replace(/\\/g, '\\\\')
        .replace(/\|/g, '\\|')
        .replace(/`/g, '\\`')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .trim();
}
function historyToCsv(sessions) {
    const header = ['session_day', 'status', 'recap_at', 'summary'].join(',');
    const lines = sessions.map((row) => [
        csvCell(row.sessionDay),
        csvCell(row.status),
        csvCell(row.recapAt ?? ''),
        csvCell(row.summary),
    ].join(','));
    return [header, ...lines].join('\r\n') + '\r\n';
}
function historyToMarkdown(summary, sessions, filters) {
    const cov = summary.coveragePct === null ? '—' : `${summary.coveragePct}%`;
    const lines = [
        '# Daily Trade Recap History',
        '',
        `- Filter: days=${filters.days}, status=${mdCell(filters.status)}, q=${mdCell(filters.q || '(none)')}`,
        `- Coverage: ${cov} (${summary.recordedCount}/${summary.totalSessions} recorded, ${summary.missedCount} missed, streak ${summary.currentRecordedStreak}d / best ${summary.longestRecordedStreak}d)`,
        '',
        '| Session Day | Status | Recorded At | Summary |',
        '|---|---|---|---|',
    ];
    if (!sessions.length) {
        lines.push('| (none) | - | - | - |');
    }
    else {
        for (const row of sessions) {
            lines.push(`| ${mdCell(row.sessionDay)} | ${mdCell(row.status)} | ${mdCell(row.recapAt ?? '—')} | ${mdCell(row.summary)} |`);
        }
    }
    return `${lines.join('\n')}\n`;
}
function ownerSubject(req) {
    const oidc = req.oidc;
    const sub = oidc?.user?.sub || oidc?.user?.oid;
    if (!sub || oidc?.isAuthenticated?.() !== true)
        return null;
    return String(sub);
}
function buildHistoryQuery(filters, sub, now) {
    const values = [sub, now];
    const clauses = [`et_day < ${ET_NOW}`];
    if (filters.from) {
        values.push(filters.from);
        clauses.push(`et_day >= $${values.length}::date`);
    }
    if (filters.to) {
        values.push(filters.to);
        clauses.push(`et_day <= $${values.length}::date`);
    }
    if (!filters.from && !filters.to) {
        values.push(filters.days);
        clauses.push(`et_day > (${ET_NOW} - $${values.length}::int)`);
    }
    const whereWindow = clauses.join(' AND ');
    const text = `SELECT to_char(e.et_day,'YYYY-MM-DD') AS session_day,`
        + ` (SELECT max(j.created_at) FROM oshal_trading_strategy_journal j WHERE j.user_sub = $1 AND ${REPORT_FILTER} AND j.et_day = e.et_day) AS recap_at,`
        + ` (SELECT left(j.summary,400) FROM oshal_trading_strategy_journal j WHERE j.user_sub = $1 AND ${REPORT_FILTER} AND j.et_day = e.et_day AND j.created_at IS NOT NULL ORDER BY j.created_at DESC, j.summary DESC LIMIT 1) AS recap_summary`
        + ` FROM (SELECT DISTINCT et_day FROM oshal_trading_daily_equity WHERE user_sub = $1 AND ${whereWindow}) e`
        + ` ORDER BY e.et_day DESC LIMIT ${MAX_SPAN_DAYS}`;
    return { text, values };
}
async function loadRecapHistory(ctx, sub, filters, now) {
    const { text, values } = buildHistoryQuery(filters, sub, now);
    const res = await ctx.pool.query({ text, values, query_timeout: 2000 });
    return (res.rows || []).map((row) => {
        const recapAt = isoInstant(row.recap_at);
        return {
            sessionDay: clipText(row.session_day, 10),
            status: recapAt ? 'recorded' : 'missed',
            recapAt,
            summary: recapAt ? clipText(row.recap_summary, 400) : '',
        };
    });
}
function sendSerialized(res, opts) {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', opts.contentType);
    if (opts.filename)
        res.setHeader('Content-Disposition', `attachment; filename="${opts.filename}"`);
    res.setHeader('Content-Length', String(Buffer.byteLength(opts.body, 'utf8')));
    if (opts.headOnly) {
        if (typeof res.end === 'function') {
            res.status(200).end();
            return;
        }
        res.status(200).send('');
        return;
    }
    if (opts.jsonObject !== undefined && !opts.filename) {
        res.status(200).json(opts.jsonObject);
        return;
    }
    res.status(200).send(opts.body);
}
function formatReadOutcome(format, filters, allSessions, filtered, asOf) {
    const summary = summarizeRecapHistory(allSessions);
    const filteredSummary = summarizeRecapHistory(filtered);
    if (format === 'csv') {
        return { contentType: 'text/csv; charset=utf-8', filename: 'daily-trade-recap-history.csv', body: historyToCsv(filtered) };
    }
    if (format === 'md') {
        return { contentType: 'text/markdown; charset=utf-8', filename: 'daily-trade-recap-history.md', body: historyToMarkdown(summary, filtered, filters) };
    }
    if (format === 'json') {
        const payload = { schema: 'daily-trade-recap.history.v1', filters, summary, filteredSummary, sessions: filtered, asOf };
        return { contentType: 'application/json; charset=utf-8', filename: 'daily-trade-recap-history.json', body: `${JSON.stringify(payload, null, 2)}\n` };
    }
    if (format === 'summary') {
        const payload = { schema: 'daily-trade-recap.summary.v1', filters, summary, filteredSummary, matchedSessions: filtered.length, asOf };
        return { contentType: 'application/json; charset=utf-8', body: JSON.stringify(payload), jsonObject: payload };
    }
    const payload = { filters, summary, filteredSummary, sessions: filtered, asOf };
    return { contentType: 'application/json; charset=utf-8', body: JSON.stringify(payload), jsonObject: payload };
}
async function handleHistoryRead(ctx, req, res, format, forceHead) {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (hasCallerOverrideHeader(req.headers)) {
        res.status(403).json({ error: 'caller_override_refused' });
        return;
    }
    const sub = ownerSubject(req);
    if (!sub) {
        res.status(401).json({ error: 'not_authenticated' });
        return;
    }
    let filters;
    try {
        filters = parseHistoryFilters((req.query || {}));
    }
    catch (err) {
        res.status(err?.status || 400).json({ error: String(err?.message || 'invalid_query') });
        return;
    }
    const now = new Date();
    let allSessions;
    try {
        allSessions = await loadRecapHistory(ctx, sub, filters, now);
    }
    catch {
        res.status(503).json({ error: 'history_unavailable' });
        return;
    }
    const filtered = applyHistoryFilters(allSessions, filters);
    const outcome = formatReadOutcome(format, filters, allSessions, filtered, now.toISOString());
    sendSerialized(res, { ...outcome, headOnly: forceHead || req.method === 'HEAD' });
}
function registerRecapHistoryRoutes(router, ctx) {
    const routes = [
        ['/history', 'history'],
        ['/summary', 'summary'],
        ['/export.csv', 'csv'],
        ['/export.json', 'json'],
        ['/export.md', 'md'],
    ];
    for (const [routePath, format] of routes) {
        router.get(routePath, (req, res) => { void handleHistoryRead(ctx, req, res, format, false); });
        if (typeof router.head === 'function') {
            router.head(routePath, (req, res) => { void handleHistoryRead(ctx, req, res, format, true); });
        }
    }
}
//# sourceMappingURL=recap-history.js.map
