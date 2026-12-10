/** CHANGE LOG
 * 7 | maintainer@emeraldcoastsystemsgroup.com | 1.82.5: export `writeBoardStateFile` so `lib/career-status-batch.js` can persist up to 2,000 coalesced personal-row status/save/pin updates in one atomic board-state file write.
 * 6 | maintainer@emeraldcoastsystemsgroup.com | 1.82.0: add single-write `archiveBoardStateIds()` that strips bulky draft fields on archived entries without hitting the 2,000-entry ceiling, and union `job-history.json` keys into `archivedIds(state, dir)`.
 * 5 | maintainer@emeraldcoastsystemsgroup.com | 1.82.0: add `archivedIds()` and exclude archived postings from `favoriteIds()`, `savedStageIds()`, `pinnedIds()`, and active board decorations so archived/purged jobs appear only in History.
 * 4 | maintainer@emeraldcoastsystemsgroup.com | 1.82.0: add `savedStageIds()` returning strictly unbuilt saved jobs (excluding generated/prepared, failed, applied, and dismissed jobs) while preserving `favoriteIds()` for New matches exclusion and Apply for me.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | 1.81.5: add persistent per-job `pinned` / `pinnedAt` decoration, `pinnedIds()`, and `sortPinnedFirst()` so pinned jobs lead every Career list across status transitions until unpinned.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Treat the relationship tombstone as authoritative over retained saved receipts in lists, counts and decorations.
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Keep original-owner saved stars and preparation receipts independent of application status in the owner's published generation.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const FILE = 'job-board-state.json';
const HISTORY_FILE = 'job-history.json';
function readBoardState(dir) {
  const file = path.join(dir, FILE);
  let stat;
  try { stat = fs.lstatSync(file); } catch (e) { if (e.code === 'ENOENT') return {version:1,jobs:{}}; throw e; }
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 2 * 1024 * 1024) throw new Error('Saved job state is unavailable');
  const data = JSON.parse(fs.readFileSync(file,'utf8'));
  if (data?.version !== 1 || !data.jobs || Array.isArray(data.jobs) || typeof data.jobs !== 'object'
      || Object.keys(data.jobs).length > 2000 || Object.entries(data.jobs).some(([id,v]) => !/^[1-9]\d{0,14}$/.test(id) || !v || typeof v !== 'object' || Array.isArray(v))) throw new Error('Saved job state is invalid');
  return data;
}
function writeBoardStateFile(dir, state) {
  const file = path.join(dir, FILE), temp = file + '.' + crypto.randomUUID() + '.tmp';
  const bytes = JSON.stringify(state) + '\n';
  if (Buffer.byteLength(bytes) > 2 * 1024 * 1024) { const error = new Error('Saved job storage is full.'); error.status = 409; throw error; }
  try { fs.writeFileSync(temp, bytes, { mode: 0o600, flag: 'wx' }); fs.renameSync(temp, file); }
  finally { try { fs.unlinkSync(temp); } catch (e) { if (e.code !== 'ENOENT') throw e; } }
}
function updateBoardState(dir, id, patch) {
  if (!Number.isSafeInteger(id) || id <= 0) throw new Error('Invalid posting');
  const state=readBoardState(dir);
  if (!state.jobs[id] && Object.keys(state.jobs).length>=2000) throw new Error('Saved job limit reached');
  const old=state.jobs[id] || {};
  state.jobs[id]={...old,...patch};
  writeBoardStateFile(dir, state);
  return state.jobs[id];
}
function archiveBoardStateIds(dir, ids, nowIso, { dropIfAbsent = false } = {}) {
  const state = readBoardState(dir);
  let count = Object.keys(state.jobs).length, changed = false;
  for (const raw of ids || []) {
    const id = Number(raw);
    if (!Number.isSafeInteger(id) || id <= 0) continue;
    if (state.jobs[id]) {
      if (dropIfAbsent && count > 1500) { delete state.jobs[id]; count -= 1; }
      else state.jobs[id] = { archived: true, archivedAt: nowIso };
      changed = true;
    } else if (!dropIfAbsent && count < 1900) {
      state.jobs[id] = { archived: true, archivedAt: nowIso };
      count += 1;
      changed = true;
    }
  }
  if (changed) writeBoardStateFile(dir, state);
  return state;
}
function archivedIds(state, dir) {
  const set = new Set(
    Object.entries(state?.jobs || {})
      .filter(([, v]) => v && v.archived === true)
      .map(([id]) => Number(id)),
  );
  if (dir) {
    try {
      const hFile = path.join(dir, HISTORY_FILE), st = fs.lstatSync(hFile);
      if (st.isFile() && !st.isSymbolicLink() && st.size <= 4 * 1024 * 1024) {
        const parsed = JSON.parse(fs.readFileSync(hFile, 'utf8'));
        for (const k of Object.keys(parsed?.entries || {})) {
          const n = Number(k);
          if (Number.isSafeInteger(n) && n > 0) set.add(n);
        }
      }
    } catch (_) { /* history file optional */ }
  }
  return [...set];
}
function favoriteIds(state,db) {
 const ids=Object.entries(state.jobs).filter(([,v])=>v&&v.favorite===true&&v.archived!==true).map(([id])=>Number(id));
 if(!db||!ids.length)return ids;
 return db.prepare(`SELECT posting_id FROM user_signals WHERE posting_id IN (${ids.map(()=>'?').join(',')}) AND COALESCE(status,'new')<>'dismissed'`).all(...ids).map(row=>row.posting_id);
}
function hasResumePathCol(db) {
 try { return (db.prepare('PRAGMA table_info(user_signals)').all() || []).some(col => col.name === 'resume_path'); }
 catch (_) { return false; }
}
function savedStageIds(state,db,excludedIds=null) {
 const excluded=excludedIds instanceof Set?excludedIds:new Set(excludedIds||[]);
 const ids=Object.entries(state?.jobs||{}).filter(([id,v])=>v&&v.favorite===true&&v.archived!==true&&!excluded.has(Number(id))).map(([id])=>Number(id));
 if(!db||!ids.length)return ids;
 const resClause=hasResumePathCol(db)?" AND COALESCE(resume_path,'')=''":'';
 return db.prepare(`SELECT posting_id FROM user_signals WHERE posting_id IN (${ids.map(()=>'?').join(',')}) AND COALESCE(status,'new') NOT IN ('generated','applied','interview','offer','rejected','dismissed')${resClause}`).all(...ids).map(row=>row.posting_id);
}
function pinnedIds(state) {
  return Object.entries(state?.jobs || {})
    .filter(([, v]) => v && v.pinned === true && v.archived !== true)
    .sort((a, b) => String(b[1].pinnedAt || '').localeCompare(String(a[1].pinnedAt || '')) || Number(b[0]) - Number(a[0]))
    .map(([id]) => Number(id));
}
function sortPinnedFirst(jobs) {
  if (!Array.isArray(jobs) || jobs.length < 2 || !jobs.some((j) => j && j.pinned === true)) return jobs;
  const pinned = [], rest = [];
  for (const job of jobs) (job && job.pinned === true ? pinned : rest).push(job);
  pinned.sort((a, b) => String(b.pinnedAt || '').localeCompare(String(a.pinnedAt || '')));
  return [...pinned, ...rest];
}
function decorateJob(state, job) {
  const saved = state.jobs[job.id] || {}, active = job.status !== 'dismissed' && saved.archived !== true;
  const pinned = saved.archived !== true && saved.pinned === true;
  const pinnedAt = pinned && typeof saved.pinnedAt === 'string' ? saved.pinnedAt : null;
  return { ...job, archived: saved.archived === true, favorite: active && saved.favorite === true, pinned, pinnedAt, board: active ? saved : { ...saved, favorite: false } };
}
module.exports={readBoardState,writeBoardStateFile,updateBoardState,archiveBoardStateIds,archivedIds,favoriteIds,savedStageIds,pinnedIds,sortPinnedFirst,decorateJob};
