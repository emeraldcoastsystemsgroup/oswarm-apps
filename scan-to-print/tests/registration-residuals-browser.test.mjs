import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import fixtureModule from './routes-core.fixture.js';

const { startFixture, json, photo, coreRequire } = fixtureModule;
const { chromium } = coreRequire('playwright');
const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const platformRoot = [
  process.env.OSHAL_PLATFORM_ROOT,
  resolve(packageRoot, '../../oshal-kernel/platform'),
  resolve(packageRoot, '../../../oshal-kernel/platform'),
].find((p) => p && existsSync(resolve(p, 'src/shared/ui/js/editor-framework.js'))) || resolve(packageRoot, '../../oshal-kernel/platform');

const hasEditorFramework = existsSync(resolve(platformRoot, 'src/shared/ui/js/editor-framework.js'));

let browser;
before(async () => { browser = await chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

async function mountPlatformAssets(context) {
  await context.route('**/favicon.ico', (route) => route.fulfill({ status: 204, body: '' }));
  await context.route('**/shared/ui/**', async (route) => {
    const p = new URL(route.request().url()).pathname;
    const isCss = p.endsWith('.css');
    const rel = p.replace(/^\/shared\/ui\//, 'src/shared/ui/');
    const body = await readFile(resolve(platformRoot, rel), 'utf8').catch(() => '');
    await route.fulfill({ status: 200, contentType: `${isCss ? 'text/css' : 'application/javascript'}; charset=utf-8`, body });
  });
  await context.route('**/shared/ui-debug.js', (route) => route.fulfill({ status: 200, contentType: 'application/javascript; charset=utf-8', body: '' }));
  await context.route('**/cockpit/css/themes/*.css', async (route) => {
    const file = new URL(route.request().url()).pathname.split('/').pop();
    const css = await readFile(resolve(platformRoot, 'src/pages/cockpit/css/themes', file), 'utf8').catch(() => '');
    await route.fulfill({ status: 200, contentType: 'text/css; charset=utf-8', body: css });
  });
}

async function seedBoxJob(fixture, title, views) {
  const created = await fixture.call('/jobs', json('POST', { title }));
  assert.equal(created.status, 201);
  const id = created.body.job.job_id;
  const files = await Promise.all(views.map(async ([name, w, h]) => [`${name}.png`, await photo(w, h)]));
  const up = await fixture.uploadPhotos(id, files);
  assert.equal(up.status, 201);
  for (let i = 0; i < views.length; i += 1) {
    const patch = await fixture.call(`/jobs/${id}/images/${up.body.images[i].image_id}`, json('PATCH', { view: views[i][0] }));
    assert.equal(patch.status, 200);
  }
  const dim = await fixture.call(`/jobs/${id}`, json('PATCH', { knownDimensions: [{ axis: 'x', mm: 60 }] }));
  assert.equal(dim.status, 200);
  const rec = await fixture.call(`/jobs/${id}/reconstruct`, json('POST', { resolution: 48, smoothIterations: 0 }));
  assert.equal(rec.status, 200);
  return { id, report: rec.body.report };
}

test('desktop 1440x900: per-view registration residuals render aligned vs worst-first skewed 4-view diagnostics', { timeout: 120000 }, async (t) => {
  const fixture = await startFixture();
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  t.after(async () => { await context.close(); await fixture.close(); });
  await mountPlatformAssets(context);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`); });

  await seedBoxJob(fixture, 'B10 Consistent Box', [['front', 60, 30], ['top', 60, 40], ['right', 40, 30]]);
  await seedBoxJob(fixture, 'B10 Skewed 4-View Box', [['left', 40, 30], ['front', 60, 30], ['top', 60, 40], ['right', 40, 42]]);

  await page.goto(fixture.base + '/app');

  // 1. Consistent 3-view box: all Aligned 0.0%, send enabled
  await page.locator('#job-list .job-item').filter({ hasText: 'B10 Consistent Box' }).click({ timeout: 15000 });
  await page.locator('#residuals-table tbody tr').first().waitFor({ timeout: 15000 });
  const okRows = await page.locator('#residuals-table tbody tr').evaluateAll((trs) => trs.map((tr) => ({
    view: tr.dataset.view,
    status: tr.dataset.status,
    text: tr.textContent,
  })));
  assert.equal(okRows.length, 3);
  for (const row of okRows) {
    assert.equal(row.status, 'ok', `${row.view} should be ok`);
    assert.match(row.text, /Aligned/);
    assert.match(row.text, /0\.0%/);
  }
  assert.match(await page.locator('#residuals-note').textContent(), /All 3 silhouette view\(s\) agree/);
  assert.equal(await page.locator('#send').isDisabled(), false, 'consistent scan leaves Send to printer enabled');

  // 2. Skewed 4-view box: right ranked first as Skewed (worst), send gated until ack checked
  await page.locator('#job-list .job-item').filter({ hasText: 'B10 Skewed 4-View Box' }).click({ timeout: 15000 });
  await page.locator('#residuals-table tbody tr[data-view="right"][data-status="skewed"]').waitFor({ timeout: 15000 });
  const skewedRows = await page.locator('#residuals-table tbody tr').evaluateAll((trs) => trs.map((tr) => ({
    view: tr.dataset.view,
    status: tr.dataset.status,
    text: tr.textContent,
  })));
  assert.equal(skewedRows.length, 4);
  assert.equal(skewedRows[0].view, 'right', 'worst skewed view ranked first');
  assert.equal(skewedRows[0].status, 'skewed');
  assert.match(skewedRows[0].text, /Skewed \(worst\)/);
  assert.equal(skewedRows[1].view, 'left', 'paired axis view ranked second');
  assert.match(await page.locator('#residuals-note').textContent(), /Ordered worst-first: right carries the largest residual/);

  assert.equal(await page.locator('#send').isDisabled(), true, 'skewed 4-view scan blocks Send to printer until reviewed');
  await page.locator('#reconciliation-ack').check();
  assert.equal(await page.locator('#send').isDisabled(), false, 'checking reconciliation ack unlocks Send to printer');

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 0, `desktop 1440x900 horizontal overflow: ${overflow}px`);
  assert.deepEqual(errors, [], `desktop errors: ${errors.join('; ')}`);
});

test('phone 412x915: per-view residuals table stacks cleanly with >= 44px acknowledgement row and zero overflow', { timeout: 120000 }, async (t) => {
  const fixture = await startFixture();
  const context = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });
  t.after(async () => { await context.close(); await fixture.close(); });
  await mountPlatformAssets(context);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`); });

  await seedBoxJob(fixture, 'B10 Phone Skewed', [['front', 60, 30], ['top', 60, 40], ['right', 40, 42], ['left', 40, 30]]);

  await page.goto(fixture.base + '/app');
  if (hasEditorFramework) {
    await page.locator('.ef-shell').waitFor();
    await page.locator('.ef-panes').getByRole('button', { name: 'Objects', exact: true }).tap();
    await page.locator('#job-list .job-item').filter({ hasText: 'B10 Phone Skewed' }).tap();
  } else {
    await page.locator('#job-list .job-item').filter({ hasText: 'B10 Phone Skewed' }).evaluate((el) => el.click());
  }
  await page.locator('#residuals-table tbody tr[data-view="right"]').waitFor({ timeout: 15000 });

  const firstView = await page.locator('#residuals-table tbody tr').first().getAttribute('data-view');
  assert.equal(firstView, 'right', 'phone residuals table also ranks right first');
  const ackBox = await page.locator('label.reconcile-ack').boundingBox();
  assert.ok(ackBox && ackBox.height >= 44, `phone reconciliation ack tap height >= 44px (got ${ackBox?.height})`);

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 0, `phone 412x915 horizontal overflow: ${overflow}px`);
  assert.deepEqual(errors, [], `phone errors: ${errors.join('; ')}`);
});
