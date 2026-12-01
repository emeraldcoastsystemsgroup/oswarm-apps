/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                  | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | A newer approval replaces a paused run (the owner's live data, 2026-11-28: runs Career paused at its five-minute wait for the person held their jobs for up to a day, and every newer approval with fresh documents was refused run_conflict). Over Career's real routes (the assisted application's, the fill-in queue's, Answers to review and Didn't go through) on made-up people's real stores, with the kernel's ticket port stood in at the harness boundary as a work record per ticket, and over lib/career-apply-runs.js itself for each state a run can hold its job in. Proved: a paused run with old documents is replaced by a newer approval of fresh documents (stopped with its reason, the newer run named on it and on its stopped event) and the computer then fills in the fresh documents; the newer approval, once on the computer (queued, running, waiting for the person) or at Ready, still refuses other documents with run_conflict; Go on on the replaced run refuses with its words and starts nothing; the question the replaced run raised stays with its job in Answers to review, is not given back again once answered, and the newer approval goes to the computer with the answer; Didn't go through does not list the replaced run beside the newer approval waiting in line; approved and paused runs are replaced, and queued, running, waiting, ready and any run that pressed Submit still conflict. Every case fails on Career 1.80.4.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { applyHarness } from './helpers/career-apply-fixture.mjs';

const require = createRequire(import.meta.url);
const uuid = (head, n) => head + '-0000-0000-0000-' + String(n).padStart(12, '0');
const START = 'When can you start?';
const PAUSED = 'Paused: Career waited 5 minutes for you to answer its question. Nothing was submitted. Press Go on to start again.';
const REPLACED = 'Replaced by a newer approval while it was paused. Nothing was submitted.';
const CONFLICT = 'Career is already filling in this job’s form with other documents. Stop it before approving these.';
const GO_ON = 'This application was replaced by a newer approval of the job, so it cannot go on. Nothing was submitted. Open the job again to go on with the newer approval.';
let h, runsLib, answersLib, cardId;
const works = [], rows = new Map();
before(async () => {
  h = await applyHarness();
  runsLib = require('../lib/career-apply-runs.js'); answersLib = require('../lib/career-apply-answers.js'); ({ cardId } = require('../lib/career-apply-sync.js'));
  let tickets = 0;
  h.port.createTicket = async (input) => { h.port.created.push(input); return { ticketId: uuid('a8100000', ++tickets) }; };
  h.port.startTicket = async (ticketId, input) => {
    const id = uuid('b8100000', works.length + 1), task = JSON.parse(Buffer.from(input.files[0].bytes).toString('utf8'));
    works.push({ id, ticketId, task }); rows.set(id, { id, ticketId, state: 'queued', executor: 'orbit-apply-v1' });
    return { envelope: { id } };
  };
  h.port.getTicketWork = async (ticketId) => [...rows.values()].filter((row) => row.ticketId === ticketId).map(({ ticketId: _t, ...row }) => ({ ...row }));
});
after(async () => { await h?.stop(); });

const runsOf = (one) => runsLib.read(one.dir).runs;
const workOf = (runId) => works.filter((work) => work.task.intentId === runId).at(-1);
const set = (work, patch) => rows.set(work.id, { ...rows.get(work.id), ...patch });
const sync = (one, runId) => h.call('POST', `/apply-runs/${runId}/sync`, {}, one.sub);
const sha = (text) => crypto.createHash('sha256').update(text).digest('hex');
const documentsOf = (work) => work.task.task.documents.map((doc) => doc.sha256);
async function reviewed(one) {
  const review = await h.call('GET', '/apply-review/7', null, one.sub);
  assert.equal(review.code, 200, JSON.stringify(review.body));
  return review.body.packetDigest;
}
const approve = async (one) => h.call('POST', '/apply-runs', { postingId: 7, packetDigest: await reviewed(one), approved: true }, one.sub);
async function bindAndStart(one, runId) {
  for (const step of ['bind', 'start']) { const done = await h.call('POST', `/apply-runs/${runId}/${step}`, {}, one.sub); assert.equal(done.code, 200, JSON.stringify(done.body)); }
}
/** Career paused the run at its wait for the person: the kernel's accepted answer, its question's card on the receipt. */
async function pausedOn(one, question) {
  const approved = await approve(one);
  assert.equal(approved.code, 200, JSON.stringify(approved.body));
  const runId = approved.body.run.id;
  await bindAndStart(one, runId);
  const work = workOf(runId);
  set(work, { state: 'completed' });
  h.port.accepted.set(work.id, { version: 2, intentId: runId, attempt: 1, requestDigest: work.task.requestDigest, outcome: 'paused',
    data: { reason: PAUSED, questions: [{ text: question, answer: null, from: '', keep: false, card: cardId(runId, answersLib.questionId(question, 'text')) }],
      changes: [], pictures: [], uploads: [], handBacks: [] } });
  assert.equal((await sync(one, runId)).body.run.status, 'paused');
  return runId;
}
/** Generate again wrote the job's résumé and cover letter again: new bytes, so a new packet to approve. */
function writtenAgain(one, n) {
  const resume = `%PDF-1.7\nDana Example resume, written again (${n})\n%%EOF`, cover = `%PDF-1.7\nDana Example cover, written again (${n})\n%%EOF`;
  fs.writeFileSync(path.join(one.folder, 'Resume_ATS.pdf'), resume); fs.writeFileSync(path.join(one.folder, 'CoverLetter.pdf'), cover);
  return [sha(resume), sha(cover)];
}
/** A paused run, then the job's documents written again and approved: the newer approval, which replaced it. */
async function replacedBy(one) {
  const old = await pausedOn(one, START), fresh = writtenAgain(one, 2), approved = await approve(one);
  assert.equal(approved.code, 200, 'the newer approval is not refused: ' + JSON.stringify(approved.body));
  return { old, newer: approved.body.run.id, fresh };
}

test('a paused run with old documents is replaced by a newer approval of fresh documents, which is what the computer then fills in', async () => {
  const dana = h.person('dana-paused-replace');
  const old = await pausedOn(dana, START), before = documentsOf(workOf(old)), fresh = writtenAgain(dana, 2);
  const approved = await approve(dana);
  assert.equal(approved.code, 200, 'no run_conflict: the paused run is not on the computer and nothing was submitted: ' + JSON.stringify(approved.body));
  const newer = approved.body.run.id, runs = runsOf(dana);
  assert.equal(approved.body.deduped, false);
  assert.notEqual(newer, old);
  assert.deepEqual([runs[old].status, runs[old].reason, runs[old].replacedBy, runs[old].live], ['stopped', REPLACED, newer, null]);
  assert.deepEqual(runs[old].events.at(-1), { at: runs[old].updatedAt, kind: 'stopped', replacedBy: newer }, 'the job’s history records what replaced it');
  assert.deepEqual([runs[newer].status, runs[newer].replaces], ['approved', old]);
  await bindAndStart(dana, newer);
  const now = documentsOf(workOf(newer));
  for (const digest of fresh) { assert.ok(now.includes(digest), 'the computer fills in the documents written again'); assert.ok(!before.includes(digest)); }
  assert.equal((await h.call('GET', '/apply-runs?postingId=7', null, dana.sub)).body.runs[0].id, newer, 'the job’s page reads the newer approval');
});

test('a running run still conflicts: the newer approval, queued, running or waiting for the person on the computer, refuses other documents', async () => {
  const eli = h.person('eli-running');
  const { newer } = await replacedBy(eli);
  await bindAndStart(eli, newer);
  const states = [[{ state: 'queued' }, 'queued'],
    [{ state: 'running', apply: { attempt: 1, state: 'filling', page: { label: 'My Information' }, pages: [] } }, 'running'],
    [{ state: 'running', apply: { attempt: 1, state: 'waiting_for_you', reason: { kind: 'sign-in', text: 'Sign in to the employer’s site.' } } }, 'waiting']];
  let n = 3;
  for (const [row, status] of states) {
    set(workOf(newer), row);
    assert.equal((await sync(eli, newer)).body.run.status, status);
    writtenAgain(eli, n++);
    const refused = await approve(eli);
    assert.deepEqual([refused.code, refused.body.code, refused.body.error], [409, 'run_conflict', CONFLICT], status);
    const run = runsOf(eli)[newer];
    assert.deepEqual([run.status, run.replacedBy], [status, undefined], `a ${status} run is not replaced`);
  }
  assert.equal(Object.values(runsOf(eli)).length, 2, 'no third run');
});

test('a run at Ready, filled and waiting for the person’s own Submit, still conflicts', async () => {
  const fay = h.person('fay-ready');
  const { newer } = await replacedBy(fay);
  await bindAndStart(fay, newer);
  set(workOf(newer), { state: 'running', apply: { attempt: 1, state: 'ready', page: { label: 'Review' }, pages: [], ready: 'Ready: check it and press Submit in the Chrome window.' } });
  assert.equal((await sync(fay, newer)).body.run.status, 'ready');
  writtenAgain(fay, 3);
  const refused = await approve(fay);
  assert.deepEqual([refused.code, refused.body.code, refused.body.error], [409, 'run_conflict', CONFLICT]);
  const run = runsOf(fay)[newer];
  assert.deepEqual([run.status, run.replacedBy], ['ready', undefined], 'the form waiting at Review keeps its job');
});

test('Go on on a replaced run refuses with words and starts nothing; the newer approval is the one that goes on', async () => {
  const gus = h.person('gus-go-on');
  const { old, newer, fresh } = await replacedBy(gus);
  const started = works.length, attempts = runsOf(gus)[old].attempts.length;
  const refused = await h.call('POST', `/apply-runs/${old}/go-on`, {}, gus.sub);
  assert.deepEqual([refused.code, refused.body.code, refused.body.error], [409, 'run_replaced', GO_ON]);
  assert.equal(works.length, started, 'nothing started on the computer');
  const run = runsOf(gus)[old];
  assert.deepEqual([run.status, run.reason, run.attempts.length], ['stopped', REPLACED, attempts], 'no attempt published, still replaced');
  assert.equal((await h.call('POST', `/apply-runs/${newer}/bind`, {}, gus.sub)).code, 200);
  const going = await h.call('POST', `/apply-runs/${newer}/go-on`, {}, gus.sub);
  assert.deepEqual([going.code, going.body.run?.status], [200, 'queued'], JSON.stringify(going.body));
  for (const digest of fresh) assert.ok(documentsOf(workOf(newer)).includes(digest), 'with the documents approved last');
});

test('the question the replaced run raised stays with its job in Answers to review, and the newer approval goes with the answer', async () => {
  const hal = h.person('hal-questions');
  const old = await pausedOn(hal, START), fresh = writtenAgain(hal, 2);
  // The queue's own approval (POST /apply-batch), as Apply for me makes it, of the documents written again.
  const queued = await h.call('POST', '/apply-batch', { jobs: [{ postingId: 7, packetDigest: await reviewed(hal) }], approved: true }, hal.sub);
  assert.equal(queued.code, 200, JSON.stringify(queued.body));
  assert.deepEqual(queued.body.refused, [], 'not refused with run_conflict');
  const newer = queued.body.queue.entries[0].runId;
  assert.equal(runsOf(hal)[old].replacedBy, newer);
  const listed = (await h.call('GET', '/answers-to-review', null, hal.sub)).body, question = listed.plain.find((item) => item.text === START);
  assert.ok(question, 'the question is still the person’s to answer: ' + JSON.stringify(listed));
  assert.deepEqual([question.jobs.map((job) => [job.postingId, job.live]), listed.count, listed.jobs], [[[7, false]], 1, 1], 'with its job, which it holds up');
  const answered = await h.call('POST', '/answers-to-review/approve', { key: question.key, value: 'Two weeks after an offer.', how: 'own' }, hal.sub);
  assert.equal(answered.code, 200, JSON.stringify(answered.body));
  assert.deepEqual([answered.body.count, answered.body.back], [0, [7]], 'answered; the job is in line already');
  const again = await h.call('POST', '/answers-to-review/refresh', {}, hal.sub);
  assert.deepEqual([again.code, again.body.count, again.body.back], [200, 0, []], 'the answer is not given back again to the job in line');
  // The queue starts the job: the newer approval takes the answer before its first start and goes with it.
  const moved = await h.call('POST', '/apply-batch/advance', {}, hal.sub);
  assert.equal(moved.code, 200, JSON.stringify(moved.body));
  const work = works.at(-1), carried = work.task.task.answers.find((item) => item.id === answersLib.questionId(START, 'text'));
  assert.notEqual(work.task.intentId, old);
  assert.equal(carried?.value, 'Two weeks after an offer.', 'the run on the computer carries the answer');
  for (const digest of fresh) assert.ok(documentsOf(work).includes(digest), 'and the documents written again');
});

test('Didn’t go through does not list the replaced run beside its newer approval waiting in line', async () => {
  const ivy = h.person('ivy-didnt');
  await pausedOn(ivy, START);
  const before = (await h.call('GET', '/didnt-go-through', null, ivy.sub)).body;
  assert.deepEqual(before.items.map((item) => [item.postingId, item.action]), [[7, 'go-on']], 'the paused run is listed with Go on');
  writtenAgain(ivy, 2);
  const queued = await h.call('POST', '/apply-batch', { jobs: [{ postingId: 7, packetDigest: await reviewed(ivy) }], approved: true }, ivy.sub);
  assert.deepEqual([queued.code, queued.body.refused], [200, []], JSON.stringify(queued.body));
  const after = (await h.call('GET', '/didnt-go-through', null, ivy.sub)).body;
  assert.deepEqual([after.count, after.items], [0, []], 'the job waits in line with its newer approval: ' + JSON.stringify(after.items));
});

test('exactly which runs holding a job a newer approval replaces: approved and paused; queued, running, waiting, ready and any that pressed Submit conflict', () => {
  assert.deepEqual(Object.keys(runsLib.REPLACED), ['approved', 'paused']);
  const built = (digest) => ({ task: { postingId: 7, url: 'https://example.wd1.myworkdayjobs.com/en-US/External/job/Office-Manager_R100' }, site: { id: 'workday' }, links: [], packetDigest: digest.repeat(64) });
  const posting = { title: 'Office Manager', company: 'Example Freight Co' }, now = Date.now(), at = new Date(now).toISOString();
  const cases = [['approved', {}, true], ['paused', {}, true], ['queued', {}, false], ['running', {}, false], ['waiting', {}, false], ['ready', {}, false],
    ['paused', { pressedByCareer: true }, false], ['paused', { submittedAt: at }, false], ['approved', { submittedBy: 'career' }, false]];
  for (const [n, [status, extra, replaced]] of cases.entries()) {
    const dir = path.join(h.root, 'replace-table-' + n); fs.mkdirSync(dir, { recursive: true });
    const first = runsLib.approve(dir, built('a'), posting, now).run;
    runsLib.update(dir, first.id, { status, ...extra }, now);
    const said = `${status} ${JSON.stringify(extra)}`;
    if (!replaced) {
      assert.throws(() => runsLib.approve(dir, built('b'), posting, now + 1000), (error) => error.code === 'run_conflict', said);
      assert.equal(runsLib.get(dir, first.id).status, status, said);
      continue;
    }
    const next = runsLib.approve(dir, built('b'), posting, now + 1000).run, was = runsLib.get(dir, first.id);
    assert.deepEqual([was.status, was.reason, was.replacedBy, next.replaces], ['stopped', runsLib.REPLACED[status], next.id, first.id], said);
    assert.equal(runsLib.approve(dir, built('b'), posting, now + 2000).run.id, next.id, 'the same packet again is the same run');
  }
});
