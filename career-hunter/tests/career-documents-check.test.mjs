/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                  | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.0 (the coordinator, 2026-11-28: no job is approved unless its résumé and cover letter match the person's own record; production 1.79.3 had written a role's dates wrong and one job twice on a résumé, which an outside checker caught after Generate again): the check every approval runs last (lib/career-documents-check.js, with the engine's jobhunter.documents_check over years_truth), over Career's real routes on a made-up person's real store, the kernel's ticket port stood in at the harness boundary. Proved: clean documents are approved; a role's dates that are not the record's, a role listed twice, a years claim that is not the person's figure and a cover letter dated an earlier day each refuse the person's own approval (one job, and Fill in several's batch), name the problem, and put the job in Generate again once with the problem on its line; documents written again that still do not match are refused with Career's documents did not match your record: <problems> and listed on Didn't go through until documents that match clear it; Apply for me's step is held by the same check; a job approved before this check, whose documents do not match, does not start and is written again; a check that cannot run approves nothing.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.39: the person's own approval refused by the documents check is answered 200 {ok:false, refused:true} with the job named, because the kernel drops a refused request's writes at 400 and above (career-letter-loop-browser.test.mjs proves the loop over such a host); the second press says still writing and when it began; an approval is read by its run, not by the status.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | Career 1.81.3: an earlier-day cover letter is restamped to today's submission date and approved without queueing Generate again, while role, duplicate, years, and contact mismatches still block approval.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { applyHarness } from './helpers/career-apply-fixture.mjs';

const require = createRequire(import.meta.url);
const uuid = (head, n) => head + '-0000-0000-0000-' + String(n).padStart(12, '0');
const LEVER = 'https://jobs.lever.co/sample/a7';
let h, board;
const works = [];
before(async () => {
  h = await applyHarness();
  board = require('../lib/career-board-state.js');
  let tickets = 0;
  h.port.createTicket = async (input) => { h.port.created.push(input); return { ticketId: uuid('ac000000', ++tickets) }; };
  h.port.startTicket = async (ticketId, input) => {
    const id = uuid('bc000000', works.length + 1); works.push({ id, ticketId, task: JSON.parse(Buffer.from(input.files[0].bytes).toString('utf8')) });
    return { envelope: { id } };
  };
  h.port.getTicketWork = async () => [];
});
after(async () => { await h?.stop(); });

/** A made-up person (the harness's Dana Example) with job 7 prepared today on a Lever board. */
function person(sub) {
  const one = h.person(sub, { url: LEVER });
  fs.writeFileSync(path.join(one.dir, 'apply_profile.json'), JSON.stringify({ work_authorization: 'Yes', requires_sponsorship: 'No' }));
  return one;
}
const packetFile = (one) => path.join(one.folder, 'application.json');
/** Change the generated documents of job 7 as a writer could have written them. */
function written(one, change) {
  const record = JSON.parse(fs.readFileSync(packetFile(one), 'utf8'));
  change(record.generated, record);
  fs.writeFileSync(packetFile(one), JSON.stringify(record, null, 2));
}
/**
 * The person's record says something more (their own years by skill), and job 7's documents were written under it, as
 * generation records it: the draft's baseline is the record as it is now.
 */
function recordSays(one, change) {
  const file = path.join(one.dir, 'career_db.json');
  fs.writeFileSync(file, JSON.stringify(change(JSON.parse(fs.readFileSync(file, 'utf8'))), null, 2));
  const draft = require('../lib/career-application-draft.js'), bank = require('../lib/career-experience-bank.js'), saved = board.readBoardState(one.dir).jobs[7];
  const job = { id: 7, status: 'generated', has_resume: true, has_cover: true, resume_path: path.join(one.folder, 'Resume_ATS.pdf'), cover_path: path.join(one.folder, 'CoverLetter.pdf') };
  draft.begin(one.dir, 7, job, { revision: saved.applicationDraft.revision, guidance: '', experienceIds: [], experienceRevision: bank.read(one.dir).revision, experienceChosen: true }, 'req-7-again', true);
  board.updateBoardState(one.dir, 7, { requestId: 'req-7-again', phase: 'ready', completedAt: new Date().toISOString() });
}
/** Generate again wrote job 7's documents again: its preparation receipt is newer. */
const rewritten = (one) => board.updateBoardState(one.dir, 7, { completedAt: new Date(Date.now() + 1000).toISOString(), phase: 'ready' });
async function approveOne(one, postingId = 7) {
  const review = await h.call('GET', '/apply-review/' + postingId, null, one.sub);
  assert.equal(review.code, 200, JSON.stringify(review.body));
  return h.call('POST', '/apply-runs', { postingId, packetDigest: review.body.packetDigest, approved: true }, one.sub);
}
const line = (one) => { const file = path.join(one.dir, 'regenerate-queue.json'); return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')).entries : []; };
const runs = (one) => { const file = path.join(one.dir, 'apply-runs.json'); return fs.existsSync(file) ? Object.values(JSON.parse(fs.readFileSync(file, 'utf8')).runs) : []; };
/** Yesterday as the letter writes it, in the letter's zone. */
function yesterday() {
  const day = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', month: 'long', day: 'numeric', year: 'numeric' }).format(new Date(Date.now() - 24 * 3600 * 1000));
  return day;
}

test('clean documents are approved, and nothing is kept against them', async () => {
  const ann = person('ann-clean');
  const approved = await approveOne(ann);
  assert.equal(approved.code, 200, JSON.stringify(approved.body));
  assert.equal(approved.body.run.status, 'approved');
  assert.equal(board.readBoardState(ann.dir).jobs[7].documentsCheck, undefined);
  assert.deepEqual(line(ann), [], 'nothing written again');
});

test('a role\'s dates that are not the record\'s block approval, go to Generate again once, and still wrong after that are not approved', async () => {
  const ben = person('ben-dates');
  written(ben, (generated) => { generated.resume.experience[1].span = 'Jun 2015 to Mar 2020'; });
  let answer = await approveOne(ben);
  assert.deepEqual([answer.code, answer.body.ok, answer.body.refused, answer.body.code], [200, false, true, 'documents_rewriting'], 'refused under 400, so the host keeps what the refusal wrote');
  assert.equal(answer.body.error, 'Career’s documents for Office Manager did not match your record (résumé: dates for Operations Coordinator should read Jun 2015 to Mar 2019). Career is writing them again now. When this page says the documents are new, press Approve and start again.');
  assert.deepEqual([answer.body.documents.state, answer.body.documents.queued, answer.body.documents.job], ['writing', true, 'Office Manager']);
  assert.deepEqual(line(ben).map((entry) => [entry.postingId, entry.state, entry.retry]), [[7, 'queued', 'Writing again: résumé: dates for Operations Coordinator should read Jun 2015 to Mar 2019.']]);
  assert.equal(runs(ben).length, 0, 'nothing approved');
  answer = await approveOne(ben);
  assert.equal(answer.body.code, 'documents_rewriting', 'still waiting for the new documents');
  assert.match(answer.body.error, /^Career is still writing the documents for Office Manager again; it began less than a minute ago\. /);
  assert.equal(line(ben).length, 1, 'written again once, not twice');
  rewritten(ben);
  answer = await approveOne(ben);
  assert.deepEqual([answer.code, answer.body.refused, answer.body.code, answer.body.error], [200, true, 'documents_mismatch', 'Career wrote the documents for Office Manager again and they still do not match your record: résumé: dates for Operations Coordinator should read Jun 2015 to Mar 2019. Go back to step 1 · Tailor and press Generate résumé & cover letter, or correct them in step 2 · Review documents.']);
  assert.equal(runs(ben).length, 0);
  let list = (await h.call('GET', '/didnt-go-through', null, ben.sub)).body.items;
  assert.deepEqual(list.map((item) => [item.postingId, item.from, item.what, item.action]), [[7, 'documents-check', 'Career’s documents did not match your record: résumé: dates for Operations Coordinator should read Jun 2015 to Mar 2019.', 'open']]);
  written(ben, (generated) => { generated.resume.experience[1].span = 'Jun 2015 to Mar 2019'; });
  answer = await approveOne(ben);
  assert.equal(answer.body.run?.status, 'approved', 'documents that match are approved');
  assert.equal(board.readBoardState(ben.dir).jobs[7].documentsCheck, null, 'what was kept is cleared');
  list = (await h.call('GET', '/didnt-go-through', null, ben.sub)).body.items;
  assert.equal(list.some((item) => item.from === 'documents-check'), false);
});

test('a role listed twice blocks approval', async () => {
  const cal = person('cal-twice');
  written(cal, (generated) => { generated.resume.experience.push({ ...generated.resume.experience[0] }); });
  const answer = await approveOne(cal);
  assert.deepEqual([answer.code, answer.body.refused, answer.body.code], [200, true, 'documents_rewriting']);
  assert.match(answer.body.error, /résumé: job listed 2 times: Office Manager at Example Freight Co/);
  assert.equal(runs(cal).length, 0);
});

test('a years claim that is not the person\'s own figure blocks approval', async () => {
  const dee = person('dee-years');
  recordSays(dee, (record) => ({ ...record, years_by_skill: [{ skill: 'Scheduling', years: 6 }] }));
  written(dee, (generated) => { generated.resume.summary = 'Office manager with 9 years of scheduling.'; });
  const answer = await approveOne(dee);
  assert.deepEqual([answer.code, answer.body.refused, answer.body.code], [200, true, 'documents_rewriting'], JSON.stringify(answer.body));
  assert.match(answer.body.error, /résumé: years claim not your figure: “9 years” \(your record says 6 years\)/);
  assert.equal(runs(dee).length, 0);
  written(dee, (generated) => { generated.resume.summary = 'Office manager with 6 years of scheduling.'; });
  assert.equal((await approveOne(dee)).body.run?.status, 'approved', 'the person\'s own figure is approved');
});

test('a cover letter dated an earlier day is restamped to today and approved without regeneration', async () => {
  const eli = person('eli-letter');
  fs.writeFileSync(path.join(eli.folder, 'CoverLetter.html'), `<html><body><p class="date">${yesterday()}</p><p>Dear team,</p></body></html>`);
  const answer = await approveOne(eli);
  assert.equal(answer.code, 200, JSON.stringify(answer.body));
  assert.equal(answer.body.run?.status, 'approved');
  assert.equal(runs(eli).length, 1);
  assert.deepEqual(line(eli), [], 'no Generate again queued for an earlier-day cover letter');
  const restamped = fs.readFileSync(path.join(eli.folder, 'CoverLetter.html'), 'utf8');
  assert.equal(restamped.includes(yesterday()), false, 'yesterday date replaced in CoverLetter.html');
});

test('Fill in several\'s own approval passes the same check', async () => {
  const fay = person('fay-batch');
  written(fay, (generated) => { generated.resume.experience[2].span = '2011 to 2015'; });
  const review = await h.call('GET', '/apply-review/7', null, fay.sub);
  const batch = await h.call('POST', '/apply-batch', { jobs: [{ postingId: 7, packetDigest: review.body.packetDigest }], approved: true }, fay.sub);
  assert.equal(batch.code, 200);
  assert.deepEqual(batch.body.refused.map((item) => [item.postingId, item.code]), [[7, 'documents_rewriting']]);
  assert.match(batch.body.refused[0].why, /résumé: dates for Administrative Assistant should read 2012 to 2015/);
  assert.equal(batch.body.queue, null, 'nothing queued');
});

test('a job approved before the check, whose documents do not match, does not start and is written again', async () => {
  const gil = person('gil-old');
  const review = await h.call('GET', '/apply-review/7', null, gil.sub);
  assert.equal((await h.call('POST', '/apply-batch', { jobs: [{ postingId: 7, packetDigest: review.body.packetDigest }], approved: true }, gil.sub)).code, 200);
  written(gil, (generated) => { generated.resume.experience[1].span = 'Jun 2015 to Mar 2020'; });
  const answer = await h.call('POST', '/apply-batch/tick', {}, gil.sub);
  const entry = answer.body.queue.entries[0];
  assert.deepEqual([entry.state, entry.active], ['skipped', false]);
  assert.match(entry.reason, /^Career’s documents did not match your record \(résumé: dates for Operations Coordinator should read Jun 2015 to Mar 2019\)/);
  assert.equal(works.filter((work) => runs(gil).some((run) => run.id === work.task.intentId)).length, 0, 'never started');
  assert.deepEqual(line(gil).map((one) => one.postingId), [7]);
});

test('the check\'s parts: spans as résumés write them, roles listed twice, and the name and email on the résumé', () => {
  const check = require('../lib/career-documents-check.js');
  assert.deepEqual(check.spanOf('Apr 2019 to Present'), { start: { y: 2019, m: 4 }, end: { present: true } });
  assert.deepEqual(check.spanOf('2012–2015'), { start: { y: 2012, m: null }, end: { y: 2015, m: null } });
  assert.deepEqual(check.spanOf('2012-2015'), { start: { y: 2012, m: null }, end: { y: 2015, m: null } });
  const record = { profile: { name: 'Pat Sample', email: 'pat@example.test' }, roles: [{ title: 'Clerk', org: 'Sample Co', start: '2010', end: '2012' },
    { title: 'Lead Clerk', org: 'Sample Co', start: '2012-03', end: null }] };
  assert.deepEqual(check.rolesProblems({ experience: [{ title: 'Clerk', org: 'Sample Co', span: '2010 - 2012' }, { title: 'Lead Clerk', org: 'Sample Co.', span: 'March 2012 – Present' }] }, record), [],
    'the record\'s dates written another way, and an employer spelt with a stop');
  assert.deepEqual(check.rolesProblems({ experience: [{ title: 'Lead Clerk', org: 'Sample Co', span: 'Mar 2012 to Dec 2020' }] }, record), ['résumé: dates for Lead Clerk should read Mar 2012 to Present']);
  assert.deepEqual(check.contactProblems({ profile: { name: 'Pat Sample', email: 'PAT@example.test' } }, record), []);
  assert.deepEqual(check.contactProblems({ profile: { name: 'Pat Sample' } }, record), ['résumé: your name or email is missing']);
  assert.deepEqual(check.contactProblems({ profile: { name: 'Pat Sample', email: 'other@example.test' } }, record), ['résumé: the email on it is not the email in your record']);
});

test('a check that cannot run approves nothing', async () => {
  const hal = person('hal-unchecked'), previous = process.env.JOBHUNTER_PYTHON;
  process.env.JOBHUNTER_PYTHON = path.join(hal.dir, 'no-such-python');
  try {
    const answer = await approveOne(hal);
    assert.deepEqual([answer.code, answer.body.code], [503, 'documents_unchecked']);
    assert.equal(runs(hal).length, 0, 'nothing approved unchecked');
    assert.deepEqual(line(hal), [], 'and nothing written again for it');
  } finally { if (previous === undefined) delete process.env.JOBHUNTER_PYTHON; else process.env.JOBHUNTER_PYTHON = previous; }
});

test('Apply for me\'s approvals pass the same check: a job whose documents do not match is written again once, then left out', async () => {
  const ivy = person('ivy-for-me');
  const store = require('../routes/career-user-store.js'), toolchain = process.env.STORE_CI_TOOLCHAIN || path.join(import.meta.dirname, '../../scripts/toolchain');
  const Database = require(require.resolve('better-sqlite3', { paths: [toolchain] })), corpus = new Database(store.userPaths(ivy.sub).corpusDb);
  corpus.prepare("UPDATE postings_corpus SET remote=1,location='Remote',url=? WHERE id=7").run(LEVER); corpus.close();
  board.updateBoardState(ivy.dir, 7, { favorite: true, savedAt: new Date().toISOString() });
  const page = (await h.call('GET', '/saved-answers', null, ivy.sub)).body;
  assert.equal((await h.call('POST', '/saved-answers', { revision: page.revision, applyForMe: { on: true } }, ivy.sub)).code, 200);
  written(ivy, (generated) => { generated.resume.experience[0].span = 'Apr 2018 to Present'; });
  let answer = await h.call('POST', '/apply-batch/tick', {}, ivy.sub);
  assert.equal(answer.code, 200, JSON.stringify(answer.body));
  assert.equal(answer.body.queue, null, 'not approved');
  assert.deepEqual(line(ivy).map((entry) => entry.postingId), [7], 'written again once');
  rewritten(ivy);
  fs.unlinkSync(path.join(ivy.dir, 'regenerate-queue.json'));
  answer = await h.call('POST', '/apply-batch/tick', {}, ivy.sub);
  assert.equal(answer.body.queue, null, 'still not approved');
  assert.deepEqual(line(ivy), [], 'not written a second time');
  const row = (await h.call('GET', '/didnt-go-through', null, ivy.sub)).body.items.find((item) => item.postingId === 7);
  assert.match(row.what, /^(Not applied: )?Career’s documents did not match your record: résumé: dates for Office Manager should read Apr 2019 to Present\.$/);
});
