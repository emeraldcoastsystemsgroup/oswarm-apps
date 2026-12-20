'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const test = require('node:test');

const PKG = path.resolve(__dirname, '..');
const rawTc = process.env.STORE_CI_TOOLCHAIN || path.resolve(PKG, '../scripts/toolchain/node_modules');
const TOOLCHAIN = fs.existsSync(path.join(rawTc, 'node_modules', 'express')) ? path.join(rawTc, 'node_modules') : rawTc;
const express = require(path.join(TOOLCHAIN, 'express'));
const { chromium } = require(path.join(TOOLCHAIN, 'playwright'));

function loadCalendarModules() {
  const orig = Module._load;
  Module._load = function patched(req, ...rest) {
    if (req === '@/shared/logger') return { createChildLogger: () => ({ info() {}, warn() {}, error() {}, debug() {} }) };
    if (req === 'express') return express;
    return orig.call(this, req, ...rest);
  };
  try {
    const names = ['free-slots.js', 'event-time.js', 'own-events.js', 'review.js'];
    const loaded = {};
    for (const name of names) {
      const modPath = path.join(PKG, 'routes', name);
      delete require.cache[require.resolve(modPath)];
      loaded[name] = require(modPath);
    }
    return loaded;
  } finally { Module._load = orig; }
}

const mods = loadCalendarModules();
const { eventsToCsv, filterAgendaEvents, findFreeSlots, parseExportFilter, parseFreeSlotsQuery } = mods['free-slots.js'];
const { wallToInstant } = mods['event-time.js'];
const { createOwnEventsRoutes } = mods['own-events.js'];
const { createReviewRoutes } = mods['review.js'];

test('eventsToCsv neutralizes spreadsheet formulas, escapes RFC 4180 fields, and labels calendars honestly', () => {
  const csv = eventsToCsv([
    {
      id: '1', source: 'oshal', title: '=HYPERLINK("https://bad.test")',
      start: '2026-12-21T15:00:00.000Z', end: '2026-12-21T16:00:00.000Z',
      allDay: false, firstDay: '2026-12-21', lastDay: '2026-12-21',
      location: '+Room A, North', notes: 'Line 1\nLine 2',
    },
    {
      id: '2', source: 'google', calendar: 'Family', title: 'Holiday',
      start: '2026-12-22', end: '2026-12-23', allDay: true,
      firstDay: '2026-12-22', lastDay: '2026-12-22',
    },
  ]);
  assert.ok(csv.startsWith('Title,Start,End,All Day,Calendar,Location,Notes\r\n'));
  assert.match(csv, /"'=HYPERLINK\(""https:\/\/bad\.test""\)"/);
  assert.match(csv, /Open Swarm,"'\+Room A, North","Line 1\nLine 2"/);
  assert.match(csv, /Holiday,2026-12-22,2026-12-23,Yes,Google · Family,,/);
  const filtered = filterAgendaEvents([
    { id: '1', source: 'oshal', title: 'Sprint Review', start: '', end: null, allDay: false, firstDay: '', lastDay: '', location: 'Lab' },
    { id: '2', source: 'google', calendar: 'Family', title: 'Dentist', start: '', end: null, allDay: false, firstDay: '', lastDay: '' },
  ], { q: 'dentist', source: 'google' });
  assert.deepEqual(filtered.map((e) => e.id), ['2']);
});

