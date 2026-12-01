/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                  | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.78.0 (design career-self-improving-applications-2026-11-27 part 3): lib/career-apply-question-bank.js on a made-up person's real store folder. Proved: the questions the job on the computer waits on are recovered from the kernel's work record as Career keeps it (the waiting words and the open card ids), each under the exact question id whose card id the kernel derives from that run, a question whose words hold " / " included, and nothing a card id does not confirm; questions are kept once each with their longest options and the jobs they stopped; the answers the record gives them skip what Saved answers already answer, give an option's exact words, and leave a bot check and an unsettled question out; the cards a page reads are answered only when they are this run's.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.3: the questions that stopped this very job come first in its approval's answers (the packet keeps 200), a saved answer kept in other words answers the same question, a list of check boxes a run waited on is kept for the job's employer and answered as one question at that employer only (never a "none" choice alone elsewhere), and a run's cards that are one list's choices are answered as the list; the kept lists never make the bank too large to read. Each case fails on 1.80.2.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadCompiledModules } from './helpers/career-route-harness.mjs';

let root, bank, ids, sync;
before(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'career-question-bank-'));
  ({ modules: { bank, ids, sync } } = loadCompiledModules({ bank: 'lib/career-apply-question-bank.js', ids: 'lib/career-apply-answers.js', sync: 'lib/career-apply-sync.js' }));
});
after(() => fs.rmSync(root, { recursive: true, force: true }));

const RUN = '11111111-2222-4333-8444-555555555555', OTHER_RUN = '99999999-2222-4333-8444-555555555555';
const AUTHORIZED = 'Are you legally authorized to work in the United States?', SHIFT = 'Which shift can you work: day / night?';
/** A made-up person whose record says yes to authorization and lives near the job. */
const PERSON = { facts: { 'name.first': 'Cleo' }, standing: { workAuthorization: 'Yes', sponsorship: 'No' }, saved: [], attest: {}, roles: [], education: [],
  recordText: '', home: { radiusMiles: 30 }, job: { company: 'Example Co', distanceMiles: 8 }, country: 'United States', today: '2026-11-27' };
const card = (run, text, kind) => sync.cardId(run, ids.questionId(text, kind));
const dir = (name) => { const folder = path.join(root, name); fs.mkdirSync(folder, { recursive: true }); return folder; };

test('the questions the job on the computer waits on are learned from the kernel\'s work record, each under the id its open card confirms', () => {
  const run = { id: RUN, postingId: 7, live: { reason: { kind: 'question', text: `Example Co asks you in Approvals: ${AUTHORIZED} / ${SHIFT}. Career types your answer in for you.` },
    cards: [card(RUN, AUTHORIZED, 'select'), card(RUN, SHIFT, 'radio')] } };
  assert.deepEqual(bank.waiting(run), [
    { id: ids.questionId(AUTHORIZED, 'select'), text: AUTHORIZED, type: 'select' },
    { id: ids.questionId(SHIFT, 'radio'), text: SHIFT, type: 'radio' }], 'both questions, the one whose words hold " / " whole');
  assert.deepEqual(bank.waiting({ ...run, live: { ...run.live, cards: [card(OTHER_RUN, AUTHORIZED, 'select')] } }), [], 'a card of another run confirms nothing');
  assert.deepEqual(bank.waiting({ ...run, live: { ...run.live, cards: [] } }), [], 'no open card: nothing is guessed');
  assert.deepEqual(bank.waiting({ ...run, live: { reason: { kind: 'sign-in', text: 'Waiting for you to sign in' }, cards: run.live.cards } }), []);
});

