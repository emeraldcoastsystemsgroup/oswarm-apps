'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');

const ROOT = path.resolve(__dirname, '..', '..');
const LORA_DIR = path.resolve(__dirname, '..');
const {
  parseModelExportFilters,
  filterLoraModels,
  summarizeLoraModels,
  csvCell,
  loraModelsToCsv,
  registerLoraModelsExportRoutes,
} = require('../routes/lora-models-export.js');

function loadFromToolchain(pkg) {
  const dirs = [
    process.env.STORE_CI_TOOLCHAIN,
    path.join(ROOT, 'scripts', 'toolchain'),
    ROOT,
  ].filter(Boolean);
  for (const dir of dirs) {
    try { return createRequire(path.join(dir, 'package.json'))(pkg); } catch { /* try next */ }
  }
  return require(pkg);
}

const express = loadFromToolchain('express');
const yaml = loadFromToolchain('js-yaml');

const SAMPLE_MODELS = [
  {
    subject: 'cyclops',
    display_name: '=CMD|calc',
    version: 3,
    status: 'training',
    active: false,
    overall: null,
    identity_mean: null,
    quality_mean: null,
    min_cell: null,
    weak_cells: [],
    base_model: 'flux-dev',
    dataset_count: 14,
    network_dim: 16,
    epochs: 12,
    steps: 1200,
    final_loss: null,
    duration_sec: 180,
    parent_version: 2,
    created_at: '2026-12-19T12:00:00Z',
  },
  {
    subject: 'cyclops',
    display_name: 'Cyclops, "Hero"',
    version: 2,
    status: 'scored',
    active: true,
    overall: 0.88,
    identity_mean: 0.91,
    quality_mean: 0.84,
    min_cell: 0.72,
    weak_cells: [{ value: '+profile' }, { value: 'back-view' }],
    base_model: 'flux-dev',
    dataset_count: 14,
    network_dim: 16,
    epochs: 12,
    steps: 1440,
    final_loss: 0.041,
    duration_sec: 640,
    parent_version: 1,
    created_at: '2026-12-18T12:00:00Z',
  },
  {
    subject: 'nova',
    display_name: 'Nova',
    version: 1,
    status: 'scored',
    active: false,
    overall: 0.72,
    identity_mean: 0.75,
    quality_mean: 0.68,
    min_cell: 0.55,
    weak_cells: [{ value: 'low-light' }],
    base_model: 'sdxl',
    dataset_count: 10,
    network_dim: 8,
    epochs: 10,
    steps: 900,
    final_loss: 0.072,
    duration_sec: 420,
    parent_version: null,
    created_at: '2026-12-17T12:00:00Z',
  },
];

