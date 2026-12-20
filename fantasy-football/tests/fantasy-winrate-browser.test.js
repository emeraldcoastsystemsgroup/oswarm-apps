
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { createRequire } = require('node:module');

const ROOT = path.resolve(__dirname, '..');
const toolchain = process.env.STORE_CI_TOOLCHAIN || path.resolve(ROOT, '../scripts/toolchain');
const need = createRequire(path.resolve(toolchain, 'package.json'));
const { chromium } = need('playwright');

const HTML = fs.readFileSync(path.join(ROOT, 'tools', 'fantasy-football.html'), 'utf8');

function fixtureRecord(oppWeek4) {
  const wk4Outcome = 118.4 > oppWeek4 ? 'win' : 118.4 < oppWeek4 ? 'loss' : 'tie';
  const wins = (wk4Outcome === 'win' ? 1 : 0) + 1;
  const losses = (wk4Outcome === 'loss' ? 1 : 0) + 1;
  const ties = wk4Outcome === 'tie' ? 1 : 0;
  const realised = Math.round(((wins + 0.5 * ties) / 3) * 10000) / 10000;
  const claimed = 0.6;
  const delta = Math.round((realised - claimed) * 10000) / 10000;
  return {
    record: { graded: 2, right: 2, actualPoints: 11.4, projectedPoints: 8.5 },
    calls: [
      { week: 4, start_player_name: 'RB Bench', sit_player_name: 'RB Starter', projected_gain: 4.5, settled: true, actual_gain: 7.2 },
    ],
    weeks: {
      weeks: 3, graded: 3, actualGain: 14.8, varianceWeeks: 2,
      outcomesGraded: 3, advisedWins: wins, advisedLosses: losses, advisedTies: ties,
      startedWins: 1, startedLosses: 2, startedTies: 0,
      realisedWinRate: realised, startedWinRate: 0.3333,
      calibratedWeeks: 3, claimedWinRate: claimed, calibrationDelta: delta, brierScore: 0.21,
      rows: [
        { season: 2026, week: 4, opponent_name: 'Sharks', win_probability: 0.65, mean_win_probability: 0.58, graded: true, actual_advised: 118.4, actual_started: 111.2, actual_opponent: oppWeek4, advised_outcome: wk4Outcome, started_outcome: 'loss' },
        { season: 2026, week: 3, opponent_name: 'Falcons', win_probability: 0.7, mean_win_probability: 0.68, graded: true, actual_advised: 124.0, actual_started: 120.0, actual_opponent: 109.5, advised_outcome: 'win', started_outcome: 'win' },
        { season: 2026, week: 2, opponent_name: 'Bears', win_probability: 0.45, mean_win_probability: 0.44, graded: true, actual_advised: 96.2, actual_started: 92.6, actual_opponent: 108.1, advised_outcome: 'loss', started_outcome: 'loss' },
      ],
    },
  };
}

function startUiServer(t) {
  let oppWeek4 = 104.2;
  const gradePosts = [];
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname === '/api/fantasy-football/' || url.pathname === '/api/fantasy-football') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(HTML);
      return;
    }
    if (url.pathname.endsWith('.css')) { res.writeHead(200, { 'content-type': 'text/css' }); res.end(''); return; }
    if (url.pathname.endsWith('.js')) { res.writeHead(200, { 'content-type': 'application/javascript' }); res.end(''); return; }
    if (url.pathname === '/api/fantasy-football/status') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ connected: false, swid: null, season: 2026, leagues: [] }));
      return;
    }
    if (url.pathname === '/api/fantasy-football/manual-leagues') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ leagues: [{ id: 1, name: 'Weekend League', season: 2026 }] }));
      return;
    }
    if (url.pathname === '/api/fantasy-football/lineup/record' || url.pathname === '/api/fantasy-football/lineup') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        source: 'manual', league: { name: 'Weekend League', leagueId: 'manual:1', season: 2026, week: 5 },
        team: { teamId: 1, name: 'Mine' }, scoringRules: 3, slots: [{ slotId: 2, count: 1 }],
        optimal: { total: 112.5, starters: [{ slotId: 2, points: 112.5, player: { playerId: 11, name: 'RB One', pos: 'RB', proTeamId: 1 } }], bench: [] },
        meanOptimal: { total: 112.5, starters: [], bench: [] }, currentTotal: 108.0, calls: [], openSlots: [], projectionsAvailable: 50,
        matchup: { opponentTeamId: 2, opponentName: 'Sharks', winProbability: 0.62, meanWinProbability: 0.58, yourProjected: 112.5, yourSpread: 14, opponentProjected: 105.0, opponentSpread: 13, posture: 'favourite', swaps: [] },
      }));
      return;
    }
    if (url.pathname === '/api/fantasy-football/record') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(fixtureRecord(oppWeek4)));
      return;
    }
    if (url.pathname === '/api/fantasy-football/grade' && req.method === 'POST') {
      let raw = '';
      req.on('data', (c) => { raw += c; });
      req.on('end', () => {
        const body = JSON.parse(raw || '{}');
        gradePosts.push(body);
        if (Number.isFinite(Number(body.opponentPoints))) oppWeek4 = Number(body.opponentPoints);
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ ok: true, graded: 0, incomplete: 0, outcomesRecorded: 1 }));
      });
      return;
    }
    res.writeHead(404); res.end('not found');
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      t.after(() => new Promise((r) => { server.closeAllConnections?.(); server.close(r); }));
      resolve({ base: `http://127.0.0.1:${server.address().port}`, gradePosts });
    });
  });
}

