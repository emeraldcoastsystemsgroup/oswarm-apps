/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                  | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.16 (the quality plan of 2026-11-30, items 3 and 7), made-up people only. The quality panel's figures from a fixture store (runs in apply-runs.json and its archive, receipts, Answers to review's put-backs), day by day and for the week: attempts started and submitted, the jobs they were for, the distinct questions sent to the person per job (a receipt's questions the record did not answer, a run's waiting words, a job's put-back questions; never another run's receipt), the wrong answers the shape checks caught (the kernel's "<what> is asked, not "<value>"" hand-offs), Chrome time from each attempt's start to its end, and the top reasons runs stopped; an attempt still on the computer counts its time to now and no reason; a run older than the week is not counted. Career's reason labels for the kernel's and Career's own end words. GET /apply-quality over the real routes: a run the kernel paused at once because the person's app-attention alerts are muted (kernel #458's words) lands on Answers to review with its question, is counted as waiting for an answer, its receipt keeps the hand-offs so a shape-check catch is counted, and Apply for me reads it as an end waiting on an answer. Red on 1.80.15, which has no figures, no route, no hand-offs on the receipt and reads the muted words as another end.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { applyHarness } from './helpers/career-apply-fixture.mjs';

const require = createRequire(import.meta.url);
const uuid = (head, n) => head + '-0000-0000-0000-' + String(n).padStart(12, '0');
const HASH = 'a'.repeat(64), MIN = 60000;
const NOW = Date.parse('2026-11-30T15:00:00Z');
const at = (iso) => new Date(Date.parse(iso)).toISOString();
const ASKS = (...questions) => `Career asks you in Approvals: ${questions.join(' / ')}. Career types your answer in for you.`;
const MUTED = 'Paused: Career did not wait for your answer to its question, because your app-attention alerts are muted. Nothing was submitted. Press Go on to start again.';
let h, quality, kinds, ends, cardOf, questionId;
const works = [], rows = new Map();
before(async () => {
  h = await applyHarness();
  quality = require('../lib/career-apply-quality.js'); kinds = require('../lib/career-answers-kinds.js'); ends = require('../lib/career-apply-for-me-ends.js');
  ({ cardId: cardOf } = require('../lib/career-apply-sync.js')); ({ questionId } = require('../lib/career-apply-answers.js'));
  let tickets = 0;
  h.port.createTicket = async (input) => { h.port.created.push(input); return { ticketId: uuid('a6200000', ++tickets) }; };
  h.port.startTicket = async (ticketId, input) => {
    const id = uuid('b6200000', works.length + 1), task = JSON.parse(Buffer.from(input.files[0].bytes).toString('utf8'));
    works.push({ id, ticketId, task }); rows.set(id, { id, ticketId, state: 'queued', executor: 'orbit-apply-v1' });
    return { envelope: { id } };
  };
  h.port.getTicketWork = async (ticketId) => [...rows.values()].filter((row) => row.ticketId === ticketId).map(({ ticketId: _t, ...row }) => ({ ...row }));
});
after(async () => { await h?.stop(); });

/** One made-up run as apply-runs.json keeps it: its attempts' starts and its status changes, in order. */
function run(n, postingId, { status, reason = '', starts = [], events = [], receiptFile, expiresAt = '2026-12-01T00:00:00Z' }) {
  return { id: uuid('c6200000', n), postingId, status, reason, packetDigest: HASH, url: 'https://example.test/apply', origin: 'https://example.test', site: 'generic',
    title: 'Office Manager', company: 'Made-up Co ' + postingId, approvedAt: events[0]?.at || starts[0], createdAt: events[0]?.at || starts[0], updatedAt: events.at(-1)?.at || starts.at(-1),
    expiresAt, attempts: starts.map((startedAt, index) => ({ n: index + 1, requestDigest: HASH, workId: uuid('d6200000', n * 10 + index), startedAt })), events,
    nativeTicketId: uuid('e6200000', n), links: {}, keptCards: [], ...(receiptFile ? { receiptFile } : {}) };
}
const ev = (kind, iso) => ({ at: at(iso), kind });
/** A receipt of one run's attempts, as career-apply-sync writes it, in the person's store. */
function receipt(dir, name, runId, attempts) {
  fs.writeFileSync(path.join(dir, name), JSON.stringify({ version: 1, runId, postingId: 0, site: 'generic', attempts }), { mode: 0o600 });
  return name;
}
/** The made-up store: seven runs this week (one still on the computer, one in the archive) and one older. */
function fixture(dir) {
  const A = run(1, 31, { status: 'paused', reason: 'Paused: Career waited 5 minutes for you to answer its question. Nothing was submitted. Press Go on to start again.',
    starts: ['2026-11-30T10:00:00Z'], events: [ev('approved', '2026-11-30T09:59:00Z'), ev('running', '2026-11-30T10:00:00Z'), ev('waiting', '2026-11-30T10:01:00Z'), ev('paused', '2026-11-30T10:06:00Z')] });
  A.receiptFile = receipt(dir, 'apply-a-receipt.json', A.id, [{ n: 1, outcome: 'paused', reason: A.reason, questions: [
    { text: 'What is your notice period?', answer: '', from: '' }, { text: 'How did you hear about us?', answer: 'LinkedIn', from: 'record:heard-standing' },
    { text: 'Do you need a parking pass?', answer: 'No', from: 'card:apply-' + '1'.repeat(32) }],
  handed: [{ field: 'Preferred First Name', words: 'a first name is asked, not "Avery Quinn"' }, { field: 'Remote', words: 'Set Remote to Yes yourself; the site did not take my choice.' }] }]);
  const B = run(2, 32, { status: 'submitted', starts: ['2026-11-30T11:00:00Z'], events: [ev('approved', '2026-11-30T10:59:00Z'), ev('running', '2026-11-30T11:00:00Z'), ev('ready', '2026-11-30T11:20:00Z'), ev('submitted', '2026-11-30T11:30:00Z')] });
  // Another run's receipt of the same job is never this run's.
  B.receiptFile = receipt(dir, 'apply-b-receipt.json', uuid('c6200000', 99), [{ n: 1, outcome: 'paused', reason: 'x', questions: [{ text: 'Not this run', from: '' }], handed: [{ field: 'x', words: 'a year is asked, not "2027"' }] }]);
  const C = run(3, 33, { status: 'stopped', reason: 'Put back in Fill in several with your answer. Nothing was submitted.', starts: ['2026-11-29T08:00:00Z'],
    events: [ev('approved', '2026-11-29T07:59:00Z'), ev('running', '2026-11-29T08:00:00Z'), ev('paused', '2026-11-29T08:05:00Z'), ev('stopped', '2026-11-29T09:00:00Z')] });
  const D = run(4, 34, { status: 'stopped', reason: 'Skipped while it waited for you: ' + ASKS('What is your notice period?', 'Will you work weekends?') + ' Nothing was submitted.',
    starts: ['2026-11-28T10:00:00Z', '2026-11-28T12:00:00Z'], events: [ev('approved', '2026-11-28T09:59:00Z'), ev('running', '2026-11-28T10:00:00Z'), ev('paused', '2026-11-28T10:10:00Z'),
      ev('running', '2026-11-28T12:00:00Z'), ev('waiting', '2026-11-28T12:01:00Z'), ev('stopped', '2026-11-28T12:15:00Z')] });
  const F = run(6, 31, { status: 'stopped', reason: 'The employer\'s site says this job is no longer open, so Career stopped. Nothing was submitted.', starts: ['2026-11-29T20:00:00Z'],
    events: [ev('approved', '2026-11-29T19:59:00Z'), ev('running', '2026-11-29T20:00:00Z'), ev('stopped', '2026-11-29T20:02:00Z')] });
  const G = run(7, 36, { status: 'waiting', starts: ['2026-11-30T14:30:00Z'], events: [ev('approved', '2026-11-30T14:29:00Z'), ev('running', '2026-11-30T14:30:00Z'), ev('waiting', '2026-11-30T14:31:00Z')] });
  const E = run(5, 35, { status: 'paused', reason: 'Paused: x', starts: ['2026-11-20T10:00:00Z'], events: [ev('running', '2026-11-20T10:00:00Z'), ev('paused', '2026-11-20T10:05:00Z')] });
  const archived = run(8, 37, { status: 'submitted', starts: ['2026-11-27T09:00:00Z'], events: [ev('approved', '2026-11-27T08:59:00Z'), ev('running', '2026-11-27T09:00:00Z'), ev('submitted', '2026-11-27T09:20:00Z')] });
  const own = Object.fromEntries([A, B, C, D, F, G, E].map((one) => [one.id, one]));
  fs.writeFileSync(path.join(dir, 'apply-runs.json'), JSON.stringify({ version: 1, runs: own, archived: { runs: 1, newest: archived.updatedAt } }), { mode: 0o600 });
  fs.mkdirSync(path.join(dir, 'apply-runs-archive'), { mode: 0o700 });
  fs.writeFileSync(path.join(dir, 'apply-runs-archive', '37.json'), JSON.stringify({ version: 1, postingId: 37, runs: { [archived.id]: archived } }), { mode: 0o600 });
  fs.writeFileSync(path.join(dir, 'answers-review.json'), JSON.stringify({ version: 1, questions: [], live: [], matches: {},
    back: { 33: { keys: [kinds.key('Do you hold a forklift licence?')], run: C.id, at: '2026-11-29T09:00:00Z' } } }), { mode: 0o600 });
}
const pick = (span) => ({ attempts: span.attempts, submitted: span.submitted, jobs: span.jobs, questions: span.questions, caught: span.caught, minutes: span.chromeMs / MIN,
  reasons: span.reasons.map((reason) => [reason.label, reason.count]) });

test('the panel’s figures from a fixture store, day by day and for the week', async () => {
  const dee = h.person('dee-quality');
  fixture(dee.dir);
  const shown = quality.figures(dee.dir, { now: NOW, zone: 'UTC' });
  assert.deepEqual([shown.today, shown.days.map((day) => day.day), shown.unread], ['2026-11-30',
    ['2026-11-30', '2026-11-29', '2026-11-28', '2026-11-27', '2026-11-26', '2026-11-25', '2026-11-24'], []]);
  const day = (iso) => pick(shown.days.find((one) => one.day === iso));
  assert.deepEqual(day('2026-11-30'), { attempts: 3, submitted: 1, jobs: 3, questions: 2, caught: 1, minutes: 6 + 30 + 30,
    reasons: [['Waited for your answer to a question', 1]] }, 'today: a paused run, a submission and a run still on the computer (its time to now, no reason)');
  assert.deepEqual(day('2026-11-29'), { attempts: 2, submitted: 0, jobs: 2, questions: 1, caught: 0, minutes: 5 + 2,
    reasons: [['The posting had closed', 1], ['Waited for your answer to a question', 1]] }, 'a run put back with an answer waited for one; its put-back question counts');
  assert.deepEqual(day('2026-11-28'), { attempts: 2, submitted: 0, jobs: 1, questions: 2, caught: 0, minutes: 10 + 15,
    reasons: [['Paused before Review', 1], ['Waited for your answer to a question', 1]] }, 'two attempts of one job; the queue’s skip read by the words it waited with');
  assert.deepEqual(day('2026-11-27'), { attempts: 1, submitted: 1, jobs: 1, questions: 0, caught: 0, minutes: 20, reasons: [] }, 'a run in the archive counts');
  assert.deepEqual(day('2026-11-24'), { attempts: 0, submitted: 0, jobs: 0, questions: 0, caught: 0, minutes: 0, reasons: [] });
  assert.deepEqual(pick(shown.week), { attempts: 8, submitted: 2, jobs: 6, questions: 5, caught: 1, minutes: 66 + 7 + 25 + 20,
    reasons: [['Waited for your answer to a question', 3], ['Paused before Review', 1], ['The posting had closed', 1]] }, 'the week; the run of 11-20 is not counted');
  assert.deepEqual([shown.week.from, shown.week.to], ['2026-11-24', '2026-11-30']);
  assert.equal(JSON.stringify(shown).includes('notice period'), false, 'counts and labels only, never a question’s words');
});

test('Career’s labels for why a run stopped, read from the kernel’s and Career’s own words', () => {
  const label = (words, end = 'paused') => quality.reasonOf(words, end).label;
  assert.equal(label('Paused: Career waited 5 minutes for you to answer its question. Nothing was submitted.'), 'Waited for your answer to a question');
  assert.equal(label(MUTED), 'Waited for your answer to a question', 'the kernel’s muted step-past (#458)');
  assert.equal(label('Stepped past while it waited for you: Set these yourself in the Chrome window Career opened: Remote (Set Remote to Yes yourself; the site did not take my choice.). Nothing was submitted.', 'stopped'),
    'The site did not take Career’s choice');
  assert.equal(label('Paused: Career waited 5 minutes for you to set the fields it handed to you. Nothing was submitted.'), 'Waited for you to set fields Career handed you');
  assert.equal(label('Paused: Career waited 5 minutes for you to sign in. Nothing was submitted.'), 'Needed you to sign in');
  assert.equal(label('Career could not finish this page. Finish it and move on to the next step yourself.', 'stopped'), 'Career could not finish or move on a page');
  assert.equal(label('Career did not press Submit (covered).', 'not_seen'), 'Something covered a button');
  assert.equal(label('Career pressed Submit once after your approval and the employer did not take the application: it limits how many applications one person may send ("…").', 'not_seen'),
    'The employer limits applications');
  assert.equal(label('Career pressed Submit once after your approval; the employer\'s confirmation was not seen.', 'not_seen'), 'Submit pressed, the confirmation not seen');
  assert.equal(label('Paused because you used the mouse. It goes on by itself when you stop, or press Stop.'), 'You used the mouse, or its window was not in front');
  assert.equal(label('The Chrome window Career opened was closed, so Career stopped. Nothing was submitted.', 'stopped'), 'Its Chrome window was closed');
  assert.equal(label('You stopped it. Nothing was submitted.', 'stopped'), 'You stopped it');
  assert.equal(label('Replaced by a newer approval while it was paused. Nothing was submitted.', 'stopped'), 'Stopped before Review');
  assert.equal(label('', 'failed'), 'Failed before Review');
});

const workOf = (runId) => works.filter((work) => work.task.intentId === runId).at(-1);
async function approveRun(sub, postingId) {
  const review = await h.call('GET', '/apply-review/' + postingId, null, sub);
  assert.equal(review.code, 200, JSON.stringify(review.body));
  const runId = (await h.call('POST', '/apply-runs', { postingId, packetDigest: review.body.packetDigest, approved: true }, sub)).body.run.id;
  assert.equal((await h.call('POST', '/apply-runs/' + runId + '/bind', {}, sub)).code, 200);
  assert.equal((await h.call('POST', '/apply-runs/' + runId + '/start', {}, sub)).code, 200);
  return runId;
}

test('a run paused at once because the alerts are muted lands on Answers to review, counts on the panel, and Apply for me waits for its answer', async () => {
  const eve = h.person('eve-quality'); h.job(eve.sub, 41, { company: 'Larkspur Analytics' });
  const QUESTION = 'Are you open to a 30-minute screening call this week?';
  const runId = await approveRun(eve.sub, 41), work = workOf(runId);
  rows.set(work.id, { ...rows.get(work.id), state: 'completed' });
  h.port.accepted.set(work.id, { version: 2, intentId: runId, attempt: 1, requestDigest: work.task.requestDigest, outcome: 'paused',
    data: { reason: MUTED, questions: [{ text: QUESTION, answer: null, from: '', keep: false, card: cardOf(runId, questionId(QUESTION, 'text')) }],
      handed: [{ field: 'Preferred First Name', words: 'a first name is asked, not "Eve Example"' }], notes: ['Alert (question): not sent: app-attention is muted'],
      changes: [], pictures: [], uploads: [], handBacks: [] } });
  const synced = await h.call('POST', '/apply-runs/' + runId + '/sync', {}, eve.sub);
  assert.deepEqual([synced.code, synced.body.run.status, synced.body.run.reason], [200, 'paused', MUTED]);
  const kept = JSON.parse(fs.readFileSync(path.join(eve.dir, synced.body.run.receiptFile), 'utf8')).attempts[0];
  assert.deepEqual(kept.handed, [{ field: 'Preferred First Name', words: 'a first name is asked, not "Eve Example"' }], 'the receipt keeps the hand-offs');
  const review = (await h.call('GET', '/answers-to-review', null, eve.sub)).body;
  assert.deepEqual(review.plain.map((one) => [one.text, one.jobs.map((job) => job.postingId)]), [[QUESTION, [41]]], 'the question lands on Answers to review');
  const panel = await h.call('GET', '/apply-quality', null, eve.sub);
  assert.equal(panel.code, 200, JSON.stringify(panel.body));
  assert.deepEqual([panel.body.days.length, panel.body.unread], [7, []]);
  assert.deepEqual(pick(panel.body.week).reasons, [['Waited for your answer to a question', 1]]);
  assert.deepEqual([panel.body.week.attempts, panel.body.week.questions, panel.body.week.caught], [1, 1, 1], 'one attempt, one question sent, one wrong answer caught');
  // The queue's end of such a run, as Fill in several keeps it (career-apply-batch fromRun: "Paused: " before the run's own words).
  assert.equal(ends.kindOf({ state: 'failed', why: 'Paused: ' + MUTED + ' Open the job and press Go on to try it again.' }), 'answer',
    'Apply for me gives the job back once no question holds it');
});
