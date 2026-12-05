/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                  | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.40 (the owner, 2026-12-04: "it opens like 10 jobs in 10 tabs. some of them are no longer there. if they are no longer there then we should archive the job or classify it as closed"): the check every approval makes of the employer's posting before anything is written or opened (lib/career-posting-check.js), over Career's real approval routes on made-up people's real stores, on a host that drops the store writes of every request answered 400 or above, as the kernel does (tests/helpers/career-apply-fixture.mjs kernelWriteRule), with the kernel's egress stood in at ctx.http.fetch so the employer's answer is the case's own (never a real site). A posting answered 404 or 410 is refused under 400 in words that name the job, the job is Removed for that person with why, no run exists and nothing starts; a refused, rate-limited, challenged, failed, redirected or unanswered read closes nothing and the approval says Career could not read the posting; two addresses must both say gone; Fill in several refuses the gone job and queues the others; a paused account and an unreviewed packet are refused before any read; a site that asked for fewer requests or did not answer is left alone for a minute. In Chromium at 1366x900 and 412x915: Approve and start on a gone posting says it and the Send step offers nothing to press; on a posting Career could not read the form opens and the line says so; Removed says who removed the job and why. Red before the change: the first approval of a gone posting is accepted with a run, and nothing says a posting was not read.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Career 1.81.2: verify inactive corpus postings (active = 0 from nightly closure) refuse approval and Fill in several with posting_closed (moved to Removed, zero second site reads, zero starts), and verify Go on (POST /apply-runs/:id/go-on, plus Chromium press) stops the run, moves to Removed, and opens nothing when the corpus row is inactive or the site answers 404, while still resuming when the site answers 403.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { playwright, tools, ORIGIN, PHONE, openScreen } from './helpers/ux-page.mjs';
import { applyHarness, openPosting } from './helpers/career-apply-fixture.mjs';

const require = createRequire(import.meta.url);
const API = '/api/career-hunter', COMPUTER = { viewport: { width: 1366, height: 900 } };
/** A made-up posting's link in the shape this site family gives one (a place, then the title and its number), and the detail address Career's reader asks for it (lib/career-job-details.js detailAddresses). */
const POSTING = 'https://example.wd1.myworkdayjobs.com/en-US/External/job/Springfield-IL/Office-Manager_R100';
const DETAIL = 'https://example.wd1.myworkdayjobs.com/wday/cxs/example/External/job/Springfield-IL/Office-Manager_R100';
const CLOSED = 'The employer’s posting is no longer open. Career moved this job to Removed and opened nothing.';
const CLOSED_NAMED = 'The employer’s posting for Office Manager is no longer open. Career moved the job to Removed and opened nothing.';
const UNREAD = 'Career could not read the employer’s posting just now, so it did not check that the job is still open.';
/** A page a site puts in front of a visitor it wants to check: HTML, whatever status carries it. */
const CHALLENGE = '<!doctype html><html><head><title>Security Check</title></head><body><h1>Security Check</h1><p>Checking your browser.</p></body></html>';
const gone = (status) => () => ({ status, body: JSON.stringify({ errorCode: 'HTTP_' + status, httpStatus: status, message: 'A made-up answer.' }) });
let browser, h, board, check;
before(async () => { browser = await playwright().chromium.launch({ headless: true }); h = await applyHarness({ kernelWrites: true }); board = require('../lib/career-board-state'); check = require('../lib/career-posting-check'); });
after(async () => { await browser?.close(); await h?.stop(); });

/** A made-up person whose one prepared job (7, Office Manager) is on that posting. */
const dana = (sub, options = {}) => h.person(sub, { url: POSTING, ...options });
const saved = (person, id = 7) => board.readBoardState(person.dir).jobs[id] || {};
const runsOf = async (sub, id = 7) => (await h.call('GET', '/apply-runs?postingId=' + id, null, sub)).body.runs;
const digestOf = async (sub, id = 7) => { const review = await h.call('GET', '/apply-review/' + id, null, sub); assert.equal(review.code, 200, JSON.stringify(review.body)); return review.body.packetDigest; };
/** Approve job 7's packet as it is now, as the page's Approve and start sends it. */
const approve = async (sub) => h.call('POST', '/apply-runs', { postingId: 7, packetDigest: await digestOf(sub), approved: true }, sub);
/** Run a case with the employer's site answering as `answer` says; the check's memory of resting sites is emptied around it. */
async function withEmployer(answer, work) {
  check.resting.clear(); h.employer = answer;
  try { return await work(); } finally { h.employer = null; check.resting.clear(); }
}

