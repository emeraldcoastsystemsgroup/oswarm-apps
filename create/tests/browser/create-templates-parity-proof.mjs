import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, startEditorFixture, inMenu } from './create-editor-fixture.mjs';
import { listTemplatesForAgent, templateProjectForAgent } from '../../tools/editor/agent-tools.mjs';

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const coreRoot = resolve(process.env.OSHAL_CORE_ROOT || resolve(packageRoot, '../../oshal'));
const platformRoot = resolve(process.env.OSHAL_PLATFORM_ROOT || resolve(packageRoot, '../../oshal-kernel/platform'));
const sharp = createRequire(resolve(coreRoot, 'package.json'))('sharp');

const LOGO_ID = '22222222-2222-4222-8222-222222222222';
const LOGO_SRC = `/api/create/project-assets/${LOGO_ID}`;
const BRAND_KIT = {
  version: 1, name: 'Emerald Studio',
  colors: { primary: '#0f766e', secondary: '#14b8a6', accent: '#f59e0b', dark: '#0f172a', light: '#f8fafc' },
  extras: [], fonts: { heading: 'Georgia', body: 'Arial' }, voice: 'Clear and direct',
  logo: { src: LOGO_SRC, width: 180, height: 84 },
};

let browser, logoPngBytes;
before(async () => {
  logoPngBytes = await sharp({ create: { width: 180, height: 84, channels: 4, background: { r: 245, g: 158, b: 11, alpha: 1 } } }).png().toBuffer();
  browser = await chromium.launch({ headless: true });
});
after(async () => { await browser?.close(); });

function stripIds(doc) {
  return {
    version: doc.version, width: doc.width, height: doc.height,
    background: doc.background, images: doc.images,
    layers: doc.layers.map(({ id: _id, ...rest }) => rest),
  };
}

function withTemplateRoutes(app, state) {
  state.assets.set(LOGO_ID, { asset: { id: LOGO_ID, src: LOGO_SRC, width: 180, height: 84, bytes: logoPngBytes.length }, bytes: logoPngBytes });
  app.get('/favicon.ico', (_req, res) => res.sendStatus(204));
  app.get('/api/create/brand-kit', (_req, res) => res.json({ kit: BRAND_KIT, revision: 1, permissions: { read: true, write: true } }));
  app.get('/api/create/templates', (_req, res) => {
    const templates = listTemplatesForAgent();
    res.json({ templates, count: templates.length });
  });
  app.post('/api/create/templates/:id/projects', (req, res) => {
    try {
      const applyBrand = req.body?.applyBrand !== false;
      const doc = templateProjectForAgent(req.params.id, { title: req.body?.title, applyBrand, brandKit: BRAND_KIT });
      const id = globalThis.crypto.randomUUID();
      const record = { id, title: doc.name, revision: 1, updatedAt: new Date().toISOString(), document: doc };
      state.projects.set(id, record);
      state.revisions.set(id, [structuredClone(record)]);
      state.successfulWrites++;
      res.status(201).json({ project: structuredClone(record), templateId: req.params.id, branded: applyBrand, brandKitRevision: applyBrand ? 1 : null });
    } catch (failure) {
      res.status(400).json({ error: 'invalid_template_id', detail: failure.message });
    }
  });
}

async function routePlatformPicker(context) {
  const pickerJs = await readFile(resolve(platformRoot, 'src/pages/cockpit/js/components/artifact-picker.js'), 'utf8').catch(() => '');
  const pickerCss = await readFile(resolve(platformRoot, 'src/pages/cockpit/js/components/artifact-picker.css'), 'utf8').catch(() => '');
  await context.route('**/api/artifacts/picker.js', route => route.fulfill({ status: 200, contentType: 'text/javascript; charset=utf-8', body: pickerJs }));
  await context.route('**/api/artifacts/picker.css', route => route.fulfill({ status: 200, contentType: 'text/css; charset=utf-8', body: pickerCss }));
}

async function openFreshEditor(t, viewport) {
  const fixture = await startEditorFixture({ extend: withTemplateRoutes });
  const context = await browser.newContext({ viewport, acceptDownloads: true });
  t.after(async () => { await context.close(); await fixture.close(); });
  await routePlatformPicker(context);
  const page = await context.newPage();
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(`${fixture.origin}/api/create/editor`, { waitUntil: 'networkidle' });
  await page.locator('.ef-shell').waitFor();
  return { fixture, page, errors };
}

test('desktop 1440x900: concierge create-list-templates + create-from-template match on-screen branded event-flyer layer-for-layer and export PNG', async t => {
  const { page, errors } = await openFreshEditor(t, { width: 1440, height: 900 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);

  // 1. Concierge list + create branded event-flyer
  const listRes = await page.evaluate(async () => (await fetch('/api/create/templates')).json());
  assert.equal(listRes.count, 8);
  assert.ok(listRes.templates.some(item => item.id === 'event-flyer'));

  const created = await page.evaluate(async () => {
    const r = await fetch('/api/create/templates/event-flyer/projects', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'event-flyer', title: 'Community Meetup Flyer' }),
    });
    return { status: r.status, body: await r.json() };
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.branded, true);
  assert.equal(created.body.project.title, 'Community Meetup Flyer');

  // 2. Open on-screen Templates gallery and start event-flyer (with Show in my brand checked)
  await page.locator('#openTemplates').click();
  await page.locator('#templateDialog').waitFor({ state: 'visible' });
  await page.locator('#templateGrid button[data-template-id="event-flyer"]').click();
  await page.locator('#canvasDimensions').filter({ hasText: '1080 × 1350' }).waitFor();

  const onScreenDoc = await page.evaluate(async () => (await import('/api/create/editor/editor-state.mjs')).state.project);
  assert.deepEqual(stripIds(onScreenDoc), stripIds(created.body.project.document), 'on-screen branded event-flyer matches concierge project layer-for-layer');

  // 3. Reopen concierge-created project via My projects and export PNG
  page.once('dialog', d => d.accept());
  await (await inMenu(page, '#openProjects')).click();
  await page.locator('.project-row').filter({ hasText: 'Community Meetup Flyer' }).getByRole('button', { name: 'Open', exact: true }).click();
  await page.locator('#documentTitle').filter({ hasText: 'Community Meetup Flyer' }).waitFor();

  await page.locator('#exportMenu > summary').click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#exportPng').click()]);
  const meta = await sharp(await readFile(await download.path())).metadata();
  assert.equal(meta.width, 1080); assert.equal(meta.height, 1350);

  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  assert.deepEqual(errors, []);
});

test('phone 412x915: Add sheet -> Templates starts branded event-flyer matching concierge API with zero horizontal overflow', async t => {
  const { page, errors } = await openFreshEditor(t, { width: 412, height: 915 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);

  const created = await page.evaluate(async () => {
    const r = await fetch('/api/create/templates/event-flyer/projects', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'event-flyer' }),
    });
    return r.json();
  });

  await page.locator('#addPrimary').click();
  await page.locator('.ef-sheet #openTemplates').click();
  await page.locator('#templateDialog').waitFor({ state: 'visible' });
  await page.locator('#templateGrid button[data-template-id="event-flyer"]').click();
  await page.locator('#canvasDimensions').filter({ hasText: '1080 × 1350' }).waitFor();

  const onScreenDoc = await page.evaluate(async () => (await import('/api/create/editor/editor-state.mjs')).state.project);
  assert.deepEqual(stripIds(onScreenDoc), stripIds(created.project.document));
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  assert.deepEqual(errors, []);
});
