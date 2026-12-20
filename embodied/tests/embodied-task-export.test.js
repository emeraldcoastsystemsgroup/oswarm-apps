'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const ROUTES = path.join(ROOT, 'routes');
const taskExport = require(path.join(ROUTES, 'embodied-task-export.js'));

const SAMPLE_ROWS = [
  {
    task_id: 't-done-1',
    owner_sub: 'owner-alpha-secret-sub',
    task: 'explore',
    title: '=CMD("calc") Explore kitchen, "north"',
    plan: {
      task: 'explore',
      title: '=CMD("calc") Explore kitchen, "north"',
      steps: [{ kind: 'scan' }, { kind: 'scan' }, { kind: 'scan' }],
      proposal: { proposedBy: 'embodied-operator', rationale: 'map room', proposedAt: '2026-12-19T10:00:00.000Z' },
    },
    rehearsal: { ok: true, durationS: 42, stepsCompleted: 3, stepsTotal: 3, issues: [] },
    status: 'done',
    current_step: 3,
    failure: null,
    created_at: new Date('2026-12-19T10:00:00.000Z'),
    updated_at: new Date('2026-12-19T10:05:00.000Z'),
  },
  {
    task_id: 't-fail-2',
    owner_sub: 'owner-alpha-secret-sub',
    task: 'clear-surface',
    title: 'Clear counter onto rack',
    plan: { task: 'clear-surface', title: 'Clear counter onto rack', steps: [{ kind: 'drive' }, { kind: 'grasp' }] },
    rehearsal: { ok: false, durationS: 15, stepsCompleted: 0, stepsTotal: 2, issues: ['unknown space ahead'] },
    status: 'failed',
    current_step: 1,
    failure: '+SUM(1,2) tip budget exceeded',
    created_at: new Date('2026-12-19T11:00:00.000Z'),
    updated_at: new Date('2026-12-19T11:02:00.000Z'),
  },
  {
    task_id: 't-draft-3',
    owner_sub: 'owner-alpha-secret-sub',
    task: 'tidy-floor',
    title: 'Tidy floor onto island',
    plan: { task: 'tidy-floor', title: 'Tidy floor onto island', steps: [{ kind: 'drive' }] },
    rehearsal: { ok: true, durationS: 10, stepsCompleted: 1, stepsTotal: 1, issues: [] },
    status: 'draft',
    current_step: 0,
    failure: null,
    created_at: new Date('2026-12-19T11:30:00.000Z'),
    updated_at: new Date('2026-12-19T11:30:00.000Z'),
  },
];

const EMBODIED_STUBS = {
  '@/shared/logger': { createChildLogger: () => ({ info() {}, warn() {}, error() {}, debug() {} }) },
  '@/shared/security/explicit-write-confirmation': {
    hasExplicitWriteConfirmation: () => false,
    confirmationRequiredPayload: () => ({ error: 'confirmation_required' }),
  },
  '@/shared/artifact-exchange': {
    redeemArtifactViaRelay: () => Promise.resolve({ ok: false, status: 503, error: 'synthetic relay' }),
  },
};
const SIBLINGS = [
  './embodied-arm-routes',
  './embodied-hexapod-routes',
  './embodied-hexapod-physics-routes',
  './embodied-plant-routes',
  './embodied-task-export',
  './surface-files',
  './task-store',
];

function loadCompiledEmbodiedRoutes(file = 'embodied-routes.js', routes = []) {
  const router = {};
  ['get', 'head', 'post', 'put', 'patch', 'delete', 'use'].forEach((method) => {
    router[method] = (p, ...fns) => { routes.push({ method, path: p, handler: fns[fns.length - 1] }); };
  });
  const load = (name) => {
    if (name === 'express') return { Router: () => router };
    if (name.startsWith('node:')) return require(name);
    if (Object.prototype.hasOwnProperty.call(EMBODIED_STUBS, name)) return EMBODIED_STUBS[name];
    if (name === './engine' || name.startsWith('./engine/')) return require(path.join(ROUTES, name));
    if (SIBLINGS.includes(name)) return loadCompiledEmbodiedRoutes(name.slice(2) + '.js', routes).exports;
    throw new assert.AssertionError({ message: `unexpected import in ${file}: ${name}` });
  };
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', '__dirname', fs.readFileSync(path.join(ROUTES, file), 'utf8'))(load, mod, mod.exports, ROUTES);
  return { exports: mod.exports, routes };
}

