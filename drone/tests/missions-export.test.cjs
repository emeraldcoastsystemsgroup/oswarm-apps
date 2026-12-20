'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { createRequire } = require('node:module');

const ROOT = path.resolve(__dirname, '..', '..');
const TOOLS_DIR = path.resolve(__dirname, '..', 'tools');
const {
  classifyMissionPlan,
  parseMissionExportFilters,
  filterDroneMissions,
  summarizeDroneMissions,
  csvCell,
  droneMissionsToCsv,
  buildMissionsJsonExport,
  registerDroneMissionsExportRoutes,
} = require('../routes/drone-missions-export.js');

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

const SAMPLE_MISSIONS = [
  {
    mission_id: 'm-1',
    name: '=CMD|perimeter',
    plan: { waypoints: [{ lat: 30.1, lon: -86.6, alt: 15 }, { lat: 30.2, lon: -86.6, alt: 15 }] },
    status: 'ready',
    source: 'manual',
    created_at: '2026-12-18T10:00:00Z',
    updated_at: '2026-12-18T11:00:00Z',
    last_flown_at: '2026-12-18T12:00:00Z',
  },
  {
    mission_id: 'm-2',
    name: 'Relay, "Corridor" Alpha',
    plan: {
      assignments: [
        { droneId: 'alpha', waypoints: [{ lat: 30.1, lon: -86.6, alt: 20 }, { lat: 30.2, lon: -86.6, alt: 20 }] },
        { droneId: 'bravo', waypoints: [{ lat: 30.1, lon: -86.5, alt: 25 }] },
      ],
    },
    status: 'draft',
    source: 'drone-relay',
    created_at: '2026-12-19T08:00:00Z',
    updated_at: '2026-12-19T08:30:00Z',
    last_flown_at: null,
  },
  {
    mission_id: 'm-3',
    name: 'Ballet Show',
    plan: {
      kind: 'show',
      cues: [
        { at: 0, slots: [{ droneId: 'alpha' }, { droneId: 'bravo' }] },
        { at: 15, slots: [{ droneId: 'alpha' }, { droneId: 'bravo' }] },
      ],
    },
    status: 'completed',
    source: 'pattern',
    created_at: '2026-12-17T08:00:00Z',
    updated_at: '2026-12-17T09:00:00Z',
    last_flown_at: '2026-12-17T09:30:00Z',
  },
];

