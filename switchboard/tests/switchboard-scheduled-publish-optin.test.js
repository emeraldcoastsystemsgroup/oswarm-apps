'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const Module = require('node:module');
const path = require('node:path');
const { createRequire } = require('node:module');

const ROOT = path.resolve(__dirname, '..');
const REPO = path.resolve(ROOT, '..');
const toolchainRequire = createRequire(path.join(REPO, 'scripts', 'toolchain', 'package.json'));
const express = toolchainRequire('express');

/** Load compiled switchboard calendar/streams/policy modules with controlled publishTo + framework shims. */
function loadSwitchboardModules(publishCalls) {
  const stubs = {
    express,
    '@/shared/logger': { createChildLogger: () => ({ debug() {}, info() {}, warn() {}, error() {} }) },
    '@/shared/services/database': {
      runRuntimeSchemaBootstrap: async () => {},
      buildOwnerRlsPolicyStatements: () => [],
    },
    '@/shared/services/database/request-identity': {
      runWithSystemIdentity: async (fn) => fn(),
    },
    '@/shared/security/explicit-write-confirmation': {
      hasExplicitWriteConfirmation: (body) => body?.confirm === true,
      confirmationRequiredPayload: (action) => ({ error: 'confirm_required', action }),
    },
    './switchboard-compose-routes': {
      publishTo: async (_ctx, sub, platform, body, mediaRef) => {
        publishCalls.push({ sub, platform, body, mediaRef });
        return { ok: true, id: `ext-${publishCalls.length}` };
      },
    },
  };
  const origLoad = Module._load;
  Module._load = function patched(req, parent, isMain) {
    if (Object.prototype.hasOwnProperty.call(stubs, req)) return stubs[req];
    return origLoad.call(this, req, parent, isMain);
  };
  try {
    const policyPath = path.join(ROOT, 'routes', 'switchboard-publish-policy.js');
    const calPath = path.join(ROOT, 'routes', 'switchboard-calendar-routes.js');
    const strPath = path.join(ROOT, 'routes', 'switchboard-streams-routes.js');
    for (const p of [policyPath, calPath, strPath]) delete require.cache[require.resolve(p)];
    return {
      policy: require(policyPath),
      calendar: require(calPath),
      streams: require(strPath),
    };
  } finally {
    Module._load = origLoad;
  }
}

