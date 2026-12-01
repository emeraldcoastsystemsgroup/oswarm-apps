/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                  | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.11 (the lead's read of the owner's store, 2026-11-29 08:15 UTC: 480 of the 500 assisted-application runs Career keeps, none ever moved out, so past 500 every approval that needed a new run would be refused "Assisted application history is full."): old runs never block a new approval. Over Career's real routes (the assisted application's, the fill-in queue's tick with Apply for me, Didn't go through) on made-up people's real stores (the engine's own SQLite schemas, packet folders, apply-runs.json written as Career keeps it, receipts and pictures on disk), with the kernel's ticket port stood in at the harness boundary. Proved: with 500 runs kept a new approval is made and the hundred oldest finished runs of applied jobs move to apply-runs-archive/<job>.json byte for byte; open and waiting runs, each job's latest run by every reading, runs of jobs not applied or ended, runs that pressed Submit, runs the fill-in queue names and runs whose kept answers are not banked never move, while those of removed, rejected and closed jobs do; with the queue unreadable nothing moves and the approval is still made; past the hard limit the approval is refused and nothing is written; a job's run list, receipts, pictures and confirmation and the newest runs read the same after the move, and nothing archived starts again; a copy of the store served by new module instances (a reload, or a kernel restart's new generation) reads the same and approves on; an archive pass cut off before apply-runs.json was written keeps every run once; Apply for me, its ended jobs, the employer limit and Didn't go through answer the same with the archive as without it. Every case fails on Career 1.80.10.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { applyHarness, packageRoot } from './helpers/career-apply-fixture.mjs';

const require = createRequire(import.meta.url);
const toolchain = process.env.STORE_CI_TOOLCHAIN || path.join(packageRoot, '..', 'scripts/toolchain');
const Database = require(require.resolve('better-sqlite3', { paths: [toolchain] }));
const FULL = 'Assisted application history is full.';
const DIGEST = 'd'.repeat(64);
const NOW = Date.now();
const DAY = 24 * 60 * 60 * 1000;
const HOME = { version: 1, near: 'Springfield, IL', lat: 39.7817, lon: -89.6501, radiusMiles: 50, includeRemote: true };
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4a10000000049454e44ae426082', 'hex');
let h, store, serial = 0;
before(async () => { h = await applyHarness(); store = require('../routes/career-user-store.js'); });
after(async () => { await h?.stop(); });

const ago = (minutes) => new Date(NOW - minutes * 60000).toISOString();
const uuid = (head) => `${head}-0000-4000-8000-${(++serial).toString(16).padStart(12, '0')}`;
const lever = (id) => `https://jobs.lever.co/sample${id}/a${id}`;
const sha = (bytes) => require('node:crypto').createHash('sha256').update(bytes).digest('hex');
/**
 * One made-up run as apply-runs.json keeps it: started once on the person's computer and its kept answers banked. `changed`
 * and `created` are minutes ago, so an approval made more than a day ago has ended.
 */
function made(postingId, changed, { status = 'stopped', created = changed + 5, reason = 'You stopped it. Nothing was submitted.', ...extra } = {}) {
  const createdAt = ago(created), updatedAt = ago(changed);
  return { id: uuid('a1b2c3d4'), postingId, url: lever(postingId), origin: 'https://jobs.lever.co', site: 'lever', title: 'Office Manager', company: 'Sample Company ' + postingId,
    packetDigest: DIGEST, status, reason, approvedAt: createdAt, createdAt, updatedAt, expiresAt: new Date(Date.parse(createdAt) + DAY).toISOString(),
    attempts: [{ n: 1, requestDigest: DIGEST, workId: uuid('b1b2c3d4'), startedAt: createdAt }], nativeTicketId: uuid('c1b2c3d4'), links: {}, keptCards: [],
    bankedAttempts: [1], live: null, events: [{ at: createdAt, kind: 'approved' }, { at: updatedAt, kind: status }], ...extra };
}
/** A made-up run Career sent, with the employer's confirmation seen. */
const sent = (postingId, changed, extra = {}) => made(postingId, changed, { status: 'submitted', reason: 'Submitted by Career.', submittedAt: ago(changed), submittedBy: 'career', ...extra });
/**
 * The person's own rows for these jobs, each [id, status, active, company, title], with their postings in the corpus. The
 * postings of one employer share its one company row, as Career's sources keep an employer with several postings.
 */
