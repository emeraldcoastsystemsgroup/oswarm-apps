'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const Module = require('node:module');
const path = require('node:path');
const { after, before, test } = require('node:test');

const PKG = path.resolve(__dirname, '..');
const TOOLS_DIR = path.join(PKG, 'tools');
const rawTc = process.env.STORE_CI_TOOLCHAIN || path.join(PKG, '..', 'scripts', 'toolchain', 'node_modules');
const TOOLCHAIN = fs.existsSync(path.join(rawTc, 'node_modules', 'express')) ? path.join(rawTc, 'node_modules') : rawTc;
const express = require(path.join(TOOLCHAIN, 'express'));
const { chromium } = require(path.join(TOOLCHAIN, 'playwright'));

function loadGoalsRoutes() {
  const orig = Module._load;
  Module._load = function patched(req, parent, isMain) {
    if (req === '@/shared/logger') return { createChildLogger: () => ({ debug() {}, info() {}, warn() {}, error() {} }) };
    if (req === 'express') return express;
    return orig.call(this, req, parent, isMain);
  };
  try {
    return require(path.join(PKG, 'routes/finance-goals.js'));
  } finally {
    Module._load = orig;
  }
}

async function startFixture() {
  const { createFinanceGoalsRoutes } = loadGoalsRoutes();
  const goals = [];
  const moves = [];
  const books = new Map();
  const pool = {
    async query(sql, p = []) {
      const s = sql.replace(/\s+/g, ' ').trim();
      if (s.includes('FROM finance_books')) { const b = books.get(`${p[1]}:${p[0]}`); return { rows: b ? [b] : [] }; }
      if (s.startsWith('INSERT INTO finance_books')) { books.set(`${p[1]}:${p[0]}`, { book_id: p[0], user_sub: p[1], name: p[2], closed_months: [] }); return { rows: [] }; }
      if (s.includes('FROM finance_goals WHERE book_id')) return { rows: goals.filter((g) => g.book_id === p[0] && g.user_sub === p[1]) };
      if (s.includes('FROM finance_goals WHERE goal_id')) return { rows: goals.filter((g) => g.goal_id === p[0] && g.user_sub === p[1]) };
      if (s.startsWith('INSERT INTO finance_goals')) {
        goals.push({
          goal_id: p[0], user_sub: p[1], book_id: p[2], name: p[3], kind: p[4], target_cents: p[5],
          target_date: p[6], monthly_cents: p[7], currency: p[8], account_id: p[9], sort_order: p[10],
          source: p[11], source_label: p[12], posture: p[13], state: p[14], created_at: p[15], updated_at: p[16],
        });
        return { rows: [] };
      }
      if (s.includes('FROM finance_goal_moves WHERE book_id')) return { rows: moves.filter((m) => m.book_id === p[0] && m.user_sub === p[1]) };
      if (s.startsWith('INSERT INTO finance_goal_moves')) {
        moves.push({
          move_id: p[0], user_sub: p[1], book_id: p[2], goal_id: p[3], month: p[4], move_date: p[5],
          amount_cents: p[6], direction: p[7], currency: p[8], note: p[9], income_txn_id: p[10],
          source: p[11], source_label: p[12], posture: p[13], created_at: p[14],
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
  app.get('/api/finance/p/goals', (_req, res) => res.type('html').send(fs.readFileSync(path.join(TOOLS_DIR, 'finance-goals.html'), 'utf8')));
  app.get('/api/finance/p/static/:file', (req, res) => {
    const f = path.basename(req.params.file);
    res.type(f.endsWith('.css') ? 'text/css' : 'application/javascript').send(fs.readFileSync(path.join(TOOLS_DIR, f), 'utf8'));
  });
  app.use('/api/finance/goals', createFinanceGoalsRoutes({ pool }));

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
  test(`${label}: Goals summary, filters, and direct CSV/JSON exports render cleanly`, { timeout: 60000 }, async (t) => {
    const fixture = await startFixture();
    const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
    t.after(async () => { await context.close(); await fixture.close(); });

    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

    await page.goto(`${fixture.base}/api/finance/p/goals`, { waitUntil: 'load' });
    await page.locator('#frList .fr-empty').waitFor();
    assert.equal(await page.locator('#frExportCsv').isHidden(), true);
    assert.equal(await page.locator('#frExportJson').isHidden(), true);

    // Add two goals of different types (one formula-injection name, one XSS probe)
    await page.click('#frAddOpen');
    await page.fill('#frName', '=Emergency Fund');
    await page.selectOption('#frKind', 'save-up');
    await page.fill('#frTarget', '6,000.00');
    await page.fill('#frMonthly', '250.00');
    await page.click('#frSave');
    await page.locator('#frList .fr-row').first().waitFor();

    await page.click('#frAddOpen');
    await page.fill('#frName', '<img src=x onerror=alert(1)> Auto Loan');
    await page.selectOption('#frKind', 'pay-down');
    await page.fill('#frTarget', '2,000.00');
    await page.click('#frSave');
    await page.waitForFunction(() => document.querySelectorAll('#frList .fr-row').length === 2, undefined, { timeout: 10000 });

    // Record a set-aside on the first goal
    await page.locator('#frList .fr-row').first().locator('input').fill('400.50');
    await page.locator('#frList .fr-row').first().getByRole('button', { name: 'Set aside' }).click();
    await page.waitForFunction(() => (document.getElementById('frSummary')?.textContent || '').includes('$400.50'), undefined, { timeout: 10000 });
    assert.match(await page.locator('#frSummary').textContent(), /\$7,599\.50/);

    // Filter by kind=save-up and confirm summary + direct export links update
    await page.selectOption('#frKindFilter', 'save-up');
    await page.waitForFunction(() => document.querySelectorAll('#frList .fr-row').length === 1, undefined, { timeout: 10000 });
    const csvHref = await page.locator('#frExportCsv').getAttribute('href');
    const jsonHref = await page.locator('#frExportJson').getAttribute('href');
    assert.match(csvHref, /^\/api\/finance\/goals\/export\.csv\?.*kind=save-up/);
    assert.match(jsonHref, /^\/api\/finance\/goals\/export\.json\?.*kind=save-up/);

    const csvResp = await fetch(`${fixture.base}${csvHref}`);
    assert.equal(csvResp.status, 200);
    assert.equal(csvResp.headers.get('cache-control'), 'private, no-store');
    assert.equal(csvResp.headers.get('x-content-type-options'), 'nosniff');
    const csvText = await csvResp.text();
    assert.match(csvText, /'=Emergency Fund,save-up,open,USD,400\.50,6000\.00,5599\.50,/);
    assert.doesNotMatch(csvText, /Auto Loan/);

    const jsonHead = await fetch(`${fixture.base}${jsonHref}`, { method: 'HEAD' });
    assert.equal(jsonHead.status, 200);
    assert.equal(jsonHead.headers.get('x-export-count'), '1');
    const jsonResp = await fetch(`${fixture.base}${jsonHref}`);
    const jsonData = await jsonResp.json();
    assert.equal(jsonData.schemaVersion, 'finance.goals.v1');
    assert.equal(jsonData.summary.saved.cents, 40050);
    assert.doesNotMatch(JSON.stringify(jsonData), /alice|user_sub/);

    // Reset kind filter and filter by search
    await page.selectOption('#frKindFilter', 'all');
    await page.fill('#frSearch', 'Auto Loan');
    await page.waitForFunction(() => document.querySelectorAll('#frList .fr-row').length === 1 && (document.getElementById('frList')?.textContent || '').includes('Auto Loan'), undefined, { timeout: 10000 });

    if (isMobile) {
      for (const sel of ['#frAddOpen', '#frExportCsv', '#frExportJson', '#frKindFilter', '#frSearch']) {
        const box = await page.locator(sel).first().boundingBox();
        assert.ok(box && box.height >= 44, `${sel} height ${box?.height} < 44px`);
      }
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
      assert.equal(overflow, true, 'zero phone horizontal overflow');
    } else {
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
      assert.equal(overflow, true, 'zero desktop horizontal overflow');
    }
    assert.deepEqual(errors, []);
  });
}
