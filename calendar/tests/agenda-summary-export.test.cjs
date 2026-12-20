'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const Module = require('node:module');
const path = require('node:path');
const test = require('node:test');

const PKG = path.resolve(__dirname, '..');
const rawTc = process.env.STORE_CI_TOOLCHAIN || path.resolve(PKG, '../scripts/toolchain/node_modules');
const TOOLCHAIN = fs.existsSync(path.join(rawTc, 'node_modules', 'express')) ? path.join(rawTc, 'node_modules') : rawTc;
const express = require(path.join(TOOLCHAIN, 'express'));

function loadMods() {
  const orig = Module._load;
  Module._load = function patched(req, ...rest) {
    if (req === '@/shared/logger') return { createChildLogger: () => ({ info() {}, warn() {}, error() {}, debug() {} }) };
    if (req === 'express') return express;
    return orig.call(this, req, ...rest);
  };
  try {
    const out = {};
    for (const name of ['agenda-summary.js', 'ical-export.js', 'own-events.js', 'review.js']) {
      const p = path.join(PKG, 'routes', name);
      delete require.cache[require.resolve(p)];
      out[name] = require(p);
    }
    return out;
  } finally { Module._load = orig; }
}

const mods = loadMods();
const { summarizeAgenda, agendaToJsonBundle, agendaToMarkdown } = mods['agenda-summary.js'];
const { findEventConflicts } = mods['ical-export.js'];
const { createOwnEventsRoutes } = mods['own-events.js'];
const { createReviewRoutes } = mods['review.js'];

function sampleEvents() {
  return [
    {
      id: 'ev-1', source: 'oshal', title: 'Architecture Review',
      start: '2026-12-21T15:00:00.000Z', end: '2026-12-21T16:30:00.000Z',
      allDay: false, firstDay: '2026-12-21', lastDay: '2026-12-21',
      location: 'Lab A', notes: 'Bring spec', user_sub: 'should-not-leak', token: 'replace-with-unused',
    },
    {
      id: 'ev-2', source: 'google', calendar: 'Team', title: 'Overlap Sync',
      start: '2026-12-21T16:00:00.000Z', end: '2026-12-21T17:00:00.000Z',
      allDay: false, firstDay: '2026-12-21', lastDay: '2026-12-21',
    },
    {
      id: 'ev-3', source: 'oshal', title: 'Winter Break',
      start: '2026-12-24', end: '2026-12-25',
      allDay: true, firstDay: '2026-12-24', lastDay: '2026-12-24',
    },
  ];
}

