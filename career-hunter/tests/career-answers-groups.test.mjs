/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                  | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.16 (the quality plan of 2026-11-30, item 3, "each question shown once": 61 questions came to the owner across 85 job-question pairs as 120 cards; "How did you hear about Sardine?", "...about Form Energy?" and "...about us?" were three cards). Over Career's real routes on made-up people's real stores, the kernel's ticket port stood in as a work record per ticket (employers made up). Proved: four jobs at four employers paused on where the person heard of them, in four wordings, are one card on Answers to review (the wording with the most choices leads, every job listed with the words it was asked in, the other wordings listed with their choices), and one approval answers every wording in its own choices and puts each of those jobs back, while a wording whose list has no such choice stays the person's, said so; a question about the employer itself asked at two employers stays two cards, and two at one employer are one; written questions are never grouped; two questions that differ only in a number are never one, even when the specialist judged them the same, while a pair it judged the same with nothing to tell them apart is one card; a refresh asks the specialist about two open questions that may be one (sharing most of their words); a forged or stale other wording is refused or said back, never answered. Red on 1.80.15, which shows a card per wording and refuses `also`.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { applyHarness } from './helpers/career-apply-fixture.mjs';

const require = createRequire(import.meta.url);
const uuid = (head, n) => head + '-0000-0000-0000-' + String(n).padStart(12, '0');
const HEARD = { 21: 'How did you hear about Brightwave Labs?', 22: 'How did you hear about Corvid Systems?', 23: 'How did you hear about us?', 24: 'How did you hear about Quarry Point?' };
const SOURCES = ['LinkedIn', 'Indeed', 'Company website', 'Other'], NARROW = ['Indeed', 'Glassdoor', 'Other'];
/** Job 25 is a second job at Brightwave Labs, filed as its legal name (Career keys an employer without Inc.). */
const COMPANIES = { 21: 'Brightwave Labs', 22: 'Corvid Systems', 23: 'Tallgrass Foods', 24: 'Quarry Point', 25: 'Brightwave Labs Inc.' };
let h, cardOf, questionId, meaning;
const works = [], rows = new Map();
before(async () => {
  h = await applyHarness();
  ({ cardId: cardOf } = require('../lib/career-apply-sync.js')); ({ questionId } = require('../lib/career-apply-answers.js')); meaning = require('../lib/career-answers-meaning.js');
  let tickets = 0;
  h.port.createTicket = async (input) => { h.port.created.push(input); return { ticketId: uuid('a6100000', ++tickets) }; };
  h.port.startTicket = async (ticketId, input) => {
    const id = uuid('b6100000', works.length + 1), task = JSON.parse(Buffer.from(input.files[0].bytes).toString('utf8'));
    works.push({ id, ticketId, task }); rows.set(id, { id, ticketId, state: 'queued', executor: 'orbit-apply-v1' });
    return { envelope: { id } };
  };
  h.port.getTicketWork = async (ticketId) => [...rows.values()].filter((row) => row.ticketId === ticketId).map(({ ticketId: _t, ...row }) => ({ ...row }));
});
after(async () => { await h?.stop(); });

