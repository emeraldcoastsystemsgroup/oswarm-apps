"use strict";
/**
 * -----------------------------------------------------------------------------
 * @module social-drafts-export
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.CALLER_OVERRIDE_HEADERS = exports.SOCIAL_DRAFTS_EXPORT_MD_FILENAME = exports.SOCIAL_DRAFTS_EXPORT_JSON_FILENAME = exports.SOCIAL_DRAFTS_EXPORT_FILENAME = void 0;
exports.hasOverrideHeader = hasOverrideHeader;
exports.scrubSocialText = scrubSocialText;
exports.parseDraftFilters = parseDraftFilters;
exports.filterDrafts = filterDrafts;
exports.summarizeDrafts = summarizeDrafts;
exports.csvCell = csvCell;
exports.draftsToCsv = draftsToCsv;
exports.sanitizeDraftForExport = sanitizeDraftForExport;
exports.draftsToExportPayload = draftsToExportPayload;
exports.draftsToMarkdown = draftsToMarkdown;
exports.registerSocialDraftExportRoutes = registerSocialDraftExportRoutes;
exports.SOCIAL_DRAFTS_EXPORT_FILENAME = 'social-saved-drafts.csv';
exports.SOCIAL_DRAFTS_EXPORT_JSON_FILENAME = 'social-saved-drafts.json';
exports.SOCIAL_DRAFTS_EXPORT_MD_FILENAME = 'social-saved-drafts.md';
exports.CALLER_OVERRIDE_HEADERS = [
    'x-oshal-owner',
    'x-owner',
    'x-user-sub',
    'x-caller-sub',
    'x-actor-sub',
    'x-forwarded-user',
    'x-impersonate-user',
];
const ALLOWED_DRAFT_QUERY_KEYS = new Set(['target', 'q']);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function clipText(value, cap = 200) {
    return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, cap);
}
function isoInstant(value) {
    if (value == null || value === '')
        return null;
    const d = new Date(String(value));
    return Number.isFinite(d.getTime()) ? d.toISOString() : null;
}
function normalizedTarget(value) {
    const s = String(value ?? '').trim().toLowerCase();
    if (s === 'linkedin' || s === 'twitter' || s === 'facebook')
        return s;
    return 'unset';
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
function scrubSocialText(value) {
    return String(value ?? '')
        .replace(/\bBearer\s+[A-Za-z0-9._~+/-]{8,}=*/gi, 'Bearer [redacted]')
        .replace(/\b(access_token|refresh_token|oauth_token|oauth_token_secret|api_key|client_secret|authorization)\s*([:=])\s*([^\s,;'"&]+)/gi, '$1$2[redacted]')
        .replace(/\b(?:EAA[A-Za-z0-9]{16,}|AQ[A-Za-z0-9_-]{24,})\b/g, '[redacted]')
        .replace(/\b(?:gh[pousr]|glpat|sk_live|sk_test|xox[baprs])[-_][A-Za-z0-9_-]{10,}\b/g, '[redacted]');
}
function parseDraftFilters(query) {
    for (const key of Object.keys(query || {})) {
        if (!ALLOWED_DRAFT_QUERY_KEYS.has(key)) {
            throw Object.assign(new Error('unsupported_query_param'), { status: 400 });
        }
    }
    rejectArrayParam(query.target, 'target');
    rejectArrayParam(query.q, 'q');
    const rawTarget = String(query.target ?? 'all').trim().toLowerCase();
    if (rawTarget !== 'all' && rawTarget !== 'linkedin' && rawTarget !== 'twitter' && rawTarget !== 'facebook' && rawTarget !== 'unset') {
        throw Object.assign(new Error('invalid_target'), { status: 400 });
    }
    return { target: rawTarget, q: clipText(query.q ?? '', 120) };
}
function filterDrafts(rows, filters) {
    const needle = filters.q.toLowerCase();
    return rows.filter((row) => {
        const t = normalizedTarget(row.target);
        if (filters.target !== 'all' && t !== filters.target)
            return false;
        if (!needle)
            return true;
        const hay = [row.topic, row.take, row.draft, t].filter(Boolean).join(' ').toLowerCase();
        return hay.includes(needle);
    });
}
function summarizeDrafts(rows) {
    const byTarget = { linkedin: 0, twitter: 0, facebook: 0, unset: 0 };
    let latestCreatedAt = null;
    for (const row of rows) {
        byTarget[normalizedTarget(row.target)] += 1;
        const at = isoInstant(row.created_at);
        if (at && (!latestCreatedAt || at > latestCreatedAt))
            latestCreatedAt = at;
    }
    return { totalDrafts: rows.length, byTarget, latestCreatedAt };
}
function csvCell(value) {
    const raw = String(value ?? '');
    const trimmedLead = raw.replace(/^ +/, '');
    const safe = /^[=+\-@\t\r]/.test(raw) || /^[=+\-@\t\r]/.test(trimmedLead) ? `'${raw}` : raw;
    return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}
function draftsToCsv(rows) {
    const header = ['draft_id', 'created_at', 'network', 'topic', 'take', 'draft'].join(',');
    const lines = rows.map((row) => [
        csvCell(clipText(row.draft_id, 64)),
        csvCell(isoInstant(row.created_at) ?? ''),
        csvCell(normalizedTarget(row.target)),
        csvCell(scrubSocialText(row.topic ?? '')),
        csvCell(scrubSocialText(row.take ?? '')),
        csvCell(scrubSocialText(row.draft ?? '')),
    ].join(','));
    return [header, ...lines].join('\r\n') + '\r\n';
}
function sanitizeDraftForExport(row) {
    return {
        draftId: clipText(row.draft_id, 64),
        createdAt: isoInstant(row.created_at),
        network: normalizedTarget(row.target),
        topic: scrubSocialText(row.topic ?? '').trim(),
        take: scrubSocialText(row.take ?? '').trim(),
        draft: scrubSocialText(row.draft ?? ''),
    };
}
function draftsToExportPayload(allRows, filteredRows, filters, exportedAt = new Date().toISOString()) {
    return {
        exportedAt,
        filters,
        summary: summarizeDrafts(allRows),
        filteredSummary: summarizeDrafts(filteredRows),
        drafts: filteredRows.map(sanitizeDraftForExport),
    };
}
function draftsToMarkdown(allRows, filteredRows, filters, exportedAt = new Date().toISOString()) {
    const summary = summarizeDrafts(allRows);
    const items = filteredRows.map(sanitizeDraftForExport);
    const lines = [
        '# Social Saved Drafts Brief',
        '',
        `- Exported: ${exportedAt}`,
        `- Filter: network=${filters.target}, query=${filters.q || 'none'}`,
        `- Total saved: ${summary.totalDrafts} (LinkedIn: ${summary.byTarget.linkedin}, X: ${summary.byTarget.twitter}, Facebook: ${summary.byTarget.facebook}, Unassigned: ${summary.byTarget.unset})`,
        `- Matching drafts: ${items.length}`,
        '',
    ];
    if (!items.length) {
        lines.push('_No saved drafts match the active filter._', '');
        return lines.join('\n');
    }
    items.forEach((item, idx) => {
        lines.push(`## ${idx + 1}. ${item.topic || 'Untitled'}`, '');
        lines.push(`- Network: ${item.network} · Saved: ${item.createdAt || '—'}`);
        if (item.take)
            lines.push(`- Angle: ${item.take}`);
        lines.push('', item.draft.trim() || '_Empty draft._', '');
    });
    return lines.join('\n');
}
function setPrivateHeaders(res) {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
}
async function readFilteredDrafts(ctx, sub, req, res) {
    if (hasOverrideHeader(req.headers)) {
        res.status(400).json({ error: 'caller_override_refused' });
        return null;
    }
    let filters;
    try {
        filters = parseDraftFilters((req.query || {}));
    }
    catch (err) {
        res.status(err?.status || 400).json({ error: String(err?.message || 'invalid_query') });
        return null;
    }
    const allRows = (await ctx.pool.query('SELECT draft_id, topic, take, draft, target, created_at FROM social_content_drafts WHERE user_sub = $1 ORDER BY created_at DESC LIMIT 200', [sub])).rows || [];
    return { filters, allRows, drafts: filterDrafts(allRows, filters) };
}
async function handleDeleteDraft(ctx, req, res, sub) {
    setPrivateHeaders(res);
    if (hasOverrideHeader(req.headers)) {
        res.status(400).json({ error: 'caller_override_refused' });
        return;
    }
    if (Object.keys(req.query || {}).length > 0) {
        res.status(400).json({ error: 'unsupported_query_param' });
        return;
    }
    const draftId = String(req.params?.draftId || '').trim();
    if (!UUID_RE.test(draftId)) {
        res.status(400).json({ error: 'invalid_draft_id' });
        return;
    }
    const deleted = await ctx.pool.query('DELETE FROM social_content_drafts WHERE draft_id = $1 AND user_sub = $2 RETURNING draft_id', [draftId, sub]);
    if (!deleted.rows || !deleted.rows.length) {
        res.status(404).json({ error: 'draft_not_found' });
        return;
    }
    res.json({ ok: true, draftId });
}
function registerSocialDraftExportRoutes(router, ctx, authed) {
    router.get('/drafts/summary', authed('drafts summary', async (req, res, sub) => {
        setPrivateHeaders(res);
        const loaded = await readFilteredDrafts(ctx, sub, req, res);
        if (!loaded)
            return;
        res.json({
            filters: loaded.filters,
            summary: summarizeDrafts(loaded.allRows),
            filteredSummary: summarizeDrafts(loaded.drafts),
            drafts: loaded.drafts.map(sanitizeDraftForExport),
        });
    }));
    router.get('/drafts/export.csv', authed('drafts export', async (req, res, sub) => {
        setPrivateHeaders(res);
        const loaded = await readFilteredDrafts(ctx, sub, req, res);
        if (!loaded)
            return;
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${exports.SOCIAL_DRAFTS_EXPORT_FILENAME}"`);
        res.status(200).send(draftsToCsv(loaded.drafts));
    }));
    router.get('/drafts/export.json', authed('drafts export json', async (req, res, sub) => {
        setPrivateHeaders(res);
        const loaded = await readFilteredDrafts(ctx, sub, req, res);
        if (!loaded)
            return;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${exports.SOCIAL_DRAFTS_EXPORT_JSON_FILENAME}"`);
        res.status(200).send(JSON.stringify(draftsToExportPayload(loaded.allRows, loaded.drafts, loaded.filters), null, 2) + '\n');
    }));
    router.get('/drafts/export.md', authed('drafts export markdown', async (req, res, sub) => {
        setPrivateHeaders(res);
        const loaded = await readFilteredDrafts(ctx, sub, req, res);
        if (!loaded)
            return;
        res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${exports.SOCIAL_DRAFTS_EXPORT_MD_FILENAME}"`);
        res.status(200).send(draftsToMarkdown(loaded.allRows, loaded.drafts, loaded.filters));
    }));
    if (typeof router.delete === 'function') {
        router.delete('/drafts/:draftId', authed('drafts delete', (req, res, sub) => handleDeleteDraft(ctx, req, res, sub)));
    }
}
