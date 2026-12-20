-- CHANGE LOG
-- -----------------------------------------------------------------------------
-- SEQ | AUTHOR                                  | DESCRIPTION
-- -----------------------------------------------------------------------------
-- 1   | maintainer@emeraldcoastsystemsgroup.com | 1.0.0: Local Growth & Traction Engine schema inside the business-ledger namespace (extends: business-ledger). Stores Google Business Profile locations, verification state, weekly GBP posts and Q&A, phone provisioning & published site config, targeted local ad campaigns (Google LSA, Google Search, Meta, contractor recruiting) with Cockpit Approvals spend gates, NAP directory citations, B2B property-manager outreach targets and channel ROAS metrics. Every table carries owner_sub with top-level FORCE RLS bound to oshal.current_sub.
-- 2   | maintainer@emeraldcoastsystemsgroup.com | Replace owner-locale SQL DEFAULT literal on area_code with empty string '' for public catalog admission (0 rows applied across all live installations).

CREATE TABLE IF NOT EXISTS growth_gbp_locations (
  id TEXT PRIMARY KEY,
  owner_sub TEXT NOT NULL,
  business_slug TEXT NOT NULL,
  title TEXT NOT NULL,
  primary_category_gcid TEXT NOT NULL,
  additional_categories_json TEXT NOT NULL DEFAULT '[]',
  service_areas_json TEXT NOT NULL DEFAULT '[]',
  phone_e164 TEXT,
  website_url TEXT,
  description TEXT NOT NULL,
  hours_json TEXT NOT NULL DEFAULT '{}',
  gbp_account_name TEXT,
  gbp_location_name TEXT,
  review_url TEXT,
  verification_status TEXT NOT NULL DEFAULT 'draft' CHECK (verification_status IN ('draft', 'ready_to_submit', 'submitted', 'verification_requested', 'verified', 'live')),
  verification_method TEXT,
  payload_json TEXT NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (owner_sub, business_slug)
);

