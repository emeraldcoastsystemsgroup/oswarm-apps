/**
 * CHANGE LOG
 * ---------------------------------------------------------------------------
 * SEQ | AUTHOR | DESCRIPTION
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Serialize native lecture workspace writes with class retirement and preserve a retryable retirement marker.
 */
import type { Pool } from 'pg';
import { createChildLogger } from '@/shared/logger';
import { EducationAccessError } from './education-access';
import { isNativeSchoolStore } from './education-transactions';

const logger = createChildLogger({ module: 'education-class-retirement' });

/** Refuse an edit to a class whose authorized deletion is already in progress. */
export function requireClassNotRetiring(metadata: { retirementStarted?: boolean } | null): void {
  if (metadata?.retirementStarted === true) {
    throw new EducationAccessError('Class deletion is in progress. Open the archived class to retry deletion.', 409);
  }
}

/** Keep one native request in the class workspace at a time, including across SQL commits. */
export async function withClassWorkspace<T>(pool: Pool, classId: string, action: () => Promise<T>): Promise<T> {
  if (!isNativeSchoolStore(pool)) return action();
  const connection = await pool.connect();
  const key = 'little-monsters-class-workspace:' + classId.toLowerCase();
  let acquired = false;
  try {
    const result = await connection.query('SELECT pg_try_advisory_lock(hashtextextended($1, 0)) AS acquired', [key]);
    acquired = result.rows[0]?.acquired === true;
    if (!acquired) throw new EducationAccessError('This class is busy. Try again when the current change finishes.', 409);
    return await action();
  } finally {
    try {
      if (acquired) await connection.query('SELECT pg_advisory_unlock(hashtextextended($1, 0))', [key]);
    } catch (error) {
      logger.warn({ err: error, classId }, 'Could not release the class lock before closing its connection');
    } finally {
      connection.release();
    }
  }
}
