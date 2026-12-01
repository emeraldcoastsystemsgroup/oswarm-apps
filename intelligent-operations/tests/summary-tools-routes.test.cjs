/* CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                   | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1   | maintainer@emeraldcoastsystemsgroup.com  | Exercise GET /api/intelligent-operations/summary/responses (ops-response-plans) and GET /api/intelligent-operations/summary/anomalies (ops-anomalies) over the mounted Express router and disposable forced-RLS PostgreSQL: populated caller summaries, ordering, cross-owner isolation, and 401 unauthenticated refusals.
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { fixture, loadExperience, dependency, root } = require('./fixtures/intake.cjs');

const yaml = dependency('js-yaml');
const express = dependency('express');

async function mountForCaller(f, owner, tickets = new Map()) {
  const pool = f.caller(owner || 'alice');
  const store = { async query() { return []; }, async put() {} };
  const ticketService = { async getTicket(id) { return tickets.get(id) || null; } };
  const app = express();
  app.use((req, _res, next) => {
    if (owner) req.oidc = { user: { sub: owner } };
    next();
  });
  app.use('/api/intelligent-operations', loadExperience().createOperationsExperienceRoutes({
    pool,
    appPackageDir: root,
    authorization: { registerResource() {} },
    store,
    ticketService,
  }));
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}/api/intelligent-operations`;
  const get = async (route) => {
    const res = await fetch(`${base}${route}`, { headers: { Accept: 'application/json' } });
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  return { get, close: () => new Promise((resolve) => server.close(resolve)) };
}

async function seedResponsePlans(f, owner, ticketId) {
  const ins = (table, id, record) => f.inspect.query(
    `INSERT INTO ${table}(user_sub, id, created_at, record) VALUES($1, $2, now(), $3)`,
    [owner, id, JSON.stringify(record)],
  );
  const target = { namespace: 'prod', pod: 'api-0', uid: 'pod-uid-1', container: 'api' };
  const artifacts = [{ name: 'remediate.sh', sha256: 'a'.repeat(64), bytes: 42 }];
  await ins('operations_action_plans', 'a'.repeat(64), {
    id: 'a'.repeat(64), ticketId, ticketRevision: 2, target, artifacts,
  });
  await ins('operations_action_plans', 'b'.repeat(64), {
    id: 'b'.repeat(64), ticketId, ticketRevision: 2, target, artifacts,
  });
  await ins('operations_action_plans', 'c'.repeat(64), {
    id: 'c'.repeat(64), ticketId, ticketRevision: 2, target, artifacts,
  });
  await ins('operations_action_approvals', 'd'.repeat(64), {
    id: 'd'.repeat(64), planId: 'b'.repeat(64), state: 'granted',
    expiresAt: new Date(Date.now() + 600000).toISOString(),
  });
  await ins('operations_action_executions', 'e'.repeat(64), {
    id: 'e'.repeat(64), planId: 'c'.repeat(64), state: 'completed',
    result: { exitCode: 0 }, recovery: { outcome: 'regressed' },
  });
}

async function seedAnomalies(f, owner) {
  const put = (id, record) => f.inspect.query(
    'INSERT INTO operations_anomaly_state(user_sub, id, record) VALUES($1, $2, $3)',
    [owner, id, JSON.stringify(record)],
  );
  await put('config', { enabled: true, revision: 1, telemetrySourceIds: ['src-1'], candidateSourceId: 'src-2', metricNames: [] });
  await put('baseline:low', {
    id: 'baseline:low', name: 'cpu_usage', resource: { id: 'node-1' }, readiness: 'ready',
    samples: 24, lastScore: 4.8, lastObservedAt: '2026-11-28T09:00:00.000Z', state: { firing: true },
  });
  await put('baseline:calm', {
    id: 'baseline:calm', name: 'disk_io', resource: { id: 'node-2' }, readiness: 'ready',
    samples: 30, lastScore: 0.9, lastObservedAt: '2026-11-28T09:01:00.000Z', state: { firing: false },
  });
  await put('baseline:peak', {
    id: 'baseline:peak', name: 'memory_rss', resource: { id: 'node-3' }, readiness: 'ready',
    samples: 40, lastScore: 6.2, lastObservedAt: '2026-11-28T09:02:00.000Z', state: { firing: true },
  });
}

test('manifest and authorization.yaml bind ops-response-plans and ops-anomalies to their read-only summary routes', () => {
  const manifest = yaml.load(fs.readFileSync(path.join(root, 'oshal-app.yaml'), 'utf8'));
  const auth = yaml.load(fs.readFileSync(path.join(root, 'authorization.yaml'), 'utf8'));
  const byTool = new Map(manifest.tools.map((t) => [t.name, t]));
  const toolAuth = new Map(auth.bindings.tools.map((b) => [b.id, b.allOf]));
  const httpAuth = new Map(auth.bindings.http.map((b) => [`${b.method} ${b.path}`, b.allOf]));

  for (const [name, route] of [
    ['ops-response-plans', '/summary/responses'],
    ['ops-anomalies', '/summary/anomalies'],
  ]) {
    const tool = byTool.get(name);
    assert.ok(tool, `${name} declared`);
    assert.equal(tool.requiresApproval, false);
    assert.equal(tool.executor.apiEndpoint, `GET /api/intelligent-operations${route}`);
    assert.deepEqual(toolAuth.get(name), ['app.open']);
    assert.deepEqual(httpAuth.get(`GET ${route}`), ['app.open']);
  }
});

test('GET /summary/responses returns caller-owned response plan status, isolates other owners, and refuses unauthenticated callers', async () => {
  const f = await fixture();
  const ticketId = randomUUID();
  const tickets = new Map([[ticketId, { id: ticketId, ticketType: 'intelligent-operations', title: 'API restart RCA', status: 'done', revision: 2 }]]);
  const alice = await mountForCaller(f, 'alice', tickets);
  const bob = await mountForCaller(f, 'bob', tickets);
  const anon = await mountForCaller(f, null, tickets);
  try {
    await seedResponsePlans(f, 'alice', ticketId);
    const res = await alice.get('/summary/responses');
    assert.equal(res.status, 200);
    assert.equal(res.body.executionAuthorized, false);
    assert.equal(res.body.open, 'Incident work');
    assert.match(res.body.approveAndRunIn, /cannot approve or run/);
    assert.equal(res.body.plans.length, 3);
    assert.match(res.body.summary, /^3 response plans: 1 waiting for your approval, 1 executed without verified recovery\.$/);
    const byId = new Map(res.body.plans.map((p) => [p.planId, p]));
    assert.equal(byId.get('a'.repeat(64)).approval, 'not approved');
    assert.equal(byId.get('a'.repeat(64)).ticket, 'API restart RCA');
    assert.match(byId.get('b'.repeat(64)).approval, /^approved until /);
    assert.equal(byId.get('c'.repeat(64)).lastExecution.recovery, 'regressed');

    const bobRes = await bob.get('/summary/responses');
    assert.equal(bobRes.status, 200);
    assert.deepEqual(bobRes.body.plans, []);
    assert.match(bobRes.body.summary, /^0 response plans:/);

    const anonRes = await anon.get('/summary/responses');
    assert.equal(anonRes.status, 401);
  } finally {
    await alice.close();
    await bob.close();
    await anon.close();
    await f.close();
  }
});

test('GET /summary/anomalies orders firing baselines first for the caller, isolates other owners, and refuses unauthenticated callers', async () => {
  const f = await fixture();
  const alice = await mountForCaller(f, 'alice');
  const bob = await mountForCaller(f, 'bob');
  const anon = await mountForCaller(f, null);
  try {
    await seedAnomalies(f, 'alice');
    const res = await alice.get('/summary/anomalies');
    assert.equal(res.status, 200);
    assert.equal(res.body.executionAuthorized, false);
    assert.equal(res.body.open, 'Live context');
    assert.match(res.body.summary, /^Detection is on\. 3 baselines: 2 firing, 3 ready\.$/);
    assert.deepEqual(res.body.baselines.map((b) => [b.metric, b.firing, b.lastScore]), [
      ['memory_rss', true, 6.2],
      ['cpu_usage', true, 4.8],
      ['disk_io', false, 0.9],
    ]);

    const bobRes = await bob.get('/summary/anomalies');
    assert.equal(bobRes.status, 200);
    assert.deepEqual(bobRes.body.baselines, []);
    assert.match(bobRes.body.summary, /^Detection is off\. 0 baselines: 0 firing, 0 ready\.$/);

    const anonRes = await anon.get('/summary/anomalies');
    assert.equal(anonRes.status, 401);
  } finally {
    await alice.close();
    await bob.close();
    await anon.close();
    await f.close();
  }
});
