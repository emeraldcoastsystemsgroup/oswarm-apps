/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Add behaviour tests on disposable PostgreSQL for finance-dismiss-bill (POST /api/finance/bills/:billId/dismiss), finance-bill-skip (POST /api/finance/bills/events/:eventId/skip), and finance-bill-unpaid (POST /api/finance/bills/events/:eventId/unpaid): success transitions, 409 non-proposed refusal, cross-owner 404 isolation, and 401 unauthenticated refusal.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PKG, ROUTES, database, ledgerRoutes, requireWith, call, day, recentCsv, importStatement } = require('./ledger.fixture.cjs');

const quiet = { createChildLogger: () => ({ error() {}, info() {}, warn() {}, debug() {} }) };

function billRoutes(pool) {
  const handlers = {};
  const router = {
    get: (r, ...c) => { handlers[`GET ${r}`] = c[c.length - 1]; },
    post: (r, ...c) => { handlers[`POST ${r}`] = c[c.length - 1]; },
  };
  requireWith(path.join(ROUTES, 'finance-bills.js'), {
    express: { Router: () => router },
    '@/shared/logger': quiet,
  }).createFinanceBillsRoutes({ pool, appPackageDir: PKG });
  return handlers;
}

const STATEMENT = recentCsv([
  [1, 'Harbor Electric', '-95.00'],
  [29, 'Harbor Electric', '-97.50'],
  [57, 'Harbor Electric', '-94.25'],
], '2400.00');

test('manifest declares finance-dismiss-bill, finance-bill-skip, and finance-bill-unpaid with their routes', () => {
  const manifest = fs.readFileSync(path.join(PKG, 'oshal-app.yaml'), 'utf8');
  assert.match(manifest, /name:\s*finance-dismiss-bill\b/);
  assert.match(manifest, /apiEndpoint:\s*["']?POST \/api\/finance\/bills\/\{input\.billId\}\/dismiss\b/);
  assert.match(manifest, /name:\s*finance-bill-skip\b/);
  assert.match(manifest, /apiEndpoint:\s*["']?POST \/api\/finance\/bills\/events\/\{input\.eventId\}\/skip\b/);
  assert.match(manifest, /name:\s*finance-bill-unpaid\b/);
  assert.match(manifest, /apiEndpoint:\s*["']?POST \/api\/finance\/bills\/events\/\{input\.eventId\}\/unpaid\b/);
});

test('POST /:billId/dismiss dismisses a proposed bill, refuses non-proposed bills with 409, and isolates other owners and anonymous callers', async (t) => {
  const pool = await database(t);
  const routes = billRoutes(pool);
  await importStatement(ledgerRoutes(pool), 'alice', {
    fileName: 'electric.csv',
    text: STATEMENT,
    newAccount: { name: 'Checking', institution: 'Harbor Bank', type: 'depository' },
  });
  const listed = (await call(routes['GET /'], 'alice')).body;
  assert.equal(listed.proposals.length, 1);
  const billId = listed.proposals[0].billId;

  const anon = await call(routes['POST /:billId/dismiss'], null, { params: { billId }, body: {} });
  assert.equal(anon.statusCode, 401);

  const foreign = await call(routes['POST /:billId/dismiss'], 'bob', { params: { billId }, body: {} });
  assert.equal(foreign.statusCode, 404);

  const dismissed = await call(routes['POST /:billId/dismiss'], 'alice', { params: { billId }, body: {} });
  assert.equal(dismissed.statusCode, 200, JSON.stringify(dismissed.body));
  assert.equal(dismissed.body.bill.state, 'dismissed');
  assert.equal((await call(routes['GET /'], 'alice')).body.proposals.length, 0);

  const again = await call(routes['POST /:billId/dismiss'], 'alice', { params: { billId }, body: {} });
  assert.equal(again.statusCode, 409);
  assert.equal(again.body.error, 'already_answered');
});

test('POST /events/:eventId/skip and /unpaid transition due events and enforce ownership and auth refusals', async (t) => {
  const pool = await database(t);
  const routes = billRoutes(pool);
  const created = await call(routes['POST /'], 'alice', {
    body: { payee: 'Cedar Water', amountCents: 6800, nextDue: day(3), cadence: 'monthly' },
  });
  assert.equal(created.statusCode, 200, JSON.stringify(created.body));
  const before = (await call(routes['GET /'], 'alice')).body;
  const dueEvents = [...before.overdue, ...before.week, ...before.later];
  assert.ok(dueEvents.length >= 1, 'confirmed bill has at least one due event');
  const eventId = dueEvents[0].eventId;

  assert.equal((await call(routes['POST /events/:eventId/skip'], null, { params: { eventId }, body: {} })).statusCode, 401);
  assert.equal((await call(routes['POST /events/:eventId/skip'], 'bob', { params: { eventId }, body: {} })).statusCode, 404);

  const skipped = await call(routes['POST /events/:eventId/skip'], 'alice', { params: { eventId }, body: {} });
  assert.equal(skipped.statusCode, 200, JSON.stringify(skipped.body));
  assert.equal(skipped.body.due.state, 'skipped');
  assert.equal(skipped.body.note, null);

  assert.equal((await call(routes['POST /events/:eventId/unpaid'], null, { params: { eventId }, body: {} })).statusCode, 401);
  assert.equal((await call(routes['POST /events/:eventId/unpaid'], 'bob', { params: { eventId }, body: {} })).statusCode, 404);

  const restored = await call(routes['POST /events/:eventId/unpaid'], 'alice', { params: { eventId }, body: {} });
  assert.equal(restored.statusCode, 200, JSON.stringify(restored.body));
  assert.equal(restored.body.due.state, 'due');
  const after = (await call(routes['GET /'], 'alice')).body;
  assert.ok([...after.overdue, ...after.week, ...after.later].some((e) => e.eventId === eventId));
});
