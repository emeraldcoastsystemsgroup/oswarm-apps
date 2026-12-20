"use strict";
/**
 *
 * @module marketing-routes
 */
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.formatBudgetApprovals = formatBudgetApprovals;
exports.createMarketingRoutes = createMarketingRoutes;
const express_1 = require("express");
const path = __importStar(require("path"));
const marketing_support_1 = require("./marketing-support");
const marketing_publish_1 = require("./marketing-publish");
const marketing_campaigns_1 = require("./marketing-campaigns");
const marketing_measure_1 = require("./marketing-measure");
const marketing_audience_1 = require("./marketing-audience");
const marketing_compliance_1 = require("./marketing-compliance");
const marketing_optin_1 = require("./marketing-optin");
const marketing_broadcast_1 = require("./marketing-broadcast");
const marketing_sequences_1 = require("./marketing-sequences");
const marketing_launch_1 = require("./marketing-launch");
const marketing_budget_1 = require("./marketing-budget");
const marketing_attribution_1 = require("./marketing-attribution");
const marketing_sms_1 = require("./marketing-sms");
const marketing_actuals_1 = require("./marketing-actuals");
const marketing_email_events_1 = require("./marketing-email-events");
const marketing_ads_1 = require("./marketing-ads");
const marketing_portfolio_export_1 = require("./marketing-portfolio-export");
// ---------------------------------------------------------------------------
// Schema + factory
// ---------------------------------------------------------------------------
/** @description Map proposed budget-ledger rows into cross-application approval items. */
function formatBudgetApprovals(proposals) {
    return proposals
        .filter((row) => row && row.status === 'proposed' && row.entry_id)
        .map((row) => {
        const id = String(row.entry_id);
        const field = String(row.field || 'budget');
        const next = String(row.new_value ?? '');
        const prev = row.old_value != null && String(row.old_value) !== '' ? ` (from ${String(row.old_value)})` : '';
        const ch = row.channel ? ` · ${String(row.channel)}` : '';
        const label = field === 'budget_monthly_usd'
            ? 'Monthly budget'
            : field === 'channel_allocation'
                ? 'Channel allocation'
                : field;
        return {
            id,
            category: 'Budget proposal',
            title: `${label}: ${next}${prev}`,
            summary: `Proposed by ${String(row.proposed_by || 'analyst')}${ch}`,
            createdAt: row.created_at || null,
            openHref: '/cockpit/?app=marketing-engine',
            approve: { method: 'POST', path: `/api/marketing/budget/proposals/${encodeURIComponent(id)}/decide`, body: { decision: 'approve', confirm: true }, label: 'Approve' },
            decline: { method: 'POST', path: `/api/marketing/budget/proposals/${encodeURIComponent(id)}/decide`, body: { decision: 'reject' }, label: 'Decline' },
        };
    });
}
function registerFeatureModules(router, ctx) {
    (0, marketing_audience_1.registerAudienceRoutes)(router, ctx);
    (0, marketing_compliance_1.registerComplianceRoutes)(router, ctx);
    (0, marketing_optin_1.registerOptInRoutes)(router, ctx);
    (0, marketing_broadcast_1.registerBroadcastRoutes)(router, ctx);
    (0, marketing_sequences_1.registerSequenceRoutes)(router, ctx);
    (0, marketing_launch_1.registerLaunchRoutes)(router, ctx);
    (0, marketing_budget_1.registerBudgetRoutes)(router, ctx);
    (0, marketing_actuals_1.registerActualsRoutes)(router, ctx);
    (0, marketing_attribution_1.registerAttributionRoutes)(router, ctx);
    (0, marketing_sms_1.registerSmsRoutes)(router, ctx);
    (0, marketing_email_events_1.registerEmailEventRoutes)(router, ctx);
    (0, marketing_ads_1.registerAdsRoutes)(router, ctx);
    (0, marketing_portfolio_export_1.registerPortfolioExportRoutes)(router, ctx);
}
/**
 * @description Route factory for the marketing-engine package (mounted at /api/marketing, oidc,
 * requiresAuth). Serves the board surface at GET / and the caller-scoped JSON API around it; all
 * outward publishing runs the consent→cap→confirm→rail→run-ledger chain.
 * @param ctx - Framework app context (pool + appPackageDir).
 * @returns The Express router.
 */
