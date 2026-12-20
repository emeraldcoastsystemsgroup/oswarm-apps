import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, startEditorFixture, inMenu } from './create-editor-fixture.mjs';
import { applyOperation, createProject } from '../../tools/editor/model.mjs';
import { copyProjectForAgent, exportProjectSvgForAgent, importProjectForAgent } from '../../tools/editor/agent-tools.mjs';

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const platformRoot = resolve(process.env.OSHAL_PLATFORM_ROOT || resolve(packageRoot, '../../oshal-kernel/platform'));

let browser;
before(async () => { browser = await chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

const DESKTOP = { viewport: { width: 1440, height: 900 } };
const PHONE = { viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true };

async function routePlatformPicker(context) {
  const pickerJs = await readFile(resolve(platformRoot, 'src/pages/cockpit/js/components/artifact-picker.js'), 'utf8').catch(() => '');
  const pickerCss = await readFile(resolve(platformRoot, 'src/pages/cockpit/js/components/artifact-picker.css'), 'utf8').catch(() => '');
  await context.route('**/api/artifacts/picker.js', route => route.fulfill({ status: 200, contentType: 'text/javascript; charset=utf-8', body: pickerJs }));
  await context.route('**/api/artifacts/picker.css', route => route.fulfill({ status: 200, contentType: 'text/css; charset=utf-8', body: pickerCss }));
}

function extendFileToolRoutes(app, state) {
  app.get('/favicon.ico', (_req, res) => res.sendStatus(204));
  app.get('/api/create/brand-kit', (_req, res) => res.json({ kit: null, revision: 0, permissions: { read: true, write: true } }));
  app.get('/api/create/region-edit-provider', (_req, res) => res.json({ configured: false }));
  app.get('/api/create/projects/:id/psd-source', (_req, res) => res.json({ hasSource: false }));

  app.post('/api/create/projects/import', (req, res) => {
    if (!state.permissions.view || !state.permissions.create) return res.status(403).json({ error: 'synthetic_permission_denied' });
    const doc = importProjectForAgent(req.body.document, { title: req.body.title });
    const now = new Date().toISOString();
    const record = { id: randomUUID(), title: doc.name, revision: 1, createdAt: now, updatedAt: now, document: structuredClone(doc) };
    state.projects.set(record.id, record);
    state.revisions.set(record.id, [structuredClone(record)]);
    state.successfulWrites++;
    res.status(201).json({ project: structuredClone(record) });
  });

  app.post('/api/create/projects/:id/copy', (req, res) => {
    if (!state.permissions.view || !state.permissions.read || !state.permissions.create) {
      return res.status(403).json({ error: 'synthetic_permission_denied' });
    }
    const source = state.projects.get(req.params.id);
    if (!source) return res.status(404).json({ error: 'project_not_found' });
    const doc = copyProjectForAgent(source.document, { title: req.body?.title });
    const now = new Date().toISOString();
    const record = { id: randomUUID(), title: doc.name, revision: 1, createdAt: now, updatedAt: now, document: structuredClone(doc) };
    state.projects.set(record.id, record);
    state.revisions.set(record.id, [structuredClone(record)]);
    state.successfulWrites++;
    res.status(201).json({ sourceProjectId: source.id, project: structuredClone(record) });
  });

  app.get('/api/create/projects/:id/export-svg', (req, res) => {
    if (!state.permissions.view || !state.permissions.read || !state.permissions.export) {
      return res.status(403).json({ error: 'synthetic_permission_denied' });
    }
    const source = state.projects.get(req.params.id);
    if (!source) return res.status(404).json({ error: 'project_not_found' });
    try {
      const svg = exportProjectSvgForAgent(source.document);
      res.json({ projectId: source.id, title: source.title, revision: source.revision, mimeType: 'image/svg+xml', svg });
    } catch (error) {
      res.status(400).json({ error: 'svg_export_unsupported', detail: error.message });
    }
  });
}

function samplePosterDocument() {
  let doc = createProject({ name: 'Wave 19 Poster', width: 640, height: 480, background: '#0f172a' });
  doc = applyOperation(doc, {
    type: 'add',
    layer: { id: 'card', type: 'rect', shape: 'rounded-rectangle', radius: 18, name: 'Card', x: 120, y: 100, w: 400, h: 280, fill: '#0ea5e9' },
  });
  doc = applyOperation(doc, {
    type: 'add',
    layer: { id: 'title', type: 'text', name: 'Title', text: 'Create File Tools', x: 150, y: 140, w: 340, h: 90, fontSize: 36, fontWeight: 700, fill: '#ffffff', align: 'center' },
  });
  return doc;
}

async function runFileToolsProof(t, device, label) {
  const fixture = await startEditorFixture({ extend: extendFileToolRoutes });
  const context = await browser.newContext(device);
  t.after(async () => { await context.close(); await fixture.close(); });
  await routePlatformPicker(context);
  await context.addInitScript(() => {
    localStorage.setItem('cockpit-theme', 'light-blue');
    localStorage.setItem('cockpit-application-colors', 'false');
  });

  const source = fixture.seed(samplePosterDocument());

  // 1. Concierge Save a copy
  const copyRes = await fetch(`${fixture.origin}/api/create/projects/${source.id}/copy`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: source.id, title: 'Wave 19 Poster Copy' }),
  });
  assert.equal(copyRes.status, 201);
  const { project: copied } = await copyRes.json();
  assert.equal(copied.title, 'Wave 19 Poster Copy');
  assert.deepEqual(copied.document.layers, source.document.layers);

  // 2. Concierge Export SVG
  const svgRes = await fetch(`${fixture.origin}/api/create/projects/${source.id}/export-svg`);
  assert.equal(svgRes.status, 200);
  const svgBody = await svgRes.json();
  assert.equal(svgBody.mimeType, 'image/svg+xml');
  assert.match(svgBody.svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="640" height="480"/);

  // 3. Concierge Import Editable Project JSON
  const importRes = await fetch(`${fixture.origin}/api/create/projects/import`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ document: source.document, title: 'Wave 19 Imported' }),
  });
  assert.equal(importRes.status, 201);
  const { project: imported } = await importRes.json();
  assert.equal(imported.title, 'Wave 19 Imported');

  // Open the imported project in Chromium, confirm SVG round-trip & live canvas pixel proof.
  const page = await context.newPage();
  const errors = [];
  page.setDefaultTimeout(7000);
  page.on('console', msg => { if (msg.type() === 'error') errors.push(`console: ${msg.text()}`); });
  page.on('pageerror', err => errors.push(`pageerror: ${err.message}`));
  page.on('dialog', async d => { errors.push(`unexpected dialog: ${d.type()}`); await d.dismiss(); });

  await page.goto(`${fixture.origin}/api/create/editor?project=${imported.id}`);
  await page.locator('.ef-shell').waitFor();
  await page.locator('#saveStatus').filter({ hasText: 'Saved · revision 1' }).waitFor();
  assert.equal(await page.locator('#documentTitle').textContent(), 'Wave 19 Imported');
  assert.equal(await page.locator('#layerCount').textContent(), '2');

  // Verify sky-blue card pixel at (320, 320) and verify exported SVG parses & re-imports cleanly in browser DOMParser.
  const probe = await page.evaluate(async svgText => {
    const c = document.getElementById('artboard');
    const px = [...c.getContext('2d').getImageData(320, 320, 1, 1).data];
    const { importVectorSvg } = await import('/api/create/editor/vector-svg.mjs');
    const roundTripped = importVectorSvg(svgText);
    const textLayer = roundTripped.project.layers.find(l => l.type === 'text');
    return { px, importedLayers: roundTripped.project.layers.length, text: textLayer?.text, overflow: document.documentElement.scrollWidth > window.innerWidth + 1 };
  }, svgBody.svg);
  assert.equal(probe.overflow, false, `${label}: zero horizontal overflow`);
  assert.ok(Math.abs(probe.px[0] - 14) <= 4 && Math.abs(probe.px[1] - 165) <= 4 && Math.abs(probe.px[2] - 233) <= 4, `${label}: imported card renders sky blue`);
  assert.equal(probe.importedLayers, 3, `${label}: server SVG round-trips background + card + text through browser importVectorSvg`);
  assert.equal(probe.text, 'Create File Tools', `${label}: server SVG preserves text payload`);

  // 4. Concierge Delete with stale baseRevision returns 409, then exact baseRevision deletes cleanly.
  const staleDel = await fetch(`${fixture.origin}/api/create/projects/${copied.id}`, {
    method: 'DELETE',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: copied.id, baseRevision: 99 }),
  });
  assert.equal(staleDel.status, 409);

  const okDel = await fetch(`${fixture.origin}/api/create/projects/${copied.id}`, {
    method: 'DELETE',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: copied.id, baseRevision: 1 }),
  });
  assert.equal(okDel.status, 204);

  // Open My projects dialog and verify source + imported remain while deleted copy is gone.
  const openProjectsBtn = await inMenu(page, '#openProjects');
  if (device.hasTouch) await openProjectsBtn.tap(); else await openProjectsBtn.click();
  await page.locator('#projectDialog').waitFor({ state: 'visible' });
  await page.locator('#projectList .project-row').first().waitFor();
  const titles = await page.locator('#projectList .project-row strong').allTextContents();
  assert.ok(titles.includes('Wave 19 Poster'), `${label}: source retained`);
  assert.ok(titles.includes('Wave 19 Imported'), `${label}: imported retained`);
  assert.ok(!titles.includes('Wave 19 Poster Copy'), `${label}: deleted copy removed`);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true, `${label}: zero overflow with My projects open`);
  assert.deepEqual(errors, [], `${label} errors: ${errors.join('; ')}`);
}

test('CREATE-TOOL-CREATE-26 concierge file tools pass Chromium E2E at 1440x900 desktop', async t => {
  await runFileToolsProof(t, DESKTOP, 'desktop 1440x900');
});

test('CREATE-TOOL-CREATE-26 concierge file tools pass Chromium E2E at 412x915 phone', async t => {
  await runFileToolsProof(t, PHONE, 'phone 412x915');
});