test('each question is kept once, with the longest options any card listed and the jobs it stopped', () => {
  const folder = dir('remember'), id = ids.questionId(AUTHORIZED, 'select');
  assert.equal(bank.remember(folder, [{ id, text: AUTHORIZED, type: 'select' }], 7), 1);
  assert.equal(bank.remember(folder, [{ id, text: AUTHORIZED, options: ['Yes', 'No'] }], 8), 1, 'options learned later, and another job');
  assert.equal(bank.remember(folder, [{ id, text: AUTHORIZED, options: ['Yes'] }], 8), 0, 'a shorter list and the same job change nothing');
  assert.equal(bank.remember(folder, [{ id: 'question:not-an-id', text: 'x' }, { id, text: '' }], 9), 0, 'a malformed entry is never kept');
  const [kept] = bank.read(folder).questions;
  assert.deepEqual({ id: kept.id, text: kept.text, type: kept.type, options: kept.options, jobs: kept.jobs }, { id, text: AUTHORIZED, type: 'select', options: ['Yes', 'No'], jobs: [7, 8] });
  assert.equal(bank.remember(folder, [{ id: ids.questionId(SHIFT, 'radio'), text: SHIFT }]), 1);
  assert.equal(bank.read(folder).questions[1].type, 'radio', 'a type not given is recovered from the id');
  assert.equal(fs.statSync(path.join(folder, bank.FILE)).mode & 0o777, 0o600, 'kept for the person only');
});

test('the record answers the kept questions for the next approval: an option\'s exact words, never what Saved answers already answer', () => {
  const folder = dir('answers'), authorized = ids.questionId(AUTHORIZED, 'select'), relocate = ids.questionId('Are you willing to relocate?', 'radio');
  const human = ids.questionId('What is 6 + 1?', 'text'), essay = ids.questionId('Tell us about yourself', 'textarea'), saved = ids.questionId('Will you require sponsorship?', 'select');
  bank.remember(folder, [{ id: authorized, text: AUTHORIZED, options: ['Yes, I am authorized', 'No, I am not authorized'] }, { id: relocate, text: 'Are you willing to relocate?' },
    { id: human, text: 'What is 6 + 1?' }, { id: essay, text: 'Tell us about yourself' }, { id: saved, text: 'Will you require sponsorship?', options: ['Yes', 'No'] }], 7);
  const out = bank.answersFor(folder, PERSON, new Set([saved]));
  assert.deepEqual(out.map(({ id, value, rule }) => [id, value, rule]), [
    [authorized, 'Yes, I am authorized', 'eligibility-authorized'],
    [relocate, 'Yes', 'location-relocation']], 'the bot check, the essay and the saved answer are left out');
  assert.deepEqual(bank.answersFor(folder, { ...PERSON, standing: { workAuthorization: 'No' } }, new Set()).find((item) => item.id === authorized)?.value, 'No, I am not authorized', 'another person\'s record answers the same question their way');
  assert.deepEqual(bank.answersFor(dir('none'), PERSON, new Set()), [], 'no kept questions, no answers');
});

test('the cards a page reads are kept and answered only when they are this run\'s', () => {
  const folder = dir('cards'), questionId = ids.questionId(AUTHORIZED, 'select'), mine = sync.cardId(RUN, questionId);
  const cards = [{ id: mine, questionId, question: AUTHORIZED, options: ['Yes', 'No'] },
    { id: sync.cardId(OTHER_RUN, questionId), questionId, question: AUTHORIZED, options: ['Yes', 'No'] },
    { id: sync.cardId(RUN, ids.questionId('What is 2 + 2?', 'text')), questionId: ids.questionId('What is 2 + 2?', 'text'), question: 'What is 2 + 2?', options: [] }];
  const out = bank.cardAnswers(folder, { id: RUN, postingId: 7 }, cards, PERSON);
  assert.deepEqual(out, [{ card: mine, option: 0, rule: 'eligibility-authorized' }], 'the other run\'s card and the bot check get nothing');
  assert.deepEqual(bank.read(folder).questions.map((item) => item.text).sort(), [AUTHORIZED, 'What is 2 + 2?'].sort(), 'this run\'s two questions are kept; the other run\'s card is not');
});

test('1.80.3: the questions that stopped this job come first, and a saved answer in other words answers the same question', () => {
  const folder = dir('this-job-first'), others = Array.from({ length: 3 }, (_, n) => `Are you willing to relocate to office number ${n}?`), mine = 'Are you authorized to work in the U.S.?';
  bank.remember(folder, others.map((text) => ({ id: ids.questionId(text, 'radio'), text })), 7);
  bank.remember(folder, [{ id: ids.questionId(mine, 'select'), text: mine, options: ['Yes', 'No'] }], 8);
  assert.equal(bank.answersFor(folder, { ...PERSON, postingId: 8 }, new Set())[0]?.text, mine, 'job 8\'s own question before the older questions of job 7');
  assert.equal(bank.answersFor(folder, { ...PERSON, postingId: 7 }, new Set())[0]?.text, others[0]);
  const savedOnly = { ...PERSON, standing: {}, saved: [{ text: 'Are you currently authorized to work in the United States?', value: 'Yes' }] };
  assert.deepEqual(bank.answersFor(folder, savedOnly, new Set()).find((item) => item.text === mine), { id: ids.questionId(mine, 'select'), text: mine, value: 'Yes', rule: 'saved-answer-same-words' });
});

