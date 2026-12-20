/**
 * -----------------------------------------------------------------------------
 * @module recap-history-browser.test
 */
'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');

const PKG = path.resolve(__dirname, '..');

function loadToolchain(name) {
  const roots = [
    process.env.STORE_CI_TOOLCHAIN,
    process.env.OSHAL_CORE_ROOT && path.join(process.env.OSHAL_CORE_ROOT, 'node_modules'),
    path.resolve(PKG, '../scripts/toolchain/node_modules'),
  ].filter(Boolean);
  for (const root of roots) {
    const candidate = path.join(root, name);
    if (fs.existsSync(candidate)) return require(candidate);
  }
  return require(name);
}

function loadCompiledFactories(expressMod) {
  const origLoad = Module._load;
  Module._load = function patched(request, parent, isMain) {
    if (request === 'express') return expressMod;
    return origLoad.call(this, request, parent, isMain);
  };
  try {
    const reviewFile = require.resolve(path.join(PKG, 'routes', 'review.js'));
    const homeFile = require.resolve(path.join(PKG, 'routes', 'home-summary.js'));
    delete require.cache[reviewFile];
    delete require.cache[homeFile];
    return {
      createReviewRoutes: require(reviewFile).createReviewRoutes,
      createHomeSummaryRoutes: require(homeFile).createHomeSummaryRoutes,
    };
  } finally {
    Module._load = origLoad;
  }
}

const HISTORY_ROWS = [
  { session_day: '2026-11-18', recap_at: '2026-11-18T22:10:00.000Z', recap_summary: '=NVDA momentum session closed +1.4%.' },
  { session_day: '2026-11-17', recap_at: null, recap_summary: null },
  { session_day: '2026-11-14', recap_at: '2026-11-14T22:04:00.000Z', recap_summary: 'Index rebalance session held steady.' },
];

function createPool() {
  return {
    async query(arg) {
      const sql = String(typeof arg === 'string' ? arg : arg.text);
      if (/AS sessions/.test(sql)) return { rows: [{ sessions: '3', recaps: '2', missed: '1' }] };
      if (/AS review/.test(sql)) return { rows: [{ review: '0' }] };
      if (/FROM tickets/.test(sql)) return { rows: [] };
      if (/AS session_day/.test(sql)) return { rows: HISTORY_ROWS };
      return { rows: [] };
    },
  };
}

async function verifyDownload(context, baseOrigin, href, expectedDisposition) {
  const getResp = await context.request.get(`${baseOrigin}${href}`);
  const headResp = await context.request.head(`${baseOrigin}${href}`);
  assert.equal(getResp.status(), 200);
  assert.equal(headResp.status(), 200);
  assert.equal(getResp.headers()['x-content-type-options'], 'nosniff');
  assert.equal(getResp.headers()['cache-control'], 'private, no-store');
  assert.equal(getResp.headers()['content-disposition'], expectedDisposition);
  assert.equal(headResp.headers()['content-disposition'], expectedDisposition);
  const body = await getResp.text();
  assert.equal(getResp.headers()['content-length'], String(Buffer.byteLength(body, 'utf8')));
  assert.equal(headResp.headers()['content-length'], getResp.headers()['content-length']);
  return body;
}

let browser;
let server;
let origin;

before(async () => {
  const express = loadToolchain('express');
  const { chromium } = loadToolchain('playwright');
  const { createReviewRoutes, createHomeSummaryRoutes } = loadCompiledFactories(express);
  const pool = createPool();
  const app = express();
  app.use((req, _res, next) => {
    req.oidc = { isAuthenticated: () => true, user: { sub: 'browser-owner' } };
    next();
  });
  app.get('/cockpit/js/app-handoff.js', (_req, res) => res.type('application/javascript').send('export function receiveHandoff() {}'));
  app.get('/cockpit/js/app-workflows.js', (_req, res) => res.type('application/javascript').send('export async function mountConnectedActions() {}'));
  app.get('/shared/ui/css/:file', (_req, res) => res.type('text/css').send(''));
  app.get('/shared/ui/js/:file', (_req, res) => res.type('application/javascript').send(''));
  app.get('/ui/kernel/table.js', (_req, res) => res.type('application/javascript').send(''));
  app.use('/api/daily-trade-recap/home-summary', createHomeSummaryRoutes({ pool, appPackageDir: PKG }));
  app.use('/api/daily-trade-recap', createReviewRoutes({ pool, appPackageDir: PKG }));
  server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ headless: true });
});

after(async () => {
  await browser?.close();
  if (server) await new Promise((resolve) => server.close(resolve));
});

test('tools/review.html stays pure-DOM with zero innerHTML and zero URL.createObjectURL', () => {
  const src = fs.readFileSync(path.join(PKG, 'tools', 'review.html'), 'utf8');
  assert.doesNotMatch(src, /innerHTML\s*=/);
  assert.doesNotMatch(src, /URL\.createObjectURL/);
  assert.match(src, /prefers-reduced-motion/);
  assert.match(src, /class="skip-link" href="#recap-main"/);
});

