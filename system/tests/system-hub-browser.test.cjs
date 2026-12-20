'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { createRequire } = require('node:module');

const ROOT = path.resolve(__dirname, '..', '..');
const UI_DIR = path.resolve(__dirname, '..', 'ui');

function loadPlaywright() {
  const dirs = [
    process.env.STORE_CI_TOOLCHAIN,
    path.join(ROOT, 'scripts', 'toolchain'),
    ROOT,
  ].filter(Boolean);
  for (const dir of dirs) {
    const req = createRequire(path.join(dir, 'package.json'));
    for (const pkg of ['playwright', 'playwright-core']) {
      try { return req(pkg); } catch { /* try next */ }
    }
  }
  return require('playwright');
}

function startHubServer(probeStatuses) {
  const headCalls = [];
  const server = http.createServer((req, res) => {
    const urlPath = (req.url || '/').split('?')[0];
    if (req.method === 'HEAD' && urlPath in probeStatuses) {
      headCalls.push(urlPath);
      res.writeHead(probeStatuses[urlPath]);
      res.end();
      return;
    }
    if (urlPath === '/apps/system/ui/index.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(fs.readFileSync(path.join(UI_DIR, 'index.html'), 'utf8'));
      return;
    }
    if (urlPath === '/apps/system/ui/system-hub.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(fs.readFileSync(path.join(UI_DIR, 'system-hub.js'), 'utf8'));
      return;
    }
    if (urlPath.startsWith('/shared/ui/css/')) {
      res.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8' });
      res.end('');
      return;
    }
    if (urlPath.startsWith('/shared/ui/js/')) {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end('');
      return;
    }
    res.writeHead(404);
    res.end('not found');
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${port}`, headCalls });
    });
  });
}

async function assertLayoutAndTapTargets(page, label) {
  const metrics = await page.evaluate(() => {
    const overflow = document.documentElement.scrollWidth - window.innerWidth;
    const controls = Array.from(document.querySelectorAll('button, a.btn-link, input[type="search"]'));
    const tooSmall = controls
      .filter((el) => {
        const rect = el.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 && rect.height < 43.5;
      })
      .map((el) => ({ text: el.textContent?.trim() || el.id, height: el.getBoundingClientRect().height }));
    return { overflow, count: controls.length, tooSmall };
  });
  assert.ok(metrics.overflow <= 1, `${label}: unexpected horizontal overflow ${metrics.overflow}px`);
  assert.ok(metrics.count >= 6, `${label}: expected interactive controls`);
  assert.deepEqual(metrics.tooSmall, [], `${label}: controls below 44px height`);
}

async function runViewportScenario(browser, baseUrl, headCalls, viewport, label) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  const errors = [];
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
  page.on('pageerror', (err) => errors.push(String(err)));

  await page.goto(`${baseUrl}/apps/system/ui/index.html`, { waitUntil: 'networkidle' });
  assert.equal(await page.locator('.app-card').count(), 3);
  assert.match(await page.locator('#hubStatus').textContent(), /3 of 3 apps/);
  await assertLayoutAndTapTargets(page, `${label} initial`);

  await page.click('button[data-cat="storage"]');
  assert.equal(await page.locator('.app-card').count(), 1);
  assert.equal(await page.locator('a.btn-link[href="/api/files"]').count(), 1);

  await page.click('button[data-cat="all"]');
  await page.fill('#systemSearch', 'connections');
  assert.equal(await page.locator('.app-card').count(), 1);
  assert.equal(await page.locator('a.btn-link[href="/utilities"]').count(), 1);

  await page.fill('#systemSearch', 'no-such-system-app');
  assert.equal(await page.locator('#resetFiltersBtn').count(), 1);
  await page.click('#resetFiltersBtn');
  assert.equal(await page.locator('.app-card').count(), 3);

  const beforeProbes = headCalls.length;
  await page.click('#checkAppsBtn');
  await page.waitForSelector('[data-app="identity"] [data-probe-state="ready"]');
  await page.waitForSelector('[data-app="storage"] [data-probe-state="auth"]');
  await page.waitForSelector('[data-app="cloud"] [data-probe-state="missing"]');
  assert.equal(headCalls.length - beforeProbes, 3);
  assert.equal(await page.locator('[data-app="cloud"] a.btn-link[href="/cockpit/?view=store"]').count(), 1);
  assert.match(await page.locator('#hubStatus').textContent(), /1 installed · 1 sign-in required · 1 not installed/);
  await assertLayoutAndTapTargets(page, `${label} after probe`);

  const unexpectedErrors = errors.filter((e) => !e.includes('404 (Not Found)') && !e.includes('401 (Unauthorized)'));
  assert.deepEqual(unexpectedErrors, [], `${label}: unexpected console/page errors`);
  await context.close();
}

test('System Hub renders, filters, and probes install status at 1440x900 and 412x915', async () => {
  const { chromium } = loadPlaywright();
  const { server, baseUrl, headCalls } = await startHubServer({
    '/api/identity/': 200,
    '/api/storage': 401,
    '/apps/cloud/ui/index.html': 404,
  });
  const browser = await chromium.launch({ headless: true });
  try {
    await runViewportScenario(browser, baseUrl, headCalls, { width: 1440, height: 900 }, 'desktop');
    await runViewportScenario(browser, baseUrl, headCalls, { width: 412, height: 915 }, 'phone');
  } finally {
    await browser.close();
    await new Promise((r) => server.close(r));
  }
});
