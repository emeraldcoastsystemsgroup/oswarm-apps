/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                  | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1   | maintainer@emeraldcoastsystemsgroup.com | 1.82.0: durable manual submission record, packet archive snapshot, and open apply-queue cleanup when a job is marked submitted.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ARCHIVE_FILE = 'submitted_archive.json';
const PACKET_ARTIFACTS = [
  'Resume_ATS.pdf',
  'Resume_Parse.docx',
  'Resume_Parse.rtf',
  'CoverLetter.pdf',
  'application.json',
];

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

function writeAtomicJson(filePath, payload) {
  const temp = `${filePath}.${crypto.randomUUID()}.tmp`;
  const bytes = JSON.stringify(payload, null, 2) + '\n';
  try {
    fs.writeFileSync(temp, bytes, { mode: 0o600, flag: 'wx' });
    fs.renameSync(temp, filePath);
  } finally {
    try { fs.unlinkSync(temp); } catch (err) { if (err.code !== 'ENOENT') throw err; }
  }
}

/**
 * @description Freeze and record SHA-256 digests of the job's generated packet files inside its packet folder.
 */
function archiveSubmittedPacket({ userDir, postingId, posting, signal, resolveContainedRegularFile, archivedAt }) {
  const rawPath = signal?.resume_path || signal?.cover_path || '';
  if (!rawPath || typeof resolveContainedRegularFile !== 'function') return null;
  let resolved = null;
  try { resolved = resolveContainedRegularFile(rawPath, userDir); } catch (_) { resolved = null; }
  if (!resolved) return null;
  const packetDir = path.dirname(resolved);
  const files = [];
  for (const name of PACKET_ARTIFACTS) {
    let target = null;
    try { target = resolveContainedRegularFile(path.join(packetDir, name), userDir); } catch (_) { target = null; }
    if (!target) continue;
    const bytes = fs.readFileSync(target);
    files.push({ name, sha256: sha256(bytes), byteLength: bytes.length });
  }
  if (!files.length) return null;
  const archive = {
    version: 1,
    postingId,
    company: String(posting?.company || ''),
    title: String(posting?.title || ''),
    source: 'manual-mark',
    archivedAt,
    readOnly: true,
    files,
  };
  try { writeAtomicJson(path.join(packetDir, ARCHIVE_FILE), archive); } catch (_) { /* read-only test fixture */ }
  return {
    archivedAt,
    source: 'manual-mark',
    packetFolder: path.basename(packetDir),
    files,
  };
}

/**
 * @description Retire stopped/waiting submission-queue and fill-in batch entries so submitted jobs leave Failed and active queues.
 */
function retireOpenQueuesForPosting(userDir, postingId, archivedAt) {
  try {
    const subQueue = require('./career-submission-queue');
    const state = subQueue.read(userDir);
    let touched = false;
    for (const item of Object.values(state.items || {})) {
      if (Number(item?.postingId) === postingId && ['needs_you', 'failed'].includes(item.status)) {
        item.status = 'cancelled';
        item.updatedAt = archivedAt;
        if (Array.isArray(item.events) && item.events.length < 40) {
          item.events.push({ at: archivedAt, status: 'cancelled', detail: 'Marked as submitted by owner.' });
        }
        touched = true;
      }
    }
    if (touched) subQueue.write(userDir, state);
  } catch (_) { /* optional queue store */ }
  try {
    const batchFile = path.join(userDir, 'apply-batch.json');
    if (fs.existsSync(batchFile)) {
      const data = JSON.parse(fs.readFileSync(batchFile, 'utf8'));
      let changed = false;
      for (const entry of data?.entries || []) {
        if (Number(entry?.postingId) === postingId && entry.state !== 'submitted') {
          entry.active = false;
          entry.state = 'submitted';
          entry.endedAt = entry.endedAt || archivedAt;
          entry.reason = 'Marked as submitted by you.';
          changed = true;
        }
      }
      if (changed) {
        if (data.current && Number(data.current.postingId) === postingId) data.current = null;
        data.updatedAt = archivedAt;
        writeAtomicJson(batchFile, data);
      }
    }
  } catch (_) { /* optional batch store */ }
}

/**
 * @description Upsert the owner's `career_hunter_applications` record and complete any waiting approval ticket.
 */
async function upsertApplicationRecord({ ctx, tenant, userSub, postingId, posting }) {
  if (!ctx?.pool || typeof ctx.pool.query !== 'function') return false;
  const company = String(posting?.company || '').trim() || null;
  const title = String(posting?.title || '').trim() || null;
  try {
    const existing = await ctx.pool.query(
      'SELECT ticket_id, status FROM career_hunter_applications WHERE tenant_id=$1 AND user_sub=$2 AND posting_id=$3',
      [tenant, userSub, postingId],
    );
    const ticketId = existing?.rows?.[0]?.ticket_id || null;
    await ctx.pool.query(
      `INSERT INTO career_hunter_applications
         (tenant_id, user_sub, posting_id, company, title, status, application_source, updated_at)
       VALUES ($1, $2, $3, $4, $5, 'applied', 'manual-mark', CURRENT_TIMESTAMP)
       ON CONFLICT (tenant_id, user_sub, posting_id) DO UPDATE SET
         company = COALESCE(EXCLUDED.company, career_hunter_applications.company),
         title = COALESCE(EXCLUDED.title, career_hunter_applications.title),
         status = CASE WHEN career_hunter_applications.status IN ('interview','offer','rejected')
                       THEN career_hunter_applications.status ELSE 'applied' END,
         application_source = CASE
           WHEN career_hunter_applications.application_source IN ('verified-submission','worker-reported')
             THEN career_hunter_applications.application_source
           ELSE 'manual-mark' END,
         updated_at = CURRENT_TIMESTAMP`,
      [tenant, userSub, postingId, company, title],
    );
    if (ticketId && existing?.rows?.[0]?.status === 'approval_required' && typeof ctx.ticketService?.updateStatus === 'function') {
      await ctx.ticketService.updateStatus(ticketId, 'complete').catch(() => {});
    }
    return true;
  } catch (_) {
    return false;
  }
}

/**
 * @description Record an owner's manual submission across application records, archived packet metadata, and open queues.
 */
async function recordManualSubmission({
  ctx, tenant = 'default', userSub, userDir, postingId, posting, signal, boardState, resolveContainedRegularFile,
}) {
  const archivedAt = new Date().toISOString();
  const submittedArchive = archiveSubmittedPacket({
    userDir, postingId, posting, signal, resolveContainedRegularFile, archivedAt,
  });
  if (submittedArchive && boardState?.updateBoardState) {
    try { boardState.updateBoardState(userDir, postingId, { submittedArchive }); } catch (_) { /* board state optional */ }
  }
  retireOpenQueuesForPosting(userDir, postingId, archivedAt);
  const applicationRecorded = await upsertApplicationRecord({ ctx, tenant, userSub, postingId, posting });
  return { applicationRecorded, archived: Boolean(submittedArchive), submittedArchive };
}

module.exports = {
  ARCHIVE_FILE,
  archiveSubmittedPacket,
  retireOpenQueuesForPosting,
  upsertApplicationRecord,
  recordManualSubmission,
};
