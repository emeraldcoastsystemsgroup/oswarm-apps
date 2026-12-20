'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');

const PKG = path.resolve(__dirname, '..');
const TOOLCHAIN = process.env.STORE_CI_TOOLCHAIN || path.join(PKG, '..', 'scripts', 'toolchain', 'node_modules');
const express = require(path.join(TOOLCHAIN, 'express'));
const { chromium } = require(path.join(TOOLCHAIN, 'playwright'));
const engine = require('../routes/engine');

const PLAN_ID = '00000000-0000-4000-8000-00000000b601';

/** Serve Drone Relay backed by the real compiled engine + a parent cockpit harness for postMessage handoffs. */
async function serve() {
  const spec = engine.validateSpec({ title: 'East ridge relay', transport: 'esp-now', path: [{ x: 0, y: 0, z: 0 }, { x: 600, y: 0, z: 0 }], fleetSize: 6 });
  const sized = engine.planChain(spec);
  const roster = [...sized.mobileSlots.map((_, i) => `r${i + 1}`), 'tip'];
  const saved = { plan_id: PLAN_ID, title: spec.title, spec, plan: sized, roster, designUrl: `/api/drone-relay/plans/${PLAN_ID}/design.md`, last_sim: null, last_metrics: null, updated_at: new Date().toISOString() };
  const app = express();
  app.use(express.json());
  app.get('/host', (_req, res) => res.type('html').send(`<!doctype html><html><body style="margin:0"><iframe id="f" src="/api/drone-relay/app" style="width:100vw;height:100vh;border:0"></iframe><script>
    window.__requests = [];
    window.addEventListener('message', (ev) => {
      if (ev.data && ev.data.type === 'oshal:request-app-context') {
        window.__requests.push(ev.data);
        ev.source.postMessage({ type: 'oshal:app-context-result', requestId: ev.data.requestId, ok: true }, ev.origin);
      }
    });
    window.__deliverCorridor = (title, corridor) => {
      const f = document.getElementById('f');
      f.contentWindow.postMessage({ type: 'oshal:app-context', sourceApp: 'drone', targetApp: 'drone-relay', action: 'plan-corridor', contextType: 'relay-corridor', version: 1, expiresAt: Date.now() + 60000, context: { title, corridor: JSON.stringify(corridor) } }, window.location.origin);
    };
  </script></body></html>`));
  app.get('/api/drone-relay/app', (_req, res) => res.sendFile(path.join(PKG, 'tools', 'drone-relay.html')));
  app.get('/api/drone-relay/assets/drone-relay.js', (_req, res) => res.sendFile(path.join(PKG, 'tools', 'drone-relay.js')));
  app.get('/api/drone-relay/capabilities', (_req, res) => res.json({ app: 'drone-relay', transports: engine.TRANSPORTS, controlChannels: ['in-band'] }));
  app.get('/api/drone-relay/plans', (_req, res) => res.json({ plans: [saved] }));
  app.get(`/api/drone-relay/plans/${PLAN_ID}`, (_req, res) => res.json({ plan: saved }));
  app.post('/api/drone-relay/plan-preview', (req, res) => { const s = engine.validateSpec(req.body); res.json({ spec: s, sized: engine.planChain(s) }); });
  app.post(`/api/drone-relay/plans/${PLAN_ID}/fleet-mission`, (req, res) => {
    try { res.json({ ...engine.formationDraft(saved.spec, saved.plan, req.body.home, req.body.drones), target: 'drone', executes: false }); }
    catch (err) { res.status(400).json({ error: 'invalid_input', field: err.field, message: err.message }); }
  });
  app.get('/api/drone-relay/transports', (req, res) => res.json({ budgets: engine.compareTransports(Number(req.query.distanceM) || 200, 10, 2.2) }));
  app.get('/cockpit/js/app-workflows.js', (_req, res) => res.type('js').send('export async function mountConnectedActions() {}'));
  app.get(/^\/shared\/.*\.js$/, (_req, res) => res.type('js').send(''));
  app.get(/^\/shared\/.*\.css$/, (_req, res) => res.type('css').send(''));
  app.use((_req, res) => res.status(404).json({}));
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  return { server, base: `http://127.0.0.1:${server.address().port}` };
}

