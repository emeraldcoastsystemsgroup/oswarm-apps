-- CHANGE LOG
-- -----------------------------------------------------------------------------
-- SEQ | AUTHOR                                  | DESCRIPTION
-- -----------------------------------------------------------------------------
-- 1   | maintainer@emeraldcoastsystemsgroup.com | 1.0.0 (DESIGN-ADVOCATE.md): goal-keeping Advocate schema for charters, gates, shared workspace items, wake cycles, unbiased spend/decision briefs (Cockpit Approvals), Swarm fix/resource requests, and executive reports. Money is BIGINT integer cents; every table carries owner_sub with FORCE RLS.
-- 2   | maintainer@emeraldcoastsystemsgroup.com | Use explicit top-level ENABLE/FORCE ROW LEVEL SECURITY and POLICY statements admitted by the native SQL migration interpreter.

CREATE TABLE IF NOT EXISTS advocate_charters (
  id TEXT PRIMARY KEY,
  owner_sub TEXT NOT NULL,
  slug TEXT NOT NULL,
  title TEXT NOT NULL,
  goal_statement TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'completed')),
  budget_stage TEXT NOT NULL DEFAULT 'stage_0',
  autonomous_spend_cap_cents BIGINT NOT NULL DEFAULT 0 CHECK (autonomous_spend_cap_cents = 0),
  stuck_limit INTEGER NOT NULL DEFAULT 4 CHECK (stuck_limit >= 1 AND stuck_limit <= 20),
  drift_limit INTEGER NOT NULL DEFAULT 3 CHECK (drift_limit >= 1 AND drift_limit <= 20),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (owner_sub, slug)
);

CREATE TABLE IF NOT EXISTS advocate_gates (
  id TEXT PRIMARY KEY,
  owner_sub TEXT NOT NULL,
  charter_id TEXT NOT NULL REFERENCES advocate_charters(id) ON DELETE RESTRICT,
  sequence INTEGER NOT NULL CHECK (sequence >= 0),
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'locked' CHECK (status IN ('locked', 'working', 'ready_for_review', 'approved', 'changes_requested')),
  scope_allowed_json TEXT NOT NULL DEFAULT '[]',
  exit_criteria_json TEXT NOT NULL DEFAULT '[]',
  owner_note TEXT,
  decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (owner_sub, charter_id, code)
);

