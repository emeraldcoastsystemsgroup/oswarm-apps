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
const exportMod = require(path.resolve(__dirname, '../routes/gcp-projects-export.js'));
const UI_DIR = path.resolve(__dirname, '../ui');
const ORIGIN = 'http://127.0.0.1:42418';

const REPORT = {
  projects: [
    {
      name: '=Prod API',
      projectId: 'prod-api-1',
      billingEnabled: true,
      billingAccount: '01OPEN-AAA',
      billingAccountName: 'Primary Billing',
      billingAccountOpen: true,
      status: 'real billing',
    },
    {
      name: 'Legacy Archive',
      projectId: 'legacy-arc-2',
      billingEnabled: false,
      billingAccount: '02CLOSED-BBB',
      billingAccountName: 'Old Billing',
      billingAccountOpen: false,
      status: 'linked to a closed billing account',
    },
    {
      name: 'Sandbox Lab',
      projectId: 'sandbox-lab-3',
      billingEnabled: false,
      billingAccount: null,
      billingAccountName: null,
      billingAccountOpen: null,
      status: 'no billing',
    },
  ],
  accounts: [
    { id: '01OPEN-AAA', name: 'Primary Billing', open: true, projects: 1 },
    { id: '02CLOSED-BBB', name: 'Old Billing', open: false, projects: 1 },
  ],
  billingVisible: true,
  summary: { projects: 3, realBilling: 1, closedAccount: 1, noBilling: 1 },
  asOf: '2026-12-19T16:30:00.000Z',
};

