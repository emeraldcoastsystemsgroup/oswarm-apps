'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { createRequire } = require('node:module');

const ROOT = path.resolve(__dirname, '..', '..');
const TOOLS_DIR = path.resolve(__dirname, '..', 'tools');
const { registerDroneMissionsExportRoutes } = require('../routes/drone-missions-export.js');

function loadFromToolchain(pkgs) {
  const dirs = [
    process.env.STORE_CI_TOOLCHAIN,
    path.join(ROOT, 'scripts', 'toolchain'),
    ROOT,
  ].filter(Boolean);
  for (const dir of dirs) {
    const req = createRequire(path.join(dir, 'package.json'));
    for (const pkg of pkgs) {
      try { return req(pkg); } catch { /* next */ }
    }
  }
  return require(pkgs[0]);
}

const express = loadFromToolchain(['express']);
const { chromium } = loadFromToolchain(['playwright', 'playwright-core']);

const MISSIONS = [
  {
    mission_id: 'm-1',
    name: 'Coastline Survey',
    plan: { waypoints: [{ lat: 30.4, lon: -86.6, alt: 20 }, { lat: 30.41, lon: -86.6, alt: 20 }] },
    status: 'ready',
    source: 'manual',
    created_at: '2026-12-18T10:00:00Z',
    updated_at: '2026-12-18T11:00:00Z',
    last_flown_at: null,
  },
  {
    mission_id: 'm-2',
    name: 'Relay Corridor North',
    plan: {
      assignments: [
        { droneId: 'alpha', waypoints: [{ lat: 30.4, lon: -86.6, alt: 25 }, { lat: 30.42, lon: -86.6, alt: 25 }] },
        { droneId: 'bravo', waypoints: [{ lat: 30.4, lon: -86.59, alt: 30 }] },
      ],
    },
    status: 'draft',
    source: 'drone-relay',
    created_at: '2026-12-19T08:00:00Z',
    updated_at: '2026-12-19T08:30:00Z',
    last_flown_at: null,
  },
];

