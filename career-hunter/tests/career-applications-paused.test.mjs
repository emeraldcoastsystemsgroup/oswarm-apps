/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                  | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.15 (the owner, 2026-11-30 about 02:30 UTC: "lets stop the resume submitting and focus on improving the quality of the application"; the quality plan of that night, item 1: Apply for me was off and Fill in several had ended, yet Answers to review's five-minute refresh put Samsara's job back and the every-minute tick started it on his Chrome). Applications paused over Career's real routes on made-up people's real stores, with the kernel's ticket port stood in at the harness boundary as a work record per ticket. Proved: the switch is the person's own on Saved answers, off by default, saved with the revision the page read and Undo; while it is on, the person's own approval of one job and of Fill in several, the start of an approved job and Go on (one job's and the queue's) are refused with its words and start nothing; Fill in several's advance and tick read the job on the computer and start no other, saying why, and every queue answer says paused; Apply for me's step chooses and approves nothing; and Answers to review neither puts back the job an approved answer reaches nor the job the record settles, so no queue is made again: the answer is kept, and each job says it was not put back because applications are paused. Off again, the same refresh puts the jobs back. Red on 1.80.13, which had no such switch.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { applyHarness } from './helpers/career-apply-fixture.mjs';

const require = createRequire(import.meta.url);
const uuid = (head, n) => head + '-0000-0000-0000-' + String(n).padStart(12, '0');
const COUNTRY = 'What country are you based in?', LICENCE = 'Do you hold a current forklift operator licence?';
let h, cardOf, answersLib, paused;
const works = [], rows = new Map();
before(async () => {
  h = await applyHarness();
  ({ cardId: cardOf } = require('../lib/career-apply-sync.js')); answersLib = require('../lib/career-apply-answers.js'); paused = require('../lib/career-apply-paused.js');
  let tickets = 0;
  h.port.createTicket = async (input) => { h.port.created.push(input); return { ticketId: uuid('a6000000', ++tickets) }; };
  h.port.startTicket = async (ticketId, input) => {
    const id = uuid('b6000000', works.length + 1), task = JSON.parse(Buffer.from(input.files[0].bytes).toString('utf8'));
    works.push({ id, ticketId, task }); rows.set(id, { id, ticketId, state: 'queued', executor: 'orbit-apply-v1' });
    return { envelope: { id } };
  };
  h.port.getTicketWork = async (ticketId) => [...rows.values()].filter((row) => row.ticketId === ticketId).map(({ ticketId: _t, ...row }) => ({ ...row }));
  h.engineAsync = () => ({ started: false });
});
after(async () => { await h?.stop(); });

const workOf = (runId) => works.filter((work) => work.task.intentId === runId).at(-1);
const reviewed = async (sub, postingId) => (await h.call('GET', '/apply-review/' + postingId, null, sub)).body.packetDigest;
const json = (dir, name) => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
/** Approve one job's exact packet and start it, as the job page does. @returns {Promise<string>} The run. */
async function approveRun(sub, postingId) {
  const runId = (await h.call('POST', '/apply-runs', { postingId, packetDigest: await reviewed(sub, postingId), approved: true }, sub)).body.run.id;
  assert.equal((await h.call('POST', `/apply-runs/${runId}/bind`, {}, sub)).code, 200);
  assert.equal((await h.call('POST', `/apply-runs/${runId}/start`, {}, sub)).code, 200);
  return runId;
}
/** A run that paused on questions nobody answered: the kernel's accepted answer names each card. */
async function pausedOn(sub, postingId, questions) {
  const runId = await approveRun(sub, postingId), work = workOf(runId);
  rows.set(work.id, { ...rows.get(work.id), state: 'completed' });
  h.port.accepted.set(work.id, { version: 2, intentId: runId, attempt: 1, requestDigest: work.task.requestDigest, outcome: 'paused',
    data: { reason: 'Paused: Career waited for you to answer its questions. Nothing was submitted.', changes: [], pictures: [], uploads: [], handBacks: [],
      questions: questions.map(([text, kind]) => ({ text, answer: null, from: '', keep: false, card: cardOf(runId, answersLib.questionId(text, kind)) })) } });
  assert.equal((await h.call('POST', `/apply-runs/${runId}/sync`, {}, sub)).body.run.status, 'paused');
  return runId;
}
/** Switch Applications paused as the Saved answers page does. @returns {Promise<object>} What the route answered. */
async function pause(sub, on) {
  const page = (await h.call('GET', '/saved-answers', null, sub)).body;
  return h.call('POST', '/saved-answers', { revision: page.revision, paused: { on } }, sub);
}
const refusedPaused = (answer, what) => assert.deepEqual([answer.code, answer.body?.code, answer.body?.error], [409, 'applications_paused', paused.WORDS], what);

