-- CHANGE LOG
-- -----------------------------------------------------------------------------
-- SEQ | AUTHOR                                  | DESCRIPTION
-- -----------------------------------------------------------------------------
-- 1   | maintainer@emeraldcoastsystemsgroup.com | 2.4.8 (backlog item 6): add owner-scoped payroll_repayments table with top-level ENABLE + FORCE ROW LEVEL SECURITY for same-year and prior-year employee overpayment repayments and Form W-2c adjustments.

CREATE TABLE IF NOT EXISTS payroll_repayments (
  repayment_id TEXT PRIMARY KEY,
  user_sub TEXT NOT NULL,
  employee_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  original_tax_year INTEGER NOT NULL,
  repayment_date DATE NOT NULL,
  gross_repaid_cents BIGINT NOT NULL DEFAULT 0,
  fit_withheld_cents BIGINT NOT NULL DEFAULT 0,
  ss_wages_cents BIGINT NOT NULL DEFAULT 0,
  ss_tax_cents BIGINT NOT NULL DEFAULT 0,
  medicare_wages_cents BIGINT NOT NULL DEFAULT 0,
  medicare_tax_cents BIGINT NOT NULL DEFAULT 0,
  addl_medicare_tax_cents BIGINT NOT NULL DEFAULT 0,
  fica_statement_obtained BOOLEAN NOT NULL DEFAULT false,
  box1_delta_cents BIGINT NOT NULL DEFAULT 0,
  box2_delta_cents BIGINT NOT NULL DEFAULT 0,
  box3_delta_cents BIGINT NOT NULL DEFAULT 0,
  box4_delta_cents BIGINT NOT NULL DEFAULT 0,
  box5_delta_cents BIGINT NOT NULL DEFAULT 0,
  box6_delta_cents BIGINT NOT NULL DEFAULT 0,
  employee_repays_cents BIGINT NOT NULL DEFAULT 0,
  note TEXT NOT NULL DEFAULT '',
  recorded_by TEXT NOT NULL DEFAULT '',
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS payroll_repayments_user ON payroll_repayments (user_sub, employee_id, original_tax_year);

ALTER TABLE payroll_repayments ENABLE ROW LEVEL SECURITY;
ALTER TABLE payroll_repayments FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS payroll_repayments_owner ON payroll_repayments;
CREATE POLICY payroll_repayments_owner ON payroll_repayments
  USING (user_sub = current_setting('oshal.current_sub', true))
  WITH CHECK (user_sub = current_setting('oshal.current_sub', true));
