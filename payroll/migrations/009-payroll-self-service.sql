-- CHANGE LOG
-- -----------------------------------------------------------------------------
-- SEQ | AUTHOR                                  | DESCRIPTION
-- -----------------------------------------------------------------------------
-- 1   | maintainer@emeraldcoastsystemsgroup.com | 2.4.22 (backlog item 5): add payroll_self_service_grants, payroll_self_service_stubs, and payroll_self_service_w2 tables with top-level ENABLE + FORCE ROW LEVEL SECURITY and separated read/write policies so invited employees read ONLY their own published pay stubs and W-2 statements while writes remain strictly employer-owned.

CREATE TABLE IF NOT EXISTS payroll_self_service_grants (
  grant_id TEXT PRIMARY KEY,
  user_sub TEXT NOT NULL,
  employee_id TEXT NOT NULL,
  employee_sub TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  invited_by TEXT NOT NULL DEFAULT '',
  invited_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  revoked_at TIMESTAMPTZ,
  revoked_by TEXT NOT NULL DEFAULT '',
  last_synced_at TIMESTAMPTZ
);

CREATE UNIQUE INDEX IF NOT EXISTS payroll_ss_grants_emp ON payroll_self_service_grants (user_sub, employee_id);
CREATE INDEX IF NOT EXISTS payroll_ss_grants_sub ON payroll_self_service_grants (employee_sub, status);

CREATE TABLE IF NOT EXISTS payroll_self_service_stubs (
  stub_id TEXT PRIMARY KEY,
  user_sub TEXT NOT NULL,
  employee_sub TEXT NOT NULL,
  employee_id TEXT NOT NULL,
  run_id TEXT NOT NULL,
  pay_date DATE NOT NULL,
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  run_kind TEXT NOT NULL DEFAULT 'regular',
  company_name TEXT NOT NULL DEFAULT '',
  employee_name TEXT NOT NULL DEFAULT '',
  gross_cents BIGINT NOT NULL DEFAULT 0,
  net_cents BIGINT NOT NULL DEFAULT 0,
  stub_json JSONB NOT NULL,
  published_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS payroll_ss_stubs_run_emp ON payroll_self_service_stubs (user_sub, run_id, employee_id);
CREATE INDEX IF NOT EXISTS payroll_ss_stubs_sub ON payroll_self_service_stubs (employee_sub, pay_date DESC);

CREATE TABLE IF NOT EXISTS payroll_self_service_w2 (
  w2_id TEXT PRIMARY KEY,
  user_sub TEXT NOT NULL,
  employee_sub TEXT NOT NULL,
  employee_id TEXT NOT NULL,
  tax_year INTEGER NOT NULL,
  company_name TEXT NOT NULL DEFAULT '',
  employee_name TEXT NOT NULL DEFAULT '',
  ssn_last4 TEXT NOT NULL DEFAULT '',
  wages_box1_cents BIGINT NOT NULL DEFAULT 0,
  fit_box2_cents BIGINT NOT NULL DEFAULT 0,
  w2_json JSONB NOT NULL,
  published_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS payroll_ss_w2_emp_year ON payroll_self_service_w2 (user_sub, employee_id, tax_year);
CREATE INDEX IF NOT EXISTS payroll_ss_w2_sub ON payroll_self_service_w2 (employee_sub, tax_year DESC);

ALTER TABLE payroll_self_service_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE payroll_self_service_grants FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS payroll_self_service_grants_select ON payroll_self_service_grants;
CREATE POLICY payroll_self_service_grants_select ON payroll_self_service_grants
  FOR SELECT
  USING (
    user_sub = current_setting('oshal.current_sub', true)
    OR (employee_sub = current_setting('oshal.current_sub', true) AND status = 'active')
  );
DROP POLICY IF EXISTS payroll_self_service_grants_insert ON payroll_self_service_grants;
CREATE POLICY payroll_self_service_grants_insert ON payroll_self_service_grants
  FOR INSERT WITH CHECK (user_sub = current_setting('oshal.current_sub', true));
DROP POLICY IF EXISTS payroll_self_service_grants_update ON payroll_self_service_grants;
CREATE POLICY payroll_self_service_grants_update ON payroll_self_service_grants
  FOR UPDATE
  USING (user_sub = current_setting('oshal.current_sub', true))
  WITH CHECK (user_sub = current_setting('oshal.current_sub', true));
DROP POLICY IF EXISTS payroll_self_service_grants_delete ON payroll_self_service_grants;
CREATE POLICY payroll_self_service_grants_delete ON payroll_self_service_grants
  FOR DELETE USING (user_sub = current_setting('oshal.current_sub', true));

ALTER TABLE payroll_self_service_stubs ENABLE ROW LEVEL SECURITY;
ALTER TABLE payroll_self_service_stubs FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS payroll_self_service_stubs_select ON payroll_self_service_stubs;
CREATE POLICY payroll_self_service_stubs_select ON payroll_self_service_stubs
  FOR SELECT
  USING (
    user_sub = current_setting('oshal.current_sub', true)
    OR employee_sub = current_setting('oshal.current_sub', true)
  );
DROP POLICY IF EXISTS payroll_self_service_stubs_insert ON payroll_self_service_stubs;
CREATE POLICY payroll_self_service_stubs_insert ON payroll_self_service_stubs
  FOR INSERT WITH CHECK (user_sub = current_setting('oshal.current_sub', true));
DROP POLICY IF EXISTS payroll_self_service_stubs_update ON payroll_self_service_stubs;
CREATE POLICY payroll_self_service_stubs_update ON payroll_self_service_stubs
  FOR UPDATE
  USING (user_sub = current_setting('oshal.current_sub', true))
  WITH CHECK (user_sub = current_setting('oshal.current_sub', true));
DROP POLICY IF EXISTS payroll_self_service_stubs_delete ON payroll_self_service_stubs;
CREATE POLICY payroll_self_service_stubs_delete ON payroll_self_service_stubs
  FOR DELETE USING (user_sub = current_setting('oshal.current_sub', true));

ALTER TABLE payroll_self_service_w2 ENABLE ROW LEVEL SECURITY;
ALTER TABLE payroll_self_service_w2 FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS payroll_self_service_w2_select ON payroll_self_service_w2;
CREATE POLICY payroll_self_service_w2_select ON payroll_self_service_w2
  FOR SELECT
  USING (
    user_sub = current_setting('oshal.current_sub', true)
    OR employee_sub = current_setting('oshal.current_sub', true)
  );
DROP POLICY IF EXISTS payroll_self_service_w2_insert ON payroll_self_service_w2;
CREATE POLICY payroll_self_service_w2_insert ON payroll_self_service_w2
  FOR INSERT WITH CHECK (user_sub = current_setting('oshal.current_sub', true));
DROP POLICY IF EXISTS payroll_self_service_w2_update ON payroll_self_service_w2;
CREATE POLICY payroll_self_service_w2_update ON payroll_self_service_w2
  FOR UPDATE
  USING (user_sub = current_setting('oshal.current_sub', true))
  WITH CHECK (user_sub = current_setting('oshal.current_sub', true));
DROP POLICY IF EXISTS payroll_self_service_w2_delete ON payroll_self_service_w2;
CREATE POLICY payroll_self_service_w2_delete ON payroll_self_service_w2
  FOR DELETE USING (user_sub = current_setting('oshal.current_sub', true));
