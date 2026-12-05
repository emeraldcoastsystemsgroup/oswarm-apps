-- Read to Me audio + highlighted video tapes, bookmarks, and automated assignment email watches.
--
-- CHANGE LOG
-- -----------------------------------------------------------------------------
-- SEQ | AUTHOR                                     | DESCRIPTION
-- -----------------------------------------------------------------------------
-- 1   | maintainer@emeraldcoastsystemsgroup.com    | Create lm_read_tapes, lm_read_bookmarks, lm_read_watches, and lm_read_watch_hits with tenant and student ownership keys.

CREATE TABLE IF NOT EXISTS lm_read_tapes (
  tape_id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id              UUID NOT NULL REFERENCES lm_students(student_id) ON DELETE CASCADE,
  tenant_id               UUID NOT NULL,
  user_sub                TEXT NOT NULL,
  title                   TEXT NOT NULL,
  source_kind             VARCHAR(32) NOT NULL CHECK (source_kind IN ('pdf', 'camera', 'email', 'text')),
  mode                    VARCHAR(32) NOT NULL DEFAULT 'read' CHECK (mode IN ('read', 'explain')),
  voice                   VARCHAR(40) NOT NULL DEFAULT 'warm_teacher',
  source_name             TEXT NOT NULL DEFAULT '',
  source_ref              TEXT NOT NULL DEFAULT '',
  page_count              INTEGER NOT NULL DEFAULT 1,
  total_duration_sec      DOUBLE PRECISION NOT NULL DEFAULT 0,
  video_status            VARCHAR(24) NOT NULL DEFAULT 'pending' CHECK (video_status IN ('pending', 'rendering', 'ready', 'failed')),
  video_relpath           TEXT NOT NULL DEFAULT '',
  video_rendered_segments INTEGER NOT NULL DEFAULT 0,
  segments                JSONB NOT NULL DEFAULT '[]'::jsonb,
  pages_meta              JSONB NOT NULL DEFAULT '[]'::jsonb,
  explanation_summary     TEXT NOT NULL DEFAULT '',
  created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_lm_read_tapes_owner
  ON lm_read_tapes (student_id, tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS lm_read_bookmarks (
  bookmark_id   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tape_id       UUID NOT NULL REFERENCES lm_read_tapes(tape_id) ON DELETE CASCADE,
  student_id    UUID NOT NULL REFERENCES lm_students(student_id) ON DELETE CASCADE,
  tenant_id     UUID NOT NULL,
  user_sub      TEXT NOT NULL,
  page_number   INTEGER NOT NULL DEFAULT 1,
  section_label TEXT NOT NULL DEFAULT '',
  segment_index INTEGER NOT NULL DEFAULT 0,
  timestamp_sec DOUBLE PRECISION NOT NULL DEFAULT 0,
  phrase        TEXT NOT NULL DEFAULT '',
  note          TEXT NOT NULL DEFAULT '',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_lm_read_bookmarks_tape
  ON lm_read_bookmarks (tape_id, student_id, tenant_id, timestamp_sec);

CREATE TABLE IF NOT EXISTS lm_read_watches (
  watch_key       TEXT PRIMARY KEY,
  watch_id        VARCHAR(64) NOT NULL,
  student_id      UUID NOT NULL REFERENCES lm_students(student_id) ON DELETE CASCADE,
  tenant_id       UUID NOT NULL,
  user_sub        TEXT NOT NULL,
  label           TEXT NOT NULL,
  sender_filter   TEXT NOT NULL DEFAULT '',
  subject_filter  TEXT NOT NULL DEFAULT '',
  filename_filter TEXT NOT NULL DEFAULT '.pdf',
  mode            VARCHAR(24) NOT NULL DEFAULT 'read' CHECK (mode IN ('read', 'explain')),
  voice           VARCHAR(40) NOT NULL DEFAULT 'warm_teacher',
  auto_render     BOOLEAN NOT NULL DEFAULT TRUE,
  enabled         BOOLEAN NOT NULL DEFAULT TRUE,
  last_synced_at  TIMESTAMPTZ,
  last_hit_at     TIMESTAMPTZ,
  hit_count       INTEGER NOT NULL DEFAULT 0,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_lm_read_watches_student_slug
  ON lm_read_watches (student_id, watch_id);

CREATE INDEX IF NOT EXISTS idx_lm_read_watches_owner
  ON lm_read_watches (student_id, tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS lm_read_watch_hits (
  hit_key       TEXT PRIMARY KEY,
  student_id    UUID NOT NULL REFERENCES lm_students(student_id) ON DELETE CASCADE,
  tenant_id     UUID NOT NULL,
  user_sub      TEXT NOT NULL,
  watch_id      VARCHAR(64) NOT NULL,
  message_id    TEXT NOT NULL,
  attachment_id TEXT NOT NULL,
  sender        TEXT NOT NULL DEFAULT '',
  subject       TEXT NOT NULL DEFAULT '',
  filename      TEXT NOT NULL DEFAULT '',
  tape_id       UUID REFERENCES lm_read_tapes(tape_id) ON DELETE SET NULL,
  detected_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_lm_read_watch_hits_owner
  ON lm_read_watch_hits (student_id, tenant_id, watch_id, detected_at DESC);