CREATE TABLE IF NOT EXISTS advocate_workspace_items (
  id TEXT PRIMARY KEY,
  owner_sub TEXT NOT NULL,
  charter_id TEXT NOT NULL REFERENCES advocate_charters(id) ON DELETE RESTRICT,
  gate_id TEXT REFERENCES advocate_gates(id) ON DELETE SET NULL,
  kind TEXT NOT NULL CHECK (kind IN ('task', 'evidence', 'blocker', 'note')),
  criterion TEXT,
  title TEXT NOT NULL,
  detail TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'done', 'blocked')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS advocate_cycles (
  id TEXT PRIMARY KEY,
  owner_sub TEXT NOT NULL,
  charter_id TEXT NOT NULL REFERENCES advocate_charters(id) ON DELETE RESTRICT,
  gate_id TEXT REFERENCES advocate_gates(id) ON DELETE SET NULL,
  decision_kind TEXT NOT NULL CHECK (decision_kind IN ('idle', 'gate_ready', 'wait_for_owner', 'escalate', 'replan', 'work')),
  outcome TEXT NOT NULL CHECK (outcome IN ('progress', 'no_change', 'blocked', 'gate_ready', 'escalated')),
  on_task BOOLEAN NOT NULL DEFAULT true,
  summary TEXT NOT NULL,
  next_wake_minutes INTEGER NOT NULL DEFAULT 30 CHECK (next_wake_minutes >= 15),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS advocate_briefs (
  id TEXT PRIMARY KEY,
  owner_sub TEXT NOT NULL,
  charter_id TEXT NOT NULL REFERENCES advocate_charters(id) ON DELETE RESTRICT,
  gate_id TEXT REFERENCES advocate_gates(id) ON DELETE SET NULL,
  kind TEXT NOT NULL CHECK (kind IN ('spend', 'decision', 'gate_review')),
  title TEXT NOT NULL,
  recommendation TEXT NOT NULL,
  options_json TEXT NOT NULL DEFAULT '[]',
  pros_cons_json TEXT NOT NULL DEFAULT '{}',
  one_time_cents BIGINT NOT NULL DEFAULT 0 CHECK (one_time_cents >= 0),
  monthly_cents BIGINT NOT NULL DEFAULT 0 CHECK (monthly_cents >= 0),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'declined', 'deferred')),
  decision_note TEXT,
  decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS advocate_swarm_requests (
  id TEXT PRIMARY KEY,
  owner_sub TEXT NOT NULL,
  charter_id TEXT NOT NULL REFERENCES advocate_charters(id) ON DELETE RESTRICT,
  request_kind TEXT NOT NULL CHECK (request_kind IN ('fix', 'resource', 'capability', 'bot')),
  title TEXT NOT NULL,
  detail TEXT NOT NULL,
  priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high')),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'resolved', 'declined')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS advocate_reports (
  id TEXT PRIMARY KEY,
  owner_sub TEXT NOT NULL,
  charter_id TEXT NOT NULL REFERENCES advocate_charters(id) ON DELETE RESTRICT,
  period_label TEXT NOT NULL,
  report_kind TEXT NOT NULL DEFAULT 'executive' CHECK (report_kind IN ('daily', 'weekly', 'executive')),
  summary_md TEXT NOT NULL,
  metrics_json TEXT NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_adv_gates_charter ON advocate_gates (owner_sub, charter_id, sequence);
CREATE INDEX IF NOT EXISTS idx_adv_briefs_status ON advocate_briefs (owner_sub, status);
CREATE INDEX IF NOT EXISTS idx_adv_cycles_charter ON advocate_cycles (owner_sub, charter_id);

ALTER TABLE advocate_charters ENABLE ROW LEVEL SECURITY;
ALTER TABLE advocate_charters FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS advocate_charters_owner ON advocate_charters;
CREATE POLICY advocate_charters_owner ON advocate_charters USING (owner_sub = current_setting('oshal.current_sub', true)) WITH CHECK (owner_sub = current_setting('oshal.current_sub', true));

ALTER TABLE advocate_gates ENABLE ROW LEVEL SECURITY;
ALTER TABLE advocate_gates FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS advocate_gates_owner ON advocate_gates;
CREATE POLICY advocate_gates_owner ON advocate_gates USING (owner_sub = current_setting('oshal.current_sub', true)) WITH CHECK (owner_sub = current_setting('oshal.current_sub', true));

ALTER TABLE advocate_workspace_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE advocate_workspace_items FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS advocate_workspace_items_owner ON advocate_workspace_items;
CREATE POLICY advocate_workspace_items_owner ON advocate_workspace_items USING (owner_sub = current_setting('oshal.current_sub', true)) WITH CHECK (owner_sub = current_setting('oshal.current_sub', true));

ALTER TABLE advocate_cycles ENABLE ROW LEVEL SECURITY;
ALTER TABLE advocate_cycles FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS advocate_cycles_owner ON advocate_cycles;
CREATE POLICY advocate_cycles_owner ON advocate_cycles USING (owner_sub = current_setting('oshal.current_sub', true)) WITH CHECK (owner_sub = current_setting('oshal.current_sub', true));

ALTER TABLE advocate_briefs ENABLE ROW LEVEL SECURITY;
ALTER TABLE advocate_briefs FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS advocate_briefs_owner ON advocate_briefs;
CREATE POLICY advocate_briefs_owner ON advocate_briefs USING (owner_sub = current_setting('oshal.current_sub', true)) WITH CHECK (owner_sub = current_setting('oshal.current_sub', true));

ALTER TABLE advocate_swarm_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE advocate_swarm_requests FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS advocate_swarm_requests_owner ON advocate_swarm_requests;
CREATE POLICY advocate_swarm_requests_owner ON advocate_swarm_requests USING (owner_sub = current_setting('oshal.current_sub', true)) WITH CHECK (owner_sub = current_setting('oshal.current_sub', true));

ALTER TABLE advocate_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE advocate_reports FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS advocate_reports_owner ON advocate_reports;
CREATE POLICY advocate_reports_owner ON advocate_reports USING (owner_sub = current_setting('oshal.current_sub', true)) WITH CHECK (owner_sub = current_setting('oshal.current_sub', true));
