import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRegionEditMemoryPool } from '../region-edit-memory-pool.mjs';

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const repoRoot = resolve(packageRoot, '..');
if (!process.env.OSHAL_CORE_ROOT) process.env.OSHAL_CORE_ROOT = resolve(repoRoot, 'scripts/toolchain');
const platformRoot = resolve(process.env.OSHAL_PLATFORM_ROOT || resolve(packageRoot, '../../oshal-kernel/platform'));

const { express, requireCore, startApi, input, loadCompiled } = await import('../project-api.fixture.mjs');
const { chromium } = requireCore('playwright');
const { createCreateRoutes } = loadCompiled('create-routes.js');

let browser;
before(async () => { browser = await chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

function mountStaticEditor(app) {
  app.use('/api/create', createCreateRoutes({ appPackageDir: packageRoot }));
  app.use('/shared/ui/css', express.static(resolve(platformRoot, 'src/shared/ui/css')));
  app.use('/shared/ui/js', express.static(resolve(platformRoot, 'src/shared/ui/js')));
  app.use('/cockpit/css/themes', express.static(resolve(platformRoot, 'src/pages/cockpit/css/themes')));
  app.get('/cockpit/css/themes/:file', (_req, res) => res.type('text/css').send(''));
  app.get('/favicon.ico', (_req, res) => res.sendStatus(204));
}

async function interceptOptionalAssets(context) {
  const pickerJs = await readFile(resolve(platformRoot, 'src/pages/cockpit/js/components/artifact-picker.js'), 'utf8').catch(() => '');
  const pickerCss = await readFile(resolve(platformRoot, 'src/pages/cockpit/js/components/artifact-picker.css'), 'utf8').catch(() => '');
  await context.route('**/api/artifacts/picker.js', (r) => r.fulfill({ status: 200, contentType: 'application/javascript', body: pickerJs }));
  await context.route('**/api/artifacts/picker.css', (r) => r.fulfill({ status: 200, contentType: 'text/css', body: pickerCss }));
}

async function openPhoneTab(page, name) {
  await page.locator('.ef-tools').getByRole('button', { name, exact: true }).click();
}

async function closePhoneDrawer(page) {
  for (const name of ['Close inspector', 'Close properties', 'Close layers']) {
    const btn = page.getByRole('button', { name, exact: true });
    if (await btn.isVisible().catch(() => false)) { await btn.click(); break; }
  }
}

async function openMoreToolsIfPresent(page) {
  const more = page.locator('#moreTools summary');
  if (await more.isVisible().catch(() => false)) {
    const isOpen = await page.locator('#moreTools').evaluate((el) => el.open);
    if (!isOpen) await more.click();
  }
}

async function countNonWhiteCanvasPixels(page) {
  return page.evaluate(() => {
    const c = document.getElementById('artboard');
    const data = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i] < 245 || data[i + 1] < 245 || data[i + 2] < 245) n++;
    return n;
  });
}

async function runViewportProof(t, label, viewport, isPhone) {
  const pool = createRegionEditMemoryPool();
  const api = await startApi(t, pool, { extend: mountStaticEditor });
  const created = await api.call('/projects', 'POST', input('Stock E2E Canvas', {}, []));
  assert.equal(created.status, 201);
  const pid = created.body.project.id;

  const context = await browser.newContext({ viewport });
  await interceptOptionalAssets(context);
  const page = await context.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));

  try {
    await page.goto(`${api.origin}/api/create/editor?project=${pid}`, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => document.getElementById('documentTitle')?.textContent === 'Stock E2E Canvas');

    // Open Stock library dialog
    if (isPhone) {
      await page.locator('#addPrimary').click();
      await page.locator('#browseStock').waitFor({ state: 'visible' });
    }
    await page.locator('#browseStock').click();
    await page.locator('#stockDialog').waitFor({ state: 'visible' });
    await page.waitForSelector('.stock-card');

    // Search "coastline" and verify filtered result + CC0 badge
    await page.fill('#stockSearch', 'coastline');
    await page.waitForFunction(() => document.querySelectorAll('.stock-card').length === 1);
    const cardText = await page.locator('.stock-card').first().textContent();
    assert.match(cardText, /Sunrise Coastline/);
    assert.match(cardText, /CC0-1\.0/);

    // Place on canvas
    await page.locator('.stock-card button').first().click();
    await page.waitForFunction(() => !document.getElementById('stockDialog')?.open);

    // Wait for image layer to load and render onto #artboard
    await page.waitForFunction(() => {
      const c = document.getElementById('artboard');
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let count = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i] < 245 || d[i + 1] < 245 || d[i + 2] < 245) count++;
      return count > 5000;
    }, { timeout: 10000 });
    assert.ok((await countNonWhiteCanvasPixels(page)) > 5000, `${label}: stock artwork rendered on canvas`);

    // Check license pill right on the layer row in #layers
    if (isPhone) await openPhoneTab(page, 'Layers');
    const layerRowText = await page.locator('#layers .layer-row').first().textContent();
    assert.match(layerRowText, /Sunrise Coastline/, `${label}: layer row names placed stock image`);
    assert.match(layerRowText, /CC0-1\.0/, `${label}: licence pill shown on the layer row`);
    if (isPhone) await closePhoneDrawer(page);

    // Check full attribution in Format -> Image properties (#imageAttribution)
    if (isPhone) await openPhoneTab(page, 'Properties');
    await openMoreToolsIfPresent(page);
    await page.locator('#imageAttribution').waitFor({ state: 'visible' });
    const attrText = await page.locator('#imageAttribution').textContent();
    assert.match(attrText, /Sunrise Coastline/);
    assert.match(attrText, /Open Swarm Stock Collection/);
    assert.match(attrText, /CC0 1\.0 Universal \(Public Domain\)/);
    assert.equal(await page.locator('#imageAttributionLink').getAttribute('href'), 'https://creativecommons.org/publicdomain/zero/1.0/');
    if (isPhone) await closePhoneDrawer(page);

    // Single-step Undo removes the stock layer; Redo brings it back
    await page.locator('#undo').click();
    await page.waitForFunction(() => document.getElementById('layerCount')?.textContent === '0');
    await page.locator('#redo').click();
    await page.waitForFunction(() => document.getElementById('layerCount')?.textContent === '1');

    // Reload saved project URL and confirm attribution persists across reload
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForFunction(() => document.getElementById('layerCount')?.textContent === '1');
    if (isPhone) await openPhoneTab(page, 'Layers');
    assert.match(await page.locator('#layers .layer-row').first().textContent(), /CC0-1\.0/, `${label}: licence pill survives reload`);
    if (isPhone) await closePhoneDrawer(page);

    const overflow = await page.evaluate(() => ({ scrollW: document.documentElement.scrollWidth, innerW: window.innerWidth }));
    assert.ok(overflow.scrollW <= overflow.innerW + 2, `${label}: horizontal overflow ${overflow.scrollW} > ${overflow.innerW}`);
    assert.deepEqual(errors, [], `${label} console/page errors: ${errors.join('; ')}`);
  } finally {
    await context.close();
  }
}

test('CREATE-TOOL-CREATE-22 desktop 1440x900: search stock, place owned layer, inspect licence on layer & reload', async (t) => {
  await runViewportProof(t, 'desktop 1440x900', { width: 1440, height: 900 }, false);
});

test('CREATE-TOOL-CREATE-22 phone 412x915: search stock, place owned layer, inspect licence on layer & reload', async (t) => {
  await runViewportProof(t, 'phone 412x915', { width: 412, height: 915 }, true);
});
