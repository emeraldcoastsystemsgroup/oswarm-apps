/**
 * -----------------------------------------------------------------------------
 * @module motion-studio/tests/catalog-export.test
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import {
  parseCatalogFilters,
  filterAndSortProjects,
  summarizeProjects,
  csvCell,
  sanitizeProjectForExport,
  projectsToCsv,
  projectsToJsonExport,
  mountMotionCatalogRoutes,
} from '../routes/catalog-export.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const STORE = path.resolve(ROOT, '..');
const TOOLCHAIN = path.resolve(process.env.STORE_CI_TOOLCHAIN || path.join(STORE, 'scripts', 'toolchain'));
const req = createRequire(path.join(TOOLCHAIN, 'package.json'));
const express = req('express');
const yaml = req('js-yaml');

const SEED = [
  { id: 'proj-1', owner_sub: 'alice', title: 'Launch Bumper', revision: 4, updatedAt: '2026-12-18T12:00:00.000Z' },
  { id: 'proj-2', owner_sub: 'alice', title: '=Formula, "Title"', revision: 2, updatedAt: '2026-12-19T08:00:00.000Z' },
  { id: 'proj-3', owner_sub: 'alice', title: 'Alpha Reel', revision: 7, updatedAt: '2026-12-17T08:00:00.000Z' },
  { id: 'proj-bob', owner_sub: 'bob', title: 'Bob Secret Comp', revision: 9, updatedAt: '2026-12-19T10:00:00.000Z' },
];

test('parseCatalogFilters validates q, minRevision, sort and rejects unknown or array params', () => {
  assert.deepEqual(parseCatalogFilters({}), { q: '', minRevision: 1, sort: 'updated_desc' });
  assert.deepEqual(parseCatalogFilters({ q: '  Alpha  ', minRevision: '3', sort: 'title' }), {
    q: 'Alpha', minRevision: 3, sort: 'title',
  });
  for (const bad of [
    { unknown: '1' },
    { q: ['a'] },
    { minRevision: '0' },
    { minRevision: ['2'] },
    { sort: 'random' },
    { sort: ['title'] },
  ]) {
    assert.throws(() => parseCatalogFilters(bad), /motion_invalid_catalog_filter/);
  }
});

test('filterAndSortProjects, summarizeProjects, and CSV/JSON formatters neutralize formulas and redact owner fields', () => {
  const alice = SEED.filter((p) => p.owner_sub === 'alice');
  assert.deepEqual(summarizeProjects(alice), {
    totalCount: 3, totalRevisions: 13, highestRevision: 7, latestUpdatedAt: '2026-12-19T08:00:00.000Z',
  });
  const byTitle = filterAndSortProjects(alice, { q: '', minRevision: 1, sort: 'title' });
  assert.deepEqual(byTitle.map((p) => p.id), ['proj-2', 'proj-3', 'proj-1']);
  const byRev = filterAndSortProjects(alice, { q: '', minRevision: 3, sort: 'revision_desc' });
  assert.deepEqual(byRev.map((p) => p.id), ['proj-3', 'proj-1']);

  assert.equal(csvCell('=SUM(A1)'), "'=SUM(A1)");
  assert.equal(csvCell('+cmd'), "'+cmd");
  assert.equal(csvCell('-5'), "'-5");
  assert.equal(csvCell('@eval'), "'@eval");
  const csv = projectsToCsv([alice[1]]);
  assert.equal(
    csv,
    'id,title,revision,updated_at\r\nproj-2,"\'=Formula, ""Title""",2,2026-12-19T08:00:00.000Z\r\n',
  );
  assert.deepEqual(Object.keys(sanitizeProjectForExport(alice[0])).sort(), ['id', 'revision', 'title', 'updatedAt']);
  const payload = projectsToJsonExport(alice, byRev, { q: '', minRevision: 3, sort: 'revision_desc' }, '2026-12-19T00:00:00.000Z');
  assert.equal(payload.filteredSummary.totalCount, 2);
  assert.doesNotMatch(JSON.stringify(payload), /owner_sub|alice|bob/);
});

function buildTestApp() {
  const app = express();
  const router = express.Router();
  const run = (_perm, fn) => async (reqObj, res) => {
    const actor = reqObj.headers['x-test-actor'];
    if (!actor) { res.status(401).json({ error: 'unauthorized' }); return; }
    if (reqObj.headers['x-test-deny']) { res.status(403).json({ error: 'forbidden' }); return; }
    const store = { list: async () => SEED.filter((p) => p.owner_sub === actor) };
    try {
      const out = await fn(reqObj, store);
      if (out && typeof out.send === 'function') out.send(res);
      else res.json(out);
    } catch (err) {
      res.status(err?.status || 500).json({ error: err?.code || err?.message || 'error' });
    }
  };
  mountMotionCatalogRoutes(router, run);
  app.use('/api/motion-studio', router);
  return app;
}

test('GET and HEAD on /catalog/summary, /catalog/export.csv, and /catalog/export.json enforce auth, owner scope, and headers', async () => {
  const server = http.createServer(buildTestApp());
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/motion-studio`;
  try {
    for (const p of ['/catalog/summary', '/catalog/export.csv', '/catalog/export.json']) {
      assert.equal((await fetch(base + p)).status, 401);
      assert.equal((await fetch(base + p, { headers: { 'x-test-actor': 'alice', 'x-test-deny': '1' } })).status, 403);
    }
    assert.equal((await fetch(`${base}/catalog/summary?sort=bad`, { headers: { 'x-test-actor': 'alice' } })).status, 400);

    for (const [p, filename] of [
      ['/catalog/summary?minRevision=3&sort=revision_desc', null],
      ['/catalog/export.csv?q=Formula', 'motion-studio-compositions.csv'],
      ['/catalog/export.json?minRevision=3&sort=revision_desc', 'motion-studio-compositions.json'],
    ]) {
      for (const method of ['GET', 'HEAD']) {
        const res = await fetch(base + p, { method, headers: { 'x-test-actor': 'alice' } });
        assert.equal(res.status, 200, `${method} ${p}`);
        assert.equal(res.headers.get('cache-control'), 'private, no-store');
        assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
        if (filename) assert.equal(res.headers.get('content-disposition'), `attachment; filename="${filename}"`);
        if (method === 'GET') {
          const text = await res.text();
          assert.doesNotMatch(text, /Bob Secret Comp|owner_sub/);
          if (p.includes('export.csv')) assert.match(text, /"'=Formula, ""Title"""/);
          if (p.includes('export.json')) assert.equal(JSON.parse(text).projects.length, 2);
          if (p.includes('summary')) assert.equal(JSON.parse(text).filteredSummary.totalRevisions, 11);
        }
      }
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('motion-studio/authorization.yaml binds GET/HEAD catalog summary and export routes within 256 cap', () => {
  const cat = yaml.load(fs.readFileSync(path.join(ROOT, 'authorization.yaml'), 'utf8'));
  assert.ok(cat.bindings.http.length <= 256, `bindings.http (${cat.bindings.http.length}) must stay <= 256`);
  for (const p of ['/catalog/summary', '/catalog/export.csv', '/catalog/export.json']) {
    for (const method of ['GET', 'HEAD']) {
      const hit = cat.bindings.http.find((b) => b.method === method && b.path === p);
      assert.ok(hit, `missing binding ${method} ${p}`);
      assert.deepEqual(hit.allOf, ['project.view', 'project.read']);
    }
  }
});
