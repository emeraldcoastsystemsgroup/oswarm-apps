"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.callerSub = callerSub;
exports.createServiceOpsRoutes = createServiceOpsRoutes;
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
const express_1 = require("express");
const service_ops_export_1 = require("./service-ops-export");
const store = require('../lib/service-store');
const wf = require('../lib/service-workflows');
const contractors = require('../lib/service-contractors');
const { buildVoicemailTwiml } = require('../lib/service-voicemail');
function callerSub(req) {
    const user = req.oidc?.user;
    const sub = user?.sub || user?.oid;
    return sub ? String(sub) : null;
}
function owned(handler) {
    return async (req, res) => {
        if ((0, service_ops_export_1.hasCallerOverrideHeader)(req.headers)) {
            (0, service_ops_export_1.applyReadHeaders)(res);
            return res.status(403).json({ error: 'caller_override_refused' });
        }
        const sub = callerSub(req);
        if (!sub) {
            (0, service_ops_export_1.applyReadHeaders)(res);
            return res.status(401).json({ error: 'sign in required' });
        }
        try {
            return await handler(req, res, sub);
        }
        catch (error) {
            const msg = error instanceof Error ? error.message : String(error ?? '');
            const code = /changed.*retry/i.test(msg) ? 409 : 500;
            return res.status(code).json({ error: code === 409 ? 'record changed while saving; retry' : 'service-ops could not complete this request' });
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
function todayIso() {
    return new Date().toISOString().slice(0, 10);
}
function createServiceOpsRoutes(ctx) {
    if (ctx?.authorization && typeof ctx.authorization.registerResource === 'function') {
        ctx.authorization.registerResource('service-ops', { authorize: async ({ actor }) => Boolean(actor && actor.isActive === true) });
    }
    const router = (0, express_1.Router)();
    registerPages(router, ctx);
    registerSetupAndComms(router, ctx);
    registerLeadsAndQuotes(router, ctx);
    registerScheduleAndOps(router, ctx);
    registerBillingAndViews(router, ctx);
    registerContractors(router, ctx);
    (0, service_ops_export_1.registerServiceOpsExports)(router, ctx, owned);
    return router;
}
function registerPages(router, ctx) {
    const dir = node_path_1.default.join(ctx.appPackageDir || node_path_1.default.join(__dirname, '..'), 'tools');
    router.get('/', (_req, res) => res.type('html').send(node_fs_1.default.readFileSync(node_path_1.default.join(dir, 'service-ops.html'), 'utf8')));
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
function registerSetupAndComms(router, ctx) {
    router.get('/businesses', owned(async (_req, res, sub) => {
        const rows = (await ctx.pool.query('SELECT * FROM svc_businesses WHERE owner_sub = $1 ORDER BY display_name', [sub])).rows;
        res.json({ businesses: rows });
    }));
    router.post('/businesses/seed', owned(async (req, res, sub) => {
        if (needsConfirm(req, res))
            return;
        const list = Array.isArray(req.body?.businesses) && req.body.businesses.length ? req.body.businesses : store.DEFAULT_BUSINESSES;
        res.json({ ok: true, businesses: await store.ensureBusinesses(ctx.pool, sub, list) });
    }));
    router.put('/businesses/:id/phone', owned(async (req, res, sub) => {
        if (needsConfirm(req, res))
            return;
        reply(res, await store.updateBusinessPhone(ctx.pool, sub, String(req.params.id), req.body || {}));
    }));
    router.get('/businesses/:id/twiml', owned(async (req, res, sub) => {
        const biz = await store.getBusiness(ctx.pool, sub, String(req.params.id));
        if (!biz)
            return res.status(404).json({ error: 'business not found' });
        return res.type('application/xml').send(buildVoicemailTwiml(biz));
    }));
    router.post('/voicemails/ingest', owned(async (req, res, sub) => {
        if (needsConfirm(req, res))
            return;
        const notify = typeof ctx.notify?.send === 'function' ? (p) => ctx.notify.send(p) : null;
        reply(res, await store.ingestVoicemail(ctx.pool, sub, req.body || {}, notify));
    }));
    router.post('/voicemails/poll', owned(async (_req, res, sub) => {
        const businesses = (await ctx.pool.query('SELECT slug, display_name, phone_number FROM svc_businesses WHERE owner_sub = $1', [sub])).rows;
        res.json({ ok: true, polled_at: new Date().toISOString(), businesses: businesses.length, note: 'Connect Twilio in Swarm Connections to pull live recordings automatically.' });
    }));
    router.post('/sms/inbound', owned(async (req, res, sub) => {
        if (needsConfirm(req, res))
            return;
        reply(res, await store.ingestInboundSms(ctx.pool, sub, req.body || {}));
    }));
}
function registerLeadsAndQuotes(router, ctx) {
    router.get('/leads', owned(async (req, res, sub) => {
        const params = [sub];
        let sql = 'SELECT l.*, b.slug AS business_slug, b.display_name AS business_name, c.full_name, c.phone, c.email FROM svc_leads l JOIN svc_businesses b ON b.id = l.business_id LEFT JOIN svc_customers c ON c.id = l.customer_id WHERE l.owner_sub = $1';
        if (req.query.status) {
            params.push(String(req.query.status));
            sql += ` AND l.status = $${params.length}`;
        }
        sql += ' ORDER BY l.created_at DESC LIMIT 100';
        res.json({ leads: (await ctx.pool.query(sql, params)).rows });
    }));
    router.post('/leads', owned(async (req, res, sub) => {
        if (needsConfirm(req, res))
            return;
        reply(res, await store.createLead(ctx.pool, sub, req.body || {}));
    }));
    router.post('/properties', owned(async (req, res, sub) => {
        if (needsConfirm(req, res))
            return;
        if (!req.body?.customer_id || !req.body?.address_text)
            return res.status(422).json({ error: 'customer_id and address_text required' });
        return res.json({ ok: true, property: await store.addProperty(ctx.pool, sub, req.body) });
    }));
    router.get('/quotes', owned(async (_req, res, sub) => {
        const rows = (await ctx.pool.query('SELECT q.*, b.slug AS business_slug, c.full_name FROM svc_quotes q JOIN svc_businesses b ON b.id = q.business_id JOIN svc_customers c ON c.id = q.customer_id WHERE q.owner_sub = $1 ORDER BY q.created_at DESC LIMIT 100', [sub])).rows;
        res.json({ quotes: rows.map((r) => ({ ...r, total_cents: Number(r.total_cents), deposit_cents: Number(r.deposit_cents) })) });
    }));
    router.post('/quotes', owned(async (req, res, sub) => {
        if (needsConfirm(req, res))
            return;
        const out = await wf.createQuote(ctx.pool, sub, req.body || {});
        if (out.ok && typeof ctx.publicLinks?.publish === 'function') {
            try {
                await ctx.publicLinks.publish({ token: out.public_token, label: `Quote ${out.quote_number}` });
            }
            catch { /* token stays valid locally */ }
        }
        reply(res, out);
    }));
    router.post('/quotes/:id/accept', owned(async (req, res, sub) => {
        if (needsConfirm(req, res))
            return;
        reply(res, await wf.acceptQuote(ctx.pool, sub, String(req.params.id), req.body || {}));
    }));
}
function registerScheduleAndOps(router, ctx) {
    router.post('/visits', owned(async (req, res, sub) => {
        if (needsConfirm(req, res))
            return;
        reply(res, await wf.scheduleVisit(ctx.pool, sub, req.body || {}));
    }));
    router.post('/visits/:id/checklist', owned(async (req, res, sub) => {
        if (needsConfirm(req, res))
            return;
        reply(res, await wf.completeVisitChecklist(ctx.pool, sub, String(req.params.id), req.body || {}));
    }));
    router.post('/recurring-plans', owned(async (req, res, sub) => {
        if (needsConfirm(req, res))
            return;
        reply(res, await wf.createRecurringPlan(ctx.pool, sub, req.body || {}));
    }));
    router.post('/properties/:id/ical-sync', owned(async (req, res, sub) => {
        if (needsConfirm(req, res))
            return;
        reply(res, await wf.syncPropertyIcal(ctx.pool, sub, String(req.params.id), String(req.body?.ics || ''), req.body?.business));
    }));
    router.post('/issues/:id/refer-handyman', owned(async (req, res, sub) => {
        if (needsConfirm(req, res))
            return;
        reply(res, await wf.referIssueToHandyman(ctx.pool, sub, String(req.params.id)));
    }));
    router.get('/routes/day', owned(async (req, res, sub) => {
        const date = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.date || '')) ? String(req.query.date) : todayIso();
        res.json(await wf.planDayRoutes(ctx.pool, sub, date, req.query.business ? String(req.query.business) : undefined));
    }));
}
function registerBillingAndViews(router, ctx) {
    router.post('/invoices', owned(async (req, res, sub) => {
        if (needsConfirm(req, res))
            return;
        const out = await wf.issueInvoice(ctx.pool, sub, req.body || {});
        if (out.ok && typeof ctx.publicLinks?.publish === 'function') {
            try {
                await ctx.publicLinks.publish({ token: out.public_token, label: `Invoice ${out.invoice_number}` });
            }
            catch { /* token stays valid locally */ }
        }
        reply(res, out);
    }));
    router.post('/payments', owned(async (req, res, sub) => {
        if (needsConfirm(req, res))
            return;
        reply(res, await wf.recordPayment(ctx.pool, sub, req.body || {}));
    }));
    router.get('/today', owned(async (req, res, sub) => {
        const date = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.date || '')) ? String(req.query.date) : todayIso();
        const visits = (await ctx.pool.query('SELECT v.*, b.display_name AS business_name, p.label AS property_label, p.address_text FROM svc_visits v JOIN svc_businesses b ON b.id = v.business_id LEFT JOIN svc_properties p ON p.id = v.property_id WHERE v.owner_sub = $1 AND v.visit_date = $2 ORDER BY v.start_time', [sub, date])).rows;
        const openLeads = (await ctx.pool.query(`SELECT id, source, summary, urgency, caller_phone, sla_due_at FROM svc_leads WHERE owner_sub = $1 AND status IN ('new', 'contacted') ORDER BY created_at DESC LIMIT 25`, [sub])).rows;
        const unpaid = (await ctx.pool.query(`SELECT id, invoice_number, due_date, total_cents, balance_cents, status FROM svc_invoices WHERE owner_sub = $1 AND status IN ('issued', 'partial') ORDER BY due_date ASC LIMIT 25`, [sub])).rows;
        res.json({ date, visits, open_leads: openLeads, unpaid_invoices: unpaid.map((r) => ({ ...r, total_cents: Number(r.total_cents), balance_cents: Number(r.balance_cents) })) });
    }));
    router.get('/unpaid', owned(async (_req, res, sub) => {
        const rows = (await ctx.pool.query(`SELECT i.*, b.display_name AS business_name, c.full_name, c.phone FROM svc_invoices i JOIN svc_businesses b ON b.id = i.business_id JOIN svc_customers c ON c.id = i.customer_id WHERE i.owner_sub = $1 AND i.status IN ('issued', 'partial') ORDER BY i.due_date ASC`, [sub])).rows;
        res.json({ unpaid: rows.map((r) => ({ ...r, total_cents: Number(r.total_cents), balance_cents: Number(r.balance_cents) })) });
    }));
    router.get('/customers/:id/timeline', owned(async (req, res, sub) => {
        const cust = (await ctx.pool.query('SELECT * FROM svc_customers WHERE owner_sub = $1 AND id = $2', [sub, String(req.params.id)])).rows[0];
        if (!cust)
            return res.status(404).json({ error: 'customer not found' });
        const events = (await ctx.pool.query('SELECT * FROM svc_timeline WHERE owner_sub = $1 AND customer_id = $2 ORDER BY created_at DESC LIMIT 100', [sub, cust.id])).rows;
        const outbox = (await ctx.pool.query('SELECT id, channel, recipient, status, body, created_at FROM svc_outbox WHERE owner_sub = $1 AND customer_id = $2 ORDER BY created_at DESC LIMIT 50', [sub, cust.id])).rows;
        return res.json({ customer: cust, timeline: events, outbox });
    }));
}
function registerContractors(router, ctx) {
    router.get('/contractors', owned(async (_req, res, sub) => {
        const rows = (await ctx.pool.query('SELECT * FROM svc_contractors WHERE owner_sub = $1 ORDER BY display_name', [sub])).rows;
        res.json({ contractors: rows.map((r) => ({ ...r, ytd_paid_cents: Number(r.ytd_paid_cents || 0), zones: JSON.parse(r.zones_json || '[]') })) });
    }));
    router.post('/contractors', owned(async (req, res, sub) => {
        if (needsConfirm(req, res))
            return;
        reply(res, await contractors.addContractor(ctx.pool, sub, req.body || {}));
    }));
    router.post('/visits/:id/dispatch', owned(async (req, res, sub) => {
        if (needsConfirm(req, res))
            return;
        reply(res, await contractors.dispatchVisit(ctx.pool, sub, String(req.params.id), req.body || {}));
    }));
    router.post('/dispatch/:id/claim', owned(async (req, res, sub) => {
        if (needsConfirm(req, res))
            return;
        reply(res, await contractors.claimDispatch(ctx.pool, sub, String(req.params.id)));
    }));
    router.post('/dispatch/:id/payout', owned(async (req, res, sub) => {
        if (needsConfirm(req, res))
            return;
        reply(res, await contractors.payoutDispatch(ctx.pool, sub, String(req.params.id), req.body?.paid_date));
    }));
}
