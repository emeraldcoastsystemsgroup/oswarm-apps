/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                  | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1   | maintainer@emeraldcoastsystemsgroup.com | 1.82.5: batch personal-row status/save/pin mutations (`POST /jobs/status-batch`, up to 2,000 postings in one SQLite `BEGIN IMMEDIATE` transaction and one atomic `job-board-state.json` write) plus bounded `exclude` query ID parsing (`parseExcludeIds`) so queued client deletions are excluded from `GET /jobs` pagination before `LIMIT`.
 */
'use strict';

const MAX_BATCH = 2000;
const SQL_CHUNK = 400;
const ALLOWED_STATUS = new Set([
  'new', 'applied', 'dismissed', 'promoted', 'generated', 'interview', 'offer', 'deferred', 'rejected',
]);
const SUBMITTED_STATUS = new Set(['applied', 'interview', 'offer', 'rejected']);
const PREP_STATUS = new Set(['new', 'promoted', 'generated', 'deferred']);
const TRACKED_STATUS = new Set(['interview', 'offer', 'rejected']);
const ALLOWED_KEYS = new Set(['id', 'postingId', 'status', 'favorite', 'pinned', 'interview_at']);

function badRequest(message = 'bad request') {
  const err = new Error(message);
  err.status = 400;
  throw err;
}

function parseExcludeIds(raw, max = MAX_BATCH) {
  if (raw == null || raw === '') return [];
  const parts = Array.isArray(raw) ? raw.flatMap((v) => String(v || '').split(',')) : String(raw).split(',');
  const out = [];
  const seen = new Set();
  for (const part of parts) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const n = Number(trimmed);
    if (!Number.isSafeInteger(n) || n <= 0 || seen.has(n)) continue;
    seen.add(n);
    out.push(n);
    if (out.length >= max) break;
  }
  return out;
}

function parseInterviewInstant(value, status) {
  if (value === undefined) return undefined;
  if (status !== 'interview' || typeof value !== 'string'
      || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) {
    badRequest('Choose a valid interview date and time with its time zone.');
  }
  const [year, month, day] = value.slice(0, 10).split('-').map(Number);
  const at = Date.parse(value);
  if (!Number.isFinite(at) || Number(value.slice(11, 13)) > 23
      || new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10) !== value.slice(0, 10)) {
    badRequest('Choose a valid interview date and time with its time zone.');
  }
  return new Date(at).toISOString();
}

function mergeNormalizedItem(byId, item) {
  if (!item || typeof item !== 'object' || Array.isArray(item)) badRequest();
  for (const k of Object.keys(item)) if (!ALLOWED_KEYS.has(k)) badRequest();
  const id = Number(item.id ?? item.postingId);
  if (!Number.isSafeInteger(id) || id <= 0) badRequest();
  const status = item.status === undefined || item.status === '' ? '' : String(item.status);
  if (status && !ALLOWED_STATUS.has(status)) badRequest();
  if (item.favorite !== undefined && typeof item.favorite !== 'boolean') badRequest();
  if (item.pinned !== undefined && typeof item.pinned !== 'boolean') badRequest();
  const interviewAt = parseInterviewInstant(item.interview_at, status);
  if (!status && typeof item.favorite !== 'boolean' && typeof item.pinned !== 'boolean') badRequest();
  const prev = byId.get(id) || { id };
  if (status) {
    prev.status = status;
    if (status === 'dismissed' && item.favorite === undefined) prev.favorite = false;
  }
  if (typeof item.favorite === 'boolean') {
    prev.favorite = item.favorite;
    if (item.favorite === true && !status && prev.status === 'dismissed') prev.status = 'new';
  }
  if (typeof item.pinned === 'boolean') prev.pinned = item.pinned;
  if (interviewAt !== undefined) prev.interviewAt = interviewAt;
  byId.delete(id);
  byId.set(id, prev);
}

