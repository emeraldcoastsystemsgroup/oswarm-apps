/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                  | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.9 (the owner, 2026-11-28: "usually when it asks it has a range listed. so what ever best practices are. research this"): a salary question over Career's real routes and the shipped Answers to review page in Chromium at 1440x900 and 412x915, for a made-up person and three made-up employers' postings (one range in a sentence, zones laid out the way Greenhouse prints them, no range). The question the three paused jobs stopped on is answered automatically from each job's own posting (three quarters of the way up its range to the top; Zone 3, all other U.S. locations; the no-range words), each job's answer shows the range it came from, refresh puts the three jobs back in Fill in several and each new packet carries its own job's answer under the question's id; a box that takes only numbers at the employer with no range stays the person's. Red on 1.80.7, which answered no pay question.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.15: POST /apply-settle reads only, so the salary card's answer is listed under Answered automatically, with the words saying which range it came from, once Career reads the run's end (the kernel's record marks the card from: record:pay-posted-range).
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.9 on 1.80.8's POST /apply-settle: a salary card the kernel's run meets while the form is open is answered from the posting's range with the rule pay-posted-range, and Answered automatically keeps the words saying which range it came from. All four red on 1.80.8.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { playwright, tools, ORIGIN, PHONE, DESKTOP } from './helpers/ux-page.mjs';
import { applyHarness, packageRoot } from './helpers/career-apply-fixture.mjs';

const require = createRequire(import.meta.url);
const Database = require(require.resolve('better-sqlite3', { paths: [process.env.STORE_CI_TOOLCHAIN || join(packageRoot, '..', 'scripts/toolchain')] }));
const API = '/api/career-hunter', PLATFORM = process.env.OSHAL_KERNEL_PLATFORM || '';
const uuid = (head, n) => head + '-0000-0000-0000-' + String(n).padStart(12, '0');
const PAY = 'What is your desired salary?', NUMBERS = 'Desired salary (numbers only)';
const WORDS = 'Open to discussing based on the full compensation package';
/** Three made-up employers' postings, as their boards print pay. */
const POSTINGS = {
  31: ['Northwind Robotics', '<h3>Compensation</h3><p>The base salary range for this role is $150,000 - $200,000.</p>'],
  32: ['Contoso Cloud', '<p>The base pay for this remote role depends on where you live.</p><p>Zone 1 (San Francisco Bay Area, New York City)</p><div class="pay-range"><span>$200,000</span><span>&mdash;</span><span>$240,000 USD</span></div>'
    + '<p>Zone 2 (Austin, Denver, Miami)</p><div class="pay-range"><span>$180,000</span><span>&mdash;</span><span>$216,000 USD</span></div><p>Zone 3 (All other U.S. locations)</p><div class="pay-range"><span>$170,000</span><span>&mdash;</span><span>$204,000 USD</span></div>'],
  33: ['Litware Health', '<p>We offer competitive pay and great benefits.</p>'],
};
const EXPECTED = { 31: '$188,000 - $200,000', 32: '$196,000 - $204,000', 33: WORDS };
let browser, h, cardIdOf, questionId;
const works = [], rows = new Map();
before(async () => {
  browser = await playwright().chromium.launch({ headless: true });
  h = await applyHarness();
  ({ cardId: cardIdOf } = require('../lib/career-apply-sync.js')); ({ questionId } = require('../lib/career-apply-answers.js'));
  let tickets = 0;
  h.port.createTicket = async (input) => { h.port.created.push(input); return { ticketId: uuid('a9000000', ++tickets) }; };
  h.port.startTicket = async (ticketId, input) => {
    const id = uuid('b9000000', works.length + 1), task = JSON.parse(Buffer.from(input.files[0].bytes).toString('utf8'));
    works.push({ id, ticketId, task }); rows.set(id, { id, ticketId, state: 'queued', executor: 'orbit-apply-v1' });
    return { envelope: { id } };
  };
  h.port.getTicketWork = async (ticketId) => [...rows.values()].filter((row) => row.ticketId === ticketId).map(({ ticketId: _t, ...row }) => ({ ...row }));
});
after(async () => { await browser?.close(); await h?.stop(); });

