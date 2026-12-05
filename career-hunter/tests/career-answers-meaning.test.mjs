/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                  | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.15 (the owner, 2026-11-30: "i dont think answers are being propagated from posting to posting"; the quality plan of that night, item 2). The person's own answers reused by meaning across postings, with a scope, on a made-up person, with the employers' own wordings the plan measured: "How did you hear about Sardine?" answered from a kept "How did you hear about us?" as the form's own careers choice; "How did you hear about Form Energy?" from a standing "Company website" as the form's "Form Energy Careers"; Abnormal's "Are you currently an employee or contractor at Abnormal?" and Form Energy's current-employee question from the roles, as the asking employer; "What college/university did you attend?" from the highest degree; Socure's "talent hubs" question in two wordings from the answer kept for its "Tech talent hubs" once the model judged them the same question, and none before (the pair is named for judging). A match the code's checks cannot confirm is no answer: other numbers, a negation, a list without the answer, a yes for a question that asks none. Employer-scoped answers never leak: by meaning to another employer, nor by the same words through the approval's packet and the form's own question to Career. Essays stay per job: an essay approved before Career kept its jobs answers the job it went back with, and the same essay at another job of that employer is still the person's; no essay is reused by meaning. Each case is red on 1.80.13 but the ones that prove a refusal.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { applyHarness } from './helpers/career-apply-fixture.mjs';

const require = createRequire(import.meta.url);
const uuid = (head, n) => head + '-0000-0000-0000-' + String(n).padStart(12, '0');
const YES_NO = ['Yes', 'No'];
const SARDINE = 'How did you hear about Sardine?', SARDINE_SOURCES = ['LinkedIn', 'Indeed', 'Sardine Careers', 'Employee referral', 'Other'];
const FORM_ENERGY = 'How did you hear about Form Energy?', FE_SOURCES = ['LinkedIn', 'Indeed', 'Form Energy Careers', 'Employee Referral', 'Other'];
const ABNORMAL = 'Are you currently an employee or contractor at Abnormal? (if Yes, please add your Abnormal email in the email section of the application page)';
const FE_EMPLOYEE = 'Are you a current Employee , Contractor, or Temporary Employee at Form Energy?';
const COLLEGE = 'What college/university did you attend?';
const HUBS_KEPT = 'Do you live within 45 miles of one of Socure\'s Tech talent hubs in the US?';
const HUBS = ['Do you live within 45 miles of one of Socure\'s talent hubs in the US?', 'Do you live within 45 miles of one of Socure\'s Product & Data AI talent hubs in the US?'];
const OUR_HUBS = 'Do you live within 45 miles of one of our talent hubs in the US?';
const ESSAY = 'Tell us about a production incident that led you to fundamentally change how your team operated.';
const RECORD = { roles: [{ title: 'Platform Lead', org: 'Example Freight Co', start: '2019-04', end: null }, { title: 'Engineer', org: 'Sample Logistics LLC', start: '2012-06', end: '2019-03' }],
  education: [{ school: 'Example State University', degree: 'MBA', start: 2004, end: 2006 }, { school: 'Sample College', degree: 'BS', field: 'Computer Science', start: 1998, end: 2002 }] };
let h, meaning, settle, rules, recordPerson, answersLib, kinds, cardOf;
const works = [], rows = new Map();
before(async () => {
  h = await applyHarness();
  meaning = require('../lib/career-answers-meaning.js'); settle = require('../lib/career-answers-settle.js'); rules = require('../lib/career-apply-record-rules.js');
  recordPerson = require('../lib/career-apply-record-person.js'); answersLib = require('../lib/career-apply-answers.js'); kinds = require('../lib/career-answers-kinds.js');
  ({ cardId: cardOf } = require('../lib/career-apply-sync.js'));
  let tickets = 0;
  h.port.createTicket = async (input) => { h.port.created.push(input); return { ticketId: uuid('a4000000', ++tickets) }; };
  h.port.startTicket = async (ticketId, input) => {
    const id = uuid('b4000000', works.length + 1), task = JSON.parse(Buffer.from(input.files[0].bytes).toString('utf8'));
    works.push({ id, ticketId, task }); rows.set(id, { id, ticketId, state: 'queued', executor: 'orbit-apply-v1' });
    return { envelope: { id } };
  };
  h.port.getTicketWork = async (ticketId) => [...rows.values()].filter((row) => row.ticketId === ticketId).map(({ ticketId: _t, ...row }) => ({ ...row }));
  h.engineAsync = () => ({ started: false });
});
after(async () => { await h?.stop(); });

