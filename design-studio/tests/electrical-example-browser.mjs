/**
 * Real headless Chromium E2E proof for Design Studio BACKLOG B4 across BOTH
 * real compiled packages (`design-studio` + `circuit-lab`):
 *   - Mounts the REAL compiled `design-studio/routes/design-studio-routes.js`
 *     AND the REAL compiled `circuit-lab/routes/circuit-lab-routes.js` (so
 *     `GET /api/circuit-lab/examples` and `GET /api/circuit-lab/examples/hexapod-power/evaluation`
 *     serve the real published engine-measured readings from `circuit-lab`, zero mocked evaluation JSON).
 *   - Creates the `spider-18` example product and opens it in real Chromium at
 *     BOTH `1440x900` desktop AND `412x915` phone.
 *   - Proves day-one Electrical reads `holds` (`data-stage="holds"`, `data-example-solve="1"`)
 *     explicitly stating `example's solve (not yours)` with Circuit Lab's measured `REG1 5.00 V`
 *     and `17.5 min`, keeping `Open in Circuit Lab` as the single poster button (9 buttons total).
 *   - Clicks `Open in Circuit Lab` to create and solve the person's own copy (`circ-1`), binds it,
 *     and verifies Electrical transitions to the person's own solve (`data-example-solve="0"`,
 *     `holds · run 1 of spider-18 power`, button `Close the phase`).
 *   - Verifies an unevaluated starter example (`led-switch`) stays `drafted` (never invents `holds`).
 *   - Enforces zero console errors, zero page errors, zero horizontal overflow, and >= 44px controls.
 *
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const Module = require('node:module');
const here = path.dirname(fileURLToPath(import.meta.url));
const dsPkg = path.resolve(here, '..');
const repoRoot = path.resolve(dsPkg, '..');
const clPkg = path.join(repoRoot, 'circuit-lab');
const toolchainRequire = createRequire(path.join(repoRoot, 'scripts/toolchain/package.json'));
const express = toolchainRequire('express');
const { chromium } = toolchainRequire('playwright');

process.env.OSHAL_CORE_ROOT = path.join(repoRoot, 'scripts/toolchain');
const harness = require('./routes.harness.js');

const SUB = 'b4-browser-person';

/** Load the real compiled circuit-lab router with minimal logger/db shims. */
function loadCircuitLabRoutes() {
  const origLoad = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request === 'express') return express;
    if (request === '@/shared/logger') return { createChildLogger: () => ({ debug() {}, info() {}, warn() {}, error() {} }) };
    if (request === '@/shared/services/database') return { buildOwnerRlsPolicyStatements: () => [], runRuntimeSchemaBootstrap: async () => {} };
    return origLoad.call(this, request, parent, isMain);
  };
  try {
    const mod = require(path.join(clPkg, 'routes/circuit-lab-routes.js'));
    return mod.createCircuitLabRoutes;
  } finally {
    Module._load = origLoad;
  }
}

