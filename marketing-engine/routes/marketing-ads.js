"use strict";
/**
 *
 * @module marketing-ads
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.ensureAdsSchema = ensureAdsSchema;
exports.getAdsSummary = getAdsSummary;
exports.recordAdSpend = recordAdSpend;
exports.createAdBudgetProposal = createAdBudgetProposal;
exports.decideAdBudgetProposal = decideAdBudgetProposal;
exports.applyAdBudgetProposal = applyAdBudgetProposal;
exports.registerAdsRoutes = registerAdsRoutes;
const database_1 = require("@/shared/services/database");
const explicit_write_confirmation_1 = require("@/shared/security/explicit-write-confirmation");
const marketing_ads_model_1 = require("./marketing-ads-model");
const marketing_support_1 = require("./marketing-support");
const ADS_DDL = [
    `CREATE TABLE IF NOT EXISTS oshal_marketing_ad_spend_daily (
    spend_id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_sub             TEXT NOT NULL,
    campaign_id           UUID NOT NULL REFERENCES oshal_marketing_campaigns (campaign_id) ON DELETE CASCADE,
    platform              TEXT NOT NULL CHECK (platform IN ('google_ads','microsoft_ads','meta_ads','linkedin_ads')),
    external_campaign_ref TEXT NOT NULL,
    spend_date            DATE NOT NULL,
    spend_cents           BIGINT NOT NULL CHECK (spend_cents >= 0),
    impressions           BIGINT NOT NULL DEFAULT 0 CHECK (impressions >= 0),
    clicks                BIGINT NOT NULL DEFAULT 0 CHECK (clicks >= 0),
    conversions           INTEGER NOT NULL DEFAULT 0 CHECK (conversions >= 0),
    currency              TEXT NOT NULL DEFAULT 'USD',
    actual_id             UUID REFERENCES oshal_marketing_campaign_actuals (actual_id) ON DELETE SET NULL,
    evidence              JSONB NOT NULL DEFAULT '{}',
    created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (owner_sub, platform, external_campaign_ref, spend_date)
  )`,
    `CREATE INDEX IF NOT EXISTS idx_oshal_marketing_ad_spend_daily_owner_date
    ON oshal_marketing_ad_spend_daily (owner_sub, spend_date DESC)`,
    `CREATE TABLE IF NOT EXISTS oshal_marketing_ad_budget_proposals (
    proposal_id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_sub             TEXT NOT NULL,
    campaign_id           UUID NOT NULL REFERENCES oshal_marketing_campaigns (campaign_id) ON DELETE CASCADE,
    platform              TEXT NOT NULL CHECK (platform IN ('google_ads','microsoft_ads','meta_ads','linkedin_ads')),
    external_campaign_ref TEXT NOT NULL,
    cycle_month           TEXT NOT NULL,
    current_daily_cents   BIGINT NOT NULL CHECK (current_daily_cents >= 0),
    proposed_daily_cents  BIGINT NOT NULL CHECK (proposed_daily_cents >= 0),
    rationale             TEXT NOT NULL DEFAULT '',
    status                TEXT NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed','approved','rejected','applied')),
    proposed_by           TEXT NOT NULL DEFAULT 'ads-operator',
    decided_by            TEXT,
    decided_at            TIMESTAMPTZ,
    rejected_reason       TEXT NOT NULL DEFAULT '',
    applied_at            TIMESTAMPTZ,
    apply_receipt         JSONB,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
    `CREATE INDEX IF NOT EXISTS idx_oshal_marketing_ad_budget_proposals_owner_created
    ON oshal_marketing_ad_budget_proposals (owner_sub, created_at DESC)`,
];
/** @description Ensure 015-marketing-ads-proposals schema + exact-owner FORCE RLS at lazy DDL. */
async function ensureAdsSchema(pool) {
    await (0, database_1.runRuntimeSchemaBootstrap)({
        pool,
        moduleName: 'marketing-ads',
        statements: [
            ...ADS_DDL,
            ...(0, database_1.buildOwnerRlsPolicyStatements)('oshal_marketing_ad_spend_daily', 'owner_sub'),
            ...(0, database_1.buildOwnerRlsPolicyStatements)('oshal_marketing_ad_budget_proposals', 'owner_sub'),
        ],
        requirements: [
            { table: 'oshal_marketing_ad_spend_daily', columns: ['spend_id', 'owner_sub', 'campaign_id', 'platform', 'spend_cents'] },
            { table: 'oshal_marketing_ad_budget_proposals', columns: ['proposal_id', 'owner_sub', 'campaign_id', 'status', 'cycle_month'] },
        ],
    });
}
async function ownsCampaign(pool, sub, campaignId) {
    const hit = await (0, marketing_support_1.safeRows)(pool, 'SELECT campaign_id FROM oshal_marketing_campaigns WHERE user_sub = $1 AND campaign_id = $2 LIMIT 1', [sub, campaignId]);
    return Boolean(hit[0]?.campaign_id);
}
/** @description GET /ads/summary — owner-scoped per-platform spend, CPC/CPA, proposals, and applied cycles. */
async function getAdsSummary(ctx, sub, _req, res) {
    const spendRows = await (0, marketing_support_1.safeRows)(ctx.pool, `SELECT spend_id, campaign_id, platform, external_campaign_ref, spend_date, spend_cents,
            impressions, clicks, conversions, currency, actual_id, evidence, created_at, updated_at
       FROM oshal_marketing_ad_spend_daily
      WHERE owner_sub = $1
      ORDER BY spend_date DESC, created_at DESC
      LIMIT 200`, [sub]);
    const proposals = await (0, marketing_support_1.safeRows)(ctx.pool, `SELECT proposal_id, campaign_id, platform, external_campaign_ref, cycle_month,
            current_daily_cents, proposed_daily_cents, rationale, status, proposed_by,
            decided_by, decided_at, rejected_reason, applied_at, apply_receipt, created_at
       FROM oshal_marketing_ad_budget_proposals
      WHERE owner_sub = $1
      ORDER BY created_at DESC
      LIMIT 100`, [sub]);
    const summary = (0, marketing_ads_model_1.summarizeAdPlatformSpend)(spendRows, proposals);
    res.json({ ...summary, spendRows, proposals });
}
/** @description POST /ads/spend — idempotent daily paid ad spend upsert mirrored into campaign actuals. */
async function recordAdSpend(ctx, sub, req, res) {
    const norm = (0, marketing_ads_model_1.normalizeAdSpendInput)(req.body ?? {});
    if (!norm.ok) {
        res.status(400).json({ error: norm.error, message: norm.message });
        return;
    }
    const v = norm.value;
    if (!(await ownsCampaign(ctx.pool, sub, v.campaignId))) {
        res.status(404).json({ error: 'campaign_not_found' });
        return;
    }
    const evObj = {
        kind: 'ad_platform_daily',
        platform: v.platform,
        externalCampaignRef: v.externalCampaignRef,
        spendDate: v.spendDate,
        impressions: v.impressions,
        clicks: v.clicks,
        conversions: v.conversions,
        note: v.note || null,
    };
    let actualId = null;
    if (v.spendCents > 0) {
        const actualRows = await (0, marketing_support_1.rows)(ctx.pool, `INSERT INTO oshal_marketing_campaign_actuals
         (owner_sub, campaign_id, source, channel, amount_cents, occurred_on, reference_id, note, evidence)
       VALUES ($1,$2,'ads',$3,$4,$5::date,$6,$7,$8::jsonb)
       ON CONFLICT (owner_sub, campaign_id, source, reference_id) WHERE reference_id IS NOT NULL
       DO UPDATE SET amount_cents = EXCLUDED.amount_cents, occurred_on = EXCLUDED.occurred_on,
                     note = EXCLUDED.note, evidence = EXCLUDED.evidence, updated_at = now()
       RETURNING actual_id`, [sub, v.campaignId, v.platform, v.spendCents, v.spendDate, v.actualReferenceId, v.note || `${v.platform} ${v.externalCampaignRef} daily spend`, JSON.stringify(evObj)]);
        actualId = actualRows[0]?.actual_id ? String(actualRows[0].actual_id) : null;
    }
    const stored = (await (0, marketing_support_1.rows)(ctx.pool, `INSERT INTO oshal_marketing_ad_spend_daily
       (owner_sub, campaign_id, platform, external_campaign_ref, spend_date, spend_cents,
        impressions, clicks, conversions, currency, actual_id, evidence)
     VALUES ($1,$2,$3,$4,$5::date,$6,$7,$8,$9,$10,$11,$12::jsonb)
     ON CONFLICT (owner_sub, platform, external_campaign_ref, spend_date)
     DO UPDATE SET campaign_id = EXCLUDED.campaign_id, spend_cents = EXCLUDED.spend_cents,
                   impressions = EXCLUDED.impressions, clicks = EXCLUDED.clicks,
                   conversions = EXCLUDED.conversions, actual_id = EXCLUDED.actual_id,
                   evidence = EXCLUDED.evidence, updated_at = now()
     RETURNING *`, [sub, v.campaignId, v.platform, v.externalCampaignRef, v.spendDate, v.spendCents, v.impressions, v.clicks, v.conversions, v.currency, actualId, JSON.stringify(evObj)]))[0];
    res.status(201).json({ ok: true, spend: stored, mirroredActualId: actualId, actualReferenceId: v.actualReferenceId });
}
/** @description POST /ads/proposals — draft a proposed ad budget change (never modifies spend). */
async function createAdBudgetProposal(ctx, sub, req, res) {
    const norm = (0, marketing_ads_model_1.normalizeAdBudgetProposalInput)(req.body ?? {});
    if (!norm.ok) {
        res.status(400).json({ error: norm.error, message: norm.message });
        return;
    }
    const v = norm.value;
    if (!(await ownsCampaign(ctx.pool, sub, v.campaignId))) {
        res.status(404).json({ error: 'campaign_not_found' });
        return;
    }
    const stored = (await (0, marketing_support_1.rows)(ctx.pool, `INSERT INTO oshal_marketing_ad_budget_proposals
       (owner_sub, campaign_id, platform, external_campaign_ref, cycle_month,
        current_daily_cents, proposed_daily_cents, rationale, status, proposed_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'proposed',$9)
     RETURNING *`, [sub, v.campaignId, v.platform, v.externalCampaignRef, v.cycleMonth, v.currentDailyCents, v.proposedDailyCents, v.rationale, v.proposedBy]))[0];
    res.status(201).json({ ok: true, proposal: stored });
}
/** @description POST /ads/proposals/:proposalId/decide — confirm-gated approve or reject. */
async function decideAdBudgetProposal(ctx, sub, req, res) {
    const proposalId = String(req.params.proposalId || '').trim();
    const body = (req.body ?? {});
    const decision = body.decision === 'approve' ? 'approve' : body.decision === 'reject' ? 'reject' : null;
    if (!decision) {
        res.status(400).json({ error: 'invalid_decision', message: 'decision must be approve or reject.' });
        return;
    }
    const existing = (await (0, marketing_support_1.safeRows)(ctx.pool, 'SELECT * FROM oshal_marketing_ad_budget_proposals WHERE owner_sub = $1 AND proposal_id = $2 LIMIT 1', [sub, proposalId]))[0];
    if (!existing) {
        res.status(404).json({ error: 'proposal_not_found' });
        return;
    }
    if (existing.status !== 'proposed') {
        res.status(409).json({ error: 'proposal_already_decided', status: existing.status });
        return;
    }
    if (decision === 'approve' && !(0, explicit_write_confirmation_1.hasExplicitWriteConfirmation)(body)) {
        res.status(428).json((0, explicit_write_confirmation_1.confirmationRequiredPayload)('marketing-ads-proposal', 'Approve paid ad budget change proposal'));
        return;
    }
    const nextStatus = decision === 'approve' ? 'approved' : 'rejected';
    const rejectedReason = decision === 'reject' && typeof body.reason === 'string' ? body.reason.trim().slice(0, 300) : '';
    const updated = (await (0, marketing_support_1.rows)(ctx.pool, `UPDATE oshal_marketing_ad_budget_proposals
        SET status = $3, decided_by = $4, decided_at = now(), rejected_reason = $5, updated_at = now()
      WHERE owner_sub = $1 AND proposal_id = $2
      RETURNING *`, [sub, proposalId, nextStatus, sub, rejectedReason]))[0];
    res.json({ ok: true, proposal: updated });
}
/**
 * @description POST /ads/proposals/:proposalId/apply — fail-closed application of an APPROVED
 * ad budget change proposal. Strictly refuses proposed/rejected/applied rows with 409 and zero
 * writes, requires confirm:true (428), records deterministic write-intent receipt and budget ledger row.
 */
