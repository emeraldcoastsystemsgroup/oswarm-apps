'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const { randomUUID } = require('node:crypto');
const { PKG, testPriceSource, loadCompiled } = require('./price-watch-test-source');

const store = path.resolve(PKG, '..');
const modules = process.env.STORE_CI_TOOLCHAIN ? path.join(process.env.STORE_CI_TOOLCHAIN, 'node_modules') : path.join(store, 'scripts/toolchain/node_modules');
const dependency = Module.createRequire(path.join(modules, 'fixture.cjs'));
const express = dependency('express');
const { Client, Pool } = dependency('pg');

/** Database ports of running installations on the operator's machines: never a test's. */
const LIVE_PORTS = new Set(['5432', '55432', '55433', '55434', '55436', '55437', '55438', '55469']);

/**
 * @description The disposable server named by OSHAL_TEST_POSTGRES, refused unless it is on loopback and not a live port.
 * @returns {URL} Its administrative URL.
 */
function disposableServer() {
  const raw = process.env.OSHAL_TEST_POSTGRES;
  if (!raw) throw new Error('OSHAL_TEST_POSTGRES is required: a disposable PostgreSQL 16 on 127.0.0.1.');
  const url = new URL(raw);
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || url.hostname !== '127.0.0.1' || LIVE_PORTS.has(url.port || '5432')) {
    throw new Error('Only a disposable PostgreSQL on 127.0.0.1, never a live database port, is allowed.');
  }
  return url;
}

/**
 * @description Start the routes over loopback on real Express, every statement under the runtime role and caller.
 * @param {Function} scoped - Runs one statement as a caller.
 * @returns {Promise<{ server: object, call: Function }>} The server and an HTTP caller.
 */
async function serve(scoped) {
  const source = testPriceSource({ '10450115': { title: 'Great Value 2% Reduced Fat Milk, 1 Gallon', amountCents: 278, availability: 'in_stock', seller: 'Walmart.com', url: 'https://www.walmart.com/ip/10450115' } });
  const { createPriceWatchRoutes } = loadCompiled('price-watches', { express });
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const who = /(?:^|;\s*)person=(alice|bob)/.exec(req.headers.cookie || '')?.[1];
    req.oidc = { user: { sub: who }, isAuthenticated: () => !!who };
    req.ctx = { pool: { query: (q, v) => scoped(who || '', q, v) }, priceSource: source };
    next();
  });
  app.use('/api/purchasing/price-watches', (req, res, next) => createPriceWatchRoutes(req.ctx)(req, res, next));
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/purchasing/price-watches`;
  async function call(person, method, route, body) {
    const r = await fetch(base + route, { method, headers: { Cookie: `person=${person}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json().catch(() => ({})) };
  }
  return { server, call };
}

/** Build the database, role, migration and routes; answer the callers and the cleanup, cleaning up after a failed start too. */
async function fixture() {
  const url = disposableServer();
  const id = randomUUID().replaceAll('-', '');
  const db = `price_watch_${id}`, role = `price_watch_${id}`;
  const admin = new Client({ connectionString: url.href, connectionTimeoutMillis: 10000 });
  await admin.connect();
  let pool, served;
  // Wait for the pool's backends to leave before dropping: a forced drop terminates a backend that is still closing,
  // and its client then fails the test with "terminating connection due to administrator command".
  async function close() {
    if (served) await new Promise((resolve) => served.server.close(resolve));
    if (pool) await pool.end();
    const deadline = Date.now() + 10000;
    while ((await admin.query('SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = $1', [db])).rows[0].n) {
      if (Date.now() >= deadline) throw new Error('The price watch fixture database connections did not close.');
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    await admin.query(`DROP DATABASE IF EXISTS ${db}`);
    await admin.query(`DROP ROLE IF EXISTS ${role}`);
    await admin.end();
  }
  async function scoped(sub, text, values) {
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      await c.query(`SET LOCAL ROLE ${role}`);
      await c.query("SELECT set_config('oshal.current_sub', $1, true), set_config('oshal.is_operator', 'false', true)", [sub]);
      const out = await c.query(text, values);
      await c.query('COMMIT');
      return out;
    } catch (err) { await c.query('ROLLBACK'); throw err; } finally { c.release(); }
  }
  try {
    await admin.query(`CREATE ROLE ${role} NOLOGIN NOSUPERUSER NOBYPASSRLS`);
    await admin.query(`CREATE DATABASE ${db}`);
    const dbUrl = new URL(url.href); dbUrl.pathname = `/${db}`;
    pool = new Pool({ connectionString: dbUrl.href, max: 4, connectionTimeoutMillis: 10000 });
    await pool.query(`GRANT USAGE, CREATE ON SCHEMA public TO ${role}`);
    const migration = fs.readFileSync(path.join(PKG, 'migrations', '039-purchasing-price-watches.sql'), 'utf8');
    await pool.query(`BEGIN; SET LOCAL ROLE ${role}; ${migration}; COMMIT;`);
    served = await serve(scoped);
  } catch (err) { await close(); throw err; }
  return { call: served.call, scoped, pool, role, close };
}

