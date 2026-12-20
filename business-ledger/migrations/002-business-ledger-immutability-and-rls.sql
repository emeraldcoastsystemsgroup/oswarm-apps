-- CHANGE LOG
-- -----------------------------------------------------------------------------
-- SEQ | AUTHOR                                  | DESCRIPTION
-- -----------------------------------------------------------------------------
-- 1   | maintainer@emeraldcoastsystemsgroup.com | ADR-233: enforce BEFORE DELETE immutability on posted journal entries, lines and period audit rows, and apply ENABLE + FORCE ROW LEVEL SECURITY across all eight business-ledger tables.

DROP TRIGGER IF EXISTS ledger_journal_entries_no_delete ON ledger_journal_entries;
CREATE TRIGGER ledger_journal_entries_no_delete BEFORE DELETE ON ledger_journal_entries FOR EACH ROW EXECUTE FUNCTION ledger_posted_immutable();
DROP TRIGGER IF EXISTS ledger_journal_lines_no_delete ON ledger_journal_lines;
CREATE TRIGGER ledger_journal_lines_no_delete BEFORE DELETE ON ledger_journal_lines FOR EACH ROW EXECUTE FUNCTION ledger_posted_immutable();
DROP TRIGGER IF EXISTS ledger_period_audit_no_delete ON ledger_period_audit;
CREATE TRIGGER ledger_period_audit_no_delete BEFORE DELETE ON ledger_period_audit FOR EACH ROW EXECUTE FUNCTION ledger_posted_immutable();

ALTER TABLE ledger_entities ENABLE ROW LEVEL SECURITY;
ALTER TABLE ledger_entities FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ledger_entities_owner_isolation ON ledger_entities;
CREATE POLICY ledger_entities_owner_isolation ON ledger_entities
  USING (owner_sub = NULLIF(current_setting('oshal.current_sub', true), ''))
  WITH CHECK (owner_sub = NULLIF(current_setting('oshal.current_sub', true), ''));

ALTER TABLE ledger_business_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE ledger_business_lines FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ledger_business_lines_owner_isolation ON ledger_business_lines;
CREATE POLICY ledger_business_lines_owner_isolation ON ledger_business_lines
  USING (owner_sub = NULLIF(current_setting('oshal.current_sub', true), ''))
  WITH CHECK (owner_sub = NULLIF(current_setting('oshal.current_sub', true), ''));

ALTER TABLE ledger_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE ledger_accounts FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ledger_accounts_owner_isolation ON ledger_accounts;
CREATE POLICY ledger_accounts_owner_isolation ON ledger_accounts
  USING (owner_sub = NULLIF(current_setting('oshal.current_sub', true), ''))
  WITH CHECK (owner_sub = NULLIF(current_setting('oshal.current_sub', true), ''));

ALTER TABLE ledger_periods ENABLE ROW LEVEL SECURITY;
ALTER TABLE ledger_periods FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ledger_periods_owner_isolation ON ledger_periods;
CREATE POLICY ledger_periods_owner_isolation ON ledger_periods
  USING (owner_sub = NULLIF(current_setting('oshal.current_sub', true), ''))
  WITH CHECK (owner_sub = NULLIF(current_setting('oshal.current_sub', true), ''));

ALTER TABLE ledger_period_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE ledger_period_audit FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ledger_period_audit_owner_isolation ON ledger_period_audit;
CREATE POLICY ledger_period_audit_owner_isolation ON ledger_period_audit
  USING (owner_sub = NULLIF(current_setting('oshal.current_sub', true), ''))
  WITH CHECK (owner_sub = NULLIF(current_setting('oshal.current_sub', true), ''));

ALTER TABLE ledger_journal_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE ledger_journal_entries FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ledger_journal_entries_owner_isolation ON ledger_journal_entries;
CREATE POLICY ledger_journal_entries_owner_isolation ON ledger_journal_entries
  USING (owner_sub = NULLIF(current_setting('oshal.current_sub', true), ''))
  WITH CHECK (owner_sub = NULLIF(current_setting('oshal.current_sub', true), ''));

ALTER TABLE ledger_journal_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE ledger_journal_lines FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ledger_journal_lines_owner_isolation ON ledger_journal_lines;
CREATE POLICY ledger_journal_lines_owner_isolation ON ledger_journal_lines
  USING (owner_sub = NULLIF(current_setting('oshal.current_sub', true), ''))
  WITH CHECK (owner_sub = NULLIF(current_setting('oshal.current_sub', true), ''));

ALTER TABLE ledger_posting_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE ledger_posting_rules FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ledger_posting_rules_owner_isolation ON ledger_posting_rules;
CREATE POLICY ledger_posting_rules_owner_isolation ON ledger_posting_rules
  USING (owner_sub = NULLIF(current_setting('oshal.current_sub', true), ''))
  WITH CHECK (owner_sub = NULLIF(current_setting('oshal.current_sub', true), ''));