function rows(one, jobs) {
  const paths = store.userPaths(one.sub), corpus = new Database(paths.corpusDb), db = new Database(paths.userDb);
  const named = corpus.prepare('SELECT id FROM companies WHERE name=?'), company = corpus.prepare('INSERT INTO companies(id,name)VALUES(?,?)');
  const posting = corpus.prepare('INSERT OR REPLACE INTO postings_corpus(id,company_id,ats_job_id,title,url,active)VALUES(?,?,?,?,?,?)');
  const signal = db.prepare('INSERT OR REPLACE INTO user_signals(posting_id,status)VALUES(?,?)');
  const companyOf = (id, name) => named.get(name)?.id ?? (company.run(id + 100000, name), id + 100000);
  try {
    // One transaction each, so a few hundred made-up jobs are written in milliseconds, as the engine writes its own.
    corpus.transaction(() => { for (const [id, , active = 1, name = 'Sample Company ' + id, title = 'Office Manager'] of jobs) posting.run(id, companyOf(id, name), 'fiction-' + id, title, lever(id), active); })();
    db.transaction(() => { for (const [id, status] of jobs) signal.run(id, status); })();
  } finally { corpus.close(); db.close(); }
}
/** Open jobs (prepared, not applied) with old ended runs, `count` runs in all: what an approval may never move. */
function openRuns(one, first, count, changed = 90000) {
  const ids = Array.from({ length: Math.ceil(count / 10) }, (_, k) => first + k);
  rows(one, ids.map((id) => [id, 'generated']));
  return Array.from({ length: count }, (_, n) => made(ids[Math.floor(n / 10)], changed - n));
}
const keep = (one, list, extra = {}) => fs.writeFileSync(path.join(one.dir, 'apply-runs.json'), JSON.stringify({ version: 1, ...extra, runs: Object.fromEntries(list.map((run) => [run.id, run])) }) + '\n', { mode: 0o600 });
const stored = (one) => JSON.parse(fs.readFileSync(path.join(one.dir, 'apply-runs.json'), 'utf8'));
const archiveDir = (one) => path.join(one.dir, 'apply-runs-archive');
const archived = (one, postingId) => { const file = path.join(archiveDir(one), postingId + '.json'); return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null; };
/** Approve one prepared job's exact packet as the job page does (the review's digest, then POST /apply-runs). */
async function approve(one, postingId = 7, harness = h) {
  const review = await harness.call('GET', `/apply-review/${postingId}`, null, one.sub);
  assert.equal(review.code, 200, JSON.stringify(review.body));
  return harness.call('POST', '/apply-runs', { postingId, packetDigest: review.body.packetDigest, approved: true }, one.sub);
}
const newestChange = (list) => list.map((run) => run.updatedAt).sort().at(-1);

test('500 runs kept: a new approval is made, and the hundred oldest finished runs of applied jobs move to the archive byte for byte', async () => {
  const ana = h.person('ana-archive'), applied = Array.from({ length: 40 }, (_, k) => 1000 + k);
  rows(ana, applied.map((id) => [id, 'applied']));
  const open = openRuns(ana, 2000, 100);
  // Each applied job: nine ended runs, the oldest change first across the jobs, and the run that sent it.
  const ended = applied.flatMap((id, k) => Array.from({ length: 9 }, (_, r) => made(id, 50000 - (r * 40 + k))));
  const last = applied.map((id) => sent(id, 3000));
  keep(ana, [...open, ...ended, ...last]);
  assert.equal(Object.keys(stored(ana).runs).length, 500);

  const answer = await approve(ana);
  assert.equal(answer.code, 200, 'a new approval is made with 500 runs kept: ' + JSON.stringify(answer.body));
  const now = stored(ana), oldest = [...ended].sort((a, b) => a.updatedAt.localeCompare(b.updatedAt)).slice(0, 100);
  assert.deepEqual(ended.filter((run) => !now.runs[run.id]).map((run) => run.id).sort(), oldest.map((run) => run.id).sort(), 'the hundred oldest finished runs moved');
  assert.equal(Object.keys(now.runs).length, 401, 'apply-runs.json keeps 400 and the new run');
  assert.equal(now.runs[answer.body.run.id].status, 'approved');
  assert.deepEqual(now.archived, { runs: 100, newest: newestChange(oldest) });
  for (const run of [...open, ...last]) assert.deepEqual(now.runs[run.id], run, 'open jobs\' runs and each job\'s latest run stay as they were');
  for (const run of oldest) assert.equal(JSON.stringify(archived(ana, run.postingId).runs[run.id]), JSON.stringify(run), 'kept in its job\'s archive file exactly as apply-runs.json held it');
  const names = fs.readdirSync(archiveDir(ana)).sort();
  assert.deepEqual(names, applied.map((id) => id + '.json').sort(), 'one file a job, no temporary file left');
  assert.equal(fs.statSync(archiveDir(ana)).mode & 0o777, 0o700);
  for (const name of names) {
    const stat = fs.lstatSync(path.join(archiveDir(ana), name));
    assert.ok(stat.isFile() && stat.nlink === 1 && (stat.mode & 0o777) === 0o600 && stat.size <= 4 * 1024 * 1024, name + ' is a private regular file within its bound');
  }
  assert.equal((await approve(ana, 7)).body.deduped, true, 'the same packet approved again is the same run');
  assert.equal(Object.keys(stored(ana).runs).length, 401, 'nothing more moves while there is room');
});

