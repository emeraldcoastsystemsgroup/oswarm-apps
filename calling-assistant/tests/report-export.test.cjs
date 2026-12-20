'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');

const PKG = path.resolve(__dirname, '..');
const exportMod = require(path.join(PKG, 'routes', 'report-export.js'));

function makeRouter() {
  const routes = {};
  const add = (m) => (p, ...h) => { routes[`${m} ${p}`] = h.flat().at(-1); return router; };
  const router = { routes, use: () => router, get: add('GET'), post: add('POST'), put: add('PUT'), delete: add('DELETE') };
  return router;
}

function loadCallingRoutes() {
  const stubs = {
    express: { Router: makeRouter, json: () => (_req, _res, next) => next(), raw: () => (_req, _res, next) => next() },
    '@/app/routes/connector-account-operations': { getValidAccessToken: async () => null },
    '@/app/routes/connector-tenancy': { getUserTenantIds: async () => [] },
    '@/features/voice/services/voice-service': { VoiceService: class { transcribeAudio() { return Promise.resolve(''); } } },
    '@/features/voice-providers': { getSTTProviderRegistry: () => ({ get: () => ({ getStatus: async () => ({ configured: false }) }) }) },
    '@/shared/services/database/request-identity': { runWithSystemIdentity: (fn) => fn(), runWithRequestIdentity: (_id, fn) => fn() },
  };
  const orig = Module._load;
  Module._load = function (req, ...rest) {
    if (Object.prototype.hasOwnProperty.call(stubs, req)) return stubs[req];
    return orig.call(this, req, ...rest);
  };
  try {
    return require(path.join(PKG, 'routes', 'routes.js'));
  } finally {
    Module._load = orig;
  }
}

const callingRoutes = loadCallingRoutes();

function makeRes() {
  return {
    statusCode: 200,
    headers: {},
    headersSent: false,
    setHeader(k, v) { this.headers[k] = v; },
    status(n) { this.statusCode = n; return this; },
    json(b) { this.body = b; this.headersSent = true; return this; },
    send(b) { this.sent = b; this.headersSent = true; return this; },
  };
}

test('parseTaskFilters, filterCallRuns, summarizeCallRuns, and callRunsToCsv validate inputs and neutralize formulas', () => {
  assert.deepEqual(exportMod.parseTaskFilters({}), { ok: true, filters: { status: 'all', q: '' } });
  assert.deepEqual(exportMod.parseTaskFilters({ status: 'FAILED', q: '  handoff  ' }), {
    ok: true,
    filters: { status: 'failed', q: 'handoff' },
  });
  assert.equal(exportMod.parseTaskFilters({ status: 'bogus' }).ok, false);

  const runs = [
    { id: 'run-1', status: 'completed', outcome: '=handoff_ok, "verified"', created_at: '2026-12-19T12:00:00Z' },
    { id: 'run-2', status: 'failed', outcome: '+carrier_busy', created_at: '2026-12-19T11:00:00Z' },
    { id: 'run-3', status: 'cancelled', outcome: '-owner_cancel', created_at: '2026-12-19T10:00:00Z' },
  ];
  const filtered = exportMod.filterCallRuns(runs, { status: 'completed', q: 'handoff' });
  assert.equal(filtered.length, 1);

  const summary = exportMod.summarizeCallRuns(runs, filtered);
  assert.equal(summary.total, 3);
  assert.equal(summary.matched, 1);
  assert.equal(summary.byStatus.completed, 1);
  assert.equal(summary.byStatus.failed, 1);
  assert.equal(summary.byStatus.cancelled, 1);
  assert.equal(summary.lastCreatedAt, '2026-12-19T12:00:00Z');

  const csv = exportMod.callRunsToCsv(runs);
  assert.ok(csv.includes('run-1,completed,"\'=handoff_ok, ""verified""",2026-12-19T12:00:00Z'));
  assert.ok(csv.includes("run-2,failed,'+carrier_busy,2026-12-19T11:00:00Z"));
  assert.ok(csv.includes("run-3,cancelled,'-owner_cancel,2026-12-19T10:00:00Z"));
});

