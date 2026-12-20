'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');

const PKG = path.resolve(__dirname, '..');
const TOOLCHAIN = process.env.STORE_CI_TOOLCHAIN || path.join(PKG, '..', 'scripts', 'toolchain', 'node_modules');
const express = require(path.join(TOOLCHAIN, 'express'));
const { chromium } = require(path.join(TOOLCHAIN, 'playwright'));
const engine = require('../routes/engine');

/** Serve Drone Relay over the real compiled engine without mocks. */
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
  }));
  app.get('/api/drone-relay/plans', (_req, res) => res.json({ plans: [] }));
  app.post('/api/drone-relay/plan-preview', (req, res) => {
    try {
      const spec = engine.validateSpec(req.body);
      res.json({ spec, sized: engine.planChain(spec) });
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

test('desktop 1440x900: #f-radios dual-radio preview boosts throughput and warns honestly that factor is unmeasured', async (t) => {
  const { server, base } = await serve();
  const browser = await chromium.launch();
  t.after(async () => { await browser.close(); await new Promise((r) => server.close(r)); });
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

  await page.goto(`${base}/api/drone-relay/app`);
  await page.locator('#f-transport option').first().waitFor({ state: 'attached' });
  await page.locator('#f-kbps').fill('150');
  await page.locator('#preview-plan').click();
  await page.locator('#plan-panel:not([hidden])').waitFor();
  assert.match(await page.locator('#plan-facts').textContent(), /50\.0 kbps end to end/);
  assert.match(await page.locator('#plan-notes').textContent(), /Not feasible/);

  await page.locator('#f-radios').selectOption('2');
  await page.locator('#preview-plan').click();
  await page.locator('#plan-facts', { hasText: '212.5 kbps' }).waitFor();
  const factsText = await page.locator('#plan-facts').textContent();
  assert.match(factsText, /212\.5 kbps end to end/);
  assert.match(factsText, /2 radios\/relay/);
  assert.match(factsText, /unmeasured/i);
  const notesText = await page.locator('#plan-notes').textContent();
  assert.match(notesText, /Feasible\./);
  assert.match(notesText, /bench-measured|bench test/i);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
  assert.equal(overflow, true, 'zero horizontal overflow at 1440x900');
  assert.deepEqual(errors, []);
});

test('phone 412x915: #f-radios meets >= 44px height and >= 16px font with zero overflow', async (t) => {
  const { server, base } = await serve();
  const browser = await chromium.launch();
  t.after(async () => { await browser.close(); await new Promise((r) => server.close(r)); });
  const page = await (await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

  await page.goto(`${base}/api/drone-relay/app`);
  await page.locator('#f-transport option').first().waitFor({ state: 'attached' });
  await page.locator('#f-radios').selectOption('2');
  await page.locator('#preview-plan').tap();
  await page.locator('#plan-facts', { hasText: '212.5 kbps' }).waitFor();

  const metrics = await page.evaluate(() => {
    const sel = document.getElementById('f-radios');
    const r = sel.getBoundingClientRect();
    const cs = getComputedStyle(sel);
    return {
      h: Math.round(r.height),
      font: parseFloat(cs.fontSize),
      scrollW: document.documentElement.scrollWidth,
      clientW: document.documentElement.clientWidth,
    };
  });
  assert.ok(metrics.h >= 44, `#f-radios height >= 44px (${metrics.h})`);
  assert.ok(metrics.font >= 16, `#f-radios font >= 16px (${metrics.font})`);
  assert.ok(metrics.scrollW <= metrics.clientW + 1, `zero phone overflow (${metrics.scrollW} <= ${metrics.clientW})`);
  assert.deepEqual(errors, []);
});
