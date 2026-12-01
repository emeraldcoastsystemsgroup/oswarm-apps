/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                  | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.17 (the quality plan of 2026-11-30, item 4, AI question analysis), on made-up people with the model stood in. The code's checks over every reading (lib/career-answers-analysis.js): a quote that is not words of the record is refused, an answer that does not fit its box or list is refused, a decline or filler is refused, a reading of a record that changed since is not used, and the never-lists hold however the model answered (a check, self-identification even with a standing answer, pay, consents, other people, an employer's own relationships, legal history, a preference, a follow-up, a history box, anything the record's rules leave to the person) and cost no model call. Direct is the code's finding: one of his own answers states it, whatever the model called it; a reading of his record is only an inference, which never answers a form. Years questions are read by code from his roles. Over Career's real routes with the real engine (jobhunter/answer_analysis.py, its one model call a fixture): a refresh asks the specialist in the background with his record and the question's context, never while another run holds his store, a question once and at most six a pass; the inference is a one-press draft on Answers to review and is typed only after he approves it, then from Saved answers; a direct answer is answered automatically with the words it came from and carried by the next packet; an approval asks about the question bank's questions, never while Applications paused is on. Every behaviour case is red on 1.80.15, which has no reading of the record.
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
const python = process.env.JOBHUNTER_PYTHON || 'python3';
const uuid = (head, n) => head + '-0000-0000-0000-' + String(n).padStart(12, '0');
const YES_NO = ['Yes', 'No'];
const IMMIGRATION = 'Do you currently have an active immigration case (ex H-1B extension, green card)?';
const HUBS_KEPT = 'Do you live within 45 miles of one of Acme Data\'s Tech talent hubs in the US?';
const HUBS = 'Do you live within 45 miles of one of Acme Data\'s Product & Data AI talent hubs in the US?';
const STATUS = 'U.S. Work Authorization Status';
const RECORD = { profile: { name: 'Rowan Example', email: 'rowan@example.test', application_contact: { city: 'Springfield', state: 'Illinois', country: 'United States' } },
  roles: [{ title: 'Platform Engineer', org: 'Example Freight Co', start: '2019-04', end: null, deliverables: ['Built the shipment API on AWS and GCP for four teams.'], skills: ['Python', 'AWS'] },
    { title: 'Operations Coordinator', org: 'Sample Logistics LLC', start: '2015-06', end: '2019-03', deliverables: ['Scheduled 300 deliveries a week.'] }],
  education: [{ school: 'Example State University', degree: 'BS', field: 'Computer Science', start: 2011, end: 2015 }], certifications: ['Example Cloud Practitioner'],
  skills: { core: { items: ['Python', 'AWS', 'API design'] } },
  years_by_skill: [{ skill: 'Python', years: 4 }] };
/** The real reading engine with its one model call answered by the fixture this case set, in the person's store, as the background run would. */
const ENGINE_PY = 'import json,os\nfrom unittest.mock import patch\nfrom jobhunter import enrich, answer_analysis\n'
  + 'replies=json.loads(os.environ["FIXTURE_REPLIES"])\n'
  + 'with patch.object(enrich,"complete",side_effect=[json.dumps(reply) for reply in replies]) as complete:\n'
  + ' result=answer_analysis.run(os.environ["CH_ANSWER_ANALYSIS"])\nprint(json.dumps({**result,"calls":complete.call_count}))';
