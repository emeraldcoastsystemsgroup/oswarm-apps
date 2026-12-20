'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const PKG = path.resolve(__dirname, '..');
const ROUTE_FILE = path.join(PKG, 'routes', 'switchboard-streams-routes.js');
const EXPORT_MOD = require(path.join(PKG, 'routes', 'switchboard-streams-export.js'));
const SURFACE = path.join(PKG, 'tools', 'switchboard-streams.html');

const WS_A = '11111111-2222-4333-8444-555555555555';
const POST_1 = 'aaaaaaaa-1111-4111-8111-111111111111';
const POST_2 = 'bbbbbbbb-2222-4222-8222-222222222222';
const POST_OTHER = 'cccccccc-3333-4333-8333-333333333333';

function makeFixtures() {
  const futureIso = new Date(Date.now() + 7200e3).toISOString();
  const posts = [
    {
      post_id: POST_1, user_sub: 'owner-a', workspace_id: WS_A,
      title: '=SUM(A1:A2) Launch Note', body: 'Hello, "world"\nSecond line',
      state: 'draft', tags: ['launch', '+promo'], source: 'manual',
      judge_score: 9, note: '@review', scheduled_at: null, published_at: null,
      created_at: '2026-12-18T10:00:00Z', updated_at: '2026-12-19T08:00:00Z',
    },
    {
      post_id: POST_2, user_sub: 'owner-a', workspace_id: WS_A,
      title: 'Scheduled Update', body: 'Weekly recap for stakeholders',
      state: 'scheduled', tags: ['recap'], source: 'content-studio',
      judge_score: 7, note: null, scheduled_at: futureIso, published_at: null,
      created_at: '2026-12-18T12:00:00Z', updated_at: '2026-12-19T09:00:00Z',
    },
    {
      post_id: POST_OTHER, user_sub: 'owner-b', workspace_id: null,
      title: 'Private Owner B Draft', body: 'Secret draft',
      state: 'draft', tags: ['private'], source: 'manual',
      judge_score: 5, note: null, scheduled_at: null, published_at: null,
      created_at: '2026-12-18T11:00:00Z', updated_at: '2026-12-19T07:00:00Z',
    },
  ];
  const variants = [
    { post_id: POST_1, user_sub: 'owner-a', platform: 'x', body: 'Short X copy', status: 'pending' },
    { post_id: POST_1, user_sub: 'owner-a', platform: 'linkedin', body: 'LinkedIn copy', status: 'pending' },
    { post_id: POST_2, user_sub: 'owner-a', platform: 'x', body: 'Scheduled X copy', status: 'pending' },
    { post_id: POST_OTHER, user_sub: 'owner-b', platform: 'x', body: 'Owner B X copy', status: 'pending' },
  ];
  const revisions = [
    { post_id: POST_1, user_sub: 'owner-a' },
    { post_id: POST_1, user_sub: 'owner-a' },
    { post_id: POST_2, user_sub: 'owner-a' },
  ];
  return { posts, variants, revisions };
}

