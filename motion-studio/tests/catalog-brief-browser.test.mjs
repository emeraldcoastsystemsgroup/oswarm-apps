/**
 * -----------------------------------------------------------------------------
 * @module motion-studio/tests/catalog-brief-browser.test
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import {
  CALLER_OVERRIDE_HEADERS,
  hasOverrideHeader,
  scrubMotionText,
  projectsToMarkdown,
  mountMotionCatalogRoutes,
} from '../routes/catalog-export.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const STORE = path.resolve(ROOT, '..');
const TOOLCHAIN = path.resolve(process.env.STORE_CI_TOOLCHAIN || path.join(STORE, 'scripts', 'toolchain'));
const req = createRequire(path.join(TOOLCHAIN, 'package.json'));
const express = req('express');
const yaml = req('js-yaml');
const { chromium } = req('playwright');

const FAKE_BEARER = 'Bearer ' + 'replaceWithFixtureMotionJwt99';
const SEED = [
  { id: 'comp-1', owner_sub: 'alice', title: `Intro ${FAKE_BEARER}`, revision: 4, updatedAt: '2026-12-18T15:00:00.000Z' },
  { id: 'comp-2', owner_sub: 'alice', title: 'Alpha Title token=replace-secret-1', revision: 8, updatedAt: '2026-12-17T11:00:00.000Z' },
  { id: 'comp-bob', owner_sub: 'bob', title: 'Bob Private Comp', revision: 9, updatedAt: '2026-12-19T10:00:00.000Z' },
];

let server;
let browser;
let origin;

function buildApp() {
  const app = express();
  const router = express.Router();
  const run = (_perm, fn) => async (r, res) => {
    const actor = r.headers['x-test-actor'] ?? 'alice';
    if (actor === 'none') { res.status(401).json({ error: 'unauthorized' }); return; }
    if (r.headers['x-test-deny']) { res.status(403).json({ error: 'forbidden' }); return; }
    try {
      const out = await fn(r, { list: async () => SEED.filter((p) => p.owner_sub === actor) });
      if (out && typeof out.send === 'function') out.send(res);
      else res.json(out);
    } catch (err) {
      res.status(err?.status || 500).json({ error: err?.code || err?.message || 'error' });
    }
  };
  mountMotionCatalogRoutes(router, run);
  router.get('/app', (_r, res) => res.type('html').sendFile(path.join(ROOT, 'tools', 'workbench.html')));
  router.get('/ui/workbench.css', (_r, res) => res.type('text/css').sendFile(path.join(ROOT, 'tools', 'workbench.css')));
  router.get('/ui/catalog-tools.mjs', (_r, res) => res.type('text/javascript').sendFile(path.join(ROOT, 'tools', 'catalog-tools.mjs')));
  router.get('/ui/workbench.mjs', (_r, res) => res.type('text/javascript').send(
    "import { syncMotionCatalogTools } from './catalog-tools.mjs'; fetch('/api/motion-studio/projects').then(r => r.json()).then(d => syncMotionCatalogTools(d.projects));",
  ));
  router.get('/projects', (_r, res) => res.json({ projects: SEED.filter((p) => p.owner_sub === 'alice') }));
  app.use('/api/motion-studio', router);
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

test('scrubMotionText, 7-header override detection, and projectsToMarkdown work deterministically', () => {
  assert.equal(CALLER_OVERRIDE_HEADERS.length, 7);
  for (const h of CALLER_OVERRIDE_HEADERS) assert.equal(hasOverrideHeader({ [h]: 'bob' }), true);
  assert.equal(hasOverrideHeader({ accept: 'text/markdown' }), false);

  const clean = scrubMotionText(`${FAKE_BEARER} api_key=replace-key`);
  assert.doesNotMatch(clean, /replaceWithFixture|replace-key/);
  const alice = SEED.filter((p) => p.owner_sub === 'alice');
  const md = projectsToMarkdown(alice, [alice[1]], { q: 'Alpha', minRevision: 1, sort: 'revision_desc' }, '2026-12-19T12:00:00.000Z');
  assert.match(md, /^# Motion Studio Compositions Brief\n/);
  assert.match(md, /Total compositions: 2 \(12 total revisions, highest r8\)/);
  assert.doesNotMatch(md, /replace-secret-1|owner_sub|Bob Private/);
});

test('GET/HEAD /catalog/export.md and sibling routes refuse unauth, deny, all 7 override headers, unknown queries, and bind <= 256', async () => {
  const base = `${origin}/api/motion-studio`;
  assert.equal((await fetch(`${base}/catalog/export.md`, { headers: { 'x-test-actor': 'none' } })).status, 401);
  assert.equal((await fetch(`${base}/catalog/export.md`, { headers: { 'x-test-deny': '1' } })).status, 403);

  for (const h of CALLER_OVERRIDE_HEADERS) {
    const r = await fetch(`${base}/catalog/export.md`, { headers: { [h]: 'bob' } });
    assert.equal(r.status, 400, `export.md refuses ${h}`);
    assert.equal((await r.json()).error, 'motion_caller_override_refused');
    const rSum = await fetch(`${base}/catalog/summary`, { headers: { [h]: 'bob' } });
    assert.equal(rSum.status, 400, `summary refuses ${h}`);
  }
  assert.equal((await fetch(`${base}/catalog/export.md?owner=bob`)).status, 400);

  for (const method of ['GET', 'HEAD']) {
    const res = await fetch(`${base}/catalog/export.md?sort=revision_desc`, { method });
    assert.equal(res.status, 200, `${method} /catalog/export.md`);
    assert.equal(res.headers.get('cache-control'), 'private, no-store');
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('content-disposition'), 'attachment; filename="motion-studio-compositions.md"');
    if (method === 'GET') {
      const body = await res.text();
      assert.match(body, /## 1\. Alpha Title/);
      assert.doesNotMatch(body, /replaceWithFixture|replace-secret-1|Bob Private|owner_sub/);
    }
  }

  const cat = yaml.load(fs.readFileSync(path.join(ROOT, 'authorization.yaml'), 'utf8'));
  assert.ok(cat.bindings.http.length <= 256, `bindings.http (${cat.bindings.http.length}) <= 256`);
  for (const method of ['GET', 'HEAD']) {
    const hit = cat.bindings.http.find((b) => b.method === method && b.path === '/catalog/export.md');
    assert.ok(hit, `missing binding ${method} /catalog/export.md`);
    assert.deepEqual(hit.allOf, ['project.view', 'project.read']);
  }
});

async function assertCatalogMetrics(page, label) {
  const metrics = await page.evaluate(() => {
    const ids = ['#catalogSearch', '#catalogSort', '#exportCatalogCsv', '#exportCatalogJson', '#exportCatalogMd'];
    const heights = Object.fromEntries(ids.map((s) => [s, Math.round(document.querySelector(s).getBoundingClientRect().height)]));
    const chipHeights = Array.from(document.querySelectorAll('#catalogSortChips .motion-catalog-chip'))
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
  const ctx = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
  const page = await ctx.newPage();
  const errors = [];
  const failedReqs = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  page.on('response', (res) => { if (res.status() >= 400) failedReqs.push(`${res.status()} ${res.url()}`); });
  try {
    await page.goto(`${origin}/api/motion-studio/app`, { waitUntil: 'networkidle' });
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'skipCanvas');

    await page.locator('#catalogPanel > summary').click();
    await page.locator('#catalogSortChips .motion-catalog-chip').first().waitFor({ state: 'visible', timeout: 10000 });
    const revChip = page.locator('#catalogSortChips .motion-catalog-chip[data-sort="revision_desc"]');
    await revChip.click();
    assert.equal(await revChip.getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('#catalogSort').inputValue(), 'revision_desc');

    const mdHref = await page.locator('#exportCatalogMd').getAttribute('href');
    assert.equal(mdHref, '/api/motion-studio/catalog/export.md?sort=revision_desc');
    const mdRes = await ctx.request.get(`${origin}${mdHref}`);
    assert.equal(mdRes.status(), 200);
    assert.equal(mdRes.headers()['cache-control'], 'private, no-store');
    assert.equal(mdRes.headers()['x-content-type-options'], 'nosniff');
    assert.equal(mdRes.headers()['content-disposition'], 'attachment; filename="motion-studio-compositions.md"');
    const mdText = await mdRes.text();
    assert.match(mdText, /# Motion Studio Compositions Brief/);
    assert.doesNotMatch(mdText, /replaceWithFixture|replace-secret-1|Bob Private/);
    assert.equal((await ctx.request.head(`${origin}${mdHref}`)).status(), 200);

    await assertCatalogMetrics(page, label);
    assert.deepEqual(failedReqs, [], `zero failed responses: ${failedReqs.join('; ')}`);
    assert.deepEqual(errors, [], `zero console/page errors: ${errors.join('; ')}`);
  } finally {
    await ctx.close();
  }
}

test('desktop 1440x900: Motion Studio skip link, quick sort chips, and Brief (.md) export work cleanly', () => (
  runViewportAudit('desktop 1440x900', { width: 1440, height: 900 }, false)
));

test('phone 412x915: Motion Studio skip link, quick sort chips, and Brief (.md) export meet >= 44px with zero overflow', () => (
  runViewportAudit('phone 412x915', { width: 412, height: 915 }, true)
));