/** The made-up person's view for one job at `company`, with these standing answers. */
const personAt = (company, standing = {}) => recordPerson.view({ profile: {}, standing, saved: [], attest: { terms: false }, careerDb: RECORD, cover: null,
  posting: { id: 31, company, title: 'Engineer', location: 'Remote', remote: 1 }, home: null });
/** A kept answer as Saved answers read it (with its scope). */
const kept = (text, value, more = {}) => { const item = { id: answersLib.questionId(text, 'select'), text, value, source: 'card', ...more }; return { ...item, scope: meaning.scopeOf(item) }; };
/** One question as the form's own question to Career or Answers to review asks it. */
const asked = (text, options = []) => ({ key: null, text, options, ids: [], kind: kinds.kindOf(text, options) });
const said = (result, options) => (result && Number.isInteger(result.option) ? options[result.option] : result?.answer ?? null);
/** The model's judgement that two questions are the same, for an asking employer. */
const judgedSame = (a, b, company) => new Map([[meaning.pairKey(meaning.normalised(a, company), meaning.normalised(b, company)), { same: true }]]);

test('the plan’s near-miss wordings are answered from the person’s own answers in other words', () => {
  const heard = settle.settle(asked(SARDINE, SARDINE_SOURCES), personAt('Sardine'), [kept('How did you hear about us?', 'Company careers website')], null, { employer: 'Sardine' });
  assert.deepEqual([heard?.value, heard?.rule], ['Sardine Careers', 'saved-answer-same-meaning'], 'the kept "about us" answer, as Sardine’s own careers choice (1.80.13: hers)');
  assert.equal(said(rules.settle(FORM_ENERGY, FE_SOURCES, personAt('Formenergy', { heard: 'Company website' })), FE_SOURCES), 'Form Energy Careers', 'her website rule, as the form’s own choice');
  assert.equal(said(rules.settle(ABNORMAL, YES_NO, personAt('Abnormal Security')), YES_NO), 'No', 'Abnormal is the asking employer and no role of hers is there');
  assert.equal(said(rules.settle(FE_EMPLOYEE, YES_NO, personAt('Formenergy')), YES_NO), 'No', '"Form Energy" is Formenergy');
  assert.equal(said(rules.settle('Are you a current employee at Initech?', YES_NO, personAt('Abnormal Security')), YES_NO), 'No', 'any named employer not in roles is No from work history');
  assert.equal(said(rules.settle(COLLEGE, [], personAt('Decagon')), []), 'Example State University', 'the highest degree’s school');
});

test('Socure’s talent-hubs question in two wordings takes the answer kept for its Tech hubs once the model judged them the same, never before', () => {
  const saved = [kept(HUBS_KEPT, 'No', { employers: ['socure'] })];
  for (const text of HUBS) {
    assert.equal(settle.settle(asked(text, YES_NO), personAt('Socure'), saved, null, { employer: 'Socure', judgements: new Map() }), null, 'no judgement yet: hers');
    const pairs = meaning.wanted(asked(text, YES_NO), saved, { employer: 'Socure', judgements: new Map() });
    assert.deepEqual(pairs.map((pair) => [pair.a, pair.b, pair.employer]), [[text, HUBS_KEPT, 'Socure']], 'the pair is named for the model to judge');
    const found = settle.settle(asked(text, YES_NO), personAt('Socure'), saved, null, { employer: 'Socure', judgements: judgedSame(text, HUBS_KEPT, 'Socure') });
    assert.deepEqual([found?.value, found?.rule], ['No', 'saved-answer-judged'], text);
  }
});

test('a match the code’s checks cannot confirm is no answer, however the model judged it', () => {
  const check = (asking, keptText, value, options = YES_NO, company = 'Socure') => settle.settle(asked(asking, options), personAt(company), [kept(keptText, value)], null,
    { employer: company, judgements: judgedSame(asking, keptText, company) });
  assert.equal(check('Do you live within 50 miles of one of Socure\'s talent hubs in the US?', HUBS_KEPT, 'No'), null, 'other numbers');
  assert.equal(check('Are you not authorized to work in the United States?', 'Are you authorized to work in the United States?', 'Yes'), null, 'a negation');
  assert.equal(check('Where did you hear about this role?', 'How did you hear about us?', 'Company careers website', ['LinkedIn', 'Indeed', 'Other']), null, 'none of the list’s choices says it');
  assert.equal(check('Driver’s license state', 'Do you have a valid driver’s license?', 'Yes', []), null, 'a yes for a question that asks no yes or no');
  assert.equal(check('Did you hear about us through LinkedIn?', 'How did you hear about us?', 'LinkedIn', [], 'Sardine'), null, 'words for a question that asks a yes or a no');
  assert.equal(check('Do you live within 45 miles of one of Acme Data\'s talent hubs in the US?', HUBS_KEPT, 'No', YES_NO, 'Acme Data'), null, 'Socure’s hubs are not Acme Data’s');
  const essay = settle.settle(asked('Tell us about an incident in production that changed how your team works.'), personAt('Socure'),
    [kept(ESSAY, 'At Example Freight Co I rebuilt our on-call rota.', { jobs: [31] })], null, { employer: 'Socure', judgements: judgedSame('Tell us about an incident in production that changed how your team works.', ESSAY, 'Socure') });
  assert.equal(essay, null, 'an essay never moves by meaning, even to a job it was given for');
});