let h, analysis, settle, answersLib, kinds, recordPerson, written, questionBank, cardOf, meaning;
const works = [], rows = new Map(), asked = [];
/** What the model answers this case: a function of the request (its lines), one reply a question. */
let replies = () => [];
before(async () => {
  h = await applyHarness();
  analysis = require('../lib/career-answers-analysis.js'); settle = require('../lib/career-answers-settle.js'); answersLib = require('../lib/career-apply-answers.js');
  kinds = require('../lib/career-answers-kinds.js'); recordPerson = require('../lib/career-apply-record-person.js'); written = require('../lib/career-apply-written.js');
  questionBank = require('../lib/career-apply-question-bank.js'); meaning = require('../lib/career-answers-meaning.js'); ({ cardId: cardOf } = require('../lib/career-apply-sync.js'));
  let tickets = 0;
  h.port.createTicket = async (input) => { h.port.created.push(input); return { ticketId: uuid('a8000000', ++tickets) }; };
  h.port.startTicket = async (ticketId, input) => {
    const id = uuid('b8000000', works.length + 1), task = JSON.parse(Buffer.from(input.files[0].bytes).toString('utf8'));
    works.push({ id, ticketId, task }); rows.set(id, { id, ticketId, state: 'queued', executor: 'orbit-apply-v1' });
    return { envelope: { id } };
  };
  h.port.getTicketWork = async (ticketId) => [...rows.values()].filter((row) => row.ticketId === ticketId).map(({ ticketId: _t, ...row }) => ({ ...row }));
  h.engineAsync = ({ sub, dir, paths, extra, args }) => {
    if (args[0] !== 'answers-analyse') { asked.push({ args }); return { started: true }; }
    const request = JSON.parse(extra.CH_ANSWER_ANALYSIS), out = spawnSync(python, ['-c', ENGINE_PY], { cwd: packageRoot, encoding: 'utf8', timeout: 60000,
      // The launcher's own engine environment (bin/oshal-jobhunter.js): the person's store, multi-user mode.
      env: { ...process.env, PYTHONPATH: path.join(packageRoot, 'engine'), JOBHUNTER_MULTIUSER: '1', OSHAL_USER_SUB: sub, JOBHUNTER_DATA: dir, JOBHUNTER_CORPUS_DB: paths.corpusDb,
        JOBHUNTER_USER_DB: paths.userDb, JOBHUNTER_CAREER_DB: path.join(dir, 'career_db.json'), ...extra, FIXTURE_REPLIES: JSON.stringify(replies(request)) } });
    assert.equal(out.status, 0, out.stderr);
    asked.push({ args, request, result: JSON.parse(out.stdout.trim().split('\n').at(-1)) });
    return { started: true };
  };
});
after(async () => { await h?.stop(); });

test('the reading engine holds every model answer to its shape and its quotes to the record (tests/career-answers-analysis-contract.py)', () => {
  const out = spawnSync(python, [path.join(packageRoot, 'tests', 'career-answers-analysis-contract.py')], { encoding: 'utf8', timeout: 60000 });
  assert.equal(out.status, 0, out.stderr);
  const result = JSON.parse(out.stdout.trim().split('\n').at(-1));
  assert.deepEqual(result.failed, []);
  assert.equal(result.checks, 43);
});

test('the launcher maps answers-analyse to jobhunter.answer_analysis.run with the request in CH_ANSWER_ANALYSIS', async () => {
  const Module = (await import('node:module')).default, binPath = path.join(packageRoot, 'bin/oshal-jobhunter.js'), cli = new Module(binPath);
  cli.filename = binPath; cli.paths = Module._nodeModulePaths(path.dirname(binPath));
  cli._compile(fs.readFileSync(binPath, 'utf8') + '\nmodule.exports.mapping=engineRuns;', binPath);
  const runs = cli.exports.mapping('answers-analyse', []);
  assert.equal(runs.length, 1);
  assert.match(runs[0][1], /from jobhunter\.answer_analysis import run\n/);
  assert.match(runs[0][1], /run\(os\.environ\.get\("CH_ANSWER_ANALYSIS",""\)\)/);
});

