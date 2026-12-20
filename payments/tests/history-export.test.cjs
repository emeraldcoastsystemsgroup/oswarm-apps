'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const path = require('node:path');

const PKG = path.resolve(__dirname, '..');
const exportMod = require(path.join(PKG, 'routes', 'history-export.js'));

function makeRouter() {
  const routes = {};
  const add = (m) => (p, ...h) => { routes[`${m} ${p}`] = h.flat().at(-1); return router; };
  const router = { routes, use: () => router, get: add('GET'), post: add('POST'), put: add('PUT'), delete: add('DELETE') };
  return router;
}

function loadPaymentsRoutes() {
  const stubs = {
    express: { Router: makeRouter },
    '@/shared/logger': { createChildLogger: () => ({ error() {}, info() {}, warn() {} }) },
    '@/shared/services/database': {
      buildOwnerRlsPolicyStatements: () => [],
      runRuntimeSchemaBootstrap: async () => undefined,
    },
    '@/features/payments': { getMerchantAdapter: () => null, listMerchantProviders: () => [] },
    '@/app/routes/connectors-routes': { getValidAccessToken: async () => null },
    '@/app/routes/connector-tenancy': { accessibleConnections: async () => [] },
    '@/shared/security/explicit-write-confirmation': {
      confirmationRequiredPayload: () => ({}),
      hasExplicitWriteConfirmation: () => false,
    },
  };
  const orig = Module._load;
  Module._load = function (req, ...rest) {
    if (Object.prototype.hasOwnProperty.call(stubs, req)) return stubs[req];
    return orig.call(this, req, ...rest);
  };
  try {
    return require(path.join(PKG, 'routes', 'payments-routes.js'));
  } finally {
    Module._load = orig;
  }
}

const paymentsRoutes = loadPaymentsRoutes();

function makeRes() {
  return {
    statusCode: 200,
    headers: {},
    setHeader(k, v) { this.headers[k] = v; },
    status(n) { this.statusCode = n; return this; },
    json(b) { this.body = b; return this; },
    send(b) { this.sent = b; return this; },
  };
}

test('parseHistoryFilters, filterPaymentHistory, summarizePaymentHistory, and paymentHistoryToCsv validate and neutralize formulas', () => {
  assert.deepEqual(exportMod.parseHistoryFilters({}), {
    ok: true,
    filters: { provider: 'all', mode: 'all', status: 'all', q: '' },
  });
  assert.equal(exportMod.parseHistoryFilters({ provider: 'venmo' }).ok, false);
  assert.equal(exportMod.parseHistoryFilters({ mode: 'sandbox' }).ok, false);

  const charges = [
    { charge_id: 'ch-live-1', provider: 'stripe', amount_cents: 15000, currency: 'usd', note: '=SUM(A1:A2) Retainer, "Q4"', status: 'paid', test_mode: false, created_at: '2026-12-19T12:00:00Z' },
    { charge_id: 'ch-test-2', provider: 'square', amount_cents: 2500, currency: 'USD', note: '+Test card check', status: 'COMPLETED', test_mode: true, created_at: '2026-12-19T11:00:00Z' },
    { charge_id: 'ch-fail-3', provider: 'paypal', amount_cents: 4500, currency: 'USD', note: '-Canceled invoice', status: 'failed', test_mode: false, created_at: '2026-12-19T10:00:00Z' },
  ];
  const liveStripe = exportMod.filterPaymentHistory(charges, { provider: 'stripe', mode: 'live', status: 'paid', q: 'retainer' });
  assert.equal(liveStripe.length, 1);

  const summary = exportMod.summarizePaymentHistory(charges, liveStripe);
  assert.equal(summary.totalCharges, 3);
  assert.equal(summary.matchedCharges, 1);
  assert.equal(summary.liveCount, 2);
  assert.equal(summary.testCount, 1);
  assert.equal(summary.liveCompletedCents, 15000);
  assert.equal(summary.matchedAmountCents, 15000);
  assert.deepEqual(summary.byProvider, { stripe: 1, square: 1, paypal: 1, other: 0 });

  const csv = exportMod.paymentHistoryToCsv(charges);
  assert.ok(csv.includes('ch-live-1,stripe,live,15000,150.00,USD,paid,"\'=SUM(A1:A2) Retainer, ""Q4""",2026-12-19T12:00:00Z'));
  assert.ok(csv.includes("ch-test-2,square,test,2500,25.00,USD,COMPLETED,'+Test card check,2026-12-19T11:00:00Z"));
  assert.ok(csv.includes("ch-fail-3,paypal,live,4500,45.00,USD,failed,'-Canceled invoice,2026-12-19T10:00:00Z"));
});

