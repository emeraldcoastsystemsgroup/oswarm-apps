import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Module, { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const pkgDir = path.resolve(here, '..');
const repoRoot = path.resolve(pkgDir, '..');
const toolchainDir = process.env.STORE_CI_TOOLCHAIN || path.join(repoRoot, 'scripts', 'toolchain');
process.env.NODE_PATH = [path.join(toolchainDir, 'node_modules'), process.env.NODE_PATH].filter(Boolean).join(path.delimiter);
Module._initPaths();
const tcRequire = createRequire(path.join(toolchainDir, 'package.json'));
const express = tcRequire('express');
const yaml = tcRequire('js-yaml');
const pkgRequire = createRequire(import.meta.url);

const {
  parseRenderExportFilters,
  filterRenderJobs,
  summarizeRenderJobs,
  csvCell,
  renderJobsToCsv,
  renderJobsToSafeJson,
} = pkgRequire('../routes/render-export.js');
const { saveRenderJob } = pkgRequire('../routes/render-store.js');
const { createReviewRoutes } = pkgRequire('../routes/review.js');

function makeJob(overrides = {}) {
  return {
    id: overrides.id || '11111111-1111-4111-8111-111111111111',
    status: overrides.status || 'done',
    title: overrides.title || 'Product Launch Intro',
    brief: overrides.brief || 'Open with logo and tagline.',
    sourceLink: overrides.sourceLink || '',
    brandMode: overrides.brandMode || 'intro',
    voiceover: overrides.voiceover || '',
    music: overrides.music || 'broadcast-sting',
    brandStyle: overrides.brandStyle || 'my-brand',
    brandKit: overrides.brandKit || {
      brandStyle: 'my-brand',
      brandName: 'Northwind, "Labs"',
      primaryColor: '#00a3ff',
      accentColor: '#38bdf8',
      backgroundColor: '#081226',
      logoRef: null,
      source: 'saved-brand-kit',
    },
    durationSec: overrides.durationSec ?? 10,
    aspect: overrides.aspect || '16:9',
    width: overrides.width ?? 1280,
    height: overrides.height ?? 720,
    format: 'mp4',
    fileName: overrides.fileName || 'product-launch-16x9.mp4',
    fileBytes: overrides.fileBytes ?? 12000,
    previewUrl: '/api/brand-graphics/renders/11111111-1111-4111-8111-111111111111/download',
    downloadUrl: '/api/brand-graphics/renders/11111111-1111-4111-8111-111111111111/download?download=1',
    renderer: 'local-ffmpeg',
    createdAt: overrides.createdAt || '2026-12-19T10:00:00Z',
    updatedAt: overrides.updatedAt || '2026-12-19T10:05:00Z',
  };
}

function startReviewServer(t, dataDir) {
  const app = express();
  let currentSub = null;
  app.use((req, _res, next) => {
    currentSub = req.header('x-test-sub') || null;
    next();
  });
  const router = createReviewRoutes({
    appPackageDir: pkgDir,
    brandGraphicsDataDir: dataDir,
    authorization: {
      currentActor: () => (currentSub ? { issuer: 'https://brand.test', sub: currentSub, isActive: true } : null),
      authorize: async ({ permission }) => ({
        allowed: currentSub !== 'denied-user' && ['app.open', 'legacy.read'].includes(permission),
      }),
    },
  });
  app.use('/api/brand-graphics', router);
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      t.after(() => new Promise((r) => { server.closeAllConnections?.(); server.close(r); }));
      resolve(`http://127.0.0.1:${port}`);
    });
  });
}

