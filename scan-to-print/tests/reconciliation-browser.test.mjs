import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import fixtureModule from './routes-core.fixture.js';

const { startFixture, json, photo, coreRequire } = fixtureModule;
const { chromium } = coreRequire('playwright');
const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const platformRoot = resolve(process.env.OSHAL_PLATFORM_ROOT || resolve(packageRoot, '../../oshal-kernel/platform'));

let browser;
before(async () => { browser = await chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

async function mountPlatformAssets(context) {
  await context.route('**/favicon.ico', route => route.fulfill({ status: 204, body: '' }));
  await context.route('**/cockpit/css/themes/*.css', async route => {
    const file = new URL(route.request().url()).pathname.split('/').pop();
    const css = await readFile(resolve(platformRoot, 'src/pages/cockpit/css/themes', file), 'utf8').catch(() => '');
    await route.fulfill({ status: 200, contentType: 'text/css; charset=utf-8', body: css });
  });
}

async function seedConflictingJob(fixture) {
  const created = await fixture.call('/jobs', json('POST', { title: 'CAD-07 conflict block' }));
  assert.equal(created.status, 201);
  const id = created.body.job.job_id;
  const up = await fixture.uploadPhotos(id, [
    ['front.png', await photo(60, 30)],
    ['top.png', await photo(60, 40)],
    ['right.png', await photo(40, 30)],
  ]);
  assert.equal(up.status, 201);
  for (const [index, view] of ['front', 'top', 'right'].entries()) {
    const patch = await fixture.call(`/jobs/${id}/images/${up.body.images[index].image_id}`, json('PATCH', { view }));
    assert.equal(patch.status, 200);
  }
  const dims = await fixture.call(`/jobs/${id}`, json('PATCH', {
    knownDimensions: [{ axis: 'x', mm: 80 }, { axis: 'y', mm: 40 }, { axis: 'z', mm: 30 }],
  }));
  assert.equal(dims.status, 200);
  const rec = await fixture.call(`/jobs/${id}/reconstruct`, json('POST', { resolution: 48, smoothIterations: 0 }));
  assert.equal(rec.status, 200, JSON.stringify(rec.body));
  return { id, report: rec.body.report };
}

test('desktop 1440x900: contradictory 60x40x30 views with 80x40x30 ruler entries show reconciliation table, warnings, review gate and SVG banner', { timeout: 120000 }, async t => {
  const fixture = await startFixture();
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  t.after(async () => { await context.close(); await fixture.close(); });
  await mountPlatformAssets(context);
  const page = await context.newPage(), pageErrors = [], consoleErrors = [];
  page.setDefaultTimeout(20000);
  page.on('pageerror', err => pageErrors.push(err.message));
  page.on('console', msg => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });

  const seeded = await seedConflictingJob(fixture);
  await page.goto(fixture.base + '/app');
  await page.locator('.ef-shell').waitFor();
  await page.locator('#job-list .job-item').filter({ hasText: 'CAD-07 conflict block' }).click();
  await page.locator('#reconciliation-panel').waitFor({ state: 'visible' });

  // Alert exposes mismatch and explicitly disclaims manufacturing accuracy.
  const alertText = await page.locator('#reconciliation-alert').textContent();
  assert.match(alertText, /Review required/);
  assert.match(alertText, /80\.0/);
  assert.match(alertText, /Not a manufacturing accuracy claim/i);

  // Semantic reconciliation table displays requested 80.0 mm separately from ~70 mm actual mesh.
  const xRow = page.locator('#reconciliation-table tbody tr[data-axis="x"]');
  assert.equal(await xRow.evaluate(node => node.classList.contains('mismatch')), true);
  assert.match(await xRow.locator('td').nth(0).textContent(), /80\.0 mm/);
  const actualXText = await xRow.locator('td').nth(1).textContent();
  const actualX = Number(/([\d.]+)/.exec(actualXText)?.[1]);
  assert.ok(actualX >= 67 && actualX <= 73, `expected ~70 mm actual X in table, got ${actualXText}`);

  // Conflicting-view proportion warnings are retained in the report.
  const warnings = await page.locator('#report ul.warnings li').allTextContents();
  assert.ok(warnings.some(w => /front/i.test(w) && /%/.test(w)), JSON.stringify(warnings));
  assert.ok(warnings.some(w => /top/i.test(w) && /%/.test(w)), JSON.stringify(warnings));

  // Send to printer stays disabled until explicit review acknowledgement is checked.
  assert.equal(await page.locator('#send').isDisabled(), true);
  assert.equal(await page.locator('#print-review-note').isVisible(), true);

  // Export sheet also warns about the measurement mismatch.
  await page.locator('#tool-export').click();
  await page.locator('#export-sheet[open]').waitFor();
  assert.equal(await page.locator('#export-review-note').isVisible(), true);
  assert.match(await page.locator('#export-review-note').textContent(), /Measurement mismatch/);
  await page.locator('#export-sheet [data-stp-close]').click();

  // Checking review acknowledgement unlocks Send to printer.
  await page.locator('#reconciliation-ack').check();
  assert.equal(await page.locator('#send').isDisabled(), false);
  assert.equal(await page.locator('#print-review-note').isVisible(), false);
  assert.match(await page.locator('#reconciliation-status').textContent(), /Review acknowledged/);

  // Served engineering drawing SVG carries top review banner and separate mesh/requested labels.
  const svgRes = await fetch(`${fixture.base}/jobs/${seeded.id}/artifacts/svg`);
  assert.equal(svgRes.status, 200);
  const svgText = await svgRes.text();
  assert.ok(svgText.includes('REVIEW REQUIRED — REQUESTED VS ACTUAL MESH MISMATCH'));
  assert.match(svgText, /mesh \(req 80\.0\)/);

  // Editing scale retires outputs and resets review acknowledgement cleanly.
  await page.locator('#dim-x').fill('60');
  assert.equal(await page.locator('#send').isDisabled(), true);

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 0, `desktop 1440x900 horizontal overflow: ${overflow}px`);
  assert.deepEqual(pageErrors, []);
  assert.deepEqual(consoleErrors, []);
});