const MILK = { productId: '10450115', variant: '1 Gallon', title: 'Great Value 2% Reduced Fat Milk, 1 Gallon', targetPrice: 3 };

test('the watch table keeps row security enabled and forced with one owner policy, owned by the runtime role', async () => {
  const f = await fixture();
  try {
    const { rows } = await f.pool.query(`SELECT c.relrowsecurity, c.relforcerowsecurity, pg_get_userbyid(c.relowner) AS owner,
      (SELECT count(*)::int FROM pg_policy p WHERE p.polrelid = c.oid) AS policies FROM pg_class c WHERE c.relname = 'shop_price_watches'`);
    assert.deepEqual(rows[0], { relrowsecurity: true, relforcerowsecurity: true, owner: f.role, policies: 1 });
  } finally { await f.close(); }
});

test("another person's watch is invisible, unstoppable and unreported, and a stopped watch leaves the next check", async () => {
  const f = await fixture();
  try {
    const kept = await f.call('alice', 'POST', '/', MILK);
    assert.deepEqual([kept.status, kept.body.created, kept.body.watch.lastVerified.amountCents], [200, true, 278]);
    const again = await f.call('alice', 'POST', '/', MILK);
    assert.deepEqual([again.body.created, again.body.watch.watchId], [false, kept.body.watch.watchId]);
    const watchId = kept.body.watch.watchId;
    assert.deepEqual((await f.call('bob', 'GET', '/')).body.watches, []);
    assert.equal((await f.call('bob', 'POST', `/${watchId}/stop`)).status, 404);
    assert.deepEqual((await f.call('bob', 'POST', '/check')).body, { checked: 0, report: [] });
    assert.equal((await f.scoped('bob', 'SELECT * FROM shop_price_watches')).rowCount, 0);
    assert.equal((await f.scoped('bob', "UPDATE shop_price_watches SET status = 'stopped' WHERE watch_id = $1", [watchId])).rowCount, 0);
    assert.equal((await f.scoped('bob', 'DELETE FROM shop_price_watches WHERE watch_id = $1', [watchId])).rowCount, 0);
    await assert.rejects(f.scoped('bob', "INSERT INTO shop_price_watches (user_sub, product_id, title) VALUES ('alice', 'x1', 'planted')"), (err) => err.code === '42501');
    const report = (await f.call('alice', 'POST', '/check')).body.report;
    assert.deepEqual(report.map((r) => [r.watchId, r.status, r.amountCents, r.availability, r.seller, r.url, r.atOrBelowTarget]),
      [[watchId, 'current', 278, 'in_stock', 'Walmart.com', 'https://www.walmart.com/ip/10450115', true]]);
    const stopped = await f.call('alice', 'POST', `/${watchId}/stop`);
    assert.deepEqual([stopped.status, stopped.body.watch.status], [200, 'stopped']);
    assert.deepEqual((await f.call('alice', 'POST', '/check')).body, { checked: 0, report: [] });
    const stored = (await f.scoped('alice', 'SELECT status, stopped_at FROM shop_price_watches')).rows;
    assert.deepEqual([stored.length, stored[0].status, stored[0].stopped_at.toISOString()], [1, 'stopped', stopped.body.watch.stoppedAt]);
  } finally { await f.close(); }
});