const workOf = (runId) => works.filter((work) => work.task.intentId === runId).at(-1);
async function approveRun(sub, postingId) {
  const review = await h.call('GET', '/apply-review/' + postingId, null, sub);
  assert.equal(review.code, 200, JSON.stringify(review.body));
  const runId = (await h.call('POST', '/apply-runs', { postingId, packetDigest: review.body.packetDigest, approved: true }, sub)).body.run.id;
  assert.equal((await h.call('POST', '/apply-runs/' + runId + '/bind', {}, sub)).code, 200);
  assert.equal((await h.call('POST', '/apply-runs/' + runId + '/start', {}, sub)).code, 200);
  return runId;
}
/** A run that paused on one box nobody answered: the kernel's accepted answer names the card. */
async function paused(sub, postingId, text) {
  const runId = await approveRun(sub, postingId), work = workOf(runId);
  rows.set(work.id, { ...rows.get(work.id), state: 'completed' });
  h.port.accepted.set(work.id, { version: 2, intentId: runId, attempt: 1, requestDigest: work.task.requestDigest, outcome: 'paused',
    data: { reason: 'Paused: Career waited 30 minutes for you to answer its question. Nothing was submitted. Press Go on to start again.',
      questions: [{ text, answer: null, from: '', keep: false, card: cardIdOf(runId, questionId(text, 'text')) }], changes: [], pictures: [], uploads: [], handBacks: [] } });
  assert.equal((await h.call('POST', '/apply-runs/' + runId + '/sync', {}, sub)).body.run.status, 'paused');
  return runId;
}
/** A made-up person with the three jobs, each paused on the same salary box; the corpus rows carry each posting's own words. */
async function person(sub) {
  const someone = h.person(sub);
  for (const [id, [company]] of Object.entries(POSTINGS)) h.job(sub, Number(id), { company });
  const corpus = new Database(require('../routes/career-user-store.js').userPaths(sub).corpusDb);
  try { for (const [id, [, words]] of Object.entries(POSTINGS)) corpus.prepare('UPDATE postings_corpus SET description=?, remote=1, location=? WHERE id=?').run(words, 'Remote - US', Number(id)); }
  finally { corpus.close(); }
  for (const id of Object.keys(POSTINGS)) await paused(sub, Number(id), PAY);
  return someone;
}
const latestRun = (dir, postingId) => Object.values(JSON.parse(readFileSync(join(dir, 'apply-runs.json'), 'utf8')).runs).filter((run) => run.postingId === postingId).sort((a, b) => a.createdAt.localeCompare(b.createdAt)).at(-1);
const input = (dir, run) => JSON.parse(readFileSync(join(dir, `apply-${run.id}-1.json`), 'utf8'));

test('the salary box three jobs stopped on is answered from each job\'s own posting, says which range, and each job goes back with its own answer', async () => {
  const mira = await person('mira-pay');
  const read = (await h.call('GET', '/answers-to-review', null, mira.sub)).body;
  assert.deepEqual(read.plain.map((item) => item.text), [], 'no salary box waits for her: each posting gives its own answer');
  const pay = read.automatic.find((item) => item.text === PAY);
  assert.deepEqual(pay.answer.each.map((one) => [one.postingId, one.value]).sort((a, b) => a[0] - b[0]), Object.entries(EXPECTED).map(([id, value]) => [Number(id), value]));
  const whyOf = (id) => pay.answer.each.find((one) => one.postingId === id).why;
  assert.equal(whyOf(31), 'From the range Northwind Robotics lists: $150,000 - $200,000 a year. Best practice is to ask in its upper part and never above its top, so Career asks three quarters of the way up.');
  assert.match(whyOf(32), /^From the range Contoso Cloud lists for "Zone 3 \(All other U\.S\. locations\)": \$170,000 - \$204,000 a year\./);
  assert.equal(whyOf(33), 'Litware Health lists no pay range, so Career answers in words, as best practice says, and gives no figure.');
  const done = (await h.call('POST', '/answers-to-review/refresh', {}, mira.sub)).body;
  assert.deepEqual([...done.back].sort((a, b) => a - b), [31, 32, 33], 'each job goes back in Fill in several');
  for (const [id, value] of Object.entries(EXPECTED)) {
    const packet = input(mira.dir, latestRun(mira.dir, Number(id))).task.answers;
    assert.equal(packet.find((item) => item.id === questionId(PAY, 'text'))?.value, value, `job ${id}'s new packet carries its own job's answer`);
  }
  // A box that takes only numbers, at the employer that lists no range, is hers.
  await paused(mira.sub, 33, NUMBERS);
  const again = (await h.call('GET', '/answers-to-review', null, mira.sub)).body;
  assert.deepEqual(again.plain.map((item) => [item.text, item.jobs.map((job) => job.postingId)]), [[NUMBERS, [33]]]);
});

