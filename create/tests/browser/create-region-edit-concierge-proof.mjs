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
const { fixtureProvider, noiseImage, rgba, waitForEdit, ANSWER, FIXTURE_PROVIDER_ID } = await import('../region-edit.fixture.mjs');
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
  form.append('image', new Blob([await noiseImage(160, 100)], { type: 'image/png' }), 'cup-photo.png');
  const uploaded = await api.call('/project-assets', 'POST', form);
  assert.equal(uploaded.status, 201, JSON.stringify(uploaded.body));
  const asset = uploaded.body.asset;
  const layers = [
    { id: 'photo', type: 'image', name: 'Cup Photo', assetId: 'photo', x: 0, y: 0, w: 320, h: 200 },
    { id: 'headline', type: 'text', name: 'Headline', text: 'Keep Me', x: 10, y: 8, w: 140, h: 32, fill: '#111827', fontSize: 18 },
  ];
  const created = await api.call('/projects', 'POST', input('Region Concierge E2E', { photo: { src: asset.src, width: 160, height: 100 } }, layers));
  assert.equal(created.status, 201, JSON.stringify(created.body));
  return { asset, project: created.body.project };
}

async function interceptOptionalAssets(context) {
  const pickerJs = await readFile(resolve(platformRoot, 'src/pages/cockpit/js/components/artifact-picker.js'), 'utf8').catch(() => '');
  const pickerCss = await readFile(resolve(platformRoot, 'src/pages/cockpit/js/components/artifact-picker.css'), 'utf8').catch(() => '');
  await context.route('**/api/artifacts/picker.js', (r) => r.fulfill({ status: 200, contentType: 'application/javascript', body: pickerJs }));
  await context.route('**/api/artifacts/picker.css', (r) => r.fulfill({ status: 200, contentType: 'text/css', body: pickerCss }));
}

async function drawBoxOnCanvas(page, fromFrac, toFrac) {
  const box = await page.locator('#artboard').boundingBox();
  assert.ok(box && box.width > 50 && box.height > 50, 'artboard visible');
  const x1 = box.x + box.width * fromFrac[0], y1 = box.y + box.height * fromFrac[1];
  const x2 = box.x + box.width * toFrac[0], y2 = box.y + box.height * toFrac[1];
  await page.mouse.move(x1, y1);
  await page.mouse.down();
  await page.mouse.move(x2, y2, { steps: 6 });
  await page.mouse.up();
}

async function canvasPixel(page, x, y) {
  return page.evaluate(([px, py]) => {
    const c = document.getElementById('artboard');
    return Array.from(c.getContext('2d').getImageData(px, py, 1, 1).data);
  }, [x, y]);
}