function makePool() {
  const { posts, variants, revisions } = makeFixtures();
  return {
    async query(sql, params = []) {
      const s = String(sql).replace(/\s+/g, ' ').trim();
      if (/^SELECT p\.\*, .*FROM oshal_switchboard_stream_posts p WHERE/i.test(s)) {
        const sub = params[0];
        let rows = posts.filter((p) => p.user_sub === sub).map((p) => ({
          ...p,
          revision_count: revisions.filter((r) => r.user_sub === sub && r.post_id === p.post_id).length,
        }));
        if (s.includes('p.state =')) {
          const st = params.find((v, idx) => idx > 0 && ['draft', 'in_review', 'approved', 'scheduled', 'published', 'rejected', 'failed', 'archived'].includes(v));
          if (st) rows = rows.filter((p) => p.state === st);
        }
        if (s.includes('p.workspace_id =')) {
          const ws = params.find((v, idx) => idx > 0 && typeof v === 'string' && v.length === 36);
          if (ws) rows = rows.filter((p) => p.workspace_id === ws);
        }
        if (s.includes('v.platform =')) {
          const pl = params.find((v, idx) => idx > 0 && ['x', 'linkedin', 'facebook', 'instagram', 'threads'].includes(v));
          if (pl) rows = rows.filter((p) => variants.some((v) => v.user_sub === sub && v.post_id === p.post_id && v.platform === pl));
        }
        if (s.includes('ILIKE')) {
          const raw = params.find((v) => typeof v === 'string' && v.startsWith('%') && v.endsWith('%')) || '';
          const needle = raw.slice(1, -1).toLowerCase();
          rows = rows.filter((p) => `${p.title} ${p.body}`.toLowerCase().includes(needle));
        }
        return { rows, rowCount: rows.length };
      }
      if (/^SELECT \* FROM oshal_switchboard_stream_variants WHERE user_sub = \$1 AND post_id = ANY/i.test(s)) {
        const [sub, ids] = params;
        const rows = variants.filter((v) => v.user_sub === sub && ids.includes(v.post_id));
        return { rows, rowCount: rows.length };
      }
      if (/^SELECT post_id, COUNT\(\*\)::int AS n FROM oshal_switchboard_stream_revisions/i.test(s)) {
        const [sub, ids] = params;
        const counts = new Map();
        for (const r of revisions) {
          if (r.user_sub === sub && ids.includes(r.post_id)) counts.set(r.post_id, (counts.get(r.post_id) || 0) + 1);
        }
        const rows = [...counts.entries()].map(([post_id, n]) => ({ post_id, n }));
        return { rows, rowCount: rows.length };
      }
      throw new Error(`unexpected SQL in export test: ${s.slice(0, 90)}`);
    },
  };
}

function loadHandlers(pool) {
  const handlers = new Map();
  const fakeRouter = new Proxy({}, {
    get: (_t, verb) => (route, handler) => {
      handlers.set(`${String(verb).toUpperCase()} ${route}`, handler);
      return fakeRouter;
    },
  });
  const stubs = {
    express: { Router: () => fakeRouter },
    path: require('node:path'),
    '@/shared/logger': { createChildLogger: () => ({ info() {}, warn() {}, error() {}, debug() {} }) },
    '@/shared/services/database': { buildOwnerRlsPolicyStatements: () => [], runRuntimeSchemaBootstrap: async () => {} },
    '@/shared/services/database/request-identity': { runWithSystemIdentity: async (fn) => fn() },
    '@/shared/security/explicit-write-confirmation': {
      hasExplicitWriteConfirmation: (body) => !!body && body.confirm === true,
      confirmationRequiredPayload: (guard, action) => ({ error: 'confirmation_required', guard, message: `${action}` }),
    },
    './switchboard-compose-routes': { publishTo: async () => ({ ok: false }) },
    './switchboard-publish-policy': {
      evaluateScheduledPublishGate: () => ({ allowed: false, reason: 'deployment_executor_disabled' }),
      isDeploymentExecutorArmed: () => false,
      readOptedInOwners: async () => new Set(),
    },
    './switchboard-streams-model': require(path.join(PKG, 'routes', 'switchboard-streams-model.js')),
    './switchboard-streams-export': EXPORT_MOD,
  };
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', '__filename', '__dirname', fs.readFileSync(ROUTE_FILE, 'utf8'))(
    (id) => {
      if (Object.prototype.hasOwnProperty.call(stubs, id)) return stubs[id];
      throw new Error(`unexpected require: ${id}`);
    },
    mod, mod.exports, ROUTE_FILE, path.dirname(ROUTE_FILE),
  );
  mod.exports.createStreamsRoutes({ pool, appPackageDir: PKG });
  return handlers;
}

async function invoke(handler, { sub = 'owner-a', method = 'GET', query = {} } = {}) {
  const headers = {};
  const res = {
    statusCode: 200,
    headers,
    body: undefined,
    ended: false,
    setHeader(k, v) { headers[String(k).toLowerCase()] = String(v); return this; },
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
    send(b) { this.body = b; return this; },
    end() { this.ended = true; return this; },
  };
  await handler({ method, oidc: sub ? { user: { sub } } : undefined, params: {}, query, body: {} }, res);
  return res;
}