function makeRes() {
  const headers = {};
  return {
    statusCode: 200,
    headers,
    contentType: null,
    body: undefined,
    ended: false,
    setHeader(k, v) { headers[k.toLowerCase()] = v; },
    type(t) { this.contentType = t; return this; },
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
    send(b) { this.body = b; return this; },
    end() { this.ended = true; return this; },
  };
}

test('csvCell neutralizes formula leads (including leading spaces/tabs) and escapes RFC 4180 delimiters', () => {
  assert.equal(taskExport.csvCell('=1+1'), "'=1+1");
  assert.equal(taskExport.csvCell('+cmd'), "'+cmd");
  assert.equal(taskExport.csvCell('-2+3'), "'-2+3");
  assert.equal(taskExport.csvCell('@SUM(A1:A2)'), "'@SUM(A1:A2)");
  assert.equal(taskExport.csvCell('  =HYPERLINK("x")'), `"'  =HYPERLINK(""x"")"`);
  assert.equal(taskExport.csvCell('\t123'), "'\t123");
  assert.equal(taskExport.csvCell('plain, "quoted"\nline'), '"plain, ""quoted""\nline"');
  assert.equal(taskExport.csvCell(null), '');
});

test('parseTaskExportQuery enforces strict key allowlist, statuses, sort, and max search length fail-closed', () => {
  assert.deepEqual(taskExport.parseTaskExportQuery({}), { status: 'all', q: '', sort: 'updated_desc' });
  assert.deepEqual(taskExport.parseTaskExportQuery({ status: ' DONE ', q: '  kitchen ', sort: 'STEPS_DESC' }), {
    status: 'done', q: 'kitchen', sort: 'steps_desc',
  });
  assert.equal(taskExport.parseTaskExportQuery({ status: 'archived' }).error, 'invalid_status');
  assert.equal(taskExport.parseTaskExportQuery({ status: ['done', 'failed'] }).error, 'invalid_status');
  assert.equal(taskExport.parseTaskExportQuery({ q: 'a'.repeat(101) }).error, 'invalid_query');
  assert.equal(taskExport.parseTaskExportQuery({ q: ['a', 'b'] }).error, 'invalid_query');
  assert.equal(taskExport.parseTaskExportQuery({ sort: 'random' }).error, 'invalid_sort');
  assert.equal(taskExport.parseTaskExportQuery({ sort: ['title_asc'] }).error, 'invalid_sort');
  assert.equal(taskExport.parseTaskExportQuery({ owner_sub: 'other' }).error, 'invalid_query');
});

test('sortTaskRows sorts owner tasks deterministically across all allowlisted sort keys', () => {
  assert.deepEqual(taskExport.sortTaskRows(SAMPLE_ROWS, 'updated_desc').map((r) => r.task_id), ['t-draft-3', 't-fail-2', 't-done-1']);
  assert.deepEqual(taskExport.sortTaskRows(SAMPLE_ROWS, 'updated_asc').map((r) => r.task_id), ['t-done-1', 't-fail-2', 't-draft-3']);
  assert.deepEqual(taskExport.sortTaskRows(SAMPLE_ROWS, 'title_asc').map((r) => r.task_id), ['t-done-1', 't-fail-2', 't-draft-3']);
  assert.deepEqual(taskExport.sortTaskRows(SAMPLE_ROWS, 'steps_desc').map((r) => r.task_id), ['t-done-1', 't-fail-2', 't-draft-3']);
});

