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
    delete require.cache[require.resolve('../routes/advocate-routes')];
    return require('../routes/advocate-routes').createAdvocateRoutes;
  } finally {
    Module._load = orig;
  }
}

async function invoke(router, method, routePath, { user = { sub: 'owner-fictional-1' }, body = {}, params = {} } = {}) {
  const entry = router.stack.find((r) => r.method === method && r.path === routePath);
  assert.ok(entry, `missing route ${method} ${routePath}`);
  const out = { statusCode: 200, headers: {}, body: null };
  const res = {
    setHeader(k, v) { out.headers[k.toLowerCase()] = v; },
    status(c) { out.statusCode = c; return this; },
    json(b) { out.body = b; return this; },
    send(b) { out.body = b; return this; },
    type() { return this; },
    end() { return this; },
  };
  await entry.handler({ oidc: user ? { user } : null, body, params }, res);
  return out;
}

test('advocate routes: unauthenticated caller gets 401', async () => {
  const router = loadFactory()({ pool: { query: async () => ({ rows: [] }) } });
  assert.equal((await invoke(router, 'GET', '/charters', { user: null })).statusCode, 401);
});

test('advocate routes: writes without confirm:true return 428 and touch no SQL', async () => {
  let queries = 0;
  const router = loadFactory()({ pool: { query: async () => { queries += 1; return { rows: [] }; } } });
  for (const p of ['/charters', '/charters/seed-sample', '/charters/:id/workspace', '/charters/:id/workspace/:itemId/status', '/charters/:id/briefs', '/charters/:id/requests', '/approvals/:id/decide', '/gates/:gateId/decide', '/charters/:id/cycle', '/charters/:id/reports']) {
    assert.equal((await invoke(router, 'POST', p, { body: {} })).statusCode, 428, `POST ${p} must require confirm:true`);
  }
  assert.equal(queries, 0);
});

test('advocate routes: bot principal is refused 403 when trying to approve a spend brief or gate', async () => {
  const router = loadFactory()({ pool: { query: async () => ({ rows: [{ id: 'b-1' }] }) } });
  const r = await invoke(router, 'POST', '/approvals/:id/decide', {
    user: { sub: 'bot-1', principal_kind: 'bot' },
    params: { id: 'b-1' },
    body: { confirm: true, decision: 'approve' },
  });
  assert.equal(r.statusCode, 403);
  const g = await invoke(router, 'POST', '/gates/:gateId/decide', {
    user: { sub: 'bot-1', principal_kind: 'bot' },
    params: { gateId: 'g-1' },
    body: { confirm: true, decision: 'approve' },
  });
  assert.equal(g.statusCode, 403);
});

test('advocate routes: custom charter enforces hard $0 autonomous spend cap, validates inputs, and refuses duplicate slug', async () => {
  const inserted = [];
  const pool = {
    async query(sql, p = []) {
      const s = String(sql).replace(/\s+/g, ' ').trim();
      if (s.startsWith('SELECT id FROM advocate_charters WHERE owner_sub = $1 AND slug = $2')) {
        return { rows: inserted.filter((c) => c.owner_sub === p[0] && c.slug === p[1]) };
      }
      if (s.startsWith('INSERT INTO advocate_charters')) {
        assert.match(s, /autonomous_spend_cap_cents[\s\S]*VALUES \([^)]*,\s*0,/);
        inserted.push({ id: p[0], owner_sub: p[1], slug: p[2], title: p[3], goal_statement: p[4] });
        return { rows: [] };
      }
      if (s.startsWith('INSERT INTO advocate_gates')) return { rows: [] };
      return { rows: [] };
    },
  };
  const router = loadFactory()({ pool });
  const bad = await invoke(router, 'POST', '/charters', { body: { confirm: true, title: '', goal_statement: '' } });
  assert.equal(bad.statusCode, 422);
  const ok = await invoke(router, 'POST', '/charters', {
    body: { confirm: true, title: 'Regional Ops', goal_statement: 'Launch cleanly.', autonomous_spend_cap_cents: 999999 },
  });
  assert.equal(ok.statusCode, 200);
  assert.equal(ok.body.slug, 'regional-ops');
  assert.equal(ok.body.gates_created, 3);
  const dup = await invoke(router, 'POST', '/charters', {
    body: { confirm: true, title: 'Regional Ops', goal_statement: 'Duplicate.' },
  });
  assert.equal(dup.statusCode, 409);
});

