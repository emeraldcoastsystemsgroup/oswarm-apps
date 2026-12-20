'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const ROUTES = path.join(ROOT, 'routes');
const planExport = require(path.join(ROUTES, 'plan-export.js'));

const SAMPLE_ROWS = [
  {
    plan_id: '00000000-0000-4000-8000-000000000001',
    owner_sub: 'owner-relay-secret-sub',
    title: '=CMD("probe") River Run, "east"',
    spec: { transport: 'esp-now', radiosPerRelay: 2 },
    plan: {
      feasible: true,
      transport: { name: 'ESP-NOW (2.4 GHz)' },
      pathLengthM: 1000,
      hops: 5,
      hopM: 200,
      relaysNeeded: 4,
      sparesAvailable: 2,
      perHopMarginDb: 15.2,
      endToEndKbps: 212.5,
    },
    last_metrics: { verdict: 'restored', tipOutageS: 0, minHopMarginDb: 12.1 },
    created_at: new Date('2026-12-19T08:00:00.000Z'),
    updated_at: new Date('2026-12-19T08:30:00.000Z'),
  },
  {
    plan_id: '00000000-0000-4000-8000-000000000002',
    owner_sub: 'owner-relay-secret-sub',
    title: '+Fork Tree Line',
    spec: { transport: 'esp-now' },
    plan: {
      feasible: true,
      tree: { forkS: 400, trunkHops: 2, branches: [{ index: 1, lengthM: 400, hops: 2 }] },
      transport: { name: 'ESP-NOW' },
      pathLengthM: 800,
      hops: 4,
      hopM: 200,
      relaysNeeded: 4,
      sparesAvailable: 1,
      perHopMarginDb: 14.0,
      endToEndKbps: 25.0,
    },
    last_metrics: { verdict: 'held', tipOutageS: 0, minHopMarginDb: 14.0 },
    created_at: new Date('2026-12-19T09:00:00.000Z'),
    updated_at: new Date('2026-12-19T09:10:00.000Z'),
  },
  {
    plan_id: '00000000-0000-4000-8000-000000000003',
    owner_sub: 'owner-relay-secret-sub',
    title: 'Ridge Lattice Survey',
    spec: { transport: 'lora-915' },
    plan: {
      feasible: false,
      lattice: { areaM2: 240000, spacingM: 200, slots: 8, maxDepth: 4, coverM: 141, surveyM: 1200 },
      transport: { name: 'LoRa 915 MHz' },
      pathLengthM: 1200,
      hops: 4,
      hopM: 300,
      relaysNeeded: 8,
      sparesAvailable: -2,
      perHopMarginDb: 3.0,
      endToEndKbps: 5.0,
    },
    last_metrics: null,
    created_at: new Date('2026-12-19T10:00:00.000Z'),
    updated_at: new Date('2026-12-19T10:00:00.000Z'),
  },
];

const LOGGER = { createChildLogger: () => ({ info() {}, warn() {}, error() {}, debug() {} }) };

function stubRouter() {
  const router = { layers: [], params: {} };
  ['get', 'post', 'put', 'patch', 'delete'].forEach((method) => {
    router[method] = (p, ...fns) => { router.layers.push({ method, path: p, fns }); };
  });
  router.use = (...fns) => {
    router.layers.push({ method: 'use', path: typeof fns[0] === 'string' ? fns.shift() : null, fns });
  };
  router.param = (name, fn) => { router.params[name] = fn; };
  return router;
}

function loadRoute(file) {
  const load = (name) => {
    if (name === 'express') return { Router: stubRouter };
    if (name === '@/shared/logger') return LOGGER;
    if (name === 'node:fs' || name === 'node:path') return require(name);
    if (name === './engine' || name === './plan-store' || name === './plan-export') return require(path.join(ROUTES, name));
    if (name === './plan-routes') return loadRoute('plan-routes.js');
    throw new assert.AssertionError({ message: `unexpected import in ${file}: ${name}` });
  };
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', '__dirname', fs.readFileSync(path.join(ROUTES, file), 'utf8'))(load, mod, mod.exports, ROUTES);
  return mod.exports;
}

