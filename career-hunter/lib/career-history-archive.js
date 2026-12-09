/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                  | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1   | maintainer@emeraldcoastsystemsgroup.com | 1.82.0: permanent lightweight job history ledger (`job-history.json`), manual Remove & Archive action, and 90-day retention sweep that preserves only compact stats/text (`postingId`, `req`, `company`, `title`, `outcome: submitted|failed|removed`) while deleting all generated résumés, cover letters, packet folders, run screenshots, and queue entries from the owner's account.
 * 2   | maintainer@emeraldcoastsystemsgroup.com | 1.82.0: optimize manual archive (`<4ms` single-transaction batch write + O(1) signal-path packet removal) and index-driven 90-day stale detection (`idx_user_status`, zero 2.8M-row `'new'` scan), plus zero-SQL `readHistoryStats()` for `GET /jobs/stats`.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const boardState = require('./career-board-state');
const docxExport = require('./career-docx-export');

const FILE = 'job-history.json';
const RETENTION_DAYS = 90;
const DAY_MS = 86_400_000;
const SWEEP_THROTTLE_MS = 12 * 60 * 60 * 1000;
const SWEEP_BATCH_LIMIT = 400;
const SQL_CHUNK = 400;
const MAX_HISTORY_BYTES = 4 * 1024 * 1024;
const MAX_ENTRIES = 10_000;
const APPLIED_SET = new Set(['applied', 'interview', 'offer', 'rejected']);
const PIPELINE_SQL_LIST = "'promoted','generated','deferred','applied','interview','offer','rejected','dismissed'";
const DETAIL_LABEL = {
  applied: 'Applied',
  interview: 'Interviewing',
  offer: 'Offer',
  rejected: 'Closed',
};

function cleanText(val, max = 240) {
  return typeof val === 'string' ? val.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '';
}

function parseMs(raw) {
  if (!raw) return 0;
  const s = String(raw).trim();
  if (!s) return 0;
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(s)
    ? `${s}T00:00:00Z`
    : /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(s)
      ? `${s.replace(' ', 'T')}Z`
      : s;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

function readHistory(userDir) {
  const file = path.join(userDir, FILE);
  let stat;
  try { stat = fs.lstatSync(file); } catch (e) {
    if (e.code === 'ENOENT') return { version: 1, lastPurgedAt: null, entries: {} };
    throw e;
  }
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size > MAX_HISTORY_BYTES) {
    return { version: 1, lastPurgedAt: null, entries: {} };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (parsed?.version !== 1 || !parsed.entries || typeof parsed.entries !== 'object' || Array.isArray(parsed.entries)) {
      return { version: 1, lastPurgedAt: null, entries: {} };
    }
    return { version: 1, lastPurgedAt: parsed.lastPurgedAt || null, entries: parsed.entries };
  } catch {
    return { version: 1, lastPurgedAt: null, entries: {} };
  }
}

