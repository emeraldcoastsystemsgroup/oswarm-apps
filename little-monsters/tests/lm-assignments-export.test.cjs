'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');

const ROOT = path.resolve(__dirname, '..', '..');
const PKG_DIR = path.resolve(__dirname, '..');
const {
  parseAssignmentExportFilters,
  filterEducationAssignments,
  summarizeEducationAssignments,
  csvCell,
  educationAssignmentsToCsv,
  handleAssignmentsExportView,
} = require('../routes/education-assignments-export.js');

function loadFromToolchain(pkg) {
  const dirs = [
    process.env.STORE_CI_TOOLCHAIN,
    path.join(ROOT, 'scripts', 'toolchain'),
    ROOT,
  ].filter(Boolean);
  for (const dir of dirs) {
    try { return createRequire(path.join(dir, 'package.json'))(pkg); } catch { /* next */ }
  }
  return require(pkg);
}

const express = loadFromToolchain('express');
const yaml = loadFromToolchain('js-yaml');

const NOW_MS = Date.parse('2026-12-19T12:00:00Z');
const SAMPLE_ROWS = [
  {
    assignment_id: 'a-1',
    class_id: 'c-bio',
    class_name: 'Biology',
    title: '=CMD|cell-lab',
    description: 'Microscope sketch',
    assignment_type: 'lab',
    due_date: '2026-12-18T12:00:00Z',
    source_lecture_date: '2026-12-16',
    status: 'active',
    created_at: '2026-12-16T09:00:00Z',
  },
  {
    assignment_id: 'a-2',
    class_id: 'c-eng',
    class_name: 'English, "Honors"',
    title: 'Chapter 4 Essay',
    description: 'Draft thesis',
    assignment_type: 'homework',
    due_date: '2026-12-22T12:00:00Z',
    source_lecture_date: null,
    status: 'active',
    created_at: '2026-12-17T09:00:00Z',
  },
  {
    assignment_id: 'a-3',
    class_id: 'c-bio',
    class_name: 'Biology',
    title: 'Unit 2 Quiz',
    description: 'Cells and mitosis',
    assignment_type: 'quiz',
    due_date: '2026-12-15T12:00:00Z',
    source_lecture_date: null,
    status: 'completed',
    created_at: '2026-12-12T09:00:00Z',
  },
];

class FakeAccessError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

