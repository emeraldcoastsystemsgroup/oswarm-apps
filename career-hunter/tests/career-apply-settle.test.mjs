/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                  | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.8 (the owner, 2026-11-28, Zone 5 Technologies' four questions his record answers): POST /apply-settle over Career's real routes on made-up people's real stores, with the kernel's ticket port stood in at the harness boundary as a scripted work record. Proved: the kernel's own run of a person's approved application, being filled in now, is answered from that person's own record and Saved answers with each card's exact option words or the words for a box and the rule that gave them (the US citizen, sponsorship, how they heard and LinkedIn questions, word for word as Zone 5's Greenhouse form asks them), and each answer is listed under Answers to review's Answered automatically, from the record, and kept in the question bank for the next approval; a fact the record does not hold, a check that a person is human, a month card and a question past the card's closed shape are none; what the person never gave is never answered (self-identification with no standing answer, a written answer approved only for another job); the person's own answer in Saved answers comes before the record's, and one they gave in Answers to review keeps their decision there; the questions kept stay at most 200, those answered from the record going first; and the route answers only the kernel's own run of the person's own run being filled in now, of that attempt, job and card: a browser, another kind of kernel call, no person, another person's run, a run paused or stopped, another attempt, another job and a card of another run get nothing. Nothing logged holds an answer. Red on 1.80.7: there was no such route.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.13 (Coinbase's Greenhouse form, 2026-11-29 and 30: its Employment block's boxes waited on cards): the kernel's card of a box of one block of a repeated section, with its entry (the section's words, the block's place, how many blocks, the block's boxes) and its question id scoped to the block, as kernel PR #452 sends it. Proved on the made-up Dana's real store: Greenhouse's Employment boxes of three blocks are answered from her roles in the same places, most recent first (the company, the title, a month list's option for a recorded month, the year, Current role ticked for her current job), never from her saved answer to "Start date month" given elsewhere; a year alone leaves its month to her, her current job's end date is hers, a fifth block is hers in every box, and nothing of these is kept in Answers to review or the question bank. A required box of a block that is neither Employment nor Education takes the record's rules as before, one the page does not require is none, and an entry out of its shape refuses the card. Red on 1.80.12: every card with an entry was refused as out of its shape.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.15 (the quality plan of 2026-11-30, item 2: 13 cards reached the owner only because another Career run held his store when the form asked): the route reads only and writes nothing, so the kernel asks it as a read and it answers while a document run holds the store. Proved on the made-up Dana's store made read-only, as the kernel's read mounts a person's published files: Zone 5's four questions are answered and nothing is written (1.80.13 kept each answer before giving it, so on read-only files every card failed and was raised for her). What it kept before is kept when Career reads the run's end: the attempt's record says each card the record answered (from: record:<rule>), and the sync lists them under Answered automatically and in the question bank, once.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { applyHarness } from './helpers/career-apply-fixture.mjs';

const require = createRequire(import.meta.url);
// Career's modules are read once the harness has set up the package's own module names (@/shared/logger).
let runs, answersLib, kinds, settle, review, bank, cardId;
const CITIZEN = 'Our contracts with the United States Department of Defense require that all Zone 5 Technologies employees are US Citizens- are you currently a US Citizen?';
const SPONSOR = 'Will you now or in the future require sponsorship from Zone 5 Technologies for employment (e.g, H-1B visa)?';
const HEARD = 'How did you hear about Zone 5 Technologies?';
const LINKEDIN = 'LinkedIn Profile';
const SOURCES = ['LinkedIn', 'Indeed', 'Glassdoor', 'Zone 5 Website', 'Employee Referral'];
let h;
before(async () => {
  h = await applyHarness();
  runs = require('../lib/career-apply-runs'); answersLib = require('../lib/career-apply-answers'); kinds = require('../lib/career-answers-kinds');
  settle = require('../lib/career-apply-settle'); review = require('../lib/career-answers-review'); bank = require('../lib/career-apply-question-bank');
  ({ cardId } = require('../lib/career-apply-sync'));
});
after(async () => { await h?.stop(); });

/** A made-up person with standing answers and one approved, started run of job 7: the kernel is filling it in now. */
async function started(sub, standing = { workAuthorization: 'Yes', sponsorship: 'No', citizenship: 'United States' }) {
  const dana = h.person(sub);
  const read = (await h.call('GET', '/saved-answers', null, sub)).body;
  assert.equal((await h.call('POST', '/saved-answers', { revision: read.revision, standing }, sub)).code, 200);
  const review0 = await h.call('GET', '/apply-review/7', null, sub);
  const approved = await h.call('POST', '/apply-runs', { postingId: 7, packetDigest: review0.body.packetDigest, approved: true }, sub);
  assert.equal(approved.code, 200, JSON.stringify(approved.body));
  const id = approved.body.run.id;
  assert.equal((await h.call('POST', `/apply-runs/${id}/bind`, {}, sub)).code, 200);
  assert.equal((await h.call('POST', `/apply-runs/${id}/start`, {}, sub)).code, 200);
  return { ...dana, sub, id };
}
/** The kernel's request for one card of this run, as apply_card_settle.rs builds it. */
function asking(run, question, { kind = 'select', options = [], slot = null, attempt = 1, postingId = 7, card } = {}) {
  const questionId = answersLib.questionId(question, kind);
  return { intentId: run.id, attempt, postingId, submissionId: '1d6f1d33-3a43-4b8e-bd57-0d7cf3e2b001',
    card: { id: card || cardId(run.id, questionId), question, questionId, kind, options, multiple: false, required: true, slot } };
}
/** The kernel's own run's call of the route (its mark, the person's session); `headers` replaces what it sends. */
async function post(body, headers) {
  const sent = await fetch(h.origin + '/api/career-hunter/apply-settle', { method: 'POST',
    headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  return { code: sent.status, body: await sent.json().catch(() => null), cache: sent.headers.get('cache-control') };
}
const asRun = (run) => ({ 'x-test-person': run.sub, 'x-oshal-trigger': 'apply-run' });

/** @description Every file of a store, with its bytes' digest, to prove nothing was written. @param {string} dir @returns {string[]} */
function filesOf(dir) {
  const out = [];
  for (const name of fs.readdirSync(dir, { recursive: true })) {
    const file = path.join(dir, String(name));
    if (fs.statSync(file).isFile()) out.push(String(name) + ' ' + crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'));
  }
  return out.sort();
}
/** @description Make a store read-only or writable again, as the kernel's read mounts a person's published files. */
function readOnly(dir, on) {
  for (const name of ['', ...fs.readdirSync(dir, { recursive: true }).map(String)]) {
    const file = path.join(dir, name), stat = fs.statSync(file);
    fs.chmodSync(file, stat.isDirectory() ? (on ? 0o500 : 0o700) : (on ? 0o400 : 0o600));
  }
}
/** @description End the run's attempt as the kernel records it: paused, each card the record answered marked from: record:<rule>. */
async function endWith(run, cards) {
  const saved = runs.get(run.dir, run.id), workId = saved.attempts.at(-1).workId, input = runs.snapshot(run.dir, run.id, 1);
  h.port.rows.push({ id: workId, state: 'completed', executor: 'orbit-apply-v1' });
  h.port.accepted.set(workId, { version: 2, intentId: run.id, attempt: 1, requestDigest: input.requestDigest, outcome: 'paused',
    data: { reason: 'Paused: Career waited for you. Nothing was submitted.', changes: [], pictures: [], uploads: [], handBacks: [],
      questions: cards.map(([question, shape, value, rule]) => ({ text: question, answer: value, from: 'record:' + rule, keep: false,
        card: cardId(run.id, answersLib.questionId(question, shape.kind || 'select')), page: 'Apply' })) } });
  return h.call('POST', `/apply-runs/${run.id}/sync`, {}, run.sub);
}

test('the person’s record answers Zone 5’s four questions with each card’s own words and rule while her store is read-only, and they are kept when the run’s end is read', async () => {
  // Her standing answers, as Saved answers keeps them: how she heard of a job is her own answer ("Company careers website").
  const run = await started('dana-settle-zone5', { workAuthorization: 'Yes', sponsorship: 'No', citizenship: 'United States', heard: 'Company careers website' });
  const zone5 = [[CITIZEN, { options: ['Yes', 'No'] }, 'Yes', 'eligibility-citizen'], [SPONSOR, { options: ['Yes', 'No'] }, 'No', 'eligibility-sponsorship'],
    [HEARD, { options: SOURCES }, 'Zone 5 Website', 'heard-standing'], [LINKEDIN, { kind: 'text' }, 'https://www.linkedin.com/in/dana-example', 'profile-linkedin']];
  // A document run holds her store: the kernel asks this route as a read of her published files, mounted read-only.
  const before = filesOf(run.dir);readOnly(run.dir, true);
  try {
    for (const [question, shape, value, rule] of zone5) {
      const answered = await post(asking(run, question, shape), asRun(run));
      assert.equal(answered.code, 200, JSON.stringify(answered.body));
      assert.equal(answered.cache, 'private, no-store');
      assert.deepEqual(answered.body, { status: 'answered', value, rule }, question);
    }
  } finally { readOnly(run.dir, false); }
  assert.deepEqual(filesOf(run.dir), before, 'the answer wrote nothing (1.80.13 kept each answer first and failed on read-only files)');
  assert.deepEqual((await h.call('GET', '/answers-to-review', null, run.sub)).body.automatic, [], 'nothing is kept until the run’s end is read');
  const synced = await endWith(run, zone5);
  assert.equal(synced.code, 200, JSON.stringify(synced.body));
  const shown = (await h.call('GET', '/answers-to-review', null, run.sub)).body;
  for (const [question, , value] of zone5) {
    const kept = shown.automatic.find((item) => item.text === question);
    assert.ok(kept, `${question} is listed under Answered automatically: ${JSON.stringify(shown.automatic)}`);
    assert.deepEqual([kept.state, kept.answer.value, kept.answer.how, kept.answer.source], ['answered', value, 'record', 'record']);
  }
  assert.equal(shown.count, 0, 'nothing waits on the person');
  const banked = bank.read(run.dir).questions.map((item) => item.id);
  for (const [question, shape] of zone5) assert.ok(banked.includes(answersLib.questionId(question, shape.kind || 'select')), `${question} is in the question bank`);
  const again = await h.call('POST', `/apply-runs/${run.id}/sync`, {}, run.sub);
  assert.equal(again.code, 200);
  assert.equal((await h.call('GET', '/answers-to-review', null, run.sub)).body.automatic.length, shown.automatic.length, 'kept once per attempt');
});

test('a fact the record does not hold, a check, a month card and a question past the card’s shape are none, and nothing of them is kept', async () => {
  const run = await started('dana-settle-none');
  const none = [asking(run, 'When can you start?', { kind: 'text' }), asking(run, 'What is 3 + 4?', { kind: 'text' }),
    asking(run, 'In which month of 2012 did you start as Administrative Assistant at Northwind Traders?', { kind: 'text', slot: 'role.3.start' }),
    asking(run, 'Are you willing to relocate to Mars?', { options: ['Maybe'] })];
  for (const body of none) {
    const answered = await post(body, asRun(run));
    assert.deepEqual([answered.code, answered.body], [200, { status: 'none' }], body.card.question);
  }
  const shapes = [{ ...asking(run, CITIZEN, { options: ['Yes', 'No'] }), extra: true }, { ...asking(run, CITIZEN), card: { ...asking(run, CITIZEN).card, options: Array(101).fill('Yes') } },
    { ...asking(run, CITIZEN), card: { ...asking(run, CITIZEN).card, value: 'Yes' } }, { ...asking(run, CITIZEN), attempt: '1' }];
  for (const body of shapes) assert.deepEqual((await post(body, asRun(run))).body, { status: 'none' }, JSON.stringify(Object.keys(body)));
  assert.deepEqual((await h.call('GET', '/answers-to-review', null, run.sub)).body.automatic, [], 'nothing was kept as answered');
});

test('what the person never gave is never answered: self-identification with no standing answer, and a written answer given for another job', async () => {
  const run = await started('dana-settle-never');
  const veteran = asking(run, 'Are you a protected veteran?', { options: ['I am a protected veteran', 'I am not a protected veteran', "I don't wish to answer"] });
  assert.deepEqual((await post(veteran, asRun(run))).body, { status: 'none' }, 'no decline on the person’s behalf');
  const essay = 'Tell us about your experience running an office for a growing team.';
  const saved = (jobs) => answersLib.saveReviewed(run.dir, { ids: [answersLib.questionId(essay, 'textarea')], text: essay,
    value: 'I ran the front office for 40 people.', key: kinds.key(essay), source: 'review', jobs });
  saved([8]);
  const body = asking(run, essay, { kind: 'textarea' });
  assert.deepEqual((await post(body, asRun(run))).body, { status: 'none' }, 'approved for another job only');
  saved([7]);
  assert.deepEqual((await post(body, asRun(run))).body, { status: 'answered', value: 'I ran the front office for 40 people.', rule: 'saved-answer' });
});

test('the person’s own answer in Saved answers comes before the record’s, and one given in Answers to review keeps that decision there', async () => {
  const run = await started('dana-settle-own');
  const id = answersLib.questionId(HEARD, 'select'), key = kinds.key(HEARD);
  answersLib.saveReviewed(run.dir, { ids: [id], text: HEARD, value: 'LinkedIn', key, source: 'review' });
  const file = path.join(run.dir, review.FILE);
  fs.writeFileSync(file, JSON.stringify({ version: 1, live: [], questions: [{ key, text: HEARD, kind: 'plain', options: SOURCES, ids: [id], state: 'answered',
    answer: { value: 'LinkedIn', how: 'own', at: new Date().toISOString(), roles: [] }, reuse: {}, draftAsked: null, firstSeen: new Date().toISOString(), lastSeen: new Date().toISOString() }] }));
  const answered = await post(asking(run, HEARD, { options: SOURCES }), asRun(run));
  assert.deepEqual(answered.body, { status: 'answered', value: 'LinkedIn', rule: 'saved-answer' }, 'the person’s own answer, not the record’s');
  const kept = review.read(run.dir).questions.find((item) => item.key === key);
  assert.deepEqual([kept.state, kept.answer.how, kept.answer.value], ['answered', 'own', 'LinkedIn'], 'the person’s decision stands');
});

test('the questions kept stay at most 200, and those answered from the record go first', async () => {
  const run = await started('dana-settle-bound'), at = new Date().toISOString();
  const entry = (n, state) => ({ key: kinds.key('Question number ' + n), text: 'Question number ' + n, kind: 'plain', options: [], ids: [], state,
    answer: state === 'answered' ? { value: 'Yes', how: 'record', source: 'record', rule: 'x', at, roles: [] } : null, reuse: {}, draftAsked: null, firstSeen: at, lastSeen: at });
  const questions = [entry(0, 'open'), ...Array.from({ length: review.MOST - 1 }, (_, n) => entry(n + 1, 'answered'))];
  fs.writeFileSync(path.join(run.dir, review.FILE), JSON.stringify({ version: 1, live: [], questions }));
  assert.equal(await review.answeredLive(run.dir, { text: CITIZEN, options: ['Yes', 'No'], ids: [] }, { value: 'Yes', rule: 'eligibility-citizen', source: 'record' }), true);
  const kept = review.read(run.dir).questions;
  assert.equal(kept.length, review.MOST);
  assert.ok(kept.some((item) => item.text === 'Question number 0' && item.state === 'open'), 'the open question is never pushed out');
  assert.ok(!kept.some((item) => item.text === 'Question number 1'), 'the oldest answered from the record went first');
  assert.ok(kept.some((item) => item.text === CITIZEN && item.answer.how === 'record'));
});

test('only the kernel’s own run of the person’s own run being filled in now, of that attempt, job and card, is answered; nothing logged holds an answer', async () => {
  const run = await started('dana-settle-route'), body = asking(run, CITIZEN, { options: ['Yes', 'No'] });
  const browser = await post(body, { 'x-test-person': run.sub });
  assert.deepEqual([browser.code, browser.body], [403, { error: 'Only Career’s own run of an application you approved asks Career for an answer from your record.', code: 'not_the_run' }]);
  assert.equal((await post(body, { 'x-test-person': run.sub, 'x-oshal-trigger': 'schedule' })).code, 403, 'another kind of kernel call is not the run');
  assert.equal((await post(body, { 'x-oshal-trigger': 'apply-run' })).code, 401, 'no person');
  const stranger = await post(body, { 'x-test-person': 'someone-else', 'x-oshal-trigger': 'apply-run' });
  assert.deepEqual([stranger.code, stranger.body], [200, { status: 'none' }], 'another person’s run is not this person’s');
  for (const other of [{ ...body, attempt: 2 }, { ...body, postingId: 8 }, asking(run, CITIZEN, { options: ['Yes', 'No'], card: 'apply-' + '0'.repeat(32) }),
    { ...body, intentId: '00000000-0000-4000-8000-000000000000' }]) {
    assert.deepEqual((await post(other, asRun(run))).body, { status: 'none' }, JSON.stringify([other.attempt, other.postingId, other.card.id, other.intentId]));
  }
  const notes = [], seen = await settle.answer(run.sub, run.dir, body, { profile: async () => ({}), posting: () => null, home: () => null, log: (note) => notes.push(note) });
  assert.equal(seen.status, 'answered');
  assert.deepEqual(notes, [{ run: run.id, attempt: 1, questionId: body.card.questionId, status: 'answered', rule: 'eligibility-citizen' }], 'the run, the question and the rule');
  assert.equal(JSON.stringify(notes).includes('"Yes"'), false, 'never the answer');
  for (const status of ['paused', 'stopped']) {
    runs.update(run.dir, run.id, { status });
    assert.deepEqual((await post(body, asRun(run))).body, { status: 'none' }, `a run ${status} is not being filled in now`);
  }
});

/** Greenhouse's Employment block, word for word (job-boards.greenhouse.io, 2026-11-29). */
const GREENHOUSE = ['Company name', 'Title', 'Start date month', 'Start date year', 'End date month', 'End date year', 'Current role'];
/** The kernel's id for a box of one block of a repeated section (apply_compare.rs entry_question_id): its words, its kind and its block. */
function entryQuestionId(text, kind, section, at) {
  const identity = JSON.stringify({ entry: { at, section: section.toLowerCase() }, text: text.trim().toLowerCase(), type: kind });
  return 'question:' + crypto.createHash('sha256').update(identity).digest('hex');
}
/** The kernel's request for one box of one block, with its entry, as apply_card_settle.rs builds it. */
function placed(run, question, at, { kind = 'text', options = [], required = true, of = 5, section = 'Employment', labels = GREENHOUSE } = {}) {
  const questionId = entryQuestionId(question, kind, section, at);
  return { intentId: run.id, attempt: 1, postingId: 7, submissionId: '1d6f1d33-3a43-4b8e-bd57-0d7cf3e2b001',
    card: { id: cardId(run.id, questionId), question, questionId, kind, options, multiple: false, required, slot: null, entry: { section, at, of, labels } } };
}
const MONTH_LIST = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

test('each box of Greenhouse’s Employment blocks is answered from the role in its place, never from a saved answer by its words, and nothing of it is kept', async () => {
  const run = await started('dana-settle-history');
  // Dana's own answer to "Start date month", kept from another form: no block's box takes it.
  answersLib.saveReviewed(run.dir, { ids: [answersLib.questionId('Start date month', 'prompt')], text: 'Start date month', value: 'January', key: kinds.key('Start date month'), source: 'review' });
  const month = { kind: 'prompt', options: MONTH_LIST }, box = { kind: 'checkbox', required: false };
  const answered = [[1, 'Company name', {}, 'Example Freight Co', 'history-employer'], [1, 'Title', {}, 'Office Manager', 'history-title'],
    [1, 'Start date month', month, 'April', 'history-start-month'], [1, 'Start date year', {}, '2019', 'history-start-year'], [1, 'Current role', box, 'Yes', 'history-current'],
    [2, 'Company name', {}, 'Sample Logistics LLC', 'history-employer'], [2, 'Start date month', month, 'June', 'history-start-month'],
    [2, 'End date month', month, 'March', 'history-end-month'], [2, 'End date year', {}, '2019', 'history-end-year'], [2, 'Current role', box, 'No', 'history-current'],
    [3, 'Title', {}, 'Administrative Assistant', 'history-title'], [3, 'Start date year', {}, '2012', 'history-start-year'], [3, 'End date year', {}, '2015', 'history-end-year']];
  for (const [at, question, shape, value, rule] of answered) {
    assert.deepEqual((await post(placed(run, question, at, shape), asRun(run))).body, { status: 'answered', value, rule }, `block ${at}: ${question}`);
  }
  const hers = [[1, 'End date month', month], [1, 'End date year', {}], [3, 'Start date month', month], [3, 'End date month', month], [5, 'Company name', {}], [5, 'Current role', box]];
  for (const [at, question, shape] of hers) assert.deepEqual((await post(placed(run, question, at, shape), asRun(run))).body, { status: 'none' }, `block ${at}: ${question} is hers`);
  const shown = (await h.call('GET', '/answers-to-review', null, run.sub)).body;
  assert.deepEqual(shown.automatic.filter((item) => GREENHOUSE.includes(item.text)), [], 'no block’s box is a question of Answers to review');
  assert.deepEqual(bank.read(run.dir).questions, [], 'nor of the question bank');
});

test('a box of a block that is neither Employment nor Education takes the record’s rules when required, none when not, and an entry out of its shape refuses the card', async () => {
  const run = await started('dana-settle-other-block');
  const other = { kind: 'select', options: ['Yes', 'No'], section: 'Additional questions', labels: ['Notes'] };
  assert.deepEqual((await post(placed(run, CITIZEN, 1, other), asRun(run))).body, { status: 'answered', value: 'Yes', rule: 'eligibility-citizen' });
  assert.deepEqual((await post(placed(run, CITIZEN, 1, { ...other, required: false }), asRun(run))).body, { status: 'none' }, 'a box the page does not require: only its place answers it');
  const body = placed(run, 'Company name', 1);
  for (const entry of [{ ...body.card.entry, at: 0 }, { ...body.card.entry, value: 'Example Freight Co' }, 'Employment']) {
    assert.deepEqual((await post({ ...body, card: { ...body.card, entry } }, asRun(run))).body, { status: 'none' }, JSON.stringify(entry));
  }
});