// ── The code's checks, on a made-up person's store ───────────────────────────────────────────────────────────────
/** A made-up person's own store: their record and Saved answers (citizen, no sponsorship, one answer kept at Acme Data). */
function store(more = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'career-reading-'));
  fs.writeFileSync(path.join(dir, 'career_db.json'), JSON.stringify({ ...RECORD, ...more }));
  fs.writeFileSync(path.join(dir, 'apply_profile.json'), JSON.stringify({ citizenship: 'U.S. citizen', requires_sponsorship: 'No', work_authorization: 'Yes', gender: 'Male',
    answers: [{ id: answersLib.questionId(HUBS_KEPT, 'radio'), text: HUBS_KEPT, value: 'No', source: 'card', employers: ['acme data'] }] }));
  return dir;
}
/** The person view for one job at `company`. */
function personOf(dir, company = 'Acme Data') {
  const saved = answersLib.read(dir), careerDb = JSON.parse(fs.readFileSync(path.join(dir, 'career_db.json'), 'utf8'));
  return recordPerson.view({ profile: { city: 'Springfield', state: 'Illinois', country: 'United States' }, standing: saved.standing, saved: written.forJob(saved, 31, company),
    attest: saved.attest, careerDb, cover: null, posting: { id: 31, company, title: 'Engineer', location: 'Remote', remote: 1 }, home: { near: 'Springfield, IL', radiusMiles: 50, includeRemote: true },
    today: '2026-11-30' });
}
/** His record as the reading sees it for one job. */
const linesFor = (dir, person) => analysis.reader(dir).lines(person);
/** The line holding these words. */
const lineWith = (lines, words) => [...lines.all.values()].find((line) => line.text.includes(words));
/** Keep what the engine would write for one question at Acme Data (answer-analysis.json, only the engine writes it). */
function engineWrote(dir, text, result, employer = 'Acme Data') {
  const file = path.join(dir, analysis.RESULTS), kept = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { version: 1, results: {} };
  kept.results[analysis.keyOf(text, employer)] = { request: 'request-0001', at: new Date().toISOString(), ...result };
  fs.writeFileSync(file, JSON.stringify(kept));
}

test('a quote that is not words of his record, an answer that does not fit, a filler and a stale reading are all refused', () => {
  const dir = store(), person = personOf(dir), lines = linesFor(dir, person), citizen = lineWith(lines, 'Citizenship: U.S. citizen');
  const good = { basis: 'inference', answer: 'No', quotes: [{ line: citizen.id, text: 'Citizenship: U.S. citizen' }], reasoning: 'A U.S. citizen has no immigration case.', digest: lines.digest };
  const read = (result, question = { text: IMMIGRATION, options: YES_NO }) => analysis.checked(result, question, lines, 'Acme Data', person);
  assert.deepEqual(read(good)?.basis, 'inference', 'the reading with a quote of his record is an inference');
  assert.deepEqual(read(good).evidence, [{ line: citizen.id, text: 'Citizenship: U.S. citizen', from: citizen.text }]);
  assert.equal(read({ ...good, quotes: [{ line: citizen.id, text: 'Citizenship: Canadian citizen' }] }), null, 'a quote that is not words of his record is refused');
  assert.equal(read({ ...good, quotes: [] }), null, 'no quote, no reading');
  assert.equal(read({ ...good, answer: 'Maybe' }), null, 'an answer outside the list is refused');
  assert.equal(read({ ...good, answer: 'Yes' }, { text: STATUS, options: [] }), null, 'a status heading never takes a bare Yes (1.80.14 shapes)');
  assert.equal(read({ ...good, answer: 'U.S. Citizen', quotes: [{ line: citizen.id, text: 'U.S. citizen' }] }, { text: STATUS, options: [] })?.value, 'U.S. Citizen', 'it takes the status');
  assert.equal(read({ ...good, answer: 'I build agents every day. I also review their output.' }, { text: IMMIGRATION, options: [] }), null, 'never prose: that is Career’s essay drafts’');
  for (const filler of ['N/A', 'None', 'Prefer not to say', 'Unknown', 'none (a box he types in)'])
    assert.equal(read({ ...good, answer: filler }, { text: IMMIGRATION, options: [] }), null, 'never a decline or a filler: ' + filler);
  assert.equal(read({ ...good, digest: 'e'.repeat(64) }), null, 'a reading of a record that changed since is not used');
  assert.equal(read({ ...good, reasoning: '' }), null, 'an inference says how it was read');
  engineWrote(dir, IMMIGRATION, good);
  const reading = analysis.reader(dir);
  assert.equal(reading.inference({ text: IMMIGRATION, options: YES_NO }, person)?.value, 'No', 'kept, the reader gives the inference');
  assert.equal(reading.direct({ text: IMMIGRATION, options: YES_NO }, person), null, 'and never as a direct answer');
  fs.writeFileSync(path.join(dir, 'career_db.json'), JSON.stringify({ ...RECORD, roles: RECORD.roles.slice(1) }));
  assert.equal(analysis.reader(dir).inference({ text: IMMIGRATION, options: YES_NO }, personOf(dir)), null, 'his record changed: the reading is not used until it is read again');
});

