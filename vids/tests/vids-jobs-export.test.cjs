'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');

const PKG = path.resolve(__dirname, '..');
const exportMod = require(path.join(PKG, 'routes', 'vids-jobs-export.js'));

function makeRouter() {
  const routes = {};
  const add = (m) => (p, ...h) => { routes[`${m} ${p}`] = h.flat().at(-1); return router; };
  const router = { routes, use: () => router, get: add('GET'), head: add('HEAD'), post: add('POST'), put: add('PUT'), delete: add('DELETE') };
  return router;
}

function loadVidsRoutes() {
  const stubs = {
    express: { Router: makeRouter },
    multer: Object.assign(() => ({ single: () => (_req, _res, next) => next() }), { diskStorage: (o) => o, MulterError: class extends Error {} }),
    '@/shared/logger': { createChildLogger: () => ({ debug() {}, info() {}, warn() {}, error() {} }) },
    '@/app/routes/remote-client-routes': {
      remoteClientRegistry: { listClients: () => [], enqueueTask: async () => ({ taskId: 't' }), getCompletedResult: async () => null },
    },
    '@/shared/middleware/authz': { getCaller: (req) => ({ sub: req.sub }), getTrustedServiceUserSub: () => null },
    '@/shared/middleware/trusted-service-user-identity': { requireTrustedServiceUserIdentity: (_req, _res, next) => next() },
    '@/shared/services/database/request-identity': { runWithRequestIdentity: (_id, fn) => fn() },
    '@/shared/middleware/multipart-identity': { preserveRequestIdentity: (h) => h },
  };
  const orig = Module._load;
  Module._load = function (req, ...rest) {
    if (Object.prototype.hasOwnProperty.call(stubs, req)) return stubs[req];
    return orig.call(this, req, ...rest);
  };
  try {
    return require(path.join(PKG, 'routes', 'vids-routes.js'));
  } finally {
    Module._load = orig;
  }
}

const vidsRoutes = loadVidsRoutes();

function makeRes() {
  return {
    statusCode: 200,
    headers: {},
    ended: false,
    setHeader(k, v) { this.headers[k] = v; },
    status(n) { this.statusCode = n; return this; },
    json(b) { this.body = b; return this; },
    send(b) { this.sent = b; return this; },
    end() { this.ended = true; return this; },
  };
}

