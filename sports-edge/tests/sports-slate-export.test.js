/**
 * -----------------------------------------------------------------------------
 * @module sports-slate-export.test
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const slateLib = require('../routes/sports-slate-export');

function loadCreateSportsRoutes(storeStub, refreshStub) {
  const orig = Module._load;
  const routePath = require.resolve('../routes/sports-routes');
  delete require.cache[routePath];
  const fakeRouter = () => {
    const routes = new Map();
    const add = (m) => (p, h) => routes.set(`${m} ${p}`, h);
    return { routes, use() {}, get: add('GET'), head: add('HEAD'), post: add('POST'), put: add('PUT'), delete: add('DELETE') };
  };
  Module._load = function (request, parent, isMain) {
    if (request === 'express') return { Router: fakeRouter };
    if (request === '@/shared/logger') return { createChildLogger: () => ({ error() {}, warn() {}, info() {}, debug() {} }) };
    if (request === '@/app/routes/trading-routes-helpers') {
      return { callerSub: (req) => req?.oidc?.user?.sub || null, servePage: () => (_req, res) => res.send('') };
    }
    if (request === '@/shared/middleware/authz') return { isOperator: () => false };
    if (request === './sports-store') return storeStub;
    if (request === './sports-espn') return { listTeams: async () => [] };
    if (request === './sports-refresh') return refreshStub;
    if (request === './sports-fantasy-moved') return { registerFantasyMoved() {} };
    if (request === './sports-line-history') return { summariseMovement: () => ({}) };
    if (request === './sports-line-store') return { captureStats: async () => ({}), ensureLineSchema: async () => {}, observationsFor: async () => [] };
    if (request === './sports-quant') return { registerQuantRoutes() {} };
    return orig.call(this, request, parent, isMain);
  };
  try {
    return require(routePath).createSportsEdgeRoutes;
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
    end(val) { this.body = val === undefined ? '' : val; return this; },
  };
  await new Promise((resolve) => {
    const done = (fn) => (val) => { fn(val); resolve(); return res; };
    const origSend = res.send.bind(res);
    const origJson = res.json.bind(res);
    const origEnd = res.end.bind(res);
    res.send = done(origSend);
    res.json = done(origJson);
    res.end = done(origEnd);
    handler(req, res);
  });
  return res;
}

const SAMPLE_SLATE = [
  {
    game: { eventId: 'g1', league: 'nfl', date: '2026-12-22T20:00:00Z', awayTeam: '=SF', homeTeam: 'SEA', venue: '+Lumen Field, WA' },
    headline: { projectedMargin: 3.5, homeWinProbability: 0.612, topEdge: { selection: 'SEA', market: 'moneyline', edge: 0.042 } },
    ownerSub: 'secret-user-a',
  },
  {
    game: { eventId: 'g2', league: 'nba', date: '2026-12-23T19:30:00Z', awayTeam: 'NYK', homeTeam: 'BOS', venue: 'TD Garden' },
    headline: { projectedMargin: 5.0, homeWinProbability: 0.68, topEdge: null },
    ownerSub: 'secret-user-a',
  },
];

test('parseSlateExportQuery and csvCell enforce allowlist, bounds, and RFC 4180 formula safety', () => {
  assert.equal(slateLib.csvCell('=SUM(A1)'), "'=SUM(A1)");
  assert.equal(slateLib.csvCell('  +CMD|calc'), "'  +CMD|calc");
  assert.equal(slateLib.csvCell('@evil, cell'), `"'@evil, cell"`);
  assert.deepEqual(slateLib.parseSlateExportQuery({ league: 'NFL', edgeOnly: 'true', q: ' sea ', days: '14' }), {
    ok: true,
    filter: { league: 'nfl', edgeOnly: true, q: 'sea', days: 14 },
  });
  assert.equal(slateLib.parseSlateExportQuery({ ownerSub: 'other' }).ok, false);
  assert.equal(slateLib.parseSlateExportQuery({ userSub: 'other' }).ok, false);
  assert.equal(slateLib.parseSlateExportQuery({ league: 'nhl' }).ok, false);
  assert.equal(slateLib.parseSlateExportQuery({ edgeOnly: 'maybe' }).ok, false);
  assert.equal(slateLib.parseSlateExportQuery({ days: '99' }).ok, false);
  assert.equal(slateLib.parseSlateExportQuery({ q: ['a', 'b'] }).ok, false);

  const filtered = slateLib.filterSlateGames(SAMPLE_SLATE, { league: 'all', edgeOnly: true, q: '', days: null });
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].edgePoints, 4.2);
  const csv = slateLib.slateGamesToCsv(filtered);
  assert.match(csv, /^event_id,league,game_date,away_team,home_team,venue,projected_margin,home_win_prob,edge_selection,edge_pts,preview_built\r\n/);
  assert.match(csv, /g1,nfl,2026-12-22T20:00:00Z,'=SF,SEA,"'\+Lumen Field, WA",3\.50,0\.6120,SEA,4\.2,true\r\n/);
  assert.equal(csv.includes('secret-user-a'), false);
});

test('compiled sports-routes serves GET/HEAD /games/{summary,export.csv,export.json}, /scorecard.{csv,json}, and HEAD parity', async () => {
  const followedBySub = {
    'user-a': [{ league: 'nfl', team: 'SEA', displayName: 'Seattle Seahawks', teamId: '26' }],
    'user-b': [{ league: 'nba', team: 'BOS', displayName: 'Boston Celtics', teamId: '2' }],
  };
  const createSportsRoutes = loadCreateSportsRoutes(
    {
      DEPLOYMENT_SCOPE: 'deployment',
      ensureSchema: async () => {},
      followTeam: async () => {},
      gradedRows: async () => [
        { strategy: 'ensemble', league: 'nfl', market: 'moneyline', modelProb: 0.62, marketProb: 0.55, brier: 0.1444, marketBrier: 0.2025, clv: 0.031, pnlUnits: 0.82, won: true },
      ],
      listFollowed: async (_pool, sub) => followedBySub[sub] || [],
      predictionsForEvent: async () => [],
      readPreview: async () => null,
      readSettings: async () => ({}),
      unfollowTeam: async () => true,
      writeSettings: async () => {},
    },
    {
      currentCaptureCadence: () => ({}), currentSeason: () => 2026,
      followedGames: async (_pool, teams) => ({
        rows: SAMPLE_SLATE.filter((r) => teams.some((t) => t.league === r.game.league)),
        upstreamOk: true,
      }),
      FOLLOWED_GAMES_HORIZON_DAYS: 10, lastPassAt: async () => null, previewFor: async () => null,
      refreshRatings: async () => ({}), runRefreshPass: async () => ({}), refreshStatus: () => ({}),
    },
  );
  const router = createSportsRoutes({ pool: { query: async () => ({ rows: [] }) } });

  assert.equal((await callRoute(router.routes.get('GET /games/summary'), { query: {} })).statusCode, 401);
  assert.equal((await callRoute(router.routes.get('GET /games/export.csv'), { oidc: { user: { sub: 'user-a' } }, query: { ownerSub: 'user-b' } })).statusCode, 400);

  const sumA = await callRoute(router.routes.get('GET /games/summary'), { oidc: { user: { sub: 'user-a' } }, query: {} });
  assert.equal(sumA.statusCode, 200);
  assert.equal(sumA.headers['cache-control'], 'private, no-store');
  assert.equal(sumA.headers['x-content-type-options'], 'nosniff');
  assert.equal(sumA.headers['x-export-count'], '1');
  const sumJson = JSON.parse(sumA.body);
  assert.equal(sumJson.summary.matchedGames, 1);
  assert.equal(sumJson.summary.gamesWithEdge, 1);
  assert.equal(sumJson.summary.avgEdgePoints, 4.2);

  const csvA = await callRoute(router.routes.get('GET /games/export.csv'), { oidc: { user: { sub: 'user-a' } }, query: { edgeOnly: 'true' } });
  assert.equal(csvA.statusCode, 200);
  assert.equal(csvA.headers['content-disposition'], 'attachment; filename="sports-edge-games-slate.csv"');
  assert.match(csvA.body, /'=SF,SEA/);
  assert.doesNotMatch(csvA.body, /BOS|secret-user-a/);

  const headCsvA = await callRoute(router.routes.get('HEAD /games/export.csv'), { method: 'HEAD', oidc: { user: { sub: 'user-a' } }, query: { edgeOnly: 'true' } });
  assert.equal(headCsvA.statusCode, 200);
  assert.equal(headCsvA.body, '');
  assert.equal(headCsvA.headers['content-length'], csvA.headers['content-length']);

  const jsonB = await callRoute(router.routes.get('GET /games/export.json'), { oidc: { user: { sub: 'user-b' } }, query: {} });
  assert.equal(jsonB.statusCode, 200);
  const parsedB = JSON.parse(jsonB.body);
  assert.equal(parsedB.exported, 'oshal.sports-edge.slate');
  assert.equal(parsedB.games.length, 1);
  assert.equal(parsedB.games[0].homeTeam, 'BOS');

  const scJson = await callRoute(router.routes.get('GET /scorecard.json'), { oidc: { user: { sub: 'user-a' } }, query: { league: 'nfl' } });
  assert.equal(scJson.statusCode, 200);
  assert.equal(scJson.headers['content-disposition'], 'attachment; filename="sports-edge-scorecard.json"');
  assert.equal(scJson.headers['cache-control'], 'private, no-store');
  const parsedSc = JSON.parse(scJson.body);
  assert.equal(parsedSc.exported, 'oshal.sports-edge.scorecard');
  assert.equal(parsedSc.league, 'nfl');
  assert.equal(parsedSc.calibration.graded, 1);

  const headSc = await callRoute(router.routes.get('HEAD /scorecard.json'), { method: 'HEAD', oidc: { user: { sub: 'user-a' } }, query: { league: 'nfl' } });
  assert.equal(headSc.statusCode, 200);
  assert.equal(headSc.body, '');
  assert.equal(headSc.headers['content-length'], scJson.headers['content-length']);

  const headFollow = await callRoute(router.routes.get('HEAD /follow/export.csv'), { method: 'HEAD', oidc: { user: { sub: 'user-a' } }, query: {} });
  assert.equal(headFollow.statusCode, 200);
  assert.equal(headFollow.body, '');
  const headLedger = await callRoute(router.routes.get('HEAD /ledger.json'), { method: 'HEAD', oidc: { user: { sub: 'user-a' } }, query: {} });
  assert.equal(headLedger.statusCode, 200);
  assert.equal(headLedger.body, '');
});
