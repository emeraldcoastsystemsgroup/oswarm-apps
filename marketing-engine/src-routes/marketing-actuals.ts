/**
 *
 * @module marketing-actuals
 */

import type { Request, Response, Router } from 'express';
import type { AppContext } from '@/app/composition/app-context';
import { buildOwnerRlsPolicyStatements, runRuntimeSchemaBootstrap } from '@/shared/services/database';
import {
  computeMessagingUsageActuals, normalizeActualInput, normalizeIsoDate,
  normalizeReferenceId, summarizeCampaignActuals,
} from './marketing-actuals-model';
import {
  UUID_RE, authed, loadCampaign, logger, rows, safeRows, type QueryablePool,
} from './marketing-support';

/** Lazy-DDL mirror of migrations/012-marketing-actuals.sql. */
const ACTUALS_DDL: string[] = [
  `CREATE TABLE IF NOT EXISTS oshal_marketing_campaign_actuals (
    actual_id     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_sub     TEXT NOT NULL,
    campaign_id   UUID NOT NULL REFERENCES oshal_marketing_campaigns (campaign_id) ON DELETE CASCADE,
    source        TEXT NOT NULL CHECK (source IN ('manual','plaid','email','sms','ads','invoice')),
    channel       TEXT NOT NULL,
    amount_cents  BIGINT NOT NULL CHECK (amount_cents > 0),
    occurred_on   DATE NOT NULL,
    reference_id  TEXT,
    note          TEXT NOT NULL DEFAULT '',
    evidence      JSONB NOT NULL DEFAULT '{}',
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_oshal_marketing_campaign_actuals_owner_camp
    ON oshal_marketing_campaign_actuals (owner_sub, campaign_id, occurred_on DESC)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_oshal_marketing_campaign_actuals_owner_ref
    ON oshal_marketing_campaign_actuals (owner_sub, campaign_id, source, reference_id)
    WHERE reference_id IS NOT NULL`,
];

/** @description Ensure the 012-marketing-actuals table + exact-owner FORCE RLS at lazy DDL. */
export async function ensureActualsSchema(pool: AppContext['pool']): Promise<void> {
  await runRuntimeSchemaBootstrap({
    pool,
    moduleName: 'marketing-actuals',
    statements: [
      ...ACTUALS_DDL,
      ...buildOwnerRlsPolicyStatements('oshal_marketing_campaign_actuals', 'owner_sub'),
    ],
    requirements: [
      {
        table: 'oshal_marketing_campaign_actuals',
        columns: ['actual_id', 'owner_sub', 'campaign_id', 'source', 'channel', 'amount_cents', 'occurred_on', 'reference_id', 'evidence'],
      },
    ],
  });
}

/** Read owner-scoped actuals for one campaign (degrades cleanly if schema not yet initialized). */
export async function listCampaignActualRows(
  pool: QueryablePool,
  sub: string,
  campaignId: string,
): Promise<Array<Record<string, unknown>>> {
  return safeRows(
    pool,
    `SELECT actual_id, campaign_id, source, channel, amount_cents, occurred_on, reference_id, note, evidence, created_at, updated_at
       FROM oshal_marketing_campaign_actuals
      WHERE owner_sub = $1 AND campaign_id = $2
      ORDER BY occurred_on DESC, created_at DESC`,
    [sub, campaignId],
  );
}

async function upsertActualRow(
  pool: QueryablePool,
  sub: string,
  campaignId: string,
  item: { source: string; channel: string; amountCents: number; occurredOn: string; referenceId: string | null; note: string; evidence: Record<string, unknown> },
): Promise<Record<string, unknown>> {
  if (item.referenceId) {
    const updated = (await rows(
      pool,
      `UPDATE oshal_marketing_campaign_actuals
          SET channel = $1, amount_cents = $2, occurred_on = $3, note = $4, evidence = $5::jsonb, updated_at = now()
        WHERE owner_sub = $6 AND campaign_id = $7 AND source = $8 AND reference_id = $9
        RETURNING *`,
      [item.channel, item.amountCents, item.occurredOn, item.note, JSON.stringify(item.evidence), sub, campaignId, item.source, item.referenceId],
    ))[0];
    if (updated) return updated;
  }
  const inserted = (await rows(
    pool,
    `INSERT INTO oshal_marketing_campaign_actuals
       (owner_sub, campaign_id, source, channel, amount_cents, occurred_on, reference_id, note, evidence)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb)
     RETURNING *`,
    [sub, campaignId, item.source, item.channel, item.amountCents, item.occurredOn, item.referenceId, item.note, JSON.stringify(item.evidence)],
  ))[0];
  return inserted;
}

