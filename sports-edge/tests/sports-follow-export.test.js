/**
 * -----------------------------------------------------------------------------
 * @module sports-follow-export.test
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const exportLib = require('../routes/sports-follow-export');

function loadCreateSportsRoutes(storeStub) {
  const orig = Module._load;
  const routePath = require.resolve('../routes/sports-routes');
  delete require.cache[routePath];
  const fakeRouter = () => {
    const routes = new Map();
    const add = (m) => (p, h) => routes.set(`${m} ${p}`, h);
    return { routes, use() {}, get: add('GET'), post: add('POST'), put: add('PUT'), delete: add('DELETE') };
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
    if (request === './sports-refresh') {
      return {
        currentCaptureCadence: () => ({}), currentSeason: () => 2026, followedGames: async () => ({}),
        FOLLOWED_GAMES_HORIZON_DAYS: 10, lastPassAt: async () => null, previewFor: async () => null,
        refreshRatings: async () => ({}), runRefreshPass: async () => ({}), refreshStatus: () => ({}),
      };
    }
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
  };
  await new Promise((resolve) => {
    const origSend = res.send.bind(res);
    const origJson = res.json.bind(res);
    res.send = (val) => { origSend(val); resolve(); return res; };
    res.json = (val) => { origJson(val); resolve(); return res; };
    handler(req, res);
  });
  return res;
}

test('csvCell and parseFollowExportQuery enforce RFC 4180 formula safety and strict allowlist', () => {
  assert.equal(exportLib.csvCell(12), '12');
  assert.equal(exportLib.csvCell('=Seahawks, "SEA"'), "\"'=Seahawks, \"\"SEA\"\"\"");
  assert.deepEqual(exportLib.parseFollowExportQuery({}), { ok: true, filter: { league: 'all', q: '' } });
  assert.deepEqual(exportLib.parseFollowExportQuery({ league: 'NFL', q: ' sea ' }), { ok: true, filter: { league: 'nfl', q: 'sea' } });
  assert.equal(exportLib.parseFollowExportQuery({ evil: '1' }).ok, false);
  assert.equal(exportLib.parseFollowExportQuery({ league: 'mlb' }).ok, false);
  assert.equal(exportLib.parseFollowExportQuery({ q: 'x'.repeat(101) }).ok, false);
  assert.equal(exportLib.parseFollowExportQuery({ q: ['a', 'b'] }).ok, false);
});

test('followed teams and ledger export builders drop owner identifiers and neutralize formulas', () => {
  const followed = [
    { league: 'nfl', team: 'SEA', displayName: '=Seattle Seahawks', teamId: '26', addedAt: '2026-12-01T00:00:00Z', userSub: 'secret-owner-1' },
    { league: 'nba', team: 'BOS', displayName: 'Boston Celtics', teamId: '2', addedAt: '2026-12-02T00:00:00Z', userSub: 'secret-owner-1' },
  ];
  const csv = exportLib.followedTeamsToCsv(followed, { league: 'nfl', q: 'seattle' });
  assert.match(csv, /'=Seattle Seahawks/);
  assert.doesNotMatch(csv, /Boston Celtics/);
  assert.doesNotMatch(csv, /secret-owner-1/);

  const json = exportLib.buildFollowedTeamsJsonExport(followed, { league: 'all', q: '' });
  assert.equal(json.exported, 'oshal.sports-edge.followed-teams');
  assert.equal(json.matched, 2);
  assert.doesNotMatch(JSON.stringify(json), /secret-owner-1/);

  const ledgerJson = exportLib.buildLedgerJsonExport(
    [{ id: 'p1', league: 'nfl', home_team: 'SEA', away_team: 'SF', strategy: 'ensemble', user_sub: 'secret-owner-1' }],
    { status: 'all', limit: 100 },
  );
  assert.equal(ledgerJson.exported, 'oshal.sports-edge.ledger');
  assert.equal(ledgerJson.count, 1);
  assert.doesNotMatch(JSON.stringify(ledgerJson), /secret-owner-1/);
});

test('compiled sports-routes serves 401/400/200 on /follow/export.{csv,json} and /ledger.json with owner isolation', async () => {
  const followedBySub = {
    'user-a': [
      { league: 'nfl', team: 'SEA', displayName: '=Seattle Seahawks', teamId: '26', addedAt: '2026-12-01T00:00:00Z' },
      { league: 'nba', team: 'BOS', displayName: 'Boston Celtics', teamId: '2', addedAt: '2026-12-02T00:00:00Z' },
    ],
    'user-b': [
      { league: 'ncaaf', team: 'ARK', displayName: 'Arkansas Razorbacks', teamId: '8', addedAt: '2026-12-03T00:00:00Z' },
    ],
  };
  const createSportsRoutes = loadCreateSportsRoutes({
    DEPLOYMENT_SCOPE: 'deployment',
    ensureSchema: async () => {},
    followTeam: async () => {},
    gradedRows: async () => [],
    listFollowed: async (_pool, sub) => followedBySub[sub] || [],
    predictionsForEvent: async () => [],
    readPreview: async () => null,
    readSettings: async () => ({}),
    unfollowTeam: async () => true,
    writeSettings: async () => {},
  });
  const fakePool = {
    query: async () => ({
      rows: [{ id: 'p1', league: 'nfl', market: 'moneyline', strategy: 'ensemble', home_team: 'SEA', away_team: 'SF', settled: true, won: true, user_sub: 'hidden' }],
    }),
  };
  const router = createSportsRoutes({ pool: fakePool });
  const csvRoute = router.routes.get('GET /follow/export.csv');
  const jsonRoute = router.routes.get('GET /follow/export.json');
  const ledgerJsonRoute = router.routes.get('GET /ledger.json');
  assert.ok(csvRoute && jsonRoute && ledgerJsonRoute);

  assert.equal((await callRoute(csvRoute, { query: {} })).statusCode, 401);
  assert.equal((await callRoute(csvRoute, { oidc: { user: { sub: 'user-a' } }, query: { bogus: '1' } })).statusCode, 400);

  const okCsv = await callRoute(csvRoute, { oidc: { user: { sub: 'user-a' } }, query: { league: 'nfl' } });
  assert.equal(okCsv.statusCode, 200);
  assert.equal(okCsv.headers['content-disposition'], 'attachment; filename="sports-edge-followed-teams.csv"');
  assert.equal(okCsv.headers['cache-control'], 'private, no-store');
  assert.equal(okCsv.headers['x-content-type-options'], 'nosniff');
  assert.match(okCsv.body, /'=Seattle Seahawks/);
  assert.doesNotMatch(okCsv.body, /Arkansas Razorbacks/);

  const okJson = await callRoute(jsonRoute, { oidc: { user: { sub: 'user-b' } }, query: {} });
  assert.equal(okJson.statusCode, 200);
  const parsedB = JSON.parse(okJson.body);
  assert.equal(parsedB.matched, 1);
  assert.equal(parsedB.teams[0].team, 'ARK');

  const ledgerRes = await callRoute(ledgerJsonRoute, { oidc: { user: { sub: 'user-a' } }, query: { league: 'nfl', status: 'settled' } });
  assert.equal(ledgerRes.statusCode, 200);
  assert.equal(ledgerRes.headers['content-disposition'], 'attachment; filename="sports-edge-ledger.json"');
  assert.equal(ledgerRes.headers['cache-control'], 'private, no-store');
  const parsedLedger = JSON.parse(ledgerRes.body);
  assert.equal(parsedLedger.exported, 'oshal.sports-edge.ledger');
  assert.equal(parsedLedger.count, 1);
  assert.doesNotMatch(ledgerRes.body, /hidden/);
});