/** Deterministic in-memory Postgres double supporting publish_policy, post_approvals, scheduled_posts, and stream_posts. */
function makeMemoryPool() {
  const policies = new Map();
  const approvals = new Map();
  const posts = new Map();
  const streamPosts = new Map();
  const streamVariants = new Map();
  let seq = 1;

  const query = async (sql, params = []) => {
    const q = String(sql).replace(/\s+/g, ' ').trim();
    if (/^SELECT scheduled_publish_opt_in/i.test(q)) {
      const row = policies.get(params[0]);
      return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
    }
    if (/^INSERT INTO oshal_switchboard_publish_policy/i.test(q)) {
      const [sub, optIn] = params;
      const prev = policies.get(sub) || {};
      const now = new Date().toISOString();
      const next = {
        user_sub: sub,
        scheduled_publish_opt_in: optIn === true,
        armed_at: optIn === true ? now : (prev.armed_at || null),
        disarmed_at: optIn === true ? (prev.disarmed_at || null) : now,
        updated_at: now,
      };
      policies.set(sub, next);
      return { rows: [next], rowCount: 1 };
    }
    if (/^SELECT user_sub FROM oshal_switchboard_publish_policy/i.test(q)) {
      const subs = new Set(params[0] || []);
      const rows = [...policies.values()].filter((r) => subs.has(r.user_sub) && r.scheduled_publish_opt_in === true);
      return { rows, rowCount: rows.length };
    }
    if (/^SELECT post_id, user_sub, body_sha256, platform, approved_at FROM oshal_switchboard_post_approvals/i.test(q)) {
      const ids = new Set(params[0] || []);
      const rows = [...approvals.values()].filter((r) => ids.has(r.post_id));
      return { rows, rowCount: rows.length };
    }
    if (/^INSERT INTO oshal_switchboard_post_approvals/i.test(q)) {
      const [postId, sub, hash, platform] = params;
      const row = { post_id: postId, user_sub: sub, body_sha256: hash, platform, approved_at: new Date().toISOString() };
      approvals.set(postId, row);
      return { rows: [row], rowCount: 1 };
    }
    if (/^DELETE FROM oshal_switchboard_post_approvals/i.test(q)) {
      const [sub, postId] = params;
      const cur = approvals.get(postId);
      if (cur && cur.user_sub === sub) { approvals.delete(postId); return { rows: [], rowCount: 1 }; }
      return { rows: [], rowCount: 0 };
    }
    if (/^INSERT INTO oshal_switchboard_scheduled_posts/i.test(q)) {
      const [sub, ws, platform, body, mediaRef, scheduledAt, status] = params;
      const id = `00000000-0000-4000-8000-${String(seq++).padStart(12, '0')}`;
      const now = new Date().toISOString();
      const row = { post_id: id, user_sub: sub, workspace_id: ws, platform, body, media_ref: mediaRef, scheduled_at: scheduledAt, status, created_at: now, updated_at: now, attempts: 0 };
      posts.set(id, row);
      return { rows: [row], rowCount: 1 };
    }
    if (/^SELECT post_id, workspace_id, platform, body, media_ref, scheduled_at, status, created_at, updated_at FROM oshal_switchboard_scheduled_posts WHERE user_sub = \$1 AND post_id = \$2/i.test(q)) {
      const row = posts.get(params[1]);
      return row && row.user_sub === params[0] ? { rows: [row], rowCount: 1 } : { rows: [], rowCount: 0 };
    }
    if (/^SELECT post_id, workspace_id, platform, body/i.test(q)) {
      const rows = [...posts.values()].filter((r) => r.user_sub === params[0]);
      return { rows, rowCount: rows.length };
    }
    if (/^SELECT post_id, user_sub, platform, body, media_ref FROM oshal_switchboard_scheduled_posts/i.test(q)) {
      const nowMs = Date.now();
      const rows = [...posts.values()].filter((r) => r.status === 'scheduled' && new Date(r.scheduled_at).getTime() <= nowMs);
      return { rows, rowCount: rows.length };
    }
    if (/^UPDATE oshal_switchboard_scheduled_posts SET status = 'scheduled'/i.test(q)) {
      const row = posts.get(params[1]);
      if (row && row.user_sub === params[0]) { row.status = 'scheduled'; return { rows: [], rowCount: 1 }; }
      return { rows: [], rowCount: 0 };
    }
    if (/^UPDATE oshal_switchboard_scheduled_posts SET status='published'/i.test(q)) {
      const row = posts.get(params[0]);
      if (row) { row.status = 'published'; row.attempts += 1; return { rows: [], rowCount: 1 }; }
      return { rows: [], rowCount: 0 };
    }
    if (/^UPDATE oshal_switchboard_scheduled_posts SET /i.test(q)) {
      const sub = params[params.length - 2];
      const id = params[params.length - 1];
      const row = posts.get(id);
      if (!row || row.user_sub !== sub) return { rows: [], rowCount: 0 };
      const setPart = q.slice(q.indexOf('SET ') + 4, q.indexOf(', updated_at'));
      setPart.split(',').forEach((frag) => {
        const m = /^\s*([a-z_]+)\s*=\s*\$(\d+)\s*$/i.exec(frag);
        if (m) row[m[1]] = params[Number(m[2]) - 1];
      });
      return { rows: [], rowCount: 1 };
    }
    if (/^DELETE FROM oshal_switchboard_scheduled_posts/i.test(q)) {
      const row = posts.get(params[1]);
      if (row && row.user_sub === params[0]) { posts.delete(params[1]); return { rows: [], rowCount: 1 }; }
      return { rows: [], rowCount: 0 };
    }
    // Streams executor tables
    if (/^SELECT post_id, user_sub FROM oshal_switchboard_stream_posts/i.test(q)) {
      const nowMs = Date.now();
      const rows = [...streamPosts.values()].filter((r) => r.state === 'scheduled' && new Date(r.scheduled_at).getTime() <= nowMs);
      return { rows, rowCount: rows.length };
    }
    if (/^SELECT .* FROM oshal_switchboard_stream_posts WHERE user_sub = \$1 AND post_id = \$2/i.test(q)) {
      const row = streamPosts.get(params[1]);
      return row && row.user_sub === params[0] ? { rows: [row], rowCount: 1 } : { rows: [], rowCount: 0 };
    }
    if (/^SELECT .* FROM oshal_switchboard_stream_variants/i.test(q)) {
      const [sub, postId] = params;
      const rows = (streamVariants.get(postId) || []).filter((v) => v.user_sub === sub);
      return { rows, rowCount: rows.length };
    }
    if (/^UPDATE oshal_switchboard_stream_posts SET publish_claimed_at = now\(\)/i.test(q)) {
      const [sub, postId] = params;
      const row = streamPosts.get(postId);
      if (!row || row.user_sub !== sub || row.publish_claimed_at) return { rows: [], rowCount: 0 };
      row.publish_claimed_at = new Date().toISOString();
      return { rows: [row], rowCount: 1 };
    }
    if (/^UPDATE oshal_switchboard_stream_variants SET status/i.test(q)) {
      return { rows: [], rowCount: 1 };
    }
    if (/^UPDATE oshal_switchboard_stream_posts SET state =/i.test(q)) {
      const row = streamPosts.get(params[params.length - 1]);
      if (row) { row.state = params[0]; row.publish_claimed_at = null; }
      return { rows: [], rowCount: 1 };
    }
    return { rows: [], rowCount: 0 };
  };

  return { query, policies, approvals, posts, streamPosts, streamVariants };
}

