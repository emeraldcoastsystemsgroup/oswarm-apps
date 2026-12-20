'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const Module = require('node:module');
const path = require('node:path');
const { createRequire } = require('node:module');
const { after, before, test } = require('node:test');

const PKG = path.resolve(__dirname, '..');
const ROOT = path.resolve(PKG, '..');
const UI_DIR = path.join(PKG, 'ui');
const tcRequire = createRequire(path.join(ROOT, 'scripts', 'toolchain', 'package.json'));
const express = tcRequire('express');
const { chromium } = tcRequire('playwright');

function loadQueueModule() {
  const orig = Module._load;
  Module._load = function patched(req, parent, isMain) {
    if (req === 'express') return express;
    return orig.call(this, req, parent, isMain);
  };
  try {
    delete require.cache[require.resolve(path.join(PKG, 'routes', 'processing-queue.js'))];
    return require(path.join(PKG, 'routes', 'processing-queue.js'));
  } finally {
    Module._load = orig;
  }
}

async function verifyDownload(page, base, href, expectedDisp) {
  const getResp = await page.request.get(`${base}${href}`);
  const headResp = await page.request.head(`${base}${href}`);
  assert.equal(getResp.status(), 200);
  assert.equal(headResp.status(), 200);
  assert.equal(getResp.headers()['content-disposition'], expectedDisp);
  assert.equal(headResp.headers()['content-disposition'], expectedDisp);
  assert.equal(getResp.headers()['cache-control'], 'private, no-store');
  assert.equal(getResp.headers()['x-content-type-options'], 'nosniff');
  const body = await getResp.text();
  assert.equal(getResp.headers()['content-length'], String(Buffer.byteLength(body, 'utf8')));
  assert.equal(headResp.headers()['content-length'], getResp.headers()['content-length']);
  return body;
}