const workOf = (runId) => works.filter((work) => work.task.intentId === runId).at(-1);
const list = (sub) => h.call('GET', '/answers-to-review', null, sub);
const approve = (sub, body) => h.call('POST', '/answers-to-review/approve', body, sub);
const savedAnswers = (dir) => JSON.parse(fs.readFileSync(path.join(dir, 'apply_profile.json'), 'utf8')).answers;
const latestRun = (dir, postingId) => Object.values(JSON.parse(fs.readFileSync(path.join(dir, 'apply-runs.json'), 'utf8')).runs).filter((run) => run.postingId === postingId).sort((a, b) => a.createdAt.localeCompare(b.createdAt)).at(-1);
const input = (dir, run) => JSON.parse(fs.readFileSync(path.join(dir, `apply-${run.id}-1.json`), 'utf8'));
async function approveRun(sub, postingId) {
  const review = await h.call('GET', '/apply-review/' + postingId, null, sub);
  assert.equal(review.code, 200, JSON.stringify(review.body));
  const runId = (await h.call('POST', '/apply-runs', { postingId, packetDigest: review.body.packetDigest, approved: true }, sub)).body.run.id;
  assert.equal((await h.call('POST', '/apply-runs/' + runId + '/bind', {}, sub)).code, 200);
  assert.equal((await h.call('POST', '/apply-runs/' + runId + '/start', {}, sub)).code, 200);
  return runId;
}
/** A run that paused on questions nobody answered: [[words, field kind, options]], each card named on the receipt with its choices. */
async function pausedOn(sub, postingId, questions) {
  const runId = await approveRun(sub, postingId), work = workOf(runId);
  rows.set(work.id, { ...rows.get(work.id), state: 'completed' });
  h.port.accepted.set(work.id, { version: 2, intentId: runId, attempt: 1, requestDigest: work.task.requestDigest, outcome: 'paused',
    data: { reason: 'Paused: Career waited 5 minutes for you to answer its question. Nothing was submitted. Press Go on to start again.',
      questions: questions.map(([text, kind, options = []]) => ({ text, answer: null, from: '', keep: false, card: cardOf(runId, questionId(text, kind)), ...(options.length ? { options } : {}) })),
      changes: [], pictures: [], uploads: [], handBacks: [] } });
  assert.equal((await h.call('POST', '/apply-runs/' + runId + '/sync', {}, sub)).body.run.status, 'paused');
  return runId;
}
/** A made-up person with jobs at made-up employers (posting id to employer). */
function someone(sub, ids) {
  const person = h.person(sub);
  for (const id of ids) h.job(sub, id, { company: COMPANIES[id] });
  return person;
}
const jobsOf = (card) => card.jobs.map((job) => job.postingId).sort((a, b) => a - b);

test('the same question asked by four employers in four wordings is one card, and one answer settles every wording in its own choices', async () => {
  const ana = someone('ana-groups', [21, 22, 23, 24]);
  await pausedOn(ana.sub, 21, [[HEARD[21], 'text']]);
  await pausedOn(ana.sub, 22, [[HEARD[22], 'text']]);
  await pausedOn(ana.sub, 23, [[HEARD[23], 'select', SOURCES]]);
  await pausedOn(ana.sub, 24, [[HEARD[24], 'select', NARROW]]);
  const shown = (await list(ana.sub)).body;
  assert.equal(shown.plain.length, 1, `one card for one question: ${shown.plain.map((one) => one.text).join(' | ')}`);
  assert.deepEqual([shown.count, shown.jobs], [1, 4], 'one question waits, holding up four jobs');
  const card = shown.plain[0];
  assert.equal(card.text, HEARD[23], 'the wording with the most choices leads');
  assert.deepEqual(card.options, SOURCES, 'its own choices');
  assert.deepEqual(jobsOf(card), [21, 22, 23, 24], 'every job it holds is listed under it');
  assert.deepEqual(card.jobs.filter((job) => job.asked).map((job) => [job.postingId, job.asked]).sort(), [[21, HEARD[21]], [22, HEARD[22]], [24, HEARD[24]]], 'a job asked in other words says them');
  assert.ok(card.jobs.every((job) => job.posting && job.company), 'each job keeps its own context');
  assert.deepEqual(card.also.map((one) => one.text).sort(), [HEARD[21], HEARD[22], HEARD[24]].sort(), 'the other wordings');
  assert.deepEqual(card.also.find((one) => one.text === HEARD[24]).options, NARROW, 'with their own choices');
  assert.equal(card.scope, 'general', 'where the person heard of a job is the same answer at every employer');

  const approved = await approve(ana.sub, { key: card.key, value: 'LinkedIn', how: 'own', also: card.also.map((one) => one.key) });
  assert.equal(approved.code, 200, JSON.stringify(approved.body));
  assert.deepEqual(approved.body.also.map((one) => [one.jobs[0], one.value]).sort(), [[21, 'LinkedIn'], [22, 'LinkedIn']], 'the boxes take the words');
  assert.deepEqual(approved.body.missed.map((one) => one.key), [card.also.find((one) => one.text === HEARD[24]).key], 'a list with no such choice is not answered');
  assert.match(approved.body.missed[0].why, /no choice that says “LinkedIn”/);
  assert.deepEqual([...approved.body.back].sort((a, b) => a - b), [21, 22, 23], 'every job of every answered wording goes back in Fill in several');
  const kept = savedAnswers(ana.dir);
  for (const id of [21, 22, 23]) assert.equal(kept.find((item) => item.text === HEARD[id])?.value, 'LinkedIn', `kept for “${HEARD[id]}”`);
  assert.equal(kept.some((item) => item.text === HEARD[24]), false, 'nothing kept for the wording that could not take it');
  for (const id of [21, 22]) {
    const carried = input(ana.dir, latestRun(ana.dir, id)).task.answers.find((item) => item.id === questionId(HEARD[id], 'text'));
    assert.equal(carried?.value, 'LinkedIn', `job ${id}'s new approval carries the answer under its own question's id`);
  }
  const after = (await list(ana.sub)).body;
  assert.deepEqual(after.plain.map((one) => [one.text, jobsOf(one)]), [[HEARD[24], [24]]], 'only the wording whose list has no such choice is still the person’s');
});