test('phone 412x915: reconciliation table stacks cleanly, meets touch targets, unlocks print review and has zero horizontal overflow', { timeout: 120000 }, async t => {
  const fixture = await startFixture();
  const context = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });
  t.after(async () => { await context.close(); await fixture.close(); });
  await mountPlatformAssets(context);
  const page = await context.newPage(), pageErrors = [], consoleErrors = [];
  page.setDefaultTimeout(20000);
  page.on('pageerror', err => pageErrors.push(err.message));
  page.on('console', msg => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });

  await seedConflictingJob(fixture);
  await page.goto(fixture.base + '/app');
  await page.locator('.ef-shell').waitFor();
  await page.locator('.ef-panes').getByRole('button', { name: 'Objects', exact: true }).tap();
  await page.locator('#job-list .job-item').filter({ hasText: 'CAD-07 conflict block' }).tap();
  await page.locator('#reconciliation-panel').waitFor({ state: 'visible' });

  const ackLabelBox = await page.locator('label.reconcile-ack').boundingBox();
  assert.ok(ackLabelBox && ackLabelBox.height >= 44, `ack label height ${ackLabelBox?.height}px < 44px`);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'phone main view has zero horizontal overflow');

  // Verify Properties sheet shows Print disabled until acknowledged.
  await page.locator('.ef-panes').getByRole('button', { name: 'Properties', exact: true }).tap();
  await page.locator('#print-step').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#send').isDisabled(), true);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'phone properties sheet has zero horizontal overflow');
  await page.getByRole('button', { name: 'Close inspector', exact: true }).tap();

  // Check acknowledgement on Model pane, then confirm Send unlocks in Properties sheet.
  await page.locator('#reconciliation-ack').check();
  await page.locator('.ef-panes').getByRole('button', { name: 'Properties', exact: true }).tap();
  assert.equal(await page.locator('#send').isDisabled(), false);

  assert.deepEqual(pageErrors, []);
  assert.deepEqual(consoleErrors, []);
});
