'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const test = require('node:test');

const PKG = path.resolve(__dirname, '..');
const rawTc = process.env.STORE_CI_TOOLCHAIN || path.resolve(PKG, '../scripts/toolchain/node_modules');
const TOOLCHAIN = fs.existsSync(path.join(rawTc, 'node_modules', 'express')) ? path.join(rawTc, 'node_modules') : rawTc;
const express = require(path.join(TOOLCHAIN, 'express'));
const yaml = require(path.join(TOOLCHAIN, 'js-yaml'));
const { chromium } = require(path.join(TOOLCHAIN, 'playwright'));

function loadLifeModules() {
  const orig = Module._load;
  Module._load = function patched(req, ...rest) {
    if (req === 'express') return express;
    return orig.call(this, req, ...rest);
  };
  try {
    const catPath = path.join(PKG, 'routes/life-catalog.js');
    const deskPath = path.join(PKG, 'routes/desk.js');
    delete require.cache[require.resolve(catPath)];
    delete require.cache[require.resolve(deskPath)];
    return {
      catalog: require(catPath),
      createLifeDeskRoutes: require(deskPath).createLifeDeskRoutes,
    };
  } finally { Module._load = orig; }
}

const manifest = yaml.load(fs.readFileSync(path.join(PKG, 'oshal-app.yaml'), 'utf8'));
const { catalog, createLifeDeskRoutes } = loadLifeModules();

test('Life manifest declares hideAssistant, mounts /api/life/desk, and stays in parity with LIFE_APPS and no-rail copy rules', async () => {
  assert.equal(manifest.ribbon.hideAssistant, true, 'Life hides the shell assistant orb so member in-page concierges keep single-entry compliance');
  const route = manifest.routes.find((r) => r.mountPath === '/api/life/desk');
  assert.ok(route, 'routes/desk.js is mounted at /api/life/desk');
  assert.deepEqual([route.module, route.factory, route.auth, route.requiresAuth, route.requiresAi],
    ['routes/desk.js', 'createLifeDeskRoutes', 'oidc', true, false]);
  const optionalSlugs = [...manifest.dependencies.optional.apps].sort();
  const catalogSlugs = catalog.LIFE_APPS.map((a) => a.slug).sort();
  assert.deepEqual(catalogSlugs, optionalSlugs, 'LIFE_APPS covers every declared optional member app');
  for (const app of catalog.LIFE_APPS) {
    const tab = manifest.ui.static.find((t) => t.toolName === app.toolName);
    assert.ok(tab, `manifest ui.static includes ${app.toolName}`);
    assert.equal(tab.label, app.label);
    assert.equal(tab.iframeUrl, app.iframeUrl);
  }
  const { NO_RAIL_PROVIDERS } = await import(path.resolve(PKG, '..', 'scripts', 'check-connector-copy.mjs'));
  const combinedText = catalog.LIFE_APPS.map((a) => `${a.label}: ${a.summary}`).join('\n')
    + '\n' + fs.readFileSync(path.join(PKG, 'tools/desk.html'), 'utf8');
  for (const name of NO_RAIL_PROVIDERS) {
    assert.doesNotMatch(combinedText, new RegExp(`\\b${name}\\s+(connection|key|token|account)\\b|\\b(connect|add)\\s+(your\\s+)?${name}\\b`, 'i'), name);
  }
});

test('life-catalog filters cleanly, neutralizes CSV formulas, and refuses invalid query filters', () => {
  assert.equal(catalog.csvCell('=SUM(A1)'), "'=SUM(A1)");
  assert.equal(catalog.csvCell('+cmd'), "'+cmd");
  assert.deepEqual(catalog.filterLifeApps(catalog.LIFE_APPS, { readiness: 'ready' }).map((a) => a.slug), ['rides']);
  assert.deepEqual(catalog.filterLifeApps(catalog.LIFE_APPS, { category: 'Watch & Listen' }).map((a) => a.slug), ['movies', 'spotify']);
  const csv = catalog.lifeDirectoryToCsv(catalog.LIFE_APPS);
  assert.ok(csv.startsWith('App,Category,Readiness,What Works & Requirements,Open Path\r\n'));
  assert.match(csv, /Get a Ride,Getting Around,Works right away,/);
  assert.throws(() => catalog.parseDeskFilter({ readiness: 'bogus' }));
  assert.throws(() => catalog.parseDeskFilter({ extra: '1' }));
});