/** The settled jobs of the never-moved case, each with what must stay and what may move. */
function settledJobs(bo) {
  const run = (id, changed, extra) => made(id, changed, extra), stay = [], move = [];
  rows(bo, [[3000, 'applied'], [3001, 'applied'], [3002, 'interview'], [3003, 'applied'], [3004, 'offer'], [3005, 'applied'], [3006, 'applied'], [3007, 'applied'],
    [3008, 'applied'], [3009, 'dismissed'], [3010, 'rejected'], [3011, 'generated', 0], [3012, 'generated']]);
  // The latest by approval with the oldest change, and the latest by change: both stay; an older one moves.
  stay.push(run(3000, 4000, { created: 1000 }), { ...run(3000, 1500, { created: 2000 }), updatedAt: ago(10) }); move.push(run(3000, 2500, { created: 3000 }));
  // The latest by its state (its last status change), neither the newest approval nor the newest change.
  const b = run(3001, 290, { created: 300 }); b.updatedAt = ago(5);
  stay.push(b, run(3001, 100, { created: 500 })); move.push(run(3001, 800, { created: 900 }));
  // Two approvals made at the same moment, the newest: both stay.
  const tied = ago(700); stay.push({ ...run(3002, 600), createdAt: tied, approvedAt: tied }, { ...run(3002, 650), createdAt: tied, approvedAt: tied }); move.push(run(3002, 5000));
  // Paused while its approval lasts, and a failed one Go on may still start: both still change.
  stay.push(run(3003, 50, { created: 60, status: 'paused' }), run(3003, 110, { created: 120, status: 'failed' }), sent(3003, 20, { created: 30 })); move.push(run(3003, 6000));
  // Submit pressed: sent, or pressed by Career with no confirmation seen.
  stay.push(sent(3004, 7000), run(3004, 6500, { status: 'not_seen', pressedByCareer: true }), run(3004, 100)); move.push(run(3004, 9000));
  // A started attempt whose kept answers are not banked stays; one that never started has nothing to bank and moves.
  stay.push(run(3005, 9000, { bankedAttempts: [] }), sent(3005, 100));
  move.push(run(3005, 9100, { bankedAttempts: [], attempts: [{ n: 1, requestDigest: DIGEST, workId: null, startedAt: null }], nativeTicketId: null }));
  const queued = run(3006, 9200); stay.push(queued, sent(3006, 100)); move.push(run(3006, 9300));
  for (const id of [3009, 3010, 3011]) { move.push(run(id, 9400)); stay.push(run(id, 200)); }
  // Not applied and not ended (an open job), and a job with no row at all: nothing tells that it ended.
  stay.push(run(3012, 9500), run(3012, 300), run(3013, 9600), run(3013, 300));
  // An applied job's plain old run moves; an approval that never started still holds its job and stays.
  move.push(run(3007, 9700)); stay.push(sent(3007, 100));
  move.push(run(3008, 9900)); stay.push(run(3008, 9800, { status: 'approved', created: 30 }), sent(3008, 50));
  return { stay, move, queued };
}

