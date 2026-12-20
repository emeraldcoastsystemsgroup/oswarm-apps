-- CHANGE LOG
-- 1 | maintainer@emeraldcoastsystemsgroup.com | Store private LinkedIn briefs and their review revisions independently of ticket metadata.
CREATE TABLE IF NOT EXISTS social_linkedin_requests (
  user_issuer TEXT NOT NULL,
  user_sub TEXT NOT NULL,
  request_id TEXT NOT NULL CHECK (length(request_id) = 64),
  brief JSONB NOT NULL,
  ticket_id UUID UNIQUE,
  saved_draft_id UUID REFERENCES social_content_drafts(draft_id),
  saved_draft_hash TEXT CHECK (length(saved_draft_hash) = 64),
  approved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_issuer, user_sub, request_id)
);

CREATE INDEX IF NOT EXISTS idx_social_linkedin_requests_owner_created
  ON social_linkedin_requests (user_issuer, user_sub, created_at DESC);

ALTER TABLE social_linkedin_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE social_linkedin_requests FORCE ROW LEVEL SECURITY;
CREATE POLICY social_linkedin_requests_owner ON social_linkedin_requests FOR ALL
  USING (user_sub = nullif(current_setting('oshal.current_sub',true),'')
     AND user_issuer = nullif(current_setting('oshal.current_issuer',true),''))
  WITH CHECK (user_sub = nullif(current_setting('oshal.current_sub',true),'')
     AND user_issuer = nullif(current_setting('oshal.current_issuer',true),''));