test('advocate routes: workspace status, brief creation, formula-safe CSV export, and authorization.yaml bindings', async () => {
  const db = {
    charters: [{ id: 'c-1', owner_sub: 'owner-fictional-1', slug: 'ops-launch', title: 'Ops Launch', goal_statement: 'Ship' }],
    items: [{ id: 'i-1', owner_sub: 'owner-fictional-1', charter_id: 'c-1', status: 'open' }],
    briefs: [{ id: 'b-1', owner_sub: 'owner-fictional-1', charter_id: 'c-1', kind: 'spend', status: 'pending', title: '=HYPERLINK("bad")', recommendation: '+cmd', one_time_cents: 2100, monthly_cents: 1200, options_json: '[]', pros_cons_json: '{}', decision_note: '@note', decided_at: null }],
  };
  const pool = {
    async query(sql, p = []) {
      const s = String(sql).replace(/\s+/g, ' ').trim();
      if (s.includes('FROM advocate_charters')) return { rows: db.charters.filter((c) => c.owner_sub === p[0] && (c.id === p[1] || c.slug === p[1])) };
      if (s.includes('FROM advocate_gates')) return { rows: [] };
      if (s.startsWith('SELECT id FROM advocate_workspace_items')) return { rows: db.items.filter((i) => i.owner_sub === p[0] && i.charter_id === p[1] && i.id === p[2]) };
      if (s.startsWith('UPDATE advocate_workspace_items SET status')) { const row = db.items.find((i) => i.id === p[3]); if (row) row.status = p[0]; return { rows: [] }; }
      if (s.startsWith('INSERT INTO advocate_briefs')) { db.briefs.push({ id: p[0], owner_sub: p[1], charter_id: p[2], kind: p[4], title: p[5], recommendation: p[6], one_time_cents: p[9], monthly_cents: p[10], status: 'pending', options_json: '[]', pros_cons_json: '{}' }); return { rows: [] }; }
      if (s.includes('FROM advocate_workspace_items')) return { rows: db.items };
      if (s.includes('FROM advocate_cycles')) return { rows: [] };
      if (s.includes('FROM advocate_briefs')) return { rows: db.briefs };
      if (s.includes('FROM advocate_swarm_requests')) return { rows: [] };
      return { rows: [] };
    },
  };
  const router = loadFactory()({ pool });
  const badStatus = await invoke(router, 'POST', '/charters/:id/workspace/:itemId/status', { params: { id: 'c-1', itemId: 'i-1' }, body: { confirm: true, status: 'bogus' } });
  assert.equal(badStatus.statusCode, 422);
  const done = await invoke(router, 'POST', '/charters/:id/workspace/:itemId/status', { params: { id: 'c-1', itemId: 'i-1' }, body: { confirm: true, status: 'done' } });
  assert.equal(done.statusCode, 200);
  assert.equal(done.body.status, 'done');

  const negBrief = await invoke(router, 'POST', '/charters/:id/briefs', { params: { id: 'c-1' }, body: { confirm: true, kind: 'spend', title: 'X', recommendation: 'Y', one_time_cents: -5 } });
  assert.equal(negBrief.statusCode, 422);
  const okBrief = await invoke(router, 'POST', '/charters/:id/briefs', { params: { id: 'c-1' }, body: { confirm: true, kind: 'spend', title: 'Domain', recommendation: 'Register', one_time_cents: 1200, monthly_cents: 0 } });
  assert.equal(okBrief.statusCode, 200);
  assert.equal(okBrief.body.status, 'pending');

  const csv = await invoke(router, 'GET', '/charters/:id/export.csv', { params: { id: 'c-1' } });
  assert.equal(csv.statusCode, 200);
  assert.equal(csv.headers['x-content-type-options'], 'nosniff');
  assert.match(csv.headers['content-disposition'], /ops-launch-briefs\.csv/);
  assert.match(csv.body, /"'=HYPERLINK\(""bad""\)"/);
  assert.match(csv.body, /'\+cmd/);
  assert.match(csv.body, /'@note/);
  assert.match(csv.body, /,21\.00,12\.00,/);

  const foreign = await invoke(router, 'GET', '/charters/:id/export.csv', { user: { sub: 'other-user' }, params: { id: 'c-1' } });
  assert.equal(foreign.statusCode, 404);

  const authz = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'authorization.yaml'), 'utf8');
  for (const needle of ['charters-create', 'workspace-status', 'briefs-create', 'briefs-export']) {
    assert.ok(authz.includes(needle), `authorization.yaml must bind ${needle}`);
  }
});
