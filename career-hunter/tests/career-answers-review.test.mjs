/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                  | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.79.0, Answers to review (design career-self-improving-applications-2026-11-27 part 4) over Career's real routes on made-up people's real stores, the kernel's ticket port stood in as a work record per ticket and the engine's background start running the real drafting module (jobhunter.written_answers) with fixture inference. Proved: a run waiting on a written question card and a run that paused on it (its receipt's card id) list one question with both jobs; Career asks its specialist for a draft only of a written question, never a check or a fact no record holds, never twice at once and never while another run holds the store; the draft says the role it drew on; Approve keeps the answer in Saved answers under the exact id and the other ids its words take, puts the paused job back in Fill in several approved again with that answer in its packet, and says back the card still waiting for the page to answer; the same question at another employer goes back with the saved answer by itself; a plain question and a check take the person's answer (a check is never kept); Skip and Review again; another person's questions never appear and cannot be answered; Answer written questions without my review, off by default, uses ready drafts straight away when on (answered automatically, still listed, with Undo on Saved answers).
 * 2 | maintainer@emeraldcoastsystemsgroup.com | 1.79.3 (Roger's Chainguard Greenhouse run, 2026-11-27): a code card handed in with the waiting cards (one whose id is the kernel's own for its run and words, so only its `ask.code` tells it apart) is never learned as a question, and nothing of it is kept.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.3 (the owner's Answers to review, 2026-11-28; employers renamed): a list of check boxes whose choices the run raised one by one is one question: a job that stopped on Example Data's two lists goes back with every choice answered from a U.S. citizen's record ("None of the above" and "Not applicable" ticked, "None of these apply to me" left), its packet carries each choice under the check box's own id, and the next approval of another job at the same employer answers them before it ever stops, while another employer's job never gets a "none" answered alone. A job whose runs went back twice without the record's answer in their packet (Saved answers filled all 200 places) goes back again, at most four times; one whose run carried it is the person's after two, as before. A saved answer kept in other words settles the question and the next packet carries it under the new question's id. Travel for work saves closed to its choices and answers a first week in the office. Each case fails on 1.80.2.
 * 4 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.4: the three contact standing answers over the real Saved answers route (closed to their choices, kept as sms_consent, contact_consent and whatsapp, removed by blank): a job that paused on a text-message consent, a talent-community question and "Can we contact you on WhatsApp?" lists the first two answered No and WhatsApp as the person's while none is set; set to Yes, Yes and I don't use WhatsApp, the job goes back with Yes, Yes and No in its next packet. Red on 1.80.3.
 * 5 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.7: the three self-identification standing answers over the real Saved answers route (closed to their choices, kept as sexual_orientation, transgender and pronouns, removed by blank): a job that paused on a sexual orientation, a transgender, a pronouns and an LGBT2QIA+ question lists all four as the person's while none is set (1.80.5 answered them "I don't wish to answer" from the record); set, the job goes back with Heterosexual, No, She/her and No in its next packet. Red on 1.80.5. From the sent-answers audit: a written answer approved for one job is not put back by itself with another employer's job waiting on the same question, which lists it as the person's to approve for that job (and goes back with it once approved, the same words kept for both jobs); a plain answer still goes back by itself, twice at most, but a salary figure approved for one job is the person's to answer for another; with no standing answers a paused job's text-message and talent-community consents are the person's, never a No chosen for them. Red on 1.80.5.
 * 6 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.7: Website and GitHub, two open standing answers over the real Saved answers route (kept as website and github in the person's own words, removed by blank): a paused job's Website and GitHub questions are the person's while nothing of theirs names them; set, the packet carries them as links.website and links.github and the job goes back with both answered in its next packet. Red on 1.80.6.
 * 7 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.9: the salary figure the person gave one job is still never given to another job's salary question, now asked as a box that takes only numbers: at an employer that lists no pay range such a box is the person's, while a plain box takes the no-range words (tests/career-apply-salary.test.mjs).
 * 8 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.15 (the quality plan of 2026-11-30, item 1): a job whose newer run stopped on exactly the questions it went back with is never put back on them again, whatever its packet carried: they are the person's for that job (1.80.13 put it back up to four times, as Samsara's job was on 11-30). The case that proved the four put-backs now proves one.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { applyHarness, packageRoot } from './helpers/career-apply-fixture.mjs';

const require = createRequire(import.meta.url);
const uuid = (head, n) => head + '-0000-0000-0000-' + String(n).padStart(12, '0');
const python = process.env.JOBHUNTER_PYTHON || 'python3';
const WRITTEN = 'Tell us about your experience running an office for a growing team.';
const START_Q = 'When can you start?';
const ASKS = (...questions) => `Career asks you in Approvals: ${questions.join(' / ')}. Career types your answer in for you.`;
const DRAFT = 'As Office Manager at Example Freight Co I ran the front office for 40 people. I kept the office running for the whole team every day.';
/** The real drafting module with its one model call answered by a fixture, in the person's store, as the background run would. */
const DRAFT_PY = 'import json,os\nfrom unittest.mock import patch\nfrom jobhunter import enrich, written_answers\n'
  + 'with patch.object(enrich,"complete",return_value=os.environ["FIXTURE_ANSWER"]) as complete:\n'
  + ' result=written_answers.run(os.environ["CH_ANSWER_DRAFTS"])\nprint(json.dumps({**result,"calls":complete.call_count}))';
let h, sync0, kinds, answersLib;
const works = [], rows = new Map(), drafted = [];
let fixture = { answer: DRAFT, evidence: ['R1'] };
before(async () => {
  h = await applyHarness();
  ({ cardId: sync0 } = require('../lib/career-apply-sync.js')); kinds = require('../lib/career-answers-kinds.js'); answersLib = require('../lib/career-apply-answers.js');
  let tickets = 0;
  h.port.createTicket = async (input) => { h.port.created.push(input); return { ticketId: uuid('a7000000', ++tickets) }; };
  h.port.startTicket = async (ticketId, input) => {
    const id = uuid('b7000000', works.length + 1), task = JSON.parse(Buffer.from(input.files[0].bytes).toString('utf8'));
    works.push({ id, ticketId, task }); rows.set(id, { id, ticketId, state: 'queued', executor: 'orbit-apply-v1' });
    return { envelope: { id } };
  };
  h.port.getTicketWork = async (ticketId) => [...rows.values()].filter((row) => row.ticketId === ticketId).map(({ ticketId: _t, ...row }) => ({ ...row }));
  h.engineAsync = ({ sub, dir, paths, extra, args }) => {
    assert.deepEqual(args, ['answers-draft']);
    const out = spawnSync(python, ['-c', DRAFT_PY], { cwd: packageRoot, encoding: 'utf8', timeout: 60000,
      // The launcher's own engine environment (bin/oshal-jobhunter.js buildEngineEnv): the person's store, multi-user mode.
      env: { ...process.env, PYTHONPATH: path.join(packageRoot, 'engine'), JOBHUNTER_MULTIUSER: '1', OSHAL_USER_SUB: sub, JOBHUNTER_DATA: dir, JOBHUNTER_CORPUS_DB: paths.corpusDb,
        JOBHUNTER_USER_DB: paths.userDb, JOBHUNTER_CAREER_DB: path.join(dir, 'career_db.json'), ...extra, FIXTURE_ANSWER: JSON.stringify(fixture) } });
    assert.equal(out.status, 0, out.stderr);
    drafted.push({ request: JSON.parse(extra.CH_ANSWER_DRAFTS), result: JSON.parse(out.stdout.trim().split('\n').at(-1)) });
    return { started: true };
  };
});
after(async () => { await h?.stop(); });

const workOf = (runId) => works.filter((work) => work.task.intentId === runId).at(-1);
const set = (work, patch) => rows.set(work.id, { ...rows.get(work.id), ...patch });
const sync = (sub, runId) => h.call('POST', '/apply-runs/' + runId + '/sync', {}, sub);
const list = (sub) => h.call('GET', '/answers-to-review', null, sub);
const refresh = (sub, cards) => h.call('POST', '/answers-to-review/refresh', cards ? { cards } : {}, sub);
const id = (text, kind) => answersLib.questionId(text, kind);
async function approveRun(sub, postingId) {
  const review = await h.call('GET', '/apply-review/' + postingId, null, sub);
  assert.equal(review.code, 200, JSON.stringify(review.body));
  const runId = (await h.call('POST', '/apply-runs', { postingId, packetDigest: review.body.packetDigest, approved: true }, sub)).body.run.id;
  assert.equal((await h.call('POST', '/apply-runs/' + runId + '/bind', {}, sub)).code, 200);
  assert.equal((await h.call('POST', '/apply-runs/' + runId + '/start', {}, sub)).code, 200);
  return runId;
}
/** A run waiting on its question cards now: the kernel's waiting words. */
async function waiting(sub, postingId, ...questions) {
  const runId = await approveRun(sub, postingId);
  set(workOf(runId), { state: 'running', apply: { attempt: 1, state: 'waiting_for_you', reason: { kind: 'question', text: ASKS(...questions) } } });
  assert.equal((await sync(sub, runId)).body.run.status, 'waiting');
  return runId;
}
/** A run that paused on a question nobody answered: the kernel's accepted answer names the card. */
async function paused(sub, postingId, text, kind = 'textarea') {
  const runId = await approveRun(sub, postingId), work = workOf(runId);
  set(work, { state: 'completed' });
  h.port.accepted.set(work.id, { version: 2, intentId: runId, attempt: 1, requestDigest: work.task.requestDigest, outcome: 'paused',
    data: { reason: 'Paused: Career waited 30 minutes for you to answer its question. Nothing was submitted. Press Go on to start again.',
      questions: [{ text, answer: null, from: '', keep: false, card: sync0(runId, id(text, kind)) }], changes: [], pictures: [], uploads: [], handBacks: [] } });
  assert.equal((await sync(sub, runId)).body.run.status, 'paused');
  return runId;
}
/** A run that paused on several questions nobody answered: [[words, field kind]], each card named on the receipt. */
async function pausedOn(sub, postingId, questions) {
  const runId = await approveRun(sub, postingId), work = workOf(runId);
  set(work, { state: 'completed' });
  h.port.accepted.set(work.id, { version: 2, intentId: runId, attempt: 1, requestDigest: work.task.requestDigest, outcome: 'paused',
    data: { reason: 'Paused: Career waited 30 minutes for you to answer its questions. Nothing was submitted. Press Go on to start again.',
      questions: questions.map(([text, kind]) => ({ text, answer: null, from: '', keep: false, card: sync0(runId, id(text, kind)) })), changes: [], pictures: [], uploads: [], handBacks: [] } });
  assert.equal((await sync(sub, runId)).body.run.status, 'paused');
  return runId;
}
/** The made-up person's standing answers, set on Saved answers as the page sets them. */
async function standing(sub, values) {
  const page = (await h.call('GET', '/saved-answers', null, sub)).body;
  const saved = await h.call('POST', '/saved-answers', { revision: page.revision, standing: values }, sub);
  assert.equal(saved.code, 200, JSON.stringify(saved.body));
}
const card = (runId, text, kind = 'textarea', options = []) => ({ id: sync0(runId, id(text, kind)), run: runId, ask: { question: text, questionId: id(text, kind), options, slot: null } });
const savedAnswers = (dir) => JSON.parse(fs.readFileSync(path.join(dir, 'apply_profile.json'), 'utf8')).answers;
const queued = (dir) => JSON.parse(fs.readFileSync(path.join(dir, 'apply-batch.json'), 'utf8')).entries;
const latestRun = (dir, postingId) => Object.values(JSON.parse(fs.readFileSync(path.join(dir, 'apply-runs.json'), 'utf8')).runs).filter((run) => run.postingId === postingId).sort((a, b) => a.createdAt.localeCompare(b.createdAt)).at(-1);
const input = (dir, run) => JSON.parse(fs.readFileSync(path.join(dir, `apply-${run.id}-1.json`), 'utf8'));

test('one written question waits on two jobs; Career drafts it from the record, and Approve saves it and puts every job back', async () => {
  const dana = h.person('dana-review'); h.job(dana.sub, 8, { company: 'Sample Freight 8' });
  const live = await waiting(dana.sub, 7, WRITTEN), stopped = await paused(dana.sub, 8, WRITTEN);
  const before = (await list(dana.sub)).body;
  assert.deepEqual([before.count, before.jobs, before.auto], [1, 2, false]);
  assert.equal(before.written.length, 1); assert.deepEqual(before.plain, []);
  const question = before.written[0];
  assert.equal(question.text, WRITTEN);
  assert.deepEqual(question.jobs.map((job) => [job.postingId, job.live]).sort(), [[7, true], [8, false]]);
  assert.equal(question.draft.state, 'pending', 'no draft yet');
  assert.equal(h.asyncCalls.length, 0, 'a read asks for nothing');

  const asked = await refresh(dana.sub, [card(live, WRITTEN)]);
  assert.equal(asked.code, 200, JSON.stringify(asked.body));
  assert.equal(drafted.length, 1, 'one background run');
  assert.deepEqual(drafted[0].request.questions.map((item) => item.text), [WRITTEN], 'only the written question is drafted');
  assert.equal(drafted[0].result.calls, 1, 'one model call');
  const shown = asked.body.written[0];
  assert.deepEqual([shown.draft.state, shown.draft.text], ['ready', DRAFT]);
  assert.deepEqual(shown.draft.roles, [{ title: 'Office Manager', org: 'Example Freight Co' }], 'what it was drawn from');
  assert.equal(shown.jobs.find((job) => job.postingId === 7).card, card(live, WRITTEN).id, 'the waiting card is known');
  await refresh(dana.sub);
  assert.equal(drafted.length, 1, 'a ready draft is not asked for again');

  const approved = await h.call('POST', '/answers-to-review/approve', { key: shown.key, value: DRAFT, how: 'approved' }, dana.sub);
  assert.equal(approved.code, 200, JSON.stringify(approved.body));
  assert.deepEqual(approved.body.back, [8], 'the paused job goes back in Fill in several');
  assert.deepEqual(approved.body.answerCards, [{ card: card(live, WRITTEN).id, value: DRAFT, postingId: 7 }], 'the card still waiting is the page’s to answer');
  assert.deepEqual([approved.body.count, approved.body.written.length], [0, 0]);
  const saved = savedAnswers(dana.dir).find((item) => item.key === shown.key);
  assert.equal(saved.value, DRAFT); assert.equal(saved.text, WRITTEN); assert.equal(saved.source, 'review');
  assert.ok([saved.id, ...saved.also].includes(id(WRITTEN, 'textarea')) && [saved.id, ...saved.also].includes(id(WRITTEN, 'text')), 'under the exact id and the other kinds its words take');
  assert.equal(latestRun(dana.dir, 8).id !== stopped, true, 'job 8 holds a new approval');
  assert.deepEqual(Object.values(JSON.parse(fs.readFileSync(path.join(dana.dir, 'apply-runs.json'), 'utf8')).runs).find((run) => run.id === stopped).status, 'stopped');
  assert.deepEqual(queued(dana.dir).map((entry) => [entry.postingId, entry.state]), [[8, 'waiting']]);
  const carried = input(dana.dir, latestRun(dana.dir, 8)).task.answers.find((item) => item.id === id(WRITTEN, 'textarea'));
  assert.deepEqual([carried?.text, carried?.value], [WRITTEN, DRAFT], 'the new approval’s packet carries the answer under the id the run looks up');
  const page = (await h.call('GET', '/saved-answers', null, dana.sub)).body;
  assert.equal(page.answers.find((item) => item.key === shown.key).source, 'review');
  assert.ok(page.undo, 'Undo puts Saved answers back');
});

test('the same written question at another employer is the person\'s to approve again (1.80.7); a plain answer goes back by itself, twice at most', async () => {
  const sam = h.person('sam-reuse'); h.job(sam.sub, 8, { company: 'Sample Freight 8' }); h.job(sam.sub, 9, { company: 'Other Employer 9' });
  await paused(sam.sub, 8, WRITTEN);
  const key = (await refresh(sam.sub)).body.written[0].key, ESSAY = 'I ran the office at Example Freight Co.';
  assert.equal((await h.call('POST', '/answers-to-review/approve', { key, value: ESSAY, how: 'own' }, sam.sub)).code, 200);
  assert.deepEqual(savedAnswers(sam.dir).find((item) => item.key === key).jobs, [8], 'kept with the job he approved it for');
  const other = WRITTEN.replace('.', ' ?').toUpperCase();
  const otherRun = await paused(sam.sub, 9, other, 'text');
  const again = await refresh(sam.sub);
  assert.equal(again.code, 200, JSON.stringify(again.body));
  assert.deepEqual(again.body.back, [], 'never put back with an essay he approved for another job (1.80.5 put it back by itself)');
  const shown = (await list(sam.sub)).body;
  assert.deepEqual(shown.written.map((item) => [item.key, item.jobs.map((job) => job.postingId)]), [[key, [9]]], 'his to approve for that job');
  assert.equal(shown.count, 1);
  assert.equal(latestRun(sam.dir, 9).id, otherRun, 'no new approval of that job carries it');
  assert.equal((await h.call('POST', '/answers-to-review/approve', { key, value: ESSAY, how: 'approved' }, sam.sub)).code, 200);
  assert.deepEqual(savedAnswers(sam.dir).find((item) => item.key === key).jobs, [8, 9], 'the same words approved for both');
  const carried = input(sam.dir, latestRun(sam.dir, 9)).task.answers.find((item) => item.id === id(other, 'text'));
  assert.equal(carried?.value, ESSAY, 'approved, the job goes back with it under that employer\'s own id');
  // A plain answer is no essay: it goes back by itself, and twice at most.
  const PLAIN = 'Do you have a valid driver license?', ann = h.person('ann-reuse'); h.job(ann.sub, 8, { company: 'Sample Freight 8' }); h.job(ann.sub, 9, { company: 'Other Employer 9' });
  await paused(ann.sub, 8, PLAIN, 'text');
  const plainKey = (await refresh(ann.sub)).body.plain[0].key;
  assert.equal((await h.call('POST', '/answers-to-review/approve', { key: plainKey, value: 'Yes', how: 'own' }, ann.sub)).code, 200);
  const otherPlain = PLAIN.replace('?', ' ?').toUpperCase();
  await paused(ann.sub, 9, otherPlain, 'text');
  const plainAgain = await refresh(ann.sub);
  assert.deepEqual([plainAgain.body.back, plainAgain.body.count], [[9], 0], 'the job at the other employer is put back, nothing to type again');
  assert.equal(input(ann.dir, latestRun(ann.dir, 9)).task.answers.find((item) => item.id === id(otherPlain, 'text'))?.value, 'Yes');
  for (let n = 0; n < 2; n += 1) { await paused(ann.sub, 9, otherPlain, 'text'); await refresh(ann.sub); }
  const reopened = (await list(ann.sub)).body;
  assert.equal(reopened.plain.length + reopened.written.length, 1, 'after twice the form still asks: the question is hers again');
  // A salary figure is no default either: approved for one job, another job's salary question is hers to answer (1.80.5 put it back by itself).
  // A box that takes only numbers, at an employer that lists no pay range, stays hers (1.80.9: a plain box takes the no-range words instead).
  const PAY = 'What is your desired salary? (numbers only)', bo = h.person('bo-pay'); h.job(bo.sub, 8, { company: 'Sample Freight 8' }); h.job(bo.sub, 9, { company: 'Other Employer 9' });
  await paused(bo.sub, 8, PAY, 'text');
  const payKey = (await refresh(bo.sub)).body.plain[0].key;
  assert.equal((await h.call('POST', '/answers-to-review/approve', { key: payKey, value: '$150,000', how: 'own' }, bo.sub)).code, 200);
  await paused(bo.sub, 9, PAY.toUpperCase(), 'text');
  const payAgain = await refresh(bo.sub);
  assert.deepEqual([payAgain.body.back, payAgain.body.count], [[], 1], 'never put back with a figure she gave another job');
  assert.deepEqual((await list(bo.sub)).body.plain.map((item) => item.jobs.map((job) => job.postingId)), [[9]]);
});

test('a plain question and a check wait for the person: never drafted, the check never kept', async () => {
  const lee = h.person('lee-plain'); h.job(lee.sub, 8, { company: 'Sample Freight 8' });
  const runId = await paused(lee.sub, 8, 'When can you start?', 'text');
  await waiting(lee.sub, 7, 'What is 3 + 4?', 'Please describe your approach to vendor negotiations.');
  const calls = drafted.length;
  const shown = (await refresh(lee.sub)).body;
  assert.deepEqual(shown.plain.map((item) => [item.text, item.kind]).sort(), [['What is 3 + 4?', 'check'], ['When can you start?', 'plain']]);
  assert.deepEqual(drafted.slice(calls).flatMap((run) => run.request.questions.map((item) => item.text)), ['Please describe your approach to vendor negotiations.'], 'only prose is drafted');
  const start = shown.plain.find((item) => item.kind === 'plain'), check = shown.plain.find((item) => item.kind === 'check');
  assert.equal(start.draft, undefined, 'a plain question has no draft');
  const kept = await h.call('POST', '/answers-to-review/approve', { key: start.key, value: 'Two weeks after an offer.', how: 'own' }, lee.sub);
  assert.deepEqual([kept.code, kept.body.kept, kept.body.back], [200, true, [8]]);
  assert.equal(savedAnswers(lee.dir).find((item) => item.key === start.key).value, 'Two weeks after an offer.');
  assert.notEqual(latestRun(lee.dir, 8).id, runId);
  const sum = await h.call('POST', '/answers-to-review/approve', { key: check.key, value: '7', how: 'own' }, lee.sub);
  assert.deepEqual([sum.code, sum.body.kept], [200, false]);
  assert.equal(savedAnswers(lee.dir).some((item) => item.key === check.key), false, 'a check is never kept for another form');
  assert.equal((await h.call('POST', '/answers-to-review/approve', { key: start.key, value: 'x'.repeat(2001), how: 'own' }, lee.sub)).code, 400);
});

test('Skip sets a question aside and Review again puts it back; another person never sees or answers it', async () => {
  const kim = h.person('kim-skip'), ana = h.person('ana-other');
  const kimRun = await waiting(kim.sub, 7, WRITTEN);
  const key = (await list(kim.sub)).body.written[0].key;
  const skipped = await h.call('POST', '/answers-to-review/skip', { key }, kim.sub);
  assert.deepEqual([skipped.code, skipped.body.count, skipped.body.skipped.map((item) => item.key)], [200, 0, [key]]);
  const back = await h.call('POST', '/answers-to-review/reopen', { key }, kim.sub);
  assert.deepEqual([back.body.count, back.body.written[0].key], [1, key]);
  const theirs = await list(ana.sub);
  assert.deepEqual([theirs.code, theirs.body.count, theirs.body.written, theirs.body.plain], [200, 0, [], []]);
  assert.equal((await h.call('POST', '/answers-to-review/approve', { key, value: 'Not mine.', how: 'own' }, ana.sub)).code, 404);
  assert.equal((await h.call('POST', '/answers-to-review/skip', { key }, ana.sub)).code, 404);
  assert.equal((await refresh(ana.sub, [card(kimRun, WRITTEN)])).body.count, 0, 'a card of another person’s run is not taken');
  assert.equal(fs.existsSync(path.join(ana.dir, 'answers-review.json')), false, 'nothing of his is kept in her store');
  assert.equal((await h.raw('GET', '/answers-to-review', null, null)).status, 401);
  assert.equal(fs.existsSync(path.join(kim.dir, 'answers-review.json')), true);
  assert.equal((await h.call('POST', '/answers-to-review/refresh', { cards: 'no' }, kim.sub)).code, 400);
});

test('Answer written questions without my review: off by default; on, a ready draft is used straight away and still listed', async () => {
  const max = h.person('max-auto'); h.job(max.sub, 8, { company: 'Sample Freight 8' });
  await paused(max.sub, 8, WRITTEN);
  const off = (await refresh(max.sub)).body;
  assert.deepEqual([off.auto, off.written[0].draft.state, off.automatic.length], [false, 'ready', 0], 'off: the draft waits for him');
  assert.ok(!fs.existsSync(path.join(max.dir, 'apply_profile.json')) || !(savedAnswers(max.dir) || []).length, 'nothing saved while it waits');
  const page = (await h.call('GET', '/saved-answers', null, max.sub)).body;
  assert.deepEqual(page.written, { auto: false });
  assert.equal((await h.call('POST', '/saved-answers', { revision: page.revision, written: { auto: 'yes' } }, max.sub)).code, 400);
  const on = await h.call('POST', '/saved-answers', { revision: page.revision, written: { auto: true } }, max.sub);
  assert.deepEqual([on.code, on.body.written], [200, { auto: true }]);
  const used = (await refresh(max.sub)).body;
  assert.deepEqual([used.auto, used.count, used.written.length, used.back], [true, 0, 0, [8]]);
  assert.equal(used.automatic.length, 1); assert.deepEqual([used.automatic[0].answer.how, used.automatic[0].answer.value], ['automatic', DRAFT]);
  assert.deepEqual(used.automatic[0].answer.roles, [{ title: 'Office Manager', org: 'Example Freight Co' }]);
  assert.equal(savedAnswers(max.dir).find((item) => item.key === used.automatic[0].key).source, 'automatic');
  const edited = await h.call('POST', '/answers-to-review/approve', { key: used.automatic[0].key, value: 'I ran the front office at Example Freight Co.', how: 'edited' }, max.sub);
  assert.equal(edited.code, 200, JSON.stringify(edited.body));
  assert.equal(savedAnswers(max.dir).find((item) => item.key === used.automatic[0].key).value, 'I ran the front office at Example Freight Co.', 'a later edit replaces it');
  assert.equal(edited.body.automatic.length, 0, 'once he changed it, it is his answer');
});

test('a draft the record does not support is not kept, and is asked for at most three times', async () => {
  const joe = h.person('joe-unsupported'); h.job(joe.sub, 8, { company: 'Sample Freight 8' });
  await paused(joe.sub, 8, 'Describe how you led a Kubernetes migration.');
  fixture = { answer: 'At Example Freight Co I led our Kubernetes migration for 40 people. It went well for everyone.', evidence: ['R1'] };
  try {
    const first = (await refresh(joe.sub)).body.written[0];
    assert.equal(first.draft.state, 'pending', 'refused once: Career asks again');
    await refresh(joe.sub); await refresh(joe.sub);
    const last = (await refresh(joe.sub)).body.written[0];
    assert.deepEqual([last.draft.state, last.draft.why], ['failed', 'Career’s draft said more than your record supports, so it was not kept.']);
    const runs = drafted.filter((run) => run.request.questions.some((item) => item.text.startsWith('Describe how you led')));
    assert.equal(runs.length, 3, 'three tries, then it is his to write');
  } finally { fixture = { answer: DRAFT, evidence: ['R1'] }; }
});

test('no draft is asked for while another Career run holds the person’s store; the next refresh asks', async () => {
  const pat = h.person('pat-busy'); h.job(pat.sub, 8, { company: 'Sample Freight 8' });
  // A written question the record cannot answer ("Why do you want to work here?" is answered from the job's own letter).
  await paused(pat.sub, 8, 'Describe how you would plan your first month with our team.');
  const runner = require('../routes/career-engine-runner.js'), lease = runner.tryAcquireRun(pat.sub, 'user-store');
  assert.equal(lease.status, 'ok');
  const calls = h.asyncCalls.length;
  try {
    const busy = (await refresh(pat.sub)).body;
    assert.deepEqual([busy.drafting, busy.written[0].draft.state, h.asyncCalls.length], [false, 'pending', calls], 'nothing started beside the other run');
  } finally { runner.releaseRun(lease); }
  const free = (await refresh(pat.sub)).body;
  assert.deepEqual([free.drafting, h.asyncCalls.length], [true, calls + 1]);
});

test('a written question is one that asks for prose; a check, a month card and a fact no record holds are not', () => {
  const written = ['What platform have you built from scratch?',
    'Have you personally owned the architecture or service-boundary decisions for an API that other teams depended on?',
    'Tell us about your experience working in an async/remote environment',
    'Have you helped build a marketplace or self-serve partner integration experience? If so, what part did you own?',
    'When working on a feature, do you proactively seek to understand the business context?', 'Why do you want to work here?', 'Describe a time you resolved a conflict.'];
  for (const text of written) assert.equal(kinds.kindOf(text, []), 'written', text);
  for (const text of ['What is 3 + 4?', 'Please complete the captcha below', 'Type the characters you see']) assert.equal(kinds.kindOf(text, []), 'check', text);
  for (const text of ['When can you start?', 'What is your notice period?', 'What are your salary expectations?', 'Are you legally authorized to work in the United States?',
    'How did you hear about us?', 'LinkedIn Profile', 'Are you willing to relocate?']) assert.equal(kinds.kindOf(text, []), 'plain', text);
  assert.equal(kinds.kindOf('Tell us about your experience running an office.', ['Yes', 'No']), 'plain', 'a question with listed choices is the person’s to choose');
  assert.equal(kinds.kindOf('In which month of 2012 did you start as Administrative Assistant at Northwind Traders?', []), 'month', 'a month card fills the record');
  assert.equal(kinds.key('What platform have you built from scratch?'), kinds.key('WHAT PLATFORM have you built from scratch ?*'), 'the same question at another employer');
  assert.notEqual(kinds.key('What platform have you built from scratch?'), kinds.key('What platform have you used?'));
  assert.deepEqual(kinds.waiting(ASKS('What is 3 + 4?', 'Please describe your approach.')), ['What is 3 + 4?', 'Please describe your approach.']);
  assert.deepEqual(kinds.waiting('Waiting for you to sign in'), []);
});

test('an answer removed from Saved answers is not given again: the question is the person’s again', async () => {
  const eve = h.person('eve-removed'); h.job(eve.sub, 8, { company: 'Sample Freight 8' }); h.job(eve.sub, 9, { company: 'Other Employer 9' });
  await paused(eve.sub, 8, START_Q);
  const key = (await refresh(eve.sub)).body.plain[0].key;
  assert.equal((await h.call('POST', '/answers-to-review/approve', { key, value: 'In two weeks.', how: 'own' }, eve.sub)).code, 200);
  const page = (await h.call('GET', '/saved-answers', null, eve.sub)).body, saved = page.answers.find((item) => item.key === key);
  assert.equal((await h.call('POST', '/saved-answers', { revision: page.revision, remove: saved.id }, eve.sub)).code, 200, 'he removes it');
  await paused(eve.sub, 9, START_Q);
  const again = (await refresh(eve.sub)).body;
  assert.deepEqual([again.back, again.plain.map((item) => item.key)], [[], [key]], 'not put back with the removed answer; his to answer again');
  assert.equal(savedAnswers(eve.dir).some((item) => item.key === key), false, 'and not saved again');
});

const COUNTRY = 'What country are you based in?', RELATIVES = 'Do you have any relatives currently working for Sample Freight 8?', ZIP = 'Zip or postal code';
test('the record settles what it can before the list is shown: answered automatically, and a job with nothing left goes back with the answers', async () => {
  const ivy = h.person('ivy-record'); h.job(ivy.sub, 8, { company: 'Sample Freight 8' }); h.job(ivy.sub, 9, { company: 'Other Employer 9' });
  await standing(ivy.sub, { relativesAtEmployer: 'No' });
  // Job 8 stopped on two questions her record answers and one only she can (a start date); job 9 only on questions it answers.
  const eight = await pausedOn(ivy.sub, 8, [[COUNTRY, 'text'], [RELATIVES, 'radio'], [START_Q, 'text']]);
  await pausedOn(ivy.sub, 9, [[COUNTRY, 'text'], [ZIP, 'text']]);
  const read = (await list(ivy.sub)).body;
  assert.deepEqual(read.plain.map((item) => [item.text, item.jobs.map((job) => job.postingId)]), [[START_Q, [8]]], 'only what nothing in her record answers is open');
  assert.deepEqual([read.count, read.jobs], [1, 1], 'one question holds up one job');
  const auto = new Map(read.automatic.map((item) => [item.text, item]));
  assert.deepEqual([...auto.keys()].sort(), [COUNTRY, RELATIVES, ZIP].sort(), 'what her record answers is answered automatically');
  assert.deepEqual([auto.get(COUNTRY).answer.value, auto.get(COUNTRY).answer.how, auto.get(COUNTRY).answer.source], ['United States', 'record', 'record']);
  assert.deepEqual(auto.get(COUNTRY).jobs.map((job) => job.postingId).sort(), [8, 9]);
  assert.equal(auto.get(RELATIVES).answer.value, 'No', 'from her standing answer Relatives working at the employer');
  assert.equal(auto.get(ZIP).answer.value, '62701', 'from her record’s address');
  assert.equal(latestRun(ivy.dir, 9).status, 'paused', 'a read puts nothing back');

  const done = (await refresh(ivy.sub)).body;
  assert.deepEqual(done.back, [9], 'job 9 goes back in Fill in several; job 8 still waits on her start date');
  assert.deepEqual(queued(ivy.dir).map((entry) => [entry.postingId, entry.state]), [[9, 'waiting']]);
  const packet = input(ivy.dir, latestRun(ivy.dir, 9)).task.answers;
  assert.equal(packet.find((item) => item.id === id(COUNTRY, 'text'))?.value, 'United States', 'the new packet carries the record’s answer under the id the run looks up');
  assert.equal(packet.find((item) => item.id === id(ZIP, 'text'))?.value, '62701');
  assert.equal(latestRun(ivy.dir, 8).id, eight, 'job 8 is not approved again');
  assert.deepEqual([done.count, done.plain.map((item) => item.text)], [1, [START_Q]]);
  assert.ok(done.automatic.some((item) => item.text === ZIP && item.answer.how === 'record'), 'still listed for a later change after its job went back');
  assert.equal((JSON.parse(fs.readFileSync(path.join(ivy.dir, 'apply_profile.json'), 'utf8')).answers || []).length, 0, 'a record answer is never copied into Saved answers');

  // She answers the one question only she could: job 8 goes back too, with the record's answers and hers.
  const start = await h.call('POST', '/answers-to-review/approve', { key: done.plain[0].key, value: 'Two weeks after an offer.', how: 'own' }, ivy.sub);
  assert.deepEqual([start.code, start.body.back], [200, [8]]);
  const eights = input(ivy.dir, latestRun(ivy.dir, 8)).task.answers;
  assert.deepEqual([id(COUNTRY, 'text'), id(RELATIVES, 'radio'), id(START_Q, 'text')].map((one) => eights.find((item) => item.id === one)?.value), ['United States', 'No', 'Two weeks after an offer.']);
});

test('a card still waiting that the record settles is said back for the page; Change answer keeps her own words instead', async () => {
  const roy = h.person('roy-live');
  const runId = await waiting(roy.sub, 7, ZIP);
  const shown = (await refresh(roy.sub, [card(runId, ZIP, 'text')])).body;
  assert.deepEqual(shown.answerCards, [{ card: card(runId, ZIP, 'text').id, value: '62701', postingId: 7 }], 'the page gives the card the record’s answer in his own session');
  assert.deepEqual([shown.count, shown.back], [0, []], 'nothing to type, and a job still on his computer is not approved again');
  const zip = shown.automatic.find((item) => item.text === ZIP);
  const changed = await h.call('POST', '/answers-to-review/approve', { key: zip.key, value: '62702', how: 'edited' }, roy.sub);
  assert.equal(changed.code, 200, JSON.stringify(changed.body));
  assert.equal(savedAnswers(roy.dir).find((item) => item.key === zip.key)?.value, '62702', 'his answer is kept in Saved answers and wins over the record’s');
  assert.equal(changed.body.automatic.some((item) => item.key === zip.key), false, 'once he changed it, it is his answer');
});

test('a job that stops again on the question the record answered is not put back on it again; the question is the person’s', async () => {
  const una = h.person('una-again'); h.job(una.sub, 9, { company: 'Other Employer 9' });
  await pausedOn(una.sub, 9, [[COUNTRY, 'select']]);
  assert.deepEqual((await refresh(una.sub)).body.back, [9]);
  await pausedOn(una.sub, 9, [[COUNTRY, 'select']]);
  const second = (await refresh(una.sub)).body;
  assert.deepEqual(second.back, [], 'its newer run stopped on the same question: never put back on it again (1.80.13 put it back twice)');
  assert.deepEqual(second.plain.map((item) => [item.text, item.jobs.map((job) => job.postingId)]), [[COUNTRY, [9]]], 'it is hers to answer now');
});

test('with no standing answer, relatives and time off stay the person’s; set, they are answered for every employer', async () => {
  const vic = h.person('vic-standing'); h.job(vic.sub, 8, { company: 'Sample Freight 8' });
  const TIME_OFF = 'Do you have more than 3 consecutive days scheduled off in the next 120 days?';
  await pausedOn(vic.sub, 8, [[RELATIVES, 'radio'], [TIME_OFF, 'radio']]);
  const before = (await list(vic.sub)).body;
  assert.deepEqual(before.plain.map((item) => item.text).sort(), [RELATIVES, TIME_OFF].sort(), 'nothing recorded answers them yet');
  const page = (await h.call('GET', '/saved-answers', null, vic.sub)).body;
  assert.deepEqual([page.standing.relativesAtEmployer, page.standing.plannedTimeOff], ['', '']);
  assert.equal((await h.call('POST', '/saved-answers', { revision: page.revision, standing: { plannedTimeOff: 'Maybe' } }, vic.sub)).code, 400, 'closed to Yes and No');
  await standing(vic.sub, { relativesAtEmployer: 'No', plannedTimeOff: 'No' });
  const file = JSON.parse(fs.readFileSync(path.join(vic.dir, 'apply_profile.json'), 'utf8'));
  assert.deepEqual([file.relatives_at_employer, file.planned_time_off], ['No', 'No']);
  const after = (await refresh(vic.sub)).body;
  assert.deepEqual([after.count, after.back], [0, [8]]);
  assert.deepEqual(after.automatic.map((item) => [item.text, item.answer.value]).sort(), [[RELATIVES, 'No'], [TIME_OFF, 'No']].sort());
});

test('a code card is never learned as a question and nothing of it is kept', async () => {
  const cody = h.person('cody-code-card'), runId = await waiting(cody.sub, 7, WRITTEN);
  const words = 'Example Freight Co emailed you a security code. Type it here.', codeId = 'code:' + 'c0'.repeat(32);
  const code = { id: sync0(runId, codeId), run: runId, ask: { question: words, questionId: codeId, options: [], slot: null, code: true } };
  // Its question id in the shape a question's has, so only `code` tells it apart.
  const disguised = { ...card(runId, words), ask: { ...card(runId, words).ask, code: true } };
  const shown = (await refresh(cody.sub, [card(runId, WRITTEN), code, disguised])).body;
  assert.deepEqual(shown.written.map((question) => question.text), [WRITTEN], 'only the question is learned');
  assert.equal(shown.plain.length, 0);
  assert.equal(fs.readFileSync(path.join(cody.dir, 'answers-review.json'), 'utf8').includes('security code'), false, 'nothing of a code card is kept');
});

// ---- Career 1.80.3 ---------------------------------------------------------------------------------------------
const LIST_A = ['Citizen or permanent resident of Cuba, Iran, North Korea, or Syria', 'Ordinarily a resident of Cuba, Iran, North Korea, Syria or the Crimea, Donetsk, Luhansk, Zaporizhzhia, or Kherson regions of Ukraine',
  'Ordinarily a resident of Russia or Belarus and not willing to relocate for a Example Data role', 'None of the above'];
const LIST_B = ['U.S. citizen', 'U.S. non-citizen national', 'U.S. permanent resident (Green Card holder)', 'Individual granted asylum in the U.S.', 'Individual granted refugee status in the U.S.',
  'Individual granted citizenship in a country other than Cuba, Iran, North Korea, or Syria', 'Individual granted permanent residency in a country other than Cuba, Iran, North Korea, or Syria',
  'None of these apply to me', 'Not applicable (i.e., I selected “none of the above” for the prior question)'];
const WORKED = 'Do you currently or have you previously worked for Example Data in the past?';
const answerIn = (answers, text, kind) => answers.find((item) => item.id === id(text, kind))?.value;

test('a list of check boxes is one question: the job goes back with every choice answered, and the next job at that employer is answered before it stops', async () => {
  const kai = h.person('kai-lists');
  // One employer however its boards spell it ("Example Data", "Example Data Inc"): its lists are kept for both.
  h.job(kai.sub, 8, { company: 'Example Data' }); h.job(kai.sub, 9, { company: 'Example Data Inc' }); h.job(kai.sub, 10, { company: 'Other Employer 10' });
  await standing(kai.sub, { citizenship: 'U.S. citizen' });
  await pausedOn(kai.sub, 8, [[WORKED, 'select'], ...[...LIST_A, ...LIST_B].map((text) => [text, 'checkbox'])]);
  const read = (await list(kai.sub)).body;
  assert.deepEqual(read.plain.map((item) => item.text), [], 'nothing is left for her: 1.80.2 left "None of the above" and every status to her');
  const auto = new Map(read.automatic.map((item) => [item.text, item.answer.value]));
  assert.deepEqual(['None of the above', LIST_B.at(-1), 'None of these apply to me', 'U.S. permanent resident (Green Card holder)', LIST_A[2]].map((text) => auto.get(text)), ['Yes', 'Yes', 'No', 'No', 'No']);
  const done = (await refresh(kai.sub)).body;
  assert.deepEqual(done.back, [8], 'the job goes back in Fill in several');
  const packet = input(kai.dir, latestRun(kai.dir, 8)).task.answers;
  assert.deepEqual(['None of the above', LIST_B.at(-1), 'None of these apply to me', 'U.S. non-citizen national', LIST_A[0]].map((text) => answerIn(packet, text, 'checkbox')), ['Yes', 'Yes', 'No', 'No', 'No'],
    'each choice under its check box\'s own id: Yes ticks it, No leaves it');
  const nine = (await h.call('GET', '/apply-review/9', null, kai.sub)).body.answers;
  assert.deepEqual(['None of the above', LIST_B.at(-1), 'None of these apply to me'].map((text) => answerIn(nine, text, 'checkbox')), ['Yes', 'Yes', 'No'], 'the same employer\'s lists, kept for its next job');
  const ten = (await h.call('GET', '/apply-review/10', null, kai.sub)).body.answers;
  assert.deepEqual([answerIn(ten, 'None of the above', 'checkbox'), answerIn(ten, LIST_B.at(-1), 'checkbox')], [undefined, undefined], 'another employer\'s list may differ: no "none" answered alone');
  assert.equal(answerIn(ten, 'U.S. permanent resident (Green Card holder)', 'checkbox'), 'No', 'a status is hers anywhere');
});

test('a job whose newer run stopped on the same questions it went back with is never put back on them again, whatever its packet carried', async () => {
  const lee = h.person('lee-full'); h.job(lee.sub, 9, { company: 'Other Employer 9' });
  // Saved answers fill every one of a packet's 200 places, so the record's answer to the question never reaches the run.
  const file = path.join(lee.dir, 'apply_profile.json'), own = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  own.answers = Array.from({ length: 200 }, (_, n) => ({ id: id(`Sample question number ${n}?`, 'text'), text: `Sample question number ${n}?`, value: 'Yes', source: 'card', savedAt: '2026-11-20T00:00:00Z' }));
  fs.writeFileSync(file, JSON.stringify(own));
  const backs = [];
  for (let round = 0; round < 5; round += 1) {
    await pausedOn(lee.sub, 9, [[COUNTRY, 'select']]);
    backs.push((await refresh(lee.sub)).body.back);
  }
  assert.equal(answerIn(input(lee.dir, latestRun(lee.dir, 9)).task.answers, COUNTRY, 'select'), undefined, 'the packet had no room for it');
  assert.deepEqual(backs, [[9], [], [], [], []], 'once: its next run stopped on the same question (1.80.13 put it back four times)');
  assert.deepEqual((await list(lee.sub)).body.plain.map((item) => item.text), [COUNTRY], 'the question is hers for that job');
});

test('a saved answer kept in other words settles the question, and the next packet carries it under the new question\'s id', async () => {
  const mae = h.person('mae-words'); h.job(mae.sub, 9, { company: 'Other Employer 9' });
  const kept = 'Are you currently authorized to work in the United States?', asked = 'Are you authorized to work in the U.S.?';
  answersLib.keep(mae.dir, [{ id: 'apply-' + 'e'.repeat(32), questionId: id(kept, 'radio'), question: kept, value: 'Yes', answeredAt: '2026-11-21T09:00:00Z' }]);
  await pausedOn(mae.sub, 9, [[asked, 'select'], ['Are you available to work Eastern Time hours?', 'select']]);
  const read = (await list(mae.sub)).body;
  const auto = read.automatic.find((item) => item.text === asked);
  assert.deepEqual([auto?.answer.value, auto?.answer.source], ['Yes', 'saved'], 'the same question in other words (1.80.2 left it to her)');
  assert.deepEqual(read.plain.map((item) => item.text), ['Are you available to work Eastern Time hours?'], 'a different question keeps waiting');
  const settle = require('../lib/career-answers-settle.js');
  assert.equal(settle.sameWords('Are you available to work Pacific Standard Time (PST) hours?', 'Are you available to work Eastern Standard Time (EST) hours?'), false);
  assert.equal(settle.sameWords('Are you legally authorized to work in the USA?', 'Are you authorized to work in the United States?'), true);
  answersLib.keep(mae.dir, [{ id: 'apply-' + 'd'.repeat(32), questionId: id('Are you available to work Eastern Time hours?', 'select'), question: 'Are you available to work Eastern Time hours?', value: 'Yes', answeredAt: '2026-11-21T09:00:00Z' }]);
  const done = (await refresh(mae.sub)).body;
  assert.deepEqual(done.back, [9]);
  assert.equal(answerIn(input(mae.dir, latestRun(mae.dir, 9)).task.answers, asked, 'select'), 'Yes', 'carried under the id the run looks this question up by');
});

test('Travel for work: closed to its choices, and a first week in the office is answered from it', async () => {
  const ned = h.person('ned-travel'); h.job(ned.sub, 9, { company: 'Other Employer 9' });
  const FIRST_WEEK = 'Travel Expectation: We ask our new hires to join us in person for their first week in our NYC office to receive equipment and complete their I-9 verification. Travel expenses will be covered by Other Employer 9.';
  await pausedOn(ned.sub, 9, [[FIRST_WEEK, 'select']]);
  assert.deepEqual((await list(ned.sub)).body.plain.map((item) => item.text), [FIRST_WEEK], 'no Travel for work answer: his');
  const page = (await h.call('GET', '/saved-answers', null, ned.sub)).body;
  assert.equal(page.standing.travel, '');
  assert.equal((await h.call('POST', '/saved-answers', { revision: page.revision, standing: { travel: 'Sometimes' } }, ned.sub)).code, 400, 'closed to its choices');
  await standing(ned.sub, { travel: 'Up to 25%' });
  assert.equal(JSON.parse(fs.readFileSync(path.join(ned.dir, 'apply_profile.json'), 'utf8')).travel_for_work, 'Up to 25%');
  const after = (await refresh(ned.sub)).body;
  assert.deepEqual([after.back, after.automatic.find((item) => item.text === FIRST_WEEK)?.answer.value], [[9], 'Yes']);
});

test('contact consents: three standing answers closed to their choices; set, a job\'s text-message, talent-community and WhatsApp questions are answered from them', async () => {
  const ora = h.person('ora-consent'); h.job(ora.sub, 9, { company: 'Other Employer 9' });
  const SMS = 'I agree to receive text messages about my application', TALENT = 'Would you like to join our talent community for future opportunities?', WHATSAPP = 'Can we contact you on WhatsApp?';
  await pausedOn(ora.sub, 9, [[SMS, 'checkbox'], [TALENT, 'radio'], [WHATSAPP, 'radio']]);
  const before = (await list(ora.sub)).body;
  assert.deepEqual(before.automatic, [], 'no standing answers: nothing is chosen for her (1.80.5 chose No for both consents)');
  assert.deepEqual(before.plain.map((item) => item.text).sort(), [SMS, TALENT, WHATSAPP].sort(), 'each is hers, WhatsApp as before');
  const page = (await h.call('GET', '/saved-answers', null, ora.sub)).body;
  assert.deepEqual([page.standing.smsConsent, page.standing.contactConsent, page.standing.whatsapp], ['', '', '']);
  for (const values of [{ smsConsent: 'Maybe' }, { contactConsent: 'Sometimes' }, { whatsapp: 'No' }]) {
    const refused = await h.call('POST', '/saved-answers', { revision: page.revision, standing: values }, ora.sub);
    assert.equal(refused.code, 400, JSON.stringify(values) + ' is closed to its choices');
  }
  await standing(ora.sub, { smsConsent: 'Yes', contactConsent: 'Yes', whatsapp: "I don't use WhatsApp" });
  const file = JSON.parse(fs.readFileSync(path.join(ora.dir, 'apply_profile.json'), 'utf8'));
  assert.deepEqual([file.sms_consent, file.contact_consent, file.whatsapp], ['Yes', 'Yes', "I don't use WhatsApp"]);
  const after = (await refresh(ora.sub)).body;
  assert.deepEqual([after.count, after.back], [0, [9]]);
  assert.deepEqual(after.automatic.map((item) => [item.text, item.answer.value]).sort(), [[SMS, 'Yes'], [TALENT, 'Yes'], [WHATSAPP, 'No']].sort());
  const packet = input(ora.dir, latestRun(ora.dir, 9)).task.answers;
  assert.deepEqual([answerIn(packet, SMS, 'checkbox'), answerIn(packet, TALENT, 'radio'), answerIn(packet, WHATSAPP, 'radio')], ['Yes', 'Yes', 'No'], 'the next run carries them');
  await standing(ora.sub, { smsConsent: '', contactConsent: '', whatsapp: '' });
  assert.deepEqual(['sms_consent', 'contact_consent', 'whatsapp'].map((key) => key in JSON.parse(fs.readFileSync(path.join(ora.dir, 'apply_profile.json'), 'utf8'))), [false, false, false], 'blank removes them');
});

test('1.80.7 self-identification: a job paused on sexual orientation, transgender, pronouns and LGBTQ+ questions lists them as the person\'s while no standing answer says; set, it goes back answered from them', async () => {
  const wren = h.person('wren-selfid'); h.job(wren.sub, 9, { company: 'Other Employer 9' });
  const ORIENT = 'What sexual orientation do you most closely identify with?', TRANS = 'Are you a person of transgender experience?';
  const PRONOUNS = 'What pronouns would you like our team to use when addressing you?', LGBTQ = 'Do you identify as a member of the LGBT2QIA+ community?';
  await pausedOn(wren.sub, 9, [[ORIENT, 'select'], [TRANS, 'radio'], [PRONOUNS, 'select'], [LGBTQ, 'radio']]);
  const before = (await list(wren.sub)).body;
  assert.deepEqual(before.automatic.map((item) => [item.text, item.answer?.value]), [], 'nothing is answered for her (1.80.5 answered all four "I don\'t wish to answer")');
  assert.deepEqual(before.plain.map((item) => item.text).sort(), [ORIENT, TRANS, PRONOUNS, LGBTQ].sort(), 'each is hers to answer');
  const page = (await h.call('GET', '/saved-answers', null, wren.sub)).body;
  assert.deepEqual([page.standing.sexualOrientation, page.standing.transgender, page.standing.pronouns], ['', '', '']);
  for (const values of [{ sexualOrientation: 'Straight' }, { transgender: 'Maybe' }, { pronouns: 'Ze/zir' }]) {
    const refused = await h.call('POST', '/saved-answers', { revision: page.revision, standing: values }, wren.sub);
    assert.equal(refused.code, 400, JSON.stringify(values) + ' is closed to its choices');
  }
  await standing(wren.sub, { sexualOrientation: 'Heterosexual/Straight', transgender: 'No', pronouns: 'She/her' });
  const file = JSON.parse(fs.readFileSync(path.join(wren.dir, 'apply_profile.json'), 'utf8'));
  assert.deepEqual([file.sexual_orientation, file.transgender, file.pronouns], ['Heterosexual/Straight', 'No', 'She/her']);
  const after = (await refresh(wren.sub)).body;
  assert.deepEqual([after.count, after.back], [0, [9]]);
  assert.deepEqual(after.automatic.map((item) => [item.text, item.answer.value]).sort(), [[ORIENT, 'Heterosexual'], [TRANS, 'No'], [PRONOUNS, 'She/her'], [LGBTQ, 'No']].sort());
  const packet = input(wren.dir, latestRun(wren.dir, 9)).task.answers;
  assert.deepEqual([answerIn(packet, ORIENT, 'select'), answerIn(packet, TRANS, 'radio'), answerIn(packet, PRONOUNS, 'select'), answerIn(packet, LGBTQ, 'radio')],
    ['Heterosexual', 'No', 'She/her', 'No'], 'the next run carries them');
  await standing(wren.sub, { sexualOrientation: '', transgender: '', pronouns: '' });
  assert.deepEqual(['sexual_orientation', 'transgender', 'pronouns'].map((key) => key in JSON.parse(fs.readFileSync(path.join(wren.dir, 'apply_profile.json'), 'utf8'))), [false, false, false], 'blank removes them');
});

test('1.80.7 Website and GitHub: open standing answers in the person\'s own words; a paused job\'s Website and GitHub questions are theirs while blank, and answered from them once set', async () => {
  const kim = h.person('kim-links'); h.job(kim.sub, 9, { company: 'Other Employer 9' });
  const SITE = 'Website', HUB = 'GitHub profile';
  await pausedOn(kim.sub, 9, [[SITE, 'text'], [HUB, 'text']]);
  const before = (await list(kim.sub)).body;
  assert.deepEqual(before.plain.map((item) => item.text).sort(), [HUB, SITE].sort(), 'nothing of hers names them: hers to give');
  const page = (await h.call('GET', '/saved-answers', null, kim.sub)).body;
  assert.deepEqual([page.standing.website, page.standing.github], ['', '']);
  await standing(kim.sub, { website: 'kim.example.test', github: 'https://github.com/kim-example' });
  const file = JSON.parse(fs.readFileSync(path.join(kim.dir, 'apply_profile.json'), 'utf8'));
  assert.deepEqual([file.website, file.github], ['kim.example.test', 'https://github.com/kim-example'], 'kept in her own words');
  const facts = Object.fromEntries((await h.call('GET', '/apply-review/9', null, kim.sub)).body.facts.map((f) => [f.slot, f.value]));
  assert.deepEqual([facts['links.website'], facts['links.github']], ['kim.example.test', 'https://github.com/kim-example'], 'the facts a site\'s rules type');
  const after = (await refresh(kim.sub)).body;
  assert.deepEqual([after.count, after.back], [0, [9]]);
  assert.deepEqual(after.automatic.map((item) => [item.text, item.answer.value]).sort(), [[HUB, 'https://github.com/kim-example'], [SITE, 'kim.example.test']].sort());
  const packet = input(kim.dir, latestRun(kim.dir, 9)).task.answers;
  assert.deepEqual([answerIn(packet, SITE, 'text'), answerIn(packet, HUB, 'text')], ['kim.example.test', 'https://github.com/kim-example'], 'the next run carries them');
  await standing(kim.sub, { website: '', github: '' });
  assert.deepEqual(['website', 'github'].map((key) => key in JSON.parse(fs.readFileSync(path.join(kim.dir, 'apply_profile.json'), 'utf8'))), [false, false], 'blank removes them');
  const blank = Object.fromEntries((await h.call('GET', '/apply-review/9', null, kim.sub)).body.facts.map((f) => [f.slot, f.value]));
  assert.equal('links.website' in blank || 'links.github' in blank, false, 'and no fact is left');
});