test('parseJobFilters, filterVidsJobs, sortVidsJobs, summarizeVidsJobs, vidsJobsToCsv, and buildVidsJobsExportJson validate filters and neutralize formulas', () => {
  assert.deepEqual(exportMod.parseJobFilters({}), { ok: true, filters: { status: 'all', orientation: 'all', q: '', sort: 'newest' } });
  assert.deepEqual(exportMod.parseJobFilters({ status: 'DONE', orientation: 'portrait', sort: 'IDEA', q: '  harbor  ' }), {
    ok: true,
    filters: { status: 'done', orientation: 'Portrait', q: 'harbor', sort: 'idea' },
  });
  assert.equal(exportMod.parseJobFilters({ status: 'bogus' }).ok, false);
  assert.equal(exportMod.parseJobFilters({ orientation: 'ultrawide' }).ok, false);
  assert.equal(exportMod.parseJobFilters({ sort: 'drop_table' }).ok, false);
  assert.equal(exportMod.parseJobFilters({ userSub: 'bob' }).ok, false);
  assert.equal(exportMod.parseJobFilters({ status: ['done', 'failed'] }).ok, false);
  assert.equal(exportMod.parseJobFilters({ q: 'a'.repeat(121) }).ok, false);

  const jobs = [
    { job_id: '11111111-1111-4111-8111-111111111111', user_sub: 'secret-owner', status: 'done', idea: '=SUM(1,2) Harbor, "4K"', orientation: 'Landscape', insert_mode: 'Insert', client_id: 'w-1', created_at: '2026-12-19T12:00:00Z' },
    { job_id: '22222222-2222-4222-8222-222222222222', user_sub: 'secret-owner', status: 'failed', idea: '+Portrait promo', orientation: 'Portrait', insert_mode: 'brand', client_id: 'w-2', created_at: '2026-12-19T11:00:00Z' },
    { job_id: '33333333-3333-4333-8333-333333333333', user_sub: 'secret-owner', status: 'queued', idea: 'Square story', orientation: 'Square', insert_mode: 'story', client_id: 'w-1', created_at: '2026-12-19T10:00:00Z' },
  ];
  const filtered = exportMod.filterVidsJobs(jobs, { status: 'done', orientation: 'Landscape', q: 'harbor', sort: 'newest' });
  assert.equal(filtered.length, 1);
  assert.deepEqual(exportMod.sortVidsJobs(jobs, 'oldest').map((j) => j.job_id), [
    '33333333-3333-4333-8333-333333333333',
    '22222222-2222-4222-8222-222222222222',
    '11111111-1111-4111-8111-111111111111',
  ]);
  assert.deepEqual(exportMod.sortVidsJobs(jobs, 'status').map((j) => j.status), ['done', 'failed', 'queued']);

  const summary = exportMod.summarizeVidsJobs(jobs, filtered);
  assert.equal(summary.total, 3);
  assert.equal(summary.matched, 1);
  assert.deepEqual(summary.byStatus, { queued: 1, running: 0, done: 1, failed: 1, cancelled: 0 });
  assert.deepEqual(summary.byOrientation, { Landscape: 1, Portrait: 1, Square: 1, other: 0 });

  const csv = exportMod.vidsJobsToCsv(jobs);
  assert.ok(csv.includes('11111111-1111-4111-8111-111111111111,done,"\'=SUM(1,2) Harbor, ""4K""",Landscape,Insert,w-1,2026-12-19T12:00:00Z'));
  assert.ok(csv.includes("22222222-2222-4222-8222-222222222222,failed,'+Portrait promo,Portrait,brand,w-2,2026-12-19T11:00:00Z"));
  assert.equal(csv.includes('secret-owner'), false);

  const jsonPayload = exportMod.buildVidsJobsExportJson(jobs, filtered, { status: 'done', orientation: 'Landscape', q: 'harbor', sort: 'newest' }, '2026-12-19T13:00:00Z');
  assert.equal(JSON.stringify(jsonPayload).includes('secret-owner'), false);
  assert.equal(jsonPayload.summary.matched, 1);
  assert.equal(jsonPayload.jobs[0].jobId, '11111111-1111-4111-8111-111111111111');
});