let browser;
test.before(async () => { browser = await chromium.launch({ headless: true }); });
test.after(async () => { await browser?.close(); });

test('Browser (1440x900 & 412x915): Week by week shows realised win rate beside claimed P(win) and records opponent scores cleanly', async (t) => {
  const { base, gradePosts } = await startUiServer(t);
  const desktop = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  t.after(() => desktop.close());
  const page = await desktop.newPage();
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${base}/api/fantasy-football/`);
  await page.locator('#fantasyRecordCard').waitFor({ state: 'visible' });
  const cardText = await page.locator('#fantasyRecordCard').textContent();
  assert.match(cardText, /Realised win rate/i);
  assert.match(cardText, /67%\s*\(2-1\)/);
  assert.match(cardText, /Claimed P\(win\)/i);
  assert.match(cardText, /60%/);
  assert.match(cardText, /\+7 pts.*Brier 0\.21/);
  assert.match(cardText, /Sharks/);
  assert.match(cardText, /104\.2/);

  // Update Week 4 opponent score to 130.5 -> Week 4 flips from Win to Loss and realised win rate updates to 33% (1-2).
  await page.locator('#oppGradePts').fill('130.5');
  await page.locator('#oppGradeSave').click();
  await page.locator('#fantasyRecordCard').filter({ hasText: '33% (1-2)' }).waitFor();
  assert.equal(gradePosts.length, 1);
  assert.deepEqual(gradePosts[0], { season: 2026, leagueKey: 'manual:1', week: 4, opponentPoints: 130.5 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1), false, 'zero desktop overflow');
  assert.deepEqual(errors, []);

  // Phone 412x915 check: zero horizontal overflow and >= 44px touch targets on the opponent score controls.
  const phone = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });
  t.after(() => phone.close());
  const mPage = await phone.newPage();
  const mErrors = [];
  mPage.on('pageerror', (e) => mErrors.push(e.message));
  await mPage.goto(`${base}/api/fantasy-football/`);
  await mPage.locator('#oppGradeForm').waitFor({ state: 'visible' });
  const metrics = await mPage.evaluate(() => ({
    overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
    selectH: document.getElementById('oppGradeWeek')?.getBoundingClientRect().height || 0,
    inputH: document.getElementById('oppGradePts')?.getBoundingClientRect().height || 0,
    btnH: document.getElementById('oppGradeSave')?.getBoundingClientRect().height || 0,
  }));
  assert.equal(metrics.overflow, false, 'zero horizontal overflow at 412x915');
  assert.ok(metrics.selectH >= 44, `week select >= 44px (got ${metrics.selectH})`);
  assert.ok(metrics.inputH >= 44, `opponent points input >= 44px (got ${metrics.inputH})`);
  assert.ok(metrics.btnH >= 44, `save opponent score button >= 44px (got ${metrics.btnH})`);
  assert.deepEqual(mErrors, []);
});