test('open and waiting runs, each job\'s latest run by every reading and the runs Career still needs never move; removed, rejected and closed jobs\' do', async () => {
  const bo = h.person('bo-never'), { stay, move, queued } = settledJobs(bo), filler = openRuns(bo, 2000, 500 - stay.length - move.length);
  fs.writeFileSync(path.join(bo.dir, 'apply-batch.json'), JSON.stringify({ version: 1, id: uuid('e1b2c3d4'), state: 'done', reason: '', createdAt: ago(9300), entries: [
    { postingId: 3006, runId: queued.id, title: 'Office Manager', company: 'Sample Company 3006', state: 'skipped', reason: 'You skipped it.', active: false, expired: false }] }));
  keep(bo, [...filler, ...stay, ...move]);
  const answer = await approve(bo);
  assert.equal(answer.code, 200, JSON.stringify(answer.body));
  const now = stored(bo);
  for (const run of [...stay, ...filler]) assert.deepEqual(now.runs[run.id], run, `job ${run.postingId}: ${run.status} run changed ${run.updatedAt} stays`);
  for (const run of move) assert.equal(now.runs[run.id], undefined, `job ${run.postingId}: the run changed ${run.updatedAt} moved`);
  for (const run of move) assert.deepEqual(archived(bo, run.postingId).runs[run.id], run);
  assert.equal(Object.keys(now.runs).length, 500 - move.length + 1);
  assert.deepEqual(now.archived, { runs: move.length, newest: newestChange(move) });
});

test('nothing moves when the fill-in queue cannot be read, the approval is still made, and past the hard limit it is refused with nothing written', async () => {
  const cy = h.person('cy-unread'), applied = [4100, 4101];
  rows(cy, applied.map((id) => [id, 'applied']));
  const old = applied.flatMap((id) => [made(id, 8000), made(id, 7000), sent(id, 6000)]);
  keep(cy, [...openRuns(cy, 2000, 494), ...old]);
  fs.writeFileSync(path.join(cy.dir, 'apply-batch.json'), 'not json', { mode: 0o600 });
  const answer = await approve(cy);
  assert.equal(answer.code, 200, 'the approval is made though nothing could move: ' + JSON.stringify(answer.body));
  assert.equal(Object.keys(stored(cy).runs).length, 501);
  assert.equal(stored(cy).archived, undefined, 'nothing moved');
  assert.equal(fs.existsSync(archiveDir(cy)), false);

  const dee = h.person('dee-hard-limit');
  keep(dee, openRuns(dee, 2000, 2000));
  const before = fs.readFileSync(path.join(dee.dir, 'apply-runs.json'));
  const refused = await approve(dee);
  assert.deepEqual([refused.code, refused.body.code, refused.body.error], [409, 'runs_full', FULL], 'refused past the hard limit when nothing can move');
  assert.deepEqual(fs.readFileSync(path.join(dee.dir, 'apply-runs.json')), before, 'nothing written');
});

test('every archive file stays bounded: a job whose file holds 500 runs, or whose file cannot be read, keeps its old runs in apply-runs.json', async () => {
  const ivy = h.person('ivy-bounds');
  rows(ivy, [[6000, 'applied'], [6100, 'applied'], [6200, 'applied']]);
  const kept = Array.from({ length: 500 }, (_, n) => made(6000, 99000 - n));
  fs.mkdirSync(archiveDir(ivy), { mode: 0o700 });
  fs.writeFileSync(path.join(archiveDir(ivy), '6000.json'), JSON.stringify({ version: 1, postingId: 6000, runs: Object.fromEntries(kept.map((run) => [run.id, run])) }) + '\n', { mode: 0o600 });
  fs.writeFileSync(path.join(archiveDir(ivy), '6100.json'), 'not json', { mode: 0o600 });
  const full = [made(6000, 9000), made(6000, 8900)], unread = [made(6100, 8800)], free = [made(6200, 8700)];
  keep(ivy, [...openRuns(ivy, 2000, 494), ...full, ...unread, ...free, sent(6000, 100), sent(6100, 100), sent(6200, 100)]);
  const answer = await approve(ivy);
  assert.equal(answer.code, 200, JSON.stringify(answer.body));
  const now = stored(ivy);
  for (const run of [...full, ...unread]) assert.deepEqual(now.runs[run.id], run, `job ${run.postingId}'s old run stays in apply-runs.json`);
  assert.equal(Object.keys(archived(ivy, 6000).runs).length, 500, 'the full file is not written past its bound');
  assert.equal(fs.readFileSync(path.join(archiveDir(ivy), '6100.json'), 'utf8'), 'not json', 'a file that cannot be read is left as it is');
  assert.deepEqual(Object.keys(archived(ivy, 6200).runs), [free[0].id], 'another job\'s old run moves');
  assert.deepEqual(now.archived, { runs: 1, newest: free[0].updatedAt });
  const listed = await h.call('GET', '/apply-runs?postingId=6100', null, ivy.sub);
  assert.deepEqual([listed.code, listed.body.runs.length], [200, 2], 'the job whose file cannot be read lists the runs apply-runs.json holds');
  assert.equal((await h.call('GET', '/apply-runs?postingId=6000', null, ivy.sub)).body.runs.length, 100, 'a job\'s list keeps its 100 newest');
});

