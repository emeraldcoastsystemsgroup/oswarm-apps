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

const SAMPLE_ROWS = [
  { display_name: 'Sam Bearer tok999', team: 'A', score: 420, show_id: 'family-feud', updated_at: '2026-12-19T12:00:00.000Z', owner: 'owner-a' },
  { display_name: 'Jordan token=xyz123', team: null, score: 1800, show_id: 'jeopardy', updated_at: '2026-12-18T15:00:00.000Z', owner: 'owner-a' },
  { display_name: 'Casey', team: 'B', score: 260, show_id: 'family-feud', updated_at: '2026-12-17T10:00:00.000Z', owner: 'owner-a' },
  { display_name: 'Foreign Secret', team: 'A', score: 9999, show_id: 'wheel', updated_at: '2026-12-19T13:00:00.000Z', owner: 'owner-b' },
];

function fakePool() {
  return {
    async query(sql, params) {
      const s = String(sql);
      if (/FROM gameshow_podiums/i.test(s)) return { rows: [] };
      if (/FROM gameshow_seats/i.test(s) && /gameshow_rooms/i.test(s)) {
        return { rows: SAMPLE_ROWS.filter((r) => r.owner === params[0]) };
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
      req.oidc = req.headers['x-test-anon'] === '1'
        ? { isAuthenticated: () => false }
        : { isAuthenticated: () => true, user: { sub: String(req.headers['x-test-sub'] || 'owner-a'), name: 'Sam' } };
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

test('leaderboard-summary unit: override guard, token scrubbing, and per-show aggregation', () => {
  assert.equal(exportLib.hasOverrideHeader({ 'x-oshal-owner': 'owner-b' }), true);
  assert.equal(exportLib.hasOverrideHeader({ accept: 'application/json' }), false);

  const clean = exportLib.scrubLeaderboardText('Sam Bearer tok999 api_key=abc123');
  assert.equal(clean.includes('tok999'), false);
  assert.equal(clean.includes('abc123'), false);

  const entries = [
    { name: 'Sam Bearer tok999', team: 'A', score: 420, showId: 'family-feud' },
    { name: 'Jordan', team: null, score: 1800, showId: 'jeopardy' },
    { name: 'Casey', team: 'B', score: 260, showId: 'family-feud' },
  ];
  const titles = { 'family-feud': 'Family Feud', jeopardy: 'Jeopardy' };
  const sum = exportLib.summarizeLeaderboard(entries, entries, titles, { showId: '', q: '' });
  assert.equal(sum.totalEntries, 3);
  assert.equal(sum.matchedEntries, 3);
  assert.equal(sum.showsCount, 2);
  assert.equal(sum.topScore, 1800);
  assert.equal(sum.averageScore, 827);
  assert.equal(sum.byShow.find((s) => s.showId === 'family-feud').averageScore, 340);
});

test('GET and HEAD /leaderboard/summary and HEAD export routes enforce auth, override guard, isolation, and headers', async () => {
  const srv = await startFixtureServer(fakePool());
  try {
    assert.equal((await fetch(`${srv.origin}/api/game-show/leaderboard/summary`, { headers: { 'x-test-anon': '1' } })).status, 401);
    assert.equal((await fetch(`${srv.origin}/api/game-show/leaderboard/summary`, { headers: { 'x-oshal-owner': 'owner-b' } })).status, 400);
    assert.equal((await fetch(`${srv.origin}/api/game-show/leaderboard/export.csv`, { headers: { 'x-caller-sub': 'owner-b' } })).status, 400);
    assert.equal((await fetch(`${srv.origin}/api/game-show/leaderboard/summary?userSub=owner-b`)).status, 400);

    for (const p of ['/leaderboard/summary', '/leaderboard/export.csv', '/leaderboard/export.json']) {
      const h = await fetch(`${srv.origin}/api/game-show${p}`, { method: 'HEAD' });
      assert.equal(h.status, 200, `HEAD ${p}`);
      assert.equal(h.headers.get('cache-control'), 'private, no-store');
      assert.equal(h.headers.get('x-content-type-options'), 'nosniff');
      assert.equal(await h.text(), '');
    }

    const res = await fetch(`${srv.origin}/api/game-show/leaderboard/summary?showId=family-feud`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.summary.totalEntries, 3);
    assert.equal(body.summary.matchedEntries, 2);
    assert.equal(body.summary.topScore, 420);
    assert.equal(JSON.stringify(body).includes('Foreign Secret'), false);
    assert.equal(JSON.stringify(body).includes('tok999'), false);
  } finally {
    await srv.close();
  }
});

async function verifyGameShowViewport(browser, srv, vp) {
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, isMobile: vp.phone, hasTouch: vp.phone });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

  await page.goto(`${srv.origin}/api/game-show/stage`, { waitUntil: 'networkidle' });
  await page.locator('#fameShowChips button').first().waitFor({ state: 'visible' });

  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement?.classList.contains('gs-skip-link')), true, `${vp.name}: skip-link focus`);

  await page.click('#fameShowChips button[data-fame-show="family-feud"]');
  assert.equal(await page.locator('#fameShowFilter').inputValue(), 'family-feud');
  assert.equal(await page.locator('#fameRows .gs-fame-row').count(), 2);
  assert.equal(await page.getAttribute('#fameExportJson', 'href'), '/api/game-show/leaderboard/export.json?showId=family-feud');

  const jsonRes = await ctx.request.get(`${srv.origin}/api/game-show/leaderboard/export.json?showId=family-feud`);
  const parsed = await jsonRes.json();
  assert.equal(parsed.summary.totalEntries, 2);
  assert.equal(JSON.stringify(parsed).includes('tok999'), false);

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(overflow <= 1, `${vp.name}: horizontal overflow ${overflow}px`);
  for (const sel of ['#fameShowChips button[data-fame-show=""]', '#fameShowChips button[data-fame-show="family-feud"]', '#fameExportCsv', '#fameExportJson']) {
    const box = await page.locator(sel).boundingBox();
    assert.ok(box && box.height >= 44, `${vp.name}: ${sel} height ${box?.height} < 44px`);
  }
  assert.deepEqual(errors, [], `${vp.name}: browser errors: ${errors.join('; ')}`);
  await ctx.close();
}

for (const vp of [{ name: '1440x900', width: 1440, height: 900, phone: false }, { name: '412x915', width: 412, height: 915, phone: true }]) {
  test(`${vp.name}: Hall of Fame show chips, skip-link, and >= 44px controls pass cleanly`, { timeout: 60000 }, async () => {
    const srv = await startFixtureServer(fakePool());
    const browser = await chromium.launch({ headless: true });
    try {
      await verifyGameShowViewport(browser, srv, vp);
    } finally {
      await browser.close();
      await srv.close();
    }
  });
}
