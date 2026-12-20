-- CHANGE LOG
-- -----------------------------------------------------------------------------
-- SEQ | AUTHOR                                  | DESCRIPTION
-- -----------------------------------------------------------------------------
-- 1   | maintainer@emeraldcoastsystemsgroup.com | 1.0.0 (swarm operations OPS-1 through OPS-11, OPS-H1/H2, OPS-C1/C2/C3): multi-business service operations schema in the business-ledger namespace (extends: business-ledger). Money is BIGINT integer cents; every table carries owner_sub with FORCE RLS.
-- 2   | maintainer@emeraldcoastsystemsgroup.com | Use explicit top-level ENABLE/FORCE ROW LEVEL SECURITY and oshal.current_sub policies admitted by the native SQL migration interpreter.
-- 3   | maintainer@emeraldcoastsystemsgroup.com | Replace owner-locale SQL DEFAULT literals with generic defaults ('US-LOCAL-STANDARD', 'default') for public catalog admission (0 rows applied across all live installations).

CREATE TABLE IF NOT EXISTS svc_businesses (
  id TEXT PRIMARY KEY,
  owner_sub TEXT NOT NULL,
  slug TEXT NOT NULL,
  display_name TEXT NOT NULL,
  trade_pack TEXT NOT NULL CHECK (trade_pack IN ('handyman', 'cleaning', 'general')),
  ledger_book_slug TEXT NOT NULL,
  ledger_line_slug TEXT NOT NULL,
  compliance_pack TEXT NOT NULL DEFAULT 'US-LOCAL-STANDARD',
  phone_number TEXT,
  owner_forward_phone TEXT,
  voicemail_greeting TEXT,
  service_hours_json TEXT NOT NULL DEFAULT '{}',
  drive_buffer_minutes INTEGER NOT NULL DEFAULT 25 CHECK (drive_buffer_minutes >= 0 AND drive_buffer_minutes <= 180),
  deposit_bps INTEGER NOT NULL DEFAULT 2500 CHECK (deposit_bps >= 0 AND deposit_bps <= 10000),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (owner_sub, slug)
);

CREATE TABLE IF NOT EXISTS svc_staff (
  id TEXT PRIMARY KEY,
  owner_sub TEXT NOT NULL,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner', 'office', 'crew')),
  phone TEXT,
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS svc_customers (
  id TEXT PRIMARY KEY,
  owner_sub TEXT NOT NULL,
  business_id TEXT NOT NULL REFERENCES svc_businesses(id) ON DELETE RESTRICT,
  full_name TEXT NOT NULL,
  phone TEXT,
  email TEXT,
  contact_pref TEXT NOT NULL DEFAULT 'text' CHECK (contact_pref IN ('text', 'call', 'email')),
  sms_opted_in BOOLEAN NOT NULL DEFAULT false,
  sms_opt_in_at TIMESTAMPTZ,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS svc_properties (
  id TEXT PRIMARY KEY,
  owner_sub TEXT NOT NULL,
  customer_id TEXT NOT NULL REFERENCES svc_customers(id) ON DELETE RESTRICT,
  label TEXT NOT NULL,
  address_text TEXT NOT NULL,
  zip_code TEXT,
  zone TEXT NOT NULL DEFAULT 'default',
  property_type TEXT NOT NULL DEFAULT 'condo' CHECK (property_type IN ('home', 'condo', 'vacation_rental', 'commercial')),
  bedrooms INTEGER NOT NULL DEFAULT 2 CHECK (bedrooms >= 0 AND bedrooms <= 20),
  bathrooms_tenths INTEGER NOT NULL DEFAULT 20 CHECK (bathrooms_tenths >= 5 AND bathrooms_tenths <= 200),
  access_secret_ref TEXT,
  ical_url TEXT,
  checklist_json TEXT NOT NULL DEFAULT '[]',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS svc_leads (
  id TEXT PRIMARY KEY,
  owner_sub TEXT NOT NULL,
  business_id TEXT NOT NULL REFERENCES svc_businesses(id) ON DELETE RESTRICT,
  customer_id TEXT REFERENCES svc_customers(id) ON DELETE SET NULL,
  source TEXT NOT NULL CHECK (source IN ('website', 'call', 'voicemail', 'sms', 'email', 'referral')),
  source_ref TEXT,
  caller_phone TEXT,
  summary TEXT NOT NULL,
  details TEXT,
  estimate_low_cents BIGINT DEFAULT 0 CHECK (estimate_low_cents >= 0),
  estimate_high_cents BIGINT DEFAULT 0 CHECK (estimate_high_cents >= 0),
  urgency TEXT NOT NULL DEFAULT 'normal' CHECK (urgency IN ('urgent', 'this_week', 'normal')),
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'contacted', 'quoted', 'won', 'lost', 'referred_out')),
  first_reply_sent_at TIMESTAMPTZ,
  sla_due_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS svc_quotes (
  id TEXT PRIMARY KEY,
  owner_sub TEXT NOT NULL,
  business_id TEXT NOT NULL REFERENCES svc_businesses(id) ON DELETE RESTRICT,
  customer_id TEXT NOT NULL REFERENCES svc_customers(id) ON DELETE RESTRICT,
  property_id TEXT REFERENCES svc_properties(id) ON DELETE SET NULL,
  lead_id TEXT REFERENCES svc_leads(id) ON DELETE SET NULL,
  quote_number TEXT NOT NULL,
  title TEXT NOT NULL,
  service_category TEXT NOT NULL DEFAULT 'real_property_repair',
  options_json TEXT NOT NULL,
  selected_option_key TEXT,
  subtotal_cents BIGINT NOT NULL DEFAULT 0 CHECK (subtotal_cents >= 0),
  tax_cents BIGINT NOT NULL DEFAULT 0 CHECK (tax_cents >= 0),
  total_cents BIGINT NOT NULL DEFAULT 0 CHECK (total_cents >= 0),
  deposit_cents BIGINT NOT NULL DEFAULT 0 CHECK (deposit_cents >= 0),
  public_token TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'sent', 'accepted', 'declined', 'expired')),
  accepted_by_name TEXT,
  accepted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (owner_sub, public_token)
);

