/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                  | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.81.0: Chromium Playwright browser test at 1440x900 and 390x844 proving Item A (dropdown & choice questions: verbatim options, preselected grounded proposal with 1-line reason, ungrounded dropdown with none preselected, multi-select checkboxes sending {options:[...]}, searchable filter for >8 options, general canonical heading with form-wording note, saving to general bucket settling differently-worded question on reload, zero console/page errors, zero horizontal overflow). Made-up data only.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { playwright, tools, ORIGIN } from './helpers/ux-page.mjs';
import { applyHarness } from './helpers/career-apply-fixture.mjs';

const require = createRequire(import.meta.url);
const API = '/api/career-hunter';
const uuid = (head, n) => head + '-0000-0000-0000-' + String(n).padStart(12, '0');
const VIEWPORTS = [
  ['desktop', { viewport: { width: 1440, height: 900 } }],
  ['phone', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }],
];
const REAL = /^\/api\/career-hunter\/(answers-to-review|apply-review|apply-runs|apply-batch|saved-answers)(\/|$|\?)/;

const Q_GROUNDED = 'At Globex, how comfortable are you running a front office?';
const OPTS_GROUNDED = ['Very comfortable', 'Somewhat comfortable', 'Not comfortable'];
const Q_UNGROUNDED = 'Which ergonomic desk setup do you prefer?';
const OPTS_UNGROUNDED = ['Standing desk', 'Sitting desk', 'Dual monitor arm', 'Laptop stand'];
const Q_MULTI = 'Which cloud certifications do you currently hold?';
const OPTS_MULTI = ['Example Cloud Architect', 'Sample Security Admin', 'Demo Data Engineer', 'None of the above'];
const Q_LONG = 'Which regional hub is closest to you?';
const OPTS_LONG = ['North Hub', 'South Hub', 'East Hub', 'West Hub', 'Central Hub', 'Mountain Hub', 'Coastal Hub', 'Lakeside Hub', 'Valley Hub', 'Harbor Hub'];
const Q_RELOC_1 = 'Are you willing to relocate for this role at Globex?';
const Q_RELOC_2 = 'Are you willing to relocate for this role at Northstar?';
const OPTS_YN = ['Yes', 'No'];

let browser, h, cardIdOf, questionId, analysisLib, bucketLib;
const works = [], rows = new Map(), kernel = new Map();

before(async () => {
  browser = await playwright().chromium.launch({ headless: true });
  h = await applyHarness();
  ({ cardId: cardIdOf } = require('../lib/career-apply-sync.js'));
  ({ questionId } = require('../lib/career-apply-answers.js'));
  analysisLib = require('../lib/career-answers-analysis.js');
  bucketLib = require('../lib/career-answers-bucket.js');
  let tickets = 0;
  h.port.createTicket = async (input) => { h.port.created.push(input); return { ticketId: uuid('aa000000', ++tickets) }; };
  h.port.startTicket = async (ticketId, input) => {
    const id = uuid('ba000000', works.length + 1), task = JSON.parse(Buffer.from(input.files[0].bytes).toString('utf8'));
    works.push({ id, ticketId, task }); rows.set(id, { id, ticketId, state: 'queued', executor: 'orbit-apply-v1' });
    return { envelope: { id } };
  };
  h.port.getTicketWork = async (ticketId) => [...rows.values()].filter((row) => row.ticketId === ticketId).map(({ ticketId: _t, ...row }) => ({ ...row }));
  h.engineAsync = () => ({ started: false });
});
after(async () => { await browser?.close(); await h?.stop(); });

async function pausedWith(sub, postingId, questions) {
  const review = await h.call('GET', '/apply-review/' + postingId, null, sub);
  const runId = (await h.call('POST', '/apply-runs', { postingId, packetDigest: review.body.packetDigest, approved: true }, sub)).body.run.id;
  await h.call('POST', `/apply-runs/${runId}/bind`, {}, sub);
  await h.call('POST', `/apply-runs/${runId}/start`, {}, sub);
  const work = works.filter((one) => one.task.intentId === runId).at(-1);
  rows.set(work.id, { ...rows.get(work.id), state: 'completed' });
  h.port.accepted.set(work.id, {
    version: 2, intentId: runId, attempt: 1, requestDigest: work.task.requestDigest, outcome: 'paused',
    data: {
      reason: 'Paused. Nothing was submitted.', changes: [], pictures: [], uploads: [], handBacks: [],
      questions: questions.map((q) => ({
        text: q.text, answer: null, from: '', keep: false,
        card: cardIdOf(runId, questionId(q.text, q.kind || 'select')),
        options: q.options || [], ...(q.multiple ? { multiple: true } : {}),
      })),
    },
  });
  await h.call('POST', `/apply-runs/${runId}/sync`, {}, sub);
  return runId;
}