/** @description GET /campaigns/:id/actuals — list campaign actuals and integer-cent rollups. */
export async function listCampaignActuals(
  ctx: AppContext,
  sub: string,
  req: Request,
  res: Response,
): Promise<void> {
  const campaignId = String(req.params.id || '');
  const campaign = await loadCampaign(ctx.pool, sub, campaignId);
  if (!campaign) {
    res.status(404).json({ error: 'campaign_not_found' });
    return;
  }
  const actuals = await listCampaignActualRows(ctx.pool, sub, campaignId);
  res.json({ campaignId, actuals, summary: summarizeCampaignActuals(actuals) });
}

/** @description POST /campaigns/:id/actuals — record a manual, tagged transaction (Plaid), ads, or invoice actual. */
export async function recordCampaignActual(
  ctx: AppContext,
  sub: string,
  req: Request,
  res: Response,
): Promise<void> {
  const campaignId = String(req.params.id || '');
  const campaign = await loadCampaign(ctx.pool, sub, campaignId);
  if (!campaign) {
    res.status(404).json({ error: 'campaign_not_found' });
    return;
  }
  const parsed = normalizeActualInput(req.body);
  if (!parsed.ok) {
    res.status(400).json({ error: parsed.error, message: parsed.message });
    return;
  }
  const saved = await upsertActualRow(ctx.pool, sub, campaignId, parsed.value);
  const actuals = await listCampaignActualRows(ctx.pool, sub, campaignId);
  res.status(201).json({ actual: saved, summary: summarizeCampaignActuals(actuals) });
}

/** @description DELETE /campaigns/:id/actuals/:actualId — delete one recorded actual by id. */
export async function deleteCampaignActual(
  ctx: AppContext,
  sub: string,
  req: Request,
  res: Response,
): Promise<void> {
  const campaignId = String(req.params.id || '');
  const actualId = String(req.params.actualId || '');
  if (!UUID_RE.test(actualId)) {
    res.status(404).json({ error: 'actual_not_found' });
    return;
  }
  const campaign = await loadCampaign(ctx.pool, sub, campaignId);
  if (!campaign) {
    res.status(404).json({ error: 'campaign_not_found' });
    return;
  }
  const removed = (await rows(
    ctx.pool,
    `DELETE FROM oshal_marketing_campaign_actuals
      WHERE owner_sub = $1 AND campaign_id = $2 AND actual_id = $3
      RETURNING actual_id, source, reference_id`,
    [sub, campaignId, actualId],
  ))[0];
  if (!removed) {
    res.status(404).json({ error: 'actual_not_found' });
    return;
  }
  const actuals = await listCampaignActualRows(ctx.pool, sub, campaignId);
  res.json({ deleted: true, actualId: removed.actual_id, source: removed.source, referenceId: removed.reference_id, summary: summarizeCampaignActuals(actuals) });
}

/** @description DELETE /campaigns/:id/actuals/by-tag/:transactionId — untagging a transaction removes its actual. */
export async function untagTransactionActual(
  ctx: AppContext,
  sub: string,
  req: Request,
  res: Response,
): Promise<void> {
  const campaignId = String(req.params.id || '');
  const transactionId = normalizeReferenceId(req.params.transactionId);
  if (!transactionId) {
    res.status(400).json({ error: 'invalid_transaction_id', message: 'transactionId is invalid.' });
    return;
  }
  const campaign = await loadCampaign(ctx.pool, sub, campaignId);
  if (!campaign) {
    res.status(404).json({ error: 'campaign_not_found' });
    return;
  }
  const removed = (await rows(
    ctx.pool,
    `DELETE FROM oshal_marketing_campaign_actuals
      WHERE owner_sub = $1 AND campaign_id = $2 AND source = 'plaid' AND reference_id = $3
      RETURNING actual_id, reference_id`,
    [sub, campaignId, transactionId],
  ))[0];
  if (!removed) {
    res.status(404).json({ error: 'tag_not_found' });
    return;
  }
  const actuals = await listCampaignActualRows(ctx.pool, sub, campaignId);
  res.json({ untagged: true, transactionId, removedActualId: removed.actual_id, summary: summarizeCampaignActuals(actuals) });
}

