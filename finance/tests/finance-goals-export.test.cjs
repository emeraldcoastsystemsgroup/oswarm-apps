'use strict';

const assert = require('node:assert/strict');
const http = require('node:http');
const Module = require('node:module');
const path = require('node:path');
const test = require('node:test');

const PKG = path.resolve(__dirname, '..');
const rawTc = process.env.STORE_CI_TOOLCHAIN || path.join(PKG, '..', 'scripts', 'toolchain', 'node_modules');
const TOOLCHAIN = require('node:fs').existsSync(path.join(rawTc, 'node_modules', 'express')) ? path.join(rawTc, 'node_modules') : rawTc;
const express = require(path.join(TOOLCHAIN, 'express'));

function loadFinanceModules() {
  const orig = Module._load;
  Module._load = function patched(req, parent, isMain) {
    if (req === '@/shared/logger') return { createChildLogger: () => ({ debug() {}, info() {}, warn() {}, error() {} }) };
    if (req === 'express') return express;
    return orig.call(this, req, parent, isMain);
  };
  try {
    return {
      csv: require(path.join(PKG, 'routes/finance-export-csv.js')),
      goals: require(path.join(PKG, 'routes/finance-goals.js')),
    };
  } finally {
    Module._load = orig;
  }
}

test('summarizeGoalsProgress & goalsToCsv enforce exact integer cents, formula neutralization, and mixed/missing currency honesty', () => {
  const { csv } = loadFinanceModules();
  const sample = [
    {
      goalId: 'g1', name: '=CMD("calc")', kind: 'save-up', state: 'open', targetDate: '2027-06-01', percent: 40, done: false,
      saved: { cents: 200050, currency: 'USD' }, target: { cents: 500000, currency: 'USD' },
      leftToTarget: { cents: 299950, currency: 'USD' }, monthly: { cents: 30000, currency: 'USD' },
      setAsideThisMonth: { cents: 30000, currency: 'USD' }, moves: [{ moveId: 'm1' }, { moveId: 'm2' }],
    },
    {
      goalId: 'g2', name: 'Auto Loan, Inc.', kind: 'pay-down', state: 'open', targetDate: '2027-12-01', percent: 100, done: true,
      saved: { cents: 150000, currency: 'USD' }, target: { cents: 150000, currency: 'USD' },
      leftToTarget: { cents: 0, currency: 'USD' }, monthly: { cents: 25000, currency: 'USD' },
      setAsideThisMonth: { cents: 25000, currency: 'USD' }, moves: [{ moveId: 'm3' }],
    },
  ];

  const sum = csv.summarizeGoalsProgress(sample, '2026-12-19');
  assert.equal(sum.currency, 'USD');
  assert.equal(sum.mixedCurrency, false);
  assert.equal(sum.totalCount, 2);
  assert.equal(sum.openCount, 2);
  assert.equal(sum.reachedCount, 1);
  assert.equal(sum.saved.cents, 350050);
  assert.equal(sum.saved.asOf, '2026-12-19');
  assert.equal(sum.target.cents, 650000);
  assert.equal(sum.leftToTarget.cents, 299950);
  assert.equal(sum.monthlyPlanned.cents, 55000);
  assert.equal(sum.setAsideThisMonth.cents, 55000);
  assert.equal(sum.overallPercent, 53);

  const mixed = csv.summarizeGoalsProgress([
    sample[0],
    { ...sample[1], saved: { cents: 150000, currency: 'EUR' } },
  ], '2026-12-19');
  assert.equal(mixed.mixedCurrency, true);
  assert.equal(mixed.currency, null);
  assert.equal(mixed.saved, null, 'mixed currencies must withhold monetary sums');
  assert.equal(mixed.totalCount, 2);

  const missingCur = csv.summarizeGoalsProgress([{ ...sample[0], saved: { cents: 5000, currency: '' } }], '2026-12-19');
  assert.equal(missingCur.mixedCurrency, true);
  assert.equal(missingCur.saved, null, 'missing currency must never fabricate USD');

  const out = csv.goalsToCsv([
    sample[0],
    { ...sample[1], saved: { cents: 150000, currency: '' } },
  ]);
  const lines = out.trim().split('\r\n');
  assert.equal(lines[0], 'name,kind,state,currency,saved,target,left_to_target,percent,monthly_plan,set_aside_this_month,target_date,reached,move_count');
  assert.equal(lines[1], `"'=CMD(""calc"")",save-up,open,USD,2000.50,5000.00,2999.50,40,300.00,300.00,2027-06-01,no,2`);
  assert.equal(lines[2], `"Auto Loan, Inc.",pay-down,open,,1500.00,1500.00,0.00,100,250.00,250.00,2027-12-01,yes,1`);

  const snap = csv.goalsSnapshotJson('home', '2026-12-19', { state: 'all', kind: 'all', q: null }, sample, sum, 'Recorded in Finance. No money moved.');
  assert.equal(snap.schemaVersion, 'finance.goals.v1');
  assert.doesNotMatch(JSON.stringify(snap), /user_sub|owner_sub|access_token/);
});

