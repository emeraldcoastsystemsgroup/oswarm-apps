'use strict';

/** Jobs older than this many calendar days are archived unless the person applied. */
const MAX_ACTIVE_AGE_DAYS = 60;
const DAY_MS = 86_400_000;
const APPLIED_STATUSES = new Set(['applied', 'interview', 'offer', 'rejected']);
const ARCHIVED_BY_AGE_CODE = 'posting_archived_by_age';
const ARCHIVED_BY_AGE_MESSAGE = 'This job is older than 60 days and has been archived.';

/** @description Normalize a timestamp or YYYY-MM-DD value to a validated UTC YYYY-MM-DD day string, or null. */
function parseCalendarDay(raw) {
  if (raw instanceof Date) {
    const ms = raw.getTime();
    return Number.isFinite(ms) ? raw.toISOString().slice(0, 10) : null;
  }
  if (typeof raw !== 'string') return null;
  const text = raw.trim();
  if (!text) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    const ms = Date.parse(`${text}T00:00:00Z`);
    return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === text ? text : null;
  }
  const iso = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(text)
    ? `${text.replace(' ', 'T')}Z`
    : text;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? new Date(ms).toISOString().slice(0, 10) : null;
}

/** @description Effective posted calendar day (YYYY-MM-DD): posted_date, else posted_at, else first_seen_at. */
function effectivePostedDay(job) {
  if (!job || typeof job !== 'object') return null;
  return parseCalendarDay(job.posted_date)
    || parseCalendarDay(job.posted_at)
    || parseCalendarDay(job.first_seen_at);
}

/** @description True when the person applied to this job; applied history is never archived by posting age. */
function isAppliedHistory(job) {
  if (!job || typeof job !== 'object') return false;
  if (APPLIED_STATUSES.has(String(job.status || '').toLowerCase())) return true;
  const raw = job.applied_at ?? job.appliedAt;
  return raw !== null && raw !== undefined && String(raw).trim() !== '';
}

/** @description Whole UTC calendar days elapsed since the job's effective posted date, or null when unknown. */
function postedAgeDays(job, now = Date.now()) {
  const day = effectivePostedDay(job);
  if (!day) return null;
  const nowMs = now instanceof Date ? now.getTime() : Number(now);
  const effectiveNow = Number.isFinite(nowMs) ? nowMs : Date.now();
  const todayDay = new Date(effectiveNow).toISOString().slice(0, 10);
  const diff = Math.round((Date.parse(`${todayDay}T00:00:00Z`) - Date.parse(`${day}T00:00:00Z`)) / DAY_MS);
  return Math.max(0, diff);
}

/** @description True iff the job is unapplied and strictly older than MAX_ACTIVE_AGE_DAYS (day 61+). */
function isArchivedByAge(job, now = Date.now(), maxAgeDays = MAX_ACTIVE_AGE_DAYS) {
  if (!job || typeof job !== 'object' || isAppliedHistory(job)) return false;
  const days = postedAgeDays(job, now);
  return days !== null && days > maxAgeDays;
}

/** @description Human-readable posting age label ("posted today", "posted 1 day ago", "posted 12 days ago", or ""). */
function postedAgeLabel(job, now = Date.now()) {
  const days = postedAgeDays(job, now);
  if (days === null) return '';
  if (days === 0) return 'posted today';
  if (days === 1) return 'posted 1 day ago';
  return `posted ${days} days ago`;
}

/** @description SQLite predicate requiring a posting's effective posted date to be within maxAgeDays (or unknown). */
function sqlWithinActiveAge(alias = 'p', maxAgeDays = MAX_ACTIVE_AGE_DAYS) {
  const prefix = alias ? `${alias}.` : '';
  const days = Math.max(1, Math.trunc(Number(maxAgeDays) || MAX_ACTIVE_AGE_DAYS));
  const eff = `COALESCE(NULLIF(${prefix}posted_date, ''), date(${prefix}first_seen_at))`;
  return `(${eff} IS NULL OR ${eff} >= date('now', '-${days} days'))`;
}

/**
 * @description SQLite subquery of the ids of `<schema>.postings_corpus` rows inside the active window, read from the
 *   posted-date and first-seen indexes alone (never a posting's row), for counts over many signals: testing
 *   sqlWithinActiveAge on each joined posting fetches its whole row, which over 3M signals and a 10.5 GB corpus is a
 *   random read of most of the file (119 s cold). Dated postings come from idx_corpus_posted's range; postings with no
 *   posted date (NULL or '') from idx_corpus_seen's range or a NULL first-seen time, as sqlWithinActiveAge counts
 *   them. The first-seen range compares the engine's date-time text with the cutoff day, which equals
 *   date(first_seen_at) >= cutoff for every engine-written value (all 3,217,394 on production).
 * @param {string} schema The attached corpus schema name.
 * @param {number} maxAgeDays The window in calendar days.
 * @returns {string} A SELECT of ids, for use inside IN (...).
 */
function sqlActivePostingIds(schema = 'corpus', maxAgeDays = MAX_ACTIVE_AGE_DAYS) {
  if (!/^[a-z_][a-z0-9_]*$/i.test(schema)) throw new Error('invalid corpus schema name');
  const days = Math.max(1, Math.trunc(Number(maxAgeDays) || MAX_ACTIVE_AGE_DAYS));
  const cut = `date('now', '-${days} days')`, table = `${schema}.postings_corpus`;
  return `SELECT id FROM ${table} INDEXED BY idx_corpus_posted WHERE posted_date >= ${cut}
    UNION ALL SELECT id FROM ${table} INDEXED BY idx_corpus_seen WHERE (first_seen_at >= ${cut} OR first_seen_at IS NULL)
      AND id IN (SELECT id FROM ${table} INDEXED BY idx_corpus_posted WHERE posted_date IS NULL OR posted_date = '')`;
}

/** @description PostgreSQL predicate requiring a posting's effective posted date to be within maxAgeDays (or unknown). */
function sqlWithinActiveAgePg(alias = 'p', maxAgeDays = MAX_ACTIVE_AGE_DAYS) {
  const prefix = alias ? `${alias}.` : '';
  const days = Math.max(1, Math.trunc(Number(maxAgeDays) || MAX_ACTIVE_AGE_DAYS));
  const eff = `COALESCE(${prefix}posted_date, (${prefix}first_seen_at AT TIME ZONE 'UTC')::date)`;
  return `(${eff} IS NULL OR ${eff} >= ((now() AT TIME ZONE 'UTC')::date - ${days}))`;
}

module.exports = {
  MAX_ACTIVE_AGE_DAYS,
  APPLIED_STATUSES,
  ARCHIVED_BY_AGE_CODE,
  ARCHIVED_BY_AGE_MESSAGE,
  parseCalendarDay,
  effectivePostedDay,
  isAppliedHistory,
  postedAgeDays,
  isArchivedByAge,
  postedAgeLabel,
  sqlWithinActiveAge,
  sqlActivePostingIds,
  sqlWithinActiveAgePg,
};
