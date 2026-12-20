'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const path = require('node:path');
const {
  calibrationDiagnostics,
  parseLedgerFilters,
  ledgerSqlQuery,
  ledgerRowsToCsv,
  scorecardToCsv,
} = require('../routes/sports-ledger-export.js');
const { scorecardFromRows } = require('../routes/sports-ledger.js');

test('calibrationDiagnostics computes exact Brier Skill Score, CLV beat rate, probability buckets, and market split', () => {
  const rows = [
    { strategy: 'ensemble', league: 'nfl', market: 'moneyline', modelProb: 0.68, marketProb: 0.62, won: true, brier: 0.1024, marketBrier: 0.1444, clv: 0.02, pnlUnits: 0.6 },
    { strategy: 'ensemble', league: 'nfl', market: 'moneyline', modelProb: 0.72, marketProb: 0.66, won: false, brier: 0.5184, marketBrier: 0.4356, clv: -0.01, pnlUnits: -1.0 },
    { strategy: 'ensemble', league: 'nfl', market: 'spread', modelProb: 0.55, marketProb: 0.50, won: true, brier: 0.2025, marketBrier: 0.25, clv: 0.03, pnlUnits: 0.91 },
    { strategy: 'ensemble', league: 'nba', market: 'spread', modelProb: 0.52, marketProb: 0.50, won: true, brier: 0.2304, marketBrier: 0.25, clv: null, pnlUnits: 0.91 },
  ];
  const diag = calibrationDiagnostics(rows);
  assert.equal(diag.graded, 4);
  assert.equal(diag.clvSamples, 3);
  assert.equal(diag.clvBeatRate, 0.6667);
  assert.ok(diag.brierSkillScore > 0, `positive BSS when brier < marketBrier (${diag.brierSkillScore})`);
  assert.deepEqual(diag.buckets.map((b) => [b.bucket, b.count]), [['40-60%', 2], ['60-80%', 2]]);
  assert.equal(diag.buckets[0].realisedWinRate, 1);
  assert.equal(diag.buckets[1].realisedWinRate, 0.5);
  assert.deepEqual(diag.byMarket.map((m) => [m.market, m.graded, m.wins]), [['moneyline', 2, 1], ['spread', 2, 2]]);
  assert.equal(diag.byMarket[1].clvSamples, 1);
  assert.equal(diag.byMarket[1].medianClv, 0.03);

  const empty = calibrationDiagnostics([]);
  assert.equal(empty.brierSkillScore, null);
  assert.equal(empty.clvBeatRate, null);
  assert.deepEqual(empty.buckets, []);
  assert.deepEqual(empty.byMarket, []);
});

test('parseLedgerFilters and ledgerSqlQuery validate filters fail-closed and parameterize SQL cleanly', () => {
  assert.equal(parseLedgerFilters({ league: 'nhl' }).ok, false);
  assert.equal(parseLedgerFilters({ market: 'props' }).ok, false);
  assert.equal(parseLedgerFilters({ status: 'bogus' }).ok, false);
  assert.equal(parseLedgerFilters({ strategy: 'bad; DROP TABLE' }).ok, false);

  const ok = parseLedgerFilters({ league: 'nfl', market: 'spread', status: 'settled', strategy: 'ensemble', limit: '50' });
  assert.equal(ok.ok, true);
  const q = ledgerSqlQuery(ok.filters);
  assert.match(q.sql, /WHERE league = \$1 AND market = \$2 AND settled = TRUE AND strategy = \$3 ORDER BY created_at DESC LIMIT \$4/);
  assert.deepEqual(q.params, ['nfl', 'spread', 'ensemble', 50]);
});