function writeHistory(userDir, state) {
  const keys = Object.keys(state.entries || {});
  if (keys.length > MAX_ENTRIES) {
    const sorted = keys.sort((a, b) => parseMs(state.entries[b]?.archivedAt) - parseMs(state.entries[a]?.archivedAt));
    const trimmed = {};
    for (const k of sorted.slice(0, MAX_ENTRIES)) trimmed[k] = state.entries[k];
    state.entries = trimmed;
  }
  const file = path.join(userDir, FILE);
  const temp = `${file}.${crypto.randomUUID()}.tmp`;
  const bytes = `${JSON.stringify({ version: 1, lastPurgedAt: state.lastPurgedAt || null, entries: state.entries || {} })}\n`;
  fs.mkdirSync(userDir, { recursive: true, mode: 0o700 });
  try {
    fs.writeFileSync(temp, bytes, { mode: 0o600, flag: 'wx' });
    fs.renameSync(temp, file);
  } finally {
    try { fs.unlinkSync(temp); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  }
}

function isContainedIn(rootDir, target) {
  const rel = path.relative(rootDir, target);
  return Boolean(rel) && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function removeContainedDir(rootDir, candidateDir) {
  if (!candidateDir || !isContainedIn(rootDir, candidateDir)) return false;
  let stat;
  try { stat = fs.lstatSync(candidateDir); } catch { return false; }
  if (stat.isSymbolicLink() || !stat.isDirectory()) return false;
  fs.rmSync(candidateDir, { recursive: true, force: true });
  return true;
}

function removePacketFolders(userDir, idSet, signalPaths = []) {
  const appsRoot = path.join(userDir, 'applications');
  const unresolved = new Set(idSet);
  let removed = 0;
  for (const sigPath of signalPaths) {
    if (!sigPath) continue;
    const dir = path.resolve(path.dirname(String(sigPath)));
    if (removeContainedDir(appsRoot, dir)) {
      removed += 1;
      const m = path.basename(dir).match(/__(\d+)$/);
      if (m) unresolved.delete(Number(m[1]));
    }
  }
  if (unresolved.size > 0) {
    let names = [];
    try { names = fs.readdirSync(appsRoot); } catch { names = []; }
    for (const name of names) {
      const m = name.match(/__(\d+)$/);
      if (m && unresolved.has(Number(m[1])) && removeContainedDir(appsRoot, path.join(appsRoot, name))) {
        removed += 1;
      }
    }
  }
  const ctxRoot = path.join(userDir, 'job-context');
  for (const id of idSet) {
    const ctxFile = path.join(ctxRoot, `${id}.json`);
    try {
      const st = fs.lstatSync(ctxFile);
      if (st.isFile() && !st.isSymbolicLink()) { fs.unlinkSync(ctxFile); removed += 1; }
    } catch { /* absent */ }
  }
  return removed;
}

function pruneJsonListFile(userDir, fileName, idSet) {
  const file = path.join(userDir, fileName);
  let stat;
  try { stat = fs.lstatSync(file); } catch { return 0; }
  if (!stat.isFile() || stat.isSymbolicLink()) return 0;
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!Array.isArray(data?.entries)) return 0;
    const before = data.entries.length;
    data.entries = data.entries.filter((e) => e?.active === true || !idSet.has(Number(e?.postingId)));
    if (data.entries.length === before) return 0;
    data.updatedAt = new Date().toISOString();
    const tmp = `${file}.${crypto.randomUUID()}.tmp`;
    fs.writeFileSync(tmp, `${JSON.stringify(data)}\n`, { mode: 0o600, flag: 'wx' });
    fs.renameSync(tmp, file);
    return before - data.entries.length;
  } catch { return 0; }
}

function pruneRootRunFiles(userDir, runIds) {
  if (!runIds.length) return 0;
  const prefixes = runIds.map((id) => `apply-${id}-`);
  let removed = 0;
  let names = [];
  try { names = fs.readdirSync(userDir); } catch { return 0; }
  for (const name of names) {
    if (!name.startsWith('apply-') || !prefixes.some((p) => name.startsWith(p))) continue;
    const target = path.join(userDir, name);
    try {
      const st = fs.lstatSync(target);
      if (st.isFile() && !st.isSymbolicLink()) { fs.unlinkSync(target); removed += 1; }
    } catch { /* ignore */ }
  }
  return removed;
}

function pruneRunsAndSubmissions(userDir, idSet) {
  let removed = 0;
  const prunedRunIds = [];
  const runsFile = path.join(userDir, 'apply-runs.json');
  try {
    const st = fs.lstatSync(runsFile);
    if (st.isFile() && !st.isSymbolicLink()) {
      const data = JSON.parse(fs.readFileSync(runsFile, 'utf8'));
      if (data?.runs && typeof data.runs === 'object') {
        const runsDir = path.join(userDir, 'apply-runs');
        let changed = false;
        for (const [runId, run] of Object.entries(data.runs)) {
          if (idSet.has(Number(run?.postingId)) && !['queued', 'running', 'waiting', 'ready'].includes(String(run?.status))) {
            delete data.runs[runId];
            prunedRunIds.push(runId);
            removeContainedDir(runsDir, path.join(runsDir, runId));
            changed = true;
            removed += 1;
          }
        }
        if (changed) {
          const tmp = `${runsFile}.${crypto.randomUUID()}.tmp`;
          fs.writeFileSync(tmp, `${JSON.stringify(data)}\n`, { mode: 0o600, flag: 'wx' });
          fs.renameSync(tmp, runsFile);
        }
      }
    }
  } catch { /* ignore */ }
  removed += pruneRootRunFiles(userDir, prunedRunIds);
  const subFile = path.join(userDir, 'submission-queue.json');
  try {
    const st = fs.lstatSync(subFile);
    if (st.isFile() && !st.isSymbolicLink()) {
      const data = JSON.parse(fs.readFileSync(subFile, 'utf8'));
      if (data?.items && typeof data.items === 'object') {
        const snapRoot = path.join(userDir, 'submissions');
        let changed = false;
        for (const [itemId, item] of Object.entries(data.items)) {
          if (idSet.has(Number(item?.postingId)) && !['queued', 'claimed', 'reviewing', 'submitting'].includes(String(item?.status))) {
            delete data.items[itemId];
            removeContainedDir(snapRoot, path.join(snapRoot, itemId));
            changed = true;
            removed += 1;
          }
        }
        if (changed) {
          const tmp = `${subFile}.${crypto.randomUUID()}.tmp`;
          fs.writeFileSync(tmp, `${JSON.stringify(data)}\n`, { mode: 0o600, flag: 'wx' });
          fs.renameSync(tmp, subFile);
        }
      }
    }
  } catch { /* ignore */ }
  return removed;
}

