'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');

const ROOT = path.resolve(__dirname, '..');
const HTML = fs.readFileSync(path.join(ROOT, 'tools', 'review.html'), 'utf8');
const ORIGIN = 'http://job-apply.fixture.test';
const PHONE = { viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true };
const DESKTOP = { viewport: { width: 1440, height: 900 } };

function loadPlaywright() {
  const candidates = [process.env.STORE_CI_TOOLCHAIN, path.join(ROOT, '..', 'scripts', 'toolchain', 'node_modules')].filter(Boolean);
  for (const dir of candidates) {
    const direct = path.join(dir, 'playwright');
    if (fs.existsSync(direct)) return createRequire(path.join(dir, 'noop.js'))('playwright');
    const nested = path.join(dir, 'node_modules', 'playwright');
    if (fs.existsSync(nested)) return createRequire(path.join(dir, 'node_modules', 'noop.js'))('playwright');
  }
  throw new Error('Playwright is required from scripts/toolchain/node_modules');
}

async function openPage(browser, size, payload) {
  const context = await browser.newContext(size);
  await context.route('**/*', async (route) => {
    const req = route.request(), url = new URL(req.url());
    if (url.origin !== ORIGIN) return route.abort();
    if (url.pathname === '/api/job-apply/settings') return route.fulfill({ status: 200, contentType: 'text/html', body: HTML });
    if (url.pathname.startsWith('/shared/') || url.pathname.startsWith('/ui/')) {
      return route.fulfill({ status: 200, contentType: url.pathname.endsWith('.css') ? 'text/css' : 'application/javascript', body: '' });
    }
    if (url.pathname === '/api/apply-operator/workers') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(payload) });
    }
    return route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`${ORIGIN}/api/job-apply/settings`, { waitUntil: 'load' });
  return { page, context, errors };
}

let browser;
before(async () => { browser = await loadPlaywright().chromium.launch({ headless: true }); });
after(async () => { if (browser) await browser.close(); });

const press = (size, loc) => (size === PHONE ? loc.tap() : loc.click());

test('tools/review.html stays zero-innerHTML and zero-createObjectURL', () => {
  assert.doesNotMatch(HTML, /\.\s*(?:innerHTML|outerHTML|insertAdjacentHTML)\b|\bcreateObjectURL\b/);
});

for (const [label, size] of [['phone-412', PHONE], ['desktop-1440', DESKTOP]]) {
  test(`${label}: renders capability badges, friendly OS names, selected_apply_device_gone banner, readiness filters, and native diagnostics export`, async () => {
    const payload = {
      workers: [
        { id: 'win-desk', clientId: 'win-desk', kind: 'orbit', hostname: 'Studio-PC', platform: 'win32', connected: true, canControl: true, available: true, features: ['browser-apply'] },
        { id: 'mac-ext', clientId: 'mac-ext', kind: 'orbit', hostname: 'Travel-Mac', platform: 'darwin', connected: true, canControl: true, available: true, features: ['holds-person-mark'] },
        { id: 'lin-off', clientId: 'lin-off', kind: 'orbit', hostname: 'Lab-Linux', platform: 'linux', connected: true, canControl: false, available: false, features: [] },
      ],
      selectedDeviceId: null,
      selectedDeviceName: null,
      selectionConfigured: false,
      reason: 'selected_apply_device_gone',
    };
    const { page, context, errors } = await openPage(browser, size, payload);
    try {
      await page.locator('#deviceFilterBar').waitFor({ state: 'visible' });
      assert.equal(await page.locator('table').count(), 0, 'zero tables rendered');
      assert.match(await page.locator('#deviceStatus').innerText(), /previously chosen device is no longer connected/i);
      assert.equal(await page.locator('#deviceStatus').getAttribute('data-error'), 'true');
      assert.match(await page.locator('#deviceSummary').innerText(), /1 ready · 2 needs attention/);

      const listText = await page.locator('#deviceList').innerText();
      assert.match(listText, /Studio-PC/);
      assert.match(listText, /Windows/);
      assert.match(listText, /Connected/);
      assert.match(listText, /Travel-Mac/);
      assert.match(listText, /macOS/);
      assert.match(listText, /Add-on needed/);
      assert.match(listText, /Lab-Linux/);
      assert.match(listText, /Control off/);

      // Filter Ready -> 1 card; Filter Needs attention -> 2 cards; Filter All -> 3 cards
      await press(size, page.locator('#filterReady'));
      assert.equal(await page.locator('.device-card').count(), 1);
      assert.match(await page.locator('.device-card').first().innerText(), /Studio-PC/);

      await press(size, page.locator('#filterAttention'));
      assert.equal(await page.locator('.device-card').count(), 2);

      await press(size, page.locator('#filterAll'));
      assert.equal(await page.locator('.device-card').count(), 3);

      // Native diagnostics export link
      const diagLink = page.locator('#exportDiagnostics');
      assert.equal(await diagLink.getAttribute('href'), '/api/job-apply/diagnostics.json');
      assert.equal(await diagLink.getAttribute('download'), 'job-apply-diagnostics.json');

      const metrics = await page.evaluate(() => ({
        overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
        heights: [...document.querySelectorAll('#deviceFilterBar button, #deviceControls .actions button:not([hidden]), #deviceControls .actions a:not([hidden])')]
          .map((n) => Math.round(n.getBoundingClientRect().height)),
      }));
      assert.equal(metrics.overflowX, false, `zero horizontal overflow at ${label}`);
      assert.ok(metrics.heights.length >= 6 && metrics.heights.every((h) => h >= 44), `>= 44px targets at ${label}: ${JSON.stringify(metrics.heights)}`);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });
}
