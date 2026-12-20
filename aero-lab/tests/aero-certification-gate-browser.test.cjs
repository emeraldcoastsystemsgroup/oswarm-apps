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

function loadBuildCert() {
  const orig = Module._load;
  Module._load = function patched(request, parent, isMain) {
    if (request === 'express') return express;
    return orig.call(this, request, parent, isMain);
  };
  try {
    delete require.cache[require.resolve(path.join(PKG, 'routes/build-certification.js'))];
    return require(path.join(PKG, 'routes/build-certification.js'));
  } finally {
    Module._load = orig;
  }
}

async function startFixture() {
  const { createCertificationRoutes } = loadBuildCert();
  const app = express();
  app.use(express.json());
  app.get('/favicon.ico', (_req, res) => res.status(204).end());
  app.get('/api/aero-lab/app', (_req, res) => res.type('html').send(fs.readFileSync(path.join(TOOLS_DIR, 'aero-lab.html'), 'utf8')));
  app.get('/api/aero-lab/geometry.js', (_req, res) => res.type('application/javascript').send(fs.readFileSync(path.join(TOOLS_DIR, 'aero-lab-geometry.js'), 'utf8')));
  app.get('/api/aero-lab/app.js', (_req, res) => res.type('application/javascript').send(fs.readFileSync(path.join(TOOLS_DIR, 'aero-lab.js'), 'utf8')));
  app.get('/api/aero-lab/cert-ui.js', (_req, res) => res.type('application/javascript').send(fs.readFileSync(path.join(TOOLS_DIR, 'aero-cert-ui.js'), 'utf8')));
  app.get('/api/aero-lab/capabilities', (_req, res) => res.json({ engine: { present: true, transport: 'local', version: 'test' }, capabilities: { hybrid: true, certify: true }, bounds: null }));
  app.get('/api/aero-lab/vehicles', (_req, res) => res.json({ vehicles: [] }));
  app.get('/api/aero-lab/draft', (_req, res) => res.json({ draft: null }));
  app.get('/cockpit/js/app-workflows.js', (_req, res) => res.type('application/javascript').send('export async function mountConnectedActions() {}'));
  app.get('/shared/ui/js/jarvis-chat-frame.js', (_req, res) => res.type('application/javascript').send('export function mountJarvisChat() { return null; }'));
  app.use('/api/aero-lab', createCertificationRoutes({
    adapter: {
      async request(cmd) {
        if (cmd === 'certify') {
          return {
            schema: 'aero-lab.reference-certification/1',
            fingerprint: '7cb4ddce5d711136',
            presets: [
              { key: 'tier1', name: 'Tier-1 Baseline', outcome: 'fail', reasons: ['negative_airframe_mass'] },
              { key: 'hybrid80', name: 'Hybrid f=0.80', outcome: 'fail', reasons: ['negative_airframe_mass'] },
              { key: 'fixedwing', name: 'Fixed-Wing', outcome: 'fail', reasons: ['soc_not_persistent'] },
              { key: 'r7winner', name: 'Search Winner (R7)', outcome: 'fail', reasons: ['param_out_of_bounds'] },
            ],
          };
        }
        throw new Error('unexpected cmd ' + cmd);
      },
    },
    engineErrorTo: (res, err) => res.status(503).json({ error: String(err) }),
  }));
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
  test(`${label}: Aero Lab real-chain certification & physical build gate run cleanly with >= 44px phone taps`, { timeout: 60000 }, async (t) => {
    const fixture = await startFixture();
    const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
    t.after(async () => { await context.close(); await fixture.close(); });

    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

    await page.goto(`${fixture.base}/api/aero-lab/app#view=vehicle`, { waitUntil: 'load' });
    await page.locator('#certSection').waitFor({ state: 'visible' });

    // Run real-chain preset certification
    await page.locator('#btnRunCertify').click();
    await page.locator('#certResults [data-cert-preset="r7winner"]').waitFor();
    const certText = await page.locator('#certResults').textContent();
    assert.match(certText, /negative_airframe_mass/);
    assert.match(certText, /soc_not_persistent/);
    assert.match(certText, /param_out_of_bounds/);

    // Default purity=0.80 (party helium) fails physical build gate
    await page.locator('#btnCheckBuildCert').click();
    await page.locator('#buildCertVerdict[data-build-certified="false"]').waitFor();
    assert.match(await page.locator('#buildCertVerdict').textContent(), /helium_purity_below_minimum/);

    // Welding-grade helium (0.99995) reconciles all 4 classes -> CERTIFIED
    await page.locator('#bcPurity').fill('0.99995');
    await page.locator('#btnCheckBuildCert').click();
    await page.locator('#buildCertVerdict[data-build-certified="true"]').waitFor();
    assert.match(await page.locator('#buildCertVerdict').textContent(), /CERTIFIED/);

    if (isMobile) {
      const checks = await page.evaluate(() => {
        const ids = ['btnRunCertify', 'btnCheckBuildCert', 'bcRelief', 'bcPurity', 'bcMassDeltaG'];
        const heights = ids.map((id) => ({ id, h: document.getElementById(id).getBoundingClientRect().height }));
        const inputFont = parseFloat(getComputedStyle(document.getElementById('bcPurity')).fontSize);
        const overflow = document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1;
        return { heights, inputFont, overflow };
      });
      for (const h of checks.heights) assert.ok(h.h >= 44, `${h.id} height ${h.h} < 44px`);
      assert.ok(checks.inputFont >= 16, `phone input font ${checks.inputFont} < 16px`);
      assert.equal(checks.overflow, true, 'zero phone horizontal overflow');
    } else {
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
      assert.equal(overflow, true, 'zero desktop horizontal overflow');
    }
    assert.deepEqual(errors, []);
  });
}
