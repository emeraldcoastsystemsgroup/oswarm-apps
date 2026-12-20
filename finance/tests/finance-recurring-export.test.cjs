'use strict';

const assert = require('node:assert/strict');
const http = require('node:http');
const Module = require('node:module');
const path = require('node:path');
const test = require('node:test');

const PKG = path.resolve(__dirname, '..');
const TOOLCHAIN = process.env.STORE_CI_TOOLCHAIN || path.join(PKG, '..', 'scripts', 'toolchain', 'node_modules');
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
      recurring: require(path.join(PKG, 'routes/finance-recurring.js')),
    };
  } finally {
    Module._load = orig;
  }
}

test('recurringToCsv neutralizes spreadsheet formulas, formats integer cents exactly, and never fabricates missing currency', () => {
  const { csv } = loadFinanceModules();
  const out = csv.recurringToCsv([
    {
      payee: '=CMD("calc")',
      cadence: 'monthly',
      amount: { value: 1999, currency: 'USD' },
      perYear: { value: 23988, currency: 'USD' },
      lastDate: '2026-12-01',
      nextDate: '2027-01-01',
      isNew: false,
      priceWentUp: true,
      hasBill: false,
      review: { answer: 'cancel', answeredOn: '2026-12-10' },
      chargedAgain: null,
    },
    {
      payee: 'Cloud Storage, Inc.',
      cadence: 'yearly',
      amount: { value: 9900, currency: '' },
      perYear: { value: 9900, currency: '' },
      lastDate: '2026-06-15',
      nextDate: '2027-06-15',
      isNew: true,
      priceWentUp: false,
      hasBill: true,
      review: null,
      chargedAgain: null,
    },
  ]);
  const lines = out.trim().split('\r\n');
  assert.equal(lines[0], 'payee,cadence,amount,per_year,currency,last_date,next_date,status,is_new,price_went_up,has_bill,charged_again');
  assert.equal(lines[1], `"'=CMD(""calc"")",monthly,19.99,239.88,USD,2026-12-01,2027-01-01,cancel,no,yes,no,`);
  assert.equal(lines[2], `"Cloud Storage, Inc.",yearly,99.00,99.00,,2026-06-15,2027-06-15,unreviewed,yes,no,yes,`);
});