CREATE TABLE IF NOT EXISTS svc_jobs (
  id TEXT PRIMARY KEY,
  owner_sub TEXT NOT NULL,
  business_id TEXT NOT NULL REFERENCES svc_businesses(id) ON DELETE RESTRICT,
  customer_id TEXT NOT NULL REFERENCES svc_customers(id) ON DELETE RESTRICT,
  property_id TEXT REFERENCES svc_properties(id) ON DELETE SET NULL,
  quote_id TEXT REFERENCES svc_quotes(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  service_category TEXT NOT NULL DEFAULT 'real_property_repair',
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'in_progress', 'completed', 'cancelled')),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS svc_recurring_plans (
  id TEXT PRIMARY KEY,
  owner_sub TEXT NOT NULL,
  business_id TEXT NOT NULL REFERENCES svc_businesses(id) ON DELETE RESTRICT,
  customer_id TEXT NOT NULL REFERENCES svc_customers(id) ON DELETE RESTRICT,
  property_id TEXT NOT NULL REFERENCES svc_properties(id) ON DELETE RESTRICT,
  cadence TEXT NOT NULL CHECK (cadence IN ('weekly', 'biweekly', 'monthly', 'ical_checkout')),
  start_date TEXT NOT NULL,
  window_start TEXT NOT NULL DEFAULT '10:00',
  duration_minutes INTEGER NOT NULL DEFAULT 150 CHECK (duration_minutes >= 30 AND duration_minutes <= 600),
  price_cents BIGINT NOT NULL DEFAULT 0 CHECK (price_cents >= 0),
  service_category TEXT NOT NULL DEFAULT 'rental_turnover_cleaning',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'cancelled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS svc_visits (
  id TEXT PRIMARY KEY,
  owner_sub TEXT NOT NULL,
  business_id TEXT NOT NULL REFERENCES svc_businesses(id) ON DELETE RESTRICT,
  job_id TEXT REFERENCES svc_jobs(id) ON DELETE SET NULL,
  plan_id TEXT REFERENCES svc_recurring_plans(id) ON DELETE SET NULL,
  property_id TEXT REFERENCES svc_properties(id) ON DELETE SET NULL,
  staff_id TEXT REFERENCES svc_staff(id) ON DELETE SET NULL,
  visit_date TEXT NOT NULL,
  start_time TEXT NOT NULL DEFAULT '10:00',
  duration_minutes INTEGER NOT NULL DEFAULT 120 CHECK (duration_minutes >= 30 AND duration_minutes <= 600),
  route_order INTEGER NOT NULL DEFAULT 1,
  external_uid TEXT,
  public_token TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'en_route', 'in_progress', 'completed', 'skipped', 'cancelled')),
  work_notes TEXT,
  checklist_state_json TEXT NOT NULL DEFAULT '[]',
  photo_notes_json TEXT NOT NULL DEFAULT '[]',
  reminder_sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (owner_sub, public_token)
);

