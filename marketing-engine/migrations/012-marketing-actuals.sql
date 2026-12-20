/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ                 | AUTHOR                                      | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com   | Marketing Engine 0.6.12 P2 campaign actuals:
 *     adds oshal_marketing_campaign_actuals storing evidence-backed spend actuals per campaign
 *     from manual entry, tagged transactions (Plaid/ledger with idempotent reference_id and
 *     untag deletion), and email/SMS messaging usage cost synced from the delivery ledger,
 *     protected by exact-owner ENABLE + FORCE ROW LEVEL SECURITY (oshal.current_sub, no
 *     operator bypass). Mirrored by the lazy-DDL chokepoint in src-routes/marketing-actuals.ts.
 */

-- Owner-scoped campaign spend actuals with structured source evidence.
CREATE TABLE IF NOT EXISTS oshal_marketing_campaign_actuals (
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
);

CREATE INDEX IF NOT EXISTS idx_oshal_marketing_campaign_actuals_owner_camp
  ON oshal_marketing_campaign_actuals (owner_sub, campaign_id, occurred_on DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_oshal_marketing_campaign_actuals_owner_ref
  ON oshal_marketing_campaign_actuals (owner_sub, campaign_id, source, reference_id)
  WHERE reference_id IS NOT NULL;

-- Exact-owner FORCE-RLS on campaign actuals (no operator bypass).
ALTER TABLE oshal_marketing_campaign_actuals ENABLE ROW LEVEL SECURITY;
ALTER TABLE oshal_marketing_campaign_actuals FORCE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policy
    WHERE polname = 'oshal_marketing_campaign_actuals_exact_owner'
      AND polrelid = 'oshal_marketing_campaign_actuals'::regclass
  ) THEN
    CREATE POLICY oshal_marketing_campaign_actuals_exact_owner ON oshal_marketing_campaign_actuals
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
