'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const Module = require('node:module');
const path = require('node:path');
const { createRequire } = require('node:module');

const PKG = path.resolve(__dirname, '..');
const ROOT = path.resolve(PKG, '..');
const toolchainDir = process.env.STORE_CI_TOOLCHAIN || path.join(ROOT, 'scripts', 'toolchain');
const tcRequire = createRequire(path.join(toolchainDir, 'package.json'));
const express = tcRequire('express');

function loadCircuitModules() {
  const orig = Module._load;
  Module._load = function patched(req, parent, isMain) {
    if (req === '@/shared/logger') return { createChildLogger: () => ({ debug() {}, info() {}, warn() {}, error() {} }) };
    if (req === 'express') return express;
    return orig.call(this, req, parent, isMain);
  };
  try {
    return {
      exp: require(path.join(PKG, 'routes', 'design-export.js')),
      routes: require(path.join(PKG, 'routes', 'circuit-lab-routes.js')),
    };
  } finally {
    Module._load = orig;
  }
}

const { exp, routes } = loadCircuitModules();

test('parseDesignExportFilters and parsePartsExportFilters validate inputs, allowlists, arrays, and sorts strictly', () => {
  assert.deepEqual(exp.parseDesignExportFilters({ state: 'RAN', q: ' LED ' }), {
    ok: true, filters: { state: 'ran', q: 'LED', sort: 'updated_desc' },
  });
  assert.deepEqual(exp.parseDesignExportFilters({ sort: 'parts_desc' }), {
    ok: true, filters: { state: null, q: '', sort: 'parts_desc' },
  });
  assert.equal(exp.parseDesignExportFilters({ state: 'bogus' }).ok, false);
  assert.equal(exp.parseDesignExportFilters({ sort: 'random' }).ok, false);
  assert.equal(exp.parseDesignExportFilters({ owner_sub: 'alice' }).ok, false);
  assert.equal(exp.parseDesignExportFilters({ q: ['a', 'b'] }).ok, false);
  assert.equal(exp.parseDesignExportFilters({ q: 'a'.repeat(121) }).ok, false);

  assert.deepEqual(exp.parsePartsExportFilters({ type: 'Resistor', q: 'R1' }), {
    ok: true, filters: { type: 'resistor', q: 'R1' },
  });
  assert.equal(exp.parsePartsExportFilters({ type: 'bad type!' }).ok, false);
  assert.equal(exp.parsePartsExportFilters({ evil: '1' }).ok, false);
  assert.equal(exp.parsePartsExportFilters({ type: ['resistor', 'led'] }).ok, false);
  assert.equal(exp.parsePartsExportFilters({ q: 'b'.repeat(121) }).ok, false);
});

test('sortDesignSummaries, buildDesignsJsonExport, and buildDesignDetailJsonExport sort deterministically and omit owner ids', () => {
  const items = [
    {
      designId: '11111111-1111-4111-8111-111111111111', title: 'Zeta Motor', state: 'ran',
      partCount: 5, wireCount: 4, runCount: 1, hasBoard: true, simStopS: 0.05, warningCount: 0,
      createdAt: '2026-12-19T00:00:00Z', updatedAt: '2026-12-19T01:00:00Z',
    },
    {
      designId: '22222222-2222-4222-8222-222222222222', title: 'Alpha LED', state: 'draft',
      partCount: 2, wireCount: 1, runCount: 7, hasBoard: false, simStopS: 0.01, warningCount: 0,
      createdAt: '2026-12-19T00:00:00Z', updatedAt: '2026-12-19T03:00:00Z',
    },
  ];
  assert.deepEqual(exp.sortDesignSummaries(items, 'updated_desc').map((d) => d.title), ['Alpha LED', 'Zeta Motor']);
  assert.deepEqual(exp.sortDesignSummaries(items, 'updated_asc').map((d) => d.title), ['Zeta Motor', 'Alpha LED']);
  assert.deepEqual(exp.sortDesignSummaries(items, 'title_asc').map((d) => d.title), ['Alpha LED', 'Zeta Motor']);
  assert.deepEqual(exp.sortDesignSummaries(items, 'parts_desc').map((d) => d.title), ['Zeta Motor', 'Alpha LED']);
  assert.deepEqual(exp.sortDesignSummaries(items, 'runs_desc').map((d) => d.title), ['Alpha LED', 'Zeta Motor']);

  const portfolioJson = exp.buildDesignsJsonExport(items, items, { state: null, q: '', sort: 'parts_desc' }, '2026-12-19T12:00:00Z');
  assert.equal(portfolioJson.exported, 'oshal.circuit-lab.designs');
  assert.equal(portfolioJson.summary.totalParts, 7);

  const detailJson = exp.buildDesignDetailJsonExport({
    design_id: '11111111-1111-4111-8111-111111111111', owner_sub: 'secret-owner-z', title: 'Zeta Motor',
    parts: [
      { id: 'R1', type: 'resistor', label: 'Load', x: 10, y: 20, rotation: 0, props: { ohms: 220 } },
      { id: 'R2', type: 'resistor', label: 'Pull', x: 40, y: 20, rotation: 90, props: { ohms: 1000 } },
    ],
    wires: [{ id: 'W1', kind: 'electrical', from: { part: 'R1', pin: 'a' }, to: { part: 'R2', pin: 'a' } }],
    sim: { stopSeconds: 0.02 }, run_count: 2, state: 'ran', report: { warnings: ['high current'] },
    failure_reason: null, source: { internalPath: '/tmp/secret' }, board: null,
    created_at: '2026-12-19T00:00:00Z', updated_at: '2026-12-19T01:00:00Z',
  }, '2026-12-19T12:00:00Z');
  assert.equal(detailJson.exported, 'oshal.circuit-lab.design');
  assert.deepEqual(detailJson.design.partsByType, { resistor: 2 });
  assert.deepEqual(detailJson.design.wiresByKind, { electrical: 1 });
  assert.deepEqual(detailJson.design.warnings, ['high current']);
  assert.doesNotMatch(JSON.stringify(detailJson), /secret-owner-z|internalPath/);
});

