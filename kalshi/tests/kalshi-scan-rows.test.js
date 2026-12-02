/**
 * Guards for the rows a scan and a grading run read on the native kernel (1.10.6, production report 2026-12-02 row 5).
 *
 * On production kalshi_predictions held 14,273 rows. Each prediction INSERT read every stored row of its strategy for
 * the (strategy, ticker) key, each grading UPDATE outside a transaction loaded the whole ledger (two per forty
 * markets), and the scan read the GROUP BY scorecard twice. These guards fail if a strategy's new rows stop going in
 * one statement, if a run's grades stop being one transaction, if the scorecard is read twice, or if any of it changes
 * what is recorded, graded or gated. Real PostgreSQL with this package's migrations; a stand-in Kalshi over HTTP.
 *
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ                 | AUTHOR                                      | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Initial: one INSERT per strategy batch with a concurrent duplicate still skipped, one grading transaction with the same grades, one scorecard read and the kernel's stake rule.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const Module = require('node:module');
const { randomUUID } = require('node:crypto');
const { Pool, Client } = require('../../scripts/toolchain/node_modules/pg');
const grade = require('../routes/kalshi-grade.js');

const PKG = path.resolve(__dirname, '..');
const quiet = { debug() {}, info() {}, warn() {}, error() {} };

/** A disposable database carrying this package's own migrations. */
async function ledger(t) {
  const dsn = process.env.OSHAL_TEST_POSTGRES;
  assert.ok(dsn, 'OSHAL_TEST_POSTGRES is required: these guards run on a real PostgreSQL and are never skipped');
  const url = new URL(dsn);
  assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname) && ['35689', '32768'].includes(url.port), 'only a disposable local PostgreSQL is allowed');
  const admin = new Client({ connectionString: dsn });
  await admin.connect();
  const db = `kalshi_rows_${randomUUID().replaceAll('-', '')}`;
  await admin.query(`CREATE DATABASE ${db}`);
  url.pathname = `/${db}`;
  const pool = new Pool({ connectionString: url.toString(), max: 2 });
  for (const file of fs.readdirSync(path.join(PKG, 'migrations')).filter((name) => name.endsWith('.sql')).sort()) {
    await pool.query(fs.readFileSync(path.join(PKG, 'migrations', file), 'utf8'));
  }
  t.after(async () => { await pool.end(); await admin.query(`DROP DATABASE ${db}`); await admin.end(); });
  return pool;
}

/** The pool a run is given, logging every statement and whether it ran inside a client's transaction. */
function logged(pool, before) {
  const log = [];
  const run = async (via, query, sql, params) => { log.push({ via, sql }); if (before) await before(sql, params); return query(sql, params); };
  return {
    log,
    pool: {
      query: (sql, params) => run('autocommit', (s, p) => pool.query(s, p), sql, params),
      connect: async () => {
        const client = await pool.connect();
        return { query: (sql, params) => run('transaction', (s, p) => client.query(s, p), sql, params), release: () => client.release() };
      },
    },
  };
}

