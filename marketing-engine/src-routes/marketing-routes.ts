/**
 *
 * @module marketing-routes
 */

import { Router } from 'express';
import * as path from 'path';
import type { AppContext } from '@/app/composition/app-context';
import {
  LOAD_TIME_PACKAGE_DIR, authed, ensureSchema, logger, rows, servePage, withChannelDefaults,
} from './marketing-support';
import { putChannel } from './marketing-publish';
import {
  createCampaign, createDraft, getOverview, importCampaign, listContent, patchCampaign,
  publishContent, runLaunchChecklist, runResearch,
} from './marketing-campaigns';
import {
  createExperiment, decideBudgetProposal, getScorecard, getUtm, patchExperiment, rebuildScorecard,
} from './marketing-measure';
import { registerAudienceRoutes } from './marketing-audience';
import { registerComplianceRoutes } from './marketing-compliance';
import { registerOptInRoutes } from './marketing-optin';
import { registerBroadcastRoutes } from './marketing-broadcast';
import { registerSequenceRoutes } from './marketing-sequences';
import { registerLaunchRoutes } from './marketing-launch';
import { registerBudgetRoutes } from './marketing-budget';
import { registerAttributionRoutes } from './marketing-attribution';
import { registerSmsRoutes } from './marketing-sms';
import { registerActualsRoutes } from './marketing-actuals';
import { registerEmailEventRoutes } from './marketing-email-events';
import { registerAdsRoutes } from './marketing-ads';
import { registerPortfolioExportRoutes } from './marketing-portfolio-export';

// ---------------------------------------------------------------------------
// Schema + factory
// ---------------------------------------------------------------------------

/** @description Map proposed budget-ledger rows into cross-application approval items. */
export function formatBudgetApprovals(proposals: Record<string, unknown>[]): Record<string, unknown>[] {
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

function registerFeatureModules(router: Router, ctx: AppContext): void {
  registerAudienceRoutes(router, ctx);
  registerComplianceRoutes(router, ctx);
  registerOptInRoutes(router, ctx);
  registerBroadcastRoutes(router, ctx);
  registerSequenceRoutes(router, ctx);
  registerLaunchRoutes(router, ctx);
  registerBudgetRoutes(router, ctx);
  registerActualsRoutes(router, ctx);
  registerAttributionRoutes(router, ctx);
  registerSmsRoutes(router, ctx);
  registerEmailEventRoutes(router, ctx);
  registerAdsRoutes(router, ctx);
  registerPortfolioExportRoutes(router, ctx);
}

/**
 * @description Route factory for the marketing-engine package (mounted at /api/marketing, oidc,
 * requiresAuth). Serves the board surface at GET / and the caller-scoped JSON API around it; all
 * outward publishing runs the consent→cap→confirm→rail→run-ledger chain.
 * @param ctx - Framework app context (pool + appPackageDir).
 * @returns The Express router.
 */
export function createMarketingRoutes(ctx: AppContext): Router {
  const router = Router();
  const assetRoot = ctx.appPackageDir ? path.join(ctx.appPackageDir, 'tools') : path.join(LOAD_TIME_PACKAGE_DIR, 'tools');
  ensureSchema(ctx.pool).catch((err) => logger.error({ err }, 'Failed to ensure marketing-engine core schema'));

  router.get('/', servePage(assetRoot, 'marketing-engine.html'));
  router.get('/overview', authed(ctx, getOverview));
  router.get('/utm', authed(ctx, getUtm));

  router.post('/campaigns', authed(ctx, createCampaign));
  router.post('/campaigns/import', authed(ctx, importCampaign));
  router.patch('/campaigns/:id', authed(ctx, patchCampaign));

  router.get('/channels', authed(ctx, async (c, sub, _req, res) => {
    const channelRows = await rows(c.pool, 'SELECT * FROM oshal_marketing_channel_authorizations WHERE user_sub = $1', [sub]);
    res.json({ channels: withChannelDefaults(sub, channelRows) });
  }));
  router.put('/channels/:channel', authed(ctx, putChannel));

  router.post('/drafts', authed(ctx, createDraft));
  router.post('/research', authed(ctx, runResearch));
  router.post('/launch-checklist', authed(ctx, runLaunchChecklist));
  router.get('/content', authed(ctx, listContent));
  router.post('/content/:id/publish', authed(ctx, publishContent));

  router.get('/scorecard', authed(ctx, getScorecard));
  router.post('/scorecard/rebuild', authed(ctx, rebuildScorecard));

  router.get('/experiments', authed(ctx, async (c, sub, _req, res) => {
    const experiments = await rows(c.pool, 'SELECT * FROM oshal_marketing_experiments WHERE user_sub = $1 ORDER BY created_at DESC LIMIT 200', [sub]);
    res.json({ experiments });
  }));
  router.post('/experiments', authed(ctx, createExperiment));
  router.patch('/experiments/:id', authed(ctx, patchExperiment));

  router.get('/budget/proposals', authed(ctx, async (c, sub, _req, res) => {
    const proposals = await rows(c.pool, 'SELECT * FROM oshal_marketing_budget_ledger WHERE user_sub = $1 ORDER BY created_at DESC LIMIT 100', [sub]);
    res.json({ proposals, approvals: formatBudgetApprovals(proposals) });
  }));
  router.post('/budget/proposals/:id/decide', authed(ctx, decideBudgetProposal));

  registerFeatureModules(router, ctx);
  return router;
}
