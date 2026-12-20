-- CHANGE LOG
-- 1 | maintainer@emeraldcoastsystemsgroup.com | Backlog item 7: record each deduction row's prior arrears balance at approval so voiding a paid run restores every election's year-to-date, lifetime, and arrears balances exactly.

ALTER TABLE payroll_line_deductions
  ADD COLUMN IF NOT EXISTS prior_arrears_cents BIGINT;