function normalizeBatchInput(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) badRequest();
  let rawItems = null;
  if (Array.isArray(body.updates)) {
    rawItems = body.updates;
  } else if (Array.isArray(body.postingIds)) {
    const shared = {};
    for (const k of ['status', 'favorite', 'pinned', 'interview_at']) {
      if (body[k] !== undefined) shared[k] = body[k];
    }
    rawItems = body.postingIds.map((postingId) => ({ id: postingId, ...shared }));
  }
  if (!rawItems || !rawItems.length || rawItems.length > MAX_BATCH) badRequest();
  const byId = new Map();
  for (const raw of rawItems) mergeNormalizedItem(byId, raw);
  if (!byId.size || byId.size > MAX_BATCH) badRequest();
  return [...byId.values()];
}

function hasCorpusTable(db) {
  try {
    return Boolean(db.prepare("SELECT 1 FROM corpus.sqlite_master WHERE type='table' AND name='postings_corpus'").get());
  } catch {
    return false;
  }
}

function readExistingPostings(db, ids, withCorpus) {
  const found = new Map();
  for (let i = 0; i < ids.length; i += SQL_CHUNK) {
    const slice = ids.slice(i, i + SQL_CHUNK);
    const ph = slice.map(() => '?').join(',');
    if (withCorpus) {
      const rows = db.prepare(
        `SELECT p.id, p.title, p.location, p.url, p.active, c.name AS company,
                s.status, s.resume_path, s.cover_path
           FROM corpus.postings_corpus p
           LEFT JOIN corpus.companies c ON c.id = p.company_id
           LEFT JOIN user_signals s ON s.posting_id = p.id
          WHERE p.id IN (${ph})`,
      ).all(...slice);
      for (const r of rows) found.set(Number(r.id), r);
    } else {
      const rows = db.prepare(
        `SELECT posting_id AS id, status, resume_path, cover_path FROM user_signals WHERE posting_id IN (${ph})`,
      ).all(...slice);
      for (const r of rows) found.set(Number(r.id), r);
    }
  }
  return found;
}

function applyBoardPatch(state, id, item, nowIso) {
  const current = state.jobs[id] || null;
  const status = item.status || '';
  if (status === 'dismissed' && typeof item.pinned !== 'boolean') {
    if (current && current.favorite === true) {
      state.jobs[id] = { ...current, favorite: false };
      return true;
    }
    return false;
  }
  const base = current || {};
  const patch = {};
  if (typeof item.favorite === 'boolean') patch.favorite = item.favorite;
  if (typeof item.pinned === 'boolean') {
    patch.pinned = item.pinned;
    patch.pinnedAt = item.pinned ? (typeof base.pinnedAt === 'string' && base.pinnedAt ? base.pinnedAt : nowIso) : null;
  }
  if (status === 'promoted') {
    patch.favorite = true;
    if (!base.workflow) { patch.phase = 'queued'; patch.error = null; patch.completedAt = null; }
    patch.workflowEnteredAt = base.workflowEnteredAt || nowIso;
  }
  if (patch.favorite === true) patch.savedAt = base.savedAt || nowIso;
  if (status === 'dismissed') patch.favorite = false;
  if (TRACKED_STATUS.has(status)) {
    patch.manualTracking = {
      status,
      recordedAt: nowIso,
      ...(status === 'interview' ? { interviewAt: item.interviewAt ?? base.manualTracking?.interviewAt ?? null } : {}),
    };
  }
  if (!Object.keys(patch).length) return false;
  if (!current && Object.keys(state.jobs).length >= 2000) {
    const archKey = Object.keys(state.jobs).find((k) => state.jobs[k]?.archived === true);
    if (archKey) delete state.jobs[archKey];
    else return false;
  }
  state.jobs[id] = { ...base, ...patch };
  return true;
}

