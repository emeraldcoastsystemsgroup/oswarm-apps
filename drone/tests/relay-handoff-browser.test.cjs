'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');

const PKG = path.resolve(__dirname, '..');
const TOOLCHAIN = process.env.STORE_CI_TOOLCHAIN || path.join(PKG, '..', 'scripts', 'toolchain', 'node_modules');
const express = require(path.join(TOOLCHAIN, 'express'));
const { chromium } = require(path.join(TOOLCHAIN, 'playwright'));

const HOME = { lat: 30.4, lon: -86.6, alt: 0 };
const FLEET = ['alpha', 'bravo'].map((id) => ({
  droneId: id, kind: 'sim', online: true, remote: false,
  telemetry: { status: 'disarmed', position: { ...HOME }, home: HOME, groundSpeedMps: 0, distanceFromHomeM: 0, headingDeg: 0, batteryPct: 94, odometerM: 0, flightTimeS: 0, rotorRpm: 0, failsafe: null, mission: null, camera: null },
}));
const SAMPLE_DRAFT = {
  name: 'East run — relay formation',
  assignments: [
    { droneId: 'r1', plan: { name: 'r1 at 200 m', waypoints: [{ lat: 30.4, lon: -86.59792, alt: 40, holdSeconds: 180 }], speedMps: 10, rtlAfterMission: true } },
    { droneId: 'tip', plan: { name: 'tip at 400 m', waypoints: [{ lat: 30.4, lon: -86.59584, alt: 30, holdSeconds: 120 }], speedMps: 10, rtlAfterMission: true } },
  ],
};

/** Host a local Drone Ops server plus a lightweight parent cockpit harness for postMessage handoffs. */
async function serve() {
  const app = express();
  app.use(express.json());
  const state = { missions: [], posts: [], executes: [] };
  app.get('/host', (_req, res) => res.type('html').send(`<!doctype html><html><body style="margin:0"><iframe id="f" src="/api/drone/app" style="width:100vw;height:100vh;border:0"></iframe><script>
    window.__requests = [];
    window.addEventListener('message', (ev) => {
      if (ev.data && ev.data.type === 'oshal:request-app-context') {
        window.__requests.push(ev.data);
        ev.source.postMessage({ type: 'oshal:app-context-result', requestId: ev.data.requestId, ok: true }, ev.origin);
      }
    });
    window.__deliverDraft = (draft) => {
      const f = document.getElementById('f');
      f.contentWindow.postMessage({ type: 'oshal:app-context', sourceApp: 'drone-relay', targetApp: 'drone', action: 'receive-fleet-draft', contextType: 'fleet-mission-draft', version: 1, expiresAt: Date.now() + 60000, context: { title: draft.name, draft: JSON.stringify(draft) } }, window.location.origin);
    };
  </script></body></html>`));
  app.get('/api/drone/app', (_req, res) => res.sendFile(path.join(PKG, 'tools', 'drone-ops.html')));
  app.get('/api/drone/fleet', (_req, res) => res.json({ fleet: FLEET, fence: { maxRadiusM: 500, minAltM: 2, maxAltM: 120 } }));
  app.get('/api/drone/missions', (_req, res) => res.json({ missions: state.missions }));
  app.post('/api/drone/missions', (req, res) => {
    state.posts.push(req.body);
    const saved = { mission_id: 'm-' + (state.missions.length + 1), name: req.body.name, plan: { name: req.body.name, assignments: req.body.assignments }, status: req.body.status || 'ready', source: req.body.source || 'manual' };
    state.missions.unshift(saved);
    res.json({ mission: saved });
  });
  app.post('/api/drone/missions/:id/execute', (req, res) => { state.executes.push(req.params.id); res.status(500).json({ error: 'unexpected execute' }); });
  app.get('/api/drone/fleet/patterns', (_req, res) => res.json({ patterns: [] }));
  app.get('/api/drone/show/status', (_req, res) => res.json({ active: false, phase: 'idle' }));
  app.get(/^\/api\/drone\/fleet\/[^/]+\/.*/, (_req, res) => res.json({ events: [], captures: [] }));
  app.get('/cockpit/js/app-workflows.js', (_req, res) => res.type('js').send('export async function mountConnectedActions() {}'));
  app.get(/^\/shared\/.*\.js$/, (_req, res) => res.type('js').send(''));
  app.get(/^\/shared\/.*\.css$/, (_req, res) => res.type('css').send(''));
  app.use((_req, res) => res.status(404).type('text').send(''));
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  return { server, state, base: `http://127.0.0.1:${server.address().port}` };
}

