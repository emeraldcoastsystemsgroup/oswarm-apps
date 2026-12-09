/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                  | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.79.0, Answers to review in Chromium at 1440x900 and 412x915, for made-up people: the shipped page (tools/career-answers-review.html), My jobs' Didn't go through and Saved answers, every Career call going to Career's real routes over HTTP on the person's real store (the drafts written by the real drafting module with fixture inference), the kernel's card routes, the person and the counts stood in. Proved: the page lists the written question with the jobs waiting on it (the one on the computer marked), Career's draft read-only with the role it drew on and Approve, Edit then Approve, Write my own, Skip; plain questions and a check with an answer box; Edit then Approve saves the edited words, the paused job goes back in Fill in several, the card waiting on the computer is answered in the person's session without Keep, and the card says so; a plain answer the same; Skip and Review again; Didn't go through opens with Answers to review and its count, the tab carries "N to review" and the waiting job leads with Answer the question; Saved answers has Answer written questions without my review, off, which saves on with Undo; a person with nothing waiting reads Nothing to review. Every button is a 44px target (48px, full width on a phone) and nothing is wider than the screen.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Career 1.79.3 (Roger's Chainguard Greenhouse run, 2026-11-27): a code card the kernel raised after Career's Submit shows under Codes a site sent you with the kernel's own words and a one-line box the browser may fill from a message; Enter code gives that card the typed code with keep false, says the kernel's sentence, and the code card never reaches Career's refresh; a card raised after the page opened shows by itself.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.4: Saved answers lists Text messages about my applications and Employers may contact me about other roles (Not chosen, Yes, No) and WhatsApp (Not chosen, I use WhatsApp, I don't use WhatsApp), each note saying what Not chosen does; chosen and saved with Save answers they are kept as sms_consent, contact_consent and whatsapp and drawn back after a reload, each a 44px target with nothing wider than the screen, at 1440x900 and 412x915. Red on 1.80.3 (no such answers).
 * 4 | maintainer@emeraldcoastsystemsgroup.com | The employer limit on Answers to review (the owner, 2026-11-29: his answer to one question put three jobs at one employer back while a fourth there was applied, his limit 2; employers renamed): with one job applied at a made-up employer and two there paused on the start date, the person's Approve says one job went back in Fill in several and, for the other, Not put back with the jobs that fill the limit (the one sent and the one put back first), at 1440x900 and 412x915. Red on 1.80.5, which put both back.
 * 5 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.7: Saved answers lists Sexual orientation (Ask me each time, Heterosexual/Straight, Gay or Lesbian, Bisexual, Another orientation, Prefer not to say), Transgender (Ask me each time, No, Yes, Prefer not to say) and Pronouns (Ask me each time, He/him, She/her, They/them, Prefer not to say); every self-identification answer starts at Ask me each time, ends with Prefer not to say, says what Blank and Prefer not to say do, and none offers Decline on the form; chosen and saved they are kept as sexual_orientation, transgender and pronouns and drawn back after a reload, each a 44px target with nothing wider than the screen, at 1440x900 and 412x915. Red on 1.80.5 (no such answers; blank declined).
 * 6 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.7: Saved answers lists Website and GitHub, open boxes whose notes say what Blank does; typed and saved they are kept as website and github and drawn back after a reload, each a 44px target with nothing wider than the screen, at 1440x900 and 412x915. Red on 1.80.6 (no such boxes).
 * 8 | maintainer@emeraldcoastsystemsgroup.com | Career 1.82.1: Failed replaces the mixed global `Answers to review` banner with per-job `Answer N questions` buttons opening `#careerJobQuestionsDialog` strictly for that single job's unique questions + `Save & submit again`, and selecting errored jobs in Prepared Table opens `Answer 1 question` -> single-job dialog -> `Save & submit again`.
 * 7 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.12 (the owner, 2026-11-29: "i can't update answers if I dont have the context of the question"; employers made up), at 1440x900 and 412x915: each question card has What this question is about, open on a computer and folded under the question on a phone until tapped: the answer box (One choice from the employer's list, Several lines of text, One choice from a list of 3 with its choices), each job's Job posting and Application form links (their own tabs), where the question sits on the form with the field's help words, and the posting's own words in a quote (Crack the code and its sentence, saying the posting shows an encoded block, never drawing it). A question asking a posting's hidden-code result is named a check: it says only the person can do it on the employer's page, has Open the application form and Skip and no box or Approve, and Skip sets it aside. Every summary, link and button is a 44px target and nothing is wider than the screen; an answer under Answered automatically keeps its fold closed until opened. Red on 1.80.11 (the hidden-code question was a written one with a draft; no card had any context).
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { playwright, tools, ORIGIN, PHONE, DESKTOP } from './helpers/ux-page.mjs';
import { applyHarness, packageRoot } from './helpers/career-apply-fixture.mjs';

const require = createRequire(import.meta.url);
const Database = require(require.resolve('better-sqlite3', { paths: [process.env.STORE_CI_TOOLCHAIN || join(packageRoot, '..', 'scripts/toolchain')] }));
const API = '/api/career-hunter';
const uuid = (head, n) => head + '-0000-0000-0000-' + String(n).padStart(12, '0');
const python = process.env.JOBHUNTER_PYTHON || 'python3';
const WRITTEN = 'Tell us about your experience running an office for a growing team.';
const START = 'When can you start?', CHECK = 'What is 3 + 4?';
const ASKS = (...questions) => `Career asks you in Approvals: ${questions.join(' / ')}. Career types your answer in for you.`;
const DRAFT = 'As Office Manager at Example Freight Co I ran the front office for 40 people. I kept the office running for the whole team every day.';
const DRAFT_PY = 'import json,os\nfrom unittest.mock import patch\nfrom jobhunter import enrich, written_answers\n'
  + 'with patch.object(enrich,"complete",return_value=os.environ["FIXTURE_ANSWER"]):\n print(json.dumps(written_answers.run(os.environ["CH_ANSWER_DRAFTS"])))';
/** Where a reviewer can look at the page: the screenshots stay out of the repository. */
const SHOTS = process.env.CAREER_REVIEW_SHOTS || '';
const PLATFORM = process.env.OSHAL_KERNEL_PLATFORM || '';
let browser, h, cardIdOf, questionId;
const works = [], rows = new Map(), kernel = new Map(), refreshed = [];
before(async () => {
  browser = await playwright().chromium.launch({ headless: true });
  h = await applyHarness();
  ({ cardId: cardIdOf } = require('../lib/career-apply-sync.js')); ({ questionId } = require('../lib/career-apply-answers.js'));
  let tickets = 0;
  h.port.createTicket = async (input) => { h.port.created.push(input); return { ticketId: uuid('a8000000', ++tickets) }; };
  h.port.startTicket = async (ticketId, input) => {
    const id = uuid('b8000000', works.length + 1), task = JSON.parse(Buffer.from(input.files[0].bytes).toString('utf8'));
    works.push({ id, ticketId, task }); rows.set(id, { id, ticketId, state: 'queued', executor: 'orbit-apply-v1' });
    return { envelope: { id } };
  };
  h.port.getTicketWork = async (ticketId) => [...rows.values()].filter((row) => row.ticketId === ticketId).map(({ ticketId: _t, ...row }) => ({ ...row }));
  h.engineAsync = ({ sub, dir, paths, extra }) => {
    const out = spawnSync(python, ['-c', DRAFT_PY], { cwd: packageRoot, encoding: 'utf8', timeout: 60000,
      env: { ...process.env, PYTHONPATH: join(packageRoot, 'engine'), JOBHUNTER_MULTIUSER: '1', OSHAL_USER_SUB: sub, JOBHUNTER_DATA: dir, JOBHUNTER_CORPUS_DB: paths.corpusDb,
        JOBHUNTER_USER_DB: paths.userDb, JOBHUNTER_CAREER_DB: join(dir, 'career_db.json'), ...extra, FIXTURE_ANSWER: JSON.stringify({ answer: DRAFT, evidence: ['R1'] }) } });
    assert.equal(out.status, 0, out.stderr);
    return { started: true };
  };
});
after(async () => { await browser?.close(); await h?.stop(); });

const workOf = (runId) => works.filter((work) => work.task.intentId === runId).at(-1);
const set = (work, patch) => rows.set(work.id, { ...rows.get(work.id), ...patch });
const sync = (sub, runId) => h.call('POST', '/apply-runs/' + runId + '/sync', {}, sub);
async function approveRun(sub, postingId) {
  const review = await h.call('GET', '/apply-review/' + postingId, null, sub);
  const runId = (await h.call('POST', '/apply-runs', { postingId, packetDigest: review.body.packetDigest, approved: true }, sub)).body.run.id;
  await h.call('POST', '/apply-runs/' + runId + '/bind', {}, sub); await h.call('POST', '/apply-runs/' + runId + '/start', {}, sub);
  return runId;
}
/** A run waiting on its cards now; the kernel's card route lists them for the person's own session. */
async function waiting(sub, postingId, ...questions) {
  const runId = await approveRun(sub, postingId);
  set(workOf(runId), { state: 'running', apply: { attempt: 1, state: 'waiting_for_you', reason: { kind: 'question', text: ASKS(...questions) } } });
  await sync(sub, runId);
  const list = kernel.get(sub) || [];
  for (const text of questions) {
    const id = questionId(text, 'textarea');
    list.push({ id: cardIdOf(runId, id), app: 'career-hunter', appName: 'Career', run: runId, ask: { question: text, questionId: id, options: [], slot: null }, answered: null });
  }
  kernel.set(sub, list);
  return runId;
}
async function paused(sub, postingId, text) {
  const runId = await approveRun(sub, postingId), work = workOf(runId);
  set(work, { state: 'completed' });
  h.port.accepted.set(work.id, { version: 2, intentId: runId, attempt: 1, requestDigest: work.task.requestDigest, outcome: 'paused',
    data: { reason: 'Paused: Career waited 30 minutes for you to answer its question. Nothing was submitted. Press Go on to start again.',
      questions: [{ text, answer: null, from: '', keep: false, card: cardIdOf(runId, questionId(text, 'textarea')) }], changes: [], pictures: [], uploads: [], handBacks: [] } });
  await sync(sub, runId);
  return runId;
}
/** A made-up person: job 7 waits on its written question on the computer, job 8 paused on it, job 9 paused on a start date, job 10 waits on a check. */
async function person(sub) {
  const someone = h.person(sub);
  for (const id of [8, 9, 10]) h.job(sub, id, { company: 'Sample Freight ' + id });
  await waiting(sub, 7, WRITTEN); await paused(sub, 8, WRITTEN); await paused(sub, 9, START); await waiting(sub, 10, CHECK);
  return someone;
}
const real = /^\/api\/career-hunter\/(answers-to-review|didnt-go-through|apply-review|apply-runs|apply-batch|saved-answers)(\/|$|\?)/;
async function open(sub, size, address) {
  const context = await browser.newContext({ ...size, locale: 'en-US', timezoneId: 'UTC' });
  await context.route('**/*', async (route) => {
    const req = route.request(), url = new URL(req.url()), p = url.pathname, json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (url.origin !== ORIGIN) return route.abort();
    if (p === `${API}/answers-to-review-ui`) return route.fulfill({ status: 200, contentType: 'text/html', body: readFileSync(join(tools, 'career-answers-review.html')) });
    if (p === `${API}/saved-answers-ui`) return route.fulfill({ status: 200, contentType: 'text/html', body: readFileSync(join(tools, 'career-saved-answers.html')) });
    if (p === `${API}/board-native` && url.searchParams.has('application')) return route.fulfill({ status: 200, contentType: 'text/html', body: readFileSync(join(tools, 'career-application.html')) });
    if (p === `${API}/board-native`) return route.fulfill({ status: 200, contentType: 'text/html', body: readFileSync(join(tools, 'career-job-lists.html')) });
    const asset = p.match(/^\/api\/career-hunter\/static\/([\w.-]+)$/);
    if (asset && existsSync(join(tools, asset[1]))) return route.fulfill({ status: 200, contentType: asset[1].endsWith('.css') ? 'text/css' : 'application/javascript', body: readFileSync(join(tools, asset[1])) });
    if (p === `${API}/answers-to-review/refresh`) refreshed.push(JSON.parse(req.postData() || '{}'));
    if (real.test(p + url.search)) {
      const answer = await fetch(h.origin + p + url.search, { method: req.method(), headers: { 'content-type': 'application/json', 'x-test-person': sub }, body: req.postData() || undefined });
      return route.fulfill({ status: answer.status, contentType: answer.headers.get('content-type') || 'application/json', body: Buffer.from(await answer.arrayBuffer()) });
    }
    const shared = p.match(/^\/shared\/ui\/(css|js)\/([\w.-]+)$/);
    if (shared && PLATFORM && existsSync(join(PLATFORM, 'src/shared/ui', shared[1], shared[2]))) return route.fulfill({ status: 200, contentType: shared[1] === 'css' ? 'text/css' : 'application/javascript', body: readFileSync(join(PLATFORM, 'src/shared/ui', shared[1], shared[2])) });
    if (/^\/(shared|cockpit|ui)\//.test(p)) return route.fulfill({ status: 200, contentType: p.endsWith('.css') ? 'text/css' : 'application/javascript', body: '' });
    if (p === '/api/apply/cards') return json({ cards: (kernel.get(sub) || []).filter((card) => !card.answered), kept: [] });
    const answered = p.match(/^\/api\/apply\/cards\/([\w-]+)\/answer$/);
    if (answered) { const card = (kernel.get(sub) || []).find((one) => one.id === answered[1]); if (!card || req.headers()['x-oshal-apply-card'] !== '1') return json({ error: 'no such card' }, 404); card.answered = JSON.parse(req.postData()); return json({ status: 200, result: { said: 'Answered.' } }); }
    if (p === '/api/auth/user') return json({ authenticated: true, sub, tenant: 'tenant-1', principal_id: sub });
    if (p === '/api/guest/session') return json({ guest: false });
    if (p === `${API}/jobs/stats`) return json({ saved: 0, byStatus: [] });
    if (p === `${API}/jobs`) {
      const jobs = [8, 9].map((id) => ({ id, company: `Sample Freight ${id}`, title: 'Office Manager', location: 'Remote', remote: 1, workplaceType: 'remote', status: 'generated', favorite: true, has_resume: 1, has_cover: 1, active: 1, ai_fit_score: 88, failedApply: true, failedReason: 'Paused: waiting for your answer.' }));
      return json({ jobs, exhausted: true, exclusions: [], home: { known: true, label: 'Springfield, IL', radiusMiles: 50, line: '', settingsUrl: `${API}/settings` } });
    }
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

/** The page as it opens: the count, the switch's line, the written card with its draft, the plain cards, the layout. */
async function listed(page, size, label) {
  const written = page.locator('[data-ar-section="written"][data-ar-kind="written"]');
  await written.locator('textarea[readonly]').waitFor();
  assert.equal(await page.title(), 'Answers to review');
  assert.equal(await text(page.locator('#arCount')), '3', 'three questions wait');
  assert.match(await text(page.locator('#arMode')), /^Written questions wait for your review\./);
  assert.equal(await text(written.locator('.ar-q')), WRITTEN);
  assert.deepEqual((await written.locator('.ar-jobs a').evaluateAll((list) => list.map((el) => el.textContent))).map((one) => one.replace(/\s+/g, ' ').trim()).sort(),
    ['Example Freight Co · Office Manager On your computer now', 'Sample Freight 8 · Office Manager']);
  assert.equal(await written.locator('textarea').inputValue(), DRAFT, 'Career’s draft, read-only');
  assert.equal(await text(written.locator('[data-ar-from]')), 'Drawn from: Office Manager at Example Freight Co');
  assert.deepEqual(await written.locator('.ar-actions button').allInnerTexts(), ['Approve', 'Edit then Approve', 'Write my own', 'Skip']);
  const plain = page.locator('[data-ar-section="plain"]');
  assert.deepEqual((await plain.locator('.ar-q').allInnerTexts()).sort(), [CHECK, START]);
  assert.equal(await page.locator('[data-ar-section="plain"][data-ar-kind="check"] .ar-kind').innerText(), 'A check that you are a person');
  await shot(page, `answers-review-${label}`);
  const targets = await heights(page.locator('.ar-actions button, .ar-jobs a, .back a'));
  assert.ok(targets.every((height) => height >= 44), `every link and button is a 44px target: ${targets}`);
  if (size === PHONE) {
    const widths = await written.locator('.ar-actions button').evaluateAll((list) => list.map((el) => Math.round(el.getBoundingClientRect().width)));
    const inner = await written.evaluate((el) => Math.round(el.clientWidth - 28));
    assert.ok(widths.every((width) => width >= inner - 2), `full-width buttons on a phone: ${widths} of ${inner}`);
    assert.ok((await heights(written.locator('.ar-actions button'))).every((height) => height >= 48));
  }
  assert.ok(await fits(page), 'nothing is wider than the screen');
}
/** Edit then Approve on the written card: the edited words are kept, the paused job goes back, the card on the computer is answered. */
async function approvedWritten(page, size, sub, rowan) {
  const written = page.locator('[data-ar-section="written"][data-ar-kind="written"]'), edited = DRAFT + ' I also trained two new coordinators.';
  await press(size, written.getByRole('button', { name: 'Edit then Approve' }));
  const box = written.locator('textarea');
  assert.equal(await box.getAttribute('readonly'), null, 'the draft opens for editing');
  assert.deepEqual(await written.locator('.ar-actions button').allInnerTexts(), ['Approve', 'Cancel']);
  await box.fill(edited);
  await press(size, written.getByRole('button', { name: 'Approve' }));
  await written.locator('.ar-done').waitFor();
  const said = await text(written.locator('.ar-done'));
  assert.match(said, /^Saved to your Saved answers\./);
  assert.match(said, /1 job went back in Fill in several: Sample Freight 8 · Office Manager\./);
  assert.match(said, /Career gave your answer to the form waiting on your computer\./);
  const card = (kernel.get(sub) || []).find((one) => one.ask.question === WRITTEN);
  assert.deepEqual(card.answered, { answer: edited, keep: false }, 'the card on the computer is answered, without Keep');
  const saved = JSON.parse(readFileSync(join(rowan.dir, 'apply_profile.json'), 'utf8')).answers.find((item) => item.text === WRITTEN);
  assert.equal(saved.value, edited);
  assert.deepEqual(JSON.parse(readFileSync(join(rowan.dir, 'apply-batch.json'), 'utf8')).entries.map((entry) => entry.postingId), [8]);
}
/** A plain answer is kept and its job goes back; a check is skipped and reviewed again. */
async function answeredPlain(page, size) {
  const plain = page.locator('[data-ar-section="plain"]'), start = plain.filter({ hasText: START });
  await start.locator('textarea').fill('Two weeks after an offer.');
  await press(size, start.getByRole('button', { name: 'Approve' }));
  await start.locator('.ar-done').waitFor();
  assert.match(await text(start.locator('.ar-done')), /^Saved to your Saved answers\. 1 job went back in Fill in several: Sample Freight 9 · Office Manager\./);
  await press(size, plain.filter({ hasText: CHECK }).getByRole('button', { name: 'Skip' }));
  await page.locator('#skippedSection').waitFor({ state: 'visible' });
  assert.equal(await text(page.locator('#skippedSection summary')), 'Skipped (1)');
  await press(size, page.locator('#skippedSection summary'));
  await press(size, page.locator('#skipped').getByRole('button', { name: 'Review again' }));
  await plain.filter({ hasText: CHECK }).locator('textarea').waitFor();
  assert.ok(await fits(page));
}

/** A run waiting on one card with the employer's listed choices; the kernel's card route lists it for the person's own session. */
async function waitingOn(sub, postingId, text, kind, options) {
  const runId = await approveRun(sub, postingId), id = questionId(text, kind);
  set(workOf(runId), { state: 'running', apply: { attempt: 1, state: 'waiting_for_you', reason: { kind: 'question', text: ASKS(text) } } });
  await sync(sub, runId);
  kernel.set(sub, [...(kernel.get(sub) || []), { id: cardIdOf(runId, id), app: 'career-hunter', appName: 'Career', run: runId, ask: { question: text, questionId: id, options, slot: null }, answered: null }]);
  return runId;
}
const COUNTRY = 'What country are you based in?', RELATIVES = 'Do you have any relatives currently working for Sample Freight 8?';
/** A made-up person whose record answers some of their jobs' questions: job 7 waits on its country card, job 8 paused on relatives and a start date. */
async function recordPerson(sub) {
  const someone = h.person(sub);
  h.job(sub, 8, { company: 'Sample Freight 8' });
  const page = (await h.call('GET', '/saved-answers', null, sub)).body;
  assert.equal((await h.call('POST', '/saved-answers', { revision: page.revision, standing: { relativesAtEmployer: 'No' } }, sub)).code, 200);
  await waitingOn(sub, 7, COUNTRY, 'radio', ['Canada', 'United States', 'Mexico']);
  const runId = await approveRun(sub, 8), work = workOf(runId);
  set(work, { state: 'completed' });
  h.port.accepted.set(work.id, { version: 2, intentId: runId, attempt: 1, requestDigest: work.task.requestDigest, outcome: 'paused',
    data: { reason: 'Paused: Career waited 30 minutes for you to answer its questions. Nothing was submitted. Press Go on to start again.',
      questions: [[RELATIVES, 'radio'], [START, 'text']].map(([text, kind]) => ({ text, answer: null, from: '', keep: false, card: cardIdOf(runId, questionId(text, kind)) })),
      changes: [], pictures: [], uploads: [], handBacks: [] } });
  await sync(sub, runId);
  return someone;
}

for (const [label, size] of [['computer', DESKTOP], ['phone', PHONE]]) {
  test(`${label}: what the record answers is under Answered automatically, its card answered; only the start date waits, and Change answer offers the employer's choices`, async () => {
    const sub = `tess-record-${label}`, tess = await recordPerson(sub);
    const { page, context } = await open(sub, size, `${API}/answers-to-review-ui`);
    try {
      const country = page.locator('[data-ar-section="automatic"]').filter({ hasText: COUNTRY });
      await country.waitFor();
      await page.waitForFunction(() => /^1 question waits for you, holding up 1 job\./.test(document.getElementById('status')?.textContent || ''));
      assert.equal(await text(page.locator('#arCount')), '1', 'only the start date is hers to answer');
      assert.deepEqual(await page.locator('[data-ar-section="plain"] .ar-q').allInnerTexts(), [START]);
      assert.equal(await text(country.locator('[data-ar-used]')), 'United States');
      assert.equal(await text(country.locator('.ar-tags')), 'From your record For 1 job', 'never "Only you can answer" for an answer Career gave');
      assert.equal(await country.locator('details[data-ar-about]').getAttribute('open'), null, 'an answer Career gave keeps what it is about folded (1.80.12)');
      assert.match(await text(country.locator('[data-ar-source]')), /^Career answered this from your record\./);
      const relatives = page.locator('[data-ar-section="automatic"]').filter({ hasText: RELATIVES });
      assert.equal(await text(relatives.locator('[data-ar-used]')), 'No', 'her standing answer Relatives working at the employer');
      const card = (kernel.get(sub) || []).find((one) => one.ask.question === COUNTRY);
      for (let tries = 0; tries < 50 && !card.answered; tries += 1) await page.waitForTimeout(100);
      assert.deepEqual(card.answered, { option: 1, keep: false }, 'the card on her computer takes the record’s answer, in her own session, without Keep');
      await shot(page, `answers-review-record-${label}`);
      await press(size, country.getByRole('button', { name: 'Change answer' }));
      const choices = country.locator('input[type=radio]');
      assert.deepEqual(await choices.evaluateAll((list) => list.map((el) => [el.value, el.checked])), [['Canada', false], ['United States', true], ['Mexico', false]]);
      await press(size, country.locator('label.ar-choice', { hasText: 'Canada' }));
      await press(size, country.getByRole('button', { name: 'Approve' }));
      await country.locator('.ar-done').waitFor();
      assert.match(await text(country.locator('.ar-done')), /^Saved to your Saved answers\./);
      const saved = JSON.parse(readFileSync(join(tess.dir, 'apply_profile.json'), 'utf8')).answers.find((item) => item.text === COUNTRY);
      assert.equal(saved.value, 'Canada', 'her own choice, exactly as the employer wrote it');
      const targets = await heights(page.locator('.ar-actions button, label.ar-choice'));
      assert.ok(targets.every((height) => height >= 44), `every button and choice is a 44px target: ${targets}`);
      assert.ok(await fits(page), 'nothing is wider than the screen');
    } finally { await context.close(); }
  });

  test(`${label}: Saved answers lists Relatives working at the employer and Three or more consecutive days off planned, closed to No and Yes`, async () => {
    const sub = `tess-standing-${label}`, tess = h.person(sub);
    const { page, context } = await open(sub, size, `${API}/saved-answers-ui`);
    try {
      const relatives = page.getByLabel('Relatives working at the employer'), off = page.getByLabel('Three or more consecutive days off planned');
      await relatives.waitFor();
      for (const select of [relatives, off]) assert.deepEqual(await select.locator('option').allInnerTexts(), ['Ask me each time', 'No', 'Yes']);
      await relatives.selectOption('No'); await off.selectOption('Yes');
      await press(size, page.getByRole('button', { name: 'Save answers' }));
      await page.locator('#saved', { hasText: 'Saved.' }).waitFor();
      const file = JSON.parse(readFileSync(join(tess.dir, 'apply_profile.json'), 'utf8'));
      assert.deepEqual([file.relatives_at_employer, file.planned_time_off], ['No', 'Yes']);
      assert.ok((await heights(page.locator('#relativesAtEmployer, #plannedTimeOff'))).every((height) => height >= 44));
      assert.ok(await fits(page));
    } finally { await context.close(); }
  });

  test(`${label}: Saved answers lists Text messages about my applications, Employers may contact me about other roles and WhatsApp, each closed to its choices and saved`, async () => {
    const sub = `tess-contact-${label}`, tess = h.person(sub);
    const { page, context } = await open(sub, size, `${API}/saved-answers-ui`);
    try {
      const texts = page.getByLabel('Text messages about my applications'), other = page.getByLabel('Employers may contact me about other roles'), app = page.locator('#whatsapp');
      await texts.waitFor();
      for (const select of [texts, other]) assert.deepEqual(await select.locator('option').allInnerTexts(), ['Not chosen', 'Yes', 'No']);
      assert.deepEqual(await app.locator('option').allInnerTexts(), ['Not chosen', 'I use WhatsApp', 'I don’t use WhatsApp']);
      assert.equal(await page.locator('label[for=whatsapp]').evaluate((el) => el.firstChild.textContent.trim()), 'WhatsApp', 'its label says WhatsApp');
      for (const id of ['smsConsent', 'contactConsent']) assert.match(await text(page.locator(`label[for=${id}] .note`)), /Not chosen: Career never answers it for you, and asks you when the form requires it\.$/, id + ' says what Not chosen does (1.80.7: never a No chosen for her)');
      assert.match(await text(page.locator('label[for=whatsapp] .note')), /^I don’t use WhatsApp: Career answers No to “Can we contact you on WhatsApp\?”/);
      assert.deepEqual([await texts.inputValue(), await other.inputValue(), await app.inputValue()], ['', '', ''], 'not chosen until she chooses');
      await texts.selectOption('Yes'); await other.selectOption('Yes'); await app.selectOption("I don't use WhatsApp");
      await press(size, page.getByRole('button', { name: 'Save answers' }));
      await page.locator('#saved', { hasText: 'Saved.' }).waitFor();
      const file = JSON.parse(readFileSync(join(tess.dir, 'apply_profile.json'), 'utf8'));
      assert.deepEqual([file.sms_consent, file.contact_consent, file.whatsapp], ['Yes', 'Yes', "I don't use WhatsApp"]);
      await page.reload({ waitUntil: 'load' });
      await page.locator('#standing:not([hidden])').waitFor();
      assert.deepEqual([await texts.inputValue(), await other.inputValue(), await app.inputValue()], ['Yes', 'Yes', "I don't use WhatsApp"], 'drawn back as saved');
      await shot(page, `saved-answers-contact-${label}`);
      assert.ok((await heights(page.locator('#smsConsent, #contactConsent, #whatsapp'))).every((height) => height >= 44));
      assert.ok(await fits(page));
    } finally { await context.close(); }
  });

  test(`${label}: Saved answers lists Sexual orientation, Transgender and Pronouns beside the other self-identification answers, each blank by default with Prefer not to say a choice`, async () => {
    const sub = `uma-selfid-${label}`, uma = h.person(sub);
    const { page, context } = await open(sub, size, `${API}/saved-answers-ui`);
    try {
      const orientation = page.locator('#sexualOrientation'), trans = page.locator('#transgender'), pronouns = page.locator('#pronouns');
      await orientation.waitFor();
      for (const [id, name] of [['sexualOrientation', 'Sexual orientation'], ['transgender', 'Transgender'], ['pronouns', 'Pronouns']])
        assert.equal(await page.locator(`label[for=${id}]`).evaluate((el) => el.firstChild.textContent.trim()), name, `its label says ${name}`);
      assert.deepEqual(await orientation.locator('option').allInnerTexts(), ['Ask me each time', 'Heterosexual/Straight', 'Gay or Lesbian', 'Bisexual', 'Another orientation', 'Prefer not to say']);
      assert.deepEqual(await trans.locator('option').allInnerTexts(), ['Ask me each time', 'No', 'Yes', 'Prefer not to say']);
      assert.deepEqual(await pronouns.locator('option').allInnerTexts(), ['Ask me each time', 'He/him', 'She/her', 'They/them', 'Prefer not to say']);
      for (const id of ['veteranStatus', 'disabilityStatus', 'gender', 'hispanicLatino', 'race', 'sexualOrientation', 'transgender', 'pronouns']) {
        const options = await page.locator(`#${id} option`).allInnerTexts();
        assert.deepEqual([options[0], options.at(-1)], ['Ask me each time', 'Prefer not to say'], id + ': blank asks, and declining is a choice');
        assert.match(await text(page.locator(`label[for=${id}] .note`)), /Blank: Career never answers it for you, and asks you when the form requires it\. Prefer not to say: Career picks the form’s own choice for not saying\.$/, id + ' says what Blank and Prefer not to say do');
      }
      assert.equal(await page.getByText('Decline on the form').count(), 0, 'no choice declines for the person');
      assert.deepEqual([await orientation.inputValue(), await trans.inputValue(), await pronouns.inputValue()], ['', '', ''], 'not chosen until she chooses');
      await orientation.selectOption('Bisexual'); await trans.selectOption('Prefer not to say'); await pronouns.selectOption('They/them');
      await press(size, page.getByRole('button', { name: 'Save answers' }));
      await page.locator('#saved', { hasText: 'Saved.' }).waitFor();
      const file = JSON.parse(readFileSync(join(uma.dir, 'apply_profile.json'), 'utf8'));
      assert.deepEqual([file.sexual_orientation, file.transgender, file.pronouns], ['Bisexual', 'Prefer not to say', 'They/them']);
      await page.reload({ waitUntil: 'load' });
      await page.locator('#standing:not([hidden])').waitFor();
      assert.deepEqual([await orientation.inputValue(), await trans.inputValue(), await pronouns.inputValue()], ['Bisexual', 'Prefer not to say', 'They/them'], 'drawn back as saved');
      await shot(page, `saved-answers-selfid-${label}`);
      assert.ok((await heights(page.locator('#sexualOrientation, #transgender, #pronouns'))).every((height) => height >= 44));
      assert.ok(await fits(page));
    } finally { await context.close(); }
  });

  test(`${label}: Saved answers lists Website and GitHub, open boxes in the person's own words, saved and drawn back`, async () => {
    const sub = `vic-links-${label}`, vic = h.person(sub);
    const { page, context } = await open(sub, size, `${API}/saved-answers-ui`);
    try {
      const site = page.locator('#website'), hub = page.locator('#github');
      await site.waitFor();
      for (const [id, name] of [['website', 'Website'], ['github', 'GitHub']]) {
        assert.equal(await page.locator(`label[for=${id}]`).evaluate((el) => el.firstChild.textContent.trim()), name, `its label says ${name}`);
        assert.match(await text(page.locator(`label[for=${id}] .note`)), /Blank: only the one your résumé record holds, if any; otherwise Career asks you when the form requires it\.$/, id + ' says what Blank does');
      }
      assert.deepEqual([await site.inputValue(), await hub.inputValue()], ['', ''], 'empty until she types');
      await site.fill('vic.example.test'); await hub.fill('https://github.com/vic-example');
      await press(size, page.getByRole('button', { name: 'Save answers' }));
      await page.locator('#saved', { hasText: 'Saved.' }).waitFor();
      const file = JSON.parse(readFileSync(join(vic.dir, 'apply_profile.json'), 'utf8'));
      assert.deepEqual([file.website, file.github], ['vic.example.test', 'https://github.com/vic-example']);
      await page.reload({ waitUntil: 'load' });
      await page.locator('#standing:not([hidden])').waitFor();
      assert.deepEqual([await site.inputValue(), await hub.inputValue()], ['vic.example.test', 'https://github.com/vic-example'], 'drawn back as saved');
      assert.ok((await heights(page.locator('#website, #github'))).every((height) => height >= 44));
      assert.ok(await fits(page));
    } finally { await context.close(); }
  });

  test(`${label}: Answers to review lists each question with its jobs and Career’s draft, and Approve saves it and puts the jobs back`, async () => {
    const sub = `rowan-review-${label}`, rowan = await person(sub);
    const { page, context } = await open(sub, size, `${API}/answers-to-review-ui`);
    try {
      await listed(page, size, label);
      await approvedWritten(page, size, sub, rowan);
      await answeredPlain(page, size);
    } finally { await context.close(); }
  });

  test(`${label}: Approve says which job went back and, for one past its employer’s limit, Not put back with the jobs that fill it`, async () => {
    const sub = `lia-limit-${label}`, lia = h.person(sub), jobs = [[1101, 'Senior Software Engineer'], [1102, 'Office Lead'], [1103, 'Office Clerk']];
    for (const [id, title] of jobs) h.job(sub, id, { company: 'Example Data', title });
    // One employer's postings share its one company row, as Career's sources store them.
    const corpus = new Database(require('../routes/career-user-store.js').userPaths(sub).corpusDb);
    try { for (const [id] of jobs) corpus.prepare("UPDATE postings_corpus SET company_id=(SELECT id FROM companies WHERE name='Example Data') WHERE id=?").run(id); } finally { corpus.close(); }
    lia.mark(1101, 'applied');
    await paused(sub, 1102, START); await paused(sub, 1103, START);
    const { page, context } = await open(sub, size, `${API}/answers-to-review-ui`);
    try {
      const start = page.locator('[data-ar-section="plain"]').filter({ hasText: START });
      await start.locator('textarea').fill('Two weeks after an offer.');
      await press(size, start.getByRole('button', { name: 'Approve' }));
      await start.locator('.ar-done').waitFor();
      const said = await text(start.locator('.ar-done'));
      assert.match(said, /^Saved to your Saved answers\. 1 job went back in Fill in several: Example Data · Office Lead\./);
      assert.match(said, /Not put back: Example Data · Office Clerk \(Career applies to at most 2 jobs at Example Data, and these fill it: Senior Software Engineer \(sent\), Office Lead \(put back first\)\)\.$/);
      assert.ok(await fits(page), 'nothing is wider than the screen');
    } finally { await context.close(); }
  });

  test(`${label}: Failed and Prepared Table open strictly the selected job’s unique questions in place and Save & submit again re-queues that job`, async () => {
    const sub = `rowan-didnt-${label}`, rowan = await person(sub);
    const { page, context } = await open(sub, size, `${API}/board-native?view=didnt-go-through`);
    try {
      await page.waitForFunction(() => /3 to review/.test(document.querySelector('a[role=tab][data-stage="didnt-go-through"]')?.textContent || ''));
      assert.equal(await page.locator('.dg-review').count(), 0, 'no overwhelming mixed all-questions banner on Failed');
      const row = page.locator('[data-dg-row="8"]');
      await row.waitFor();
      assert.deepEqual(await row.locator('.row-actions .btn').allInnerTexts(), ['Answer 1 question', 'Go on', 'Open the job', 'Open req', 'Mark as submitted']);
      assert.match(await row.locator('.row-actions .btn').first().getAttribute('class'), /\bprimary\b/);
      assert.equal(await row.locator('.row-actions .btn.primary').count(), 1, 'one filled button');
      assert.match(await text(row.locator('.dg-next')), new RegExp('^What to do next Press Answer 1 question to answer “' + WRITTEN.replace(/[.?]/g, '\\$&') + '” for this job and submit again\\.'));
      await shot(page, `didnt-go-through-${label}`);
      assert.ok((await heights(row.locator('.dg-answer-btn'))).every((height) => height >= 44));
      assert.ok(await fits(page));

      await press(size, row.getByRole('button', { name: 'Answer 1 question' }));
      const dlg = page.locator('#careerJobQuestionsDialog');
      await dlg.locator('[data-jq-text]').waitFor();
      assert.equal(await text(dlg.locator('#arJobSheetTitle')), 'Sample Freight 8 · Office Manager');
      assert.deepEqual(await dlg.locator('.ar-jq-q').allInnerTexts(), [WRITTEN], 'shows ONLY Sample Freight 8’s unique question, never job 9 or job 10');
      assert.equal(await dlg.locator('[data-jq-text]').inputValue(), DRAFT, 'pre-filled with Career’s draft for immediate 1-click edit/submit');
      assert.ok((await heights(dlg.locator('.ar-jq-foot button'))).every((height) => height >= 44));
      assert.ok(await fits(page));
      await press(size, dlg.getByRole('button', { name: 'Cancel' }));
      await dlg.waitFor({ state: 'detached' });
    } finally { await context.close(); }

    const prep = await open(sub, size, `${API}/board-native?view=queue`);
    try {
      await press(size, prep.page.getByRole('tab', { name: 'Table' }));
      const item9 = prep.page.locator('[data-id="9"]');
      await item9.waitFor();
      await press(size, item9.locator('input[data-select="9"]'));
      await prep.page.locator('#bulkBar').getByText('1 selected').waitFor();
      const askBulk = prep.page.locator('#bulkBar button[data-bulk="answerQuestions"]');
      assert.equal(await text(askBulk), 'Answer 1 question');
      await press(size, askBulk);
      const dlg = prep.page.locator('#careerJobQuestionsDialog');
      await dlg.locator('[data-jq-text]').waitFor();
      assert.equal(await text(dlg.locator('#arJobSheetTitle')), 'Sample Freight 9 · Office Manager');
      assert.deepEqual(await dlg.locator('.ar-jq-q').allInnerTexts(), [START], 'selecting job 9 in Prepared opens strictly job 9’s unique question');
      await dlg.locator('[data-jq-text]').fill('Two weeks after an offer.');
      await press(size, dlg.getByRole('button', { name: 'Save & submit again' }));
      await dlg.waitFor({ state: 'detached' });
      const batchEntries = JSON.parse(readFileSync(join(rowan.dir, 'apply-batch.json'), 'utf8')).entries.map((e) => e.postingId);
      assert.ok(batchEntries.includes(9), 'Save & submit again saves the answer and queues job 9 right back to submit');
      assert.ok(await fits(prep.page));
    } finally { await prep.context.close(); }
  });

  test(`${label}: a job's page says when the job waits on a question only the person can answer, with per-job Answer & submit again`, async () => {
    const sub = `rowan-job-${label}`;
    await person(sub);
    const { page, context } = await open(sub, size, `${API}/board-native?view=queue&application=8`);
    try {
      const note = page.locator('#answersReviewNote');
      await note.waitFor({ state: 'visible' });
      assert.equal(await text(note.locator('p').first()), `This job is waiting for your answer to a question only you can answer: “${WRITTEN}”.`);
      assert.equal(await text(note.locator('button[data-ar-job-sheet="8"]')), 'Answer 1 question & submit again');
      assert.equal(await note.getByRole('link', { name: 'Answers to review' }).getAttribute('href'), `${API}/answers-to-review-ui?postingId=8`);
      assert.ok((await heights(note.locator('.btn'))).every((height) => height >= 44));
      assert.ok(await fits(page));
    } finally { await context.close(); }
    const other = await open(sub, size, `${API}/board-native?view=queue&application=7`);
    try {
      await other.page.locator('#answersReviewNote').waitFor({ state: 'visible' });
      const quiet = await open(`${sub}-none`, size, `${API}/board-native?view=queue&application=7`);
      try { await quiet.page.waitForTimeout(500); assert.equal(await quiet.page.locator('#answersReviewNote').isVisible(), false, 'a job waiting on nothing has no line'); }
      finally { await quiet.context.close(); }
    } finally { await other.context.close(); }
  });

  test(`${label}: Saved answers has Answer written questions without my review, off, saved on with Undo; nothing waiting reads Nothing to review`, async () => {
    const sub = `rowan-switch-${label}`;
    h.person(sub);
    const { page, context } = await open(sub, size, `${API}/saved-answers-ui`);
    try {
      const toggle = page.getByRole('switch', { name: /Answer written questions without my review/ });
      await toggle.waitFor();
      assert.equal(await toggle.isChecked(), false, 'off by default');
      await press(size, toggle);
      await page.locator('#writtenSaved', { hasText: 'Saved.' }).waitFor();
      assert.equal(await toggle.isChecked(), true);
      assert.equal(await page.locator('#writtenUndo').isVisible(), true, 'Undo');
      await shot(page, `saved-answers-${label}`);
      assert.ok(await fits(page));
      await page.goto(`${ORIGIN}${API}/answers-to-review-ui`, { waitUntil: 'load' });
      await page.locator('#empty').waitFor({ state: 'visible' });
      assert.equal(await text(page.locator('#empty h2')), 'Nothing to review');
      assert.match(await text(page.locator('#arMode')), /^Career answers written questions without your review\./);
      assert.ok(await fits(page));
    } finally { await context.close(); }
  });
}

for (const [label, size] of [['computer', DESKTOP], ['phone', PHONE]]) {
  test(`${label}: a code a site sent after Career’s Submit is typed on its card here, given to the kernel once and kept nowhere`, async () => {
    const sub = `rowan-code-${label}`, rowan = h.person(sub), runId = await approveRun(sub, 7);
    set(workOf(runId), { state: 'running', apply: { attempt: 1, state: 'waiting_for_you', reason: { kind: 'code', text: 'The site asks for a code it sent you.' } } });
    await sync(sub, runId);
    const words = 'Example Freight Co emailed you a security code. Type it here. Career enters it in the Chrome window it opened for this application (Example Freight Co, Office Manager) and presses Submit application once.';
    const code = { id: 'apply-' + 'c1'.repeat(16), app: 'career-hunter', appName: 'Career', run: runId, answered: null,
      ask: { lead: 'Career on job-apply-pc asks:', question: words, questionId: 'code:' + 'c1'.repeat(32), options: [], slot: null, keep: null, code: true } };
    kernel.set(sub, []);
    const { page, context } = await open(sub, size, `${API}/answers-to-review-ui`);
    try {
      // Raised after the page opened: it shows by itself.
      kernel.set(sub, [code]);
      const shown = page.locator('[data-ar-code]');
      await shown.waitFor({ timeout: 15000 });
      assert.equal(await page.locator('#codeSection').isVisible(), true);
      assert.equal(await text(shown.locator('.ar-q')), words, 'the kernel’s own words');
      const box = shown.locator('input[data-ar-code-box]');
      assert.deepEqual([await box.getAttribute('autocomplete'), await box.getAttribute('type')], ['one-time-code', 'text']);
      assert.equal(await shown.locator('textarea, [data-ar-keep], input[type=checkbox]').count(), 0, 'no Keep and no text area');
      await press(size, shown.getByRole('button', { name: 'Enter code' }));
      assert.equal(await text(shown.locator('.ar-said')), 'Type the code first.', 'nothing is sent without a code');
      assert.equal(code.answered, null);
      await box.fill('K7Q2 M9XD');
      await press(size, shown.getByRole('button', { name: 'Enter code' }));
      await page.waitForFunction(() => document.querySelector('[data-ar-code]')?.hasAttribute('data-done'));
      assert.deepEqual(code.answered, { answer: 'K7Q2 M9XD', keep: false }, 'its own card, never kept');
      assert.equal(await box.inputValue(), '', 'the box no longer holds it');
      assert.ok(refreshed.every((body) => !(body.cards || []).some((card) => card.ask?.code)), 'a code card never reaches Career');
      assert.equal(JSON.stringify(refreshed).includes('K7Q2'), false);
      await shot(page, `answers-review-code-${label}`);
      assert.ok((await heights(shown.locator('.ar-actions button'))).every((height) => height >= 44));
      assert.ok(await fits(page), 'nothing is wider than the screen');
      const stored = readdirSync(rowan.dir).filter((name) => name.endsWith('.json')).map((name) => readFileSync(join(rowan.dir, name), 'utf8')).join('');
      assert.equal(stored.includes('K7Q2'), false, 'nothing of the code is in the person’s store');
    } finally { await context.close(); }
  });
}

const CRACKED = 'What did you get when you cracked the code?', SITE = 'Which of our offices would you work from?';
/** A made-up encoded block, as a posting shows its puzzle: never drawn on the page. */
const ENCODED = 'cHJpbnQoImEgbWFkZS11cCBwdXp6bGUgZm9yIGEgbWFkZS11cCBlbXBsb3llcjogdGhlIGFuc3dlciBpcyBub3QgaGVyZSIp';
const CHALLENGE_POSTING = '<p><strong>About us</strong></p><p>Example Payments Co builds card programs for made-up banks.</p>'
  + '<p><strong>Crack the code</strong></p><p>A hidden code is tucked into this application. Find it and enter it below to continue.</p>'
  + `<div><div>${ENCODED}</div></div><h3>Benefits</h3><ul><li>Unlimited PTO</li></ul>`;
const OFFICE_POSTING = 'Office Manager\nWhat you bring\nExperience running an office for a growing team of 40 people.\nA calm hand with vendors.';
const PAYMENTS = 'https://job-boards.greenhouse.io/examplepay/jobs/5550001', PAYMENTS_FORM = 'https://job-boards.greenhouse.io/embed/job_app?for=examplepay&token=5550001';
/** A run that paused on questions nobody answered, each as the kernel's receipt says it (about and options). */
async function pausedWith(sub, postingId, questions) {
  const runId = await approveRun(sub, postingId), work = workOf(runId);
  set(work, { state: 'completed' });
  h.port.accepted.set(work.id, { version: 2, intentId: runId, attempt: 1, requestDigest: work.task.requestDigest, outcome: 'paused',
    data: { reason: 'Paused: Career waited 5 minutes for you to answer its questions. Nothing was submitted. Press Go on to start again.',
      questions: questions.map(({ text, kind, ...said }) => ({ text, answer: null, from: '', keep: false, card: cardIdOf(runId, questionId(text, kind)), ...said })),
      changes: [], pictures: [], uploads: [], handBacks: [] } });
  await sync(sub, runId);
}
/** A made-up person: job 8 stopped on its posting's hidden-code challenge, job 9 on a written question its form says more of, job 10 on a list. */
async function contextPerson(sub) {
  h.person(sub);
  h.job(sub, 8, { company: 'Example Payments Co', title: 'Senior Software Engineer', url: PAYMENTS, description: CHALLENGE_POSTING });
  h.job(sub, 9, { company: 'Sample Freight 9', title: 'Office Manager', description: OFFICE_POSTING });
  h.job(sub, 10, { company: 'Other Employer 10' });
  await pausedWith(sub, 8, [{ text: CRACKED, kind: 'prompt' }]);
  await pausedWith(sub, 9, [{ text: WRITTEN, kind: 'textarea', about: { page: 'Application', section: 'Your experience', help: 'A few sentences is plenty.' } }]);
  await pausedWith(sub, 10, [{ text: SITE, kind: 'select', options: ['Example City office', 'Sample Town office', 'Remote'] }]);
}
/** A card's fold: open on a computer, folded under the question on a phone until tapped. */
async function unfolded(page, size, card) {
  const fold = card.locator('details[data-ar-about]');
  if (size === PHONE) {
    assert.equal(await fold.getAttribute('open'), null, 'folded under the question on a phone');
    await press(size, fold.locator('summary'));
    await page.waitForFunction((element) => element.open, await fold.elementHandle());
  }
  assert.notEqual(await fold.getAttribute('open'), null, 'open');
  return fold;
}
/** The hidden-code check: named a check, only the person's to do on the employer's page, its links, the posting's words and its list. */
async function namedCheck(page, size) {
  const card = page.locator('[data-ar-section="plain"][data-ar-kind="check"]').filter({ hasText: CRACKED });
  await unfolded(page, size, card);
  assert.equal(await text(card.locator('.ar-kind')), 'A check that you are a person');
  assert.match(await text(card.locator('[data-ar-check]')), /^This checks that a person is applying, so only you can do it, on the employer’s page\. Career never answers it/);
  assert.equal(await card.locator('textarea, input[type=radio], button[data-ar-act="approve-plain"]').count(), 0, 'no box and no Approve');
  const open = card.locator('[data-ar-open-form]');
  assert.deepEqual([await text(open), await open.getAttribute('href'), await open.getAttribute('target')], ['Open the application form', PAYMENTS_FORM, '_blank']);
  assert.deepEqual(await card.locator('.ar-actions button').allInnerTexts(), ['Skip']);
  assert.deepEqual([await card.locator('a[data-ar-posting]').getAttribute('href'), await card.locator('a[data-ar-form]').getAttribute('href')], [PAYMENTS, PAYMENTS_FORM]);
  assert.equal(await text(card.locator('[data-ar-posting-words]')), 'Crack the code A hidden code is tucked into this application. Find it and enter it below to continue. The posting shows an encoded block here.');
  assert.equal(await text(card.locator('[data-ar-takes]')), 'The answer box takes: One choice from the employer’s list. Its choices are on the employer’s form.');
  assert.equal((await page.content()).includes(ENCODED), false, 'the encoded block is never drawn');
  return card;
}
/** The written question with its form's words and the posting's, and the list question with its choices. */
async function saidAround(page, size) {
  const written = page.locator('[data-ar-section="written"]').filter({ hasText: WRITTEN });
  await unfolded(page, size, written);
  assert.equal(await text(written.locator('[data-ar-where]')), 'On the form: Application › Your experience');
  assert.equal(await text(written.locator('[data-ar-help]')), 'A few sentences is plenty.');
  assert.equal(await text(written.locator('[data-ar-posting-words]')), 'What you bring Experience running an office for a growing team of 40 people.');
  assert.equal(await text(written.locator('[data-ar-takes]')), 'The answer box takes: Several lines of text');
  const site = page.locator('[data-ar-section="plain"]').filter({ hasText: SITE });
  await unfolded(page, size, site);
  assert.equal(await text(site.locator('[data-ar-takes]')), 'The answer box takes: One choice from a list of 3: Example City office · Sample Town office · Remote');
}

for (const [label, size] of [['computer', DESKTOP], ['phone', PHONE]]) {
  test(`${label}: each question says what it is about, and a posting’s hidden-code question is named a check only the person can do`, async () => {
    const sub = `uma-context-${label}`;
    await contextPerson(sub);
    const { page, context } = await open(sub, size, `${API}/answers-to-review-ui`);
    try {
      await page.locator('[data-ar-section="written"] textarea[readonly]').waitFor();
      const check = await namedCheck(page, size);
      await saidAround(page, size);
      await shot(page, `answers-review-context-${label}`);
      const targets = await heights(page.locator('details[data-ar-about] > summary, .ar-links a, .ar-actions button, .ar-actions a'));
      assert.ok(targets.every((height) => height >= 44), `every summary, link and button is a 44px target: ${targets}`);
      assert.ok(await fits(page), 'nothing is wider than the screen');
      await press(size, check.getByRole('button', { name: 'Skip' }));
      await page.locator('#skippedSection').waitFor({ state: 'visible' });
      assert.equal(await text(page.locator('#skippedSection summary')), 'Skipped (1)', 'Skip still works');
    } finally { await context.close(); }
  });
}
