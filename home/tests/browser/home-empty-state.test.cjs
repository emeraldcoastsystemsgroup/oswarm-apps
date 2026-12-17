'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { VIEWPORTS, playwright, openPage, overflow } = require('./phone-fixture.cjs');

const PAGE = path.resolve(__dirname, '../../tools/home.html');
const EMPTY = { '/api/home/devices': { deviceCount: 0, devices: [], empty: true, generatedAt: null, hubs: [] }, '/api/home/scenes': { scenes: [] }, '/api/home/schedules': { schedules: [] } };
const DEVICES = Array.from({ length: 2 }, (_, i) => ({ key: `fixture-${i}`, name: `Fixture lamp ${i + 1}`, switch: 'off', capabilities: ['switch'] }));
const FULL = { '/api/home/devices': { devices: DEVICES, hubs: ['SmartThings'], generatedAt: '2026-11-06T10:42:00Z' }, '/api/home/scenes': { scenes: [{ name: 'Movie night', steps: [{}] }] }, '/api/home/schedules': { schedules: [] } };
const visible = (page, sel) => page.locator(sel).first().isVisible();

let browser;
test.before(async () => { browser = await playwright().chromium.launch({ headless: true }); });
test.after(async () => { await browser?.close(); });

for (const viewport of VIEWPORTS) {
  test(`with no hub the page is one empty state with one primary on a ${viewport.width} px screen`, async () => {
    const { page, context, writes } = await openPage(browser, viewport, { url: '/api/home/ui', files: { '/api/home/ui': PAGE }, reads: EMPTY, framed: viewport.width < 400 });
    try {
      await page.waitForSelector('#emptyState:not([hidden])');
      assert.equal(await page.textContent('#empty-title'), 'No devices yet');
      const primaries = await page.locator('button.solid:visible, a.solid:visible').allTextContents();
      assert.deepEqual(primaries, ['Connect a hub'], 'one primary on the empty screen');
      for (const sel of ['#schedSection', '#refresh', '#devicesSection', '#hubsPanel', '#evidenceReview', 'h1']) assert.equal(await visible(page, sel), false, `${sel} is not shown`);
      assert.equal(await page.locator('#msg, #send').count(), 0, 'no inline Ask bar');
      const b = await page.locator('#connectHub').boundingBox();
      assert.ok(b.height >= 44, `Connect a hub is ${b.height}px tall`);
      await page.locator('#connectHub').tap();
      assert.ok(await visible(page, '#hubsPanel'), 'Connect a hub opens the hub rows');
      assert.equal(await page.textContent('#pill-smartthings'), 'Not connected');
      assert.equal(await page.textContent('#pill-google-home'), 'Not connected');
      const link = page.locator('#hubsPanel a', { hasText: 'Connect SmartThings' });
      assert.equal(await link.getAttribute('href'), '/api/connect/smartthings/start');
      assert.equal(await link.evaluate((el) => getComputedStyle(el).textDecorationLine), 'none', 'a button, not an underlined link');
      const fit = await overflow(page);
      assert.ok(fit.scrollWidth <= fit.clientWidth, `the page is ${fit.scrollWidth}px wide in ${fit.clientWidth}px`);
      assert.deepEqual(writes, [], 'opening the page wrote nothing');
    } finally { await context.close(); }
  });
}