test('csvCell, designsToCsv, and designPartsToCsv neutralize formula prefixes and format RFC-4180 CSV', () => {
  assert.equal(exp.csvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.equal(exp.csvCell('  +CMD()'), "'  +CMD()");
  assert.equal(exp.csvCell('-10'), "'-10");
  assert.equal(exp.csvCell('@evil'), "'@evil");
  assert.equal(exp.csvCell('a,"b"\nc'), '"a,""b"" c"');

  const dCsv = exp.designsToCsv([
    {
      designId: '11111111-1111-4111-8111-111111111111', title: '=LED Driver', state: 'ran',
      partCount: 3, wireCount: 2, runCount: 4, hasBoard: true, simStopS: 0.05, warningCount: 1,
      createdAt: '2026-12-19T00:00:00Z', updatedAt: '2026-12-19T01:00:00Z',
    },
  ]);
  const dLines = dCsv.trim().split('\r\n');
  assert.equal(dLines.length, 2);
  assert.match(dLines[0], /^design_id,title,state,part_count,wire_count,run_count,has_board,sim_stop_s,warning_count,created_at,updated_at$/);
  assert.match(dLines[1], /^11111111-1111-4111-8111-111111111111,'=LED Driver,ran,3,2,4,true,0\.05,1,/);

  const longSketch = 'void setup(){} '.repeat(10);
  const pCsv = exp.designPartsToCsv([
    { id: 'R1', type: 'resistor', label: '+Load R', x: 100, y: 80, rotation: 90, props: { ohms: 220, ratedWatts: 0.25 } },
    { id: 'MCU1', type: 'arduino', label: 'Uno', x: 200, y: 120, rotation: 0, props: { sketch: longSketch } },
  ]);
  const pLines = pCsv.trim().split('\r\n');
  assert.equal(pLines.length, 3);
  assert.match(pLines[1], /^R1,resistor,'\+Load R,100,80,90,ohms=220; ratedWatts=0\.25$/);
  assert.match(pLines[2], /sketch=<150 chars>/);
});

test('compiled Circuit Lab routes enforce auth, owner isolation, HEAD parity, and CSV exports', async () => {
  const idRan = '11111111-1111-4111-8111-111111111111';
  const idDraft = '22222222-2222-4222-8222-222222222222';
  const rows = [
    {
      design_id: idRan, owner_sub: 'alice', title: '=Motor H-Bridge',
      parts: [
        { id: 'B1', type: 'battery', label: '9V Supply', x: 40, y: 60, rotation: 0, props: { volts: 9 } },
        { id: 'R1', type: 'resistor', label: '@Current Limit', x: 140, y: 60, rotation: 0, props: { ohms: 330 } },
      ],
      wires: [{ id: 'W1', kind: 'electrical', from: { part: 'B1', pin: '+' }, to: { part: 'R1', pin: 'a' } }],
      sim: { stopSeconds: 0.02 }, run_count: 3, state: 'ran', report: { warnings: ['w1'] },
      failure_reason: null, source: {}, board: { placements: {} },
      created_at: '2026-12-19T00:00:00Z', updated_at: '2026-12-19T02:00:00Z',
    },
    {
      design_id: idDraft, owner_sub: 'alice', title: 'Draft Blink',
      parts: [{ id: 'GND1', type: 'ground', label: '', x: 20, y: 20, rotation: 0, props: {} }],
      wires: [], sim: { stopSeconds: 0.01 }, run_count: 0, state: 'draft', report: null,
      failure_reason: null, source: {}, board: null,
      created_at: '2026-12-19T00:00:00Z', updated_at: '2026-12-19T01:00:00Z',
    },
  ];
  const pool = {
    async query(sql, params = []) {
      const q = String(sql);
      if (q.includes('FROM circuit_design') && q.includes('design_id = $2')) {
        return { rows: rows.filter((r) => r.owner_sub === params[0] && r.design_id === params[1]) };
      }
      if (q.includes('FROM circuit_design')) {
        return { rows: rows.filter((r) => r.owner_sub === params[0]) };
      }
      return { rows: [] };
    },
  };
  const fakeEngine = {
    status: () => ({ ok: true, address: '127.0.0.1:0', buildHash: 'a'.repeat(64) }),
    refreshStatus: async () => ({ ok: true, address: '127.0.0.1:0', buildHash: 'a'.repeat(64) }),
  };

  const app = express();
  app.use((req, _res, next) => {
    if (req.headers['x-test-sub']) req.oshalCallerSub = String(req.headers['x-test-sub']);
    next();
  });
  app.use('/api/circuit-lab', routes.createCircuitLabRoutes({ pool, appPackageDir: PKG }, { engine: fakeEngine }));
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;

  try {
    // 401 unauthenticated fail-closed (GET & HEAD)
    assert.equal((await fetch(`${base}/api/circuit-lab/designs/summary`)).status, 401);
    assert.equal((await fetch(`${base}/api/circuit-lab/designs/export.csv`)).status, 401);
    assert.equal((await fetch(`${base}/api/circuit-lab/designs/export.json`)).status, 401);
    assert.equal((await fetch(`${base}/api/circuit-lab/designs/export.json`, { method: 'HEAD' })).status, 401);
    assert.equal((await fetch(`${base}/api/circuit-lab/designs/${idRan}/parts/export.csv`)).status, 401);
    assert.equal((await fetch(`${base}/api/circuit-lab/designs/${idRan}/export.json`)).status, 401);

    // UI module served cleanly with nosniff
    const uiResp = await fetch(`${base}/api/circuit-lab/assets/circuit-lab-export.mjs`);
    assert.equal(uiResp.status, 200);
    assert.equal(uiResp.headers.get('x-content-type-options'), 'nosniff');
    assert.match(await uiResp.text(), /export function mountCircuitDesignExport/);

    // Invalid filter, unknown param, or bad UUID returns 400
    assert.equal((await fetch(`${base}/api/circuit-lab/designs/summary?state=nope`, { headers: { 'x-test-sub': 'alice' } })).status, 400);
    assert.equal((await fetch(`${base}/api/circuit-lab/designs/summary?owner_sub=bob`, { headers: { 'x-test-sub': 'alice' } })).status, 400);
    assert.equal((await fetch(`${base}/api/circuit-lab/designs/export.json?sort=bogus`, { headers: { 'x-test-sub': 'alice' } })).status, 400);
    assert.equal((await fetch(`${base}/api/circuit-lab/designs/not-a-uuid/parts/export.csv`, { headers: { 'x-test-sub': 'alice' } })).status, 400);
    assert.equal((await fetch(`${base}/api/circuit-lab/designs/${idRan}/export.json?extra=1`, { headers: { 'x-test-sub': 'alice' } })).status, 400);

    // Summary JSON + HEAD parity + private, no-store + nosniff
    const sumResp = await fetch(`${base}/api/circuit-lab/designs/summary?sort=title_asc`, { headers: { 'x-test-sub': 'alice' } });
    assert.equal(sumResp.status, 200);
    assert.equal(sumResp.headers.get('cache-control'), 'private, no-store');
    assert.equal(sumResp.headers.get('x-content-type-options'), 'nosniff');
    const summary = await sumResp.json();
    assert.equal(summary.total, 2);
    assert.equal(summary.byState.ran, 1);
    assert.equal(summary.byState.draft, 1);
    assert.equal(summary.totalParts, 3);
    assert.equal(summary.withBoardCount, 1);
    assert.equal(summary.filters.sort, 'title_asc');
    assert.equal((await fetch(`${base}/api/circuit-lab/designs/summary`, { method: 'HEAD', headers: { 'x-test-sub': 'alice' } })).status, 200);

    // Designs CSV filtered by state=ran + formula neutralization + HEAD parity
    const csvResp = await fetch(`${base}/api/circuit-lab/designs/export.csv?state=ran`, { headers: { 'x-test-sub': 'alice' } });
    assert.equal(csvResp.status, 200);
    assert.equal(csvResp.headers.get('content-disposition'), 'attachment; filename="circuit-lab-designs.csv"');
    assert.equal(csvResp.headers.get('cache-control'), 'private, no-store');
    assert.equal(csvResp.headers.get('x-content-type-options'), 'nosniff');
    const csvText = await csvResp.text();
    assert.equal(csvText.trim().split('\r\n').length, 2);
    assert.match(csvText, /,'=Motor H-Bridge,ran,2,1,3,true,0\.02,1,/);
    const headCsv = await fetch(`${base}/api/circuit-lab/designs/export.csv?state=ran`, { method: 'HEAD', headers: { 'x-test-sub': 'alice' } });
    assert.equal(headCsv.status, 200);
    assert.equal(await headCsv.text(), '');

    // Portfolio JSON export sorted by parts_desc + owner-free + HEAD parity
    const portfolioJsonResp = await fetch(`${base}/api/circuit-lab/designs/export.json?sort=parts_desc`, { headers: { 'x-test-sub': 'alice' } });
    assert.equal(portfolioJsonResp.status, 200);
    assert.equal(portfolioJsonResp.headers.get('content-disposition'), 'attachment; filename="circuit-lab-designs.json"');
    assert.equal(portfolioJsonResp.headers.get('cache-control'), 'private, no-store');
    assert.equal(portfolioJsonResp.headers.get('x-content-type-options'), 'nosniff');
    const portfolioJsonText = await portfolioJsonResp.text();
    assert.doesNotMatch(portfolioJsonText, /alice/);
    const portfolioJson = JSON.parse(portfolioJsonText);
    assert.equal(portfolioJson.exported, 'oshal.circuit-lab.designs');
    assert.deepEqual(portfolioJson.designs.map((d) => d.designId), [idRan, idDraft]);
    const headPortfolioJson = await fetch(`${base}/api/circuit-lab/designs/export.json`, { method: 'HEAD', headers: { 'x-test-sub': 'alice' } });
    assert.equal(headPortfolioJson.status, 200);
    assert.equal(await headPortfolioJson.text(), '');

    // Single-circuit schematic + BOM JSON export + HEAD parity
    const detailResp = await fetch(`${base}/api/circuit-lab/designs/${idRan}/export.json`, { headers: { 'x-test-sub': 'alice' } });
    assert.equal(detailResp.status, 200);
    assert.equal(detailResp.headers.get('content-disposition'), 'attachment; filename="circuit-lab-design.json"');
    assert.equal(detailResp.headers.get('cache-control'), 'private, no-store');
    assert.equal(detailResp.headers.get('x-content-type-options'), 'nosniff');
    const detailText = await detailResp.text();
    assert.doesNotMatch(detailText, /alice/);
    const detailJson = JSON.parse(detailText);
    assert.equal(detailJson.exported, 'oshal.circuit-lab.design');
    assert.deepEqual(detailJson.design.partsByType, { battery: 1, resistor: 1 });
    assert.deepEqual(detailJson.design.wiresByKind, { electrical: 1 });
    assert.equal(detailJson.design.parts.length, 2);
    assert.equal((await fetch(`${base}/api/circuit-lab/designs/${idRan}/export.json`, { method: 'HEAD', headers: { 'x-test-sub': 'alice' } })).status, 200);

    // Per-design parts CSV filtered by type=resistor + HEAD parity
    const partsResp = await fetch(`${base}/api/circuit-lab/designs/${idRan}/parts/export.csv?type=resistor`, { headers: { 'x-test-sub': 'alice' } });
    assert.equal(partsResp.status, 200);
    assert.equal(partsResp.headers.get('content-disposition'), 'attachment; filename="circuit-lab-parts.csv"');
    const partsText = await partsResp.text();
    assert.equal(partsText.trim().split('\r\n').length, 2);
    assert.match(partsText, /^R1,resistor,'@Current Limit,140,60,0,ohms=330$/m);
    assert.equal((await fetch(`${base}/api/circuit-lab/designs/${idRan}/parts/export.csv`, { method: 'HEAD', headers: { 'x-test-sub': 'alice' } })).status, 200);

    // Cross-owner isolation: Bob gets empty summary and 404 on Alice's design parts & circuit JSON
    const bobSum = await (await fetch(`${base}/api/circuit-lab/designs/summary`, { headers: { 'x-test-sub': 'bob' } })).json();
    assert.equal(bobSum.total, 0);
    assert.equal((await fetch(`${base}/api/circuit-lab/designs/${idRan}/parts/export.csv`, { headers: { 'x-test-sub': 'bob' } })).status, 404);
    assert.equal((await fetch(`${base}/api/circuit-lab/designs/${idRan}/export.json`, { headers: { 'x-test-sub': 'bob' } })).status, 404);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
