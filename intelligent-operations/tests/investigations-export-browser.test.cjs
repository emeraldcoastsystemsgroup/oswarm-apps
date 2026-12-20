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
const tcRequire = createRequire(path.join(ROOT, 'scripts', 'toolchain', 'package.json'));
const express = tcRequire('express');
const { chromium } = tcRequire('playwright');

function loadExperience() {
  const orig = Module._load;
  Module._load = function patched(req, parent, isMain) {
    if (req === 'express') return express;
    return orig.call(this, req, parent, isMain);
  };
  try {
    delete require.cache[require.resolve(path.join(PKG, 'routes', 'investigations-export.js'))];
    delete require.cache[require.resolve(path.join(PKG, 'routes', 'experience.js'))];
    return require(path.join(PKG, 'routes', 'experience.js'));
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
  const { createOperationsExperienceRoutes } = loadExperience();
  const inv1 = 'a'.repeat(64);
  const tk1 = '11111111-1111-4111-8111-111111111111';
  const dbInv = [
    { user_sub: 'alice', id: inv1, created_at: '2026-12-19T11:00:00Z', record: { id: inv1, deliveryId: 'd1', state: 'queued', ticketId: tk1, createdAt: '2026-12-19T11:00:00Z' } },
  ];
  const dbDel = [
    { user_sub: 'alice', id: 'd1', record: { normalized: { data: { alertType: '=NodeCpuHot <img src=x onerror=window.__xss=1>', severity: 'critical', environment: 'prod', resource: { kind: 'node', scope: 'c1', id: 'spark-1' } } } } },
  ];
  const pool = {
    async query(sql, params = []) {
      const q = String(sql);
      if (q.includes('FROM operations_investigations')) {
        return { rows: dbInv.filter((r) => r.user_sub === params[0]).map((r) => ({ record: r.record })) };
      }
      if (q.includes('FROM operations_deliveries')) {
        return { rows: dbDel.filter((r) => r.user_sub === params[0] && r.id === params[1]).map((r) => ({ record: r.record })) };
      }
      return { rows: [] };
    },
  };
  const ctx = {
    appPackageDir: PKG,
    pool,
    authorization: { registerResource() {} },
    store: { query: async () => [], put: async () => {} },
    ticketService: { getTicket: async (id) => (id === tk1 ? { id: tk1, ticketType: 'intelligent-operations', status: 'failed' } : null) },
  };

  const app = express();
  app.use((req, _res, next) => { req.oidc = { user: { sub: 'alice' } }; next(); });
  app.get('/favicon.ico', (_req, res) => res.status(204).end());
  app.get('/api/auth/user', (_req, res) => res.json({ authenticated: true, subject: 'alice', displayName: 'Alice' }));
  app.get('/api/tickets', (_req, res) => res.json({
    tickets: [{
      id: tk1, kind: 'intelligent-operations', status: 'failed',
      title: '[critical] =NodeCpuHot <img src=x onerror=window.__xss=1>',
      updated_at: '2026-12-19T11:05:00Z',
    }],
  }));
  app.get('/tickets/:id/work', (_req, res) => res.json({ work: [] }));
  app.get('/api/v1/workspace/:id/files', (_req, res) => res.json({ success: true, files: [] }));
  app.get('/shared/ui/js/jarvis-chat-frame.js', (_req, res) => res.type('application/javascript').send('export function mountJarvisChat(){return {destroy(){}};}\n'));
  app.get(/^\/shared\/.*\.css$/, (_req, res) => res.type('text/css').send(''));
  app.get(/^\/shared\/.*\.js$/, (_req, res) => res.type('application/javascript').send(''));
  app.use('/api/intelligent-operations', createOperationsExperienceRoutes(ctx));
  app.use('/api', (_req, res) => res.json({}));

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

test('Operations investigations export UI and stylesheets preserve pure DOM, skip-link, and reduced-motion guards', () => {
  const exportJs = fs.readFileSync(path.join(PKG, 'experience', 'investigations-export.js'), 'utf8');
  const expHtml = fs.readFileSync(path.join(PKG, 'experience', 'index.html'), 'utf8');
  const uiHtml = fs.readFileSync(path.join(PKG, 'ui', 'index.html'), 'utf8');
  const uiCss = fs.readFileSync(path.join(PKG, 'ui', 'operations.css'), 'utf8');
  assert.doesNotMatch(exportJs, /innerHTML\s*=/);
  assert.doesNotMatch(exportJs, /URL\.createObjectURL/);
  assert.match(expHtml, /class="skip skip-link" href="#main"/);
  assert.match(uiHtml, /class="skip skip-link" href="#main"/);
  assert.match(uiCss, /prefers-reduced-motion/);
});

for (const [label, viewport, isMobile] of [
  ['desktop 1440x900', { width: 1440, height: 900 }, false],
  ['phone 412x915', { width: 412, height: 915 }, true],
]) {
  test(`${label}: Operations RCA library supports skip-link, Escape detail close, Clear filters recovery, CSV/JSON/MD exports, and >= 44px controls`, { timeout: 60000 }, async (t) => {
    const fixture = await startFixture();
    const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
    t.after(async () => { await context.close(); await fixture.close(); });

    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

    await page.goto(`${fixture.base}/api/intelligent-operations/app#library`, { waitUntil: 'load' });
    await page.locator('#opsInvExportBar').waitFor({ state: 'visible' });
    assert.equal(await page.locator('a.skip-link').getAttribute('href'), '#main');
    assert.equal(await page.locator('main#main').getAttribute('tabindex'), '-1');

    assert.equal(await page.evaluate(() => Boolean(window.__xss)), false, 'XSS payload must stay inert');
    assert.match(await page.locator('#opsInvExportSummary').textContent(), /Export all saved investigations/);

    // Open RCA detail sheet and close via Escape restoring focus
    await page.locator('#rca-list .rca-catalogue-row').first().waitFor({ state: 'visible' });
    await page.locator('#rca-list .rca-catalogue-row').first().click();
    await page.locator('#rca-detail.open h2').waitFor({ state: 'visible' });
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.getElementById('rca-detail').classList.contains('open'));

    await page.selectOption('#rca-state', 'failed');
    await page.selectOption('#rca-severity', 'critical');
    await page.fill('#rca-search', 'NodeCpuHot');
    await page.locator('#opsClearInvFilters').waitFor({ state: 'visible' });

    const csvHref = await page.locator('#opsExportInvCsv').getAttribute('href');
    const jsonHref = await page.locator('#opsExportInvJson').getAttribute('href');
    const mdHref = await page.locator('#opsExportInvMd').getAttribute('href');
    assert.equal(csvHref, '/api/intelligent-operations/investigations/export.csv?state=failed&severity=critical&q=NodeCpuHot');
    assert.equal(jsonHref, '/api/intelligent-operations/investigations/export.json?state=failed&severity=critical&q=NodeCpuHot');
    assert.equal(mdHref, '/api/intelligent-operations/investigations/export.md?state=failed&severity=critical&q=NodeCpuHot');

    const csvText = await verifyDownload(page, fixture.base, csvHref, 'attachment; filename="intelligent-operations-investigations.csv"');
    assert.equal(csvText.trim().split('\r\n').length, 2);
    assert.match(csvText, /,'=NodeCpuHot <img src=x onerror=window\.__xss=1>,critical,prod,node,spark-1,/);

    const jsonText = await verifyDownload(page, fixture.base, jsonHref, 'attachment; filename="intelligent-operations-investigations.json"');
    const exported = JSON.parse(jsonText);
    assert.equal(exported.filteredCount, 1);
    assert.equal(exported.executionAuthorized, false);

    const mdText = await verifyDownload(page, fixture.base, mdHref, 'attachment; filename="intelligent-operations-investigations.md"');
    assert.match(mdText, /^# Intelligent Operations Investigations Export\n/);

    // Filtered-empty state shows #opsInvEmptyFilter and Clear filters recovers rows + focus
    await page.fill('#rca-search', 'no-matching-investigation-term');
    await page.locator('#opsInvEmptyFilter').waitFor({ state: 'visible' });
    await page.locator('#opsClearInvEmpty').click();
    assert.equal(await page.locator('#rca-search').inputValue(), '');
    assert.equal(await page.locator('#rca-state').inputValue(), '');
    assert.equal(await page.locator('#rca-severity').inputValue(), '');
    assert.equal(await page.locator('#rca-list .rca-catalogue-row').count(), 1);
    assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.id), 'rca-search');

    const metrics = await page.evaluate(() => {
      const overflow = document.documentElement.scrollWidth - window.innerWidth;
      const bar = document.getElementById('opsInvExportBar');
      const controls = Array.from(bar.querySelectorAll('a, button')).filter((el) => !el.hidden);
      const tooSmall = controls.filter((el) => el.getBoundingClientRect().height < 43.5).map((el) => el.id);
      return { overflow, tooSmall };
    });

    assert.ok(metrics.overflow <= 1, `${label}: horizontal overflow ${metrics.overflow}px`);
    assert.deepEqual(metrics.tooSmall, [], `${label}: export controls below 44px`);
    assert.deepEqual(errors, [], `${label}: unexpected console/page errors`);
  });
}
