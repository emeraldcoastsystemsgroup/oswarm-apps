'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const PKG = path.resolve(__dirname, '..');
const TOOLCHAIN = process.env.STORE_CI_TOOLCHAIN || path.join(PKG, '..', 'scripts', 'toolchain', 'node_modules');
const express = require(path.join(TOOLCHAIN, 'express'));
const { chromium } = require(path.join(TOOLCHAIN, 'playwright'));
const engine = require(path.join(PKG, 'routes', 'engine'));
const { registerPlanExportRoutes } = require(path.join(PKG, 'routes', 'plan-export.js'));

const SAMPLE_ROWS = [
  {
    plan_id: '00000000-0000-4000-8000-000000000011',
    owner_sub: 'owner-relay-private-sub',
    title: '=CMD("x") River Run',
    spec: engine.validateSpec({ title: '=CMD("x") River Run' }),
    plan: engine.planChain(engine.validateSpec({ title: '=CMD("x") River Run' })),
    last_metrics: { verdict: 'restored', tipOutageS: 0, minHopMarginDb: 12.4 },
    created_at: new Date('2026-12-19T08:00:00.000Z'),
    updated_at: new Date('2026-12-19T08:15:00.000Z'),
  },
  {
    plan_id: '00000000-0000-4000-8000-000000000012',
    owner_sub: 'owner-relay-private-sub',
    title: 'Fork Tree Chain',
    spec: engine.validateSpec({ title: 'Fork Tree Chain', path: [{ x: 0, y: 0, z: 0 }, { x: 400, y: 0, z: 0 }], branches: [[{ x: 700, y: 200, z: 0 }], [{ x: 700, y: -200, z: 0 }]], fleetSize: 8 }),
    plan: engine.planChain(engine.validateSpec({ title: 'Fork Tree Chain', path: [{ x: 0, y: 0, z: 0 }, { x: 400, y: 0, z: 0 }], branches: [[{ x: 700, y: 200, z: 0 }], [{ x: 700, y: -200, z: 0 }]], fleetSize: 8 })),
    last_metrics: { verdict: 'held', tipOutageS: 0, minHopMarginDb: 13.0 },
    created_at: new Date('2026-12-19T09:00:00.000Z'),
    updated_at: new Date('2026-12-19T09:10:00.000Z'),
  },
  {
    plan_id: '00000000-0000-4000-8000-000000000013',
    owner_sub: 'owner-relay-private-sub',
    title: 'Ridge Lattice Short Fleet',
    spec: engine.validateSpec({ title: 'Ridge Lattice Short Fleet', area: [{ x: 200, y: 0, z: 0 }, { x: 600, y: 0, z: 0 }, { x: 600, y: 400, z: 0 }, { x: 200, y: 400, z: 0 }], fleetSize: 1 }),
    plan: engine.planChain(engine.validateSpec({ title: 'Ridge Lattice Short Fleet', area: [{ x: 200, y: 0, z: 0 }, { x: 600, y: 0, z: 0 }, { x: 600, y: 400, z: 0 }, { x: 200, y: 400, z: 0 }], fleetSize: 1 })),
    last_metrics: null,
    created_at: new Date('2026-12-19T10:00:00.000Z'),
    updated_at: new Date('2026-12-19T10:00:00.000Z'),
  },
];

function startServer() {
  const app = express();
  app.use(express.json());
  const router = express.Router();
  const pool = { query: async () => ({ rows: SAMPLE_ROWS, rowCount: SAMPLE_ROWS.length }) };
  router.use('/plans', (req, res, next) => {
    if (req.headers['x-test-unauth'] === '1') {
      res.status(401).json({ error: 'not_authenticated' });
      return;
    }
    req.relaySub = 'owner-relay-private-sub';
    next();
  });
  registerPlanExportRoutes(router, pool);
  router.get('/app', (_req, res) => res.type('text/html').send(fs.readFileSync(path.join(PKG, 'tools', 'drone-relay.html'), 'utf8')));
  router.get('/assets/drone-relay.js', (_req, res) => res.type('application/javascript').send(fs.readFileSync(path.join(PKG, 'tools', 'drone-relay.js'), 'utf8')));
  router.get('/capabilities', (_req, res) => res.json({ app: 'drone-relay', transports: engine.TRANSPORTS, controlChannels: ['in-band'] }));
  router.get('/transports', (req, res) => res.json({ budgets: engine.compareTransports(Number(req.query.distanceM) || 200, Number(req.query.requiredMarginDb) || 10, Number(req.query.exponent) || 2.2) }));
  router.get('/plans', (_req, res) => res.json({ plans: SAMPLE_ROWS.map((r) => ({ ...r, roster: engine.rosterIds(r.plan), designUrl: `/api/drone-relay/plans/${r.plan_id}/design.md` })) }));
  router.get('/plans/:planId', (req, res) => {
    const row = SAMPLE_ROWS.find((r) => r.plan_id === req.params.planId);
    if (!row) { res.status(404).json({ error: 'plan_not_found' }); return; }
    res.json({ plan: { ...row, last_sim: null, roster: engine.rosterIds(row.plan), designUrl: `/api/drone-relay/plans/${row.plan_id}/design.md` } });
  });
  app.use('/api/drone-relay', router);
  app.get('/cockpit/js/app-workflows.js', (_req, res) => res.type('application/javascript').send('export async function mountConnectedActions() {}'));
  app.get(/^\/shared\/.*\.css$/, (_req, res) => res.type('text/css').send(''));
  app.get(/^\/shared\/.*\.js$/, (_req, res) => res.type('application/javascript').send(''));
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => resolve({ server, base: `http://127.0.0.1:${server.address().port}` }));
  });
}

