'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { createRequire } = require('node:module');
const { registerTradingWatchlistExportRoutes } = require('../routes/trading-watchlist-export');

const ROOT = path.resolve(__dirname, '..', '..');
const TRADING_DIR = path.resolve(__dirname, '..');

function loadTool(names) {
  const dirs = [
    process.env.STORE_CI_TOOLCHAIN,
    path.join(ROOT, 'scripts', 'toolchain'),
    ROOT,
  ].filter(Boolean);
  for (const dir of dirs) {
    const req = createRequire(path.join(dir, 'package.json'));
    for (const pkg of names) {
      try { return req(pkg); } catch { /* try next */ }
    }
  }
  return require(names[0]);
}

function buildTestPageHtml() {
  const shell = fs.readFileSync(path.join(TRADING_DIR, 'tools', 'trading.html'), 'utf8');
  const styles = shell.match(/<style>([\s\S]*?)<\/style>/)[1];
  return [
    '<!doctype html><html lang="en" data-theme="light-blue"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1"><title>Watchlist Export Harness</title>',
    `<style>${styles}</style></head><body><div class="page"><div class="panel" id="wlHost"></div></div>`,
    '<script src="/api/trading/ui/watchlist-toolbar.js"></script>',
    '<script>',
    'const ITEMS = [',
    '  { symbol: "NVDA", note: "=HYPERLINK(\\"https://example.invalid\\",\\"x\\")", addedAt: "2026-12-19T08:00:00.000Z" },',
    '  { symbol: "AAPL", note: "Core holding", addedAt: "2026-12-18T08:00:00.000Z" },',
    '  { symbol: "MSFT", note: null, addedAt: "2026-12-17T08:00:00.000Z" }',
    '];',
    'function renderHarness() {',
    '  const host = document.getElementById("wlHost");',
    '  const body = document.createElement("div"); body.className = "wl-body";',
    '  const table = document.createElement("table"); table.className = "wl-table";',
    '  const tbody = document.createElement("tbody");',
    '  for (const it of ITEMS) {',
    '    const tr = document.createElement("tr");',
    '    const tdSym = document.createElement("td");',
    '    const a = document.createElement("a"); a.href = "#"; a.setAttribute("data-sym", it.symbol); a.textContent = it.symbol;',
    '    tdSym.append(a);',
    '    const tdNote = document.createElement("td"); tdNote.textContent = it.note || "—";',
    '    tr.append(tdSym, tdNote); tbody.append(tr);',
    '  }',
    '  table.append(tbody); body.append(table); host.append(body);',
    '  window.WatchlistToolbar.mount(host, ITEMS);',
    '}',
    'renderHarness();',
    '</script></body></html>',
  ].join('\n');
}

function startHarnessServer() {
  const express = loadTool(['express']);
  const app = express();
  const rows = [
    { symbol: 'NVDA', note: '=HYPERLINK("https://example.invalid","x")', added_at: '2026-12-19T08:00:00.000Z' },
    { symbol: 'AAPL', note: 'Core holding', added_at: '2026-12-18T08:00:00.000Z' },
    { symbol: 'MSFT', note: null, added_at: '2026-12-17T08:00:00.000Z' },
  ];
  const api = express.Router();
  api.use((req, _res, next) => { req.oidc = { user: { sub: 'trader-e2e' } }; next(); });
  registerTradingWatchlistExportRoutes(api, { pool: { query: async () => ({ rows }) } });
  api.get('/ui/watchlist-toolbar.js', (_req, res) => {
    res.type('application/javascript').send(fs.readFileSync(path.join(TRADING_DIR, 'tools', 'ui', 'watchlist-toolbar.js'), 'utf8'));
  });
  api.get('/harness', (_req, res) => {
    res.type('text/html').send(buildTestPageHtml());
  });
  app.use('/api/trading', api);
  const server = http.createServer(app);
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${port}` });
    });
  });
}

async function assertTargetsAndOverflow(page, label) {
  const metrics = await page.evaluate(() => {
    const overflow = document.documentElement.scrollWidth - window.innerWidth;
    const controls = Array.from(document.querySelectorAll('.wl-toolbar input, .wl-toolbar select, .wl-toolbar a, .wl-filter-reset'));
    const tooSmall = controls
      .filter((el) => {
        const rect = el.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 && rect.height < 43.5;
      })
      .map((el) => ({ cls: el.className, height: el.getBoundingClientRect().height }));
    return { overflow, count: controls.length, tooSmall };
  });
  assert.ok(metrics.overflow <= 1, `${label}: horizontal overflow ${metrics.overflow}px`);
  assert.ok(metrics.count >= 5, `${label}: expected toolbar controls`);
  assert.deepEqual(metrics.tooSmall, [], `${label}: controls below 44px`);
}

async function runViewport(browser, baseUrl, viewport, label) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  const errors = [];
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
  page.on('pageerror', (err) => errors.push(String(err)));

  await page.goto(`${baseUrl}/api/trading/harness`, { waitUntil: 'networkidle' });
  assert.equal(await page.locator('.wl-summary').textContent(), '3 symbols · 2 with notes');
  await assertTargetsAndOverflow(page, `${label} initial`);

  await page.fill('.wl-filter-q', 'nvda');
  assert.equal(await page.locator('.wl-summary').textContent(), '1 of 3 symbols shown · 2 with notes');
  assert.equal(await page.locator('.wl-table tbody tr:not([hidden])').count(), 1);
  const csvHref = await page.locator('.wl-export-csv').getAttribute('href');
  assert.equal(csvHref, '/api/trading/watchlist/export?format=csv&q=nvda');

  const csvReply = await page.evaluate(async (url) => {
    const r = await fetch(url, { credentials: 'same-origin' });
    return {
      status: r.status,
      disp: r.headers.get('content-disposition'),
      cache: r.headers.get('cache-control'),
      nosniff: r.headers.get('x-content-type-options'),
      body: await r.text(),
    };
  }, csvHref);
  assert.equal(csvReply.status, 200);
  assert.equal(csvReply.disp, 'attachment; filename="intelligent-trades-watchlist.csv"');
  assert.equal(csvReply.cache, 'private, no-store');
  assert.equal(csvReply.nosniff, 'nosniff');
  assert.match(csvReply.body, /NVDA,"'=HYPERLINK/);

  await page.fill('.wl-filter-q', 'no-match-symbol');
  assert.equal(await page.locator('.wl-filter-reset').count(), 1);
  await assertTargetsAndOverflow(page, `${label} empty filter`);
  await page.click('.wl-filter-reset');
  assert.equal(await page.locator('.wl-table tbody tr:not([hidden])').count(), 3);

  await page.goto(`${baseUrl}/api/trading/harness?audience=family`, { waitUntil: 'networkidle' });
  assert.equal(await page.locator('.wl-export-csv').count(), 0);
  assert.equal(await page.locator('.wl-export-json').count(), 0);

  assert.deepEqual(errors, [], `${label}: unexpected console/page errors`);
  await context.close();
}

test('Trading watchlist filter/summary/export toolbar works at 1440x900 and 412x915', async () => {
  const { chromium } = loadTool(['playwright', 'playwright-core']);
  const { server, baseUrl } = await startHarnessServer();
  const browser = await chromium.launch({ headless: true });
  try {
    await runViewport(browser, baseUrl, { width: 1440, height: 900 }, 'desktop');
    await runViewport(browser, baseUrl, { width: 412, height: 915 }, 'phone');
  } finally {
    await browser.close();
    await new Promise((r) => server.close(r));
  }
});
