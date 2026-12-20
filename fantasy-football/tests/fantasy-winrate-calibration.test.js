
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { drive, espnFetch, loadRouter, memPool } = require('./fantasy-routes-harness.js');
const { SEASON, manualLeague, publicFeed, publicOnlyEspn } = require('./fantasy-manual-fixture.js');
const { classifyOutcome, outcomeCredit, summarizeWinCalibration } = require('../routes/fantasy-grading.js');

test('classifyOutcome and summarizeWinCalibration compute exact realised win rate, claimed P(win), delta, and Brier score', () => {
  assert.equal(classifyOutcome(112.4, 98.2), 'win');
  assert.equal(classifyOutcome(88.0, 101.5), 'loss');
  assert.equal(classifyOutcome(100, 100), 'tie');
  assert.deepEqual([outcomeCredit('win'), outcomeCredit('tie'), outcomeCredit('loss'), outcomeCredit(null)], [1, 0.5, 0, null]);

  const rows = [
    { graded: true, win_probability: 0.7, advised_outcome: 'win', started_outcome: 'win' },
    { graded: true, win_probability: 0.6, advised_outcome: 'loss', started_outcome: 'loss' },
    { graded: true, win_probability: 0.5, advised_outcome: 'tie', started_outcome: 'loss' },
    { graded: true, win_probability: 0.8, advised_outcome: null, started_outcome: null },
    { graded: false, win_probability: 0.9, advised_outcome: 'win', started_outcome: 'win' },
  ];
  const s = summarizeWinCalibration(rows);
  assert.equal(s.outcomesGraded, 3);
  assert.deepEqual([s.advisedWins, s.advisedLosses, s.advisedTies], [1, 1, 1]);
  assert.deepEqual([s.startedWins, s.startedLosses, s.startedTies], [1, 2, 0]);
  assert.equal(s.realisedWinRate, 0.5);
  assert.equal(s.startedWinRate, 0.3333);
  assert.equal(s.calibratedWeeks, 3);
  assert.equal(s.claimedWinRate, 0.6);
  assert.equal(s.calibrationDelta, -0.1);
  // Brier = ((0.7-1)^2 + (0.6-0)^2 + (0.5-0.5)^2) / 3 = (0.09 + 0.36 + 0) / 3 = 0.15
  assert.equal(s.brierScore, 0.15);

  const empty = summarizeWinCalibration([{ graded: true, win_probability: 0.6, advised_outcome: null }]);
  assert.equal(empty.outcomesGraded, 0);
  assert.equal(empty.realisedWinRate, null);
  assert.equal(empty.claimedWinRate, null);
  assert.equal(empty.calibrationDelta, null);
  assert.equal(empty.brierScore, null);
});

test('manual league records opponent starters, grades opponent actuals from ff_player_weeks, and exposes calibration on GET /record', async () => {
  const pool = memPool();
  const { router } = loadRouter({ sub: 'owner-a', secret: null }, pool);
  const created = await drive(router, 'POST /manual-leagues', { body: manualLeague() });
  const id = created.body.id;
  const key = `manual:${id}`;
  assert.equal((await drive(router, 'POST /lineup/record', { body: { manualId: String(id), season: String(SEASON) } }, publicOnlyEspn(4, []))).code, 200);
  const recorded = pool.tables.weeks.get(`owner-a:${SEASON}:${key}:4`);
  assert.equal(recorded.opponent_team_id, 2);
  assert.equal(recorded.opponent_name, 'Theirs');
  assert.deepEqual(recorded.opponent_started, [21, 22, 24]);

  // Week 5 feed brings week 4 actual lines (projection + 4 each):
  // Advised [11,13,14] = 22+15+16 = 53; Started [11,12,14] = 22+8+16 = 46; Opponent [21,22,24] = 20+16+18 = 54.
  assert.equal((await drive(router, 'POST /lineup/record', { body: { manualId: String(id), season: String(SEASON) } }, publicOnlyEspn(5, []))).code, 200);
  const graded = await drive(router, 'POST /grade', { body: { season: SEASON } }, publicOnlyEspn(5, []));
  assert.deepEqual(graded.body, { ok: true, graded: 1, incomplete: 0 });

  const rec = await drive(router, 'GET /record', { query: { leagueKey: key } });
  assert.equal(rec.code, 200);
  const wk4 = rec.body.weeks.rows.find((r) => r.week === 4);
  assert.equal(wk4.actual_advised, 53);
  assert.equal(wk4.actual_started, 46);
  assert.equal(wk4.actual_opponent, 54);
  assert.equal(wk4.advised_outcome, 'loss', 'advised 53 trails opponent 54');
  assert.equal(wk4.started_outcome, 'loss', 'started 46 trails opponent 54');
  assert.equal(rec.body.weeks.outcomesGraded, 1);
  assert.equal(rec.body.weeks.advisedLosses, 1);
  assert.equal(rec.body.weeks.startedLosses, 1);
  assert.equal(rec.body.weeks.realisedWinRate, 0);
  assert.equal(rec.body.weeks.startedWinRate, 0);
  assert.ok(typeof rec.body.weeks.claimedWinRate === 'number' && rec.body.weeks.claimedWinRate > 0 && rec.body.weeks.claimedWinRate < 1);
  assert.ok(typeof rec.body.weeks.brierScore === 'number' && rec.body.weeks.brierScore >= 0);
});

