-- CHANGE LOG
-- -----------------------------------------------------------------------------
-- SEQ | AUTHOR                                  | DESCRIPTION
-- -----------------------------------------------------------------------------
-- 1   | maintainer@emeraldcoastsystemsgroup.com | Add 1099 subcontractor vetting (W-9 + COI insurance expiry gate), job dispatch offers and automatic payout/margin tracking (2026 $2,000 1099-NEC threshold) to service-ops. Top-level FORCE RLS bound to oshal.current_sub.
-- 2   | maintainer@emeraldcoastsystemsgroup.com | Replace owner-locale SQL DEFAULT literal on zones_json with generic '[]' for public catalog admission (0 rows applied across all live installations).

CREATE TABLE IF NOT EXISTS svc_contractors (
  id TEXT PRIMARY KEY,
  owner_sub TEXT NOT NULL,
  display_name TEXT NOT NULL,
  trade_pack TEXT NOT NULL CHECK (trade_pack IN ('handyman', 'cleaning', 'both')),
  phone TEXT NOT NULL,
  email TEXT,
  zones_json TEXT NOT NULL DEFAULT '[]',
  payout_split_bps INTEGER NOT NULL DEFAULT 6500 CHECK (payout_split_bps >= 1000 AND payout_split_bps <= 9500),
  w9_on_file BOOLEAN NOT NULL DEFAULT false,
  coi_expires_on TEXT,
  ytd_paid_cents BIGINT NOT NULL DEFAULT 0 CHECK (ytd_paid_cents >= 0),
  status TEXT NOT NULL DEFAULT 'vetting' CHECK (status IN ('vetting', 'active', 'paused', 'suspended')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS svc_dispatch_offers (
  id TEXT PRIMARY KEY,
  owner_sub TEXT NOT NULL,
  visit_id TEXT NOT NULL REFERENCES svc_visits(id) ON DELETE RESTRICT,
  contractor_id TEXT NOT NULL REFERENCES svc_contractors(id) ON DELETE RESTRICT,
  customer_price_cents BIGINT NOT NULL DEFAULT 0 CHECK (customer_price_cents >= 0),
  contractor_payout_cents BIGINT NOT NULL DEFAULT 0 CHECK (contractor_payout_cents >= 0),
  ecsg_margin_cents BIGINT NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'offered' CHECK (status IN ('offered', 'claimed', 'completed', 'paid', 'declined')),
  paid_date TEXT,
  ledger_entry_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_svc_dispatch_visit ON svc_dispatch_offers (owner_sub, visit_id, status);

ALTER TABLE svc_contractors ENABLE ROW LEVEL SECURITY;
ALTER TABLE svc_contractors FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS svc_contractors_owner ON svc_contractors;
CREATE POLICY svc_contractors_owner ON svc_contractors USING (owner_sub = current_setting('oshal.current_sub', true)) WITH CHECK (owner_sub = current_setting('oshal.current_sub', true));

ALTER TABLE svc_dispatch_offers ENABLE ROW LEVEL SECURITY;
ALTER TABLE svc_dispatch_offers FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS svc_dispatch_offers_owner ON svc_dispatch_offers;
CREATE POLICY svc_dispatch_offers_owner ON svc_dispatch_offers USING (owner_sub = current_setting('oshal.current_sub', true)) WITH CHECK (owner_sub = current_setting('oshal.current_sub', true));
