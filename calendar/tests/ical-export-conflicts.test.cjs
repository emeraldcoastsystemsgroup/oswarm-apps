'use strict';

const assert = require('node:assert/strict');
const Module = require('node:module');
const path = require('node:path');
const test = require('node:test');

const PKG = path.resolve(__dirname, '..');
const { escapeIcalText, foldIcalLine, eventsToIcs, findEventConflicts } = require(path.join(PKG, 'routes/ical-export.js'));

function loadOwnEventsRoutes() {
  const orig = Module._load;
  Module._load = function patched(req, ...rest) {
    if (req === '@/shared/logger') return { createChildLogger: () => ({ info() {}, warn() {}, error() {}, debug() {} }) };
    if (req === 'express') {
      return {
        Router() {
          const routes = new Map();
          const add = (m) => (p, h) => routes.set(`${m} ${p}`, h);
          return { routes, get: add('GET'), post: add('POST'), delete: add('DELETE') };
        },
      };
    }
    return orig.call(this, req, ...rest);
  };
  try {
    const modPath = path.join(PKG, 'routes/own-events.js');
    delete require.cache[require.resolve(modPath)];
    return require(modPath).createOwnEventsRoutes;
  } finally { Module._load = orig; }
}

async function invoke(router, key, { sub = 'alice', query = {}, headers = {} } = {}) {
  const handler = router.routes.get(key);
  assert.ok(handler, `missing route ${key}`);
  const outHeaders = {};
  return await new Promise((resolve) => {
    const res = {
      statusCode: 200,
      setHeader(k, v) { outHeaders[String(k).toLowerCase()] = v; return this; },
      status(c) { this.statusCode = c; return this; },
      json(body) { resolve({ status: this.statusCode, headers: outHeaders, body }); },
      send(body) { resolve({ status: this.statusCode, headers: outHeaders, body }); },
    };
    Promise.resolve(handler({ oidc: sub ? { isAuthenticated: () => true, user: { sub } } : undefined, query, headers, params: {}, body: {} }, res)).catch((err) => resolve({ status: 500, headers: outHeaders, err }));
  });
}

test('RFC 5545 escaping, UTF-8-safe 75-octet CRLF folding, and timed + all-day VEVENT serialization', () => {
  assert.equal(escapeIcalText('A\\B;C,D\nE'), 'A\\\\B\\;C\\,D\\nE');
  const folded = foldIcalLine('SUMMARY:' + '日本語テスト'.repeat(10));
  const segments = folded.split('\r\n');
  assert.ok(segments.length > 1, 'long multi-byte line must fold');
  for (const seg of segments) assert.ok(Buffer.byteLength(seg, 'utf8') <= 75, `folded line exceeds 75 octets: ${Buffer.byteLength(seg, 'utf8')}`);
  assert.equal(folded.replace(/\r\n /g, ''), 'SUMMARY:' + '日本語テスト'.repeat(10), 'unfolding restores exact UTF-8 text');

  const ics = eventsToIcs([
    { id: 'ev-1', title: 'Design, Review; Q4', start: '2026-12-19T14:00:00Z', end: '2026-12-19T15:00:00Z', allDay: false, location: 'Room A, Floor 2', notes: 'Line 1\nLine 2' },
    { id: 'ev-2', title: 'Company Holiday', start: '2026-12-25', end: '2026-12-26', allDay: true },
    { id: 'ev-bad', title: 'Corrupt', start: 'not-a-date', allDay: false },
  ], { calName: 'Open Swarm Calendar', nowIso: '2026-12-19T12:00:00Z' });
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n'));
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
  assert.match(ics, /DTSTART:20261219T140000Z\r\nDTEND:20261219T150000Z/);
  assert.match(ics, /SUMMARY:Design\\, Review\\; Q4/);
  assert.match(ics, /DESCRIPTION:Line 1\\nLine 2/);
  assert.match(ics, /DTSTART;VALUE=DATE:20261225\r\nDTEND;VALUE=DATE:20261226/);
  assert.doesNotMatch(ics, /Corrupt/);
});

test('findEventConflicts detects overlapping timed events and ignores back-to-back or all-day events', () => {
  const conflicts = findEventConflicts([
    { id: 'a', title: 'Standup', start: '2026-12-19T14:00:00Z', end: '2026-12-19T14:30:00Z', allDay: false },
    { id: 'b', title: 'Client Call', start: '2026-12-19T14:15:00Z', end: '2026-12-19T15:00:00Z', allDay: false },
    { id: 'c', title: 'Back-to-Back', start: '2026-12-19T15:00:00Z', end: '2026-12-19T15:30:00Z', allDay: false },
    { id: 'd', title: 'All Day Summit', start: '2026-12-19', end: '2026-12-20', allDay: true },
  ]);
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0].eventA.id, 'a');
  assert.equal(conflicts[0].eventB.id, 'b');
  assert.equal(conflicts[0].overlapMinutes, 15);
  assert.equal(conflicts[0].overlapStartUtc, '2026-12-19T14:15:00.000Z');
  assert.equal(conflicts[0].overlapEndUtc, '2026-12-19T14:30:00.000Z');
});

test('GET /export.ics and GET /conflicts enforce 401 auth, 400 override/window guards, and emit owner-scoped data', async () => {
  const createOwnEventsRoutes = loadOwnEventsRoutes();
  const rows = [
    { id: '11111111-1111-4111-8111-111111111111', title: 'Alpha Sync', starts_at: '2026-12-19T14:00:00Z', ends_at: '2026-12-19T15:00:00Z', all_day: false, location: 'HQ', notes: 'Deck', time_zone: 'UTC', revision: 1 },
    { id: '22222222-2222-4222-8222-222222222222', title: 'Beta Review', starts_at: '2026-12-19T14:30:00Z', ends_at: '2026-12-19T15:30:00Z', all_day: false, location: '', notes: '', time_zone: 'UTC', revision: 1 },
  ];
  const pool = {
    async query(q) {
      const sql = typeof q === 'string' ? q : q.text;
      if (sql.includes('calendar_own_events')) return { rows };
      return { rows: [] };
    },
  };
  const router = createOwnEventsRoutes({ pool });
  const q = { from: '2026-12-01', to: '2026-12-31', tz: 'UTC' };

  assert.equal((await invoke(router, 'GET /export.ics', { sub: null, query: q })).status, 401);
  assert.equal((await invoke(router, 'GET /export.ics', { query: q, headers: { 'x-oshal-owner': 'bob' } })).status, 400);
  assert.equal((await invoke(router, 'GET /export.ics', { query: { from: '2026-01-01', to: '2026-12-31', tz: 'UTC' } })).status, 400);

  const icsRes = await invoke(router, 'GET /export.ics', { query: q });
  assert.equal(icsRes.status, 200);
  assert.match(icsRes.headers['content-type'], /^text\/calendar/i);
  assert.match(icsRes.headers['content-disposition'], /calendar-2026-12-01-to-2026-12-31\.ics/);
  assert.match(icsRes.body, /SUMMARY:Alpha Sync/);
  assert.match(icsRes.body, /SUMMARY:Beta Review/);

  const confRes = await invoke(router, 'GET /conflicts', { query: q });
  assert.equal(confRes.status, 200);
  assert.equal(confRes.body.count, 1);
  assert.equal(confRes.body.conflicts[0].overlapMinutes, 30);
});
