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
const { chromium } = require(path.join(TOOLCHAIN, 'playwright'));

function loadLifeModules() {
  const orig = Module._load;
  Module._load = (req, ...rest) => (req === 'express' ? express : orig.call(Module, req, ...rest));
  try {
    const catPath = path.join(PKG, 'routes/life-catalog.js');
    const deskPath = path.join(PKG, 'routes/desk.js');
    delete require.cache[require.resolve(catPath)];
    delete require.cache[require.resolve(deskPath)];
    return { catalog: require(catPath), createLifeDeskRoutes: require(deskPath).createLifeDeskRoutes };
  } finally { Module._load = orig; }
}

async function createLifeHarness(t) {
  const { createLifeDeskRoutes } = loadLifeModules();
  const state = { authed: true };
  const app = express();
  app.use((req, _res, next) => {
    req.oidc = state.authed ? { isAuthenticated: () => true, user: { sub: 'life-member' } } : { isAuthenticated: () => false };
    next();
  });
  app.use('/api/life/desk', createLifeDeskRoutes({ appPackageDir: PKG }));
  app.get('/shared/ui/css/:f', (_q, r) => r.type('text/css').send(''));
  app.get('/shared/ui/js/:f', (_q, r) => r.type('application/javascript').send(''));
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  t.after(() => new Promise((r) => { server.closeAllConnections?.(); server.close(r); }));
  return { base: `http://127.0.0.1:${server.address().port}`, state };
}