test('ledgerRowsToCsv and scorecardToCsv neutralize formula payloads while keeping numeric fields clean', () => {
  const csv = ledgerRowsToCsv([{
    created_at: '2026-12-10T12:00:00Z', game_date: '2026-12-14', league: 'nfl',
    away_team: '=AWY', home_team: 'SEA', strategy: '+ens', market: 'spread', side: 'home',
    selection: '@SEA -3.5', model_prob: 0.58, market_prob: 0.52, edge: 0.06,
    price_at_pick: -110, stake_fraction: 0, settled: true, won: true,
    brier: 0.1764, market_brier: 0.2304, clv: 0.015, pnl_units: 0.909,
  }]);
  assert.match(csv, /'=AWY,SEA,'\+ens,spread,home,'@SEA -3\.5,0\.5800,0\.5200,0\.0600,-110,0\.0000,true,true,0\.1764,0\.2304,0\.0150,0\.909/);

  const card = scorecardFromRows([
    { strategy: '=malicious', league: 'nfl', won: true, brier: 0.16, marketBrier: 0.22, clv: 0.02, pnlUnits: 0.5 },
  ], 'nfl');
  const scCsv = scorecardToCsv(card);
  assert.match(scCsv, /nfl,'=malicious,UNPROVEN,false,1,1,0,0\.1600,0\.2200,2\.00,2\.00,1,0\.50/);
});

test('compiled sports-routes GET /scorecard, /scorecard.csv, /ledger, and /ledger.csv enforce auth, filtering, and CSV headers', async () => {
  const routes = [];
  const fakeRouter = () => ({
    get(p, h) { routes.push({ method: 'GET', p, h }); return this; },
    post(p, h) { routes.push({ method: 'POST', p, h }); return this; },
    put(p, h) { routes.push({ method: 'PUT', p, h }); return this; },
    delete(p, h) { routes.push({ method: 'DELETE', p, h }); return this; },
    use() { return this; },
  });
  const origLoad = Module._load;
  Module._load = function patched(req, ...rest) {
    if (req === 'express') return { Router: fakeRouter };
    if (req === '@/shared/logger') return { createChildLogger: () => ({ info() {}, warn() {}, error() {}, debug() {} }) };
    if (req === '@/app/routes/trading-routes-helpers') return { callerSub: (r) => r.oidc?.user?.sub || null, servePage: () => () => {} };
    if (req === '@/shared/middleware/authz') return { isOperator: () => false };
    return origLoad.call(this, req, ...rest);
  };
  let createSportsEdgeRoutes;
  try {
    const modPath = path.join(__dirname, '..', 'routes', 'sports-routes.js');
    delete require.cache[require.resolve(modPath)];
    createSportsEdgeRoutes = require(modPath).createSportsEdgeRoutes;
  } finally { Module._load = origLoad; }

  const calls = [];
  const pool = {
    async query(sql, params) {
      calls.push({ sql: String(sql), params });
      if (String(sql).includes('WHERE settled = TRUE')) {
        return { rows: [{ strategy: 'ensemble', league: 'nfl', market: 'moneyline', model_prob: 0.65, market_prob: 0.58, won: true, brier: 0.1225, market_brier: 0.1764, clv: 0.025, pnl_units: 0.72 }] };
      }
      if (String(sql).includes('FROM sports_predictions')) {
        return { rows: [{ created_at: '2026-12-10T12:00:00Z', game_date: '2026-12-14', league: 'nfl', away_team: 'SF', home_team: 'SEA', strategy: 'ensemble', market: 'moneyline', side: 'home', selection: '=SEA ML', model_prob: 0.65, market_prob: 0.58, edge: 0.07, price_at_pick: -135, stake_fraction: 0, settled: true, won: true, brier: 0.1225, market_brier: 0.1764, clv: 0.025, pnl_units: 0.72 }] };
      }
      return { rows: [] };
    },
  };
  createSportsEdgeRoutes({ pool, appPackageDir: path.resolve(__dirname, '..') });

  const invoke = async (p, req) => {
    const found = routes.find((r) => r.method === 'GET' && r.p === p);
    assert.ok(found, `GET ${p} must be mounted`);
    const out = { statusCode: 200, headers: {}, body: null };
    const res = { setHeader(k, v) { out.headers[k.toLowerCase()] = v; }, type(t) { out.headers['content-type'] = t; return this; }, status(c) { out.statusCode = c; return this; }, json(b) { out.body = b; return this; }, send(b) { out.body = b; return this; } };
    await found.h({ query: {}, params: {}, ...req }, res);
    return out;
  };
  const authed = { oidc: { user: { sub: 'user-1' } } };

  for (const ep of ['/scorecard', '/scorecard.csv', '/ledger', '/ledger.csv']) {
    assert.equal((await invoke(ep, {})).statusCode, 401, `${ep} requires auth`);
  }
  const sc = await invoke('/scorecard', { ...authed, query: { league: 'nfl' } });
  assert.equal(sc.statusCode, 200);
  assert.equal(sc.body.calibration.graded, 1);
  assert.equal(sc.body.calibration.byMarket[0].market, 'moneyline');

  const scCsv = await invoke('/scorecard.csv', { ...authed, query: { league: 'nfl' } });
  assert.equal(scCsv.statusCode, 200);
  assert.equal(scCsv.headers['x-content-type-options'], 'nosniff');
  assert.match(scCsv.headers['content-disposition'], /sports-edge-scorecard\.csv/);
  assert.match(scCsv.body, /nfl,ensemble,UNPROVEN,false,1,1,0/);

  assert.equal((await invoke('/ledger', { ...authed, query: { market: 'invalid' } })).statusCode, 400);
  const led = await invoke('/ledger', { ...authed, query: { league: 'nfl', market: 'moneyline', status: 'settled' } });
  assert.equal(led.statusCode, 200);
  assert.equal(led.body.rows.length, 1);

  const ledCsv = await invoke('/ledger.csv', { ...authed, query: { league: 'nfl', status: 'settled' } });
  assert.equal(ledCsv.statusCode, 200);
  assert.equal(ledCsv.headers['x-content-type-options'], 'nosniff');
  assert.match(ledCsv.headers['content-disposition'], /sports-edge-ledger\.csv/);
  assert.match(ledCsv.body, /'=SEA ML/);
});