async function waitingMulti(sub, postingId, text, options) {
  const review = await h.call('GET', '/apply-review/' + postingId, null, sub);
  const runId = (await h.call('POST', '/apply-runs', { postingId, packetDigest: review.body.packetDigest, approved: true }, sub)).body.run.id;
  await h.call('POST', `/apply-runs/${runId}/bind`, {}, sub);
  await h.call('POST', `/apply-runs/${runId}/start`, {}, sub);
  const work = works.filter((one) => one.task.intentId === runId).at(-1);
  rows.set(work.id, { ...rows.get(work.id), state: 'running', apply: { attempt: 1, state: 'waiting_for_you', reason: { kind: 'question', text: `Career asks you in Approvals: ${text}. Career types your answer in for you.` } } });
  await h.call('POST', `/apply-runs/${runId}/sync`, {}, sub);
  const qid = questionId(text, 'checkbox');
  const card = { id: cardIdOf(runId, qid), app: 'career-hunter', appName: 'Career', run: runId, ask: { question: text, questionId: qid, options, multiple: true, slot: null }, answered: null };
  kernel.set(sub, [...(kernel.get(sub) || []), card]);
  return card;
}

async function openPage(sub, size) {
  const context = await browser.newContext({ ...size, locale: 'en-US', timezoneId: 'UTC' });
  const errors = [];
  await context.route('**/*', async (route) => {
    const req = route.request(), url = new URL(req.url()), p = url.pathname;
    if (url.origin !== ORIGIN) return route.abort();
    if (p === `${API}/answers-to-review-ui`) return route.fulfill({ status: 200, contentType: 'text/html', body: fs.readFileSync(join(tools, 'career-answers-review.html')) });
    const asset = p.match(/^\/api\/career-hunter\/static\/([\w.-]+)$/);
    if (asset && fs.existsSync(join(tools, asset[1]))) {
      return route.fulfill({ status: 200, contentType: asset[1].endsWith('.css') ? 'text/css' : 'application/javascript', body: fs.readFileSync(join(tools, asset[1])) });
    }
    if (REAL.test(p + url.search)) {
      const answer = await fetch(h.origin + p + url.search, { method: req.method(), headers: { 'content-type': 'application/json', 'x-test-person': sub }, body: req.postData() || undefined });
      return route.fulfill({ status: answer.status, contentType: answer.headers.get('content-type') || 'application/json', body: Buffer.from(await answer.arrayBuffer()) });
    }
    if (p === '/api/apply/cards') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ cards: (kernel.get(sub) || []).filter((c) => !c.answered), kept: [] }) });
    const ans = p.match(/^\/api\/apply\/cards\/([\w-]+)\/answer$/);
    if (ans) {
      const card = (kernel.get(sub) || []).find((c) => c.id === ans[1]);
      if (card) card.answered = JSON.parse(req.postData() || '{}');
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) });
    }
    if (/^\/(shared|cockpit|ui)\//.test(p)) return route.fulfill({ status: 200, contentType: p.endsWith('.css') ? 'text/css' : 'application/javascript', body: '' });
    return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
  });
  const page = await context.newPage();
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push('console: ' + msg.text()); });
  page.on('pageerror', (err) => errors.push('pageerror: ' + err.message));
  await page.goto(`${ORIGIN}${API}/answers-to-review-ui`, { waitUntil: 'load' });
  return { page, context, errors };
}

