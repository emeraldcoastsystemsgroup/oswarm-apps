/**
 * -----------------------------------------------------------------------------
 * @module fantasy-record-export.test
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const exportLib = require('../routes/fantasy-record-export');

function sampleWeeks() {
  return [
    {
      season: 2026, league_key: 'manual:lg-1', week: 5, source: 'manual', graded: true,
      opponent_name: '=Rival Squad, "East"', win_probability: 0.68, mean_win_probability: 0.62,
      projected_advised: 118.5, projected_started: 114.2, actual_advised: 124.6, actual_started: 112.1,
      actual_gain: 12.5, actual_opponent: 109.4, advised_outcome: 'win', started_outcome: 'win',
      graded_at: '2026-10-12T10:00:00Z', user_sub: 'secret-owner-a',
    },
    {
      season: 2026, league_key: 'manual:lg-1', week: 6, source: 'manual', graded: false,
      opponent_name: 'Bayou Blitz', win_probability: 0.44, mean_win_probability: 0.41,
      projected_advised: 105.0, projected_started: 103.0, actual_advised: null, actual_started: null,
      actual_gain: null, actual_opponent: null, advised_outcome: null, started_outcome: null,
      graded_at: null, user_sub: 'secret-owner-a',
    },
  ];
}

function loadCreateFantasyRoutes(weekRecordStub) {
  const orig = Module._load;
  const routePath = require.resolve('../routes/fantasy-routes');
  delete require.cache[routePath];
  const fakeRouter = () => {
    const routes = new Map();
    const add = (m) => (p, ...hs) => routes.set(`${m} ${p}`, hs[hs.length - 1]);
    return { routes, use() {}, get: add('GET'), head: add('HEAD'), post: add('POST'), put: add('PUT'), delete: add('DELETE') };
  };
  Module._load = function (request, parent, isMain) {
    if (request === 'express') return { Router: fakeRouter };
    if (request === '@/shared/logger') return { createChildLogger: () => ({ error() {}, warn() {}, info() {}, debug() {} }) };
    if (request === '@/app/routes/trading-routes-helpers') {
      return { callerSub: (req) => req?.oidc?.user?.sub || null, servePage: () => (_req, res) => res.send('') };
    }
    if (request === '@/features/fantasy-leagues') {
      return {
        findOwnTeam: () => null, opponentOutcomeFor: () => ({ opponentTeamId: null }),
        readCurrentScoringPeriod: async () => 1, readLeagueSettings: async () => null,
        readLeagueSettingsOutcome: async () => ({ ok: false }), readMatchupsOutcome: async () => ({ ok: false }),
        readTeams: async () => [],
      };
    }
    if (request === './fantasy-http') {
      return {
        requireSub: (req, res) => {
          const s = req?.oidc?.user?.sub || null;
          if (!s) res.status(401).json({ error: 'not_authenticated' });
          return s;
        },
        seasonOf: () => 2026,
      };
    }
    if (request === './fantasy-grading') {
      return { gradeDue: async () => ({}), recordOpponentOutcome: async () => 0, recordWeek: async () => {}, weekRecord: weekRecordStub };
    }
    if (request === './fantasy-store') {
      return {
        ensureFantasySchema: async () => {}, fantasyRecord: async () => ({}), linkLeague: async () => {},
        listCalls: async () => [], listLeagues: async () => [], readPlayerWeeks: async () => [],
        recordCalls: async () => {}, unlinkLeague: async () => true,
      };
    }
    if (request === './fantasy-context') {
      return {
        credentialFor: async () => null, credentialUnsupported: () => false, loadLeagueForCaller: async () => null,
        readEspnFeed: async () => ({}), readHistoryRows: async () => [],
      };
    }
    if (request === './fantasy-manage-routes') return { registerManageRoutes() {} };
    if (request === './fantasy-quant') return { registerFantasyQuantRoutes() {}, registerQuantRoutes() {} };
    return orig.call(this, request, parent, isMain);
  };
  try {
    return require(routePath).createFantasyFootballRoutes;
  } finally {
    Module._load = orig;
    delete require.cache[routePath];
  }
}

async function callRoute(handler, req) {
  const res = {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
    status(code) { this.statusCode = code; return this; },
    type(t) { this.headers['content-type'] = t; return this; },
    json(obj) { this.body = obj; return this; },
    send(val) { this.body = val; return this; },
    end(val) { this.body = val ?? ''; return this; },
  };
  await new Promise((resolve) => {
    const origSend = res.send.bind(res);
    const origJson = res.json.bind(res);
    const origEnd = res.end.bind(res);
    res.send = (val) => { origSend(val); resolve(); return res; };
    res.json = (val) => { origJson(val); resolve(); return res; };
    res.end = (val) => { origEnd(val); resolve(); return res; };
    handler(req, res);
  });
  return res;
}

test('csvCell and parseRecordExportQuery enforce RFC 4180 formula safety and fail-closed allowlist', () => {
  assert.equal(exportLib.csvCell(12.5), '12.5');
  assert.equal(exportLib.csvCell(-4.2), '-4.2');
  assert.equal(exportLib.csvCell('=Rival Squad, "East"'), "\"'=Rival Squad, \"\"East\"\"\"");
  assert.equal(exportLib.csvCell('  =CMD()'), "'  =CMD()");
  assert.equal(exportLib.csvCell('\t+SUM(A1)'), "'\t+SUM(A1)");
  assert.deepEqual(exportLib.parseRecordExportQuery({}), {
    ok: true, filter: { status: 'all', outcome: 'all', q: '', sort: 'week_desc' },
  });
  assert.deepEqual(exportLib.parseRecordExportQuery({ leagueKey: 'manual:lg-1', status: 'Graded', outcome: 'Win', q: ' rival ', sort: 'gain_desc' }), {
    ok: true, filter: { leagueKey: 'manual:lg-1', status: 'graded', outcome: 'win', q: 'rival', sort: 'gain_desc' },
  });
  assert.equal(exportLib.parseRecordExportQuery({ bogus: '1' }).ok, false);
  assert.equal(exportLib.parseRecordExportQuery({ leagueKey: '../etc' }).ok, false);
  assert.equal(exportLib.parseRecordExportQuery({ status: 'archived' }).ok, false);
  assert.equal(exportLib.parseRecordExportQuery({ outcome: 'draw' }).ok, false);
  assert.equal(exportLib.parseRecordExportQuery({ sort: 'random' }).ok, false);
  assert.equal(exportLib.parseRecordExportQuery({ q: 'x'.repeat(101) }).ok, false);
  assert.equal(exportLib.parseRecordExportQuery({ q: ['a', 'b'] }).ok, false);
});

test('weekRowsToCsv and buildWeekRecordJsonExport filter, sort deterministically, neutralize formulas, and omit owner ids', () => {
  const rows = sampleWeeks();
  const csv = exportLib.weekRowsToCsv(rows, { status: 'graded', outcome: 'win', q: 'rival', sort: 'week_desc' });
  const lines = csv.trim().split('\r\n');
  assert.equal(lines.length, 2);
  assert.match(lines[1], /"'=Rival Squad, ""East"""/);
  assert.doesNotMatch(csv, /Bayou Blitz/);
  assert.doesNotMatch(csv, /secret-owner-a/);

  const ascJson = exportLib.buildWeekRecordJsonExport(
    { weeks: 2, graded: 1, actualGain: 12.5, realisedWinRate: 1, claimedWinRate: 0.68, rows },
    { status: 'all', outcome: 'all', q: '', sort: 'week_asc' },
  );
  assert.deepEqual(ascJson.rows.map((r) => r.week), [5, 6]);
  const pwinJson = exportLib.buildWeekRecordJsonExport(
    { weeks: 2, graded: 1, actualGain: 12.5, realisedWinRate: 1, claimedWinRate: 0.68, rows },
    { status: 'all', outcome: 'all', q: '', sort: 'pwin_desc' },
  );
  assert.deepEqual(pwinJson.rows.map((r) => r.week), [5, 6]);

  const json = exportLib.buildWeekRecordJsonExport(
    { weeks: 2, graded: 1, actualGain: 12.5, realisedWinRate: 1, claimedWinRate: 0.68, rows },
    { status: 'pending', outcome: 'all', q: '', sort: 'week_desc' },
  );
  assert.equal(json.exported, 'oshal.fantasy-football.week-record');
  assert.equal(json.total, 2);
  assert.equal(json.matched, 1);
  assert.equal(json.rows[0].week, 6);
  assert.equal(json.summary.realisedWinRate, 1);
  assert.doesNotMatch(JSON.stringify(json), /secret-owner-a/);
});

test('compiled fantasy-routes serves 401/400/200 on /record/export.{csv,json} with strict per-user isolation', async () => {
  const byOwner = {
    'owner-a': {
      weeks: 1, graded: 1, actualGain: 12.5, varianceWeeks: 1, outcomesGraded: 1,
      advisedWins: 1, advisedLosses: 0, advisedTies: 0, realisedWinRate: 1, claimedWinRate: 0.68,
      calibrationDelta: 0.32, brierScore: 0.1,
      rows: [{
        season: 2026, league_key: 'manual:lg-a', week: 5, source: 'manual', graded: true,
        opponent_name: '=Rival Alpha', win_probability: 0.68, mean_win_probability: 0.62,
        projected_advised: 118.5, projected_started: 114.2, actual_advised: 124.6, actual_started: 112.1,
        actual_gain: 12.5, actual_opponent: 109.4, advised_outcome: 'win', started_outcome: 'win',
        graded_at: '2026-10-12T10:00:00Z', user_sub: 'owner-a',
      }],
    },
    'owner-b': {
      weeks: 1, graded: 1, actualGain: 1.0, varianceWeeks: 0, outcomesGraded: 1,
      advisedWins: 0, advisedLosses: 1, advisedTies: 0, realisedWinRate: 0, claimedWinRate: 0.55,
      calibrationDelta: -0.55, brierScore: 0.3,
      rows: [{
        season: 2026, league_key: 'manual:lg-b', week: 5, source: 'manual', graded: true,
        opponent_name: 'Private Owner B Rival', win_probability: 0.55, mean_win_probability: 0.52,
        projected_advised: 100.0, projected_started: 99.0, actual_advised: 95.0, actual_started: 94.0,
        actual_gain: 1.0, actual_opponent: 111.0, advised_outcome: 'loss', started_outcome: 'loss',
        graded_at: '2026-10-12T10:00:00Z', user_sub: 'owner-b',
      }],
    },
  };
  const createFantasyRoutes = loadCreateFantasyRoutes(async (_pool, sub, leagueKey) => {
    const rec = byOwner[sub] || { weeks: 0, graded: 0, rows: [] };
    if (!leagueKey) return rec;
    return { ...rec, rows: rec.rows.filter((r) => r.league_key === leagueKey) };
  });
  const router = createFantasyRoutes({ pool: {} });
  const csvRoute = router.routes.get('GET /record/export.csv');
  const jsonRoute = router.routes.get('GET /record/export.json');
  const headCsvRoute = router.routes.get('HEAD /record/export.csv');
  const headJsonRoute = router.routes.get('HEAD /record/export.json');
  assert.ok(csvRoute && jsonRoute && headCsvRoute && headJsonRoute);

  assert.equal((await callRoute(csvRoute, { query: {} })).statusCode, 401);
  assert.equal((await callRoute(headCsvRoute, { method: 'HEAD', query: {} })).statusCode, 401);
  assert.equal((await callRoute(csvRoute, { oidc: { user: { sub: 'owner-a' } }, query: { evil: '1' } })).statusCode, 400);
  assert.equal((await callRoute(headJsonRoute, { method: 'HEAD', oidc: { user: { sub: 'owner-a' } }, query: { sort: 'bad' } })).statusCode, 400);

  const headCsv = await callRoute(headCsvRoute, {
    method: 'HEAD', oidc: { user: { sub: 'owner-a' } }, query: { sort: 'gain_desc' },
  });
  assert.equal(headCsv.statusCode, 200);
  assert.equal(headCsv.headers['content-disposition'], 'attachment; filename="fantasy-week-record.csv"');
  assert.equal(headCsv.headers['cache-control'], 'private, no-store');
  assert.equal(headCsv.headers['x-content-type-options'], 'nosniff');
  assert.equal(headCsv.body, '');

  const headJson = await callRoute(headJsonRoute, {
    method: 'HEAD', oidc: { user: { sub: 'owner-b' } }, query: {},
  });
  assert.equal(headJson.statusCode, 200);
  assert.equal(headJson.headers['content-disposition'], 'attachment; filename="fantasy-week-record.json"');
  assert.equal(headJson.body, '');

  const okCsv = await callRoute(csvRoute, {
    oidc: { user: { sub: 'owner-a' } }, query: { leagueKey: 'manual:lg-a', status: 'graded', outcome: 'win' },
  });
  assert.equal(okCsv.statusCode, 200);
  assert.equal(okCsv.headers['content-disposition'], 'attachment; filename="fantasy-week-record.csv"');
  assert.equal(okCsv.headers['cache-control'], 'private, no-store');
  assert.equal(okCsv.headers['x-content-type-options'], 'nosniff');
  assert.match(okCsv.body, /'=Rival Alpha/);
  assert.doesNotMatch(okCsv.body, /Private Owner B Rival/);
  assert.doesNotMatch(okCsv.body, /owner-a/);

  const okJsonB = await callRoute(jsonRoute, { oidc: { user: { sub: 'owner-b' } }, query: {} });
  assert.equal(okJsonB.statusCode, 200);
  assert.equal(okJsonB.headers['content-disposition'], 'attachment; filename="fantasy-week-record.json"');
  const parsed = JSON.parse(okJsonB.body);
  assert.equal(parsed.matched, 1);
  assert.equal(parsed.rows[0].opponentName, 'Private Owner B Rival');
  assert.equal(parsed.rows[0].advisedOutcome, 'loss');
  assert.doesNotMatch(okJsonB.body, /Rival Alpha/);
});