async function startFixture() {
  const { createProcessingQueueRoutes } = loadQueueModule();
  const portTickets = [
    {
      ticketId: '=tk-5xx', id: '=tk-5xx', kind: 'intelligent-processing', ticketType: 'intelligent-processing',
      title: '=API 5xx burst <img src=x onerror=window.__xss=1>',
      status: 'awaiting_approval', position: { name: 'review' },
      createdAt: Date.parse('2026-12-19T10:00:00Z'), updatedAt: Date.parse('2026-12-19T11:00:00Z'),
    },
    {
      ticketId: 'tk-disk', id: 'tk-disk', kind: 'intelligent-processing', ticketType: 'intelligent-processing',
      title: 'Disk usage above 90%',
      status: 'queued', position: { name: 'investigate' },
      createdAt: Date.parse('2026-12-19T09:00:00Z'), updatedAt: Date.parse('2026-12-19T09:10:00Z'),
    },
  ];
  const app = express();
  app.use((req, _res, next) => { req.oidc = { user: { sub: 'alice' } }; next(); });
  app.get('/favicon.ico', (_req, res) => res.status(204).end());
  app.get('/shared/ui/css/:file', (_req, res) => res.type('text/css').send(''));
  app.get('/shared/ui/js/:file', (_req, res) => res.type('application/javascript').send(''));
  app.get('/apps/intelligent-processing/ui/:file', (req, res) => res.sendFile(path.join(UI_DIR, path.basename(req.params.file))));
  app.get('/api/tickets', (_req, res) => res.json({ tickets: portTickets }));
  app.use('/api/intelligent-processing/queue', createProcessingQueueRoutes({
    ticketService: { listTickets: async () => portTickets },
  }));

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    base: `http://127.0.0.1:${server.address().port}`,
    close: async () => {
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

let browser;
before(async () => { browser = await chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

test('Intelligent Processing UI uses pure DOM with zero innerHTML and zero URL.createObjectURL', () => {
  const html = fs.readFileSync(path.join(UI_DIR, 'index.html'), 'utf8');
  const exportJs = fs.readFileSync(path.join(UI_DIR, 'queue-export.js'), 'utf8');
  for (const src of [html, exportJs]) {
    assert.doesNotMatch(src, /innerHTML\s*=/);
    assert.doesNotMatch(src, /URL\.createObjectURL/);
  }
  assert.match(html, /class="skip-link" href="#processing-main"/);
  assert.match(html, /prefers-reduced-motion/);
});

for (const [label, viewport, isMobile] of [
  ['desktop 1440x900', { width: 1440, height: 900 }, false],
  ['phone 412x915', { width: 412, height: 915 }, true],
]) {
  test(`${label}: Intelligent Processing skip-link, Escape clear, filtered-empty recovery, CSV/JSON/MD exports, and >= 44px controls work cleanly`, { timeout: 60000 }, async (t) => {
    const fixture = await startFixture();
    const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
    t.after(async () => { await context.close(); await fixture.close(); });

    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

    await page.goto(`${fixture.base}/apps/intelligent-processing/ui/index.html`, { waitUntil: 'load' });
    await page.locator('#ipQueueExportBar').waitFor({ state: 'visible' });
    assert.equal(await page.locator('a.skip-link').getAttribute('href'), '#processing-main');
    assert.equal(await page.locator('main#processing-main').getAttribute('tabindex'), '-1');

    assert.equal(await page.evaluate(() => Boolean(window.__xss)), false, 'XSS payload must stay inert');
    assert.match(await page.locator('#ipQueueSummary').textContent(), /2 grouped alerts · 2 total tickets · 1 needing attention/);
    assert.equal(await page.locator('#rows tbody tr:visible').count(), 2);

    await page.selectOption('#filter', 'attention');
    assert.equal(await page.locator('#rows tbody tr:visible').count(), 1);
    await page.fill('#ipQueueSearch', '5xx');
    await page.locator('#ipClearFilters').waitFor({ state: 'visible' });

    const csvHref = await page.locator('#ipExportCsv').getAttribute('href');
    const jsonHref = await page.locator('#ipExportJson').getAttribute('href');
    const mdHref = await page.locator('#ipExportMd').getAttribute('href');
    assert.equal(csvHref, '/api/intelligent-processing/queue/export.csv?filter=attention&q=5xx');
    assert.equal(jsonHref, '/api/intelligent-processing/queue/export.json?filter=attention&q=5xx');
    assert.equal(mdHref, '/api/intelligent-processing/queue/export.md?filter=attention&q=5xx');

    const csvText = await verifyDownload(page, fixture.base, csvHref, 'attachment; filename="intelligent-processing-queue.csv"');
    assert.equal(csvText.trim().split('\r\n').length, 2);
    assert.match(csvText, /^'=tk-5xx,awaiting_approval,review,/m);

    const jsonText = await verifyDownload(page, fixture.base, jsonHref, 'attachment; filename="intelligent-processing-queue.json"');
    const exported = JSON.parse(jsonText);
    assert.equal(exported.filteredCount, 1);
    assert.equal(exported.executionAuthorized, false);

    const mdText = await verifyDownload(page, fixture.base, mdHref, 'attachment; filename="intelligent-processing-queue.md"');
    assert.match(mdText, /^# Intelligent Processing Queue Export\n/);

    // Escape clears search input cleanly
    await page.locator('#ipQueueSearch').press('Escape');
    assert.equal(await page.locator('#ipQueueSearch').inputValue(), '');

    // Filtered-empty state shows Clear filters button and restores all open alerts + focus to #ipQueueSearch
    await page.fill('#ipQueueSearch', 'no-matching-alert-term');
    await page.locator('#ipFilteredEmpty').waitFor({ state: 'visible' });
    await page.locator('#ipClearEmpty').click();
    assert.equal(await page.locator('#ipQueueSearch').inputValue(), '');
    assert.equal(await page.locator('#filter').inputValue(), 'open');
    assert.equal(await page.locator('#rows tbody tr:visible').count(), 2);
    assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.id), 'ipQueueSearch');

    const metrics = await page.evaluate((checkMobile) => {
      const overflow = document.documentElement.scrollWidth - window.innerWidth;
      const bar = document.getElementById('ipQueueExportBar');
      const controls = Array.from(bar.querySelectorAll('input, a, button')).filter((c) => !c.hidden);
      const tooSmall = controls.filter((c) => c.getBoundingClientRect().height < 43.5).map((c) => c.id);
      const tinyFont = checkMobile
        ? Array.from(bar.querySelectorAll('input')).filter((c) => parseFloat(getComputedStyle(c).fontSize) < 16).map((c) => c.id)
        : [];
      return { overflow, tooSmall, tinyFont };
    }, isMobile);

    assert.ok(metrics.overflow <= 1, `${label}: horizontal overflow ${metrics.overflow}px`);
    assert.deepEqual(metrics.tooSmall, [], `${label}: controls below 44px`);
    assert.deepEqual(metrics.tinyFont, [], `${label}: mobile input font < 16px`);
    assert.deepEqual(errors, [], `${label}: unexpected console/page errors`);
  });
}