test('findFreeSlots merges overlapping busy blocks, respects weekends, all-day toggle, and limit truncation', () => {
  const events = [
    { id: 'a', source: 'oshal', title: 'Standup', start: '2026-12-21T16:00:00.000Z', end: '2026-12-21T17:00:00.000Z', allDay: false, firstDay: '2026-12-21', lastDay: '2026-12-21' },
    { id: 'b', source: 'google', title: 'Overlap', start: '2026-12-21T16:30:00.000Z', end: '2026-12-21T18:00:00.000Z', allDay: false, firstDay: '2026-12-21', lastDay: '2026-12-21' },
    { id: 'c', source: 'oshal', title: 'PTO Day', start: '2026-12-22', end: '2026-12-23', allDay: true, firstDay: '2026-12-22', lastDay: '2026-12-22' },
  ];
  // 2026-12-21 is Monday; in America/Chicago (UTC-6): 09:00-17:00 CST = 15:00-23:00Z. Busy: 16:00-18:00Z (10:00-12:00 CST).
  const res = findFreeSlots(events, { from: '2026-12-21', to: '2026-12-22', tz: 'America/Chicago' }, {
    durationMin: 60, dayStart: '09:00', dayEnd: '17:00', includeWeekends: false, blockAllDay: false, limit: 10,
  }, wallToInstant);
  assert.equal(res.truncated, false);
  assert.equal(res.slots.length, 3);
  assert.equal(res.slots[0].startLocal, '2026-12-21T09:00');
  assert.equal(res.slots[0].endLocal, '2026-12-21T10:00');
  assert.equal(res.slots[0].durationMinutes, 60);
  assert.equal(res.slots[1].startLocal, '2026-12-21T12:00');
  assert.equal(res.slots[1].endLocal, '2026-12-21T17:00');
  assert.equal(res.slots[1].durationMinutes, 300);
  assert.deepEqual(res.slots[2].allDayEvents, ['PTO Day']);

  const blocked = findFreeSlots(events, { from: '2026-12-21', to: '2026-12-22', tz: 'America/Chicago' }, {
    durationMin: 60, dayStart: '09:00', dayEnd: '17:00', includeWeekends: false, blockAllDay: true, limit: 10,
  }, wallToInstant);
  assert.equal(blocked.slots.length, 2, 'blockAllDay excludes 2026-12-22');

  // Weekend skip check: 2026-12-19 is Saturday, 2026-12-20 is Sunday.
  const noWeekend = findFreeSlots([], { from: '2026-12-19', to: '2026-12-20', tz: 'UTC' }, {
    durationMin: 30, dayStart: '09:00', dayEnd: '17:00', includeWeekends: false, blockAllDay: false, limit: 10,
  }, wallToInstant);
  assert.equal(noWeekend.slots.length, 0);

  const capped = findFreeSlots(events, { from: '2026-12-21', to: '2026-12-22', tz: 'America/Chicago' }, {
    durationMin: 60, dayStart: '09:00', dayEnd: '17:00', includeWeekends: true, blockAllDay: false, limit: 1,
  }, wallToInstant);
  assert.equal(capped.slots.length, 1);
  assert.equal(capped.truncated, true);

  assert.throws(() => parseFreeSlotsQuery({ from: '2026-12-21', to: '2026-12-22', tz: 'UTC', dayStart: '17:00', dayEnd: '09:00' }));
  assert.throws(() => parseFreeSlotsQuery({ from: '2026-12-21', to: '2026-12-22', tz: 'UTC', durationMin: '10' }));
  assert.throws(() => parseFreeSlotsQuery({ from: '2026-12-21', to: '2026-12-22', tz: 'UTC', extra: '1' }));
  assert.throws(() => parseExportFilter({ from: '2026-12-21', to: '2026-12-22', tz: 'UTC', source: 'icloud' }));
});