async function assertLifeSummaryRoutes(base, state) {
  state.authed = false;
  assert.equal((await fetch(`${base}/api/life/desk/summary`)).status, 401);
  assert.equal((await fetch(`${base}/api/life/desk/directory.json`)).status, 401);
  assert.equal((await fetch(`${base}/api/life/desk/directory.md`)).status, 401);
  state.authed = true;
  for (const hdr of [
    'x-oshal-owner', 'x-oshal-tenant-id', 'x-tenant-id', 'x-oshal-principal-id',
    'x-oshal-user-sub', 'x-user-sub', 'x-owner-sub', 'x-forwarded-user', 'x-act-as',
  ]) {
    assert.equal((await fetch(`${base}/api/life/desk/summary`, { headers: { [hdr]: 'other' } })).status, 400, `summary rejects ${hdr}`);
    assert.equal((await fetch(`${base}/api/life/desk/directory.json`, { headers: { [hdr]: 'other' } })).status, 400, `json rejects ${hdr}`);
    assert.equal((await fetch(`${base}/api/life/desk/directory.md`, { headers: { [hdr]: 'other' } })).status, 400, `md rejects ${hdr}`);
  }
  assert.equal((await fetch(`${base}/api/life/desk/summary?readiness=bogus`)).status, 400);
  assert.equal((await fetch(`${base}/api/life/desk/directory.json?extra=1`)).status, 400);
  assert.equal((await fetch(`${base}/api/life/desk/directory.md?extra=1`)).status, 400);

  const sumHead = await fetch(`${base}/api/life/desk/summary`, { method: 'HEAD' });
  assert.equal(sumHead.status, 200);
  assert.equal(sumHead.headers.get('cache-control'), 'private, no-store');
  assert.equal(sumHead.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(sumHead.headers.get('x-export-count'), '8');
  assert.ok(Number(sumHead.headers.get('content-length')) > 40);
  assert.equal(await sumHead.text(), '');

  const sumRes = await fetch(`${base}/api/life/desk/summary`);
  assert.equal(sumRes.status, 200);
  assert.equal(sumRes.headers.get('cache-control'), 'private, no-store');
  assert.equal(sumRes.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(sumRes.headers.get('x-export-count'), '8');
  const sum = await sumRes.json();
  assert.equal(sum.schema, 'oshal.life.summary.v1');
  assert.equal(sum.summary.total, 8);
  assert.deepEqual(sum.summary.byReadiness, { ready: 1, partial: 3, 'connection-needed': 3, 'harness-needed': 1 });

  const appsHead = await fetch(`${base}/api/life/desk/apps?readiness=partial`, { method: 'HEAD' });
  assert.equal(appsHead.status, 200);
  assert.equal(appsHead.headers.get('x-export-count'), '3');
  assert.equal(await appsHead.text(), '');

  const appsRes = await fetch(`${base}/api/life/desk/apps?readiness=partial`);
  assert.equal(appsRes.status, 200);
  const appsBody = await appsRes.json();
  assert.equal(appsBody.summary.total, 3);
  assert.equal(appsBody.summary.byReadiness.partial, 3);

  const headCsv = await fetch(`${base}/api/life/desk/directory.csv?readiness=partial`, { method: 'HEAD' });
  assert.equal(headCsv.status, 200);
  assert.equal(headCsv.headers.get('x-export-count'), '3');
  assert.match(headCsv.headers.get('content-disposition') || '', /attachment; filename="life-apps-directory\.csv"/);
  assert.equal(await headCsv.text(), '');

  const headRes = await fetch(`${base}/api/life/desk/directory.json?readiness=partial`, { method: 'HEAD' });
  assert.equal(headRes.status, 200);
  assert.match(headRes.headers.get('content-disposition') || '', /attachment; filename="life-apps-directory\.json"/);
  assert.equal(headRes.headers.get('cache-control'), 'private, no-store');
  assert.equal(headRes.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(headRes.headers.get('x-export-count'), '3');
  assert.equal(await headRes.text(), '');

  const jsonRes = await fetch(`${base}/api/life/desk/directory.json?readiness=partial`);
  assert.equal(jsonRes.status, 200);
  const payload = await jsonRes.json();
  assert.equal(payload.schema, 'oshal.life.directory.v1');
  assert.equal(payload.summary.total, 3);
  assert.deepEqual(payload.apps.map((a) => a.slug), ['eats', 'purchasing', 'travel']);
  assert.equal(Object.prototype.hasOwnProperty.call(payload.apps[0], 'iframeUrl'), false, 'JSON export is strictly allowlisted');

  const headMd = await fetch(`${base}/api/life/desk/directory.md?readiness=partial`, { method: 'HEAD' });
  assert.equal(headMd.status, 200);
  assert.match(headMd.headers.get('content-disposition') || '', /attachment; filename="life-apps-directory\.md"/);
  assert.equal(headMd.headers.get('x-export-count'), '3');
  assert.equal(await headMd.text(), '');

  const mdRes = await fetch(`${base}/api/life/desk/directory.md?readiness=partial`);
  assert.equal(mdRes.status, 200);
  assert.match(mdRes.headers.get('content-type') || '', /^text\/markdown/i);
  const md = await mdRes.text();
  assert.match(md, /# Life Directory/);
  assert.match(md, /Order Food \(`eats`\)/);
  assert.doesNotMatch(md, /iframeUrl|\/api\/eats\/app/);
}

async function verifyLifeViewport(browser, base, width, height, mobile) {
  const ctx = await browser.newContext({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

  await page.goto(`${base}/api/life/desk`, { waitUntil: 'networkidle' });
  await page.locator('#lifeSummaryStrip .life-stat').nth(3).waitFor({ state: 'visible', timeout: 10000 });
  assert.equal(await page.locator('#lifeSummaryStrip .life-stat').count(), 4);

  await page.keyboard.press('Tab');
  const skipBox = await page.locator('.life-skip').boundingBox();
  assert.ok(skipBox && skipBox.x >= 0 && skipBox.height >= 44 && skipBox.width >= 44, `skip link visible on focus at ${width}px`);
  assert.equal(await page.locator('.life-skip').getAttribute('href'), '#lifeGrid');

  const partialBtn = page.locator('.life-stat[data-life-readiness="partial"]');
  assert.match((await partialBtn.textContent()) || '', /^3/);
  await partialBtn.click();
  assert.equal(await partialBtn.getAttribute('aria-pressed'), 'true');
  assert.equal(await page.locator('#lifeReadiness').inputValue(), 'partial');
  assert.equal(await page.locator('#lifeGrid .life-card').count(), 3);

  const jsonHref = await page.locator('#lifeExportJson').getAttribute('href');
  const mdHref = await page.locator('#lifeExportMd').getAttribute('href');
  assert.equal(jsonHref, '/api/life/desk/directory.json?readiness=partial');
  assert.equal(mdHref, '/api/life/desk/directory.md?readiness=partial');
  const jsonRes = await fetch(`${base}${jsonHref}`);
  assert.equal(jsonRes.status, 200);
  const exported = await jsonRes.json();
  assert.equal(exported.schema, 'oshal.life.directory.v1');
  assert.deepEqual(exported.apps.map((a) => a.slug), ['eats', 'purchasing', 'travel']);
  const mdRes = await fetch(`${base}${mdHref}`);
  assert.equal(mdRes.status, 200);
  assert.match(await mdRes.text(), /Order Food \(`eats`\)/);

  await page.focus('#lifeSearch');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#lifeReadiness').inputValue(), 'all');
  assert.equal(await page.locator('#lifeGrid .life-card').count(), 8);

  await page.focus('#lifeCategoryChips .life-chip[data-life-category=""]');
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-life-category')), 'Watch & Listen');

  const layout = await page.evaluate(() => {
    const small = [];
    for (const el of document.querySelectorAll('button, input, select, a')) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && (r.width < 44 || r.height < 44)) small.push({ id: el.id, tag: el.tagName, w: Math.round(r.width), h: Math.round(r.height) });
    }
    return { overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth, small };
  });
  assert.ok(layout.overflow <= 1, `zero overflow at ${width}px (delta=${layout.overflow})`);
  assert.deepEqual(layout.small, [], `all interactive controls >= 44x44 at ${width}px: ${JSON.stringify(layout.small)}`);
  assert.deepEqual(errors, [], `zero console/page errors at ${width}px: ${errors.join('; ')}`);
  await ctx.close();
}

test('summarizeLifeApps and buildLifeDirectoryJson compute exact readiness/category totals and allowlisted rows', () => {
  const { catalog } = loadLifeModules();
  assert.equal(catalog.csvCell('  =SUM(A1)'), "'  =SUM(A1)");
  assert.equal(catalog.findCallerOverrideHeader({ 'X-User-Sub': 'bob' }), 'x-user-sub');
  const summary = catalog.summarizeLifeApps(catalog.LIFE_APPS);
  assert.equal(summary.total, 8);
  assert.deepEqual(summary.byReadiness, { ready: 1, partial: 3, 'connection-needed': 3, 'harness-needed': 1 });
  assert.deepEqual(summary.byCategory, [
    { category: 'Watch & Listen', count: 2 },
    { category: 'Food & Errands', count: 2 },
    { category: 'Getting Around', count: 2 },
    { category: 'Money & Labs', count: 2 },
  ]);
  const json = catalog.buildLifeDirectoryJson(catalog.filterLifeApps(catalog.LIFE_APPS, { readiness: 'ready' }), { readiness: 'ready' }, '2026-12-19T18:00:00.000Z');
  assert.equal(json.schema, 'oshal.life.directory.v1');
  assert.equal(json.exportedAt, '2026-12-19T18:00:00.000Z');
  assert.equal(json.summary.total, 1);
  assert.deepEqual(Object.keys(json.apps[0]).sort(), ['category', 'label', 'openPath', 'readiness', 'readinessLabel', 'slug', 'summary']);
  const md = catalog.lifeDirectoryToMarkdown(catalog.filterLifeApps(catalog.LIFE_APPS, { readiness: 'ready' }), { readiness: 'ready' });
  assert.match(md, /Get a Ride \(`rides`\)/);
});

test('desktop 1440x900 & phone 412x915: Life Desk summary API, clickable readiness pills, skip-link focus, and native JSON export', async (t) => {
  const { base, state } = await createLifeHarness(t);
  await assertLifeSummaryRoutes(base, state);
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  for (const [w, h, mobile] of [[1440, 900, false], [412, 915, true]]) {
    await verifyLifeViewport(browser, base, w, h, mobile);
  }
});