test('the never-lists hold whatever the model answered, and cost no model call', () => {
  const dir = store(), person = personOf(dir), lines = linesFor(dir, person), citizen = lineWith(lines, 'Citizenship: U.S. citizen');
  const never = { 'What did you get when you cracked the code?': 'a check', 'What is your gender?': 'self-identification', 'What are your salary expectations?': 'pay',
    'What is your current base salary?': 'pay', 'Interview Recording Consent': 'consent', 'Can you keep your camera on for the whole interview?': 'consent',
    'Is anyone in your immediate family a government official?': 'other people', 'Were you referred to this position by a senior leader?': 'other people',
    'Is your current employer a customer of Acme Data?': 'relationships of organizations', 'Have you ever been suspended or debarred from a government contract?': 'legal history',
    'What is your preferred programming language for interviews?': 'a preference', 'If Other, please explain:': 'a follow-up', 'Start date year': 'a history box',
    'When can you start?': 'a fact no record holds' };
  for (const [text, why] of Object.entries(never)) {
    assert.equal(analysis.never({ text, options: [] }, person), why, text);
    engineWrote(dir, text, { basis: 'direct', answer: 'No', quotes: [{ line: citizen.id, text: 'Citizenship: U.S. citizen' }], reasoning: 'The model said so.', digest: lines.digest });
    const reading = analysis.reader(dir);
    assert.equal(reading.direct({ text, options: [] }, person), null, 'never answered: ' + text);
    assert.equal(reading.inference({ text, options: [] }, person), null, 'never a draft: ' + text);
  }
  assert.equal(analysis.unasked(Object.keys(never).map((text) => ({ question: { text, options: [] }, person, job: { postingId: 31 } })), dir).length, 0, 'none is sent to the model');
  // A self-identification question his standing answer settles is the record's rules', never the model's.
  assert.equal(analysis.never({ text: 'Gender', options: ['Male', 'Female'] }, person), 'self-identification');
  assert.equal(analysis.never({ text: 'Nickname', options: [] }, person), 'the record’s rules leave it to you', 'what the rules refuse is the person’s');
  assert.equal(analysis.never({ text: 'Which office location(s) are you interested in?', options: [] }, person), '', 'where he works is his Matching area’s, not a preference only he states');
});

