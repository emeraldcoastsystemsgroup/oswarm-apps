/**
 * -----------------------------------------------------------------------------
 * @module spaces-scan-export.test
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const Module = require('node:module');
const os = require('node:os');
const path = require('node:path');
const { mkdtemp, rm } = require('node:fs/promises');
const exportLib = require('../routes/scan-catalog-export');
const { NativeCaptureStore } = require('../routes/native-capture-store');

const PKG = path.resolve(__dirname, '..');
const REPO = path.resolve(PKG, '..');

function ensureToolchainPaths() {
  const roots = [
    process.env.STORE_CI_TOOLCHAIN && path.join(process.env.STORE_CI_TOOLCHAIN, 'node_modules'),
    process.env.STORE_CI_TOOLCHAIN,
    path.join(REPO, 'scripts', 'toolchain', 'node_modules'),
  ].filter((p) => p && fs.existsSync(p));
  if (!roots.length) return;
  const current = process.env.NODE_PATH ? process.env.NODE_PATH.split(path.delimiter) : [];
  const merged = [...new Set([...roots, ...current])];
  process.env.NODE_PATH = merged.join(path.delimiter);
  Module._initPaths();
}

const ASCII_PLY = Buffer.from([
  'ply', 'format ascii 1.0', 'element vertex 3',
  'property float x', 'property float y', 'property float z', 'end_header',
  '0 0 0', '2.5 0 0', '0 3.25 1.5', '',
].join('\n'));

function requestUrl(baseUrl, urlPath, headers = {}, method = 'GET') {
  return new Promise((resolve, reject) => {
    const req = http.request(`${baseUrl}${urlPath}`, { method, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({
        status: res.statusCode,
        headers: res.headers,
        body: Buffer.concat(chunks).toString('utf8'),
      }));
    });
    req.on('error', reject);
    req.end();
  });
}

test('csvCell quotes RFC 4180 delimiters and neutralizes direct, leading-whitespace, newline, NBSP/ZWSP/BOM, and NUL formulas', () => {
  assert.equal(exportLib.csvCell('Living Room'), 'Living Room');
  assert.equal(exportLib.csvCell('=SUM(A1:A5)'), "'=SUM(A1:A5)");
  assert.equal(exportLib.csvCell('+1-555-0100'), "'+1-555-0100");
  assert.equal(exportLib.csvCell('-cmd|"/c calc"'), "\"'-cmd|\"\"/c calc\"\"\"");
  assert.equal(exportLib.csvCell('@admin, "studio"'), "\"'@admin, \"\"studio\"\"\"");
  assert.equal(exportLib.csvCell('   =CMD'), "'   =CMD");
  assert.equal(exportLib.csvCell('\n=1+1'), "' =1+1");
  assert.equal(exportLib.csvCell('\u0000  +cmd'), "'  +cmd");
  assert.equal(exportLib.csvCell('\u00a0@SUM(1)'), "'\u00a0@SUM(1)");
  assert.equal(exportLib.csvCell('\u200b-1'), "'\u200b-1");
  assert.equal(exportLib.csvCell('\ufeff=1'), "'\ufeff=1");
  assert.equal(exportLib.mdCell('loft|bay`<x>`'), 'loft\\|bay\\`&lt;x&gt;\\`');
});

test('parseScanExportQuery enforces strict allowlist and fails closed with 400 errors', () => {
  assert.deepEqual(exportLib.parseScanExportQuery({}), {
    ok: true, filter: { status: 'all', provider: 'all', q: '' },
  });
  assert.deepEqual(exportLib.parseScanExportQuery({ status: 'Building', provider: 'Import', q: '  studio  ' }), {
    ok: true, filter: { status: 'building', provider: 'import', q: 'studio' },
  });
  assert.equal(exportLib.parseScanExportQuery({ evil: '1' }).ok, false);
  assert.equal(exportLib.parseScanExportQuery({ status: 'archived' }).ok, false);
  assert.equal(exportLib.parseScanExportQuery({ provider: 'cloud' }).ok, false);
  assert.equal(exportLib.parseScanExportQuery({ q: 'x'.repeat(101) }).ok, false);
  assert.equal(exportLib.parseScanExportQuery({ q: ['a', 'b'] }).ok, false);
});

test('filterScanCatalog, scansToCsv, and buildScansJsonExport filter accurately and omit owner ids', () => {
  const sample = [
    {
      id: 'scan-1', title: '=Kitchen LiDAR', status: 'ready', provider: 'import',
      sourceName: 'kitchen.ply', gaussianCount: 1200, dimensions: { size: [4.1234, 3.5, 2.8] },
      updatedAt: '2026-12-19T10:00:00Z', userSub: 'secret-owner-1', localPath: '/private/path',
    },
    {
      id: 'scan-2', title: 'Garage Walkthrough', status: 'reconstructing', provider: 'edge',
      sourceName: 'garage.mp4', gaussianCount: null, updatedAt: '2026-12-19T11:00:00Z',
      userSub: 'secret-owner-1',
    },
    {
      id: 'scan-3', title: 'Broken Patio', status: 'failed', provider: 'sim',
      sourceName: 'patio.mp4', error: 'timeout', updatedAt: '2026-12-19T12:00:00Z',
    },
  ];
  const building = exportLib.buildScansJsonExport(sample, { status: 'building', provider: 'all', q: '' });
  assert.equal(building.exported, 'oshal.spaces.scans');
  assert.equal(building.total, 3);
  assert.equal(building.matched, 1);
  assert.equal(building.scans[0].id, 'scan-2');
  assert.equal('userSub' in building.scans[0], false);
  assert.equal('localPath' in building.scans[0], false);

  const csv = exportLib.scansToCsv(sample, { status: 'ready', provider: 'import', q: 'kitchen' });
  const lines = csv.trim().split('\r\n');
  assert.equal(lines.length, 2);
  assert.match(lines[1], /'=Kitchen LiDAR/);
  assert.match(lines[1], /,4\.123,3\.5,2\.8,/);
  assert.doesNotMatch(csv, /secret-owner-1/);
});

test('compiled native-capture-routes serves 401/400/200 CSV & JSON exports with strict owner isolation', async (t) => {
  ensureToolchainPaths();
  const express = require('express');
  const { createNativeCaptureRoutes } = require('../routes/native-capture-routes');
  const root = await mkdtemp(path.join(os.tmpdir(), 'spaces-export-rt-'));
  t.after(() => rm(root, { recursive: true, force: true }));

  const ownerA = new NativeCaptureStore(root, 'user-a');
  const ownerB = new NativeCaptureStore(root, 'user-b');
  await ownerA.import({ title: '=Studio Loft', sourceName: 'studio.ply', extension: '.ply', bytes: ASCII_PLY });
  await ownerA.import({ title: 'Hallway Scan', sourceName: 'hall.ply', extension: '.ply', bytes: ASCII_PLY });
  await ownerB.import({ title: 'Private Vault B', sourceName: 'vault.ply', extension: '.ply', bytes: ASCII_PLY });

  const app = express();
  app.use((req, _res, next) => {
    const sub = req.headers['x-test-sub'];
    if (typeof sub === 'string' && sub) req.oidc = { user: { principalId: sub } };
    next();
  });
  app.use('/api/spaces', createNativeCaptureRoutes(root));
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  t.after(() => new Promise((done) => { server.closeAllConnections(); server.close(done); }));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const unauthCsv = await requestUrl(baseUrl, '/api/spaces/scans/export.csv');
  assert.equal(unauthCsv.status, 401);
  const unauthSummary = await requestUrl(baseUrl, '/api/spaces/scans/summary');
  assert.equal(unauthSummary.status, 401);
  const unauthMd = await requestUrl(baseUrl, '/api/spaces/scans/export.md');
  assert.equal(unauthMd.status, 401);

  for (const header of ['x-user-id', 'X-Forwarded-User', 'x-oshal-tenant-id', 'x-impersonate-user']) {
    for (const p of ['/api/spaces/scans/summary', '/api/spaces/scans/export.csv', '/api/spaces/scans/export.json', '/api/spaces/scans/export.md']) {
      const refused = await requestUrl(baseUrl, p, { 'x-test-sub': 'user-a', [header]: 'spoof' });
      assert.equal(refused.status, 403, `${p} with ${header} must return 403`);
      assert.equal(refused.headers['cache-control'], 'private, no-store');
      assert.equal(refused.headers['x-content-type-options'], 'nosniff');
      assert.equal(JSON.parse(refused.body).error, 'caller_override_refused');
    }
  }

  const badQuery = await requestUrl(baseUrl, '/api/spaces/scans/export.csv?bogus=1', { 'x-test-sub': 'user-a' });
  assert.equal(badQuery.status, 400);

  const summaryRes = await requestUrl(baseUrl, '/api/spaces/scans/summary?status=ready', { 'x-test-sub': 'user-a' });
  assert.equal(summaryRes.status, 200);
  assert.equal(summaryRes.headers['cache-control'], 'private, no-store');
  assert.equal(summaryRes.headers['x-content-type-options'], 'nosniff');
  assert.equal(Number(summaryRes.headers['content-length']), Buffer.byteLength(summaryRes.body, 'utf8'));
  const summary = JSON.parse(summaryRes.body);
  assert.equal(summary.schema, 'oshal.spaces.scans.summary.v1');
  assert.equal(summary.total, 2);
  assert.equal(summary.matched, 2);
  assert.equal(summary.byStatus.ready, 2);
  assert.equal(summary.byProvider.import, 2);

  const summaryHead = await requestUrl(baseUrl, '/api/spaces/scans/summary?status=ready', { 'x-test-sub': 'user-a' }, 'HEAD');
  assert.equal(summaryHead.status, 200);
  assert.equal(summaryHead.body, '');
  assert.equal(summaryHead.headers['content-length'], summaryRes.headers['content-length']);

  const csvRes = await requestUrl(baseUrl, '/api/spaces/scans/export.csv?status=ready&q=studio', { 'x-test-sub': 'user-a' });
  assert.equal(csvRes.status, 200);
  assert.match(csvRes.headers['content-type'], /^text\/csv/i);
  assert.equal(csvRes.headers['content-disposition'], 'attachment; filename="spaces-scans.csv"');
  assert.equal(csvRes.headers['x-content-type-options'], 'nosniff');
  assert.equal(csvRes.headers['cache-control'], 'private, no-store');
  assert.equal(Number(csvRes.headers['content-length']), Buffer.byteLength(csvRes.body, 'utf8'));
  assert.match(csvRes.body, /'=Studio Loft/);
  assert.doesNotMatch(csvRes.body, /Hallway Scan/);
  assert.doesNotMatch(csvRes.body, /Private Vault B/);

  const csvHead = await requestUrl(baseUrl, '/api/spaces/scans/export.csv?status=ready&q=studio', { 'x-test-sub': 'user-a' }, 'HEAD');
  assert.equal(csvHead.status, 200);
  assert.equal(csvHead.body, '');
  assert.equal(csvHead.headers['content-length'], csvRes.headers['content-length']);

  const mdRes = await requestUrl(baseUrl, '/api/spaces/scans/export.md?status=ready&q=studio', { 'x-test-sub': 'user-a' });
  assert.equal(mdRes.status, 200);
  assert.match(mdRes.headers['content-type'], /^text\/markdown/i);
  assert.equal(mdRes.headers['content-disposition'], 'attachment; filename="spaces-scans.md"');
  assert.equal(Number(mdRes.headers['content-length']), Buffer.byteLength(mdRes.body, 'utf8'));
  assert.match(mdRes.body, /# Spaces Scan Inventory/);
  assert.match(mdRes.body, /=Studio Loft/);
  assert.doesNotMatch(mdRes.body, /Private Vault B/);

  const mdHead = await requestUrl(baseUrl, '/api/spaces/scans/export.md?status=ready&q=studio', { 'x-test-sub': 'user-a' }, 'HEAD');
  assert.equal(mdHead.status, 200);
  assert.equal(mdHead.body, '');
  assert.equal(mdHead.headers['content-length'], mdRes.headers['content-length']);

  const jsonRes = await requestUrl(baseUrl, '/api/spaces/scans/export.json', { 'x-test-sub': 'user-b' });
  assert.equal(jsonRes.status, 200);
  assert.match(jsonRes.headers['content-type'], /^application\/json/i);
  assert.equal(jsonRes.headers['content-disposition'], 'attachment; filename="spaces-scans.json"');
  assert.equal(Number(jsonRes.headers['content-length']), Buffer.byteLength(jsonRes.body, 'utf8'));
  const jsonHead = await requestUrl(baseUrl, '/api/spaces/scans/export.json', { 'x-test-sub': 'user-b' }, 'HEAD');
  assert.equal(jsonHead.status, 200);
  assert.equal(jsonHead.body, '');
  assert.equal(jsonHead.headers['content-length'], jsonRes.headers['content-length']);
  const payload = JSON.parse(jsonRes.body);
  assert.equal(payload.total, 1);
  assert.equal(payload.matched, 1);
  assert.equal(payload.scans[0].title, 'Private Vault B');
  assert.equal(payload.scans[0].sizeX, 2.5);
  assert.equal(payload.scans[0].sizeY, 3.25);
  assert.equal(payload.scans[0].sizeZ, 1.5);
});
