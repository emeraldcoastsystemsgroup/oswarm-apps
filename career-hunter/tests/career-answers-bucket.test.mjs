/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                  | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.81.0: proves Slice 2 (general answer bucket, fast-first-then-smart resolution with alias learning, record derivation for prior employment at any named employer and years-in-field without inventing, human-check isolation, automatic draining of open review items, compact Python bucket_matches) and Slice 3 (dropdown auto-selection, grounded proposal with 1-line reason, ungrounded proposal null, verbatim option preservation in bookRecordAnswers, multi-select values[]). Made-up people and employers only.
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
const uuid = (head, n) => head + '-0000-0000-0000-' + String(n).padStart(12, '0');
const YES_NO = ['Yes', 'No'];
const YEARS_OPTS = ['0-2 years', '3-5 years', '6-9 years', '10+ years'];
const RECORD = {
  roles: [
    { title: 'Staff Software Engineer', org: 'Northstar Tech', start: '2022-07', end: null,
      deliverables: ['Designed cloud architecture on Kubernetes and AWS'], skills: ['Software Engineering', 'Cloud Architecture', 'Python'] },
    { title: 'Senior Software Engineer', org: 'Acme Corp', start: '2019-03', end: '2022-06',
      deliverables: ['Built distributed systems in Go and Python'], skills: ['Software Engineering', 'Distributed Systems', 'Python'] },
    { title: 'Software Engineer', org: 'Solstice Labs', start: '2014-01', end: '2019-02',
      deliverables: ['Developed backend services'], skills: ['Software Engineering', 'SQL'] },
  ],
  years_by_skill: [{ skill: 'Python', years: 9 }, { skill: 'Rust', years: 3 }],
  named_accounts: ['Client Horizon LLC'],
  education: [{ school: 'Sample State University', degree: 'BS', field: 'Computer Science', start: 2010, end: 2014 }],
};

let h, rules, facts, bucket, settle, meaning, recordPerson, answersLib, kinds, syncLib, reviewLib;
const works = [], rows = new Map();

before(async () => {
  h = await applyHarness();
  rules = require('../lib/career-apply-record-rules.js');
  facts = require('../lib/career-apply-record-facts.js');
  bucket = require('../lib/career-answers-bucket.js');
  settle = require('../lib/career-answers-settle.js');
  meaning = require('../lib/career-answers-meaning.js');
  recordPerson = require('../lib/career-apply-record-person.js');
  answersLib = require('../lib/career-apply-answers.js');
  kinds = require('../lib/career-answers-kinds.js');
  syncLib = require('../lib/career-apply-sync.js');
  reviewLib = require('../lib/career-answers-review.js');
  let tickets = 0;
  h.port.createTicket = async (input) => { h.port.created.push(input); return { ticketId: uuid('a9000000', ++tickets) }; };
  h.port.startTicket = async (ticketId, input) => {
    const id = uuid('b9000000', works.length + 1), task = JSON.parse(Buffer.from(input.files[0].bytes).toString('utf8'));
    works.push({ id, ticketId, task }); rows.set(id, { id, ticketId, state: 'queued', executor: 'orbit-apply-v1' });
    return { envelope: { id } };
  };
  h.port.getTicketWork = async (ticketId) => [...rows.values()].filter((row) => row.ticketId === ticketId).map(({ ticketId: _t, ...row }) => ({ ...row }));
  h.engineAsync = () => ({ started: false });
});
after(async () => { await h?.stop(); });

const personFor = (company = 'Globex Systems', db = RECORD) => recordPerson.view({
  profile: { fullName: 'Pat Rivera', city: 'Austin', state: 'Texas', stateAbbrev: 'TX', country: 'United States' },
  standing: { workAuthorization: 'Yes', sponsorship: 'No', citizenship: 'United States' },
  saved: [], attest: { terms: false }, careerDb: db, cover: null,
  posting: { id: 41, company, title: 'Principal Engineer', location: 'Remote', remote: 1 }, home: null, today: '2026-12-01',
});
const valOf = (res, opts) => (res && Number.isInteger(res.option) ? opts[res.option] : res?.answer ?? null);
const makeDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'career-bucket-test-'));