test('compiled GET/HEAD /jobs/summary, /jobs/export.csv, and /jobs/export.json enforce auth, owner SQL scoping, filters, and attachment headers', async () => {
  const byOwner = {
    alice: [
      { job_id: '11111111-1111-4111-8111-111111111111', status: 'done', idea: '=Launch reel', orientation: 'Landscape', insert_mode: 'Insert', client_id: 'w-1', created_at: '2026-12-19T12:00:00Z' },
      { job_id: '22222222-2222-4222-8222-222222222222', status: 'cancelled', idea: 'Old draft', orientation: 'Portrait', insert_mode: 'Insert', client_id: 'w-1', created_at: '2026-12-19T11:00:00Z' },
    ],
    bob: [
      { job_id: '33333333-3333-4333-8333-333333333333', status: 'done', idea: 'Bob private clip', orientation: 'Square', insert_mode: 'Insert', client_id: 'w-9', created_at: '2026-12-19T10:00:00Z' },
    ],
  };
  let failDb = false;
  const queries = [];
  const ctx = {
    pool: {
      async query(sql, params) {
        queries.push({ sql, params });
        if (failDb) throw new Error('db down');
        assert.match(sql, /WHERE user_sub = \$1/i);
        return { rows: byOwner[params[0]] || [] };
      },
    },
  };
  const router = vidsRoutes.createVidsRoutes(ctx);

  const unauth1 = makeRes();
  await router.routes['GET /jobs/summary']({ sub: null, query: {} }, unauth1);
  assert.equal(unauth1.statusCode, 401);
  const unauth2 = makeRes();
  await router.routes['GET /jobs/export.csv']({ sub: null, query: {} }, unauth2);
  assert.equal(unauth2.statusCode, 401);
  const unauth3 = makeRes();
  await router.routes['GET /jobs/export.json']({ sub: null, query: {} }, unauth3);
  assert.equal(unauth3.statusCode, 401);

  const badFilter = makeRes();
  await router.routes['GET /jobs/summary']({ sub: 'alice', query: { status: 'invalid' } }, badFilter);
  assert.equal(badFilter.statusCode, 400);
  const badParam = makeRes();
  await router.routes['GET /jobs/export.json']({ sub: 'alice', query: { userSub: 'bob' } }, badParam);
  assert.equal(badParam.statusCode, 400);

  const sumRes = makeRes();
  await router.routes['GET /jobs/summary']({ sub: 'alice', query: { status: 'done' } }, sumRes);
  assert.equal(sumRes.statusCode, 200);
  assert.equal(sumRes.headers['Cache-Control'], 'private, no-store');
  assert.equal(sumRes.headers['X-Content-Type-Options'], 'nosniff');
  assert.equal(sumRes.body.summary.total, 2);
  assert.equal(sumRes.body.summary.matched, 1);
  assert.deepEqual(sumRes.body.jobs.map((j) => j.job_id), ['11111111-1111-4111-8111-111111111111']);

  const csvRes = makeRes();
  await router.routes['GET /jobs/export.csv']({ sub: 'alice', query: { q: 'launch' } }, csvRes);
  assert.equal(csvRes.statusCode, 200);
  assert.equal(csvRes.headers['Content-Type'], 'text/csv; charset=utf-8');
  assert.equal(csvRes.headers['Content-Disposition'], 'attachment; filename="vids-jobs.csv"');
  assert.equal(csvRes.headers['Cache-Control'], 'private, no-store');
  assert.equal(csvRes.headers['X-Content-Type-Options'], 'nosniff');
  assert.match(csvRes.sent, /'=Launch reel/);
  assert.doesNotMatch(csvRes.sent, /Bob private clip/);

  const jsonRes = makeRes();
  await router.routes['GET /jobs/export.json']({ sub: 'alice', query: { sort: 'oldest' } }, jsonRes);
  assert.equal(jsonRes.statusCode, 200);
  assert.equal(jsonRes.headers['Content-Type'], 'application/json; charset=utf-8');
  assert.equal(jsonRes.headers['Content-Disposition'], 'attachment; filename="vids-jobs.json"');
  assert.equal(jsonRes.headers['Cache-Control'], 'private, no-store');
  assert.equal(jsonRes.headers['X-Content-Type-Options'], 'nosniff');
  const parsedJson = JSON.parse(jsonRes.sent);
  assert.equal(parsedJson.summary.total, 2);
  assert.deepEqual(parsedJson.jobs.map((j) => j.jobId), [
    '22222222-2222-4222-8222-222222222222',
    '11111111-1111-4111-8111-111111111111',
  ]);
  assert.equal(jsonRes.sent.includes('Bob private clip'), false);
  assert.equal(jsonRes.sent.includes('"user_sub"'), false);

  for (const key of ['HEAD /jobs/summary', 'HEAD /jobs/export.csv', 'HEAD /jobs/export.json']) {
    const hRes = makeRes();
    await router.routes[key]({ method: 'HEAD', sub: 'alice', query: {} }, hRes);
    assert.equal(hRes.statusCode, 200, key);
    assert.equal(hRes.ended, true, `${key} ends without body`);
    assert.equal(hRes.headers['Cache-Control'], 'private, no-store', key);
    assert.equal(hRes.headers['X-Content-Type-Options'], 'nosniff', key);
  }

  failDb = true;
  const errRes = makeRes();
  await router.routes['GET /jobs/export.json']({ sub: 'alice', query: {} }, errRes);
  assert.equal(errRes.statusCode, 503);
});

test('vids/authorization.yaml binds GET/HEAD /jobs/summary, /jobs/export.csv, and /jobs/export.json explicitly to app.open + legacy.read', () => {
  const text = fs.readFileSync(path.join(PKG, 'authorization.yaml'), 'utf8');
  for (const [method, routePath] of [
    ['GET', '/jobs/summary'],
    ['HEAD', '/jobs/summary'],
    ['GET', '/jobs/export.csv'],
    ['HEAD', '/jobs/export.csv'],
    ['GET', '/jobs/export.json'],
    ['HEAD', '/jobs/export.json'],
  ]) {
    const pattern = new RegExp(`method:\\s*${method}\\s*\\n\\s*path:\\s*${routePath.replace('.', '\\.')}\\s*\\n\\s*allOf:\\s*\\n\\s*-\\s*app\\.open\\s*\\n\\s*-\\s*legacy\\.read`);
    assert.match(text, pattern, `authorization.yaml binds ${method} ${routePath}`);
  }
});
