/**
 * -----------------------------------------------------------------------------
 * @module sports-follow-export-browser.test
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const exportLib = require('../routes/sports-follow-export');

const PKG = path.resolve(__dirname, '..');
const REPO = path.resolve(PKG, '..');

function loadPlaywright() {
  const roots = [
    process.env.STORE_CI_TOOLCHAIN ? path.join(process.env.STORE_CI_TOOLCHAIN, 'node_modules') : '',
    process.env.STORE_CI_TOOLCHAIN || '',
    path.join(REPO, 'scripts', 'toolchain', 'node_modules'),
  ].filter(Boolean);
  for (const root of roots) {
    if (fs.existsSync(path.join(root, 'playwright'))) return require(path.join(root, 'playwright'));
  }
  throw new Error('Playwright not found in toolchain');
}

const FOLLOWED = [
  { league: 'nfl', team: 'SEA', displayName: '=Seattle Seahawks', teamId: '26', addedAt: '2026-12-01T00:00:00Z' },
  { league: 'nba', team: 'BOS', displayName: 'Boston Celtics', teamId: '2', addedAt: '2026-12-02T00:00:00Z' },
];

const GAMES = [
  {
    game: { eventId: 'g1', league: 'nfl', awayTeam: 'SF', homeTeam: 'SEA', date: '2026-12-22T20:00:00Z', venue: 'Lumen Field' },
    headline: { projectedMargin: 3.5, homeWinProbability: 0.61, topEdge: { selection: 'SEA', edge: 0.042 } },
  },
  {
    game: { eventId: 'g2', league: 'nba', awayTeam: 'NYK', homeTeam: 'BOS', date: '2026-12-23T19:30:00Z', venue: 'TD Garden' },
    headline: { projectedMargin: 5.0, homeWinProbability: 0.68, topEdge: null },
  },
];

const LEDGER_ROWS = [
  { id: 'p1', created_at: '2026-12-18T12:00:00Z', league: 'nfl', home_team: 'SEA', away_team: 'SF', market: 'moneyline', strategy: 'ensemble', selection: 'SEA', model_prob: 0.61, edge: 0.042, settled: true, won: true },
];

function startFixture() {
  const html = fs.readFileSync(path.join(PKG, 'tools', 'sports-edge.html'), 'utf8');
  const sendJson = (res, data, code = 200) => {
    res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(data));
  };
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1');
    const p = u.pathname;
    if (p === '/api/sports-edge/' || p === '/api/sports-edge') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
      return;
    }
    if (p === '/api/sports-edge/follow') return sendJson(res, { teams: FOLLOWED });
    if (p === '/api/sports-edge/follow/export.csv' || p === '/api/sports-edge/follow/export.json') {
      const parsed = exportLib.parseFollowExportQuery(Object.fromEntries(u.searchParams.entries()));
      if ('error' in parsed) return sendJson(res, { error: parsed.error }, 400);
      const isCsv = p.endsWith('.csv');
      res.writeHead(200, {
        'Content-Type': isCsv ? 'text/csv; charset=utf-8' : 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="sports-edge-followed-teams.${isCsv ? 'csv' : 'json'}"`,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, no-store',
      });
      res.end(isCsv
        ? exportLib.followedTeamsToCsv(FOLLOWED, parsed.filter)
        : JSON.stringify(exportLib.buildFollowedTeamsJsonExport(FOLLOWED, parsed.filter), null, 2));
      return;
    }
    if (p === '/api/sports-edge/teams') return sendJson(res, { league: 'nfl', teams: [] });
    if (p === '/api/sports-edge/games') return sendJson(res, { games: GAMES, upstreamOk: true, awaitingFollow: false });
    if (p === '/api/sports-edge/status') return sendJson(res, { lastPassAt: '2026-12-19T12:00:00Z', refreshIntervalMinutes: 60 });
    if (p === '/api/sports-edge/scorecard') return sendJson(res, { verdicts: [], byLeague: [], calibration: { graded: 0, buckets: [], byMarket: [] } });
    if (p === '/api/sports-edge/ledger') return sendJson(res, { rows: LEDGER_ROWS, filters: { status: 'all', limit: 100 } });
    if (p === '/api/sports-edge/ledger.json') {
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': 'attachment; filename="sports-edge-ledger.json"',
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, no-store',
      });
      res.end(JSON.stringify(exportLib.buildLedgerJsonExport(LEDGER_ROWS, { status: 'all', limit: 100 }), null, 2));
      return;
    }
    if (p === '/api/v1/agent/schedules') return sendJson(res, { schedules: [] });
    if (p.endsWith('.css')) { res.writeHead(200, { 'Content-Type': 'text/css' }); res.end(''); return; }
    if (p.endsWith('.js')) { res.writeHead(200, { 'Content-Type': 'application/javascript' }); res.end(''); return; }
    sendJson(res, {});
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({
      origin: `http://127.0.0.1:${server.address().port}`,
      close: () => new Promise((done) => { server.closeAllConnections(); server.close(done); }),
    }));
  });
}

let fixture, browser;
test.before(async () => {
  fixture = await startFixture();
  const { chromium } = loadPlaywright();
  browser = await chromium.launch({ headless: true });
});
test.after(async () => {
  await browser?.close();
  await fixture?.close();
});

for (const [width, height] of [[1440, 900], [412, 915]]) {
  test(`${width}x${height}: Sports Edge followed-teams filter/export, games slate filter, and ledger JSON link work cleanly`, { timeout: 60000 }, async () => {
    const phone = width <= 640;
    const context = await browser.newContext({ viewport: { width, height }, isMobile: phone, hasTouch: phone });
    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));
    await context.route('**/*', (r) => (new URL(r.request().url()).origin === fixture.origin ? r.continue() : r.abort()));
    try {
      await page.goto(`${fixture.origin}/api/sports-edge/`, { waitUntil: 'networkidle' });
      // Auto-switches to Games tab because followed.length > 0
      await page.waitForSelector('#gamesTools:not([hidden])');
      assert.equal(await page.locator('#gamelist .gamerow').count(), 2);
      await page.selectOption('#gamesLeagueFilter', 'nba');
      assert.equal(await page.locator('#gamelist .gamerow').count(), 1);
      assert.match(await page.locator('#gamesFilterCount').textContent(), /Showing 1 of 2 games/);

      await page.click('nav [data-tab="teams"]');
      await page.waitForSelector('#followTools:not([hidden])');
      await page.selectOption('#followLeagueFilter', 'nfl');
      await page.fill('#followSearch', 'seattle');
      assert.match(await page.locator('#followFilterCount').textContent(), /Showing 1 of 2 teams/);
      const csvHref = await page.locator('#followExportCsv').getAttribute('href');
      assert.equal(csvHref, '/api/sports-edge/follow/export.csv?league=nfl&q=seattle');
      const csvResp = await page.request.get(`${fixture.origin}${csvHref}`);
      assert.equal(csvResp.status(), 200);
      assert.match(await csvResp.text(), /'=Seattle Seahawks/);

      const teamMetrics = await page.evaluate(() => {
        const overflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
        const selectors = ['#followLeagueFilter', '#followSearch', '#followExportCsv', '#followExportJson'];
        const heights = selectors.map((sel) => ({ sel, h: Math.round(document.querySelector(sel).getBoundingClientRect().height) }));
        return { overflow, heights };
      });
      assert.ok(teamMetrics.overflow <= 1, `unexpected horizontal overflow (${teamMetrics.overflow}px) at ${width}x${height}`);
      if (phone) {
        for (const item of teamMetrics.heights) assert.ok(item.h >= 44, `${item.sel} height ${item.h}px < 44px`);
      }

      await page.click('nav [data-tab="record"]');
      await page.waitForSelector('#ledgerJsonLink');
      await page.selectOption('#ledgerLeague', 'nfl');
      const ledgerJsonHref = await page.locator('#ledgerJsonLink').getAttribute('href');
      assert.match(ledgerJsonHref, /^\/api\/sports-edge\/ledger\.json\?.*league=nfl/);
      const ledgerJsonResp = await page.request.get(`${fixture.origin}${ledgerJsonHref}`);
      assert.equal(ledgerJsonResp.status(), 200);
      assert.equal((await ledgerJsonResp.json()).exported, 'oshal.sports-edge.ledger');
      assert.deepEqual(pageErrors, []);
    } finally {
      await context.close();
    }
  });
}
