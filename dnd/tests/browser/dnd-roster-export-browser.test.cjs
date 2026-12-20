/**
 * -----------------------------------------------------------------------------
 * @module dnd-roster-export-browser.test
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { playwright } = require('./phone-fixture.cjs');
const { createDndRoutes } = require('../../routes/dnd-routes');

const PKG = path.resolve(__dirname, '../..');
const SAMPLE_ROWS = [
  {
    character_id: '11111111-1111-4111-8111-111111111111',
    user_sub: 'owner-a',
    slug: 'aria-nightwind',
    name: '=CMD Aria Nightwind',
    xp: 900,
    level: 3,
    updated_at: '2026-12-19T12:00:00.000Z',
    sheet: {
      id: 'aria-nightwind',
      name: '=CMD Aria Nightwind',
      race: 'Wood Elf',
      class: 'Ranger',
      level: 3,
      ac: 15,
      maxHp: 24,
      speed: 35,
      abilities: { str: 10, dex: 17, con: 12, int: 11, wis: 14, cha: 10 },
      actions: [{ name: 'Longbow' }],
    },
  },
  {
    character_id: '22222222-2222-4222-8222-222222222222',
    user_sub: 'owner-a',
    slug: 'thorin-forge',
    name: 'Thorin Forge',
    xp: 300,
    level: 2,
    updated_at: '2026-12-18T12:00:00.000Z',
    sheet: {
      id: 'thorin-forge',
      name: 'Thorin Forge',
      race: 'Hill Dwarf',
      class: 'Fighter',
      level: 2,
      ac: 18,
      maxHp: 22,
      speed: 25,
      abilities: { str: 16, dex: 10, con: 16, int: 10, wis: 12, cha: 8 },
      actions: [{ name: 'Warhammer' }],
    },
  },
];

function startFixtureServer() {
  const pool = {
    async query(sql, params) {
      const s = String(sql);
      if (/FROM dnd_characters WHERE user_sub=\$1/.test(s)) {
        return { rows: SAMPLE_ROWS.filter((r) => r.user_sub === params[0]) };
      }
      return { rows: [] };
    },
  };
  const router = createDndRoutes({ appPackageDir: PKG, pool });
  const server = http.createServer((req, res) => {
    const parsed = new URL(req.url, 'http://127.0.0.1');
    if (parsed.pathname === '/favicon.ico') { res.statusCode = 204; res.end(); return; }
    if (parsed.pathname.startsWith('/shared/')) {
      res.statusCode = 200;
      res.setHeader('content-type', parsed.pathname.endsWith('.css') ? 'text/css' : 'application/javascript');
      res.end('');
      return;
    }
    if (parsed.pathname.startsWith('/api/dnd')) {
      req.url = req.url.slice('/api/dnd'.length) || '/';
      req.oidc = { isAuthenticated: () => true, user: { sub: 'owner-a', name: 'Player One' } };
      router(req, res, () => { res.statusCode = 404; res.end('not found'); });
      return;
    }
    res.statusCode = 200;
    res.setHeader('content-type', 'application/json');
    res.end('{}');
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({
        origin: `http://127.0.0.1:${server.address().port}`,
        close: () => new Promise((done) => { server.closeAllConnections?.(); server.close(done); }),
      });
    });
  });
}

let browser;
test.before(async () => { browser = await playwright().chromium.launch({ headless: true }); });
test.after(async () => { await browser?.close(); });

for (const vp of [
  { name: '1440x900', width: 1440, height: 900, phone: false },
  { name: '412x915', width: 412, height: 915, phone: true },
]) {
  test(`${vp.name}: My Characters filters by class/keyword and serves native CSV/JSON exports`, { timeout: 60000 }, async () => {
    const srv = await startFixtureServer();
    const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, isMobile: vp.phone, hasTouch: vp.phone });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`); });

    try {
      await page.goto(`${srv.origin}/api/dnd/table`, { waitUntil: 'domcontentloaded' });
      await page.locator('#menuCharacters').waitFor({ state: 'visible' });
      await page.click('#menuCharacters');
      await page.locator('#charLibrarySearch').waitFor({ state: 'visible' });
      assert.equal(await page.locator('#overlayCard .herogrid .herocard:not([hidden])').count(), 2);

      // Filter by class + search and verify dynamic export hrefs.
      await page.selectOption('#charLibraryClass', 'Ranger');
      assert.equal(await page.locator('#overlayCard .herogrid .herocard:not([hidden])').count(), 1);
      assert.match(await page.locator('#charFilterCount').innerText(), /Showing 1 of 2 saved characters/);

      await page.fill('#charLibrarySearch', 'Aria');
      const csvHref = await page.getAttribute('#charExportCsv', 'href');
      const jsonHref = await page.getAttribute('#charExportJson', 'href');
      assert.equal(csvHref, '/api/dnd/characters/export.csv?class=Ranger&q=Aria');
      assert.equal(jsonHref, '/api/dnd/characters/export.json?class=Ranger&q=Aria');

      const [rCsv, rJson] = await Promise.all([csvHref, jsonHref].map((h) => context.request.get(`${srv.origin}${h}`)));
      assert.equal(rCsv.status(), 200);
      assert.equal(rCsv.headers()['content-disposition'], 'attachment; filename="dnd-characters.csv"');
      assert.match(await rCsv.text(), /'=CMD Aria Nightwind,Wood Elf,Ranger/);
      assert.equal(rJson.status(), 200);
      assert.equal(rJson.headers()['content-disposition'], 'attachment; filename="dnd-characters.json"');
      assert.equal(JSON.parse(await rJson.text()).summary.characterCount, 1);

      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(overflow <= 0, `${vp.name}: horizontal overflow ${overflow}px`);
      for (const sel of ['#charLibrarySearch', '#charLibraryClass', '#charExportCsv', '#charExportJson']) {
        const box = await page.locator(sel).boundingBox();
        assert.ok(box && box.height >= 44, `${vp.name}: ${sel} height ${box?.height} < 44px`);
      }
      assert.deepEqual(errors, [], `${vp.name}: unexpected browser errors: ${errors.join('; ')}`);
    } finally {
      await context.close();
      await srv.close();
    }
  });
}
