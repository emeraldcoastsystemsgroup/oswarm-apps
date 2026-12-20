'use strict';

const assert = require('node:assert/strict');
const Module = require('node:module');
const path = require('node:path');
const test = require('node:test');

const PKG = path.resolve(__dirname, '..');
const { csvTextCell, formatSignedCents, transactionsToCsv } = require(path.join(PKG, 'routes/finance-export-csv.js'));

function loadFinanceLedgerRoutes() {
  const orig = Module._load;
  Module._load = function patched(req, ...rest) {
    if (req === '@/shared/logger') return { createChildLogger: () => ({ info() {}, warn() {}, error() {}, debug() {} }) };
    if (req === '@/shared/artifact-exchange') return { redeemArtifactViaRelay: async () => ({}) };
    if (req === 'express') {
      return {
        Router() {
          const routes = new Map();
          const add = (m) => (p, h) => routes.set(`${m} ${p}`, h);
          return { routes, get: add('GET'), post: add('POST') };
        },
      };
    }
    return orig.call(this, req, ...rest);
  };
  try {
    const modPath = path.join(PKG, 'routes/finance-ledger.js');
    delete require.cache[require.resolve(modPath)];
    return require(modPath).createFinanceLedgerRoutes;
  } finally { Module._load = orig; }
}

async function invoke(router, key, { sub = 'owner-a', query = {} } = {}) {
  const handler = router.routes.get(key);
  assert.ok(handler, `missing route ${key}`);
  const headers = {};
  return await new Promise((resolve) => {
    const res = {
      statusCode: 200,
      setHeader(k, v) { headers[String(k).toLowerCase()] = v; return this; },
      status(c) { this.statusCode = c; return this; },
      json(body) { resolve({ status: this.statusCode, headers, body }); },
      send(body) { resolve({ status: this.statusCode, headers, body }); },
    };
    Promise.resolve(handler({ oidc: sub ? { user: { sub } } : undefined, query, body: {}, params: {} }, res)).catch((err) => resolve({ status: 500, headers, err }));
  });
}

test('formatSignedCents, csvTextCell, and transactionsToCsv format integer cents, neutralize formulas, and never fabricate currencies', () => {
  assert.equal(formatSignedCents(1250, 'out'), '-12.50');
  assert.equal(formatSignedCents(45000, 'in'), '450.00');
  assert.equal(formatSignedCents(0, 'out'), '0.00');
  assert.equal(formatSignedCents(Number.NaN, 'out'), '');

  assert.equal(csvTextCell('=HYPERLINK("http://x")'), '"\'=HYPERLINK(""http://x"")"');
  assert.equal(csvTextCell('+1+1'), "'+1+1");
  assert.equal(csvTextCell('-2+3'), "'-2+3");
  assert.equal(csvTextCell('@SUM(A1)'), "'@SUM(A1)");
  assert.equal(csvTextCell('Coffee, Tea'), '"Coffee, Tea"');

  const csv = transactionsToCsv([
    { date: '2026-12-10', description: '=CMD()', merchant: 'Farm, Stand', category: 'Groceries', accountId: 'acc-1', direction: 'out', amountCents: 1845, currency: 'USD', review: 'new', source: 'manual', note: 'Weekly box' },
    { date: '2026-12-11', description: 'Mystery deposit', merchant: '', category: 'Income', accountId: 'acc-2', direction: 'in', amountCents: 50000, currency: null, review: 'reviewed', source: 'csv', note: '' },
  ], new Map([['acc-1', 'Main Checking'], ['acc-2', 'Savings']]));
  const lines = csv.trim().split('\r\n');
  assert.equal(lines[0], 'date,description,merchant,category,account,direction,amount,currency,review,source,note');
  assert.equal(lines[1], "2026-12-10,'=CMD(),\"Farm, Stand\",Groceries,Main Checking,out,-18.45,USD,new,manual,Weekly box");
  assert.equal(lines[2], '2026-12-11,Mystery deposit,,Income,Savings,in,500.00,,reviewed,csv,');
});

test('GET /transactions.csv enforces 401 auth, 400 bad month, and filters by month, account, and review', async () => {
  const createFinanceLedgerRoutes = loadFinanceLedgerRoutes();
  const txns = [
    { txn_id: 't1', book_id: 'home', account_id: 'acc-1', month: '2026-12', txn_date: '2026-12-10', amount_cents: 4299, direction: 'out', currency: 'USD', description: 'Whole Foods', merchant: 'Whole Foods', category: 'Groceries', category_source: 'user', review: 'new', flags: '', note: '', source: 'csv', source_label: '', source_ref: '', posture: '', import_id: '', matched_bill_id: '', matched_invoice_id: '', created_at: '2026-12-10T00:00:00Z', updated_at: '2026-12-10T00:00:00Z' },
    { txn_id: 't2', book_id: 'home', account_id: 'acc-2', month: '2026-12', txn_date: '2026-12-05', amount_cents: 250000, direction: 'in', currency: 'USD', description: 'Payroll', merchant: 'Employer', category: 'Income', category_source: 'user', review: 'reviewed', flags: '', note: '', source: 'csv', source_label: '', source_ref: '', posture: '', import_id: '', matched_bill_id: '', matched_invoice_id: '', created_at: '2026-12-05T00:00:00Z', updated_at: '2026-12-05T00:00:00Z' },
  ];
  const pool = {
    async query(sql, params = []) {
      const s = String(sql);
      if (s.includes('finance_imports')) return { rows: [] };
      if (s.includes('finance_accounts')) return { rows: [
        { account_id: 'acc-1', book_id: 'home', name: 'Checking', institution: 'First Bank', type: 'checking', currency: 'USD', source: 'manual', state: 'open', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' },
        { account_id: 'acc-2', book_id: 'home', name: 'Savings', institution: 'First Bank', type: 'savings', currency: 'USD', source: 'manual', state: 'open', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' },
      ] };
      if (s.includes('finance_transactions')) return { rows: txns.filter((t) => t.month === params[0]) };
      return { rows: [] };
    },
  };
  const router = createFinanceLedgerRoutes({ pool });
  assert.equal((await invoke(router, 'GET /transactions.csv', { sub: null, query: { month: '2026-12' } })).status, 401);
  assert.equal((await invoke(router, 'GET /transactions.csv', { query: { month: 'bad-month' } })).status, 400);

  const all = await invoke(router, 'GET /transactions.csv', { query: { month: '2026-12' } });
  assert.equal(all.status, 200);
  assert.match(all.headers['content-type'], /^text\/csv/i);
  assert.match(all.headers['content-disposition'], /finance-home-2026-12\.csv/);
  assert.match(all.body, /Whole Foods.*-42\.99/);
  assert.match(all.body, /Payroll.*2500\.00/);

  const filtered = await invoke(router, 'GET /transactions.csv', { query: { month: '2026-12', account: 'acc-1', review: 'new' } });
  assert.equal(filtered.status, 200);
  assert.match(filtered.body, /Whole Foods/);
  assert.doesNotMatch(filtered.body, /Payroll/);
});