function startAssignmentsExportApp(tenants) {
  const app = express();
  const router = express.Router();
  const listActorAssignments = async (req, classId) => {
    const sub = req.header('x-test-sub');
    if (!sub) throw new FakeAccessError('Authentication required', 401);
    const rows = tenants[sub] || [];
    if (classId && !rows.some((r) => r.class_id === classId)) {
      throw new FakeAccessError('Forbidden class access', 403);
    }
    return classId ? rows.filter((r) => r.class_id === classId) : rows;
  };
  const sendAccessError = (res, err) => {
    if (!(err instanceof FakeAccessError)) return false;
    res.status(err.status).json({ error: err.message });
    return true;
  };
  router.get('/assignments', async (req, res) => {
    const handled = await handleAssignmentsExportView(req, res, {
      listActorAssignments,
      sendAccessError,
      errorMessage: (err) => (err instanceof Error ? err.message : 'Unexpected'),
      logger: { error: () => {} },
    });
    if (handled) return;
    try {
      const classId = req.query.classId ? String(req.query.classId) : '';
      const assignments = await listActorAssignments(req, classId);
      res.json({ assignments });
    } catch (err) {
      if (sendAccessError(res, err)) return;
      res.status(500).json({ error: String(err) });
    }
  });
  app.use('/api/education', router);
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${port}` });
    });
  });
}

test('parseAssignmentExportFilters validates status, type, and search keyword', () => {
  assert.deepEqual(parseAssignmentExportFilters({}), {
    ok: true,
    filters: { classId: '', status: '', type: '', q: '' },
  });
  assert.deepEqual(parseAssignmentExportFilters({ classId: ' c-bio ', status: 'ACTIVE', type: 'LAB', q: ' cell ' }), {
    ok: true,
    filters: { classId: 'c-bio', status: 'active', type: 'lab', q: 'cell' },
  });
  assert.deepEqual(parseAssignmentExportFilters({ status: 'bogus' }), { ok: false, error: 'invalid_status' });
  assert.deepEqual(parseAssignmentExportFilters({ type: 'bogus' }), { ok: false, error: 'invalid_type' });
});

test('filterEducationAssignments and summarizeEducationAssignments compute accurate counts', () => {
  const bioActive = filterEducationAssignments(SAMPLE_ROWS, { classId: 'c-bio', status: 'active', type: '', q: '' });
  assert.deepEqual(bioActive.map((r) => r.assignment_id), ['a-1']);

  const summary = summarizeEducationAssignments(SAMPLE_ROWS, NOW_MS);
  assert.equal(summary.total, 3);
  assert.equal(summary.overdueCount, 1);
  assert.equal(summary.dueSoonCount, 1);
  assert.equal(summary.completedCount, 1);
  assert.equal(summary.classCount, 2);
  assert.equal(summary.byStatus.active, 2);
  assert.equal(summary.byType.lab, 1);
});

test('csvCell and educationAssignmentsToCsv neutralize formula prefixes and format RFC-4180 CSV', () => {
  assert.equal(csvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.equal(csvCell(' +cmd'), "' +cmd");
  assert.equal(csvCell('-run'), "'-run");
  assert.equal(csvCell('@host'), "'@host");

  const csv = educationAssignmentsToCsv(SAMPLE_ROWS);
  const lines = csv.trim().split('\r\n');
  assert.equal(lines.length, 4);
  assert.match(lines[0], /^assignment_id,class_name,title,assignment_type,status,due_date,/);
  assert.match(lines[1], /^a-1,Biology,'=CMD\|cell-lab,lab,active,2026-12-18T12:00:00Z,/);
  assert.match(lines[2], /^a-2,"English, ""Honors""",Chapter 4 Essay,homework,active,/);
});

test('compiled GET/HEAD /assignments route enforces auth, validation, summary, CSV headers, and default JSON list', async () => {
  const { server, baseUrl } = await startAssignmentsExportApp({
    'student-a': SAMPLE_ROWS,
    'student-b': [],
  });
  try {
    const anon = await fetch(`${baseUrl}/api/education/assignments?view=summary`);
    assert.equal(anon.status, 401);

    const badType = await fetch(`${baseUrl}/api/education/assignments?view=summary&type=nope`, { headers: { 'x-test-sub': 'student-a' } });
    assert.equal(badType.status, 400);

    const badFormat = await fetch(`${baseUrl}/api/education/assignments?format=xml`, { headers: { 'x-test-sub': 'student-a' } });
    assert.equal(badFormat.status, 400);
    assert.deepEqual(await badFormat.json(), { error: 'invalid_format' });

    const badView = await fetch(`${baseUrl}/api/education/assignments?view=bogus`, { headers: { 'x-test-sub': 'student-a' } });
    assert.equal(badView.status, 400);
    assert.deepEqual(await badView.json(), { error: 'invalid_view' });

    const forbidden = await fetch(`${baseUrl}/api/education/assignments?view=summary&classId=c-bio`, { headers: { 'x-test-sub': 'student-b' } });
    assert.equal(forbidden.status, 403);

    const sumRes = await fetch(`${baseUrl}/api/education/assignments?view=summary&status=active`, { headers: { 'x-test-sub': 'student-a' } });
    assert.equal(sumRes.status, 200);
    assert.equal(sumRes.headers.get('cache-control'), 'no-store');
    const sumBody = await sumRes.json();
    assert.equal(sumBody.summary.total, 2);
    assert.equal(sumBody.summary.classCount, 2);

    const headRes = await fetch(`${baseUrl}/api/education/assignments?format=csv&type=homework`, {
      method: 'HEAD',
      headers: { 'x-test-sub': 'student-a' },
    });
    assert.equal(headRes.status, 200);
    assert.equal(headRes.headers.get('content-disposition'), 'attachment; filename="little-monsters-assignments.csv"');
    assert.equal(headRes.headers.get('x-content-type-options'), 'nosniff');

    const csvRes = await fetch(`${baseUrl}/api/education/assignments?format=csv&type=homework`, { headers: { 'x-test-sub': 'student-a' } });
    assert.equal(csvRes.status, 200);
    const lines = (await csvRes.text()).trim().split('\r\n');
    assert.equal(lines.length, 2);
    assert.match(lines[1], /^a-2,"English, ""Honors""",Chapter 4 Essay,homework,active,/);

    const defaultRes = await fetch(`${baseUrl}/api/education/assignments`, { headers: { 'x-test-sub': 'student-a' } });
    assert.equal(defaultRes.status, 200);
    const defaultBody = await defaultRes.json();
    assert.equal(defaultBody.assignments.length, 3);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('little-monsters/authorization.yaml binds GET/HEAD /assignments cleanly within oshald 256-entry cap', () => {
  const catalog = yaml.load(fs.readFileSync(path.join(PKG_DIR, 'authorization.yaml'), 'utf8'));
  const http = catalog.bindings.http;
  assert.ok(http.length <= 256, `bindings.http has ${http.length} entries (exceeds oshald 256 cap)`);
  const find = (method, p) => http.find((b) => b.method === method && b.path === p);
  assert.deepEqual(find('GET', '/assignments')?.allOf, ['app.open', 'study.read']);
  assert.deepEqual(find('HEAD', '/assignments')?.allOf, ['app.open', 'study.read']);
  assert.equal(find('GET', '/assignments/summary'), undefined);
  assert.equal(find('GET', '/assignments/export.csv'), undefined);
  assert.equal(find('GET', '/assignments-export.js'), undefined);
});
