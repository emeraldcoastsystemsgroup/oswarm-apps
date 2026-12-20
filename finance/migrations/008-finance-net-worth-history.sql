-- CHANGE LOG
-- -----------------------------------------------------------------------------
-- SEQ | AUTHOR                                  | DESCRIPTION
-- -----------------------------------------------------------------------------
-- 1   | maintainer@emeraldcoastsystemsgroup.com | ADR-233: add owner-isolated historical net-worth snapshots table (finance_net_worth_history) with ENABLE + FORCE ROW LEVEL SECURITY so Plaid and ledger syncs preserve net-worth trends over time instead of overwriting a single snapshot row.

CREATE TABLE IF NOT EXISTS finance_net_worth_history (
  snapshot_id TEXT PRIMARY KEY,
  user_sub TEXT NOT NULL,
  as_of_date TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'plaid',
  currency TEXT NOT NULL DEFAULT 'USD',
  assets_cents BIGINT,
  liabilities_cents BIGINT,
  net_cents BIGINT,
  accounts_count INTEGER NOT NULL DEFAULT 0,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS finance_net_worth_history_user_date_idx
  ON finance_net_worth_history (user_sub, as_of_date DESC);

ALTER TABLE finance_net_worth_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE finance_net_worth_history FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS finance_net_worth_history_owner_isolation ON finance_net_worth_history;
CREATE POLICY finance_net_worth_history_owner_isolation ON finance_net_worth_history
  USING (user_sub = NULLIF(current_setting('oshal.current_sub', true), ''))
  WITH CHECK (user_sub = NULLIF(current_setting('oshal.current_sub', true), ''));
