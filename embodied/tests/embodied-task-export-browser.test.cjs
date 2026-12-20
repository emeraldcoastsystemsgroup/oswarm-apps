'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const PKG = path.resolve(__dirname, '..');

function loadFromToolchain(pkgName) {
  const roots = [
    process.env.STORE_CI_TOOLCHAIN && path.join(process.env.STORE_CI_TOOLCHAIN, 'node_modules'),
    process.env.STORE_CI_TOOLCHAIN,
    process.env.OSHAL_CORE_ROOT && path.join(process.env.OSHAL_CORE_ROOT, 'node_modules'),
    path.join(PKG, '..', 'scripts', 'toolchain', 'node_modules'),
  ].filter(Boolean);
  for (const root of roots) {
    const candidate = path.join(root, pkgName);
    if (fs.existsSync(candidate)) return require(candidate);
  }
  return require(pkgName);
}

const express = loadFromToolchain('express');
const { chromium } = loadFromToolchain('playwright');
const { registerEmbodiedTaskExportRoutes } = require(path.join(PKG, 'routes', 'embodied-task-export.js'));

const SAMPLE_ROWS = [
  {
    task_id: 'task-101',
    owner_sub: 'owner-private-sub',
    task: 'explore',
    title: '=CMD("probe") Explore kitchen',
    plan: { task: 'explore', title: '=CMD("probe") Explore kitchen', steps: [{ kind: 'scan' }, { kind: 'scan' }] },
    rehearsal: { ok: true, durationS: 28, stepsCompleted: 2, stepsTotal: 2, issues: [] },
    status: 'done',
    current_step: 2,
    failure: null,
    created_at: new Date('2026-12-19T09:00:00.000Z'),
    updated_at: new Date('2026-12-19T09:04:00.000Z'),
  },
  {
    task_id: 'task-102',
    owner_sub: 'owner-private-sub',
    task: 'clear-surface',
    title: 'Clear counter onto rack',
    plan: { task: 'clear-surface', title: 'Clear counter onto rack', steps: [{ kind: 'drive' }, { kind: 'grasp' }] },
    rehearsal: { ok: false, durationS: 12, stepsCompleted: 0, stepsTotal: 2, issues: ['unknown space'] },
    status: 'failed',
    current_step: 1,
    failure: 'tip budget exceeded',
    created_at: new Date('2026-12-19T10:00:00.000Z'),
    updated_at: new Date('2026-12-19T10:02:00.000Z'),
  },
  {
    task_id: 'task-103',
    owner_sub: 'owner-private-sub',
    task: 'tidy-floor',
    title: 'Tidy floor onto island',
    plan: { task: 'tidy-floor', title: 'Tidy floor onto island', steps: [{ kind: 'drive' }] },
    rehearsal: { ok: true, durationS: 8, stepsCompleted: 1, stepsTotal: 1, issues: [] },
    status: 'draft',
    current_step: 0,
    failure: null,
    created_at: new Date('2026-12-19T10:30:00.000Z'),
    updated_at: new Date('2026-12-19T10:30:00.000Z'),
  },
];

