'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const engine = require('../routes/engine/index.js');

function loadPlaywright() {
  const roots = [
    process.env.STORE_CI_TOOLCHAIN,
    process.env.OSHAL_CORE_ROOT && path.join(process.env.OSHAL_CORE_ROOT, 'node_modules'),
    path.resolve(__dirname, '../../scripts/toolchain/node_modules'),
  ].filter(Boolean);
  for (const root of roots) {
    const candidate = path.join(root, 'playwright');
    if (fs.existsSync(candidate)) return require(candidate);
  }
  return require('playwright');
}

const { chromium } = loadPlaywright();
const TOOLS_DIR = path.resolve(__dirname, '../tools');
const ORIGIN = 'http://drone-relay-b3.test';
const PLAN_ID = '22222222-2222-4222-8222-222222222222';

function makePlanRow() {
  const spec = engine.validateSpec({
    title: 'Marginal 2.2 km corridor',
    path: [{ x: 0, y: 0, z: 0 }, { x: 2200, y: 0, z: 0 }],
    requiredMarginDb: 2,
    degradedMarginDb: 0,
    spacingFactor: 0.95,
    fleetSize: 6,
    enduranceS: 1800,
  });
  const plan = engine.planChain(spec);
  return {
    plan_id: PLAN_ID,
    title: spec.title,
    spec,
    plan,
    roster: engine.rosterIds(plan),
    designUrl: `/api/drone-relay/plans/${PLAN_ID}/design.md`,
    last_sim: null,
    last_metrics: null,
    updated_at: '2026-12-19T05:00:00.000Z',
  };
}

let browser;
before(async () => { browser = await chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

for (const [label, viewport, isMobile] of [
  ['desktop 1440x900', { width: 1440, height: 900 }, false],
  ['phone 412x915', { width: 412, height: 915 }, true],
]) {
  test(`B3 ${label}: Simulate UI toggles logistic loss model, runs real engine, and renders pre-failure staleness`, async () => {
    const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
    const page = await context.newPage();
    const pageErrors = [], consoleErrors = [], simPayloads = [];
    const row = makePlanRow();

    page.on('pageerror', (e) => pageErrors.push(String(e)));
    page.on('console', (msg) => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });

    await context.route(`${ORIGIN}/**`, (route) => {
      const req = route.request();
      const url = new URL(req.url());
      const p = url.pathname;
      if (p === '/api/drone-relay/app') return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: fs.readFileSync(path.join(TOOLS_DIR, 'drone-relay.html'), 'utf8') });
      if (p === '/api/drone-relay/assets/drone-relay.js') return route.fulfill({ status: 200, contentType: 'application/javascript', body: fs.readFileSync(path.join(TOOLS_DIR, 'drone-relay.js'), 'utf8') });
      if (p === '/cockpit/js/app-workflows.js') return route.fulfill({ status: 200, contentType: 'application/javascript', body: 'export function mountConnectedActions() {}' });
      if (p.endsWith('.css')) return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
      if (p.endsWith('.js') || p.endsWith('.mjs')) return route.fulfill({ status: 200, contentType: 'application/javascript', body: '' });
      if (p === '/api/drone-relay/capabilities') {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ app: 'drone-relay', transports: engine.TRANSPORTS, controlChannels: engine.controlChannelIds(), lossModel: engine.LOSS_MODEL_LIMITS }) });
      }
      if (p === '/api/drone-relay/transports') {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ budgets: engine.compareTransports(733, 2, 2.2) }) });
      }
      if (p === '/api/drone-relay/plans') {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ plans: [row] }) });
      }
      if (p === `/api/drone-relay/plans/${PLAN_ID}` && req.method() === 'GET') {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ plan: row }) });
      }
      if (p === `/api/drone-relay/plans/${PLAN_ID}/simulate` && req.method() === 'POST') {
        const body = JSON.parse(req.postData() || '{}');
        simPayloads.push(body);
        const scenario = engine.validateScenario(body, row.plan);
        const run = engine.simulate(row.spec, row.plan, scenario);
        row.last_sim = run;
        row.last_metrics = run.metrics;
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ run, plan: row }) });
      }
      return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
    });

    try {
      await page.goto(`${ORIGIN}/api/drone-relay/app`, { waitUntil: 'load' });
      await page.waitForSelector('#tab-sim');
      await page.click('#tab-sim');

      const hiddenBox = await page.evaluate(() => {
        const r = document.getElementById('s-loss-fields').getBoundingClientRect();
        return { w: Math.round(r.width), h: Math.round(r.height) };
      });
      assert.deepEqual(hiddenBox, { w: 0, h: 0 }, '#s-loss-fields is strictly hidden when unchecked');

      await page.selectOption('#s-drone', 'r1');
      await page.fill('#s-at', '120');
      await page.click('#s-add');
      await page.click('#run-sim');
      await page.waitForFunction(() => !document.getElementById('result-panel').hidden);
      assert.equal(simPayloads.length, 1);
      assert.equal('lossModel' in simPayloads[0], false, 'default run omits lossModel');
      const hardMetricsText = await page.textContent('#metrics');
      assert.doesNotMatch(hardMetricsText, /Frame loss/);

      await page.check('#s-loss-enabled');
      const lossLayout = await page.evaluate(() => {
        const ids = ['s-loss-width', 's-loss-midpoint', 's-loss-seed'];
        const boxes = {};
        for (const id of ids) {
          const el = document.getElementById(id);
          const r = el.getBoundingClientRect();
          boxes[id] = { h: Math.round(r.height), fontSize: parseFloat(getComputedStyle(el).fontSize) };
        }
        return {
          overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
          boxes,
        };
      });
      assert.equal(lossLayout.overflowX, false, `zero horizontal overflow at ${label}`);
      if (isMobile) {
        for (const [id, box] of Object.entries(lossLayout.boxes)) {
          assert.ok(box.h >= 44, `${id} phone height >= 44px: ${JSON.stringify(box)}`);
          assert.ok(box.fontSize >= 16, `${id} phone fontSize >= 16px: ${JSON.stringify(box)}`);
        }
      }

      await page.click('#run-sim');
      await page.waitForFunction(() => (document.getElementById('metrics')?.textContent || '').includes('Frame loss'));
      assert.equal(simPayloads.length, 2);
      assert.deepEqual(simPayloads[1].lossModel, { kind: 'logistic', widthDb: 2.5, midpointDb: 0, seed: 1 });
      const lossMetricsText = await page.textContent('#metrics');
      assert.match(lossMetricsText, /logistic \(2\.5 dB width · 0\.0 dB mid · seed 1\)/);
      assert.match(lossMetricsText, /[1-9]\d* stale before failure/);
      assert.deepEqual(pageErrors, [], `zero page errors: ${pageErrors.join('; ')}`);
      assert.deepEqual(consoleErrors, [], `zero console errors: ${consoleErrors.join('; ')}`);
    } finally {
      await context.close();
    }
  });
}
