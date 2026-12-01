/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                  | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.14 (the application-quality plan of 2026-11-30, item 5): the record never answers a question in a shape it does not ask for, every person and employer made up. The plan's wrong answers, each in the words its form used: "[Compensation] Do you accept the listed salary range for this position?" takes Yes from the range the employer lists, with or without the list's options, never the range itself; "Is your current employer a customer of ...?" never the employer; "Which office location(s) are you interested in?" never a No or a Yes; "What is the source of your right to work ...?" and "U.S. Work Authorization Status" never a Yes (a status list still takes the citizen choice). Over Career's real routes (POST /apply-settle, the kernel's own run): such a question is none for the person and is not listed under Answered automatically, while one the record answers in its shape is. And the shape check itself: what a yes-or-no question is (a leading tag, an "or" between clauses, a question that asks for details, a value to confirm, two answers to choose between), what asks for more, and a self-identification question judged by neither. Red on 1.80.13, which answered each with the range, the employer, a No or a Yes and listed it.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.15 (the quality plan of 2026-11-30, item 2): the live settle writes nothing and the run's sync keeps what the record answered (career-apply-sync bookRecordAnswers, from the kernel's record of the card marked from: record:<rule>), so the live-settle case reads Answered automatically after the run's end, as the kernel records it; nothing is listed before.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { applyHarness } from './helpers/career-apply-fixture.mjs';

const require = createRequire(import.meta.url);
const rules = require('../lib/career-apply-record-rules.js');
const salary = require('../lib/career-apply-salary.js');
const shape = require('../lib/career-answers-shape.js');

const RANGE = '[Compensation] Do you accept the listed salary range for this position?';
const CUSTOMER = 'Is your current employer a customer of Initech?';
const OFFICES = 'Which office location(s) are you interested in?';
const SOURCE = 'What is the source of your right to work in the United States?';
const STATUS = 'U.S. Work Authorization Status';
const YES_NO = ['Yes', 'No'];

/** A made-up posting that lists one base range, as its own words print it. */
const NORTHWIND = { company: 'Northwind Robotics',
  description: '<h3>Compensation</h3><p>The base salary range for this role is $150,000 - $200,000. Individual pay depends on skills and experience.</p>' };
/** Ada, made up: a U.S. citizen who needs no sponsorship, in Lakeland, Florida, at Example Freight Co, applying to an on-site job far away. */
function ada(job = {}) {
  return { facts: { 'name.first': 'Ada', 'name.last': 'Example', 'name.full': 'Ada Example', 'work.employer': 'Example Freight Co' },
    standing: { workAuthorization: 'Yes', sponsorship: 'No', citizenship: 'U.S. Citizen' }, saved: [], ownPay: false, attest: { terms: true },
    roles: [{ title: 'Office Manager', org: 'Example Freight Co', start: '2019-04', end: null }], education: [], recordText: 'Office Manager Example Freight Co',
    currentTitle: 'Office Manager', home: { near: 'Lakeland, FL', radiusMiles: 80, includeRemote: true },
    job: { company: NORTHWIND.company, title: 'Platform Engineer', location: 'Redwood City, CA', workplaceType: 'onsite', distanceMiles: 2400,
      place: { city: 'Redwood City', stateAbbrev: 'CA' }, pay: salary.listed(NORTHWIND), ...job },
    country: 'United States', state: 'Florida', stateAbbrev: 'FL', city: 'Lakeland', today: '2026-11-30' };
}
/** The option a settle() answer chose, the words it gives, or why it is left for the person. */
function said(question, options, person) {
  const got = rules.settle(question, options, person);
  if (!got) return null;
  if (got.none) return 'never:' + got.rule;
  return Number.isInteger(got.option) ? options[got.option] : got.answer;
}