test('ESPN league grades against the opponent starters ESPN actually holds for that completed week', async () => {
  const pool = memPool();
  const { router } = loadRouter({ sub: 'owner-a', secret: '{SWID-MINE}:my-s2' }, pool);
  const entry = (id, slot) => ({ playerId: id, lineupSlotId: slot, playerPoolEntry: { player: { id, fullName: `P${id}` } } });
  const espnFor = (currentWeek, oppStartedWk4) => {
    const teams = (wk) => ({ teams: [
      { id: 1, name: 'Mine', owners: ['{SWID-MINE}'], roster: { entries: [11, 12, 13, 14].map((id) => entry(id, [11, 12, 14].includes(id) ? (id === 14 ? 4 : 2) : 20)) } },
      { id: 2, name: 'Rivals', owners: ['{SWID-OTHER}'], roster: { entries: [21, 22, 23, 24].map((id) => entry(id, (wk === 4 ? oppStartedWk4 : [21, 22, 24]).includes(id) ? 2 : 20)) } },
    ] });
    return espnFetch([
      [`/seasons/${SEASON}/players?`, publicFeed(currentWeek)],
      ['view=mSettings', { scoringPeriodId: currentWeek, settings: { name: 'ESPN League', scoringSettings: { scoringItems: [{ statId: 1, points: 1 }] }, rosterSettings: { lineupSlotCounts: { 2: 2, 4: 1, 20: 4 } } } }],
      ['view=mMatchup', { schedule: [{ matchupPeriodId: 4, home: { teamId: 1 }, away: { teamId: 2 } }] }],
      ['scoringPeriodId=4&view=mRoster', teams(4)],
      ['view=mRoster', teams(currentWeek)],
      [`/seasons/${SEASON}`, { currentScoringPeriod: { id: currentWeek } }],
    ]);
  };
  assert.equal((await drive(router, 'POST /lineup/record', { body: { leagueId: '4242', season: String(SEASON), week: '4' } }, espnFor(4, [21, 22, 24]))).code, 200);
  // Opponent swapped 22 (actual 16) out for 23 (actual 14) before kickoff -> 20 + 14 + 18 = 52 (advised 53 now wins!).
  assert.equal((await drive(router, 'POST /lineup/record', { body: { leagueId: '4242', season: String(SEASON), week: '5' } }, espnFor(5, [21, 23, 24]))).code, 200);
  const graded = await drive(router, 'POST /grade', { body: { season: SEASON } }, espnFor(5, [21, 23, 24]));
  assert.deepEqual(graded.body, { ok: true, graded: 1, incomplete: 0 });
  const wk4 = pool.tables.weeks.get(`owner-a:${SEASON}:4242:4`);
  assert.deepEqual(wk4.opponent_started, [21, 23, 24]);
  assert.equal(wk4.actual_opponent, 52);
  assert.equal(wk4.advised_outcome, 'win');
  assert.equal(wk4.started_outcome, 'loss');
});

test('POST /grade accepts hand-typed opponentPoints to backfill or correct graded weeks and rejects invalid payloads with 400', async () => {
  const pool = memPool();
  const { router } = loadRouter({ sub: 'owner-a', secret: null }, pool);
  const created = await drive(router, 'POST /manual-leagues', { body: manualLeague() });
  const key = `manual:${created.body.id}`;
  assert.equal((await drive(router, 'POST /lineup/record', { body: { manualId: String(created.body.id), season: String(SEASON) } }, publicOnlyEspn(4, []))).code, 200);
  assert.equal((await drive(router, 'POST /lineup/record', { body: { manualId: String(created.body.id), season: String(SEASON) } }, publicOnlyEspn(5, []))).code, 200);
  assert.equal((await drive(router, 'POST /grade', { body: { season: SEASON } }, publicOnlyEspn(5, []))).code, 200);

  // Override week 4 opponent score to 60.5 -> advised (53) flips from win to loss!
  const updated = await drive(router, 'POST /grade', {
    body: { season: SEASON, leagueKey: key, week: 4, opponentPoints: 60.5, opponentName: 'Sharks' },
  }, publicOnlyEspn(5, []));
  assert.equal(updated.code, 200);
  assert.equal(updated.body.outcomesRecorded, 1);
  const wk4 = pool.tables.weeks.get(`owner-a:${SEASON}:${key}:4`);
  assert.equal(wk4.actual_opponent, 60.5);
  assert.equal(wk4.opponent_name, 'Sharks');
  assert.equal(wk4.advised_outcome, 'loss');
  assert.equal(wk4.started_outcome, 'loss');

  // Validation guards refuse bad inputs with 400.
  assert.equal((await drive(router, 'POST /grade', { body: { season: SEASON, leagueKey: '', week: 4, opponentPoints: 99 } }, publicOnlyEspn(5, []))).code, 400);
  assert.equal((await drive(router, 'POST /grade', { body: { season: SEASON, leagueKey: key, week: 99, opponentPoints: 99 } }, publicOnlyEspn(5, []))).code, 400);
  assert.equal((await drive(router, 'POST /grade', { body: { season: SEASON, leagueKey: key, week: 4, opponentPoints: 9999 } }, publicOnlyEspn(5, []))).code, 400);
});
