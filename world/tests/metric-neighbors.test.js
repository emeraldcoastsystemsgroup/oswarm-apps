/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Add behaviour tests for the world-metric and world-neighbors tools and their compiled GET /api/world/metric and GET /api/world/neighbors routes: valid query defaults and overrides, 400 missing-parameter refusals, 503 disabled-service refusals, and 500 error masking without leaking raw errors.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

const PKG = path.join(__dirname, '..');
const ROUTE_PATH = path.join(PKG, 'routes', 'world-routes.js');

/** Load compiled World routes with an explicit WorldIntelligenceService double (or null when disabled). */
function loadWorldRoutes(service, logs = []) {
  const gets = {};
  const router = {
    get(route, ...handlers) { gets[route] = handlers[handlers.length - 1]; },
    post() {},
    patch() {},
    delete() {},
    use() {},
  };
  const original = Module._load;
  Module._load = function mockedLoad(request, parent, isMain) {
    if (request === 'express') return { Router: () => router };
    if (request === '@/shared/logger') return { createChildLogger: () => ({ info() {}, warn: (...a) => logs.push(['warn', ...a]), error: (...a) => logs.push(['error', ...a]), debug() {} }) };
    if (request === '@/features/world-data/world-intelligence-service') return { createWorldIntelligenceService: () => service };
    if (request === '@/features/world-data/world-types') return { WorldContributionSchema: { safeParse: () => ({ success: false }) } };
    if (request === '@/features/world-data/outlet-ratings') return { buildOutletSeedContribution: () => ({}) };
    if (request === '@/features/world-data/news-fetcher') return { ingestFeeds: async () => ({}), backtest: async () => ({}) };
    if (request === './world-app-html') return { WORLD_APP_HTML: '<html></html>' };
    return original.call(this, request, parent, isMain);
  };
  try {
    delete require.cache[require.resolve(ROUTE_PATH)];
    require(ROUTE_PATH).createWorldRoutes();
  } finally {
    Module._load = original;
  }
  assert.ok(gets['/metric'], 'compiled world routes register GET /metric');
  assert.ok(gets['/neighbors'], 'compiled world routes register GET /neighbors');
  return gets;
}

function invoke(handler, query = {}) {
  return new Promise((resolve) => {
    const res = {
      statusCode: 200,
      status(code) { this.statusCode = code; return this; },
      json(body) { resolve({ status: this.statusCode, body }); return this; },
    };
    handler({ query, headers: {}, header: () => undefined }, res);
  });
}

test('manifest declares world-metric and world-neighbors backed by GET /api/world/metric and /neighbors', () => {
  const manifest = fs.readFileSync(path.join(PKG, 'oshal-app.yaml'), 'utf8');
  assert.match(manifest, /name:\s*world-metric\b/);
  assert.match(manifest, /apiEndpoint:\s*["']?GET \/api\/world\/metric\?/);
  assert.match(manifest, /name:\s*world-neighbors\b/);
  assert.match(manifest, /apiEndpoint:\s*["']?GET \/api\/world\/neighbors\?/);
});

test('GET /metric returns metric average with defaults and explicit parameters', async () => {
  const calls = [];
  const gets = loadWorldRoutes({
    metricAvg: async (entity, metric, days) => {
      calls.push({ entity, metric, days });
      return { entity, metric, days, value: 0.42, points: 14 };
    },
    neighbors: async () => [],
  });
  const defRes = await invoke(gets['/metric'], { entity: 'world:ticker:nvda' });
  assert.equal(defRes.status, 200);
  assert.deepEqual(defRes.body, { entity: 'world:ticker:nvda', metric: 'sentiment', days: 90, value: 0.42, points: 14 });
  const customRes = await invoke(gets['/metric'], { entity: 'world:ticker:aapl', metric: 'volume', days: '30' });
  assert.equal(customRes.status, 200);
  assert.deepEqual(customRes.body, { entity: 'world:ticker:aapl', metric: 'volume', days: 30, value: 0.42, points: 14 });
  assert.deepEqual(calls, [
    { entity: 'world:ticker:nvda', metric: 'sentiment', days: 90 },
    { entity: 'world:ticker:aapl', metric: 'volume', days: 30 },
  ]);
});

test('GET /metric refuses missing entity with 400, disabled service with 503, and masks backend errors as 500', async () => {
  let called = 0;
  const active = loadWorldRoutes({
    metricAvg: async () => { called += 1; throw new Error('internal-pg-secret-dsn'); },
    neighbors: async () => [],
  });
  const missing = await invoke(active['/metric'], {});
  assert.equal(missing.status, 400);
  assert.deepEqual(missing.body, { error: 'entity required' });
  assert.equal(called, 0);

  const failed = await invoke(active['/metric'], { entity: 'world:ticker:nvda' });
  assert.equal(failed.status, 500);
  assert.deepEqual(failed.body, { error: 'read failed' });
  assert.ok(!JSON.stringify(failed.body).includes('internal-pg-secret-dsn'));

  const disabled = loadWorldRoutes(null);
  const offApi = await invoke(disabled['/metric'], { entity: 'world:ticker:nvda' });
  assert.equal(offApi.status, 503);
  assert.deepEqual(offApi.body, { error: 'world intelligence disabled' });
});

test('GET /neighbors returns graph neighbors with default and explicit depth', async () => {
  const calls = [];
  const gets = loadWorldRoutes({
    metricAvg: async () => ({}),
    neighbors: async (id, depth) => {
      calls.push({ id, depth });
      return [{ id: 'world:sector:semiconductors', edge: 'member_of' }];
    },
  });
  const defRes = await invoke(gets['/neighbors'], { id: 'world:ticker:nvda' });
  assert.equal(defRes.status, 200);
  assert.deepEqual(defRes.body, { neighbors: [{ id: 'world:sector:semiconductors', edge: 'member_of' }] });
  const deepRes = await invoke(gets['/neighbors'], { id: 'world:ticker:nvda', depth: '2' });
  assert.equal(deepRes.status, 200);
  assert.deepEqual(calls, [
    { id: 'world:ticker:nvda', depth: 1 },
    { id: 'world:ticker:nvda', depth: 2 },
  ]);
});

test('GET /neighbors refuses missing id with 400, disabled service with 503, and masks backend errors as 500', async () => {
  let called = 0;
  const active = loadWorldRoutes({
    metricAvg: async () => ({}),
    neighbors: async () => { called += 1; throw new Error('internal-arango-secret'); },
  });
  const missing = await invoke(active['/neighbors'], {});
  assert.equal(missing.status, 400);
  assert.deepEqual(missing.body, { error: 'id required' });
  assert.equal(called, 0);

  const failed = await invoke(active['/neighbors'], { id: 'world:ticker:nvda' });
  assert.equal(failed.status, 500);
  assert.deepEqual(failed.body, { error: 'read failed' });
  assert.ok(!JSON.stringify(failed.body).includes('internal-arango-secret'));

  const disabled = loadWorldRoutes(null);
  const offApi = await invoke(disabled['/neighbors'], { id: 'world:ticker:nvda' });
  assert.equal(offApi.status, 503);
  assert.deepEqual(offApi.body, { error: 'world intelligence disabled' });
});