/** A store where one applied job's two older runs are the newest that may move, behind 497 old runs of open jobs. */
function receiptStore(one) {
  rows(one, [[4000, 'applied']]);
  const first = made(4000, 60, { created: 1600 }), second = made(4000, 50, { created: 1550 }), last = sent(4000, 40, { created: 1500 });
  for (const run of [first, second]) {
    const name = `apply-${run.id}-a1-review-1.png`;
    fs.writeFileSync(path.join(one.dir, name), PNG, { mode: 0o600 });
    run.pictures = [{ n: 1, attempt: 1, file: name, sha256: sha(PNG), page: 'Review', at: run.updatedAt }];
    run.receiptFile = `apply-${run.id}-receipt.json`;
    fs.writeFileSync(path.join(one.dir, run.receiptFile), JSON.stringify({ version: 1, runId: run.id, postingId: 4000, site: 'lever', attempts: [{ n: 1, outcome: 'stopped', changes: [] }] }), { mode: 0o600 });
  }
  last.confirmationFile = `apply-${last.id}-confirmation.png`; last.confirmationSha256 = sha(PNG);
  fs.writeFileSync(path.join(one.dir, last.confirmationFile), PNG, { mode: 0o600 });
  keep(one, [...openRuns(one, 2000, 497), first, second, last]);
  return { first, second, last };
}
/** What the person's pages read of their runs: a job's list, the newest runs, receipts, a picture, the confirmation and Didn't go through. */
async function reads(one, { first, second, last }, harness = h) {
  const body = async (route) => { const got = await harness.call('GET', route, null, one.sub); assert.equal(got.code, 200, route + ' ' + JSON.stringify(got.body)); return got.body; };
  const bytes = async (route) => { const got = await harness.raw('GET', route, null, one.sub); assert.equal(got.status, 200, route); return Buffer.from(await got.arrayBuffer()); };
  return { job: (await body('/apply-runs?postingId=4000')).runs, recent: (await body('/apply-runs')).runs, receipts: [await body(`/apply-runs/${first.id}/receipt`), await body(`/apply-runs/${second.id}/receipt`)],
    picture: await bytes(`/apply-runs/${first.id}/picture/1/1`), confirmation: await bytes(`/apply-runs/${last.id}/confirmation`), didnt: (await body('/didnt-go-through')).items };
}

test('a job\'s run list, receipts, pictures and confirmation and the newest runs read the same after its old runs move; nothing archived starts again', async () => {
  const eve = h.person('eve-receipt'), seeded = receiptStore(eve), before = await reads(eve, seeded);
  assert.deepEqual(before.job.map((run) => run.id), [seeded.last.id, seeded.second.id, seeded.first.id]);
  const answer = await approve(eve);
  assert.equal(answer.code, 200, JSON.stringify(answer.body));
  assert.equal(stored(eve).runs[seeded.first.id], undefined, 'the older runs moved');
  assert.deepEqual(Object.keys(archived(eve, 4000).runs).sort(), [seeded.first.id, seeded.second.id].sort());
  const now = await reads(eve, seeded);
  assert.deepEqual(now.job, before.job, 'the job\'s runs, newest first, from apply-runs.json and its archive');
  assert.deepEqual([now.recent[0].id, now.recent.slice(1)], [answer.body.run.id, before.recent.slice(0, 99)], 'the newest runs: the new one, then the same as before');
  assert.ok(now.recent.some((run) => run.id === seeded.first.id), 'an archived run among the newest is still listed');
  assert.deepEqual([now.receipts, now.picture, now.confirmation, now.didnt], [before.receipts, before.picture, before.confirmation, before.didnt]);
  const tickets = h.port.created.length;
  for (const step of ['go-on', 'sync', 'bind', 'start']) {
    const got = await h.call('POST', `/apply-runs/${seeded.first.id}/${step}`, {}, eve.sub);
    assert.deepEqual([got.code, got.body.code], [404, 'run_not_found'], step + ' on an archived run');
  }
  assert.equal(h.port.created.length, tickets, 'no ticket made for an archived run');
  assert.equal((await h.call('GET', `/apply-runs/${seeded.first.id}/receipt`, null, 'someone-else')).code, 404, 'another person reads nothing');
});

