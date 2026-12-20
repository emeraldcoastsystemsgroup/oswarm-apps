"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CALLER_OVERRIDE_HEADERS = void 0;
exports.setPrivateNoStore = setPrivateNoStore;
exports.findCallerOverrideHeader = findCallerOverrideHeader;
exports.refuseCallerOverride = refuseCallerOverride;
exports.validateStrictQuery = validateStrictQuery;
exports.scrubAdvocateText = scrubAdvocateText;
exports.textCsvCell = textCsvCell;
exports.formatUsdCents = formatUsdCents;
exports.normalizeExportFormat = normalizeExportFormat;
exports.filterCharters = filterCharters;
exports.filterWorkspaceItems = filterWorkspaceItems;
exports.sanitizeCharterSummary = sanitizeCharterSummary;
exports.summarizePortfolio = summarizePortfolio;
exports.chartersToCsv = chartersToCsv;
exports.chartersToMarkdown = chartersToMarkdown;
exports.workspaceItemsToCsv = workspaceItemsToCsv;
exports.workspaceItemsToJsonPayload = workspaceItemsToJsonPayload;
exports.workspaceItemsToMarkdown = workspaceItemsToMarkdown;
exports.sendAttachment = sendAttachment;
exports.registerAdvocateExports = registerAdvocateExports;
const store = require('../lib/advocate-store');
const VALID_FORMATS = new Set(['csv', 'json', 'md']);
const VALID_ITEM_KINDS = new Set(['task', 'evidence', 'blocker', 'note']);
const VALID_ITEM_STATUSES = new Set(['open', 'in_progress', 'done', 'blocked']);
const VALID_CHARTER_STATUSES = new Set(['active', 'paused', 'completed', 'archived']);
const FORMULA_LEAD_RE = /^[\u0000-\u0020\u00a0\u200b-\u200d\ufeff]*[=+\-@]|^[\t\r]/;
const BEARER_SECRET_RE = /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi;
const KV_SECRET_RE = /\b(api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|secret|password|authorization)\s*([:=])\s*([^\s,;]+)/gi;
exports.CALLER_OVERRIDE_HEADERS = [
    'x-oshal-owner', 'x-owner', 'x-owner-sub', 'x-user-sub', 'x-caller-sub',
    'x-actor-sub', 'x-forwarded-user', 'x-impersonate-user', 'x-tenant-owner', 'x-user-id',
];
function setPrivateNoStore(res) {
    if (typeof res?.setHeader === 'function') {
        res.setHeader('cache-control', 'private, no-store');
        res.setHeader('x-content-type-options', 'nosniff');
    }
}
function findCallerOverrideHeader(req) {
    const headers = (req && typeof req.headers === 'object' && req.headers) ? req.headers : {};
    for (const [rawKey, rawVal] of Object.entries(headers)) {
        const key = rawKey.toLowerCase();
        if (!exports.CALLER_OVERRIDE_HEADERS.includes(key))
            continue;
        const val = Array.isArray(rawVal) ? rawVal.join('') : String(rawVal ?? '');
        if (val.trim().length > 0)
            return key;
    }
    return null;
}
function refuseCallerOverride(req, res) {
    const header = findCallerOverrideHeader(req);
    if (!header)
        return false;
    setPrivateNoStore(res);
    res.status(403).json({ error: 'caller_override_refused', detail: `caller identity header ${header} is not accepted` });
    return true;
}
function validateStrictQuery(rawQuery, allowedKeys, enums = {}) {
    const allowed = new Set(allowedKeys);
    const src = (rawQuery && typeof rawQuery === 'object') ? rawQuery : {};
    const values = {};
    for (const [key, raw] of Object.entries(src)) {
        if (!allowed.has(key))
            return { ok: false, detail: `unsupported query parameter: ${key}` };
        if (Array.isArray(raw) || (raw !== null && raw !== undefined && typeof raw === 'object')) {
            return { ok: false, detail: `query parameter ${key} must be a single scalar string` };
        }
        const text = String(raw ?? '').trim();
        if (text.length > 200)
            return { ok: false, detail: `query parameter ${key} exceeds maximum length` };
        const enumSet = enums[key];
        if (text && enumSet && !enumSet.has(text.toLowerCase())) {
            return { ok: false, detail: `invalid value for ${key}` };
        }
        if (text)
            values[key] = text;
    }
    return { ok: true, values };
}
function scrubAdvocateText(value) {
    return String(value ?? '')
        .replace(BEARER_SECRET_RE, 'Bearer [redacted]')
        .replace(KV_SECRET_RE, '$1$2[redacted]');
}
function textCsvCell(value) {
    const s = scrubAdvocateText(value);
    const safe = FORMULA_LEAD_RE.test(s) ? `'${s}` : s;
    return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}
