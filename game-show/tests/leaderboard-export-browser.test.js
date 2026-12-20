/**
 * -----------------------------------------------------------------------------
 * @module leaderboard-export-browser.test
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { createRequire } = require('node:module');
const exportLib = require('../lib/leaderboard-export');
const { createGameShowRoutes } = require('../routes/game-show-routes');

const PKG = path.resolve(__dirname, '..');
const REPO = path.resolve(PKG, '..');

function loadTool(name) {
  const roots = [
    process.env.STORE_CI_TOOLCHAIN && path.join(process.env.STORE_CI_TOOLCHAIN, 'node_modules'),
    process.env.STORE_CI_TOOLCHAIN,
    path.join(REPO, 'scripts', 'toolchain', 'node_modules'),
  ].filter(Boolean);
  for (const root of roots) {
    if (fs.existsSync(path.join(root, name))) return createRequire(path.join(root, 'index.js'))(name);
  }
  throw new Error(`Toolchain dependency ${name} not found`);
}

const { chromium } = loadTool('playwright');

const SAMPLE_SEAT_ROWS = [
  { display_name: '=CMD Sam, Rivera', team: 'A', score: 340, show_id: 'family-feud', updated_at: '2026-12-19T12:00:00.000Z', owner: 'owner-a' },
  { display_name: '+Jordan', team: null, score: 1600, show_id: 'jeopardy', updated_at: '2026-12-18T15:00:00.000Z', owner: 'owner-a' },
  { display_name: 'Foreign Player', team: 'B', score: 9999, show_id: 'wheel', updated_at: '2026-12-19T13:00:00.000Z', owner: 'owner-b' },
];

function fakePool() {
  return {
    async query(sql, params) {
      const s = String(sql);
      if (/FROM gameshow_podiums/i.test(s)) {
        return { rows: [] };
      }
      if (/FROM gameshow_seats/i.test(s) && /gameshow_rooms/i.test(s)) {
        return { rows: SAMPLE_SEAT_ROWS.filter((r) => r.owner === params[0]) };
      }
      return { rows: [] };
    },
  };
}

function startFixtureServer(pool) {
  const router = createGameShowRoutes({ appPackageDir: PKG, pool });
  const server = http.createServer((req, res) => {
    const parsed = new URL(req.url, 'http://127.0.0.1');
    if (parsed.pathname === '/favicon.ico') { res.statusCode = 204; res.end(); return; }
    if (parsed.pathname.startsWith('/shared/')) {
      res.statusCode = 200;
      res.setHeader('content-type', parsed.pathname.endsWith('.css') ? 'text/css' : 'application/javascript');
      res.end('');
      return;
    }
    if (parsed.pathname.startsWith('/api/game-show')) {
      req.url = req.url.slice('/api/game-show'.length) || '/';
      if (req.headers['x-test-anon'] === '1') {
        req.oidc = { isAuthenticated: () => false };
      } else {
        const sub = String(req.headers['x-test-sub'] || 'owner-a');
        req.oidc = { isAuthenticated: () => true, user: { sub, name: 'Sam Rivera' } };
      }
      router(req, res, () => { res.statusCode = 404; res.end('not found'); });
      return;
    }
    res.statusCode = 404;
    res.end('not found');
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
test.before(async () => { browser = await chromium.launch({ headless: true }); });
test.after(async () => { await browser?.close(); });

test('leaderboard-export unit: formula neutralization, allowlisted queries, and owner-free CSV/JSON', () => {
  assert.equal(exportLib.csvCell('=SUM(A1)'), "'=SUM(A1)");
  assert.deepEqual(exportLib.parseLeaderboardExportQuery(new URLSearchParams('showId=jeopardy&q=jordan')), {
    ok: true, showId: 'jeopardy', q: 'jordan',
  });
  assert.equal(exportLib.parseLeaderboardExportQuery(new URLSearchParams('userSub=owner-b')).ok, false);
  assert.equal(exportLib.parseLeaderboardExportQuery(new URLSearchParams('showId=BAD!!')).ok, false);

  const entries = [
    { name: '=CMD Sam, Rivera', team: 'A', score: 340, showId: 'family-feud', endedAt: '2026-12-19T12:00:00.000Z' },
    { name: '+Jordan', team: null, score: 1600, showId: 'jeopardy', endedAt: '2026-12-18T15:00:00.000Z' },
  ];
  const titles = { 'family-feud': 'Family Feud', jeopardy: 'Jeopardy' };
  const csv = exportLib.leaderboardToCsv(entries, titles);
  assert.match(csv, /^Rank,Contestant,Team,Show,Score,Ended At\r\n/);
  assert.match(csv, /1,"'=CMD Sam, Rivera",Team A,Family Feud,340,2026-12-19T12:00:00\.000Z/);
  assert.match(csv, /2,'\+Jordan,,Jeopardy,1600,2026-12-18T15:00:00\.000Z/);

  const json = exportLib.buildLeaderboardJsonExport(entries, titles, { showId: '', q: '' }, '2026-12-19T17:10:00.000Z');
  assert.deepEqual(json.summary, { totalEntries: 2, showsCount: 2, topScore: 1600 });
});

test('compiled Game Show leaderboard export routes enforce auth, 503 db, 400 query, caller isolation, and attachments', async () => {
  const noDb = await startFixtureServer(null);
  try {
    assert.equal((await fetch(`${noDb.origin}/api/game-show/leaderboard/export.csv`, { headers: { 'x-test-anon': '1' } })).status, 401);
    assert.equal((await fetch(`${noDb.origin}/api/game-show/leaderboard/export.csv`)).status, 503);
  } finally {
    await noDb.close();
  }

  const srv = await startFixtureServer(fakePool());
  try {
    assert.equal((await fetch(`${srv.origin}/api/game-show/leaderboard/export.json?userSub=owner-b`)).status, 400);

    const csvRes = await fetch(`${srv.origin}/api/game-show/leaderboard/export.csv?showId=family-feud`);
    assert.equal(csvRes.status, 200);
    assert.equal(csvRes.headers.get('content-disposition'), 'attachment; filename="game-show-hall-of-fame.csv"');
    assert.equal(csvRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(csvRes.headers.get('cache-control'), 'private, no-store');
    const csvText = await csvRes.text();
    assert.match(csvText, /"'=CMD Sam, Rivera",Team A,Family Feud,340/);
    assert.doesNotMatch(csvText, /Jordan|Foreign Player/);

    const jsonRes = await fetch(`${srv.origin}/api/game-show/leaderboard/export.json`);
    assert.equal(jsonRes.status, 200);
    assert.equal(jsonRes.headers.get('content-disposition'), 'attachment; filename="game-show-hall-of-fame.json"');
    const parsed = JSON.parse(await jsonRes.text());
    assert.equal(parsed.summary.totalEntries, 2);
    assert.equal(JSON.stringify(parsed).includes('Foreign Player'), false);
    assert.equal(JSON.stringify(parsed).includes('owner-a'), false);
  } finally {
    await srv.close();
  }
});

for (const vp of [
  { name: '1440x900', width: 1440, height: 900, phone: false },
  { name: '412x915', width: 412, height: 915, phone: true },
]) {
  test(`${vp.name}: Game Show lobby Hall of Fame filters by show/player and serves native CSV/JSON exports`, { timeout: 60000 }, async () => {
    const srv = await startFixtureServer(fakePool());
    const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, isMobile: vp.phone, hasTouch: vp.phone });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`); });

    try {
      await page.goto(`${srv.origin}/api/game-show/stage`, { waitUntil: 'networkidle' });
      await page.locator('#fameShowFilter').waitFor({ state: 'visible' });
      assert.equal(await page.locator('#fameRows .gs-fame-row').count(), 2);

      // Filter by show + player name and verify dynamic export links.
      await page.selectOption('#fameShowFilter', 'jeopardy');
      assert.equal(await page.locator('#fameRows .gs-fame-row').count(), 1);
      assert.match(await page.locator('#fameSummary').innerText(), /Showing 1 of 2 scores/);

      await page.fill('#fameSearch', 'Jordan');
      const csvHref = await page.getAttribute('#fameExportCsv', 'href');
      const jsonHref = await page.getAttribute('#fameExportJson', 'href');
      assert.equal(csvHref, '/api/game-show/leaderboard/export.csv?showId=jeopardy&q=Jordan');
      assert.equal(jsonHref, '/api/game-show/leaderboard/export.json?showId=jeopardy&q=Jordan');

      const [rCsv, rJson] = await Promise.all([csvHref, jsonHref].map((h) => context.request.get(`${srv.origin}${h}`)));
      assert.equal(rCsv.status(), 200);
      assert.equal(rCsv.headers()['content-disposition'], 'attachment; filename="game-show-hall-of-fame.csv"');
      assert.match(await rCsv.text(), /'\+Jordan,,Jeopardy,1600/);
      assert.equal(rJson.status(), 200);
      assert.equal(rJson.headers()['content-disposition'], 'attachment; filename="game-show-hall-of-fame.json"');
      assert.equal(JSON.parse(await rJson.text()).summary.totalEntries, 1);

      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(overflow <= 0, `${vp.name}: horizontal overflow ${overflow}px`);
      for (const sel of ['#fameShowFilter', '#fameSearch', '#fameExportCsv', '#fameExportJson']) {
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
