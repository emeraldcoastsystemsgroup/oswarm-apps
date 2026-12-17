/**
 * Writes one study package into a private class the caller owns.
 *
 * -----------------------------------------------------------------------------
 *
 * @module education-study-package-store
 */

import { createHash, randomUUID } from 'crypto';
import fs from 'fs';
import path from 'path';
import type { Pool, PoolClient } from 'pg';
import { createChildLogger } from '@/shared/logger';
import type { AppContext } from '@/app/composition/app-context';
import { EducationAccessError, type AuthedStudent } from './education-access';
import { schoolTransaction } from './education-transactions';
import { createStudySet } from './education-study-store';
import { deleteMaterialAsCaller, groundUploadedMaterial, insertUploadedMaterial } from './education-materials-routes';
import type { StudyBlock, StudyDownload, StudyPackage, StudyTopic } from './education-study-package-validate';
import {
  containedPath, downloadRelativeDir, findPackageByRef, jsonArray, lastingRoot, mergedTopicOrder, removeDownloadFile, type PackageRow,
} from './education-study-package-records';

export { findPackageByRef, type PackageRow } from './education-study-package-records';

const logger = createChildLogger({ module: 'education-study-package-store' });
/** Grounding notes for the tutor is worth doing only while the import stays well inside the call limit. */
const GROUNDING_BUDGET_MS = 25_000;

export interface ImportResult {
  classId: string;
  classUrl: string;
  created: boolean;
  revision: number;
  /** Topics the class holds after the merge. */
  topics: number;
  /** Topics the class kept because this package did not name them. */
  topicsKept: number;
  flashcards: number;
  quizQuestions: number;
  drills: number;
  downloads: number;
  reminders: number;
  grounded: number;
}

