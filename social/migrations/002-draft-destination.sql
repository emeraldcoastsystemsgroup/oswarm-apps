-- CHANGE LOG
-- 1 | maintainer@emeraldcoastsystemsgroup.com | Retain the chosen network for new drafts while leaving earlier draft destinations unknown.
ALTER TABLE social_content_drafts
  ADD COLUMN IF NOT EXISTS target TEXT CHECK (target IN ('linkedin', 'twitter', 'facebook'));
