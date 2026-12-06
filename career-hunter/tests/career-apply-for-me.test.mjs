/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                  | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 3 | maintainer@emeraldcoastsystemsgroup.com | Career 1.81.0 (1ed0e62 Item B): keep fixture posting 313 within the 60-day active window while preserving its oldest-posting rank.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.0 (the coordinator, 2026-11-28): a saved TEKsystems posting whose address is the feed's placeholder (https://www.ats.com?jobId=...), its documents not today's, is never put in Generate again nor approved, and Didn't go through lists it as not applied, "This posting has no online application.", with nothing to press but Open the job.
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.0, Apply for me (the owner, 2026-11-28: "use the oswarm app for jobs, no workarounds"; "lets limit that sort by fit and date"; "please dont let old processes submit half-assed answers"): the career-apply-queue schedule's step (POST /apply-batch/tick) with Apply for me on, over Career's real routes (lib/career-apply-routes.js with the queue's, Generate again's queue and Didn't go through) on made-up people's real stores, the kernel's ticket port stood in at the harness boundary as a work record per ticket. Proved: off by default, a tick writes nothing of Apply for me and approves nothing; on, the person's saved jobs inside their rules are approved into Fill in several with their exact packets, best fit first and the newest posting first among equal fits, while fewer than five wait, each logged by Apply for me on its run and in the queue; the jobs left out (outside the Matching area, another country, the same job twice, an employer at its limit with its names folded, a Workday site until the person marks it ready, a closed posting) are listed on Didn't go through as not applied with the reason; a job whose documents are not today's goes into Generate again, within the next 40 chosen jobs, and none is approved; with another Career run holding the person's store the tick gives the kernel's busy answer and changes nothing; a job that ended in this run is not picked again until the person switches it on again. Old work: a queued job approved before the person changed a saved answer keeps its documents and starts with the answer as it is now (the same packet approved again, the earlier approval replaced), one whose answers did not change starts as approved, one approved before a record change keeps its packet, and one written under an older documents revision is refused at its start and put in Generate again.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.7: a queued job's answers taken before its first start never include a written answer the person approved for another job only (career-apply-written.js forJob in refreshAnswers): the job starts on the approval he made. Red on 1.80.5.
 * 4 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.10: an ended job is final in Apply for me's run only for a final outcome, and a transient end gives its job back once its cause is gone (tests/career-apply-for-me-ended.test.mjs). The case of a job that ended in the run names what it proves: a job whose computer stopped before Review, an end whose cause Career cannot see pass, is not picked again until Apply for me is switched on again.
 * 5 | maintainer@emeraldcoastsystemsgroup.com | Career 1.81.3: Apply for me approves yesterday-dated packets of the current documents_revision directly with today's cover letter date; only packets of an older documents_revision go into Generate again.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { applyHarness, packageRoot } from './helpers/career-apply-fixture.mjs';

const require = createRequire(import.meta.url);
const toolchain = process.env.STORE_CI_TOOLCHAIN || path.join(packageRoot, '..', 'scripts/toolchain');
const Database = require(require.resolve('better-sqlite3', { paths: [toolchain] }));
const uuid = (head, n) => head + '-0000-0000-0000-' + String(n).padStart(12, '0');
const HOME = { version: 1, near: 'Springfield, IL', lat: 39.7817, lon: -89.6501, radiusMiles: 50, includeRemote: true };
let h, store, board, ids, runner;
const works = [], rows = new Map();
before(async () => {
  h = await applyHarness();
  store = require('../routes/career-user-store.js'); board = require('../lib/career-board-state.js'); ids = require('../lib/career-apply-answers.js');
  runner = require('../routes/career-engine-runner.js');
  let tickets = 0;
  h.port.createTicket = async (input) => { h.port.created.push(input); return { ticketId: uuid('a9000000', ++tickets) }; };
  h.port.startTicket = async (ticketId, input) => {
    const id = uuid('b9000000', works.length + 1), task = JSON.parse(Buffer.from(input.files[0].bytes).toString('utf8'));
    works.push({ id, ticketId, task }); rows.set(id, { id, ticketId, state: 'queued', executor: 'orbit-apply-v1' });
    return { envelope: { id } };
  };
  h.port.getTicketWork = async (ticketId) => [...rows.values()].filter((row) => row.ticketId === ticketId).map(({ ticketId: _t, ...row }) => ({ ...row }));
});
after(async () => { await h?.stop(); });

const lever = (id) => `https://jobs.lever.co/sample${id}/a${id}`;
/**
 * A made-up person in Springfield, IL with saved jobs: each [id, company, title, fit, posted, place], place one of
 * {remote, location, lat, lon, url, active}; every job is prepared today (fresh documents) unless it says otherwise.
 */
function person(sub, jobs, { home = HOME } = {}) {
  const one = h.person(sub, { url: lever(7) });
  if (home) fs.writeFileSync(path.join(one.dir, 'job-search-scope.json'), JSON.stringify(home));
  for (const [id, company, title, fit, posted, where = {}] of jobs) {
    if (id !== 7) h.job(sub, id, { company, title, url: where.url || lever(id) });
    const paths = store.userPaths(sub), corpus = new Database(paths.corpusDb);
    corpus.prepare('UPDATE companies SET name=? WHERE id=(SELECT company_id FROM postings_corpus WHERE id=?)').run(company, id);
    corpus.prepare('UPDATE postings_corpus SET title=?,remote=?,location=?,lat=?,lon=?,posted_date=?,active=?,url=? WHERE id=?')
      .run(title, where.remote ?? 1, where.location ?? 'Remote', where.lat ?? null, where.lon ?? null, posted, where.active ?? 1, where.url || lever(id), id);
    corpus.close();
    const db = new Database(paths.userDb); db.prepare('UPDATE user_signals SET ai_fit_score=? WHERE posting_id=?').run(fit, id); db.close();
    board.updateBoardState(one.dir, id, { favorite: true, savedAt: new Date().toISOString() });
  }
  fs.writeFileSync(path.join(one.dir, 'apply_profile.json'), JSON.stringify({ work_authorization: 'Yes', requires_sponsorship: 'No' }));
  return one;
}
const tick = (one) => h.call('POST', '/apply-batch/tick', {}, one.sub);
const turnOn = async (one, values = { on: true }) => {
  const page = (await h.call('GET', '/saved-answers', null, one.sub)).body;
  const saved = await h.call('POST', '/saved-answers', { revision: page.revision, applyForMe: values }, one.sub);
  assert.equal(saved.code, 200, JSON.stringify(saved.body));
  return saved.body;
};
const fileOf = (one, name) => path.join(one.dir, name);
const json = (one, name) => JSON.parse(fs.readFileSync(fileOf(one, name), 'utf8'));
const queueOf = (one) => json(one, 'apply-batch.json');
const runsOf = (one) => json(one, 'apply-runs.json').runs;
const order = (one) => queueOf(one).entries.map((entry) => entry.postingId);
const workOf = (one, postingId) => works.filter((work) => runsOf(one)[work.task.intentId] && work.task.task.postingId === postingId).at(-1);
/** The person's computer stopped this attempt before the form reached Review (the kernel's work row failed). */
const failed = (work) => rows.set(work.id, { ...rows.get(work.id), state: 'failed' });

test('off by default: the tick approves nothing and writes nothing of Apply for me', async () => {
  const ava = person('ava-off', [[7, 'Example Freight Co', 'Office Manager', 90, '2026-11-20'], [301, 'Sample Lumber', 'Office Manager', 80, '2026-11-20']]);
  const page = await h.call('GET', '/saved-answers', null, ava.sub);
  assert.deepEqual({ ...page.body.applyForMe }, { on: false, perEmployer: 2, ready: { workday: false, brassring: false }, since: null, last: null }, 'off unless the person switched it on');
  const answer = await tick(ava);
  assert.equal(answer.code, 200, JSON.stringify(answer.body));
  assert.equal(answer.body.queue, null, 'no queue was made');
  assert.equal(answer.body.applyForMe, undefined);
  for (const name of ['apply-batch.json', 'apply-for-me.json', 'regenerate-queue.json', 'apply-runs.json']) assert.equal(fs.existsSync(fileOf(ava, name)), false, name + ' was written');
});

test('on: the saved jobs inside the rules are approved into Fill in several best fit first, newest first among equal fits, five waiting, by Apply for me', async () => {
  const bo = person('bo-on', [[7, 'Example Freight Co', 'Office Manager', 70, '2026-11-20'], [311, 'Sample Lumber', 'Office Manager', 90, '2026-11-01'],
    [312, 'Sample Paper', 'Office Manager', 90, '2026-11-25'], [313, 'Sample Steel', 'Office Lead', 95, '2026-10-25'], [314, 'Sample Glass', 'Office Manager', 60, '2026-11-26'],
    [315, 'Sample Stone', 'Office Manager', 85, '2026-11-02'], [316, 'Sample Brick', 'Office Manager', 50, '2026-11-27']]);
  const saved = await turnOn(bo);
  assert.equal(saved.applyForMe.on, true);
  assert.ok(Number.isFinite(Date.parse(saved.applyForMe.since)), 'switching it on starts a run');
  let answer = await tick(bo);
  assert.equal(answer.code, 200, JSON.stringify(answer.body));
  assert.deepEqual(order(bo), [313, 312, 311, 315, 7], 'best fit first; among equal fits the newest posting first; five waiting');
  assert.deepEqual([answer.body.applyForMe.approved, answer.body.applyForMe.writing, answer.body.applyForMe.left], [5, 0, 0]);
  assert.ok(queueOf(bo).entries.every((entry) => entry.by === 'apply-for-me' && entry.state === 'waiting'), 'each queued job says who approved it');
  const run = runsOf(bo)[queueOf(bo).entries[0].runId];
  assert.equal(run.approvedBy, 'apply-for-me');
  assert.deepEqual(run.events[0].by, 'apply-for-me', 'the approval is in the job\'s history as by Apply for me');
  const review = await h.call('GET', '/apply-review/313', null, bo.sub);
  assert.equal(run.packetDigest, review.body.packetDigest, 'the exact packet the person\'s own approval would approve');
  answer = await tick(bo);
  assert.deepEqual(answer.body.queue.entries.map((entry) => [entry.postingId, entry.state]), [[313, 'filling'], [312, 'waiting'], [311, 'waiting'], [315, 'waiting'], [7, 'waiting'], [314, 'waiting']],
    'the queue starts the best fit and Apply for me tops it up to five waiting');
  const panel = await h.call('GET', '/apply-batch', null, bo.sub);
  assert.equal(panel.body.queue.entries[0].by, 'apply-for-me', 'the panel names it');
});

test('the rules leave jobs out with their reasons, listed on Didn\'t go through as not applied; a Workday job waits until its account is ready', async () => {
  const cy = person('cy-rules', [
    [7, 'Example Freight Co', 'Office Manager', 99, '2026-11-20', { remote: 0, location: 'Springfield, IL', lat: 39.80, lon: -89.64 }],
    [321, 'Far Away Co', 'Office Manager', 98, '2026-11-20', { remote: 0, location: 'Denver, CO', lat: 39.74, lon: -104.99 }],
    [322, 'Sample London', 'Office Manager', 97, '2026-11-20', { location: 'London, UK' }],
    [323, 'Anduril', 'Office Manager', 96, '2026-11-20'], [324, 'Anduril Industries', 'Office Lead', 95, '2026-11-20'], [325, 'Anduril, Inc.', 'Office Clerk', 94, '2026-11-20'],
    [326, 'Twice Co', 'Office Manager', 93, '2026-11-20'], [327, 'Twice Co.', 'Office Manager', 92, '2026-11-01'],
    [328, 'Workday Co', 'Office Manager', 91, '2026-11-20', { url: 'https://sample328.wd1.myworkdayjobs.com/en-US/External/job/Office-Manager_R328' }],
    [329, 'Closed Co', 'Office Manager', 90, '2026-11-20', { active: 0 }]]);
  await turnOn(cy);
  const answer = await tick(cy);
  assert.equal(answer.code, 200, JSON.stringify(answer.body));
  assert.deepEqual(order(cy), [7, 323, 324, 326], 'near home, remote, two at one employer, one of the same job');
  const list = (await h.call('GET', '/didnt-go-through', null, cy.sub)).body, why = Object.fromEntries(list.items.map((item) => [item.postingId, item.what]));
  assert.match(why[321], /^Not applied: It is \d+ miles from Springfield, IL, past the 50 miles of your Matching area, so it would mean moving\.$/);
  assert.equal(why[322], 'Not applied: Outside your rules: the role is in London (London, UK), not the United States.');
  assert.equal(why[325], 'Not applied: Career applies to at most 2 jobs at Anduril, Inc., and these fill it: Office Manager (chosen first), Office Lead (chosen first).');
  assert.equal(why[327], 'Not applied: The same job as Office Manager at Twice Co (job 326), which Career applies to instead.');
  assert.equal(why[328], 'Not applied: Needs your account on Workday.');
  assert.equal(why[329], 'Not applied: The employer’s posting is no longer open.');
  const workday = list.items.find((item) => item.postingId === 328);
  assert.deepEqual([workday.from, workday.action, workday.next], ['apply-for-me', 'open', 'Set up your account on Workday, then switch on “My Workday account is ready” under Apply for me on Saved answers.']);
  await turnOn(cy, { ready: { workday: true } });
  await tick(cy);
  assert.ok(order(cy).includes(328), 'once the person marks Workday ready its job is approved');
  assert.equal((await h.call('GET', '/didnt-go-through', null, cy.sub)).body.items.some((item) => item.postingId === 328), false);
});

test('a job of an older documents revision goes into Generate again within the next 40 chosen jobs, while a yesterday-dated packet is approved directly', async () => {
  const jobs = [[7, 'Example Freight Co', 'Office Manager', 99, '2026-11-20']];
  for (let n = 0; n < 44; n += 1) jobs.push([400 + n, 'Stale Co ' + n, 'Office Manager', 90 - n, '2026-11-20']);
  const di = person('di-documents', jobs);
  const yesterday = new Date(Date.now() - 36 * 3600 * 1000).toISOString(), state = json(di, 'job-board-state.json');
  state.jobs[7] = { ...state.jobs[7], completedAt: yesterday };
  fs.writeFileSync(fileOf(di, 'job-board-state.json'), JSON.stringify(state));
  const appsDir = path.join(di.dir, 'applications'), names = fs.readdirSync(appsDir);
  for (let n = 0; n < 44; n += 1) {
    const folder = path.join(appsDir, names.find((name) => name.endsWith('__' + (400 + n))));
    const rec = JSON.parse(fs.readFileSync(path.join(folder, 'application.json'), 'utf8'));
    fs.writeFileSync(path.join(folder, 'application.json'), JSON.stringify({ ...rec, documents_revision: 0 }, null, 2));
  }
  // The made-up jobs are written synchronously; let the idle connections' timers that came due meanwhile close them first.
  await new Promise((done) => setTimeout(done, 100));
  await turnOn(di);
  const answer = await tick(di);
  assert.equal(answer.code, 200, JSON.stringify(answer.body));
  assert.deepEqual(order(di), [7], 'yesterday-dated packet of the current documents_revision is approved directly without regeneration');
  const line = json(di, 'regenerate-queue.json').entries.map((entry) => entry.postingId);
  assert.deepEqual(line, Array.from({ length: 39 }, (_, n) => 400 + n), 'the next chosen jobs after it, up to 40 in all, in Apply for me\'s order');
  assert.equal(answer.body.applyForMe.writing, 39);
  await tick(di);
  const again = json(di, 'regenerate-queue.json').entries.map((entry) => entry.postingId);
  assert.deepEqual(again, Array.from({ length: 40 }, (_, n) => 400 + n), 'with its first job in Fill in several the next 40 are its next chosen jobs; none is put in line twice');
});

test('a posting with no online application (the feed\'s placeholder address) is never written or approved, and is listed as not applied', async () => {
  const ida = person('ida-placeholder', [[7, 'Example Freight Co', 'Office Manager', 90, '2026-11-20'],
    [701, 'TEKsystems', 'Office Manager', 99, '2026-11-20', { url: 'https://www.ats.com?jobId=4815162342' }]]);
  const folder701 = path.join(ida.dir, 'applications', fs.readdirSync(path.join(ida.dir, 'applications')).find((name) => name.endsWith('__701')));
  const rec701 = JSON.parse(fs.readFileSync(path.join(folder701, 'application.json'), 'utf8'));
  fs.writeFileSync(path.join(folder701, 'application.json'), JSON.stringify({ ...rec701, documents_revision: 0 }, null, 2));
  await turnOn(ida);
  const answer = await tick(ida);
  assert.equal(answer.code, 200, JSON.stringify(answer.body));
  assert.deepEqual(order(ida), [7]);
  assert.equal(fs.existsSync(fileOf(ida, 'regenerate-queue.json')), false, 'its documents are not written again');
  const row = (await h.call('GET', '/didnt-go-through', null, ida.sub)).body.items.find((item) => item.postingId === 701);
  assert.deepEqual([row.from, row.what, row.action, row.next], ['apply-for-me', 'Not applied: This posting has no online application.', 'none',
    'Nothing to do in Career: apply on the employer’s own site if it lists the job there.']);
});

test('with another Career run holding the person\'s store the tick gives the kernel\'s busy answer and changes nothing', async () => {
  const ed = person('ed-busy', [[7, 'Example Freight Co', 'Office Manager', 90, '2026-11-20'], [501, 'Sample Lumber', 'Office Manager', 80, '2026-11-20']]);
  await turnOn(ed);
  const lease = runner.tryAcquireRun(ed.sub, 'user-store');
  assert.equal(lease.status, 'ok');
  try {
    const busy = await tick(ed);
    assert.deepEqual([busy.code, busy.body.error], [409, 'career_run_in_progress'], 'the answer the kernel\'s scheduler records as a skipped tick');
    for (const name of ['apply-batch.json', 'apply-for-me.json', 'regenerate-queue.json']) assert.equal(fs.existsSync(fileOf(ed, name)), false, name + ' was written');
  } finally { runner.releaseRun(lease); }
  const next = await tick(ed);
  assert.equal(next.code, 200);
  assert.deepEqual(order(ed), [7, 501], 'the next tick goes on');
});

test('a job whose computer stopped before Review in this run is not picked again until Apply for me is switched on again', async () => {
  const flo = person('flo-ended', [[7, 'Example Freight Co', 'Office Manager', 90, '2026-11-20']]);
  await turnOn(flo);
  await tick(flo); await tick(flo);
  const work = workOf(flo, 7);
  failed(work);
  let answer = await tick(flo);
  assert.equal(answer.body.queue.entries[0].state, 'failed');
  answer = await tick(flo);
  assert.equal(answer.body.queue.entries.length, 1, 'not approved again in this run');
  assert.ok(json(flo, 'apply-for-me.json').ended[7], 'kept as ended in this run');
  await turnOn(flo, { on: false }); await turnOn(flo, { on: true });
  answer = await tick(flo);
  assert.deepEqual(answer.body.queue.entries.map((entry) => [entry.postingId, entry.state]), [[7, 'waiting']], 'a new run tries it again');
});

test('old work: a queued job keeps its packet and starts with the person\'s answers as they are now; an older documents revision is refused at its start', async () => {
  const NOTICE = 'What is your notice period?', id = ids.questionId(NOTICE, 'textarea');
  const gus = person('gus-old', [[7, 'Example Freight Co', 'Office Manager', 90, '2026-11-20'], [601, 'Sample Lumber', 'Office Manager', 80, '2026-11-20'],
    [602, 'Sample Paper', 'Office Manager', 70, '2026-11-20']]);
  const profile = fileOf(gus, 'apply_profile.json'), keep = (value) => fs.writeFileSync(profile, JSON.stringify({ work_authorization: 'Yes', requires_sponsorship: 'No',
    answers: [{ id, text: NOTICE, type: 'textarea', value, source: 'review', savedAt: new Date().toISOString() }] }));
  keep('Two weeks');
  const reviewed = [];
  for (const job of [7, 601, 602]) reviewed.push({ postingId: job, packetDigest: (await h.call('GET', '/apply-review/' + job, null, gus.sub)).body.packetDigest });
  const approved = await h.call('POST', '/apply-batch', { jobs: reviewed, approved: true }, gus.sub);
  assert.deepEqual(approved.body.refused, []);
  const first = Object.fromEntries(queueOf(gus).entries.map((entry) => [entry.postingId, entry.runId]));

  keep('Four weeks');
  let answer = await tick(gus);
  const seven = workOf(gus, 7);
  assert.ok(seven, 'job 7 started');
  assert.deepEqual(seven.task.task.answers.filter((item) => item.id === id).map((item) => item.value), ['Four weeks'], 'the answer as the person gives it now');
  const runs = runsOf(gus), now = runs[queueOf(gus).entries[0].runId];
  assert.notEqual(now.id, first[7], 'the same packet approved again with that answer');
  assert.deepEqual([now.approvedAgain, runs[first[7]].status, runs[first[7]].reason], ['answers', 'stopped', 'Replaced by a newer approval before it started. Nothing was submitted.']);
  const before = JSON.parse(fs.readFileSync(path.join(gus.dir, `apply-${first[7]}-1.json`), 'utf8')).task.documents.map((doc) => doc.sha256);
  assert.deepEqual(seven.task.task.documents.map((doc) => doc.sha256), before, 'it keeps its documents');

  failed(seven);
  const record = JSON.parse(fs.readFileSync(fileOf(gus, 'career_db.json'), 'utf8'));
  fs.writeFileSync(fileOf(gus, 'career_db.json'), JSON.stringify({ ...record, headline: 'Office manager for growing teams' }));
  answer = await tick(gus);
  assert.equal(answer.code, 200, JSON.stringify(answer.body));
  const lumber = workOf(gus, 601);
  assert.ok(lumber, 'a job approved before the record changed keeps its packet and starts');
  assert.equal(queueOf(gus).entries.find((entry) => entry.postingId === 601).runId, runsOf(gus)[lumber.task.intentId].id);

  failed(lumber);
  const folder = path.join(gus.dir, 'applications', fs.readdirSync(path.join(gus.dir, 'applications')).find((name) => name.endsWith('__602')));
  const packet = JSON.parse(fs.readFileSync(path.join(folder, 'application.json'), 'utf8'));
  fs.writeFileSync(path.join(folder, 'application.json'), JSON.stringify({ ...packet, documents_revision: 0 }, null, 2));
  answer = await tick(gus);
  const paper = answer.body.queue.entries.find((entry) => entry.postingId === 602);
  assert.deepEqual([paper.state, paper.reason], ['skipped', 'Its documents were written before Career changed how it writes them. Career is writing them again now; approve it once they are new.']);
  assert.equal(workOf(gus, 602), undefined, 'never started');
  assert.equal(runsOf(gus)[first[602]].status, 'stopped', 'its approval ended');
  assert.deepEqual(json(gus, 'regenerate-queue.json').entries.map((entry) => [entry.postingId, entry.state]), [[602, 'queued']], 'and its documents are written again');
});

test('a queued job whose answers did not change starts on the approval it has', async () => {
  const hal = person('hal-same', [[7, 'Example Freight Co', 'Office Manager', 90, '2026-11-20']]);
  const review = await h.call('GET', '/apply-review/7', null, hal.sub);
  await h.call('POST', '/apply-batch', { jobs: [{ postingId: 7, packetDigest: review.body.packetDigest }], approved: true }, hal.sub);
  const runId = queueOf(hal).entries[0].runId;
  await tick(hal);
  assert.equal(queueOf(hal).entries[0].runId, runId, 'no second approval');
  assert.equal(workOf(hal, 7).task.intentId, runId);
  assert.equal(Object.keys(runsOf(hal)).length, 1);
});

test('1.80.7 old work: a written answer approved for another job never rides into a queued job\'s answers before its first start', async () => {
  const ESSAY = 'What excites you about this role?', id = ids.questionId(ESSAY, 'textarea');
  const ida = person('ida-written', [[7, 'Example Freight Co', 'Office Manager', 90, '2026-11-20'], [701, 'Sample Lumber', 'Office Manager', 80, '2026-11-20']]);
  const reviewed = [{ postingId: 701, packetDigest: (await h.call('GET', '/apply-review/701', null, ida.sub)).body.packetDigest }];
  assert.deepEqual((await h.call('POST', '/apply-batch', { jobs: reviewed, approved: true }, ida.sub)).body.refused, []);
  const first = queueOf(ida).entries[0].runId;
  // After the approval: an essay he approved on Answers to review for job 7 alone.
  fs.writeFileSync(fileOf(ida, 'apply_profile.json'), JSON.stringify({ work_authorization: 'Yes', requires_sponsorship: 'No',
    answers: [{ id, text: ESSAY, type: '', value: 'It fits how I work.', source: 'review', jobs: [7], savedAt: new Date().toISOString() }] }));
  const answer = await tick(ida);
  assert.equal(answer.code, 200, JSON.stringify(answer.body));
  const started = workOf(ida, 701);
  assert.ok(started, 'job 701 started');
  assert.equal(started.task.task.answers.some((item) => item.id === id), false, 'never the essay approved for another job (1.80.5 took it before the first start)');
  assert.equal(queueOf(ida).entries[0].runId, first, 'started on the approval he made, not approved again with it');
});

