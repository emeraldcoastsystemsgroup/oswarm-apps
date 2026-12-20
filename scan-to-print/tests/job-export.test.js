'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const PKG = path.resolve(__dirname, '..');
const EXPORT_MOD = require(path.join(PKG, 'routes', 'job-export.js'));
const SURFACE = path.join(PKG, 'tools', 'scan-to-print.html');

function makeJobs() {
  return [
    {
      job_id: '11111111-1111-4111-8111-111111111111',
      owner_sub: 'owner-a',
      title: '=SUM(A1:A2) Bracket Housing',
      source_kind: 'photos',
      state: 'reconstructed',
      known_dimensions: [{ axis: 'x', mm: 60 }],
      settings: {},
      report: {
        printable: true,
        triangleCount: 1240,
        sizeMm: { x: 60, y: 40, z: 30 },
        confidence: { level: 'moderate', requiresReview: false, coverage: { coveragePct: 50 } },
      },
      failure_reason: null,
      created_at: '2026-12-18T10:00:00Z',
      updated_at: '2026-12-19T08:00:00Z',
    },
    {
      job_id: '22222222-2222-4222-8222-222222222222',
      owner_sub: 'owner-a',
      title: 'Failed Lid, "Prototype"',
      source_kind: 'pointcloud',
      state: 'failed',
      known_dimensions: [],
      settings: {},
      report: { printable: false, triangleCount: 0, confidence: { level: 'review-required', requiresReview: true, coverage: { coveragePct: 17 } } },
      failure_reason: '@silhouette empty',
      created_at: '2026-12-18T11:00:00Z',
      updated_at: '2026-12-19T09:00:00Z',
    },
    {
      job_id: '33333333-3333-4333-8333-333333333333',
      owner_sub: 'owner-b',
      title: 'Owner B Secret Part',
      source_kind: 'photos',
      state: 'reconstructed',
      known_dimensions: [],
      settings: {},
      report: { printable: true, triangleCount: 500, sizeMm: { x: 20, y: 20, z: 20 } },
      failure_reason: null,
      created_at: '2026-12-18T12:00:00Z',
      updated_at: '2026-12-19T07:00:00Z',
    },
  ];
}

function makePool() {
  const jobs = makeJobs();
  return {
    async query(sql, params = []) {
      const s = String(sql).replace(/\s+/g, ' ').trim();
      if (/FROM scan_print_job WHERE owner_sub = \$1/i.test(s)) {
        const rows = jobs.filter((j) => j.owner_sub === params[0]);
        return { rows, rowCount: rows.length };
      }
      throw new Error(`unexpected SQL: ${s}`);
    },
  };
}

function mountExportHandlers(pool) {
  const handlers = new Map();
  const fakeRouter = {
    get(route, handler) { handlers.set(`GET ${route}`, handler); return this; },
    head(route, handler) { handlers.set(`HEAD ${route}`, handler); return this; },
  };
  EXPORT_MOD.registerJobSummaryAndExport(fakeRouter, pool);
  return handlers;
}

async function invoke(handler, { sub = 'owner-a', method = 'GET', query = {} } = {}) {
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
  await handler({ method, scanSub: sub, query }, res);
  return res;
}

