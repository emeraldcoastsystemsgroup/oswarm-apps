/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                  | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1   | maintainer@emeraldcoastsystemsgroup.com | 1.82.5: end-to-end unit, SQLite route, and Chromium proof for non-blocking coalesced personal-row deletions (`POST /jobs/status-batch` + 60ms `/history/archive` micro-batch up to 2,000 items), retryable `503 owner has another active file request`, elimination of the 50-item `New matches` refill hold via `GET /jobs?exclude=...` and `CareerPendingWrites.pendingOverlay()`, 1-request Table bulk `Remove`, the 4-second `INTER_JOB_GRACE_MS` regeneration priority window, the compact dismissible top-right `.career-pending-writes` saving pill (`[data-pending-dismiss]`), and the per-row 1-click Auto-submit on Chrome icon (`[data-table-autosubmit]`).
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { playwright, PHONE, DESKTOP } from './helpers/ux-page.mjs';
import { deckHarness, inventedJobs, packageRoot, PERSON, OTHER } from './helpers/career-match-deck-fixture.mjs';

const require = createRequire(import.meta.url);
const toolchain = path.resolve(packageRoot, '..', 'scripts/toolchain');
const Database = require(require.resolve('better-sqlite3', { paths: [toolchain] }));
const DOOR_SRC = readFileSync(path.join(packageRoot, 'tools/career-pending-writes.js'), 'utf8');
const ACTIONS_SRC = readFileSync(path.join(packageRoot, 'tools/career-job-actions.js'), 'utf8');

let career, browser;
before(async () => {
  career = await deckHarness({ page: false, jobs: inventedJobs(110) });
  browser = await playwright().chromium.launch({ headless: true });
});
after(async () => {
  await browser?.close();
  await career?.stop();
});

function makeStorage() {
  const data = new Map();
  return {
    data,
    get length() { return data.size; },
    key: (i) => [...data.keys()][i] ?? null,
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => { data.set(k, String(v)); },
    removeItem: (k) => { data.delete(k); },
  };
}

function jsonReply(status, body) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

function createOutboxRealm(rawFetch, store, time) {
  const scheduled = [];
  const realTimers = [];
  const ctx = vm.createContext({
    URL, URLSearchParams, Response, AbortController, AbortSignal, DOMException,
    crypto: globalThis.crypto, localStorage: store,
    setTimeout: (fn, ms) => { realTimers.push({ at: time.now + ms, fn }); return realTimers.length; },
    clearTimeout: () => {},
  });
  ctx.window = ctx;
  vm.runInContext(DOOR_SRC, ctx);
  const door = ctx.CareerPendingWrites.create({
    fetch: rawFetch, storage: store, origin: 'http://career.test', base: 'http://career.test/api/career-hunter/board-native',
    now: () => time.now, tab: 'tab-fast', identity: async () => 'fixture:person-1',
    schedule: (fn, ms) => { scheduled.push({ at: time.now + ms, fn }); return scheduled.length; },
  });
  ctx.CareerPendingWrites.door = door;
  ctx.fetch = (url, init) => door.fetch('http://career.test' + url, init);
  vm.runInContext(ACTIONS_SRC, ctx);
  const step = async (ms) => {
    time.now += ms;
    for (const t of realTimers.splice(0).filter((x) => (x.at <= time.now ? true : (realTimers.push(x), false)))) {
      t.fn();
      await new Promise((r) => setImmediate(r));
    }
    for (const s of scheduled.splice(0).filter((x) => (x.at <= time.now ? true : (scheduled.push(x), false)))) await s.fn();
    await door.pump();
  };
  return { ctx, door, step };
}

