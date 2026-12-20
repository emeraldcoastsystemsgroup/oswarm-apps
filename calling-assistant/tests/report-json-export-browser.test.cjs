'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const fs = require('node:fs');
const { createRequire } = require('node:module');

const PKG = path.resolve(__dirname, '..');
const rawTc = process.env.STORE_CI_TOOLCHAIN || path.resolve(PKG, '../scripts/toolchain/node_modules');
const TOOLCHAIN = fs.existsSync(path.join(rawTc, 'node_modules', 'express')) ? path.join(rawTc, 'node_modules') : rawTc;
const reqTc = createRequire(path.join(TOOLCHAIN, 'index.js'));
const express = reqTc('express');
const { chromium } = reqTc('playwright');
const exportLib = require('../routes/report-export.js');
const { defaults } = require('../routes/policy.js');

test('report-export unit: strict filters, secret/phone redaction, and allowlisted JSON export', () => {
  assert.equal(exportLib.parseStrictTaskFilters({ owner: 'bob' }).ok, false);
  assert.deepEqual(exportLib.parseStrictTaskFilters({ status: 'completed', q: 'claims' }), {
    ok: true, filters: { status: 'completed', q: 'claims' },
  });

  const sampleSid = 'AC' + '0123456789abcdef0123456789abcdef';
  const scrubbed = exportLib.scrubCallingText(`Dialed +12025550199 with Bearer topsecret123 via ${sampleSid}`);
  assert.equal(scrubbed.includes('+12025550199'), false);
  assert.equal(scrubbed.includes('topsecret123'), false);
  assert.equal(scrubbed.includes(sampleSid), false);
  assert.match(scrubbed, /\[redacted-phone\]/);
  assert.match(scrubbed, /Bearer \[redacted\]/);
  assert.match(scrubbed, /\[redacted-sid\]/);

  const runs = [
    { id: 'run-1', status: 'completed', outcome: 'Transferred to +12025550100', owner_sub: 'alice-secret', created_at: '2026-12-19T18:00:00Z' },
    { id: 'run-2', status: 'failed', outcome: 'handoff_busy', owner_sub: 'alice-secret', created_at: '2026-12-19T17:00:00Z' },
  ];
  const json = exportLib.buildCallReportsJsonExport(runs, [runs[0]], { status: 'completed', q: '' }, '2026-12-19T19:00:00Z');
  assert.equal(JSON.stringify(json).includes('alice-secret'), false);
  assert.equal(JSON.stringify(json).includes('+12025550100'), false);
  assert.equal(json.summary.total, 2);
  assert.equal(json.summary.matched, 1);
  assert.equal(json.tasks[0].outcome, 'Transferred to [redacted-phone]');
});

const FIXTURE_RUNS = {
  'alice|iss': [
    { id: 'run-a1', status: 'completed', outcome: 'reached_claims_+12025550199', created_at: '2026-12-19T18:00:00Z' },
    { id: 'run-a2', status: 'failed', outcome: 'handoff_busy', created_at: '2026-12-19T17:00:00Z' },
  ],
  'bob|iss': [
    { id: 'run-b1', status: 'completed', outcome: 'bob_private_call', created_at: '2026-12-19T19:00:00Z' },
  ],
};

