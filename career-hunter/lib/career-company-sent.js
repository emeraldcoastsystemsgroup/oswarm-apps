/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                  | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1   | maintainer@emeraldcoastsystemsgroup.com | 1.67.0: Compute owner-scoped per-company confirmed-sent counts and deterministic tracked-application age fields (asOfDate, daysSinceSent, daysSinceApplied, ageDays, olderThan30Days) from recorded application timestamps.
 * 2   | maintainer@emeraldcoastsystemsgroup.com | Attach posted_age_days and posted_age_label from career-job-age.js on every decorated job, plus prepared_at, cover_date, and cover_stale_day from the documents check's made-time source (career-documents-turn.js).
 * 3   | maintainer@emeraldcoastsystemsgroup.com | 1.81.3: expose resume_generated_at alongside prepared_at, reflect today's automatic submission date as cover_date on unsubmitted jobs with cover letters, and keep cover_stale_day false so earlier-day résumés stay Ready without regeneration prompts.
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const jobAge = require('./career-job-age');
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const MAX_LETTER_BYTES = 512 * 1024;

const SENT_STATUSES = new Set(['applied', 'interview', 'offer', 'rejected']);
const LEGAL_SUFFIX_RE = /(?:,|\s)+(?:\b(?:inc|incorporated|llc|l\.l\.c|ltd|limited|corp|corporation|co|company|plc|gmbh|lp|l\.p|llp|l\.l\.p)\.?)+\s*$/i;

/** Normalize a company display name to one stable comparison key for owner-scoped sent counts. */
function canonicalCompanyKey(name) {
  if (typeof name !== 'string') return '';
  let base = name.normalize('NFKC').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/&/g, ' and ').trim();
  if (!base) return '';
  for (let pass = 0; pass < 3; pass += 1) {
    const stripped = base.replace(LEGAL_SUFFIX_RE, '').trim().replace(/[,.;:-]+$/, '').trim();
    if (!stripped || stripped === base || !/[\p{L}\p{N}]/u.test(stripped)) break;
    base = stripped;
  }
  const key = base.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  return key || name.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
}

/** Parse SQLite UTC or explicit-offset ISO timestamps, rejecting malformed or future instants. */
function parseAppliedAtMs(raw, nowMs = Date.now()) {
  if (raw instanceof Date) {
    const ms = raw.getTime();
    return Number.isFinite(ms) && ms > 0 && ms <= nowMs ? ms : null;
  }
  if (typeof raw !== 'string') return null;
  const text = raw.trim();
  if (!text) return null;
  let normalized = null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) normalized = `${text}T00:00:00Z`;
  else if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(text)) normalized = `${text.replace(' ', 'T')}Z`;
  else if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/i.test(text)) normalized = text;
  if (!normalized) return null;
  const ms = Date.parse(normalized);
  return Number.isFinite(ms) && ms > 0 && ms <= nowMs ? ms : null;
}

/** True iff an application row is recorded as sent (including later-dismissed rows that retain a valid applied_at). */
function isRecordedAsSent(row, nowMs = Date.now()) {
  if (!row || typeof row !== 'object') return false;
  if (row.application_source === 'not-sent') return false;
  const rawAt = row.applied_at ?? row.appliedAt;
  const hasAt = rawAt !== null && rawAt !== undefined && String(rawAt).trim() !== '';
  if (hasAt) return parseAppliedAtMs(rawAt, nowMs) !== null;
  return SENT_STATUSES.has(String(row.status || ''));
}

/** Read owner-scoped recorded-sent rows from an attached user_signals + corpus SQLite connection. */
function querySignalSentRows(db) {
  if (!db || typeof db.prepare !== 'function') return [];
  const withSource = `SELECT s.posting_id, c.name AS company, s.status, s.applied_at, s.application_source
      FROM user_signals s
      JOIN corpus.postings_corpus p ON p.id = s.posting_id
      JOIN corpus.companies c ON c.id = p.company_id
     WHERE (s.applied_at IS NOT NULL AND s.applied_at <> '')
        OR s.status IN ('applied', 'interview', 'offer', 'rejected')`;
  try { return db.prepare(withSource).all(); } catch { /* fallback when legacy test fixture omits application_source */ }
  try {
    return db.prepare(withSource.replace(', s.application_source', '')).all();
  } catch { return []; }
}

/** Count distinct confirmed-sent postings per normalized company for the current owner. */
function companySentCounts(db, nowMs = Date.now(), extraRows = []) {
  const seen = new Map();
  const addRow = (row, index) => {
    if (!isRecordedAsSent(row, nowMs)) return;
    const key = canonicalCompanyKey(row.company);
    if (!key) return;
    const id = row.posting_id ?? row.postingId ?? row.id ?? `row:${index}`;
    let set = seen.get(key);
    if (!set) { set = new Set(); seen.set(key, set); }
    set.add(String(id));
  };
  const rows = querySignalSentRows(db);
  for (let i = 0; i < rows.length; i += 1) addRow(rows[i], i);
  for (let i = 0; i < extraRows.length; i += 1) addRow(extraRows[i], rows.length + i);
  const counts = new Map();
  for (const [key, set] of seen.entries()) counts.set(key, set.size);
  return counts;
}

/** Look up the integer confirmed-sent count (>= 0) for a company display name. */
function countForCompany(countsMap, companyName) {
  if (!countsMap || typeof countsMap.get !== 'function') return 0;
  const key = canonicalCompanyKey(companyName);
  return key ? (countsMap.get(key) || 0) : 0;
}

/** Return the server UTC calendar date (YYYY-MM-DD) used for application age comparisons. */
function asOfDateString(nowMs = Date.now()) {
  return new Date(nowMs).toISOString().slice(0, 10);
}