test('desktop 1440x900: cockpit receive-fleet-draft saves as draft without executing, and drawn map waypoints offer corridor to Drone Relay', async (t) => {
  const { server, state, base } = await serve();
  const browser = await chromium.launch();
  t.after(async () => { await browser.close(); await new Promise((r) => server.close(r)); });
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${base}/host`);
  const frame = page.frameLocator('#f');
  await frame.locator('#statusPill').waitFor();
  await page.waitForFunction(() => { const f = document.getElementById('f'); return f && f.contentDocument && f.contentDocument.getElementById('statusPill').textContent.includes('ALPHA'); });

  // B6: deliver formation draft from parent cockpit, remap roster ids to alpha/bravo, save as draft (never execute).
  await page.evaluate((draft) => window.__deliverDraft(draft), SAMPLE_DRAFT);
  await frame.locator('#relayDraftCard:not([hidden])').waitFor();
  await frame.locator('#relayDraftList input[data-relay-assign="0"]').fill('alpha');
  await frame.locator('#relayDraftList input[data-relay-assign="1"]').fill('bravo');
  await frame.locator('#btnSaveRelayDraft').click();
  await frame.locator('#relayDraftCard').waitFor({ state: 'hidden' });
  assert.equal(state.posts.length, 1);
  assert.equal(state.posts[0].status, 'draft');
  assert.equal(state.posts[0].source, 'drone-relay');
  assert.deepEqual(state.posts[0].assignments.map((a) => a.droneId), ['alpha', 'bravo']);
  assert.equal(state.executes.length, 0, 'saving a relay draft never invokes /execute');
  assert.match(await frame.locator('#missionList').textContent(), /East run — relay formation/);

  // B4: draw two waypoints on the map in Plan mode and offer the local-metre corridor to Drone Relay.
  const mapBox = await frame.locator('#map').boundingBox();
  await page.mouse.click(mapBox.x + mapBox.width * 0.65, mapBox.y + mapBox.height * 0.5);
  await page.mouse.click(mapBox.x + mapBox.width * 0.65, mapBox.y + mapBox.height * 0.35);
  await frame.locator('#btnSendCorridorRelay:not([disabled])').waitFor();
  await frame.locator('#btnSendCorridorRelay').click();
  await frame.locator('#relayCorridorOut', { hasText: 'Sent 2-leg corridor' }).waitFor();
  const reqs = await page.evaluate(() => window.__requests);
  assert.equal(reqs.length, 1);
  assert.deepEqual([reqs[0].app, reqs[0].offer], ['drone', 'send-corridor-to-relay']);
  const corridor = JSON.parse(reqs[0].context.corridor);
  assert.equal(corridor.length, 3);
  assert.deepEqual(corridor[0], { x: 0, y: 0 });
  assert.ok(corridor[1].x > 50, `first drawn point east of home (${corridor[1].x}m)`);
  assert.ok(corridor[2].y > 50, `second drawn point north of home (${corridor[2].y}m)`);
  assert.deepEqual(errors, []);
});

test('phone 412x915: ?fleetDraft= opens #relayDraftCard with >= 44px touch targets, 16px inputs, zero overflow, and clean Dismiss', async (t) => {
  const { server, state, base } = await serve();
  const browser = await chromium.launch();
  t.after(async () => { await browser.close(); await new Promise((r) => server.close(r)); });
  const page = await (await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${base}/api/drone/app?fleetDraft=${encodeURIComponent(JSON.stringify(SAMPLE_DRAFT))}`);
  await page.locator('#relayDraftCard:not([hidden])').waitFor();
  const metrics = await page.evaluate(() => {
    const card = document.getElementById('relayDraftCard');
    const items = [...card.querySelectorAll('button, input')].map((el) => {
      const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
      return { tag: el.tagName, id: el.id || el.dataset.relayAssign || '', h: Math.round(r.height), font: parseFloat(cs.fontSize) };
    });
    return { items, scrollW: document.documentElement.scrollWidth, clientW: document.documentElement.clientWidth };
  });
  assert.ok(metrics.scrollW <= metrics.clientW + 1, `zero phone overflow (${metrics.scrollW} <= ${metrics.clientW})`);
  for (const item of metrics.items) {
    assert.ok(item.h >= 44, `${item.tag}#${item.id} height >= 44px (${item.h})`);
    if (item.tag === 'INPUT') assert.ok(item.font >= 16, `input#${item.id} font >= 16px (${item.font})`);
  }
  await page.locator('#btnDismissRelayDraft').tap();
  assert.equal(await page.locator('#relayDraftCard').isVisible(), false, 'Dismiss hides #relayDraftCard');
  assert.equal(state.executes.length, 0);
  assert.deepEqual(errors, []);
});
