/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ                 | AUTHOR                                      | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com   | Marketing Engine 0.6.13 P4 inbound SMS
 *     STOP/HELP/START compliance audit ledger: creates oshal_marketing_sms_inbound_events
 *     protected by exact-owner ENABLE + FORCE ROW LEVEL SECURITY (oshal.current_sub, no
 *     operator bypass) recording every processed inbound SMS compliance event, Twilio
 *     signature verification status, suppression/re-opt-in state changes, and CTIA reply text.
 *     Mirrored by the lazy-DDL chokepoint in src-routes/marketing-sms.ts.
 */

-- Owner-scoped inbound SMS compliance audit ledger (STOP, HELP, START/UNSTOP/YES).
CREATE TABLE IF NOT EXISTS oshal_marketing_sms_inbound_events (
  event_id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_sub             TEXT NOT NULL,
  phone_hash            TEXT NOT NULL,
  keyword               TEXT NOT NULL DEFAULT '',
  action                TEXT NOT NULL CHECK (action IN ('stop','help','start','none')),
  signature_verified    BOOLEAN NOT NULL DEFAULT FALSE,
  suppressed            BOOLEAN NOT NULL DEFAULT FALSE,
  revoked_consents      INTEGER NOT NULL DEFAULT 0,
  cancelled_queue_items INTEGER NOT NULL DEFAULT 0,
  reply_text            TEXT NOT NULL DEFAULT '',
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_oshal_marketing_sms_inbound_owner_created
  ON oshal_marketing_sms_inbound_events (owner_sub, created_at DESC);

-- Exact-owner FORCE-RLS on inbound SMS events (no operator bypass).
ALTER TABLE oshal_marketing_sms_inbound_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE oshal_marketing_sms_inbound_events FORCE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policy
    WHERE polname = 'oshal_marketing_sms_inbound_events_exact_owner'
      AND polrelid = 'oshal_marketing_sms_inbound_events'::regclass
  ) THEN
    CREATE POLICY oshal_marketing_sms_inbound_events_exact_owner ON oshal_marketing_sms_inbound_events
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