async function runViewportProof(t, label, viewport, isPhone) {
  const pool = createRegionEditMemoryPool();
  const fixture = fixtureProvider({ costClass: 'paid', costUsd: 0.04 });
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
    await page.waitForSelector('#artboard');
    await page.waitForFunction(() => document.getElementById('artboard')?.width === 320);

    // Sample pixel inside target region and outside target region before edit
    const beforeInside = await canvasPixel(page, 180, 120);
    const beforeOutside = await canvasPixel(page, 280, 180);

    // Select the photo layer, turn on Select tool (Box), and draw a region on the canvas
    if (isPhone) {
      await page.locator('.ef-tools').getByRole('button', { name: 'Layers', exact: true }).click();
      await page.getByRole('button', { name: 'Select Cup Photo', exact: true }).click();
      for (const name of ['Close layers', 'Close panel', 'Layers']) {
        const btn = page.getByRole('button', { name, exact: true }).first();
        if (await btn.isVisible().catch(() => false)) { await btn.click(); break; }
      }
    } else {
      await page.getByRole('button', { name: 'Select Cup Photo', exact: true }).click();
    }
    await page.locator('#regionMode').click();
    await page.selectOption('#regionShape', 'box');
    await drawBoxOnCanvas(page, [0.35, 0.35], [0.75, 0.80]);

    // Verify automatic sync to GET /projects/:id/active-region
    let active;
    for (let i = 0; i < 40; i++) {
      active = (await api.call(`/projects/${project.id}/active-region`)).body;
      if (active.active && active.ready) break;
      await new Promise((r) => setTimeout(r, 50));
    }
    assert.equal(active.active, true, `${label}: drawn region synced to /active-region`);
    assert.equal(active.ready, true, `${label}: active region ready`);

    // Verify on-screen region cost readout discloses fixture provider and paid cost class
    if (isPhone) await page.locator('.ef-tools').getByRole('button', { name: 'Properties', exact: true }).click();
    await page.waitForFunction(() => (document.getElementById('regionCost')?.textContent || '').includes('create-region-fixture-provider'));
    const costBanner = await page.locator('#regionCost').textContent();
    assert.match(costBanner, /charged per image to your account/, `${label}: cost banner discloses paid cost`);
    if (isPhone) {
      for (const name of ['Close inspector', 'Close properties']) {
        const btn = page.getByRole('button', { name, exact: true });
        if (await btn.isVisible().catch(() => false)) { await btn.click(); break; }
      }
    }

    // Concierge workflow over the live server: provider check -> propose -> read ready -> verify unchanged
    const prov = (await api.call('/region-edit-provider')).body;
    assert.equal(prov.configured, true);
    assert.equal(prov.provider, FIXTURE_PROVIDER_ID);
    assert.equal(prov.costClass, 'paid');

    const proposed = await api.call(`/projects/${project.id}/region-edits`, 'POST', {
      id: project.id, sourceRevision: 1, useActiveRegion: true,
      instruction: 'Replace this cup with a potted plant', maxCostClass: prov.costClass,
    });
    assert.equal(proposed.status, 202, JSON.stringify(proposed.body));
    const ready = await waitForEdit(api.call, `/projects/${project.id}/region-edits/${proposed.body.edit.id}`);
    assert.equal(ready.status, 'ready');
    assert.equal((await api.call(`/projects/${project.id}`)).body.project.revision, 1, `${label}: project unchanged until accepted`);

    // Reject a second candidate and verify project still stays at revision 1
    const second = await api.call(`/projects/${project.id}/region-edits`, 'POST', {
      id: project.id, sourceRevision: 1, useActiveRegion: true,
      instruction: 'Alternative cactus', maxCostClass: 'paid',
    });
    const ready2 = await waitForEdit(api.call, `/projects/${project.id}/region-edits/${second.body.edit.id}`);
    const rejected = await api.call(`/projects/${project.id}/region-edits/${ready2.id}/reject`, 'POST', { id: project.id, edit: ready2.id });
    assert.equal(rejected.status, 200);
    assert.equal(rejected.body.edit.status, 'rejected');
    assert.equal((await api.call(`/projects/${project.id}`)).body.project.revision, 1);

    // Accept the first candidate as revision 2
    const accepted = await api.call(`/projects/${project.id}/region-edits/${ready.id}/accept`, 'POST', {
      id: project.id, edit: ready.id, baseRevision: 1,
    });
    assert.equal(accepted.status, 201);
    assert.equal(accepted.body.project.revision, 2);

    // Reload editor on revision 2 and verify rendered canvas pixels inside vs outside + preserved manual headline
    await page.goto(`${api.origin}/api/create/editor?project=${project.id}`, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => document.getElementById('artboard')?.width === 320);
    await new Promise((r) => setTimeout(r, 150));

    const afterInside = await canvasPixel(page, 180, 120);
    const afterOutside = await canvasPixel(page, 280, 180);
    assert.deepEqual(afterOutside, beforeOutside, `${label}: pixels outside drawn region stay identical`);
    assert.notDeepEqual(afterInside, beforeInside, `${label}: pixels inside drawn region updated`);
    assert.ok(Math.abs(afterInside[0] - ANSWER[0]) <= 3 && Math.abs(afterInside[1] - ANSWER[1]) <= 3 && Math.abs(afterInside[2] - ANSWER[2]) <= 3,
      `${label}: inside pixel matches deterministic provider green (${afterInside.join(',')})`);

    const saved = (await api.call(`/projects/${project.id}`)).body.project;
    assert.equal(saved.document.layers.find((l) => l.id === 'headline')?.text, 'Keep Me', `${label}: manual text layer preserved`);

    const overflow = await page.evaluate(() => ({ scrollW: document.documentElement.scrollWidth, innerW: window.innerWidth }));
    assert.ok(overflow.scrollW <= overflow.innerW + 2, `${label}: horizontal overflow ${overflow.scrollW} > ${overflow.innerW}`);
    assert.deepEqual(errors, [], `${label}: zero console/page errors (got ${errors.join('; ')})`);
  } finally {
    await context.close();
  }
}

test('CREATE-TOOL-CREATE-09 generative region edit concierge flow passes Chromium E2E at 1440x900 desktop', async (t) => {
  await runViewportProof(t, 'desktop 1440x900', { width: 1440, height: 900 }, false);
});

test('CREATE-TOOL-CREATE-09 generative region edit concierge flow passes Chromium E2E at 412x915 phone', async (t) => {
  await runViewportProof(t, 'phone 412x915', { width: 412, height: 915 }, true);
});
