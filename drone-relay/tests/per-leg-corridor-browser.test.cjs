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
const ORIGIN = 'http://drone-relay-b4.test';

let browser;
before(async () => { browser = await chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

for (const [label, viewport, isMobile] of [
  ['desktop 1440x900', { width: 1440, height: 900 }, false],
  ['phone 412x915', { width: 412, height: 915 }, true],
]) {
  test(`B4 ${label}: ?corridor= handoff and multi-leg per-leg exponent editor size cleanly with zero overflow`, async () => {
    const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
    const page = await context.newPage();
    const pageErrors = [], consoleErrors = [], previewBodies = [];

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
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ app: 'drone-relay', transports: engine.TRANSPORTS, controlChannels: engine.controlChannelIds() }) });
      }
      if (p === '/api/drone-relay/transports') {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ budgets: engine.compareTransports(200, 10, 2.2) }) });
      }
      if (p === '/api/drone-relay/plans') {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ plans: [] }) });
      }
      if (p === '/api/drone-relay/plan-preview' && req.method() === 'POST') {
        const body = JSON.parse(req.postData() || '{}');
        previewBodies.push(body);
        const spec = engine.validateSpec(body);
        const sized = engine.planChain(spec);
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ spec, sized }) });
      }
      return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
    });

    try {
      const corridor = encodeURIComponent(JSON.stringify([{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 400 }]));
      const exps = encodeURIComponent(JSON.stringify([2.0, 2.6]));
      await page.goto(`${ORIGIN}/api/drone-relay/app?title=Map%20Corridor&corridor=${corridor}&legExponents=${exps}`, { waitUntil: 'load' });
      await page.waitForFunction(() => (document.getElementById('plan-facts')?.textContent || '').includes('L1 400 m'));

      assert.ok(previewBodies.length >= 1, 'handoff query triggered live plan-preview');
      assert.deepEqual(previewBodies[0].legExponents, [2.0, 2.6]);
      assert.equal(previewBodies[0].path.length, 3);

      const factsText = await page.textContent('#plan-facts');
      assert.match(factsText, /L1 400 m @ n=2\.0/);
      assert.match(factsText, /L2 400 m @ n=2\.6/);

      await page.click('#f-leg-add');
      const rowCount = await page.locator('#f-legs > .row').count();
      assert.equal(rowCount, 3, 'Add leg appends a third editable leg row');

      const layout = await page.evaluate(() => {
        const inputs = [...document.querySelectorAll('#f-legs input[type="number"]')];
        const addBtn = document.getElementById('f-leg-add').getBoundingClientRect();
        return {
          overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
          addBtnH: Math.round(addBtn.height),
          minInputH: Math.min(...inputs.map((el) => Math.round(el.getBoundingClientRect().height))),
          minFont: Math.min(...inputs.map((el) => parseFloat(getComputedStyle(el).fontSize))),
        };
      });
      assert.equal(layout.overflowX, false, `zero horizontal overflow at ${label}`);
      if (isMobile) {
        assert.ok(layout.addBtnH >= 44, `Add leg phone height >= 44px (${layout.addBtnH})`);
        assert.ok(layout.minInputH >= 44, `leg inputs phone height >= 44px (${layout.minInputH})`);
        assert.ok(layout.minFont >= 16, `leg inputs phone font >= 16px (${layout.minFont})`);
      }

      assert.deepEqual(pageErrors, [], `zero page errors: ${pageErrors.join('; ')}`);
      assert.deepEqual(consoleErrors, [], `zero console errors: ${consoleErrors.join('; ')}`);
    } finally {
      await context.close();
    }
  });
}