let serverObj;
let browser;
before(async () => {
  serverObj = await startServer();
  browser = await chromium.launch({ headless: true });
});
after(async () => {
  await browser?.close();
  await new Promise((r) => serverObj?.server?.close(r));
});

test('live Express GET and HEAD export endpoints enforce headers, formula-safe CSV, owner-free JSON, 401 and 400', async () => {
  const { base } = serverObj;
  const headCsv = await fetch(`${base}/api/drone-relay/plans/export.csv`, { method: 'HEAD' });
  assert.equal(headCsv.status, 200);
  assert.equal(headCsv.headers.get('content-disposition'), 'attachment; filename="drone-relay-plans.csv"');
  assert.equal(headCsv.headers.get('cache-control'), 'private, no-store');
  assert.equal(headCsv.headers.get('x-content-type-options'), 'nosniff');

  const getCsv = await fetch(`${base}/api/drone-relay/plans/export.csv?topology=corridor`);
  assert.equal(getCsv.status, 200);
  const csvText = await getCsv.text();
  assert.ok(csvText.includes(`"'=CMD(""x"") River Run"`));
  assert.ok(!csvText.includes('owner-relay-private-sub'));
  assert.ok(!csvText.includes('Fork Tree Chain'));

  const headJson = await fetch(`${base}/api/drone-relay/plans/export.json`, { method: 'HEAD' });
  assert.equal(headJson.status, 200);
  assert.equal(headJson.headers.get('content-disposition'), 'attachment; filename="drone-relay-plans.json"');

  const getJson = await fetch(`${base}/api/drone-relay/plans/export.json?topology=tree&q=fork`);
  assert.equal(getJson.status, 200);
  const jsonText = await getJson.text();
  assert.ok(!jsonText.includes('owner-relay-private-sub'));
  const parsed = JSON.parse(jsonText);
  assert.equal(parsed.summary.filtered, 1);
  assert.equal(parsed.plans[0].title, 'Fork Tree Chain');

  const unauth = await fetch(`${base}/api/drone-relay/plans/export.csv`, { headers: { 'x-test-unauth': '1' } });
  assert.equal(unauth.status, 401);
  const bad = await fetch(`${base}/api/drone-relay/plans/export.json?topology=bogus`);
  assert.equal(bad.status, 400);
});

for (const [label, viewport, isMobile] of [
  ['desktop 1440x900', { width: 1440, height: 900 }, false],
  ['phone 412x915', { width: 412, height: 915 }, true],
]) {
  test(`${label}: saved-chain filter and native CSV/JSON export toolbar works cleanly with >= 44px phone taps and zero overflow`, async () => {
    const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    try {
      await page.goto(`${serverObj.base}/api/drone-relay/app`, { waitUntil: 'load' });
      await page.waitForFunction(() => (document.getElementById('plans-filter-summary')?.textContent || '').includes('3/3 shown'));
      assert.equal(await page.locator('#plan-list .plan-row').count(), 3);

      await page.selectOption('#plans-topology-filter', 'tree');
      await page.fill('#plans-search', 'fork');
      await page.waitForFunction(() => (document.getElementById('plans-filter-summary')?.textContent || '').includes('1/3 shown'));
      assert.equal(await page.locator('#plan-list .plan-row').count(), 1);

      const metrics = await page.evaluate(() => ({
        csv: document.getElementById('plans-export-csv').getAttribute('href'),
        json: document.getElementById('plans-export-json').getAttribute('href'),
        overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
        boxes: ['plans-topology-filter', 'plans-search', 'plans-export-csv', 'plans-export-json'].map((id) => {
          const el = document.getElementById(id);
          const r = el.getBoundingClientRect();
          return { id, h: Math.round(r.height), fontSize: parseFloat(getComputedStyle(el).fontSize) };
        }),
      }));
      assert.equal(metrics.csv, '/api/drone-relay/plans/export.csv?topology=tree&q=fork');
      assert.equal(metrics.json, '/api/drone-relay/plans/export.json?topology=tree&q=fork');
      assert.equal(metrics.overflowX, false, `zero horizontal overflow at ${label}`);
      if (isMobile) {
        for (const b of metrics.boxes) {
          assert.ok(b.h >= 44, `${b.id} phone height >= 44px: ${JSON.stringify(b)}`);
          if (b.id === 'plans-topology-filter' || b.id === 'plans-search') {
            assert.ok(b.fontSize >= 16, `${b.id} phone fontSize >= 16px: ${JSON.stringify(b)}`);
          }
        }
      }
      assert.deepEqual(errors, [], `zero page errors at ${label}`);
    } finally {
      await context.close();
    }
  });
}
