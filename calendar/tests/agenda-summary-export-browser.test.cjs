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
const { chromium } = require(path.join(TOOLCHAIN, 'playwright'));

function loadCalendarRoutes() {
  const orig = Module._load;
  Module._load = function patched(req, ...rest) {
    if (req === '@/shared/logger') return { createChildLogger: () => ({ info() {}, warn() {}, error() {}, debug() {} }) };
    if (req === 'express') return express;
    return orig.call(this, req, ...rest);
  };
  try {
    const out = {};
    for (const name of ['own-events.js', 'review.js']) {
      const p = path.join(PKG, 'routes', name);
      delete require.cache[require.resolve(p)];
      out[name] = require(p);
    }
    return out;
  } finally { Module._load = orig; }
}

const { createOwnEventsRoutes } = loadCalendarRoutes()['own-events.js'];
const { createReviewRoutes } = loadCalendarRoutes()['review.js'];

function startAppServer() {
  const now = new Date();
  const ym = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
  const day10 = `${ym}-10`;
  const day18 = `${ym}-18`;
  const ownRows = [
    {
      id: '11111111-1111-4111-8111-111111111111', title: 'Architecture Review',
      starts_at: `${day10}T15:00:00.000Z`, ends_at: `${day10}T16:30:00.000Z`,
      all_day: false, time_zone: 'UTC', location: 'Lab A', notes: 'Spec signoff',
      created_at: `${ym}-01T00:00:00.000Z`, revision: 'r1',
    },
    {
      id: '22222222-2222-4222-8222-222222222222', title: 'Overlap Standup',
      starts_at: `${day10}T16:00:00.000Z`, ends_at: `${day10}T17:00:00.000Z`,
      all_day: false, time_zone: 'UTC', location: 'Room B', notes: '',
      created_at: `${ym}-01T00:00:00.000Z`, revision: 'r2',
    },
    {
      id: '33333333-3333-4333-8333-333333333333', title: 'Release Freeze',
      starts_at: day18, ends_at: `${ym}-19`,
      all_day: true, time_zone: null, location: '', notes: '',
      created_at: `${ym}-01T00:00:00.000Z`, revision: 'r3',
    },
  ];
  const ctx = {
    appPackageDir: PKG,
    pool: {
      async query(q) {
        const sql = typeof q === 'string' ? q : q.text;
        if (/FROM calendar_own_events/.test(sql)) return { rows: ownRows };
        return { rows: [] };
      },
    },
  };
  const app = express();
  app.use((req, _res, next) => { req.oidc = { isAuthenticated: () => true, user: { sub: 'alice' } }; next(); });
  app.get('/shared/ui/css/:f', (_req, res) => res.type('text/css').send(''));
  app.get('/shared/ui/js/:f', (_req, res) => res.type('application/javascript').send(''));
  app.get('/cockpit/js/app-handoff.js', (_req, res) => res.type('application/javascript').send('export function receiveHandoff(){}'));
  app.get('/cockpit/js/app-workflows.js', (_req, res) => res.type('application/javascript').send('export async function mountConnectedActions(){}'));
  app.get('/api/calendar/home-summary', (_req, res) => res.json({ metrics: [], items: [], google: { state: 'not-connected' } }));
  app.get('/api/calendar/meeting-briefs', (_req, res) => res.json({ briefs: [] }));
  app.use('/api/calendar/events', createOwnEventsRoutes(ctx, { liveBudgetMs: 50 }));
  app.use('/api/calendar/review', createReviewRoutes(ctx));
  return { server: http.createServer(app), day10, day18 };
}

async function exerciseFilteredDownloads(page, dialog, day18, label) {
  await dialog.locator('#calSummarySearch').fill('Release');
  await dialog.getByRole('button', { name: 'Apply filter' }).click();
  await page.waitForFunction(() => (document.querySelector('dialog.calendar-summary-dialog .calendar-status')?.textContent || '').includes('1 matching event'));

  const [jsonDl] = await Promise.all([page.waitForEvent('download'), dialog.locator('[data-cal-export="json"]').click()]);
  assert.match(jsonDl.suggestedFilename(), /\.json$/);
  const jsonDoc = JSON.parse(fs.readFileSync(await jsonDl.path(), 'utf8'));
  assert.equal(jsonDoc.summary.totalEvents, 1);
  assert.equal(jsonDoc.events[0].title, 'Release Freeze');

  const [mdDl] = await Promise.all([page.waitForEvent('download'), dialog.locator('[data-cal-export="md"]').click()]);
  assert.match(mdDl.suggestedFilename(), /\.md$/);
  assert.match(fs.readFileSync(await mdDl.path(), 'utf8'), /Release Freeze/);

  const jumpBtn = dialog.locator(`[data-jump-day="${day18}"]`);
  const jumpBox = await jumpBtn.boundingBox();
  assert.ok(jumpBox && jumpBox.height >= 44, `${label}: View day button >= 44px`);
  await jumpBtn.click();
  await dialog.waitFor({ state: 'detached' });
  assert.equal(await page.locator(`.calendar-day[data-day="${day18}"]`).getAttribute('aria-pressed'), 'true');
  assert.match(await page.locator('.calendar-agenda').innerText(), /Release Freeze/);
}

async function verifyViewport(browser, origin, _day10, day18, viewport, label) {
  const context = await browser.newContext({ viewport, timezoneId: 'UTC', acceptDownloads: true });
  const page = await context.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));

  await page.goto(`${origin}/api/calendar/review`, { waitUntil: 'load' });
  await page.locator('.calendar-workspace[data-state="ready"]').waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true, `${label}: zero overflow before dialog`);

  await page.getByRole('button', { name: 'More' }).click();
  await page.locator('#calMonthSummary').waitFor({ state: 'visible' });
  await page.locator('#calMonthSummary').click();

  const dialog = page.locator('dialog.calendar-summary-dialog');
  await dialog.waitFor({ state: 'visible' });
  await dialog.locator('.calendar-summary-kpi').first().waitFor();
  assert.match(await dialog.innerText(), /3 matching events across 2 days/);
  for (const sel of ['[data-cal-export="json"]', '[data-cal-export="md"]', '#calSummarySearch', '#calSummarySource']) {
    const box = await dialog.locator(sel).boundingBox();
    assert.ok(box && box.height >= 44, `${label}: ${sel} height ${box?.height} must be >= 44px`);
  }

  await exerciseFilteredDownloads(page, dialog, day18, label);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true, `${label}: zero overflow after dialog`);
  assert.deepEqual(errors, [], `${label}: expected zero console/page errors`);
  await context.close();
}

test('Calendar 1.7.1 Month summary & export dialog + filtered JSON/MD downloads pass Chromium E2E at 1440x900 and 412x915', async () => {
  const { server, day10, day18 } = startAppServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ headless: true });
  try {
    await verifyViewport(browser, origin, day10, day18, { width: 1440, height: 900 }, 'desktop 1440x900');
    await verifyViewport(browser, origin, day10, day18, { width: 412, height: 915 }, 'phone 412x915');
  } finally {
    await browser.close();
    server.closeAllConnections();
    server.close();
  }
});
