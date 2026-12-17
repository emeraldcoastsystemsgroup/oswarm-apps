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

// ---------------------------------------------------------------------------
// Schema + factory
// ---------------------------------------------------------------------------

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
    res.json({ proposals });
  }));
  router.post('/budget/proposals/:id/decide', authed(ctx, decideBudgetProposal));

  return router;
}
