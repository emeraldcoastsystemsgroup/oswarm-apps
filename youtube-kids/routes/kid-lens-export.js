"use strict";
/**
 * -----------------------------------------------------------------------------
 * @module kid-lens-export
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.CALLER_OVERRIDE_HEADERS = exports.BRIEF_EXPORT_FILENAME = exports.REPORT_EXPORT_JSON_FILENAME = exports.CHANNELS_EXPORT_FILENAME = void 0;
exports.hasOverrideHeader = hasOverrideHeader;
exports.assertAllowedQueryKeys = assertAllowedQueryKeys;
exports.scrubKidLensText = scrubKidLensText;
exports.parseChannelFilters = parseChannelFilters;
exports.filterTopChannels = filterTopChannels;
exports.csvCell = csvCell;
exports.channelsToCsv = channelsToCsv;
exports.briefToMarkdown = briefToMarkdown;
exports.summarizeChildChannels = summarizeChildChannels;
exports.childExportToJsonPayload = childExportToJsonPayload;
exports.registerKidLensExportRoutes = registerKidLensExportRoutes;
exports.CHANNELS_EXPORT_FILENAME = 'kid-lens-channels.csv';
exports.REPORT_EXPORT_JSON_FILENAME = 'kid-lens-report.json';
exports.BRIEF_EXPORT_FILENAME = 'kid-lens-brief.md';
exports.CALLER_OVERRIDE_HEADERS = [
    'x-oshal-owner',
    'x-owner',
    'x-user-sub',
    'x-caller-sub',
    'x-actor-sub',
    'x-forwarded-user',
    'x-impersonate-user',
];
const ALLOWED_CHANNEL_QUERY_KEYS = new Set(['childId', 'q', 'minCount', 'limit']);
const ALLOWED_BRIEF_QUERY_KEYS = new Set(['childId']);
function clipText(value, cap = 160) {
    return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, cap);
}
function parseBoundedInt(raw, fallback, min, max, field) {
    if (raw == null || String(raw).trim() === '')
        return fallback;
    const n = Number(String(raw).trim());
    if (!Number.isInteger(n) || n < min || n > max) {
        throw Object.assign(new Error(`invalid_${field}`), { status: 400 });
    }
    return n;
}
function rejectArrayParam(raw, field) {
    if (Array.isArray(raw))
        throw Object.assign(new Error(`invalid_${field}`), { status: 400 });
}
function hasOverrideHeader(headers) {
    if (!headers || typeof headers !== 'object')
        return false;
    for (const key of Object.keys(headers)) {
        if (exports.CALLER_OVERRIDE_HEADERS.includes(key.toLowerCase())) {
            const val = headers[key];
            if (val !== undefined && String(val).trim() !== '')
                return true;
        }
    }
    return false;
}
function assertAllowedQueryKeys(query, allowed) {
    for (const key of Object.keys(query || {})) {
        if (!allowed.has(key))
            throw Object.assign(new Error('unsupported_query_param'), { status: 400 });
    }
}
function scrubKidLensText(value) {
    return String(value ?? '')
        .replace(/\bBearer\s+[A-Za-z0-9._~+/-]{8,}=*/gi, 'Bearer [redacted]')
        .replace(/\b(access_token|refresh_token|oauth_token|api_key|client_secret|session_secret|token|authorization)\s*([:=])\s*([^\s,;'"&]+)/gi, '$1$2[redacted]')
        .replace(/\bAIza[0-9A-Za-z_-]{20,}\b/g, '[redacted]')
        .replace(/\bya29\.[0-9A-Za-z._-]{16,}\b/g, '[redacted]');
}
function parseChannelFilters(query) {
    assertAllowedQueryKeys(query, ALLOWED_CHANNEL_QUERY_KEYS);
    rejectArrayParam(query.childId, 'child_id');
    rejectArrayParam(query.q, 'q');
    rejectArrayParam(query.minCount, 'minCount');
    rejectArrayParam(query.limit, 'limit');
    return {
        q: clipText(query.q ?? '', 120),
        minCount: parseBoundedInt(query.minCount, 1, 1, 10000, 'minCount'),
        limit: parseBoundedInt(query.limit, 30, 1, 100, 'limit'),
    };
}
function filterTopChannels(aggregate, filters) {
    if (!aggregate || !Array.isArray(aggregate.topChannels))
        return [];
    const total = Math.max(0, Number(aggregate.totalWatched) || 0);
    const needle = filters.q.toLowerCase();
    const out = [];
    for (const raw of aggregate.topChannels) {
        if (!raw || typeof raw !== 'object')
            continue;
        const channel = clipText(scrubKidLensText(raw.channel), 140);
        const count = Math.max(0, Math.round(Number(raw.count) || 0));
        const sampleTitles = Array.isArray(raw.sampleTitles)
            ? raw.sampleTitles.map((t) => clipText(scrubKidLensText(t), 120)).filter(Boolean).slice(0, 6)
            : [];
        if (!channel || count < filters.minCount)
            continue;
        if (needle) {
            const hay = [channel, ...sampleTitles].join(' ').toLowerCase();
            if (!hay.includes(needle))
                continue;
        }
        const sharePct = total > 0 ? Math.round((count / total) * 1000) / 10 : 0;
        out.push({ rank: out.length + 1, channel, count, sharePct, sampleTitles });
        if (out.length >= filters.limit)
            break;
    }
    return out;
}
function csvCell(value) {
    const raw = String(value ?? '');
    const trimmedLead = raw.replace(/^ +/, '');
    const safe = /^[=+\-@\t\r]/.test(raw) || /^[=+\-@\t\r]/.test(trimmedLead) ? `'${raw}` : raw;
    return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}
function channelsToCsv(childName, channels) {
    const safeChild = scrubKidLensText(childName);
    const header = ['child', 'rank', 'channel', 'watch_count', 'share_pct', 'sample_titles'].join(',');
    const lines = channels.map((c) => [
        csvCell(safeChild),
        csvCell(c.rank),
        csvCell(scrubKidLensText(c.channel)),
        csvCell(c.count),
        csvCell(c.sharePct.toFixed(1)),
        csvCell(c.sampleTitles.map((t) => scrubKidLensText(t)).join(' | ')),
    ].join(','));
    return [header, ...lines].join('\r\n') + '\r\n';
}
function briefToMarkdown(rec) {
    const rangeFrom = rec.dateRange?.from ? String(rec.dateRange.from).slice(0, 10) : '—';
    const rangeTo = rec.dateRange?.to ? String(rec.dateRange.to).slice(0, 10) : '—';
    const generated = rec.briefAt ? new Date(rec.briefAt).toISOString() : '—';
    return [
        `# Kid Lens Parent Brief — ${scrubKidLensText(rec.childName || 'Child')}`,
        '',
        `- Videos watched: ${rec.totalWatched}`,
        `- Date range: ${rangeFrom} to ${rangeTo}`,
        `- Brief updated: ${generated}`,
        '',
        scrubKidLensText(rec.brief || '').trim(),
        '',
    ].join('\n');
}
function normalizeMonthlyTrend(aggregate) {
    const monthlyRaw = Array.isArray(aggregate?.monthlyTrend) ? aggregate.monthlyTrend : [];
    return monthlyRaw
        .filter((m) => m && typeof m === 'object' && m.month)
        .map((m) => {
        const fromChannels = Array.isArray(m.topChannels)
            ? m.topChannels.reduce((acc, c) => acc + Math.max(0, Math.round(Number(c?.count) || 0)), 0)
            : 0;
        const count = m.count != null ? Math.max(0, Math.round(Number(m.count) || 0)) : fromChannels;
        return { month: clipText(m.month, 20), count };
    })
        .slice(0, 24);
}
function summarizeChildChannels(rec, channels, filters) {
    const monthlyTrend = normalizeMonthlyTrend(rec?.aggregate ?? null);
    const matchedWatches = channels.reduce((acc, c) => acc + c.count, 0);
    const lead = channels[0] ?? null;
    return {
        childId: rec?.childId ?? null,
        childName: rec?.childName ? scrubKidLensText(rec.childName) : null,
        hasData: Boolean(rec?.aggregate),
        hasBrief: Boolean(rec?.brief),
        totalWatched: rec?.totalWatched ?? 0,
        distinctChannels: Number(rec?.aggregate?.distinctChannels ?? 0) || 0,
        matchedChannels: channels.length,
        matchedWatches,
        topChannel: lead ? { channel: scrubKidLensText(lead.channel), count: lead.count, sharePct: lead.sharePct } : null,
        monthlyPoints: monthlyTrend.length,
        dateRange: rec?.dateRange ?? { from: null, to: null },
        filters,
    };
}
function childExportToJsonPayload(rec, channels, filters, exportedAt = new Date().toISOString()) {
    const monthlyTrend = normalizeMonthlyTrend(rec?.aggregate ?? null);
    return {
        exportedAt,
        childId: rec?.childId ?? null,
        childName: rec?.childName ? scrubKidLensText(rec.childName) : null,
        hasData: Boolean(rec?.aggregate),
        hasBrief: Boolean(rec?.brief),
        totalWatched: rec?.totalWatched ?? 0,
        distinctChannels: Number(rec?.aggregate?.distinctChannels ?? 0) || 0,
        dateRange: rec?.dateRange ?? { from: null, to: null },
        filters,
        channels,
        monthlyTrend,
    };
}
function setChildPrivacyHeaders(res) {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
}
async function resolveChildExportRecord(pool, sub, parsedId, deps) {
    const childRows = await deps.queryChildrenRowsSafe(pool, sub);
    if (childRows && childRows.length > 0 && typeof childRows[0].child_id === 'string' && childRows[0].child_id) {
        const row = parsedId.provided
            ? childRows.find((r) => r.child_id === parsedId.childId)
            : (childRows.find((r) => r.aggregate != null || r.has_data) ?? childRows[0]);
        if (!row)
            return { record: null, notFound: true };
        const agg = deps.parseStoredAggregate(row.aggregate);
        return {
            record: {
                childId: String(row.child_id),
                childName: String(row.name || 'Child'),
                totalWatched: Number(row.total_watched ?? agg?.totalWatched ?? 0) || 0,
                dateRange: (agg?.dateRange || row.date_range || { from: null, to: null }),
                aggregate: agg,
                brief: typeof row.brief === 'string' && row.brief.trim() ? row.brief : null,
                briefAt: row.brief_at ? String(row.brief_at) : null,
            },
        };
    }
    if (parsedId.provided && parsedId.childId !== 'default')
        return { record: null, notFound: true };
    try {
        const legacy = (await pool.query('SELECT aggregate, total_watched, brief, brief_at FROM oshal_youtube_activity WHERE user_sub = $1', [sub])).rows[0];
        if (!legacy)
            return { record: null };
        const agg = deps.parseStoredAggregate(legacy.aggregate);
        return {
            record: {
                childId: 'default',
                childName: 'Child',
                totalWatched: Number(legacy.total_watched ?? agg?.totalWatched ?? 0) || 0,
                dateRange: (agg?.dateRange || { from: null, to: null }),
                aggregate: agg,
                brief: typeof legacy.brief === 'string' && legacy.brief.trim() ? legacy.brief : null,
                briefAt: legacy.brief_at ? String(legacy.brief_at) : null,
            },
        };
    }
    catch (err) {
        if (deps.isActivityStoreAbsent(err))
            return { record: null };
        throw err;
    }
}
function sendChannelsResponse(res, rec, channels, filters, format) {
    if (format === 'summary') {
        res.json(summarizeChildChannels(rec, channels, filters));
        return;
    }
    if (format === 'csv') {
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${exports.CHANNELS_EXPORT_FILENAME}"`);
        res.status(200).send(channelsToCsv(rec?.childName || 'Child', channels));
        return;
    }
    if (format === 'json-download') {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${exports.REPORT_EXPORT_JSON_FILENAME}"`);
        res.status(200).send(JSON.stringify(childExportToJsonPayload(rec, channels, filters), null, 2) + '\n');
        return;
    }
    res.json({
        childId: rec?.childId ?? null,
        childName: rec?.childName ? scrubKidLensText(rec.childName) : null,
        hasData: Boolean(rec?.aggregate),
        totalWatched: rec?.totalWatched ?? 0,
        distinctChannels: Number(rec?.aggregate?.distinctChannels ?? 0) || 0,
        dateRange: rec?.dateRange ?? { from: null, to: null },
        filters,
        channels,
        monthlyTrend: Array.isArray(rec?.aggregate?.monthlyTrend) ? rec.aggregate.monthlyTrend : [],
    });
}
async function handleChannelsRequest(ctx, req, res, deps, format) {
    setChildPrivacyHeaders(res);
    const sub = deps.callerSub(req);
    if (!sub) {
        res.status(401).json({ error: 'not_authenticated' });
        return;
    }
    if (hasOverrideHeader(req.headers)) {
        res.status(400).json({ error: 'caller_override_refused' });
        return;
    }
    let filters;
    try {
        filters = parseChannelFilters((req.query || {}));
    }
    catch (err) {
        res.status(err?.status || 400).json({ error: String(err?.message || 'invalid_query') });
        return;
    }
    const parsedId = deps.parseChildIdInput(req.query?.childId);
    if (parsedId.provided && parsedId.invalid) {
        res.status(400).json({ error: 'invalid_child_id' });
        return;
    }
    const resolved = await resolveChildExportRecord(ctx.pool, sub, parsedId, deps);
    if (resolved.notFound) {
        res.status(404).json({ error: 'child_not_found' });
        return;
    }
    const rec = resolved.record;
    sendChannelsResponse(res, rec, filterTopChannels(rec?.aggregate ?? null, filters), filters, format);
}
async function handleBriefMarkdown(ctx, req, res, deps) {
    setChildPrivacyHeaders(res);
    const sub = deps.callerSub(req);
    if (!sub) {
        res.status(401).json({ error: 'not_authenticated' });
        return;
    }
    if (hasOverrideHeader(req.headers)) {
        res.status(400).json({ error: 'caller_override_refused' });
        return;
    }
    try {
        assertAllowedQueryKeys((req.query || {}), ALLOWED_BRIEF_QUERY_KEYS);
        rejectArrayParam(req.query?.childId, 'child_id');
    }
    catch (err) {
        res.status(err?.status || 400).json({ error: String(err?.message || 'invalid_query') });
        return;
    }
    const parsedId = deps.parseChildIdInput(req.query?.childId);
    if (parsedId.provided && parsedId.invalid) {
        res.status(400).json({ error: 'invalid_child_id' });
        return;
    }
    const resolved = await resolveChildExportRecord(ctx.pool, sub, parsedId, deps);
    if (resolved.notFound) {
        res.status(404).json({ error: 'child_not_found' });
        return;
    }
    const rec = resolved.record;
    if (!rec || !rec.brief) {
        res.status(404).json({ error: 'no_brief' });
        return;
    }
    res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${exports.BRIEF_EXPORT_FILENAME}"`);
    res.status(200).send(briefToMarkdown(rec));
}
function registerKidLensExportRoutes(router, ctx, deps) {
    router.get('/channels', (req, res) => handleChannelsRequest(ctx, req, res, deps, 'json'));
    router.get('/channels/summary', (req, res) => handleChannelsRequest(ctx, req, res, deps, 'summary'));
    router.get('/channels/export.csv', (req, res) => handleChannelsRequest(ctx, req, res, deps, 'csv'));
    router.get('/channels/export.json', (req, res) => handleChannelsRequest(ctx, req, res, deps, 'json-download'));
    router.get('/brief/export.md', (req, res) => handleBriefMarkdown(ctx, req, res, deps));
}