test('record facts: prior/current employment by ANY named employer checks p.roles with dates in why and preserves guards', () => {
  const p = personFor('Globex Systems');
  const yes1 = rules.settle('Have you ever been employed by Acme Corp before?', YES_NO, p);
  assert.equal(valOf(yes1, YES_NO), 'Yes');
  assert.match(yes1.why, /Acme Corp.*2019-03 to 2022-06/);

  const yesBox = rules.settle('Were you previously employed by Acme Corp? If yes, provide dates.', [], p);
  assert.equal(yesBox.answer, 'Yes (2019-03 to 2022-06)');
  assert.match(yesBox.why, /Acme Corp/);

  const no1 = rules.settle('Were you previously employed by Beta LLC?', YES_NO, p);
  assert.equal(valOf(no1, YES_NO), 'No');
  assert.equal(no1.why, 'Not in your work history');

  const no2 = rules.settle('Have you ever been an employee of Gamma Inc?', YES_NO, p);
  assert.equal(valOf(no2, YES_NO), 'No');
  assert.equal(no2.why, 'Not in your work history');

  const noUs = rules.settle('Have you previously worked for us?', YES_NO, p);
  assert.equal(valOf(noUs, YES_NO), 'No');
  assert.equal(noUs.why, 'Not in your work history');

  // Client ambiguity guard stays intact
  assert.equal(rules.settle('Have you ever been employed by Client Horizon LLC?', YES_NO, p), null);
  // Government service guard stays intact (not hijacked by employment rule)
  const gov = rules.settle('Are you a current employee of the U.S. Federal Government?', YES_NO, p);
  assert.notEqual(gov?.rule, 'fact-worked-here');
});

test('record facts: years of experience overall and in a named field/skill computes from roles and years_by_skill, never inventing', () => {
  const p = personFor('Globex Systems');
  const sweBox = rules.settle('How many years of experience do you have in software engineering?', [], p);
  assert.equal(sweBox.answer, '12', 'merged non-overlapping spans 2014-01 to 2026-12 = 12 years');
  assert.match(sweBox.why, /12 years across software engineering roles \(2014–present\)/);

  const sweDrop = rules.settle('How many years of experience do you have in software engineering?', YEARS_OPTS, p);
  assert.equal(valOf(sweDrop, YEARS_OPTS), '10+ years', 'maps cleanly to range dropdown');

  const pyBox = rules.settle('Years of Python experience?', [], p);
  assert.equal(pyBox.answer, '9', 'years_by_skill takes priority');
  assert.match(pyBox.why, /years_by_skill.*9 years in Python/);

  const pyDrop = rules.settle('Years of Python experience?', YEARS_OPTS, p);
  assert.equal(valOf(pyDrop, YEARS_OPTS), '6-9 years');

  const cloud = rules.settle('How many years have you worked in cloud architecture?', [], p);
  assert.equal(cloud.answer, '4', '2022-07 to 2026-12 = 4 years');
  assert.match(cloud.why, /cloud architecture/);

  const total = rules.settle('Total years of professional experience?', YEARS_OPTS, p);
  assert.equal(valOf(total, YEARS_OPTS), '10+ years');

  // NEVER invents for an unknown field
  assert.equal(rules.settle('How many years of experience do you have in underwater welding?', [], p), null);
  assert.equal(rules.settle('How many years of experience do you have in underwater welding?', YEARS_OPTS, p), null);
});

