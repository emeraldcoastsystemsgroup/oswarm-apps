'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const test = require('node:test');

const PKG = path.resolve(__dirname, '..');
const TOOLCHAIN = process.env.STORE_CI_TOOLCHAIN || path.resolve(PKG, '../scripts/toolchain/node_modules');
const express = require(path.join(TOOLCHAIN, 'express'));
const { chromium } = require(path.join(TOOLCHAIN, 'playwright'));

function loadFinanceLedgerRoutes() {
  const orig = Module._load;
  Module._load = function patched(req, ...rest) {
    if (req === '@/shared/logger') return { createChildLogger: () => ({ info() {}, warn() {}, error() {}, debug() {} }) };
    if (req === '@/shared/artifact-exchange') return { redeemArtifactViaRelay: async () => ({}) };
    if (req === 'express') return express;
    return orig.call(this, req, ...rest);
  };
  try {
    const modPath = path.join(PKG, 'routes/finance-ledger.js');
    delete require.cache[require.resolve(modPath)];
    return require(modPath).createFinanceLedgerRoutes;
  } finally { Module._load = orig; }
}

test('desktop 1440x900 & phone 412x915: Finance Transactions Export CSV tracks active month and downloads formula-safe CSV', async (t) => {
  const txns = [
    { txn_id: 't1', book_id: 'home', account_id: 'acc-1', month: '2026-12', txn_date: '2026-12-12', amount_cents: 6425, direction: 'out', currency: 'USD', description: '=SUM(A1) Hardware', merchant: 'Harbor Supply', category: 'Tools', category_source: 'user', review: 'new', flags: '', note: '', source: 'csv', source_label: '', source_ref: '', posture: '', import_id: 'imp-1', matched_bill_id: '', matched_invoice_id: '', created_at: '2026-12-12T00:00:00Z', updated_at: '2026-12-12T00:00:00Z' },
    { txn_id: 't2', book_id: 'home', account_id: 'acc-1', month: '2026-11', txn_date: '2026-11-18', amount_cents: 12000, direction: 'in', currency: 'USD', description: 'November Refund', merchant: 'Utility Co', category: 'Utilities', category_source: 'user', review: 'reviewed', flags: '', note: '', source: 'csv', source_label: '', source_ref: '', posture: '', import_id: 'imp-1', matched_bill_id: '', matched_invoice_id: '', created_at: '2026-11-18T00:00:00Z', updated_at: '2026-11-18T00:00:00Z' },
  ];
  const pool = {
    async query(sql, params = []) {
      const s = String(sql);
      if (s.includes('finance_imports')) return { rows: [{ import_id: 'imp-1', book_id: 'home', account_id: 'acc-1', kind: 'csv', file_name: 'stmt.csv', period_start: '2026-11-01', period_end: '2026-12-31', rows_total: 2, rows_added: 2, state: 'applied', created_at: '2026-12-12T00:00:00Z', applied_at: '2026-12-12T00:00:00Z' }] };
      if (s.includes('finance_accounts')) return { rows: [{ account_id: 'acc-1', book_id: 'home', name: 'Main Checking', institution: 'First Bank', type: 'checking', currency: 'USD', source: 'manual', state: 'open', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' }] };
      if (s.includes('finance_transactions')) return { rows: txns.filter((row) => row.month === params[0]) };
      return { rows: [] };
    },
  };
  const app = express();
  app.use((req, _res, next) => { req.oidc = { user: { sub: 'fin-owner' } }; next(); });
  app.get('/api/finance/p/transactions', (_q, r) => r.type('html').send(fs.readFileSync(path.join(PKG, 'tools/finance-transactions.html'), 'utf8')));
  app.get('/api/finance/p/static/:file', (q, r) => {
    const f = path.basename(String(q.params.file));
    r.type(f.endsWith('.css') ? 'text/css' : 'application/javascript').send(fs.readFileSync(path.join(PKG, 'tools', f), 'utf8'));
  });
  app.get('/api/finance/summary', (_q, r) => r.status(404).json({ error: 'no_snapshot' }));
  app.use('/api/finance/ledger', loadFinanceLedgerRoutes()({ pool }));
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  t.after(() => new Promise((r) => server.close(r)));
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());

  for (const [width, height, mobile] of [[1440, 900, false], [412, 915, true]]) {
    const ctx = await browser.newContext({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${base}/api/finance/p/transactions`, { waitUntil: 'networkidle' });
    await page.locator('#frList', { hasText: 'Harbor Supply' }).waitFor({ timeout: 10000 });

    const decHref = await page.locator('#frExportCsv').getAttribute('href');
    assert.equal(decHref, '/api/finance/ledger/transactions.csv?month=2026-12');
    const decRes = await fetch(`${base}${decHref}`);
    assert.equal(decRes.status, 200);
    assert.match(decRes.headers.get('content-type') || '', /^text\/csv/i);
    const decBody = await decRes.text();
    assert.match(decBody, /'=SUM\(A1\) Hardware/);
    assert.match(decBody, /-64\.25,USD/);

    await page.selectOption('#frMonth', '2026-11');
    await page.locator('#frList', { hasText: 'November Refund' }).waitFor({ timeout: 10000 });
    const novHref = await page.locator('#frExportCsv').getAttribute('href');
    assert.equal(novHref, '/api/finance/ledger/transactions.csv?month=2026-11');
    const novRes = await fetch(`${base}${novHref}`);
    assert.equal(novRes.status, 200);
    const novBody = await novRes.text();
    assert.match(novBody, /November Refund.*120\.00,USD/);
    assert.doesNotMatch(novBody, /Harbor Supply/);

    if (mobile) {
      for (const sel of ['#frExportCsv', '#frMonth', '#frAddOpen']) {
        const box = await page.locator(sel).boundingBox();
        assert.ok(box && box.height >= 44, `phone ${sel} height >= 44px (${box && box.height})`);
      }
    }
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow <= 1, `zero horizontal overflow at ${width}px (delta=${overflow})`);
    assert.deepEqual(errors, [], `zero pageerrors at ${width}px: ${errors.join('; ')}`);
    await ctx.close();
  }
});