async function applyAdBudgetProposal(ctx, sub, req, res) {
    const proposalId = String(req.params.proposalId || '').trim();
    const body = (req.body ?? {});
    const existing = (await (0, marketing_support_1.safeRows)(ctx.pool, 'SELECT * FROM oshal_marketing_ad_budget_proposals WHERE owner_sub = $1 AND proposal_id = $2 LIMIT 1', [sub, proposalId]))[0];
    if (!existing) {
        res.status(404).json({ error: 'proposal_not_found' });
        return;
    }
    const gate = (0, marketing_ads_model_1.evaluateAdBudgetApplyGate)(existing, (0, explicit_write_confirmation_1.hasExplicitWriteConfirmation)(body));
    if (!gate.ok) {
        if (gate.status === 428) {
            res.status(428).json((0, explicit_write_confirmation_1.confirmationRequiredPayload)('marketing-ads-apply', 'Apply approved paid ad budget change'));
            return;
        }
        res.status(gate.status).json({ error: gate.error, message: gate.message, status: existing.status });
        return;
    }
    const receipt = (0, marketing_ads_model_1.buildAdWriteIntentReceipt)({
        proposal_id: String(existing.proposal_id),
        platform: String(existing.platform),
        external_campaign_ref: String(existing.external_campaign_ref),
        cycle_month: String(existing.cycle_month),
        current_daily_cents: Number(existing.current_daily_cents),
        proposed_daily_cents: Number(existing.proposed_daily_cents),
    });
    const updated = (await (0, marketing_support_1.rows)(ctx.pool, `UPDATE oshal_marketing_ad_budget_proposals
        SET status = 'applied', applied_at = now(), apply_receipt = $3::jsonb, updated_at = now()
      WHERE owner_sub = $1 AND proposal_id = $2
      RETURNING *`, [sub, proposalId, JSON.stringify(receipt)]))[0];
    await (0, marketing_support_1.safeRows)(ctx.pool, `INSERT INTO oshal_marketing_budget_ledger
       (user_sub, campaign_id, channel, field, old_value, new_value, status, proposed_by, decided_by, decided_at)
     VALUES ($1,$2,$3,'ad_budget_daily_cents',$4,$5,'applied',$6,$7,now())
     RETURNING entry_id`, [sub, existing.campaign_id, existing.platform, String(existing.current_daily_cents), String(existing.proposed_daily_cents), String(existing.proposed_by || 'ads-operator'), sub]);
    res.json({ ok: true, proposal: updated, writeIntent: receipt });
}
/** @description Register P6 paid ads spend actuals & approval-gated budget routes under /api/marketing. */
function registerAdsRoutes(router, ctx) {
    ensureAdsSchema(ctx.pool).catch((err) => marketing_support_1.logger.error({ err }, 'Failed to ensure marketing-engine ads schema'));
    router.get('/ads/summary', (0, marketing_support_1.authed)(ctx, getAdsSummary));
    router.post('/ads/spend', (0, marketing_support_1.authed)(ctx, recordAdSpend));
    router.post('/ads/proposals', (0, marketing_support_1.authed)(ctx, createAdBudgetProposal));
    router.post('/ads/proposals/:proposalId/decide', (0, marketing_support_1.authed)(ctx, decideAdBudgetProposal));
    router.post('/ads/proposals/:proposalId/apply', (0, marketing_support_1.authed)(ctx, applyAdBudgetProposal));
}