test('the salary-range question with its tag takes Yes from the range the employer lists, with or without the list\'s options, never the range', () => {
  for (const options of [[], YES_NO]) {
    assert.equal(said(RANGE, options, ada()), 'Yes', `options ${JSON.stringify(options)}`);
    assert.equal(rules.settle(RANGE, options, ada()).rule, 'pay-posted-range-fits');
  }
  assert.equal(said('[Compensation] What are your salary expectations?', [], ada()), '$188,000 - $200,000 base salary', 'a figure question still takes the range');
});

test('a question the record would answer in another shape is the person\'s: no employer for a yes or no, no bare yes or no for which, what or a status', () => {
  assert.equal(said(CUSTOMER, [], ada()), null, 'never the employer\'s name');
  assert.equal(said(OFFICES, [], ada()), null, 'never a No for an office far away');
  assert.equal(said(OFFICES, [], ada({ distanceMiles: 10, location: 'Lakeland, FL', place: { city: 'Lakeland', stateAbbrev: 'FL' } })), null, 'nor a Yes for one near');
  assert.equal(said(SOURCE, [], ada()), null);
  assert.equal(said(STATUS, [], ada()), null, 'a status list that shows no options yet takes no bare Yes');
  assert.equal(said(STATUS, ['U.S. Citizen', 'Permanent Resident', 'Visa holder'], ada()), 'U.S. Citizen', 'its options still take the citizen choice');
  // What fits its shape is answered as before.
  assert.equal(said('Are you legally authorized to work in the United States?', [], ada()), 'Yes');
  assert.equal(said('Will you now or in the future require sponsorship for employment visa status?', [], ada()), 'No');
  assert.equal(said('Current company', [], ada()), 'Example Freight Co');
  assert.equal(said(CUSTOMER, YES_NO, ada()), null, 'nor any option of a yes-or-no list for it');
});

test('the shape check: what a yes-or-no question is, what asks for more, and what neither judges', () => {
  const yesNo = ['Are you open to relocation for this role?', RANGE, 'Do you now, or will you in the future, require sponsorship?',
    'Are you currently, or have you been previously, suspended or debarred, or declared ineligible?', 'B. Are you a current employee of Initech?',
    'Willing to travel (Yes/No)'];
  for (const question of yesNo) assert.equal(shape.asksYesNo(question), true, question);
  const notYesNo = ['Are you a current or former employee of Initech?', 'Can you please confirm your working location? City and State',
    'Have you used Kubernetes? If so, please describe how.', 'Which office location(s) are you interested in?', 'Current company'];
  for (const question of notYesNo) assert.equal(shape.asksYesNo(question), false, question);
  for (const question of [OFFICES, SOURCE, STATUS, 'Current company', 'How did you hear about us?', "What's the name you'd like us to use?"]) {
    assert.equal(shape.asksMore(question), true, question);
  }
  for (const question of ['Processing of Personal Data', 'If other, please specify the source', 'Are you a U.S. citizen?']) assert.equal(shape.asksMore(question), false, question);
  assert.equal(shape.misfit(RANGE, '$188,000 - $200,000 base salary'), 'a yes or no is asked');
  assert.equal(shape.misfit(CUSTOMER, 'Example Freight Co'), 'a yes or no is asked');
  assert.equal(shape.misfit(STATUS, 'Yes'), 'more than a yes or no is asked');
  assert.equal(shape.misfit(CUSTOMER, 'No, it is not'), '', 'a no in more words');
  assert.equal(shape.misfit('Are you willing to relocate?', 'I would consider it'), '', 'an "I ..." statement answers a yes or no');
  assert.equal(shape.misfit(OFFICES, 'Remote'), '');
  assert.equal(shape.misfit('Veteran Status', 'No'), '', 'self-identification keeps its own rules');
});

let h, runs, answersLib, cardId;
before(async () => {
  h = await applyHarness();
  runs = require('../lib/career-apply-runs'); answersLib = require('../lib/career-apply-answers');
  ({ cardId } = require('../lib/career-apply-sync'));
});
after(async () => { await h?.stop(); });

