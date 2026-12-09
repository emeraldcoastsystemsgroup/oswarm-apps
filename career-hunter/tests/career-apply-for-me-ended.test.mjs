/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                  | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.10 (the lead's read of the owner's store, 2026-11-29 about 07:10 UTC: Apply for me kept 82 of his jobs as ended in its run and never chose one again, most for reasons that no longer held; fifteen were put back by Answers to review after he answered, skipped at their start because their letters were dated the day before, written again by Generate again, and never approved again; employers renamed): an ended job is final in Apply for me's run only for a final outcome, and a transient end gives its job back once its cause is gone. Over Career's real routes (the assisted application's, the fill-in queue's tick, Answers to review, Saved answers and Didn't go through) on made-up people's real stores, with the kernel's ticket port stood in at the harness boundary as a work record per ticket. Proved: the owner's shape (stepped past on a question, answered and put back, skipped at its start for a letter dated the day before, written again) is approved by Apply for me once its letter is new, and not while Generate again writes it, with the answer the person gave; a job that ended while it waited is chosen again once the person's record answers its question, also from a record an earlier Career kept (no retried in it); a job the person skipped stays ended though the question it waited on is answered; a job refused because another run held its form is chosen again once that run ended; a job is given back at most three times and then stays ended with the words saying so, listed on Didn't go through; the employer limit holds a job given back like any other; and every end Career writes is read as final, transient or neither by its words. Every behavior case fails on Career 1.80.9.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Career 1.81.3: earlier-day cover letters restamp to today's submission date without skipping; trigger the transient documents-skip -> Generate again -> Apply for me re-approval case via an older documents_revision while keeping historical letter-day end classification covered.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { applyHarness, packageRoot, DOCUMENTS_REVISION } from './helpers/career-apply-fixture.mjs';

const require = createRequire(import.meta.url);
const toolchain = process.env.STORE_CI_TOOLCHAIN || path.join(packageRoot, '..', 'scripts/toolchain');
const Database = require(require.resolve('better-sqlite3', { paths: [toolchain] }));
const uuid = (head, n) => head + '-0000-0000-0000-' + String(n).padStart(12, '0');
const HOME = { version: 1, near: 'Springfield, IL', lat: 39.7817, lon: -89.6501, radiusMiles: 50, includeRemote: true };
const START = 'When can you start?', AUTHORIZED = 'Are you legally authorized to work in the United States?';
const PAUSED = 'Paused: Career waited 5 minutes for you to answer its question. Nothing was submitted. Press Go on to start again.';
const STALE = 'Its cover letter is dated an earlier day. Career is writing them again now; approve it once they are new.';
const STALE_REVISION = 'Its documents were written before Career changed how it writes them. Career is writing them again now; approve it once they are new.';
const CONFLICT = 'Career is already filling in this job’s form with other documents. Stop it before approving these.';
let h, store, board, ids, cardId;
const works = [], rows = new Map();
before(async () => {
  h = await applyHarness();
  store = require('../routes/career-user-store.js'); board = require('../lib/career-board-state.js'); ids = require('../lib/career-apply-answers.js');
  ({ cardId } = require('../lib/career-apply-sync.js'));
  let tickets = 0;
  h.port.createTicket = async (input) => { h.port.created.push(input); return { ticketId: uuid('a9200000', ++tickets) }; };
  h.port.startTicket = async (ticketId, input) => {
    const id = uuid('b9200000', works.length + 1), task = JSON.parse(Buffer.from(input.files[0].bytes).toString('utf8'));
    works.push({ id, ticketId, task }); rows.set(id, { id, ticketId, state: 'queued', executor: 'orbit-apply-v1' });
    return { envelope: { id } };
  };
  h.port.getTicketWork = async (ticketId) => [...rows.values()].filter((row) => row.ticketId === ticketId).map(({ ticketId: _t, ...row }) => ({ ...row }));
});
after(async () => { await h?.stop(); });

const lever = (id) => `https://jobs.lever.co/sample${id}/a${id}`;
/**
 * A made-up person in Springfield, IL with remote jobs, each [id, company, title, fit, saved], prepared today and saved
 * unless `saved` is false. The postings of one employer share its one company row, as Career's sources store an employer
 * with several postings. Their record says nothing about work authorization unless `profile` gives it (apply_profile.json's
 * standing answers). `folders` has each job's packet folder.
 */
function person(sub, jobs, profile = {}) {
  const one = h.person(sub, { url: lever(7) }), first = new Map();
  one.folders = {};
  fs.writeFileSync(path.join(one.dir, 'job-search-scope.json'), JSON.stringify(HOME));
  for (const [id, company, title, fit, keep = true] of jobs) {
    const shared = first.get(company);
    one.folders[id] = id === 7 ? one.folder : h.job(sub, id, { company: shared ? `${company} ${id}` : company, title, url: lever(id) }).folder;
    const paths = store.userPaths(sub), corpus = new Database(paths.corpusDb);
    if (shared) corpus.prepare('UPDATE postings_corpus SET company_id=(SELECT company_id FROM postings_corpus WHERE id=?) WHERE id=?').run(shared, id);
    else { corpus.prepare('UPDATE companies SET name=? WHERE id=(SELECT company_id FROM postings_corpus WHERE id=?)').run(company, id); first.set(company, id); }
    corpus.prepare("UPDATE postings_corpus SET title=?,remote=1,location='Remote',posted_date='2026-11-20',active=1,url=? WHERE id=?").run(title, lever(id), id);
    corpus.close();
    const db = new Database(paths.userDb); db.prepare('UPDATE user_signals SET ai_fit_score=? WHERE posting_id=?').run(fit, id); db.close();
    if (keep) board.updateBoardState(one.dir, id, { favorite: true, savedAt: new Date().toISOString() });
  }
  fs.writeFileSync(path.join(one.dir, 'apply_profile.json'), JSON.stringify({ requires_sponsorship: 'No', ...profile }));
  return one;
}
const json = (one, name) => JSON.parse(fs.readFileSync(path.join(one.dir, name), 'utf8'));
const entryOf = (one, id) => (fs.existsSync(path.join(one.dir, 'apply-batch.json')) ? json(one, 'apply-batch.json').entries.find((entry) => entry.postingId === id) : undefined);
const runsOf = (one) => json(one, 'apply-runs.json').runs;
const forMeOf = (one) => json(one, 'apply-for-me.json');
const mine = (one) => { const own = runsOf(one); return works.filter((work) => own[work.task.intentId]); };
const workOf = (one, postingId) => mine(one).filter((work) => work.task.task.postingId === postingId).at(-1);
const set = (work, patch) => rows.set(work.id, { ...rows.get(work.id), ...patch });
/** One minute of the career-apply-queue schedule: the queue moves on, then Apply for me's step. */
async function tick(one) {
  const answer = await h.call('POST', '/apply-batch/tick', {}, one.sub);
  assert.equal(answer.code, 200, JSON.stringify(answer.body));
  return answer.body;
}
/** A change on Saved answers, as its page makes it: Apply for me ({applyForMe}) or standing answers ({standing}). */
async function saved(one, change) {
  const page = (await h.call('GET', '/saved-answers', null, one.sub)).body;
  const answer = await h.call('POST', '/saved-answers', { revision: page.revision, ...change }, one.sub);
  assert.equal(answer.code, 200, JSON.stringify(answer.body));
}
/** Whether the job waits in Fill in several, approved by `by`. */
const waitsInLine = (one, id, by = 'apply-for-me') => { const entry = entryOf(one, id); return !!entry && entry.state === 'waiting' && entry.by === by; };
/** Whether the job is in Fill in several now: waiting, or on the computer. */
const inLine = (one, id) => { const entry = entryOf(one, id); return !!entry && (entry.active || entry.state === 'waiting'); };
/** The run on the computer waits on a question card, as the kernel's work record says it (apply_evidence.rs project). */
function waitsOn(work, question) {
  set(work, { state: 'running', apply: { attempt: work.task.attempt, state: 'waiting_for_you', page: { label: 'Application Questions' }, pages: [],
    reason: { kind: 'question', text: `Career asks you in Approvals: ${question}. Career types your answer in for you.` }, cards: [cardId(work.task.intentId, ids.questionId(question, 'text'))] } });
}
/** The queue's five-minute wait ran out: the kernel paused the run, with the question nobody answered on its receipt. */
function pausedAt(work, question) {
  set(work, { state: 'completed' });
  h.port.accepted.set(work.id, { version: 2, intentId: work.task.intentId, attempt: work.task.attempt, requestDigest: work.task.requestDigest, outcome: 'paused',
    data: { reason: PAUSED, questions: [{ text: question, answer: null, from: '', keep: false, card: cardId(work.task.intentId, ids.questionId(question, 'text')) }],
      changes: [], pictures: [], uploads: [], handBacks: [] } });
}
/** Ticks until Fill in several starts the job on the computer with a work other than `before` (null: any); that work. */
async function started(one, id, before = workOf(one, id)?.id ?? null) {
  for (let n = 0; n < 4; n += 1) { const work = workOf(one, id); if (work && work.id !== before) return work; await tick(one); }
  const work = workOf(one, id);
  assert.ok(work && work.id !== before, `job ${id} started on the computer: ${JSON.stringify(entryOf(one, id))}`);
  return work;
}
/**
 * The job starts (a work other than `before`), waits on the question, and the queue steps past it at its wait (Apply for
 * me's step runs in the same tick). @returns {Promise<object>} The work it ran in.
 */
async function stepPast(one, id, question, before = workOf(one, id)?.id ?? null) {
  const work = await started(one, id, before);
  waitsOn(work, question);
  await tick(one);
  assert.equal(entryOf(one, id).state, 'needs-you', 'the queue waits while the job waits for the person');
  pausedAt(work, question);
  await tick(one);
  return work;
}
const STEPPED = (question) => `Stepped past while it waited for you: Needs your answer: Career asks you in Approvals: ${question}. Career types your answer in for you. Nothing was submitted.`;
/** The job's documents as Generate again leaves them: written today, or (`hours` ago) dated an earlier day. */
function documentsWritten(one, id, revision = DOCUMENTS_REVISION) {
  const file = path.join(one.folders[id], 'application.json'), rec = JSON.parse(fs.readFileSync(file, 'utf8'));
  fs.writeFileSync(file, JSON.stringify({ ...rec, documents_revision: revision }, null, 2));
  board.updateBoardState(one.dir, id, { phase: 'ready', completedAt: new Date().toISOString() });
}
const didnt = async (one) => (await h.call('GET', '/didnt-go-through', null, one.sub)).body.items;

test('the owner’s shape: stepped past on a question, answered and put back, skipped at its start for stale documents; Apply for me approves it once Generate again made them new', async () => {
  const ana = person('ana-shape', [[811, 'Example Payments Co', 'Program Manager', 90]]);
  await saved(ana, { applyForMe: { on: true } });
  await tick(ana);
  assert.ok(waitsInLine(ana, 811), 'Apply for me approved it');
  await stepPast(ana, 811, START);
  assert.equal(entryOf(ana, 811).reason, STEPPED(START));
  assert.equal(forMeOf(ana).ended[811].why, STEPPED(START), 'kept as ended in the run, as 1.80.9 keeps it');

  const listed = (await h.call('GET', '/answers-to-review', null, ana.sub)).body, question = listed.plain.find((item) => item.text === START);
  assert.ok(question, 'the start date is the person’s to answer: ' + JSON.stringify(listed));
  const answered = await h.call('POST', '/answers-to-review/approve', { key: question.key, value: 'Two weeks after an offer.', how: 'own' }, ana.sub);
  assert.equal(answered.code, 200, JSON.stringify(answered.body));
  assert.deepEqual(answered.body.back, [811], 'Answers to review put it back');
  assert.ok(waitsInLine(ana, 811, 'answers-to-review'));

  documentsWritten(ana, 811, 0);
  await tick(ana);
  assert.deepEqual([entryOf(ana, 811).state, entryOf(ana, 811).reason, entryOf(ana, 811).stale], ['skipped', STALE_REVISION, true], 'skipped at its start for stale documents');
  assert.deepEqual(json(ana, 'regenerate-queue.json').entries.map((entry) => [entry.postingId, entry.state]), [[811, 'queued']], 'and Generate again writes it');
  await tick(ana);
  assert.equal(waitsInLine(ana, 811), false, 'not approved while its documents are written again');

  documentsWritten(ana, 811);
  const line = json(ana, 'regenerate-queue.json');
  line.entries[0] = { ...line.entries[0], state: 'done', endedAt: new Date().toISOString() };
  fs.writeFileSync(path.join(ana.dir, 'regenerate-queue.json'), JSON.stringify(line));
  await tick(ana);
  assert.ok(waitsInLine(ana, 811), 'approved by Apply for me once its letter is new (1.80.9 never approved it again)');
  assert.deepEqual([forMeOf(ana).retried?.[811]?.count, forMeOf(ana).retried?.[811]?.kind], [1, 'answer'], 'given back once, when its question was answered');
  const work = await started(ana, 811);
  assert.ok(work.task.task.answers.some((item) => item.value === 'Two weeks after an offer.'), 'with the answer the person gave');
});

test('a job that ended while it waited is chosen again once the person’s record answers its question, also from a record an earlier Career kept', async () => {
  const ben = person('ben-record', [[821, 'Example Ledger Co', 'Office Lead', 90]]);
  await saved(ben, { applyForMe: { on: true } });
  await tick(ben);
  await stepPast(ben, 821, AUTHORIZED);
  await tick(ben);
  assert.equal(waitsInLine(ben, 821), false, 'its question is still open: it stays ended');
  assert.ok(forMeOf(ben).ended[821]);

  // The record as Career 1.80.9 kept it: no retried in it.
  const kept = forMeOf(ben);
  delete kept.retried;
  fs.writeFileSync(path.join(ben.dir, 'apply-for-me.json'), JSON.stringify(kept));
  await saved(ben, { standing: { workAuthorization: 'Yes' } });
  const answer = await tick(ben);
  assert.ok(waitsInLine(ben, 821), 'approved again: the record answers its question now (1.80.9 never chose it again)');
  assert.deepEqual(answer.applyForMe.againIds, [821], 'given back by this step');
  assert.deepEqual([forMeOf(ben).retried?.[821]?.count, forMeOf(ben).retried?.[821]?.kind], [1, 'answer']);
  assert.equal(forMeOf(ben).retried[821].why, `Tried again because no question on Answers to review holds it now. It had ended: ${STEPPED(AUTHORIZED)}`);
  assert.equal(forMeOf(ben).ended[821], undefined);
});

test('a job the person skipped stays ended though the question it waited on is answered; the one Career stepped past goes back', async () => {
  const cal = person('cal-skip', [[831, 'Example Harbor Co', 'Office Manager', 90], [832, 'Sample Orchard Co', 'Office Manager', 80]]);
  await saved(cal, { applyForMe: { on: true } });
  await tick(cal);
  const before = workOf(cal, 832)?.id ?? null, skippedWork = await started(cal, 831);
  waitsOn(skippedWork, AUTHORIZED);
  await tick(cal);
  set(skippedWork, { state: 'cancelled' });
  const skip = await h.call('POST', '/apply-batch/skip', { postingId: 831 }, cal.sub);
  assert.equal(skip.code, 200, JSON.stringify(skip.body));
  assert.match(entryOf(cal, 831).reason, /^Skipped while it waited for you: Needs your answer: /);
  await stepPast(cal, 832, AUTHORIZED, before);
  assert.ok(forMeOf(cal).ended[831] && forMeOf(cal).ended[832]);

  await saved(cal, { standing: { workAuthorization: 'Yes' } });
  for (let n = 0; n < 3; n += 1) await tick(cal);
  assert.ok(inLine(cal, 832), 'the job Career stepped past goes back');
  assert.equal(inLine(cal, 831), false, 'the job the person skipped is not approved again');
  assert.match(forMeOf(cal).ended[831].why, /^Skipped while it waited for you: /, 'and stays ended in the run');
  assert.equal(forMeOf(cal).retried[831], undefined, 'never given back');
  assert.match((await didnt(cal)).find((item) => item.postingId === 831).what, /^Skipped while it waited for you: /, 'Didn’t go through still says the person skipped it');
});

test('a job refused because another run held its form is chosen again once that run ended', async () => {
  const dee = person('dee-form', [[841, 'Example Kiln Co', 'Office Manager', 90]]);
  const review = await h.call('GET', '/apply-review/841', null, dee.sub);
  const own = await h.call('POST', '/apply-runs', { postingId: 841, packetDigest: review.body.packetDigest, approved: true }, dee.sub);
  assert.equal(own.code, 200, JSON.stringify(own.body));
  for (const step of ['bind', 'start']) assert.equal((await h.call('POST', `/apply-runs/${own.body.run.id}/${step}`, {}, dee.sub)).code, 200, step);
  // Its letter changes while the person's own run is on the computer: Apply for me's packet is other documents.
  fs.writeFileSync(path.join(dee.folders[841], 'CoverLetter.pdf'), '%PDF-1.7\nDana Example cover for job 841, written again\n%%EOF');
  await saved(dee, { applyForMe: { on: true } });
  await tick(dee);
  assert.deepEqual([forMeOf(dee).ended[841]?.state, forMeOf(dee).ended[841]?.why], ['refused', CONFLICT], 'refused while the person’s own run holds the form');
  const held = require('../lib/career-apply-for-me-step.js').leftOf(dee.dir).find((item) => item.postingId === 841);
  await tick(dee);
  assert.equal(entryOf(dee, 841), undefined, 'not approved while that run is on the computer');

  const work = workOf(dee, 841);
  pausedAt(work, START);
  assert.equal((await h.call('POST', `/apply-runs/${own.body.run.id}/sync`, {}, dee.sub)).body.run.status, 'paused', 'the person’s run ended');
  const answer = await tick(dee);
  assert.ok(waitsInLine(dee, 841), 'approved by Apply for me once no run holds its form (1.80.9 never chose it again)');
  assert.deepEqual(answer.applyForMe.againIds, [841]);
  assert.equal(forMeOf(dee).retried?.[841]?.why, `Tried again because no other run of yours holds its form now. It had ended: ${CONFLICT}`);
  assert.deepEqual([held.why, held.next], [CONFLICT, 'Nothing to do: Apply for me tries it again by itself once no other run of yours holds its form.'],
    'while the form was held, Didn’t go through was told Apply for me tries it again by itself');
});

test('a job is given back at most three times in a run; then it stays ended, with the words saying so on Didn’t go through', async () => {
  const eli = person('eli-cap', [[851, 'Example Quarry Co', 'Office Manager', 90]], { work_authorization: 'Yes' });
  await saved(eli, { applyForMe: { on: true } });
  await tick(eli);
  // The form keeps asking a question the person's record answers: each end passes, so each time the job goes back.
  for (let round = 1; round <= 3; round += 1) {
    await stepPast(eli, 851, AUTHORIZED);
    assert.ok(waitsInLine(eli, 851), `approved again after end ${round}: its question is answered (1.80.9 never chose it again)`);
    assert.equal(forMeOf(eli).retried?.[851]?.count, round, `given back ${round} time(s)`);
  }
  await stepPast(eli, 851, AUTHORIZED);
  const kept = forMeOf(eli);
  assert.equal(kept.retried[851].count, 3, 'not given back a fourth time');
  assert.equal(kept.ended[851].capped.why, `Career tried it again 3 times after ends that passed, and it did not go through. The last time: ${STEPPED(AUTHORIZED)}`);
  for (let n = 0; n < 3; n += 1) await tick(eli);
  assert.equal(inLine(eli, 851), false, 'it stays ended: no loop');
  const row = (await didnt(eli)).find((item) => item.postingId === 851);
  assert.deepEqual([row.from, row.what, row.next], ['apply-for-me', 'Not applied: ' + kept.ended[851].capped.why,
    'Open the job to see what it needs, or apply to it yourself; Apply for me tries it again the next time you switch it on.']);
});

test('the employer limit holds a job given back like any other; one at another employer goes back', async () => {
  const fay = person('fay-limit', [[861, 'Example Signal Co', 'Program Manager', 95], [863, 'Sample Beacon Co', 'Office Manager', 90],
    [862, 'Example Signal Co', 'Office Lead', 50, false]]);
  await saved(fay, { applyForMe: { on: true, perEmployer: 1 } });
  await tick(fay);
  assert.ok(waitsInLine(fay, 861) && waitsInLine(fay, 863), 'approved');
  const before = workOf(fay, 863)?.id ?? null;
  await stepPast(fay, 861, AUTHORIZED);
  await stepPast(fay, 863, AUTHORIZED, before);
  // Meanwhile the person applied to the employer's other job themselves (it was never saved in Career).
  fay.mark(862, 'applied');
  await saved(fay, { standing: { workAuthorization: 'Yes' } });
  const answer = await tick(fay);
  assert.ok(waitsInLine(fay, 863), 'the job at another employer is approved again (1.80.9 never chose it again)');
  assert.deepEqual([...answer.applyForMe.againIds].sort(), [861, 863], 'both are given back: their question is answered');
  assert.equal(inLine(fay, 861), false, 'the job at the employer already applied to is not approved');
  const row = (await didnt(fay)).find((item) => item.postingId === 861);
  assert.equal(row.what, 'Not applied: Career applies to at most 1 job at Example Signal Co, and these fill it: Office Lead (sent).', 'Didn’t go through names the limit');
});

test('every end Career writes is read as final, transient or neither, by its state and its words', () => {
  const ends = require('../lib/career-apply-for-me-ends.js'), kind = (state, why) => ends.kindOf({ state, why });
  const cases = [
    ['submitted', 'Submitted by Career after your approval; the employer’s confirmation was seen.', 'final'],
    ['ready', 'Left open in its Chrome window for you to check and submit. Press Mark as submitted on the job when you have.', 'final'],
    ['needs-you', 'Career did not see the employer’s confirmation. Mark it applied when you have.', 'final'],
    ['refused', 'Career already sent this application. A job is filled in only once.', 'final'],
    ['refused', 'Career’s documents did not match your record: the dates of Office Manager should read 2019 to now.', 'final'],
    ['failed', 'Career’s documents did not match your record: the dates of Office Manager should read 2019 to now.', 'final'],
    ['skipped', 'The employer\'s site says this job is no longer open, so Career stopped. Nothing was submitted.', 'final'],
    ['documents', 'The employer’s posting is no longer open.', 'final'],
    ['skipped', 'This job is no longer in Career.', 'final'],
    ['failed', 'The run\'s tab went to another site, so Career stopped. Nothing was submitted.', 'final'],
    ['failed', 'The page asks for payment or bank details; an application has no reason to, so Career stopped.', 'final'],
    ['skipped', 'You skipped it. Nothing was submitted.', 'final'],
    ['skipped', 'You stopped it. Nothing was submitted.', 'final'],
    ['skipped', 'Skipped while it waited for you: Needs your answer: Career asks you in Approvals: When can you start?. Career types your answer in for you. Nothing was submitted.', 'final'],
    ['skipped', 'Stopped while it waited for you: Waiting for you to sign in: Sign in to Example. Nothing was submitted.', 'final'],
    ['skipped', 'Stopped with the queue. Nothing was submitted.', 'final'],
    ['skipped', STEPPED('The employer’s posting is no longer open? You stopped it.'), 'answer'],
    ['failed', 'Paused: ' + PAUSED + ' Open the job and press Go on to try it again.', 'answer'],
    ['refused', CONFLICT, 'form'],
    ['skipped', 'Replaced by a newer approval before it started. Nothing was submitted.', 'form'],
    ['skipped', STALE, 'documents'],
    ['skipped', 'Career’s documents did not match your record (the letter is dated an earlier day). Career is writing them again now; approve it once they are new.', 'documents'],
    ['documents', 'Career could not read this job’s details, so it cannot check your fit or write a résumé for it yet.', 'documents'],
    ['unwritten', 'Career wrote its documents again twice and they still could not be approved. Open the job to see what it needs.', 'documents'],
    ['skipped', 'Career applies to at most 2 jobs at Example Signal Co, and these fill it: Office Lead (sent), Program Manager (sent).', 'limit'],
    ['failed', 'Your computer stopped before the form reached Review. Nothing was submitted.', 'other'],
    ['skipped', 'Stepped past while it waited for you: Needs you to set a field: Career does not know this page. Nothing was submitted.', 'other'],
    ['skipped', 'Stepped past while it waited for you: Waiting for you to solve the check: Example. Nothing was submitted.', 'other'],
    ['refused', 'Assisted application history is full.', 'other'],
  ];
  assert.deepEqual(cases.map(([state, why]) => kind(state, why)), cases.map((item) => item[2]));
});
