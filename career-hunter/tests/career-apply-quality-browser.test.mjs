/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                  | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.16 (the quality plan of 2026-11-30, items 3 and 7), in Chromium at 1440x900 and 412x915, for made-up people (employers made up), the shipped pages and every Career call going to Career's real routes on a disposable store. Answers to review: four jobs at four employers paused on where the person heard of them, in four wordings, show as one card (the count says 1), with Also asked as listing the other three wordings and their own choices where they differ, every job listed with the words it was asked in, and What this question is about for each; choosing LinkedIn and Approve sends the other wordings with the answer, and the card says which took it and which list had no such choice. My jobs: How your applications went, above the jobs on Saved and on Didn't go through, says for today and the last 7 days the share submitted, the questions sent per job, the wrong answers caught, the Chrome hours per submission and why runs stopped, in words; Day by day lists each day; the fold is open on a computer and folded on a phone and remembers the person's choice. Nothing is wider than the screen, and every summary is a 44px target. Red on 1.80.15 (four cards, no panel).
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Career 1.82.0: How your applications went (#applyQuality) lives on Home (/api/career-hunter/home) under Where everything stands so My jobs stays uncluttered.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { playwright, tools, ORIGIN, PHONE, DESKTOP } from './helpers/ux-page.mjs';
import { applyHarness } from './helpers/career-apply-fixture.mjs';

const require = createRequire(import.meta.url);
const API = '/api/career-hunter';
const uuid = (head, n) => head + '-0000-0000-0000-' + String(n).padStart(12, '0');
const SHOTS = process.env.CAREER_REVIEW_SHOTS || '';
const PLATFORM = process.env.OSHAL_KERNEL_PLATFORM || '';
const HEARD = { 51: 'How did you hear about Brightwave Labs?', 52: 'How did you hear about Corvid Systems?', 53: 'How did you hear about us?', 54: 'How did you hear about Quarry Point?' };
const COMPANIES = { 51: 'Brightwave Labs', 52: 'Corvid Systems', 53: 'Tallgrass Foods', 54: 'Quarry Point' };
const SOURCES = ['LinkedIn', 'Indeed', 'Company website', 'Other'], NARROW = ['Indeed', 'Glassdoor', 'Other'];
/** What GET /apply-quality answers in the My jobs cases: a fixed week, so the words are known (the figures themselves are proved in career-apply-quality.test.mjs). */
const FIGURES = { zone: 'UTC', today: '2026-11-30', unread: [],
  days: [
    { day: '2026-11-30', attempts: 3, submitted: 1, jobs: 3, questions: 2, caught: 1, chromeMs: 66 * 60000, reasons: [{ key: 'question', label: 'Waited for your answer to a question', count: 1 }] },
    { day: '2026-11-29', attempts: 67, submitted: 3, jobs: 42, questions: 85, caught: 6, chromeMs: 8 * 3600000, reasons: [{ key: 'question', label: 'Waited for your answer to a question', count: 47 }, { key: 'page', label: 'Career could not finish or move on a page', count: 6 }] },
    ...['2026-11-28', '2026-11-27', '2026-11-26', '2026-11-25', '2026-11-24'].map((day) => ({ day, attempts: 0, submitted: 0, jobs: 0, questions: 0, caught: 0, chromeMs: 0, reasons: [] })),
  ],
  week: { from: '2026-11-24', to: '2026-11-30', attempts: 70, submitted: 4, jobs: 45, questions: 87, caught: 7, chromeMs: 9.1 * 3600000,
    reasons: [{ key: 'question', label: 'Waited for your answer to a question', count: 48 }, { key: 'page', label: 'Career could not finish or move on a page', count: 6 }] } };
let browser, h, cardIdOf, questionId;
const works = [], rows = new Map();
before(async () => {
  browser = await playwright().chromium.launch({ headless: true });
  h = await applyHarness();
  ({ cardId: cardIdOf } = require('../lib/career-apply-sync.js')); ({ questionId } = require('../lib/career-apply-answers.js'));
  let tickets = 0;
  h.port.createTicket = async (input) => { h.port.created.push(input); return { ticketId: uuid('a6300000', ++tickets) }; };
  h.port.startTicket = async (ticketId, input) => {
    const id = uuid('b6300000', works.length + 1), task = JSON.parse(Buffer.from(input.files[0].bytes).toString('utf8'));
    works.push({ id, ticketId, task }); rows.set(id, { id, ticketId, state: 'queued', executor: 'orbit-apply-v1' });
    return { envelope: { id } };
  };
  h.port.getTicketWork = async (ticketId) => [...rows.values()].filter((row) => row.ticketId === ticketId).map(({ ticketId: _t, ...row }) => ({ ...row }));
});
after(async () => { await browser?.close(); await h?.stop(); });

const workOf = (runId) => works.filter((work) => work.task.intentId === runId).at(-1);
async function approveRun(sub, postingId) {
  const review = await h.call('GET', '/apply-review/' + postingId, null, sub);
  const runId = (await h.call('POST', '/apply-runs', { postingId, packetDigest: review.body.packetDigest, approved: true }, sub)).body.run.id;
  await h.call('POST', '/apply-runs/' + runId + '/bind', {}, sub); await h.call('POST', '/apply-runs/' + runId + '/start', {}, sub);
  return runId;
}
/** A run that paused on one question nobody answered, its card named on the receipt with its choices. */
async function paused(sub, postingId, text, kind, options = []) {
  const runId = await approveRun(sub, postingId), work = workOf(runId);
  rows.set(work.id, { ...rows.get(work.id), state: 'completed' });
  h.port.accepted.set(work.id, { version: 2, intentId: runId, attempt: 1, requestDigest: work.task.requestDigest, outcome: 'paused',
    data: { reason: 'Paused: Career waited 5 minutes for you to answer its question. Nothing was submitted. Press Go on to start again.',
      questions: [{ text, answer: null, from: '', keep: false, card: cardIdOf(runId, questionId(text, kind)), ...(options.length ? { options } : {}) }],
      changes: [], pictures: [], uploads: [], handBacks: [] } });
  await h.call('POST', '/apply-runs/' + runId + '/sync', {}, sub);
  return runId;
}
const real = /^\/api\/career-hunter\/(answers-to-review|didnt-go-through|apply-review|apply-runs|apply-batch|saved-answers)(\/|$|\?)/;
/** The page at an address, every Career call to the real routes for this person; GET /apply-quality answers FIGURES; the rest stood in. */
async function open(sub, size, address, sent) {
  const context = await browser.newContext({ ...size, locale: 'en-US', timezoneId: 'UTC' });
  await context.route('**/*', async (route) => {
    const req = route.request(), url = new URL(req.url()), p = url.pathname, json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (url.origin !== ORIGIN) return route.abort();
    if (p === `${API}/answers-to-review-ui`) return route.fulfill({ status: 200, contentType: 'text/html', body: readFileSync(join(tools, 'career-answers-review.html')) });
    if (p === `${API}/home`) return route.fulfill({ status: 200, contentType: 'text/html', body: readFileSync(join(tools, 'career-home.html')) });
    if (p === `${API}/board-native`) return route.fulfill({ status: 200, contentType: 'text/html', body: readFileSync(join(tools, 'career-job-lists.html')) });
    const asset = p.match(/^\/api\/career-hunter\/static\/([\w.-]+)$/);
    if (asset && existsSync(join(tools, asset[1]))) return route.fulfill({ status: 200, contentType: asset[1].endsWith('.css') ? 'text/css' : 'application/javascript', body: readFileSync(join(tools, asset[1])) });
    if (p === `${API}/apply-quality`) return json(FIGURES);
    if (real.test(p + url.search)) {
      if (req.method() === 'POST') sent.push({ path: p, body: JSON.parse(req.postData() || '{}') });
      const answer = await fetch(h.origin + p + url.search, { method: req.method(), headers: { 'content-type': 'application/json', 'x-test-person': sub }, body: req.postData() || undefined });
      return route.fulfill({ status: answer.status, contentType: answer.headers.get('content-type') || 'application/json', body: Buffer.from(await answer.arrayBuffer()) });
    }
    const shared = p.match(/^\/shared\/ui\/(css|js)\/([\w.-]+)$/);
    if (shared && PLATFORM && existsSync(join(PLATFORM, 'src/shared/ui', shared[1], shared[2])))
      return route.fulfill({ status: 200, contentType: shared[1] === 'css' ? 'text/css' : 'application/javascript', body: readFileSync(join(PLATFORM, 'src/shared/ui', shared[1], shared[2])) });
    if (/^\/(shared|cockpit|ui)\//.test(p)) return route.fulfill({ status: 200, contentType: p.endsWith('.css') ? 'text/css' : 'application/javascript', body: '' });
    if (p === '/api/apply/cards') return json({ cards: [], kept: [] });
    if (p === '/api/auth/user') return json({ authenticated: true, sub, tenant: 'tenant-1', principal_id: sub });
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
async function shot(page, name) { if (!SHOTS) return; mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: join(SHOTS, name + '.png'), fullPage: true }); }

for (const [label, size] of [['computer', DESKTOP], ['phone', PHONE]]) {
  test(`${label}: one question asked in four wordings is one card on Answers to review, and one answer goes to each wording in its own choices`, async () => {
    const sub = `gus-groups-${label}`;
    h.person(sub);
    for (const id of [51, 52, 53, 54]) h.job(sub, id, { company: COMPANIES[id] });
    await paused(sub, 51, HEARD[51], 'text'); await paused(sub, 52, HEARD[52], 'text');
    await paused(sub, 53, HEARD[53], 'select', SOURCES); await paused(sub, 54, HEARD[54], 'select', NARROW);
    const sent = [], { page, context } = await open(sub, size, `${API}/answers-to-review-ui`, sent);
    try {
      const card = page.locator('[data-ar-section="plain"]');
      await card.locator('[data-ar-also-list]').waitFor();
      assert.equal(await card.count(), 1, 'one card');
      assert.equal(await text(page.locator('#arCount')), '1', 'one question waits');
      assert.equal(await text(card.locator('.ar-q')), HEARD[53]);
      assert.match(await text(card.locator('.ar-also-head')), /^Also asked as 3 other wordings of this one question\. Your one answer goes to each, in its employer’s own choices\.$/);
      assert.deepEqual((await card.locator('.ar-also-q').allInnerTexts()).sort(), [HEARD[51], HEARD[52], HEARD[54]].map((one) => `“${one}”`).sort());
      assert.equal(await text(card.locator('[data-ar-also]').filter({ hasText: 'Quarry Point' }).locator('.ar-also-choices')), 'Its choices: Indeed · Glassdoor · Other');
      assert.equal(await card.locator('.ar-jobs li').count(), 4, 'every job it holds');
      assert.deepEqual((await card.locator('.ar-jobs [data-ar-asked]').allInnerTexts()).map((one) => one.trim()).sort(), [HEARD[51], HEARD[52], HEARD[54]].map((one) => `Asked as “${one}”`).sort());
      const fold = card.locator('details[data-ar-about]');
      if (size === PHONE) await press(size, fold.locator('summary'));
      assert.equal(await fold.locator('[data-ar-about-job]').count(), 4, 'what the question is about, for each job');
      assert.equal(await fold.locator('[data-ar-asked-as]').count(), 3);
      await shot(page, `answers-groups-${label}`);
      assert.ok(await fits(page), 'nothing is wider than the screen');
      const targets = await heights(page.locator('.ar-jobs a, .ar-actions button, label.ar-choice'));
      assert.ok(targets.every((height) => height >= 44), `every link, button and choice is a 44px target: ${targets}`);
      await press(size, card.locator('label.ar-choice', { hasText: 'LinkedIn' }));
      await press(size, card.getByRole('button', { name: 'Approve' }));
      await card.locator('.ar-done').waitFor();
      const done = await text(card.locator('.ar-done'));
      assert.match(done, /^Saved to your Saved answers\./);
      assert.ok(done.includes('Also answered: ') && done.includes(`“${HEARD[51]}” (LinkedIn)`) && done.includes(`“${HEARD[52]}” (LinkedIn)`), done);
      assert.ok(done.includes(`Not answered: “${HEARD[54]}” (Its list has no choice that says “LinkedIn”)`), done);
      const approve = sent.find((one) => one.path === `${API}/answers-to-review/approve`);
      assert.equal(approve.body.value, 'LinkedIn');
      assert.equal(approve.body.also.length, 3, 'the other wordings go with the answer');
      assert.ok(await fits(page));
    } finally { await context.close(); }
  });

  test(`${label}: How your applications went on Home says today and the last 7 days in words, folded on a phone, and stays off My jobs`, async () => {
    const sub = `hal-quality-${label}`;
    h.person(sub);
    const { page: boardPage, context: boardCtx } = await open(sub, size, `${API}/board-native`, []);
    try {
      assert.equal(await boardPage.locator('#applyQuality').count(), 0, 'quality metrics panel is kept off My jobs');
    } finally { await boardCtx.close(); }
    for (const address of [`${API}/home`]) {
      const sent = [], { page, context } = await open(sub, size, address, sent);
      try {
        const panel = page.locator('#applyQuality');
        await panel.locator('[data-aq-fold]').waitFor({ state: 'attached' });
        assert.equal(await panel.isVisible(), true, 'the panel shows');
        assert.equal(await text(panel.locator('[data-aq-fold] > summary')), 'How your applications went 4 of 70 attempts submitted in the last 7 days');
        const open = await panel.locator('[data-aq-fold]').getAttribute('open');
        assert.equal(open !== null, size !== PHONE, 'open on a computer, folded on a phone');
        if (size === PHONE) await press(size, panel.locator('[data-aq-fold] > summary'));
        assert.deepEqual(await panel.locator('[data-aq="today"] li').allInnerTexts(), [
          'Submitted: 1 of 3 attempts (33%).', 'Questions sent to you: 0.7 a job (2 questions for 3 jobs).',
          'Wrong answers the shape checks caught before they were typed: 1.', 'Chrome time: 1.1 hours a submission (1.1 hours for 1 submission).',
          'Why runs stopped: Waited for your answer to a question (1).']);
        assert.deepEqual(await panel.locator('[data-aq="week"] li').allInnerTexts(), [
          'Submitted: 4 of 70 attempts (6%).', 'Questions sent to you: 1.9 a job (87 questions for 45 jobs).',
          'Wrong answers the shape checks caught before they were typed: 7.', 'Chrome time: 2.3 hours a submission (9.1 hours for 4 submissions).',
          'Why runs stopped: Waited for your answer to a question (48); Career could not finish or move on a page (6).']);
        assert.match(await text(panel.locator('[data-aq="today"] h3')), /^Today, Mon, Nov 30$/);
        await press(size, panel.locator('.aq-days > summary'));
        assert.equal(await panel.locator('[data-aq-day]').count(), 7, 'each of the seven days');
        assert.equal(await text(panel.locator('[data-aq-day="2026-11-29"]')), 'Sun, Nov 29 3 of 67 attempts submitted · 2.0 questions a job · 6 caught · Chrome 2.7 hours a submission (8.0 hours for 3 submissions).');
        assert.equal(await text(panel.locator('[data-aq-day="2026-11-24"]')), 'Tue, Nov 24 Nothing started.');
        const targets = await heights(panel.locator('summary'));
        assert.ok(targets.every((height) => height >= 44), `every fold is a 44px target: ${targets}`);
        if (size === PHONE) {
          const [today, week] = await panel.locator('.aq-col').evaluateAll((list) => list.map((el) => el.getBoundingClientRect().top));
          assert.ok(week > today, 'today and the week one under the other on a phone');
        }
        await shot(page, `apply-quality-${label}-${address.includes('didnt') ? 'didnt' : 'saved'}`);
        assert.ok(await fits(page), 'nothing is wider than the screen');
        // The fold the person chose stays so on this browser.
        await press(size, panel.locator('[data-aq-fold] > summary'));
        const chosen = await panel.locator('[data-aq-fold]').getAttribute('open');
        // The fold's toggle event keeps the choice a moment after the press.
        await page.waitForFunction((want) => localStorage.getItem('career.applyQuality.open') === want, chosen === null ? '0' : '1');
        await page.reload({ waitUntil: 'load' });
        await page.locator('#applyQuality [data-aq-fold]').waitFor({ state: 'attached' });
        assert.equal(await page.locator('#applyQuality [data-aq-fold]').getAttribute('open'), chosen, 'kept after a reload');
      } finally { await context.close(); }
    }
  });
}