test('summarizeAgenda, agendaToJsonBundle, and agendaToMarkdown compute deterministic metrics and strip private fields', () => {
  const events = sampleEvents();
  const conflicts = findEventConflicts(events);
  const summary = summarizeAgenda(events, conflicts);
  assert.equal(summary.totalEvents, 3);
  assert.equal(summary.timedEvents, 2);
  assert.equal(summary.allDayEvents, 1);
  assert.deepEqual(summary.bySource, { local: 2, google: 1 });
  assert.equal(summary.totalScheduledMinutes, 150);
  assert.equal(summary.daysWithEvents, 2);
  assert.deepEqual(summary.busiestDay, { day: '2026-12-21', count: 2, scheduledMinutes: 150 });
  assert.equal(summary.conflictCount, 1);

  const jsonStr = agendaToJsonBundle(events, summary, { from: '2026-12-01', to: '2026-12-31', tz: 'UTC' }, { q: '', source: 'all' });
  const parsed = JSON.parse(jsonStr);
  assert.equal(parsed.product, 'Open Swarm Calendar');
  assert.equal(parsed.events.length, 3);
  assert.equal('user_sub' in parsed.events[0], false);
  assert.equal('token' in parsed.events[0], false);

  const md = agendaToMarkdown(events, summary, { from: '2026-12-01', to: '2026-12-31', tz: 'UTC' });
  assert.match(md, /# Open Swarm Calendar — 2026-12-01 to 2026-12-31/);
  assert.match(md, /## Scheduling Conflicts/);
  assert.match(md, /Architecture Review/);
  assert.match(md, /Winter Break/);
});

function buildServer() {
  const app = express();
  const ownRows = [
    {
      id: '11111111-1111-4111-8111-111111111111', title: 'Architecture Review',
      starts_at: '2026-12-21T15:00:00.000Z', ends_at: '2026-12-21T16:30:00.000Z',
      all_day: false, time_zone: 'UTC', location: 'Lab A', notes: 'Bring spec',
      created_at: '2026-12-01T00:00:00.000Z', revision: 'r1',
    },
    {
      id: '22222222-2222-4222-8222-222222222222', title: 'Overlap Sync',
      starts_at: '2026-12-21T16:00:00.000Z', ends_at: '2026-12-21T17:00:00.000Z',
      all_day: false, time_zone: 'UTC', location: 'Room B', notes: '',
      created_at: '2026-12-01T00:00:00.000Z', revision: 'r2',
    },
  ];
  const ctx = {
    appPackageDir: PKG,
    pool: {
      async query(q) {
        const sql = typeof q === 'string' ? q : q.text;
        const vals = typeof q === 'string' ? [] : q.values || [];
        if (/FROM calendar_own_events/.test(sql) && vals[0] === 'alice') return { rows: ownRows };
        return { rows: [] };
      },
    },
  };
  app.use((req, _res, next) => {
    const sub = req.headers['x-test-sub'];
    if (sub) req.oidc = { isAuthenticated: () => true, user: { sub: String(sub) } };
    next();
  });
  app.use('/api/calendar/events', createOwnEventsRoutes(ctx, { liveBudgetMs: 100 }));
  app.use('/api/calendar/review', createReviewRoutes(ctx));
  return http.createServer(app);
}

async function assertFourFormatExports(origin, qs) {
  for (const [ext, ct] of [
    ['ics', 'text/calendar; charset=utf-8'],
    ['csv', 'text/csv; charset=utf-8'],
    ['json', 'application/json; charset=utf-8'],
    ['md', 'text/markdown; charset=utf-8'],
  ]) {
    const getRes = await fetch(`${origin}/api/calendar/events/export.${ext}?${qs}`, { headers: { 'x-test-sub': 'alice' } });
    assert.equal(getRes.status, 200, `GET .${ext}`);
    assert.equal(getRes.headers.get('content-type'), ct);
    assert.equal(getRes.headers.get('cache-control'), 'private, no-store');
    assert.equal(getRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(getRes.headers.get('content-disposition'), `attachment; filename="calendar-2026-12-01-to-2026-12-31.${ext}"`);
    const text = await getRes.text();
    assert.equal(Number(getRes.headers.get('content-length')), Buffer.byteLength(text, 'utf8'));

    const headRes = await fetch(`${origin}/api/calendar/events/export.${ext}?${qs}`, { method: 'HEAD', headers: { 'x-test-sub': 'alice' } });
    assert.equal(headRes.status, 200, `HEAD .${ext}`);
    assert.equal(headRes.headers.get('content-length'), getRes.headers.get('content-length'));
    assert.equal(await headRes.text(), '');
  }
}

test('GET /summary and GET/HEAD /export.{ics,csv,json,md} enforce auth, caller-override refusal, filters, and exact attachment headers', async () => {
  const server = buildServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const qs = 'from=2026-12-01&to=2026-12-31&tz=UTC';
  try {
    assert.equal((await fetch(`${origin}/api/calendar/events/summary?${qs}`)).status, 401);
    assert.equal((await fetch(`${origin}/api/calendar/events/export.json?${qs}`)).status, 401);
    assert.equal((await fetch(`${origin}/api/calendar/events/summary?${qs}`, {
      headers: { 'x-test-sub': 'alice', 'x-oshal-owner': 'bob' },
    })).status, 400);

    const sumRes = await fetch(`${origin}/api/calendar/events/summary?${qs}`, { headers: { 'x-test-sub': 'alice' } });
    assert.equal(sumRes.status, 200);
    assert.equal(sumRes.headers.get('cache-control'), 'private, no-store');
    const sumBody = await sumRes.json();
    assert.equal(sumBody.summary.totalEvents, 2);
    assert.equal(sumBody.summary.conflictCount, 1);

    const bobSum = await fetch(`${origin}/api/calendar/events/summary?${qs}`, { headers: { 'x-test-sub': 'bob' } });
    assert.equal((await bobSum.json()).summary.totalEvents, 0, 'bob sees zero of alice events');

    const filtSum = await fetch(`${origin}/api/calendar/events/summary?${qs}&q=architecture&source=oshal`, { headers: { 'x-test-sub': 'alice' } });
    assert.equal((await filtSum.json()).summary.totalEvents, 1);

    await assertFourFormatExports(origin, qs);

    const assetRes = await fetch(`${origin}/api/calendar/review/calendar-summary-dialog.mjs`);
    assert.equal(assetRes.status, 200);
    assert.match(await assetRes.text(), /export function openSummaryDialog/);
  } finally {
    server.closeAllConnections();
    server.close();
  }
});
