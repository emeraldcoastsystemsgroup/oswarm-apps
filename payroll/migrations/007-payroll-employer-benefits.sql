-- CHANGE LOG
-- -----------------------------------------------------------------------------
-- SEQ | AUTHOR                                  | DESCRIPTION
-- -----------------------------------------------------------------------------
-- 1   | maintainer@emeraldcoastsystemsgroup.com | 2.4.10 (backlog item 9): add owner-scoped payroll_employer_benefit_plans table with top-level ENABLE + FORCE ROW LEVEL SECURITY for employer 401(k) match formulas, employer benefit premiums, and workers' compensation class codes and rates.

CREATE TABLE IF NOT EXISTS payroll_employer_benefit_plans (
  plan_id TEXT PRIMARY KEY,
  user_sub TEXT NOT NULL,
  employee_id TEXT NOT NULL,
  plan_kind TEXT NOT NULL,
  plan_name TEXT NOT NULL DEFAULT '',
  class_code TEXT NOT NULL DEFAULT '',
  match_tier1_pct NUMERIC NOT NULL DEFAULT 100,
  match_tier1_cap_pct NUMERIC NOT NULL DEFAULT 3,
  match_tier2_pct NUMERIC NOT NULL DEFAULT 50,
  match_tier2_cap_pct NUMERIC NOT NULL DEFAULT 2,
  employer_premium_cents BIGINT NOT NULL DEFAULT 0,
  wc_rate_per_100_cents INTEGER NOT NULL DEFAULT 0,
  wc_exp_mod_thousandths INTEGER NOT NULL DEFAULT 1000,
  wc_exclude_ot_premium BOOLEAN NOT NULL DEFAULT true,
  active BOOLEAN NOT NULL DEFAULT true,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS payroll_employer_benefit_plans_user ON payroll_employer_benefit_plans (user_sub, employee_id, plan_kind);

ALTER TABLE payroll_employer_benefit_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE payroll_employer_benefit_plans FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS payroll_employer_benefit_plans_owner ON payroll_employer_benefit_plans;
CREATE POLICY payroll_employer_benefit_plans_owner ON payroll_employer_benefit_plans
  USING (user_sub = current_setting('oshal.current_sub', true))
  WITH CHECK (user_sub = current_setting('oshal.current_sub', true));