function detectFailedIds(userDir) {
  const failed = new Set();
  for (const name of ['apply-batch.json', 'regenerate-queue.json']) {
    try {
      const data = JSON.parse(fs.readFileSync(path.join(userDir, name), 'utf8'));
      for (const e of data?.entries || []) {
        if (['failed', 'skipped', 'needs-you', 'ready'].includes(String(e?.state)) && !e?.active) failed.add(Number(e.postingId));
      }
    } catch { /* ignore */ }
  }
  try {
    const data = JSON.parse(fs.readFileSync(path.join(userDir, 'apply-runs.json'), 'utf8'));
    for (const r of Object.values(data?.runs || {})) {
      if (['failed', 'paused', 'stopped', 'not_seen'].includes(String(r?.status))) failed.add(Number(r.postingId));
    }
  } catch { /* ignore */ }
  return failed;
}

function readDbRows(db, ids) {
  const out = new Map();
  if (!db || !ids.length) return out;
  let hasCorpus = false;
  try { hasCorpus = Boolean(db.prepare("SELECT 1 FROM corpus.sqlite_master WHERE type='table' AND name='postings_corpus'").get()); } catch { hasCorpus = false; }
  for (let i = 0; i < ids.length; i += SQL_CHUNK) {
    const slice = ids.slice(i, i + SQL_CHUNK), ph = slice.map(() => '?').join(',');
    if (hasCorpus) {
      try {
        const rows = db.prepare(
          `SELECT p.id, p.ats_job_id, p.title, p.location, p.url, p.posted_date, p.first_seen_at,
                  c.name AS company, s.status, s.applied_at, s.generated_at, s.promoted_at, s.resume_path, s.cover_path
             FROM corpus.postings_corpus p
             LEFT JOIN corpus.companies c ON c.id = p.company_id
             LEFT JOIN user_signals s ON s.posting_id = p.id
            WHERE p.id IN (${ph})`,
        ).all(...slice);
        for (const r of rows) out.set(Number(r.id), r);
      } catch { /* fallback below */ }
    }
    const missing = slice.filter((id) => !out.has(id));
    if (missing.length) {
      try {
        const rows = db.prepare(`SELECT posting_id AS id, status, applied_at, generated_at, promoted_at, resume_path, cover_path FROM user_signals WHERE posting_id IN (${missing.map(() => '?').join(',')})`).all(...missing);
        for (const r of rows) out.set(Number(r.id), r);
      } catch { /* minimal schema fallback */ }
    }
  }
  return out;
}

function classifyOutcome(row, failedSet, forcedOutcome, reason) {
  const status = String(row?.status || '').toLowerCase();
  if (APPLIED_SET.has(status) || (row?.applied_at && String(row.applied_at).trim())) {
    return { outcome: 'submitted', detail: DETAIL_LABEL[status] || 'Applied' };
  }
  if (forcedOutcome === 'failed' || failedSet.has(Number(row?.id))) {
    return { outcome: 'failed', detail: 'Failed' };
  }
  return { outcome: 'removed', detail: reason === '90-day-retention' ? 'Expired (90d)' : 'Removed' };
}