/** A made-up person with standing answers and one approved, started run of job 7: the kernel is filling it in now. */
async function started(sub) {
  const dana = h.person(sub);
  const read = (await h.call('GET', '/saved-answers', null, sub)).body;
  const standing = { workAuthorization: 'Yes', sponsorship: 'No', citizenship: 'United States' };
  assert.equal((await h.call('POST', '/saved-answers', { revision: read.revision, standing }, sub)).code, 200);
  const review = await h.call('GET', '/apply-review/7', null, sub);
  const approved = await h.call('POST', '/apply-runs', { postingId: 7, packetDigest: review.body.packetDigest, approved: true }, sub);
  assert.equal(approved.code, 200, JSON.stringify(approved.body));
  const id = approved.body.run.id;
  assert.equal((await h.call('POST', `/apply-runs/${id}/bind`, {}, sub)).code, 200);
  assert.equal((await h.call('POST', `/apply-runs/${id}/start`, {}, sub)).code, 200);
  assert.ok(runs.get(dana.dir, id), 'the run is the person\'s');
  return { ...dana, sub, id };
}
/** The kernel's own run asks the route about one card of this run, as apply_card_settle.rs builds it. */
async function ask(run, question, kind = 'text', options = []) {
  const questionId = answersLib.questionId(question, kind);
  const body = { intentId: run.id, attempt: 1, postingId: 7, submissionId: '1d6f1d33-3a43-4b8e-bd57-0d7cf3e2b001',
    card: { id: cardId(run.id, questionId), question, questionId, kind, options, multiple: false, required: true, slot: null } };
  const sent = await fetch(h.origin + '/api/career-hunter/apply-settle', { method: 'POST',
    headers: { 'content-type': 'application/json', 'x-test-person': run.sub, 'x-oshal-trigger': 'apply-run' }, body: JSON.stringify(body) });
  return sent.json();
}

/** The run's end as the kernel records it: paused, the one card the record answered marked from: record:<rule>. */
async function ended(run, question, kind, value, rule) {
  const saved = runs.get(run.dir, run.id), workId = saved.attempts.at(-1).workId, input = runs.snapshot(run.dir, run.id, 1);
  h.port.rows.push({ id: workId, state: 'completed', executor: 'orbit-apply-v1' });
  h.port.accepted.set(workId, { version: 2, intentId: run.id, attempt: 1, requestDigest: input.requestDigest, outcome: 'paused',
    data: { reason: 'Paused: Career waited for you. Nothing was submitted.', changes: [], pictures: [], uploads: [], handBacks: [],
      questions: [{ text: question, answer: value, from: 'record:' + rule, keep: false, card: cardId(run.id, answersLib.questionId(question, kind)), page: 'Apply' }] } });
  return h.call('POST', `/apply-runs/${run.id}/sync`, {}, run.sub);
}

test('over the live settle route a question the record would answer in another shape is none and never listed under Answered automatically', async () => {
  const run = await started('dana-shape-live');
  for (const question of [CUSTOMER, SOURCE]) assert.deepEqual(await ask(run, question), { status: 'none' }, question);
  assert.deepEqual(await ask(run, STATUS, 'prompt'), { status: 'none' }, 'a search list that shows no options yet');
  const fits = await ask(run, 'Are you legally authorized to work in the United States?', 'select', YES_NO);
  assert.deepEqual(fits, { status: 'answered', value: 'Yes', rule: 'eligibility-authorized' }, 'what fits its shape is answered as before');
  const listed = async () => (await h.call('GET', '/answers-to-review', null, run.sub)).body.automatic.map((item) => item.text);
  assert.deepEqual(await listed(), [], 'the live settle keeps nothing; the run’s end does');
  const synced = await ended(run, 'Are you legally authorized to work in the United States?', 'select', 'Yes', 'eligibility-authorized');
  assert.equal(synced.code, 200, JSON.stringify(synced.body));
  assert.deepEqual(await listed(), ['Are you legally authorized to work in the United States?'], 'only the answer that fits is listed');
});
