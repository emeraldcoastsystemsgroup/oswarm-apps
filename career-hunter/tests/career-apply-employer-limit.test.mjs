/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                  | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | The employer limit holds in Fill in several and in Answers to review's put-back (the owner's queue, 2026-11-29 about 03:00 UTC: his "Most applications to one employer" is 2, yet three jobs at one employer waited in line while a fourth there was applied, and two at another beside a third sent there; Answers to review had put every one back when he answered a question they waited on; employers and jobs renamed). Over Career's real routes (the assisted application's, the fill-in queue's, Answers to review and Saved answers) on made-up people's real stores (the engine's own SQLite schemas, packet folders, apply-runs.json and apply-batch.json), with the kernel's ticket port stood in at the harness boundary as a work record per ticket. Proved: the owner's shape (one applied, three put back, a limit of two) starts exactly one and ends the other two skipped with the jobs that fill the limit, their approvals stopped with the same words, and the queue goes on to the next job; an employer under the limit is unaffected and every job put back starts in turn, each marked as Answers to review's; a job the person approved by hand is marked theirs and starts though its employer's limit is filled; a queue kept before the marker stays readable and its unmarked entries are held to the limit; the put-back itself sends back no job past the limit, refuses it with code employer_limit and the words naming the jobs that fill it, leaves its paused run as it is, and does so again on a refresh; jobs the limit holds back take none of a put-back's room. Every case fails on Career 1.80.5.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { applyHarness, packageRoot } from './helpers/career-apply-fixture.mjs';

const require = createRequire(import.meta.url);
const toolchain = process.env.STORE_CI_TOOLCHAIN || path.join(packageRoot, '..', 'scripts/toolchain');
const Database = require(require.resolve('better-sqlite3', { paths: [toolchain] }));
const uuid = (head, n) => head + '-0000-0000-0000-' + String(n).padStart(12, '0');
const sha = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');
const png = (label) => Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), Buffer.from(label)]);
const START = 'When can you start?';
const PAUSED = 'Paused: Career waited 5 minutes for you to answer its question. Nothing was submitted. Press Go on to start again.';
/** One made-up employer's four jobs in the owner's shape of 2026-11-29: the one applied, then the three put back. */
const EMPLOYER = 'Example Data', SENT = 'Office Manager', FIRST = 'Operations Lead, Partner Programs';
const fourAt = (ids) => [[ids[0], EMPLOYER, SENT], [ids[1], EMPLOYER, FIRST], [ids[2], EMPLOYER, 'Program Coordinator'], [ids[3], EMPLOYER, 'Data Analyst']];
let h, answersLib, cardId, store;
const works = [], rows = new Map();
before(async () => {
  h = await applyHarness();
  answersLib = require('../lib/career-apply-answers.js'); ({ cardId } = require('../lib/career-apply-sync.js')); store = require('../routes/career-user-store.js');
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

/**
 * A made-up person (job 7 at Example Freight Co) with more prepared jobs, each [id, company, title]. The postings of one
 * employer share its one company row, as Career's sources store an employer with several postings.
 */
function person(sub, jobs) {
  const one = h.person(sub);
  for (const [id, company, title] of jobs) h.job(sub, id, { company, title });
  const corpus = new Database(store.userPaths(sub).corpusDb);
  try { for (const [id, company] of jobs) corpus.prepare('UPDATE postings_corpus SET company_id=(SELECT id FROM companies WHERE name=?) WHERE id=?').run(company, id); }
  finally { corpus.close(); }
  return one;
}
const json = (one, name) => JSON.parse(fs.readFileSync(path.join(one.dir, name), 'utf8'));
const entries = (one) => json(one, 'apply-batch.json').entries;
const states = (one) => entries(one).map((entry) => [entry.postingId, entry.state]);
const runsOf = (one) => json(one, 'apply-runs.json').runs;
const mine = (one, from = 0) => { const own = runsOf(one); return works.slice(from).filter((work) => own[work.task.intentId]); };
/** The jobs the computer was asked to fill in for this person since `from`, in order. */
const startedSince = (one, from) => mine(one, from).map((work) => work.task.task.postingId);
const workOf = (one, postingId) => mine(one).filter((work) => work.task.task.postingId === postingId).at(-1);
const advance = async (one) => { const moved = await h.call('POST', '/apply-batch/advance', {}, one.sub); assert.equal(moved.code, 200, JSON.stringify(moved.body)); return moved.body.queue; };
async function reviewed(one, postingId) {
  const review = await h.call('GET', '/apply-review/' + postingId, null, one.sub);
  assert.equal(review.code, 200, JSON.stringify(review.body));
  return review.body.packetDigest;
}
/** The person's own press on Fill in several: Approve and start, each job's exact packet. */
async function ownPress(one, ids) {
  const jobs = [];
  for (const postingId of ids) jobs.push({ postingId, packetDigest: await reviewed(one, postingId) });
  const made = await h.call('POST', '/apply-batch', { jobs, approved: true }, one.sub);
  assert.deepEqual([made.code, made.body.refused], [200, []], JSON.stringify(made.body));
  return made.body;
}
/** A single approval from the job's own page, started on the computer. */
async function approveRun(one, postingId) {
  const approved = await h.call('POST', '/apply-runs', { postingId, packetDigest: await reviewed(one, postingId), approved: true }, one.sub);
  assert.equal(approved.code, 200, JSON.stringify(approved.body));
  const runId = approved.body.run.id;
  for (const step of ['bind', 'start']) assert.equal((await h.call('POST', `/apply-runs/${runId}/${step}`, {}, one.sub)).code, 200, step);
  return runId;
}
/** Career paused the run at its wait for the person: the question nobody answered is on its receipt with its card. */
async function pausedOn(one, postingId) {
  const runId = await approveRun(one, postingId), work = mine(one).find((item) => item.task.intentId === runId);
  rows.set(work.id, { ...rows.get(work.id), state: 'completed' });
  h.port.accepted.set(work.id, { version: 2, intentId: runId, attempt: 1, requestDigest: work.task.requestDigest, outcome: 'paused',
    data: { reason: PAUSED, questions: [{ text: START, answer: null, from: '', keep: false, card: cardId(runId, answersLib.questionId(START, 'text')) }],
      changes: [], pictures: [], uploads: [], handBacks: [] } });
  assert.equal((await h.call('POST', `/apply-runs/${runId}/sync`, {}, one.sub)).body.run.status, 'paused');
  return runId;
}
/** The person answers the start date on Answers to review (Write my own, Approve). */
async function answerStart(one) {
  const listed = (await h.call('GET', '/answers-to-review', null, one.sub)).body, question = listed.plain.find((item) => item.text === START);
  assert.ok(question, 'the start date is the person’s to answer: ' + JSON.stringify(listed));
  const answered = await h.call('POST', '/answers-to-review/approve', { key: question.key, value: 'Two weeks after an offer.', how: 'own' }, one.sub);
  assert.equal(answered.code, 200, JSON.stringify(answered.body));
  return answered.body;
}
/** The person's Most applications to one employer, set on Saved answers as the page sets it. */
async function mostPerEmployer(one, perEmployer) {
  const page = (await h.call('GET', '/saved-answers', null, one.sub)).body;
  const saved = await h.call('POST', '/saved-answers', { revision: page.revision, applyForMe: { perEmployer } }, one.sub);
  assert.equal(saved.code, 200, JSON.stringify(saved.body));
}
/** The kernel ended the attempt: Career pressed Submit after the approval and the employer's confirmation was seen. */
function submitted(work) {
  const bytes = png('thank you ' + work.id);
  rows.set(work.id, { ...rows.get(work.id), state: 'completed' });
  h.port.artifacts.set(work.id + '/confirmation.png', { name: 'confirmation.png', sha256: sha(bytes), byteLength: bytes.length, base64: bytes.toString('base64') });
  h.port.accepted.set(work.id, { version: 2, intentId: work.task.intentId, attempt: work.task.attempt, requestDigest: work.task.requestDigest, outcome: 'submitted_by_career',
    data: { confirmation: { artifact: 'confirmation.png', sha256: sha(bytes), text: 'Thank you for applying' } } });
}
/** The words Fill in several and Answers to review give a job its employer's limit holds back. */
const filled = (...jobs) => `Career applies to at most 2 jobs at ${EMPLOYER}, and these fill it: ${jobs.join(', ')}.`;
/** Each job held back ended skipped with the words, and its approval that never started was stopped with them. */
function heldBack(one, ids, said) {
  for (const id of ids) {
    const entry = entries(one).find((item) => item.postingId === id), run = runsOf(one)[entry.runId];
    assert.deepEqual([entry.state, entry.reason, entry.active], ['skipped', said, false], `job ${id} ends skipped with the jobs that fill the limit`);
    assert.deepEqual([run.status, run.reason], ['stopped', said], `job ${id}'s approval is stopped with the same words`);
  }
}

test('the owner’s shape: one applied and three put back past a limit of two; exactly one starts, two end skipped with the jobs that fill it, and the next job starts', async () => {
  const sid = person('sid-shape', fourAt([501, 502, 503, 504]));
  // Put back under a limit of three; then the person lowers it to two and applies to another of its jobs themselves.
  await mostPerEmployer(sid, 3);
  for (const id of [502, 503, 504]) await pausedOn(sid, id);
  assert.deepEqual([...(await answerStart(sid)).back].sort(), [502, 503, 504]);
  await mostPerEmployer(sid, 2); sid.mark(501, 'applied');
  await ownPress(sid, [7]);
  assert.deepEqual(states(sid), [[502, 'waiting'], [503, 'waiting'], [504, 'waiting'], [7, 'waiting']]);
  const from = works.length;
  await advance(sid);
  assert.deepEqual(startedSince(sid, from), [502], 'one application sent there and none started: the first job starts');
  submitted(workOf(sid, 502));
  await advance(sid);
  assert.deepEqual(states(sid), [[502, 'submitted'], [503, 'skipped'], [504, 'skipped'], [7, 'filling']], 'the other two are skipped and the queue goes on');
  assert.deepEqual(startedSince(sid, from), [502, 7], 'exactly one job there was started');
  heldBack(sid, [503, 504], filled(`${SENT} (sent)`, `${FIRST} (sent)`));
});

test('an employer under the limit is unaffected: every job the put-back sends back starts in turn, each marked as Answers to review’s', async () => {
  const una = person('una-under', [[601, 'Sample Under', 'Office Manager'], [602, 'Sample Under', 'Office Lead'], [603, 'Sample Fresh', 'Office Manager'], [604, 'Sample Fresh', 'Office Lead']]);
  una.mark(601, 'applied');
  for (const id of [602, 603, 604]) await pausedOn(una, id);
  const answered = await answerStart(una);
  assert.deepEqual([[...answered.back].sort(), answered.refused], [[602, 603, 604], []], 'each employer has room');
  assert.deepEqual(entries(una).map((entry) => [entry.postingId, entry.by]), [[602, 'answers-to-review'], [603, 'answers-to-review'], [604, 'answers-to-review']],
    'the queue keeps that Answers to review put them back');
  const from = works.length;
  for (const id of [602, 603, 604]) {
    await advance(una);
    assert.equal(startedSince(una, from).at(-1), id, `job ${id} starts`);
    submitted(workOf(una, id));
  }
  await advance(una);
  assert.deepEqual(states(una), [[602, 'submitted'], [603, 'submitted'], [604, 'submitted']], 'none was held back');
});

test('a job the person approved by hand is theirs: marked so, it starts though its employer’s limit is filled', async () => {
  const hal = person('hal-hand', fourAt([701, 702, 703, 704]));
  hal.mark(701, 'applied'); hal.mark(702, 'applied');
  const made = await ownPress(hal, [703]);
  assert.equal(entries(hal)[0].by, 'you', 'the queue keeps that the person put it in line');
  assert.equal(made.queue.entries[0].by, 'you', 'and the panel reads it');
  const from = works.length;
  await advance(hal);
  assert.deepEqual([states(hal), startedSince(hal, from)], [[[703, 'filling']], [703]]);
});

test('a queue kept before the marker stays readable, and its entries with no marker are held to the limit as Career’s own', async () => {
  const ola = person('ola-old', fourAt([801, 802, 803, 804]));
  ola.mark(801, 'applied');
  await ownPress(ola, [802, 803, 804, 7]);
  // The file as Career kept it until now: a put-back and the person's own press alike, with no marker.
  const file = path.join(ola.dir, 'apply-batch.json'), old = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const entry of old.entries) delete entry.by;
  fs.writeFileSync(file, JSON.stringify(old) + '\n');
  const read = await h.call('GET', '/apply-batch', null, ola.sub);
  assert.deepEqual([read.code, read.body.queue.entries.map((entry) => [entry.postingId, entry.state, 'by' in entry])],
    [200, [[802, 'waiting', false], [803, 'waiting', false], [804, 'waiting', false], [7, 'waiting', false]]]);
  const from = works.length;
  await advance(ola);
  assert.deepEqual(startedSince(ola, from), [802]);
  submitted(workOf(ola, 802));
  await advance(ola);
  assert.deepEqual(states(ola), [[802, 'submitted'], [803, 'skipped'], [804, 'skipped'], [7, 'filling']], 'Example Freight Co, under its limit, starts');
  assert.deepEqual(startedSince(ola, from), [802, 7]);
  heldBack(ola, [803, 804], filled(`${SENT} (sent)`, `${FIRST} (sent)`));
});

test('the put-back sends back no job past its employer’s limit and says why in Answers to review’s words; its paused run stays as it is', async () => {
  const pia = person('pia-putback', [...fourAt([901, 902, 903, 904]), [905, 'Sample Other', 'Office Manager']]);
  pia.mark(901, 'applied');
  const paused = {};
  for (const id of [902, 903, 904, 905]) paused[id] = await pausedOn(pia, id);
  const answered = await answerStart(pia), said = filled(`${SENT} (sent)`, `${FIRST} (put back first)`);
  assert.deepEqual([...answered.back].sort(), [902, 905], 'one job there fills the limit beside the one applied; another employer’s job goes back too');
  assert.deepEqual(answered.refused, [{ postingId: 903, code: 'employer_limit', why: said }, { postingId: 904, code: 'employer_limit', why: said }]);
  for (const id of [903, 904]) assert.deepEqual([runsOf(pia)[paused[id]].status, runsOf(pia)[paused[id]].reason], ['paused', PAUSED], `job ${id}'s paused run is left as it is`);
  assert.deepEqual(entries(pia).map((entry) => [entry.postingId, entry.state, entry.by]), [[902, 'waiting', 'answers-to-review'], [905, 'waiting', 'answers-to-review']]);
  const again = await h.call('POST', '/answers-to-review/refresh', {}, pia.sub);
  assert.equal(again.code, 200, JSON.stringify(again.body));
  assert.deepEqual([again.body.back, again.body.refused.map((item) => [item.postingId, item.code, item.why])],
    [[], [[903, 'employer_limit', filled(`${SENT} (sent)`, `${FIRST} (waiting in Fill in several)`)], [904, 'employer_limit', filled(`${SENT} (sent)`, `${FIRST} (waiting in Fill in several)`)]]],
    'a refresh does not put them back either');
  assert.deepEqual(entries(pia).map((entry) => entry.postingId), [902, 905]);
});

test('jobs the limit holds back take none of a put-back’s room: the job after eleven of them still goes back', async () => {
  const kai = person('kai-room', [[1000, 'Many Co', 'Office Manager'], ...Array.from({ length: 11 }, (_, n) => [1001 + n, 'Many Co', 'Office Lead ' + (n + 1)]), [1012, 'Last Co', 'Office Manager']]);
  await mostPerEmployer(kai, 1); kai.mark(1000, 'applied');
  for (let id = 1001; id <= 1012; id += 1) await pausedOn(kai, id);
  const answered = await answerStart(kai);
  assert.deepEqual(answered.back, [1012], 'the one job whose employer has room goes back');
  assert.deepEqual(answered.refused.map((item) => [item.postingId, item.code]), Array.from({ length: 11 }, (_, n) => [1001 + n, 'employer_limit']));
  assert.equal(answered.refused[0].why, 'Career applies to at most 1 job at Many Co, and these fill it: Office Manager (sent).');
});
