CREATE TABLE IF NOT EXISTS lm_tenants (tenant_id UUID PRIMARY KEY, slug VARCHAR(64), name TEXT, domain VARCHAR(255), created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
CREATE TABLE IF NOT EXISTS lm_students (student_id UUID PRIMARY KEY, name TEXT NOT NULL, email TEXT, role VARCHAR(20) NOT NULL DEFAULT 'student',
  external_issuer TEXT, external_id TEXT, tenant_id UUID NOT NULL, xp INTEGER NOT NULL DEFAULT 0, level INTEGER NOT NULL DEFAULT 1,
  streak_days INTEGER NOT NULL DEFAULT 0, last_active_date DATE, metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
CREATE TABLE IF NOT EXISTS lm_classes (class_id UUID PRIMARY KEY, name VARCHAR(255) NOT NULL, subject VARCHAR(100) NOT NULL, grade_level VARCHAR(20),
  teacher_name VARCHAR(255), description TEXT DEFAULT '', chroma_collection_prefix VARCHAR(100) NOT NULL, status VARCHAR(20) NOT NULL DEFAULT 'active',
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  teacher_student_id UUID, published BOOLEAN NOT NULL DEFAULT false, tenant_id UUID NOT NULL);
CREATE TABLE IF NOT EXISTS lm_enrollments (student_id UUID NOT NULL, class_id UUID NOT NULL, tenant_id UUID, enrolled_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), PRIMARY KEY (student_id, class_id));
CREATE TABLE IF NOT EXISTS lm_materials (material_id UUID PRIMARY KEY DEFAULT gen_random_uuid(), class_id UUID NOT NULL, uploaded_by UUID, original_name TEXT,
  stored_path TEXT NOT NULL, mime_type TEXT, size_bytes BIGINT DEFAULT 0, kind VARCHAR(20) NOT NULL DEFAULT 'document', title TEXT,
  shared BOOLEAN NOT NULL DEFAULT false, share_status VARCHAR(20) NOT NULL DEFAULT 'private', rag_collection TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
CREATE TABLE IF NOT EXISTS lm_native_files (file_id UUID PRIMARY KEY, stored_path TEXT, class_id UUID, uploaded_by UUID, payload JSONB);
CREATE TABLE IF NOT EXISTS lm_lectures (lecture_id UUID PRIMARY KEY DEFAULT gen_random_uuid(), class_id UUID NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
CREATE TABLE IF NOT EXISTS lm_flashcard_sets (set_id UUID PRIMARY KEY DEFAULT gen_random_uuid(), class_id UUID, owner_student_id UUID, title VARCHAR(255) NOT NULL,
  topic VARCHAR(100), source_type VARCHAR(30) DEFAULT 'lecture', source_reference VARCHAR(500), card_count INTEGER NOT NULL DEFAULT 0, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
CREATE TABLE IF NOT EXISTS lm_flashcards (card_id UUID PRIMARY KEY DEFAULT gen_random_uuid(), set_id UUID NOT NULL, front TEXT NOT NULL, back TEXT NOT NULL,
  card_type VARCHAR(20) NOT NULL DEFAULT 'concept', difficulty INTEGER NOT NULL DEFAULT 2, topic VARCHAR(100), hints JSONB NOT NULL DEFAULT '[]'::jsonb, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
CREATE TABLE IF NOT EXISTS lm_flashcard_progress (student_id UUID NOT NULL, card_id UUID NOT NULL, repetitions INTEGER NOT NULL DEFAULT 0, ease_factor REAL NOT NULL DEFAULT 2.5,
  interval_days INTEGER NOT NULL DEFAULT 1, next_review DATE NOT NULL DEFAULT CURRENT_DATE, last_reviewed TIMESTAMPTZ, PRIMARY KEY (student_id, card_id));
CREATE TABLE IF NOT EXISTS lm_calendar_events (event_id UUID PRIMARY KEY DEFAULT gen_random_uuid(), class_id UUID, student_id UUID, title VARCHAR(500) NOT NULL,
  description TEXT DEFAULT '', event_type VARCHAR(30) NOT NULL DEFAULT 'assignment', event_date DATE NOT NULL, event_time TIME, source_assignment_id UUID,
  remind_at TIMESTAMPTZ, reminder_sent BOOLEAN NOT NULL DEFAULT false, metadata JSONB NOT NULL DEFAULT '{}'::jsonb, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
CREATE TABLE IF NOT EXISTS lm_quiz_attempts (attempt_id UUID PRIMARY KEY DEFAULT gen_random_uuid(), student_id UUID NOT NULL, class_id UUID NOT NULL,
  tenant_id UUID NOT NULL DEFAULT '00000000-0000-4000-8000-00000000d001', questions JSONB NOT NULL, expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + interval '30 minutes'),
  completed_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
CREATE TABLE IF NOT EXISTS lm_quiz_results (result_id UUID PRIMARY KEY DEFAULT gen_random_uuid(), student_id UUID NOT NULL, class_id UUID, score_percent INTEGER NOT NULL,
  total_questions INTEGER NOT NULL, correct_answers INTEGER NOT NULL, topics JSONB NOT NULL DEFAULT '[]'::jsonb, missed_questions JSONB NOT NULL DEFAULT '[]'::jsonb,
  completed_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
CREATE TABLE IF NOT EXISTS lm_xp_events (event_id UUID PRIMARY KEY DEFAULT gen_random_uuid(), student_id UUID NOT NULL, event_type VARCHAR(50) NOT NULL,
  xp_amount INTEGER NOT NULL, metadata JSONB NOT NULL DEFAULT '{}'::jsonb, dedupe_key VARCHAR(160), created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
CREATE UNIQUE INDEX IF NOT EXISTS idx_lm_xp_events_dedupe ON lm_xp_events (student_id, dedupe_key) WHERE dedupe_key IS NOT NULL;
CREATE TABLE IF NOT EXISTS lm_rewards (student_id UUID PRIMARY KEY, boxes INTEGER NOT NULL DEFAULT 0, inventory JSONB NOT NULL DEFAULT '[]'::jsonb,
  equipped JSONB NOT NULL DEFAULT '{}'::jsonb, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