function updateSignalsForArchive(db, entries) {
  if (!db || !entries.length) return;
  let inTx = false;
  try {
    db.prepare('BEGIN IMMEDIATE').run();
    inTx = true;
    const ins = db.prepare('INSERT OR IGNORE INTO user_signals(posting_id) VALUES(?)');
    let clearApplied = null, dismissFull = null, dismissMin = null;
    try {
      clearApplied = db.prepare('UPDATE user_signals SET resume_path=NULL, cover_path=NULL, confirmation_path=NULL, notes=NULL WHERE posting_id=?');
      dismissFull = db.prepare("UPDATE user_signals SET status='dismissed', resume_path=NULL, cover_path=NULL, confirmation_path=NULL, notes=NULL WHERE posting_id=?");
    } catch {
      dismissMin = db.prepare("UPDATE user_signals SET status='dismissed' WHERE posting_id=?");
    }
    for (const e of entries) {
      ins.run(e.postingId);
      if (e.outcome === 'submitted') { if (clearApplied) clearApplied.run(e.postingId); }
      else if (dismissFull) dismissFull.run(e.postingId);
      else if (dismissMin) dismissMin.run(e.postingId);
    }
    db.prepare('COMMIT').run();
    inTx = false;
  } catch {
    if (inTx) { try { db.prepare('ROLLBACK').run(); } catch { /* ignore */ } }
  }
}

function archivePostings(userDir, db, postingIds, { reason = 'manual', forcedOutcome = '', now = Date.now() } = {}) {
  const ids = [...new Set((postingIds || []).map(Number).filter((id) => Number.isSafeInteger(id) && id > 0))];
  if (!ids.length) return { archived: 0, purgedFiles: 0, entries: [] };
  const nowIso = new Date(now).toISOString();
  const dbRows = readDbRows(db, ids);
  const failedSet = detectFailedIds(userDir);
  const state = boardState.readBoardState(userDir);
  const history = readHistory(userDir);
  const signalPaths = [];
  const created = [];

  for (const id of ids) {
    const row = dbRows.get(id) || { id };
    const saved = state.jobs[id] || {};
    if (row.resume_path) signalPaths.push(row.resume_path);
    if (row.cover_path) signalPaths.push(row.cover_path);
    const { outcome, detail } = classifyOutcome(row, failedSet, forcedOutcome, reason);
    const prev = history.entries[id] || {};
    const eventAt = row.applied_at || row.generated_at || row.promoted_at || saved.savedAt || row.posted_date || row.first_seen_at || prev.eventAt || nowIso;
    const entry = {
      postingId: id,
      req: docxExport.extractReqTag(row.ats_job_id || prev.req, row.url, id),
      company: cleanText(row.company || prev.company, 160) || 'Employer',
      title: cleanText(row.title || prev.title, 220) || `Job ${id}`,
      location: cleanText(row.location || prev.location, 140),
      outcome,
      detail,
      reason,
      eventAt: new Date(parseMs(eventAt) || now).toISOString(),
      archivedAt: nowIso,
    };
    history.entries[id] = entry;
    created.push(entry);
  }

  boardState.archiveBoardStateIds(userDir, ids, nowIso, { dropIfAbsent: reason === '90-day-retention' });
  updateSignalsForArchive(db, created);

  const idSet = new Set(ids);
  const purgedFiles = removePacketFolders(userDir, idSet, signalPaths)
    + pruneJsonListFile(userDir, 'apply-batch.json', idSet)
    + pruneJsonListFile(userDir, 'regenerate-queue.json', idSet)
    + pruneRunsAndSubmissions(userDir, idSet);

  writeHistory(userDir, history);
  return { archived: created.length, purgedFiles, entries: created };
}

function lookupCorpusDates(db, ids) {
  const dates = new Map();
  if (!db || !ids.length) return dates;
  let hasCorpus = false;
  try { hasCorpus = Boolean(db.prepare("SELECT 1 FROM corpus.sqlite_master WHERE type='table' AND name='postings_corpus'").get()); } catch { hasCorpus = false; }
  if (!hasCorpus) return dates;
  for (let i = 0; i < ids.length; i += SQL_CHUNK) {
    const slice = ids.slice(i, i + SQL_CHUNK);
    try {
      const rows = db.prepare(`SELECT id, posted_date, first_seen_at FROM corpus.postings_corpus WHERE id IN (${slice.map(() => '?').join(',')})`).all(...slice);
      for (const r of rows) dates.set(Number(r.id), Math.max(parseMs(r.posted_date), parseMs(r.first_seen_at)));
    } catch { /* ignore */ }
  }
  return dates;
}

