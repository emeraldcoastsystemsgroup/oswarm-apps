import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import fixtureModule from './routes-core.fixture.js';

const { startFixture, json, photo, coreRequire } = fixtureModule;
const { chromium } = coreRequire('playwright');
const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const platformRoot = [
  process.env.OSHAL_PLATFORM_ROOT,
  resolve(packageRoot, '../../oshal-kernel/platform'),
  resolve(packageRoot, '../../../oshal-kernel/platform'),
].find((p) => p && existsSync(resolve(p, 'src/shared/ui/js/editor-foundation.js'))) || resolve(packageRoot, '../../../oshal-kernel/platform');
const hasEditorFoundation = existsSync(resolve(platformRoot, 'src/shared/ui/js/editor-foundation.js'));

let browser;
before(async () => { browser = await chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

async function mountPlatformAssets(context) {
  await context.route('**/favicon.ico', (route) => route.fulfill({ status: 204, body: '' }));
  await context.route('**/shared/ui/**', async (route) => {
    const p = new URL(route.request().url()).pathname;
    const rel = p.replace(/^\/shared\/ui\//, 'src/shared/ui/');
    const body = await readFile(resolve(platformRoot, rel), 'utf8').catch(() => '');
    await route.fulfill({ status: 200, contentType: `${p.endsWith('.css') ? 'text/css' : 'application/javascript'}; charset=utf-8`, body });
  });
  await context.route('**/shared/ui-debug.js', (route) => route.fulfill({ status: 200, contentType: 'application/javascript; charset=utf-8', body: '' }));
  await context.route('**/cockpit/css/themes/*.css', async (route) => {
    const file = new URL(route.request().url()).pathname.split('/').pop();
    const css = await readFile(resolve(platformRoot, 'src/pages/cockpit/css/themes', file), 'utf8').catch(() => '');
    await route.fulfill({ status: 200, contentType: 'text/css; charset=utf-8', body: css });
  });
}

async function seedBuiltBox(fixture) {
  const created = await fixture.call('/jobs', json('POST', { title: 'CAD08 Print Part' }));
  assert.equal(created.status, 201);
  const id = created.body.job.job_id;
  const up = await fixture.uploadPhotos(id, [
    ['front.png', await photo(60, 30)],
    ['right.png', await photo(40, 30)],
    ['top.png', await photo(60, 40)],
  ]);
  assert.equal(up.status, 201);
  for (const [i, view] of ['front', 'right', 'top'].entries()) {
    assert.equal((await fixture.call(`/jobs/${id}/images/${up.body.images[i].image_id}`, json('PATCH', { view }))).status, 200);
  }
  assert.equal((await fixture.call(`/jobs/${id}`, json('PATCH', { knownDimensions: [{ axis: 'x', mm: 60 }] }))).status, 200);
  const rec = await fixture.call(`/jobs/${id}/reconstruct`, json('POST', { resolution: 48, smoothIterations: 0 }));
  assert.equal(rec.status, 200);
  return id;
}

for (const [label, viewport, isMobile] of [
  ['desktop 1440x900', { width: 1440, height: 900 }, false],
  ['phone 412x915', { width: 412, height: 915 }, true],
]) {
  test(`${label}: Print preparation panel binds material profile and updates sliceBindingTag with zero overflow`, { timeout: 60000 }, async (t) => {
    const fixture = await startFixture();
    const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
    t.after(async () => { await context.close(); await fixture.close(); });
    await mountPlatformAssets(context);
    await seedBuiltBox(fixture);

    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

    await page.goto(`${fixture.base}/app`, { waitUntil: 'load' });
    if (isMobile && hasEditorFoundation) {
      await page.locator('.ef-shell').waitFor();
      await page.locator('.ef-panes').getByRole('button', { name: 'Objects', exact: true }).tap();
      await page.locator('#job-list .job-item').filter({ hasText: 'CAD08 Print Part' }).tap();
    } else if (isMobile) {
      await page.locator('#job-list .job-item').filter({ hasText: 'CAD08 Print Part' }).evaluate((el) => el.click());
    } else {
      await page.locator('#job-list .job-item').filter({ hasText: 'CAD08 Print Part' }).click({ timeout: 15000 });
    }
    await page.locator('#report').filter({ hasText: /facets/ }).waitFor({ timeout: 15000 });
    if (isMobile) await page.locator('#tool-print').tap();
    await page.locator('#print-prep-panel').waitFor({ state: 'visible' });
    await page.locator('#prep-binding').filter({ hasText: /binding [0-9a-f]{16}/ }).waitFor({ timeout: 10000 });
    const initialTag = await page.locator('#prep-binding').getAttribute('data-slice-binding');
    assert.match(initialTag, /^[0-9a-f]{16}$/);

    // Switch material to PETG -> preset populates 240°C / 80°C and saving updates sliceBindingTag
    await page.selectOption('#prep-material', 'petg');
    assert.equal(await page.locator('#prep-nozzle-temp').inputValue(), '240');
    assert.equal(await page.locator('#prep-bed-temp').inputValue(), '80');
    if (isMobile) {
      const box = await page.locator('#prep-save').boundingBox();
      assert.ok(box && box.height >= 44, `phone #prep-save height >= 44px, got ${box && box.height}`);
      await page.locator('#prep-save').tap();
    } else {
      await page.locator('#prep-save').click();
    }

    await page.waitForFunction(
      (prev) => {
        const el = document.getElementById('prep-binding');
        return Boolean(el && el.dataset.sliceBinding && el.dataset.sliceBinding !== prev);
      },
      initialTag,
    );
    const updatedTag = await page.locator('#prep-binding').getAttribute('data-slice-binding');
    assert.notEqual(updatedTag, initialTag);

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
    assert.equal(overflow, true, `zero horizontal overflow on ${label}`);
    assert.deepEqual(errors, []);
  });
}