/** Start a loopback server mounting the real compiled design-studio and circuit-lab routers. */
async function startServer() {
  const { createDesignStudioRoutes, restore } = harness.loadRoutes();
  const createCircuitLabRoutes = loadCircuitLabRoutes();
  const dsPool = harness.fakePool();
  const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ds-b4-e2e-'));
  process.env.DESIGN_STUDIO_DATA_DIR = dataRoot;

  const userDesigns = [];
  const clPool = {
    async query() { return { rows: [], rowCount: 0 }; },
  };
  const clEngine = {
    status: () => ({ address: 'fake://circuit-engine', connected: true, contacted: true, buildHash: 'b4-e2e-hash', lifecycle: { state: 'running' } }),
    refreshStatus: async () => ({ address: 'fake://circuit-engine', connected: true, contacted: true, buildHash: 'b4-e2e-hash', lifecycle: { state: 'running' } }),
  };

  const app = express();
  app.use(express.json({ limit: '2mb' }));
  app.use((req, _res, next) => { req.oidc = { user: { sub: SUB }, isAuthenticated: () => true }; next(); });

  const platformRoot = process.env.OSHAL_PLATFORM_ROOT || '';
  if (platformRoot && fs.existsSync(path.join(platformRoot, 'src/shared/ui'))) {
    app.use('/shared/ui', express.static(path.join(platformRoot, 'src/shared/ui')));
  } else {
    app.get('/shared/ui/css/surface-themes.css', (_req, res) => res.type('text/css').send(''));
    app.get('/shared/ui/js/surface-theme.js', (_req, res) => res.type('application/javascript').send(''));
    app.get('/shared/ui/js/document-handoff.js', (_req, res) => res.type('application/javascript').send(''));
  }
  if (platformRoot && fs.existsSync(path.join(platformRoot, 'src/pages/cockpit/css/themes'))) {
    app.use('/cockpit/css/themes', express.static(path.join(platformRoot, 'src/pages/cockpit/css/themes')));
  }
  app.get('/cockpit/css/themes/:file', (_req, res) => res.type('text/css').send(''));
  app.get('/api/trial/status', (_req, res) => res.json({ active: false }));
  app.get('/favicon.ico', (_req, res) => res.status(204).end());

  app.use('/api/design-studio', createDesignStudioRoutes({ pool: dsPool, appPackageDir: dsPkg }));

  // Intercept user-design listing/creation for this browser session while delegating
  // /examples, /examples/:id/evaluation, /capabilities, and /app to the REAL compiled circuit-lab router.
  app.get('/api/circuit-lab/designs', (_req, res) => res.json({ designs: userDesigns }));
  app.post('/api/circuit-lab/designs', (req, res) => {
    const id = `circ-${userDesigns.length + 1}`;
    const d = {
      design_id: id, title: req.body.title || 'spider-18 power',
      source: req.body.example ? { example: req.body.example } : null,
      parts: [{ id: 'B1' }, { id: 'REG1' }], wires: [], run_count: 1, state: 'solved',
      updated_at: '2026-12-19T00:00:00Z',
      report: {
        readings: [
          { id: 'REG1', type: 'regulator', voltsFinal: 5.0, inDropout: false, overMax: false },
          { id: 'B1', type: 'battery', runtimeHours: 21.8 / 60 },
        ],
        warnings: [],
      },
    };
    userDesigns.push(d);
    res.status(201).json({ design: d, run: { run: 1, report: d.report }, build: { ok: true, ms: 10 } });
  });
  app.get('/api/circuit-lab/app', (req, res) => res.type('html').send(`<title>Circuit Lab</title><p id="cl-opened">${req.originalUrl}</p>`));
  app.use('/api/circuit-lab', createCircuitLabRoutes({ pool: clPool, appPackageDir: clPkg }, { engine: clEngine, engineBuild: 'b4-e2e-hash', dataRoot: path.join(dataRoot, 'cl') }));

  // Minimal sibling endpoints so the full spider product renders cleanly with zero 404/console errors.
  app.get('/api/embodied/physics/status', (_req, res) => res.json({ engine: { connected: true, engine: 'mujoco', version: '3.3.5' }, nodes: [{ nodeId: 'spider-pi', kind: 'hexapod', online: true, engine: 'hexapod-node', version: '0.1.0', tickHz: 50, senses: [{ name: 'lidar', rateHz: 10 }, { name: 'imu', rateHz: 100 }, { name: 'joints', rateHz: 50 }] }] }));
  app.get('/api/embodied/physics/reports', (_req, res) => res.json({ reports: [] }));
  app.get('/api/embodied/build/hexapod', (_req, res) => res.json({ simulated: true, fit: 'spider-18', massBudget: { totalG: 1920, targetG: 2100, withinBudget: true }, joints: [{ joint: 'femur', nm: 1.43, usableNm: 1.47, withinContinuous: true, margin: 1.03 }], printed: [], bought: [], spec: { servoCount: 18 } }));
  app.get('/api/embodied/physics/hexapod/mjcf', (_req, res) => res.type('application/xml').send('<mujoco><option timestep="0.002"/><worldbody/><actuator/></mujoco>'));
  app.get('/api/cad-studio/models', (_req, res) => res.json({ models: [] }));
  app.get('/api/cad-studio/capabilities', (_req, res) => res.json({ engine: { connected: true, contacted: true } }));
  app.get('/api/scan-to-print/printers', (_req, res) => res.json({ printers: [] }));
  app.get('/api/scan-to-print/capabilities', (_req, res) => res.json({ slicerEngine: { connected: true, contacted: true } }));

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  return {
    origin,
    userDesigns,
    close: async () => {
      await new Promise((r) => server.close(r));
      restore();
      fs.rmSync(dataRoot, { recursive: true, force: true });
    },
  };
}

