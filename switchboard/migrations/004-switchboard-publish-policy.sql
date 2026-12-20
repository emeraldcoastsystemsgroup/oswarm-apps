-- =============================================================================
-- Migration 004: Switchboard per-owner scheduled-publish opt-in and post approvals
-- -----------------------------------------------------------------------------
-- CHANGE LOG
-- -----------------------------------------------------------------------------
-- SEQ | AUTHOR                                    | DESCRIPTION
-- -----------------------------------------------------------------------------
-- 1   | maintainer@emeraldcoastsystemsgroup.com   | 0.7.8 (Marketing Suite P3): add
--     | per-owner scheduled-publishing opt-in (oshal_switchboard_publish_policy,
--     | default OFF) and content-bound pre-approval records
--     | (oshal_switchboard_post_approvals, keyed by post_id with body_sha256 and
--     | platform), both protected by ENABLE + FORCE ROW LEVEL SECURITY. Scheduled
--     | posts publish only when both SWITCHBOARD_PUBLISH_EXECUTOR and the owner's
--     | opt-in are enabled and the exact post copy is pre-approved.
-- =============================================================================

CREATE TABLE IF NOT EXISTS oshal_switchboard_publish_policy (
  user_sub                 TEXT PRIMARY KEY,
  scheduled_publish_opt_in BOOLEAN NOT NULL DEFAULT FALSE,
  armed_at                 TIMESTAMPTZ,
  disarmed_at              TIMESTAMPTZ,
  updated_at               TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS oshal_switchboard_post_approvals (
  post_id     UUID PRIMARY KEY,
  user_sub    TEXT NOT NULL,
  body_sha256 TEXT NOT NULL,
  platform    TEXT NOT NULL,
  approved_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_sb_post_approvals_user
  ON oshal_switchboard_post_approvals (user_sub, approved_at);

ALTER TABLE oshal_switchboard_publish_policy ENABLE ROW LEVEL SECURITY;
ALTER TABLE oshal_switchboard_publish_policy FORCE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policy
    WHERE polname = 'oshal_switchboard_publish_policy_owner_or_operator'
      AND polrelid = 'oshal_switchboard_publish_policy'::regclass
  ) THEN
    CREATE POLICY oshal_switchboard_publish_policy_owner_or_operator ON oshal_switchboard_publish_policy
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

ALTER TABLE oshal_switchboard_post_approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE oshal_switchboard_post_approvals FORCE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policy
    WHERE polname = 'oshal_switchboard_post_approvals_owner_or_operator'
      AND polrelid = 'oshal_switchboard_post_approvals'::regclass
  ) THEN
    CREATE POLICY oshal_switchboard_post_approvals_owner_or_operator ON oshal_switchboard_post_approvals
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