function commitBatchSqlAndState(db, userDir, accepted, boardState, nowIso) {
  const state = boardState.readBoardState(userDir);
  let stateChanged = false;
  db.prepare('BEGIN IMMEDIATE').run();
  try {
    const ins = db.prepare('INSERT OR IGNORE INTO user_signals(posting_id) VALUES(?)');
    const dismissStmt = db.prepare("UPDATE user_signals SET status='dismissed' WHERE posting_id=?");
    for (const entry of accepted) {
      const { id, status, interviewAt } = entry;
      ins.run(id);
      if (status === 'dismissed') {
        dismissStmt.run(id);
      } else if (status) {
        const appliedAt = status === 'applied' ? "COALESCE(applied_at, datetime('now'))" : 'applied_at';
        const promotedAt = status === 'promoted' ? "COALESCE(promoted_at, datetime('now'))" : 'promoted_at';
        const prov = status === 'applied'
          ? ", application_source=CASE WHEN application_source IN ('verified-submission','worker-reported','manual-mark') THEN application_source ELSE 'manual-mark' END"
          : '';
        const intSql = interviewAt !== undefined ? ', interview_at=@interviewAt' : '';
        db.prepare(
          `UPDATE user_signals SET status=@status, applied_at=${appliedAt}, promoted_at=${promotedAt}${prov}${intSql} WHERE posting_id=@id`,
        ).run({ status, id, ...(interviewAt !== undefined ? { interviewAt } : {}) });
      }
      if (applyBoardPatch(state, id, entry, nowIso)) stateChanged = true;
    }
    if (stateChanged) boardState.writeBoardStateFile(userDir, state);
    db.prepare('COMMIT').run();
  } catch (err) {
    try { db.prepare('ROLLBACK').run(); } catch { /* ignore */ }
    throw err;
  }
  return state;
}

async function applyStatusBatch(opts) {
  const {
    ctx, db, userSub, userDir, updates, tenant, recordManualApplyRun,
    boardState, coverLetter, submitArchive, workflowRoutes, runCareerCliAsync, resolveContainedRegularFile,
  } = opts;
  const withCorpus = hasCorpusTable(db);
  const existingMap = readExistingPostings(db, updates.map((u) => u.id), withCorpus);
  const accepted = [];
  const skipped = [];
  for (const item of updates) {
    const existing = existingMap.get(item.id);
    if (withCorpus && !existing) { skipped.push({ id: item.id, reason: 'posting_not_found' }); continue; }
    let status = item.status || '';
    if (!status && item.favorite === true && existing?.status === 'dismissed') status = 'new';
    if (status && SUBMITTED_STATUS.has(existing?.status || '') && PREP_STATUS.has(status)) {
      skipped.push({ id: item.id, reason: 'already_submitted' });
      continue;
    }
    accepted.push({ ...item, status, existing });
  }
  if (!accepted.length) return { ok: true, updated: 0, results: [], skipped };
  for (const item of accepted) {
    if (item.status === 'applied') {
      db.prepare('INSERT OR IGNORE INTO user_signals(posting_id) VALUES(?)').run(item.id);
      await recordManualApplyRun(ctx.pool, {
        ownerSub: userSub, postingId: item.id, ticketId: `career-board-manual:${item.id}`, sourceRoute: 'career-board-status',
      });
      coverLetter.refreshCoverBeforeApplied({ db, userDir, postingId: item.id, boardState, resolveContainedRegularFile });
    }
  }
  const nowIso = new Date().toISOString();
  const state = commitBatchSqlAndState(db, userDir, accepted, boardState, nowIso);
  const toPrepare = [];
  for (const item of accepted) {
    if (item.status === 'applied' && item.existing) {
      await submitArchive.recordManualSubmission({
        ctx, tenant, userSub, userDir, postingId: item.id, posting: item.existing, signal: item.existing, boardState, resolveContainedRegularFile,
      });
    }
    if (item.favorite === true || item.status === 'promoted') toPrepare.push(item.id);
  }
  const preparation = toPrepare.length ? await workflowRoutes.prepareSaved(ctx, userSub, toPrepare, runCareerCliAsync) : null;
  const results = accepted.map((item) => {
    const saved = state.jobs[item.id] || {};
    return {
      id: item.id,
      status: item.status || item.existing?.status || '',
      favorite: item.status === 'dismissed' ? false : saved.favorite === true,
      pinned: saved.pinned === true,
    };
  });
  return { ok: true, updated: results.length, results, skipped, ...(preparation ? { preparation } : {}) };
}

module.exports = {
  MAX_BATCH,
  parseExcludeIds,
  normalizeBatchInput,
  applyStatusBatch,
};