/** New module instances of Career's routes: the require cache of the package's own files is cleared first. */
function forgetModules() {
  for (const key of Object.keys(require.cache)) if (key.startsWith(path.join(packageRoot, 'lib') + path.sep) || key.startsWith(path.join(packageRoot, 'routes') + path.sep)) delete require.cache[key];
}

test('a reload or a kernel restart keeps everything: a copy of the store served by new module instances reads the same and approves on', async () => {
  const fay = h.person('fay-restart'), seeded = receiptStore(fay);
  assert.equal((await approve(fay)).code, 200);
  const before = await reads(fay, seeded), copy = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'career-restart-')), 'generation');
  // The kernel stages each new generation of a person's store with this copy (crates/host-process career_files copy_tree).
  const copied = spawnSync('/usr/bin/cp', ['--reflink=auto', '--recursive', '--', h.root, copy], { encoding: 'utf8' });
  assert.equal(copied.status, 0, copied.stderr);
  forgetModules();
  const again = await applyHarness({ root: copy });
  try {
    assert.deepEqual(await reads(fay, seeded, again), before, 'the copy reads the same through new module instances');
    again.job(fay.sub, 8, { company: 'Sample Freight Two' });
    const next = await approve(fay, 8, again);
    assert.equal(next.code, 200, JSON.stringify(next.body));
    const now = JSON.parse(fs.readFileSync(path.join(store.userPaths(fay.sub).userDir, 'apply-runs.json'), 'utf8'));
    assert.equal(Object.keys(now.runs).length, 500, 'apply-runs.json of the copy: 497 open, the sent run, two approvals');
    assert.deepEqual(now.archived, stored(fay).archived);
  } finally { await again.stop(); fs.rmSync(path.dirname(copy), { recursive: true, force: true }); }
});

test('an archive pass cut off before apply-runs.json was written keeps every run once, and the next pass moves them once', async () => {
  const gus = h.person('gus-cut-off'), seeded = receiptStore(gus), full = stored(gus);
  assert.equal((await approve(gus)).code, 200);
  // Cut off: the archive file was written, apply-runs.json not (it still holds 500 runs and no record of a move).
  fs.writeFileSync(path.join(gus.dir, 'apply-runs.json'), JSON.stringify(full) + '\n', { mode: 0o600 });
  const listed = (await h.call('GET', '/apply-runs?postingId=4000', null, gus.sub)).body.runs.map((run) => run.id);
  assert.deepEqual(listed, [seeded.last.id, seeded.second.id, seeded.first.id], 'each run listed once');
  assert.equal((await h.call('GET', '/apply-runs', null, gus.sub)).body.runs.filter((run) => run.id === seeded.first.id).length, 1);
  assert.equal((await approve(gus)).code, 200, 'approved again: the pass runs again');
  assert.deepEqual(Object.keys(archived(gus, 4000).runs).sort(), [seeded.first.id, seeded.second.id].sort(), 'each kept once in the archive');
  assert.equal(stored(gus).runs[seeded.first.id], undefined);
  assert.equal(stored(gus).archived.runs, 2);
});

