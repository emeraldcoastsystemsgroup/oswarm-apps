/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                  | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1   | maintainer@emeraldcoastsystemsgroup.com | 1.81.3: deterministic cover-letter submission-date stamper and artifact refresher ensuring unsubmitted cover letters always carry today's date in the person's timezone across apply review, approval, batch apply, previews, and downloads without touching tailored résumés or invoking any LLM.
 */
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const formats = require('./career-cover-letter-formats');

const SENT_STATUSES = new Set(['applied', 'interview', 'offer', 'rejected']);
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DATE_RE = /\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2}),\s+(\d{4})\b/i;
const DATE_GLOBAL_RE = /\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2}),\s+(\d{4})\b/gi;
const MAX_READ = 4 * 1024 * 1024;

const letterZone = () => process.env.CAREER_TIME_ZONE || 'America/Chicago';

function dayIn(ms, zone = letterZone()) {
  const fmt = (tz) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
  try { return fmt(zone); } catch { return fmt('America/Chicago'); }
}

function parseIsoMs(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return NaN;
  const s = raw.trim();
  return Date.parse(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(s) ? `${s.replace(' ', 'T')}Z` : s);
}

function madeAtMs(row, receipt) {
  const times = [parseIsoMs(row?.generated_at), receipt?.phase === 'ready' ? parseIsoMs(receipt.completedAt) : NaN].filter(Number.isFinite);
  return times.length ? Math.max(...times) : NaN;
}

function readPlain(file, limit = MAX_READ) {
  try {
    const stat = fs.lstatSync(file);
    return stat.isFile() && !stat.isSymbolicLink() && stat.size <= limit ? fs.readFileSync(file) : null;
  } catch { return null; }
}

/** Format an epoch instant as "Month D, YYYY" (no leading zero) in Career's configured timezone. */
function todayWords(nowMs = Date.now(), zone = letterZone()) {
  const fmt = (tz) => new Intl.DateTimeFormat('en-US', { timeZone: tz, month: 'long', day: 'numeric', year: 'numeric' }).format(new Date(nowMs));
  try { return fmt(zone); } catch { return fmt('America/Chicago'); }
}

function ymdToWords(ymd) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || ''));
  if (!m) return '';
  const monthIdx = Number(m[2]) - 1, day = Number(m[3]);
  return monthIdx >= 0 && monthIdx < 12 && day >= 1 && day <= 31 ? `${MONTHS[monthIdx]} ${day}, ${m[1]}` : '';
}

function parseDateTextToYmd(raw) {
  const found = DATE_RE.exec(String(raw || ''));
  if (!found) return null;
  const idx = MONTHS.findIndex((m) => m.toLowerCase() === found[1].toLowerCase());
  const day = Number(found[2]);
  return idx >= 0 && day >= 1 && day <= 31 ? `${found[3]}-${String(idx + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}` : null;
}

/** Read the currently stamped cover-letter day (YYYY-MM-DD) from CoverLetter.html or text-bearing siblings. */
function storedLetterDay(folder) {
  if (!folder) return null;
  for (const [name, enc] of [['CoverLetter.html', 'utf8'], ['CoverLetter.rtf', 'latin1'], ['CoverLetter.pdf', 'latin1']]) {
    const bytes = readPlain(path.join(folder, name), 512 * 1024);
    const parsed = bytes ? parseDateTextToYmd(bytes.toString(enc)) : null;
    if (parsed) return parsed;
  }
  return null;
}

function effectiveLetterDay({ folder = null, row = null, receipt = null } = {}) {
  const stored = storedLetterDay(folder);
  if (stored) return stored;
  const made = madeAtMs(row || {}, receipt || null);
  return Number.isFinite(made) ? dayIn(made, letterZone()) : null;
}

/** True when an unsubmitted job's cover letter carries a date other than today's submission date. */
function needsDateRefresh({ folder = null, row = null, receipt = null, nowMs = Date.now() } = {}) {
  if (row && SENT_STATUSES.has(String(row.status || ''))) return false;
  const today = dayIn(nowMs, letterZone());
  const current = effectiveLetterDay({ folder, row, receipt });
  return Boolean(current && current !== today);
}

