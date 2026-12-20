/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ                 | AUTHOR                                      | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com   | Marketing Engine 0.6.15 P1 signed email
 *     delivery-event audit ledger: creates oshal_marketing_email_events protected by
 *     exact-owner ENABLE + FORCE ROW LEVEL SECURITY (oshal.current_sub, no operator bypass)
 *     recording verified Resend/Svix delivery, click, hard/soft bounce, and complaint events
 *     plus idempotency by (owner_sub, provider_event_id). Mirrored by the lazy-DDL
 *     chokepoint in src-routes/marketing-email-events.ts.
 */

-- Owner-scoped email delivery-event audit ledger (delivered, clicked, bounced, complained).
CREATE TABLE IF NOT EXISTS oshal_marketing_email_events (
  event_id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_sub          TEXT NOT NULL,
  delivery_id        UUID REFERENCES oshal_marketing_deliveries (delivery_id) ON DELETE SET NULL,
  provider           TEXT NOT NULL DEFAULT 'resend',
  provider_event_id  TEXT,
  event_type         TEXT NOT NULL CHECK (event_type IN ('delivered','clicked','bounced','complained','delivery_delayed')),
  bounce_type        TEXT NOT NULL DEFAULT '' CHECK (bounce_type IN ('hard','soft','')),
  recipient_hash     TEXT NOT NULL,
  signature_verified BOOLEAN NOT NULL DEFAULT FALSE,
  suppressed         BOOLEAN NOT NULL DEFAULT FALSE,
  revoked_consents   INTEGER NOT NULL DEFAULT 0,
  raw_reason         TEXT NOT NULL DEFAULT '',
  occurred_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_oshal_marketing_email_events_owner_created
  ON oshal_marketing_email_events (owner_sub, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_oshal_marketing_email_events_owner_prov_evt
  ON oshal_marketing_email_events (owner_sub, provider_event_id)
  WHERE provider_event_id IS NOT NULL;

-- Exact-owner FORCE-RLS on email delivery events (no operator bypass).
ALTER TABLE oshal_marketing_email_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE oshal_marketing_email_events FORCE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policy
    WHERE polname = 'oshal_marketing_email_events_exact_owner'
      AND polrelid = 'oshal_marketing_email_events'::regclass
  ) THEN
    CREATE POLICY oshal_marketing_email_events_exact_owner ON oshal_marketing_email_events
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