function startServer() {
  const app = express();
  app.use(express.json());
  const router = express.Router();
  const pool = { query: async () => ({ rows: SAMPLE_ROWS }) };
  const withSub = (req, res) => {
    if (req.headers['x-test-unauth'] === '1') {
      res.status(401).json({ error: 'not_authenticated' });
      return null;
    }
    return 'owner-private-sub';
  };
  registerEmbodiedTaskExportRoutes(router, {
    pool,
    withSub,
    pendingOutcomes: () => [],
    withOutcome: (r) => r,
    logger: { error() {} },
  });

  const snap = {
    scene: { room: { minX: 0, maxX: 5, minY: 0, maxY: 4, ceiling: 2.6 }, appliances: [] },
    scenario: 'kitchen',
    world: { stats: { scans: 0, knownFraction: 0, occupied: 0 }, surfaces: [], objects: [], doors: [] },
    unit: {
      base: { x: 0.8, y: 0.8, yaw: 0, v: 0, liftZ: 0 },
      tcp: { x: 1.1, y: 0.8, z: 0.7 },
      armPoints: [[0.8, 0.8, 0.6], [1.1, 0.8, 0.7]],
      gripper: { holding: null, width: 0.085 },
      graspCheck: { approach: 'top-down', maxStrokeMm: 85, ok: true },
      phase: 'idle',
      estop: false,
      speedLimit: 0.8,
      stowed: true,
      payloadKg: 0,
      tipBudget: { momentCapacity: { front: 134 }, totalMass: 67, com: [0, 0, 0.3] },
      localization: { status: 'anchored', registrations: 0, correctionM: 0, matched: 0, errorM: 0, yawErrorRad: 0 },
    },
    drone: {
      x: 0.5, y: 0.5, z: 0.1, yaw: 0, gimbalPitch: -0.3, mode: 'landed', battery: 1, sensorSet: 'recon-3d',
      localization: { status: 'anchored', registrations: 0, correctionM: 0, matched: 0, errorM: 0, yawErrorRad: 0 },
    },
    control: { mode: 'idle', holder: null, executor: 'idle', taskId: null, latestDraftId: null, stepIndex: -1, stepsTotal: 0, pendingWrites: 0 },
  };
  router.get('/app', (_req, res) => res.type('text/html').send(fs.readFileSync(path.join(PKG, 'tools', 'embodied.html'), 'utf8')));
  router.get('/assets/embodied.js', (_req, res) => res.type('application/javascript').send(fs.readFileSync(path.join(PKG, 'tools', 'embodied.js'), 'utf8')));
  router.get('/state', (_req, res) => res.json(snap));
  router.get('/tasks', (_req, res) => res.json(SAMPLE_ROWS));
  router.get('/world/voxels', (_req, res) => res.json({ version: 1, res: 0.05, bounds: { minX: 0, minY: 0, minZ: 0 }, occupied: [] }));
  router.get('/picture', (req, res) => res.json({ sensor: req.query.sensor || 'drone', width: 2, height: 2, rgb: Buffer.alloc(12).toString('base64'), returns: 0, camera: { position: [0, 0, 1], pitch: -0.3 }, visibleEntities: [] }));
  router.get('/log', (_req, res) => res.json([]));
  router.get('/physics/status', (_req, res) => res.json({ engine: { connected: false, addr: 'none' }, nodes: [], rail: {} }));
  router.get('/physics/reports', (_req, res) => res.json({ dir: '/tmp', reports: [], policies: [] }));
  router.get('/capabilities', (_req, res) => res.json({ scenarios: [{ id: 'kitchen', name: 'Kitchen', source: 'builtin' }] }));
  router.get('/physics/media', (_req, res) => res.json({ media: [] }));
  router.get('/build/drone', (_req, res) => res.status(404).json({ error: 'stub' }));
  router.get('/build/arm', (_req, res) => res.status(404).json({ error: 'stub' }));
  app.use('/api/embodied', router);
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

test('live Express GET and HEAD export and summary endpoints enforce headers, sort, allowlists, 401 and 400', async () => {
  const { base } = serverObj;
  const headSummary = await fetch(`${base}/api/embodied/tasks/summary?sort=steps_desc`, { method: 'HEAD' });
  assert.equal(headSummary.status, 200);
  assert.equal(headSummary.headers.get('cache-control'), 'private, no-store');
  assert.equal(headSummary.headers.get('x-content-type-options'), 'nosniff');
  assert.ok(Number(headSummary.headers.get('content-length')) > 20);
  assert.equal(await headSummary.text(), '');

  const headCsv = await fetch(`${base}/api/embodied/tasks/export.csv?sort=steps_desc`, { method: 'HEAD' });
  assert.equal(headCsv.status, 200);
  assert.equal(headCsv.headers.get('content-disposition'), 'attachment; filename="embodied-tasks.csv"');
  assert.equal(headCsv.headers.get('cache-control'), 'private, no-store');
  assert.equal(headCsv.headers.get('x-content-type-options'), 'nosniff');

  const getCsv = await fetch(`${base}/api/embodied/tasks/export.csv?status=done&q=kitchen`);
  assert.equal(getCsv.status, 200);
  const csvText = await getCsv.text();
  assert.ok(csvText.includes(`"'=CMD(""probe"") Explore kitchen"`));
  assert.ok(!csvText.includes('owner-private-sub'));
  assert.ok(!csvText.includes('task-102'));

  const headJson = await fetch(`${base}/api/embodied/tasks/export.json?sort=title_asc`, { method: 'HEAD' });
  assert.equal(headJson.status, 200);
  assert.equal(headJson.headers.get('content-disposition'), 'attachment; filename="embodied-tasks.json"');

  const getJson = await fetch(`${base}/api/embodied/tasks/export.json?status=all&sort=steps_desc`);
  assert.equal(getJson.status, 200);
  const jsonText = await getJson.text();
  assert.ok(!jsonText.includes('owner-private-sub'));
  const parsed = JSON.parse(jsonText);
  assert.equal(parsed.summary.filtered, 3);
  assert.equal(parsed.tasks[2].taskId, 'task-103');

  assert.equal((await fetch(`${base}/api/embodied/tasks/export.csv`, { headers: { 'x-test-unauth': '1' } })).status, 401);
  assert.equal((await fetch(`${base}/api/embodied/tasks/export.json?status=invalid`)).status, 400);
  assert.equal((await fetch(`${base}/api/embodied/tasks/summary?owner_sub=other`)).status, 400);
  assert.equal((await fetch(`${base}/api/embodied/tasks/summary?sort=bogus`)).status, 400);
});

async function assertTaskControlsAndA11y(page, label, isMobile) {
  const info = await page.evaluate(() => {
    const skip = document.querySelector('.em-skip-link');
    const main = document.getElementById('view-console');
    const chips = [...document.querySelectorAll('#task-history-chips .task-history-chip')].map((el) => el.textContent.trim());
    const ids = ['task-status-filter', 'task-sort', 'task-search', 'task-export-csv', 'task-export-json'];
    const boxes = ids.map((id) => {
      const el = document.getElementById(id);
      const r = el.getBoundingClientRect();
      return { id, h: Math.round(r.height), fontSize: parseFloat(getComputedStyle(el).fontSize) };
    });
    return {
      skipHref: skip ? skip.getAttribute('href') : null,
      skipW: skip ? Math.round(skip.getBoundingClientRect().width) : -1,
      mainTabindex: main ? main.getAttribute('tabindex') : null,
      chips,
      csv: document.getElementById('task-export-csv').getAttribute('href'),
      json: document.getElementById('task-export-json').getAttribute('href'),
      overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
      boxes,
    };
  });
  assert.equal(info.skipHref, '#view-console');
  assert.ok(info.skipW <= 1, `skip link collapsed before focus at ${label}: ${info.skipW}`);
  assert.equal(info.mainTabindex, '-1');
  assert.equal(info.chips.length, 4, `expected 4 task summary chips: ${JSON.stringify(info.chips)}`);
  assert.ok(info.chips.some((c) => c.includes('1 done')) && info.chips.some((c) => c.includes('2 rehearsed ok')), `chips: ${JSON.stringify(info.chips)}`);
  assert.equal(info.csv, '/api/embodied/tasks/export.csv?status=done&sort=steps_desc&q=kitchen');
  assert.equal(info.json, '/api/embodied/tasks/export.json?status=done&sort=steps_desc&q=kitchen');
  assert.equal(info.overflowX, false, `zero horizontal overflow at ${label}`);
  for (const b of info.boxes) {
    assert.ok(b.h >= 44, `${b.id} height >= 44px at ${label}: ${JSON.stringify(b)}`);
    if (isMobile && !b.id.startsWith('task-export-')) {
      assert.ok(b.fontSize >= 16, `${b.id} phone fontSize >= 16px: ${JSON.stringify(b)}`);
    }
  }
}

for (const [label, viewport, isMobile] of [
  ['desktop 1440x900', { width: 1440, height: 900 }, false],
  ['phone 412x915', { width: 412, height: 915 }, true],
]) {
  test(`${label}: saved-task filter, sort, chips, and CSV/JSON export toolbar work with >= 44px taps and zero overflow`, async () => {
    const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    try {
      await page.goto(`${serverObj.base}/api/embodied/app`, { waitUntil: 'load' });
      if (isMobile) await page.locator('#tab-task').click();
      await page.waitForFunction(() => (document.getElementById('task-history-summary')?.textContent || '').includes('Showing 3 of 3'));
      assert.equal(await page.locator('#task-history-list li').count(), 3);

      await page.selectOption('#task-sort', 'updated_asc');
      await page.waitForFunction(() => (document.querySelector('#task-history-list li .task-history-title')?.textContent || '').includes('Explore kitchen'));
      const firstAsc = await page.locator('#task-history-list li .task-history-title').first().textContent();
      assert.ok(firstAsc.includes('Explore kitchen'), `updated_asc puts earliest task first: ${firstAsc}`);

      await page.selectOption('#task-sort', 'steps_desc');
      await page.selectOption('#task-status-filter', 'done');
      await page.fill('#task-search', 'kitchen');
      await page.waitForFunction(() => (document.getElementById('task-history-summary')?.textContent || '').includes('Showing 1 of 3'));
      assert.equal(await page.locator('#task-history-list li').count(), 1);

      await assertTaskControlsAndA11y(page, label, isMobile);
      assert.deepEqual(errors, [], `zero page errors at ${label}`);
    } finally {
      await context.close();
    }
  });
}
