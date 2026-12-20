'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { createRequire } = require('node:module');

const ROOT = path.resolve(__dirname, '..', '..');
const TOOLS_DIR = path.resolve(__dirname, '..', 'tools');
const {
  parseOrbitElements,
  parseCatalogExportFilters,
  joinCatalogAndFleet,
  filterCatalogRows,
  summarizeCatalogRows,
  csvCell,
  catalogRowsToCsv,
  buildCatalogJsonExport,
  registerSatCatalogExportRoutes,
} = require('../routes/catalog-export.js');

function loadExpress() {
  const dirs = [
    process.env.STORE_CI_TOOLCHAIN,
    path.join(ROOT, 'scripts', 'toolchain'),
    ROOT,
  ].filter(Boolean);
  for (const dir of dirs) {
    try { return createRequire(path.join(dir, 'package.json'))('express'); } catch { /* next */ }
  }
  return require('express');
}

const express = loadExpress();

const ISS_LINE2 = '2 25544  51.6416 247.4627 0006703 130.5360 325.0288 15.72125391563537';
const GEO_LINE2 = '2 41866   0.0412  85.1234 0001234 112.4567 247.6543  1.00271234 12345';

const SAMPLE_CATALOG = [
  { satId: 'iss', satnum: 25544, name: '=CMD|ISS', line2: ISS_LINE2, updatedAt: '2026-12-19T10:00:00Z' },
  { satId: 'goes-16', satnum: 41866, name: 'GOES, "East"', line2: GEO_LINE2, updatedAt: '2026-12-18T10:00:00Z' },
];
const SAMPLE_FLEET = [
  { satId: 'iss', online: true, engine: 'rk4', telemetry: { mode: 'POINT', pointingErrorDeg: 0.12 } },
];

