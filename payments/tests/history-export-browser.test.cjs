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
const exportMod = require(path.join(PKG, 'routes', 'history-export.js'));
const HTML_PATH = path.join(PKG, 'tools', 'payments.html');
const ORIGIN = 'http://127.0.0.1:42424';

const CHARGES = [
  {
    charge_id: 'ch-live-1',
    provider: 'stripe',
    amount_cents: 15000,
    currency: 'usd',
    note: '=Retainer, "Q4"',
    status: 'paid',
    payer_url: 'https://checkout.stripe.example/pay/demo-1',
    test_mode: false,
    created_at: '2026-12-19T12:00:00.000Z',
  },
  {
    charge_id: 'ch-test-2',
    provider: 'square',
    amount_cents: 2500,
    currency: 'USD',
    note: 'Sandbox card check',
    status: 'COMPLETED',
    payer_url: null,
    test_mode: true,
    created_at: '2026-12-19T11:00:00.000Z',
  },
  {
    charge_id: 'ch-fail-3',
    provider: 'paypal',
    amount_cents: 4500,
    currency: 'USD',
    note: 'Cancelled invoice',
    status: 'failed',
    payer_url: null,
    test_mode: false,
    created_at: '2026-12-19T10:00:00.000Z',
  },
];

let browser;
before(async () => { browser = await chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

for (const [label, viewport, isMobile] of [
  ['desktop 1440x900', { width: 1440, height: 900 }, false],
  ['phone 412x915', { width: 412, height: 915 }, true],
]) {
  test(`${label}: Payments Recent payments ledger filters, syncs Export CSV link, downloads formula-safe CSV, and meets >= 44px`, async () => {
    const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
    });

    await context.route(`${ORIGIN}/**`, (route) => {
      const u = new URL(route.request().url());
      if (u.pathname === '/api/payments/') {
        return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: fs.readFileSync(HTML_PATH, 'utf8') });
      }
      if (u.pathname === '/api/payments/providers') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ providers: [{ provider: 'stripe', connected: false, mode: 'not_connected', configured: true }] }),
        });
      }
      if (u.pathname === '/api/payments/history') {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ charges: CHARGES }) });
      }
      if (u.pathname === '/api/payments/history/export.csv') {
        const parsed = exportMod.parseHistoryFilters({
          provider: u.searchParams.get('provider') || 'all',
          mode: u.searchParams.get('mode') || 'all',
          status: u.searchParams.get('status') || 'all',
          q: u.searchParams.get('q') || '',
        });
        const rows = exportMod.filterPaymentHistory(CHARGES, parsed.ok ? parsed.filters : { provider: 'all', mode: 'all', status: 'all', q: '' });
        return route.fulfill({
          status: 200,
          headers: {
            'content-type': 'text/csv; charset=utf-8',
            'content-disposition': 'attachment; filename="payments-history.csv"',
            'cache-control': 'no-store',
            'x-content-type-options': 'nosniff',
          },
          body: exportMod.paymentHistoryToCsv(rows),
        });
      }
      if (u.pathname.endsWith('.css')) return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
      if (u.pathname.endsWith('.js')) {
        const body = u.pathname.includes('app-workflows') ? 'export function mountConnectedActions(){return Promise.resolve();}' : '';
        return route.fulfill({ status: 200, contentType: 'application/javascript', body });
      }
      return route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
    });

    try {
      await page.goto(`${ORIGIN}/api/payments/`, { waitUntil: 'load' });
      await page.waitForSelector('#histLedgerTools');
      await page.waitForSelector('#hist tbody tr');

      const initial = await page.evaluate(() => ({
        visibleRows: [...document.querySelectorAll('#hist tbody tr')].filter((r) => !r.hidden).length,
        summary: document.getElementById('histSummary')?.textContent.trim(),
        csvHref: document.getElementById('histExportCsv')?.getAttribute('href'),
        overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
        controls: [...document.querySelectorAll('#histLedgerTools select, #histLedgerTools input, #histLedgerTools a')]
          .map((el) => ({ id: el.id, h: Math.round(el.getBoundingClientRect().height) })),
      }));
      assert.equal(initial.visibleRows, 3);
      assert.match(initial.summary, /Showing 3 of 3 payments.*Live completed: \$150\.00/);
      assert.equal(initial.csvHref, '/api/payments/history/export.csv');
      assert.equal(initial.overflowX, false, `zero horizontal overflow at ${label}`);
      for (const ctrl of initial.controls) {
        assert.ok(ctrl.h >= 44, `${label}: ${ctrl.id} height >= 44px (got ${ctrl.h}px)`);
      }

      // Filter by provider=stripe, mode=live, search=retainer.
      await page.selectOption('#histProvider', 'stripe');
      await page.selectOption('#histMode', 'live');
      await page.fill('#histSearch', 'retainer');
      const filtered = await page.evaluate(() => ({
        visibleRows: [...document.querySelectorAll('#hist tbody tr')].filter((r) => !r.hidden).length,
        summary: document.getElementById('histSummary')?.textContent.trim(),
        csvHref: document.getElementById('histExportCsv')?.getAttribute('href'),
      }));
      assert.equal(filtered.visibleRows, 1);
      assert.match(filtered.summary, /Showing 1 of 3 payments \(\$150\.00\)/);
      assert.equal(filtered.csvHref, '/api/payments/history/export.csv?provider=stripe&mode=live&q=retainer');

      // Direct CSV link serves formula-safe attachment CSV.
      const csvCheck = await page.evaluate(async (href) => {
        const res = await fetch(href);
        return { status: res.status, disp: res.headers.get('content-disposition'), body: await res.text() };
      }, filtered.csvHref);
      assert.equal(csvCheck.status, 200);
      assert.match(csvCheck.disp, /attachment; filename="payments-history\.csv"/);
      assert.ok(csvCheck.body.includes('ch-live-1,stripe,live,15000,150.00,USD,paid,"\'=Retainer, ""Q4""",'));

      assert.deepEqual(errors, [], `zero console/page errors: ${errors.join('; ')}`);
    } finally {
      await context.close();
    }
  });
}
