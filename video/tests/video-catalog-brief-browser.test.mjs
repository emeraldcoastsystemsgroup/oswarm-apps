/**
 * -----------------------------------------------------------------------------
 * @module video/tests/video-catalog-brief-browser.test
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import Module, { createRequire } from 'node:module';
import path from 'node:path';

const PKG = path.resolve(import.meta.dirname, '..');
const STORE = path.resolve(PKG, '..');
const TOOLCHAIN = path.resolve(process.env.STORE_CI_TOOLCHAIN || path.join(STORE, 'scripts', 'toolchain'));
const req = createRequire(path.join(TOOLCHAIN, 'package.json'));
const express = req('express');
const yaml = req('js-yaml');
const { chromium } = req('playwright');

function loadCatalogModule() {
  const stubs = {
    express,
    '@/shared/logger': { createChildLogger: () => ({ error() {}, warn() {}, info() {}, debug() {} }) },
  };
  const orig = Module._load;
  Module._load = function patched(request, parent, isMain) {
    if (Object.prototype.hasOwnProperty.call(stubs, request)) return stubs[request];
    return orig.call(this, request, parent, isMain);
  };
  try {
    const file = req.resolve(path.join(PKG, 'routes', 'video-editor-catalog.js'));
    delete req.cache[file];
    return req(file);
  } finally {
    Module._load = orig;
  }
}

const catalogMod = loadCatalogModule();
const FAKE_BEARER = 'Bearer ' + 'replaceWithFixtureVideoJwt55';
const SEED = [
  { id: '11111111-1111-4111-8111-111111111111', ownerSub: 'alice', title: `Launch Teaser ${FAKE_BEARER}`, revision: 3, updatedAt: '2026-12-18T12:00:00.000Z' },
  { id: '22222222-2222-4222-8222-222222222222', ownerSub: 'alice', title: 'Alpha Cut token=replace-secret-9', revision: 7, updatedAt: '2026-12-17T10:00:00.000Z' },
  { id: '33333333-3333-4333-8333-333333333333', ownerSub: 'bob', title: 'Bob Private Project', revision: 9, updatedAt: '2026-12-19T14:00:00.000Z' },
];

const HARNESS_SCRIPT = `
import { createRpSheets } from '/api/video/editor/assets/editor-rp-sheets.mjs';
const select = document.getElementById('projectList');
const res = await fetch('/api/video/editor/catalog/summary');
const data = await res.json();
select.replaceChildren(new Option('Open a saved project…', ''), ...data.projects.map(p => new Option(p.title + ' · revision ' + p.revision, p.id)));
select.disabled = false;
const make = (tag, cls, text) => { const el = document.createElement(tag); if (cls) el.className = cls; if (text !== undefined) el.textContent = text; return el; };
const rp = createRpSheets({ doc: document, adapter: {}, exporter: {}, layers: {}, make, act: fn => fn, setStatus: () => {} });
const dialog = document.createElement('dialog');
dialog.className = 'ds-layer';
dialog.id = 'testProjectsSheet';
const body = document.createElement('div');
body.className = 'ds-layer-body';
body.append(rp.buildProjectCatalogNode(select, id => { document.getElementById('status').textContent = 'Picked ' + id; }));
dialog.append(body);
document.body.append(dialog);
document.getElementById('openProjectsHarnessBtn').addEventListener('click', () => dialog.showModal());
`;

let server;
let browser;
let origin;
const authState = { actor: { isActive: true, issuer: 'https://auth.example', sub: 'alice' }, denied: new Set() };

function buildApp() {
  const app = express();
  const router = express.Router();
  const env = {
    ctx: {
      pool: { connect() {} },
      authorization: {
        currentActor: () => authState.actor,
        authorize: async ({ permission }) => ({ allowed: !authState.denied.has(permission) }),
      },
      appPackageDir: PKG,
    },
    store: { list: async (owner) => SEED.filter((p) => p.ownerSub === owner.sub) },
  };
  catalogMod.registerProjectCatalogRoutes(router, env);
  router.get('/editor', (_r, res) => {
    const html = fs.readFileSync(path.join(PKG, 'tools', 'editor', 'editor.html'), 'utf8')
      .replace('<script src="/api/video/editor/assets/editor-concierge-early.js"></script>', '')
      .replace('<button id="newProject" type="button" disabled>New</button>',
        '<button id="openProjectsHarnessBtn" type="button">Open projects</button><button id="newProject" type="button" disabled>New</button>')
      .replace('<script type="module" src="/api/video/editor/assets/editor.mjs"></script>',
        '<script type="module" src="/api/video/editor/assets/harness.mjs"></script>');
    res.type('html').send(html);
  });
  router.get('/editor/assets/harness.mjs', (_r, res) => res.type('text/javascript').send(HARNESS_SCRIPT));
  router.get('/editor/assets/:asset', (r, res) => {
    const file = path.join(PKG, 'tools', 'editor', path.basename(r.params.asset));
    res.type(file.endsWith('.css') ? 'text/css' : 'text/javascript').sendFile(file);
  });
  app.use('/api/video', router);
  app.get('/shared/ui/css/:file', (_r, res) => res.type('text/css').send(''));
  app.get('/shared/ui/js/:file', (_r, res) => res.type('text/javascript').send(''));
  app.get('/favicon.ico', (_r, res) => res.status(204).end());
  return app;
}

before(async () => {
  server = http.createServer(buildApp());
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ headless: true });
});

after(async () => {
  await browser?.close();
  if (server) await new Promise((resolve) => server.close(resolve));
});

test('scrubVideoText, query allowlist, override-header detection, and Markdown brief work deterministically', () => {
  assert.equal(catalogMod.VIDEO_CALLER_OVERRIDE_HEADERS.length, 7);
  for (const h of catalogMod.VIDEO_CALLER_OVERRIDE_HEADERS) assert.equal(catalogMod.hasCallerOverrideHeader({ [h]: 'bob' }), true);
  assert.equal(catalogMod.hasCallerOverrideHeader({ accept: 'application/json' }), false);

  for (const bad of [{ owner: 'bob' }, { extra: '1' }, { sort: 'random' }, { q: ['a'] }, { minRevision: '0' }]) {
    assert.throws(() => catalogMod.parseVideoCatalogFilters(bad), /invalid_video_edit_query/);
  }
  const clean = catalogMod.scrubVideoText(`${FAKE_BEARER} api_key=replace-key`);
  assert.doesNotMatch(clean, /replaceWithFixture|replace-key/);
  const alice = SEED.filter((p) => p.ownerSub === 'alice');
  const filtered = catalogMod.filterAndSortVideoProjects(alice, { q: '', minRevision: 1, sort: 'revision_desc' });
  assert.equal(filtered[0].id, SEED[1].id);
  const md = catalogMod.videoProjectsToMarkdown(alice, filtered, { q: '', minRevision: 1, sort: 'revision_desc' }, '2026-12-19T12:00:00.000Z');
  assert.match(md, /^# Video Editor Projects Brief\n/);
  assert.doesNotMatch(md, /replaceWithFixture|replace-secret-9|Bob Private/);
});

test('GET/HEAD /editor/catalog/* enforce auth, 7 override headers, unknown queries, owner scope, headers, and keep 17 API tools + <=256 bindings', async () => {
  const base = `${origin}/api/video/editor/catalog`;
  authState.actor = null;
  assert.equal((await fetch(`${base}/summary`)).status, 401);
  authState.actor = { isActive: true, issuer: 'https://auth.example', sub: 'alice' };
  authState.denied.add('editor.read');
  assert.equal((await fetch(`${base}/export.md`)).status, 403);
  authState.denied.clear();

  for (const h of catalogMod.VIDEO_CALLER_OVERRIDE_HEADERS) {
    const r = await fetch(`${base}/export.md`, { headers: { [h]: 'bob' } });
    assert.equal(r.status, 400, `export.md refuses ${h}`);
    assert.equal((await r.json()).error, 'video_edit_caller_override_refused');
  }
  assert.equal((await fetch(`${base}/summary?extra=1`)).status, 400);
  assert.equal((await fetch(`${base}/export.json?owner=bob`)).status, 400);

  for (const [p, filename] of [
    ['/summary?sort=revision_desc', null],
    ['/export.json?sort=revision_desc', 'video-editor-projects.json'],
    ['/export.md?sort=revision_desc', 'video-editor-projects.md'],
  ]) {
    for (const method of ['GET', 'HEAD']) {
      const res = await fetch(`${base}${p}`, { method });
      assert.equal(res.status, 200, `${method} ${p}`);
      assert.equal(res.headers.get('cache-control'), 'private, no-store');
      assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
      if (filename) assert.equal(res.headers.get('content-disposition'), `attachment; filename="${filename}"`);
      const text = await res.text();
      if (method === 'HEAD') assert.equal(text.length, 0);
      else {
        assert.equal(Number(res.headers.get('content-length')), Buffer.byteLength(text, 'utf8'));
        assert.doesNotMatch(text, /replaceWithFixture|replace-secret-9|Bob Private|ownerSub/);
      }
    }
  }

  const cat = yaml.load(fs.readFileSync(path.join(PKG, 'authorization.yaml'), 'utf8'));
  const man = yaml.load(fs.readFileSync(path.join(PKG, 'oshal-app.yaml'), 'utf8'));
  assert.equal(man.tools.filter((t) => t.executor?.executorType === 'api').length, 17);
  assert.ok(cat.bindings.http.length <= 256, `bindings.http (${cat.bindings.http.length}) <= 256`);
  for (const p of ['/editor/catalog/summary', '/editor/catalog/export.json', '/editor/catalog/export.md']) {
    for (const method of ['GET', 'HEAD']) {
      const hit = cat.bindings.http.find((b) => b.method === method && b.path === p);
      assert.ok(hit, `missing binding ${method} ${p}`);
      assert.deepEqual(hit.allOf, ['editor.view', 'editor.read']);
    }
  }
});

async function assertSheetMetrics(page, label) {
  const metrics = await page.evaluate(() => {
    const ids = ['#videoCatalogSearch', '#exportVideoCatalogJson', '#exportVideoCatalogMd'];
    const heights = Object.fromEntries(ids.map((s) => [s, Math.round(document.querySelector(s).getBoundingClientRect().height)]));
    const chipHeights = Array.from(document.querySelectorAll('#videoCatalogSortChips .rp-catalog-chip'))
      .map((el) => Math.round(el.getBoundingClientRect().height));
    return {
      overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
      heights,
      chipHeights,
    };
  });
  assert.equal(metrics.overflowX, false, `zero horizontal overflow at ${label}`);
  for (const [sel, h] of Object.entries(metrics.heights)) assert.ok(h >= 44, `${label} ${sel} height >= 44px (${h})`);
  for (const h of metrics.chipHeights) assert.ok(h >= 44, `${label} chip height >= 44px (${h})`);
}

async function runViewportAudit(label, viewport, isMobile) {
  authState.actor = { isActive: true, issuer: 'https://auth.example', sub: 'alice' };
  authState.denied.clear();
  const ctx = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
  const page = await ctx.newPage();
  const errors = [];
  const failedReqs = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  page.on('response', (res) => { if (res.status() >= 400) failedReqs.push(`${res.status()} ${res.url()}`); });
  try {
    await page.goto(`${origin}/api/video/editor`, { waitUntil: 'networkidle' });
    assert.equal(Math.round(await page.evaluate(() => document.querySelector('header.bar').getBoundingClientRect().top)), 0);
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'skipTimeline');

    await page.locator('#openProjectsHarnessBtn').click();
    await page.locator('#videoCatalogSortChips .rp-catalog-chip').first().waitFor({ state: 'visible', timeout: 10000 });
    assert.match(await page.locator('#videoCatalogSummary').innerText(), /2 projects · 10 total revisions/);

    const revChip = page.locator('#videoCatalogSortChips .rp-catalog-chip[data-sort="revision_desc"]');
    await revChip.click();
    assert.equal(await revChip.getAttribute('aria-pressed'), 'true');
    await page.locator('#videoCatalogSearch').fill('Alpha');
    await page.waitForFunction(() => document.querySelectorAll('#videoCatalogList button').length === 1);

    const jsonHref = await page.locator('#exportVideoCatalogJson').getAttribute('href');
    const mdHref = await page.locator('#exportVideoCatalogMd').getAttribute('href');
    assert.equal(jsonHref, '/api/video/editor/catalog/export.json?q=Alpha&sort=revision_desc');
    assert.equal(mdHref, '/api/video/editor/catalog/export.md?q=Alpha&sort=revision_desc');

    for (const [href, fname] of [[jsonHref, 'video-editor-projects.json'], [mdHref, 'video-editor-projects.md']]) {
      const r = await ctx.request.get(`${origin}${href}`);
      assert.equal(r.status(), 200);
      assert.equal(r.headers()['cache-control'], 'private, no-store');
      assert.equal(r.headers()['x-content-type-options'], 'nosniff');
      assert.equal(r.headers()['content-disposition'], `attachment; filename="${fname}"`);
      assert.doesNotMatch(await r.text(), /replaceWithFixture|replace-secret-9|Bob Private/);
      assert.equal((await ctx.request.head(`${origin}${href}`)).status(), 200);
    }

    await assertSheetMetrics(page, label);
    assert.deepEqual(failedReqs, [], `zero failed responses: ${failedReqs.join('; ')}`);
    assert.deepEqual(errors, [], `zero console/page errors: ${errors.join('; ')}`);
  } finally {
    await ctx.close();
  }
}

test('desktop 1440x900: Video editor skip link, Your projects filter/sort chips, and JSON/Brief exports work cleanly', () => (
  runViewportAudit('desktop 1440x900', { width: 1440, height: 900 }, false)
));

test('phone 412x915: Video editor skip link, Your projects filter/sort chips, and JSON/Brief exports meet >= 44px with zero overflow', () => (
  runViewportAudit('phone 412x915', { width: 412, height: 915 }, true)
));
