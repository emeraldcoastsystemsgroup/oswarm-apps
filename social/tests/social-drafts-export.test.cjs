/**
 * -----------------------------------------------------------------------------
 * @module social-drafts-export.test
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const {
  parseDraftFilters,
  filterDrafts,
  summarizeDrafts,
  csvCell,
  draftsToCsv,
  sanitizeDraftForExport,
  draftsToExportPayload,
} = require(path.join(ROOT, 'routes', 'social-drafts-export.js'));

function loadContentRoutes(pool) {
  const routes = {};
  const add = (m) => (p, ...h) => { routes[`${m} ${p}`] = h[h.length - 1]; };
  const stubs = {
    express: { Router: () => ({ routes, get: add('GET'), post: add('POST'), delete: add('DELETE') }) },
    '@/shared/logger': { createChildLogger: () => ({ error() {}, info() {}, warn() {}, debug() {} }) },
    '@/features/agent-management': { BotNodeClient: class {}, createRegistryEndpointResolver: () => ({}) },
    '@/app/routes/inline-bot-execution': { executeBotOrInline: async () => ({ response: 'draft' }) },
  };
  const origLoad = Module._load;
  Module._load = function patched(request, parent, isMain) {
    if (Object.prototype.hasOwnProperty.call(stubs, request)) return stubs[request];
    return origLoad.call(this, request, parent, isMain);
  };
  try {
    const file = require.resolve(path.join(ROOT, 'routes', 'social-content-routes.js'));
    delete require.cache[file];
    const mod = require(file);
    mod.createSocialContentRoutes({ pool });
    return routes;
  } finally {
    Module._load = origLoad;
  }
}

async function call(routes, key, { sub = 'person-a', query = {}, params = {}, body = {} } = {}) {
  const headers = {};
  const sent = { statusCode: 200, body: undefined, headers };
  const res = {
    headersSent: false,
    setHeader(k, v) { headers[String(k).toLowerCase()] = String(v); },
    status(code) { sent.statusCode = code; return res; },
    json(payload) { sent.body = payload; res.headersSent = true; return res; },
    send(payload) { sent.body = payload; res.headersSent = true; return res; },
  };
  const req = { query, params, body, oidc: sub ? { user: { sub } } : undefined };
  await routes[key](req, res);
  return sent;
}

const UUID_1 = '11111111-1111-4111-8111-111111111111';
const UUID_2 = '22222222-2222-4222-8222-222222222222';
const UUID_OTHER = '33333333-3333-4333-8333-333333333333';

const SEED_DRAFTS = [
  { draft_id: UUID_1, user_sub: 'person-a', topic: 'Rust kernels', take: 'Fast reload', draft: 'Shipped sub-second hotload.', target: 'linkedin', created_at: '2026-12-18T15:00:00.000Z' },
  { draft_id: UUID_2, user_sub: 'person-a', topic: '=Formula, "Topic"', take: '+Take', draft: 'Short X post on agents.', target: 'twitter', created_at: '2026-12-17T10:00:00.000Z' },
  { draft_id: UUID_OTHER, user_sub: 'person-b', topic: 'Private note', take: '', draft: 'Person B secret draft.', target: 'facebook', created_at: '2026-12-18T16:00:00.000Z' },
];

function makePool(seed) {
  const rows = seed.map((r) => ({ ...r }));
  return {
    rows,
    async query(sql, params = []) {
      const s = String(sql).trim();
      if (/^SELECT draft_id, topic, take, draft, target, created_at FROM social_content_drafts WHERE user_sub = \$1/i.test(s)) {
        return { rows: rows.filter((r) => r.user_sub === params[0]) };
      }
      if (/^DELETE FROM social_content_drafts WHERE draft_id = \$1 AND user_sub = \$2/i.test(s)) {
        const idx = rows.findIndex((r) => r.draft_id === params[0] && r.user_sub === params[1]);
        if (idx < 0) return { rows: [] };
        const [removed] = rows.splice(idx, 1);
        return { rows: [{ draft_id: removed.draft_id }] };
      }
      return { rows: [] };
    },
  };
}

test('parseDraftFilters, filterDrafts, summarizeDrafts, and draftsToCsv validate and neutralize formulas', () => {
  assert.deepEqual(parseDraftFilters({}), { target: 'all', q: '' });
  assert.deepEqual(parseDraftFilters({ target: 'twitter', q: '  agents  ' }), { target: 'twitter', q: 'agents' });
  assert.throws(() => parseDraftFilters({ target: 'mastodon' }), /invalid_target/);
  assert.throws(() => parseDraftFilters({ target: ['linkedin'] }), /invalid_target/);
  assert.throws(() => parseDraftFilters({ q: ['agents'] }), /invalid_q/);

  const personA = SEED_DRAFTS.filter((r) => r.user_sub === 'person-a');
  assert.deepEqual(summarizeDrafts(personA), {
    totalDrafts: 2,
    byTarget: { linkedin: 1, twitter: 1, facebook: 0, unset: 0 },
    latestCreatedAt: '2026-12-18T15:00:00.000Z',
  });
  assert.equal(filterDrafts(personA, { target: 'twitter', q: 'agents' }).length, 1);
  assert.equal(csvCell('=SUM(A1)'), "'=SUM(A1)");
  assert.equal(csvCell('+1'), "'+1");
  assert.equal(csvCell('-1'), "'-1");
  assert.equal(csvCell('@cmd'), "'@cmd");
  const csv = draftsToCsv([personA[1]]);
  assert.match(csv, /^draft_id,created_at,network,topic,take,draft\r\n/);
  assert.match(csv, /"'=Formula, ""Topic""",'\+Take,Short X post on agents\./);
});

test('compiled GET /drafts/summary, /export.csv, /export.json, and DELETE /drafts/:draftId enforce auth, owner isolation, redaction, and headers', async () => {
  const pool = makePool(SEED_DRAFTS);
  const routes = loadContentRoutes(pool);

  for (const key of ['GET /drafts/summary', 'GET /drafts/export.csv', 'GET /drafts/export.json', 'DELETE /drafts/:draftId']) {
    const unauth = await call(routes, key, { sub: null, params: { draftId: UUID_1 } });
    assert.equal(unauth.statusCode, 401, `${key} rejects unauthenticated callers`);
  }

  const badTarget = await call(routes, 'GET /drafts/summary', { query: { target: 'threads' } });
  assert.equal(badTarget.statusCode, 400);

  const sum = await call(routes, 'GET /drafts/summary', { sub: 'person-a', query: { target: 'linkedin' } });
  assert.equal(sum.statusCode, 200);
  assert.equal(sum.headers['cache-control'], 'private, no-store');
  assert.equal(sum.headers['x-content-type-options'], 'nosniff');
  assert.equal(sum.body.summary.totalDrafts, 2);
  assert.equal(sum.body.drafts.length, 1);
  assert.doesNotMatch(JSON.stringify(sum.body), /Person B secret draft/);

  const csvRes = await call(routes, 'GET /drafts/export.csv', { sub: 'person-a', query: { target: 'twitter' } });
  assert.equal(csvRes.statusCode, 200);
  assert.equal(csvRes.headers['cache-control'], 'private, no-store');
  assert.equal(csvRes.headers['x-content-type-options'], 'nosniff');
  assert.match(csvRes.headers['content-type'] || '', /^text\/csv/i);
  assert.equal(csvRes.headers['content-disposition'], 'attachment; filename="social-saved-drafts.csv"');
  assert.match(csvRes.body, /"'=Formula, ""Topic"""/);
  assert.doesNotMatch(csvRes.body, /Rust kernels/);
  assert.doesNotMatch(csvRes.body, /Person B secret draft/);

  const jsonRes = await call(routes, 'GET /drafts/export.json', { sub: 'person-a', query: { target: 'twitter' } });
  assert.equal(jsonRes.statusCode, 200);
  assert.equal(jsonRes.headers['cache-control'], 'private, no-store');
  assert.equal(jsonRes.headers['x-content-type-options'], 'nosniff');
  assert.match(jsonRes.headers['content-type'] || '', /^application\/json/i);
  assert.equal(jsonRes.headers['content-disposition'], 'attachment; filename="social-saved-drafts.json"');
  assert.doesNotMatch(jsonRes.body, /person-a|person-b|Person B secret draft/);
  const parsed = JSON.parse(jsonRes.body);
  assert.equal(parsed.filteredSummary.totalDrafts, 1);
  assert.equal(parsed.drafts[0].network, 'twitter');
  assert.deepEqual(Object.keys(sanitizeDraftForExport(SEED_DRAFTS[0])).sort(), ['createdAt', 'draft', 'draftId', 'network', 'take', 'topic']);
  assert.equal(draftsToExportPayload(SEED_DRAFTS.slice(0, 1), SEED_DRAFTS.slice(0, 1), { target: 'all', q: '' }, '2026-12-19T00:00:00.000Z').exportedAt, '2026-12-19T00:00:00.000Z');

  const badId = await call(routes, 'DELETE /drafts/:draftId', { sub: 'person-a', params: { draftId: 'not-a-uuid' } });
  assert.equal(badId.statusCode, 400);

  const foreignDel = await call(routes, 'DELETE /drafts/:draftId', { sub: 'person-a', params: { draftId: UUID_OTHER } });
  assert.equal(foreignDel.statusCode, 404, 'cannot delete another user draft');

  const okDel = await call(routes, 'DELETE /drafts/:draftId', { sub: 'person-a', params: { draftId: UUID_1 } });
  assert.equal(okDel.statusCode, 200);
  assert.deepEqual(okDel.body, { ok: true, draftId: UUID_1 });
  assert.equal(pool.rows.filter((r) => r.user_sub === 'person-a').length, 1);
});

test('social/authorization.yaml binds all new draft summary, CSV/JSON export, and delete routes explicitly within 256 cap', () => {
  const authz = fs.readFileSync(path.join(ROOT, 'authorization.yaml'), 'utf8');
  assert.match(authz, /method: GET, path: \/api\/social\/content\/drafts\/summary, allOf: \[app\.open\]/);
  assert.match(authz, /method: HEAD, path: \/api\/social\/content\/drafts\/summary, allOf: \[app\.open\]/);
  assert.match(authz, /method: GET, path: \/api\/social\/content\/drafts\/export\.csv, allOf: \[app\.open\]/);
  assert.match(authz, /method: HEAD, path: \/api\/social\/content\/drafts\/export\.csv, allOf: \[app\.open\]/);
  assert.match(authz, /method: GET, path: \/api\/social\/content\/drafts\/export\.json, allOf: \[app\.open\]/);
  assert.match(authz, /method: HEAD, path: \/api\/social\/content\/drafts\/export\.json, allOf: \[app\.open\]/);
  assert.match(authz, /method: DELETE, path: \/api\/social\/content\/drafts\/:draftId, allOf: \[content\.write\]/);
  const httpCount = (authz.match(/method:\s*(GET|HEAD|POST|PUT|PATCH|DELETE)/g) || []).length;
  assert.ok(httpCount <= 256, `social bindings.http (${httpCount}) must stay <= 256`);
});