for (const status of [404, 410]) {
  test(`a posting the employer’s site answers ${status} is refused in words that name the job; the job is Removed for that person, and nothing is approved or opened`, async () => {
    const person = dana(`dana-gone-${status}`), reads = h.employerReads.length, created = h.port.created.length, started = h.port.started.length;
    const said = await withEmployer(gone(status), () => approve(person.sub));
    assert.equal(said.code, 200, 'answered under 400, so the host keeps what the refusal wrote');
    assert.deepEqual([said.body.ok, said.body.refused, said.body.code], [false, true, 'posting_closed']);
    assert.equal(said.body.error, CLOSED_NAMED);
    assert.equal(h.dropped.filter((drop) => drop.sub === person.sub).length, 0, 'the host dropped nothing of it');
    assert.equal(person.signal().status, 'dismissed', 'the job left Getting ready for Removed, in this person’s own store');
    assert.equal(saved(person).postingCheck.state, 'closed');
    assert.ok(Math.abs(Date.now() - Date.parse(saved(person).postingCheck.at)) < 60000, 'with when Career read it');
    assert.equal((await runsOf(person.sub)).length, 0, 'no run exists, so nothing can open a tab');
    assert.deepEqual([h.port.created.length, h.port.started.length], [created, started], 'no ticket, no start');
    const made = h.employerReads.slice(reads);
    assert.deepEqual(made.map((read) => [read.method, read.url, read.redirect]), [['GET', DETAIL, 'manual']], 'one read of the posting’s own detail address, no redirect followed');
    assert.deepEqual(made[0].headers, { Accept: 'application/json' }, 'nothing of the person’s goes with the read');
    const listed = await h.call('GET', '/didnt-go-through', null, person.sub);
    assert.deepEqual([listed.code, listed.body.count], [200, 0], 'it is not an attempt that did not go through');
  });
}

for (const [name, answer] of [
  ['403 with the site’s own small refusal', () => ({ status: 403, body: '{"errorCode":"S22","httpStatus":403}' })],
  ['429 with a security check page', () => ({ status: 429, body: CHALLENGE, contentType: 'text/html' })],
  ['200 with a challenge page instead of the posting', () => ({ status: 200, body: CHALLENGE, contentType: 'text/html' })],
  ['200 with JSON that holds no posting', () => ({ status: 200, body: '{"ok":true}' })],
  ['a redirect to another page', () => ({ status: 302, body: '' })],
  ['500', () => ({ status: 500, body: 'A made-up failure.' })],
  ['no connection', () => { throw new Error('made-up network failure'); }],
]) {
  test(`a read answered ${name} closes nothing: the approval goes on as before and says Career could not read the posting`, async () => {
    const person = dana('dana-unread-' + name.replace(/\W+/g, '-').slice(0, 30)), reads = h.employerReads.length;
    const said = await withEmployer(answer, () => approve(person.sub));
    assert.deepEqual([said.code, said.body.ok], [200, true], JSON.stringify(said.body));
    assert.deepEqual(said.body.posting, { read: 'unread', said: UNREAD });
    assert.equal(person.signal().status, 'generated', 'the job stays in Getting ready');
    assert.equal(saved(person).postingCheck ?? null, null, 'and is not called closed');
    assert.deepEqual((await runsOf(person.sub)).map((run) => run.status), ['approved'], 'the approval is recorded as before');
    assert.equal(h.employerReads.length, reads + 1, 'one read, never tried again');
  });
}