let browser;
before(async () => { browser = await chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

for (const [label, viewport, isMobile] of [
  ['desktop 1440x900', { width: 1440, height: 900 }, false],
  ['phone 412x915', { width: 412, height: 915 }, true],
]) {
  test(`${label}: Cloud Accounts renders billing accounts, filters projects, updates CSV link, refreshes, and keeps >= 44px controls`, async () => {
    const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
    const page = await context.newPage();
    const errors = [];
    let projectReads = 0;
    page.on('pageerror', (e) => errors.push(`pageerror: ${e}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
    });

    await context.route(`${ORIGIN}/**`, (route) => {
      const u = new URL(route.request().url());
      if (u.pathname === '/apps/cloud/ui/index.html') {
        return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: fs.readFileSync(path.join(UI_DIR, 'index.html'), 'utf8') });
      }
      if (u.pathname === '/apps/cloud/ui/cloud-model.js') {
        return route.fulfill({ status: 200, contentType: 'application/javascript; charset=utf-8', body: fs.readFileSync(path.join(UI_DIR, 'cloud-model.js'), 'utf8') });
      }
      if (u.pathname === '/api/cloud/home-summary') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ metrics: [{ id: 'gcp-accounts', value: '1' }, { id: 'gcp-reconnect', value: '0' }] }),
        });
      }
      if (u.pathname === '/api/cloud/gcp/projects') {
        projectReads += 1;
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(REPORT) });
      }
      if (u.pathname === '/api/cloud/gcp/projects/export.csv' || u.pathname === '/api/cloud/gcp/projects/export.json') {
        const parsed = exportMod.parseProjectFilters({
          status: u.searchParams.get('status') || 'all',
          q: u.searchParams.get('q') || '',
          account: u.searchParams.get('account') || '',
        });
        const filters = parsed.ok ? parsed.filters : { status: 'all', q: '', account: '' };
        const isCsv = u.pathname.endsWith('.csv');
        const body = isCsv
          ? exportMod.projectsToCsv(REPORT, filters)
          : JSON.stringify(exportMod.buildProjectsJsonExport(REPORT, filters), null, 2);
        return route.fulfill({
          status: 200,
          headers: {
            'content-type': isCsv ? 'text/csv; charset=utf-8' : 'application/json; charset=utf-8',
            'content-disposition': `attachment; filename="gcp-projects-billing.${isCsv ? 'csv' : 'json'}"`,
            'cache-control': 'private, no-store',
            'x-content-type-options': 'nosniff',
          },
          body: route.request().method() === 'HEAD' ? '' : body,
        });
      }
      if (u.pathname.endsWith('.css')) return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
      if (u.pathname.endsWith('.js')) return route.fulfill({ status: 200, contentType: 'application/javascript', body: '' });
      return route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
    });

    try {
      await page.goto(`${ORIGIN}/apps/cloud/ui/index.html`, { waitUntil: 'load' });
      await page.waitForSelector('#billing-accounts .project');
      await page.waitForSelector('#project-list .project');

      const initial = await page.evaluate(() => ({
        accounts: [...document.querySelectorAll('#billing-accounts .project')].map((el) => el.textContent.trim()),
        projects: document.querySelectorAll('#project-list .project').length,
        csvHref: document.getElementById('export-projects-csv')?.getAttribute('href'),
        jsonHref: document.getElementById('export-projects-json')?.getAttribute('href'),
        summaryChips: document.getElementById('projects-summary-chips')?.textContent.trim(),
        clearDisabled: document.getElementById('clear-project-filters')?.disabled,
        overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
        controls: [...document.querySelectorAll('button, a.btn-link, select, input')].map((el) => ({
          id: el.id || el.tagName,
          h: Math.round(el.getBoundingClientRect().height),
        })),
      }));

      assert.equal(initial.accounts.length, 2, 'renders both billing accounts');
      assert.equal(initial.projects, 3, 'renders all 3 projects');
      assert.equal(initial.csvHref, '/api/cloud/gcp/projects/export.csv');
      assert.equal(initial.jsonHref, '/api/cloud/gcp/projects/export.json');
      assert.match(initial.summaryChips, /Real billing: 1.*Closed: 1.*No billing: 1/);
      assert.equal(initial.clearDisabled, true, 'Clear filters disabled before any filter is active');
      assert.equal(initial.overflowX, false, `zero horizontal overflow at ${label}`);
      for (const ctrl of initial.controls) {
        assert.ok(ctrl.h >= 44, `${label}: control ${ctrl.id} height >= 44px (got ${ctrl.h}px)`);
      }

      // Filter by status, account, and keyword, verifying filtered rows and CSV/JSON export links update.
      await page.selectOption('#project-status-filter', 'real-billing');
      await page.selectOption('#project-account-filter', '01OPEN-AAA');
      await page.fill('#project-search', 'prod-api');
      const filtered = await page.evaluate(() => ({
        projects: [...document.querySelectorAll('#project-list .project')].map((el) => el.textContent.trim()),
        statusText: document.getElementById('projects-filter-status')?.textContent.trim(),
        csvHref: document.getElementById('export-projects-csv')?.getAttribute('href'),
        jsonHref: document.getElementById('export-projects-json')?.getAttribute('href'),
        clearDisabled: document.getElementById('clear-project-filters')?.disabled,
      }));
      assert.equal(filtered.projects.length, 1);
      assert.match(filtered.projects[0], /prod-api-1/);
      assert.equal(filtered.statusText, 'Showing 1 of 3 projects.');
      assert.equal(filtered.clearDisabled, false);
      assert.equal(filtered.csvHref, '/api/cloud/gcp/projects/export.csv?status=real-billing&account=01OPEN-AAA&q=prod-api');
      assert.equal(filtered.jsonHref, '/api/cloud/gcp/projects/export.json?status=real-billing&account=01OPEN-AAA&q=prod-api');

      // Verify direct server CSV and JSON links serve formula-safe CSV and credential-free JSON attachments.
      const exportsCheck = await page.evaluate(async ([csvUrl, jsonUrl]) => {
        const [rCsv, rJson] = await Promise.all([fetch(csvUrl), fetch(jsonUrl)]);
        return {
          csvStatus: rCsv.status,
          csvType: rCsv.headers.get('content-type'),
          csvDisp: rCsv.headers.get('content-disposition'),
          csvBody: await rCsv.text(),
          jsonStatus: rJson.status,
          jsonDisp: rJson.headers.get('content-disposition'),
          jsonBody: await rJson.text(),
        };
      }, [filtered.csvHref, filtered.jsonHref]);
      assert.equal(exportsCheck.csvStatus, 200);
      assert.match(exportsCheck.csvType, /^text\/csv/i);
      assert.match(exportsCheck.csvDisp, /attachment; filename="gcp-projects-billing\.csv"/);
      assert.match(exportsCheck.csvBody, /'=Prod API,prod-api-1,real billing/);
      assert.equal(exportsCheck.jsonStatus, 200);
      assert.match(exportsCheck.jsonDisp, /attachment; filename="gcp-projects-billing\.json"/);
      const jsonDoc = JSON.parse(exportsCheck.jsonBody);
      assert.equal(jsonDoc.schema, 'oshal.cloud.gcp-projects.v1');
      assert.equal(jsonDoc.projects.length, 1);

      // Clear filters button resets all controls cleanly.
      await page.click('#clear-project-filters');
      assert.equal(await page.locator('#project-list .project').count(), 3);
      assert.equal(await page.locator('#clear-project-filters').isDisabled(), true);

      // Refresh triggers a live re-read of GET /api/cloud/gcp/projects.
      const beforeReads = projectReads;
      await page.click('#refresh-projects');
      await page.waitForSelector('#project-list .project');
      assert.equal(projectReads, beforeReads + 1, 'Refresh re-reads /api/cloud/gcp/projects');

      assert.deepEqual(errors, [], `zero console/page errors: ${errors.join('; ')}`);
    } finally {
      await context.close();
    }
  });
}