/** A person whose Apply for me is on, with an employer at its limit, a job it stopped for good, and `count` runs kept. */
async function twin(sub, count) {
  const one = h.person(sub), board = require('../lib/career-board-state.js');
  for (const [id, company] of [[5001, 'Sample Fasteners'], [5002, 'Sample Widgets'], [5003, 'Sample Gears']]) {
    h.job(sub, id, { company, url: lever(id) });
    const paths = store.userPaths(sub), corpus = new Database(paths.corpusDb);
    corpus.prepare("UPDATE postings_corpus SET remote=1,location='Remote',posted_date='2026-11-20' WHERE id=?").run(id); corpus.close();
    board.updateBoardState(one.dir, id, { favorite: true, savedAt: new Date().toISOString() });
  }
  rows(one, [[5101, 'applied', 1, 'Sample Fasteners', 'Shipping Lead'], [5102, 'applied', 1, 'Sample Fasteners', 'Warehouse Lead'], [5103, 'applied', 1, 'Sample Bolts']]);
  fs.writeFileSync(path.join(one.dir, 'apply_profile.json'), JSON.stringify({ work_authorization: 'Yes', requires_sponsorship: 'No' }));
  fs.writeFileSync(path.join(one.dir, 'job-search-scope.json'), JSON.stringify(HOME));
  const page = (await h.call('GET', '/saved-answers', null, sub)).body;
  const on = await h.call('POST', '/saved-answers', { revision: page.revision, applyForMe: { on: true, perEmployer: 2 } }, sub);
  assert.equal(on.code, 200, JSON.stringify(on.body));
  fs.writeFileSync(path.join(one.dir, 'apply-for-me.json'), JSON.stringify({ version: 1, since: on.body.applyForMe.since, approved: {}, writing: {}, retried: {}, left: [], last: null,
    ended: { 5003: { at: ago(30), state: 'refused', why: 'You stopped it. Nothing was submitted.' } } }));
  serial = 0;
  // The employer's two applied jobs' old runs are the oldest that may move, so they move first.
  const applied = [5101, 5102].flatMap((id) => [made(id, 30000), made(id, 29000), sent(id, 7000)]);
  const extra = Array.from({ length: 120 }, (_, n) => made(5103, 20000 - n)).concat(sent(5103, 6000));
  const open = openRuns(one, 2000, count - applied.length - extra.length);
  keep(one, [...open, ...applied, ...extra]);
  return one;
}
/** What Apply for me, the fill-in queue, the employer limit and Didn't go through answer, without the ids and times a run makes. */
async function outcome(one) {
  const tick = await h.call('POST', '/apply-batch/tick', {}, one.sub);
  assert.equal(tick.code, 200, JSON.stringify(tick.body));
  const forMe = JSON.parse(fs.readFileSync(path.join(one.dir, 'apply-for-me.json'), 'utf8'));
  const runs = async (id) => (await h.call('GET', `/apply-runs?postingId=${id}`, null, one.sub)).body.runs.map((run) => [run.status, run.createdAt, run.updatedAt, run.reason]);
  return { queue: tick.body.queue.entries.map((entry) => [entry.postingId, entry.state, entry.by, entry.reason]),
    ended: Object.fromEntries(Object.entries(forMe.ended).map(([id, end]) => [id, [end.state, end.why]])), left: forMe.left.map((item) => [item.postingId, item.code, item.why]),
    didnt: (await h.call('GET', '/didnt-go-through', null, one.sub)).body.items.map((item) => [item.postingId, item.from, item.what, item.next]),
    applied: [await runs(5101), await runs(5102)] };
}

test('Apply for me, its ended jobs, the employer limit and Didn\'t go through answer the same with the archive as without it', async () => {
  const roomy = await twin('hal-roomy', 499), full = await twin('hal-full', 500);
  const without = await outcome(roomy), withArchive = await outcome(full);
  assert.equal(stored(roomy).archived, undefined, 'with 499 runs kept nothing moves');
  assert.ok(stored(full).archived?.runs > 0, 'with 500 runs kept old runs moved: ' + JSON.stringify(stored(full).archived));
  assert.ok(archived(full, 5101) && archived(full, 5102), 'the employer\'s applied jobs\' old runs are in the archive');
  assert.deepEqual(withArchive, without);
  assert.deepEqual(without.queue.map(([id, state, by]) => [id, state, by]), [[5002, 'waiting', 'apply-for-me']], 'Apply for me approved the job inside the limit');
  assert.equal(without.left.find(([id]) => id === 5001)?.[1], 'limit', 'the employer limit still counts the jobs whose old runs moved: ' + JSON.stringify(without.left));
  assert.deepEqual(without.ended['5003'], ['refused', 'You stopped it. Nothing was submitted.'], 'a job Apply for me ended stays ended');
});
