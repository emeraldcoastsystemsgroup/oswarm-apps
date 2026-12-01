/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Add behaviour tests for the feeds-status tool and its compiled GET /api/feeds/status route: authenticated connected and disconnected responses scoped strictly to caller sub without leaking tokens, 401 refusal for unauthenticated callers before any lookup, and 500 failure handling.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

const PKG = path.join(__dirname, '..');
const ROUTE_FILE = path.join(PKG, 'routes', 'feeds-routes.js');

/** Load compiled feeds routes with explicit connector-token and settings boundaries. */
function loadStatusHandler({ tokens = {}, settings = {}, throwOnSettings = null } = {}) {
  const calls = { token: [], settings: [] };
  const handlers = {};
  const add = (method) => (route, ...fns) => { handlers[`${method} ${route}`] = fns[fns.length - 1]; };
  const stubs = {
    express: { Router: () => ({ get: add('GET'), post: add('POST'), put: add('PUT'), use() {} }) },
    '@/shared/logger': { createChildLogger: () => ({ info() {}, warn() {}, error() {}, debug() {} }) },
    '@/app/routes/connectors-routes': {
      getValidAccessToken: async (_pool, sub, provider) => {
        calls.token.push({ sub, provider });
        return Object.prototype.hasOwnProperty.call(tokens, sub) ? tokens[sub] : null;
      },
    },
    '@/app/routes/feeds-indexing': {
      indexUserFeed: async () => { throw new Error('status read must not trigger indexing'); },
      getFeedSettings: async (_pool, sub) => {
        calls.settings.push({ sub });
        if (throwOnSettings) throw throwOnSettings;
        return settings[sub] || { syncEnabled: false, channels: [] };
      },
      updateFeedSettings: async () => ({}),
      maybeSyncOnView() {},
    },
  };
  const original = Module._load;
  Module._load = function (request, ...rest) {
    return Object.prototype.hasOwnProperty.call(stubs, request) ? stubs[request] : original.call(this, request, ...rest);
  };
  try {
    delete require.cache[require.resolve(ROUTE_FILE)];
    require(ROUTE_FILE).createFeedsRoutes({ pool: {}, appPackageDir: PKG });
  } finally {
    Module._load = original;
  }
  assert.ok(handlers['GET /status'], 'compiled feeds router registers GET /status');
  return { handler: handlers['GET /status'], calls };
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

test('manifest declares feeds-status backed by GET /api/feeds/status', () => {
  const manifest = fs.readFileSync(path.join(PKG, 'oshal-app.yaml'), 'utf8');
  assert.match(manifest, /name:\s*feeds-status\b/);
  assert.match(manifest, /apiEndpoint:\s*["']?GET \/api\/feeds\/status\b/);
});

test('GET /status returns caller-scoped connection state and settings without leaking tokens', async () => {
  const secret = 'fixture-slack-bearer-value';
  const { handler, calls } = loadStatusHandler({
    tokens: { alice: secret },
    settings: {
      alice: { syncEnabled: true, channels: ['C-ALICE'] },
      bob: { syncEnabled: false, channels: ['C-BOB'] },
    },
  });
  const aliceRes = await invoke(handler, {
    oidc: { isAuthenticated: () => true, user: { sub: 'alice' } },
    query: { user_sub: 'bob' },
    body: { user_sub: 'bob' },
  });
  assert.equal(aliceRes.status, 200);
  assert.deepEqual(aliceRes.body, {
    connected: true,
    settings: { syncEnabled: true, channels: ['C-ALICE'] },
    connectUrl: '/api/connect/slack/start',
  });
  assert.ok(!JSON.stringify(aliceRes.body).includes(secret), 'response never echoes raw access token');
  const bobRes = await invoke(handler, {
    oidc: { isAuthenticated: () => true, user: { sub: 'bob' } },
    query: { user_sub: 'alice' },
  });
  assert.equal(bobRes.status, 200);
  assert.deepEqual(bobRes.body, {
    connected: false,
    settings: { syncEnabled: false, channels: ['C-BOB'] },
    connectUrl: '/api/connect/slack/start',
  });
  assert.deepEqual(calls.token, [{ sub: 'alice', provider: 'slack' }, { sub: 'bob', provider: 'slack' }]);
  assert.deepEqual(calls.settings, [{ sub: 'alice' }, { sub: 'bob' }]);
});

test('GET /status refuses unauthenticated callers with 401 before any token or settings lookup', async () => {
  const { handler, calls } = loadStatusHandler({ tokens: { alice: 'fixture-bearer-unused' } });
  const badCallers = [
    {},
    { oidc: null },
    { oidc: { isAuthenticated: () => false, user: { sub: 'alice' } } },
    { oidc: { isAuthenticated: () => true, user: {} } },
  ];
  for (const req of badCallers) {
    const res = await invoke(handler, req);
    assert.equal(res.status, 401);
    assert.deepEqual(res.body, { error: 'not authenticated' });
  }
  assert.deepEqual(calls.token, []);
  assert.deepEqual(calls.settings, []);
});

test('GET /status answers 500 when settings lookup fails', async () => {
  const { handler } = loadStatusHandler({
    tokens: { alice: 'fixture-bearer-unused' },
    throwOnSettings: new Error('feed settings unavailable'),
  });
  const res = await invoke(handler, { oidc: { isAuthenticated: () => true, user: { sub: 'alice' } } });
  assert.equal(res.status, 500);
  assert.deepEqual(res.body, { error: 'feed settings unavailable' });
});