/** A stand-in Kalshi answering GET /markets?tickers= from `results` (ticker -> 'yes' | 'no'); others are not returned. */
async function kalshi(t, results) {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://stand-in');
    const tickers = (url.searchParams.get('tickers') || '').split(',').filter(Boolean);
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ cursor: '', markets: tickers.filter((k) => results[k]).map((ticker) => ({ ticker, status: 'finalized', result: results[ticker] })) }));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}/trade-api/v2`;
  return async (pathAndQuery) => (await fetch(`${base}${pathAndQuery}`)).json();
}

/** The scan engine with its platform imports stood in, as the schedule guard loads it. */
function engine(prediction = {}) {
  const original = Module._load;
  Module._load = function load(request, ...rest) {
    if (request === '@/features/prediction-markets') return { getScorecard: async () => [], mayStrategyStake: async () => ({ mayStake: false, reason: '' }), ...prediction };
    if (request.startsWith('@/')) return new Proxy({}, { get: (_t, key) => (key === 'createChildLogger' ? () => quiet : key === '__esModule' ? true : () => undefined) });
    return original.call(this, request, ...rest);
  };
  try {
    delete require.cache[require.resolve('../routes/kalshi-scan-engine.js')];
    return require('../routes/kalshi-scan-engine.js');
  } finally {
    Module._load = original;
  }
}

const prediction = (strategy, ticker) => [strategy, ticker, 'E-' + ticker, 'S', 0.6, 0.5, 0.05, 0, 'yes', '{}', new Date(Date.now() + 86400000).toISOString()];
const stored = async (pool) => (await pool.query('SELECT strategy, ticker FROM kalshi_predictions ORDER BY strategy, ticker')).rows.map((r) => `${r.strategy}:${r.ticker}`);

test('a strategy\'s new predictions go in one statement of up to fifty rows; recorded hands keep their first row', async (t) => {
  const pool = await ledger(t), scan = engine();
  for (let i = 0; i < 10; i++) await pool.query('INSERT INTO kalshi_predictions (strategy, ticker, predicted_prob, market_prob, edge_net, stake_fraction, side) VALUES ($1,$2,0.6,0.5,0.05,0,$3)', ['calibration', 'T' + String(i).padStart(3, '0'), 'no']);
  const rows = [...Array.from({ length: 100 }, (_, i) => prediction('calibration', 'T' + String(i).padStart(3, '0'))),
    ...Array.from({ length: 20 }, (_, i) => prediction('contrarian-extreme', 'T' + String(i).padStart(3, '0'))), prediction('calibration', 'T050')];
  const l = logged(pool);
  const written = await scan.recordPredictions(l.pool, rows);
  assert.equal(written, 110);
  const inserts = l.log.filter((s) => /^INSERT INTO kalshi_predictions/.test(s.sql));
  assert.equal(inserts.length, 3, 'calibration 90 new rows in two statements, contrarian-extreme 20 in one');
  const expected = [...Array.from({ length: 100 }, (_, i) => 'calibration:T' + String(i).padStart(3, '0')), ...Array.from({ length: 20 }, (_, i) => 'contrarian-extreme:T' + String(i).padStart(3, '0'))].sort();
  assert.deepEqual(await stored(pool), expected);
  assert.equal((await pool.query("SELECT side FROM kalshi_predictions WHERE strategy='calibration' AND ticker='T003'")).rows[0].side, 'no', 'a recorded hand keeps its first-seen row');
});

test('a row a concurrent scan stored refuses the batch, and each row is then written alone: the duplicate skipped, the rest recorded', async (t) => {
  const pool = await ledger(t), scan = engine();
  let raced = false;
  const l = logged(pool, async (sql) => {
    if (!raced && /^INSERT INTO kalshi_predictions/.test(sql)) { raced = true; await pool.query("INSERT INTO kalshi_predictions (strategy, ticker, predicted_prob, market_prob, edge_net, stake_fraction, side) VALUES ('calibration','T007',0.6,0.5,0.05,0,'no')"); }
  });
  const written = await scan.recordPredictions(l.pool, Array.from({ length: 30 }, (_, i) => prediction('calibration', 'T' + String(i).padStart(3, '0'))));
  assert.equal(written, 29, 'the duplicate is not counted');
  assert.equal((await stored(pool)).length, 30);
  assert.equal((await pool.query("SELECT side FROM kalshi_predictions WHERE ticker='T007'")).rows[0].side, 'no', 'the concurrent row stays');
});

test('a grading run writes its grades in one transaction, every result once, with the same grades', async (t) => {
  const pool = await ledger(t), results = {};
  for (let i = 0; i < 130; i++) {
    const ticker = 'G' + String(i).padStart(3, '0');
    if (i < 65) results[ticker] = 'yes'; else if (i < 115) results[ticker] = 'no';
    await pool.query(`INSERT INTO kalshi_predictions (strategy, ticker, predicted_prob, market_prob, edge_net, stake_fraction, side, close_time) VALUES ('calibration',$1,$2,$3,0.05,0,$4, now() - interval '2 hours')`,
      [ticker, 0.5 + (i % 40) / 100, 0.3 + (i % 50) / 100, i % 3 ? 'yes' : 'no']);
  }
  const before = (await pool.query("SELECT ticker, side, predicted_prob::float AS p, market_prob::float AS m FROM kalshi_predictions")).rows;
  const l = logged(pool);
  const run = await grade.gradeDue(l.pool, await kalshi(t, results), { budgetMs: 60000 });
  assert.equal(run.graded, 115);assert.equal(run.waiting, 15);assert.equal(run.checked, 130);assert.equal(run.done, true);
  const writes = l.log.filter((s) => /^UPDATE/.test(s.sql));
  assert.deepEqual(writes.map((s) => s.via), ['transaction', 'transaction'], 'one statement for the YES markets and one for the NO markets, inside one transaction');
  assert.deepEqual(l.log.filter((s) => s.via === 'transaction').map((s) => s.sql.split('\n')[0]), ['BEGIN', 'UPDATE kalshi_predictions', 'UPDATE kalshi_predictions', 'COMMIT']);
  const after = new Map((await pool.query('SELECT ticker, settled, settled_yes, brier::float AS brier, market_brier::float AS mb, pnl_per_contract::float AS pnl FROM kalshi_predictions')).rows.map((r) => [r.ticker, r]));
  for (const r of before) {
    const got = after.get(r.ticker);
    if (!results[r.ticker]) { assert.equal(got.settled, false, r.ticker); continue; }
    const want = grade.gradeOf({ side: r.side, predictedProb: r.p, marketProb: r.m }, results[r.ticker] === 'yes');
    assert.equal(got.settled_yes, want.settledYes, r.ticker);
    for (const [k, w] of [['brier', want.brier], ['mb', want.marketBrier], ['pnl', want.pnlPerContract]]) assert.ok(Math.abs(got[k] - w) < 1e-9, `${r.ticker} ${k}`);
  }
});

test('the scan reads the scorecard once and gates the stake with the kernel\'s rule', () => {
  const scan = engine();
  assert.deepEqual(scan.stakeGate([], 'calibration'), { mayStake: false, reason: 'UNPROVEN — "calibration" has no graded predictions yet. Stakes are zero until it earns them.' });
  assert.deepEqual(scan.stakeGate([{ strategy: 'calibration', mayStake: true, reason: 'PROVEN' }, { strategy: 'x', mayStake: false, reason: 'no' }], 'calibration'), { mayStake: true, reason: 'PROVEN' });
  const compiled = fs.readFileSync(path.join(PKG, 'routes', 'kalshi-scan-engine.js'), 'utf8');
  const runScan = compiled.slice(compiled.indexOf('async function runScan('), compiled.indexOf('/* ── alert ledger'));
  assert.equal((runScan.match(/getScorecard\)\(pool\)/g) || []).length, 1, 'one scorecard read a scan');
  assert.doesNotMatch(runScan, /mayStrategyStake\)\(pool/, 'the gate does not read the scorecard again');
});