/** Compute deterministic calendar-day age fields from a recorded sent/applied timestamp. */
function applicationAgeFields(appliedAt, nowMs = Date.now()) {
  const ms = parseAppliedAtMs(appliedAt, nowMs);
  if (ms === null) {
    return { daysSinceSent: null, daysSinceApplied: null, ageDays: null, olderThan30Days: false };
  }
  const todayUtc = Date.parse(`${asOfDateString(nowMs)}T00:00:00Z`);
  const sentUtc = Date.parse(`${new Date(ms).toISOString().slice(0, 10)}T00:00:00Z`);
  const days = Math.max(0, Math.round((todayUtc - sentUtc) / 86_400_000));
  return { daysSinceSent: days, daysSinceApplied: days, ageDays: days, olderThan30Days: days > 30 };
}

/** Parse an ISO or SQLite UTC timestamp into epoch ms, or NaN when absent/invalid. */
function parseUtcMs(raw) {
  if (raw instanceof Date) return raw.getTime();
  if (typeof raw !== 'string') return NaN;
  const text = raw.trim();
  if (!text) return NaN;
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(text)) return Date.parse(`${text.replace(' ', 'T')}Z`);
  return Date.parse(text);
}

/** Read a packet folder's fallback file mtime when generated_at and receipt completedAt are absent. */
function packetFileMtimeMs(folder) {
  if (!folder) return NaN;
  for (const name of ['application.json', 'Resume_ATS.pdf', 'CoverLetter.pdf']) {
    try {
      const stat = fs.lstatSync(path.join(folder, name));
      if (stat.isFile() && !stat.isSymbolicLink() && Number.isFinite(stat.mtimeMs)) return stat.mtimeMs;
    } catch { /* try next artifact */ }
  }
  return NaN;
}

/** Calendar day (YYYY-MM-DD) in the cover letter's zone, matching career-documents-turn.js. */
function letterDayInZone(ms) {
  const zone = process.env.CAREER_TIME_ZONE || 'America/Chicago';
  const fmt = (tz) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
  try { return fmt(zone); } catch { return fmt('America/Chicago'); }
}

/** Read the dated cover-letter day (YYYY-MM-DD) from CoverLetter.html, matching career-documents-turn.js. */
function readCoverLetterDay(folder) {
  if (!folder) return null;
  let bytes = null;
  try {
    const file = path.join(folder, 'CoverLetter.html');
    const stat = fs.lstatSync(file);
    if (stat.isFile() && !stat.isSymbolicLink() && stat.size <= MAX_LETTER_BYTES) bytes = fs.readFileSync(file);
  } catch { return null; }
  if (!bytes) return null;
  const text = bytes.toString('utf8').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ');
  const found = new RegExp(`\\b(${MONTHS.join('|')})\\s+(\\d{1,2}),\\s+(\\d{4})\\b`, 'i').exec(text);
  if (!found) return null;
  const month = MONTHS.indexOf(found[1].toLowerCase()) + 1, day = Number(found[2]);
  return day >= 1 && day <= 31 ? `${found[3]}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}` : null;
}

/** Resolve a job's packet folder safely inside userDir, matching career-documents-turn.js folderOf(). */
function packetFolderOf(job, userDir) {
  if (!userDir || !job?.resume_path) return null;
  const file = path.resolve(userDir, job.resume_path);
  return file.startsWith(path.resolve(userDir) + path.sep) ? path.dirname(file) : null;
}

/** Attach resume_generated_at, prepared_at, cover_date, and cover_stale_day without demoting earlier-day résumés. */
function decoratePreparedDate(job, { userDir = null, folders = null, receipt = null, nowMs = Date.now() } = {}) {
  const boardReceipt = receipt || job?.board || null;
  const rowTimes = [
    parseUtcMs(job?.generated_at),
    boardReceipt?.phase === 'ready' ? parseUtcMs(boardReceipt.completedAt) : NaN,
  ].filter(Number.isFinite);
  const folder = packetFolderOf(job, userDir) || (folders && folders.get(Number(job?.id))) || null;
  const hasDocs = Boolean(job?.has_resume || job?.has_cover || rowTimes.length);
  if (!hasDocs) return { ...job, resume_generated_at: null, prepared_at: null, cover_date: null, cover_stale_day: false };
  const madeMs = rowTimes.length ? Math.max(...rowTimes) : packetFileMtimeMs(folder);
  const preparedAt = Number.isFinite(madeMs) ? new Date(madeMs).toISOString() : null;
  const today = letterDayInZone(nowMs);
  const dated = readCoverLetterDay(folder) || (Number.isFinite(madeMs) ? letterDayInZone(madeMs) : null);
  const coverDate = jobAge.isAppliedHistory(job) ? dated : (job?.has_cover || dated ? today : null);
  return { ...job, resume_generated_at: preparedAt, prepared_at: preparedAt, cover_date: coverDate, cover_stale_day: false };
}

/** Attach companySentCount, tracked-application age fields, and posting age fields onto a job record. */
function decorateJobSentAndAge(job, countsMap, nowMs = Date.now()) {
  const appliedAt = job?.applied_at ?? job?.appliedAt ?? null;
  return {
    ...job,
    companySentCount: countForCompany(countsMap, job?.company),
    ...applicationAgeFields(appliedAt, nowMs),
    posted_age_days: jobAge.postedAgeDays(job, nowMs),
    posted_age_label: jobAge.postedAgeLabel(job, nowMs),
  };
}

module.exports = {
  SENT_STATUSES,
  canonicalCompanyKey,
  parseAppliedAtMs,
  isRecordedAsSent,
  companySentCounts,
  countForCompany,
  asOfDateString,
  applicationAgeFields,
  decoratePreparedDate,
  decorateJobSentAndAge,
};