test('Applications paused is the person’s own switch on Saved answers: off by default, saved with the page’s revision, with Undo', async () => {
  const ann = h.person('ann-paused-switch');
  const page = (await h.call('GET', '/saved-answers', null, ann.sub)).body;
  assert.deepEqual(page.paused, { on: false, since: null }, 'off unless the person switched it on');
  const on = await pause(ann.sub, true);
  assert.equal(on.code, 200, JSON.stringify(on.body));
  assert.equal(on.body.paused.on, true);
  assert.ok(Number.isFinite(Date.parse(on.body.paused.since)), 'it says since when');
  assert.deepEqual(json(ann.dir, 'apply_profile.json').applications_paused, on.body.paused, 'kept beside the other Saved answers');
  assert.equal((await h.call('POST', '/saved-answers', { revision: on.body.revision, paused: { on: 'yes' } }, ann.sub)).code, 400, 'on or off only');
  assert.equal((await h.call('POST', '/saved-answers', { revision: page.revision, paused: { on: false } }, ann.sub)).body.code, 'answers_changed', 'the revision the page read');
  const undone = await h.call('POST', '/saved-answers', { revision: on.body.revision, undo: on.body.undo }, ann.sub);
  assert.deepEqual([undone.code, undone.body.paused.on], [200, false], 'Undo puts it back');
});

test('while paused, the person’s own approval, a start and Go on are refused with its words, and nothing starts', async () => {
  const ben = h.person('ben-paused-own'); h.job(ben.sub, 8, { company: 'Sample Freight 8' });
  const approved = (await h.call('POST', '/apply-runs', { postingId: 7, packetDigest: await reviewed(ben.sub, 7), approved: true }, ben.sub)).body.run.id;
  assert.equal((await h.call('POST', `/apply-runs/${approved}/bind`, {}, ben.sub)).code, 200);
  const stopped = await pausedOn(ben.sub, 8, [[LICENCE, 'select']]), started = works.length;
  assert.equal((await pause(ben.sub, true)).code, 200);
  refusedPaused(await h.call('POST', '/apply-runs', { postingId: 7, packetDigest: await reviewed(ben.sub, 7), approved: true }, ben.sub), 'one job approved by the person');
  refusedPaused(await h.call('POST', '/apply-batch', { jobs: [{ postingId: 7, packetDigest: await reviewed(ben.sub, 7) }], approved: true }, ben.sub), 'Fill in several approved by the person');
  refusedPaused(await h.call('POST', `/apply-runs/${approved}/start`, {}, ben.sub), 'an approved job is not started');
  refusedPaused(await h.call('POST', `/apply-runs/${stopped}/go-on`, {}, ben.sub), 'a paused run does not go on');
  assert.equal(works.length, started, 'the kernel was asked to start nothing');
  assert.equal(fs.existsSync(path.join(ben.dir, 'apply-batch.json')), false, 'no fill-in queue was made');
  assert.equal((await pause(ben.sub, false)).code, 200);
  assert.equal((await h.call('POST', `/apply-runs/${approved}/start`, {}, ben.sub)).code, 200, 'off again, the approved job starts');
});

test('while paused, Fill in several’s advance and tick read the job on the computer and start no other, and say why', async () => {
  const cam = h.person('cam-paused-queue'); h.job(cam.sub, 8, { company: 'Sample Freight 8' });
  const jobs = [{ postingId: 7, packetDigest: await reviewed(cam.sub, 7) }, { postingId: 8, packetDigest: await reviewed(cam.sub, 8) }];
  assert.equal((await h.call('POST', '/apply-batch', { jobs, approved: true }, cam.sub)).code, 200);
  assert.equal((await pause(cam.sub, true)).code, 200);
  const before = works.length;
  for (const route of ['/apply-batch/advance', '/apply-batch/tick']) {
    const moved = await h.call('POST', route, {}, cam.sub);
    assert.equal(moved.code, 200, JSON.stringify(moved.body));
    assert.deepEqual([moved.body.queue.reason, moved.body.queue.entries.map((entry) => entry.state)], [paused.WORDS, ['waiting', 'waiting']], route + ' starts nothing and says why');
    assert.equal(moved.body.paused.on, true);
  }
  refusedPaused(await h.call('POST', '/apply-batch/go-on', {}, cam.sub), 'Go on of the queue');
  assert.equal(works.length, before, 'the kernel was asked to start nothing');
  assert.equal((await h.call('GET', '/apply-batch', null, cam.sub)).body.paused.words, paused.WORDS, 'the panel reads it');
  assert.equal((await pause(cam.sub, false)).code, 200);
  const going = await h.call('POST', '/apply-batch/advance', {}, cam.sub);
  assert.deepEqual([going.body.queue.current?.postingId, works.length], [7, before + 1], 'off again, the first job starts');
});

