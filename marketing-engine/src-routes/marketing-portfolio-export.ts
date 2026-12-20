/**
 *
 * @module marketing-portfolio-export
 */

import type { Request, Response, Router } from 'express';
import type { AppContext } from '@/app/composition/app-context';
import { authed, rows, safeRows, withChannelDefaults } from './marketing-support';
import {
  buildCampaignPortfolioSummary,
  buildPortfolioExportSnapshot,
  parsePortfolioFilters,
  renderPortfolioCsv,
  type CampaignPortfolioSummary,
  type PortfolioFilters,
} from './marketing-portfolio-export-model';

function setNoStore(res: Response): void {
  res.setHeader('cache-control', 'private, no-store');
  res.setHeader('x-content-type-options', 'nosniff');
}

async function loadPortfolioSummary(
  ctx: AppContext,
  sub: string,
  filters: PortfolioFilters,
): Promise<CampaignPortfolioSummary> {
  const [campaigns, channelRows, content, proposals] = await Promise.all([
    rows(
      ctx.pool,
      'SELECT campaign_id, slug, name, product, motion, status, stage, budget_monthly_usd, channels, updated_at FROM oshal_marketing_campaigns WHERE user_sub = $1 ORDER BY updated_at DESC LIMIT 200',
      [sub],
    ),
    safeRows(
      ctx.pool,
      'SELECT channel, enabled, standing_authorization, daily_cap, paused_reason FROM oshal_marketing_channel_authorizations WHERE user_sub = $1',
      [sub],
    ),
    safeRows(
      ctx.pool,
      'SELECT campaign_id, status FROM oshal_marketing_content WHERE user_sub = $1 LIMIT 1000',
      [sub],
    ),
    safeRows(
      ctx.pool,
      "SELECT campaign_id, status FROM oshal_marketing_budget_ledger WHERE user_sub = $1 AND status = 'proposed' LIMIT 200",
      [sub],
    ),
  ]);
  return buildCampaignPortfolioSummary({
    campaigns,
    channels: withChannelDefaults(sub, channelRows),
    content,
    proposals,
    filters,
  });
}

/** GET /campaigns/portfolio-summary — filtered caller-scoped campaign portfolio rollup. */
export async function getCampaignPortfolioSummary(
  ctx: AppContext,
  sub: string,
  req: Request,
  res: Response,
): Promise<void> {
  setNoStore(res);
  const parsed = parsePortfolioFilters(req.query as Record<string, unknown>);
  if (!parsed.ok) {
    res.status(400).json({ error: parsed.error });
    return;
  }
  const summary = await loadPortfolioSummary(ctx, sub, parsed.filters);
  res.json({ generatedAt: new Date().toISOString(), ...summary });
}

/** Shared GET/HEAD handler for native CSV and credential-free JSON portfolio exports. */
async function handlePortfolioExport(
  ctx: AppContext,
  sub: string,
  req: Request,
  res: Response,
  format: 'csv' | 'json',
  forceHead: boolean,
): Promise<void> {
  setNoStore(res);
  const parsed = parsePortfolioFilters(req.query as Record<string, unknown>);
  if (!parsed.ok) {
    res.status(400).json({ error: parsed.error });
    return;
  }
  const summary = await loadPortfolioSummary(ctx, sub, parsed.filters);
  const body = format === 'csv'
    ? renderPortfolioCsv(summary)
    : JSON.stringify(buildPortfolioExportSnapshot(summary), null, 2);
  res.setHeader('content-type', format === 'csv' ? 'text/csv; charset=utf-8' : 'application/json; charset=utf-8');
  res.setHeader('content-disposition', `attachment; filename="marketing-campaigns.${format}"`);
  res.setHeader('content-length', String(Buffer.byteLength(body, 'utf8')));
  if (forceHead || req.method === 'HEAD') {
    if (typeof res.end === 'function') { res.status(200).end(); return; }
    res.status(200).send('');
    return;
  }
  res.status(200).send(body);
}

/** Mount caller-scoped campaign portfolio summary and native CSV/JSON export routes. */
export function registerPortfolioExportRoutes(router: Router, ctx: AppContext): void {
  router.get('/campaigns/portfolio-summary', authed(ctx, getCampaignPortfolioSummary));
  if (typeof (router as any).head === 'function') {
    router.head('/campaigns/export.csv', authed(ctx, (c, sub, req, res) => handlePortfolioExport(c, sub, req, res, 'csv', true)));
    router.head('/campaigns/export.json', authed(ctx, (c, sub, req, res) => handlePortfolioExport(c, sub, req, res, 'json', true)));
  }
  router.get('/campaigns/export.csv', authed(ctx, (c, sub, req, res) => handlePortfolioExport(c, sub, req, res, 'csv', false)));
  router.get('/campaigns/export.json', authed(ctx, (c, sub, req, res) => handlePortfolioExport(c, sub, req, res, 'json', false)));
}
