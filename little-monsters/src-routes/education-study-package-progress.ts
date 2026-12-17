/**
 * Reads and study records of an imported study package: the class page's study plan, Code drills,
 * package quizzes and the progress read-back a sender uses for readiness.
 *
 * -----------------------------------------------------------------------------
 *
 * @module education-study-package-progress
 */

import { randomUUID } from 'crypto';
import type { Pool } from 'pg';
import type { AppContext } from '@/app/composition/app-context';
import { EducationAccessError, type AuthedStudent } from './education-access';
import { awardXP } from './education-progress';
import { findPackageByRef } from './education-study-package-records';

const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
/** A package quiz may be long; the attempt stays open two hours instead of the generated quiz's thirty minutes. */
const QUIZ_HOURS = 2;

function requireId(value: unknown, field: string): string {
  const id = String(value || '');
  if (!UUID.test(id)) throw new EducationAccessError(`${field} must be a UUID`, 400);
  return id.toLowerCase();
}

function list(value: unknown): any[] {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string') { try { const v = JSON.parse(value); return Array.isArray(v) ? v : []; } catch { return []; } }
  return [];
}

function iso(value: unknown): string | null {
  return value ? new Date(value as string).toISOString() : null;
}

async function ownedPackageForClass(pool: Pool, actor: AuthedStudent, classId: string): Promise<any | null> {
  const result = await pool.query(
    `SELECT package_id, class_id, source_app, source_ref, title, subtitle, due_at, audience, schedule, revision, created_at, updated_at
       FROM lm_study_packages WHERE class_id = $1 AND student_id = $2 AND tenant_id = $3 LIMIT 1`,
    [classId, actor.studentId, actor.tenantId]);
  return result.rows[0] || null;
}

async function packageTopics(pool: Pool, actor: AuthedStudent, packageId: string): Promise<any[]> {
  const result = await pool.query(
    `SELECT topic_id, topic_ref, title, position, notes, sources, material_id, set_id, quiz
       FROM lm_study_topics WHERE package_id = $1 AND student_id = $2 AND tenant_id = $3 ORDER BY position`,
    [packageId, actor.studentId, actor.tenantId]);
  return result.rows;
}

async function packageDrills(pool: Pool, actor: AuthedStudent, packageId: string): Promise<any[]> {
  const result = await pool.query(
    `SELECT drill_id, topic_id, drill_ref, language, task, starter, check_kind, position
       FROM lm_study_drills WHERE package_id = $1 AND student_id = $2 AND tenant_id = $3 ORDER BY position`,
    [packageId, actor.studentId, actor.tenantId]);
  return result.rows;
}

async function packageEvents(pool: Pool, actor: AuthedStudent, packageId: string): Promise<any[]> {
  const result = await pool.query(
    `SELECT kind, topic_id, drill_id, score, passed, created_at FROM lm_study_events
      WHERE package_id = $1 AND student_id = $2 AND tenant_id = $3 ORDER BY created_at`,
    [packageId, actor.studentId, actor.tenantId]);
  return result.rows;
}

/** Cards per set and how many of them the caller has reviewed at least once. */
async function cardCounts(pool: Pool, actor: AuthedStudent, setIds: string[]): Promise<Map<string, { total: number; reviewed: number }>> {
  const counts = new Map<string, { total: number; reviewed: number }>();
  if (!setIds.length) return counts;
  const cards = await pool.query('SELECT card_id, set_id FROM lm_flashcards WHERE set_id = ANY($1)', [setIds]);
  const cardIds = cards.rows.map((r: any) => String(r.card_id));
  const reviewed = new Set<string>();
  if (cardIds.length) {
    const progress = await pool.query('SELECT card_id FROM lm_flashcard_progress WHERE student_id = $1 AND card_id = ANY($2)', [actor.studentId, cardIds]);
    for (const r of progress.rows) reviewed.add(String(r.card_id));
  }
  for (const r of cards.rows) {
    const entry = counts.get(String(r.set_id)) || { total: 0, reviewed: 0 };
    entry.total++;
    if (reviewed.has(String(r.card_id))) entry.reviewed++;
    counts.set(String(r.set_id), entry);
  }
  return counts;
}