async function queryDeliveredMessagingIds(
  pool: QueryablePool,
  sub: string,
  campaignId: string,
  fromDate: string | null,
  toDate: string | null,
): Promise<{ emailIds: string[]; smsIds: string[] }> {
  const emailRows = await safeRows(
    pool,
    `SELECT d.delivery_id
       FROM oshal_marketing_deliveries d
       JOIN oshal_marketing_messages m
         ON m.message_id = d.message_id AND m.owner_sub = d.owner_sub
      WHERE d.owner_sub = $1
        AND m.campaign_id = $2
        AND d.status IN ('sent', 'delivered')
        AND ($3::date IS NULL OR d.created_at::date >= $3::date)
        AND ($4::date IS NULL OR d.created_at::date <= $4::date)`,
    [sub, campaignId, fromDate, toDate],
  );
  const smsRows = await safeRows(
    pool,
    `SELECT sms_id
       FROM oshal_marketing_sms_queue
      WHERE owner_sub = $1
        AND status = 'sent'
        AND ($2::date IS NULL OR created_at::date >= $2::date)
        AND ($3::date IS NULL OR created_at::date <= $3::date)`,
    [sub, fromDate, toDate],
  );
  return {
    emailIds: emailRows.map((r) => String(r.delivery_id || '')).filter(Boolean),
    smsIds: smsRows.map((r) => String(r.sms_id || '')).filter(Boolean),
  };
}

/**
 * @description POST /campaigns/:id/actuals/sync-messaging — compute and record email & SMS usage
 * cost actuals directly from delivered ledger rows with structured evidence.
 */
export async function syncMessagingUsageActuals(
  ctx: AppContext,
  sub: string,
  req: Request,
  res: Response,
): Promise<void> {
  const campaignId = String(req.params.id || '');
  const campaign = await loadCampaign(ctx.pool, sub, campaignId);
  if (!campaign) {
    res.status(404).json({ error: 'campaign_not_found' });
    return;
  }
  const b = (req.body ?? {}) as Record<string, unknown>;
  const fromDate = b.fromDate ? normalizeIsoDate(b.fromDate) : null;
  const toDate = b.toDate ? normalizeIsoDate(b.toDate) : null;
  if ((b.fromDate && !fromDate) || (b.toDate && !toDate)) {
    res.status(400).json({ error: 'invalid_date_window', message: 'fromDate and toDate must be YYYY-MM-DD.' });
    return;
  }
  const { emailIds, smsIds } = await queryDeliveredMessagingIds(ctx.pool, sub, campaignId, fromDate, toDate);
  const occurredOn = toDate || new Date().toISOString().slice(0, 10);
  const windowKey = fromDate || toDate ? `${fromDate || 'start'}..${toDate || occurredOn}` : occurredOn;
  const computed = computeMessagingUsageActuals({
    emailDeliveryIds: emailIds,
    smsDeliveryIds: smsIds,
    emailUnitCostMicros: b.emailUnitCostMicros,
    smsUnitCostMicros: b.smsUnitCostMicros,
    occurredOn,
    windowKey,
  });
  if (!computed.ok) {
    res.status(400).json({ error: computed.error, message: computed.message });
    return;
  }
  const saved: Array<Record<string, unknown>> = [];
  for (const draft of computed.value.drafts) {
    saved.push(await upsertActualRow(ctx.pool, sub, campaignId, draft));
  }
  const actuals = await listCampaignActualRows(ctx.pool, sub, campaignId);
  res.json({
    synced: saved.length,
    recordedActuals: saved,
    skippedChannels: computed.value.skippedChannels,
    summary: summarizeCampaignActuals(actuals),
  });
}

/** @description Register P2 campaign actuals routes under /api/marketing (oidc). */
export function registerActualsRoutes(router: Router, ctx: AppContext): void {
  ensureActualsSchema(ctx.pool).catch((err) => logger.error({ err }, 'Failed to ensure marketing-engine actuals schema'));
  router.get('/campaigns/:id/actuals', authed(ctx, listCampaignActuals));
  router.post('/campaigns/:id/actuals', authed(ctx, recordCampaignActual));
  router.delete('/campaigns/:id/actuals/by-tag/:transactionId', authed(ctx, untagTransactionActual));
  router.delete('/campaigns/:id/actuals/:actualId', authed(ctx, deleteCampaignActual));
  router.post('/campaigns/:id/actuals/sync-messaging', authed(ctx, syncMessagingUsageActuals));
}
