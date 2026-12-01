/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Add behaviour tests for the suggest-from-history tool and its compiled GET /api/purchasing/suggestions route: owner-scoped ordering and cap under read-only admission, cross-shopper isolation, empty history handling, and 401 refusal before any SQL query.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { fakePool, admittedPool, callAdmitted, loadRoutes, authed } = require('./shopping-routes-harness');

const PKG = path.join(__dirname, '..');

function pref(userSub, key, buyCount, updatedAt) {
  return {
    user_sub: userSub,
    item_key: key,
    title: `Title ${key}`,
    brand: 'Store',
    retailer: 'walmart',
    product_id: `prod-${key}`,
    last_unit_price: '3.50',
    buy_count: buyCount,
    updated_at: updatedAt,
  };
}

test('manifest declares suggest-from-history backed by GET /api/purchasing/suggestions', () => {
  const manifest = fs.readFileSync(path.join(PKG, 'oshal-app.yaml'), 'utf8');
  assert.match(manifest, /name:\s*suggest-from-history\b/);
  assert.match(manifest, /apiEndpoint:\s*["']?GET \/api\/purchasing\/suggestions\b/);
});

test('GET /suggestions returns only the signed-in shopper history ordered by buy_count DESC, updated_at ASC (max 8) with zero writes', async () => {
  const prefs = [
    pref('shopper-a', 'never-bought', 0, '2026-10-01T00:00:00Z'),
    pref('shopper-a', 'milk', 5, '2026-10-02T00:00:00Z'),
    pref('shopper-a', 'coffee', 5, '2026-10-01T00:00:00Z'),
    pref('shopper-a', 'eggs', 3, '2026-10-03T00:00:00Z'),
    pref('shopper-b', 'bob-only-steak', 99, '2026-10-01T00:00:00Z'),
  ];
  for (let i = 1; i <= 7; i += 1) {
    prefs.push(pref('shopper-a', `item-${i}`, 1, `2026-10-1${i}T00:00:00Z`));
  }
  const pool = admittedPool(fakePool({ prefs }));
  const { handlers } = loadRoutes({ pool });
  const res = await callAdmitted(handlers, pool, 'get', '/suggestions', authed('shopper-a', { query: { user_sub: 'shopper-b' } }));
  assert.equal(res.statusCode, 200);
  assert.deepEqual(pool.refused, [], 'read admission blocks zero writes');
  const keys = res.body.suggestions.map((row) => row.item_key);
  assert.equal(keys.length, 8);
  assert.deepEqual(keys.slice(0, 3), ['coffee', 'milk', 'eggs']);
  assert.ok(!keys.includes('never-bought'), 'buy_count < 1 excluded');
  assert.ok(!keys.includes('bob-only-steak'), 'other shopper history never leaks');
});

test('GET /suggestions isolates shoppers and returns empty list for a new shopper', async () => {
  const pool = admittedPool(fakePool({ prefs: [pref('shopper-a', 'milk', 4, '2026-10-01T00:00:00Z')] }));
  const { handlers } = loadRoutes({ pool });
  const res = await callAdmitted(handlers, pool, 'get', '/suggestions', authed('shopper-new'));
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, { suggestions: [] });
  assert.deepEqual(pool.refused, []);
});

test('GET /suggestions refuses unauthenticated callers with 401 before touching SQL', async () => {
  const pool = admittedPool(fakePool({ prefs: [pref('shopper-a', 'milk', 4, '2026-10-01T00:00:00Z')] }));
  const { handlers } = loadRoutes({ pool });
  const res = await callAdmitted(handlers, pool, 'get', '/suggestions', { oidc: { isAuthenticated: () => false, user: { sub: 'shopper-a' } } });
  assert.equal(res.statusCode, 401);
  assert.equal(pool.sql.length, 0);
});