function createMarketingRoutes(ctx) {
    const router = (0, express_1.Router)();
    const assetRoot = ctx.appPackageDir ? path.join(ctx.appPackageDir, 'tools') : path.join(marketing_support_1.LOAD_TIME_PACKAGE_DIR, 'tools');
    (0, marketing_support_1.ensureSchema)(ctx.pool).catch((err) => marketing_support_1.logger.error({ err }, 'Failed to ensure marketing-engine core schema'));
    router.get('/', (0, marketing_support_1.servePage)(assetRoot, 'marketing-engine.html'));
    router.get('/overview', (0, marketing_support_1.authed)(ctx, marketing_campaigns_1.getOverview));
    router.get('/utm', (0, marketing_support_1.authed)(ctx, marketing_measure_1.getUtm));
    router.post('/campaigns', (0, marketing_support_1.authed)(ctx, marketing_campaigns_1.createCampaign));
    router.post('/campaigns/import', (0, marketing_support_1.authed)(ctx, marketing_campaigns_1.importCampaign));
    router.patch('/campaigns/:id', (0, marketing_support_1.authed)(ctx, marketing_campaigns_1.patchCampaign));
    router.get('/channels', (0, marketing_support_1.authed)(ctx, async (c, sub, _req, res) => {
        const channelRows = await (0, marketing_support_1.rows)(c.pool, 'SELECT * FROM oshal_marketing_channel_authorizations WHERE user_sub = $1', [sub]);
        res.json({ channels: (0, marketing_support_1.withChannelDefaults)(sub, channelRows) });
    }));
    router.put('/channels/:channel', (0, marketing_support_1.authed)(ctx, marketing_publish_1.putChannel));
    router.post('/drafts', (0, marketing_support_1.authed)(ctx, marketing_campaigns_1.createDraft));
    router.post('/research', (0, marketing_support_1.authed)(ctx, marketing_campaigns_1.runResearch));
    router.post('/launch-checklist', (0, marketing_support_1.authed)(ctx, marketing_campaigns_1.runLaunchChecklist));
    router.get('/content', (0, marketing_support_1.authed)(ctx, marketing_campaigns_1.listContent));
    router.post('/content/:id/publish', (0, marketing_support_1.authed)(ctx, marketing_campaigns_1.publishContent));
    router.get('/scorecard', (0, marketing_support_1.authed)(ctx, marketing_measure_1.getScorecard));
    router.post('/scorecard/rebuild', (0, marketing_support_1.authed)(ctx, marketing_measure_1.rebuildScorecard));
    router.get('/experiments', (0, marketing_support_1.authed)(ctx, async (c, sub, _req, res) => {
        const experiments = await (0, marketing_support_1.rows)(c.pool, 'SELECT * FROM oshal_marketing_experiments WHERE user_sub = $1 ORDER BY created_at DESC LIMIT 200', [sub]);
        res.json({ experiments });
    }));
    router.post('/experiments', (0, marketing_support_1.authed)(ctx, marketing_measure_1.createExperiment));
    router.patch('/experiments/:id', (0, marketing_support_1.authed)(ctx, marketing_measure_1.patchExperiment));
    router.get('/budget/proposals', (0, marketing_support_1.authed)(ctx, async (c, sub, _req, res) => {
        const proposals = await (0, marketing_support_1.rows)(c.pool, 'SELECT * FROM oshal_marketing_budget_ledger WHERE user_sub = $1 ORDER BY created_at DESC LIMIT 100', [sub]);
        res.json({ proposals, approvals: formatBudgetApprovals(proposals) });
    }));
    router.post('/budget/proposals/:id/decide', (0, marketing_support_1.authed)(ctx, marketing_measure_1.decideBudgetProposal));
    registerFeatureModules(router, ctx);
    return router;
}
