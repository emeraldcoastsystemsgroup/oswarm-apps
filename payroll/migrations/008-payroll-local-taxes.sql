-- CHANGE LOG
-- -----------------------------------------------------------------------------
-- SEQ | AUTHOR                                  | DESCRIPTION
-- -----------------------------------------------------------------------------
-- 1   | maintainer@emeraldcoastsystemsgroup.com | 2.4.19 (backlog item 2): add employee local_jurisdictions list and per-line local_tax_cents / local_tax_breakdown columns for verified 2026 local/county/city taxes, SDI, and PFML withholdings.

ALTER TABLE payroll_employees
  ADD COLUMN IF NOT EXISTS local_jurisdictions TEXT NOT NULL DEFAULT '[]';
ALTER TABLE payroll_run_lines
  ADD COLUMN IF NOT EXISTS local_tax_cents BIGINT NOT NULL DEFAULT 0;
ALTER TABLE payroll_run_lines
  ADD COLUMN IF NOT EXISTS local_tax_breakdown TEXT NOT NULL DEFAULT '[]';