async function startCallingExportServer() {
  let activeActor = { isActive: true, sub: 'alice', issuer: 'iss' };
  const ctx = { pool: { async query(_sql, [sub, issuer]) { return { rows: FIXTURE_RUNS[`${sub}|${issuer}`] || [] }; } } };
  const router = express.Router();
  router.get('/app', (_req, res) => res.sendFile(path.join(PKG, 'ui', 'index.html')));
  router.get('/client.js', (_req, res) => res.sendFile(path.join(PKG, 'ui', 'client.js')));
  router.get('/config', (_req, res) => res.json({
    config: defaults, connections: [{ id: '11111111-1111-4111-8111-111111111111', label: 'Fixture Twilio', scope: 'personal' }],
    providers: [{ id: 'local-stt', configured: true }], effectiveEnabled: false,
  }));
  router.get('/tasks', (_req, res) => res.json({ tasks: FIXTURE_RUNS[`${activeActor.sub}|${activeActor.issuer}`] || [] }));
  const actor = () => {
    if (!activeActor) throw Object.assign(new Error('signed_in_owner_required'), { status: 401, code: 'signed_in_owner_required' });
    return activeActor;
  };
  const handle = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch((e) => (
    res.headersSent ? next(e) : res.status(e.status || 503).json({ error: e.code || 'calling_service_unavailable' })
  ));
  exportLib.registerCallReportExportRoutes(router, { ctx, actor, handle });

  const app = express();
  app.get('/favicon.ico', (_req, res) => res.status(204).end());
  app.get(/^\/shared\/.*\.css$/, (_req, res) => res.type('css').send(''));
  app.get(/^\/shared\/.*\.js$/, (_req, res) => res.type('js').send(''));
  app.use('/api/calling-assistant', router);
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    base: `http://127.0.0.1:${server.address().port}`,
    setActor(a) { activeActor = a; },
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

test('GET and HEAD /reports/export.json enforce auth, override guards, owner scoping, and redaction', async (t) => {
  const srv = await startCallingExportServer();
  t.after(() => srv.close());

  srv.setActor(null);
  assert.equal((await fetch(`${srv.base}/api/calling-assistant/reports/export.json`)).status, 401);

  srv.setActor({ isActive: true, sub: 'alice', issuer: 'iss' });
  assert.equal((await fetch(`${srv.base}/api/calling-assistant/reports/export.json`, { headers: { 'x-oshal-owner': 'bob' } })).status, 400);
  assert.equal((await fetch(`${srv.base}/api/calling-assistant/reports/export.json?owner=bob`)).status, 400);

  const headRes = await fetch(`${srv.base}/api/calling-assistant/reports/export.json?status=completed`, { method: 'HEAD' });
  assert.equal(headRes.status, 200);
  assert.equal(headRes.headers.get('content-disposition'), 'attachment; filename="calling-reports.json"');
  assert.equal(headRes.headers.get('cache-control'), 'private, no-store');
  assert.equal(headRes.headers.get('x-content-type-options'), 'nosniff');

  const jsonRes = await fetch(`${srv.base}/api/calling-assistant/reports/export.json?status=completed`);
  const body = await jsonRes.json();
  assert.equal(body.summary.total, 2);
  assert.equal(body.summary.matched, 1);
  assert.equal(body.tasks[0].id, 'run-a1');
  assert.equal(JSON.stringify(body).includes('bob_private_call'), false);
  assert.equal(JSON.stringify(body).includes('+12025550199'), false);
});

async function verifyCallingViewport(browser, srv, viewport, isMobile) {
  const ctx = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
  const page = await ctx.newPage();
  const pageErrors = [], consoleErrors = [], failed404 = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('response', (r) => { if (r.status() === 404) failed404.push(r.url()); });

  await page.goto(`${srv.base}/api/calling-assistant/app`, { waitUntil: 'networkidle' });
  await page.waitForSelector('#taskStatusChips button');

  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement?.classList.contains('skip-link')), true);

  await page.click('#taskStatusChips button[data-status-chip="failed"]');
  assert.equal(await page.locator('#taskStatus').inputValue(), 'failed');
  assert.equal(await page.locator('#tasks .task').count(), 1);
  const href = await page.locator('#exportTasksJson').getAttribute('href');
  assert.equal(href, '/api/calling-assistant/reports/export.json?status=failed');
  const dl = await fetch(`${srv.base}${href}`);
  assert.equal(dl.status, 200);
  assert.equal((await dl.json()).tasks[0].id, 'run-a2');

  for (const sel of ['#exportTasksCsv', '#exportTasksJson', '#taskStatusChips button[data-status-chip="failed"]']) {
    const box = await page.locator(sel).boundingBox();
    assert.ok(box && box.width >= 44 && box.height >= 44, `${sel} target too small: ${JSON.stringify(box)}`);
  }
  const ovCalls = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(ovCalls <= 1, `Calls horizontal overflow ${ovCalls}px at ${viewport.width}x${viewport.height}`);

  await page.click('#tab-settings');
  await page.waitForSelector('#view-settings:not([hidden])');
  const ovSettings = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(ovSettings <= 1, `Settings horizontal overflow ${ovSettings}px at ${viewport.width}x${viewport.height}`);

  assert.deepEqual(pageErrors, []);
  assert.deepEqual(consoleErrors, []);
  assert.deepEqual(failed404, []);
  await ctx.close();
}

for (const [viewport, isMobile] of [[{ width: 1440, height: 900 }, false], [{ width: 412, height: 915 }, true], [{ width: 390, height: 844 }, true]]) {
  test(`${viewport.width}x${viewport.height}: status chips, Export JSON, skip-link, and zero overflow across Calls and Settings`, async (t) => {
    const srv = await startCallingExportServer();
    const browser = await chromium.launch({ headless: true });
    t.after(async () => { await browser.close(); await srv.close(); });
    await verifyCallingViewport(browser, srv, viewport, isMobile);
  });
}