function startExportApp(owners) {
  const app = express();
  const router = express.Router();
  registerLoraModelsExportRoutes(router, {
    callerSub: (req) => {
      const sub = req.header('x-test-sub');
      return sub ? String(sub) : null;
    },
    listOwnerModels: async (ownerSub, subject) => {
      const rows = owners[ownerSub] || [];
      if (subject) {
        const filtered = rows.filter((r) => r.subject === subject);
        if (!filtered.length) return null;
        return { subject, models: filtered };
      }
      return { subject: null, models: rows };
    },
    logger: { error: () => {} },
  });
  app.use('/api/lora', router);
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${port}` });
    });
  });
}

test('parseModelExportFilters validates status, activeOnly, and minScore bounds', () => {
  assert.deepEqual(parseModelExportFilters({}), {
    ok: true,
    filters: { subject: '', status: '', activeOnly: false, minScore: null },
  });
  assert.deepEqual(parseModelExportFilters({ subject: ' cyclops ', status: 'SCORED', activeOnly: 'true', minScore: '0.8' }), {
    ok: true,
    filters: { subject: 'cyclops', status: 'scored', activeOnly: true, minScore: 0.8 },
  });
  assert.deepEqual(parseModelExportFilters({ status: 'bogus' }), { ok: false, error: 'invalid_status' });
  assert.deepEqual(parseModelExportFilters({ minScore: '1.5' }), { ok: false, error: 'invalid_min_score' });
  assert.deepEqual(parseModelExportFilters({ minScore: '-0.1' }), { ok: false, error: 'invalid_min_score' });
});

test('filterLoraModels and summarizeLoraModels compute accurate counts, averages, and best version', () => {
  const scoredOnly = filterLoraModels(SAMPLE_MODELS, { subject: '', status: 'scored', activeOnly: false, minScore: 0.7 });
  assert.equal(scoredOnly.length, 2);

  const summary = summarizeLoraModels(SAMPLE_MODELS, null);
  assert.equal(summary.total, 3);
  assert.equal(summary.scoredCount, 2);
  assert.equal(summary.activeCount, 1);
  assert.equal(summary.byStatus.scored, 2);
  assert.equal(summary.byStatus.training, 1);
  assert.deepEqual(summary.bestVersion, { subject: 'cyclops', version: 2, overall: 0.88 });
  assert.equal(summary.averageOverall, 0.8);
  assert.equal(summary.averageIdentity, 0.83);
  assert.equal(summary.averageQuality, 0.76);
  assert.equal(summary.totalDurationSec, 1240);
});

test('csvCell and loraModelsToCsv neutralize spreadsheet formula prefixes and quote RFC-4180 cells', () => {
  assert.equal(csvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.equal(csvCell('  +1+1'), "'  +1+1");
  assert.equal(csvCell('-cmd'), "'-cmd");
  assert.equal(csvCell('@evil'), "'@evil");
  assert.equal(csvCell('Cyclops, "Hero"'), '"Cyclops, ""Hero"""');

  const csv = loraModelsToCsv(SAMPLE_MODELS);
  const lines = csv.trim().split('\r\n');
  assert.equal(lines.length, 4);
  assert.match(lines[0], /^subject,display_name,version,status,active,overall,/);
  assert.match(lines[1], /^cyclops,'=CMD\|calc,3,training,false,/);
  assert.match(lines[2], /^cyclops,"Cyclops, ""Hero""",2,scored,true,0\.88,0\.91,0\.84,0\.72,'\+profile; back-view,/);
});

test('compiled routes enforce auth, owner isolation, filter validation, and attachment headers', async () => {
  const { server, baseUrl } = await startExportApp({
    'owner-a': SAMPLE_MODELS,
    'owner-b': [],
  });
  try {
    const anon = await fetch(`${baseUrl}/api/lora/models/summary`);
    assert.equal(anon.status, 401);

    const badStatus = await fetch(`${baseUrl}/api/lora/models/summary?status=invalid`, { headers: { 'x-test-sub': 'owner-a' } });
    assert.equal(badStatus.status, 400);

    const foreign = await fetch(`${baseUrl}/api/lora/models/summary?subject=cyclops`, { headers: { 'x-test-sub': 'owner-b' } });
    assert.equal(foreign.status, 404);

    const sumRes = await fetch(`${baseUrl}/api/lora/models/summary?subject=cyclops&status=scored`, { headers: { 'x-test-sub': 'owner-a' } });
    assert.equal(sumRes.status, 200);
    assert.equal(sumRes.headers.get('cache-control'), 'no-store');
    const sumBody = await sumRes.json();
    assert.equal(sumBody.summary.total, 1);
    assert.equal(sumBody.summary.bestVersion.version, 2);

    const headRes = await fetch(`${baseUrl}/api/lora/models/export.csv?subject=cyclops`, {
      method: 'HEAD',
      headers: { 'x-test-sub': 'owner-a' },
    });
    assert.equal(headRes.status, 200);
    assert.equal(headRes.headers.get('content-disposition'), 'attachment; filename="lora-models-cyclops.csv"');
    assert.equal(headRes.headers.get('x-content-type-options'), 'nosniff');

    const csvRes = await fetch(`${baseUrl}/api/lora/models/export.csv?activeOnly=true`, {
      headers: { 'x-test-sub': 'owner-a' },
    });
    assert.equal(csvRes.status, 200);
    assert.equal(csvRes.headers.get('content-disposition'), 'attachment; filename="lora-models.csv"');
    const csvText = await csvRes.text();
    const lines = csvText.trim().split('\r\n');
    assert.equal(lines.length, 2);
    assert.match(lines[1], /^cyclops,"Cyclops, ""Hero""",2,scored,true,/);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('lora/authorization.yaml binds models/summary, models/export.csv, and ui/models-export.mjs cleanly', () => {
  const catalog = yaml.load(fs.readFileSync(path.join(LORA_DIR, 'authorization.yaml'), 'utf8'));
  const http = catalog.bindings.http;
  const find = (method, p) => http.find((b) => b.method === method && b.path === p);
  assert.deepEqual(find('GET', '/models/summary')?.allOf, ['lora.read']);
  assert.deepEqual(find('HEAD', '/models/summary')?.allOf, ['lora.read']);
  assert.deepEqual(find('GET', '/models/export.csv')?.allOf, ['lora.read']);
  assert.deepEqual(find('HEAD', '/models/export.csv')?.allOf, ['lora.read']);
  assert.deepEqual(find('GET', '/ui/models-export.mjs')?.allOf, ['app.open']);
});