test('desktop 1440x900: Draft in Drone Ops builds real formationDraft, sends send-fleet-draft offer, and receives cockpit plan-corridor handoff', async (t) => {
  const { server, base } = await serve();
  const browser = await chromium.launch();
  t.after(async () => { await browser.close(); await new Promise((r) => server.close(r)); });
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${base}/host`);
  const frame = page.frameLocator('#f');
  await frame.locator('#draft-drone-ops:not([disabled])').waitFor();

  // B6: open Draft in Drone Ops panel, verify real formationDraft rows, remap r1/tip, and send to cockpit.
  await frame.locator('#draft-drone-ops').click();
  await frame.locator('#fleet-draft-panel:not([hidden])').waitFor();
  await frame.locator('#fd-table:not([hidden])').waitFor();
  assert.match(await frame.locator('#fd-summary').textContent(), /executes: false/);
  await frame.locator('#fd-drones').fill('r1=alpha, tip=bravo');
  await frame.locator('#fd-build').click();
  await frame.locator('#fd-body', { hasText: 'alpha' }).waitFor();
  assert.match(await frame.locator('#fd-body').textContent(), /alpha/);
  assert.match(await frame.locator('#fd-body').textContent(), /bravo/);
  await frame.locator('#fd-send').click();
  await frame.locator('#fd-handoff-status', { hasText: 'Draft handed to Drone Ops' }).waitFor();
  const reqs = await page.evaluate(() => window.__requests);
  assert.equal(reqs.length, 1);
  assert.deepEqual([reqs[0].app, reqs[0].offer], ['drone-relay', 'send-fleet-draft']);
  assert.ok(reqs[0].context.draft.length <= 2000, `draft payload <= 2000 bytes (${reqs[0].context.draft.length})`);
  const parsedDraft = JSON.parse(reqs[0].context.draft);
  assert.ok(parsedDraft.assignments.some((a) => a.droneId === 'alpha'));
  assert.ok(parsedDraft.assignments.some((a) => a.droneId === 'bravo'));
  assert.ok(parsedDraft.assignments.every((a) => a.plan.rtlAfterMission === true));

  // B4: deliver a 2-leg corridor from Drone Ops via cockpit oshal:app-context and verify live sizing.
  await page.evaluate(() => window.__deliverCorridor('Map drawn ridge', [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 300 }]));
  await frame.locator('#f-legs input[data-leg-idx="1"][data-leg-key="y"]').waitFor();
  await frame.locator('#plan-heading', { hasText: 'Map drawn ridge' }).waitFor();
  assert.match(await frame.locator('#plan-heading').textContent(), /Map drawn ridge/);
  assert.match(await frame.locator('#plan-facts').textContent(), /L1 400 m.*L2 300 m/);
  assert.deepEqual(errors, []);
});

test('phone 412x915: Draft in Drone Ops panel meets >= 44px touch targets, >= 16px inputs, and zero horizontal overflow', async (t) => {
  const { server, base } = await serve();
  const browser = await chromium.launch();
  t.after(async () => { await browser.close(); await new Promise((r) => server.close(r)); });
  const page = await (await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${base}/api/drone-relay/app`);
  await page.locator('#draft-drone-ops:not([disabled])').waitFor();
  await page.locator('#draft-drone-ops').tap();
  await page.locator('#fleet-draft-panel:not([hidden])').waitFor();
  await page.locator('#fd-table:not([hidden])').waitFor();
  await page.locator('#fd-send').tap();
  await page.locator('#fd-handoff-status a.btn-link').waitFor();
  const metrics = await page.evaluate(() => {
    const panel = document.getElementById('fleet-draft-panel');
    const items = [...panel.querySelectorAll('button, input, a.btn-link')].map((el) => {
      const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
      return { tag: el.tagName, id: el.id || el.className, h: Math.round(r.height), font: parseFloat(cs.fontSize) };
    });
    return { items, scrollW: document.documentElement.scrollWidth, clientW: document.documentElement.clientWidth };
  });
  assert.ok(metrics.scrollW <= metrics.clientW + 1, `zero phone overflow (${metrics.scrollW} <= ${metrics.clientW})`);
  for (const item of metrics.items) {
    assert.ok(item.h >= 44, `${item.tag}#${item.id} height >= 44px (${item.h})`);
    if (item.tag === 'INPUT') assert.ok(item.font >= 16, `input#${item.id} font >= 16px (${item.font})`);
  }
  await page.locator('#fd-close').tap();
  assert.equal(await page.locator('#fleet-draft-panel').isVisible(), false, 'Close hides #fleet-draft-panel');
  assert.deepEqual(errors, []);
});