test('evaluateScheduledPublishGate enforces strict boolean AND across deployment switch, owner opt-in, and pre-approval', () => {
  const { policy } = loadSwitchboardModules([]);
  assert.deepEqual(policy.evaluateScheduledPublishGate({ deploymentArmed: false, ownerOptIn: true, approved: true }), { allowed: false, reason: 'deployment_executor_disabled' });
  assert.deepEqual(policy.evaluateScheduledPublishGate({ deploymentArmed: true, ownerOptIn: false, approved: true }), { allowed: false, reason: 'owner_opt_in_disabled' });
  assert.deepEqual(policy.evaluateScheduledPublishGate({ deploymentArmed: true, ownerOptIn: true, approved: false }), { allowed: false, reason: 'post_not_approved' });
  assert.deepEqual(policy.evaluateScheduledPublishGate({ deploymentArmed: 'true', ownerOptIn: true, approved: true }), { allowed: false, reason: 'deployment_executor_disabled' });
  assert.deepEqual(policy.evaluateScheduledPublishGate({ deploymentArmed: true, ownerOptIn: 1, approved: true }), { allowed: false, reason: 'owner_opt_in_disabled' });
  assert.deepEqual(policy.evaluateScheduledPublishGate({ deploymentArmed: true, ownerOptIn: true, approved: true }), { allowed: true, reason: 'allowed' });
});