test('a posting that is there is approved as before with nothing said, and a closed note from an earlier read is taken off the job', async () => {
  const person = dana('dana-open'), reads = h.employerReads.length;
  board.updateBoardState(person.dir, 7, { postingCheck: { state: 'closed', at: new Date(Date.now() - 3600000).toISOString() } });
  const said = await approve(person.sub);
  assert.deepEqual([said.code, said.body.ok], [200, true], JSON.stringify(said.body));
  assert.equal('posting' in said.body, false, 'nothing to say about a posting Career read');
  assert.equal(saved(person).postingCheck ?? null, null, 'the earlier note is gone');
  assert.equal(person.signal().status, 'generated');
  assert.equal(h.employerReads.length, reads + 1);
});

test('a posting on a site Career has no reader for is approved as before: no read is made and nothing is said', async () => {
  const person = h.person('dana-no-reader', { url: 'https://careers.example-freight.com/jobs/listing/office-manager?gh_jid=4567', company: { atsType: 'greenhouse', atsToken: 'examplefreight' }, atsJobId: '4567' });
  const reads = h.employerReads.length, said = await withEmployer(gone(404), () => approve(person.sub));
  assert.deepEqual([said.code, said.body.ok], [200, true], JSON.stringify(said.body));
  assert.equal('posting' in said.body, false);
  assert.equal(h.employerReads.length, reads, 'no read');
  assert.equal(person.signal().status, 'generated');
});

test('a posting with two addresses is closed only when both answer that it is gone', async () => {
  const two = { company: { atsType: 'workday', atsToken: 'example:wd1:Careers' }, atsJobId: '/job/Springfield-IL/Office-Manager_R100' };
  const second = 'https://example.wd1.myworkdayjobs.com/wday/cxs/example/Careers/job/Springfield-IL/Office-Manager_R100';
  const mixed = dana('dana-two-mixed', two), before_ = h.employerReads.length;
  const kept = await withEmployer((url) => (url === second ? { status: 403, body: '{}' } : gone(404)()), () => approve(mixed.sub));
  assert.deepEqual(h.employerReads.slice(before_).map((read) => read.url), [DETAIL, second], 'both addresses were read, in the reader’s order');
  assert.deepEqual([kept.body.ok, kept.body.posting?.read], [true, 'unread'], 'gone at one address and refused at the other is not closed');
  assert.equal(mixed.signal().status, 'generated');
  const both = dana('dana-two-gone', two);
  const refused = await withEmployer(gone(410), () => approve(both.sub));
  assert.deepEqual([refused.code, refused.body.code], [200, 'posting_closed']);
  assert.equal(both.signal().status, 'dismissed');
});

test('Fill in several refuses the job whose posting is gone, in words, moves it to Removed, and queues the others', async () => {
  const person = dana('dana-several'); h.job(person.sub, 8, { company: 'Sample Freight Two', url: 'https://example8.wd1.myworkdayjobs.com/en-US/External/job/Springfield-IL/Office-Manager_R8' });
  const jobs = [{ postingId: 7, packetDigest: await digestOf(person.sub, 7) }, { postingId: 8, packetDigest: await digestOf(person.sub, 8) }], started = h.port.started.length;
  const said = await withEmployer((url) => (new URL(url).hostname.startsWith('example8.') ? gone(404)() : openPosting(url)), () => h.call('POST', '/apply-batch', { jobs, approved: true }, person.sub));
  assert.equal(said.code, 200, JSON.stringify(said.body));
  assert.deepEqual(said.body.refused, [{ postingId: 8, code: 'posting_closed', why: CLOSED }]);
  assert.deepEqual(said.body.queue.entries.map((entry) => entry.postingId), [7], 'the job that is there is in line');
  const signal = (id) => person.signal(id).status;
  assert.deepEqual([signal(7), signal(8)], ['generated', 'dismissed']);
  assert.equal(saved(person, 8).postingCheck.state, 'closed');
  assert.equal((await runsOf(person.sub, 8)).length, 0, 'no run for the gone job');
  assert.equal(h.port.started.length, started, 'approving a list starts nothing by itself');
});