test('GET /api/finance/recurring and /export.csv return cancelSavings, formula-safe RFC 4180 CSV, and enforce 401/owner scoping', async (t) => {
  const { recurring } = loadFinanceModules();
  const txRows = [
    { txn_id: 't1', user_sub: 'alice', book_id: 'home', account_id: 'a1', month: '2026-09', txn_date: '2026-09-15', amount_cents: 1599, currency: 'USD', direction: 'out', description: '=Streaming Co', merchant: '=Streaming Co', category: 'subscriptions', category_source: 'rule', source: 'csv', source_label: 'Checking', source_ref: '', posture: 'confirmed', review: 'reviewed', flags: [], note: '', import_id: '', matched_bill_id: '', matched_invoice_id: '', created_at: '2026-09-15T00:00:00Z', updated_at: '2026-09-15T00:00:00Z' },
    { txn_id: 't2', user_sub: 'alice', book_id: 'home', account_id: 'a1', month: '2026-10', txn_date: '2026-10-15', amount_cents: 1599, currency: 'USD', direction: 'out', description: '=Streaming Co', merchant: '=Streaming Co', category: 'subscriptions', category_source: 'rule', source: 'csv', source_label: 'Checking', source_ref: '', posture: 'confirmed', review: 'reviewed', flags: [], note: '', import_id: '', matched_bill_id: '', matched_invoice_id: '', created_at: '2026-10-15T00:00:00Z', updated_at: '2026-10-15T00:00:00Z' },
    { txn_id: 't3', user_sub: 'alice', book_id: 'home', account_id: 'a1', month: '2026-11', txn_date: '2026-11-15', amount_cents: 1599, currency: 'USD', direction: 'out', description: '=Streaming Co', merchant: '=Streaming Co', category: 'subscriptions', category_source: 'rule', source: 'csv', source_label: 'Checking', source_ref: '', posture: 'confirmed', review: 'reviewed', flags: [], note: '', import_id: '', matched_bill_id: '', matched_invoice_id: '', created_at: '2026-11-15T00:00:00Z', updated_at: '2026-11-15T00:00:00Z' },
    { txn_id: 't4', user_sub: 'alice', book_id: 'home', account_id: 'a1', month: '2026-12', txn_date: '2026-12-15', amount_cents: 1599, currency: 'USD', direction: 'out', description: '=Streaming Co', merchant: '=Streaming Co', category: 'subscriptions', category_source: 'rule', source: 'csv', source_label: 'Checking', source_ref: '', posture: 'confirmed', review: 'reviewed', flags: [], note: '', import_id: '', matched_bill_id: '', matched_invoice_id: '', created_at: '2026-12-15T00:00:00Z', updated_at: '2026-12-15T00:00:00Z' },
  ];
  const reviewRows = [];
  const pool = {
    async query(sql, params) {
      if (sql.includes('FROM finance_transactions')) {
        return { rows: txRows.filter((r) => r.month === params[0] && r.user_sub === params[1]) };
      }
      if (sql.includes('FROM finance_recurring_reviews')) {
        return { rows: params[1] === 'alice' ? reviewRows : [] };
      }
      if (sql.includes('INSERT INTO finance_recurring_reviews')) {
        reviewRows.push({
          review_id: params[0], user_sub: params[1], book_id: params[2], series_key: params[3],
          payee: params[4], answer: params[5], answered_on: params[6], amount_cents: params[7],
          bill_id: params[8], created_at: params[9], updated_at: params[10],
        });
        return { rows: [] };
      }
      return { rows: [] };
    },
  };

  let caller = 'alice';
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { if (caller) req.oidc = { user: { sub: caller } }; next(); });
  app.use('/api/finance/recurring', recurring.createFinanceRecurringRoutes({ pool }));
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await new Promise((resolve) => server.close(resolve)); });
  const base = `http://127.0.0.1:${server.address().port}/api/finance/recurring`;

  // Before marking to cancel: cancelSavings is null
  const before = await (await fetch(`${base}?today=2026-12-19`)).json();
  assert.equal(before.items.length, 1);
  assert.equal(before.cancelSavings, null);

  // Mark to cancel
  const sid = before.items[0].seriesId;
  const marked = await fetch(`${base}/${encodeURIComponent(sid)}/answer`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ answer: 'cancel', today: '2026-12-19' }),
  });
  assert.equal(marked.status, 200);

  // After marking to cancel: exact integer cents savings ($15.99/mo, $191.88/yr)
  const after = await (await fetch(`${base}?today=2026-12-19`)).json();
  assert.equal(after.cancelSavings.count, 1);
  assert.equal(after.cancelSavings.monthly.cents, 1599);
  assert.equal(after.cancelSavings.yearly.cents, 19188);
  assert.equal(after.cancelSavings.yearly.currency, 'USD');

  // Export CSV returns attachment headers and neutralized formula cell
  const exp = await fetch(`${base}/export.csv?today=2026-12-19`);
  assert.equal(exp.status, 200);
  assert.match(exp.headers.get('content-type') || '', /^text\/csv/);
  assert.match(exp.headers.get('content-disposition') || '', /attachment; filename="finance-recurring-home-2026-12-19\.csv"/);
  assert.equal(exp.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(exp.headers.get('cache-control'), 'private, no-store');
  assert.equal(exp.headers.get('x-export-count'), '1');
  const csvText = await exp.text();
  assert.match(csvText, /'=Streaming Co,monthly,15\.99,191\.88,USD,/);
  assert.match(csvText, /,cancel,/);

  // Foreign user sees 0 rows
  caller = 'bob';
  const bobCsv = await fetch(`${base}/export.csv?today=2026-12-19`);
  assert.equal(bobCsv.status, 200);
  assert.equal(bobCsv.headers.get('x-export-count'), '0');

  // Unauthenticated returns 401
  caller = null;
  const unauth = await fetch(`${base}/export.csv?today=2026-12-19`);
  assert.equal(unauth.status, 401);
});