test('projectTaskRecord omits owner_sub and tasksToCsv/buildTasksJsonExport never leak owner_sub', () => {
  const projected = taskExport.projectTaskRecord(SAMPLE_ROWS[0]);
  assert.equal('owner_sub' in projected, false);
  assert.equal(projected.taskId, 't-done-1');
  assert.equal(projected.proposedBy, 'embodied-operator');
  assert.equal(projected.stepsTotal, 3);
  const csv = taskExport.tasksToCsv(SAMPLE_ROWS.map(taskExport.projectTaskRecord));
  assert.ok(csv.includes('\r\n'));
  assert.ok(!csv.includes('owner-alpha-secret-sub'));
  assert.ok(csv.includes(`"'=CMD(""calc"") Explore kitchen, ""north"""`));
  assert.ok(csv.includes(`"'+SUM(1,2) tip budget exceeded"`));
  const jsonDoc = taskExport.buildTasksJsonExport(SAMPLE_ROWS, SAMPLE_ROWS.slice(0, 1), { status: 'done', q: '' });
  assert.equal(jsonDoc.simulated, true);
  assert.equal(jsonDoc.summary.total, 3);
  assert.equal(jsonDoc.summary.filtered, 1);
  assert.ok(!JSON.stringify(jsonDoc).includes('owner-alpha-secret-sub'));
});

