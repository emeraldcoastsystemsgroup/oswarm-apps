import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRegionEditMemoryPool } from '../region-edit-memory-pool.mjs';
import { applyOperation, createProject } from '../../tools/editor/model.mjs';

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const repoRoot = resolve(packageRoot, '..');
if (!process.env.OSHAL_CORE_ROOT) process.env.OSHAL_CORE_ROOT = resolve(repoRoot, 'scripts/toolchain');
const platformRoot = resolve(process.env.OSHAL_PLATFORM_ROOT || resolve(packageRoot, '../../oshal-kernel/platform'));

const { express, requireCore, startApi, loadCompiled } = await import('../project-api.fixture.mjs');
const sharp = createRequire(resolve(repoRoot, 'scripts/toolchain/package.json'))('sharp');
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

async function seedFixture(api, title, photoRgb, headlineHex) {
  const buf = await sharp({ create: { width: 320, height: 200, channels: 4, background: { r: photoRgb[0], g: photoRgb[1], b: photoRgb[2], alpha: 1 } } }).png().toBuffer();
  const form = new FormData();
  form.append('image', new Blob([buf], { type: 'image/png' }), 'bg.png');
  const up = await api.call('/project-assets', 'POST', form);
  assert.equal(up.status, 201);
  let doc = createProject({ name: title, width: 640, height: 400, background: '#ffffff' });
  doc = applyOperation(doc, {
    type: 'add',
    layer: { id: 'photo', type: 'image', name: 'Hero Photo', assetId: 'hero', x: 0, y: 0, w: 640, h: 400 },
    images: { hero: { src: up.body.asset.src, width: 320, height: 200 } },
  });
  doc = applyOperation(doc, {
    type: 'add',
    layer: { id: 'title', type: 'text', name: 'Headline', text: 'Autumn Launch', x: 60, y: 150, w: 520, h: 80, fontSize: 48, fontWeight: 700, fill: headlineHex },
  });
  const created = await api.call('/projects', 'POST', { title, document: doc });
  assert.equal(created.status, 201);
  return created.body.project;
}

async function openVisualPanel(page, isPhone) {
  if (isPhone) await page.locator('.ef-tools').getByRole('button', { name: 'Properties', exact: true }).click();
  const more = page.locator('#moreTools summary');
  if (await more.isVisible().catch(() => false)) {
    const isOpen = await page.locator('#moreTools').evaluate((el) => el.open);
    if (!isOpen) await more.click();
  }
  await page.locator('#visualInspectPanel').waitFor({ state: 'visible' });
}

async function runViewportProof(t, label, viewport, isPhone) {
  const pool = createRegionEditMemoryPool();
  const api = await startApi(t, pool, { extend: mountStaticEditor });
  const illegible = await seedFixture(api, 'Illegible Card', [242, 245, 249], '#e5e7eb');
  const legible = await seedFixture(api, 'Legible Card', [15, 23, 42], '#ffffff');

  const context = await browser.newContext({ viewport });
  await interceptOptionalAssets(context);
  const page = await context.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));

  try {
    // 1. Open ILLEGIBLE fixture -> verify consent gate -> inspect -> verify "No" / Low contrast
    await page.goto(`${api.origin}/api/create/editor?project=${illegible.id}`, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => document.getElementById('documentTitle')?.textContent === 'Illegible Card');
    await openVisualPanel(page, isPhone);

    assert.equal(await page.locator('#visualInspectConsent').isChecked(), false, `${label}: consent unchecked by default`);
    assert.equal(await page.locator('#runVisualInspect').isDisabled(), true, `${label}: inspect button disabled before consent`);

    await page.locator('#visualInspectConsent').check();
    assert.equal(await page.locator('#runVisualInspect').isDisabled(), false, `${label}: inspect enabled after consent`);
    await page.fill('#visualInspectQuestion', 'Is the headline readable over the photo?');
    await page.locator('#runVisualInspect').click();
    await page.locator('#visualInspectAnswer').waitFor({ state: 'visible' });

    const badVerdict = await page.locator('#visualInspectAnswer').textContent();
    assert.equal(await page.locator('#visualInspectAnswer').getAttribute('data-readable'), 'false');
    assert.match(badVerdict, /^No — the headline "Autumn Launch" is not readable/, `${label}: illegible answer says No`);
    assert.match(await page.locator('#visualInspectResults').textContent(), /Low contrast/);
    await page.locator('#visualInspectThumb').waitFor({ state: 'visible' });

    // 2. Open LEGIBLE fixture -> tick consent -> inspect -> verify verdict flips cleanly to "Yes" / AA Pass!
    await page.goto(`${api.origin}/api/create/editor?project=${legible.id}`, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => document.getElementById('documentTitle')?.textContent === 'Legible Card');
    await openVisualPanel(page, isPhone);

    await page.locator('#visualInspectConsent').check();
    await page.fill('#visualInspectQuestion', 'Is the headline readable over the photo?');
    await page.locator('#runVisualInspect').click();
    await page.locator('#visualInspectAnswer').waitFor({ state: 'visible' });

    const goodVerdict = await page.locator('#visualInspectAnswer').textContent();
    assert.equal(await page.locator('#visualInspectAnswer').getAttribute('data-readable'), 'true');
    assert.match(goodVerdict, /^Yes — the headline "Autumn Launch" is readable/, `${label}: legible answer flips to Yes`);
    assert.match(await page.locator('#visualInspectResults').textContent(), /AA Pass/);
    assert.ok((await page.locator('.visual-swatch').count()) >= 1, `${label}: renders dominant colour swatches`);

    const overflow = await page.evaluate(() => ({ scrollW: document.documentElement.scrollWidth, innerW: window.innerWidth }));
    assert.ok(overflow.scrollW <= overflow.innerW + 2, `${label}: horizontal overflow ${overflow.scrollW} > ${overflow.innerW}`);
    assert.deepEqual(errors, [], `${label} console/page errors: ${errors.join('; ')}`);
  } finally {
    await context.close();
  }
}

test('CREATE-TOOL-CREATE-28 desktop 1440x900: consent gate & illegible->legible readability flip in Chromium', async (t) => {
  await runViewportProof(t, 'desktop 1440x900', { width: 1440, height: 900 }, false);
});

test('CREATE-TOOL-CREATE-28 phone 412x915: consent gate & illegible->legible readability flip in Chromium', async (t) => {
  await runViewportProof(t, 'phone 412x915', { width: 412, height: 915 }, true);
});
