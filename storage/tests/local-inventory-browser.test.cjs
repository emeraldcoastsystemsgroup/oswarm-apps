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
const invMod = require(path.resolve(__dirname, '../routes/local-inventory-export.js'));
const HTML_PATH = path.resolve(__dirname, '../tools/storage-settings.html');
const ORIGIN = 'http://127.0.0.1:42419';

let browser;
before(async () => { browser = await chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

for (const [label, viewport, isMobile] of [
  ['desktop 1440x900', { width: 1440, height: 900 }, false],
  ['phone 412x915', { width: 412, height: 915 }, true],
]) {
  test(`${label}: Open Swarm local files inspector filters, exports CSV, previews/creates/deletes notes, and meets >= 44px`, async () => {
    const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
    });
    page.on('dialog', (dialog) => dialog.accept());

    const files = new Map([
      ['=budget.txt', { text: 'Rent: $1,800\nGroceries: $600', size: 28 }],
      ['quarterly-deck.pdf', { text: '', size: 2 * 1024 * 1024 }],
      ['wireframe.png', { text: '', size: 256 * 1024 }],
    ]);

    const listPayload = () => {
      const list = [...files.entries()].map(([name, info]) => ({ name, size: info.size }));
      const total = list.reduce((s, f) => s + f.size, 0);
      return { files: list, usage: { used: `${(total / 1048576).toFixed(1)} MB of 250.0 MB` } };
    };

    await context.route(`${ORIGIN}/**`, async (route) => {
      const req = route.request();
      const u = new URL(req.url());
      if (u.pathname === '/api/storage') {
        return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: fs.readFileSync(HTML_PATH, 'utf8') });
      }
      if (u.pathname === '/api/storage/prefs') {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ connected: [], prefs: { code: { provider: 'oshal-local' }, files: { provider: 'oshal-local' } } }) });
      }
      if (u.pathname === '/api/storage/local/list') {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(listPayload()) });
      }
      if (u.pathname === '/api/storage/local/read') {
        const name = u.searchParams.get('name') || '';
        const entry = files.get(name);
        if (!entry) return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'Not found' }) });
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ name, size: entry.size, text: entry.text }) });
      }
      if (u.pathname === '/api/storage/local/save' && req.method() === 'POST') {
        const body = JSON.parse(req.postData() || '{}');
        assert.equal(body.confirm, true, 'quick note save sends confirm: true');
        const fname = /\.[a-z0-9]+$/i.test(body.name) ? body.name : `${body.name}.txt`;
        files.set(fname, { text: body.text, size: Buffer.byteLength(body.text, 'utf8') });
        return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ ok: true, name: fname, size: files.get(fname).size }) });
      }
      if (u.pathname === '/api/storage/local/note' && req.method() === 'DELETE') {
        const name = u.searchParams.get('name') || '';
        files.delete(name);
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, removed: name }) });
      }
      if (u.pathname === '/api/storage/local/export.csv') {
        const parsed = invMod.parseInventoryFilters({
          q: u.searchParams.get('q') || '',
          ext: u.searchParams.get('ext') || 'all',
          sort: u.searchParams.get('sort') || 'name',
        });
        const list = invMod.filterAndSortLocalFiles(listPayload().files, parsed.ok ? parsed.filters : { q: '', ext: 'all', sort: 'name' });
        return route.fulfill({
          status: 200,
          headers: {
            'content-type': 'text/csv; charset=utf-8',
            'content-disposition': 'attachment; filename="open-swarm-local-files.csv"',
            'cache-control': 'no-store',
            'x-content-type-options': 'nosniff',
          },
          body: invMod.localFilesToCsv(list),
        });
      }
      if (u.pathname.endsWith('.css')) return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
      if (u.pathname.endsWith('.js')) return route.fulfill({ status: 200, contentType: 'application/javascript', body: '' });
      return route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
    });

    try {
      await page.goto(`${ORIGIN}/api/storage`, { waitUntil: 'load' });
      await page.waitForSelector('#local-files-list .inv-row');

      // Check layout, overflow, and >= 44px controls inside the new card.
      const initial = await page.evaluate(() => ({
        rows: document.querySelectorAll('#local-files-list .inv-row').length,
        overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
        controls: [...document.querySelectorAll('#local-files-card button, #local-files-card a.btn-link, #local-files-card select, #local-files-card input')]
          .filter((el) => el.offsetParent !== null)
          .map((el) => ({ id: el.id || el.textContent.trim(), h: Math.round(el.getBoundingClientRect().height) })),
      }));
      assert.equal(initial.rows, 3);
      assert.equal(initial.overflowX, false, `zero horizontal overflow at ${label}`);
      for (const ctrl of initial.controls) {
        assert.ok(ctrl.h >= 44, `${label}: control "${ctrl.id}" height >= 44px (got ${ctrl.h}px)`);
      }

      // Filter to notes & check direct CSV link href + formula neutralization.
      await page.selectOption('#local-ext-filter', 'notes');
      await page.fill('#local-search', 'budget');
      const filteredHref = await page.getAttribute('#export-local-csv', 'href');
      assert.equal(filteredHref, '/api/storage/local/export.csv?q=budget&ext=notes');
      const csvCheck = await page.evaluate(async (href) => {
        const res = await fetch(href);
        return { status: res.status, disp: res.headers.get('content-disposition'), body: await res.text() };
      }, filteredHref);
      assert.equal(csvCheck.status, 200);
      assert.match(csvCheck.disp, /attachment; filename="open-swarm-local-files\.csv"/);
      assert.match(csvCheck.body, /'=budget\.txt,notes,28,28 B,/);

      // Preview note inline (DOM-only textContent).
      await page.click('#local-files-list button[data-action="preview"]');
      await page.waitForSelector('#note-preview:not([hidden])');
      const previewText = await page.textContent('#note-preview-body');
      assert.match(previewText, /Rent: \$1,800/);

      // Create a new quick note and verify it appears after reset.
      await page.selectOption('#local-ext-filter', 'all');
      await page.fill('#local-search', '');
      await page.click('#toggle-new-note');
      await page.fill('#new-note-name', 'packing-list.md');
      await page.fill('#new-note-text', '- Passport\n- Charger');
      await page.click('#save-new-note');
      await page.waitForFunction(() => document.querySelectorAll('#local-files-list .inv-row').length === 4);

      // Delete the newly created note (confirm auto-accepted via dialog listener).
      await page.fill('#local-search', 'packing-list');
      await page.click('#local-files-list button[data-action="delete"]');
      await page.waitForFunction(() => document.querySelectorAll('#local-files-list .inv-row').length === 0);

      assert.deepEqual(errors, [], `zero console/page errors: ${errors.join('; ')}`);
    } finally {
      await context.close();
    }
  });
}