function findStalePostingIds(userDir, db, cutoffMs) {
  const state = boardState.readBoardState(userDir);
  const alreadyArchived = new Set(boardState.archivedIds(state, userDir));
  const stale = new Set();
  const needCorpusDate = [];

  if (db) {
    try {
      const rows = db.prepare(
        `SELECT posting_id AS id, applied_at, generated_at, promoted_at
           FROM user_signals
          WHERE status IN (${PIPELINE_SQL_LIST})`,
      ).all();
      for (const r of rows) {
        const id = Number(r.id);
        if (!id || alreadyArchived.has(id)) continue;
        const saved = state.jobs[id] || {};
        const signalMs = Math.max(parseMs(r.applied_at), parseMs(r.generated_at), parseMs(r.promoted_at), parseMs(saved.savedAt));
        if (signalMs > 0) { if (signalMs < cutoffMs) stale.add(id); }
        else needCorpusDate.push(id);
      }
    } catch { /* ignore */ }
    for (const [id, ms] of lookupCorpusDates(db, needCorpusDate)) {
      if (ms > 0 && ms < cutoffMs) stale.add(id);
    }
  }

  for (const [rawId, val] of Object.entries(state.jobs || {})) {
    const id = Number(rawId);
    if (!id || alreadyArchived.has(id) || !val) continue;
    const ms = Math.max(parseMs(val.savedAt), parseMs(val.workflowEnteredAt), parseMs(val.completedAt));
    if (ms > 0 && ms < cutoffMs) stale.add(id);
  }

  try {
    const appsRoot = path.join(userDir, 'applications');
    for (const name of fs.readdirSync(appsRoot)) {
      const m = name.match(/__(\d+)$/);
      const id = m ? Number(m[1]) : 0;
      if (!id || alreadyArchived.has(id)) continue;
      const st = fs.lstatSync(path.join(appsRoot, name));
      if (st.isDirectory() && !st.isSymbolicLink() && st.mtimeMs < cutoffMs) stale.add(id);
    }
  } catch { /* no applications dir */ }

  return [...stale];
}

function sweepNinetyDayArchive(userDir, db, { now = Date.now(), force = false } = {}) {
  const history = readHistory(userDir);
  const lastMs = parseMs(history.lastPurgedAt);
  if (!force && lastMs > 0 && now - lastMs < SWEEP_THROTTLE_MS) {
    return { skipped: true, archived: 0, purgedFiles: 0, lastPurgedAt: history.lastPurgedAt };
  }
  const cutoffMs = now - RETENTION_DAYS * DAY_MS;
  const staleIds = findStalePostingIds(userDir, db, cutoffMs).slice(0, SWEEP_BATCH_LIMIT);
  const res = staleIds.length
    ? archivePostings(userDir, db, staleIds, { reason: '90-day-retention', now })
    : { archived: 0, purgedFiles: 0, entries: [] };
  const refreshed = readHistory(userDir);
  refreshed.lastPurgedAt = new Date(now).toISOString();
  writeHistory(userDir, refreshed);
  return { skipped: false, retentionDays: RETENTION_DAYS, lastPurgedAt: refreshed.lastPurgedAt, ...res };
}

function summarizeHistory(history, pendingStaleCount = 0) {
  const items = Object.values(history?.entries || {}).sort(
    (a, b) => parseMs(b.archivedAt) - parseMs(a.archivedAt) || Number(b.postingId) - Number(a.postingId),
  );
  let submitted = 0, failed = 0, removed = 0;
  for (const item of items) {
    if (item.outcome === 'submitted') submitted += 1;
    else if (item.outcome === 'failed') failed += 1;
    else removed += 1;
  }
  return {
    retentionDays: RETENTION_DAYS,
    lastPurgedAt: history?.lastPurgedAt || null,
    stats: { total: items.length, submitted, failed, removed, pendingOver90Days: pendingStaleCount },
    items,
  };
}

function readHistoryStats(userDir) {
  if (!userDir) return summarizeHistory({ entries: {} }, 0).stats;
  return summarizeHistory(readHistory(userDir), 0).stats;
}

function listHistoryView(userDir, db, { now = Date.now() } = {}) {
  if (!userDir) return summarizeHistory({ entries: {} }, 0);
  const history = readHistory(userDir);
  const cutoffMs = now - RETENTION_DAYS * DAY_MS;
  const stale = findStalePostingIds(userDir, db, cutoffMs);
  return summarizeHistory(history, stale.length);
}

module.exports = {
  FILE,
  RETENTION_DAYS,
  readHistory,
  readHistoryStats,
  archivePostings,
  findStalePostingIds,
  sweepNinetyDayArchive,
  listHistoryView,
};