test('HTTP policy & approval routes enforce 401, 400, 428 confirm-gate, instant disarm, edit invalidation, and two-owner isolation', async () => {
  const publishCalls = [];
  const { calendar } = loadSwitchboardModules(publishCalls);
  const pool = makeMemoryPool();
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const hdr = req.headers['x-test-sub'];
    if (hdr !== 'none') req.oidc = { user: { sub: String(hdr || 'alice') } };
    next();
  });
  app.use('/api/switchboard/calendar', calendar.createCalendarRoutes({ pool, appPackageDir: ROOT }));
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/api/switchboard/calendar`;

  try {
    // Unauthenticated refused
    assert.equal((await fetch(`${base}/publish-policy`, { headers: { 'x-test-sub': 'none' } })).status, 401);

    // Default OFF
    const p0 = await (await fetch(`${base}/publish-policy`)).json();
    assert.equal(p0.ownerOptIn, false);
    assert.equal(p0.effectiveArmed, false);

    // Non-boolean rejected 400; arming without confirm rejected 428
    assert.equal((await fetch(`${base}/publish-policy`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ownerOptIn: 'true', confirm: true }) })).status, 400);
    assert.equal((await fetch(`${base}/publish-policy`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ownerOptIn: true }) })).status, 428);

    // Arming with confirm: true succeeds for alice only; bob stays OFF
    const p1 = await (await fetch(`${base}/publish-policy`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ownerOptIn: true, confirm: true }) })).json();
    assert.equal(p1.ownerOptIn, true);
    const bobPolicy = await (await fetch(`${base}/publish-policy`, { headers: { 'x-test-sub': 'bob' } })).json();
    assert.equal(bobPolicy.ownerOptIn, false, 'bob stays fail-closed OFF when alice opts in');

    // Create post, approve, verify approved=true, then edit body -> approval invalidated
    const pastIso = new Date(Date.now() - 60_000).toISOString();
    const created = await (await fetch(`${base}/posts`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ platform: 'x', body: 'Initial launch announcement', scheduledAt: pastIso, status: 'needs_approval' }),
    })).json();
    const id = created.post.postId;
    assert.equal(created.post.approved, false);

    // Bob cannot approve alice's post
    assert.equal((await fetch(`${base}/posts/${id}/approve`, { method: 'POST', headers: { 'x-test-sub': 'bob' } })).status, 404);

    // Alice approves -> promotes needs_approval -> scheduled + approved: true
    const approved = await (await fetch(`${base}/posts/${id}/approve`, { method: 'POST' })).json();
    assert.equal(approved.ok, true);
    assert.equal(approved.post.status, 'scheduled');
    assert.equal(approved.post.approved, true);

    // Editing copy invalidates approval
    assert.equal((await fetch(`${base}/posts/${id}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ body: 'Edited copy after approval' }),
    })).status, 200);
    const listed = await (await fetch(`${base}/posts`)).json();
    assert.equal(listed.posts[0].approved, false, 'editing post body clears pre-approval');

    // Instant disarm requires no confirm
    const p2 = await (await fetch(`${base}/publish-policy/disarm`, { method: 'POST' })).json();
    assert.equal(p2.ownerOptIn, false);
    assert.equal(p2.effectiveArmed, false);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('runDuePosts & runDueStreamPosts publish ONLY when both deployment switch and owner opt-in are ON and post is pre-approved', async () => {
  const publishCalls = [];
  const { policy, calendar, streams } = loadSwitchboardModules(publishCalls);
  const pool = makeMemoryPool();
  const ctx = { pool, appPackageDir: ROOT };
  const pastIso = new Date(Date.now() - 120_000).toISOString();

  // Seed two due calendar posts for alice (one pre-approved, one unapproved) and one pre-approved for bob.
  const aApproved = (await pool.query('INSERT INTO oshal_switchboard_scheduled_posts VALUES ($1,$2,$3,$4,$5,$6,$7)', ['alice', null, 'x', 'Approved alice update', null, pastIso, 'scheduled'])).rows[0];
  await policy.recordPostApproval(pool, 'alice', aApproved.post_id, 'x', 'Approved alice update');

  await pool.query('INSERT INTO oshal_switchboard_scheduled_posts VALUES ($1,$2,$3,$4,$5,$6,$7)', ['alice', null, 'x', 'Unapproved alice draft', null, pastIso, 'scheduled']);

  const bApproved = (await pool.query('INSERT INTO oshal_switchboard_scheduled_posts VALUES ($1,$2,$3,$4,$5,$6,$7)', ['bob', null, 'linkedin', 'Approved bob update', null, pastIso, 'scheduled'])).rows[0];
  await policy.recordPostApproval(pool, 'bob', bApproved.post_id, 'linkedin', 'Approved bob update');

  // Seed due stream posts for alice and bob
  pool.streamPosts.set('11111111-1111-4111-8111-111111111111', { post_id: '11111111-1111-4111-8111-111111111111', user_sub: 'alice', title: 'Alice stream', body: 'Alice stream body', state: 'scheduled', scheduled_at: pastIso, publish_claimed_at: null });
  pool.streamVariants.set('11111111-1111-4111-8111-111111111111', [{ post_id: '11111111-1111-4111-8111-111111111111', user_sub: 'alice', platform: 'x', body: 'Alice stream body', media_ref: null, status: 'pending' }]);
  pool.streamPosts.set('22222222-2222-4222-8222-222222222222', { post_id: '22222222-2222-4222-8222-222222222222', user_sub: 'bob', title: 'Bob stream', body: 'Bob stream body', state: 'scheduled', scheduled_at: pastIso, publish_claimed_at: null });
  pool.streamVariants.set('22222222-2222-4222-8222-222222222222', [{ post_id: '22222222-2222-4222-8222-222222222222', user_sub: 'bob', platform: 'x', body: 'Bob stream body', media_ref: null, status: 'pending' }]);

  // 1) Deployment switch OFF, alice opted IN -> BLOCKED (0 published on both Calendar and Streams)
  await policy.setOwnerPublishPolicy(pool, 'alice', true, { SWITCHBOARD_PUBLISH_EXECUTOR: 'false' });
  const rOffCal = await calendar.runDuePosts(ctx, { SWITCHBOARD_PUBLISH_EXECUTOR: 'false' });
  const rOffStr = await streams.runDueStreamPosts(ctx, { SWITCHBOARD_PUBLISH_EXECUTOR: 'false' });
  assert.equal(rOffCal.deploymentArmed, false);
  assert.equal(rOffCal.published, 0);
  assert.equal(rOffStr.published, 0);
  assert.equal(publishCalls.length, 0);

  // 2) Deployment switch ON, alice opted OFF -> BLOCKED for both alice and bob
  await policy.setOwnerPublishPolicy(pool, 'alice', false, { SWITCHBOARD_PUBLISH_EXECUTOR: 'true' });
  const rNoOptCal = await calendar.runDuePosts(ctx, { SWITCHBOARD_PUBLISH_EXECUTOR: 'true' });
  const rNoOptStr = await streams.runDueStreamPosts(ctx, { SWITCHBOARD_PUBLISH_EXECUTOR: 'true' });
  assert.equal(rNoOptCal.published, 0);
  assert.equal(rNoOptCal.skippedOwnerOptOut, 3);
  assert.equal(rNoOptStr.published, 0);
  assert.equal(rNoOptStr.skippedOwnerOptOut, 2);
  assert.equal(publishCalls.length, 0);

  // 3) Deployment switch ON, alice opted IN (bob still OFF) -> ONLY alice's pre-approved post & alice's stream publish!
  await policy.setOwnerPublishPolicy(pool, 'alice', true, { SWITCHBOARD_PUBLISH_EXECUTOR: 'true' });
  const rOnCal = await calendar.runDuePosts(ctx, { SWITCHBOARD_PUBLISH_EXECUTOR: 'true' });
  assert.equal(rOnCal.published, 1);
  assert.equal(rOnCal.skippedUnapproved, 1, 'alice unapproved scheduled post blocked');
  assert.equal(rOnCal.skippedOwnerOptOut, 1, 'bob post blocked because bob has not opted in');
  assert.equal(publishCalls.length, 1);
  assert.equal(publishCalls[0].sub, 'alice');
  assert.equal(publishCalls[0].body, 'Approved alice update');

  const rOnStr = await streams.runDueStreamPosts(ctx, { SWITCHBOARD_PUBLISH_EXECUTOR: 'true' });
  assert.equal(rOnStr.published, 1);
  assert.equal(rOnStr.skippedOwnerOptOut, 1, 'bob stream post blocked because bob has not opted in');
  assert.equal(publishCalls.length, 2);
  assert.equal(publishCalls[1].sub, 'alice');
});
