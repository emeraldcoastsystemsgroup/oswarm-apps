/**
 * -----------------------------------------------------------------------------
 * @module fantasy-record-export-browser.test
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { createRequire } = require('node:module');
const exportLib = require('../routes/fantasy-record-export');

const ROOT = path.resolve(__dirname, '..');
const toolchain = process.env.STORE_CI_TOOLCHAIN || path.resolve(ROOT, '../scripts/toolchain');
const need = createRequire(path.resolve(toolchain, 'package.json'));
const { chromium } = need('playwright');

const HTML = fs.readFileSync(path.join(ROOT, 'tools', 'fantasy-football.html'), 'utf8');

const WEEK_RECORD = {
  weeks: 3, graded: 2, actualGain: 10.6, varianceWeeks: 1,
  outcomesGraded: 2, advisedWins: 1, advisedLosses: 1, advisedTies: 0,
  realisedWinRate: 0.5, startedWinRate: 0.5, claimedWinRate: 0.62, calibrationDelta: -0.12, brierScore: 0.19,
  rows: [
    { season: 2026, league_key: 'manual:lg-1', week: 6, source: 'manual', opponent_name: '=Sharks', win_probability: 0.65, mean_win_probability: 0.58, graded: true, actual_advised: 118.4, actual_started: 111.2, actual_opponent: 104.2, advised_outcome: 'win', started_outcome: 'win' },
    { season: 2026, league_key: 'manual:lg-1', week: 5, source: 'manual', opponent_name: 'Bears', win_probability: 0.59, mean_win_probability: 0.55, graded: true, actual_advised: 96.2, actual_started: 92.6, actual_opponent: 108.1, advised_outcome: 'loss', started_outcome: 'loss' },
    { season: 2026, league_key: 'manual:lg-1', week: 7, source: 'manual', opponent_name: 'Falcons', win_probability: 0.52, mean_win_probability: 0.5, graded: false, actual_advised: null, actual_started: null, actual_opponent: null, advised_outcome: null, started_outcome: null },
  ],
};

function startUiServer() {
  const sendJson = (res, data, code = 200) => {
    res.writeHead(code, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(data));
  };
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const p = url.pathname;
    if (p === '/api/fantasy-football/' || p === '/api/fantasy-football') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(HTML);
      return;
    }
    if (p === '/api/fantasy-football/status') {
      return sendJson(res, { connected: false, credentialSupported: false, season: 2026, leagues: [] });
    }
    if (p === '/api/fantasy-football/manual-leagues') {
      return sendJson(res, { leagues: [{ id: 'lg-1', name: 'Office League', season: 2026, teamName: 'Bayou Crew' }] });
    }
    if (p === '/api/fantasy-football/lineup/record' || p === '/api/fantasy-football/lineup') {
      return sendJson(res, {
        source: 'manual', league: { name: 'Office League', leagueId: 'manual:lg-1', season: 2026, week: 7 },
        team: { teamId: 1, name: 'Bayou Crew' }, scoringRules: 3, slots: [{ slotId: 2, count: 1 }],
        optimal: { total: 112.5, starters: [{ slotId: 2, points: 112.5, player: { playerId: 11, name: 'RB One', pos: 'RB', proTeamId: 1 } }], bench: [] },
        meanOptimal: { total: 112.5, starters: [], bench: [] }, currentTotal: 108.0, calls: [], openSlots: [], projectionsAvailable: 50,
        matchup: { opponentTeamId: 2, opponentName: 'Falcons', winProbability: 0.52, meanWinProbability: 0.5, yourProjected: 112.5, yourSpread: 14, opponentProjected: 109.0, opponentSpread: 13, posture: 'favourite', swaps: [] },
      });
    }
    if (p === '/api/fantasy-football/record') {
      return sendJson(res, {
        record: { graded: 1, right: 1, actualPoints: 7.2, projectedPoints: 4.5 },
        calls: [],
        weeks: WEEK_RECORD,
      });
    }
    if (p === '/api/fantasy-football/season') {
      return sendJson(res, {
        source: 'manual',
        league: { name: 'Office League', leagueId: 'manual:lg-1', season: 2026, week: 7 },
        team: { teamId: 1, name: 'Bayou Crew' },
        weeks: { fromFeed: [7, 8, 9], fromRate: [], lastWeek: 9, playoffStart: 15 },
        byesKnown: true,
        projectionFeed: { ok: true, source: 'live', reason: null },
        total: 342.4,
        byWeek: [{ week: 7, weight: 1, value: 112.5 }, { week: 8, weight: 1, value: 110.2 }, { week: 9, weight: 1, value: 119.7 }],
        drop: { playerId: 12, name: 'Nico Collins', cost: 14.2 },
        replacement: {},
        playoffs: { available: false, reason: 'standings unavailable' },
        byeSchedule: {
          source: 'manual',
          known: true,
          affectedWeeks: 1,
          maxPlayersOut: 2,
          byWeek: [{
            week: 8,
            players: [
              { playerId: 11, name: 'Lamar Jackson', proTeamId: 33 },
              { playerId: 12, name: 'Nico Collins', proTeamId: 34 },
            ],
          }],
        },
      });
    }
    if (p === '/api/fantasy-football/record/export.csv' || p === '/api/fantasy-football/record/export.json') {
      const parsed = exportLib.parseRecordExportQuery(Object.fromEntries(url.searchParams.entries()));
      if ('error' in parsed) return sendJson(res, { error: parsed.error }, 400);
      const isCsv = p.endsWith('.csv');
      res.writeHead(200, {
        'content-type': isCsv ? 'text/csv; charset=utf-8' : 'application/json; charset=utf-8',
        'content-disposition': `attachment; filename="fantasy-week-record.${isCsv ? 'csv' : 'json'}"`,
        'x-content-type-options': 'nosniff',
        'cache-control': 'private, no-store',
      });
      if (req.method === 'HEAD') { res.end(); return; }
      res.end(isCsv
        ? exportLib.weekRowsToCsv(WEEK_RECORD.rows, parsed.filter)
        : JSON.stringify(exportLib.buildWeekRecordJsonExport(WEEK_RECORD, parsed.filter), null, 2));
      return;
    }
    if (p.endsWith('.css')) { res.writeHead(200, { 'content-type': 'text/css' }); res.end(''); return; }
    if (p.endsWith('.js')) { res.writeHead(200, { 'content-type': 'application/javascript' }); res.end(''); return; }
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
  fixture = await startUiServer();
  browser = await chromium.launch({ headless: true });
});
test.after(async () => {
  await browser?.close();
  await fixture?.close();
});

for (const [width, height] of [[1440, 900], [412, 915]]) {
  test(`${width}x${height}: Fantasy Football week-record filter bar and native CSV/JSON exports work cleanly`, { timeout: 60000 }, async () => {
    const phone = width <= 640;
    const context = await browser.newContext({ viewport: { width, height }, isMobile: phone, hasTouch: phone });
    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));
    await context.route('**/*', (r) => (new URL(r.request().url()).origin === fixture.origin ? r.continue() : r.abort()));
    try {
      await page.goto(`${fixture.origin}/api/fantasy-football/`, { waitUntil: 'networkidle' });
      await page.waitForSelector('#weekRecordTools');
      assert.equal(await page.locator('#weekRecordTbody tr').count(), 3);
      assert.match(await page.locator('#weekFilterCount').textContent(), /3 weeks/);

      await page.selectOption('#weekSort', 'week_asc');
      assert.equal(await page.locator('#weekRecordTbody tr').first().locator('td').first().textContent(), '5');
      await page.selectOption('#weekSort', 'gain_desc');
      assert.equal(await page.locator('#weekRecordTbody tr').first().locator('td').first().textContent(), '6');

      await page.selectOption('#weekStatusFilter', 'graded');
      await page.selectOption('#weekOutcomeFilter', 'win');
      assert.equal(await page.locator('#weekRecordTbody tr').count(), 1);
      assert.match(await page.locator('#weekFilterCount').textContent(), /Showing 1 of 3 weeks/);

      const csvHref = await page.locator('#weekExportCsv').getAttribute('href');
      assert.equal(csvHref, '/api/fantasy-football/record/export.csv?leagueKey=manual%3Alg-1&status=graded&outcome=win&sort=gain_desc');
      const headResp = await page.request.head(`${fixture.origin}${csvHref}`);
      assert.equal(headResp.status(), 200);
      assert.equal(headResp.headers()['content-disposition'], 'attachment; filename="fantasy-week-record.csv"');
      assert.equal(await headResp.text(), '');
      const csvResp = await page.request.get(`${fixture.origin}${csvHref}`);
      assert.equal(csvResp.status(), 200);
      assert.equal(csvResp.headers()['content-disposition'], 'attachment; filename="fantasy-week-record.csv"');
      const csvText = await csvResp.text();
      assert.match(csvText, /'=Sharks/);
      assert.doesNotMatch(csvText, /Bears|Falcons/);

      await page.selectOption('#weekStatusFilter', 'all');
      await page.selectOption('#weekOutcomeFilter', 'all');
      await page.selectOption('#weekSort', 'week_desc');
      await page.fill('#weekSearch', 'falcons');
      assert.equal(await page.locator('#weekRecordTbody tr').count(), 1);
      const jsonHref = await page.locator('#weekExportJson').getAttribute('href');
      assert.equal(jsonHref, '/api/fantasy-football/record/export.json?leagueKey=manual%3Alg-1&q=falcons');
      const jsonResp = await page.request.get(`${fixture.origin}${jsonHref}`);
      assert.equal(jsonResp.status(), 200);
      const payload = await jsonResp.json();
      assert.equal(payload.exported, 'oshal.fantasy-football.week-record');
      assert.equal(payload.matched, 1);
      assert.equal(payload.rows[0].opponentName, 'Falcons');

      const metrics = await page.evaluate(() => {
        const overflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
        const selectors = ['#weekStatusFilter', '#weekOutcomeFilter', '#weekSort', '#weekSearch', '#weekExportCsv', '#weekExportJson'];
        const heights = selectors.map((sel) => ({ sel, h: Math.round(document.querySelector(sel).getBoundingClientRect().height) }));
        const scopedHeaders = [...document.querySelectorAll('#weekRecordTable thead th')].every((th) => th.getAttribute('scope') === 'col');
        const skip = document.querySelector('.ff-skip-link');
        const skipCollapsed = skip ? Math.round(skip.getBoundingClientRect().height) <= 2 : false;
        return { overflow, heights, scopedHeaders, skipHref: skip?.getAttribute('href') || '', skipCollapsed };
      });
      assert.ok(metrics.overflow <= 1, `unexpected horizontal overflow (${metrics.overflow}px) at ${width}x${height}`);
      assert.equal(metrics.scopedHeaders, true);
      assert.equal(metrics.skipHref, '#fantasyBody');
      assert.equal(metrics.skipCollapsed, true);
      if (phone) {
        for (const item of metrics.heights) assert.ok(item.h >= 44, `${item.sel} height ${item.h}px < 44px at ${width}x${height}`);
      }

      await page.click('[data-kind="season"]');
      await page.waitForSelector('#seasonByeOutlook .bye-list li');
      const byeText = await page.locator('#seasonByeOutlook').textContent();
      assert.match(byeText, /1 bye week affects your roster/);
      assert.match(byeText, /Week 8 \(2 out\): Lamar Jackson \(BAL\), Nico Collins \(HOU\)/);
      const seasonText = await page.locator('#lineupBody').textContent();
      assert.match(seasonText, /All remaining weeks \(7, 8, 9\) priced from their own weekly projection, with bye weeks accounted for/);
      const seasonOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(seasonOverflow <= 1, `unexpected Season overflow (${seasonOverflow}px) at ${width}x${height}`);
      assert.deepEqual(pageErrors, []);
    } finally {
      await context.close();
    }
  });
}
