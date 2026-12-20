/**
 * -----------------------------------------------------------------------------
 * @module scene-manifest-export-browser.test
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Module, { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PKG = path.resolve(HERE, '..');
const REPO = path.resolve(PKG, '..');
const PLATFORM = process.env.OSHAL_KERNEL_PLATFORM || process.env.OSHAL_PLATFORM_ROOT;
const toolchainDir = process.env.STORE_CI_TOOLCHAIN || path.join(REPO, 'scripts', 'toolchain');
const tcRoot = fs.existsSync(path.join(toolchainDir, 'package.json')) ? toolchainDir : path.dirname(toolchainDir);
const toolchain = createRequire(path.join(tcRoot, 'package.json'));
const express = toolchain('express');
const { chromium } = toolchain('playwright');
const require = createRequire(import.meta.url);

const exportLib = require(path.join(PKG, 'routes', 'project-export.js'));

const STUBS = {
  '@/shared/logger': { createChildLogger: () => ({ debug() {}, info() {}, warn() {}, error() {} }) },
  '@/shared/security/explicit-write-confirmation': {
    hasExplicitWriteConfirmation: (body) => Boolean(body && body.confirm === true),
    confirmationRequiredPayload: (guard, action) => ({ error: 'confirmation_required', guard, message: `${action} requires confirm: true.` }),
  },
};
const originalLoad = Module._load;
Module._load = function patched(request, parent, isMain) {
  if (STUBS[request]) return STUBS[request];
  if (!request.startsWith('.') && !path.isAbsolute(request) && !request.startsWith('node:') && !Module.builtinModules.includes(request) && String(parent?.filename || '').startsWith(PKG + path.sep)) {
    return originalLoad.call(this, toolchain.resolve(request), parent, isMain);
  }
  return originalLoad.call(this, request, parent, isMain);
};
const { createSceneStudioRoutes } = require(path.join(PKG, 'routes', 'scene-studio-routes.js'));
Module._load = originalLoad;
const { HASH, fakePool, fakeEngine } = require('./scene.fixture.cjs');

let engine, browser, dataRoot;
const servers = [];

before(async () => {
  engine = await fakeEngine({ fn: () => ({ text: 'ok', isError: false, changed: false, delta: { added: [], modified: [], deleted: [] } }) });
  dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'scene-export-'));
  browser = await chromium.launch({ headless: true });
}, { timeout: 120000 });

after(async () => {
  await browser?.close();
  for (const s of servers) { s.closeAllConnections?.(); await new Promise((r) => s.close(r)); }
  engine?.close();
  if (dataRoot) fs.rmSync(dataRoot, { recursive: true, force: true });
}, { timeout: 60000 });

test('project-export unit: formula neutralization, query validation, revision CSV, catalog summary/exports, and allowlisted manifest JSON', () => {
  assert.equal(exportLib.csvCell('=SUM(A1)'), "'=SUM(A1)");
  assert.equal(exportLib.csvCell('  =CMD()'), "'  =CMD()");
  assert.equal(exportLib.csvCell('+Action, 1'), `"'` + `+Action, 1"`);
  assert.deepEqual(exportLib.parseExportQuery({ q: 'save' }, true), { ok: true, q: 'save' });
  assert.equal(exportLib.parseExportQuery({ ownerSub: 'other' }, true).ok, false);
  assert.equal(exportLib.parseExportQuery({ q: 'save' }, false).ok, false);
  assert.deepEqual(exportLib.parseCatalogQuery({}), { ok: true, filters: { kind: 'all', q: '', sort: 'updated_desc' } });
  assert.deepEqual(exportLib.parseCatalogQuery({ kind: 'Godot', sort: 'title_asc', q: '  island  ' }), {
    ok: true,
    filters: { kind: 'godot', q: 'island', sort: 'title_asc' },
  });
  assert.equal(exportLib.parseCatalogQuery({ ownerSub: 'evil' }).ok, false);
  assert.equal(exportLib.parseCatalogQuery({ kind: ['godot', 'blender'] }).ok, false);
  assert.equal(exportLib.parseCatalogQuery({ sort: 'drop_table' }).ok, false);
  assert.equal(exportLib.parseCatalogQuery({ q: 'x'.repeat(121) }).ok, false);

  const revs = [
    { revision: 2, action: '=CMD write', detail: '+player.gd', file_count: 4, created_at: '2026-12-19T12:05:00.000Z' },
    { revision: 1, action: 'create', detail: '3d template', file_count: 3, created_at: '2026-12-19T12:00:00.000Z' },
  ];
  const csv = exportLib.revisionsToCsv(revs);
  const lines = csv.trimEnd().split('\r\n');
  assert.equal(lines[0], 'Revision,Action,Detail,File Count,Timestamp');
  assert.equal(lines[1], "2,'=CMD write,'+player.gd,4,2026-12-19T12:05:00.000Z");

  const project = {
    project_id: '11111111-1111-4111-8111-111111111111',
    owner_sub: 'secret-owner-sub',
    title: 'Island Scene',
    kind: 'godot',
    template: '3d',
    revision: 2,
    created_at: '2026-12-19T12:00:00.000Z',
    updated_at: '2026-12-19T12:05:00.000Z',
  };
  const files = new Map([
    ['main.tscn', Buffer.from('[gd_scene format=3]\n')],
    ['mesh.glb', Buffer.from([0x67, 0x6c, 0x54, 0x46, 0x00, 0x02])],
  ]);
  const manifest = exportLib.buildProjectManifestJson(project, files, revs, '2026-12-19T12:10:00.000Z');
  assert.equal(JSON.stringify(manifest).includes('secret-owner-sub'), false);
  assert.deepEqual(manifest.summary, { fileCount: 2, totalBytes: 26, textFiles: 1, binaryFiles: 1, revisionCount: 2 });

  const catalogRows = [
    { ...project, title: '=Zeta World', file_count: 4, total_bytes: 512, preview: { png: '/p.png' }, last_run: null, updated_at: '2026-12-19T12:05:00.000Z' },
    { ...project, project_id: '22222222-2222-4222-8222-222222222222', title: 'Alpha Cube', kind: 'blender', template: 'default', revision: 5, file_count: 2, total_bytes: 1024, preview: null, last_run: null, updated_at: '2026-12-19T11:00:00.000Z' },
  ];
  const sortedByTitle = exportLib.filterAndSortProjects(catalogRows, { kind: 'all', q: '', sort: 'title_asc' });
  assert.deepEqual(sortedByTitle.map((p) => p.title), ['=Zeta World', 'Alpha Cube']);
  const sortedByRev = exportLib.filterAndSortProjects(catalogRows, { kind: 'all', q: '', sort: 'revision_desc' });
  assert.deepEqual(sortedByRev.map((p) => p.revision), [5, 2]);
  const catCsv = exportLib.projectsToCsv(sortedByTitle);
  assert.match(catCsv, /^Project ID,Title,Kind,Template,Revision,File Count,Total Bytes,Has Preview,Has Run,Created At,Updated At/);
  assert.match(catCsv, /'=Zeta World,godot,3d,2,4,512,yes,no/);
  const catJson = exportLib.buildCatalogExportJson(catalogRows, sortedByTitle, { kind: 'all', q: '', sort: 'title_asc' }, '2026-12-19T12:20:00.000Z');
  assert.equal(JSON.stringify(catJson).includes('secret-owner-sub'), false);
  assert.deepEqual(catJson.summary, { total: 2, matched: 2, byKind: { godot: 1, blender: 1 }, withPreview: 1, withRun: 0, totalRevisions: 7, totalFiles: 6, totalBytes: 1536 });
});

async function startStudio() {
  const pool = fakePool();
  const app = express();
  app.use((req, _res, next) => {
    if (req.headers['x-test-anon'] === '1') {
      req.oidc = { isAuthenticated: () => false };
    } else {
      req.oidc = { user: { sub: String(req.headers['x-test-sub'] || 'scene-owner-a') }, isAuthenticated: () => true };
    }
    next();
  });
  app.use(express.json({ limit: '1mb' }));
  app.get('/favicon.ico', (_req, res) => res.status(204).end());
  app.get('/api/jarvis/', (_req, res) => res.type('text/html').send('<!doctype html><title>Concierge</title>'));
  if (PLATFORM && fs.existsSync(path.join(PLATFORM, 'src/shared/ui'))) {
    app.use('/shared/ui', express.static(path.join(PLATFORM, 'src/shared/ui')));
    app.use('/cockpit/css/themes', express.static(path.join(PLATFORM, 'src/pages/cockpit/css/themes')));
  }
  app.use('/api/scene-studio', createSceneStudioRoutes({ pool, appPackageDir: PKG }, {
    dataRoot,
    env: { SCENE_STUDIO_ENGINE_ADDR: `127.0.0.1:${engine.port}` },
    engineBuild: HASH,
  }));
  const server = app.listen(0, '127.0.0.1');
  servers.push(server);
  await new Promise((r) => server.once('listening', r));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, suffix, body, headers = {}) => {
    const res = await fetch(origin + '/api/scene-studio' + suffix, {
      method,
      headers: { 'Content-Type': 'application/json', ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, headers: res.headers, text: await res.text() };
  };
  return { origin, call };
}

test('compiled Scene Studio export routes enforce auth, owner isolation, query validation, and native attachments', async () => {
  const { call } = await startStudio();
  const created = await call('POST', '/projects', { kind: 'godot', title: '=CMD Island', template: '3d' });
  assert.equal(created.status, 201);
  const pid = JSON.parse(created.text).project.projectId;
  const saved = await call('PUT', `/projects/${pid}/files`, { path: 'player.gd', text: 'extends Node3D\n' });
  assert.equal(saved.status, 200);

  const anonRes = await call('GET', `/projects/${pid}/manifest.json`, undefined, { 'x-test-anon': '1' });
  assert.equal(anonRes.status, 401);

  const foreignRes = await call('GET', `/projects/${pid}/revisions.csv`, undefined, { 'x-test-sub': 'scene-owner-b' });
  assert.equal(foreignRes.status, 404);

  const badQuery = await call('GET', `/projects/${pid}/manifest.json?ownerSub=other`);
  assert.equal(badQuery.status, 400);

  const csvRes = await call('GET', `/projects/${pid}/revisions.csv?q=player.gd`);
  assert.equal(csvRes.status, 200);
  assert.match(csvRes.headers.get('content-disposition') || '', /^attachment; filename="_CMD_Island-r2-revisions\.csv"$/);
  assert.equal(csvRes.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(csvRes.headers.get('cache-control'), 'private, no-store');
  assert.match(csvRes.text, /^Revision,Action,Detail,File Count,Timestamp/);
  assert.match(csvRes.text, /path=player\.gd/);

  const headCsv = await call('HEAD', `/projects/${pid}/revisions.csv?q=player.gd`);
  assert.equal(headCsv.status, 200);
  assert.equal(headCsv.headers.get('cache-control'), 'private, no-store');
  assert.equal(headCsv.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(headCsv.text, '');

  const jsonRes = await call('GET', `/projects/${pid}/manifest.json`);
  assert.equal(jsonRes.status, 200);
  assert.match(jsonRes.headers.get('content-disposition') || '', /^attachment; filename="_CMD_Island-r2-manifest\.json"$/);
  assert.equal(jsonRes.headers.get('cache-control'), 'private, no-store');
  const manifest = JSON.parse(jsonRes.text);
  assert.equal(manifest.project.revision, 2);
  assert.ok(manifest.files.some((f) => f.path === 'player.gd'));
  assert.equal(jsonRes.text.includes('scene-owner-a'), false);

  const headMan = await call('HEAD', `/projects/${pid}/manifest.json`);
  assert.equal(headMan.status, 200);
  assert.equal(headMan.text, '');

  // Portfolio catalog summary and CSV/JSON exports (owner-isolated, GET & HEAD).
  await call('POST', '/projects', { kind: 'blender', title: 'Alpha Vessel', template: 'default' });
  await call('POST', '/projects', { kind: 'blender', title: 'Bob Secret Scene', template: 'default' }, { 'x-test-sub': 'scene-owner-b' });
  assert.equal((await call('GET', '/catalog/summary', undefined, { 'x-test-anon': '1' })).status, 401);
  assert.equal((await call('GET', '/catalog/summary?ownerSub=scene-owner-b')).status, 400);
  assert.equal((await call('GET', '/catalog/export.csv?kind=godot&kind=blender')).status, 400);

  const catSum = await call('GET', '/catalog/summary?sort=title_asc');
  assert.equal(catSum.status, 200);
  assert.equal(catSum.headers.get('cache-control'), 'private, no-store');
  assert.equal(catSum.headers.get('x-content-type-options'), 'nosniff');
  const catSumBody = JSON.parse(catSum.text);
  assert.equal(catSumBody.summary.total, 2);
  assert.deepEqual(catSumBody.summary.byKind, { godot: 1, blender: 1 });
  assert.equal(catSum.text.includes('Bob Secret Scene'), false);
  assert.equal(catSum.text.includes('scene-owner-a'), false);

  for (const [ep, disp] of [
    ['/catalog/export.csv?kind=godot&sort=revision_desc', /^attachment; filename="scene-studio-projects\.csv"$/],
    ['/catalog/export.json?kind=godot&sort=revision_desc', /^attachment; filename="scene-studio-projects\.json"$/],
  ]) {
    const getRes = await call('GET', ep);
    assert.equal(getRes.status, 200);
    assert.match(getRes.headers.get('content-disposition') || '', disp);
    assert.equal(getRes.headers.get('cache-control'), 'private, no-store');
    assert.equal(getRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(getRes.text.includes('Bob Secret Scene'), false);
    assert.equal(getRes.text.includes('scene-owner-a'), false);
    const headRes = await call('HEAD', ep);
    assert.equal(headRes.status, 200);
    assert.equal(headRes.text, '');
  }
  const headSum = await call('HEAD', '/catalog/summary');
  assert.equal(headSum.status, 200);
  assert.equal(headSum.text, '');
});

for (const vp of [
  { name: '1440x900', width: 1440, height: 900, phone: false },
  { name: '412x915', width: 412, height: 915, phone: true },
]) {
  test(`${vp.name}: Scene Studio filters projects, files, and revisions and serves native CSV/JSON exports`, { timeout: 30000 }, async (t) => {
    if (!PLATFORM || !fs.existsSync(path.join(PLATFORM, 'src/shared/ui/js/editor-foundation.js'))) {
      t.skip('OSHAL_KERNEL_PLATFORM required for full Scene Studio UI');
      return;
    }
    const { origin, call } = await startStudio();
    const g = JSON.parse((await call('POST', '/projects', { kind: 'godot', title: 'Island Adventure', template: '3d' })).text).project;
    await call('PUT', `/projects/${g.projectId}/files`, { path: 'scripts/player.gd', text: 'extends Node3D\n' });
    await call('POST', '/projects', { kind: 'blender', title: 'Wooden Boat', template: 'default' });

    const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, isMobile: vp.phone, hasTouch: vp.phone });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    page.on('response', (res) => { if (res.status() >= 400) errors.push(`http ${res.status()}: ${res.url()}`); });
    page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`); });
    await page.addInitScript(() => {
      try { localStorage.setItem('cockpit-theme', 'light-blue'); } catch {}
      const origInterval = window.setInterval;
      const origTimeout = window.setTimeout;
      window.setInterval = (fn, delay, ...rest) => origInterval(fn, delay >= 4000 ? 3600000 : delay, ...rest);
      window.setTimeout = (fn, delay, ...rest) => origTimeout(fn, delay === 4000 ? 3600000 : delay, ...rest);
    });

    try {
      await page.goto(`${origin}/api/scene-studio/app`, { waitUntil: 'domcontentloaded' });
      await page.locator('.ef-shell').waitFor();
      await page.waitForSelector('#home-cards .scene-card');
      assert.equal(await page.locator('#home-cards .scene-card').count(), 2);
      assert.equal(await page.locator('a.scene-skip-link').getAttribute('href'), '#scene-workspace');
      assert.equal(await page.locator('#scene-workspace').getAttribute('tabindex'), '-1');
      assert.match(await page.locator('#home-filter-summary').innerText(), /2 projects · 1 Godot · 1 Blender/);

      // Sort projects by Title A-Z and verify dynamic portfolio CSV/JSON links + real attachment downloads.
      await page.selectOption('#project-sort', 'title_asc');
      assert.deepEqual(await page.locator('#home-cards .scene-card-title').allTextContents(), ['Island Adventure', 'Wooden Boat']);
      await page.selectOption('#project-sort', 'revision_desc');
      assert.deepEqual(await page.locator('#home-cards .scene-card-title').allTextContents(), ['Island Adventure', 'Wooden Boat']);
      assert.equal(await page.getAttribute('#export-catalog-csv', 'href'), '/api/scene-studio/catalog/export.csv?sort=revision_desc');
      assert.equal(await page.getAttribute('#export-catalog-json', 'href'), '/api/scene-studio/catalog/export.json?sort=revision_desc');

      if (vp.phone) {
        for (const sel of ['#project-search', '#project-kind-filter', '#project-sort', '#export-catalog-csv', '#export-catalog-json']) {
          const box = await page.locator(sel).boundingBox();
          assert.ok(box && box.height >= 44, `${vp.name}: ${sel} height ${box?.height} < 44px`);
        }
      }

      // Filter Projects list by kind + keyword and fetch live portfolio CSV/JSON attachments.
      await page.selectOption('#project-kind-filter', 'godot');
      await page.fill('#project-search', 'Island');
      assert.equal(await page.locator('#home-cards .scene-card').count(), 1);
      assert.match(await page.locator('#home-filter-summary').innerText(), /Showing 1 of 2 projects · 1 Godot · 0 Blender/);
      const catCsvHref = await page.getAttribute('#export-catalog-csv', 'href');
      const catJsonHref = await page.getAttribute('#export-catalog-json', 'href');
      assert.equal(catCsvHref, '/api/scene-studio/catalog/export.csv?kind=godot&q=Island&sort=revision_desc');
      assert.equal(catJsonHref, '/api/scene-studio/catalog/export.json?kind=godot&q=Island&sort=revision_desc');
      const [c1, c2] = await Promise.all([catCsvHref, catJsonHref].map((h) => context.request.get(`${origin}${h}`)));
      assert.equal(c1.status(), 200);
      assert.match(c1.headers()['content-disposition'] || '', /^attachment; filename="scene-studio-projects\.csv"$/);
      assert.match(await c1.text(), /Island Adventure,godot/);
      assert.equal(c2.status(), 200);
      assert.equal(JSON.parse(await c2.text()).summary.matched, 1);

      // Open project and verify Script & build file filter + History revision filter & native exports.
      await page.locator('#home-cards .scene-card').first().click();
      await page.locator('#project-rev', { hasText: 'revision 2' }).waitFor();
      await page.getByRole('tab', { name: 'Script & build' }).click();
      await page.locator('#file-filter').waitFor();
      await page.fill('#file-filter', 'player.gd');
      assert.equal(await page.locator('#file-list li').count(), 1);
      if (vp.phone) {
        const fBox = await page.locator('#file-filter').boundingBox();
        assert.ok(fBox && fBox.height >= 44, `${vp.name}: #file-filter height ${fBox?.height} < 44px`);
      }

      // Open Revision history disclosure (header <details id="scene-history"> on desktop, ⋯ More sheet on phone).
      if (vp.phone) {
        await page.getByRole('button', { name: '⋯ More' }).click();
        await page.locator('.ef-sheet #scene-history').waitFor();
        await page.locator('.ef-sheet #scene-history > summary').click();
      } else {
        await page.locator('#scene-history > summary').click();
      }
      await page.locator('#revision-filter').waitFor();
      assert.equal(
        await page.getAttribute('#export-revisions-csv', 'href'),
        `/api/scene-studio/projects/${g.projectId}/revisions.csv`,
      );
      assert.equal(
        await page.getAttribute('#export-manifest-json', 'href'),
        `/api/scene-studio/projects/${g.projectId}/manifest.json`,
      );

      await page.fill('#revision-filter', 'player.gd');
      assert.equal(await page.locator('#revision-list li').count(), 1);
      const filteredCsvHref = await page.getAttribute('#export-revisions-csv', 'href');
      const manHref = await page.getAttribute('#export-manifest-json', 'href');
      assert.equal(filteredCsvHref, `/api/scene-studio/projects/${g.projectId}/revisions.csv?q=player.gd`);

      const [r1, r2] = await Promise.all([filteredCsvHref, manHref].map((h) => context.request.get(`${origin}${h}`)));
      assert.equal(r1.status(), 200);
      assert.match(r1.headers()['content-disposition'] || '', /^attachment; filename="Island_Adventure-r2-revisions\.csv"$/);
      assert.match(await r1.text(), /path=scripts\/player\.gd/);
      assert.equal(r2.status(), 200);
      assert.match(r2.headers()['content-disposition'] || '', /^attachment; filename="Island_Adventure-r2-manifest\.json"$/);

      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(overflow <= 1, `${vp.name}: horizontal overflow ${overflow}px`);
      if (vp.phone) {
        for (const sel of ['#revision-filter', '#export-revisions-csv', '#export-manifest-json']) {
          const box = await page.locator(sel).boundingBox();
          assert.ok(box && box.height >= 44, `${vp.name}: ${sel} height ${box?.height} < 44px`);
        }
      }
      assert.deepEqual(errors, [], `${vp.name}: unexpected browser errors: ${errors.join('; ')}`);
    } finally {
      await context.close();
    }
  });
}