test('compiled embodied-routes mounts export/summary before /tasks/:id and enforces 401/400/200 headers and owner scope', async () => {
  const { exports: mod, routes } = loadCompiledEmbodiedRoutes();
  const calls = [];
  const pool = {
    query(text, values) {
      calls.push({ text, values });
      return Promise.resolve({ rows: SAMPLE_ROWS });
    },
  };
  mod.createEmbodiedRoutes({ pool, appPackageDir: ROOT }, { noTimer: true });

  const idxSummary = routes.findIndex((r) => r.method === 'get' && r.path === '/tasks/summary');
  const idxHeadSummary = routes.findIndex((r) => r.method === 'head' && r.path === '/tasks/summary');
  const idxCsv = routes.findIndex((r) => r.method === 'get' && r.path === '/tasks/export.csv');
  const idxHeadCsv = routes.findIndex((r) => r.method === 'head' && r.path === '/tasks/export.csv');
  const idxJson = routes.findIndex((r) => r.method === 'get' && r.path === '/tasks/export.json');
  const idxHeadJson = routes.findIndex((r) => r.method === 'head' && r.path === '/tasks/export.json');
  const idxParam = routes.findIndex((r) => r.method === 'get' && r.path === '/tasks/:id');
  assert.ok([idxSummary, idxHeadSummary, idxCsv, idxHeadCsv, idxJson, idxHeadJson, idxParam].every((i) => i >= 0));
  assert.ok(Math.max(idxSummary, idxHeadSummary, idxCsv, idxHeadCsv, idxJson, idxHeadJson) < idxParam, 'static GET/HEAD export paths precede /tasks/:id');

  const unauthRes = makeRes();
  await routes[idxCsv].handler({ oidc: { isAuthenticated: () => false }, query: {}, params: {} }, unauthRes);
  assert.equal(unauthRes.statusCode, 401);
  assert.deepEqual(unauthRes.body, { error: 'not_authenticated' });
  assert.equal(calls.length, 0, 'unauthenticated request never queries SQL');

  const oidc = { isAuthenticated: () => true, user: { sub: 'owner-alpha-secret-sub' } };
  const badRes = makeRes();
  await routes[idxSummary].handler({ oidc, query: { status: 'bogus' }, params: {} }, badRes);
  assert.equal(badRes.statusCode, 400);
  assert.equal(badRes.body.error, 'invalid_status');
  const unknownRes = makeRes();
  await routes[idxSummary].handler({ oidc, query: { owner_sub: 'other' }, params: {} }, unknownRes);
  assert.equal(unknownRes.statusCode, 400);
  assert.equal(unknownRes.body.error, 'invalid_query');
  assert.equal(calls.length, 0, 'invalid query fails closed before SQL');

  const sumRes = makeRes();
  await routes[idxSummary].handler({ oidc, query: { status: 'failed', q: 'counter', sort: 'steps_desc' }, params: {} }, sumRes);
  assert.equal(sumRes.statusCode, 200);
  assert.equal(sumRes.headers['cache-control'], 'private, no-store');
  assert.equal(sumRes.headers['x-content-type-options'], 'nosniff');
  assert.equal(sumRes.body.summary.total, 3);
  assert.equal(sumRes.body.summary.filtered, 1);
  assert.equal(sumRes.body.filter.sort, 'steps_desc');
  assert.equal(sumRes.body.tasks[0].taskId, 't-fail-2');
  assert.equal(calls[0].values[0], 'owner-alpha-secret-sub');

  const headSumRes = makeRes();
  await routes[idxHeadSummary].handler({ method: 'HEAD', oidc, query: { sort: 'title_asc' }, params: {} }, headSumRes);
  assert.equal(headSumRes.statusCode, 200);
  assert.equal(headSumRes.ended, true);
  assert.equal(headSumRes.body, undefined);
  assert.ok(Number(headSumRes.headers['content-length']) > 20);

  const csvRes = makeRes();
  await routes[idxCsv].handler({ oidc, query: { status: 'all', sort: 'steps_desc' }, params: {} }, csvRes);
  assert.equal(csvRes.statusCode, 200);
  assert.equal(csvRes.headers['cache-control'], 'private, no-store');
  assert.equal(csvRes.headers['x-content-type-options'], 'nosniff');
  assert.equal(csvRes.headers['content-disposition'], 'attachment; filename="embodied-tasks.csv"');
  assert.match(csvRes.contentType, /^text\/csv/);
  assert.ok(!csvRes.body.includes('owner-alpha-secret-sub'));
  assert.ok(csvRes.body.indexOf('t-done-1') < csvRes.body.indexOf('t-draft-3'), 'steps_desc orders 3-step task ahead of 1-step task');

  const headCsvRes = makeRes();
  await routes[idxHeadCsv].handler({ method: 'HEAD', oidc, query: { status: 'all', sort: 'steps_desc' }, params: {} }, headCsvRes);
  assert.equal(headCsvRes.statusCode, 200);
  assert.equal(headCsvRes.ended, true);
  assert.equal(headCsvRes.body, undefined);
  assert.equal(Number(headCsvRes.headers['content-length']), Buffer.byteLength(csvRes.body, 'utf8'));

  const jsonRes = makeRes();
  await routes[idxJson].handler({ oidc, query: { status: 'done' }, params: {} }, jsonRes);
  assert.equal(jsonRes.statusCode, 200);
  assert.equal(jsonRes.headers['cache-control'], 'private, no-store');
  assert.equal(jsonRes.headers['x-content-type-options'], 'nosniff');
  assert.equal(jsonRes.headers['content-disposition'], 'attachment; filename="embodied-tasks.json"');
  assert.match(jsonRes.contentType, /^application\/json/);
  const parsedJson = JSON.parse(jsonRes.body);
  assert.equal(parsedJson.summary.filtered, 1);
  assert.equal(parsedJson.tasks[0].taskId, 't-done-1');
  assert.ok(!jsonRes.body.includes('owner-alpha-secret-sub'));

  const headJsonRes = makeRes();
  await routes[idxHeadJson].handler({ method: 'HEAD', oidc, query: { status: 'done' }, params: {} }, headJsonRes);
  assert.equal(headJsonRes.statusCode, 200);
  assert.equal(headJsonRes.ended, true);
  assert.equal(headJsonRes.body, undefined);
  assert.equal(headJsonRes.headers['content-disposition'], 'attachment; filename="embodied-tasks.json"');
});
