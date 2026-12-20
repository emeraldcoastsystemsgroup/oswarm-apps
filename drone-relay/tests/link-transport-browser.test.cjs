'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');

const PKG = path.resolve(__dirname, '..');
const TOOLCHAIN = process.env.STORE_CI_TOOLCHAIN || path.join(PKG, '..', 'scripts', 'toolchain', 'node_modules');
const express = require(path.join(TOOLCHAIN, 'express'));
const { chromium } = require(path.join(TOOLCHAIN, 'playwright'));
const engine = require('../routes/engine');

async function serve() {
  const app = express();
  app.use(express.json());
  app.get('/api/drone-relay/app', (_req, res) => res.sendFile(path.join(PKG, 'tools', 'drone-relay.html')));
  app.get('/api/drone-relay/assets/drone-relay.js', (_req, res) => res.sendFile(path.join(PKG, 'tools', 'drone-relay.js')));
  app.get('/api/drone-relay/capabilities', (_req, res) => res.json({
    app: 'drone-relay',
    transports: engine.TRANSPORTS,
    controlChannels: ['in-band'],
    dualRadio: { radiosPerRelay: engine.RADIOS_PER_RELAY, factors: engine.DUAL_RADIO_FACTORS },
    linkTransport: engine.LINK_TRANSPORT_META,
  }));
  app.get('/api/drone-relay/plans', (_req, res) => res.json({ plans: [] }));
  app.post('/api/drone-relay/plan-preview', (req, res) => {
    const spec = engine.validateSpec(req.body);
    res.json({ spec, sized: engine.planChain(spec) });
  });
  app.post('/api/drone-relay/probe-compare', (req, res) => {
    try {
      const comparison = engine.compareProbeToBudget(req.body || {});
      res.json({ transport: engine.findTransport(comparison.transportId), comparison });
    } catch (err) {
      res.status(400).json({ error: 'invalid_input', field: err.field, message: err.message });
    }
  });
  app.get('/api/drone-relay/transports', (req, res) => res.json({ budgets: engine.compareTransports(Number(req.query.distanceM) || 200, 10, 2.2) }));
  app.get('/cockpit/js/app-workflows.js', (_req, res) => res.type('js').send('export async function mountConnectedActions() {}'));
  app.get(/^\/shared\/.*\.js$/, (_req, res) => res.type('js').send(''));
  app.get(/^\/shared\/.*\.css$/, (_req, res) => res.type('css').send(''));
  app.use((_req, res) => res.status(404).json({}));
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  return { server, base: `http://127.0.0.1:${server.address().port}` };
}

for (const [label, viewport, isMobile] of [
  ['desktop 1440x900', { width: 1440, height: 900 }, false],
  ['phone 412x915', { width: 412, height: 915 }, true],
]) {
  test(`${label}: B2 bench link probe comparison renders delta dB, implied exponent, >= 44px phone controls, and zero overflow`, async (t) => {
    const { server, base } = await serve();
    const browser = await chromium.launch({ headless: true });
    t.after(async () => { await browser.close(); await new Promise((r) => server.close(r)); });
    const ctx = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

    await page.goto(`${base}/api/drone-relay/app`);
    await page.locator('#f-transport option').first().waitFor({ state: 'attached' });
    await page.locator('#preview-plan').click();
    await page.locator('#probe-compare-panel').waitFor({ state: 'visible' });
    assert.match(await page.locator('#probe-adapter-note').textContent(), /esp-now-serial.*250 B frame/);

    await page.locator('#p-distance').fill('150');
    await page.locator('#p-rssi').fill('-72');
    await page.locator('#probe-compare').click();
    await page.locator('#probe-result:not([hidden])').waitFor({ state: 'visible' });
    const dlText = await page.locator('#probe-result').textContent();
    assert.match(dlText, /-72 dBm vs/);
    assert.match(dlText, /14 dB/);
    assert.match(await page.locator('#probe-note').textContent(), /datasheet-based until physical hardware bench/i);

    if (isMobile) {
      const heights = await page.evaluate(() => ['#p-distance', '#p-rssi', '#p-loss', '#probe-compare'].map((sel) => ({
        sel, h: Math.round(document.querySelector(sel).getBoundingClientRect().height),
      })));
      for (const item of heights) assert.ok(item.h >= 44, `${item.sel} >= 44px on phone (got ${item.h})`);
    }
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
    assert.equal(overflow, true, `${label}: zero horizontal overflow`);
    assert.deepEqual(errors, []);
  });
}