/** Per-topic progress from the caller's own records. */
function topicProgress(topic: any, drills: any[], events: any[], cards: Map<string, { total: number; reviewed: number }>): Record<string, unknown> {
  const mine = events.filter(e => String(e.topic_id) === String(topic.topic_id));
  const studied = mine.filter(e => e.kind === 'topic_studied');
  const scores = mine.filter(e => e.kind === 'quiz_scored');
  const topicDrills = drills.filter(d => String(d.topic_id) === String(topic.topic_id));
  const doneIds = new Set(mine.filter(e => e.kind === 'drill_done').map(e => String(e.drill_id)));
  const passedIds = new Set(mine.filter(e => e.kind === 'drill_done' && e.passed === true).map(e => String(e.drill_id)));
  const set = topic.set_id ? cards.get(String(topic.set_id)) : undefined;
  const last = scores.at(-1);
  return {
    studied: studied.length > 0,
    studiedAt: iso(studied[0]?.created_at),
    flashcards: { total: set?.total || 0, reviewed: set?.reviewed || 0 },
    quiz: {
      questions: list(topic.quiz).length, attempts: scores.length,
      bestScore: scores.length ? Math.max(...scores.map(s => Number(s.score) || 0)) : null,
      lastScore: last ? Number(last.score) : null, lastAt: iso(last?.created_at),
    },
    drills: { total: topicDrills.length, done: topicDrills.filter(d => doneIds.has(String(d.drill_id))).length,
      passed: topicDrills.filter(d => passedIds.has(String(d.drill_id))).length },
  };
}

function sumTopics(topics: Array<Record<string, any>>): Record<string, unknown> {
  const best = topics.map(t => t.progress.quiz.bestScore).filter((s: unknown) => s !== null) as number[];
  return {
    topics: topics.length,
    topicsStudied: topics.filter(t => t.progress.studied).length,
    flashcards: { total: topics.reduce((n, t) => n + t.progress.flashcards.total, 0), reviewed: topics.reduce((n, t) => n + t.progress.flashcards.reviewed, 0) },
    quizzes: { total: topics.filter(t => t.progress.quiz.questions > 0).length, taken: best.length,
      averageBestScore: best.length ? Math.round(best.reduce((a, b) => a + b, 0) / best.length) : null },
    drills: { total: topics.reduce((n, t) => n + t.progress.drills.total, 0), done: topics.reduce((n, t) => n + t.progress.drills.done, 0),
      passed: topics.reduce((n, t) => n + t.progress.drills.passed, 0) },
  };
}

async function describePackage(pool: Pool, actor: AuthedStudent, pkg: any, detail: boolean): Promise<Record<string, unknown>> {
  const [topics, drills, events] = await Promise.all([
    packageTopics(pool, actor, pkg.package_id), packageDrills(pool, actor, pkg.package_id), packageEvents(pool, actor, pkg.package_id)]);
  const cards = await cardCounts(pool, actor, topics.map(t => t.set_id).filter(Boolean).map(String));
  const described = topics.map(t => {
    const base: Record<string, any> = { id: t.topic_ref, title: t.title, progress: topicProgress(t, drills, events, cards) };
    if (!detail) return base;
    return { ...base, topicId: t.topic_id, notes: String(t.notes || ''), sources: list(t.sources), materialId: t.material_id, setId: t.set_id,
      quizQuestions: list(t.quiz).length,
      drills: drills.filter(d => String(d.topic_id) === String(t.topic_id)).map(d => ({
        drillId: d.drill_id, id: d.drill_ref, language: d.language, task: d.task, starter: d.starter, check: d.check_kind })) };
  });
  return {
    ref: pkg.source_ref, sourceApp: pkg.source_app, classId: pkg.class_id, classUrl: `/api/education/class?classId=${pkg.class_id}`,
    title: pkg.title, subtitle: pkg.subtitle || '', dueAt: iso(pkg.due_at), audience: pkg.audience, revision: Number(pkg.revision) || 1,
    updatedAt: iso(pkg.updated_at), topics: described, totals: sumTopics(described),
    ...(detail ? { schedule: list(pkg.schedule) } : {}),
  };
}

/**
 * @description Progress for the caller's own package with this source reference, or null when there is none.
 * @param pool Package pool.
 * @param actor Signed-in caller.
 * @param ref The sender's source.ref.
 */
export async function packageProgress(pool: Pool, actor: AuthedStudent, ref: string): Promise<Record<string, unknown> | null> {
  const row = await findPackageByRef(pool, actor, ref);
  if (!row) return null;
  const pkg = await ownedPackageForClass(pool, actor, row.class_id);
  return pkg ? describePackage(pool, actor, pkg, false) : null;
}

/** The class page's study plan, or null when the class has no package of the caller's. */
export async function classStudyView(pool: Pool, actor: AuthedStudent, classIdValue: unknown): Promise<Record<string, unknown> | null> {
  const pkg = await ownedPackageForClass(pool, actor, requireId(classIdValue, 'classId'));
  if (!pkg) return null;
  const view = await describePackage(pool, actor, pkg, true);
  const downloads = await pool.query(
    `SELECT download_id, name, media_type, size_bytes FROM lm_study_downloads WHERE package_id = $1 AND student_id = $2 ORDER BY name`,
    [pkg.package_id, actor.studentId]);
  return { ...view, downloads: downloads.rows.map((d: any) => ({ downloadId: d.download_id, name: d.name, mediaType: d.media_type, sizeBytes: Number(d.size_bytes) || 0,
    url: `/api/education/study-packages/downloads/${d.download_id}` })) };
}