test('employer-scoped answers never leak to another employer, by the same words through the packet nor by meaning', async () => {
  const hope = h.person('hope-scope'); h.job(hope.sub, 8, { company: 'Socure' }); h.job(hope.sub, 9, { company: 'Socure' }); h.job(hope.sub, 10, { company: 'Acme Data' });
  // A card she answered with Keep at Socure, banked with the run's employer as Career banks it.
  answersLib.keep(hope.dir, [{ id: 'apply-' + 'c'.repeat(32), questionId: answersLib.questionId(OUR_HUBS, 'radio'), question: OUR_HUBS, value: 'No', postingId: 8, employer: 'Socure', answeredAt: '2026-11-29T09:00:00Z' }]);
  const item = answersLib.read(hope.dir).answers.find((one) => one.text === OUR_HUBS);
  assert.deepEqual([item.scope, item.employers], ['employer', ['socure']], 'kept for Socure only');
  const carried = async (postingId) => (await h.call('GET', '/apply-review/' + postingId, null, hope.sub)).body.answers.some((answer) => answer.id === item.id);
  assert.equal(await carried(9), true, 'another Socure job carries it');
  assert.equal(await carried(10), false, 'Acme Data’s job does not, though it asks in the same words (1.80.13 carried it)');
  const referral = kept('How did you hear about us?', 'Employee referral');
  assert.equal(referral.scope, 'employer', 'a referral is about one employer');
  assert.equal(settle.settle(asked(SARDINE, SARDINE_SOURCES), personAt('Sardine'), [referral], null, { employer: 'Sardine' }), null, 'never another employer’s, though its list has the words');
  const judged = judgedSame('Do you live within 45 miles of one of Acme Data\'s talent hubs in the US?', OUR_HUBS, 'Acme Data');
  assert.equal(settle.settle(asked('Do you live within 45 miles of one of Acme Data\'s talent hubs in the US?', YES_NO), personAt('Acme Data'), answersLib.read(hope.dir).answers, null,
    { employer: 'Acme Data', judgements: judged }), null, 'nor by meaning');
});

test('essays stay per job: one approved before Career kept its jobs answers the job it went back with, and no other job', async () => {
  const ivy = h.person('ivy-essay'); h.job(ivy.sub, 8, { company: 'Example Freight Co Inc' });
  const pausedOn = async (postingId) => {
    const review = await h.call('GET', '/apply-review/' + postingId, null, ivy.sub);
    const approved = await h.call('POST', '/apply-runs', { postingId, packetDigest: review.body.packetDigest, approved: true }, ivy.sub);
    assert.equal(approved.code, 200, JSON.stringify(approved.body));
    const runId = approved.body.run.id;
    await h.call('POST', `/apply-runs/${runId}/bind`, {}, ivy.sub);await h.call('POST', `/apply-runs/${runId}/start`, {}, ivy.sub);
    const work = works.filter((one) => one.task.intentId === runId).at(-1);rows.set(work.id, { ...rows.get(work.id), state: 'completed' });
    h.port.accepted.set(work.id, { version: 2, intentId: runId, attempt: 1, requestDigest: work.task.requestDigest, outcome: 'paused',
      data: { reason: 'Paused. Nothing was submitted.', changes: [], pictures: [], uploads: [], handBacks: [],
        questions: [{ text: ESSAY, answer: null, from: '', keep: false, card: cardOf(runId, answersLib.questionId(ESSAY, 'textarea')) }] } });
    assert.equal((await h.call('POST', `/apply-runs/${runId}/sync`, {}, ivy.sub)).body.run.status, 'paused');
  };
  await pausedOn(7);await pausedOn(8);
  // Approved before Career kept an approval's jobs: in Saved answers with no job, and the question's put-back count names job 7.
  const key = kinds.key(ESSAY), at = '2026-11-29T03:00:02Z';
  answersLib.saveReviewed(ivy.dir, { ids: [answersLib.questionId(ESSAY, 'textarea')], text: ESSAY, value: 'At Example Freight Co I rebuilt our on-call rota after an outage.', key, source: 'review' });
  fs.writeFileSync(path.join(ivy.dir, 'answers-review.json'), JSON.stringify({ version: 1, live: [], questions: [{ key, text: ESSAY, kind: 'written', options: [], ids: [answersLib.questionId(ESSAY, 'textarea')],
    state: 'open', answer: null, reuse: { 7: 1 }, draftAsked: null, firstSeen: at, lastSeen: at }] }));
  const before = (await h.call('GET', '/answers-to-review', null, ivy.sub)).body.written.find((item) => item.text === ESSAY);
  assert.deepEqual(before.jobs.map((job) => job.postingId).sort(), [7, 8], 'before: both jobs wait on it, as the owner’s did');
  const shown = (await h.call('POST', '/answers-to-review/refresh', {}, ivy.sub)).body;
  assert.deepEqual(answersLib.read(ivy.dir).answers.find((one) => one.key === key).jobs, [7], 'given the job it went back with');
  const open = shown.written.find((item) => item.text === ESSAY);
  assert.deepEqual(open?.jobs.map((job) => job.postingId), [8], 'job 7 has its essay (1.80.13 left it waiting); job 8 is still the person’s to approve');
  assert.ok(shown.back.includes(7), 'and job 7 goes back with it');
});

