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
    if (urlPath === '/apps/games/ui/index.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(fs.readFileSync(path.join(UI_DIR, 'index.html'), 'utf8'));
      return;
    }
    if (urlPath === '/apps/games/ui/games-hub.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(fs.readFileSync(path.join(UI_DIR, 'games-hub.js'), 'utf8'));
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
  await page.addInitScript(() => {
    window.__copiedCatalog = null;
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (text) => { window.__copiedCatalog = text; },
      },
    });
  });
  const errors = [];
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
  page.on('pageerror', (err) => errors.push(String(err)));

  // Deep-link filter loads cleanly while ignoring unknown/scope-override parameters.
  const probesBeforeLoad = headCalls.length;
  await page.goto(`${baseUrl}/apps/games/ui/index.html?category=tv&ownerSub=foreign-user`, { waitUntil: 'networkidle' });
  assert.equal(headCalls.length, probesBeforeLoad, `${label}: zero background HEAD probes on initial load`);
  assert.equal(await page.getAttribute('button[data-cat="tv"]', 'aria-pressed'), 'true');
  assert.equal(await page.locator('.game-card').count(), 2);
  assert.equal(await page.locator('a.btn-link[href="/api/dnd/table?mode=tv"]').count(), 1);
  assert.equal(await page.locator('a.btn-link[href="/api/game-show/stage?view=tv"]').count(), 1);
  assert.match(await page.locator('#hubSummaryChips').innerText(), /2 of 2 games/);
  assert.match(await page.locator('#hubSummaryChips').innerText(), /2 modes/);
  assert.equal(await page.locator('#clearFiltersBtn').isDisabled(), false);
  assert.equal((await page.locator('body').innerText()).includes('foreign-user'), false);
  assert.equal(new URL(page.url()).search, '?category=tv');
  await assertLayoutAndTapTargets(page, `${label} deep-link`);

  // Clear filters button resets to all 2 games and 6 modes.
  await page.click('#clearFiltersBtn');
  assert.equal(await page.locator('#clearFiltersBtn').isDisabled(), true);
  assert.match(await page.locator('#hubSummaryChips').innerText(), /6 modes/);

  // Keyboard ArrowRight moves category chip from All games -> Tabletop RPG.
  await page.focus('button[data-cat="all"]');
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.getAttribute('button[data-cat="rpg"]', 'aria-pressed'), 'true');
  assert.equal(await page.locator('.game-card').count(), 1);

  await page.click('button[data-cat="all"]');
  await page.fill('#gamesSearch', 'clicker');
  assert.equal(await page.locator('.game-card').count(), 1);
  assert.equal(await page.locator('a.btn-link[href="/api/game-show/stage?view=clicker"]').count(), 1);

  // Escape inside #gamesSearch clears active search cleanly.
  await page.focus('#gamesSearch');
  await page.keyboard.press('Escape');
  assert.equal(await page.inputValue('#gamesSearch'), '');
  assert.equal(await page.locator('.game-card').count(), 2);

  await page.fill('#gamesSearch', 'no-such-game');
  assert.equal(await page.locator('#resetFiltersBtn').count(), 1);
  await page.click('#resetFiltersBtn');
  assert.equal(await page.locator('.game-card').count(), 2);

  const beforeProbes = headCalls.length;
  await page.click('#checkGamesBtn');
  await page.waitForSelector('[data-game="dnd"] [data-probe-state="ready"]');
  await page.waitForSelector('[data-game="game-show"] [data-probe-state="missing"]');
  assert.equal(headCalls.length - beforeProbes, 2);
  assert.equal(await page.locator('[data-game="game-show"] a.btn-link[href="/cockpit/?view=store"]').count(), 1);
  assert.match(await page.locator('#hubSummaryChips').innerText(), /1 installed/);
  assert.match(await page.locator('#hubSummaryChips').innerText(), /1 not installed/);

  // Copy catalog JSON produces a valid schema snapshot including live probe statuses.
  await page.click('#copyCatalogBtn');
  const copied = await page.evaluate(() => window.__copiedCatalog);
  assert.ok(copied, `${label}: expected copied catalog JSON`);
  const parsed = JSON.parse(copied);
  assert.equal(parsed.schema, 'oshal.games.hub.catalog.v1');
  assert.equal(parsed.summary.installedCount, 1);
  assert.equal(parsed.summary.missingCount, 1);
  await assertLayoutAndTapTargets(page, `${label} after probe`);

  const unexpectedErrors = errors.filter((e) => !e.includes('404 (Not Found)'));
  assert.deepEqual(unexpectedErrors, [], `${label}: unexpected console/page errors`);
  await context.close();
}

test('Games Hub renders, filters, and probes install status at 1440x900 and 412x915', async () => {
  const { chromium } = loadPlaywright();
  const { server, baseUrl, headCalls } = await startHubServer({
    '/api/dnd/table': 200,
    '/api/game-show/stage': 404,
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