test('a list of approvals shares one allowance of time for these reads: once it is spent, the rest is approved without a read and nothing of it changes', async () => {
  const person = dana('dana-long-list'); h.job(person.sub, 8, { company: 'Sample Freight Two', url: 'https://example8.wd1.myworkdayjobs.com/en-US/External/job/Springfield-IL/Office-Manager_R8' });
  const jobs = [{ postingId: 7, packetDigest: await digestOf(person.sub, 7) }, { postingId: 8, packetDigest: await digestOf(person.sub, 8) }], reads = h.employerReads.length, whole = check.allowance;
  assert.equal(check.LIST_MS, 20000, 'a list waits on employer sites for 20 seconds at most, and the answers already asked for');
  check.allowance = () => whole(1);
  try {
    // The second job's posting is gone: with the allowance spent by the first read it is not asked about, so it is not closed.
    const slow = async (url) => { await new Promise((done) => setTimeout(done, 30)); return new URL(url).hostname.startsWith('example8.') ? gone(404)() : openPosting(url); };
    const said = await withEmployer(slow, () => h.call('POST', '/apply-batch', { jobs, approved: true }, person.sub));
    assert.equal(said.code, 200, JSON.stringify(said.body));
    assert.deepEqual(said.body.refused, [], 'nothing is refused without a read');
    assert.deepEqual(said.body.queue.entries.map((entry) => entry.postingId), [7, 8]);
    assert.deepEqual(h.employerReads.slice(reads).map((read) => read.url), [DETAIL], 'one read, the first job’s');
    assert.deepEqual([person.signal(7).status, person.signal(8).status], ['generated', 'generated']);
    assert.equal(saved(person, 8).postingCheck, undefined);
  } finally { check.allowance = whole; }
  const spent = whole(50); spent.spend(20); assert.equal(spent.left(), 30); spent.spend(40); assert.ok(spent.left() <= 0);
});

test('an approval refused for another reason first reads nothing: a paused account, and a packet that is not the one reviewed', async () => {
  const person = dana('dana-refused-first'), digest = await digestOf(person.sub), reads = h.employerReads.length;
  const wrong = await h.call('POST', '/apply-runs', { postingId: 7, packetDigest: 'f'.repeat(64), approved: true }, person.sub);
  assert.equal(wrong.code, 428);
  const page = (await h.call('GET', '/saved-answers', null, person.sub)).body;
  assert.equal((await h.call('POST', '/saved-answers', { revision: page.revision, paused: { on: true } }, person.sub)).code, 200);
  const held = await h.call('POST', '/apply-runs', { postingId: 7, packetDigest: digest, approved: true }, person.sub);
  assert.ok(held.code >= 400, 'a paused account approves nothing: ' + JSON.stringify(held.body));
  assert.equal(h.employerReads.length, reads, 'and Career asked the employer’s site nothing for either');
  assert.equal(person.signal().status, 'generated');
});

test('a site that answers “too many requests” is left alone for a minute: the next approval there reads nothing and says so', async () => {
  const first = dana('dana-rest-one'), second = dana('dana-rest-two'), reads = h.employerReads.length;
  check.resting.clear(); h.employer = () => ({ status: 429, body: CHALLENGE, contentType: 'text/html' });
  try {
    const one = await approve(first.sub), two = await approve(second.sub);
    assert.deepEqual([one.body.posting?.read, two.body.posting?.read], ['unread', 'unread']);
    assert.equal(h.employerReads.length, reads + 1, 'the second approval did not ask the site again');
    assert.ok(check.resting.get('example.wd1.myworkdayjobs.com') > Date.now() + 50000, 'for about a minute');
  } finally { h.employer = null; check.resting.clear(); }
});

