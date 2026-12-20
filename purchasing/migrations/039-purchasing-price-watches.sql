-- =============================================================================
-- Migration 039: Shopping price watches
-- -----------------------------------------------------------------------------
-- SEQ | AUTHOR                                  | DESCRIPTION
-- -----------------------------------------------------------------------------
-- 1   | maintainer@emeraldcoastsystemsgroup.com | 1.6.0: one row per person, retailer, exact catalog item and variant that
--     |                                         | person watches, with an optional target price and the last verified
--     |                                         | quote (price in cents, currency, stock, the page that sells it and its
--     |                                         | time). Row security is enabled and forced with Shopping's owner policy
--     |                                         | (the same predicate as buildOwnerRlsPolicyStatements), so the runtime
--     |                                         | role reads and changes only the current person's watches.
-- =============================================================================

CREATE TABLE IF NOT EXISTS shop_price_watches (
  watch_id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id         UUID NOT NULL DEFAULT '00000000-0000-4000-8000-00000000c001',
  user_sub          VARCHAR(255) NOT NULL,
  retailer          VARCHAR(40) NOT NULL DEFAULT 'walmart',
  product_id        VARCHAR(128) NOT NULL,
  variant           VARCHAR(120) NOT NULL DEFAULT '',
  title             TEXT NOT NULL,
  seller            TEXT,
  target_cents      INT CHECK (target_cents IS NULL OR target_cents > 0),
  location          TEXT,
  status            VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'stopped')),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  stopped_at        TIMESTAMPTZ,
  last_checked_at   TIMESTAMPTZ,
  last_verified_at  TIMESTAMPTZ,
  last_amount_cents INT,
  last_currency     VARCHAR(3),
  last_availability VARCHAR(20),
  last_url          TEXT,
  UNIQUE (user_sub, retailer, product_id, variant)
);

ALTER TABLE shop_price_watches ENABLE ROW LEVEL SECURITY;
ALTER TABLE shop_price_watches FORCE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policy
    WHERE polname = 'shop_price_watches_owner_or_operator' AND polrelid = 'shop_price_watches'::regclass
  ) THEN
    CREATE POLICY shop_price_watches_owner_or_operator ON shop_price_watches
      AS PERMISSIVE FOR ALL
      USING (
        user_sub = current_setting('oshal.current_sub', true)
        OR current_setting('oshal.is_operator', true) = 'on'
      )
      WITH CHECK (
        user_sub = current_setting('oshal.current_sub', true)
        OR current_setting('oshal.is_operator', true) = 'on'
      );
  END IF;
END $$;