CREATE TABLE IF NOT EXISTS svc_job_materials (
  id TEXT PRIMARY KEY,
  owner_sub TEXT NOT NULL,
  job_id TEXT NOT NULL REFERENCES svc_jobs(id) ON DELETE RESTRICT,
  item_name TEXT NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity >= 1),
  unit_cost_cents BIGINT NOT NULL DEFAULT 0 CHECK (unit_cost_cents >= 0),
  status TEXT NOT NULL DEFAULT 'needed' CHECK (status IN ('needed', 'approved', 'purchased')),
  ledger_entry_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS svc_issues (
  id TEXT PRIMARY KEY,
  owner_sub TEXT NOT NULL,
  visit_id TEXT NOT NULL REFERENCES svc_visits(id) ON DELETE RESTRICT,
  property_id TEXT REFERENCES svc_properties(id) ON DELETE SET NULL,
  severity TEXT NOT NULL DEFAULT 'medium' CHECK (severity IN ('low', 'medium', 'urgent')),
  description TEXT NOT NULL,
  referral_lead_id TEXT REFERENCES svc_leads(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'referred', 'resolved')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS svc_invoices (
  id TEXT PRIMARY KEY,
  owner_sub TEXT NOT NULL,
  business_id TEXT NOT NULL REFERENCES svc_businesses(id) ON DELETE RESTRICT,
  customer_id TEXT NOT NULL REFERENCES svc_customers(id) ON DELETE RESTRICT,
  job_id TEXT REFERENCES svc_jobs(id) ON DELETE SET NULL,
  invoice_number TEXT NOT NULL,
  issue_date TEXT NOT NULL,
  due_date TEXT NOT NULL,
  service_category TEXT NOT NULL DEFAULT 'real_property_repair',
  revenue_role TEXT NOT NULL DEFAULT 'rev_handyman_labor',
  lines_json TEXT NOT NULL DEFAULT '[]',
  subtotal_cents BIGINT NOT NULL DEFAULT 0 CHECK (subtotal_cents >= 0),
  tax_cents BIGINT NOT NULL DEFAULT 0 CHECK (tax_cents >= 0),
  deposit_applied_cents BIGINT NOT NULL DEFAULT 0 CHECK (deposit_applied_cents >= 0),
  total_cents BIGINT NOT NULL DEFAULT 0 CHECK (total_cents >= 0),
  balance_cents BIGINT NOT NULL DEFAULT 0 CHECK (balance_cents >= 0),
  public_token TEXT NOT NULL,
  ledger_entry_id TEXT,
  status TEXT NOT NULL DEFAULT 'issued' CHECK (status IN ('draft', 'issued', 'partial', 'paid', 'void')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (owner_sub, public_token)
);

CREATE TABLE IF NOT EXISTS svc_payments (
  id TEXT PRIMARY KEY,
  owner_sub TEXT NOT NULL,
  business_id TEXT NOT NULL REFERENCES svc_businesses(id) ON DELETE RESTRICT,
  invoice_id TEXT REFERENCES svc_invoices(id) ON DELETE SET NULL,
  quote_id TEXT REFERENCES svc_quotes(id) ON DELETE SET NULL,
  payment_kind TEXT NOT NULL CHECK (payment_kind IN ('deposit', 'invoice_card', 'invoice_offline')),
  paid_date TEXT NOT NULL,
  gross_cents BIGINT NOT NULL CHECK (gross_cents > 0),
  fee_cents BIGINT NOT NULL DEFAULT 0 CHECK (fee_cents >= 0),
  net_cents BIGINT NOT NULL CHECK (net_cents >= 0),
  external_ref TEXT,
  ledger_entry_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS svc_timeline (
  id TEXT PRIMARY KEY,
  owner_sub TEXT NOT NULL,
  business_id TEXT NOT NULL REFERENCES svc_businesses(id) ON DELETE RESTRICT,
  customer_id TEXT REFERENCES svc_customers(id) ON DELETE SET NULL,
  lead_id TEXT REFERENCES svc_leads(id) ON DELETE SET NULL,
  channel TEXT NOT NULL CHECK (channel IN ('website', 'call', 'voicemail', 'sms', 'email', 'quote', 'visit', 'invoice', 'payment', 'review', 'system')),
  direction TEXT NOT NULL DEFAULT 'internal' CHECK (direction IN ('inbound', 'outbound', 'internal')),
  summary TEXT NOT NULL,
  body TEXT,
  external_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS svc_comms_opt_outs (
  id TEXT PRIMARY KEY,
  owner_sub TEXT NOT NULL,
  business_id TEXT NOT NULL REFERENCES svc_businesses(id) ON DELETE RESTRICT,
  phone TEXT NOT NULL,
  opted_out BOOLEAN NOT NULL DEFAULT true,
  reason TEXT NOT NULL DEFAULT 'STOP',
  changed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (owner_sub, business_id, phone)
);

CREATE TABLE IF NOT EXISTS svc_outbox (
  id TEXT PRIMARY KEY,
  owner_sub TEXT NOT NULL,
  business_id TEXT NOT NULL REFERENCES svc_businesses(id) ON DELETE RESTRICT,
  customer_id TEXT REFERENCES svc_customers(id) ON DELETE SET NULL,
  channel TEXT NOT NULL CHECK (channel IN ('sms', 'email', 'owner_alert')),
  recipient TEXT NOT NULL,
  subject TEXT,
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'sent', 'blocked_opt_out', 'failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_svc_leads_owner_status ON svc_leads (owner_sub, business_id, status);
CREATE INDEX IF NOT EXISTS idx_svc_visits_owner_date ON svc_visits (owner_sub, visit_date, status);
CREATE INDEX IF NOT EXISTS idx_svc_invoices_owner_status ON svc_invoices (owner_sub, status);
CREATE INDEX IF NOT EXISTS idx_svc_timeline_owner_cust ON svc_timeline (owner_sub, customer_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_svc_timeline_owner_ext ON svc_timeline (owner_sub, external_id) WHERE external_id IS NOT NULL;

ALTER TABLE svc_businesses ENABLE ROW LEVEL SECURITY;
ALTER TABLE svc_businesses FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS svc_businesses_owner ON svc_businesses;
CREATE POLICY svc_businesses_owner ON svc_businesses USING (owner_sub = current_setting('oshal.current_sub', true)) WITH CHECK (owner_sub = current_setting('oshal.current_sub', true));

ALTER TABLE svc_staff ENABLE ROW LEVEL SECURITY;
ALTER TABLE svc_staff FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS svc_staff_owner ON svc_staff;
CREATE POLICY svc_staff_owner ON svc_staff USING (owner_sub = current_setting('oshal.current_sub', true)) WITH CHECK (owner_sub = current_setting('oshal.current_sub', true));

ALTER TABLE svc_customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE svc_customers FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS svc_customers_owner ON svc_customers;
CREATE POLICY svc_customers_owner ON svc_customers USING (owner_sub = current_setting('oshal.current_sub', true)) WITH CHECK (owner_sub = current_setting('oshal.current_sub', true));

ALTER TABLE svc_properties ENABLE ROW LEVEL SECURITY;
ALTER TABLE svc_properties FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS svc_properties_owner ON svc_properties;
CREATE POLICY svc_properties_owner ON svc_properties USING (owner_sub = current_setting('oshal.current_sub', true)) WITH CHECK (owner_sub = current_setting('oshal.current_sub', true));

ALTER TABLE svc_leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE svc_leads FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS svc_leads_owner ON svc_leads;
CREATE POLICY svc_leads_owner ON svc_leads USING (owner_sub = current_setting('oshal.current_sub', true)) WITH CHECK (owner_sub = current_setting('oshal.current_sub', true));

ALTER TABLE svc_quotes ENABLE ROW LEVEL SECURITY;
ALTER TABLE svc_quotes FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS svc_quotes_owner ON svc_quotes;
CREATE POLICY svc_quotes_owner ON svc_quotes USING (owner_sub = current_setting('oshal.current_sub', true)) WITH CHECK (owner_sub = current_setting('oshal.current_sub', true));

ALTER TABLE svc_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE svc_jobs FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS svc_jobs_owner ON svc_jobs;
CREATE POLICY svc_jobs_owner ON svc_jobs USING (owner_sub = current_setting('oshal.current_sub', true)) WITH CHECK (owner_sub = current_setting('oshal.current_sub', true));

ALTER TABLE svc_recurring_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE svc_recurring_plans FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS svc_recurring_plans_owner ON svc_recurring_plans;
CREATE POLICY svc_recurring_plans_owner ON svc_recurring_plans USING (owner_sub = current_setting('oshal.current_sub', true)) WITH CHECK (owner_sub = current_setting('oshal.current_sub', true));

ALTER TABLE svc_visits ENABLE ROW LEVEL SECURITY;
ALTER TABLE svc_visits FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS svc_visits_owner ON svc_visits;
CREATE POLICY svc_visits_owner ON svc_visits USING (owner_sub = current_setting('oshal.current_sub', true)) WITH CHECK (owner_sub = current_setting('oshal.current_sub', true));

ALTER TABLE svc_job_materials ENABLE ROW LEVEL SECURITY;
ALTER TABLE svc_job_materials FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS svc_job_materials_owner ON svc_job_materials;
CREATE POLICY svc_job_materials_owner ON svc_job_materials USING (owner_sub = current_setting('oshal.current_sub', true)) WITH CHECK (owner_sub = current_setting('oshal.current_sub', true));

ALTER TABLE svc_issues ENABLE ROW LEVEL SECURITY;
ALTER TABLE svc_issues FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS svc_issues_owner ON svc_issues;
CREATE POLICY svc_issues_owner ON svc_issues USING (owner_sub = current_setting('oshal.current_sub', true)) WITH CHECK (owner_sub = current_setting('oshal.current_sub', true));

ALTER TABLE svc_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE svc_invoices FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS svc_invoices_owner ON svc_invoices;
CREATE POLICY svc_invoices_owner ON svc_invoices USING (owner_sub = current_setting('oshal.current_sub', true)) WITH CHECK (owner_sub = current_setting('oshal.current_sub', true));

ALTER TABLE svc_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE svc_payments FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS svc_payments_owner ON svc_payments;
CREATE POLICY svc_payments_owner ON svc_payments USING (owner_sub = current_setting('oshal.current_sub', true)) WITH CHECK (owner_sub = current_setting('oshal.current_sub', true));

ALTER TABLE svc_timeline ENABLE ROW LEVEL SECURITY;
ALTER TABLE svc_timeline FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS svc_timeline_owner ON svc_timeline;
CREATE POLICY svc_timeline_owner ON svc_timeline USING (owner_sub = current_setting('oshal.current_sub', true)) WITH CHECK (owner_sub = current_setting('oshal.current_sub', true));

ALTER TABLE svc_comms_opt_outs ENABLE ROW LEVEL SECURITY;
ALTER TABLE svc_comms_opt_outs FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS svc_comms_opt_outs_owner ON svc_comms_opt_outs;
CREATE POLICY svc_comms_opt_outs_owner ON svc_comms_opt_outs USING (owner_sub = current_setting('oshal.current_sub', true)) WITH CHECK (owner_sub = current_setting('oshal.current_sub', true));

ALTER TABLE svc_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE svc_outbox FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS svc_outbox_owner ON svc_outbox;
CREATE POLICY svc_outbox_owner ON svc_outbox USING (owner_sub = current_setting('oshal.current_sub', true)) WITH CHECK (owner_sub = current_setting('oshal.current_sub', true));