for (const [label, viewport, isMobile] of [
  ['desktop 1440x900', { width: 1440, height: 900 }, false],
  ['phone 412x915', { width: 412, height: 915 }, true],
]) {
  test(`${label}: Recap archive supports skip-link, Escape disclosure focus restore, CSV/JSON/MD downloads, Clear filters recovery, >= 44px controls, and zero overflow`, async () => {
    const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
    const page = await context.newPage();
    const pageErrors = [];
    const consoleErrors = [];
    page.on('pageerror', (e) => pageErrors.push(String(e)));
    page.on('console', (msg) => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });
    try {
      await page.goto(`${origin}/api/daily-trade-recap/review`, { waitUntil: 'load' });
      await page.locator('#loadArchiveBtn').waitFor({ state: 'visible', timeout: 10000 });
      assert.equal(await page.locator('a.skip-link').getAttribute('href'), '#recap-main');
      assert.equal(await page.locator('main#recap-main').getAttribute('tabindex'), '-1');

      await page.locator('#loadArchiveBtn').click();
      await page.locator('#archiveSummary .archive-stat').first().waitFor({ state: 'visible', timeout: 10000 });
      const statsText = await page.locator('#archiveSummary').innerText();
      assert.match(statsText, /66\.7%/);
      assert.match(statsText, /2 \/ 3/);
      assert.match(statsText, /1d/);

      const summaryEl = page.locator('#archiveResults details.recap-summary summary').first();
      await summaryEl.click();
      await page.locator('#archiveResults details.recap-summary p').first().waitFor({ state: 'visible' });
      assert.match(await page.locator('#archiveResults').innerText(), /NVDA momentum session/);
      await summaryEl.press('Escape');
      const escapeState = await page.evaluate(() => ({
        open: document.querySelector('#archiveResults details.recap-summary').open,
        focusedTag: document.activeElement && document.activeElement.tagName,
      }));
      assert.equal(escapeState.open, false, 'Escape closes open recap disclosure');
      assert.equal(escapeState.focusedTag, 'SUMMARY', 'Escape restores focus to disclosure summary');

      await page.locator('#archiveStatus').selectOption('recorded');
      await page.locator('#archiveSearch').fill('NVDA');
      await page.locator('#clearArchiveFilters').waitFor({ state: 'visible' });
      await page.locator('#loadArchiveBtn').click();
      await page.waitForFunction(() => document.querySelectorAll('#archiveResults tbody tr').length === 1);

      const csvHref = await page.locator('#exportRecapCsv').getAttribute('href');
      const jsonHref = await page.locator('#exportRecapJson').getAttribute('href');
      const mdHref = await page.locator('#exportRecapMd').getAttribute('href');
      assert.match(csvHref, /\/api\/daily-trade-recap\/export\.csv\?days=30&status=recorded&q=NVDA$/);
      assert.match(jsonHref, /\/api\/daily-trade-recap\/export\.json\?days=30&status=recorded&q=NVDA$/);
      assert.match(mdHref, /\/api\/daily-trade-recap\/export\.md\?days=30&status=recorded&q=NVDA$/);

      const csvBody = await verifyDownload(context, origin, csvHref, 'attachment; filename="daily-trade-recap-history.csv"');
      assert.match(csvBody, /^session_day,status,recap_at,summary\r\n/);
      assert.match(csvBody, /'=NVDA momentum session closed \+1\.4%\./);

      const jsonBody = await verifyDownload(context, origin, jsonHref, 'attachment; filename="daily-trade-recap-history.json"');
      assert.equal(JSON.parse(jsonBody).sessions.length, 1);

      const mdBody = await verifyDownload(context, origin, mdHref, 'attachment; filename="daily-trade-recap-history.md"');
      assert.match(mdBody, /^# Daily Trade Recap History\n/);

      const layout = await page.evaluate(() => {
        const selectors = [
          '#refresh', '#archiveDays', '#archiveStatus', '#archiveSearch',
          '#loadArchiveBtn', '#clearArchiveFilters', '#exportRecapCsv', '#exportRecapJson', '#exportRecapMd',
        ];
        const heights = {};
        for (const s of selectors) {
          const r = document.querySelector(s).getBoundingClientRect();
          heights[s] = Math.round(r.height);
        }
        return {
          overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
          heights,
        };
      });
      assert.equal(layout.overflowX, false, `zero horizontal overflow at ${label}`);
      for (const [sel, h] of Object.entries(layout.heights)) {
        assert.ok(h >= 44, `${label} ${sel} height >= 44px (got ${h})`);
      }

      await page.locator('#archiveSearch').fill('no-such-recap-term');
      await page.locator('#loadArchiveBtn').click();
      await page.locator('#clearArchiveEmpty').waitFor({ state: 'visible' });
      assert.ok(Math.round((await page.locator('#clearArchiveEmpty').boundingBox()).height) >= 44);
      await page.locator('#clearArchiveEmpty').click();
      await page.waitForFunction(() => document.querySelectorAll('#archiveResults tbody tr').length === 3);
      assert.equal(await page.locator('#archiveSearch').inputValue(), '');
      assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.id), 'archiveSearch');
      assert.equal(await page.locator('#clearArchiveFilters').isVisible(), false);

      assert.deepEqual(pageErrors, [], `zero page errors: ${pageErrors.join('; ')}`);
      assert.deepEqual(consoleErrors, [], `zero console errors: ${consoleErrors.join('; ')}`);
    } finally {
      await context.close();
    }
  });
}
