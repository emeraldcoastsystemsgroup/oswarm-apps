/**
 * -----------------------------------------------------------------------------
 * @module identity-inventory-export-browser.test
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const exportLib = require('../routes/identity-inventory-export');

const PKG = path.resolve(__dirname, '..');
const REPO = path.resolve(PKG, '..');

function loadPlaywright() {
  const roots = [
    process.env.STORE_CI_TOOLCHAIN ? path.join(process.env.STORE_CI_TOOLCHAIN, 'node_modules') : '',
    process.env.STORE_CI_TOOLCHAIN || '',
    path.join(REPO, 'scripts', 'toolchain', 'node_modules'),
  ].filter(Boolean);
  for (const root of roots) {
    if (fs.existsSync(path.join(root, 'playwright'))) return require(path.join(root, 'playwright'));
  }
  throw new Error('Playwright not found in toolchain');
}

const PROVIDERS = [
  {
    id: 'google', label: 'Google', category: 'email', auth: 'oauth',
    configured: true, connected: true, status: 'connected',
    connections: [{ label: 'alice@example.test', account: 'alice@example.test', isDefault: true, expired: false, expiring: false }],
  },
  {
    id: 'smartthings', label: 'SmartThings', category: 'iot', auth: 'oauth',
    configured: true, connected: false, status: 'expired',
    connections: [{ label: '=Home Hub', account: 'ops@home.example.test', tenantId: 'shared-1', expired: true, expiring: false }],
  },
  {
    id: 'linkedin', label: 'LinkedIn', category: 'social', auth: 'oauth',
    configured: true, connected: true, status: 'expiring',
    connections: [{ label: 'Work Profile', account: 'work@corp.example.test', expired: false, expiring: true }],
  },
];

const INVENTORY = [
  { provider: 'google', label: 'alice@example.test', account: 'alice@example.test', shared: false, isDefault: true, expiry: '2026-12-25T00:00:00Z', refreshable: true, expired: false, expiring: false },
  { provider: 'smartthings', label: '=Home Hub', account: 'ops@home.example.test', shared: true, isDefault: false, expiry: '2026-12-10T00:00:00Z', refreshable: false, expired: true, expiring: false },
  { provider: 'linkedin', label: 'Work Profile', account: 'work@corp.example.test', shared: false, isDefault: false, expiry: '2026-12-28T00:00:00Z', refreshable: false, expired: false, expiring: true },
];

function startFixture() {
  const html = fs.readFileSync(path.join(PKG, 'tools', 'identity.html'), 'utf8');
  const sendJson = (res, data, code = 200) => {
    res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(data));
  };
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1');
    const p = u.pathname;
    if (p === '/api/identity/' || p === '/api/identity') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
      return;
    }
    if (p === '/api/connect/list') return sendJson(res, { providers: PROVIDERS });
    if (p === '/api/connect/liveness') return sendJson(res, { providers: [] });
    if (p === '/api/identity/inventory/export.csv' || p === '/api/identity/inventory/export.json') {
      const parsed = exportLib.parseInventoryExportQuery(Object.fromEntries(u.searchParams.entries()));
      if ('error' in parsed) return sendJson(res, { error: parsed.error }, 400);
      const isCsv = p.endsWith('.csv');
      res.writeHead(200, {
        'Content-Type': isCsv ? 'text/csv; charset=utf-8' : 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="identity-connections.${isCsv ? 'csv' : 'json'}"`,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, no-store',
      });
      res.end(isCsv
        ? exportLib.inventoryToCsv(INVENTORY, parsed.filter)
        : JSON.stringify(exportLib.buildInventoryJsonExport(INVENTORY, parsed.filter), null, 2));
      return;
    }
    if (p.endsWith('.css')) { res.writeHead(200, { 'Content-Type': 'text/css' }); res.end(''); return; }
    if (p.endsWith('.js')) { res.writeHead(200, { 'Content-Type': 'application/javascript' }); res.end(''); return; }
    sendJson(res, {});
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({
      origin: `http://127.0.0.1:${server.address().port}`,
      close: () => new Promise((done) => { server.closeAllConnections(); server.close(done); }),
    }));
  });
}

let fixture, browser;
test.before(async () => {
  fixture = await startFixture();
  const { chromium } = loadPlaywright();
  browser = await chromium.launch({ headless: true });
});
test.after(async () => {
  await browser?.close();
  await fixture?.close();
});

for (const [width, height] of [[1440, 900], [412, 915]]) {
  test(`${width}x${height}: Identity Hub Your accounts filter bar and redacted CSV/JSON exports work cleanly`, { timeout: 60000 }, async () => {
    const phone = width <= 640;
    const context = await browser.newContext({ viewport: { width, height }, isMobile: phone, hasTouch: phone });
    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));
    await context.route('**/*', (r) => (new URL(r.request().url()).origin === fixture.origin ? r.continue() : r.abort()));
    try {
      await page.goto(`${fixture.origin}/api/identity/`, { waitUntil: 'networkidle' });
      await page.waitForSelector('#accountsTools:not([hidden])');
      assert.equal(await page.locator('a.skip-link').getAttribute('href'), '#view-accounts');
      assert.equal(await page.locator('#accounts .card').count(), 3);
      assert.match(await page.locator('#accountsCount').textContent(), /3 accounts/);
      const initialChips = await page.locator('#accountsSummaryChips').textContent();
      assert.match(initialChips, /Healthy:\s*1/);
      assert.match(initialChips, /Expiring:\s*1/);
      assert.match(initialChips, /Needs attention:\s*1/);
      assert.match(initialChips, /Shared:\s*1/);
      assert.equal(await page.evaluate(() => document.getElementById('accountsClear').hidden), true);

      await page.selectOption('#accountsStatus', 'needs-attention');
      assert.equal(await page.locator('#accounts .card').count(), 1);
      assert.match(await page.locator('#accountsCount').textContent(), /Showing 1 of 3 accounts/);
      assert.equal(await page.evaluate(() => document.getElementById('accountsClear').hidden), false);
      const csvHref = await page.locator('#identityExportCsv').getAttribute('href');
      assert.equal(csvHref, '/api/identity/inventory/export.csv?status=needs-attention');

      const csvResp = await page.request.get(`${fixture.origin}${csvHref}`);
      assert.equal(csvResp.status(), 200);
      assert.equal(csvResp.headers()['content-disposition'], 'attachment; filename="identity-connections.csv"');
      const csvText = await csvResp.text();
      assert.match(csvText, /'=Home Hub/);
      assert.doesNotMatch(csvText, /ops@home\.example\.test/);

      await page.selectOption('#accountsStatus', 'all');
      await page.fill('#accountsSearch', 'google');
      assert.equal(await page.locator('#accounts .card').count(), 1);
      const jsonHref = await page.locator('#identityExportJson').getAttribute('href');
      assert.equal(jsonHref, '/api/identity/inventory/export.json?q=google');
      const jsonResp = await page.request.get(`${fixture.origin}${jsonHref}`);
      assert.equal(jsonResp.status(), 200);
      const jsonData = await jsonResp.json();
      assert.equal(jsonData.schema, 'oshal.identity.connections.v1');
      assert.equal(jsonData.redacted, true);
      assert.equal(jsonData.matched, 1);
      assert.equal(jsonData.connections[0].label, '***@example.test');
      assert.doesNotMatch(JSON.stringify(jsonData), /alice@example\.test/);

      const metrics = await page.evaluate(() => {
        const overflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
        const selectors = ['#accountsSearch', '#accountsStatus', '#accountsClear', '#identityExportCsv', '#identityExportJson'];
        const heights = selectors.map((sel) => {
          const el = document.querySelector(sel);
          return { sel, h: el ? Math.round(el.getBoundingClientRect().height) : 0 };
        });
        return { overflow, heights };
      });
      assert.ok(metrics.overflow <= 1, `unexpected horizontal overflow (${metrics.overflow}px) at ${width}x${height}`);
      if (phone) {
        for (const item of metrics.heights) {
          assert.ok(item.h >= 44, `${item.sel} height ${item.h}px < 44px at ${width}x${height}`);
        }
      }

      await page.focus('#accountsSearch');
      await page.keyboard.press('Escape');
      assert.equal(await page.inputValue('#accountsSearch'), '');
      assert.equal(await page.locator('#accounts .card').count(), 3);
      assert.equal(await page.evaluate(() => document.getElementById('accountsClear').hidden), true);
      assert.deepEqual(pageErrors, []);
    } finally {
      await context.close();
    }
  });
}