test('compiled GET /history/summary and GET /history/export.csv enforce auth, owner SQL scoping, filters, and attachment headers', async () => {
  const byOwner = {
    alice: [
      { charge_id: 'ch-a1', provider: 'stripe', amount_cents: 12500, currency: 'usd', note: '=Consulting fee', status: 'paid', test_mode: false, created_at: '2026-12-19T12:00:00Z' },
      { charge_id: 'ch-a2', provider: 'stripe', amount_cents: 500, currency: 'usd', note: 'Sandbox check', status: 'paid', test_mode: true, created_at: '2026-12-19T11:00:00Z' },
    ],
    bob: [
      { charge_id: 'ch-b1', provider: 'square', amount_cents: 9900, currency: 'USD', note: 'Bob private order', status: 'COMPLETED', test_mode: false, created_at: '2026-12-19T10:00:00Z' },
    ],
  };
  let failDb = false;
  const ctx = {
    appPackageDir: PKG,
    pool: {
      async query(sql, params) {
        if (failDb) throw new Error('db down');
        assert.match(sql, /WHERE user_sub = \$1/i);
        return { rows: byOwner[params[0]] || [] };
      },
    },
  };
  const router = paymentsRoutes.createPaymentsRoutes(ctx);
  const req = (sub, query = {}) => ({ oidc: sub ? { user: { sub } } : undefined, query });

  const r401a = makeRes();
  await router.routes['GET /history/summary'](req(null), r401a);
  assert.equal(r401a.statusCode, 401);
  const r401b = makeRes();
  await router.routes['GET /history/export.csv'](req(null), r401b);
  assert.equal(r401b.statusCode, 401);

  const r400 = makeRes();
  await router.routes['GET /history/summary'](req('alice', { mode: 'invalid' }), r400);
  assert.equal(r400.statusCode, 400);

  const sumRes = makeRes();
  await router.routes['GET /history/summary'](req('alice', { mode: 'live', provider: 'stripe' }), sumRes);
  assert.equal(sumRes.statusCode, 200);
  assert.equal(sumRes.headers['Cache-Control'], 'no-store');
  assert.equal(sumRes.body.summary.totalCharges, 2);
  assert.equal(sumRes.body.summary.matchedCharges, 1);
  assert.equal(sumRes.body.summary.liveCompletedCents, 12500);
  assert.deepEqual(sumRes.body.charges.map((c) => c.charge_id), ['ch-a1']);

  const csvRes = makeRes();
  await router.routes['GET /history/export.csv'](req('alice', { q: 'consulting' }), csvRes);
  assert.equal(csvRes.statusCode, 200);
  assert.equal(csvRes.headers['Content-Type'], 'text/csv; charset=utf-8');
  assert.equal(csvRes.headers['Content-Disposition'], 'attachment; filename="payments-history.csv"');
  assert.equal(csvRes.headers['Cache-Control'], 'no-store');
  assert.equal(csvRes.headers['X-Content-Type-Options'], 'nosniff');
  assert.match(csvRes.sent, /ch-a1,stripe,live,12500,125\.00,USD,paid,'=Consulting fee,/);
  assert.doesNotMatch(csvRes.sent, /Bob private order/);

  failDb = true;
  const r500 = makeRes();
  await router.routes['GET /history/export.csv'](req('alice'), r500);
  assert.equal(r500.statusCode, 500);
});
