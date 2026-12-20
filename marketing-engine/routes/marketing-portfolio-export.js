"use strict";
/**
 *
 * @module marketing-portfolio-export
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.getCampaignPortfolioSummary = getCampaignPortfolioSummary;
exports.registerPortfolioExportRoutes = registerPortfolioExportRoutes;
const marketing_support_1 = require("./marketing-support");
const marketing_portfolio_export_model_1 = require("./marketing-portfolio-export-model");
function setNoStore(res) {
    res.setHeader('cache-control', 'private, no-store');
    res.setHeader('x-content-type-options', 'nosniff');
}
async function loadPortfolioSummary(ctx, sub, filters) {
    const [campaigns, channelRows, content, proposals] = await Promise.all([
        (0, marketing_support_1.rows)(ctx.pool, 'SELECT campaign_id, slug, name, product, motion, status, stage, budget_monthly_usd, channels, updated_at FROM oshal_marketing_campaigns WHERE user_sub = $1 ORDER BY updated_at DESC LIMIT 200', [sub]),
        (0, marketing_support_1.safeRows)(ctx.pool, 'SELECT channel, enabled, standing_authorization, daily_cap, paused_reason FROM oshal_marketing_channel_authorizations WHERE user_sub = $1', [sub]),
        (0, marketing_support_1.safeRows)(ctx.pool, 'SELECT campaign_id, status FROM oshal_marketing_content WHERE user_sub = $1 LIMIT 1000', [sub]),
        (0, marketing_support_1.safeRows)(ctx.pool, "SELECT campaign_id, status FROM oshal_marketing_budget_ledger WHERE user_sub = $1 AND status = 'proposed' LIMIT 200", [sub]),
    ]);
    return (0, marketing_portfolio_export_model_1.buildCampaignPortfolioSummary)({
        campaigns,
        channels: (0, marketing_support_1.withChannelDefaults)(sub, channelRows),
        content,
        proposals,
        filters,
    });
}
/** GET /campaigns/portfolio-summary — filtered caller-scoped campaign portfolio rollup. */
async function getCampaignPortfolioSummary(ctx, sub, req, res) {
    setNoStore(res);
    const parsed = (0, marketing_portfolio_export_model_1.parsePortfolioFilters)(req.query);
    if (!parsed.ok) {
        res.status(400).json({ error: parsed.error });
        return;
    }
    const summary = await loadPortfolioSummary(ctx, sub, parsed.filters);
    res.json({ generatedAt: new Date().toISOString(), ...summary });
}
/** Shared GET/HEAD handler for native CSV and credential-free JSON portfolio exports. */
async function handlePortfolioExport(ctx, sub, req, res, format, forceHead) {
    setNoStore(res);
    const parsed = (0, marketing_portfolio_export_model_1.parsePortfolioFilters)(req.query);
    if (!parsed.ok) {
        res.status(400).json({ error: parsed.error });
        return;
    }
    const summary = await loadPortfolioSummary(ctx, sub, parsed.filters);
    const body = format === 'csv'
        ? (0, marketing_portfolio_export_model_1.renderPortfolioCsv)(summary)
        : JSON.stringify((0, marketing_portfolio_export_model_1.buildPortfolioExportSnapshot)(summary), null, 2);
    res.setHeader('content-type', format === 'csv' ? 'text/csv; charset=utf-8' : 'application/json; charset=utf-8');
    res.setHeader('content-disposition', `attachment; filename="marketing-campaigns.${format}"`);
    res.setHeader('content-length', String(Buffer.byteLength(body, 'utf8')));
    if (forceHead || req.method === 'HEAD') {
        if (typeof res.end === 'function') {
            res.status(200).end();
            return;
        }
        res.status(200).send('');
        return;
    }
    res.status(200).send(body);
}
/** Mount caller-scoped campaign portfolio summary and native CSV/JSON export routes. */
function registerPortfolioExportRoutes(router, ctx) {
    router.get('/campaigns/portfolio-summary', (0, marketing_support_1.authed)(ctx, getCampaignPortfolioSummary));
    if (typeof router.head === 'function') {
        router.head('/campaigns/export.csv', (0, marketing_support_1.authed)(ctx, (c, sub, req, res) => handlePortfolioExport(c, sub, req, res, 'csv', true)));
        router.head('/campaigns/export.json', (0, marketing_support_1.authed)(ctx, (c, sub, req, res) => handlePortfolioExport(c, sub, req, res, 'json', true)));
    }
    router.get('/campaigns/export.csv', (0, marketing_support_1.authed)(ctx, (c, sub, req, res) => handlePortfolioExport(c, sub, req, res, 'csv', false)));
    router.get('/campaigns/export.json', (0, marketing_support_1.authed)(ctx, (c, sub, req, res) => handlePortfolioExport(c, sub, req, res, 'json', false)));
}
