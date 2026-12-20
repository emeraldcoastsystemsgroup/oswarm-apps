/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ                 | AUTHOR                                      | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com   | Marketing Engine 0.6.16 P6 paid ads spend
 *     actuals and approval-gated budget proposals: creates oshal_marketing_ad_spend_daily
 *     (idempotent daily spend per platform/campaign ref mirroring into campaign actuals) and
 *     oshal_marketing_ad_budget_proposals (proposed -> approved -> applied lifecycle with
 *     monthly cycle tracking and deterministic write-intent receipts), both protected by
 *     exact-owner ENABLE + FORCE ROW LEVEL SECURITY (oshal.current_sub, no operator bypass).
 *     Mirrored by the lazy-DDL chokepoint in src-routes/marketing-ads.ts.
 */

-- Owner-scoped daily paid ad spend rows mirrored into oshal_marketing_campaign_actuals.
CREATE TABLE IF NOT EXISTS oshal_marketing_ad_spend_daily (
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
);

CREATE INDEX IF NOT EXISTS idx_oshal_marketing_ad_spend_daily_owner_date
  ON oshal_marketing_ad_spend_daily (owner_sub, spend_date DESC);

-- Exact-owner FORCE-RLS on daily ad spend (no operator bypass).
ALTER TABLE oshal_marketing_ad_spend_daily ENABLE ROW LEVEL SECURITY;
ALTER TABLE oshal_marketing_ad_spend_daily FORCE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policy
    WHERE polname = 'oshal_marketing_ad_spend_daily_exact_owner'
      AND polrelid = 'oshal_marketing_ad_spend_daily'::regclass
  ) THEN
    CREATE POLICY oshal_marketing_ad_spend_daily_exact_owner ON oshal_marketing_ad_spend_daily
      AS PERMISSIVE FOR ALL
      USING (
        owner_sub = current_setting('oshal.current_sub', true)
        AND current_setting('oshal.current_sub', true) <> ''
      )
      WITH CHECK (
        owner_sub = current_setting('oshal.current_sub', true)
        AND current_setting('oshal.current_sub', true) <> ''
      );
  END IF;
END $$;

-- Owner-scoped approval-gated paid ad budget change proposals and deterministic write-intent receipts.
CREATE TABLE IF NOT EXISTS oshal_marketing_ad_budget_proposals (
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
);

CREATE INDEX IF NOT EXISTS idx_oshal_marketing_ad_budget_proposals_owner_created
  ON oshal_marketing_ad_budget_proposals (owner_sub, created_at DESC);

-- Exact-owner FORCE-RLS on ad budget proposals (no operator bypass).
ALTER TABLE oshal_marketing_ad_budget_proposals ENABLE ROW LEVEL SECURITY;
ALTER TABLE oshal_marketing_ad_budget_proposals FORCE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policy
    WHERE polname = 'oshal_marketing_ad_budget_proposals_exact_owner'
      AND polrelid = 'oshal_marketing_ad_budget_proposals'::regclass
  ) THEN
    CREATE POLICY oshal_marketing_ad_budget_proposals_exact_owner ON oshal_marketing_ad_budget_proposals
      AS PERMISSIVE FOR ALL
      USING (
        owner_sub = current_setting('oshal.current_sub', true)
        AND current_setting('oshal.current_sub', true) <> ''
      )
      WITH CHECK (
        owner_sub = current_setting('oshal.current_sub', true)
        AND current_setting('oshal.current_sub', true) <> ''
      );
  END IF;
END $$;