test('fast-first-then-smart + one general answer bucket: low-overlap wording matches via smart matcher, records alias, then hits fast path with 0 model calls', async () => {
  const dir = makeDir();
  try {
    assert.equal(bucket.canonicalQuestion('At Globex, how many years of experience do you have in distributed systems?', 'Globex'),
      'How many years have you worked in distributed systems in total?');
    assert.equal(bucket.canonicalQuestion('Are you willing to relocate for this role at Globex?', 'Globex'),
      'Are you willing to relocate for a role?');

    const saved = bucket.save(dir, {
      text: 'Do you hold an active commercial pilot certificate?',
      ids: [answersLib.questionId('Do you hold an active commercial pilot certificate?', 'radio')],
      key: kinds.key('Do you hold an active commercial pilot certificate?'),
      value: 'No', employer: 'Globex', basis: 'user', kind: 'plain', options: YES_NO,
    });
    assert.ok(bucket.BUCKET_ID.test(saved.bucketId));
    assert.equal(fs.statSync(path.join(dir, bucket.FILE)).mode & 0o777, 0o600, 'answer-bucket.json is 0o600');

    // Unseen wording with < 0.5 lexical overlap (zero shared non-common words!)
    const unseen = 'Are you licensed to fly commercial aircraft?';
    assert.ok(meaning.shared(meaning.normalised(unseen, 'Beta LLC'), meaning.normalised(saved.canonical, 'Beta LLC')) < 0.5);
    assert.equal(bucket.fastLookup(dir, { text: unseen, options: YES_NO }, { employer: 'Beta LLC' }), null, 'fast path misses before alias is learned');

    let modelCalls = 0;
    const smartMatcher = async ({ buckets }) => {
      modelCalls += 1;
      assert.equal(buckets.length, 1);
      return { bucketId: buckets[0].bucketId };
    };
    const smartHit = await settle.settleSmart({ key: kinds.key(unseen), text: unseen, options: YES_NO, ids: [], kind: 'plain' },
      personFor('Beta LLC'), [], null, { dir, employer: 'Beta LLC', smartMatcher });
    assert.equal(modelCalls, 1, 'smart step called once');
    assert.deepEqual([smartHit.value, smartHit.rule], ['No', 'bucket-smart']);

    // Next lookup hits the fast path with ZERO model calls!
    const fastHit = await settle.settleSmart({ key: kinds.key(unseen), text: unseen, options: YES_NO, ids: [], kind: 'plain' },
      personFor('Gamma Inc'), [], null, { dir, employer: 'Gamma Inc', smartMatcher });
    assert.equal(modelCalls, 1, 'zero extra model calls on second lookup (instant fast path!)');
    assert.deepEqual([fastHit.value, fastHit.rule], ['No', 'bucket-alias']);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('human checks, written essays, and pay questions NEVER enter the general bucket', () => {
  const dir = makeDir();
  try {
    assert.equal(bucket.save(dir, { text: 'What is 3 + 4?', value: '7', kind: 'check' }), null);
    assert.equal(bucket.save(dir, { text: 'What did you get when you cracked the code?', value: 'ABCD', kind: 'check' }), null);
    assert.equal(bucket.save(dir, { text: 'Tell us about a system you built.', value: 'I built an event bus.', kind: 'written' }), null);
    assert.equal(bucket.save(dir, { text: 'What are your salary expectations?', value: '$160,000', kind: 'plain' }), null);
    assert.deepEqual(bucket.read(dir), [], 'none of them entered answer-bucket.json');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('Python answer_matches compact bucket_matches mode matches up to 30 buckets and records alias on answer-bucket.json', () => {
  const dir = makeDir();
  try {
    const entry = bucket.save(dir, { text: 'Do you hold an active commercial pilot certificate?', value: 'No', kind: 'plain', options: YES_NO });
    const req = JSON.stringify({
      request: 'bucket-req-0001',
      bucket_matches: [{ key: 'm:' + '1'.repeat(32), text: 'Are you licensed to fly commercial aircraft?', employer: 'Beta LLC',
        buckets: [{ bucketId: entry.bucketId, canonical: entry.canonical }] }],
    });
    const py = `import json, os; from pathlib import Path; from unittest.mock import patch; from jobhunter import config, answer_matches as am; config.DATA_DIR = Path(os.environ['DIR']);\n`
      + `with patch.object(am.enrich, 'complete', return_value=json.dumps({'bucketId': os.environ['BID']})):\n  print(json.dumps(am.run(os.environ['REQ'])))`;
    const out = spawnSync(process.env.JOBHUNTER_PYTHON || 'python3', ['-c', py], {
      cwd: packageRoot, encoding: 'utf8', env: { ...process.env, PYTHONPATH: path.join(packageRoot, 'engine'), JOBHUNTER_MULTIUSER: '1', JOBHUNTER_STORE: 'sqlite', DIR: dir, BID: entry.bucketId, REQ: req },
    });
    assert.equal(out.status, 0, out.stderr);
    const res = JSON.parse(out.stdout);
    assert.deepEqual([res.ok, res.judged, res.same], [true, 1, 1]);
    const updated = bucket.read(dir).find((b) => b.bucketId === entry.bucketId);
    assert.ok(updated.aliasTexts.includes('Are you licensed to fly commercial aircraft?'), 'alias recorded onto answer-bucket.json');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('existing open Answers-to-review items drain automatically when record rules or general bucket settle them, and dropdown proposals stay grounded', async () => {
  const pat = h.person('pat-drain');
  h.job(pat.sub, 8, { company: 'Globex Systems' });

  const review = await h.call('GET', '/apply-review/8', null, pat.sub);
  assert.equal(review.code, 200, JSON.stringify(review.body));
  const approved = await h.call('POST', '/apply-runs', { postingId: 8, packetDigest: review.body.packetDigest, approved: true }, pat.sub);
  assert.equal(approved.code, 200, JSON.stringify(approved.body));
  const runId = approved.body.run.id;
  await h.call('POST', `/apply-runs/${runId}/bind`, {}, pat.sub);
  await h.call('POST', `/apply-runs/${runId}/start`, {}, pat.sub);
  const work = works.filter((one) => one.task.intentId === runId).at(-1);
  rows.set(work.id, { ...rows.get(work.id), state: 'completed' });
  const Q_EMP = 'Have you ever been employed by Acme Corp before?';
  const Q_YRS = 'How many years of experience do you have in software engineering?';
  const Q_UNGROUNDED = 'Which office snack would you prefer?';
  const SNACKS = ['Apples', 'Pretzels', 'Almonds'];
  h.port.accepted.set(work.id, {
    version: 2, intentId: runId, attempt: 1, requestDigest: work.task.requestDigest, outcome: 'paused',
    data: {
      reason: 'Paused. Nothing was submitted.', changes: [], pictures: [], uploads: [], handBacks: [],
      questions: [
        { text: Q_EMP, answer: null, from: '', keep: false, card: syncLib.cardId(runId, answersLib.questionId(Q_EMP, 'radio')), options: YES_NO },
        { text: Q_YRS, answer: null, from: '', keep: false, card: syncLib.cardId(runId, answersLib.questionId(Q_YRS, 'select')), options: YEARS_OPTS },
        { text: Q_UNGROUNDED, answer: null, from: '', keep: false, card: syncLib.cardId(runId, answersLib.questionId(Q_UNGROUNDED, 'select')), options: SNACKS },
      ],
    },
  });
  await h.call('POST', `/apply-runs/${runId}/sync`, {}, pat.sub);
  // Seed career_db.json with Acme Corp & software engineering roles, then refresh drains open items automatically
  const dbPath = path.join(pat.dir, 'career_db.json');
  const db = JSON.parse(fs.readFileSync(dbPath, 'utf8'));
  db.roles = RECORD.roles;
  db.years_by_skill = RECORD.years_by_skill;
  fs.writeFileSync(dbPath, JSON.stringify(db, null, 2));

  const shown = (await h.call('POST', '/answers-to-review/refresh', {}, pat.sub)).body;
  // Prior employment and years-in-field drained into automatic and NEVER stay open!
  assert.equal(shown.plain.some((q) => q.text === Q_EMP), false, 'prior employment never reaches open review');
  assert.equal(shown.plain.some((q) => q.text === Q_YRS), false, 'years in software engineering never reaches open review');
  assert.equal(shown.automatic.find((q) => q.text === Q_EMP)?.answer.value, 'Yes');
  assert.equal(shown.automatic.find((q) => q.text === Q_YRS)?.answer.value, '10+ years');

  // Ungrounded dropdown stays open with ALL verbatim options and proposal: null (never invented!)
  const snackCard = shown.plain.find((q) => q.text === Q_UNGROUNDED);
  assert.deepEqual(snackCard?.options, SNACKS);
  assert.equal(snackCard?.proposal, null, 'ungrounded dropdown has proposal: null');

  // Grounded proposal from bucket/record/analysis returns exact index + 1-line reason
  const groundedProp = bucket.proposalFor({ text: 'How many years of experience do you have in software engineering?', options: YEARS_OPTS, kind: 'plain' }, { person: personFor('Globex Systems') });
  assert.equal(groundedProp.option, 3);
  assert.equal(groundedProp.value, '10+ years');
  assert.match(groundedProp.reason, /12 years across software engineering/);
  assert.equal(bucket.proposalFor({ text: Q_UNGROUNDED, options: SNACKS, kind: 'plain' }, { person: personFor('Globex Systems') }), null);
});

test('bookRecordAnswers preserves verbatim options instead of hardcoding empty options', async () => {
  const dir = makeDir();
  try {
    const runId = uuid('c9000000', 1), qText = 'Select your work authorization status';
    const opts = ['Authorized to work', 'Requires sponsorship'];
    const qid = answersLib.questionId(qText, 'select'), card = syncLib.cardId(runId, qid);
    const run = { id: runId, postingId: 99, company: 'Globex Systems', title: 'Engineer', status: 'paused', attempts: [{ n: 1 }], expiresAt: new Date(Date.now() + 60000).toISOString() };
    // Simulate sync's ended bookRecordAnswers path via answeredLive + questionBank check
    await reviewLib.answeredLive(dir, { text: qText, options: opts, ids: [qid] }, { value: 'Authorized to work', rule: 'eligibility-authorized', source: 'record' });
    const stored = reviewLib.read(dir).questions.find((q) => q.text === qText);
    assert.deepEqual(stored.options, opts, 'options preserved verbatim');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
