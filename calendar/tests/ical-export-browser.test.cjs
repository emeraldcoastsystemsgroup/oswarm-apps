'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const test = require('node:test');

const PKG = path.resolve(__dirname, '..');
const TOOLCHAIN = process.env.STORE_CI_TOOLCHAIN || path.resolve(PKG, '../scripts/toolchain/node_modules');
const express = require(path.join(TOOLCHAIN, 'express'));
const { chromium } = require(path.join(TOOLCHAIN, 'playwright'));

function loadOwnEventsRoutes() {
  const orig = Module._load;
  Module._load = function patched(req, ...rest) {
    if (req === '@/shared/logger') return { createChildLogger: () => ({ info() {}, warn() {}, error() {}, debug() {} }) };
    if (req === 'express') return express;
    return orig.call(this, req, ...rest);
  };
  try {
    const modPath = path.join(PKG, 'routes/own-events.js');
    delete require.cache[require.resolve(modPath)];
    return require(modPath).createOwnEventsRoutes;
  } finally { Module._load = orig; }
}

test('desktop 1440x900 & phone 412x915: Calendar More -> Export .ics downloads RFC 5545 calendar and agenda flags scheduling conflicts', async (t) => {
  const now = new Date();
  const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const conflictDay = `${ym}-15`;
  const cleanDay = `${ym}-16`;
  const rows = [
    { id: '11111111-1111-4111-8111-111111111111', title: 'Sprint Planning', starts_at: `${conflictDay}T15:00:00Z`, ends_at: `${conflictDay}T16:00:00Z`, all_day: false, location: 'Boardroom', notes: 'Roadmap', time_zone: 'UTC', revision: 1 },
    { id: '22222222-2222-4222-8222-222222222222', title: 'Customer Demo', starts_at: `${conflictDay}T15:30:00Z`, ends_at: `${conflictDay}T16:30:00Z`, all_day: false, location: '', notes: '', time_zone: 'UTC', revision: 1 },
    { id: '33333333-3333-4333-8333-333333333333', title: 'Focus Block', starts_at: `${cleanDay}T14:00:00Z`, ends_at: `${cleanDay}T15:00:00Z`, all_day: false, location: '', notes: '', time_zone: 'UTC', revision: 1 },
  ];
  const pool = {
    async query(q) {
      const sql = typeof q === 'string' ? q : q.text;
      if (sql.includes('calendar_own_events')) return { rows };
      return { rows: [] };
    },
  };
  const app = express();
  app.use((req, _res, next) => { req.oidc = { isAuthenticated: () => true, user: { sub: 'cal-owner' } }; next(); });
  app.get('/api/calendar/review', (_q, r) => r.type('html').send(fs.readFileSync(path.join(PKG, 'tools/review.html'), 'utf8')));
  app.get('/api/calendar/review/:file', (q, r) => {
    const f = path.basename(String(q.params.file));
    const type = f.endsWith('.css') ? 'text/css' : 'application/javascript';
    r.type(type).send(fs.readFileSync(path.join(PKG, 'tools', f), 'utf8'));
  });
  app.use('/api/calendar/events', loadOwnEventsRoutes()({ pool }));
  app.get('/api/calendar/home-summary', (_q, r) => r.json({ metrics: [], items: [] }));
  app.get('/api/calendar/meeting-briefs', (_q, r) => r.json({ briefs: [] }));
  app.get('/shared/ui/css/:f', (_q, r) => r.type('text/css').send(''));
  app.get('/shared/ui/js/:f', (_q, r) => r.type('application/javascript').send(''));
  app.get('/cockpit/js/app-workflows.js', (_q, r) => r.type('application/javascript').send('export async function mountConnectedActions(){}'));
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  t.after(() => new Promise((r) => server.close(r)));
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());

  for (const [width, height, mobile] of [[1440, 900, false], [412, 915, true]]) {
    const ctx = await browser.newContext({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile, timezoneId: 'UTC' });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${base}/api/calendar/review`, { waitUntil: 'networkidle' });
    await page.locator('.calendar-workspace[data-state="ready"]').waitFor({ timeout: 10000 });

    await page.locator(`[data-day="${conflictDay}"]`).click();
    const banner = page.locator('.calendar-conflict-banner');
    await banner.waitFor({ state: 'visible', timeout: 5000 });
    const bannerText = await banner.textContent();
    assert.match(bannerText, /1 scheduling conflict/);
    assert.match(bannerText, /Sprint Planning overlaps Customer Demo \(30 min\)/);

    await page.locator(`[data-day="${cleanDay}"]`).click();
    assert.equal(await banner.count(), 0, 'clean day must show zero conflict banners');

    await page.getByRole('button', { name: 'More', exact: true }).click();
    const exportItem = page.locator('#calExportIcs');
    await exportItem.waitFor({ state: 'visible', timeout: 5000 });
    if (mobile) {
      const box = await exportItem.boundingBox();
      assert.ok(box && box.height >= 44, `phone #calExportIcs height >= 44px (${box && box.height})`);
    }
    const href = await exportItem.getAttribute('href');
    assert.ok(href && href.startsWith('/api/calendar/events/export.ics?'), `expected .ics href, got ${href}`);
    const icsRes = await fetch(`${base}${href}`);
    assert.equal(icsRes.status, 200);
    assert.match(icsRes.headers.get('content-type') || '', /^text\/calendar/i);
    const icsBody = await icsRes.text();
    assert.match(icsBody, /BEGIN:VCALENDAR/);
    assert.match(icsBody, /SUMMARY:Sprint Planning/);
    assert.match(icsBody, /SUMMARY:Customer Demo/);
    assert.match(icsBody, /SUMMARY:Focus Block/);

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow <= 1, `zero horizontal overflow at ${width}px (delta=${overflow})`);
    assert.deepEqual(errors, [], `zero pageerrors at ${width}px: ${errors.join('; ')}`);
    await ctx.close();
  }
});