/** Replace any explicit earlier date line inside cover JSON fields without altering prose body content. */
function stampCoverObject(cover, dateWords) {
  if (!cover || typeof cover !== 'object' || Array.isArray(cover)) return { cover: cover || null, changed: false };
  let changed = false;
  const next = { ...cover };
  if (typeof next.date === 'string' && next.date.trim() && next.date.trim() !== dateWords) {
    next.date = dateWords;
    changed = true;
  }
  if (typeof next.greeting === 'string' && DATE_RE.test(next.greeting)) {
    const updated = next.greeting.replace(DATE_GLOBAL_RE, dateWords);
    if (updated !== next.greeting) { next.greeting = updated; changed = true; }
  }
  if (Array.isArray(next.paragraphs)) {
    const paras = next.paragraphs.map((p, idx) => {
      if (typeof p !== 'string' || idx > 0 || !/^\s*(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},\s+\d{4}\s*$/i.test(p)) return p;
      const updated = dateWords;
      if (updated !== p) changed = true;
      return updated;
    });
    if (changed) next.paragraphs = paras;
  }
  return { cover: next, changed };
}

function fallbackInputFromHtml(existingHtml) {
  const strip = (s) => String(s || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
  const name = strip((/<div\s+class=["']name["'][^>]*>([\s\S]*?)<\/div>/i.exec(existingHtml) || [])[1]) || 'Candidate';
  const company = strip((/<div\s+class=["']to["'][^>]*>\s*<b>([\s\S]*?)<\/b>/i.exec(existingHtml) || [])[1]);
  const title = strip((/Re:\s*([\s\S]*?)<\/div>/i.exec(existingHtml) || [])[1]);
  const pTags = [...String(existingHtml || '').matchAll(/<p(?:\s[^>]*)?>([\s\S]*?)<\/p>/gi)].map((m) => strip(m[1])).filter((p) => p && !DATE_RE.test(p));
  const greeting = pTags[0] && /^dear\b/i.test(pTags[0]) ? pTags[0] : 'Dear Hiring Manager,';
  const paragraphs = pTags[0] && /^dear\b/i.test(pTags[0]) ? pTags.slice(1) : pTags;
  return { contact: { name }, cover: { greeting, paragraphs, closing: 'Sincerely,' }, company, title };
}

function writePlainAtomic(target, bytes) {
  try {
    const existing = fs.lstatSync(target, { throwIfNoEntry: false });
    if (existing && existing.isSymbolicLink()) return false;
    const tmp = `${target}.${crypto.randomUUID()}.tmp`;
    try {
      fs.writeFileSync(tmp, bytes, { mode: 0o600, flag: 'wx' });
      fs.renameSync(tmp, target);
      return true;
    } finally {
      try { fs.unlinkSync(tmp); } catch { /* already renamed or read-only */ }
    }
  } catch { return false; }
}

function persistCoverBundle(folder, rendered, recordPath, updatedRecord) {
  if (!folder) return false;
  let dirStat;
  try { dirStat = fs.lstatSync(folder); } catch { return false; }
  if (!dirStat.isDirectory() || dirStat.isSymbolicLink()) return false;
  const okHtml = writePlainAtomic(path.join(folder, 'CoverLetter.html'), Buffer.from(rendered.html, 'utf8'));
  const okPdf = writePlainAtomic(path.join(folder, 'CoverLetter.pdf'), rendered.pdf);
  const okDocx = writePlainAtomic(path.join(folder, 'CoverLetter.docx'), rendered.docx);
  const okRtf = writePlainAtomic(path.join(folder, 'CoverLetter.rtf'), rendered.rtf);
  if (updatedRecord && recordPath) {
    const prevStat = fs.lstatSync(recordPath, { throwIfNoEntry: false });
    if (writePlainAtomic(recordPath, Buffer.from(JSON.stringify(updatedRecord, null, 2), 'utf8')) && prevStat) {
      try { fs.utimesSync(recordPath, prevStat.atime, prevStat.mtime); } catch { /* best-effort mtime preservation */ }
    }
  }
  return okHtml && okPdf && okDocx && okRtf;
}

function buildInputFromRecord({ row, record, careerDb, todayStr, family, existingHtml, allowStamp = true }) {
  if (record && typeof record === 'object' && (record.generated?.cover || record.profile_snapshot)) {
    const snapProfile = record.profile_snapshot?.profile && typeof record.profile_snapshot.profile === 'object'
      ? record.profile_snapshot.profile : (careerDb?.profile || {});
    const rawCover = record.generated?.cover || {};
    const stamped = allowStamp ? stampCoverObject(rawCover, todayStr) : { cover: rawCover, changed: false };
    return {
      contact: snapProfile,
      cover: stamped.cover || {},
      coverChanged: stamped.changed,
      company: String(record.company || row?.company || ''),
      title: String(record.title || row?.title || ''),
      todayWords: todayStr,
      family: family || record.template_family || 'Professional',
    };
  }
  const fb = fallbackInputFromHtml(existingHtml || '');
  return {
    contact: careerDb?.profile && Object.keys(careerDb.profile).length ? careerDb.profile : fb.contact,
    cover: fb.cover,
    coverChanged: false,
    company: String(row?.company || fb.company || ''),
    title: String(row?.title || fb.title || ''),
    todayWords: todayStr,
    family: family || 'Professional',
  };
}

function readUnchangedCoverBundle({ folder, input, existingHtml, effectiveYmd, effectiveWords }) {
  const renderSame = { ...input, todayWords: effectiveWords };
  return {
    refreshed: false,
    persisted: false,
    dateYmd: effectiveYmd,
    dateWords: effectiveWords,
    cover: input.cover,
    html: existingHtml || formats.renderCoverHtml(renderSame),
    pdf: readPlain(path.join(folder, 'CoverLetter.pdf')) || formats.renderCoverPdf(renderSame),
    docx: readPlain(path.join(folder, 'CoverLetter.docx')) || formats.renderCoverDocx(renderSame),
    rtf: readPlain(path.join(folder, 'CoverLetter.rtf')) || formats.renderCoverRtf(renderSame),
  };
}

/**
 * Ensure an unsubmitted job's cover letter carries today's submission date (while preserving
 * historical dates on already-submitted jobs) across HTML, PDF, DOCX, and RTF with zero LLM calls.
 */
function ensureCurrentCoverLetter(opts = {}) {
  const { folder = null, row = null, receipt = null, record = undefined, careerDb = null, family = '', nowMs = Date.now(), persist = true } = opts;
  const zone = letterZone(), dateYmd = dayIn(nowMs, zone), dateWords = todayWords(nowMs, zone);
  const recordPath = folder ? path.join(folder, 'application.json') : null;
  let pkgRecord = record;
  if (pkgRecord === undefined && recordPath) {
    const raw = readPlain(recordPath);
    if (raw) { try { pkgRecord = JSON.parse(raw.toString('utf8')); } catch { pkgRecord = null; } }
  }
  const defaultFamily = formats.normalizeFamily(pkgRecord?.template_family || 'Professional');
  const targetFamily = family ? formats.normalizeFamily(family) : defaultFamily;
  const stale = needsDateRefresh({ folder, row, receipt, nowMs });
  const effectiveYmd = (!stale && folder ? effectiveLetterDay({ folder, row, receipt }) : null) || dateYmd;
  const effectiveWords = (!stale ? ymdToWords(effectiveYmd) : '') || dateWords;
  const existingHtml = (folder ? readPlain(path.join(folder, 'CoverLetter.html'), 512 * 1024) : null)?.toString('utf8') || '';
  const input = buildInputFromRecord({ row, record: pkgRecord, careerDb, todayStr: effectiveWords, family: targetFamily, existingHtml, allowStamp: stale });
  if (!stale && targetFamily === defaultFamily && folder) {
    return readUnchangedCoverBundle({ folder, input, existingHtml, effectiveYmd, effectiveWords });
  }
  const restamped = stale && targetFamily === defaultFamily ? formats.restampCoverHtml(existingHtml, effectiveWords) : null;
  const keptHtml = !stale && targetFamily === defaultFamily && existingHtml ? existingHtml : null;
  const rendered = {
    html: restamped || keptHtml || formats.renderCoverHtml(input),
    pdf: formats.renderCoverPdf(input),
    docx: formats.renderCoverDocx(input),
    rtf: formats.renderCoverRtf(input),
  };
  const canPersist = Boolean(persist && stale && targetFamily === defaultFamily && folder);
  const updatedRecord = canPersist && input.coverChanged && pkgRecord
    ? { ...pkgRecord, generated: { ...(pkgRecord.generated || {}), cover: input.cover } }
    : null;
  return {
    refreshed: stale,
    persisted: canPersist ? persistCoverBundle(folder, rendered, recordPath, updatedRecord) : false,
    dateYmd: effectiveYmd,
    dateWords: effectiveWords,
    cover: input.cover,
    ...rendered,
  };
}

function readPostingSignal(openUserDb, userSub, postingId) {
  const db = typeof openUserDb === 'function' ? openUserDb(userSub) : null;
  if (!db) return null;
  try {
    try {
      return db.prepare(
        `SELECT s.status, s.generated_at, s.resume_path, s.cover_path, p.title, p.ats_job_id, p.url, c.name AS company
           FROM user_signals s
           LEFT JOIN corpus.postings_corpus p ON p.id = s.posting_id
           LEFT JOIN corpus.companies c ON c.id = p.company_id
          WHERE s.posting_id = ?`,
      ).get(postingId) || null;
    } catch {
      return db.prepare('SELECT status, generated_at, resume_path, cover_path FROM user_signals WHERE posting_id = ?').get(postingId) || null;
    }
  } finally {
    try { db.close(); } catch { /* ignore */ }
  }
}

/**
 * Serve an up-to-date cover letter (HTML preview, PDF, DOCX, or RTF) for an unsubmitted job when
 * the stored cover letter carries an earlier date, or render missing/alternate-family cover exports
 * for submitted jobs while preserving their historical submission date.
 */
function serveUpdatedCoverIfNeeded({ req, res, userSub, postingId, resolved, userDir, openUserDb, boardState, docxExport, previewCss }) {
  const row = readPostingSignal(openUserDb, userSub, postingId);
  const receipt = boardState?.readBoardState ? (boardState.readBoardState(userDir).jobs[postingId] || null) : null;
  const packetDir = path.dirname(resolved);
  const stale = needsDateRefresh({ folder: packetDir, row, receipt });
  if (req.query.as === 'html') {
    if (!stale) return false;
    const htmlSibling = path.join(packetDir, 'CoverLetter.html');
    const htmlStat = fs.lstatSync(htmlSibling, { throwIfNoEntry: false });
    if (!htmlStat || !htmlStat.isFile() || htmlStat.isSymbolicLink()) return false;
    const ensured = ensureCurrentCoverLetter({ folder: packetDir, row, receipt, persist: false });
    res.type('html').send(ensured.html + String(previewCss || ''));
    return true;
  }
  if (req.query.format || req.query.family) {
    const format = docxExport.normalizeFormat(req.query.format || 'pdf', false);
    const rawFamily = typeof req.query.family === 'string' && req.query.family.trim() ? req.query.family.trim() : '';
    const family = rawFamily ? docxExport.normalizeFamily(rawFamily) : null;
    if (!format || (rawFamily && !family)) return false;
    const meta = docxExport.packetMeta(packetDir, { postingId, company: row?.company, ats_job_id: row?.ats_job_id, url: row?.url });
    const sibling = (!family || family === meta.family)
      ? (format === 'pdf' ? resolved : docxExport.siblingArtifactPath(resolved, format))
      : null;
    if (!stale && sibling && readPlain(sibling)) return false;
    const ensured = ensureCurrentCoverLetter({ folder: packetDir, row, receipt, family: family || meta.family || '', persist: false });
    res.setHeader('Content-Type', docxExport.MIME_BY_FORMAT[format]);
    if (format !== 'pdf' || family || typeof req.query.format === 'string') {
      const fname = docxExport.packetFilename ? docxExport.packetFilename(meta, 'Cover_Letter', format) : docxExport.safeFilename([meta.company, meta.reqTag, meta.name, 'Cover_Letter'].filter(Boolean).join('_'), format);
      res.setHeader('Content-Disposition', `attachment; filename="${fname}"`);
    }
    res.send(ensured[format]);
    return true;
  }
  if (!stale) return false;
  const ensured = ensureCurrentCoverLetter({ folder: packetDir, row, receipt, persist: false });
  res.type('pdf').send(ensured.pdf);
  return true;
}

/** Stamp and persist today's cover letter date on disk right before marking an unsubmitted job applied. */
function refreshCoverBeforeApplied({ db, userDir, postingId, boardState, resolveContainedRegularFile }) {
  try {
    let row = null;
    try {
      row = db.prepare(
        `SELECT s.status, s.generated_at, s.cover_path, p.title, c.name AS company
           FROM user_signals s
           LEFT JOIN corpus.postings_corpus p ON p.id = s.posting_id
           LEFT JOIN corpus.companies c ON c.id = p.company_id
          WHERE s.posting_id = ?`,
      ).get(postingId) || null;
    } catch {
      row = db.prepare('SELECT status, generated_at, cover_path FROM user_signals WHERE posting_id = ?').get(postingId) || null;
    }
    if (!row || SENT_STATUSES.has(String(row.status || '')) || !row.cover_path) return false;
    const coverFile = resolveContainedRegularFile(row.cover_path, userDir);
    if (!coverFile) return false;
    const receipt = boardState?.readBoardState ? (boardState.readBoardState(userDir).jobs[postingId] || null) : null;
    return ensureCurrentCoverLetter({ folder: path.dirname(coverFile), row, receipt, persist: true }).persisted;
  } catch { return false; }
}

module.exports = {
  SENT_STATUSES,
  todayWords,
  ymdToWords,
  storedLetterDay,
  effectiveLetterDay,
  needsDateRefresh,
  stampCoverObject,
  ensureCurrentCoverLetter,
  serveUpdatedCoverIfNeeded,
  refreshCoverBeforeApplied,
};
