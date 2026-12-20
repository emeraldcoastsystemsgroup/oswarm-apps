'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

function loadFactory() {
  const orig = Module._load;
  Module._load = function stubExpress(request, parent, isMain) {
    if (request === 'express') {
      return {
        Router() {
          const stack = [];
          const add = (method) => (p, ...fns) => stack.push({ method, path: p, handler: fns[fns.length - 1] });
          return { stack, get: add('GET'), post: add('POST'), put: add('PUT'), delete: add('DELETE') };
        },
      };
    }
    return orig.apply(this, arguments);
  };
  try {
    delete require.cache[require.resolve('../routes/growth-routes')];
    return require('../routes/growth-routes').createLocalGrowthRoutes;
  } finally {
    Module._load = orig;
  }
}

async function invoke(router, method, routePath, { sub = 'owner-fictional-1', body = {}, params = {}, query = {} } = {}) {
  const entry = router.stack.find((r) => r.method === method && r.path === routePath);
  assert.ok(entry, `missing route ${method} ${routePath}`);
  const out = { statusCode: 200, body: null };
  const res = { status(c) { out.statusCode = c; return this; }, json(b) { out.body = b; return this; }, send(b) { out.body = b; return this; }, type() { return this; }, end() { return this; } };
  await entry.handler({ oidc: sub ? { user: { sub } } : null, body, params, query }, res);
  return out;
}

test('local-growth routes: 401 without session and 428 on writes without confirm:true', async () => {
  let queries = 0;
  const router = loadFactory()({ pool: { query: async () => { queries += 1; return { rows: [] }; } } });
  assert.equal((await invoke(router, 'GET', '/gbp', { sub: null })).statusCode, 401);
  for (const p of ['/seed-sample', '/gbp/:slug/status', '/phones/:slug/publish', '/campaigns/:id/metrics', '/approvals/:id/decide']) {
    assert.equal((await invoke(router, 'POST', p, { body: {} })).statusCode, 428, `POST ${p} must require confirm:true`);
  }
  assert.equal(queries, 0);
});