test('mounted GET /reports/summary and GET /reports/export.csv enforce owner+issuer scoping, filters, and attachment headers', async () => {
  const byOwner = {
    'alice|https://issuer.test': [
      { id: 'run-a1', status: 'completed', outcome: '=handoff_completed', created_at: '2026-12-19T12:00:00Z' },
      { id: 'run-a2', status: 'failed', outcome: 'no_answer', created_at: '2026-12-19T11:00:00Z' },
    ],
    'bob|https://issuer.test': [
      { id: 'run-b1', status: 'completed', outcome: 'bob_private_call', created_at: '2026-12-19T10:00:00Z' },
    ],
  };
  let currentActor = { sub: 'alice', issuer: 'https://issuer.test', isActive: true };
  const ctx = {
    appPackageDir: PKG,
    authorization: {
      currentActor: () => currentActor,
      registerResource() {},
    },
    tools: { register() {} },
    pool: {
      async query(sql, params) {
        assert.match(sql, /WHERE owner_sub=\$1 AND owner_issuer=\$2/i);
        return { rows: byOwner[`${params[0]}|${params[1]}`] || [] };
      },
    },
  };
  const router = callingRoutes.createCallingRoutes(ctx);

  // Unauthenticated actor -> 401.
  currentActor = null;
  const r401 = makeRes();
  await router.routes['GET /reports/summary']({ query: {} }, r401, () => {});
  assert.equal(r401.statusCode, 401);
  assert.equal(r401.body.error, 'signed_in_owner_required');

  // Invalid status -> 400.
  currentActor = { sub: 'alice', issuer: 'https://issuer.test', isActive: true };
  const r400 = makeRes();
  await router.routes['GET /reports/summary']({ query: { status: 'bogus' } }, r400, () => {});
  assert.equal(r400.statusCode, 400);

  // Owner-scoped summary.
  const sumRes = makeRes();
  await router.routes['GET /reports/summary']({ query: { status: 'completed' } }, sumRes, () => {});
  assert.equal(sumRes.statusCode, 200);
  assert.equal(sumRes.body.summary.total, 2);
  assert.equal(sumRes.body.summary.matched, 1);
  assert.deepEqual(sumRes.body.tasks.map((t) => t.id), ['run-a1']);

  // Formula-safe CSV export scoped to alice only (never bob's runs).
  const csvRes = makeRes();
  await router.routes['GET /reports/export.csv']({ query: { q: 'handoff' } }, csvRes, () => {});
  assert.equal(csvRes.statusCode, 200);
  assert.equal(csvRes.headers['Content-Type'], 'text/csv; charset=utf-8');
  assert.equal(csvRes.headers['Content-Disposition'], 'attachment; filename="calling-reports.csv"');
  assert.equal(csvRes.headers['X-Content-Type-Options'], 'nosniff');
  assert.match(csvRes.sent, /run-a1,completed,'=handoff_completed,/);
  assert.doesNotMatch(csvRes.sent, /bob_private_call/);
});

test('calling-assistant/authorization.yaml binds GET/HEAD /reports/summary and /reports/export.csv explicitly to calling.read', () => {
  const text = fs.readFileSync(path.join(PKG, 'authorization.yaml'), 'utf8');
  for (const [method, p] of [
    ['GET', '/reports/summary'],
    ['HEAD', '/reports/summary'],
    ['GET', '/reports/export.csv'],
    ['HEAD', '/reports/export.csv'],
  ]) {
    const rx = new RegExp(`method:\\s*${method},\\s*path:\\s*${p.replace('.', '\\.')},\\s*allOf:\\s*\\[calling\\.read\\]`);
    assert.match(text, rx, `authorization.yaml binds ${method} ${p}`);
  }
});
