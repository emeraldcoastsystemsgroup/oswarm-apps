-- Study packages: a private class made from a study package another application (or a teacher) sends,
-- with its topics, Code drills, downloads and the owner's study records.
--
-- CHANGE LOG
-- -----------------------------------------------------------------------------
-- SEQ | AUTHOR                                     | DESCRIPTION
-- -----------------------------------------------------------------------------
-- 1   | maintainer@emeraldcoastsystemsgroup.com    | Create lm_study_packages (one per owner and source.ref), lm_study_topics, lm_study_drills, lm_study_downloads and lm_study_events, every row keyed to its owner (student_id, tenant_id) and its class. Plain tables and indexes only, so the native kernel applies the same file.

CREATE TABLE IF NOT EXISTS lm_study_packages (
  package_id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id          UUID NOT NULL REFERENCES lm_students(student_id) ON DELETE CASCADE,
  tenant_id           UUID NOT NULL,
  class_id            UUID NOT NULL REFERENCES lm_classes(class_id) ON DELETE CASCADE,
  source_app          VARCHAR(64) NOT NULL,
  source_ref          VARCHAR(200) NOT NULL,
  title               TEXT NOT NULL,
  subtitle            TEXT NOT NULL DEFAULT '',
  due_at              TIMESTAMPTZ,
  audience            VARCHAR(16) NOT NULL DEFAULT 'student' CHECK (audience IN ('student', 'adult')),
  schedule            JSONB NOT NULL DEFAULT '[]'::jsonb,
  schedule_event_ids  JSONB NOT NULL DEFAULT '[]'::jsonb,
  revision            INTEGER NOT NULL DEFAULT 1,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_lm_study_packages_owner_ref
  ON lm_study_packages (student_id, source_ref);

CREATE UNIQUE INDEX IF NOT EXISTS idx_lm_study_packages_class
  ON lm_study_packages (class_id);

CREATE TABLE IF NOT EXISTS lm_study_topics (
  topic_id     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  package_id   UUID NOT NULL REFERENCES lm_study_packages(package_id) ON DELETE CASCADE,
  student_id   UUID NOT NULL REFERENCES lm_students(student_id) ON DELETE CASCADE,
  tenant_id    UUID NOT NULL,
  class_id     UUID NOT NULL REFERENCES lm_classes(class_id) ON DELETE CASCADE,
  topic_ref    VARCHAR(64) NOT NULL,
  title        TEXT NOT NULL,
  position     INTEGER NOT NULL DEFAULT 0,
  notes        TEXT NOT NULL DEFAULT '',
  notes_sha    VARCHAR(64) NOT NULL DEFAULT '',
  sources      JSONB NOT NULL DEFAULT '[]'::jsonb,
  material_id  UUID,
  set_id       UUID,
  cards_sha    VARCHAR(64) NOT NULL DEFAULT '',
  quiz         JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_lm_study_topics_ref
  ON lm_study_topics (package_id, topic_ref);

CREATE TABLE IF NOT EXISTS lm_study_drills (
  drill_id     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  topic_id     UUID NOT NULL REFERENCES lm_study_topics(topic_id) ON DELETE CASCADE,
  package_id   UUID NOT NULL REFERENCES lm_study_packages(package_id) ON DELETE CASCADE,
  student_id   UUID NOT NULL REFERENCES lm_students(student_id) ON DELETE CASCADE,
  tenant_id    UUID NOT NULL,
  class_id     UUID NOT NULL REFERENCES lm_classes(class_id) ON DELETE CASCADE,
  drill_ref    VARCHAR(64) NOT NULL,
  position     INTEGER NOT NULL DEFAULT 0,
  language     VARCHAR(16) NOT NULL CHECK (language IN ('python', 'javascript', 'typescript', 'java', 'abap', 'sql', 'text')),
  task         TEXT NOT NULL,
  starter      TEXT NOT NULL DEFAULT '',
  answer       TEXT NOT NULL,
  check_kind   VARCHAR(16) NOT NULL DEFAULT 'none' CHECK (check_kind IN ('none', 'js-tests')),
  check_code   TEXT NOT NULL DEFAULT '',
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_lm_study_drills_ref
  ON lm_study_drills (topic_id, drill_ref);

CREATE INDEX IF NOT EXISTS idx_lm_study_drills_owner
  ON lm_study_drills (student_id, class_id);

CREATE TABLE IF NOT EXISTS lm_study_downloads (
  download_id  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  package_id   UUID NOT NULL REFERENCES lm_study_packages(package_id) ON DELETE CASCADE,
  student_id   UUID NOT NULL REFERENCES lm_students(student_id) ON DELETE CASCADE,
  tenant_id    UUID NOT NULL,
  class_id     UUID NOT NULL REFERENCES lm_classes(class_id) ON DELETE CASCADE,
  name         VARCHAR(160) NOT NULL,
  media_type   VARCHAR(100) NOT NULL,
  size_bytes   INTEGER NOT NULL DEFAULT 0,
  sha256       VARCHAR(64) NOT NULL,
  relpath      TEXT NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_lm_study_downloads_package
  ON lm_study_downloads (package_id, student_id);

CREATE TABLE IF NOT EXISTS lm_study_events (
  event_id     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id   UUID NOT NULL REFERENCES lm_students(student_id) ON DELETE CASCADE,
  tenant_id    UUID NOT NULL,
  class_id     UUID NOT NULL REFERENCES lm_classes(class_id) ON DELETE CASCADE,
  package_id   UUID NOT NULL REFERENCES lm_study_packages(package_id) ON DELETE CASCADE,
  topic_id     UUID,
  drill_id     UUID,
  kind         VARCHAR(24) NOT NULL CHECK (kind IN ('topic_studied', 'quiz_started', 'quiz_scored', 'drill_done')),
  ref          TEXT NOT NULL DEFAULT '',
  score        INTEGER,
  passed       BOOLEAN,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_lm_study_events_owner
  ON lm_study_events (student_id, package_id, kind);