for (const [label, size] of VIEWPORTS) {
  test(`${label} (${size.viewport.width}x${size.viewport.height}): dropdown options verbatim, grounded proposal preselected, ungrounded none preselected, multi-select, long filter, bucket settle on reload`, async () => {
    const sub = `riley-dropdowns-${label}`, riley = h.person(sub);
    h.job(sub, 8, { company: 'Globex' });
    h.job(sub, 9, { company: 'Globex Cloud' });
    h.job(sub, 10, { company: 'Northstar' });

    // Seed a verified answer-analysis.json inference for Q_GROUNDED using the fixture's exact record digest
    const recordPerson = require('../lib/career-apply-record-person.js');
    const answersLib = require('../lib/career-apply-answers.js');
    const db = JSON.parse(fs.readFileSync(join(riley.dir, 'career_db.json'), 'utf8'));
    const savedState = answersLib.read(riley.dir);
    const person = recordPerson.view({ profile: { city: 'Springfield', state: 'Illinois', stateAbbrev: 'IL', country: 'United States' }, standing: savedState.standing, saved: [], attest: {}, careerDb: db, posting: { id: 8, company: 'Globex', title: 'Office Manager', location: 'Remote', remote: 1 } });
    const lines = analysisLib.linesOf(person, db, []);
    const workLine = lines.record.find((l) => l.text.includes('Ran the front office'));
    const analysisKey = analysisLib.keyOf(Q_GROUNDED, 'Globex');
    fs.writeFileSync(join(riley.dir, analysisLib.RESULTS), JSON.stringify({
      version: 1,
      results: {
        [analysisKey]: {
          basis: 'inference',
          answer: 'Very comfortable',
          quotes: [{ line: workLine.id, text: 'Ran the front office for 40 people.' }],
          reasoning: 'Office Manager role ran the front office for 40 people.',
          digest: lines.digest,
        },
      },
    }), { mode: 0o600 });

    await pausedWith(sub, 8, [
      { text: Q_GROUNDED, kind: 'select', options: OPTS_GROUNDED },
      { text: Q_UNGROUNDED, kind: 'select', options: OPTS_UNGROUNDED },
      { text: Q_LONG, kind: 'select', options: OPTS_LONG },
      { text: Q_RELOC_1, kind: 'select', options: OPTS_YN },
    ]);
    const multiCard = await waitingMulti(sub, 9, Q_MULTI, OPTS_MULTI);

    const { page, context, errors } = await openPage(sub, size);
    try {
      await page.waitForSelector('[data-ar-section="plain"]');
      // Wait for initial refresh to settle and render multi-select card too
      await page.locator('[data-ar-section="plain"]', { hasText: Q_MULTI }).waitFor();

      // 1. Grounded proposal card: canonical heading + form wording + all verbatim options + preselected proposal + 1-line reason
      const grounded = page.locator('[data-ar-section="plain"]', { hasText: 'front office' });
      assert.ok(await grounded.locator('[data-ar-form-wording]').isVisible(), 'form wording shown when canonical strips employer');
      const groundedStates = await grounded.locator('input[type=radio]').evaluateAll((els) => els.map((el) => [el.value, el.checked]));
      assert.deepEqual(groundedStates, [['Very comfortable', true], ['Somewhat comfortable', false], ['Not comfortable', false]], 'grounded proposal is preselected');
      assert.match(await grounded.locator('[data-ar-proposal]').innerText(), /Proposed:.*Very comfortable.*front office for 40 people/);

      // 2. Ungrounded dropdown: ALL options verbatim, NONE preselected, no proposal banner
      const ungrounded = page.locator('[data-ar-section="plain"]', { hasText: Q_UNGROUNDED });
      const ungroundedStates = await ungrounded.locator('input[type=radio]').evaluateAll((els) => els.map((el) => [el.value, el.checked]));
      assert.deepEqual(ungroundedStates, OPTS_UNGROUNDED.map((o) => [o, false]), 'ungrounded dropdown has NONE preselected');
      assert.equal(await ungrounded.locator('[data-ar-proposal]').count(), 0);

      // 3. Searchable long dropdown (>8 options): filter input present & filters live without losing options
      const longCard = page.locator('[data-ar-section="plain"]', { hasText: Q_LONG });
      assert.equal(await longCard.locator('input[type=radio]').count(), OPTS_LONG.length, 'all 10 options rendered');
      const filter = longCard.locator('[data-ar-filter]');
      assert.ok(await filter.isVisible(), 'searchable filter input rendered for >8 options');
      await filter.fill('Harbor');
      const visibleAfterFilter = await longCard.locator('label.ar-choice:not([hidden])').allInnerTexts();
      assert.deepEqual(visibleAfterFilter, ['Harbor Hub']);
      await filter.fill('');
      assert.equal(await longCard.locator('label.ar-choice:not([hidden])').count(), OPTS_LONG.length);

      // 4. Multi-select checkboxes: pick two, Approve, live card receives { options: [0, 2], keep: false }
      const multi = page.locator('[data-ar-section="plain"]', { hasText: Q_MULTI });
      assert.equal(await multi.locator('input[type=checkbox]').count(), OPTS_MULTI.length);
      await multi.locator('label.ar-choice', { hasText: 'Example Cloud Architect' }).click();
      await multi.locator('label.ar-choice', { hasText: 'Demo Data Engineer' }).click();
      await multi.getByRole('button', { name: 'Approve' }).click();
      await multi.locator('.ar-done').waitFor();
      for (let i = 0; i < 30 && !multiCard.answered; i += 1) await page.waitForTimeout(50);
      assert.deepEqual(multiCard.answered, { options: [0, 2], keep: false }, 'multi-select kernel card receives {options:[0,2]}');

      // 5. Pick relocation answer -> saved in general answer bucket -> differently-worded relocation question settles on reload!
      const reloc = page.locator('[data-ar-section="plain"]', { hasText: 'Are you willing to relocate for a role?' });
      await reloc.locator('label.ar-choice', { hasText: 'No' }).click();
      await reloc.getByRole('button', { name: 'Approve' }).click();
      await reloc.locator('.ar-done').waitFor();
      assert.ok(bucketLib.read(riley.dir).some((b) => b.meaning === 'relocation' && b.answer === 'No'), 'saved in answer-bucket.json');

      // Pause job 10 on a differently-worded relocation question and reload page
      await pausedWith(sub, 10, [{ text: Q_RELOC_2, kind: 'select', options: OPTS_YN }]);
      await page.reload({ waitUntil: 'load' });
      await page.waitForSelector('[data-ar-section="automatic"]');
      assert.equal(await page.locator('[data-ar-section="plain"]', { hasText: 'relocate' }).count(), 0, 'differently-worded relocation question settled by general bucket on reload');
      assert.ok(await page.locator('[data-ar-section="automatic"]', { hasText: Q_RELOC_2 }).count() >= 1);

      // 6. Zero console/page errors and zero horizontal overflow
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
      assert.equal(overflow, false, `zero horizontal overflow at ${size.viewport.width}x${size.viewport.height}`);
      assert.deepEqual(errors, [], `zero console/page errors: ${errors.join('; ')}`);
    } finally { await context.close(); }
  });
}