function makeRes() {
  const headers = {};
  return {
    statusCode: 200,
    headers,
    contentType: null,
    body: undefined,
    setHeader(k, v) { headers[k.toLowerCase()] = v; },
    type(t) { this.contentType = t; return this; },
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
    send(b) { this.body = b; return this; },
  };
}

async function dispatch(router, req, res) {
  for (const layer of router.layers) {
    if (layer.method === 'use' && layer.path === null) {
      for (const fn of layer.fns) {
        if (fn && Array.isArray(fn.layers)) {
          if (await dispatch(fn, req, res)) return true;
          continue;
        }
        let next = false;
        await fn(req, res, () => { next = true; });
        if (!next) return true;
      }
    } else if (layer.method === req.method.toLowerCase() && layer.path === req.path) {
      await layer.fns[layer.fns.length - 1](req, res);
      return true;
    }
  }
  return false;
}

test('csvCell neutralizes spreadsheet formula leads and escapes RFC 4180 delimiters', () => {
  assert.equal(planExport.csvCell('=1+1'), "'=1+1");
  assert.equal(planExport.csvCell('+Fork'), "'+Fork");
  assert.equal(planExport.csvCell('-10'), "'-10");
  assert.equal(planExport.csvCell('@SUM(A1)'), "'@SUM(A1)");
  assert.equal(planExport.csvCell('  =HYPERLINK("x")'), `"'  =HYPERLINK(""x"")"`);
  assert.equal(planExport.csvCell('\tformula'), "'\tformula");
  assert.equal(planExport.csvCell('a, "b"\nc'), '"a, ""b""\nc"');
});

test('parsePlanExportQuery validates topology, feasible, and search query fail-closed', () => {
  assert.deepEqual(planExport.parsePlanExportQuery({}), { topology: 'all', feasible: 'all', q: '' });
  assert.deepEqual(planExport.parsePlanExportQuery({ topology: ' TREE ', feasible: 'YES', q: ' fork ' }), { topology: 'tree', feasible: 'yes', q: 'fork' });
  assert.equal(planExport.parsePlanExportQuery({ topology: 'mesh' }).error, 'invalid_topology');
  assert.equal(planExport.parsePlanExportQuery({ topology: ['tree'] }).error, 'invalid_topology');
  assert.equal(planExport.parsePlanExportQuery({ feasible: 'maybe' }).error, 'invalid_feasible');
  assert.equal(planExport.parsePlanExportQuery({ q: 'x'.repeat(101) }).error, 'invalid_query');
  assert.equal(planExport.parsePlanExportQuery({ q: ['a'] }).error, 'invalid_query');
});

test('projectPlanRecord, plansToCsv, and buildPlansJsonExport omit owner_sub and neutralize CSV formulas', () => {
  const projected = planExport.projectPlanRecord(SAMPLE_ROWS[0]);
  assert.equal('owner_sub' in projected, false);
  assert.equal(projected.topology, 'corridor');
  assert.equal(projected.radiosPerRelay, 2);
  assert.equal(planExport.planTopology(SAMPLE_ROWS[1]), 'tree');
  assert.equal(planExport.planTopology(SAMPLE_ROWS[2]), 'lattice');

  const csv = planExport.plansToCsv(SAMPLE_ROWS.map(planExport.projectPlanRecord));
  assert.ok(csv.includes('\r\n'));
  assert.ok(!csv.includes('owner-relay-secret-sub'));
  assert.ok(csv.includes(`"'=CMD(""probe"") River Run, ""east"""`));
  assert.ok(csv.includes("'+Fork Tree Line"));

  const doc = planExport.buildPlansJsonExport(SAMPLE_ROWS, SAMPLE_ROWS.slice(1, 2), { topology: 'tree', feasible: 'all', q: '' });
  assert.equal(doc.simulated, true);
  assert.equal(doc.summary.total, 3);
  assert.equal(doc.summary.filtered, 1);
  assert.equal(doc.summary.byTopology.tree, 1);
  assert.equal(doc.summary.byTopology.lattice, 1);
  assert.ok(!JSON.stringify(doc).includes('owner-relay-secret-sub'));
});

