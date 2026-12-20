'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const PKG = path.resolve(__dirname, '..');
const EXPORT_MOD = require(path.join(PKG, 'routes', 'rig-export.js'));
const SURFACE = path.join(PKG, 'tools', 'animatronics.html');

const RIG_1 = '11111111-1111-4111-8111-111111111111';
const RIG_2 = '22222222-2222-4222-8222-222222222222';
const RIG_OTHER = '33333333-3333-4333-8333-333333333333';

function makeFixtures() {
  const rigs = [
    {
      rig_id: RIG_1, owner_sub: 'owner-a', title: '=SUM(A1:A2) Talking Skull',
      rig: { supply: { source: 'bench', volts: 6, amps: 5 }, controller: { board: 'pca9685', transport: 'web-serial', baud: 115200 }, channels: [{ id: 'jaw' }, { id: 'eye_x' }], mechanisms: [] },
      poses: { NEUTRAL: {}, JAW_OPEN: {} },
      scenarios: { TALK: { steps: [] } },
      armed: true, armed_at: '2026-12-19T08:00:00Z', current_pose: {}, run_count: 4,
      last_report: { verdict: { ok: true, summary: '@ok — 400 ms' } },
      source: { kind: 'template', template: 'skull' },
      created_at: '2026-12-18T10:00:00Z', updated_at: '2026-12-19T08:00:00Z',
    },
    {
      rig_id: RIG_2, owner_sub: 'owner-a', title: 'Serial Bus Arm, "V2"',
      rig: { supply: { source: 'wall', volts: 7.4, amps: 6 }, controller: { board: 'serial-bus', transport: 'wifi-tcp', baud: 1000000, endpoint: 'ws://192.168.1.99:7338' }, channels: [{ id: 'shoulder' }], mechanisms: [] },
      poses: { NEUTRAL: {} },
      scenarios: {},
      armed: false, armed_at: null, current_pose: {}, run_count: 1,
      last_report: null,
      source: {},
      created_at: '2026-12-18T11:00:00Z', updated_at: '2026-12-19T09:00:00Z',
    },
    {
      rig_id: RIG_OTHER, owner_sub: 'owner-b', title: 'Owner B Secret Prop',
      rig: { supply: { source: 'bench', volts: 6, amps: 3 }, controller: { board: 'pca9685', transport: 'web-serial', baud: 115200 }, channels: [{ id: 'eye' }], mechanisms: [] },
      poses: {}, scenarios: {}, armed: false, armed_at: null, current_pose: {}, run_count: 2,
      last_report: null, source: {},
      created_at: '2026-12-18T12:00:00Z', updated_at: '2026-12-19T07:00:00Z',
    },
  ];
  const runs = [
    { rig_id: RIG_1, owner_sub: 'owner-a', run: 2, kind: 'rehearse', scenario: 'TALK', frames: 66, verdict: '=cmd ok', created_at: '2026-12-19T08:05:00Z' },
    { rig_id: RIG_1, owner_sub: 'owner-a', run: 1, kind: 'arm', scenario: null, frames: 1, verdict: null, created_at: '2026-12-19T08:01:00Z' },
  ];
  return { rigs, runs };
}

function makePool() {
  const { rigs, runs } = makeFixtures();
  return {
    rigs,
    async query(sql, params = []) {
      const s = String(sql).replace(/\s+/g, ' ').trim();
      if (/FROM animatronic_rig WHERE owner_sub = \$1/i.test(s)) {
        const rows = rigs.filter((r) => r.owner_sub === params[0]);
        return { rows, rowCount: rows.length };
      }
      if (/FROM animatronic_run WHERE owner_sub = \$1 AND rig_id = \$2/i.test(s)) {
        const rows = runs.filter((r) => r.owner_sub === params[0] && r.rig_id === params[1]);
        return { rows, rowCount: rows.length };
      }
      throw new Error(`unexpected SQL: ${s}`);
    },
  };
}

function mountHandlers(pool) {
  const handlers = new Map();
  const fakeRouter = {
    get(route, handler) { handlers.set(`GET ${route}`, handler); return this; },
    head(route, handler) { handlers.set(`HEAD ${route}`, handler); return this; },
  };
  EXPORT_MOD.registerRigSummaryAndExport(fakeRouter, pool);
  EXPORT_MOD.registerRigRunsExport(fakeRouter, pool);
  return handlers;
}

async function invoke(handler, { sub = 'owner-a', rig = null, method = 'GET', query = {} } = {}) {
  const headers = {};
  const res = {
    statusCode: 200,
    headers,
    body: undefined,
    ended: false,
    setHeader(k, v) { headers[String(k).toLowerCase()] = String(v); return this; },
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
    send(b) { this.body = b; return this; },
    end() { this.ended = true; return this; },
  };
  await handler({ method, propSub: sub, propRig: rig, query }, res);
  return res;
}

