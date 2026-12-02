/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                      | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com     | Accept the D&D package-local join code and preserve rollback to the legacy key.
 */

-- Extend the same exact active-campaign predicate. The new key takes
-- precedence if set. Owner, member, and trigger admission are unchanged.
ALTER POLICY dnd_campaigns_select ON dnd_campaigns USING (
  current_setting('oshal.is_operator', true) = 'on'
  OR owner_sub = NULLIF(current_setting('oshal.current_sub', true), '')
  OR NULLIF(current_setting('oshal.current_sub', true), '') = ANY(member_subs)
  OR (
    status = 'active'
    AND join_code = COALESCE(
      NULLIF(current_setting('dnd.join_code', true), ''),
      NULLIF(current_setting('oshal.dnd_join_code', true), '')
    )
  )
  OR campaign_id::text = NULLIF(current_setting('oshal.dnd_membership_campaign', true), '')
);

ALTER POLICY dnd_campaigns_update ON dnd_campaigns USING (
  current_setting('oshal.is_operator', true) = 'on'
  OR owner_sub = NULLIF(current_setting('oshal.current_sub', true), '')
  OR NULLIF(current_setting('oshal.current_sub', true), '') = ANY(member_subs)
  OR (
    status = 'active'
    AND join_code = COALESCE(
      NULLIF(current_setting('dnd.join_code', true), ''),
      NULLIF(current_setting('oshal.dnd_join_code', true), '')
    )
  )
  OR campaign_id::text = NULLIF(current_setting('oshal.dnd_membership_campaign', true), '')
) WITH CHECK (
  current_setting('oshal.is_operator', true) = 'on'
  OR owner_sub = NULLIF(current_setting('oshal.current_sub', true), '')
  OR NULLIF(current_setting('oshal.current_sub', true), '') = ANY(member_subs)
  OR (
    status = 'active'
    AND join_code = COALESCE(
      NULLIF(current_setting('dnd.join_code', true), ''),
      NULLIF(current_setting('oshal.dnd_join_code', true), '')
    )
  )
  OR campaign_id::text = NULLIF(current_setting('oshal.dnd_membership_campaign', true), '')
);
