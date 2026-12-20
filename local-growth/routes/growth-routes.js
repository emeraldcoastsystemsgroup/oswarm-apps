"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.callerSub = callerSub;
exports.createLocalGrowthRoutes = createLocalGrowthRoutes;
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
const express_1 = require("express");
const growth_export_1 = require("./growth-export");
const store = require('../lib/growth-store');
const { buildTwilioProvisionSpec, renderLocalFlyerHtml } = require('../lib/growth-phone-site');
function callerSub(req) {
    const user = req.oidc?.user;
    const sub = user?.sub || user?.oid;
    return sub ? String(sub) : null;
}
function owned(handler) {
    return async (req, res) => {
        if ((0, growth_export_1.refuseCallerOverride)(req, res))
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
            return res.status(code).json({ error: code === 409 ? 'growth record changed while saving; retry' : 'local-growth could not complete this request' });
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
function createLocalGrowthRoutes(ctx) {
    if (ctx?.authorization && typeof ctx.authorization.registerResource === 'function') {
        ctx.authorization.registerResource('local-growth', { authorize: async ({ actor }) => Boolean(actor && actor.isActive === true) });
    }
    const router = (0, express_1.Router)();
    registerPages(router, ctx);
    registerGbpAndPhone(router, ctx);
    registerAdsAndTraction(router, ctx);
    registerApprovalsAndPulse(router, ctx);
    (0, growth_export_1.registerGrowthExports)(router, ctx, owned);
    return router;
}
function registerPages(router, ctx) {
    const dir = node_path_1.default.join(ctx.appPackageDir || node_path_1.default.join(__dirname, '..'), 'tools');
    router.get('/', (_req, res) => res.type('html').send(node_fs_1.default.readFileSync(node_path_1.default.join(dir, 'local-growth.html'), 'utf8')));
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
function registerGbpAndPhone(router, ctx) {
    router.post('/seed-sample', owned(async (req, res, sub) => {
        if (needsConfirm(req, res))
            return;
        res.json(await store.seedSampleGrowth(ctx.pool, sub));
    }));
    router.get('/gbp', owned(async (_req, res, sub) => {
        const locations = (await ctx.pool.query('SELECT * FROM growth_gbp_locations WHERE owner_sub = $1 ORDER BY business_slug', [sub])).rows;
        const content = (await ctx.pool.query('SELECT * FROM growth_gbp_content WHERE owner_sub = $1 ORDER BY created_at ASC', [sub])).rows;
        res.json({
            locations: locations.map((l) => ({ ...l, payload: JSON.parse(l.payload_json || '{}'), service_areas: JSON.parse(l.service_areas_json || '[]') })),
            content,
        });
    }));
    router.post('/gbp/:slug/status', owned(async (req, res, sub) => {
        if (needsConfirm(req, res))
            return;
        reply(res, await store.updateGbpStatus(ctx.pool, sub, String(req.params.slug), String(req.body?.status || ''), req.body || {}));
    }));
    router.get('/phones', owned(async (_req, res, sub) => {
        const orders = (await ctx.pool.query('SELECT * FROM growth_phone_orders WHERE owner_sub = $1 ORDER BY business_slug', [sub])).rows;
        res.json({ orders: orders.map((o) => ({ ...o, monthly_cents: Number(o.monthly_cents), twilio_spec: buildTwilioProvisionSpec(o) })) });
    }));
    router.post('/phones/:slug/publish', owned(async (req, res, sub) => {
        if (needsConfirm(req, res))
            return;
        reply(res, await store.publishBusinessPhone(ctx.pool, sub, String(req.params.slug), String(req.body?.phone_e164 || ''), req.body?.website_url));
    }));
    router.get('/sites/config.json', owned(async (req, res, sub) => {
        const mode = req.query.mode === 'live' || req.query.mode === 'preview' ? String(req.query.mode) : undefined;
        res.json(await store.getSiteConfig(ctx.pool, sub, mode));
    }));
    router.get('/collateral/:slug/flyer.html', owned(async (req, res, sub) => {
        const cfg = await store.getSiteConfig(ctx.pool, sub);
        const slug = String(req.params.slug);
        const biz = slug.includes('cleaning') ? cfg.businesses.cleaning : cfg.businesses.handyman;
        const loc = (await ctx.pool.query('SELECT website_url FROM growth_gbp_locations WHERE owner_sub = $1 AND business_slug = $2', [sub, biz.slug])).rows[0];
        res.type('html').send(renderLocalFlyerHtml({ ...biz, website_url: loc?.website_url }, String(req.query.utm_campaign || 'local-door-hanger')));
    }));
}
function registerAdsAndTraction(router, ctx) {
    router.get('/campaigns', owned(async (_req, res, sub) => {
        const rows = (await ctx.pool.query('SELECT * FROM growth_ad_campaigns WHERE owner_sub = $1 ORDER BY created_at ASC', [sub])).rows;
        res.json({
            campaigns: rows.map((r) => ({
                ...r,
                daily_cap_cents: Number(r.daily_cap_cents),
                monthly_cap_cents: Number(r.monthly_cap_cents),
                spent_cents: Number(r.spent_cents),
                revenue_cents: Number(r.revenue_cents),
                geo_zips: JSON.parse(r.geo_zips_json || '[]'),
                keywords: JSON.parse(r.keywords_json || '[]'),
                negative_keywords: JSON.parse(r.negative_keywords_json || '[]'),
                creatives: JSON.parse(r.creatives_json || '[]'),
            })),
        });
    }));
    router.post('/campaigns/:id/metrics', owned(async (req, res, sub) => {
        if (needsConfirm(req, res))
            return;
        const b = req.body || {};
        const found = (await ctx.pool.query('SELECT id FROM growth_ad_campaigns WHERE owner_sub = $1 AND id = $2', [sub, String(req.params.id)])).rows[0];
        if (!found)
            return res.status(404).json({ error: 'campaign not found' });
        await ctx.pool.query(`UPDATE growth_ad_campaigns SET spent_cents = $1, leads_count = $2, booked_count = $3, revenue_cents = $4 WHERE owner_sub = $5 AND id = $6`, [Math.max(0, Math.trunc(Number(b.spent_cents || 0))), Math.max(0, Math.trunc(Number(b.leads_count || 0))),
            Math.max(0, Math.trunc(Number(b.booked_count || 0))), Math.max(0, Math.trunc(Number(b.revenue_cents || 0))), sub, found.id]);
        return res.json({ ok: true, id: found.id });
    }));
    router.get('/roas', owned(async (_req, res, sub) => res.json(await store.getRoasReport(ctx.pool, sub))));
    router.get('/citations', owned(async (_req, res, sub) => {
        const citations = (await ctx.pool.query('SELECT * FROM growth_citations WHERE owner_sub = $1 ORDER BY business_slug, directory', [sub])).rows;
        res.json({ citations });
    }));
}
function registerApprovalsAndPulse(router, ctx) {
    router.get('/outreach', owned(async (_req, res, sub) => {
        const targets = (await ctx.pool.query('SELECT * FROM growth_outreach_targets WHERE owner_sub = $1 ORDER BY created_at DESC', [sub])).rows;
        res.json({ targets });
    }));
    router.get('/approvals', owned(async (_req, res, sub) => {
        res.json({ approvals: await store.listPendingApprovals(ctx.pool, sub) });
    }));
    router.post('/approvals/:id/decide', owned(async (req, res, sub) => {
        if (needsConfirm(req, res))
            return;
        const decision = String(req.body?.decision || req.body?.action || 'decline');
        reply(res, await store.decideApproval(ctx.pool, sub, String(req.params.id), decision, req.body?.note || req.body?.reason));
    }));
    router.post('/pulse', owned(async (_req, res, sub) => {
        const pending = await store.listPendingApprovals(ctx.pool, sub);
        const roas = await store.getRoasReport(ctx.pool, sub);
        res.json({ ok: true, checked_at: new Date().toISOString(), pending_approvals: pending.length, totals: roas.totals });
    }));
}