function formatUsdCents(cents) {
    const n = Number(cents || 0);
    const sign = n < 0 ? '-' : '';
    const abs = Math.abs(Math.trunc(Number.isFinite(n) ? n : 0));
    return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}
function normalizeExportFormat(raw) {
    if (Array.isArray(raw) || (raw !== null && raw !== undefined && typeof raw === 'object'))
        return null;
    const value = String(raw || 'csv').trim().toLowerCase();
    if (!VALID_FORMATS.has(value))
        return null;
    return value;
}
function filterCharters(rows, query = {}) {
    const status = String(query.status || '').trim().toLowerCase();
    const q = String(query.q || '').trim().toLowerCase();
    return (rows || []).filter((c) => {
        if (status && VALID_CHARTER_STATUSES.has(status) && String(c.status || '').toLowerCase() !== status)
            return false;
        if (!q)
            return true;
        const hay = `${c.slug || ''} ${c.title || ''} ${c.goal_statement || ''} ${c.budget_stage || ''}`.toLowerCase();
        return hay.includes(q);
    });
}
function filterWorkspaceItems(items, query = {}) {
    const kind = String(query.kind || '').trim().toLowerCase();
    const status = String(query.status || '').trim().toLowerCase();
    const q = String(query.q || '').trim().toLowerCase();
    return (items || []).filter((i) => {
        if (kind && VALID_ITEM_KINDS.has(kind) && String(i.kind || '').toLowerCase() !== kind)
            return false;
        if (status && VALID_ITEM_STATUSES.has(status) && String(i.status || '').toLowerCase() !== status)
            return false;
        if (!q)
            return true;
        const hay = `${i.kind || ''} ${i.title || ''} ${i.criterion || ''} ${i.detail || ''} ${i.status || ''}`.toLowerCase();
        return hay.includes(q);
    });
}
function sanitizeCharterSummary(state) {
    const c = state.charter;
    const gates = state.gates || [];
    const briefs = state.briefs || [];
    const items = state.items || [];
    const requests = state.requests || [];
    const pending = briefs.filter((b) => b.status === 'pending');
    const activeGate = gates.find((g) => g.status !== 'approved') || null;
    return {
        id: c.id,
        slug: c.slug,
        title: scrubAdvocateText(c.title),
        goal_statement: scrubAdvocateText(c.goal_statement),
        status: c.status || 'active',
        budget_stage: c.budget_stage || 'stage_0',
        autonomous_spend_cap_cents: 0,
        gates_total: gates.length,
        gates_approved: gates.filter((g) => g.status === 'approved').length,
        current_gate_code: activeGate ? activeGate.code : 'DONE',
        current_gate_status: activeGate ? activeGate.status : 'approved',
        briefs_total: briefs.length,
        briefs_pending: pending.length,
        pending_one_time_cents: pending.reduce((sum, b) => sum + Number(b.one_time_cents || 0), 0),
        pending_monthly_cents: pending.reduce((sum, b) => sum + Number(b.monthly_cents || 0), 0),
        workspace_total: items.length,
        workspace_open: items.filter((i) => i.status !== 'done').length,
        requests_open: requests.filter((r) => r.status === 'open').length,
    };
}
function summarizePortfolio(states) {
    const charters = (states || []).map(sanitizeCharterSummary);
    const totals = {
        charters: charters.length,
        active_charters: charters.filter((c) => c.status === 'active').length,
        gates_total: charters.reduce((s, c) => s + Number(c.gates_total || 0), 0),
        gates_approved: charters.reduce((s, c) => s + Number(c.gates_approved || 0), 0),
        briefs_pending: charters.reduce((s, c) => s + Number(c.briefs_pending || 0), 0),
        pending_one_time_cents: charters.reduce((s, c) => s + Number(c.pending_one_time_cents || 0), 0),
        pending_monthly_cents: charters.reduce((s, c) => s + Number(c.pending_monthly_cents || 0), 0),
        workspace_total: charters.reduce((s, c) => s + Number(c.workspace_total || 0), 0),
        workspace_open: charters.reduce((s, c) => s + Number(c.workspace_open || 0), 0),
        requests_open: charters.reduce((s, c) => s + Number(c.requests_open || 0), 0),
        autonomous_spend_cap_cents: 0,
    };
    return { generated_at: new Date().toISOString(), totals, charters };
}
function chartersToCsv(summaries) {
    const header = [
        'slug', 'title', 'status', 'budget_stage', 'autonomous_spend_cap_usd',
        'current_gate_code', 'current_gate_status', 'gates_approved', 'gates_total',
        'briefs_pending', 'pending_one_time_usd', 'pending_monthly_usd',
        'workspace_open', 'workspace_total', 'requests_open', 'goal_statement',
    ].join(',');
    const rows = (summaries || []).map((c) => [
        c.slug, c.title, c.status, c.budget_stage, formatUsdCents(c.autonomous_spend_cap_cents),
        c.current_gate_code, c.current_gate_status, c.gates_approved, c.gates_total,
        c.briefs_pending, formatUsdCents(c.pending_one_time_cents), formatUsdCents(c.pending_monthly_cents),
        c.workspace_open, c.workspace_total, c.requests_open, c.goal_statement,
    ].map(textCsvCell).join(','));
    return [header, ...rows].join('\r\n');
}
function mdCell(value) {
    return scrubAdvocateText(value).replace(/\r?\n+/g, ' ').replace(/\|/g, '\\|').trim();
}
function chartersToMarkdown(summary) {
    const totals = (summary.totals || {});
    const charters = (summary.charters || []);
    const lines = [
        '# Business Advocate Portfolio Brief',
        '',
        `- **Generated:** ${summary.generated_at}`,
        `- **Charters:** ${totals.active_charters || 0} active / ${totals.charters || 0} total`,
        `- **Gates Approved:** ${totals.gates_approved || 0} / ${totals.gates_total || 0}`,
        `- **Pending Briefs:** ${totals.briefs_pending || 0} ($${formatUsdCents(totals.pending_one_time_cents)} one-time · $${formatUsdCents(totals.pending_monthly_cents)}/mo)`,
        '- **Autonomous Spend Cap:** $0.00 (owner approval required)',
        '',
        '| Slug | Title | Status | Gate | Pending Briefs | Open Workspace |',
        '| --- | --- | --- | --- | --- | --- |',
        ...(charters.length
            ? charters.map((c) => `| ${mdCell(c.slug)} | ${mdCell(c.title)} | ${mdCell(c.status)} | ${mdCell(c.current_gate_code)} (${mdCell(c.current_gate_status)}) | ${Number(c.briefs_pending || 0)} | ${Number(c.workspace_open || 0)}/${Number(c.workspace_total || 0)} |`)
            : ['| _none_ | No charters match the active filter | - | - | 0 | 0/0 |']),
        '',
    ];
    return lines.join('\n');
}
function workspaceItemsToCsv(items, gateCodeById) {
    const header = 'id,kind,status,gate_code,criterion,title,detail';
    const rows = (items || []).map((i) => [
        i.id, i.kind, i.status, i.gate_id ? (gateCodeById.get(String(i.gate_id)) || '') : '',
        i.criterion || '', i.title || '', i.detail || '',
    ].map(textCsvCell).join(','));
    return [header, ...rows].join('\r\n');
}
function workspaceItemsToJsonPayload(charter, items, gateCodeById) {
    return {
        generated_at: new Date().toISOString(),
        charter: { id: charter.id, slug: charter.slug, title: scrubAdvocateText(charter.title), autonomous_spend_cap_cents: 0 },
        count: (items || []).length,
        items: (items || []).map((i) => ({
            id: i.id,
            kind: i.kind,
            status: i.status,
            gate_code: i.gate_id ? (gateCodeById.get(String(i.gate_id)) || null) : null,
            criterion: i.criterion ? scrubAdvocateText(i.criterion) : null,
            title: scrubAdvocateText(i.title || ''),
            detail: i.detail ? scrubAdvocateText(i.detail) : null,
        })),
    };
}
function workspaceItemsToMarkdown(charter, items, gateCodeById) {
    const lines = [
        `# Workspace Brief — ${mdCell(charter.title)}`,
        '',
        `- **Charter Slug:** ${mdCell(charter.slug)}`,
        '- **Autonomous Spend Cap:** $0.00',
        `- **Matching Items:** ${(items || []).length}`,
        '',
        '| Kind | Status | Gate | Criterion | Title | Detail |',
        '| --- | --- | --- | --- | --- | --- |',
        ...(items.length
            ? items.map((i) => `| ${mdCell(i.kind)} | ${mdCell(i.status)} | ${mdCell(i.gate_id ? (gateCodeById.get(String(i.gate_id)) || '-') : '-')} | ${mdCell(i.criterion || '-')} | ${mdCell(i.title)} | ${mdCell(i.detail || '-')} |`)
            : ['| _none_ | - | - | - | No workspace items match the active filter | - |']),
        '',
    ];
    return lines.join('\n');
}
function sendAttachment(res, opts) {
    const buf = Buffer.from(opts.body, 'utf8');
    setPrivateNoStore(res);
    res.setHeader('content-disposition', `attachment; filename="${opts.filename}"`);
    res.setHeader('content-length', String(buf.length));
    res.type(opts.contentType);
    if (opts.headOnly)
        return res.status(200).end();
    return res.status(200).send(opts.body);
}
function sendPrivateJson(res, payload, headOnly) {
    const body = JSON.stringify(payload);
    setPrivateNoStore(res);
    if (typeof res?.setHeader === 'function') {
        res.setHeader('content-length', String(Buffer.byteLength(body, 'utf8')));
    }
    res.type('application/json; charset=utf-8');
    if (headOnly)
        return res.status(200).end();
    return res.status(200).json(payload);
}
async function loadPortfolioStates(ctx, sub, query) {
    const rows = (await ctx.pool.query('SELECT * FROM advocate_charters WHERE owner_sub = $1 ORDER BY created_at DESC', [sub])).rows;
    const filtered = filterCharters(rows, query);
    const states = [];
    for (const row of filtered) {
        const state = await store.loadCharterState(ctx.pool, sub, String(row.id));
        if (state)
            states.push(state);
    }
    return states;
}
function mountGetAndHead(router, routePath, owned, handler) {
    router.get(routePath, owned((req, res, sub) => handler(req, res, sub, req.method === 'HEAD')));
    if (typeof router.head === 'function') {
        router.head(routePath, owned((req, res, sub) => handler(req, res, sub, true)));
    }
}
async function handleSummary(ctx, req, res, sub, forceHead) {
    const valid = validateStrictQuery(req.query, ['status', 'q'], { status: VALID_CHARTER_STATUSES });
    if (!valid.ok) {
        setPrivateNoStore(res);
        return res.status(400).json({ error: 'invalid_query', detail: valid.detail });
    }
    const states = await loadPortfolioStates(ctx, sub, valid.values);
    return sendPrivateJson(res, summarizePortfolio(states), forceHead);
}
async function handleChartersExport(ctx, req, res, sub, forceHead) {
    const valid = validateStrictQuery(req.query, ['format', 'status', 'q'], { status: VALID_CHARTER_STATUSES });
    if (!valid.ok) {
        setPrivateNoStore(res);
        return res.status(400).json({ error: 'invalid_query', detail: valid.detail });
    }
    const fmt = normalizeExportFormat(valid.values.format);
    if (!fmt) {
        setPrivateNoStore(res);
        return res.status(400).json({ error: 'format must be csv, json, or md' });
    }
    const states = await loadPortfolioStates(ctx, sub, valid.values);
    const summary = summarizePortfolio(states);
    if (fmt === 'json') {
        return sendAttachment(res, { filename: 'advocate-charters.json', contentType: 'application/json; charset=utf-8', body: JSON.stringify(summary, null, 2), headOnly: forceHead });
    }
    if (fmt === 'md') {
        return sendAttachment(res, { filename: 'advocate-charters.md', contentType: 'text/markdown; charset=utf-8', body: chartersToMarkdown(summary), headOnly: forceHead });
    }
    return sendAttachment(res, { filename: 'advocate-charters.csv', contentType: 'text/csv; charset=utf-8', body: chartersToCsv(summary.charters), headOnly: forceHead });
}
async function handleWorkspaceExport(ctx, req, res, sub, forceHead) {
    const valid = validateStrictQuery(req.query, ['format', 'kind', 'status', 'q'], { kind: VALID_ITEM_KINDS, status: VALID_ITEM_STATUSES });
    if (!valid.ok) {
        setPrivateNoStore(res);
        return res.status(400).json({ error: 'invalid_query', detail: valid.detail });
    }
    const fmt = normalizeExportFormat(valid.values.format);
    if (!fmt) {
        setPrivateNoStore(res);
        return res.status(400).json({ error: 'format must be csv, json, or md' });
    }
    const state = await store.loadCharterState(ctx.pool, sub, String(req.params.id));
    if (!state)
        return res.status(404).json({ error: 'charter not found' });
    const slug = String(state.charter.slug || 'charter').replace(/[^a-z0-9-]/g, '-');
    const items = filterWorkspaceItems(state.items || [], valid.values);
    const gateCodeById = new Map((state.gates || []).map((g) => [String(g.id), String(g.code)]));
    if (fmt === 'json') {
        return sendAttachment(res, { filename: `${slug}-workspace.json`, contentType: 'application/json; charset=utf-8', body: JSON.stringify(workspaceItemsToJsonPayload(state.charter, items, gateCodeById), null, 2), headOnly: forceHead });
    }
    if (fmt === 'md') {
        return sendAttachment(res, { filename: `${slug}-workspace.md`, contentType: 'text/markdown; charset=utf-8', body: workspaceItemsToMarkdown(state.charter, items, gateCodeById), headOnly: forceHead });
    }
    return sendAttachment(res, { filename: `${slug}-workspace.csv`, contentType: 'text/csv; charset=utf-8', body: workspaceItemsToCsv(items, gateCodeById), headOnly: forceHead });
}
function registerAdvocateExports(router, ctx, owned) {
    mountGetAndHead(router, '/summary', owned, (req, res, sub, head) => handleSummary(ctx, req, res, sub, head));
    mountGetAndHead(router, '/exports/charters', owned, (req, res, sub, head) => handleChartersExport(ctx, req, res, sub, head));
    mountGetAndHead(router, '/charters/:id/exports/workspace', owned, (req, res, sub, head) => handleWorkspaceExport(ctx, req, res, sub, head));
}
