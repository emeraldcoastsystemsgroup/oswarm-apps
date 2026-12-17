/**
 * The light half of the study-package records: the lookup by source reference, lasting-storage paths and the
 * cleanup class deletion runs. Class deletion and quiz grading import this module, so it imports no route module.
 *
 * -----------------------------------------------------------------------------
 *
 * @module education-study-package-records
 */

import { createHash } from 'crypto';
import fs from 'fs';
import path from 'path';
import type { Pool, PoolClient } from 'pg';
import type { AuthedStudent } from './education-access';

export interface PackageRow {
  package_id: string;
  class_id: string;
  source_app: string;
  source_ref: string;
  title: string;
  audience: string;
  subtitle?: string;
  due_at?: string | Date | null;
  schedule_event_ids: unknown;
  revision: number;
}

/** Topic order after a merge: the class's topics where they were (a resent one in its old place), then new ones in package order. */
export function mergedTopicOrder(existing: string[], sent: string[]): string[] {
  const known = new Set(existing);
  return [...existing, ...sent.filter(id => !known.has(id))];
}

/** A JSON list column as an array, whatever form the driver returned. */
export function jsonArray(value: unknown): any[] {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string') { try { const v = JSON.parse(value); return Array.isArray(v) ? v : []; } catch { return []; } }
  return [];
}

/** The caller's own package for a source reference, when it still has its class. */
export async function findPackageByRef(pool: Pool | PoolClient, actor: AuthedStudent, ref: string): Promise<PackageRow | null> {
  const result = await pool.query(
    `SELECT p.package_id, p.class_id, p.source_app, p.source_ref, p.title, p.subtitle, p.due_at, p.audience, p.schedule_event_ids, p.revision
       FROM lm_study_packages p
      WHERE p.student_id = $1 AND p.tenant_id = $2 AND p.source_ref = $3 LIMIT 1`,
    [actor.studentId, actor.tenantId, ref],
  );
  return result.rows[0] || null;
}

/** The package's lasting directory, or null on a host without lasting storage. */
export function lastingRoot(env: NodeJS.ProcessEnv = process.env): string | null {
  return env.OSHAL_PACKAGE_DATA_DIR ? path.resolve(env.OSHAL_PACKAGE_DATA_DIR) : null;
}

/** Owner-isolated relative folder for one download. */
export function downloadRelativeDir(studentId: string, downloadId: string): string {
  const owner = createHash('sha256').update(studentId).digest('hex').slice(0, 16);
  return path.posix.join('study-packages', owner, downloadId);
}

/** Resolve a stored relative path strictly beneath the lasting directory. */
export function containedPath(root: string, relpath: string): string | null {
  const norm = path.posix.normalize(String(relpath || ''));
  if (!norm || norm.startsWith('/') || norm.startsWith('..')) return null;
  const full = path.resolve(root, norm);
  return full.startsWith(root + path.sep) ? full : null;
}

/** Remove one download's folder from lasting storage; an absent file is already removed. */
export function removeDownloadFile(root: string | null, relpath: string): void {
  if (!root) return;
  const file = containedPath(root, relpath);
  if (!file) return;
  fs.rmSync(path.dirname(file), { recursive: true, force: true });
}


/**
 * @description Remove every study-package record of a class and its download files; called by class deletion
 * inside its own transaction before the class row goes.
 * @param client The class-deletion transaction.
 * @param classId The class being deleted.
 */
export async function removeClassStudyPackage(client: PoolClient, classId: string): Promise<void> {
  const packages = await client.query('SELECT package_id, schedule_event_ids FROM lm_study_packages WHERE class_id = $1', [classId]);
  if (!packages.rows.length) return;
  const files = await client.query('SELECT relpath FROM lm_study_downloads WHERE class_id = $1', [classId]);
  for (const p of packages.rows) {
    for (const eventId of jsonArray(p.schedule_event_ids)) await client.query('DELETE FROM lm_calendar_events WHERE event_id = $1', [String(eventId)]);
  }
  for (const table of ['lm_study_events', 'lm_study_downloads', 'lm_study_drills', 'lm_study_topics', 'lm_study_packages']) {
    // Table names come from this fixed list only.
    await client.query(`DELETE FROM ${table} WHERE class_id = $1`, [classId]);
  }
  const root = lastingRoot();
  for (const f of files.rows) removeDownloadFile(root, String(f.relpath));
}