test('a refresh asks Career’s specialist about the pair, and once it judged them the same the job goes back with the person’s own answer', async () => {
  const jay = h.person('jay-judged'); h.job(jay.sub, 8, { company: 'Socure' });
  answersLib.keep(jay.dir, [{ id: 'apply-' + 'd'.repeat(32), questionId: answersLib.questionId(HUBS_KEPT, 'radio'), question: HUBS_KEPT, value: 'No', postingId: 8, employer: 'Socure', answeredAt: '2026-11-29T09:00:00Z' }]);
  const review = await h.call('GET', '/apply-review/8', null, jay.sub);
  const runId = (await h.call('POST', '/apply-runs', { postingId: 8, packetDigest: review.body.packetDigest, approved: true }, jay.sub)).body.run.id;
  await h.call('POST', `/apply-runs/${runId}/bind`, {}, jay.sub);await h.call('POST', `/apply-runs/${runId}/start`, {}, jay.sub);
  const work = works.filter((one) => one.task.intentId === runId).at(-1);rows.set(work.id, { ...rows.get(work.id), state: 'completed' });
  h.port.accepted.set(work.id, { version: 2, intentId: runId, attempt: 1, requestDigest: work.task.requestDigest, outcome: 'paused',
    data: { reason: 'Paused. Nothing was submitted.', changes: [], pictures: [], uploads: [], handBacks: [],
      questions: [{ text: HUBS[0], answer: null, from: '', keep: false, card: cardOf(runId, answersLib.questionId(HUBS[0], 'radio')), options: YES_NO }] } });
  assert.equal((await h.call('POST', `/apply-runs/${runId}/sync`, {}, jay.sub)).body.run.status, 'paused');
  const asked = [];h.engineAsync = ({ args, extra }) => { asked.push({ args, request: JSON.parse(extra.CH_ANSWER_MATCHES) }); return { started: true }; };
  try {
    const first = (await h.call('POST', '/answers-to-review/refresh', {}, jay.sub)).body;
    assert.deepEqual([first.back, first.matching], [[], true], 'not settled yet; the specialist is asked');
    assert.deepEqual(asked.map((one) => one.args), [['answers-match']]);
    const pair = asked[0].request.pairs[0];
    assert.deepEqual([pair.a, pair.b, pair.employer], [HUBS[0], HUBS_KEPT, 'Socure']);
    // What the engine writes (jobhunter/answer_matches.py), only it.
    fs.writeFileSync(path.join(jay.dir, meaning.FILE), JSON.stringify({ version: 1, pairs: { [pair.key]: { same: true, at: new Date().toISOString(), request: asked[0].request.request } } }));
    const second = (await h.call('POST', '/answers-to-review/refresh', {}, jay.sub)).body;
    assert.deepEqual(second.back, [8], 'every question settles: the job goes back');
    const shown = second.automatic.find((item) => item.text === HUBS[0]);
    assert.deepEqual([shown?.answer.value, shown?.answer.source], ['No', 'saved'], 'with the answer she kept for Socure’s Tech hubs');
    assert.equal(asked.length, 1, 'a judged pair is not asked again');
  } finally { h.engineAsync = () => ({ started: false }); }
});