test('GET/HEAD /api/finance/goals{/summary,/export.csv,/export.json} enforce auth, scope-override 400, owner isolation, and headers', async (t) => {
  const { goals } = loadFinanceModules();
  const goalRows = [
    { goal_id: 'g1', user_sub: 'alice', book_id: 'home', name: '=Emergency Reserve', kind: 'save-up', target_cents: 600000, target_date: '2027-06-01', monthly_cents: 25000, currency: 'USD', account_id: '', sort_order: 0, source: 'typed', source_label: 'Typed by you', posture: 'typed', state: 'open', created_at: '2026-10-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z' },
    { goal_id: 'g2', user_sub: 'alice', book_id: 'home', name: 'Card Payoff', kind: 'pay-down', target_cents: 100000, target_date: '2027-03-01', monthly_cents: 10000, currency: 'USD', account_id: '', sort_order: 1, source: 'typed', source_label: 'Typed by you', posture: 'typed', state: 'closed', created_at: '2026-10-02T00:00:00Z', updated_at: '2026-12-02T00:00:00Z' },
  ];
  const moveRows = [
    { move_id: 'm1', user_sub: 'alice', book_id: 'home', goal_id: 'g1', month: '2026-12', move_date: '2026-12-10', amount_cents: 125025, direction: 'in', currency: 'USD', note: 'Paycheck', income_txn_id: '', source: 'typed', source_label: 'Typed by you', posture: 'typed', created_at: '2026-12-10T00:00:00Z' },
  ];
  const pool = {
    async query(sql, params) {
      if (sql.includes('FROM finance_goals')) return { rows: goalRows.filter((r) => r.book_id === params[0] && r.user_sub === params[1]) };
      if (sql.includes('FROM finance_goal_moves')) return { rows: moveRows.filter((r) => r.book_id === params[0] && r.user_sub === params[1]) };
      return { rows: [] };
    },
  };

  let caller = 'alice';
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { if (caller) req.oidc = { user: { sub: caller } }; next(); });
  app.use('/api/finance/goals', goals.createFinanceGoalsRoutes({ pool }));
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await new Promise((resolve) => server.close(resolve)); });
  const base = `http://127.0.0.1:${server.address().port}/api/finance/goals`;

  // Filtered summary
  const sumRes = await fetch(`${base}/summary?today=2026-12-19&state=open`);
  assert.equal(sumRes.status, 200);
  assert.equal(sumRes.headers.get('cache-control'), 'private, no-store');
  assert.equal(sumRes.headers.get('x-content-type-options'), 'nosniff');
  const sumBody = await sumRes.json();
  assert.equal(sumBody.totalMatched, 1);
  assert.equal(sumBody.summary.saved.cents, 125025);
  assert.equal(sumBody.summary.leftToTarget.cents, 474975);

  // Scope override & bad filters -> 400
  for (const q of ['user_sub=bob', 'owner_sub=bob', 'tenant_id=x', 'state=invalid', 'kind=invalid']) {
    const r = await fetch(`${base}/export.csv?today=2026-12-19&${q}`);
    assert.equal(r.status, 400, `query ${q} must return 400`);
  }

  // GET + HEAD CSV & JSON
  for (const [ext, mime] of [['csv', /^text\/csv/], ['json', /^application\/json/]]) {
    const head = await fetch(`${base}/export.${ext}?today=2026-12-19&kind=save-up`, { method: 'HEAD' });
    assert.equal(head.status, 200);
    assert.match(head.headers.get('content-type') || '', mime);
    assert.equal(head.headers.get('cache-control'), 'private, no-store');
    assert.equal(head.headers.get('x-content-type-options'), 'nosniff');
    assert.match(head.headers.get('content-disposition') || '', new RegExp(`attachment; filename="finance-goals-home-2026-12-19\\.${ext}"`));
    assert.equal(head.headers.get('x-export-count'), '1');
    assert.ok(Number(head.headers.get('content-length')) > 0);
    assert.equal(await head.text(), '');

    const getRes = await fetch(`${base}/export.${ext}?today=2026-12-19&kind=save-up`);
    assert.equal(getRes.status, 200);
    const body = await getRes.text();
    if (ext === 'csv') {
      assert.match(body, /'=Emergency Reserve,save-up,open,USD,1250\.25,6000\.00,4749\.75,/);
      assert.doesNotMatch(body, /Card Payoff/);
    } else {
      const parsed = JSON.parse(body);
      assert.equal(parsed.schemaVersion, 'finance.goals.v1');
      assert.equal(parsed.summary.saved.cents, 125025);
      assert.equal(parsed.goals.length, 1);
      assert.doesNotMatch(body, /alice|user_sub/);
    }
  }

  // Foreign user sees 0 rows
  caller = 'bob';
  const bobCsv = await fetch(`${base}/export.csv?today=2026-12-19`);
  assert.equal(bobCsv.status, 200);
  assert.equal(bobCsv.headers.get('x-export-count'), '0');

  // Unauthenticated -> 401 on GET and HEAD
  caller = null;
  for (const [method, suffix] of [['GET', '/summary'], ['HEAD', '/summary'], ['GET', '/export.csv'], ['HEAD', '/export.csv'], ['GET', '/export.json'], ['HEAD', '/export.json']]) {
    const r = await fetch(`${base}${suffix}`, { method });
    assert.equal(r.status, 401, `${method} ${suffix} must reject unauthenticated`);
  }
});