test('65 rapid dismissals and 65 archives during 409/503 file locks coalesce into 1 status-batch and 1 archive in localStorage with zero dropped IDs', async () => {
  const store = makeStorage(), time = { now: Date.parse('2026-12-10T03:00:00Z') };
  let locked = true, calls = 0;
  const landed = [];
  const rawFetch = async (url, init = {}) => {
    const pathname = new URL(url, 'http://career.test').pathname;
    if ((init.method || 'GET') === 'GET') return jsonReply(200, {});
    calls += 1;
    if (locked) {
      return calls % 2 === 1
        ? jsonReply(409, { error: 'career_run_in_progress' })
        : jsonReply(503, { error: 'Career file storage: owner has another active file request' });
    }
    const body = JSON.parse(init.body || '{}');
    landed.push({ path: pathname, body });
    return jsonReply(200, { ok: true, updated: body.updates?.length || body.postingIds?.length || 1 });
  };
  const { ctx, door, step } = createOutboxRealm(rawFetch, store, time);
  assert.equal(ctx.CareerPendingWrites.RETRY_MS, 800, 'personal outbox polls every 800ms');

  const dismissPromises = [];
  for (let i = 0; i < 65; i += 1) dismissPromises.push(ctx.CareerJobActions.dismissFast(1001 + i));
  const settledDismiss = await Promise.all(dismissPromises);
  assert.equal(settledDismiss.length, 65, 'all 65 dismissFast calls resolved immediately without waiting on lock');

  for (let i = 0; i < 65; i += 1) {
    void ctx.CareerJobActions.archive([2001 + i], '', { fast: true });
    if (i === 20 || i === 45) await step(70);
  }
  await step(80);

  const pendingEntries = [...store.data.entries()]
    .filter(([k]) => k.startsWith('career-pending-write:v1:'))
    .map(([, v]) => JSON.parse(v));
  assert.equal(pendingEntries.length, 2, 'strictly 1 coalesced status-batch + 1 coalesced history/archive in localStorage');
  const statusEntry = pendingEntries.find((e) => e.url === '/api/career-hunter/jobs/status-batch');
  const archEntry = pendingEntries.find((e) => e.url === '/api/career-hunter/history/archive');
  assert.ok(statusEntry && archEntry);
  assert.equal(JSON.parse(statusEntry.body).updates.length, 65);
  assert.equal(JSON.parse(archEntry.body).postingIds.length, 65);

  const overlay = door.pendingOverlay('fixture:person-1');
  assert.equal(overlay.deletedIds.size, 130, 'pendingOverlay synchronously reports all 130 pending deletions');
  assert.equal(overlay.archivedIds.size, 65);

  locked = false;
  await step(900);
  assert.equal(landed.length, 2, 'flushed all 130 personal-row mutations in 2 total HTTP requests');
  assert.equal(landed.find((w) => w.path === '/api/career-hunter/jobs/status-batch').body.updates.length, 65);
  assert.equal(landed.find((w) => w.path === '/api/career-hunter/history/archive').body.postingIds.length, 65);
  assert.equal(door.waiting(), 0);
});

test('GET /jobs?matches=1&per=50&exclude=<50 ids> returns items 51..100 while busy, and POST /jobs/status-batch + /history/archive commit up to 2,000 personal rows leaving corpus.db untouched', async () => {
  const allJobs = inventedJobs(650);
  career.seed(allJobs);
  const firstPage = await career.call('GET', '/jobs?matches=1&page=1&per=50&sort=ai');
  assert.equal(firstPage.code, 200);
  assert.equal(firstPage.body.jobs.length, 50);
  const first50Ids = firstPage.body.jobs.map((j) => j.id);

  const nextPage = await career.call('GET', `/jobs?matches=1&page=1&per=50&sort=ai&exclude=${first50Ids.join(',')}`);
  assert.equal(nextPage.code, 200);
  assert.equal(nextPage.body.jobs.length, 50, 'immediately returns items 51..100 before server rows change');
  assert.equal(nextPage.body.exhausted, false);
  const second50Ids = nextPage.body.jobs.map((j) => j.id);
  const first50Set = new Set(first50Ids);
  assert.equal(second50Ids.some((id) => first50Set.has(id)), false, 'zero overlap with excluded first 50 IDs');

  const batch65 = [...first50Ids, ...second50Ids.slice(0, 15)];
  const batchRes = await career.call('POST', '/jobs/status-batch', {
    updates: batch65.map((id) => ({ id, status: 'dismissed', favorite: false })),
  });
  assert.equal(batchRes.code, 200);
  assert.equal(batchRes.body.ok, true);
  assert.equal(batchRes.body.updated, 65);

  const signals = career.signals(PERSON);
  for (const id of batch65) assert.equal(signals[id], 'dismissed');
  const otherSignals = career.signals(OTHER);
  for (const id of batch65) assert.equal(otherSignals[id], 'new', 'other owner personal rows untouched');

  const corpusDb = new Database(career.paths(PERSON).corpusDb, { readonly: true });
  try {
    const activeCount = corpusDb.prepare('SELECT COUNT(*) AS n FROM postings_corpus WHERE active = 1').get().n;
    assert.equal(activeCount, 650, 'shared corpus.db postings_corpus is completely untouched');
  } finally {
    corpusDb.close();
  }

  const arch600 = allJobs.slice(65, 665).map((j) => j.id);
  const archRes = await career.call('POST', '/history/archive', { postingIds: arch600 });
  assert.equal(archRes.code, 200);
  assert.equal(archRes.body.archived, arch600.length, 'POST /history/archive accepts >500 items without truncating');
});