test('pure helpers neutralize spreadsheet formulas, enforce strict allowlists, and sort deterministically', () => {
  assert.equal(EXPORT_MOD.textCsvCell('=1+1'), "'=1+1");
  assert.equal(EXPORT_MOD.textCsvCell(' +CMD'), "' +CMD");
  assert.equal(EXPORT_MOD.textCsvCell('-10'), "'-10");
  assert.equal(EXPORT_MOD.textCsvCell('@risk'), "'@risk");
  assert.equal(EXPORT_MOD.textCsvCell('a, "b"'), '"a, ""b"""');
  assert.deepEqual(EXPORT_MOD.parseJobListFilters({ state: 'reconstructed', sourceKind: 'photos', sort: 'triangles_desc', printableOnly: 'true' }), {
    ok: true,
    filters: { state: 'reconstructed', sourceKind: 'photos', q: '', sort: 'triangles_desc', printableOnly: true },
  });
  assert.equal(EXPORT_MOD.parseJobListFilters({ state: 'bogus' }).ok, false);
  assert.equal(EXPORT_MOD.parseJobListFilters({ sourceKind: 'laser' }).ok, false);
  assert.equal(EXPORT_MOD.parseJobListFilters({ sort: 'random' }).ok, false);
  assert.equal(EXPORT_MOD.parseJobListFilters({ printableOnly: 'maybe' }).ok, false);
  assert.equal(EXPORT_MOD.parseJobListFilters({ owner_sub: 'owner-b' }).ok, false);
  assert.equal(EXPORT_MOD.parseJobListFilters({ state: ['failed', 'capturing'] }).ok, false);

  const aJobs = makeJobs().filter((j) => j.owner_sub === 'owner-a');
  assert.deepEqual(EXPORT_MOD.sortScanJobs(aJobs, 'updated_desc').map((j) => j.job_id), [aJobs[1].job_id, aJobs[0].job_id]);
  assert.deepEqual(EXPORT_MOD.sortScanJobs(aJobs, 'updated_asc').map((j) => j.job_id), [aJobs[0].job_id, aJobs[1].job_id]);
  assert.deepEqual(EXPORT_MOD.sortScanJobs(aJobs, 'triangles_desc').map((j) => j.job_id), [aJobs[0].job_id, aJobs[1].job_id]);
});

test('GET and HEAD /summary fail closed 401/400, isolate by owner, filter printableOnly, and set private no-store headers', async () => {
  const handlers = mountExportHandlers(makePool());
  const summary = handlers.get('GET /summary');
  const headSummary = handlers.get('HEAD /summary');
  assert.ok(summary && headSummary, 'GET and HEAD /summary mounted');

  assert.equal((await invoke(summary, { sub: '' })).statusCode, 401);
  assert.equal((await invoke(headSummary, { sub: '', method: 'HEAD' })).statusCode, 401);
  assert.equal((await invoke(summary, { query: { state: 'invalid' } })).statusCode, 400);
  assert.equal((await invoke(summary, { query: { sourceKind: 'invalid' } })).statusCode, 400);
  assert.equal((await invoke(summary, { query: { owner_sub: 'owner-b' } })).statusCode, 400);

  const ok = await invoke(summary, { sub: 'owner-a' });
  assert.equal(ok.statusCode, 200);
  assert.equal(ok.headers['cache-control'], 'private, no-store');
  assert.equal(ok.headers['x-content-type-options'], 'nosniff');
  assert.equal(ok.body.totalJobs, 2);
  assert.equal(ok.body.countsByState.reconstructed, 1);
  assert.equal(ok.body.countsByState.failed, 1);
  assert.equal(ok.body.printableCount, 1);
  assert.equal(ok.body.reviewRequiredCount, 1);
  assert.equal(ok.body.totalTriangles, 1240);

  const printableOnly = await invoke(summary, { sub: 'owner-a', query: { printableOnly: 'true' } });
  assert.equal(printableOnly.statusCode, 200);
  assert.equal(printableOnly.body.totalJobs, 1);
  assert.equal(printableOnly.body.printableCount, 1);

  const headOk = await invoke(headSummary, { sub: 'owner-a', method: 'HEAD', query: { printableOnly: 'true' } });
  assert.equal(headOk.statusCode, 200);
  assert.equal(headOk.ended, true);
  assert.equal(headOk.body, undefined);
  assert.equal(headOk.headers['cache-control'], 'private, no-store');
  assert.equal(headOk.headers['x-content-type-options'], 'nosniff');
  assert.ok(Number(headOk.headers['content-length']) > 10);

  const other = await invoke(summary, { sub: 'owner-b' });
  assert.equal(other.statusCode, 200);
  assert.equal(other.body.totalJobs, 1);
  assert.equal(other.body.totalTriangles, 500);
});