test('desktop 1440x900 & phone 412x915: CSV export, filtered ICS/CSV, and Find open time -> Schedule here workflow', async (t) => {
  const now = new Date();
  const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const busyDay = `${ym}-15`;
  const allDayDate = `${ym}-16`;
  const rows = [
    { id: '11111111-1111-4111-8111-111111111111', title: 'Architecture Sync', starts_at: `${busyDay}T11:00:00Z`, ends_at: `${busyDay}T12:00:00Z`, all_day: false, location: 'Studio', notes: 'Notes', time_zone: 'UTC', revision: 1 },
    { id: '22222222-2222-4222-8222-222222222222', title: '=Formula Check', starts_at: `${allDayDate}T00:00:00Z`, ends_at: `${ym}-17T00:00:00Z`, all_day: true, location: '', notes: '', time_zone: null, revision: 1 },
  ];
  const writes = [];
  const pool = {
    async query(q) {
      const sql = typeof q === 'string' ? q : q.text;
      if (!/^\s*SELECT\b/i.test(sql)) writes.push(sql);
      if (sql.includes('calendar_own_events')) return { rows };
      return { rows: [] };
    },
  };
  let authed = true;
  const app = express();
  app.use((req, _res, next) => {
    req.oidc = authed ? { isAuthenticated: () => true, user: { sub: 'cal-owner' } } : { isAuthenticated: () => false };
    next();
  });
  app.use('/api/calendar/review', createReviewRoutes({ appPackageDir: PKG }));
  app.use('/api/calendar/events', createOwnEventsRoutes({ pool }));
  app.get('/api/calendar/home-summary', (_q, r) => r.json({ metrics: [], items: [] }));
  app.get('/api/calendar/meeting-briefs', (_q, r) => r.json({ briefs: [] }));
  app.get('/shared/ui/css/:f', (_q, r) => r.type('text/css').send(''));
  app.get('/shared/ui/js/:f', (_q, r) => r.type('application/javascript').send(''));
  app.get('/cockpit/js/app-workflows.js', (_q, r) => r.type('application/javascript').send('export async function mountConnectedActions(){}'));
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  t.after(() => new Promise((r) => { server.closeAllConnections?.(); server.close(r); }));
  const base = 'http://127.0.0.1:' + server.address().port;

  // Auth + guard checks on new routes.
  authed = false;
  assert.equal((await fetch(`${base}/api/calendar/events/export.csv?from=${busyDay}&to=${allDayDate}&tz=UTC`)).status, 401);
  assert.equal((await fetch(`${base}/api/calendar/events/free-slots?from=${busyDay}&to=${allDayDate}&tz=UTC`)).status, 401);
  authed = true;
  assert.equal((await fetch(`${base}/api/calendar/events/export.csv?from=${busyDay}&to=${allDayDate}&tz=UTC`, { headers: { 'x-oshal-owner': 'other' } })).status, 400);
  assert.equal((await fetch(`${base}/api/calendar/events/free-slots?from=${busyDay}&to=${allDayDate}&tz=UTC&durationMin=5`)).status, 400);

  // Filtered CSV & ICS checks.
  const filteredCsv = await fetch(`${base}/api/calendar/events/export.csv?from=${busyDay}&to=${allDayDate}&tz=UTC&q=architecture&source=oshal`);
  assert.equal(filteredCsv.status, 200);
  assert.match(filteredCsv.headers.get('content-type') || '', /^text\/csv/i);
  assert.match(filteredCsv.headers.get('content-disposition') || '', /attachment; filename="calendar-/);
  assert.equal(filteredCsv.headers.get('x-content-type-options'), 'nosniff');
  const filteredCsvBody = await filteredCsv.text();
  assert.match(filteredCsvBody, /Architecture Sync/);
  assert.doesNotMatch(filteredCsvBody, /Formula Check/);

  const filteredIcs = await fetch(`${base}/api/calendar/events/export.ics?from=${busyDay}&to=${allDayDate}&tz=UTC&q=architecture`);
  assert.equal(filteredIcs.status, 200);
  const filteredIcsBody = await filteredIcs.text();
  assert.match(filteredIcsBody, /SUMMARY:Architecture Sync/);
  assert.doesNotMatch(filteredIcsBody, /Formula Check/);

  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());

  for (const [width, height, mobile] of [[1440, 900, false], [412, 915, true]]) {
    const ctx = await browser.newContext({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile, timezoneId: 'UTC' });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${base}/api/calendar/review`, { waitUntil: 'networkidle' });
    await page.locator('.calendar-workspace[data-state="ready"]').waitFor({ timeout: 10000 });

    // Select busyDay so Find open time starts from busyDay.
    await page.locator(`[data-day="${busyDay}"]`).click();

    // Open More -> verify CSV download link and touch target.
    await page.getByRole('button', { name: 'More', exact: true }).click();
    const csvLink = page.locator('#calExportCsv');
    await csvLink.waitFor({ state: 'visible', timeout: 5000 });
    const csvHref = await csvLink.getAttribute('href');
    assert.ok(csvHref && csvHref.startsWith('/api/calendar/events/export.csv?'), `expected CSV href, got ${csvHref}`);
    const csvRes = await fetch(`${base}${csvHref}`);
    assert.equal(csvRes.status, 200);
    const csvText = await csvRes.text();
    assert.match(csvText, /Architecture Sync/);
    assert.match(csvText, /'=Formula Check/);

    if (mobile) {
      const box = await csvLink.boundingBox();
      assert.ok(box && box.height >= 44, `phone #calExportCsv height >= 44px (${box && box.height})`);
    }

    // Click Find open time in More menu.
    const findBtn = page.locator('#calFindFreeSlots');
    await findBtn.click();
    const dialog = page.locator('dialog.calendar-free-dialog');
    await dialog.waitFor({ state: 'visible', timeout: 5000 });
    await page.locator('.calendar-free-slot').first().waitFor({ state: 'visible', timeout: 5000 });
    const firstSlotText = await page.locator('.calendar-free-slot').first().textContent();
    assert.match(firstSlotText, /120 min open/);

    // Verify zero overflow and >= 44px controls inside dialog.
    const metrics = await page.evaluate(() => {
      const dlg = document.querySelector('dialog.calendar-free-dialog');
      const small = [];
      for (const el of dlg.querySelectorAll('button, input:not([type=checkbox]), select')) {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0 && r.height < 44) small.push({ tag: el.tagName, text: el.textContent?.trim(), h: r.height });
      }
      return { overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth, small };
    });
    assert.ok(metrics.overflow <= 1, `zero horizontal overflow at ${width}px (delta=${metrics.overflow})`);
    assert.deepEqual(metrics.small, [], `all dialog controls >= 44px at ${width}px: ${JSON.stringify(metrics.small)}`);

    // Toggle blockAllDay -> re-run -> all-day event note disappears.
    await dialog.locator('input[name="blockAllDay"]').check();
    await dialog.getByRole('button', { name: 'Find open slots' }).click();
    await page.waitForFunction(() => !document.querySelector('dialog.calendar-free-dialog .calendar-free-results').textContent.includes('=Formula Check'));

    // Click Schedule here -> opens New event dialog pre-filled with busyDay 09:00 -> 10:00.
    await dialog.locator('.calendar-free-pick').first().click();
    const addSheet = page.locator('dialog.calendar-sheet:not(.calendar-free-dialog)');
    await addSheet.waitFor({ state: 'visible', timeout: 5000 });
    assert.equal(await addSheet.locator('input[name="start"]').inputValue(), `${busyDay}T09:00`);
    assert.equal(await addSheet.locator('input[name="end"]').inputValue(), `${busyDay}T10:00`);

    assert.deepEqual(errors, [], `zero pageerrors at ${width}px: ${errors.join('; ')}`);
    await ctx.close();
  }
  assert.deepEqual(writes, [], 'read-only CSV export and free-slots queries must never write to SQL');
});