test('compiled plan-routes registers export/summary before /plans/:planId and enforces 401/400/200 headers and owner scope', async () => {
  const calls = [];
  const pool = {
    query(text, values) {
      calls.push({ text, values });
      return Promise.resolve({ rows: SAMPLE_ROWS, rowCount: SAMPLE_ROWS.length });
    },
  };
  const router = loadRoute('plan-routes.js').createPlanRoutes({
    pool,
    callerSub: (req) => (req.oidc && req.oidc.isAuthenticated() ? req.oidc.user.sub : null),
  });

  const idxSummary = router.layers.findIndex((l) => l.method === 'get' && l.path === '/plans/summary');
  const idxCsv = router.layers.findIndex((l) => l.method === 'get' && l.path === '/plans/export.csv');
  const idxJson = router.layers.findIndex((l) => l.method === 'get' && l.path === '/plans/export.json');
  const idxParam = router.layers.findIndex((l) => l.method === 'get' && l.path === '/plans/:planId');
  assert.ok(idxSummary >= 0 && idxCsv >= 0 && idxJson >= 0 && idxParam >= 0);
  assert.ok(idxSummary < idxParam && idxCsv < idxParam && idxJson < idxParam, 'static export paths precede /plans/:planId');

  const unauthRes = makeRes();
  await dispatch(router, { method: 'GET', path: '/plans/export.csv', query: {}, oidc: { isAuthenticated: () => false } }, unauthRes);
  assert.equal(unauthRes.statusCode, 401);
  assert.deepEqual(unauthRes.body, { error: 'not_authenticated' });
  assert.equal(calls.length, 0);

  const oidc = { isAuthenticated: () => true, user: { sub: 'owner-relay-secret-sub' } };
  const badRes = makeRes();
  await dispatch(router, { method: 'GET', path: '/plans/summary', query: { topology: 'star' }, oidc }, badRes);
  assert.equal(badRes.statusCode, 400);
  assert.equal(badRes.body.error, 'invalid_topology');
  assert.equal(calls.length, 0);

  const sumRes = makeRes();
  await dispatch(router, { method: 'GET', path: '/plans/summary', query: { topology: 'tree', feasible: 'yes' }, oidc }, sumRes);
  assert.equal(sumRes.statusCode, 200);
  assert.equal(sumRes.headers['cache-control'], 'private, no-store');
  assert.equal(sumRes.headers['x-content-type-options'], 'nosniff');
  assert.equal(sumRes.body.summary.total, 3);
  assert.equal(sumRes.body.summary.filtered, 1);
  assert.equal(sumRes.body.plans[0].planId, SAMPLE_ROWS[1].plan_id);
  assert.equal(calls[0].values[0], 'owner-relay-secret-sub');

  const csvRes = makeRes();
  await dispatch(router, { method: 'GET', path: '/plans/export.csv', query: { feasible: 'yes' }, oidc }, csvRes);
  assert.equal(csvRes.statusCode, 200);
  assert.equal(csvRes.headers['cache-control'], 'private, no-store');
  assert.equal(csvRes.headers['x-content-type-options'], 'nosniff');
  assert.equal(csvRes.headers['content-disposition'], 'attachment; filename="drone-relay-plans.csv"');
  assert.match(csvRes.contentType, /^text\/csv/);
  assert.ok(!csvRes.body.includes('owner-relay-secret-sub'));
  assert.ok(!csvRes.body.includes('Ridge Lattice Survey'));

  const jsonRes = makeRes();
  await dispatch(router, { method: 'GET', path: '/plans/export.json', query: { topology: 'lattice' }, oidc }, jsonRes);
  assert.equal(jsonRes.statusCode, 200);
  assert.equal(jsonRes.headers['cache-control'], 'private, no-store');
  assert.equal(jsonRes.headers['x-content-type-options'], 'nosniff');
  assert.equal(jsonRes.headers['content-disposition'], 'attachment; filename="drone-relay-plans.json"');
  assert.match(jsonRes.contentType, /^application\/json/);
  const parsed = JSON.parse(jsonRes.body);
  assert.equal(parsed.summary.filtered, 1);
  assert.equal(parsed.plans[0].topology, 'lattice');
  assert.ok(!jsonRes.body.includes('owner-relay-secret-sub'));
});
