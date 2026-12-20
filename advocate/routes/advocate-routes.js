"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.callerSub = callerSub;
exports.createAdvocateRoutes = createAdvocateRoutes;
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
const express_1 = require("express");
const advocate_export_1 = require("./advocate-export");
const store = require('../lib/advocate-store');
function callerSub(req) {
    const user = req.oidc?.user;
    const sub = user?.sub || user?.oid;
    return sub ? String(sub) : null;
}
function ownerActor(req) {
    const sub = callerSub(req);
    const kind = req.oidc?.user?.principal_kind || 'person';
    return { kind: kind === 'bot' || kind === 'service' ? kind : 'person', isOwner: Boolean(sub) && kind === 'person' };
}
function owned(handler) {
    return async (req, res) => {
        if ((0, advocate_export_1.refuseCallerOverride)(req, res))
            return;
        const sub = callerSub(req);
        if (!sub)
            return res.status(401).json({ error: 'sign in required' });
        try {
            return await handler(req, res, sub);
        }
        catch (error) {
            const msg = error instanceof Error ? error.message : String(error ?? '');
            const code = /changed.*retry/i.test(msg) ? 409 : 500;
            return res.status(code).json({ error: code === 409 ? 'charter changed while saving; retry' : 'advocate could not complete this request' });
        }
    };
}
function needsConfirm(req, res) {
    if (req.body?.confirm === true)
        return false;
    res.status(428).json({ error: 'confirm required', detail: 'send confirm: true for write operations' });
    return true;
}
function reply(res, result) {
    if (result.ok)
        return res.json(result);
    return res.status(result.status || 422).json(result);
}
function createAdvocateRoutes(ctx) {
    if (ctx?.authorization && typeof ctx.authorization.registerResource === 'function') {
        ctx.authorization.registerResource('advocate', { authorize: async ({ actor }) => Boolean(actor && actor.isActive === true) });
    }
    const router = (0, express_1.Router)();
    registerPages(router, ctx);
    registerCharters(router, ctx);
    (0, advocate_export_1.registerAdvocateExports)(router, ctx, owned);
    registerBriefsAndApprovals(router, ctx);
    registerCyclesAndReports(router, ctx);
    return router;
}
function registerPages(router, ctx) {
    const dir = node_path_1.default.join(ctx.appPackageDir || node_path_1.default.join(__dirname, '..'), 'tools');
    router.get('/', (_req, res) => res.type('html').send(node_fs_1.default.readFileSync(node_path_1.default.join(dir, 'advocate.html'), 'utf8')));
    router.get('/ui/:file', (req, res) => {
        const file = String(req.params.file);
        if (!/^[a-z0-9-]+\.(js|css)$/.test(file))
            return res.status(404).end();
        const full = node_path_1.default.join(dir, file);
        if (!node_fs_1.default.existsSync(full))
            return res.status(404).end();
        return res.type(file.endsWith('.js') ? 'application/javascript' : 'text/css').send(node_fs_1.default.readFileSync(full, 'utf8'));
    });
}
async function addWorkspaceRoute(ctx, req, res, sub) {
    const b = req.body || {};
    const kind = String(b.kind || '');
    const title = String(b.title || '').trim().slice(0, 200);
    if (!title || !['task', 'evidence', 'blocker', 'note'].includes(kind)) {
        return res.status(422).json({ error: 'kind (task|evidence|blocker|note) and title are required' });
    }
    const charter = (await ctx.pool.query('SELECT id FROM advocate_charters WHERE owner_sub = $1 AND (id = $2 OR slug = $2)', [sub, String(req.params.id)])).rows[0];
    if (!charter)
        return res.status(404).json({ error: 'charter not found' });
    const status = ['open', 'in_progress', 'done', 'blocked'].includes(String(b.status || '')) ? String(b.status) : (kind === 'evidence' ? 'done' : 'open');
    const id = store.newId();
    await ctx.pool.query(`INSERT INTO advocate_workspace_items (id, owner_sub, charter_id, gate_id, kind, criterion, title, detail, status)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`, [id, sub, charter.id, b.gate_id ? String(b.gate_id) : null, kind, b.criterion ? String(b.criterion).trim().slice(0, 200) : null, title,
        b.detail ? String(b.detail).trim().slice(0, 1500) : null, status]);
    return res.json({ ok: true, item_id: id, status });
}
async function addRequestRoute(ctx, req, res, sub) {
    const b = req.body || {};
    const title = String(b.title || '').trim().slice(0, 200);
    const detail = String(b.detail || '').trim().slice(0, 1500);
    if (!title || !detail)
        return res.status(422).json({ error: 'title and detail are required' });
    const charter = (await ctx.pool.query('SELECT id FROM advocate_charters WHERE owner_sub = $1 AND (id = $2 OR slug = $2)', [sub, String(req.params.id)])).rows[0];
    if (!charter)
        return res.status(404).json({ error: 'charter not found' });
    const id = store.newId();
    await ctx.pool.query(`INSERT INTO advocate_swarm_requests (id, owner_sub, charter_id, request_kind, title, detail, priority, status)
    VALUES ($1, $2, $3, $4, $5, $6, $7, 'open')`, [id, sub, charter.id, ['fix', 'resource', 'capability', 'bot'].includes(String(b.request_kind || '')) ? String(b.request_kind) : 'resource',
        title, detail, ['low', 'normal', 'high'].includes(String(b.priority || '')) ? String(b.priority) : 'normal']);
    return res.json({ ok: true, request_id: id, status: 'open' });
}
function registerCharters(router, ctx) {
    router.get('/charters', owned(async (_req, res, sub) => {
        const rows = (await ctx.pool.query('SELECT * FROM advocate_charters WHERE owner_sub = $1 ORDER BY created_at DESC', [sub])).rows;
        res.json({ charters: rows });
    }));
    router.post('/charters', owned(async (req, res, sub) => {
        if (needsConfirm(req, res))
            return;
        reply(res, await store.createCustomCharter(ctx.pool, sub, req.body || {}));
    }));
    router.post('/charters/seed-sample', owned(async (req, res, sub) => {
        if (needsConfirm(req, res))
            return;
        res.json({ ok: true, ...(await store.ensureSampleCharter(ctx.pool, sub)) });
    }));
    router.get('/charters/:id', owned(async (req, res, sub) => {
        const state = await store.loadCharterState(ctx.pool, sub, String(req.params.id));
        if (!state)
            return res.status(404).json({ error: 'charter not found' });
        return res.json(state);
    }));
    router.post('/charters/:id/workspace', owned(async (req, res, sub) => {
        if (needsConfirm(req, res))
            return;
        return addWorkspaceRoute(ctx, req, res, sub);
    }));
    router.post('/charters/:id/workspace/:itemId/status', owned(async (req, res, sub) => {
        if (needsConfirm(req, res))
            return;
        reply(res, await store.updateWorkspaceItemStatus(ctx.pool, sub, String(req.params.id), String(req.params.itemId), req.body?.status));
    }));
    router.post('/gates/:gateId/decide', owned(async (req, res, sub) => {
        if (needsConfirm(req, res))
            return;
        reply(res, await store.decideGate(ctx.pool, sub, String(req.params.gateId), String(req.body?.decision || ''), req.body?.note, ownerActor(req)));
    }));
}
function briefsCsvHandler(ctx, forceHead) {
    return owned(async (req, res, sub) => {
        const valid = (0, advocate_export_1.validateStrictQuery)(req.query, []);
        if (!valid.ok) {
            (0, advocate_export_1.setPrivateNoStore)(res);
            return res.status(400).json({ error: 'invalid_query', detail: valid.detail });
        }
        const state = await store.loadCharterState(ctx.pool, sub, String(req.params.id));
        if (!state)
            return res.status(404).json({ error: 'charter not found' });
        const slug = String(state.charter.slug || 'charter').replace(/[^a-z0-9-]/g, '-');
        return (0, advocate_export_1.sendAttachment)(res, {
            filename: `${slug}-briefs.csv`,
            contentType: 'text/csv; charset=utf-8',
            body: store.briefsToCsv(state.briefs),
            headOnly: forceHead || req.method === 'HEAD',
        });
    });
}
function registerBriefsAndApprovals(router, ctx) {
    // Cockpit Approvals integration (oshal-app.yaml approvals: block)
    router.get('/approvals', owned(async (_req, res, sub) => {
        const rows = (await ctx.pool.query(`SELECT b.*, c.title AS charter_title FROM advocate_briefs b JOIN advocate_charters c ON c.id = b.charter_id WHERE b.owner_sub = $1 AND b.status = 'pending' ORDER BY b.created_at ASC`, [sub])).rows;
        const approvals = rows.map((b) => ({
            id: b.id, title: b.title, summary: b.recommendation, kind: b.kind, charter_title: b.charter_title,
            one_time_cents: Number(b.one_time_cents), monthly_cents: Number(b.monthly_cents),
            options: JSON.parse(b.options_json || '[]'), pros_cons: JSON.parse(b.pros_cons_json || '{}'), status: b.status,
        }));
        res.json({ approvals });
    }));
    router.post('/charters/:id/briefs', owned(async (req, res, sub) => {
        if (needsConfirm(req, res))
            return;
        reply(res, await store.createBrief(ctx.pool, sub, String(req.params.id), req.body || {}));
    }));
    router.get('/charters/:id/export.csv', briefsCsvHandler(ctx, false));
    if (typeof router.head === 'function') {
        router.head('/charters/:id/export.csv', briefsCsvHandler(ctx, true));
    }
    router.post('/approvals/:id/decide', owned(async (req, res, sub) => {
        if (needsConfirm(req, res))
            return;
        const decision = String(req.body?.decision || req.body?.action || 'decline');
        reply(res, await store.decideBrief(ctx.pool, sub, String(req.params.id), decision, req.body?.note || req.body?.reason, ownerActor(req)));
    }));
    router.post('/charters/:id/requests', owned(async (req, res, sub) => {
        if (needsConfirm(req, res))
            return;
        return addRequestRoute(ctx, req, res, sub);
    }));
}
function registerCyclesAndReports(router, ctx) {
    router.post('/charters/:id/cycle', owned(async (req, res, sub) => {
        if (needsConfirm(req, res))
            return;
        const notify = typeof ctx.notify?.send === 'function' ? (p) => ctx.notify.send(p) : null;
        reply(res, await store.runWakeCycle(ctx.pool, sub, String(req.params.id), req.body || {}, notify));
    }));
    router.post('/heartbeat', owned(async (_req, res, sub) => {
        const active = (await ctx.pool.query(`SELECT id FROM advocate_charters WHERE owner_sub = $1 AND status = 'active'`, [sub])).rows;
        const notify = typeof ctx.notify?.send === 'function' ? (p) => ctx.notify.send(p) : null;
        const results = [];
        for (const c of active)
            results.push(await store.runWakeCycle(ctx.pool, sub, c.id, {}, notify));
        res.json({ ok: true, checked: results.length, results });
    }));
    router.post('/charters/:id/reports', owned(async (req, res, sub) => {
        if (needsConfirm(req, res))
            return;
        reply(res, await store.createExecutiveReport(ctx.pool, sub, String(req.params.id), req.body?.period_label));
    }));
    router.get('/charters/:id/reports', owned(async (req, res, sub) => {
        const rows = (await ctx.pool.query('SELECT * FROM advocate_reports WHERE owner_sub = $1 AND charter_id = $2 ORDER BY created_at DESC LIMIT 30', [sub, String(req.params.id)])).rows;
        res.json({ reports: rows });
    }));
}
