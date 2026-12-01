/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Add behaviour tests for the feeds-messages tool and its compiled GET /api/feeds/messages route: caller-scoped message reads with limit clamping, disconnected response without leakage, 401 unauthenticated refusal, and 500 error handling.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

const PKG = path.join(__dirname, '..');
const ROUTE_FILE = path.join(PKG, 'routes', 'feeds-routes.js');

function loadMessagesHandler({ tokens = {}, rowsBySub = {}, settings = {}, throwOnQuery = null } = {}) {
  const calls = { queries: [], warm: [], index: [] };
  const handlers = {};
  const add = (method) => (route, ...fns) => { handlers[`${method} ${route}`] = fns[fns.length - 1]; };
  const stubs = {
    express: { Router: () => ({ get: add('GET'), post: add('POST'), put: add('PUT'), use() {} }) },
    '@/shared/logger': { createChildLogger: () => ({ info() {}, warn() {}, error() {}, debug() {} }) },
    '@/app/routes/connectors-routes': {
      getValidAccessToken: async (_pool, sub) => (Object.prototype.hasOwnProperty.call(tokens, sub) ? tokens[sub] : null),
    },
    '@/app/routes/feeds-indexing': {
      indexUserFeed: async (_ctx, sub) => { calls.index.push(sub); return 0; },
      getFeedSettings: async (_pool, sub) => settings[sub] || { lastSyncedAt: '2026-11-28T00:00:00Z', sentimentEnabled: false },
      updateFeedSettings: async () => ({}),
      maybeSyncOnView: (_ctx, sub) => { calls.warm.push(sub); },
    },
  };
  const pool = {
    query: async (_sql, params) => {
      calls.queries.push(params);
      if (throwOnQuery) throw throwOnQuery;
      const [sub, limit] = params;
      return { rows: (rowsBySub[sub] || []).slice(0, limit) };
    },
  };
  const original = Module._load;
  Module._load = function (request, ...rest) {
    return Object.prototype.hasOwnProperty.call(stubs, request) ? stubs[request] : original.call(this, request, ...rest);
  };
  try {
    delete require.cache[require.resolve(ROUTE_FILE)];
    require(ROUTE_FILE).createFeedsRoutes({ pool, appPackageDir: PKG });
  } finally {
    Module._load = original;
  }
  assert.ok(handlers['GET /messages'], 'compiled feeds router registers GET /messages');
  return { handler: handlers['GET /messages'], calls };
}

function invoke(handler, req) {
  return new Promise((resolve) => {
    const res = {
      statusCode: 200,
      status(code) { this.statusCode = code; return this; },
      json(body) { resolve({ status: this.statusCode, body }); return this; },
    };
    handler(req, res);
  });
}

test('manifest declares feeds-messages backed by GET /api/feeds/messages', () => {
  const manifest = fs.readFileSync(path.join(PKG, 'oshal-app.yaml'), 'utf8');
  assert.match(manifest, /name:\s*feeds-messages\b/);
  assert.match(manifest, /apiEndpoint:\s*["']?GET \/api\/feeds\/messages\b/);
});

test('GET /messages returns caller-scoped messages and clamps limit without leaking tokens', async () => {
  const secret = 'fixture-slack-token-secret';
  const row = {
    channel_id: 'C1', channel_name: 'general', channel_type: 'channel',
    author_id: 'U1', author_name: 'Alice', text: 'Ship ready', ts: '1700000000.000100',
    posted_at: '2026-11-28T05:00:00Z', sentiment: 0.5, sentiment_label: 'positive',
  };
  const { handler, calls } = loadMessagesHandler({
    tokens: { alice: secret },
    rowsBySub: { alice: [row], bob: [{ ...row, text: 'Bob private note' }] },
  });
  const res = await invoke(handler, {
    oidc: { isAuthenticated: () => true, user: { sub: 'alice' } },
    query: { limit: '9999', user_sub: 'bob' },
  });
  assert.equal(res.status, 200);
  assert.equal(res.body.count, 1);
  assert.equal(res.body.messages[0].text, 'Ship ready');
  assert.ok(!JSON.stringify(res.body).includes(secret));
  assert.deepEqual(calls.queries, [['alice', 500]]);
  assert.deepEqual(calls.warm, ['alice']);
});

test('GET /messages refuses unauthenticated callers with 401, reports disconnected cleanly, and returns 500 on query error', async () => {
  const unauth = loadMessagesHandler({ tokens: { alice: 'tok' } });
  const r401 = await invoke(unauth.handler, { query: {} });
  assert.equal(r401.status, 401);
  assert.deepEqual(unauth.calls.queries, []);

  const rDisc = await invoke(unauth.handler, { oidc: { isAuthenticated: () => true, user: { sub: 'bob' } }, query: {} });
  assert.equal(rDisc.status, 200);
  assert.equal(rDisc.body.connected, false);
  assert.deepEqual(rDisc.body.messages, []);

  const failing = loadMessagesHandler({ tokens: { alice: 'tok' }, throwOnQuery: new Error('db down') });
  const r500 = await invoke(failing.handler, { oidc: { isAuthenticated: () => true, user: { sub: 'alice' } }, query: {} });
  assert.equal(r500.status, 500);
});
