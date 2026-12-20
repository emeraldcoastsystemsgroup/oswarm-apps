'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const Module = require('node:module');
const path = require('node:path');
const { after, before, test } = require('node:test');

const PKG = path.resolve(__dirname, '..');
const TOOLS_DIR = path.join(PKG, 'tools');
const TOOLCHAIN = process.env.STORE_CI_TOOLCHAIN || path.join(PKG, '..', 'scripts', 'toolchain', 'node_modules');
const express = require(path.join(TOOLCHAIN, 'express'));
const { chromium } = require(path.join(TOOLCHAIN, 'playwright'));

function loadVehicleModules() {
  const orig = Module._load;
  Module._load = function patched(req, parent, isMain) {
    if (req === '@/shared/logger') return { createChildLogger: () => ({ debug() {}, info() {}, warn() {}, error() {} }) };
    if (req === 'express') return express;
    return orig.call(this, req, parent, isMain);
  };
  try {
    return {
      vehicle: require(path.join(PKG, 'routes/engine/vehicle/index.js')),
      wave: require(path.join(PKG, 'routes/engine/wave/index.js')),
      routes: require(path.join(PKG, 'routes/vehicle-routes.js')),
    };
  } finally {
    Module._load = orig;
  }
}

async function startFixture() {
  const { vehicle, wave, routes } = loadVehicleModules();
  const seed = vehicle.explorerSeed();
  const vid = '11111111-1111-4111-8111-111111111111';
  const evalSeawater = vehicle.evaluateExplorer(seed.designVector, wave.mediumById('seawater'));
  const vehicleRow = {
    vehicle_id: vid, owner_sub: 'alice', kind: 'wave-explorer', name: seed.name,
    design_vector: seed.designVector, provenance: seed.provenance,
    created_at: '2026-12-19T00:00:00Z', updated_at: '2026-12-19T00:00:00Z',
  };
  const runRow = {
    run_id: '22222222-2222-4222-8222-222222222222', vehicle_id: vid, owner_sub: 'alice',
    sequence: 1, medium_id: 'seawater', plant: vehicle.EVALUATION_PLANT,
    vector_fingerprint: vehicle.designVectorFingerprint(seed.designVector),
    engine_fingerprints: { package: 'ocean-lab', packageVersion: '1.4.2', routesBuildHash: 'a'.repeat(64), engine: { id: 'wave-propulsion', version: '1.0.0' } },
    result: { figures: evalSeawater.figures },
    created_at: '2026-12-19T00:00:00Z',
  };
  const pool = {
    async query(sql, params) {
      if (sql.includes('FROM ocean_lab_vehicle ') && sql.includes('vehicle_id = $2')) {
        return { rows: params[0] === 'alice' && params[1] === vid ? [vehicleRow] : [] };
      }
      if (sql.includes('FROM ocean_lab_vehicle ')) return { rows: params[0] === 'alice' ? [vehicleRow] : [] };
      if (sql.includes('FROM ocean_lab_vehicle_run')) return { rows: [runRow] };
      if (sql.includes('FROM ocean_lab_vehicle_limit')) return { rows: [] };
      return { rows: [] };
    },
  };

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.oshalCallerSub = 'alice'; next(); });
  app.get('/favicon.ico', (_req, res) => res.status(204).end());
  app.get('/api/ocean-lab/explorer', (_req, res) => res.type('html').send(fs.readFileSync(path.join(TOOLS_DIR, 'explorer.html'), 'utf8')));
  app.get('/api/ocean-lab/assets/:file', (req, res) => res.type('application/javascript').send(fs.readFileSync(path.join(TOOLS_DIR, path.basename(req.params.file)), 'utf8')));
  app.use('/api/ocean-lab/vehicles', routes.createVehicleRoutes({ pool, packageDir: PKG }));
  app.use((req, res) => {
    if (req.path.endsWith('.css')) return res.type('text/css').send('');
    if (req.path.endsWith('.js')) return res.type('application/javascript').send('');
    return res.status(200).json({});
  });

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    base: `http://127.0.0.1:${server.address().port}`,
    close: async () => { await new Promise((resolve) => server.close(resolve)); },
  };
}

let browser;
before(async () => { browser = await chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

for (const [label, viewport, isMobile] of [
  ['desktop 1440x900', { width: 1440, height: 900 }, false],
  ['phone 412x915', { width: 412, height: 915 }, true],
]) {
  test(`${label}: Explorer measured-mass displacement check transitions OPEN -> GREEN -> RED cleanly`, { timeout: 60000 }, async (t) => {
    const fixture = await startFixture();
    const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
    t.after(async () => { await context.close(); await fixture.close(); });

    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

    await page.goto(`${fixture.base}/api/ocean-lab/explorer`, { waitUntil: 'load' });
    await page.locator('#tab-parts').click();
    await page.locator('#displacement-check-card').waitFor({ state: 'visible' });
    await page.locator('#disp-check-rows [data-disp-row="battery"]').waitFor();

    // Empty inputs stay OPEN
    await page.locator('#disp-run-check').click();
    await page.locator('#disp-verdict[data-disp-status="open"]').waitFor();

    // Load example weighed set -> closes GREEN with derived lead ballast
    await page.locator('#disp-load-example').click();
    await page.locator('#disp-run-check').click();
    await page.locator('#disp-verdict[data-disp-status="green"]').waitFor();
    const greenText = await page.locator('#disp-verdict').textContent();
    assert.match(greenText, /Derived lead ballast/);
    assert.match(greenText, /Reserve buoyancy/);

    // Overload battery to 35000 g -> RED (it sinks)
    await page.locator('[data-disp-mass="battery"]').fill('35000');
    await page.locator('#disp-run-check').click();
    await page.locator('#disp-verdict[data-disp-status="red"]').waitFor();
    assert.match(await page.locator('#disp-verdict').textContent(), /it sinks/i);

    if (isMobile) {
      const checks = await page.evaluate(() => {
        const ids = ['disp-load-example', 'disp-run-check'];
        const heights = ids.map((id) => ({ id, h: document.getElementById(id).getBoundingClientRect().height }));
        const inputEl = document.querySelector('[data-disp-mass="battery"]');
        const inputFont = parseFloat(getComputedStyle(inputEl).fontSize);
        const inputH = inputEl.getBoundingClientRect().height;
        const overflow = document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1;
        return { heights, inputFont, inputH, overflow };
      });
      for (const h of checks.heights) assert.ok(h.h >= 44, `${h.id} height ${h.h} < 44px`);
      assert.ok(checks.inputH >= 44, `phone input height ${checks.inputH} < 44px`);
      assert.ok(checks.inputFont >= 16, `phone input font ${checks.inputFont} < 16px`);
      assert.equal(checks.overflow, true, 'zero phone horizontal overflow');
    } else {
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
      assert.equal(overflow, true, 'zero desktop horizontal overflow');
    }
    assert.deepEqual(errors, []);
  });
}