async function openBrowserPage(size, address, postBlocker) {
  const context = await browser.newContext({ ...size, locale: 'en-US', timezoneId: 'UTC' });
  await context.addCookies([{ name: 'who', value: PERSON, url: career.origin }]);
  await context.route('**/*', async (route) => {
    const req = route.request(), url = new URL(req.url());
    if (/^\/(shared|cockpit|ui)\//.test(url.pathname)) {
      return route.fulfill({ status: 200, contentType: url.pathname.endsWith('.css') ? 'text/css' : 'application/javascript', body: '' });
    }
    if (req.method() === 'POST' && postBlocker) {
      const blocked = postBlocker(url.pathname, req);
      if (blocked) return route.fulfill(blocked);
    }
    return route.continue();
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.goto(career.origin + address, { waitUntil: 'load' });
  return { page, context, errors };
}

test('Chromium 412 swipe deck: 65 rapid Passes while Career returns 409/503 never stall at 50 items and commit in 1 status-batch on release', { timeout: 90000 }, async () => {
  const jobs65 = inventedJobs(65);
  career.seed(jobs65);
  let busy = true, blockedCount = 0;
  const landedBatchBodies = [];
  const { page, context, errors } = await openBrowserPage(
    PHONE,
    '/api/career-hunter/board-native?view=matches&per=50',
    (pathname, req) => {
      if (!pathname.startsWith('/api/career-hunter/jobs/')) return null;
      if (busy) {
        blockedCount += 1;
        return blockedCount % 2 === 1
          ? { status: 409, contentType: 'application/json', body: '{"error":"career_run_in_progress"}' }
          : { status: 503, contentType: 'application/json', body: '{"error":"Career file storage: owner has another active file request"}' };
      }
      if (pathname === '/api/career-hunter/jobs/status-batch') landedBatchBodies.push(JSON.parse(req.postData() || '{}'));
      return null;
    },
  );
  try {
    await page.locator('.match-card.lead').waitFor();
    const seen = [];
    for (let i = 0; i < 65; i += 1) {
      const id = Number(await page.locator('.match-card.lead').getAttribute('data-deck-id'));
      seen.push(id);
      await page.getByRole('button', { name: 'Pass', exact: true }).click();
      await page.waitForFunction(
        (prev) => document.querySelector('.match-card.lead')?.dataset.deckId !== String(prev) || Boolean(document.querySelector('[data-deck-state="end"]')),
        id,
      );
      if (i < 64) await page.locator('.match-card.lead').waitFor();
    }
    assert.equal(seen.length, 65, 'passed straight through item #50 to item #65 with zero 50-item hold');
    assert.equal(new Set(seen).size, 65, 'every match 1..65 was shown once without duplicates');
    await page.locator('[data-deck-state="end"]').getByText('You passed on 65.').waitFor();
    await page.waitForFunction(() => {
      let n = 0;
      for (let i = 0; i < localStorage.length; i += 1) if (localStorage.key(i)?.startsWith('career-pending-write:v1:')) n += 1;
      return n === 1;
    }, null, { timeout: 2000 });

    const storedKeys = await page.evaluate(() => {
      const out = [];
      for (let i = 0; i < localStorage.length; i += 1) {
        const k = localStorage.key(i);
        if (k && k.startsWith('career-pending-write:v1:')) out.push(JSON.parse(localStorage.getItem(k)));
      }
      return out;
    });
    assert.equal(storedKeys.length, 1, 'all 65 dismissals coalesced into 1 localStorage entry');
    assert.equal(storedKeys[0].url, '/api/career-hunter/jobs/status-batch');
    assert.equal(JSON.parse(storedKeys[0].body).updates.length, 65);

    busy = false;
    await page.locator('.career-pending-writes').getByText('Saved.', { exact: true }).waitFor({ timeout: 10000 });
    assert.equal(landedBatchBodies.length, 1, '1 single batch HTTP request committed all 65 dismissals');
    assert.equal(landedBatchBodies[0].updates.length, 65);

    const signals = career.signals(PERSON);
    assert.equal(Object.values(signals).filter((s) => s === 'dismissed').length, 65);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('Chromium 1440 Table bulk Remove sends 1 status-batch call, and regenerate-queue enforces INTER_JOB_GRACE_MS (4s) between background runs', { timeout: 60000 }, async () => {
  const jobs55 = inventedJobs(55);
  career.seed(jobs55);
  for (const j of jobs55) career.mark(j.id, 'new', { favorite: true });
  const batchRequests = [], singleStatusRequests = [];
  const { page, context, errors } = await openBrowserPage(
    DESKTOP,
    '/api/career-hunter/board-native?view=saved',
    (pathname, req) => {
      if (pathname === '/api/career-hunter/jobs/status-batch') batchRequests.push(JSON.parse(req.postData() || '{}'));
      else if (/^\/api\/career-hunter\/jobs\/\d+\/status$/.test(pathname)) singleStatusRequests.push(pathname);
      return null;
    },
  );
  try {
    await page.getByRole('tab', { name: 'Table' }).click();
    await page.locator('#jobsTable [data-id]').first().waitFor();
    await page.locator('#jtAll').check();
    await page.locator('#bulkBar').getByText('55 selected').waitFor();
    await page.locator('#bulkBar [data-bulk="remove"]').click();
    await page.locator('#actionState').getByText('Removed 55 jobs.').waitFor();
    assert.equal(await page.locator('#jobsTable [data-id]').count(), 0, 'all 55 deleted rows removed from active Table immediately');
    assert.equal(batchRequests.length, 1, 'bulk Remove issued 1 batchStatus request instead of 55 CareerBulkQueue requests');
    assert.equal(batchRequests[0].updates.length, 55);
    assert.equal(singleStatusRequests.length, 0);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }

  const regen = require('../lib/career-regenerate');
  assert.equal(regen.INTER_JOB_GRACE_MS, 4000);
  const now = Date.now();
  const dir = mkdtempSync(path.join(tmpdir(), 'career-grace-'));
  try {
    mkdirSync(dir, { recursive: true });
    const state = {
      version: 1,
      id: '00000000-0000-4000-8000-000000000001',
      state: 'running',
      reason: '',
      createdAt: new Date(now - 60000).toISOString(),
      entries: [
        { postingId: 101, title: 'Role A', company: 'Co A', state: 'done', attempts: 1, requestIds: ['req-1'], endedAt: new Date(now - 1500).toISOString() },
        { postingId: 102, title: 'Role B', company: 'Co B', state: 'queued', attempts: 0, requestIds: [], endedAt: null },
      ],
    };
    writeFileSync(path.join(dir, 'regenerate-queue.json'), JSON.stringify(state));
    assert.equal(regen.withinInterJobGrace(state, now), true, 'yields while previous endedAt is < 4,000ms ago');
    assert.equal(regen.withinInterJobGrace(state, now + 3000), false, 'allows next job once >= 4,000ms elapsed');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Chromium 1440 Prepared Table: top-right saving pill never covers #bulkBar and dismisses via ×, and row ▶ icon triggers 1-at-a-time Chrome auto-submit with CAPTCHA warning', { timeout: 60000 }, async () => {
  const jobs3 = inventedJobs(3);
  career.seed(jobs3);
  const [readyJob, captchaJob, unprepJob] = jobs3;
  career.mark(readyJob.id, 'generated', { favorite: true });
  career.mark(captchaJob.id, 'generated', { favorite: true });
  career.mark(unprepJob.id, 'promoted', { favorite: true });

  let holdWrites = true;
  const { page, context, errors } = await openBrowserPage(
    DESKTOP,
    '/api/career-hunter/board-native?view=queue',
    (pathname) => (holdWrites && pathname.startsWith('/api/career-hunter/jobs/')
      ? { status: 409, contentType: 'application/json', body: '{"error":"career_run_in_progress"}' }
      : null),
  );
  try {
    await page.route('**/api/career-hunter/jobs?*', async (route) => {
      const res = await route.fetch();
      const data = await res.json();
      data.jobs = (data.jobs || []).map((j) => {
        if (j.id === readyJob.id) return { ...j, status: 'generated', has_resume: 1, has_cover: 1 };
        if (j.id === captchaJob.id) return { ...j, status: 'generated', has_resume: 1, has_cover: 1, failedApply: true, failedCaptcha: true, failedReason: 'Blocked by CAPTCHA challenge' };
        return { ...j, status: 'promoted', has_resume: 0, has_cover: 0 };
      });
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(data) });
    });

    await page.getByRole('tab', { name: 'Table' }).click();
    await page.locator(`#jobsTable tr[data-id="${readyJob.id}"]`).waitFor();

    const readyAuto = page.locator(`#jobsTable button[data-table-autosubmit="${readyJob.id}"]`);
    const captchaAuto = page.locator(`#jobsTable button[data-table-autosubmit="${captchaJob.id}"]`);
    const unprepAuto = page.locator(`#jobsTable button[data-table-autosubmit="${unprepJob.id}"]`);
    assert.equal(await readyAuto.count(), 1, 'prepared row renders 1-click Auto-submit on Chrome icon');
    assert.equal(await readyAuto.getAttribute('title'), 'Auto-submit this application on Chrome (1 at a time)');
    assert.equal(await captchaAuto.count(), 1, 'CAPTCHA-blocked prepared row renders Auto-submit icon');
    assert.equal(await captchaAuto.getAttribute('data-captcha-blocked'), 'true');
    assert.match(String(await captchaAuto.getAttribute('data-captcha-tip') || ''), /CAPTCHA/i);
    assert.equal(await unprepAuto.count(), 0, 'unprepared row without résumé omits Auto-submit icon');

    await page.evaluate(() => {
      window.__autoSubmits = [];
      window.CareerApplyBatch = {
        ...window.CareerApplyBatch,
        confirm: async (chosen) => { window.__autoSubmits.push(chosen.map((j) => j.id)); return null; },
      };
    });
    await readyAuto.click();
    const chosenIds = await page.evaluate(() => window.__autoSubmits);
    assert.deepEqual(chosenIds, [[readyJob.id]], 'clicking row ▶ passes single job directly to CareerApplyBatch.confirm');

    await page.locator(`#jobsTable input[data-select="${readyJob.id}"]`).check();
    await page.locator('#bulkBar').getByText('1 selected').waitFor();
    await page.locator(`#jobsTable button[data-table-pin="${readyJob.id}"]`).click();
    const pill = page.locator('.career-pending-writes');
    await pill.getByText(/^Saving — waiting for the résumé being written now\./).waitFor({ timeout: 5000 });

    const geometry = await page.evaluate(() => {
      const p = document.querySelector('.career-pending-writes');
      const b = document.getElementById('bulkBar');
      const pr = p.getBoundingClientRect(), br = b.getBoundingClientRect();
      const overlaps = !(pr.right < br.left || pr.left > br.right || pr.bottom < br.top || pr.top > br.bottom);
      return { styleTop: p.style.top, styleRight: p.style.right, pillTop: pr.top, barTop: br.top, overlaps };
    });
    assert.equal(geometry.styleTop, '12px', 'saving pill sits at top:12px');
    assert.equal(geometry.styleRight, '16px', 'saving pill sits at right:16px');
    assert.equal(geometry.overlaps, false, 'saving pill never overlaps bottom #bulkBar');

    await page.locator('.career-pending-writes [data-pending-dismiss]').click();
    const afterDismiss = await page.evaluate(() => {
      const p = document.querySelector('.career-pending-writes');
      return { hidden: p.hidden, display: getComputedStyle(p).display };
    });
    assert.equal(afterDismiss.hidden, true, '× button dismisses the saving pill immediately');
    assert.equal(afterDismiss.display, 'none');

    await page.waitForTimeout(1100);
    assert.equal(await page.evaluate(() => document.querySelector('.career-pending-writes').hidden), true, 'stays dismissed across 800ms retry polls');

    holdWrites = false;
    await pill.getByText('Saved.', { exact: true }).waitFor({ timeout: 5000 });
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});