test('GET and HEAD /exports/jobs fail closed 401/400 and return sorted formula-safe CSV and credential-free JSON attachments', async () => {
  const handlers = mountExportHandlers(makePool());
  const getExp = handlers.get('GET /exports/jobs');
  const headExp = handlers.get('HEAD /exports/jobs');
  assert.ok(getExp && headExp, 'GET and HEAD /exports/jobs mounted');

  assert.equal((await invoke(getExp, { sub: '' })).statusCode, 401);
  assert.equal((await invoke(headExp, { sub: '', method: 'HEAD' })).statusCode, 401);
  assert.equal((await invoke(getExp, { query: { format: 'xml' } })).statusCode, 400);
  assert.equal((await invoke(getExp, { query: { state: 'nope' } })).statusCode, 400);
  assert.equal((await invoke(getExp, { query: { owner_sub: 'owner-b' } })).statusCode, 400);
  assert.equal((await invoke(getExp, { query: { format: ['csv', 'json'] } })).statusCode, 400);

  const csvRes = await invoke(getExp, { sub: 'owner-a', query: { format: 'csv', sort: 'triangles_desc' } });
  assert.equal(csvRes.statusCode, 200);
  assert.equal(csvRes.headers['cache-control'], 'private, no-store');
  assert.equal(csvRes.headers['x-content-type-options'], 'nosniff');
  assert.equal(csvRes.headers['content-disposition'], 'attachment; filename="scan-to-print-jobs.csv"');
  const csv = String(csvRes.body);
  const csvLines = csv.trim().split('\r\n');
  assert.ok(csvLines[0].startsWith('job_id,title,state,source_kind,'));
  assert.ok(csvLines[1].includes("'=SUM(A1:A2) Bracket Housing"), 'triangles_desc puts 1240-triangle bracket first & neutralizes formula');
  assert.ok(csv.includes("'@silhouette empty"), 'formula failure reason neutralized');
  assert.ok(!csv.includes('Owner B Secret Part'), 'other owner never leaked');
  assert.ok(!csv.includes('owner-a'), 'owner_sub omitted from CSV');

  const headRes = await invoke(headExp, { sub: 'owner-a', method: 'HEAD', query: { format: 'csv', sort: 'triangles_desc' } });
  assert.equal(headRes.statusCode, 200);
  assert.equal(headRes.ended, true);
  assert.equal(headRes.body, undefined);
  assert.equal(Number(headRes.headers['content-length']), Buffer.byteLength(csv, 'utf8'));

  const jsonRes = await invoke(getExp, { sub: 'owner-a', query: { format: 'json', state: 'reconstructed', printableOnly: 'true' } });
  assert.equal(jsonRes.statusCode, 200);
  assert.equal(jsonRes.headers['content-disposition'], 'attachment; filename="scan-to-print-jobs.json"');
  const parsed = JSON.parse(String(jsonRes.body));
  assert.equal(parsed.exported, 1);
  assert.equal(parsed.filters.printableOnly, true);
  assert.equal(parsed.jobs[0].jobId, '11111111-1111-4111-8111-111111111111');
  assert.equal('owner_sub' in parsed.jobs[0], false, 'owner_sub omitted from JSON');
});

test('Scan to Print surface and authorization.yaml expose filter/sort/skip-link controls and <= 256 bindings', () => {
  const html = fs.readFileSync(SURFACE, 'utf8');
  assert.ok(html.includes('id="open-catalog-export"'));
  assert.ok(html.includes('id="catalog-sheet"'));
  assert.ok(html.includes('id="catalog-chips"'));
  assert.ok(html.includes('id="job-filter-q"'));
  assert.ok(html.includes('id="job-filter-source"'));
  assert.ok(html.includes('id="job-filter-sort"'));
  assert.ok(html.includes('id="job-filter-printable"'));
  assert.ok(html.includes('class="stp-skip-link"'));
  assert.ok(html.includes('id="export-jobs-csv"'));
  assert.ok(html.includes('id="export-jobs-json"'));
  assert.ok(html.includes('/exports/jobs'));
  assert.doesNotMatch(html, /URL\.createObjectURL/);

  const authz = fs.readFileSync(path.join(PKG, 'authorization.yaml'), 'utf8');
  assert.match(authz, /id: jobs-summary-head,\s*method: HEAD,\s*path: \/summary,\s*allOf: \[scan\.read\]/);
  const httpCount = (authz.match(/path:\s*\//g) || []).length;
  assert.ok(httpCount <= 256, `authorization.yaml HTTP bindings ${httpCount} must remain <= 256`);
});