/** Digest used to tell whether a topic's notes or cards changed since the last send. */
export function digest(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function classMetadata(pkg: StudyPackage): string {
  return JSON.stringify({
    website: '', room: '', schedule: pkg.class.subtitle,
    audience: pkg.class.audience,
    studyPackage: { sourceApp: pkg.source.app, ref: pkg.source.ref, dueAt: pkg.class.dueAt, timeZone: pkg.class.timeZone },
  });
}

function classFields(pkg: StudyPackage, actor: AuthedStudent): unknown[] {
  return [pkg.class.title.slice(0, 255), (pkg.class.subject || 'Study plan').slice(0, 100),
    pkg.class.audience === 'adult' ? 'Adult' : '', actor.name || '', pkg.class.subtitle, classMetadata(pkg)];
}

/** Create the private class, enroll its owner and record the package, all in one commit. */
async function createPackageClass(pool: Pool, actor: AuthedStudent, pkg: StudyPackage): Promise<PackageRow> {
  const classId = randomUUID();
  const packageId = randomUUID();
  const fields = classFields(pkg, actor);
  await schoolTransaction(pool, async client => {
    await client.query(
      `INSERT INTO lm_classes
         (class_id, name, subject, grade_level, teacher_name, description,
          chroma_collection_prefix, metadata, teacher_student_id, published, tenant_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, false, $10)`,
      [classId, ...fields.slice(0, 5), `lm-class-${classId.substring(0, 8)}`, fields[5], actor.studentId, actor.tenantId],
    );
    await client.query(
      'INSERT INTO lm_enrollments (student_id, class_id, tenant_id) VALUES ($1, $2, $3) ON CONFLICT (student_id, class_id) DO NOTHING',
      [actor.studentId, classId, actor.tenantId],
    );
    await client.query(
      `INSERT INTO lm_study_packages
         (package_id, student_id, tenant_id, class_id, source_app, source_ref, title, subtitle, due_at, audience)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [packageId, actor.studentId, actor.tenantId, classId, pkg.source.app, pkg.source.ref,
        pkg.class.title, pkg.class.subtitle, pkg.class.dueAt, pkg.class.audience],
    );
  });
  return { package_id: packageId, class_id: classId, source_app: pkg.source.app, source_ref: pkg.source.ref,
    title: pkg.class.title, audience: pkg.class.audience, schedule_event_ids: [], revision: 1 };
}

/** Update the owned class in place; a class someone else owns is never touched. */
async function updatePackageClass(pool: Pool, actor: AuthedStudent, row: PackageRow, pkg: StudyPackage): Promise<boolean> {
  const fields = classFields(pkg, actor);
  const result = await pool.query(
    `UPDATE lm_classes SET name = $2, subject = $3, grade_level = $4, teacher_name = $5, description = $6, metadata = $7::jsonb, updated_at = NOW()
      WHERE class_id = $1 AND teacher_student_id = $8 AND tenant_id = $9`,
    [row.class_id, fields[0], fields[1], fields[2], fields[3], fields[4], fields[5], actor.studentId, actor.tenantId],
  );
  return result.rowCount === 1;
}

/** Forget a package whose class was deleted, so the next send makes a fresh class. */
async function dropOrphanPackage(pool: Pool, actor: AuthedStudent, row: PackageRow): Promise<void> {
  await schoolTransaction(pool, async client => {
    for (const table of ['lm_study_events', 'lm_study_downloads', 'lm_study_drills', 'lm_study_topics']) {
      // Table names come from this fixed list only.
      await client.query(`DELETE FROM ${table} WHERE package_id = $1 AND student_id = $2`, [row.package_id, actor.studentId]);
    }
    await client.query('DELETE FROM lm_study_packages WHERE package_id = $1 AND student_id = $2', [row.package_id, actor.studentId]);
  });
}

/** Find or make the caller's class for this package; returns whether it was created. */
async function ensurePackageClass(pool: Pool, actor: AuthedStudent, pkg: StudyPackage): Promise<{ row: PackageRow; created: boolean }> {
  const existing = await findPackageByRef(pool, actor, pkg.source.ref);
  if (existing) {
    if (await updatePackageClass(pool, actor, existing, pkg)) return { row: existing, created: false };
    logger.warn({ classId: existing.class_id }, 'Study package class is gone; making a new one');
    await dropOrphanPackage(pool, actor, existing);
  }
  return { row: await createPackageClass(pool, actor, pkg), created: true };
}

interface TopicRow { topic_id: string; topic_ref: string; material_id: string | null; set_id: string | null; notes_sha: string; cards_sha: string; position: number }

async function loadTopics(pool: Pool, actor: AuthedStudent, packageId: string): Promise<TopicRow[]> {
  const result = await pool.query(
    `SELECT topic_id, topic_ref, material_id, set_id, notes_sha, cards_sha, position FROM lm_study_topics
      WHERE package_id = $1 AND student_id = $2 AND tenant_id = $3 ORDER BY position`,
    [packageId, actor.studentId, actor.tenantId],
  );
  return result.rows;
}

/** Replace a topic's notes material when the notes changed; the tutor grounds on it while time allows. */
async function syncNotes(ctx: AppContext, actor: AuthedStudent, classId: string, topic: StudyTopic, row: TopicRow | undefined, ground: boolean): Promise<{ materialId: string | null; grounded: boolean }> {
  const sha = digest(topic.notes);
  if (row && row.notes_sha === sha && (row.material_id || !topic.notes)) return { materialId: row.material_id, grounded: false };
  if (row?.material_id) await deleteMaterialAsCaller(ctx, actor, row.material_id).catch(err => logger.warn({ err, topic: topic.id }, 'Old notes material could not be removed'));
  if (!topic.notes.trim()) return { materialId: null, grounded: false };
  const buffer = Buffer.from(`# ${topic.title}\n\n${topic.notes}`, 'utf8');
  const name = `${topic.id}-notes.md`;
  const material = await insertUploadedMaterial(ctx, actor, classId,
    { buffer, mimetype: 'text/plain', originalname: name, size: buffer.length }, { kind: 'handout', title: `Notes: ${topic.title}` }, true);
  const grounded = ground ? Boolean(await groundUploadedMaterial(ctx, actor, material.material_id, buffer.toString('utf8')).catch(err => {
    logger.warn({ err, topic: topic.id }, 'Notes grounding failed; the material stays');
    return null;
  })) : false;
  return { materialId: material.material_id, grounded };
}

/** Keep one set per topic: create it, replace its cards when they changed, or remove it when the topic has none. */
async function syncCards(pool: Pool, actor: AuthedStudent, classId: string, topic: StudyTopic, row: TopicRow | undefined): Promise<string | null> {
  const sha = digest(topic.flashcards);
  const setId = row?.set_id || null;
  if (setId && row?.cards_sha === sha) return setId;
  if (setId) {
    await schoolTransaction(pool, async client => {
      await client.query('DELETE FROM lm_flashcards WHERE set_id = $1', [setId]);
      if (!topic.flashcards.length) { await client.query('DELETE FROM lm_flashcard_sets WHERE set_id = $1', [setId]); return; }
      for (const card of topic.flashcards) {
        await client.query(
          `INSERT INTO lm_flashcards (set_id, front, back, card_type, difficulty, topic, hints) VALUES ($1, $2, $3, 'concept', 2, $4, '[]'::jsonb)`,
          [setId, card.front, card.back, topic.title.slice(0, 100)],
        );
      }
      await client.query('UPDATE lm_flashcard_sets SET title = $2, topic = $3, card_count = $4 WHERE set_id = $1',
        [setId, topic.title.slice(0, 255), topic.title.slice(0, 100), topic.flashcards.length]);
    });
    return topic.flashcards.length ? setId : null;
  }
  if (!topic.flashcards.length) return null;
  const created = await createStudySet(pool, actor, {
    classId, title: topic.title, topic: topic.title, sourceType: 'manual', sourceReference: 'study package',
    cards: topic.flashcards.map(card => ({ front: card.front, back: card.back, topic: topic.title })),
  });
  return created.setId;
}

/** Drills keep their ids across sends (by drill id), so drills already done stay done. */
async function syncDrills(client: PoolClient, actor: AuthedStudent, ids: { packageId: string; classId: string; topicId: string }, topic: StudyTopic): Promise<void> {
  const existing = await client.query('SELECT drill_id, drill_ref FROM lm_study_drills WHERE topic_id = $1 AND student_id = $2', [ids.topicId, actor.studentId]);
  const byRef = new Map<string, string>(existing.rows.map((r: any) => [String(r.drill_ref), String(r.drill_id)]));
  for (const [position, drill] of topic.drills.entries()) {
    const values = [drill.language, drill.task, drill.starter, drill.answer, drill.check ? 'js-tests' : 'none', drill.check?.code || '', position];
    const drillId = byRef.get(drill.id);
    if (drillId) {
      await client.query(
        `UPDATE lm_study_drills SET language = $3, task = $4, starter = $5, answer = $6, check_kind = $7, check_code = $8, position = $9, updated_at = NOW()
          WHERE drill_id = $1 AND student_id = $2`, [drillId, actor.studentId, ...values]);
      byRef.delete(drill.id);
    } else {
      await client.query(
        `INSERT INTO lm_study_drills (drill_id, topic_id, package_id, student_id, tenant_id, class_id, drill_ref, language, task, starter, answer, check_kind, check_code, position)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
        [randomUUID(), ids.topicId, ids.packageId, actor.studentId, actor.tenantId, ids.classId, drill.id, ...values]);
    }
  }
  for (const drillId of byRef.values()) {
    await client.query('DELETE FROM lm_study_events WHERE drill_id = $1 AND student_id = $2', [drillId, actor.studentId]);
    await client.query('DELETE FROM lm_study_drills WHERE drill_id = $1 AND student_id = $2', [drillId, actor.studentId]);
  }
}

function storedQuiz(topic: StudyTopic): string {
  return JSON.stringify(topic.quiz.map(q => ({ question: q.question, options: q.choices, correctIndex: q.answer, explanation: q.explain, topic: topic.title.slice(0, 100) })));
}

/** Write one topic row (insert or update) with its notes, set, quiz and drills. */
async function saveTopic(ctx: AppContext, actor: AuthedStudent, row: PackageRow, topic: StudyTopic, position: number, existing: TopicRow | undefined, ground: boolean): Promise<boolean> {
  const notes = await syncNotes(ctx, actor, row.class_id, topic, existing, ground);
  const setId = await syncCards(ctx.pool, actor, row.class_id, topic, existing);
  const topicId = existing?.topic_id || randomUUID();
  const values = [topic.title, position, topic.notes, digest(topic.notes), JSON.stringify(topic.sources), notes.materialId, setId, digest(topic.flashcards), storedQuiz(topic)];
  await schoolTransaction(ctx.pool, async client => {
    if (existing) {
      await client.query(
        `UPDATE lm_study_topics SET title = $3, position = $4, notes = $5, notes_sha = $6, sources = $7::jsonb, material_id = $8,
                set_id = $9, cards_sha = $10, quiz = $11::jsonb, updated_at = NOW() WHERE topic_id = $1 AND student_id = $2`,
        [topicId, actor.studentId, ...values]);
    } else {
      await client.query(
        `INSERT INTO lm_study_topics (topic_id, package_id, student_id, tenant_id, class_id, topic_ref, title, position, notes, notes_sha, sources, material_id, set_id, cards_sha, quiz)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12, $13, $14, $15::jsonb)`,
        [topicId, row.package_id, actor.studentId, actor.tenantId, row.class_id, topic.id, ...values]);
    }
    await syncDrills(client, actor, { packageId: row.package_id, classId: row.class_id, topicId }, topic);
  });
  return notes.grounded;
}

/** Merge the package's downloads: a new file replaces the one of the same name; files it does not name stay. Returns how many the class holds. */
async function syncDownloads(pool: Pool, actor: AuthedStudent, row: PackageRow, downloads: StudyDownload[]): Promise<number> {
  const root = lastingRoot();
  if (downloads.length && !root) throw new EducationAccessError('Downloads need lasting storage, which this installation does not offer', 503);
  const all = await pool.query('SELECT download_id, name, relpath FROM lm_study_downloads WHERE package_id = $1 AND student_id = $2', [row.package_id, actor.studentId]);
  const names = new Set(downloads.map(d => d.name.toLowerCase()));
  const old = { rows: all.rows.filter((r: any) => names.has(String(r.name).toLowerCase())) };
  if (!downloads.length) return all.rows.length;
  const written: Array<{ id: string; relpath: string; d: StudyDownload; sha: string }> = [];
  for (const d of downloads) {
    const id = randomUUID();
    const relpath = path.posix.join(downloadRelativeDir(actor.studentId, id), d.name);
    const file = containedPath(root as string, relpath);
    if (!file) throw new EducationAccessError('A download name could not be stored', 400);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, d.bytes, { flag: 'wx' });
    written.push({ id, relpath, d, sha: createHash('sha256').update(d.bytes).digest('hex') });
  }
  try {
    await schoolTransaction(pool, async client => {
      for (const r of old.rows) {
        await client.query('DELETE FROM lm_study_downloads WHERE download_id = $1 AND student_id = $2', [r.download_id, actor.studentId]);
      }
      for (const w of written) {
        await client.query(
          `INSERT INTO lm_study_downloads (download_id, package_id, student_id, tenant_id, class_id, name, media_type, size_bytes, sha256, relpath)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
          [w.id, row.package_id, actor.studentId, actor.tenantId, row.class_id, w.d.name, w.d.mediaType, w.d.bytes.length, w.sha, w.relpath]);
      }
    });
  } catch (err) {
    for (const w of written) removeDownloadFile(root, w.relpath);
    throw err;
  }
  for (const r of old.rows) removeDownloadFile(root, String(r.relpath));
  return all.rows.length - old.rows.length + written.length;
}

/** The wall-clock date and time of an instant in a time zone, as My Day stores them. */
export function localParts(instant: string, timeZone: string): { date: string; time: string } {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(instant)).map(p => [p.type, p.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}

/** A study block's identity for a merge: its start and its title. */
function blockKey(block: { startsAt: string; title: string }): string {
  return `${new Date(block.startsAt).toISOString()}|${block.title}`;
}

/** Add the package's study blocks the class does not have to My Day; the class's own blocks stay. Returns how many it holds. */
async function syncSchedule(pool: Pool, actor: AuthedStudent, row: PackageRow, pkg: StudyPackage): Promise<number> {
  const current = (await pool.query('SELECT schedule, schedule_event_ids FROM lm_study_packages WHERE package_id = $1 AND student_id = $2',
    [row.package_id, actor.studentId])).rows[0] || {};
  const kept = jsonArray(current.schedule) as StudyBlock[];
  const ids = jsonArray(current.schedule_event_ids).map(String);
  const have = new Set(kept.map(blockKey));
  const added = (pkg.schedule as StudyBlock[]).filter(block => !have.has(blockKey(block)));
  if (!added.length) return ids.length;
  const zone = pkg.class.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  await schoolTransaction(pool, async client => {
    for (const block of added) {
      const local = localParts(block.startsAt, zone);
      const result = await client.query(
        `INSERT INTO lm_calendar_events (class_id, student_id, title, description, event_type, event_date, event_time, remind_at, metadata)
         VALUES ($1, $2, $3, $4, 'study-session', $5, $6, $7, $8::jsonb) RETURNING event_id`,
        [row.class_id, actor.studentId, block.title, `${block.minutes} minutes · ${pkg.class.title}`, local.date, local.time, block.startsAt,
          JSON.stringify({ studyPackage: pkg.source.ref, startsAt: block.startsAt, minutes: block.minutes, timeZone: zone })]);
      ids.push(String(result.rows[0].event_id));
    }
    const schedule = [...kept, ...added].sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
    await client.query(
      `UPDATE lm_study_packages SET schedule_event_ids = $3::jsonb, schedule = $4::jsonb WHERE package_id = $1 AND student_id = $2`,
      [row.package_id, actor.studentId, JSON.stringify(ids), JSON.stringify(schedule)]);
  });
  return ids.length;
}

/** The class fields a resend leaves empty keep the class's own; a first send fills the defaults. */
async function keepClassFields(pool: Pool, actor: AuthedStudent, pkg: StudyPackage): Promise<StudyPackage> {
  const row = await findPackageByRef(pool, actor, pkg.source.ref);
  if (!row) return { ...pkg, class: { ...pkg.class, audience: pkg.class.audience || 'student' } };
  const cls = (await pool.query('SELECT subject, metadata FROM lm_classes WHERE class_id = $1 AND teacher_student_id = $2 AND tenant_id = $3',
    [row.class_id, actor.studentId, actor.tenantId])).rows[0];
  let meta: any = cls?.metadata;
  if (typeof meta === 'string') { try { meta = JSON.parse(meta); } catch { meta = {}; } }
  const due = row.due_at ? new Date(row.due_at as string).toISOString() : null;
  return { ...pkg, class: {
    title: pkg.class.title,
    subtitle: pkg.class.subtitle || String(row.subtitle || ''),
    dueAt: pkg.class.dueAt || due,
    audience: pkg.class.audience || (row.audience === 'adult' ? 'adult' : 'student'),
    subject: pkg.class.subject || String(cls?.subject || ''),
    timeZone: pkg.class.timeZone || meta?.studyPackage?.timeZone || null,
  } };
}

/**
 * @description Create or update the caller's private class from a validated study package. An update merges: a
 * topic the package names replaces that topic (matched by id); topics and downloads it does not name stay.
 * @param ctx Package context (pool and storage executors).
 * @param actor The signed-in owner.
 * @param sent The validated package.
 * @returns What was written and where the class is.
 */
export async function importStudyPackage(ctx: AppContext, actor: AuthedStudent, sent: StudyPackage): Promise<ImportResult> {
  const started = Date.now();
  const pkg = await keepClassFields(ctx.pool, actor, sent);
  const { row, created } = await ensurePackageClass(ctx.pool, actor, pkg);
  const before = await loadTopics(ctx.pool, actor, row.package_id);
  const existing = new Map(before.map(t => [t.topic_ref, t]));
  const order = mergedTopicOrder(before.map(t => t.topic_ref), pkg.topics.map(t => t.id));
  let grounded = 0;
  for (const topic of pkg.topics) {
    if (await saveTopic(ctx, actor, row, topic, order.indexOf(topic.id), existing.get(topic.id), Date.now() - started < GROUNDING_BUDGET_MS)) grounded++;
  }
  const named = new Set(pkg.topics.map(t => t.id));
  for (const kept of before.filter(t => !named.has(t.topic_ref) && Number(t.position) !== order.indexOf(t.topic_ref))) {
    await ctx.pool.query('UPDATE lm_study_topics SET position = $3 WHERE topic_id = $1 AND student_id = $2', [kept.topic_id, actor.studentId, order.indexOf(kept.topic_ref)]);
  }
  const downloads = await syncDownloads(ctx.pool, actor, row, pkg.downloads);
  const reminders = await syncSchedule(ctx.pool, actor, row, pkg);
  const revision = created ? 1 : Number(row.revision || 1) + 1;
  await ctx.pool.query(
    `UPDATE lm_study_packages SET source_app = $3, title = $4, subtitle = $5, due_at = $6, audience = $7, revision = $8, updated_at = NOW()
      WHERE package_id = $1 AND student_id = $2`,
    [row.package_id, actor.studentId, pkg.source.app, pkg.class.title, pkg.class.subtitle, pkg.class.dueAt, pkg.class.audience, revision]);
  return {
    classId: row.class_id, classUrl: `/api/education/class?classId=${row.class_id}`, created, revision,
    topics: order.length,
    topicsKept: before.filter(t => !named.has(t.topic_ref)).length,
    flashcards: pkg.topics.reduce((n, t) => n + t.flashcards.length, 0),
    quizQuestions: pkg.topics.reduce((n, t) => n + t.quiz.length, 0),
    drills: pkg.topics.reduce((n, t) => n + t.drills.length, 0),
    downloads, reminders, grounded,
  };
}
