/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                  | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.0, Apply for me in Chromium at 1440x900 and 412x915, for made-up people: the shipped Saved answers page (tools/career-saved-answers.html) and My jobs' Didn't go through, every Career call going to Career's real routes over HTTP on the person's real store, the kernel's schedules, the person and the counts stood in. Proved: the Apply for me card is off by default, its own words say turning it on is the person's approval for each job Career picks under the rules it lists and that Submit follows their Submit setting, named as it is now and changing with it; switching it on saves it (a new run) with Undo and turns on the person's career-apply-queue and career-regenerate jobs, and says so when they cannot be turned on; Most applications to one employer and the Workday and BrassRing switches save at once; a change another window made first is refused with its reason and the card goes back; after a step the card says what Apply for me did with a link to Didn't go through, where each job it left out reads Not applied with its reason and Open the job. Every control is a 44px target and nothing is wider than the screen.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { playwright, tools, ORIGIN, PHONE, DESKTOP } from './helpers/ux-page.mjs';
import { applyHarness } from './helpers/career-apply-fixture.mjs';

const require = createRequire(import.meta.url);
const API = '/api/career-hunter';
const SHOTS = process.env.CAREER_REVIEW_SHOTS || '';
const PLATFORM = process.env.OSHAL_KERNEL_PLATFORM || '';
const APPROVAL = 'Turning this on is your approval for each job Career picks under the rules below, as if you approved it yourself. Submit follows your Submit setting under How Career fills in a form: now Stop before Submit, so you press Submit yourself. Off, Career applies to nothing by itself.';
let browser, h, board;
const schedules = new Map();
before(async () => {
  browser = await playwright().chromium.launch({ headless: true });
  h = await applyHarness();
  board = require('../lib/career-board-state.js');
});
after(async () => { await browser?.close(); await h?.stop(); });

/** The kernel's schedules of one person: career-apply-queue and career-regenerate, off until activated. */
function kernelJobs(sub, { refuse = false } = {}) {
  const jobs = [{ id: 'sched-queue', app: 'career-hunter', name: 'career-apply-queue', status: 'paused' }, { id: 'sched-regen', app: 'career-hunter', name: 'career-regenerate', status: 'paused' }];
  schedules.set(sub, { jobs, activated: [], refuse });
  return schedules.get(sub);
}
const real = /^\/api\/career-hunter\/(saved-answers|didnt-go-through|apply-batch|apply-runs|apply-review|answers-to-review|regenerate)(\/|$|\?)/;
async function open(sub, size, address) {
  const context = await browser.newContext({ ...size, locale: 'en-US', timezoneId: 'UTC' });
  await context.route('**/*', async (route) => {
    const req = route.request(), url = new URL(req.url()), p = url.pathname, json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (url.origin !== ORIGIN) return route.abort();
    if (p === `${API}/saved-answers-ui`) return route.fulfill({ status: 200, contentType: 'text/html', body: readFileSync(join(tools, 'career-saved-answers.html')) });
    if (p === `${API}/board-native`) return route.fulfill({ status: 200, contentType: 'text/html', body: readFileSync(join(tools, 'career-job-lists.html')) });
    const asset = p.match(/^\/api\/career-hunter\/static\/([\w.-]+)$/);
    if (asset && existsSync(join(tools, asset[1]))) return route.fulfill({ status: 200, contentType: asset[1].endsWith('.css') ? 'text/css' : 'application/javascript', body: readFileSync(join(tools, asset[1])) });
    if (real.test(p + url.search)) {
      const answer = await fetch(h.origin + p + url.search, { method: req.method(), headers: { 'content-type': 'application/json', 'x-test-person': sub }, body: req.postData() || undefined });
      return route.fulfill({ status: answer.status, contentType: answer.headers.get('content-type') || 'application/json', body: Buffer.from(await answer.arrayBuffer()) });
    }
    const shared = p.match(/^\/shared\/ui\/(css|js)\/([\w.-]+)$/);
    if (shared && PLATFORM && existsSync(join(PLATFORM, 'src/shared/ui', shared[1], shared[2]))) return route.fulfill({ status: 200, contentType: shared[1] === 'css' ? 'text/css' : 'application/javascript', body: readFileSync(join(PLATFORM, 'src/shared/ui', shared[1], shared[2])) });
    if (/^\/(shared|cockpit|ui)\//.test(p)) return route.fulfill({ status: 200, contentType: p.endsWith('.css') ? 'text/css' : 'application/javascript', body: '' });
    const kernel = schedules.get(sub);
    if (p === '/api/v1/agent/schedules') return json({ schedules: kernel ? kernel.jobs : [] });
    const activate = p.match(/^\/api\/v1\/agent\/schedules\/([\w-]+)\/activate$/);
    if (activate && kernel) {
      if (kernel.refuse) return json({ message: 'the Jobs screen holds it for an administrator' }, 403);
      kernel.activated.push({ id: activate[1], body: JSON.parse(req.postData() || '{}') });
      kernel.jobs.find((job) => job.id === activate[1]).status = 'active';
      return json({ ok: true });
    }
    if (p === '/api/apply/cards') return json({ cards: [], kept: [] });
    if (p === '/api/auth/user') return json({ authenticated: true, sub, tenant: 'tenant-1', principal_id: sub });
    if (p === '/api/guest/session') return json({ guest: false });
    if (p === `${API}/jobs/stats`) return json({ saved: 0, byStatus: [] });
    if (p === `${API}/jobs`) return json({ jobs: [], exhausted: true, exclusions: [], home: { known: true, label: 'Springfield, IL', radiusMiles: 50, line: '', settingsUrl: `${API}/settings` } });
    if (p === `${API}/resume/state`) return json({ hasResume: true, roles: 3, indexing: false });
    if (p === '/api/apply-operator/workers') return json({ workers: [], selectionConfigured: false, available: false });
    return json({});
  });
  const page = await context.newPage();
  await page.goto(`${ORIGIN}${address}`, { waitUntil: 'load' });
  return { page, context };
}
const press = (size, target) => (size === PHONE ? target.tap() : target.click());
const fits = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
const text = async (locator) => (await locator.innerText()).replace(/\s+/g, ' ').trim();
const heights = (locator) => locator.evaluateAll((list) => list.map((el) => Math.round(el.getBoundingClientRect().height)));
const kept = (one) => JSON.parse(readFileSync(join(one.dir, 'apply_profile.json'), 'utf8')).apply_for_me;
async function shot(page, name) { if (!SHOTS) return; mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: join(SHOTS, name + '.png'), fullPage: true }); }
/** A made-up person with one saved remote job, prepared today. */
function person(sub) {
  const one = h.person(sub, { url: 'https://jobs.lever.co/sample/a7' });
  writeFileSync(join(one.dir, 'apply_profile.json'), JSON.stringify({ work_authorization: 'Yes', requires_sponsorship: 'No' }));
  board.updateBoardState(one.dir, 7, { favorite: true, savedAt: new Date().toISOString() });
  return one;
}