test('direct is the code’s finding: his own answer states it; anything else read from his record is only an inference', () => {
  const dir = store(), person = personOf(dir), lines = linesFor(dir, person);
  const kept = lineWith(lines, 'Tech talent hubs'), citizen = lineWith(lines, 'Citizenship: U.S. citizen');
  assert.equal(kept.id[0], 'E', 'an answer he kept at Acme Data is one of Acme Data’s lines');
  const hub = { basis: 'inference', answer: 'No', quotes: [{ line: kept.id, text: kept.text }], reasoning: 'He answered the same question for Acme Data.', digest: lines.digest };
  assert.equal(analysis.checked(hub, { text: HUBS, options: YES_NO }, lines, 'Acme Data', person)?.basis, 'direct', 'his own answer to the same question, whatever the model called it');
  assert.equal(analysis.checked({ ...hub, answer: 'Yes' }, { text: HUBS, options: YES_NO }, lines, 'Acme Data', person)?.basis, 'inference', 'another value is no statement of his');
  assert.equal(analysis.checked({ ...hub, basis: 'direct' }, { text: 'Do you live within 30 miles of one of Acme Data\'s talent hubs?', options: YES_NO }, lines, 'Acme Data', person)?.basis,
    'inference', 'other numbers are another question');
  const citizenOnly = { basis: 'direct', answer: 'No', quotes: [{ line: citizen.id, text: 'Citizenship: U.S. citizen' }], reasoning: 'A U.S. citizen has no immigration case.', digest: lines.digest };
  assert.equal(analysis.checked(citizenOnly, { text: IMMIGRATION, options: YES_NO }, lines, 'Acme Data', person)?.basis, 'inference', 'a reading of his record is an inference, though the model said direct');
  engineWrote(dir, HUBS, hub);
  const found = settle.settle({ key: null, text: HUBS, options: YES_NO, ids: [], kind: 'plain' }, person, [], null, { employer: 'Acme Data', reading: analysis.reader(dir) });
  assert.deepEqual([found?.value, found?.rule, found?.source], ['No', analysis.RULE, 'record'], 'the settle chain answers it, last, with the rule analysis-direct');
  assert.match(found.why, /Career read this in your record: “He answered No to the question \[Do you live within 45 miles/, 'with the words it came from');
  assert.equal(settle.settle({ key: null, text: HUBS, options: YES_NO, ids: [], kind: 'plain' }, personOf(dir, 'Other Co'), [], null, { employer: 'Other Co', reading: analysis.reader(dir) }), null,
    'never at another employer: the reading is Acme Data’s');
});

test('a years question is read by code from his roles: his own figure is direct, the roles naming it an inference with the arithmetic', () => {
  const dir = store(), person = personOf(dir), reading = analysis.reader(dir);
  assert.deepEqual(analysis.yearsTerms('How many years of experience do you have with public cloud (AWS, Azure, GCP)?'), [['public cloud', 'aws', 'azure', 'gcp']]);
  assert.deepEqual(analysis.yearsTerms('How many years of Support Engineering experience do you have specifically working with B2B SaaS products?'), [['support engineering'], ['b2b saas']]);
  assert.equal(reading.direct({ text: 'How many years of Python experience do you have?', options: [] }, person)?.value, '4', 'his own figure for Python');
  assert.equal(reading.direct({ text: 'How many years of Python experience do you have?', options: ['0-2 years', '3-5 years', '6+ years'] }, person)?.value, '3-5 years', 'in the list’s own range');
  assert.equal(reading.direct({ text: 'How many years of Java and Python experience do you have?', options: [] }, person), null, 'never for a question about more than that skill');
  const aws = reading.inference({ text: 'How many years of experience do you have with public cloud (AWS, Azure, GCP)?', options: [] }, person);
  assert.equal(aws?.value, '7', 'the role naming AWS and GCP, 2019-04 to 2026-11: 7 years 8 months');
  assert.match(aws.reasoning, /Roles naming public cloud or aws or azure or gcp: Role 1 \(2019-04 to present\); together 7 years 8 months/);
  assert.equal(aws.evidence.length, 1, 'with that role as its evidence');
  assert.equal(reading.inference({ text: 'How many years of experience do you have with public cloud (AWS, Azure, GCP)?', options: ['0-1 years', '2-5 years', '6+ years'] }, person)?.value,
    '6+ years', 'a list of ranges takes the one that holds the figure');
  assert.equal(reading.direct({ text: 'How many years of experience do you have with public cloud (AWS, Azure, GCP)?', options: [] }, person), null, 'never typed before he approves it');
  assert.equal(reading.inference({ text: 'How many years of experience do you have with Kubernetes?', options: [] }, person), null, 'nothing in his record names it: no reading');
  const lines = linesFor(dir, person), total = lineWith(lines, 'His roles together cover');
  const fromTotal = { basis: 'inference', answer: '11', quotes: [{ line: total.id, text: total.text }], reasoning: 'All his roles together cover 11 years.', digest: lines.digest };
  assert.equal(analysis.checked(fromTotal, { text: 'How many years of experience do you have in software engineering?', options: [] }, lines, 'Acme Data', person), null,
    'the total of every role is no evidence for one kind of work');
  const skills = lineWith(lines, 'Skills');
  assert.equal(analysis.checked({ ...fromTotal, quotes: [{ line: total.id, text: total.text }, { line: skills.id, text: skills.text }] },
    { text: 'How many years of experience do you have in software engineering?', options: [] }, lines, 'Acme Data', person), null, 'nor with a skills list beside it');
  const role = lineWith(lines, 'Role 1:');
  assert.equal(analysis.checked({ ...fromTotal, quotes: [{ line: role.id, text: role.text }] },
    { text: 'How many years of experience do you have in software engineering?', options: [] }, lines, 'Acme Data', person)?.basis, 'inference', 'its roles are');
  const items = analysis.unasked(['How many years of experience do you have with public cloud (AWS, Azure, GCP)?', 'How many years of experience do you have with Kubernetes?']
    .map((text) => ({ question: { text, options: [] }, person, job: { postingId: 31 } })), dir);
  assert.deepEqual(items.map((item) => item.question.text), ['How many years of experience do you have with Kubernetes?'], 'only what code cannot read goes to the model');
});

// ── Over Career's real routes, with the real engine ────────────────────────────────────────────────────────────────
const workOf = (runId) => works.filter((work) => work.task.intentId === runId).at(-1);
/** A run of `postingId` that paused on these questions, as the kernel's record says it, read by Career. */
async function pausedOn(person, postingId, questions) {
  const review = await h.call('GET', '/apply-review/' + postingId, null, person.sub);
  assert.equal(review.code, 200, JSON.stringify(review.body));
  const runId = (await h.call('POST', '/apply-runs', { postingId, packetDigest: review.body.packetDigest, approved: true }, person.sub)).body.run.id;
  await h.call('POST', `/apply-runs/${runId}/bind`, {}, person.sub);await h.call('POST', `/apply-runs/${runId}/start`, {}, person.sub);
  const work = workOf(runId);rows.set(work.id, { ...rows.get(work.id), state: 'completed' });
  h.port.accepted.set(work.id, { version: 2, intentId: runId, attempt: 1, requestDigest: work.task.requestDigest, outcome: 'paused',
    data: { reason: 'Paused. Nothing was submitted.', changes: [], pictures: [], uploads: [], handBacks: [],
      questions: questions.map(([text, options]) => ({ text, answer: null, from: '', keep: false, card: cardOf(runId, answersLib.questionId(text, 'radio')), options })) } });
  assert.equal((await h.call('POST', `/apply-runs/${runId}/sync`, {}, person.sub)).body.run.status, 'paused');
  return runId;
}
/** A made-up person (the harness's) who is a U.S. citizen needing no sponsorship, with jobs at Acme Data. */
function citizen(name, ids) {
  const person = h.person(name);
  for (const id of ids) h.job(person.sub, id, { company: 'Acme Data', description: '<p>Remote role in the US. You will build our platform.</p>' });
  const saved = answersLib.read(person.dir);
  answersLib.setStanding(person.dir, saved.revision, { citizenship: 'U.S. citizen', sponsorship: 'No', workAuthorization: 'Yes' });
  return person;
}
/** The model's reply quoting the request's own line that holds these words. */
const quoting = (request, question, words, answer, basis = 'inference') => {
  const line = [...request.record, ...request.saved, ...question.own].find((one) => one.text.includes(words));
  return { quotes: [{ line: line.id, text: words }], reasoning: 'Read from his record: ' + words + '.', basis, answer };
};

test('a refresh asks Career’s specialist to read his record; the inference is a one-press draft, typed only after he approves it', async () => {
  const ana = citizen('ana-reading', [8]);await pausedOn(ana, 8, [[IMMIGRATION, YES_NO]]);
  replies = (request) => request.questions.map((question) => quoting(request, question, 'Citizenship: U.S. citizen', 'No'));
  const before = asked.length, shown = (await h.call('POST', '/answers-to-review/refresh', {}, ana.sub)).body;
  const call = asked.slice(before).find((one) => one.args[0] === 'answers-analyse');
  assert.equal(shown.analysing, true, 'the specialist is asked in the background');
  assert.deepEqual(call.request.questions.map((question) => [question.text, question.options, question.employer]), [[IMMIGRATION, YES_NO, 'Acme Data']]);
  assert.ok(call.request.record.some((line) => line.text === 'Standing answer, Citizenship: U.S. citizen'), 'with his whole record as lines');
  assert.ok(call.request.record.some((line) => /^Role 1: Office Manager at Example Freight Co/.test(line.text)), 'his roles too');
  assert.match(call.request.questions[0].posting, /Remote role in the US/, 'and the posting’s words');
  assert.deepEqual([call.result.inference, call.result.calls], [1, 1], 'the real engine read it, one model call');
  const list = (await h.call('GET', '/answers-to-review', null, ana.sub)).body, card = list.plain.find((item) => item.text === IMMIGRATION);
  assert.deepEqual([card?.draft?.basis, card?.draft?.text, card?.draft?.state], ['inference', 'No', 'ready'], 'a one-press draft on Answers to review');
  assert.deepEqual(card.draft.evidence.map((item) => item.text), ['Citizenship: U.S. citizen'], 'with the record line it rests on');
  const packetBefore = (await h.call('GET', '/apply-review/8', null, ana.sub)).body.answers;
  assert.ok(!packetBefore.some((item) => item.text === IMMIGRATION), 'never typed before he approves it: not in the packet');
  const person = await recordPerson.forJob(ana.sub, ana.dir, 8, { profile: async () => ({}), posting: () => ({ id: 8, company: 'Acme Data', title: 'Office Manager' }), home: () => null });
  assert.equal(settle.settle({ key: null, text: IMMIGRATION, options: YES_NO, ids: [], kind: 'plain' }, person, [], null, { employer: 'Acme Data', reading: analysis.reader(ana.dir) }), null,
    'and the form’s own question to Career is not answered by it');
  const approved = await h.call('POST', '/answers-to-review/approve', { key: card.key, value: card.draft.text, how: 'approved' }, ana.sub);
  assert.equal(approved.code, 200, JSON.stringify(approved.body));
  assert.ok(answersLib.read(ana.dir).answers.some((item) => item.text === IMMIGRATION && item.value === 'No'), 'approved once, it is kept in Saved answers');
  assert.ok((await h.call('GET', '/apply-review/8', null, ana.sub)).body.answers.some((item) => item.text === IMMIGRATION && item.value === 'No'), 'and the packet carries his answer');
});

test('a direct answer from his own earlier answer is answered automatically with the words it came from, and carried by the next packet', async () => {
  const ben = citizen('ben-direct', [9]);
  answersLib.keep(ben.dir, [{ id: 'apply-' + 'e'.repeat(32), questionId: answersLib.questionId(HUBS_KEPT, 'radio'), question: HUBS_KEPT, value: 'No', postingId: 9, employer: 'Acme Data', answeredAt: '2026-11-29T09:00:00Z' }]);
  await pausedOn(ben, 9, [[HUBS, YES_NO]]);
  replies = (request) => request.questions.map((question) => quoting(request, question, 'He answered No to the question', 'No', 'direct'));
  // The first refresh asks for a judgement of the pair (1.80.15); the next reads the record; the one after settles the job.
  await h.call('POST', '/answers-to-review/refresh', {}, ben.sub);
  await h.call('POST', '/answers-to-review/refresh', {}, ben.sub);
  const shown = (await h.call('POST', '/answers-to-review/refresh', {}, ben.sub)).body;
  const answered = shown.automatic.find((item) => item.text === HUBS);
  assert.deepEqual([answered?.answer.value, answered?.answer.how, answered?.answer.source], ['No', 'record', 'record'], 'answered automatically');
  assert.match(answered.answer.why, /Career read this in your record: “He answered No to the question/, 'with the words it came from');
  const kept = JSON.parse(fs.readFileSync(path.join(ben.dir, 'answers-review.json'), 'utf8')).questions.find((item) => item.text === HUBS);
  assert.equal(kept.answer.rule, analysis.RULE, 'by the reading (analysis-direct)');
  assert.ok(shown.back.includes(9), 'and the job goes back with it');
  const review = await h.call('GET', '/apply-review/9', null, ben.sub);
  assert.ok(review.body.answers.some((item) => item.text === HUBS && item.value === 'No'), 'the next packet carries it');
});

test('nothing starts while another run holds his store; a question read is not asked again; at most six a pass', async () => {
  const cy = citizen('cy-bounded', [10]);
  const questions = Array.from({ length: 8 }, (_, n) => [`Do you have hands-on experience with example tool number ${n + 1}?`, YES_NO]);
  await pausedOn(cy, 10, questions);
  const engine = h.engineAsync;
  h.engineAsync = () => ({ started: false, limitReason: 'busy' });
  const busy = (await h.call('POST', '/answers-to-review/refresh', {}, cy.sub)).body;
  assert.equal(busy.analysing, false, 'another run holds his store: nothing starts');
  h.engineAsync = engine;
  replies = (request) => request.questions.map(() => ({ quotes: [], reasoning: 'No line names it.', basis: 'cannot', answer: '' }));
  const before = asked.length;
  await h.call('POST', '/answers-to-review/refresh', {}, cy.sub);
  const first = asked.slice(before).filter((one) => one.args[0] === 'answers-analyse');
  assert.equal(first.length, 1, 'one background run');
  assert.equal(first[0].request.questions.length, 6, 'at most six questions a pass');
  await h.call('POST', '/answers-to-review/refresh', {}, cy.sub);
  const second = asked.slice(before).filter((one) => one.args[0] === 'answers-analyse');
  assert.deepEqual(second.at(-1).request.questions.map((question) => question.text), questions.slice(6).map(([text]) => text), 'the next pass asks only the two not read');
  await h.call('POST', '/answers-to-review/refresh', {}, cy.sub);
  assert.equal(asked.slice(before).filter((one) => one.args[0] === 'answers-analyse').length, 2, 'a question read is not asked again');
  const list = (await h.call('GET', '/answers-to-review', null, cy.sub)).body;
  assert.ok(list.plain.filter((item) => item.text.startsWith('Do you have hands-on')).every((item) => !item.draft), 'cannot: each stays his question, with no draft');
});

test('an approval asks about the questions forms ask that nothing of his settles, never while Applications paused is on', async () => {
  const di = citizen('di-approval', [11, 12]);
  questionBank.remember(di.dir, [{ id: answersLib.questionId(IMMIGRATION, 'radio'), text: IMMIGRATION, options: YES_NO, type: 'radio' },
    { id: answersLib.questionId('What is your gender?', 'radio'), text: 'What is your gender?', options: ['Male', 'Female'], type: 'radio' }], 11, 'Acme Data');
  replies = (request) => request.questions.map((question) => quoting(request, question, 'Citizenship: U.S. citizen', 'No'));
  const before = asked.length, review = await h.call('GET', '/apply-review/12', null, di.sub);
  assert.equal((await h.call('POST', '/apply-runs', { postingId: 12, packetDigest: review.body.packetDigest, approved: true }, di.sub)).code, 200);
  const call = asked.slice(before).find((one) => one.args[0] === 'answers-analyse');
  assert.deepEqual(call?.request.questions.map((question) => question.text), [IMMIGRATION], 'the bank’s question is read at approval; self-identification never');
  const saved = answersLib.read(di.dir);answersLib.setPaused(di.dir, saved.revision, { on: true });
  const quiet = asked.length, again = await h.call('GET', '/apply-review/11', null, di.sub);
  const refused = await h.call('POST', '/apply-runs', { postingId: 11, packetDigest: again.body.packetDigest, approved: true }, di.sub);
  assert.equal(refused.code, 409, 'Applications paused refuses the approval');
  assert.equal(asked.length, quiet, 'and nothing is asked');
});
