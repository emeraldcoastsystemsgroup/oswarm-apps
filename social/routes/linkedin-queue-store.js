'use strict';
const { createHash } = require('node:crypto');

const idPattern = /^[a-f0-9]{64}$/;
const uuidPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const hash = text => createHash('sha256').update(text).digest('hex');

function fail(status, code, message) {
  throw Object.assign(new Error(message), { status, code });
}

function requestKey(owner, id) {
  if (!idPattern.test(id)) fail(404, 'request_not_found', 'This post request is unavailable.');
  return [owner.issuer, owner.sub, id];
}

async function findRequest(pool, owner, id) {
  const { rows } = await pool.query(
    'SELECT * FROM social_linkedin_requests WHERE user_issuer=$1 AND user_sub=$2 AND request_id=$3',
    requestKey(owner, id),
  );
  if (!rows[0]) fail(404, 'request_not_found', 'This post request is unavailable.');
  return rows[0];
}

async function reserveRequest(pool, owner, id, brief) {
  const { rows } = await pool.query(
    `INSERT INTO social_linkedin_requests(user_issuer,user_sub,request_id,brief)
     VALUES($1,$2,$3,$4::jsonb) ON CONFLICT DO NOTHING RETURNING request_id`,
    [...requestKey(owner, id), JSON.stringify(brief)],
  );
  return rows.length === 1;
}

async function attachTicket(pool, owner, id, ticketId) {
  const { rows } = await pool.query(
    `UPDATE social_linkedin_requests SET ticket_id=$4
     WHERE user_issuer=$1 AND user_sub=$2 AND request_id=$3 AND ticket_id IS NULL RETURNING *`,
    [...requestKey(owner, id), ticketId],
  );
  return rows[0] || findRequest(pool, owner, id);
}

async function listRequests(pool, owner) {
  const { rows } = await pool.query(
    `SELECT * FROM social_linkedin_requests WHERE user_issuer=$1 AND user_sub=$2
     ORDER BY created_at DESC, request_id LIMIT 50`,
    [owner.issuer, owner.sub],
  );
  return rows;
}

async function savedDraft(pool, owner, request) {
  if (!request.saved_draft_id) return null;
  const { rows } = await pool.query(
    'SELECT draft_id, draft FROM social_content_drafts WHERE user_sub=$1 AND draft_id=$2 AND target=$3',
    [owner.sub, request.saved_draft_id, 'linkedin'],
  );
  const row = rows[0];
  if (!row || hash(row.draft) !== request.saved_draft_hash) {
    fail(409, 'stale_draft', 'The saved draft could not be verified. Open and save the current draft again.');
  }
  return { id: row.draft_id, text: row.draft, sha256: request.saved_draft_hash };
}

async function saveRevision(pool, owner, id, expectedDraftId, text) {
  const keys = requestKey(owner, id);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      `SELECT * FROM social_linkedin_requests
       WHERE user_issuer=$1 AND user_sub=$2 AND request_id=$3 FOR UPDATE`,
      keys,
    );
    const request = rows[0];
    if (!request) fail(404, 'request_not_found', 'This post request is unavailable.');
    const digest = hash(text);
    if (request.saved_draft_hash === digest) {
      const existing = await savedDraft(client, owner, request);
      await client.query('COMMIT');
      return existing;
    }
    if (request.saved_draft_id !== expectedDraftId) fail(409, 'stale_draft', 'Reload the current draft before saving changes.');
    const inserted = await client.query(
      `INSERT INTO social_content_drafts(user_sub,topic,draft,target)
       VALUES($1,$2,$3,'linkedin') RETURNING draft_id`,
      [owner.sub, request.brief.topic, text],
    );
    const draftId = inserted.rows[0].draft_id;
    await client.query(
      `UPDATE social_linkedin_requests SET saved_draft_id=$4,saved_draft_hash=$5,approved_at=NULL
       WHERE user_issuer=$1 AND user_sub=$2 AND request_id=$3`,
      [...keys, draftId, digest],
    );
    await client.query('COMMIT');
    return { id: draftId, text, sha256: digest };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function approveRevision(pool, owner, id, draftId, digest) {
  if (!uuidPattern.test(draftId) || !idPattern.test(digest)) fail(400, 'review_revision_required', 'Choose an exact saved draft to review.');
  const keys = requestKey(owner, id);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      `SELECT * FROM social_linkedin_requests
       WHERE user_issuer=$1 AND user_sub=$2 AND request_id=$3 FOR UPDATE`,
      keys,
    );
    const request = rows[0];
    if (!request) fail(404, 'request_not_found', 'This post request is unavailable.');
    if (request.saved_draft_id !== draftId || request.saved_draft_hash !== digest) {
      fail(409, 'stale_draft', 'The draft has changed. Open the saved revision before approving it.');
    }
    await savedDraft(client, owner, request);
    const approvedAt = request.approved_at || new Date().toISOString();
    if (!request.approved_at) {
      await client.query(
        'UPDATE social_linkedin_requests SET approved_at=$4 WHERE user_issuer=$1 AND user_sub=$2 AND request_id=$3',
        [...keys, approvedAt],
      );
    }
    await client.query('COMMIT');
    return approvedAt;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

module.exports = {
  approveRevision, attachTicket, fail, findRequest, hash, idPattern, listRequests,
  reserveRequest, saveRevision, savedDraft, uuidPattern,
};
