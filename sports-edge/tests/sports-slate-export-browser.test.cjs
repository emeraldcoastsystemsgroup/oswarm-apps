/**
 * -----------------------------------------------------------------------------
 * @module sports-slate-export-browser.test
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const slateLib = require('../routes/sports-slate-export');
const ledgerLib = require('../routes/sports-ledger');
const ledgerExportLib = require('../routes/sports-ledger-export');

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
  { league: 'nfl', team: 'SEA', displayName: 'Seattle Seahawks', teamId: '26', addedAt: '2026-12-01T00:00:00Z' },
  { league: 'nba', team: 'BOS', displayName: 'Boston Celtics', teamId: '2', addedAt: '2026-12-02T00:00:00Z' },
];

const GAMES = [
  {
    game: { eventId: 'g1', league: 'nfl', awayTeam: '=SF', homeTeam: 'SEA', date: '2026-12-22T20:00:00Z', venue: 'Lumen Field' },
    headline: { projectedMargin: 3.5, homeWinProbability: 0.61, topEdge: { selection: 'SEA', market: 'moneyline', edge: 0.042 } },
  },
  {
    game: { eventId: 'g2', league: 'nba', awayTeam: 'NYK', homeTeam: 'BOS', date: '2026-12-23T19:30:00Z', venue: 'TD Garden' },
    headline: { projectedMargin: 5.0, homeWinProbability: 0.68, topEdge: null },
  },
];

const GRADED = [
  { strategy: 'ensemble', league: 'nfl', market: 'moneyline', modelProb: 0.62, marketProb: 0.55, brier: 0.1444, marketBrier: 0.2025, clv: 0.031, pnlUnits: 0.82, won: true },
];

function startFixture() {
  const html = fs.readFileSync(path.join(PKG, 'tools', 'sports-edge.html'), 'utf8');
  const slateUi = fs.readFileSync(path.join(PKG, 'tools', 'slate-export-ui.js'), 'utf8');
  const conciergeCss = fs.readFileSync(path.join(PKG, 'tools', 'concierge.css'), 'utf8');
  const conciergeJs = fs.readFileSync(path.join(PKG, 'tools', 'concierge.js'), 'utf8');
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
    if (p === '/api/sports-edge/concierge.css') {
      res.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8' });
      res.end(conciergeCss);
      return;
    }
    if (p === '/api/sports-edge/concierge.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(conciergeJs);
      return;
    }
    if (p === '/shared/ui/js/jarvis-chat-frame.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end('export function mountJarvisChat(){ return { destroy(){} }; }');
      return;
    }
    if (p === '/shared/ui/js/surface-bridge-client.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end('export function createSurfaceBridgeClient(){ return { attach(){}, emitContext(){} }; }');
      return;
    }
    if (p === '/api/sports-edge/slate-export-ui.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(slateUi);
      return;
    }
    if (p === '/api/sports-edge/follow') return sendJson(res, { teams: FOLLOWED });
    if (p === '/api/sports-edge/teams') return sendJson(res, { league: 'nfl', teams: [] });
    if (p === '/api/sports-edge/games') return sendJson(res, { games: GAMES, upstreamOk: true, awaitingFollow: false });
    if (p === '/api/sports-edge/games/export.csv' || p === '/api/sports-edge/games/export.json') {
      const parsed = slateLib.parseSlateExportQuery(Object.fromEntries(u.searchParams.entries()));
      if (!parsed.ok) return sendJson(res, { error: parsed.error }, 400);
      const filtered = slateLib.filterSlateGames(GAMES, parsed.filter);
      const isCsv = p.endsWith('.csv');
      const body = isCsv
        ? slateLib.slateGamesToCsv(filtered)
        : JSON.stringify(slateLib.buildSlateJsonExport(GAMES, filtered, parsed.filter, 10, true), null, 2);
      res.writeHead(200, {
        'Content-Type': isCsv ? 'text/csv; charset=utf-8' : 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="sports-edge-games-slate.${isCsv ? 'csv' : 'json'}"`,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
        'Content-Length': String(Buffer.byteLength(body, 'utf8')),
      });
      res.end(req.method === 'HEAD' ? '' : body);
      return;
    }
    if (p === '/api/sports-edge/scorecard') {
      const league = u.searchParams.get('league') || undefined;
      const card = ledgerLib.scorecardFromRows(GRADED, league);
      const scoped = league ? GRADED.filter((r) => r.league === league) : GRADED;
      return sendJson(res, { ...card, calibration: ledgerExportLib.calibrationDiagnostics(scoped) });
    }
    if (p === '/api/sports-edge/scorecard.json') {
      const league = u.searchParams.get('league') || undefined;
      const card = ledgerLib.scorecardFromRows(GRADED, league);
      const scoped = league ? GRADED.filter((r) => r.league === league) : GRADED;
      const body = JSON.stringify(slateLib.buildScorecardJsonExport(card, ledgerExportLib.calibrationDiagnostics(scoped), league), null, 2);
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': 'attachment; filename="sports-edge-scorecard.json"',
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
        'Content-Length': String(Buffer.byteLength(body, 'utf8')),
      });
      res.end(req.method === 'HEAD' ? '' : body);
      return;
    }
    if (p === '/api/sports-edge/status') return sendJson(res, { season: { nfl: 2026, nba: 2027 }, refresh: {} });
    if (p === '/api/sports-edge/ledger') return sendJson(res, { rows: [], filters: { status: 'all', limit: 100 } });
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
  test(`${width}x${height}: Games slate edge filter, summary chips, and GET/HEAD CSV/JSON + Scorecard JSON exports work cleanly`, { timeout: 60000 }, async () => {
    const phone = width <= 640;
    const context = await browser.newContext({ viewport: { width, height }, isMobile: phone, hasTouch: phone });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await context.route('**/*', (r) => (new URL(r.request().url()).origin === fixture.origin ? r.continue() : r.abort()));
    try {
      await page.goto(`${fixture.origin}/api/sports-edge/`, { waitUntil: 'networkidle' });
      await page.waitForSelector('#gamesEdgeOnly');
      assert.equal(await page.locator('#gamelist .gamerow:visible').count(), 2);
      assert.match(await page.locator('#gamesSummaryChips').textContent(), /2 matchups.*1 with edge/);

      await page.selectOption('#gamesEdgeOnly', 'true');
      assert.equal(await page.locator('#gamelist .gamerow:visible').count(), 1);
      await page.selectOption('#gamesLeagueFilter', 'nfl');
      await page.fill('#gamesSearch', 'SEA');

      const csvHref = await page.locator('#gamesExportCsv').getAttribute('href');
      const jsonHref = await page.locator('#gamesExportJson').getAttribute('href');
      assert.equal(csvHref, '/api/sports-edge/games/export.csv?league=nfl&edgeOnly=true&q=SEA');
      assert.equal(jsonHref, '/api/sports-edge/games/export.json?league=nfl&edgeOnly=true&q=SEA');

      const [rCsv, hCsv, rJson] = await Promise.all([
        page.request.get(`${fixture.origin}${csvHref}`),
        page.request.head(`${fixture.origin}${csvHref}`),
        page.request.get(`${fixture.origin}${jsonHref}`),
      ]);
      assert.equal(rCsv.status(), 200);
      assert.equal(rCsv.headers()['content-disposition'], 'attachment; filename="sports-edge-games-slate.csv"');
      assert.equal(rCsv.headers()['cache-control'], 'private, no-store');
      assert.match(await rCsv.text(), /'=SF,SEA/);
      assert.equal(hCsv.status(), 200);
      assert.equal(hCsv.headers()['content-length'], rCsv.headers()['content-length']);
      assert.equal(rJson.status(), 200);
      const slateDoc = await rJson.json();
      assert.equal(slateDoc.exported, 'oshal.sports-edge.slate');
      assert.equal(slateDoc.games.length, 1);

      const metrics = await page.evaluate(() => {
        const overflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
        const ids = ['#gamesEdgeOnly', '#gamesExportCsv', '#gamesExportJson'];
        const heights = ids.map((s) => ({ s, h: Math.round(document.querySelector(s).getBoundingClientRect().height) }));
        return { overflow, heights };
      });
      assert.ok(metrics.overflow <= 1, `unexpected horizontal overflow (${metrics.overflow}px)`);
      if (phone) {
        for (const item of metrics.heights) assert.ok(item.h >= 44, `${item.s} height ${item.h} < 44px`);
      }

      await page.click('nav [data-tab="record"]');
      await page.waitForSelector('#scorecardJsonLink');
      await page.click('[data-sc-league="nfl"]');
      const scHref = await page.locator('#scorecardJsonLink').getAttribute('href');
      assert.equal(scHref, '/api/sports-edge/scorecard.json?league=nfl');
      const [rSc, hSc] = await Promise.all([
        page.request.get(`${fixture.origin}${scHref}`),
        page.request.head(`${fixture.origin}${scHref}`),
      ]);
      assert.equal(rSc.status(), 200);
      assert.equal(rSc.headers()['content-disposition'], 'attachment; filename="sports-edge-scorecard.json"');
      assert.equal((await rSc.json()).exported, 'oshal.sports-edge.scorecard');
      assert.equal(hSc.status(), 200);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });
}