test('a site that does not answer in time is not waited for: the read tells nothing, and the site rests', async () => {
  const row = { id: 7, url: POSTING, atsJobId: 'fiction-7', atsType: null, atsToken: null }, began = Date.now(); let asked = 0;
  check.resting.clear();
  try {
    const silent = { http: { fetch: () => { asked += 1; return new Promise(() => {}); } } };
    const found = await check.read(silent, row, { waitMs: 60 });
    assert.deepEqual([found.verdict, found.reads, asked], ['unread', 1, 1]);
    assert.ok(Date.now() - began < 2000, 'it gave up at its own limit');
    const again = await check.read(silent, row, { waitMs: 60 });
    assert.deepEqual([again.verdict, asked], ['unread', 1], 'and the site is not asked again while it rests');
  } finally { check.resting.clear(); }
});

/**
 * @description Open job 7's Send step for one made-up person, at the address Career serves it. Career's approval and Saved
 * answers routes are the real ones on the harness; the job's own read is built from the person's store (its state and
 * its board note as they are now); the kernel's Job Apply device route answers one chosen, connected computer.
 * @returns {Promise<{page:object,context:object,posts:string[]}>}
 */
async function open(person, size) {
  const context = await browser.newContext({ ...size, locale: 'en-US', timezoneId: 'UTC' }), posts = [];
  const computer = { id: 'orbit-laptop', clientId: 'orbit-laptop', kind: 'orbit', hostname: 'Dana’s laptop', platform: 'linux', arch: 'x64', connected: true, canControl: true,
    tools: ['browser.control'], features: ['holds-person-mark', 'browser-apply'], owned: true, available: true, state: 'ready' };
  const job = () => { const state = saved(person), status = person.signal().status; return board.decorateJob({ version: 1, jobs: { 7: state } }, { id: 7, company: 'Example Freight Co', title: 'Office Manager', status, favorite: true, active: 1, has_resume: true, has_cover: true,
    workplaceType: 'onsite', location: 'Springfield, IL', url: POSTING, description: 'A made-up description.', generated_at: person.signal().generated_at || state.completedAt,
    application: { needsGeneration: false, draft: { revision: 1, guidance: '', experienceIds: [] } } }); };
  await context.route('**/*', async (route) => {
    const req = route.request(), url = new URL(req.url()), p = url.pathname, json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (url.origin !== ORIGIN) return route.abort();
    if (p === `${API}/board-native`) return route.fulfill({ status: 200, contentType: 'text/html', body: readFileSync(join(tools, 'career-application.html')) });
    const asset = p.match(/^\/api\/career-hunter\/static\/([\w.-]+)$/);
    if (asset && existsSync(join(tools, asset[1]))) return route.fulfill({ status: 200, contentType: asset[1].endsWith('.css') ? 'text/css' : 'application/javascript', body: readFileSync(join(tools, asset[1])) });
    if (/^\/api\/career-hunter\/(apply-review|apply-runs|apply-batch|saved-answers|regenerate)/.test(p)) {
      if (req.method() !== 'GET') posts.push(p.replace(API, ''));
      const answer = await fetch(h.origin + p + url.search, { method: req.method(), headers: { 'content-type': 'application/json', 'x-test-person': person.sub }, body: req.postData() || undefined });
      return route.fulfill({ status: answer.status, contentType: answer.headers.get('content-type') || 'application/json', body: Buffer.from(await answer.arrayBuffer()) });
    }
    if (/^\/(shared|cockpit|ui)\//.test(p)) return route.fulfill({ status: 200, contentType: p.endsWith('.css') ? 'text/css' : 'application/javascript', body: '' });
    if (p === '/api/apply-operator/workers') return json({ workers: [computer], selectedDeviceId: computer.id, selectedDeviceName: computer.hostname, selectionConfigured: true, defaultClientId: computer.id, available: true, reason: null, observedBrowserNodes: [] });
    if (p === '/api/auth/user') return json({ authenticated: true, sub: person.sub, tenant: 'tenant-1', principal_id: person.sub });
    if (p === '/api/guest/session') return json({ guest: false });
    if (p === `${API}/jobs/7`) return json({ job: job() });
    if (p === `${API}/resume/state`) return json({ hasResume: true, roles: 3, indexing: false });
    if (p === `${API}/resume`) return route.fulfill({ status: 200, contentType: 'text/html', body: '<p>document</p>' });
    if (p === `${API}/experience-bank`) return json({ version: 1, revision: 'r1', entries: [] });
    if (p === `${API}/submission-queue`) return json({ items: [] });
    if (p === `${API}/applications`) return json({ applications: [] });
    if (p === '/api/apply/cards') return json({ cards: [], kept: [] });
    if (p === '/confirmations') return json({ confirmation: 'confirm-1' });
    return json({});
  });
  const page = await context.newPage();
  await page.goto(`${ORIGIN}${API}/board-native?view=queue&application=7&step=review`, { waitUntil: 'load' });
  return { page, context, posts };
}
const press = (size, target) => (size === PHONE ? target.tap() : target.click());
const text = async (locator) => (await locator.innerText()).replace(/\s+/g, ' ').trim();
const fits = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

for (const [label, size] of [['1366x900', COMPUTER], ['412x915', PHONE]]) {
  test(`${label}: Approve and start on a posting that is gone says so with the job’s name, starts nothing, and the Send step offers nothing to press`, async () => {
    const person = dana(`dana-page-gone-${label}`), started = h.port.started.length;
    check.resting.clear(); h.employer = gone(404);
    const { page, context, posts } = await open(person, size);
    try {
      await page.getByRole('heading', { name: 'Send your application' }).waitFor();
      await press(size, page.locator('#sendAssist').getByRole('button', { name: 'Fill it in on my Chrome' }));
      await page.getByRole('heading', { name: 'Approve Career filling in this form' }).waitFor();
      await press(size, page.getByRole('button', { name: 'Approve and start' }));
      await page.locator('#assistClosed').waitFor();
      assert.equal(await text(page.locator('#message')), CLOSED_NAMED);
      assert.match(await text(page.locator('#assistClosed')), /^The employer’s posting is no longer open: its site answered that the job is gone when Career read it on [A-Z][a-z]{2} \d{1,2}\. Career moved this job to Removed and opens nothing for it\.$/);
      assert.equal(await page.locator('#sendAssist').getByRole('button').count(), 0, 'nothing to press on the card');
      assert.equal(await page.getByRole('button', { name: 'Approve and start' }).count(), 0, 'the approval is closed');
      assert.doesNotMatch(await text(page.locator('main')), /Your approval is kept|Career recorded no approval/, 'the refusal stands as Career said it');
      assert.deepEqual(posts, ['/apply-runs'], 'one approval asked; no bind, no start');
      assert.equal(h.port.started.length, started);
      assert.equal((await runsOf(person.sub)).length, 0);
      assert.equal(person.signal().status, 'dismissed');
      assert.ok(await fits(page), 'nothing is wider than the screen');
    } finally { h.employer = null; check.resting.clear(); await context.close(); }
  });

  test(`${label}: Approve and start on a posting Career could not read opens the form as before and says under it that the posting was not read`, async () => {
    const person = dana(`dana-page-unread-${label}`), started = h.port.started.length;
    check.resting.clear(); h.employer = () => ({ status: 403, body: '{"errorCode":"S22","httpStatus":403}' });
    const { page, context } = await open(person, size);
    try {
      await press(size, page.locator('#sendAssist').getByRole('button', { name: 'Fill it in on my Chrome' }));
      await page.getByRole('heading', { name: 'Approve Career filling in this form' }).waitFor();
      await press(size, page.getByRole('button', { name: 'Approve and start' }));
      await page.locator('#assistState').waitFor();
      assert.equal(await text(page.locator('#assistState')), 'Opening the form');
      assert.equal(await text(page.locator('#assistPosting')), UNREAD);
      assert.equal(h.port.started.length, started + 1, 'the run started as before');
      assert.equal(person.signal().status, 'generated');
      assert.ok(await fits(page), 'nothing is wider than the screen');
    } finally { h.employer = null; check.resting.clear(); await context.close(); }
  });

  test(`${label}: Removed says Career removed the job and why; a job the person removed says Removed`, async () => {
    const person = dana(`dana-list-${label}`);
    assert.equal((await withEmployer(gone(410), () => approve(person.sub))).body.code, 'posting_closed');
    const row = (id, title, state) => board.decorateJob({ version: 1, jobs: { [id]: state } }, { id, title, company: 'Example Freight Co', location: 'Springfield, IL', status: 'dismissed', favorite: false, active: 1, url: POSTING });
    const jobs = [row(7, 'Office Manager', saved(person)), row(5, 'Dispatcher', {})];
    assert.equal(person.signal().status, 'dismissed');
    const { page, context } = await openScreen(browser, 'career-job-lists.html', ({ url }) => {
      const p = url.pathname;
      if (p === `${API}/jobs/stats`) return { json: { saved: 0, byStatus: [] } };
      if (p === `${API}/applications`) return { json: { applications: [] } };
      if (p === `${API}/jobs`) return { json: { jobs, exhausted: true } };
      return { json: {} };
    }, size, '?view=dismissed');
    try {
      await page.locator('.job-row[data-job-id="7"]').waitFor();
      assert.equal(await text(page.locator('.job-row[data-job-id="7"] .status')), 'Removed by Career: the employer’s posting is no longer open.');
      assert.equal(await text(page.locator('.job-row[data-job-id="5"] .status')), 'Removed');
      assert.equal(await text(page.locator('#pageDescription')), 'Jobs you removed, and jobs Career removed because the employer’s posting is no longer open. Prepare one to bring it back.');
      assert.ok(await fits(page), 'nothing is wider than the screen');
    } finally { await context.close(); }
  });
}

test('a posting already closed in the corpus (active = 0) refuses approval and Fill in several with posting_closed and zero site reads', async () => {
  const person = dana('dana-nightly-inactive'), digest = await digestOf(person.sub);
  person.deactivate(7);
  const reads = h.employerReads.length, created = h.port.created.length, started = h.port.started.length;
  const said = await withEmployer(() => { throw Error('must not read site again'); }, () => h.call('POST', '/apply-runs', { postingId: 7, packetDigest: digest, approved: true }, person.sub));
  assert.equal(said.code, 200);
  assert.deepEqual([said.body.ok, said.body.refused, said.body.code, said.body.error], [false, true, 'posting_closed', CLOSED_NAMED]);
  assert.equal(person.signal().status, 'dismissed');
  assert.equal(saved(person).postingCheck.state, 'closed');
  assert.deepEqual([h.employerReads.length, h.port.created.length, h.port.started.length], [reads, created, started]);

  const batchPerson = dana('dana-nightly-batch');
  h.job(batchPerson.sub, 8, { company: 'Sample Freight Two', url: 'https://example8.wd1.myworkdayjobs.com/en-US/External/job/Springfield-IL/Office-Manager_R8' });
  const jobs = [{ postingId: 7, packetDigest: await digestOf(batchPerson.sub, 7) }, { postingId: 8, packetDigest: await digestOf(batchPerson.sub, 8) }];
  batchPerson.deactivate(8);
  const batchReads = h.employerReads.length;
  const batchRes = await withEmployer(openPosting, () => h.call('POST', '/apply-batch', { jobs, approved: true }, batchPerson.sub));
  assert.equal(batchRes.code, 200);
  assert.deepEqual(batchRes.body.refused, [{ postingId: 8, code: 'posting_closed', why: CLOSED }]);
  assert.deepEqual(batchRes.body.queue.entries.map((entry) => entry.postingId), [7]);
  assert.equal(h.employerReads.length, batchReads + 1, 'only active job 7 triggered an employer read');
  assert.equal(batchPerson.signal(8).status, 'dismissed');
});

test('Go on checks inactive corpus rows and employer status: gone/inactive stop the run and move to Removed; 403 resumes cleanly', async () => {
  const pauseRun = async (sub) => {
    const approved = await withEmployer(openPosting, () => approve(sub));
    const runId = approved.body.run.id;
    assert.equal((await h.call('POST', `/apply-runs/${runId}/bind`, {}, sub)).code, 200);
    assert.equal((await h.call('POST', `/apply-runs/${runId}/start`, {}, sub)).code, 200);
    const synced = await h.call('POST', `/apply-runs/${runId}/sync`, {}, sub);
    assert.equal(synced.code, 200);
    const runsMod = require('../lib/career-apply-runs');
    const dir = require('../routes/career-user-store').userPaths(sub).userDir;
    runsMod.update(dir, runId, { status: 'paused', reason: 'Paused for test.' });
    return runId;
  };
  const goneSub = dana('dana-goon-404'), runGone = await pauseRun(goneSub.sub), startsBefore = h.port.started.length;
  const goOnGone = await withEmployer(gone(404), () => h.call('POST', `/apply-runs/${runGone}/go-on`, {}, goneSub.sub));
  assert.equal(goOnGone.code, 200);
  assert.deepEqual([goOnGone.body.ok, goOnGone.body.refused, goOnGone.body.code, goOnGone.body.error], [false, true, 'posting_closed', CLOSED_NAMED]);
  assert.equal(h.port.started.length, startsBefore, 'no attempt started for gone Go on');
  assert.equal(goneSub.signal().status, 'dismissed');
  assert.equal(saved(goneSub).postingCheck.state, 'closed');
  assert.equal((await runsOf(goneSub.sub))[0].status, 'stopped');

  const inactivePerson = dana('dana-goon-inactive'), runInactive = await pauseRun(inactivePerson.sub);
  inactivePerson.deactivate(7);
  const readsBefore = h.employerReads.length, startsInactive = h.port.started.length;
  const goOnInactive = await withEmployer(() => { throw Error('must not hit employer'); }, () => h.call('POST', `/apply-runs/${runInactive}/go-on`, {}, inactivePerson.sub));
  assert.deepEqual([goOnInactive.body.code, goOnInactive.body.error], ['posting_closed', CLOSED_NAMED]);
  assert.deepEqual([h.employerReads.length, h.port.started.length], [readsBefore, startsInactive]);
  assert.equal((await runsOf(inactivePerson.sub))[0].status, 'stopped');

  const refusedPerson = dana('dana-goon-403'), runRefused = await pauseRun(refusedPerson.sub), startsRefused = h.port.started.length;
  const goOnRefused = await withEmployer(() => ({ status: 403, body: '{"errorCode":"S22","httpStatus":403}' }), () => h.call('POST', `/apply-runs/${runRefused}/go-on`, {}, refusedPerson.sub));
  assert.equal(goOnRefused.code, 200);
  assert.equal(goOnRefused.body.ok, true);
  assert.equal(h.port.started.length, startsRefused + 1, '403 still does not close and resumes');
});

for (const [label, size] of [['1366x900', COMPUTER], ['412x915', PHONE]]) {
  test(`${label}: pressing Go on when the posting closed stops the run, shows the closed card, and starts nothing`, async () => {
    const person = dana(`dana-page-goon-${label}`), approved = await withEmployer(openPosting, () => approve(person.sub)), runId = approved.body.run.id;
    assert.equal((await h.call('POST', `/apply-runs/${runId}/bind`, {}, person.sub)).code, 200);
    assert.equal((await h.call('POST', `/apply-runs/${runId}/start`, {}, person.sub)).code, 200);
    require('../lib/career-apply-runs').update(person.dir, runId, { status: 'paused', reason: 'Stopped before review.' });
    const started = h.port.started.length;
    check.resting.clear(); h.employer = gone(404);
    const { page, context } = await open(person, size);
    try {
      const goBtn = page.getByRole('button', { name: 'Go on — fill in again from where it was', exact: true });
      await goBtn.waitFor();
      await press(size, goBtn);
      await page.locator('#assistClosed').waitFor();
      assert.equal(await text(page.locator('#message')), CLOSED_NAMED);
      assert.equal(h.port.started.length, started);
      assert.equal(person.signal().status, 'dismissed');
      assert.equal((await runsOf(person.sub))[0].status, 'stopped');
      assert.ok(await fits(page));
    } finally { h.employer = null; check.resting.clear(); await context.close(); }
  });
}
