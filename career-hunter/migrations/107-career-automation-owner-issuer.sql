-- 107-career-automation-owner-issuer.sql -- the issuer half of the owner identity the nightly chain
-- mints callback grants for (career-hunter 1.25.1).
--

ALTER TABLE career_automation_settings
  ADD COLUMN IF NOT EXISTS owner_issuer TEXT
  CHECK (owner_issuer IS NULL OR length(owner_issuer) BETWEEN 1 AND 2048);
