import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, startEditorFixture, inMenu } from './create-editor-fixture.mjs';
import { resizeFormatsForAgent } from '../../tools/editor/agent-tools.mjs';
import { createTemplate } from '../../tools/editor/templates.mjs';

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const coreRoot = resolve(process.env.OSHAL_CORE_ROOT || resolve(packageRoot, '../../oshal'));
const platformRoot = resolve(process.env.OSHAL_PLATFORM_ROOT || resolve(packageRoot, '../../oshal-kernel/platform'));
const sharp = createRequire(resolve(coreRoot, 'package.json'))('sharp');

let browser;
before(async () => { browser = await chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

function withResizeRoutes(app, state) {
  app.get('/favicon.ico', (_req, res) => res.sendStatus(204));
  app.get('/api/create/brand-kit', (_req, res) => res.json({ kit: null, permissions: { read: true, write: false } }));
  app.post('/api/create/projects/:id/resize-formats', (req, res) => {
    const source = state.projects.get(req.params.id);
    if (!source) return res.status(404).json({ error: 'project_not_found' });
    try {
      const docs = resizeFormatsForAgent(source.document, req.body.formats);
      const created = docs.map(doc => {
        const id = globalThis.crypto.randomUUID();
        const record = { id, title: doc.name, revision: 1, updatedAt: new Date().toISOString(), document: doc };
        state.projects.set(id, record);
        state.revisions.set(id, [structuredClone(record)]);
        state.successfulWrites++;
        return structuredClone(record);
      });
      res.status(201).json({ sourceProjectId: source.id, projects: created });
    } catch (failure) {
      res.status(400).json({ error: 'invalid_resize_formats', detail: failure.message });
    }
  });
}

async function routePlatformPicker(context) {
  const pickerJs = await readFile(resolve(platformRoot, 'src/pages/cockpit/js/components/artifact-picker.js'), 'utf8').catch(() => '');
  const pickerCss = await readFile(resolve(platformRoot, 'src/pages/cockpit/js/components/artifact-picker.css'), 'utf8').catch(() => '');
  await context.route('**/api/artifacts/picker.js', route => route.fulfill({ status: 200, contentType: 'text/javascript; charset=utf-8', body: pickerJs }));
  await context.route('**/api/artifacts/picker.css', route => route.fulfill({ status: 200, contentType: 'text/css; charset=utf-8', body: pickerCss }));
}

function assertTextInside(doc, label) {
  const texts = doc.layers.filter(l => l.type === 'text');
  assert.ok(texts.length > 0, `${label}: expected text layers`);
  for (const t of texts) {
    assert.ok(t.x >= 0 && t.y >= 0 && t.x + t.w <= doc.width && t.y + t.h <= doc.height,
      `${label} [${t.name}] out of bounds: (${t.x},${t.y},${t.w},${t.h}) in ${doc.width}x${doc.height}`);
  }
}

async function openEditor(t, viewport, seedDoc) {
  const fixture = await startEditorFixture({ extend: withResizeRoutes });
  const seeded = fixture.seed(seedDoc);
  const context = await browser.newContext({ viewport, acceptDownloads: true });
  t.after(async () => { await context.close(); await fixture.close(); });
  await routePlatformPicker(context);
  const page = await context.newPage();
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(`${fixture.origin}/api/create/editor?project=${seeded.id}`, { waitUntil: 'networkidle' });
  await page.locator('.ef-shell').waitFor();
  return { fixture, seedId: seeded.id, page, errors };
}

test('desktop 1440x900: Resize to formats creates Square, Story and Banner copies with all text inside bounds, opens copy, exports PNG and verifies concierge route', async t => {
  const { fixture, seedId, page, errors } = await openEditor(t, { width: 1440, height: 900 }, createTemplate('event-flyer'));
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);

  await (await inMenu(page, '#resizeFormats')).click();
  await page.locator('#resizeFormatsDialog').waitFor({ state: 'visible' });
  await page.locator('#confirmResizeFormats').click();
  await page.locator('#resizeFormatsStatus').filter({ hasText: 'Created 3 resized projects.' }).waitFor();

  assert.equal(fixture.state.projects.size, 4, '1 original + 3 resized copies');
  const copies = [...fixture.state.projects.values()].filter(p => p.id !== seedId);
  assert.deepEqual(copies.map(c => [c.document.width, c.document.height]), [[1080, 1080], [1080, 1920], [1920, 1080]]);
  for (const copy of copies) assertTextInside(copy.document, copy.title);

  // Open the Banner (1920x1080) copy directly from the dialog results and export PNG
  const bannerRow = page.locator('#resizeFormatsResults .project-row').filter({ hasText: '1920 × 1080' });
  await bannerRow.getByRole('button', { name: 'Open', exact: true }).click();
  await page.locator('#canvasDimensions').filter({ hasText: '1920 × 1080' }).waitFor();

  await page.locator('#exportMenu > summary').click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#exportPng').click()]);
  const pngMeta = await sharp(await readFile(await download.path())).metadata();
  assert.equal(pngMeta.width, 1920); assert.equal(pngMeta.height, 1080);

  // Verify concierge multi-format API route creates copies identically
  const apiRes = await page.evaluate(async id => {
    const r = await fetch(`/api/create/projects/${id}/resize-formats`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, formats: [{ preset: 'square' }, { preset: 'story' }, { preset: 'banner' }] }),
    });
    return { status: r.status, body: await r.json() };
  }, seedId);
  assert.equal(apiRes.status, 201);
  assert.equal(apiRes.body.projects.length, 3);
  for (const p of apiRes.body.projects) assertTextInside(p.document, `api ${p.title}`);

  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  assert.deepEqual(errors, []);
});

test('phone 412x915: Document sheet -> Resize to formats creates 3 copies cleanly with zero horizontal overflow', async t => {
  const { fixture, seedId, page, errors } = await openEditor(t, { width: 412, height: 915 }, createTemplate('profile-banner'));
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);

  await (await inMenu(page, '#resizeFormats')).click();
  await page.locator('#resizeFormatsDialog').waitFor({ state: 'visible' });
  await page.locator('#confirmResizeFormats').click();
  await page.locator('#resizeFormatsStatus').filter({ hasText: 'Created 3 resized projects.' }).waitFor();

  const copies = [...fixture.state.projects.values()].filter(p => p.id !== seedId);
  assert.equal(copies.length, 3);
  assert.deepEqual(copies.map(c => [c.document.width, c.document.height]), [[1080, 1080], [1080, 1920], [1920, 1080]]);
  for (const copy of copies) assertTextInside(copy.document, `phone ${copy.title}`);

  await page.locator('#resizeFormatsResults .project-row').first().getByRole('button', { name: 'Open', exact: true }).click();
  await page.locator('#canvasDimensions').filter({ hasText: '1080 × 1080' }).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  assert.deepEqual(errors, []);
});
