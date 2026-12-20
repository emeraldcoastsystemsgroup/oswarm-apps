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
const exp = require(path.join(PKG, 'routes', 'plan-export.js'));

const SAMPLE_ROWS = [
  {
    plan_id: '00000000-0000-4000-8000-000000000021',
    owner_sub: 'owner-relay-secret',
    title: 'River Run Bearer tok999 psk=mesh99',
    spec: engine.validateSpec({ title: 'River Run' }),
    plan: engine.planChain(engine.validateSpec({ title: 'River Run' })),
    last_metrics: { verdict: 'restored', tipOutageS: 0, minHopMarginDb: 12.4 },
    created_at: new Date('2026-12-19T08:00:00.000Z'),
    updated_at: new Date('2026-12-19T08:15:00.000Z'),
  },
  {
    plan_id: '00000000-0000-4000-8000-000000000022',
    owner_sub: 'owner-relay-secret',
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
    if (req.headers['x-test-unauth'] === '1') { res.status(401).json({ error: 'not_authenticated' }); return; }
    req.relaySub = 'owner-relay-secret';
    next();
  });
  exp.registerPlanExportRoutes(router, pool);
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
  app.get('/favicon.ico', (_req, res) => res.status(204).end());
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

test('plan-export 0.5.11 unit: strict query allowlist, override guard, secret scrubbing, and Markdown brief', () => {
  assert.equal('error' in exp.parsePlanExportQuery({ owner: 'bob' }), true);
  assert.equal(exp.hasOverrideHeader({ headers: { 'x-oshal-owner': 'bob' } }), true);
  const clean = exp.scrubRelayText('Link Bearer tok999 psk=mesh99 https://ops:pass123@relay.example/x');
  assert.equal(clean.includes('tok999'), false);
  assert.equal(clean.includes('mesh99'), false);
  assert.equal(clean.includes('pass123'), false);

  const md = exp.plansToMarkdown(SAMPLE_ROWS, SAMPLE_ROWS, { topology: 'all', feasible: 'all', q: '' }, '2026-12-19T19:55:00Z');
  assert.match(md, /^# Drone Relay — Saved Chains Brief/);
  assert.match(md, /simulated only — nothing here flies/);
  assert.equal(md.includes('tok999'), false);
  assert.equal(md.includes('mesh99'), false);
  assert.equal(md.includes('owner-relay-secret'), false);
});

test('GET and HEAD /plans/export.md enforce auth, override guards, strict query, and private attachment headers', async () => {
  const { base } = serverObj;
  assert.equal((await fetch(`${base}/api/drone-relay/plans/export.md`, { headers: { 'x-test-unauth': '1' } })).status, 401);
  assert.equal((await fetch(`${base}/api/drone-relay/plans/export.md`, { headers: { 'x-oshal-owner': 'bob' } })).status, 400);
  assert.equal((await fetch(`${base}/api/drone-relay/plans/export.md?owner=bob`)).status, 400);

  const headRes = await fetch(`${base}/api/drone-relay/plans/export.md?feasible=yes`, { method: 'HEAD' });
  assert.equal(headRes.status, 200);
  assert.equal(headRes.headers.get('content-disposition'), 'attachment; filename="drone-relay-plans.md"');
  assert.equal(headRes.headers.get('cache-control'), 'private, no-store');
  assert.equal(headRes.headers.get('x-content-type-options'), 'nosniff');

  const getRes = await fetch(`${base}/api/drone-relay/plans/export.md?feasible=yes`);
  assert.equal(getRes.status, 200);
  const md = await getRes.text();
  assert.match(md, /River Run/);
  assert.equal(md.includes('Ridge Lattice'), false);
  assert.equal(md.includes('tok999'), false);
  assert.equal(md.includes('owner-relay-secret'), false);
});

async function verifyViewport(viewport, isMobile, label) {
  const ctx = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

  await page.goto(`${serverObj.base}/api/drone-relay/app`, { waitUntil: 'networkidle' });
  await page.locator('#plans-feasibility-chips button').first().waitFor({ state: 'visible' });

  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement?.classList.contains('skip-link')), true, `${label}: skip-link focus`);

  await page.click('#plans-feasibility-chips button[data-plan-feasible="yes"]');
  assert.equal(await page.locator('#plan-list .plan-item').count(), 1);
  const mdHref = await page.getAttribute('#plans-export-md', 'href');
  assert.equal(mdHref, '/api/drone-relay/plans/export.md?feasible=yes');

  const mdResp = await ctx.request.get(`${serverObj.base}${mdHref}`);
  assert.equal(mdResp.status(), 200);
  assert.equal(mdResp.headers()['content-disposition'], 'attachment; filename="drone-relay-plans.md"');

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(overflow <= 1, `${label}: overflow ${overflow}px`);
  if (isMobile) {
    for (const sel of ['#plans-feasibility-chips button[data-plan-feasible="yes"]', '#plans-export-md', '#plans-export-csv', '#plans-export-json']) {
      const box = await page.locator(sel).boundingBox();
      assert.ok(box && box.height >= 44, `${label}: ${sel} height ${box?.height} < 44px`);
    }
  }
  assert.deepEqual(errors, [], `${label}: browser errors: ${errors.join('; ')}`);
  await ctx.close();
}

test('1440x900 and 412x915: feasibility chips, Brief export, and skip-link work cleanly', async () => {
  await verifyViewport({ width: 1440, height: 900 }, false, 'desktop');
  await verifyViewport({ width: 412, height: 915 }, true, 'phone');
});