test('pure export helpers neutralize formulas, validate query allowlist, and project credential-free JSON', () => {
  assert.equal(EXPORT_MOD.textCsvCell('=1+1'), "'=1+1");
  assert.equal(EXPORT_MOD.textCsvCell(' +SUM(A1)'), "' +SUM(A1)");
  assert.equal(EXPORT_MOD.textCsvCell('-cmd'), "'-cmd");
  assert.equal(EXPORT_MOD.textCsvCell('@risk'), "'@risk");
  assert.equal(EXPORT_MOD.textCsvCell('a, "b"'), '"a, ""b"""');
  assert.equal(EXPORT_MOD.validateStreamsExportQuery({ ownerSub: 'owner-b' }, false).ok, false);
  assert.equal(EXPORT_MOD.validateStreamsExportQuery({ state: ['draft', 'approved'] }, false).ok, false);
  assert.deepEqual(EXPORT_MOD.validateStreamsExportQuery({ format: 'json', state: 'draft', q: 'launch' }, true), { ok: true, format: 'json' });
  const summary = EXPORT_MOD.summarizeStreamPipeline([
    { postId: 'p1', state: 'draft', judgeScore: 8, revisionCount: 2, variants: [{ platform: 'x', body: 'hi', status: 'pending' }] },
    { postId: 'p2', state: 'scheduled', judgeScore: 10, revisionCount: 1, scheduledAt: new Date(Date.now() + 3600e3).toISOString(), variants: [{ platform: 'x', body: 'yo', status: 'pending' }, { platform: 'linkedin', body: 'li', status: 'pending' }] },
  ]);
  assert.equal(summary.totalPosts, 2);
  assert.equal(summary.countsByState.draft, 1);
  assert.equal(summary.countsByState.scheduled, 1);
  assert.equal(summary.platformCounts.x, 2);
  assert.equal(summary.platformCounts.linkedin, 1);
  assert.equal(summary.scheduledUpcoming, 1);
  assert.equal(summary.averageJudgeScore, 9);
  assert.equal(summary.totalRevisions, 3);

  const projected = EXPORT_MOD.buildStreamPostsJsonExport(
    [{ postId: 'p1', title: 'Hi', body: 'World', state: 'draft', user_sub: 'secret-owner', ownerSub: 'secret-owner', variants: [{ platform: 'x', status: 'pending' }] }],
    { state: 'draft' },
    '2026-12-19T12:00:00.000Z',
  );
  assert.equal(projected.schema, 'oshal.switchboard.streams.v1');
  assert.equal(JSON.stringify(projected).includes('secret-owner'), false);
});

test('GET and HEAD /summary isolate by owner, enforce allowlist, and set private no-store headers', async () => {
  const handlers = loadHandlers(makePool());
  const summary = handlers.get('GET /summary');
  const headSummary = handlers.get('HEAD /summary');
  assert.ok(summary && headSummary, 'GET and HEAD /summary are registered');

  assert.equal((await invoke(summary, { sub: null })).statusCode, 401);
  assert.equal((await invoke(summary, { query: { state: 'bogus' } })).statusCode, 400);
  assert.equal((await invoke(summary, { query: { workspace: 'not-a-uuid' } })).statusCode, 400);
  assert.equal((await invoke(summary, { query: { ownerSub: 'owner-b' } })).statusCode, 400);

  const ok = await invoke(summary, { sub: 'owner-a' });
  assert.equal(ok.statusCode, 200);
  assert.equal(ok.headers['cache-control'], 'private, no-store');
  assert.equal(ok.headers['x-content-type-options'], 'nosniff');
  assert.equal(ok.headers['x-export-count'], '2');
  assert.ok(Number(ok.headers['content-length']) > 20);
  assert.equal(ok.body.totalPosts, 2);
  assert.equal(ok.body.countsByState.draft, 1);
  assert.equal(ok.body.countsByState.scheduled, 1);
  assert.equal(ok.body.scheduledUpcoming, 1);
  assert.equal(ok.body.averageJudgeScore, 8);
  assert.equal(ok.body.totalRevisions, 3);

  const headOk = await invoke(headSummary, { sub: 'owner-a', method: 'HEAD' });
  assert.equal(headOk.statusCode, 200);
  assert.equal(headOk.ended, true);
  assert.equal(headOk.body, undefined);
  assert.equal(headOk.headers['x-export-count'], '2');
  assert.ok(Number(headOk.headers['content-length']) > 20);

  const other = await invoke(summary, { sub: 'owner-b' });
  assert.equal(other.statusCode, 200);
  assert.equal(other.body.totalPosts, 1);
  assert.equal(other.body.countsByState.draft, 1);
  assert.equal(other.body.countsByState.scheduled, 0);
});