test('1.80.3: a list of check boxes a run waited on is kept for its employer and answered as one question there only', () => {
  const folder = dir('lists'), RUN_A = '22222222-2222-4333-8444-555555555555';
  const choices = ['Ordinarily a resident of Russia or Belarus and not willing to relocate for a Example Data role', 'None of the above', 'U.S. citizen', 'U.S. permanent resident (Green Card holder)',
    'None of these apply to me', 'Not applicable (i.e., I selected “none of the above” for the prior question)'];
  const text = `Example Data asks you in Approvals: ${choices.join(' / ')}. Career types your answer in for you.`;
  const run = { id: RUN_A, postingId: 8, company: 'Example Data', live: { reason: { kind: 'question', text }, cards: choices.map((one) => card(RUN_A, one, 'checkbox')) } };
  const waited = bank.waiting(run);
  assert.equal(waited.length, choices.length);
  bank.remember(folder, waited, run.postingId, run.company);
  const kept = (words) => bank.read(folder).questions.find((item) => item.text === words).lists['example data'];
  assert.deepEqual(kept('None of the above'), [choices.slice(0, 2)], 'its own list, for its employer');
  assert.deepEqual(kept(choices.at(-1)), [choices.slice(0, 2), choices.slice(2)], 'its own list and the one before it, which it answers by');
  const citizen = { ...PERSON, standing: { ...PERSON.standing, citizenship: 'U.S. citizen' } };
  const value = (person, words) => bank.answersFor(folder, person, new Set()).find((item) => item.text === words)?.value;
  const there = { ...citizen, job: { ...citizen.job, company: 'Example Data Inc' } };
  assert.deepEqual(choices.map((one) => value(there, one)), ['No', 'Yes', 'Yes', 'No', 'No', 'Yes'], 'one question each list, at the same employer however spelled');
  const elsewhere = { ...citizen, job: { ...citizen.job, company: 'Sample Freight' } };
  assert.deepEqual([value(elsewhere, 'None of the above'), value(elsewhere, choices.at(-1)), value(elsewhere, 'U.S. permanent resident (Green Card holder)')], [undefined, undefined, 'No'],
    'another employer: no "none" choice alone, a status anywhere');
  const cards = choices.map((one) => ({ id: card(RUN_A, one, 'checkbox'), questionId: ids.questionId(one, 'checkbox'), question: one, options: [] }));
  assert.deepEqual(bank.cardAnswers(dir('cards-lists'), run, cards, citizen).map((item) => item.answer), ['No', 'Yes', 'Yes', 'No', 'No', 'Yes'], 'a run\'s cards that are one list\'s choices, answered as the list');
});

test('1.80.3: the kept lists never make the bank too large to read: the oldest questions\' lists go first', () => {
  const folder = dir('bounded'), long = (n, m) => `Choice ${n}-${m} ` + 'x'.repeat(280);
  const items = Array.from({ length: 500 }, (_, n) => ({ id: ids.questionId(`Question ${n}`, 'checkbox'), text: `Question ${n}`, type: 'checkbox',
    lists: [Array.from({ length: 20 }, (_, m) => long(n, m)), [`Question ${n}`, ...Array.from({ length: 19 }, (_, m) => long(n, m + 20))]] }));
  for (const employer of ['Example One', 'Example Two', 'Example Three']) bank.remember(folder, items, 7, employer);
  assert.ok(fs.statSync(path.join(folder, bank.FILE)).size <= 768 * 1024, 'within the bank\'s own limit');
  const kept = bank.read(folder).questions;
  assert.equal(kept.length, 500, 'every question kept');
  assert.deepEqual(Object.keys(kept.at(-1).lists).sort(), ['example one', 'example three', 'example two'], 'the newest keeps its lists');
  assert.deepEqual(kept[0].lists, {}, 'the oldest gave its lists up first');
});
