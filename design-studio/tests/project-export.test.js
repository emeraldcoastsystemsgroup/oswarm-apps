'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  projectProgressState,
  parseProjectExportFilters,
  enrichProjectsWithProgress,
  filterProjectsForExport,
  summarizeProjects,
  csvCell,
  projectsToCsv,
  projectsToSafeJson,
  registerProjectExportRoutes,
} = require('../routes/project-export.js');

const SAMPLE_PROJECTS = [
  {
    id: '11111111-1111-4111-8111-111111111111',
    name: '=CMD|spider',
    brief: { what: 'Hexapod, "v2" walker', requirements: ['six legs'], targets: {} },
    phases: [
      { kind: 'brief', engine: 'reasoned' },
      { kind: 'design', engine: 'cad-studio' },
      { kind: 'build', engine: 'reasoned' },
    ],
    created_at: '2026-12-18T08:00:00Z',
    updated_at: '2026-12-19T10:00:00Z',
  },
  {
    id: '22222222-2222-4222-8222-222222222222',
    name: 'Desk Bracket',
    brief: { what: 'Simple clip', requirements: ['holds cable'], targets: {} },
    phases: [
      { kind: 'brief', engine: 'reasoned' },
      { kind: 'design', engine: 'cad-studio' },
    ],
    created_at: '2026-12-17T08:00:00Z',
    updated_at: '2026-12-19T09:00:00Z',
  },
];

const SAMPLE_CLOSURES = [
  { project_id: '11111111-1111-4111-8111-111111111111', phase: 'brief', step: null },
  { project_id: '22222222-2222-4222-8222-222222222222', phase: 'brief', step: null },
  { project_id: '22222222-2222-4222-8222-222222222222', phase: 'design', step: null },
];

function makeFakePool(byOwner) {
  return {
    async query(sql, params) {
      const sub = params[0];
      const bucket = byOwner[sub] || { projects: [], closures: [] };
      if (/FROM\s+design_project\b/i.test(sql)) return { rows: bucket.projects };
      if (/FROM\s+design_closure\b/i.test(sql)) return { rows: bucket.closures };
      throw new Error(`Unexpected SQL: ${sql}`);
    },
  };
}

function makeRecorder() {
  const res = {
    statusCode: 200,
    headers: {},
    body: null,
    status(code) { this.statusCode = code; return this; },
    setHeader(k, v) { this.headers[String(k).toLowerCase()] = String(v); },
    json(obj) { this.body = obj; return this; },
    send(val) { this.body = val; return this; },
  };
  return res;
}

test('projectProgressState and parseProjectExportFilters validate states, phases, and keywords', () => {
  assert.equal(projectProgressState(0, 3), 'open');
  assert.equal(projectProgressState(1, 3), 'in_progress');
  assert.equal(projectProgressState(3, 3), 'complete');

  assert.deepEqual(parseProjectExportFilters({}), { ok: true, filters: { state: '', phase: '', q: '' } });
  assert.deepEqual(parseProjectExportFilters({ state: 'IN_PROGRESS', phase: 'DESIGN', q: ' hex ' }), {
    ok: true,
    filters: { state: 'in_progress', phase: 'design', q: 'hex' },
  });
  assert.deepEqual(parseProjectExportFilters({ state: 'archived' }), { ok: false, error: 'invalid_state' });
  assert.deepEqual(parseProjectExportFilters({ phase: 'mystery' }), { ok: false, error: 'invalid_phase' });
});