function startMissionApp(owners) {
  const app = express();
  const router = express.Router();
  const viewer = (fn) => async (req, res) => {
    const sub = req.header('x-test-sub');
    if (!sub) { res.status(401).json({ error: 'unauthenticated' }); return; }
    await fn(req, res, String(sub));
  };
  registerDroneMissionsExportRoutes(router, {
    viewer,
    surfaceDir: TOOLS_DIR,
    logger: { error: () => {} },
    listOwnerMissions: async (sub) => owners[sub] || [],
  });
  app.use('/api/drone', router);
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${port}` });
    });
  });
}

test('classifyMissionPlan distinguishes single, fleet, and show plans accurately', () => {
  assert.deepEqual(classifyMissionPlan(SAMPLE_MISSIONS[0].plan), { kind: 'single', droneCount: 1, waypointCount: 2 });
  assert.deepEqual(classifyMissionPlan(SAMPLE_MISSIONS[1].plan), { kind: 'fleet', droneCount: 2, waypointCount: 3 });
  assert.deepEqual(classifyMissionPlan(SAMPLE_MISSIONS[2].plan), { kind: 'show', droneCount: 2, waypointCount: 2 });
});

test('parseMissionExportFilters validates allowlisted keys, status, source, and keyword query', () => {
  assert.deepEqual(parseMissionExportFilters({}), {
    ok: true,
    filters: { status: '', source: '', q: '' },
  });
  assert.deepEqual(parseMissionExportFilters({ status: 'DRAFT', source: 'drone-relay', q: ' corridor ' }), {
    ok: true,
    filters: { status: 'draft', source: 'drone-relay', q: 'corridor' },
  });
  assert.deepEqual(parseMissionExportFilters({ status: 'unknown' }), { ok: false, error: 'invalid_status' });
  assert.deepEqual(parseMissionExportFilters({ source: 'bogus' }), { ok: false, error: 'invalid_source' });
  assert.deepEqual(parseMissionExportFilters({ ownerSub: 'pilot-b' }), { ok: false, error: 'unsupported_query_param' });
  assert.deepEqual(parseMissionExportFilters({ status: ['draft', 'ready'] }), { ok: false, error: 'invalid_query_value' });
});

test('filterDroneMissions and summarizeDroneMissions compute accurate aggregates', () => {
  const relayOnly = filterDroneMissions(SAMPLE_MISSIONS, { status: 'draft', source: 'drone-relay', q: 'alpha' });
  assert.deepEqual(relayOnly.map((m) => m.mission_id), ['m-2']);

  const summary = summarizeDroneMissions(SAMPLE_MISSIONS);
  assert.equal(summary.total, 3);
  assert.equal(summary.singleCount, 1);
  assert.equal(summary.fleetCount, 1);
  assert.equal(summary.showCount, 1);
  assert.equal(summary.flownCount, 2);
  assert.equal(summary.totalWaypoints, 7);
  assert.equal(summary.byStatus.draft, 1);
  assert.equal(summary.bySource['drone-relay'], 1);
});

test('csvCell and droneMissionsToCsv neutralize formula prefixes and format RFC-4180 CSV', () => {
  assert.equal(csvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.equal(csvCell(' +cmd'), "' +cmd");
  assert.equal(csvCell('-run'), "'-run");
  assert.equal(csvCell('@host'), "'@host");

  const csv = droneMissionsToCsv(SAMPLE_MISSIONS);
  const lines = csv.trim().split('\r\n');
  assert.equal(lines.length, 4);
  assert.match(lines[0], /^mission_id,name,kind,status,source,drone_count,waypoint_count,/);
  assert.match(lines[1], /^m-1,'=CMD\|perimeter,single,ready,manual,1,2,/);
  assert.match(lines[2], /^m-2,"Relay, ""Corridor"" Alpha",fleet,draft,drone-relay,2,3,/);
  assert.match(lines[3], /^m-3,Ballet Show,show,completed,pattern,2,2,/);
});

test('buildMissionsJsonExport scrubs owner identifiers and produces schema-versioned mission snapshots', () => {
  const withSecret = SAMPLE_MISSIONS.map((m) => ({ ...m, owner_sub: 'secret-pilot-sub', ownerSub: 'secret-pilot-sub' }));
  const payload = buildMissionsJsonExport(withSecret, { status: '', source: '', q: '' }, '2026-12-19T12:00:00.000Z');
  assert.equal(payload.schema, 'oshal.drone.missions.v1');
  assert.equal(payload.summary.total, 3);
  assert.equal(payload.missions[1].kind, 'fleet');
  assert.equal(payload.missions[1].droneCount, 2);
  assert.equal(JSON.stringify(payload).includes('secret-pilot-sub'), false);
});

test('compiled routes enforce auth, owner isolation, query allowlist, and GET/HEAD attachment parity', async () => {
  const withOwners = SAMPLE_MISSIONS.map((m) => ({ ...m, owner_sub: 'pilot-a-secret' }));
  const { server, baseUrl } = await startMissionApp({
    'pilot-a': withOwners,
    'pilot-b': [],
  });
  try {
    const anon = await fetch(`${baseUrl}/api/drone/missions/summary`);
    assert.equal(anon.status, 401);
    const anonJson = await fetch(`${baseUrl}/api/drone/missions/export.json`);
    assert.equal(anonJson.status, 401);

    const bad = await fetch(`${baseUrl}/api/drone/missions/summary?status=invalid`, { headers: { 'x-test-sub': 'pilot-a' } });
    assert.equal(bad.status, 400);
    const badKey = await fetch(`${baseUrl}/api/drone/missions/export.json?ownerSub=pilot-b`, { headers: { 'x-test-sub': 'pilot-a' } });
    assert.equal(badKey.status, 400);

    const other = await fetch(`${baseUrl}/api/drone/missions/summary`, { headers: { 'x-test-sub': 'pilot-b' } });
    assert.equal(other.status, 200);
    assert.equal((await other.json()).summary.total, 0);

    const sumRes = await fetch(`${baseUrl}/api/drone/missions/summary?source=drone-relay`, { headers: { 'x-test-sub': 'pilot-a' } });
    assert.equal(sumRes.status, 200);
    assert.equal(sumRes.headers.get('cache-control'), 'private, no-store');
    assert.equal(sumRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(sumRes.headers.get('x-export-count'), '1');
    const sumText = await sumRes.text();
    assert.equal(sumText.includes('pilot-a-secret'), false);
    const sumBody = JSON.parse(sumText);
    assert.equal(sumBody.summary.total, 1);
    assert.equal(sumBody.summary.fleetCount, 1);

    const sumHead = await fetch(`${baseUrl}/api/drone/missions/summary?source=drone-relay`, {
      method: 'HEAD',
      headers: { 'x-test-sub': 'pilot-a' },
    });
    assert.equal(sumHead.status, 200);
    assert.equal(sumHead.headers.get('x-export-count'), '1');
    assert.equal(Number(sumHead.headers.get('content-length')), Buffer.byteLength(sumText, 'utf8'));
    assert.equal(await sumHead.text(), '');

    const csvRes = await fetch(`${baseUrl}/api/drone/missions/export.csv?status=draft`, { headers: { 'x-test-sub': 'pilot-a' } });
    assert.equal(csvRes.status, 200);
    assert.equal(csvRes.headers.get('cache-control'), 'private, no-store');
    assert.equal(csvRes.headers.get('x-export-count'), '1');
    const csvText = await csvRes.text();
    const lines = csvText.trim().split('\r\n');
    assert.equal(lines.length, 2);
    assert.match(lines[1], /^m-2,"Relay, ""Corridor"" Alpha",fleet,draft,drone-relay,2,3,/);

    const headRes = await fetch(`${baseUrl}/api/drone/missions/export.csv?status=draft`, {
      method: 'HEAD',
      headers: { 'x-test-sub': 'pilot-a' },
    });
    assert.equal(headRes.status, 200);
    assert.equal(headRes.headers.get('content-disposition'), 'attachment; filename="drone-missions.csv"');
    assert.equal(headRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(headRes.headers.get('x-export-count'), '1');
    assert.equal(Number(headRes.headers.get('content-length')), Buffer.byteLength(csvText, 'utf8'));
    assert.equal(await headRes.text(), '');

    const jsonRes = await fetch(`${baseUrl}/api/drone/missions/export.json?status=draft`, { headers: { 'x-test-sub': 'pilot-a' } });
    assert.equal(jsonRes.status, 200);
    assert.equal(jsonRes.headers.get('content-disposition'), 'attachment; filename="drone-missions.json"');
    assert.equal(jsonRes.headers.get('cache-control'), 'private, no-store');
    assert.equal(jsonRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(jsonRes.headers.get('x-export-count'), '1');
    const jsonText = await jsonRes.text();
    assert.equal(jsonText.includes('pilot-a-secret'), false);
    const parsedJson = JSON.parse(jsonText);
    assert.equal(parsedJson.schema, 'oshal.drone.missions.v1');
    assert.equal(parsedJson.missions[0].missionId, 'm-2');

    const jsonHead = await fetch(`${baseUrl}/api/drone/missions/export.json?status=draft`, {
      method: 'HEAD',
      headers: { 'x-test-sub': 'pilot-a' },
    });
    assert.equal(jsonHead.status, 200);
    assert.equal(jsonHead.headers.get('x-export-count'), '1');
    assert.equal(Number(jsonHead.headers.get('content-length')), Buffer.byteLength(jsonText, 'utf8'));
    assert.equal(await jsonHead.text(), '');

    const modRes = await fetch(`${baseUrl}/api/drone/ui/missions-export.mjs`);
    assert.equal(modRes.status, 200);
    assert.match(modRes.headers.get('content-type') || '', /javascript/);
  } finally {
    await new Promise((r) => server.close(r));
  }
});