test('while paused, Apply for me’s step chooses, approves and writes nothing', async () => {
  const dee = h.person('dee-paused-for-me');
  const page = (await h.call('GET', '/saved-answers', null, dee.sub)).body;
  assert.equal((await h.call('POST', '/saved-answers', { revision: page.revision, applyForMe: { on: true } }, dee.sub)).code, 200);
  assert.equal((await pause(dee.sub, true)).code, 200);
  const ticked = await h.call('POST', '/apply-batch/tick', {}, dee.sub);
  assert.equal(ticked.code, 200, JSON.stringify(ticked.body));
  assert.deepEqual(ticked.body.applyForMe, { on: true, paused: true, note: paused.WORDS });
  for (const name of ['apply-batch.json', 'apply-for-me.json']) assert.equal(fs.existsSync(path.join(dee.dir, name)), false, name + ' is not written');
});

test('the 11-30 case: with Apply for me off and Fill in several ended, neither an answer nor the record puts a job back while paused', async () => {
  const eve = h.person('eve-paused-back'); h.job(eve.sub, 8, { company: 'Sample Freight 8' }); h.job(eve.sub, 9, { company: 'Sample Freight 9' });
  // Fill in several had ended: the person stopped it.
  assert.equal((await h.call('POST', '/apply-batch', { jobs: [{ postingId: 9, packetDigest: await reviewed(eve.sub, 9) }], approved: true }, eve.sub)).code, 200);
  assert.equal((await h.call('POST', '/apply-batch/stop', {}, eve.sub)).code, 200);
  await pausedOn(eve.sub, 7, [[COUNTRY, 'select']]);
  await pausedOn(eve.sub, 8, [[LICENCE, 'select']]);
  assert.equal((await pause(eve.sub, true)).code, 200);
  const queue = fs.readFileSync(path.join(eve.dir, 'apply-batch.json'), 'utf8');
  // The career-answers-review schedule's refresh: the record settles job 7's only question.
  const refreshed = await h.call('POST', '/answers-to-review/refresh', {}, eve.sub);
  assert.equal(refreshed.code, 200, JSON.stringify(refreshed.body));
  assert.deepEqual([refreshed.body.back, refreshed.body.refused.map((item) => [item.postingId, item.code])], [[], [[7, 'applications_paused']]], 'the record’s job stays (1.80.13 put it back)');
  assert.equal(refreshed.body.paused.on, true);
  const question = refreshed.body.plain.find((item) => item.text === LICENCE);
  const approved = await h.call('POST', '/answers-to-review/approve', { key: question.key, value: 'No', how: 'own' }, eve.sub);
  assert.equal(approved.code, 200, JSON.stringify(approved.body));
  assert.deepEqual([approved.body.back, approved.body.refused.map((item) => [item.postingId, item.code, item.why])], [[], [[8, 'applications_paused', paused.WORDS]]], 'the answer is kept; its job stays');
  assert.ok(answersLib.read(eve.dir).answers.some((item) => item.text === LICENCE && item.value === 'No'), 'the person’s answer is kept in Saved answers');
  assert.equal(fs.readFileSync(path.join(eve.dir, 'apply-batch.json'), 'utf8'), queue, 'no queue was made again and nothing went in line');
  assert.equal((await pause(eve.sub, false)).code, 200);
  const back = await h.call('POST', '/answers-to-review/refresh', {}, eve.sub);
  assert.deepEqual(back.body.back.sort(), [7, 8], 'off again, every job whose questions settle goes back');
  assert.deepEqual(json(eve.dir, 'apply-batch.json').entries.filter((entry) => entry.state === 'waiting').map((entry) => [entry.postingId, entry.by]).sort(),
    [[7, 'answers-to-review'], [8, 'answers-to-review']]);
});