function startDroneServer() {
  const app = express();
  app.use(express.json());
  app.get('/shared/ui/css/:file', (_req, res) => res.type('text/css').send(''));
  app.get('/shared/ui/js/surface-theme.js', (_req, res) => res.type('application/javascript').send(''));
  app.get('/shared/ui/js/app-view.js', (_req, res) => res.type('application/javascript').send('window.AppView={boot(){},active(){return false;}};'));
  app.get('/shared/ui/js/jarvis-chat-frame.js', (_req, res) => res.type('application/javascript').send(
    'export function mountJarvisChatFrame(){return{setHelp(){},destroy(){}};}\n',
  ));
  app.get('/cockpit/js/app-workflows.js', (_req, res) => res.type('application/javascript').send(
    'export async function mountConnectedActions(){}\n',
  ));
  app.get('/api/drone/app', (_req, res) => res.sendFile(path.join(TOOLS_DIR, 'drone-ops.html')));
  app.get('/api/drone/fleet', (_req, res) => res.json({
    configured: false,
    reason: 'no_drone_node',
    detail: 'No drone or flight simulator is registered with this native runtime.',
    fleet: [],
  }));
  app.get('/api/drone/missions', (_req, res) => res.json({ missions: MISSIONS }));
  app.get('/api/drone/fleet/patterns', (_req, res) => res.json({ patterns: [] }));
  app.get('/api/drone/show/status', (_req, res) => res.json({ active: false }));

  const exportRouter = express.Router();
  registerDroneMissionsExportRoutes(exportRouter, {
    viewer: (fn) => async (req, res) => fn(req, res, 'pilot-browser'),
    surfaceDir: TOOLS_DIR,
    logger: { error: () => {} },
    listOwnerMissions: async () => MISSIONS,
  });
  app.use('/api/drone', exportRouter);

  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${port}` });
    });
  });
}

async function runViewport(browser, baseUrl, viewport, isMobile, label) {
  const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
  const page = await context.newPage();
  const errors = [];
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
  page.on('pageerror', (err) => errors.push(String(err)));

  await page.goto(`${baseUrl}/api/drone/app`, { waitUntil: 'networkidle' });
  await page.locator('#tabPlan').click();
  await page.locator('#droneMissionsExportBar').waitFor();

  assert.equal(await page.locator('a.skip-link').count(), 1);
  assert.match(await page.locator('#droneMissionsSummary').textContent(), /2 missions · 1 draft · 1 fleet\/show · 5 waypoints/);
  assert.match(await page.locator('#droneMissionsSummaryChips').textContent(), /2 shown/);
  assert.match(await page.locator('#droneMissionsSummaryChips').textContent(), /5 waypoints/);
  assert.equal(await page.locator('#droneMissionClearBtn').isDisabled(), true);
  assert.equal(await page.locator('#missionList .mission-row:visible').count(), 2);

  await page.selectOption('#droneMissionSourceFilter', 'drone-relay');
  assert.equal(await page.locator('#missionList .mission-row:visible').count(), 1);
  assert.equal(await page.locator('#droneMissionClearBtn').isDisabled(), false);
  assert.equal(
    await page.locator('#droneExportMissionsCsv').getAttribute('href'),
    '/api/drone/missions/export.csv?source=drone-relay',
  );
  assert.equal(
    await page.locator('#droneExportMissionsJson').getAttribute('href'),
    '/api/drone/missions/export.json?source=drone-relay',
  );

  await page.fill('#droneMissionSearch', 'North');
  const href = await page.locator('#droneExportMissionsCsv').getAttribute('href');
  const jsonHref = await page.locator('#droneExportMissionsJson').getAttribute('href');
  assert.equal(href, '/api/drone/missions/export.csv?source=drone-relay&q=North');
  assert.equal(jsonHref, '/api/drone/missions/export.json?source=drone-relay&q=North');

  const [csvResp, jsonResp, jsonHead] = await Promise.all([
    page.request.get(`${baseUrl}${href}`),
    page.request.get(`${baseUrl}${jsonHref}`),
    page.request.head(`${baseUrl}${jsonHref}`),
  ]);
  assert.equal(csvResp.status(), 200);
  assert.equal(csvResp.headers()['content-disposition'], 'attachment; filename="drone-missions.csv"');
  const csvText = await csvResp.text();
  assert.equal(csvText.trim().split('\r\n').length, 2);
  assert.match(csvText, /m-2,Relay Corridor North,fleet,draft,drone-relay,2,3,/);
  assert.equal(jsonResp.status(), 200);
  assert.equal(jsonResp.headers()['content-disposition'], 'attachment; filename="drone-missions.json"');
  assert.equal(jsonResp.headers()['cache-control'], 'private, no-store');
  assert.equal(jsonResp.headers()['x-export-count'], '1');
  const parsedJson = JSON.parse(await jsonResp.text());
  assert.equal(parsedJson.schema, 'oshal.drone.missions.v1');
  assert.equal(parsedJson.missions[0].missionId, 'm-2');
  assert.equal(jsonHead.status(), 200);
  assert.equal(jsonHead.headers()['x-export-count'], '1');

  // Escape resets all filters cleanly.
  await page.focus('#droneMissionSearch');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#droneMissionSearch').inputValue(), '');
  assert.equal(await page.locator('#droneMissionClearBtn').isDisabled(), true);
  assert.equal(await page.locator('#missionList .mission-row:visible').count(), 2);

  const metrics = await page.evaluate((checkTouch) => {
    const overflow = document.documentElement.scrollWidth - window.innerWidth;
    const bar = document.getElementById('droneMissionsExportBar');
    const items = Array.from(bar.querySelectorAll('input, select, a, button'));
    const tooSmall = checkTouch
      ? items.filter((el) => el.getBoundingClientRect().height < 43.5).map((el) => el.id)
      : [];
    return { overflow, tooSmall };
  }, isMobile);
  assert.ok(metrics.overflow <= 1, `${label}: horizontal overflow ${metrics.overflow}px`);
  assert.deepEqual(metrics.tooSmall, [], `${label}: phone export controls below 44px`);
  assert.deepEqual(errors, [], `${label}: unexpected console/page errors`);
  await context.close();
}

test('Drone Ops saved missions filter, summary, and native CSV export work at 1440x900 and 412x915', async () => {
  const { server, baseUrl } = await startDroneServer();
  const browser = await chromium.launch({ headless: true });
  try {
    await runViewport(browser, baseUrl, { width: 1440, height: 900 }, false, 'desktop');
    await runViewport(browser, baseUrl, { width: 412, height: 915 }, true, 'phone');
  } finally {
    await browser.close();
    await new Promise((r) => server.close(r));
  }
});
