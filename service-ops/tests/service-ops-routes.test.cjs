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
    delete require.cache[require.resolve('../routes/service-ops-routes')];
    return require('../routes/service-ops-routes').createServiceOpsRoutes;
  } finally {
    Module._load = orig;
  }
}

async function invoke(router, method, routePath, { sub = 'owner-fictional-1', body = {}, params = {}, query = {} } = {}) {
  const entry = router.stack.find((r) => r.method === method && r.path === routePath);
  assert.ok(entry, `missing route ${method} ${routePath}`);
  const out = { statusCode: 200, body: null, contentType: null };
  const res = {
    status(c) { out.statusCode = c; return this; },
    type(t) { out.contentType = t; return this; },
    json(b) { out.body = b; return this; },
    send(b) { out.body = b; return this; },
    end() { return this; },
  };
  await entry.handler({ oidc: sub ? { user: { sub } } : null, body, params, query }, res);
  return out;
}

test('service-ops routes: unauthenticated caller gets 401', async () => {
  const create = loadFactory();
  const router = create({ pool: { query: async () => ({ rows: [] }) } });
  const r = await invoke(router, 'GET', '/today', { sub: null });
  assert.equal(r.statusCode, 401);
});

test('service-ops routes: writes without confirm:true return 428 and never hit SQL', async () => {
  const create = loadFactory();
  let queries = 0;
  const router = create({ pool: { query: async () => { queries += 1; return { rows: [] }; } } });
  for (const [m, p] of [['POST', '/businesses/seed'], ['POST', '/leads'], ['POST', '/voicemails/ingest'], ['POST', '/quotes'], ['POST', '/invoices'], ['POST', '/payments']]) {
    const r = await invoke(router, m, p, { body: {} });
    assert.equal(r.statusCode, 428, `${m} ${p} must require confirm:true`);
  }
  assert.equal(queries, 0);
});

test('service-ops routes: TwiML route returns valid XML scoped to caller sub', async () => {
  const create = loadFactory();
  let seenSub = null;
  const pool = {
    query: async (_sql, params) => {
      seenSub = params[0];
      return { rows: [{ id: 'b1', slug: 'sample-handyman', display_name: 'Harborview Handyman', trade_pack: 'handyman', owner_forward_phone: '+15550100100' }] };
    },
  };
  const router = create({ pool });
  const r = await invoke(router, 'GET', '/businesses/:id/twiml', { sub: 'sub-check-99', params: { id: 'sample-handyman' } });
  assert.equal(r.statusCode, 200);
  assert.equal(r.contentType, 'application/xml');
  assert.match(String(r.body), /<Response>/);
  assert.equal(seenSub, 'sub-check-99');
});