function startCatalogApp() {
  const app = express();
  const router = express.Router();
  registerSatCatalogExportRoutes(router, {
    listCatalog: async () => SAMPLE_CATALOG,
    listFleet: async () => SAMPLE_FLEET,
    resolveToolFile: (name) => path.join(TOOLS_DIR, name),
  });
  app.use('/api/sat', router);
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${port}` });
    });
  });
}

test('parseOrbitElements classifies LEO and GEO regimes accurately from TLE line 2', () => {
  const leo = parseOrbitElements({ line2: ISS_LINE2 });
  assert.equal(leo.regime, 'leo');
  assert.equal(leo.inclinationDeg, 51.642);
  assert.equal(leo.meanMotionRevDay, 15.7213);

  const geo = parseOrbitElements({ line2: GEO_LINE2 });
  assert.equal(geo.regime, 'geo');
  assert.equal(geo.inclinationDeg, 0.041);
});

test('parseCatalogExportFilters validates allowlisted keys, regime, linked flag, and search query', () => {
  assert.deepEqual(parseCatalogExportFilters({ regime: 'LEO', linked: 'true', q: ' iss ' }), {
    ok: true,
    filters: { regime: 'leo', linked: true, q: 'iss' },
  });
  assert.deepEqual(parseCatalogExportFilters({ regime: 'bogus' }), { ok: false, error: 'invalid_regime' });
  assert.deepEqual(parseCatalogExportFilters({ linked: 'maybe' }), { ok: false, error: 'invalid_linked' });
  assert.deepEqual(parseCatalogExportFilters({ ownerSub: 'other' }), { ok: false, error: 'unsupported_query_param' });
  assert.deepEqual(parseCatalogExportFilters({ regime: ['leo', 'geo'] }), { ok: false, error: 'invalid_query_value' });
});

test('joinCatalogAndFleet, filterCatalogRows, and summarizeCatalogRows produce accurate joined records', () => {
  const joined = joinCatalogAndFleet(SAMPLE_CATALOG, SAMPLE_FLEET);
  assert.equal(joined.length, 2);
  assert.equal(joined[0].fleetLinked, true);
  assert.equal(joined[0].adcsMode, 'POINT');
  assert.equal(joined[1].fleetLinked, false);

  const linkedOnly = filterCatalogRows(joined, { regime: 'leo', linked: true, q: '25544' });
  assert.deepEqual(linkedOnly.map((r) => r.satId), ['iss']);

  const summary = summarizeCatalogRows(joined);
  assert.equal(summary.total, 2);
  assert.equal(summary.linkedCount, 1);
  assert.equal(summary.onlineCount, 1);
  assert.equal(summary.byRegime.leo, 1);
  assert.equal(summary.byRegime.geo, 1);
  assert.equal(summary.byMode.POINT, 1);
});

test('csvCell and catalogRowsToCsv neutralize formula prefixes and format RFC-4180 CSV', () => {
  assert.equal(csvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.equal(csvCell(' +cmd'), "' +cmd");
  assert.equal(csvCell('-run'), "'-run");
  assert.equal(csvCell('@host'), "'@host");

  const csv = catalogRowsToCsv(joinCatalogAndFleet(SAMPLE_CATALOG, SAMPLE_FLEET));
  const lines = csv.trim().split('\r\n');
  assert.equal(lines.length, 3);
  assert.match(lines[0], /^sat_id,name,norad_id,regime,inclination_deg,mean_motion_rev_day,/);
  assert.match(lines[1], /^iss,'=CMD\|ISS,25544,leo,51\.642,15\.7213,true,true,POINT,rk4,/);
  assert.match(lines[2], /^goes-16,"GOES, ""East""",41866,geo,0\.041,1\.0027,false,false,,,/);
});

test('buildCatalogJsonExport produces schema-versioned credential-free catalog snapshots', () => {
  const rows = joinCatalogAndFleet(SAMPLE_CATALOG, SAMPLE_FLEET);
  const payload = buildCatalogJsonExport(rows, { regime: '', linked: null, q: '' }, '2026-12-19T12:00:00.000Z');
  assert.equal(payload.schema, 'oshal.sat-ops.catalog.v1');
  assert.equal(payload.exportedAt, '2026-12-19T12:00:00.000Z');
  assert.equal(payload.summary.total, 2);
  assert.equal(payload.summary.linkedCount, 1);
  assert.equal(payload.satellites.length, 2);
  assert.equal(JSON.stringify(payload).includes('ownerSub'), false);
});

test('compiled routes enforce allowlist and return GET/HEAD summary JSON, CSV/JSON attachments, and UI module', async () => {
  const { server, baseUrl } = await startCatalogApp();
  try {
    const bad = await fetch(`${baseUrl}/api/sat/catalog/summary?regime=bogus`);
    assert.equal(bad.status, 400);
    const badKey = await fetch(`${baseUrl}/api/sat/catalog/export.json?ownerSub=other`);
    assert.equal(badKey.status, 400);

    const sumRes = await fetch(`${baseUrl}/api/sat/catalog/summary?linked=true`);
    assert.equal(sumRes.status, 200);
    assert.equal(sumRes.headers.get('cache-control'), 'private, no-store');
    assert.equal(sumRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(sumRes.headers.get('x-export-count'), '1');
    const sumBody = await sumRes.json();
    assert.equal(sumBody.summary.total, 1);
    assert.equal(sumBody.summary.onlineCount, 1);

    const sumHead = await fetch(`${baseUrl}/api/sat/catalog/summary?linked=true`, { method: 'HEAD' });
    assert.equal(sumHead.status, 200);
    assert.equal(sumHead.headers.get('x-export-count'), '1');
    assert.ok(Number(sumHead.headers.get('content-length')) > 20);
    assert.equal(await sumHead.text(), '');

    const csvRes = await fetch(`${baseUrl}/api/sat/catalog/export.csv?regime=geo`);
    assert.equal(csvRes.status, 200);
    assert.equal(csvRes.headers.get('cache-control'), 'private, no-store');
    assert.equal(csvRes.headers.get('x-export-count'), '1');
    const csvText = await csvRes.text();
    const lines = csvText.trim().split('\r\n');
    assert.equal(lines.length, 2);
    assert.match(lines[1], /^goes-16,"GOES, ""East""",41866,geo,/);

    const headRes = await fetch(`${baseUrl}/api/sat/catalog/export.csv?regime=geo`, { method: 'HEAD' });
    assert.equal(headRes.status, 200);
    assert.equal(headRes.headers.get('content-disposition'), 'attachment; filename="sat-ops-catalog.csv"');
    assert.equal(headRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(headRes.headers.get('x-export-count'), '1');
    assert.equal(Number(headRes.headers.get('content-length')), Buffer.byteLength(csvText, 'utf8'));
    assert.equal(await headRes.text(), '');

    const jsonRes = await fetch(`${baseUrl}/api/sat/catalog/export.json?regime=leo`);
    assert.equal(jsonRes.status, 200);
    assert.equal(jsonRes.headers.get('content-disposition'), 'attachment; filename="sat-ops-catalog.json"');
    assert.equal(jsonRes.headers.get('cache-control'), 'private, no-store');
    assert.equal(jsonRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(jsonRes.headers.get('x-export-count'), '1');
    const jsonText = await jsonRes.text();
    const parsed = JSON.parse(jsonText);
    assert.equal(parsed.schema, 'oshal.sat-ops.catalog.v1');
    assert.equal(parsed.summary.total, 1);
    assert.equal(parsed.satellites[0].satId, 'iss');

    const jsonHead = await fetch(`${baseUrl}/api/sat/catalog/export.json?regime=leo`, { method: 'HEAD' });
    assert.equal(jsonHead.status, 200);
    assert.equal(jsonHead.headers.get('x-export-count'), '1');
    assert.equal(Number(jsonHead.headers.get('content-length')), Buffer.byteLength(jsonText, 'utf8'));
    assert.equal(await jsonHead.text(), '');

    const modRes = await fetch(`${baseUrl}/api/sat/assets/catalog-export.mjs`);
    assert.equal(modRes.status, 200);
    assert.match(modRes.headers.get('content-type') || '', /javascript/);
  } finally {
    await new Promise((r) => server.close(r));
  }
});