test('a refused refresh (409, not connected) is an alert with the fix, never silence', async () => {
  const reads = { ...FULL };
  const { page, context } = await openPage(browser, VIEWPORTS[0], { url: '/api/home/ui', files: { '/api/home/ui': PAGE }, reads });
  try {
    await page.route('**/api/home/refresh', (route) => route.fulfill({ status: 409, contentType: 'application/json', body: '{"error":"SmartThings not connected"}' }));
    await page.waitForSelector('#refresh:not([hidden])');
    await page.locator('#refresh').tap();
    await page.waitForSelector('#alert:not([hidden])');
    assert.match(await page.textContent('#alert'), /^SmartThings isn't connected yet\. Connect it above\./);
    assert.doesNotMatch(await page.textContent('#alert'), /\/utilities/);
    assert.ok(await page.locator('#alert button', { hasText: 'Connect a hub' }).isVisible());
  } finally { await context.close(); }
});

test('with devices the Smart Home screen is devices then scenes, and the hub pill says when it was read', async () => {
  const { page, context } = await openPage(browser, { width: 1440, height: 900 }, { url: '/api/home/ui', files: { '/api/home/ui': PAGE }, reads: FULL });
  try {
    await page.waitForFunction(() => document.querySelectorAll('#grid .card').length === 2 && document.querySelectorAll('#scenes .scene').length === 1);
    assert.equal(await visible(page, '#emptyState'), false);
    const y = async (sel) => (await page.locator(sel).first().boundingBox()).y;
    assert.ok(await y('#devicesSection') < await y('#scenes'), 'devices before scenes');
    assert.equal(await visible(page, '#schedSection'), false, 'schedules are the Automations screen');
    assert.ok(await visible(page, '#refresh'), 'Refresh once a hub has reported');
    assert.match(await page.textContent('#pill-smartthings'), /^Connected · read /);
    assert.equal(await visible(page, '#evidenceReview'), false, 'no connected action mounts, so no diagnostic brief');
  } finally { await context.close(); }
});

test('Automations is its own screen: the schedules with something to run, one empty state without', async () => {
  const MANIFEST = require('node:fs').readFileSync(path.resolve(__dirname, '../../oshal-app.yaml'), 'utf8');
  assert.match(MANIFEST, /toolName: home-automations\n\s+label: Automations\n\s+icon: [^\n]+\n\s+iframeUrl: \/api\/home\/ui\?view=automations/);
  let { page, context } = await openPage(browser, VIEWPORTS[0], { url: '/api/home/ui?view=automations', files: { '/api/home/ui': PAGE }, reads: FULL });
  try {
    await page.waitForSelector('#schedSection:not([hidden])');
    assert.ok(await page.locator('#sch-what').isVisible(), 'New schedule is there');
    for (const sel of ['#devicesSection', '#scenes', '#emptyState']) assert.equal(await visible(page, sel), false, `${sel} is not on Automations`);
  } finally { await context.close(); }
  ({ page, context } = await openPage(browser, VIEWPORTS[0], { url: '/api/home/ui?view=automations', files: { '/api/home/ui': PAGE }, reads: EMPTY }));
  try {
    await page.waitForSelector('#emptyState:not([hidden])');
    assert.equal(await page.textContent('#empty-title'), 'No automations yet');
    assert.equal(await visible(page, '#schedSection'), false, 'no schedule form with nothing to run');
    assert.deepEqual(await page.locator('button.solid:visible, a.solid:visible').allTextContents(), ['Connect a hub']);
  } finally { await context.close(); }
});

test('1.6.2: a refrigerator nothing was read from lists nothing and says so; the grocery list is the person\'s own', async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const { formatFridgeAssessmentResponse, mutateFridgeMealAndCart } = require('../../routes/fridge-weekly-assessment.js');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'home-fridge-ui-'));
  const prevDir = process.env.OSHAL_PACKAGE_DATA_DIR;
  process.env.OSHAL_PACKAGE_DATA_DIR = tmpDir;
  const fridgeReads = {
    '/api/home/devices': {
      devices: [
        { key: 'samsung-family-hub', name: 'Samsung Family Hub Refrigerator', switch: 'on', temperatureF: 37, capabilities: ['refrigeration', 'samsungce.viewInside'] },
      ],
      hubs: ['SmartThings'],
      generatedAt: '2026-11-08T06:00:00Z',
    },
    '/api/home/scenes': { scenes: [] },
    '/api/home/schedules': { schedules: [] },
    '/api/home/fridge-assessment': formatFridgeAssessmentResponse('owner-ui'),
  };
  const { page, context } = await openPage(browser, { width: 1280, height: 900 }, { url: '/api/home/ui', files: { '/api/home/ui': PAGE }, reads: fridgeReads });
  try {
    await page.route('**/api/home/fridge-meal-plan', async (route) => {
      const body = JSON.parse(route.request().postData() || '{}');
      const updated = mutateFridgeMealAndCart('owner-ui', body);
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(updated) });
    });
    // Home shows the refrigerator as one tile; its page opens from it and Back returns to Home.
    const tile = page.locator('#tiles-kitchen .tile');
    await tile.waitFor();
    assert.match(await tile.textContent(), /Samsung Family Hub Refrigerator/);
    assert.equal(await page.isVisible('#fridgeCameraSection'), false, 'the refrigerator page is closed until its tile is pressed');
    assert.equal(await page.isVisible('#devicesSection'), false, 'the refrigerator is a tile, not a switch card');
    await tile.click();
    await page.waitForSelector('#fridgeCameraSection:not([hidden])');
    assert.equal(await page.textContent('#page-fridge h2'), 'Refrigerator');
    assert.match(await page.textContent('#fridgeWeeklySchedBadge'), /Checked every Sunday 09:00/);
    assert.equal(await page.textContent('#readViewInsideBtn'), 'Look inside');
    // Nothing was read from this refrigerator, so no shelf, comparison or meal is shown: until 1.6.2 the page listed one
    // fixed set of groceries and meals here as this person's own.
    const words = async (selector) => (await page.textContent(selector)).replace(/\s+/g, ' ').trim();
    assert.equal(await words('#fridgeShelfInventory'), 'Nothing has been read from this refrigerator yet.');
    assert.match(await words('#fridgeComparisonSummary'), /^Nothing has been read from this refrigerator yet, so there is no list of what is inside, no comparison with last week and no meal ideas\./);
    assert.equal(await words('#fridgeComparisonLists'), '');
    assert.equal(await words('#fridgeMealPlanList'), 'Meal ideas come from a reading of what is inside. None has been read yet.');
    assert.equal(await words('#fridgeCartStatusBadge'), 'Nothing listed yet');
    assert.equal(await words('#fridgeCartItems'), 'Nothing is on the list yet. Add an item below.');
    // Starting an empty list says there is nothing on it; an item the person adds is on it, and then it starts.
    await page.locator('#startFridgeCartBtn').click();
    await page.waitForFunction(() => /Nothing is on the list yet: add an item first/.test(document.body.innerText));
    await page.locator('#fridge-cart-add-input').fill('Oat milk');
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await page.waitForFunction(() => document.getElementById('fridgeCartItems')?.textContent?.includes('Oat milk'));
    assert.equal(await words('#fridgeCartStatusBadge'), 'Started · 1 item');
    assert.match(await words('#fridgeCartItems'), /^Oat milk \(1 item — Added for weekly meal plan\) In Cart$/);
    // A focus changes no meal: ideas come from a reading.
    await page.locator('#fridge-meal-focus').selectOption('high-protein');
    await page.waitForFunction(() => /No meal ideas yet: they come from a reading of what is inside/.test(document.body.innerText));
    assert.equal(await words('#fridgeMealPlanList'), 'Meal ideas come from a reading of what is inside. None has been read yet.');
    await page.locator('#page-fridge [data-page-back]').click();
    await page.waitForSelector('#homeView:not([hidden])');
    assert.equal(await page.isVisible('#fridgeCameraSection'), false, 'Back returns to Home');
  } finally {
    await context.close();
    if (prevDir === undefined) delete process.env.OSHAL_PACKAGE_DATA_DIR;
    else process.env.OSHAL_PACKAGE_DATA_DIR = prevDir;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