test('desktop 1440x900 & phone 412x915: Life Desk filters all 8 apps, serves native CSV export, and meets >= 44x44 targets', async (t) => {
  let authed = true;
  const app = express();
  app.use((req, _res, next) => {
    req.oidc = authed ? { isAuthenticated: () => true, user: { sub: 'life-user' } } : { isAuthenticated: () => false };
    next();
  });
  app.use('/api/life/desk', createLifeDeskRoutes({ appPackageDir: PKG }));
  app.get('/shared/ui/css/:f', (_q, r) => r.type('text/css').send(''));
  app.get('/shared/ui/js/:f', (_q, r) => r.type('application/javascript').send(''));
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  t.after(() => new Promise((r) => { server.closeAllConnections?.(); server.close(r); }));
  const base = 'http://127.0.0.1:' + server.address().port;

  // Auth + guard checks.
  authed = false;
  assert.equal((await fetch(`${base}/api/life/desk/apps`)).status, 401);
  assert.equal((await fetch(`${base}/api/life/desk/directory.csv`)).status, 401);
  authed = true;
  assert.equal((await fetch(`${base}/api/life/desk/apps`, { headers: { 'x-oshal-owner': 'other' } })).status, 400);
  assert.equal((await fetch(`${base}/api/life/desk/directory.csv?readiness=invalid`)).status, 400);

  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());

  for (const [width, height, mobile] of [[1440, 900, false], [412, 915, true]]) {
    const ctx = await browser.newContext({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${base}/api/life/desk`, { waitUntil: 'networkidle' });
    await page.locator('#lifeGrid .life-card').nth(7).waitFor({ state: 'visible', timeout: 10000 });
    assert.equal(await page.locator('#lifeGrid .life-card').count(), 8);

    const metrics = await page.evaluate(() => {
      const small = [];
      for (const el of document.querySelectorAll('button, input, select, a')) {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0 && (r.width < 44 || r.height < 44)) {
          small.push({ tag: el.tagName, id: el.id, text: el.textContent?.trim(), w: Math.round(r.width), h: Math.round(r.height) });
        }
      }
      return { overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth, small };
    });
    assert.ok(metrics.overflow <= 1, `zero horizontal overflow at ${width}px (delta=${metrics.overflow})`);
    assert.deepEqual(metrics.small, [], `all visible controls >= 44x44 at ${width}px: ${JSON.stringify(metrics.small)}`);

    // Filter by Readiness = ready -> shows Get a Ride and updates native CSV export href.
    await page.locator('#lifeReadiness').selectOption('ready');
    assert.equal(await page.locator('#lifeGrid .life-card').count(), 1);
    assert.equal(await page.locator('#lifeGrid .life-card').first().getAttribute('data-life-slug'), 'rides');
    const csvHref = await page.locator('#lifeExportCsv').getAttribute('href');
    assert.equal(csvHref, '/api/life/desk/directory.csv?readiness=ready');
    const csvRes = await fetch(`${base}${csvHref}`);
    assert.equal(csvRes.status, 200);
    assert.match(csvRes.headers.get('content-type') || '', /^text\/csv/i);
    assert.match(csvRes.headers.get('content-disposition') || '', /attachment; filename="life-apps-directory\.csv"/);
    assert.equal(csvRes.headers.get('x-content-type-options'), 'nosniff');
    const csvText = await csvRes.text();
    assert.match(csvText, /Get a Ride/);
    assert.doesNotMatch(csvText, /Movies & TV/);

    // Clear -> restores all 8 apps, then filter by Category = Watch & Listen -> shows 2 apps.
    await page.locator('#lifeClearBtn').click();
    assert.equal(await page.locator('#lifeGrid .life-card').count(), 8);
    await page.locator('.life-chip[data-life-category="Watch & Listen"]').click();
    assert.equal(await page.locator('#lifeGrid .life-card').count(), 2);

    assert.deepEqual(errors, [], `zero pageerrors at ${width}px: ${errors.join('; ')}`);
    await ctx.close();
  }
});
