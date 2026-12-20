'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

function loadPlaywright() {
  const roots = [
    process.env.STORE_CI_TOOLCHAIN,
    process.env.OSHAL_CORE_ROOT && path.join(process.env.OSHAL_CORE_ROOT, 'node_modules'),
    path.resolve(__dirname, '../../scripts/toolchain/node_modules'),
  ].filter(Boolean);
  for (const root of roots) {
    const candidate = path.join(root, 'playwright');
    if (fs.existsSync(candidate)) return require(candidate);
  }
  return require('playwright');
}

const { chromium } = loadPlaywright();
const PKG = path.resolve(__dirname, '..');
const exportMod = require(path.join(PKG, 'routes', 'report-export.js'));
const UI_DIR = path.join(PKG, 'ui');
const ORIGIN = 'http://127.0.0.1:42423';

const TASKS = [
  { id: 'run-1', status: 'completed', outcome: '=handoff_ok, "claims"', created_at: '2026-12-19T12:00:00.000Z' },
  { id: 'run-2', status: 'failed', outcome: 'carrier_busy', created_at: '2026-12-19T11:00:00.000Z' },
  { id: 'run-3', status: 'cancelled', outcome: 'owner_cancelled', created_at: '2026-12-19T10:00:00.000Z' },
];

let browser;
before(async () => { browser = await chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

for (const [label, viewport, isMobile] of [
  ['desktop 1440x900', { width: 1440, height: 900 }, false],
  ['phone 412x915', { width: 412, height: 915 }, true],
]) {
  test(`${label}: Calling Assistant filters call reports, syncs Export CSV link, downloads formula-safe CSV, and meets >= 44px`, async () => {
    const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
    });

    await context.route(`${ORIGIN}/**`, (route) => {
      const u = new URL(route.request().url());
      if (u.pathname === '/api/calling-assistant/app') {
        return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: fs.readFileSync(path.join(UI_DIR, 'index.html'), 'utf8') });
      }
      if (u.pathname === '/api/calling-assistant/client.js') {
        return route.fulfill({ status: 200, contentType: 'application/javascript; charset=utf-8', body: fs.readFileSync(path.join(UI_DIR, 'client.js'), 'utf8') });
      }
      if (u.pathname === '/api/calling-assistant/config') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            config: { enabled: false, connectionId: 'conn-1', from: '+15550001111', transferPhone: '', sttProvider: 'local-stt', voice: 'alice', maxMinutes: 10, maxTurns: 40, chunkSeconds: 12, maxCostCents: 300, estimatedCentsPerMinute: 10, allowedNumbers: ['+15550002222'], introduction: '', consent: false },
            connections: [{ id: 'conn-1', label: 'Primary Twilio', scope: 'personal' }],
            providers: [{ id: 'local-stt', configured: true }],
            effectiveEnabled: false,
          }),
        });
      }
      if (u.pathname === '/api/calling-assistant/tasks') {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ tasks: TASKS }) });
      }
      if (u.pathname === '/api/calling-assistant/tasks/run-1') {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'run-1', status: 'completed', outcome: '=handoff_ok, "claims"', turns: 2 }) });
      }
      if (u.pathname === '/api/calling-assistant/reports/export.csv') {
        const parsed = exportMod.parseTaskFilters({ status: u.searchParams.get('status') || 'all', q: u.searchParams.get('q') || '' });
        const rows = exportMod.filterCallRuns(TASKS, parsed.ok ? parsed.filters : { status: 'all', q: '' });
        return route.fulfill({
          status: 200,
          headers: {
            'content-type': 'text/csv; charset=utf-8',
            'content-disposition': 'attachment; filename="calling-reports.csv"',
            'cache-control': 'private, no-store',
            'x-content-type-options': 'nosniff',
          },
          body: exportMod.callRunsToCsv(rows),
        });
      }
      if (u.pathname.endsWith('.css')) return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
      if (u.pathname.endsWith('.js')) return route.fulfill({ status: 200, contentType: 'application/javascript', body: '' });
      return route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
    });

    try {
      await page.goto(`${ORIGIN}/api/calling-assistant/app`, { waitUntil: 'load' });
      await page.waitForSelector('#tasks .task');

      const initial = await page.evaluate(() => ({
        rows: document.querySelectorAll('#tasks .task').length,
        countText: document.getElementById('taskCount')?.textContent.trim(),
        csvHref: document.getElementById('exportTasksCsv')?.getAttribute('href'),
        overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
        controls: [...document.querySelectorAll('#view-calls button, #view-calls a.button, #view-calls select, #view-calls input:not([type=checkbox])')]
          .filter((el) => el.offsetParent !== null)
          .map((el) => ({ id: el.id || el.textContent.trim(), h: Math.round(el.getBoundingClientRect().height) })),
      }));
      assert.equal(initial.rows, 3);
      assert.equal(initial.countText, '3 calls');
      assert.equal(initial.csvHref, '/api/calling-assistant/reports/export.csv');
      assert.equal(initial.overflowX, false, `zero horizontal overflow at ${label}`);
      for (const ctrl of initial.controls) {
        assert.ok(ctrl.h >= 44, `${label}: "${ctrl.id}" height >= 44px (got ${ctrl.h}px)`);
      }

      // Filter by status=completed & search=claims.
      await page.selectOption('#taskStatus', 'completed');
      await page.fill('#taskSearch', 'claims');
      const filtered = await page.evaluate(() => ({
        rows: document.querySelectorAll('#tasks .task').length,
        countText: document.getElementById('taskCount')?.textContent.trim(),
        csvHref: document.getElementById('exportTasksCsv')?.getAttribute('href'),
      }));
      assert.equal(filtered.rows, 1);
      assert.equal(filtered.countText, 'Showing 1 of 3 calls');
      assert.equal(filtered.csvHref, '/api/calling-assistant/reports/export.csv?status=completed&q=claims');

      // Direct CSV export link returns formula-safe attachment CSV.
      const csvCheck = await page.evaluate(async (href) => {
        const res = await fetch(href);
        return { status: res.status, disp: res.headers.get('content-disposition'), body: await res.text() };
      }, filtered.csvHref);
      assert.equal(csvCheck.status, 200);
      assert.match(csvCheck.disp, /attachment; filename="calling-reports\.csv"/);
      assert.ok(csvCheck.body.includes('run-1,completed,"\'=handoff_ok, ""claims""",'));

      // View report loads JSON details safely.
      await page.click('#tasks .task button');
      await page.waitForFunction(() => (document.getElementById('report')?.textContent || '').includes('"run-1"'));

      assert.deepEqual(errors, [], `zero console/page errors: ${errors.join('; ')}`);
    } finally {
      await context.close();
    }
  });
}