async function ownedTopic(pool: Pool, actor: AuthedStudent, topicIdValue: unknown): Promise<any> {
  const result = await pool.query(
    `SELECT t.topic_id, t.package_id, t.class_id, t.title, t.quiz, c.name AS class_name
       FROM lm_study_topics t JOIN lm_classes c ON c.class_id = t.class_id
      WHERE t.topic_id = $1 AND t.student_id = $2 AND t.tenant_id = $3 LIMIT 1`,
    [requireId(topicIdValue, 'topicId'), actor.studentId, actor.tenantId]);
  if (!result.rows[0]) throw new EducationAccessError('Topic not found', 404);
  return result.rows[0];
}

async function recordEvent(pool: Pool, actor: AuthedStudent, row: { package_id: string; class_id: string }, kind: string,
  extra: { topicId?: string | null; drillId?: string | null; ref?: string; score?: number | null; passed?: boolean | null }): Promise<void> {
  await pool.query(
    `INSERT INTO lm_study_events (event_id, student_id, tenant_id, class_id, package_id, topic_id, drill_id, kind, ref, score, passed)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
    [randomUUID(), actor.studentId, actor.tenantId, row.class_id, row.package_id, extra.topicId || null, extra.drillId || null,
      kind, extra.ref || '', extra.score ?? null, extra.passed ?? null]);
}

/**
 * @description Open a stored topic quiz as a normal server-graded attempt; the answer key stays on the server
 * until POST /quiz-results consumes the attempt.
 */
export async function startTopicQuiz(pool: Pool, actor: AuthedStudent, topicIdValue: unknown): Promise<Record<string, unknown>> {
  const topic = await ownedTopic(pool, actor, topicIdValue);
  const questions = list(topic.quiz);
  if (!questions.length) throw new EducationAccessError('This topic has no quiz', 404);
  const attemptId = randomUUID();
  await pool.query(
    `INSERT INTO lm_quiz_attempts (attempt_id, student_id, class_id, tenant_id, questions, expires_at)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6)`,
    [attemptId, actor.studentId, topic.class_id, actor.tenantId, JSON.stringify(questions), new Date(Date.now() + QUIZ_HOURS * 3_600_000).toISOString()]);
  await recordEvent(pool, actor, topic, 'quiz_started', { topicId: topic.topic_id, ref: attemptId });
  return {
    attemptId, classId: topic.class_id, className: topic.class_name, topic: topic.title, questionCount: questions.length, grounded: true,
    questions: questions.map((q: any) => ({ question: q.question, options: q.options, topic: q.topic })),
  };
}

/** Record that the caller studied a topic's notes; the first time also earns the notes-reviewed XP. */
export async function recordTopicStudied(ctx: AppContext, actor: AuthedStudent, topicIdValue: unknown): Promise<Record<string, unknown>> {
  const topic = await ownedTopic(ctx.pool, actor, topicIdValue);
  await recordEvent(ctx.pool, actor, topic, 'topic_studied', { topicId: topic.topic_id });
  const xp = await awardXP(ctx, actor.studentId, 'notes_reviewed', { topicId: topic.topic_id }, `study-topic:${topic.topic_id}`);
  return { ok: true, topicId: topic.topic_id, xpAwarded: xp.xpAwarded };
}

/** Code drills of the caller's study classes (one class, or all of them), without model answers. */
export async function listDrills(pool: Pool, actor: AuthedStudent, classIdValue?: unknown): Promise<Record<string, unknown>> {
  const classId = classIdValue ? requireId(classIdValue, 'classId') : null;
  const result = await pool.query(
    `SELECT d.drill_id, d.drill_ref, d.language, d.task, d.starter, d.check_kind, d.class_id, t.title AS topic, p.title AS class_title
       FROM lm_study_drills d JOIN lm_study_topics t ON t.topic_id = d.topic_id JOIN lm_study_packages p ON p.package_id = d.package_id
      WHERE d.student_id = $1 AND d.tenant_id = $2 AND ($3::uuid IS NULL OR d.class_id = $3::uuid)
      ORDER BY p.title, t.position, d.position`,
    [actor.studentId, actor.tenantId, classId]);
  const done = await pool.query(`SELECT drill_id, passed FROM lm_study_events WHERE student_id = $1 AND kind = 'drill_done'`, [actor.studentId]);
  const doneIds = new Set(done.rows.map((r: any) => String(r.drill_id)));
  return { drills: result.rows.map((d: any) => ({
    drillId: d.drill_id, id: d.drill_ref, classId: d.class_id, classTitle: d.class_title, topic: d.topic, language: d.language,
    task: d.task, starter: d.starter, check: d.check_kind, done: doneIds.has(String(d.drill_id)),
    drillUrl: `/api/education/class?classId=${d.class_id}&tab=drills&drill=${d.drill_id}` })) };
}

async function ownedDrill(pool: Pool, actor: AuthedStudent, drillIdValue: unknown): Promise<any> {
  const result = await pool.query(
    `SELECT drill_id, topic_id, package_id, class_id, drill_ref, language, task, starter, answer, check_kind, check_code
       FROM lm_study_drills WHERE drill_id = $1 AND student_id = $2 AND tenant_id = $3 LIMIT 1`,
    [requireId(drillIdValue, 'drillId'), actor.studentId, actor.tenantId]);
  if (!result.rows[0]) throw new EducationAccessError('Drill not found', 404);
  return result.rows[0];
}

/** One drill with its model answer and its check, for Reveal answer and Run. */
export async function getDrill(pool: Pool, actor: AuthedStudent, drillIdValue: unknown): Promise<Record<string, unknown>> {
  const d = await ownedDrill(pool, actor, drillIdValue);
  return { drillId: d.drill_id, id: d.drill_ref, classId: d.class_id, language: d.language, task: d.task, starter: d.starter, answer: d.answer,
    check: d.check_kind === 'js-tests' ? { kind: 'js-tests', code: d.check_code } : null };
}

/** Record a drill done (passed when its checks passed); the first time earns the drill XP. */
export async function recordDrillDone(ctx: AppContext, actor: AuthedStudent, drillIdValue: unknown, result: unknown): Promise<Record<string, unknown>> {
  const d = await ownedDrill(ctx.pool, actor, drillIdValue);
  const outcome = result === 'passed' ? 'passed' : result === 'failed' ? 'failed' : 'compared';
  if (outcome === 'failed') return { ok: true, recorded: false, drillId: d.drill_id };
  await recordEvent(ctx.pool, actor, d, 'drill_done', { topicId: d.topic_id, drillId: d.drill_id, ref: outcome, passed: outcome === 'passed' ? true : null });
  const xp = await awardXP(ctx, actor.studentId, 'drill_completed', { drillId: d.drill_id, outcome }, `drill:${d.drill_id}:done`);
  return { ok: true, recorded: true, drillId: d.drill_id, outcome, xpAwarded: xp.xpAwarded };
}

/**
 * @description After POST /quiz-results grades an attempt, keep its score on the package topic it came from.
 * Attempts that are not package quizzes are left alone.
 */
export async function recordStudyQuizScore(pool: Pool, actor: AuthedStudent, attemptId: string, scorePercent: number): Promise<boolean> {
  const started = await pool.query(
    `SELECT package_id, class_id, topic_id FROM lm_study_events WHERE student_id = $1 AND kind = 'quiz_started' AND ref = $2 LIMIT 1`,
    [actor.studentId, attemptId]);
  const row = started.rows[0];
  if (!row) return false;
  await recordEvent(pool, actor, row, 'quiz_scored', { topicId: row.topic_id, ref: attemptId, score: scorePercent });
  return true;
}

/** One of the caller's downloads, for streaming from lasting storage. */
export async function ownedDownload(pool: Pool, actor: AuthedStudent, downloadIdValue: unknown): Promise<{ name: string; media_type: string; relpath: string } | null> {
  const result = await pool.query(
    'SELECT name, media_type, relpath FROM lm_study_downloads WHERE download_id = $1 AND student_id = $2 AND tenant_id = $3 LIMIT 1',
    [requireId(downloadIdValue, 'downloadId'), actor.studentId, actor.tenantId]);
  return result.rows[0] || null;
}

/** The title and every topic's notes of the caller's study class, for "Download all notes as PDF". */
export async function notesForPdf(pool: Pool, actor: AuthedStudent, classIdValue: unknown): Promise<{ title: string; markdown: string } | null> {
  const pkg = await ownedPackageForClass(pool, actor, requireId(classIdValue, 'classId'));
  if (!pkg) return null;
  const topics = await packageTopics(pool, actor, pkg.package_id);
  const markdown = topics.filter(t => String(t.notes || '').trim())
    .map(t => `## ${t.title}\n\n${t.notes}\n\n${list(t.sources).map((s: any) => `- ${s.title}: ${s.url}`).join('\n')}`).join('\n\n');
  return { title: pkg.title, markdown };
}