test('scope: a question about the employer itself groups only at one employer; a written question is never grouped', async () => {
  const ben = someone('ben-groups', [21, 22, 25]);
  const AT = (company) => `Have you previously interviewed with ${company}?`;
  await pausedOn(ben.sub, 21, [[AT('Brightwave Labs'), 'text'], ['Why do you want to work at Brightwave Labs?', 'textarea']]);
  await pausedOn(ben.sub, 22, [[AT('Corvid Systems'), 'text'], ['Why do you want to work at Corvid Systems?', 'textarea']]);
  await pausedOn(ben.sub, 25, [['Have you previously interviewed with us?', 'text']]);
  const shown = (await list(ben.sub)).body;
  const plain = shown.plain.map((one) => [[one.text, ...(one.also || []).map((other) => other.text)].sort(), jobsOf(one)]).sort((a, b) => a[1][0] - b[1][0]);
  assert.deepEqual(plain, [[[AT('Brightwave Labs'), 'Have you previously interviewed with us?'], [21, 25]], [[AT('Corvid Systems')], [22]]],
    'Brightwave Labs\' two wordings are one card; Corvid Systems\' is its own');
  assert.equal(shown.plain.find((one) => one.jobs.length === 2).scope, 'employer');
  assert.deepEqual(shown.written.map((one) => jobsOf(one)).sort(), [[21], [22]], 'an essay is each job\'s: never one card for two employers');
  assert.equal(shown.count, 4);
  // One answer at Brightwave Labs answers both of its wordings and nothing at Corvid Systems.
  const brightwave = shown.plain.find((one) => one.jobs.length === 2);
  const approved = await approve(ben.sub, { key: brightwave.key, value: 'No', how: 'own', also: brightwave.also.map((one) => one.key) });
  assert.equal(approved.code, 200, JSON.stringify(approved.body));
  assert.deepEqual(approved.body.missed, []);
  const left = (await list(ben.sub)).body.plain.map((one) => one.text);
  assert.deepEqual(left, [AT('Corvid Systems')], 'the other employer\'s question is still the person\'s');
  const brightwaveKept = savedAnswers(ben.dir).filter((item) => /interviewed/.test(item.text)).map((item) => [item.text, item.value, item.employers || []]).sort();
  assert.deepEqual(brightwaveKept, [[AT('Brightwave Labs'), 'No', []], ['Have you previously interviewed with us?', 'No', ['brightwave labs']]],
    'both wordings kept; the one that says "us" only for Brightwave Labs (the named one names it)');
  // A wording that is not one question with the card is refused as one of its wordings, never answered.
  const corvid = (await list(ben.sub)).body.plain[0];
  const essay = (await list(ben.sub)).body.written.find((one) => jobsOf(one)[0] === 22);
  const forged = await approve(ben.sub, { key: corvid.key, value: 'No', how: 'own', also: [essay.key] });
  assert.equal(forged.code, 200, JSON.stringify(forged.body));
  assert.deepEqual(forged.body.missed.map((one) => [one.key, one.why]), [[essay.key, 'It is no longer the same question.']]);
  assert.equal(savedAnswers(ben.dir).some((item) => item.text === 'Why do you want to work at Corvid Systems?'), false, 'the essay was not answered with it');
  for (const bad of [{ also: 'nope' }, { also: [corvid.key] }, { also: Array.from({ length: 21 }, (_, n) => 'k:' + String(n).padStart(32, '0')) }])
    assert.equal((await approve(ben.sub, { key: corvid.key, value: 'No', how: 'own', ...bad })).code, 400, JSON.stringify(bad));
});