test('pure helpers neutralize spreadsheet formulas, enforce strict allowlists, and sort rigs deterministically', () => {
  assert.equal(EXPORT_MOD.textCsvCell('=1+1'), "'=1+1");
  assert.equal(EXPORT_MOD.textCsvCell(' +SUM(A1)'), "' +SUM(A1)");
  assert.equal(EXPORT_MOD.textCsvCell('-flag'), "'-flag");
  assert.equal(EXPORT_MOD.textCsvCell('@cmd'), "'@cmd");
  assert.equal(EXPORT_MOD.textCsvCell('a, "b"'), '"a, ""b"""');
  assert.deepEqual(EXPORT_MOD.parseRigFilters({ armed: 'true', board: 'pca9685', sort: 'channels_desc' }), {
    ok: true,
    filters: { armed: true, board: 'pca9685', q: '', sort: 'channels_desc' },
  });
  assert.equal(EXPORT_MOD.parseRigFilters({ armed: 'maybe' }).ok, false);
  assert.equal(EXPORT_MOD.parseRigFilters({ board: 'unknown' }).ok, false);
  assert.equal(EXPORT_MOD.parseRigFilters({ sort: 'random' }).ok, false);
  assert.equal(EXPORT_MOD.parseRigFilters({ owner_sub: 'owner-b' }).ok, false);
  assert.equal(EXPORT_MOD.parseRigFilters({ armed: ['true', 'false'] }).ok, false);
  assert.equal(EXPORT_MOD.parseRigFilters({ q: ['a', 'b'] }).ok, false);

  const ownerA = makeFixtures().rigs.filter((r) => r.owner_sub === 'owner-a');
  assert.deepEqual(EXPORT_MOD.sortRigs(ownerA, 'updated_desc').map((r) => r.rig_id), [RIG_2, RIG_1]);
  assert.deepEqual(EXPORT_MOD.sortRigs(ownerA, 'updated_asc').map((r) => r.rig_id), [RIG_1, RIG_2]);
  assert.deepEqual(EXPORT_MOD.sortRigs(ownerA, 'title_asc').map((r) => r.rig_id), [RIG_1, RIG_2]);
  assert.deepEqual(EXPORT_MOD.sortRigs(ownerA, 'channels_desc').map((r) => r.rig_id), [RIG_1, RIG_2]);
  assert.deepEqual(EXPORT_MOD.sortRigs(ownerA, 'runs_desc').map((r) => r.rig_id), [RIG_1, RIG_2]);
});

test('GET and HEAD /summary enforce 401/400 fail-closed guards, isolate by owner, and set private no-store headers', async () => {
  const pool = makePool();
  const handlers = mountHandlers(pool);
  const summary = handlers.get('GET /summary');
  const headSummary = handlers.get('HEAD /summary');
  assert.ok(summary && headSummary, 'GET and HEAD /summary mounted');

  assert.equal((await invoke(summary, { sub: '' })).statusCode, 401);
  assert.equal((await invoke(headSummary, { sub: '', method: 'HEAD' })).statusCode, 401);
  assert.equal((await invoke(summary, { query: { armed: 'nope' } })).statusCode, 400);
  assert.equal((await invoke(summary, { query: { board: 'bogus' } })).statusCode, 400);
  assert.equal((await invoke(summary, { query: { sort: 'invalid' } })).statusCode, 400);
  assert.equal((await invoke(summary, { query: { owner_sub: 'owner-b' } })).statusCode, 400);

  const ok = await invoke(summary, { sub: 'owner-a' });
  assert.equal(ok.statusCode, 200);
  assert.equal(ok.headers['cache-control'], 'private, no-store');
  assert.equal(ok.headers['x-content-type-options'], 'nosniff');
  assert.equal(ok.body.totalRigs, 2);
  assert.equal(ok.body.armedCount, 1);
  assert.equal(ok.body.disarmedCount, 1);
  assert.equal(ok.body.totalChannels, 3);
  assert.equal(ok.body.totalPoses, 3);
  assert.equal(ok.body.totalScenarios, 1);
  assert.equal(ok.body.totalRuns, 5);

  const headOk = await invoke(headSummary, { sub: 'owner-a', method: 'HEAD', query: { board: 'pca9685' } });
  assert.equal(headOk.statusCode, 200);
  assert.equal(headOk.ended, true);
  assert.equal(headOk.body, undefined);
  assert.equal(headOk.headers['cache-control'], 'private, no-store');
  assert.equal(headOk.headers['x-content-type-options'], 'nosniff');
  assert.match(headOk.headers['content-type'], /^application\/json/);
  assert.ok(Number(headOk.headers['content-length']) > 20);

  const other = await invoke(summary, { sub: 'owner-b' });
  assert.equal(other.statusCode, 200);
  assert.equal(other.body.totalRigs, 1);
});