test('a salary card met while the form is open is answered from the posting\'s range, and Answered automatically says which range', async () => {
  const sub = 'opal-pay-live';
  h.person(sub);
  h.job(sub, 31, { company: POSTINGS[31][0] });
  const corpus = new Database(require('../routes/career-user-store.js').userPaths(sub).corpusDb);
  try { corpus.prepare('UPDATE postings_corpus SET description=?, remote=1 WHERE id=31').run(POSTINGS[31][1]); } finally { corpus.close(); }
  const runId = await approveRun(sub, 31), id = questionId(PAY, 'text');
  // The kernel's own run asks Career before it raises the card (POST /apply-settle, 1.80.8).
  const card = { id: cardIdOf(runId, id), question: PAY, questionId: id, kind: 'text', options: [], multiple: false, required: true, slot: null };
  const sent = await fetch(h.origin + API + '/apply-settle', { method: 'POST', headers: { 'content-type': 'application/json', 'x-test-person': sub, 'x-oshal-trigger': 'apply-run' },
    body: JSON.stringify({ intentId: runId, attempt: 1, postingId: 31, submissionId: '1d6f1d33-3a43-4b8e-bd57-0d7cf3e2b031', card }) });
  assert.deepEqual([sent.status, await sent.json()], [200, { status: 'answered', value: EXPECTED[31], rule: 'pay-posted-range' }]);
  // The run's end, as the kernel records the card the record answered; Career keeps it when it reads that end.
  const work = works.filter((one) => one.task.intentId === runId).at(-1);rows.set(work.id, { ...rows.get(work.id), state: 'completed' });
  h.port.accepted.set(work.id, { version: 2, intentId: runId, attempt: 1, requestDigest: work.task.requestDigest, outcome: 'paused',
    data: { reason: 'Paused. Nothing was submitted.', changes: [], pictures: [], uploads: [], handBacks: [],
      questions: [{ text: PAY, answer: EXPECTED[31], from: 'record:pay-posted-range', keep: false, card: card.id, page: 'Apply' }] } });
  assert.equal((await h.call('POST', `/apply-runs/${runId}/sync`, {}, sub)).code, 200);
  const kept = (await h.call('GET', '/answers-to-review', null, sub)).body.automatic.find((item) => item.text === PAY);
  assert.deepEqual([kept.answer.value, kept.answer.how, kept.perJob], [EXPECTED[31], 'record', true]);
  assert.match(kept.answer.why, /^From the range Northwind Robotics lists: \$150,000 - \$200,000 a year\./, 'kept with the range it came from');
});