test('GET and HEAD /posts/export return formula-safe CSV and schema-versioned credential-free JSON attachments', async () => {
  const handlers = loadHandlers(makePool());
  const getExp = handlers.get('GET /posts/export');
  const headExp = handlers.get('HEAD /posts/export');
  assert.ok(getExp && headExp, 'GET and HEAD /posts/export are registered');

  assert.equal((await invoke(getExp, { sub: null })).statusCode, 401);
  assert.equal((await invoke(getExp, { query: { format: 'xml' } })).statusCode, 400);
  assert.equal((await invoke(getExp, { query: { state: 'bogus' } })).statusCode, 400);
  assert.equal((await invoke(getExp, { query: { ownerSub: 'owner-b' } })).statusCode, 400);

  const csvRes = await invoke(getExp, { sub: 'owner-a', query: { format: 'csv', state: 'draft' } });
  assert.equal(csvRes.statusCode, 200);
  assert.equal(csvRes.headers['cache-control'], 'private, no-store');
  assert.equal(csvRes.headers['x-content-type-options'], 'nosniff');
  assert.equal(csvRes.headers['x-export-count'], '1');
  assert.equal(csvRes.headers['content-disposition'], 'attachment; filename="switchboard-streams.csv"');
  assert.match(csvRes.headers['content-type'], /text\/csv/);
  const csvText = String(csvRes.body);
  assert.ok(csvText.startsWith('post_id,state,title,source,workspace_id,'));
  assert.ok(csvText.includes("'=SUM(A1:A2) Launch Note"), 'formula title neutralized');
  assert.ok(csvText.includes('launch;+promo'), 'tags joined cleanly');
  assert.ok(!csvText.includes('Private Owner B Draft'), 'other owner never leaked');

  const headRes = await invoke(headExp, { sub: 'owner-a', method: 'HEAD', query: { format: 'csv', state: 'draft' } });
  assert.equal(headRes.statusCode, 200);
  assert.equal(headRes.ended, true);
  assert.equal(headRes.body, undefined);
  assert.equal(headRes.headers['x-export-count'], '1');
  assert.equal(Number(headRes.headers['content-length']), Buffer.byteLength(csvText, 'utf8'));

  const jsonRes = await invoke(getExp, { sub: 'owner-a', query: { format: 'json' } });
  assert.equal(jsonRes.statusCode, 200);
  assert.equal(jsonRes.headers['x-export-count'], '2');
  assert.equal(jsonRes.headers['content-disposition'], 'attachment; filename="switchboard-streams.json"');
  const parsed = JSON.parse(String(jsonRes.body));
  assert.equal(parsed.schema, 'oshal.switchboard.streams.v1');
  assert.equal(parsed.posts.length, 2);
  assert.equal(parsed.summary.totalPosts, 2);
  assert.ok(!JSON.stringify(parsed).includes('owner-a'));
  assert.ok(!JSON.stringify(parsed).includes('owner-b'));
});

test('Streams surface exposes summary chips, Clear, skip-link, and native Export CSV and JSON links without object URLs', () => {
  const html = fs.readFileSync(SURFACE, 'utf8');
  assert.ok(html.includes('id="expStreamsCsv"'));
  assert.ok(html.includes('id="expStreamsJson"'));
  assert.ok(html.includes('id="streamSummaryChips"'));
  assert.ok(html.includes('id="clearStreamFilters"'));
  assert.ok(html.includes('class="skip-link"'));
  assert.ok(html.includes('/posts/export'));
  assert.doesNotMatch(html, /URL\.createObjectURL/);
});