async function runViewport(browser, viewport, label) {
  const srv = await startServer();
  const phone = viewport.width < 600;
  const context = await browser.newContext({ viewport, isMobile: phone, hasTouch: phone });
  const page = await context.newPage();
  const consoleErrors = [];
  const pageErrors = [];
  const failedUrls = [];
  page.on('response', (r) => { if (r.status() >= 400) failedUrls.push(`${r.status()} ${r.url()}`); });
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('pageerror', (e) => pageErrors.push(e.message));

  try {
    // 1. Create the spider-18 example product via the real design-studio API.
    const created = await (await fetch(`${srv.origin}/api/design-studio/projects`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ example: 'spider-18' }),
    })).json();
    const projectId = created.project.id;

    // 2. Open the spider product on day one (no user Circuit Lab designs yet).
    await page.goto(`${srv.origin}/api/design-studio/app#/product/${projectId}`, { waitUntil: 'networkidle' });
    await page.locator('#studio[data-screen="product"][data-ready="1"]').waitFor({ timeout: 10000 });

    assert.equal(await page.locator('#poster-electrical').getAttribute('data-stage'), 'holds');
    assert.equal(await page.locator('#poster-electrical').getAttribute('data-example-solve'), '1');
    assert.equal((await page.locator('#electrical-figure').innerText()).trim(), '5.00 V');
    assert.equal((await page.locator('#electrical-sub').innerText()).trim(), "example's solve, not yours");
    const dayOneLine = (await page.locator('#electrical-stage').innerText()).trim();
    assert.match(dayOneLine, /^holds · example's solve \(not yours\) of Hexapod power \(spider-18\) \(2026-10-30\): REG1 5\.00 V · 17\.5 min at the run's average draw; Open in Circuit Lab makes your copy and solves it$/);
    assert.equal((await page.locator('#act-electrical').innerText()).trim(), 'Open in Circuit Lab');
    assert.equal(await page.locator('.poster .act > *').count(), 9, `${label}: strictly one button per poster`);

    // Check layout metrics at this viewport (44px touch targets on phone, matching design-studio.spec.mjs).
    const overflowDayOne = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.equal(overflowDayOne, 0, `${label}: zero horizontal overflow on day-one spider`);
    if (phone) {
      const shortBtns = await page.locator('.poster .act > *').evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().height < 44).map((e) => e.textContent));
      assert.deepEqual(shortBtns, [], `${label}: every poster action button >= 44px tall on phone`);
    }

    // 3. Click Open in Circuit Lab -> creates & solves the person's own copy, binds it, transitions to Close the phase.
    const [labPage] = await Promise.all([context.waitForEvent('page'), page.click('#act-electrical')]);
    await labPage.waitForURL(/design=circ-1/, { timeout: 10000 });
    await labPage.close();

    await page.goto(`${srv.origin}/api/design-studio/app#/product/${projectId}`, { waitUntil: 'networkidle' });
    await page.locator('#studio[data-screen="product"][data-ready="1"]').waitFor({ timeout: 10000 });
    assert.equal(await page.locator('#poster-electrical').getAttribute('data-stage'), 'holds');
    assert.equal(await page.locator('#poster-electrical').getAttribute('data-example-solve'), '0');
    assert.match((await page.locator('#electrical-stage').innerText()).trim(), /^holds · run 1 of spider-18 power: REG1 5\.00 V · 21\.8 min at the run's average draw$/);
    assert.equal((await page.locator('#act-electrical').innerText()).trim(), 'Close the phase');

    // 4. An unevaluated starter example (`led-switch`) still reads drafted (never invents holds).
    const ledProj = await (await fetch(`${srv.origin}/api/design-studio/projects`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'LED probe', brief: { what: 'A switched indicator LED', requirements: ['9 V battery with a red LED'] } }),
    })).json();
    await fetch(`${srv.origin}/api/design-studio/projects/${ledProj.project.id}/bind`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phase: 'electrical', artifact: { engine: 'circuit-lab', kind: 'example', example: 'led-switch' } }),
    });
    await page.goto(`${srv.origin}/api/design-studio/app#/product/${ledProj.project.id}`, { waitUntil: 'networkidle' });
    await page.locator('#studio[data-screen="product"][data-ready="1"]').waitFor({ timeout: 10000 });
    assert.equal(await page.locator('#poster-electrical').getAttribute('data-stage'), 'drafted');
    assert.equal(await page.locator('#poster-electrical').getAttribute('data-example-solve'), '0');
    assert.match((await page.locator('#electrical-stage').innerText()).trim(), /^drafted · the Switched LED example is in the lab/);

    // Expected 404s are strictly fresh-product /print-set and /mechanism probes; zero Circuit Lab / asset 404s and zero JS console/page errors.
    const unexpectedHttp = failedUrls.filter((u) => !/^404 .*\/api\/design-studio\/projects\/[^/]+\/(?:print-set|mechanism)$/.test(u));
    assert.deepEqual(unexpectedHttp, [], `${label}: zero unexpected HTTP >=400 errors (including zero Circuit Lab 404s)`);
    const non404Console = consoleErrors.filter((m) => m !== 'Failed to load resource: the server responded with a status of 404 (Not Found)');
    assert.deepEqual(non404Console, [], `${label}: zero non-404 console errors`);
    assert.deepEqual(pageErrors, [], `${label}: zero page errors`);
  } finally {
    await context.close();
    await srv.close();
  }
}

test('Design Studio B4 E2E over real compiled design-studio + circuit-lab routers at 1440x900 desktop and 412x915 phone', async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    await runViewport(browser, { width: 1440, height: 900 }, 'desktop 1440x900');
    await runViewport(browser, { width: 412, height: 915 }, 'phone 412x915');
  } finally {
    await browser.close();
  }
});
