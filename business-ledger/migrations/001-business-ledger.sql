-- CHANGE LOG
-- -----------------------------------------------------------------------------
-- SEQ | AUTHOR                                  | DESCRIPTION
-- -----------------------------------------------------------------------------
-- 1   | maintainer@emeraldcoastsystemsgroup.com | Business ledger schema: one book per legal entity, a ledger per business line inside it, chart of accounts with system roles and tax lines, monthly periods with an audit trail, journal entries and lines that can never be updated once posted (corrections are reversing entries), and per-book posting rules. Money is BIGINT cents. Written for the native kernel's admitted SQL: TEXT keys, CHECK and UNIQUE rules, btree indexes, the immutable-row trigger shape.

CREATE TABLE IF NOT EXISTS ledger_entities (
  id TEXT PRIMARY KEY,
  owner_sub TEXT NOT NULL,
  slug TEXT NOT NULL,
  display_name TEXT NOT NULL,
  legal_name TEXT NOT NULL,
  fiscal_year_start_month INTEGER NOT NULL DEFAULT 1 CHECK (fiscal_year_start_month BETWEEN 1 AND 12),
  accounting_basis TEXT NOT NULL DEFAULT 'accrual' CHECK (accounting_basis IN ('accrual', 'cash')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (owner_sub, slug)
);

CREATE TABLE IF NOT EXISTS ledger_business_lines (
  id TEXT PRIMARY KEY,
  owner_sub TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  slug TEXT NOT NULL,
  display_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (owner_sub, entity_id, slug)
);

CREATE TABLE IF NOT EXISTS ledger_accounts (
  id TEXT PRIMARY KEY,
  owner_sub TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  account_type TEXT NOT NULL CHECK (account_type IN ('asset', 'liability', 'equity', 'revenue', 'cogs', 'expense')),
  normal_balance TEXT NOT NULL CHECK (normal_balance IN ('debit', 'credit')),
  system_role TEXT,
  tax_line TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (owner_sub, entity_id, code)
);
CREATE UNIQUE INDEX IF NOT EXISTS ledger_accounts_role_idx ON ledger_accounts (owner_sub, entity_id, system_role) WHERE system_role IS NOT NULL;

CREATE TABLE IF NOT EXISTS ledger_periods (
  id TEXT PRIMARY KEY,
  owner_sub TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  period_key TEXT NOT NULL CHECK (length(period_key) = 7),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'soft_locked', 'closed')),
  changed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (owner_sub, entity_id, period_key)
);

CREATE TABLE IF NOT EXISTS ledger_period_audit (
  id TEXT PRIMARY KEY,
  owner_sub TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  period_key TEXT NOT NULL,
  from_status TEXT NOT NULL,
  to_status TEXT NOT NULL,
  reason TEXT NOT NULL,
  at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ledger_period_audit_entity_idx ON ledger_period_audit (owner_sub, entity_id, period_key);

CREATE TABLE IF NOT EXISTS ledger_journal_entries (
  id TEXT PRIMARY KEY,
  owner_sub TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  entry_number BIGINT NOT NULL,
  entry_date TEXT NOT NULL CHECK (length(entry_date) = 10),
  period_key TEXT NOT NULL CHECK (length(period_key) = 7),
  source_app TEXT NOT NULL DEFAULT 'manual',
  event_type TEXT,
  source_ref_id TEXT,
  idempotency_key TEXT NOT NULL,
  memo TEXT NOT NULL DEFAULT '',
  reverses_entry_id TEXT,
  total_cents BIGINT NOT NULL CHECK (total_cents > 0),
  posted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (owner_sub, entity_id, idempotency_key),
  UNIQUE (owner_sub, entity_id, entry_number)
);
CREATE INDEX IF NOT EXISTS ledger_entries_date_idx ON ledger_journal_entries (owner_sub, entity_id, entry_date);

CREATE TABLE IF NOT EXISTS ledger_journal_lines (
  id TEXT PRIMARY KEY,
  owner_sub TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  entry_id TEXT NOT NULL REFERENCES ledger_journal_entries (id),
  line_no INTEGER NOT NULL CHECK (line_no > 0),
  entry_date TEXT NOT NULL CHECK (length(entry_date) = 10),
  account_id TEXT NOT NULL,
  business_line_id TEXT NOT NULL,
  debit_cents BIGINT NOT NULL DEFAULT 0 CHECK (debit_cents >= 0),
  credit_cents BIGINT NOT NULL DEFAULT 0 CHECK (credit_cents >= 0),
  description TEXT NOT NULL DEFAULT '',
  customer_ref TEXT,
  vendor_ref TEXT,
  job_ref TEXT,
  CHECK ((debit_cents > 0 AND credit_cents = 0) OR (credit_cents > 0 AND debit_cents = 0)),
  UNIQUE (entry_id, line_no)
);
CREATE INDEX IF NOT EXISTS ledger_lines_report_idx ON ledger_journal_lines (owner_sub, entity_id, entry_date);
CREATE INDEX IF NOT EXISTS ledger_lines_account_idx ON ledger_journal_lines (owner_sub, entity_id, account_id);

CREATE TABLE IF NOT EXISTS ledger_posting_rules (
  id TEXT PRIMARY KEY,
  owner_sub TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  source_app TEXT NOT NULL,
  event_type TEXT NOT NULL,
  memo TEXT NOT NULL DEFAULT '',
  lines_json TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  UNIQUE (owner_sub, entity_id, source_app, event_type)
);

CREATE OR REPLACE FUNCTION ledger_posted_immutable() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'posted ledger rows cannot be changed, post a reversing entry'; END $$;
DROP TRIGGER IF EXISTS ledger_journal_entries_immutable ON ledger_journal_entries;
CREATE TRIGGER ledger_journal_entries_immutable BEFORE UPDATE ON ledger_journal_entries FOR EACH ROW EXECUTE FUNCTION ledger_posted_immutable();
DROP TRIGGER IF EXISTS ledger_journal_lines_immutable ON ledger_journal_lines;
CREATE TRIGGER ledger_journal_lines_immutable BEFORE UPDATE ON ledger_journal_lines FOR EACH ROW EXECUTE FUNCTION ledger_posted_immutable();
DROP TRIGGER IF EXISTS ledger_period_audit_immutable ON ledger_period_audit;
CREATE TRIGGER ledger_period_audit_immutable BEFORE UPDATE ON ledger_period_audit FOR EACH ROW EXECUTE FUNCTION ledger_posted_immutable();