test('parseRenderExportFilters validates status, aspect, brandStyle, and keyword', () => {
  assert.deepEqual(parseRenderExportFilters({}), {
    ok: true,
    filters: { status: '', aspect: '', brandStyle: '', q: '' },
  });
  assert.deepEqual(parseRenderExportFilters({ status: 'DONE', aspect: '9:16', brandStyle: 'OSHAL', q: ' launch ' }), {
    ok: true,
    filters: { status: 'done', aspect: '9:16', brandStyle: 'oshal', q: 'launch' },
  });
  assert.deepEqual(parseRenderExportFilters({ status: 'unknown' }), { ok: false, error: 'invalid_status' });
  assert.deepEqual(parseRenderExportFilters({ aspect: '4:3' }), { ok: false, error: 'invalid_aspect' });
  assert.deepEqual(parseRenderExportFilters({ brandStyle: 'custom' }), { ok: false, error: 'invalid_brand_style' });
});

test('filterRenderJobs, summarizeRenderJobs, csvCell, and safe JSON neutralize formulas and drop secrets', () => {
  const jobs = [
    makeJob({ id: '11111111-1111-4111-8111-111111111111', title: '=HYPERLINK("bad")', aspect: '16:9', durationSec: 12, fileBytes: 4096 }),
    makeJob({ id: '22222222-2222-4222-8222-222222222222', title: 'Vertical Bumper', status: 'failed', aspect: '9:16', brandStyle: 'oshal', durationSec: 6, fileBytes: 0 }),
  ];
  assert.equal(csvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.equal(csvCell(' +cmd'), "' +cmd");
  assert.equal(csvCell('-run'), "'-run");
  assert.equal(csvCell('@host'), "'@host");

  const doneOnly = filterRenderJobs(jobs, { status: 'done', aspect: '', brandStyle: '', q: '' });
  assert.equal(doneOnly.length, 1);

  const summary = summarizeRenderJobs(jobs);
  assert.equal(summary.total, 2);
  assert.equal(summary.doneCount, 1);
  assert.equal(summary.failedCount, 1);
  assert.equal(summary.totalDurationSec, 18);
  assert.equal(summary.totalBytes, 4096);
  assert.equal(summary.byAspect['16:9'], 1);
  assert.equal(summary.byAspect['9:16'], 1);

  const csv = renderJobsToCsv(jobs);
  const lines = csv.trim().split('\r\n');
  assert.equal(lines.length, 3);
  assert.match(lines[1], /^11111111-1111-4111-8111-111111111111,"'=HYPERLINK\(""bad""\)",done,intro,my-brand,"Northwind, ""Labs""",16:9,12,/);

  const safeJson = renderJobsToSafeJson(jobs, { status: '', aspect: '', brandStyle: '', q: '' }, summary, '2026-12-19T12:00:00Z');
  assert.equal(safeJson.schema, 'brand-graphics-renders-export/1');
  assert.equal(safeJson.renders.length, 2);
  assert.equal('previewUrl' in safeJson.renders[0], false);
  assert.equal('downloadUrl' in safeJson.renders[0], false);
  assert.equal('sourceLink' in safeJson.renders[0], false);
});

test('compiled GET/HEAD /render-summary and /render-export enforce owner isolation, headers, and validation', async (t) => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bg-export-route-'));
  t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  const ownerA = { issuer: 'https://brand.test', sub: 'alice' };
  const ownerB = { issuer: 'https://brand.test', sub: 'bob' };
  saveRenderJob(ownerA, makeJob({ id: '11111111-1111-4111-8111-111111111111', title: '=CMD|alice', aspect: '16:9', durationSec: 10 }), dataDir);
  saveRenderJob(ownerA, makeJob({ id: '22222222-2222-4222-8222-222222222222', title: 'Reel Spot', aspect: '9:16', status: 'failed', durationSec: 6 }), dataDir);
  saveRenderJob(ownerB, makeJob({ id: '33333333-3333-4333-8333-333333333333', title: 'Bob Secret Clip', aspect: '1:1', durationSec: 8 }), dataDir);

  const baseUrl = await startReviewServer(t, dataDir);

  assert.equal((await fetch(`${baseUrl}/api/brand-graphics/render-summary`)).status, 401);
  assert.equal((await fetch(`${baseUrl}/api/brand-graphics/render-summary`, { headers: { 'x-test-sub': 'denied-user' } })).status, 403);
  assert.equal((await fetch(`${baseUrl}/api/brand-graphics/render-summary?ownerSub=bob`, { headers: { 'x-test-sub': 'alice' } })).status, 400);
  assert.equal((await fetch(`${baseUrl}/api/brand-graphics/render-summary?aspect=4:3`, { headers: { 'x-test-sub': 'alice' } })).status, 400);
  assert.equal((await fetch(`${baseUrl}/api/brand-graphics/render-export?format=xml`, { headers: { 'x-test-sub': 'alice' } })).status, 400);

  const sumRes = await fetch(`${baseUrl}/api/brand-graphics/render-summary`, { headers: { 'x-test-sub': 'alice' } });
  assert.equal(sumRes.status, 200);
  assert.equal(sumRes.headers.get('cache-control'), 'private, no-store');
  assert.equal(sumRes.headers.get('x-content-type-options'), 'nosniff');
  const sumBody = await sumRes.json();
  assert.equal(sumBody.summary.total, 2);
  assert.equal(sumBody.summary.doneCount, 1);
  assert.equal(sumBody.summary.failedCount, 1);
  assert.ok(sumBody.jobs.every((j) => j.title !== 'Bob Secret Clip'), 'cross-owner renders never leak');

  const headCsv = await fetch(`${baseUrl}/api/brand-graphics/render-export?format=csv&aspect=16:9`, {
    method: 'HEAD',
    headers: { 'x-test-sub': 'alice' },
  });
  assert.equal(headCsv.status, 200);
  assert.equal(headCsv.headers.get('content-disposition'), 'attachment; filename="brand-graphics-renders.csv"');
  assert.equal(headCsv.headers.get('cache-control'), 'private, no-store');
  assert.equal(headCsv.headers.get('x-content-type-options'), 'nosniff');

  const csvRes = await fetch(`${baseUrl}/api/brand-graphics/render-export?format=csv&aspect=16:9`, { headers: { 'x-test-sub': 'alice' } });
  assert.equal(csvRes.status, 200);
  const csvText = await csvRes.text();
  assert.equal(csvText.trim().split('\r\n').length, 2);
  assert.match(csvText, /'=CMD\|alice/);
  assert.doesNotMatch(csvText, /Bob Secret Clip/);

  const jsonRes = await fetch(`${baseUrl}/api/brand-graphics/render-export?format=json&status=failed`, { headers: { 'x-test-sub': 'alice' } });
  assert.equal(jsonRes.status, 200);
  assert.equal(jsonRes.headers.get('content-disposition'), 'attachment; filename="brand-graphics-renders.json"');
  assert.equal(jsonRes.headers.get('cache-control'), 'private, no-store');
  assert.equal(jsonRes.headers.get('x-content-type-options'), 'nosniff');
  const jsonBody = await jsonRes.json();
  assert.equal(jsonBody.schema, 'brand-graphics-renders-export/1');
  assert.equal(jsonBody.summary.total, 1);
  assert.equal(jsonBody.renders[0].title, 'Reel Spot');
});

test('brand-graphics/authorization.yaml binds GET/HEAD render-summary and render-export within 256-entry cap', () => {
  const catalog = yaml.load(fs.readFileSync(path.join(pkgDir, 'authorization.yaml'), 'utf8'));
  assert.ok(catalog.bindings.http.length <= 256);
  const find = (method, p) => catalog.bindings.http.find((b) => b.method === method && b.path === p);
  for (const method of ['GET', 'HEAD']) {
    assert.deepEqual(find(method, '/render-summary')?.allOf, ['app.open', 'legacy.read']);
    assert.deepEqual(find(method, '/render-export')?.allOf, ['app.open', 'legacy.read']);
  }
});