CREATE TABLE IF NOT EXISTS growth_gbp_content (
  id TEXT PRIMARY KEY,
  owner_sub TEXT NOT NULL,
  business_slug TEXT NOT NULL,
  content_kind TEXT NOT NULL CHECK (content_kind IN ('post', 'qanda')),
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  cta_url TEXT,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'published', 'archived')),
  scheduled_for TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS growth_phone_orders (
  id TEXT PRIMARY KEY,
  owner_sub TEXT NOT NULL,
  business_slug TEXT NOT NULL,
  area_code TEXT NOT NULL DEFAULT '',
  candidate_phone_e164 TEXT,
  assigned_phone_e164 TEXT,
  monthly_cents BIGINT NOT NULL DEFAULT 115 CHECK (monthly_cents >= 0),
  a2p_status TEXT NOT NULL DEFAULT 'not_started' CHECK (a2p_status IN ('not_started', 'brand_submitted', 'campaign_submitted', 'approved')),
  status TEXT NOT NULL DEFAULT 'pending_approval' CHECK (status IN ('pending_approval', 'approved', 'provisioned', 'published_to_site', 'declined')),
  twiml_bin_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS growth_ad_campaigns (
  id TEXT PRIMARY KEY,
  owner_sub TEXT NOT NULL,
  business_slug TEXT NOT NULL,
  channel TEXT NOT NULL CHECK (channel IN ('google_lsa', 'google_search', 'meta_local', 'nextdoor', 'thumbtack', 'crew_recruiting')),
  name TEXT NOT NULL,
  objective TEXT NOT NULL,
  geo_zips_json TEXT NOT NULL DEFAULT '[]',
  keywords_json TEXT NOT NULL DEFAULT '[]',
  negative_keywords_json TEXT NOT NULL DEFAULT '[]',
  creatives_json TEXT NOT NULL DEFAULT '[]',
  utm_campaign TEXT NOT NULL,
  daily_cap_cents BIGINT NOT NULL DEFAULT 0 CHECK (daily_cap_cents >= 0),
  monthly_cap_cents BIGINT NOT NULL DEFAULT 0 CHECK (monthly_cap_cents >= 0),
  spent_cents BIGINT NOT NULL DEFAULT 0 CHECK (spent_cents >= 0),
  leads_count INTEGER NOT NULL DEFAULT 0 CHECK (leads_count >= 0),
  booked_count INTEGER NOT NULL DEFAULT 0 CHECK (booked_count >= 0),
  revenue_cents BIGINT NOT NULL DEFAULT 0 CHECK (revenue_cents >= 0),
  status TEXT NOT NULL DEFAULT 'pending_approval' CHECK (status IN ('draft', 'pending_approval', 'approved', 'active', 'paused', 'declined')),
  approval_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS growth_citations (
  id TEXT PRIMARY KEY,
  owner_sub TEXT NOT NULL,
  business_slug TEXT NOT NULL,
  directory TEXT NOT NULL,
  listing_url TEXT,
  nap_consistent BOOLEAN NOT NULL DEFAULT true,
  status TEXT NOT NULL DEFAULT 'ready' CHECK (status IN ('ready', 'submitted', 'verified', 'live')),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (owner_sub, business_slug, directory)
);

CREATE TABLE IF NOT EXISTS growth_outreach_targets (
  id TEXT PRIMARY KEY,
  owner_sub TEXT NOT NULL,
  business_slug TEXT NOT NULL,
  segment TEXT NOT NULL CHECK (segment IN ('str_property_manager', 'condo_hoa', 'realtor', 'local_partner', 'contractor_recruit')),
  org_name TEXT NOT NULL,
  contact_name TEXT,
  contact_email TEXT,
  contact_phone TEXT,
  estimated_units INTEGER NOT NULL DEFAULT 1 CHECK (estimated_units >= 1),
  draft_subject TEXT,
  draft_message TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved_to_send', 'sent', 'replied', 'partnered', 'declined')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_growth_ads_owner_status ON growth_ad_campaigns (owner_sub, status);
CREATE INDEX IF NOT EXISTS idx_growth_outreach_owner ON growth_outreach_targets (owner_sub, segment, status);

ALTER TABLE growth_gbp_locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE growth_gbp_locations FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS growth_gbp_locations_owner ON growth_gbp_locations;
CREATE POLICY growth_gbp_locations_owner ON growth_gbp_locations USING (owner_sub = current_setting('oshal.current_sub', true)) WITH CHECK (owner_sub = current_setting('oshal.current_sub', true));

ALTER TABLE growth_gbp_content ENABLE ROW LEVEL SECURITY;
ALTER TABLE growth_gbp_content FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS growth_gbp_content_owner ON growth_gbp_content;
CREATE POLICY growth_gbp_content_owner ON growth_gbp_content USING (owner_sub = current_setting('oshal.current_sub', true)) WITH CHECK (owner_sub = current_setting('oshal.current_sub', true));

ALTER TABLE growth_phone_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE growth_phone_orders FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS growth_phone_orders_owner ON growth_phone_orders;
CREATE POLICY growth_phone_orders_owner ON growth_phone_orders USING (owner_sub = current_setting('oshal.current_sub', true)) WITH CHECK (owner_sub = current_setting('oshal.current_sub', true));

ALTER TABLE growth_ad_campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE growth_ad_campaigns FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS growth_ad_campaigns_owner ON growth_ad_campaigns;
CREATE POLICY growth_ad_campaigns_owner ON growth_ad_campaigns USING (owner_sub = current_setting('oshal.current_sub', true)) WITH CHECK (owner_sub = current_setting('oshal.current_sub', true));

ALTER TABLE growth_citations ENABLE ROW LEVEL SECURITY;
ALTER TABLE growth_citations FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS growth_citations_owner ON growth_citations;
CREATE POLICY growth_citations_owner ON growth_citations USING (owner_sub = current_setting('oshal.current_sub', true)) WITH CHECK (owner_sub = current_setting('oshal.current_sub', true));

ALTER TABLE growth_outreach_targets ENABLE ROW LEVEL SECURITY;
ALTER TABLE growth_outreach_targets FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS growth_outreach_targets_owner ON growth_outreach_targets;
CREATE POLICY growth_outreach_targets_owner ON growth_outreach_targets USING (owner_sub = current_setting('oshal.current_sub', true)) WITH CHECK (owner_sub = current_setting('oshal.current_sub', true));
