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
const { fixtureProvider, noiseImage, ANSWER } = await import('../region-edit.fixture.mjs');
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

async function seedOwnedProject(api) {
  const form = new FormData();
  form.append('image', new Blob([await noiseImage(160, 100)], { type: 'image/png' }), 'scene.png');
  const uploaded = await api.call('/project-assets', 'POST', form);
  assert.equal(uploaded.status, 201);
  const asset = uploaded.body.asset;
  const layers = [
    { id: 'photo', type: 'image', name: 'Scene', assetId: 'photo', x: 0, y: 0, w: 320, h: 200 },
    { id: 'headline', type: 'text', name: 'Title', text: 'Stay Crisp', x: 12, y: 10, w: 160, h: 32, fill: '#111827', fontSize: 18 },
  ];
  const created = await api.call('/projects', 'POST', input('Expand Canvas E2E', { photo: { src: asset.src, width: 160, height: 100 } }, layers));
  assert.equal(created.status, 201);
  return { project: created.body.project };
}

async function interceptOptionalAssets(context) {
  const pickerJs = await readFile(resolve(platformRoot, 'src/pages/cockpit/js/components/artifact-picker.js'), 'utf8').catch(() => '');
  const pickerCss = await readFile(resolve(platformRoot, 'src/pages/cockpit/js/components/artifact-picker.css'), 'utf8').catch(() => '');
  await context.route('**/api/artifacts/picker.js', (r) => r.fulfill({ status: 200, contentType: 'application/javascript', body: pickerJs }));
  await context.route('**/api/artifacts/picker.css', (r) => r.fulfill({ status: 200, contentType: 'text/css', body: pickerCss }));
}

async function openPropertiesIfPhone(page, isPhone) {
  if (isPhone) await page.locator('.ef-tools').getByRole('button', { name: 'Properties', exact: true }).click();
  const more = page.locator('#moreTools summary');
  if (await more.isVisible().catch(() => false)) {
    const isOpen = await page.locator('#moreTools').evaluate((el) => el.open);
    if (!isOpen) await more.click();
  }
}

async function closePropertiesIfPhone(page, isPhone) {
  if (!isPhone) return;
  for (const name of ['Close inspector', 'Close properties']) {
    const btn = page.getByRole('button', { name, exact: true });
    if (await btn.isVisible().catch(() => false)) { await btn.click(); break; }
  }
}

async function canvasInfo(page, x, y) {
  return page.evaluate(([px, py]) => {
    const c = document.getElementById('artboard');
    return { width: c.width, height: c.height, pixel: Array.from(c.getContext('2d').getImageData(px, py, 1, 1).data) };
  }, [x, y]);
}

async function runViewportProof(t, label, viewport, isPhone) {
  const pool = createRegionEditMemoryPool();
  const fixture = fixtureProvider({ costClass: 'free', costUsd: 0 });
  const api = await startApi(t, pool, {
    extend: mountStaticEditor,
    regionEdits: { dependencies: fixture.dependencies, settings: { dailyCap: 10, concurrency: 1, timeoutMs: 10000 } },
  });
  const { project } = await seedOwnedProject(api);

  const context = await browser.newContext({ viewport, hasTouch: isPhone });
  try {
    await interceptOptionalAssets(context);
    const page = await context.newPage();
    const errors = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(e.message));

    await page.goto(`${api.origin}/api/create/editor?project=${project.id}`, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => document.getElementById('artboard')?.width === 320);

    const beforeCenter = (await canvasInfo(page, 160, 100)).pixel;

    // 1. Verify cost disclosures appear BEFORE sending on both panels
    await openPropertiesIfPhone(page, isPhone);
    await page.waitForFunction(() => (document.getElementById('expandCost')?.textContent || '').includes('create-region-fixture-provider'));
    assert.match(await page.locator('#expandCost').textContent(), /no charge per image/, `${label}: expand panel shows free cost first`);
    assert.match(await page.locator('#generateCost').textContent(), /no charge per image/, `${label}: generate panel shows free cost first`);

    // 2. On-screen Expand canvas (top=20, right=40, bottom=30, left=50 -> 410x250)
    await page.fill('#expandTop', '20');
    await page.fill('#expandRight', '40');
    await page.fill('#expandBottom', '30');
    await page.fill('#expandLeft', '50');
    assert.match(await page.locator('#expandSummary').textContent(), /320 × 240 → 410 × 290 px/, `${label}: live target dimension summary`);
    await page.locator('#expandSend').click();
    await page.waitForFunction(() => document.getElementById('artboard')?.width === 410 && document.getElementById('artboard')?.height === 290);
    await new Promise((r) => setTimeout(r, 120));

    // Expanded border pixel (5, 5) matches provider ANSWER green; shifted interior center (210, 120) matches pre-expand center (160, 100)
    const expandedBorder = (await canvasInfo(page, 5, 5)).pixel;
    const shiftedCenter = (await canvasInfo(page, 210, 120)).pixel;
    assert.ok(Math.abs(expandedBorder[0] - ANSWER[0]) <= 3 && Math.abs(expandedBorder[1] - ANSWER[1]) <= 3 && Math.abs(expandedBorder[2] - ANSWER[2]) <= 3,
      `${label}: expanded margin filled with provider output (${expandedBorder.join(',')})`);
    assert.deepEqual(shiftedCenter, beforeCenter, `${label}: original photo interior preserved intact at (+50,+20)`);

    // 3. Single-step Undo restores exact 320x240 canvas
    await closePropertiesIfPhone(page, isPhone);
    await page.locator('#undo').click();
    await page.waitForFunction(() => document.getElementById('artboard')?.width === 320 && document.getElementById('artboard')?.height === 240);

    // 4. On-screen Generate an image lands a new layer and Undo removes it
    await openPropertiesIfPhone(page, isPhone);
    await page.fill('#generatePrompt', 'A green emerald leaf');
    await page.locator('#generateSend').click();
    await page.waitForFunction(() => /Added as a new layer/.test(document.getElementById('generateStatus')?.textContent || ''));
    const afterGen = (await api.call(`/projects/${project.id}`)).body.project;
    assert.equal(afterGen.document.layers.at(-1).name, 'Generated image', `${label}: generated image layer added`);
    await closePropertiesIfPhone(page, isPhone);
    await page.locator('#undo').click();

    const overflow = await page.evaluate(() => ({ scrollW: document.documentElement.scrollWidth, innerW: window.innerWidth }));
    assert.ok(overflow.scrollW <= overflow.innerW + 2, `${label}: horizontal overflow ${overflow.scrollW} > ${overflow.innerW}`);
    assert.deepEqual(errors, [], `${label}: zero console/page errors (${errors.join('; ')})`);
  } finally {
    await context.close();
  }
}

test('CREATE-TOOL-CREATE-21 generative expand and text-to-image pass Chromium E2E at 1440x900 desktop', async (t) => {
  await runViewportProof(t, 'desktop 1440x900', { width: 1440, height: 900 }, false);
});

test('CREATE-TOOL-CREATE-21 generative expand and text-to-image pass Chromium E2E at 412x915 phone', async (t) => {
  await runViewportProof(t, 'phone 412x915', { width: 412, height: 915 }, true);
});
