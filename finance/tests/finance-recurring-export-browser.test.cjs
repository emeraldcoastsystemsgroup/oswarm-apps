'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const Module = require('node:module');
const path = require('node:path');
const { after, before, test } = require('node:test');

const PKG = path.resolve(__dirname, '..');
const TOOLS_DIR = path.join(PKG, 'tools');
const TOOLCHAIN = process.env.STORE_CI_TOOLCHAIN || path.join(PKG, '..', 'scripts', 'toolchain', 'node_modules');
const express = require(path.join(TOOLCHAIN, 'express'));
const { chromium } = require(path.join(TOOLCHAIN, 'playwright'));

function loadRecurringRoutes() {
  const orig = Module._load;
  Module._load = function patched(req, parent, isMain) {
    if (req === '@/shared/logger') return { createChildLogger: () => ({ debug() {}, info() {}, warn() {}, error() {} }) };
    if (req === 'express') return express;
    return orig.call(this, req, parent, isMain);
  };
  try {
    return require(path.join(PKG, 'routes/finance-recurring.js'));
  } finally {
    Module._load = orig;
  }
}

async function startFixture() {
  const { createFinanceRecurringRoutes } = loadRecurringRoutes();
  const now = new Date();
  const iso = (monthsAgo) => {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - monthsAgo, 10));
    return d.toISOString().slice(0, 10);
  };
  const txRows = [3, 2, 1, 0].map((m, i) => {
    const dt = iso(m);
    return {
      txn_id: `t${i}`, user_sub: 'alice', book_id: 'home', account_id: 'a1',
      month: dt.slice(0, 7), txn_date: dt, amount_cents: 1999, currency: 'USD', direction: 'out',
      description: 'StreamPlus', merchant: 'StreamPlus', category: 'subscriptions', category_source: 'rule',
      source: 'csv', source_label: 'Checking', source_ref: '', posture: 'confirmed',
      review: 'reviewed', flags: [], note: '', import_id: '', matched_bill_id: '', matched_invoice_id: '',
      created_at: `${dt}T00:00:00Z`, updated_at: `${dt}T00:00:00Z`,
    };
  });
  const reviewRows = [];
  const pool = {
    async query(sql, params) {
      if (sql.includes('FROM finance_transactions')) return { rows: txRows.filter((r) => r.month === params[0] && r.user_sub === params[1]) };
      if (sql.includes('FROM finance_recurring_reviews')) return { rows: reviewRows };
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

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.oidc = { user: { sub: 'alice' } }; next(); });
  app.get('/favicon.ico', (_req, res) => res.status(204).end());
  app.get('/api/finance/p/recurring', (_req, res) => res.type('html').send(fs.readFileSync(path.join(TOOLS_DIR, 'finance-recurring.html'), 'utf8')));
  app.get('/api/finance/p/static/:file', (req, res) => {
    const f = path.basename(req.params.file);
    res.type(f.endsWith('.css') ? 'text/css' : 'application/javascript').send(fs.readFileSync(path.join(TOOLS_DIR, f), 'utf8'));
  });
  app.use('/api/finance/recurring', createFinanceRecurringRoutes({ pool }));

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    base: `http://127.0.0.1:${server.address().port}`,
    close: async () => { await new Promise((resolve) => server.close(resolve)); },
  };
}

let browser;
before(async () => { browser = await chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

for (const [label, viewport, isMobile] of [
  ['desktop 1440x900', { width: 1440, height: 900 }, false],
  ['phone 412x915', { width: 412, height: 915 }, true],
]) {
  test(`${label}: Recurring screen shows Export CSV & cancel savings summary cleanly`, { timeout: 60000 }, async (t) => {
    const fixture = await startFixture();
    const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
    t.after(async () => { await context.close(); await fixture.close(); });

    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

    await page.goto(`${fixture.base}/api/finance/p/recurring`, { waitUntil: 'load' });
    await page.locator('#frList .fr-row').first().waitFor();
    await page.locator('#frExportCsv:not([hidden])').waitFor();

    // Mark to cancel and confirm savings readout appears
    await page.getByRole('button', { name: 'Mark to cancel' }).click();
    await page.locator('#frCancelSavings:not([hidden])').waitFor();
    const savText = await page.locator('#frCancelSavings').textContent();
    assert.match(savText, /Marked to cancel \(1\)/);
    assert.match(savText, /19\.99\/mo/);
    assert.match(savText, /239\.88\/yr/);

    // Verify direct server CSV link downloads exact CSV payload
    const csvHref = await page.locator('#frExportCsv').getAttribute('href');
    assert.match(csvHref, /^\/api\/finance\/recurring\/export\.csv\?today=/);
    const csvResp = await fetch(`${fixture.base}${csvHref}`);
    assert.equal(csvResp.status, 200);
    assert.match(await csvResp.text(), /StreamPlus,monthly,19\.99,239\.88,USD,/);

    if (isMobile) {
      const checks = await page.evaluate(() => {
        const expH = document.getElementById('frExportCsv').getBoundingClientRect().height;
        const overflow = document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1;
        return { expH, overflow };
      });
      assert.ok(checks.expH >= 44, `#frExportCsv height ${checks.expH} < 44px`);
      assert.equal(checks.overflow, true, 'zero phone horizontal overflow');
    } else {
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
      assert.equal(overflow, true, 'zero desktop horizontal overflow');
    }
    assert.deepEqual(errors, []);
  });
}
