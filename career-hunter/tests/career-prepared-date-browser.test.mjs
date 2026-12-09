/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                  | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1   | maintainer@emeraldcoastsystemsgroup.com | Real Playwright browser proof at 1440x900 and 390x844 verifying the Prepared column/line (local timezone, "Not prepared", earlier-day "Older date — Generate again" marker), Prepared column sorting, "posted N days ago" display across views, zero horizontal overflow, and zero console/page errors.
 * 3   | maintainer@emeraldcoastsystemsgroup.com | 1.82.0: verify compact short dates (`Dec 4`, `Dec 3`, `—`) in Table cells with full `Résumé generated ... · Cover letter dated ...` tooltips and 3-icon `Status` column (`!` / `⚠` / `✓`).
 * 2   | maintainer@emeraldcoastsystemsgroup.com | 1.81.3: verify "Résumé generated <Mon D, YYYY>" and "Cover letter dated <Mon D, YYYY>" across My jobs List, Table, and phone cards with zero "Older date — Generate again" badge.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { playwright, tools, ORIGIN } from './helpers/ux-page.mjs';

const API = '/api/career-hunter';
const DESKTOP_1440 = { viewport: { width: 1440, height: 900 } };
const PHONE_390 = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };

let browser;
before(async () => { browser = await playwright().chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

// Fixed clock: 2026-12-04 18:00:00 America/Chicago (2026-12-05T00:00:00Z)
// In America/Chicago (UTC-6):
//  - 2026-12-04T21:20:00Z -> Dec 4, 3:20 PM (same local day -> NOT stale)
//  - 2026-12-03T19:15:00Z -> Dec 3, 1:15 PM (earlier local day -> STALE "Older date — Generate again")
//  - 2026-11-28T16:00:00Z -> Nov 28, 10:00 AM (applied -> NOT stale even though earlier day)
const FIXED_NOW_ISO = '2026-12-05T00:00:00Z';

function fixtureJobs() {
  return [
    {
      id: 1, company: 'Northwind Fabricators', title: 'Platform Architect', location: 'Austin, TX',
      workplaceType: 'onsite', distanceMiles: 9.5, ai_fit_score: 91, status: 'generated', favorite: true, active: 1,
      has_resume: 1, has_cover: 1, posted_date: '2026-11-23', posted_age_days: 12, posted_age_label: 'posted 12 days ago',
      prepared_at: '2026-12-04T21:20:00Z', cover_date: '2026-12-04', cover_stale_day: false,
      board: { favorite: true, savedAt: '2026-12-01T15:00:00Z', phase: 'ready', completedAt: '2026-12-04T21:20:00Z' },
    },
    {
      id: 2, company: 'Pinecrest Logistics', title: 'Systems Engineer', location: 'Remote (US)',
      workplaceType: 'remote', remote: 1, distanceMiles: null, ai_fit_score: 86, status: 'generated', favorite: true, active: 1,
      has_resume: 1, has_cover: 1, posted_date: '2026-12-04', posted_age_days: 1, posted_age_label: 'posted 1 day ago',
      prepared_at: '2026-12-03T19:15:00Z', cover_date: '2026-12-03', cover_stale_day: true,
      board: { favorite: true, savedAt: '2026-12-02T15:00:00Z', phase: 'ready', completedAt: '2026-12-03T19:15:00Z' },
    },
    {
      id: 3, company: 'Cedarline Systems', title: 'Operations Manager', location: 'Dallas, TX',
      workplaceType: 'onsite', distanceMiles: 18.0, ai_fit_score: 80, status: 'new', favorite: true, active: 1,
      has_resume: 0, has_cover: 0, posted_date: '2026-12-05', posted_age_days: 0, posted_age_label: 'posted today',
      prepared_at: null, cover_date: null, cover_stale_day: false,
      board: { favorite: true, savedAt: '2026-12-04T12:00:00Z' },
    },
    {
      id: 4, company: 'Harborview Robotics', title: 'Delivery Director', location: 'Tampa, FL',
      workplaceType: 'onsite', distanceMiles: 14.0, ai_fit_score: 88, status: 'applied', favorite: true, active: 1,
      has_resume: 1, has_cover: 1, posted_date: '2026-11-20', posted_age_days: 15, posted_age_label: 'posted 15 days ago',
      prepared_at: '2026-11-28T16:00:00Z', cover_date: '2026-11-28', cover_stale_day: false,
      applied_at: '2026-11-29T16:00:00Z', application_source: 'manual-mark',
      board: { favorite: true, savedAt: '2026-11-21T15:00:00Z', phase: 'ready', completedAt: '2026-11-28T16:00:00Z' },
    },
  ];
}

async function openBoard(size, query = '') {
  const jobs = fixtureJobs();
  const context = await browser.newContext({ ...size, locale: 'en-US', timezoneId: 'America/Chicago' });
  const errors = [];
  await context.route('**/*', async (route) => {
    const req = route.request(), url = new URL(req.url());
    if (url.origin !== ORIGIN) return route.abort();
    if (url.pathname === `${API}/board-native`) {
      return route.fulfill({ status: 200, contentType: 'text/html', body: readFileSync(join(tools, 'career-job-lists.html')) });
    }
    const asset = url.pathname.match(/^\/api\/career-hunter\/static\/([\w.-]+)$/);
    if (asset && existsSync(join(tools, asset[1]))) {
      return route.fulfill({ status: 200, contentType: asset[1].endsWith('.css') ? 'text/css' : 'application/javascript', body: readFileSync(join(tools, asset[1])) });
    }
    if (/^\/(shared|cockpit|ui)\//.test(url.pathname)) {
      return route.fulfill({ status: 200, contentType: url.pathname.endsWith('.css') ? 'text/css' : 'application/javascript', body: '' });
    }
    const p = url.pathname;
    if (p === '/api/auth/user') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ authenticated: true, tenant: 't1', principal_id: 'u-prep' }) });
    if (p === `${API}/resume/state`) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ hasResume: true, roles: 3, indexing: false }) });
    if (p === `${API}/jobs/stats`) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ saved: jobs.length, queued: 2, tracked: 1, matches: jobs.length, byStatus: [] }) });
    if (p === `${API}/applications`) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ applications: [] }) });
    if (p === `${API}/submission-queue`) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: [] }) });
    if (p === `${API}/apply-batch`) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ queue: null, paused: { on: false } }) });
    if (p === `${API}/regenerate-queue`) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ queue: null }) });
    if (p === `${API}/apply-quality`) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ today: {}, week: {}, days: [] }) });
    if (p === `${API}/didnt-go-through`) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: [] }) });
    if (p === `${API}/answers-to-review`) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: [] }) });
    if (p === '/api/apply-operator/workers') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ workers: [] }) });
    if (p === `${API}/jobs`) {
      const status = url.searchParams.get('status');
      const filtered = status === 'queue' ? jobs.filter((j) => j.status === 'generated')
        : status === 'applied' ? jobs.filter((j) => j.status === 'applied')
        : jobs;
      return route.fulfill({
        status: 200, contentType: 'application/json',
        body: JSON.stringify({ jobs: filtered, exhausted: true, exclusions: [], asOfDate: '2026-12-04', home: { known: true, label: 'Austin, TX', radiusMiles: 50 } }),
      });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
  });
  const page = await context.newPage();
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`); });
  await page.clock.install({ time: new Date(FIXED_NOW_ISO) });
  await page.goto(`${ORIGIN}${API}/board-native${query}`, { waitUntil: 'load' });
  return { page, context, errors };
}

test('desktop 1440x900: List and Table render Prepared date in local TZ, stale badge, Prepared sorting, and posted age with zero overflow/errors', async () => {
  const { page, context, errors } = await openBoard(DESKTOP_1440);
  try {
    // 1. List view
    await page.locator('.job-row[data-job-id="1"]').waitFor();
    const row1 = await page.locator('.job-row[data-job-id="1"]').innerText();
    const row2 = await page.locator('.job-row[data-job-id="2"]').innerText();
    const row3 = await page.locator('.job-row[data-job-id="3"]').innerText();
    const row4 = await page.locator('.job-row[data-job-id="4"]').innerText();

    assert.match(row1, /Résumé generated Dec 4, 2026/, 'local America/Chicago résumé date formatted cleanly');
    assert.doesNotMatch(row1, /Cover letter dated/, 'same-day packet needs no separate cover-letter date note');
    assert.doesNotMatch(row1, /Older date — Generate again/, 'no stale badge');
    assert.match(row1, /posted 12 days ago/, 'posted age rendered on list row');

    assert.match(row2, /Résumé generated Dec 3, 2026/);
    assert.match(row2, /Cover letter dated Dec 4, 2026/, 'earlier-day packet shows today’s cover letter date');
    assert.doesNotMatch(row2, /Older date — Generate again/, 'never forces regeneration for earlier-day cover letter');
    assert.match(row2, /posted 1 day ago/);

    assert.match(row3, /Not prepared/);
    assert.doesNotMatch(row3, /Older date — Generate again/);
    assert.match(row3, /posted today/);

    assert.match(row4, /Résumé generated Nov 28, 2026/);
    assert.doesNotMatch(row4, /Cover letter dated/, 'applied job keeps historical date without refresh note');
    assert.doesNotMatch(row4, /Older date — Generate again/, 'applied job never prompts Generate again');

    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), 'list view zero horizontal overflow');

    // 2. Switch to Table view
    await page.getByRole('tab', { name: 'Table' }).click();
    await page.locator('#jobsTable tr[data-id="1"]').waitFor();

    const headers = (await page.locator('#jobsTable thead th').allInnerTexts()).map((t) => t.replace(/[▲▼\s]/g, ''));
    assert.ok(headers.includes('Prepared'), `Prepared column missing from headers: ${headers.join(', ')}`);
    assert.ok(headers.includes('Status'), `Status column missing from headers: ${headers.join(', ')}`);

    const cell1 = await page.locator('#jobsTable tr[data-id="1"] .jt-col-prepared').innerText();
    const cell2 = await page.locator('#jobsTable tr[data-id="2"] .jt-col-prepared').innerText();
    const cell3 = await page.locator('#jobsTable tr[data-id="3"] .jt-col-prepared').innerText();
    const title1 = await page.locator('#jobsTable tr[data-id="1"] .jt-prepared-time').getAttribute('title');
    const title2 = await page.locator('#jobsTable tr[data-id="2"] .jt-prepared-time').getAttribute('title');
    assert.equal(cell1.trim(), 'Dec 4');
    assert.match(title1, /Résumé generated Dec 4, 2026/);
    assert.doesNotMatch(title1, /Cover letter dated/);
    assert.equal(await page.locator('#jobsTable tr[data-id="1"] .jt-status-btn').getAttribute('data-status-kind'), 'complete');
    assert.equal(cell2.trim(), 'Dec 3');
    assert.match(title2, /Résumé generated Dec 3, 2026 · Cover letter dated Dec 4, 2026/);
    assert.equal(await page.locator('#jobsTable tr[data-id="2"] .jt-status-btn').getAttribute('data-status-kind'), 'warning');
    assert.equal(cell3.trim(), '—');
    assert.equal(await page.locator('#jobsTable tr[data-id="3"] .jt-status-btn').getAttribute('data-status-kind'), 'warning');
    assert.match(await page.locator('#jobsTable tr[data-id="1"]').innerText(), /posted 12 days ago/);

    // 3. Sort Prepared descending, then ascending (Not prepared stays last in both)
    const prepSortBtn = page.locator('#jobsTable thead button[data-sort="prepared"]');
    await prepSortBtn.click();
    const descOrder = await page.locator('#jobsTable tbody tr[data-id]').evaluateAll((trs) => trs.map((tr) => Number(tr.dataset.id)));
    assert.deepEqual(descOrder, [1, 2, 4, 3], 'Prepared descending: newest prepared first, Not prepared last');

    await prepSortBtn.click();
    const ascOrder = await page.locator('#jobsTable tbody tr[data-id]').evaluateAll((trs) => trs.map((tr) => Number(tr.dataset.id)));
    assert.deepEqual(ascOrder, [4, 2, 1, 3], 'Prepared ascending: oldest prepared first, Not prepared last');

    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), 'table view zero horizontal overflow');
    assert.deepEqual(errors, [], `zero console/page errors: ${errors.join('; ')}`);
  } finally { await context.close(); }
});

test('phone 390x844: List rows, Table phone cards, and New matches deck render Prepared line, stale badge, and posted age with zero horizontal overflow', async () => {
  const { page, context, errors } = await openBoard(PHONE_390);
  try {
    // 1. Phone List view
    await page.locator('.job-row[data-job-id="2"]').waitFor();
    const row2 = await page.locator('.job-row[data-job-id="2"]').innerText();
    assert.match(row2, /Résumé generated Dec 3, 2026/);
    assert.match(row2, /Cover letter dated Dec 4, 2026/);
    assert.doesNotMatch(row2, /Older date — Generate again/);
    assert.match(row2, /posted 1 day ago/);
    const row3 = await page.locator('.job-row[data-job-id="3"]').innerText();
    assert.match(row3, /Not prepared/);
    assert.match(row3, /posted today/);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), 'phone list zero horizontal overflow');

    // 2. Phone Table (card) view
    await page.getByRole('tab', { name: 'Table' }).click();
    await page.locator('#jobsTable .jt-card[data-id="2"]').waitFor();
    const card2 = await page.locator('#jobsTable .jt-card[data-id="2"]').innerText();
    const card2Tip = await page.locator('#jobsTable .jt-card[data-id="2"] .jt-prepared-time').getAttribute('title');
    assert.match(card2, /Prepared Dec 3/);
    assert.match(card2Tip, /Résumé generated Dec 3, 2026 · Cover letter dated Dec 4, 2026/);
    assert.doesNotMatch(card2, /Older date — Generate again/);
    assert.match(card2, /posted 1 day ago/);
    const card3 = await page.locator('#jobsTable .jt-card[data-id="3"]').innerText();
    assert.match(card3, /Prepared —/);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), 'phone table cards zero horizontal overflow');
    assert.deepEqual(errors, [], `zero console/page errors: ${errors.join('; ')}`);
  } finally { await context.close(); }

  // 3. Phone New matches swipe deck shows posted age
  const deck = await openBoard(PHONE_390, '?view=matches');
  try {
    await deck.page.locator('.match-card.lead').waitFor();
    const leadText = await deck.page.locator('.match-card.lead').innerText();
    assert.match(leadText, /posted 12 days ago/, 'phone match deck shows posted age');
    assert.ok(await deck.page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), 'phone match deck zero horizontal overflow');
    assert.deepEqual(deck.errors, [], `zero console/page errors on deck: ${deck.errors.join('; ')}`);
  } finally { await deck.context.close(); }
});