for (const [label, size] of [['computer', DESKTOP], ['phone', PHONE]]) {
  test(`${label}: the Apply for me card is off by default and its words say what turning it on approves`, async () => {
    const sub = `uma-card-${label}`;
    person(sub); kernelJobs(sub);
    const { page, context } = await open(sub, size, `${API}/saved-answers-ui`);
    try {
      const on = page.getByRole('switch', { name: /^Apply for me/ });
      await on.waitFor();
      assert.equal(await on.isChecked(), false, 'off by default');
      assert.equal(await text(page.locator('#forMeApproval')), APPROVAL);
      assert.deepEqual((await page.locator('#forMeRules li').allInnerTexts()).map((line) => line.replace(/\s+/g, ' ').trim()), [
        'Which jobs: your saved jobs you have not applied to, remote or within your Matching area, never one in another country or one that would mean moving.',
        'Order: best fit first; among equal fits, the newest posting first.',
        'The same job listed twice at one employer is applied to once.',
        'Every job Career leaves out is listed on My jobs, Didn’t go through, as not applied, with the reason.',
        'Each job approved this way says Approved by Apply for me.']);
      const per = page.getByLabel('Most applications to one employer');
      assert.equal(await per.inputValue(), '2');
      assert.deepEqual(await per.locator('option').allInnerTexts(), ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10']);
      for (const name of [/My Workday account is ready/, /My BrassRing account is ready/]) assert.equal(await page.getByRole('switch', { name }).isChecked(), false);
      assert.equal(await page.locator('#forMeLast').isVisible(), false, 'no step yet');
      await shot(page, `apply-for-me-${label}`);
      assert.ok((await heights(page.locator('#forMe input[role=switch], #forMePer'))).every((height) => height >= 44), 'each control is a 44px target');
      assert.ok(await fits(page), 'nothing is wider than the screen');
    } finally { await context.close(); }
  });

  test(`${label}: switching it on saves it with Undo and turns on its background jobs; each part saves at once and Submit's words follow the setting`, async () => {
    const sub = `uma-on-${label}`, uma = person(sub), kernel = kernelJobs(sub);
    const { page, context } = await open(sub, size, `${API}/saved-answers-ui`);
    try {
      const on = page.getByRole('switch', { name: /^Apply for me/ });
      await on.waitFor();
      await press(size, on);
      await page.locator('#forMeSaved', { hasText: 'Saved. Career picks your next jobs and applies to them under these rules.' }).waitFor();
      assert.equal(await on.isChecked(), true);
      assert.equal(kept(uma).on, true);
      assert.ok(Number.isFinite(Date.parse(kept(uma).since)), 'a new run');
      assert.deepEqual(kernel.activated.map((call) => [call.id, call.body.class]), [['sched-queue', 'person'], ['sched-regen', 'person']], 'its two background jobs are turned on');
      assert.equal(await page.locator('#forMeUndo').isVisible(), true);
      await press(size, page.locator('#forMeUndo'));
      await page.locator('#forMeSaved', { hasText: 'Put back as it was.' }).waitFor();
      assert.equal(await on.isChecked(), false, 'Undo puts it back off');
      assert.equal(kept(uma)?.on ?? false, false);
      await page.getByLabel('Most applications to one employer').selectOption('3');
      await page.locator('#forMeSaved', { hasText: 'Saved.' }).waitFor();
      assert.equal(kept(uma).per_employer, 3);
      await press(size, page.getByRole('switch', { name: /My Workday account is ready/ }));
      await page.waitForFunction(() => document.getElementById('forMeWorkday').checked && !document.getElementById('forMeWorkday').disabled);
      assert.deepEqual(kept(uma).ready, { workday: true, brassring: false });
      await press(size, page.getByRole('radio', { name: /Submit after I approve/ }));
      await page.locator('#flagsSaved', { hasText: 'Saved.' }).waitFor();
      assert.equal(await text(page.locator('#forMeSubmit')), 'now Submit after I approve, so Career presses Submit once after it checks the Review page.', 'Submit follows the setting as it is now');
      assert.ok(await fits(page));
    } finally { await context.close(); }
  });

  test(`${label}: a change another window made first is refused with its reason; background jobs that cannot be turned on are named`, async () => {
    const sub = `uma-refused-${label}`, uma = person(sub);
    kernelJobs(sub, { refuse: true });
    const { page, context } = await open(sub, size, `${API}/saved-answers-ui`);
    try {
      const on = page.getByRole('switch', { name: /^Apply for me/ });
      await on.waitFor();
      writeFileSync(join(uma.dir, 'apply_profile.json'), JSON.stringify({ work_authorization: 'Yes', requires_sponsorship: 'No', phone_type: 'Mobile' }));
      await press(size, on);
      await page.locator('#forMeSaved', { hasText: 'Your saved answers changed in another window. Read them again.' }).waitFor();
      assert.equal(await on.isChecked(), false, 'the card goes back');
      assert.equal(kept(uma), undefined, 'nothing was saved');
      await page.reload({ waitUntil: 'load' });
      await page.getByRole('switch', { name: /^Apply for me/ }).waitFor();
      await press(size, page.getByRole('switch', { name: /^Apply for me/ }));
      await page.locator('#forMeSaved', { hasText: 'Career could not turn on its background job just now (the Jobs screen holds it for an administrator), so it applies to nothing until that job is on.' }).waitFor();
      assert.equal(kept(uma).on, true, 'the setting is saved all the same');
    } finally { await context.close(); }
  });

  test(`${label}: after a step the card says what Apply for me did, and Didn't go through lists each job it left out as not applied`, async () => {
    const sub = `uma-step-${label}`, uma = person(sub);
    kernelJobs(sub);
    h.job(sub, 702, { company: 'Sample London', title: 'Office Manager', url: 'https://jobs.lever.co/sample/a702' });
    const store = require('../routes/career-user-store.js'), Database = require(require.resolve('better-sqlite3', { paths: [process.env.STORE_CI_TOOLCHAIN || join(import.meta.dirname, '../../scripts/toolchain')] }));
    const corpus = new Database(store.userPaths(sub).corpusDb);
    corpus.prepare("UPDATE postings_corpus SET remote=1,location='Remote' WHERE id=7").run();
    corpus.prepare("UPDATE postings_corpus SET remote=1,location='London, UK' WHERE id=702").run(); corpus.close();
    board.updateBoardState(uma.dir, 702, { favorite: true, savedAt: new Date().toISOString() });
    const page0 = (await h.call('GET', '/saved-answers', null, sub)).body;
    assert.equal((await h.call('POST', '/saved-answers', { revision: page0.revision, applyForMe: { on: true } }, sub)).code, 200);
    assert.equal((await h.call('POST', '/apply-batch/tick', {}, sub)).code, 200);
    const { page, context } = await open(sub, size, `${API}/saved-answers-ui`);
    try {
      const last = page.locator('#forMeLast');
      await last.waitFor({ state: 'visible' });
      assert.match(await text(last), /^Last step .+: 1 approved into Fill in several since you switched it on, 1 waiting there now, 0 having their documents written, 1 not applied \(listed on Didn’t go through\)\. Didn’t go through$/);
      assert.equal(await last.getByRole('link', { name: 'Didn’t go through' }).getAttribute('href'), `${API}/board-native?view=didnt-go-through`);
      await page.goto(`${ORIGIN}${API}/board-native?view=didnt-go-through`, { waitUntil: 'load' });
      const row = page.locator('[data-dg-row="702"]');
      await row.waitFor();
      assert.equal(await row.getAttribute('data-dg-from'), 'apply-for-me');
      assert.equal(await text(row.locator('.dg-what')), 'What went wrong Not applied: Outside your rules: the role is in London (London, UK), not the United States.');
      assert.match(await text(row.locator('.dg-next')), /^What to do next Nothing to do: Career keeps to your Matching rules\./);
      assert.deepEqual(await row.locator('.row-actions .btn').allInnerTexts(), ['Open the job']);
      await shot(page, `apply-for-me-didnt-${label}`);
      assert.ok((await heights(row.locator('.row-actions .btn'))).every((height) => height >= 44));
      assert.ok(await fits(page));
    } finally { await context.close(); }
  });
}
