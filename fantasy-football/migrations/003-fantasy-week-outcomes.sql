-- CHANGE LOG
-- -----------------------------------------------------------------------------
-- SEQ | AUTHOR                                      | DESCRIPTION
-- -----------------------------------------------------------------------------
-- 1   | maintainer@emeraldcoastsystemsgroup.com     | 0.5.0 (Backlog Item B): add opponent lineup snapshot, actual opponent score, and advised/started win-loss-tie outcome columns to ff_weeks so the week ledger compares realised win rate beside claimed P(win). Plain idempotent ALTER TABLE statements so PostgreSQL and the native kernel apply the same file; ff_weeks already carries forced exact-owner row security.

ALTER TABLE ff_weeks ADD COLUMN IF NOT EXISTS opponent_team_id INTEGER;
ALTER TABLE ff_weeks ADD COLUMN IF NOT EXISTS opponent_name TEXT;
ALTER TABLE ff_weeks ADD COLUMN IF NOT EXISTS opponent_started JSONB;
ALTER TABLE ff_weeks ADD COLUMN IF NOT EXISTS actual_opponent NUMERIC(7,2);
ALTER TABLE ff_weeks ADD COLUMN IF NOT EXISTS advised_outcome TEXT;
ALTER TABLE ff_weeks ADD COLUMN IF NOT EXISTS started_outcome TEXT;