test('GET/HEAD /rigs/export and /rigs/:rigId/runs/export enforce 401/400 allowlists and return neutralized CSV/JSON attachments', async () => {
  const pool = makePool();
  const handlers = mountHandlers(pool);
  const getRigs = handlers.get('GET /rigs/export');
  const headRigs = handlers.get('HEAD /rigs/export');
  const getRuns = handlers.get('GET /rigs/:rigId/runs/export');
  const headRuns = handlers.get('HEAD /rigs/:rigId/runs/export');
  assert.ok(getRigs && headRigs && getRuns && headRuns);

  assert.equal((await invoke(getRigs, { sub: '' })).statusCode, 401);
  assert.equal((await invoke(getRuns, { sub: '', rig: pool.rigs[0] })).statusCode, 401);
  assert.equal((await invoke(getRigs, { query: { format: 'xml' } })).statusCode, 400);
  assert.equal((await invoke(getRigs, { query: { format: ['csv', 'json'] } })).statusCode, 400);
  assert.equal((await invoke(getRigs, { query: { owner_sub: 'owner-b' } })).statusCode, 400);
  assert.equal((await invoke(getRuns, { rig: pool.rigs[0], query: { format: 'yaml' } })).statusCode, 400);
  assert.equal((await invoke(getRuns, { rig: pool.rigs[0], query: { extra: '1' } })).statusCode, 400);

  const csvRes = await invoke(getRigs, { sub: 'owner-a', query: { format: 'csv', sort: 'channels_desc' } });
  assert.equal(csvRes.statusCode, 200);
  assert.equal(csvRes.headers['cache-control'], 'private, no-store');
  assert.equal(csvRes.headers['x-content-type-options'], 'nosniff');
  assert.equal(csvRes.headers['content-disposition'], 'attachment; filename="animatronics-rigs.csv"');
  const csv = String(csvRes.body);
  assert.ok(csv.startsWith('rig_id,title,armed,board,'));
  assert.ok(csv.indexOf(RIG_1) < csv.indexOf(RIG_2), 'channels_desc puts 2-channel rig ahead of 1-channel rig');
  assert.ok(csv.includes("'=SUM(A1:A2) Talking Skull"), 'formula rig title neutralized');
  assert.ok(csv.includes("'@ok — 400 ms"), 'formula verdict neutralized');
  assert.ok(!csv.includes('Owner B Secret Prop'), 'other owner never leaked');
  assert.ok(!csv.includes('192.168.1.99'), 'controller endpoint omitted from export');

  const headRes = await invoke(headRigs, { sub: 'owner-a', method: 'HEAD', query: { format: 'csv', sort: 'channels_desc' } });
  assert.equal(headRes.statusCode, 200);
  assert.equal(headRes.ended, true);
  assert.equal(headRes.body, undefined);
  assert.equal(Number(headRes.headers['content-length']), Buffer.byteLength(csv, 'utf8'));

  const jsonRes = await invoke(getRigs, { sub: 'owner-a', query: { format: 'json', board: 'pca9685', sort: 'runs_desc' } });
  assert.equal(jsonRes.statusCode, 200);
  const parsed = JSON.parse(String(jsonRes.body));
  assert.equal(parsed.exported, 1);
  assert.equal(parsed.filters.sort, 'runs_desc');
  assert.equal(parsed.rigs[0].rigId, RIG_1);
  assert.equal('owner_sub' in parsed.rigs[0], false);

  const runCsv = await invoke(getRuns, { sub: 'owner-a', rig: pool.rigs[0], query: { format: 'csv' } });
  assert.equal(runCsv.statusCode, 200);
  assert.equal(runCsv.headers['content-disposition'], 'attachment; filename="animatronics-runs.csv"');
  assert.ok(String(runCsv.body).includes("'=cmd ok"), 'formula run verdict neutralized');

  const runHead = await invoke(headRuns, { sub: 'owner-a', rig: pool.rigs[0], method: 'HEAD', query: { format: 'json' } });
  assert.equal(runHead.statusCode, 200);
  assert.equal(runHead.ended, true);
  assert.equal(runHead.headers['content-disposition'], 'attachment; filename="animatronics-runs.json"');
});

test('Animatronics surface exposes native export, board/sort filters, summary chips, and keyboard skip link without object URLs', () => {
  const html = fs.readFileSync(SURFACE, 'utf8');
  for (const needle of [
    'id="rig-summary-chips"', 'id="rig-filter-q"', 'id="rig-filter-board"', 'id="rig-filter-sort"',
    'id="export-rigs-csv"', 'id="export-rigs-json"', 'id="export-runs-csv"', 'id="export-runs-json"',
    'class="an-skip-link"', 'id="animatronics-workspace"', ':focus-visible', '[hidden]',
  ]) {
    assert.ok(html.includes(needle), `animatronics.html contains ${needle}`);
  }
  assert.doesNotMatch(html, /URL\.createObjectURL/);
});