test('meaning: numbers and negations keep two questions apart even when the specialist judged them one; a pair judged one with nothing between them is one card; a refresh asks about a near pair', async () => {
  const cy = someone('cy-groups', [21, 22, 23, 24]);
  const FIVE = 'Do you hold 5 years of Python experience?', THREE = 'Do you hold 3 years of Python experience?';
  const ONCALL = 'Are you comfortable joining an on-call rotation for production systems?', PAGER = 'Are you comfortable carrying a pager for production systems on weekends?';
  await pausedOn(cy.sub, 21, [[FIVE, 'text']]); await pausedOn(cy.sub, 22, [[THREE, 'text']]);
  await pausedOn(cy.sub, 23, [[ONCALL, 'text']]); await pausedOn(cy.sub, 24, [[PAGER, 'text']]);
  const before = (await list(cy.sub)).body;
  assert.equal(before.plain.length, 4, `four different questions: ${before.plain.map((one) => one.text).join(' | ')}`);
  // A refresh asks the specialist whether the two on-call questions are one; the engine's start is recorded.
  h.asyncCalls.length = 0; h.engineAsync = () => ({ started: true });
  const refreshed = await h.call('POST', '/answers-to-review/refresh', {}, cy.sub);
  assert.equal(refreshed.code, 200, JSON.stringify(refreshed.body));
  const asked = h.asyncCalls.find((call) => call.args[0] === 'answers-match');
  assert.ok(asked, 'the specialist is asked');
  const pairs = JSON.parse(asked.extra.CH_ANSWER_MATCHES).pairs.map((pair) => [pair.a, pair.b].sort());
  assert.ok(pairs.some((pair) => pair.join('|') === [ONCALL, PAGER].sort().join('|')), `the near pair is asked: ${JSON.stringify(pairs)}`);
  assert.ok(!pairs.some((pair) => pair.join('|') === [FIVE, THREE].sort().join('|')), 'never a pair whose numbers differ');
  h.engineAsync = null;
  // The specialist's judgements, as the engine writes them: both pairs "the same".
  const form = (text, company) => meaning.normalised(text, company);
  const judged = { [meaning.pairKey(form(FIVE, COMPANIES[21]), form(THREE, COMPANIES[22]))]: { same: true, at: new Date().toISOString() },
    [meaning.pairKey(form(ONCALL, COMPANIES[23]), form(PAGER, COMPANIES[24]))]: { same: true, at: new Date().toISOString() } };
  fs.writeFileSync(path.join(cy.dir, 'answer-matches.json'), JSON.stringify({ version: 1, pairs: judged }), { mode: 0o600 });
  const after = (await list(cy.sub)).body;
  const cards = after.plain.map((one) => jobsOf(one)).sort((a, b) => a[0] - b[0]);
  assert.deepEqual(cards, [[21], [22], [23, 24]], 'the on-call pair is one card; five years and three years never are');
});
