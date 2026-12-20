-- CHANGE LOG
-- -----------------------------------------------------------------------------
-- SEQ | AUTHOR                                  | DESCRIPTION
-- -----------------------------------------------------------------------------
-- 1   | maintainer@emeraldcoastsystemsgroup.com | 2.4.9 (backlog item 9): add owner-scoped payroll_leave_policies, payroll_leave_ledger, and payroll_contractor_payments tables with top-level ENABLE + FORCE ROW LEVEL SECURITY for PTO/sick leave accrual carry-forward and 1099-NEC contractor payments.

CREATE TABLE IF NOT EXISTS payroll_leave_policies (
  policy_id TEXT PRIMARY KEY,
  user_sub TEXT NOT NULL,
  employee_id TEXT NOT NULL,
  leave_type TEXT NOT NULL,
  accrual_method TEXT NOT NULL DEFAULT 'per_hour',
  rate_ten_thousandths INTEGER NOT NULL DEFAULT 0,
  annual_cap_hundredths INTEGER NOT NULL DEFAULT 0,
  carryover_cap_hundredths INTEGER NOT NULL DEFAULT 0,
  balance_hundredths INTEGER NOT NULL DEFAULT 0,
  ytd_accrued_hundredths INTEGER NOT NULL DEFAULT 0,
  ytd_used_hundredths INTEGER NOT NULL DEFAULT 0,
  active BOOLEAN NOT NULL DEFAULT true,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS payroll_leave_policies_user ON payroll_leave_policies (user_sub, employee_id, leave_type);

ALTER TABLE payroll_leave_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE payroll_leave_policies FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS payroll_leave_policies_owner ON payroll_leave_policies;
CREATE POLICY payroll_leave_policies_owner ON payroll_leave_policies
  USING (user_sub = current_setting('oshal.current_sub', true))
  WITH CHECK (user_sub = current_setting('oshal.current_sub', true));

CREATE TABLE IF NOT EXISTS payroll_leave_ledger (
  entry_id TEXT PRIMARY KEY,
  user_sub TEXT NOT NULL,
  policy_id TEXT NOT NULL,
  employee_id TEXT NOT NULL,
  run_id TEXT,
  leave_type TEXT NOT NULL,
  entry_kind TEXT NOT NULL,
  entry_date DATE NOT NULL,
  hours_hundredths INTEGER NOT NULL DEFAULT 0,
  balance_after_hundredths INTEGER NOT NULL DEFAULT 0,
  note TEXT NOT NULL DEFAULT '',
  recorded_by TEXT NOT NULL DEFAULT '',
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS payroll_leave_ledger_user ON payroll_leave_ledger (user_sub, employee_id, entry_date DESC);

ALTER TABLE payroll_leave_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE payroll_leave_ledger FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS payroll_leave_ledger_owner ON payroll_leave_ledger;
CREATE POLICY payroll_leave_ledger_owner ON payroll_leave_ledger
  USING (user_sub = current_setting('oshal.current_sub', true))
  WITH CHECK (user_sub = current_setting('oshal.current_sub', true));

CREATE TABLE IF NOT EXISTS payroll_contractor_payments (
  payment_id TEXT PRIMARY KEY,
  user_sub TEXT NOT NULL,
  employee_id TEXT NOT NULL,
  tax_year INTEGER NOT NULL,
  payment_date DATE NOT NULL,
  gross_cents BIGINT NOT NULL DEFAULT 0,
  fed_backup_wh_cents BIGINT NOT NULL DEFAULT 0,
  method TEXT NOT NULL DEFAULT 'ach',
  reference_number TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  voided BOOLEAN NOT NULL DEFAULT false,
  recorded_by TEXT NOT NULL DEFAULT '',
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS payroll_contractor_payments_user ON payroll_contractor_payments (user_sub, tax_year, employee_id);

ALTER TABLE payroll_contractor_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE payroll_contractor_payments FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS payroll_contractor_payments_owner ON payroll_contractor_payments;
CREATE POLICY payroll_contractor_payments_owner ON payroll_contractor_payments
  USING (user_sub = current_setting('oshal.current_sub', true))
  WITH CHECK (user_sub = current_setting('oshal.current_sub', true));