test('enrichProjectsWithProgress, summarizeProjects, csvCell, and safe JSON neutralize formulas cleanly', () => {
  const enriched = enrichProjectsWithProgress(SAMPLE_PROJECTS, SAMPLE_CLOSURES);
  assert.equal(enriched[0].state, 'in_progress');
  assert.equal(enriched[0].closedPhases, 1);
  assert.equal(enriched[1].state, 'complete');
  assert.equal(enriched[1].closedPhases, 2);

  assert.equal(csvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.equal(csvCell(' +cmd'), "' +cmd");
  assert.equal(csvCell('-run'), "'-run");
  assert.equal(csvCell('@host'), "'@host");

  const filtered = filterProjectsForExport(enriched, { state: 'in_progress', phase: 'build', q: 'hexapod' });
  assert.equal(filtered.length, 1);

  const summary = summarizeProjects(enriched);
  assert.equal(summary.total, 2);
  assert.equal(summary.inProgressCount, 1);
  assert.equal(summary.completeCount, 1);
  assert.equal(summary.openCount, 0);
  assert.equal(summary.totalPhases, 5);
  assert.equal(summary.closedPhases, 3);
  assert.equal(summary.byPhase.design, 2);

  const csv = projectsToCsv(enriched);
  const lines = csv.trim().split('\r\n');
  assert.equal(lines.length, 3);
  assert.match(lines[1], /^11111111-1111-4111-8111-111111111111,'=CMD\|spider,"Hexapod, ""v2"" walker",in_progress,1,3,brief -> design -> build,/);

  const safeJson = projectsToSafeJson(enriched, { state: '', phase: '', q: '' }, summary, '2026-12-19T12:00:00Z');
  assert.equal(safeJson.schema, 'design-studio-projects-export/1');
  assert.equal(safeJson.projects.length, 2);
  assert.equal('owner_sub' in safeJson.projects[0], false);
});

test('registerProjectExportRoutes enforces auth, owner isolation, validation, and attachment headers', async () => {
  const routes = new Map();
  const fakeRouter = { get: (p, handler) => routes.set(p, handler) };
  const pool = makeFakePool({
    alice: { projects: SAMPLE_PROJECTS, closures: SAMPLE_CLOSURES },
    bob: { projects: [{ ...SAMPLE_PROJECTS[1], id: '33333333-3333-4333-8333-333333333333', name: 'Bob Private' }], closures: [] },
  });
  registerProjectExportRoutes(fakeRouter, {
    pool,
    callerSub: (req) => req.sub || null,
    onError: (res, err) => res.status(500).json({ error: String(err) }),
  });

  const summaryHandler = routes.get('/projects-summary');
  const exportHandler = routes.get('/projects-export');
  assert.ok(summaryHandler && exportHandler);

  const unauthRes = makeRecorder();
  await summaryHandler({ sub: null, query: {} }, unauthRes);
  assert.equal(unauthRes.statusCode, 401);

  const badFormatRes = makeRecorder();
  await exportHandler({ sub: 'alice', query: { format: 'xml' } }, badFormatRes);
  assert.equal(badFormatRes.statusCode, 400);
  assert.deepEqual(badFormatRes.body, { error: 'invalid_format' });

  const badStateRes = makeRecorder();
  await summaryHandler({ sub: 'alice', query: { state: 'invalid' } }, badStateRes);
  assert.equal(badStateRes.statusCode, 400);

  const sumRes = makeRecorder();
  await summaryHandler({ sub: 'alice', query: {} }, sumRes);
  assert.equal(sumRes.statusCode, 200);
  assert.equal(sumRes.headers['cache-control'], 'private, no-store');
  assert.equal(sumRes.headers['x-content-type-options'], 'nosniff');
  assert.equal(sumRes.body.summary.total, 2);
  assert.ok(sumRes.body.projects.every((p) => p.name !== 'Bob Private'));

  const csvRes = makeRecorder();
  await exportHandler({ sub: 'alice', query: { format: 'csv', state: 'in_progress' } }, csvRes);
  assert.equal(csvRes.statusCode, 200);
  assert.equal(csvRes.headers['content-disposition'], 'attachment; filename="design-studio-projects.csv"');
  assert.equal(csvRes.headers['cache-control'], 'private, no-store');
  assert.equal(csvRes.headers['x-content-type-options'], 'nosniff');
  assert.equal(csvRes.body.trim().split('\r\n').length, 2);
  assert.match(csvRes.body, /'=CMD\|spider/);

  const jsonRes = makeRecorder();
  await exportHandler({ sub: 'bob', query: { format: 'json' } }, jsonRes);
  assert.equal(jsonRes.statusCode, 200);
  assert.equal(jsonRes.headers['content-disposition'], 'attachment; filename="design-studio-projects.json"');
  const parsed = JSON.parse(jsonRes.body);
  assert.equal(parsed.projects.length, 1);
  assert.equal(parsed.projects[0].name, 'Bob Private');
});