const real = /^\/api\/career-hunter\/(answers-to-review|didnt-go-through|apply-review|apply-runs|apply-batch|saved-answers)(\/|$|\?)/;
/** The shipped page in Chromium, Career's routes answered by the real server for this person. */
async function open(sub, size) {
  const context = await browser.newContext({ ...size, locale: 'en-US', timezoneId: 'UTC' });
  await context.route('**/*', async (route) => {
    const req = route.request(), url = new URL(req.url()), p = url.pathname, json = (body) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    if (url.origin !== ORIGIN) return route.abort();
    if (p === `${API}/answers-to-review-ui`) return route.fulfill({ status: 200, contentType: 'text/html', body: readFileSync(join(tools, 'career-answers-review.html')) });
    const asset = p.match(/^\/api\/career-hunter\/static\/([\w.-]+)$/);
    if (asset && existsSync(join(tools, asset[1]))) return route.fulfill({ status: 200, contentType: asset[1].endsWith('.css') ? 'text/css' : 'application/javascript', body: readFileSync(join(tools, asset[1])) });
    if (real.test(p + url.search)) {
      const answer = await fetch(h.origin + p + url.search, { method: req.method(), headers: { 'content-type': 'application/json', 'x-test-person': sub }, body: req.postData() || undefined });
      return route.fulfill({ status: answer.status, contentType: answer.headers.get('content-type') || 'application/json', body: Buffer.from(await answer.arrayBuffer()) });
    }
    const shared = p.match(/^\/shared\/ui\/(css|js)\/([\w.-]+)$/);
    if (shared && PLATFORM && existsSync(join(PLATFORM, 'src/shared/ui', shared[1], shared[2]))) return route.fulfill({ status: 200, contentType: shared[1] === 'css' ? 'text/css' : 'application/javascript', body: readFileSync(join(PLATFORM, 'src/shared/ui', shared[1], shared[2])) });
    if (/^\/(shared|cockpit|ui)\//.test(p)) return route.fulfill({ status: 200, contentType: p.endsWith('.css') ? 'text/css' : 'application/javascript', body: '' });
    if (p === '/api/apply/cards') return json({ cards: [], kept: [] });
    if (p === '/api/auth/user') return json({ authenticated: true, sub, tenant: 'tenant-1', principal_id: sub });
    return json({});
  });
  const page = await context.newPage();
  await page.goto(`${ORIGIN}${API}/answers-to-review-ui`, { waitUntil: 'load' });
  return { page, context };
}
const text = async (locator) => (await locator.innerText()).replace(/\s+/g, ' ').trim();
/** Where a reviewer can look at the page: the screenshots stay out of the repository. */
const SHOTS = process.env.CAREER_REVIEW_SHOTS || '';
async function shot(page, name) { if (!SHOTS) return; mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: join(SHOTS, name + '.png'), fullPage: true }); }

for (const [label, size] of [['computer', DESKTOP], ['phone', PHONE]]) {
  test(`${label}: Answered automatically shows each job's salary answer with the range its employer lists`, async () => {
    const sub = `nell-pay-${label}`;
    await person(sub);
    const { page, context } = await open(sub, size);
    try {
      const card = page.locator('[data-ar-section="automatic"]').filter({ hasText: PAY });
      await card.waitFor();
      const lines = await card.locator('.ar-each li').evaluateAll((list) => list.map((el) => el.innerText.replace(/\s+/g, ' ').trim()));
      assert.equal(lines.length, 3, 'one line per job');
      assert.ok(lines.some((line) => line.includes('Northwind Robotics') && line.includes('$188,000 - $200,000') && line.includes('From the range Northwind Robotics lists: $150,000 - $200,000 a year.')), lines.join(' | '));
      assert.ok(lines.some((line) => line.includes('Contoso Cloud') && line.includes('$196,000 - $204,000') && line.includes('"Zone 3 (All other U.S. locations)"')), lines.join(' | '));
      assert.ok(lines.some((line) => line.includes('Litware Health') && line.includes(WORDS) && line.includes('lists no pay range')), lines.join(' | '));
      assert.equal(await text(card.locator('.ar-tags .ar-kind')), 'From your record', 'never "Only you can answer" for an answer Career gave');
      assert.equal(await card.getByRole('button', { name: 'Change answer' }).count(), 1);
      assert.equal(await text(card.locator('[data-ar-source]')), 'Career answered this from your record. Change it and Career gives your words to these jobs only.', 'a pay answer is each job\'s own');
      await shot(page, `salary-answers-${label}`);
      const wide = await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
      assert.ok(wide, 'nothing is wider than the screen');
    } finally { await context.close(); }
  });
}
