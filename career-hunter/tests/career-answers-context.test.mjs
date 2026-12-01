/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                  | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.12 (the owner, 2026-11-29, about Lithic's "What did you get when you cracked the code?": "i can't update answers if I dont have the context of the question"; every employer here is made up): Answers to review over Career's real routes on made-up people's real stores, the kernel's ticket port stood in as a work record per ticket and its receipts and cards given in the kernel's own shapes. Proved: a question asking the result of a posting's hidden-code challenge is a check (no draft asked or shown; never answered from the record, Saved answers or the packet; Approve refused while no form waits on it; Skip still works) whose card carries the job's posting and application form links, the posting's own words ("Crack the code", its sentence and that it shows an encoded block, never the block) and that its box is the employer's list; a question 1.80.11 kept as written is a check when read, an automatic answer dropped; a normal question shows its jobs with their links and the words around it on each form, from the run's receipt and from the card a page handed in (kept for the next read), and the posting's own words where it appears in the posting; a list question shows its options and a yes-or-no one says so. Pure cases: the check words (a challenge, its result, the idioms that are none), the posting's passage, and what a box takes. Each case fails on 1.80.11.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { applyHarness } from './helpers/career-apply-fixture.mjs';

const require = createRequire(import.meta.url);
const uuid = (head, n) => head + '-0000-0000-0000-' + String(n).padStart(12, '0');
const CRACKED = 'What did you get when you cracked the code?';
/** A made-up encoded block, as a posting shows its puzzle: never drawn on the card. */
const ENCODED = 'cHJpbnQoImEgbWFkZS11cCBwdXp6bGUgZm9yIGEgbWFkZS11cCBlbXBsb3llcjogdGhlIGFuc3dlciBpcyBub3QgaGVyZSIp';
const CHALLENGE_POSTING = '<p><strong>About us</strong></p><p>Example Payments Co builds card programs for made-up banks.</p>'
  + '<p><strong>Crack the code</strong></p><p>A hidden code is tucked into this application. Find it and enter it below to continue.</p>'
  + `<div><div><div>${ENCODED}</div></div></div><h3>Benefits</h3><ul><li>Unlimited PTO</li></ul>`;
const PAYMENTS = 'https://job-boards.greenhouse.io/examplepay/jobs/5550001', PAYMENTS_FORM = 'https://job-boards.greenhouse.io/embed/job_app?for=examplepay&token=5550001';
const OFFICE = 'Tell us about your experience running an office for a growing team.';
const OFFICE_POSTING = 'Office Manager\nWhat you bring\nExperience running an office for a growing team of 40 people.\nA calm hand with vendors.';
const SITE = 'Which of our offices would you work from?', CAMERA = 'Can you keep your camera on for the whole interview?';
const SECTION = { page: 'Application', section: 'Your experience', help: 'A few sentences is plenty.' };
let h, cardIdOf, questionId, kinds, rules;
const works = [], rows = new Map();
before(async () => {
  h = await applyHarness();
  ({ cardId: cardIdOf } = require('../lib/career-apply-sync.js')); ({ questionId } = require('../lib/career-apply-answers.js'));
  kinds = require('../lib/career-answers-kinds.js'); rules = require('../lib/career-apply-record-rules.js');
  let tickets = 0;
  h.port.createTicket = async (input) => { h.port.created.push(input); return { ticketId: uuid('a9000000', ++tickets) }; };
  h.port.startTicket = async (ticketId, input) => {
    const id = uuid('b9000000', works.length + 1), task = JSON.parse(Buffer.from(input.files[0].bytes).toString('utf8'));
    works.push({ id, ticketId, task }); rows.set(id, { id, ticketId, state: 'queued', executor: 'orbit-apply-v1' });
    return { envelope: { id } };
  };
  h.port.getTicketWork = async (ticketId) => [...rows.values()].filter((row) => row.ticketId === ticketId).map(({ ticketId: _t, ...row }) => ({ ...row }));
});
after(async () => { await h?.stop(); });

const workOf = (runId) => works.filter((work) => work.task.intentId === runId).at(-1);
const set = (work, patch) => rows.set(work.id, { ...rows.get(work.id), ...patch });
const sync = (sub, runId) => h.call('POST', '/apply-runs/' + runId + '/sync', {}, sub);
const list = (sub) => h.call('GET', '/answers-to-review', null, sub);
const refresh = (sub, cards) => h.call('POST', '/answers-to-review/refresh', cards ? { cards } : {}, sub);
const latestRun = (dir, postingId) => Object.values(JSON.parse(fs.readFileSync(path.join(dir, 'apply-runs.json'), 'utf8')).runs).filter((run) => run.postingId === postingId).sort((a, b) => a.createdAt.localeCompare(b.createdAt)).at(-1);
async function approveRun(sub, postingId) {
  const review = await h.call('GET', '/apply-review/' + postingId, null, sub);
  assert.equal(review.code, 200, JSON.stringify(review.body));
  const runId = (await h.call('POST', '/apply-runs', { postingId, packetDigest: review.body.packetDigest, approved: true }, sub)).body.run.id;
  assert.equal((await h.call('POST', '/apply-runs/' + runId + '/bind', {}, sub)).code, 200);
  assert.equal((await h.call('POST', '/apply-runs/' + runId + '/start', {}, sub)).code, 200);
  return runId;
}
/** A run that paused on questions nobody answered; each as the kernel's receipt says it (about and options when given). */
async function pausedOn(sub, postingId, questions) {
  const runId = await approveRun(sub, postingId), work = workOf(runId);
  set(work, { state: 'completed' });
  h.port.accepted.set(work.id, { version: 2, intentId: runId, attempt: 1, requestDigest: work.task.requestDigest, outcome: 'paused',
    data: { reason: 'Paused: Career waited 5 minutes for you to answer its questions. Nothing was submitted. Press Go on to start again.',
      questions: questions.map(({ text, kind = 'text', ...said }) => ({ text, answer: null, from: '', keep: false, card: cardIdOf(runId, questionId(text, kind)), ...said })),
      changes: [], pictures: [], uploads: [], handBacks: [] } });
  assert.equal((await sync(sub, runId)).body.run.status, 'paused');
  return runId;
}
/** A run waiting on one question card now, and that card as the kernel's card route lists it (with the words around it). */
async function waitingOn(sub, postingId, text, kind, about) {
  const runId = await approveRun(sub, postingId), qid = questionId(text, kind);
  set(workOf(runId), { state: 'running', apply: { attempt: 1, state: 'waiting_for_you', reason: { kind: 'question', text: `Career asks you in Approvals: ${text}. Career types your answer in for you.` } } });
  assert.equal((await sync(sub, runId)).body.run.status, 'waiting');
  return { id: cardIdOf(runId, qid), run: runId, ask: { question: text, questionId: qid, options: [], slot: null, about } };
}
const all = (body) => [...body.written, ...body.plain, ...body.automatic];

test('the check words: a hidden-code challenge, a puzzle to continue and their result are checks; the idioms are not', () => {
  const check = require('../lib/career-answers-check.js');
  for (const text of [CRACKED, 'Crack the code to continue', 'What is the hidden code?', 'Enter the secret password from the posting',
    'What was the answer to the puzzle?', 'Solve the puzzle below to continue.', 'Complete the riddle to proceed', 'What is 3 + 4?', 'Please complete the captcha'])
    assert.equal(check.isCheck(text), true, text);
  for (const text of ['Tell us about a time you cracked the code on a hard problem.', 'How have you cracked the code for growth?', 'Do you write code every day?',
    'What is your favorite puzzle game?', 'Describe a challenge you faced.', 'How did you solve the challenge of scaling?', 'Have you used a secret manager?', 'When can you start?'])
    assert.equal(check.isCheck(text), false, text);
  assert.equal(kinds.kindOf(CRACKED, []), 'check', '1.80.11 read it as a written question');
  assert.equal(kinds.kindOf(CRACKED, ['31', '42', '67']), 'check', 'with its choices too');
  assert.deepEqual(rules.settle(CRACKED, ['31', '42', '67'], {}), { rule: 'never-bot-check', none: true }, 'the record never answers it');
});

test('the posting’s own words around a question, and what its answer box takes', () => {
  const context = require('../lib/career-answers-context.js');
  const found = context.passage(CRACKED, context.blocks(CHALLENGE_POSTING));
  assert.deepEqual(found, { heading: 'Crack the code', lines: ['A hidden code is tucked into this application. Find it and enter it below to continue.'], encoded: true });
  assert.deepEqual(context.passage(OFFICE, context.blocks(OFFICE_POSTING)), { heading: 'What you bring', lines: ['Experience running an office for a growing team of 40 people.'] });
  assert.equal(context.passage('When can you start?', context.blocks(OFFICE_POSTING)), null, 'a question the posting does not hold has none');
  assert.equal(context.passage('LinkedIn', context.blocks('LinkedIn\nWe love LinkedIn.')), null, 'one word of its own places nothing');
  const takes = (options, jobs, text = 'A question') => context.takes({ text, options }, jobs);
  assert.deepEqual(takes(['Yes', 'No'], []), { kind: 'yes-no', options: ['Yes', 'No'] });
  assert.deepEqual(takes(['North', 'South'], [{ field: 'select' }]), { kind: 'list', options: ['North', 'South'] });
  assert.deepEqual(takes(['North', 'South'], [{ field: 'checkbox', multiple: true }]), { kind: 'boxes', options: ['North', 'South'] });
  assert.deepEqual(takes([], [{ field: 'prompt' }]), { kind: 'list', options: [] }, 'a list whose choices Career’s records do not hold');
  assert.deepEqual([takes([], [{ field: 'date' }]), takes([], [{ field: 'text' }], 'How many years of Java do you have?')], [{ kind: 'date' }, { kind: 'number' }]);
  assert.deepEqual([takes([], [{ field: 'text' }]), takes([], [{ field: 'textarea' }]), takes([], [])], [{ kind: 'text' }, { kind: 'long' }, null]);
  assert.deepEqual(context.links({ postingUrl: PAYMENTS, formUrl: PAYMENTS_FORM }), { posting: PAYMENTS, form: PAYMENTS_FORM });
  assert.deepEqual(context.links({ postingUrl: 'javascript:alert(1)', formUrl: PAYMENTS }), { form: PAYMENTS }, 'only an http or https address is a link');
});

test('Lithic’s shape: a question asking a posting’s hidden-code result is a check with no draft, its links, the posting’s words and its list', async () => {
  const ivy = h.person('ivy-challenge'); h.job(ivy.sub, 8, { company: 'Example Payments Co', title: 'Senior Software Engineer', url: PAYMENTS, description: CHALLENGE_POSTING });
  const runId = await pausedOn(ivy.sub, 8, [{ text: CRACKED, kind: 'prompt', about: { page: 'Senior Software Engineer', section: 'Apply for this job' } }]);
  const calls = h.asyncCalls.length, shown = (await refresh(ivy.sub)).body;
  assert.equal(h.asyncCalls.length, calls, 'no draft is asked for');
  assert.deepEqual(shown.written, [], 'never listed as a written question with a draft (1.80.11 did)');
  const question = shown.plain.find((item) => item.text === CRACKED);
  assert.deepEqual([question.kind, question.draft], ['check', undefined]);
  const [job] = question.jobs;
  assert.deepEqual([job.company, job.title, job.posting, job.form], ['Example Payments Co', 'Senior Software Engineer', PAYMENTS, PAYMENTS_FORM], 'its posting and its application form');
  assert.deepEqual(job.words, { heading: 'Crack the code', lines: ['A hidden code is tucked into this application. Find it and enter it below to continue.'], encoded: true }, 'the posting’s own words');
  assert.deepEqual(job.about, { page: 'Senior Software Engineer', section: 'Apply for this job' }, 'the words around it on the form, from the run’s receipt');
  assert.ok(!JSON.stringify(shown).includes(ENCODED), 'the encoded block itself is never given to the page');
  assert.deepEqual(question.takes, { kind: 'list', options: [] }, 'its box is the employer’s list');
  const approved = await h.call('POST', '/answers-to-review/approve', { key: question.key, value: '42', how: 'own' }, ivy.sub);
  assert.deepEqual([approved.code, approved.body.code], [409, 'check_on_page'], 'only the person can do it, on the employer’s page');
  assert.equal(latestRun(ivy.dir, 8).id, runId, 'and no job goes back with an answer');
  const skipped = await h.call('POST', '/answers-to-review/skip', { key: question.key }, ivy.sub);
  assert.deepEqual([skipped.code, skipped.body.skipped.map((item) => item.key), skipped.body.count], [200, [question.key], 0], 'Skip still works');
});

test('a saved answer to a check never reaches a packet; a question kept as written by 1.80.11 is a check when read', async () => {
  const joe = h.person('joe-saved-check'); h.job(joe.sub, 8, { company: 'Example Payments Co', title: 'Senior Software Engineer', url: PAYMENTS, description: CHALLENGE_POSTING });
  const answers = require('../lib/career-apply-answers.js');
  answers.saveReviewed(joe.dir, { ids: [questionId(CRACKED, 'prompt')], text: CRACKED, value: '42', key: kinds.key(CRACKED), source: 'review', jobs: [8] });
  const review = (await h.call('GET', '/apply-review/8', null, joe.sub)).body;
  assert.equal(review.answers.some((item) => item.text === CRACKED), false, 'the packet carries no answer to it (1.80.11 carried "42")');
  await pausedOn(joe.sub, 8, [{ text: CRACKED, kind: 'prompt' }]);
  const at = new Date().toISOString(), key = kinds.key(CRACKED);
  fs.writeFileSync(path.join(joe.dir, 'answers-review.json'), JSON.stringify({ version: 1, live: [], questions: [{ key, text: CRACKED, kind: 'written', options: [], ids: [], state: 'answered',
    answer: { value: 'I found 42.', how: 'automatic', at, roles: [] }, reuse: {}, draftAsked: { at, request: 'request-0001', attempts: 1 }, firstSeen: at, lastSeen: at }] }));
  const shown = (await list(joe.sub)).body;
  assert.deepEqual([shown.written, shown.automatic.map((item) => item.key)], [[], []], 'not written, and no automatic answer');
  assert.deepEqual(shown.plain.map((item) => [item.key, item.kind, item.state]), [[key, 'check', 'open']]);
});

test('a normal question shows its jobs with their links, the words around it on each form and in the posting', async () => {
  const ann = h.person('ann-context');
  h.job(ann.sub, 8, { company: 'Sample Freight 8', title: 'Office Manager', url: 'https://job-boards.greenhouse.io/samplefreight/jobs/7770008', description: OFFICE_POSTING });
  h.job(ann.sub, 9, { company: 'Other Employer 9', title: 'Operations Lead' });
  await pausedOn(ann.sub, 8, [{ text: OFFICE, kind: 'textarea', about: SECTION }]);
  const card = await waitingOn(ann.sub, 9, OFFICE, 'textarea', { page: 'Questions', section: 'About you', group: 'Your work', help: 'Tell us in your own words.' });
  const handed = (await refresh(ann.sub, [card])).body, question = all(handed).find((item) => item.text === OFFICE);
  const job = (id) => question.jobs.find((one) => one.postingId === id);
  assert.deepEqual([job(8).posting, job(8).form], ['https://job-boards.greenhouse.io/samplefreight/jobs/7770008', 'https://job-boards.greenhouse.io/embed/job_app?for=samplefreight&token=7770008']);
  assert.deepEqual(job(8).about, SECTION, 'the form’s page, its section and the field’s help words, from the run’s receipt');
  assert.deepEqual(job(8).words, { heading: 'What you bring', lines: ['Experience running an office for a growing team of 40 people.'] }, 'the posting’s own words');
  assert.match(job(9).posting, /^https:\/\/example9\.wd1\.myworkdayjobs\.com\//);
  assert.equal(job(9).form, undefined, 'a form at the posting’s own address is one link');
  assert.deepEqual(job(9).about, { page: 'Questions', section: 'About you', group: 'Your work', help: 'Tell us in your own words.' }, 'from the card the page handed in');
  assert.deepEqual(question.takes, { kind: 'long' }, 'several lines of text');
  const again = all((await list(ann.sub)).body).find((item) => item.text === OFFICE);
  assert.deepEqual(again.jobs.find((one) => one.postingId === 9).about?.section, 'About you', 'the card’s words are kept for the next read');
});

test('a list question shows its options, and a yes-or-no question says so', async () => {
  const kim = h.person('kim-list'); h.job(kim.sub, 8, { company: 'Sample Freight 8' });
  await pausedOn(kim.sub, 8, [{ text: SITE, kind: 'select', options: ['Example City office', 'Sample Town office', 'Remote'] }, { text: CAMERA, kind: 'radio', options: ['Yes', 'No'] }]);
  const shown = all((await refresh(kim.sub)).body), site = shown.find((item) => item.text === SITE), camera = shown.find((item) => item.text === CAMERA);
  assert.deepEqual(site.options, ['Example City office', 'Sample Town office', 'Remote'], 'the choices the card listed, from the run’s receipt');
  assert.deepEqual(site.takes, { kind: 'list', options: ['Example City office', 'Sample Town office', 'Remote'] });
  assert.deepEqual(camera.takes, { kind: 'yes-no', options: ['Yes', 'No'] });
  const receipt = JSON.parse(fs.readFileSync(path.join(kim.dir, latestRun(kim.dir, 8).receiptFile), 'utf8'));
  assert.deepEqual(receipt.attempts.at(-1).questions.find((item) => item.text === SITE).options, ['Example City office', 'Sample Town office', 'Remote'], 'the receipt keeps them');
});
