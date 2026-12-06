/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                  | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.39 (the owner on production, 2026-12-04, on a job whose letter was a week old: "I click the approve button to regenerate and get the same error. nothing is getting submitted"): the whole loop from Approve and start on documents a day old to the form opening, in Chromium at 1366x900 and 412x915, over Career's real approval and Generate again routes on made-up people's real stores, on a host that drops the store writes of every request answered 400 or above, as the kernel does (tests/helpers/career-apply-fixture.mjs kernelWriteRule; kernel crates/host-process/src/host/career.rs). The engine's run of Generate again and the kernel's Job Apply device routes are stood in. Also over the same host, without a page: a second Approve while the job is in line, documents written again that still do not match, a rewrite of an earlier day, and Go on after a refused start. Red on 1.80.38: the first Approve was answered 409, the host dropped its writes, Generate again held no job, the page repeated Career is writing them again now with Your approval is kept, and no later press changed anything.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Career 1.81.3: earlier-day cover letters restamp to today's submission date without rewriting the résumé; keep the 1.80.39 #assistRewrite -> #assistNew loop covered via a real record date mismatch (Apr 2018 vs Apr 2019), and prove a day-old cover letter approves on the first press with zero engine generation.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { playwright, tools, ORIGIN, PHONE } from './helpers/ux-page.mjs';
import { applyHarness, writeLetter, WORKDAY } from './helpers/career-apply-fixture.mjs';

const require = createRequire(import.meta.url);
const API = '/api/career-hunter', DAY = 24 * 60 * 60 * 1000, COMPUTER = { viewport: { width: 1366, height: 900 } };
const NEW = 'The documents are new. Press Approve and start.';
const NEXT = 'When this page says the documents are new, press Approve and start again.';
/** A day as the documents check names it: "December 3, 2026", in the zone a letter is dated in. */
const dayWords = (ms) => new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', month: 'long', day: 'numeric', year: 'numeric' }).format(new Date(ms));
const stale = () => 'résumé: the email on it is not the email in your record';
let browser, h, board;
before(async () => { browser = await playwright().chromium.launch({ headless: true }); h = await applyHarness({ kernelWrites: true }); board = require('../lib/career-board-state'); });
after(async () => { await browser?.close(); await h?.stop(); });

/** A made-up person whose one prepared job (7, Office Manager) has an outdated email on its snapshot that triggers documents_rewriting. */
function personWithOldDocuments(sub, days = 1) {
  const person = h.person(sub), then = Date.now() - days * DAY;
  writeLetter(person.folder, then);
  const appFile = join(person.folder, 'application.json'), rec = JSON.parse(readFileSync(appFile, 'utf8'));
  rec.profile_snapshot.profile.email = 'old@example.test';
  writeFileSync(appFile, JSON.stringify(rec, null, 2));
  board.updateBoardState(person.dir, 7, { completedAt: new Date(then).toISOString() });
  return person;
}
const saved = (person) => board.readBoardState(person.dir).jobs[7] || {};
const queueOf = async (sub) => (await h.call('GET', '/regenerate', null, sub)).body.queue;
const runsOf = async (sub) => (await h.call('GET', '/apply-runs?postingId=7', null, sub)).body.runs;
/** Approve job 7's packet as it is now, as the page's Approve and start sends it. */
async function approve(sub) {
  const review = await h.call('GET', '/apply-review/7', null, sub);
  assert.equal(review.code, 200, JSON.stringify(review.body));
  return h.call('POST', '/apply-runs', { postingId: 7, packetDigest: review.body.packetDigest, approved: true }, sub);
}
/** Move the person's Generate again queue on until it holds nothing open, as the page and their background job do. */
async function writeAgain(sub) {
  for (let step = 0; step < 8; step += 1) {
    const moved = await h.call('POST', '/regenerate/advance', {}, sub);
    assert.equal(moved.code, 200, JSON.stringify(moved.body));
    if (moved.body.queue.state === 'done') return moved.body.queue;
  }
  throw new Error('Generate again did not finish');
}

/**
 * @description Open job 7's Send step for one made-up person, at the address Career serves it. Career's approval, Saved
 * answers and Generate again routes are the real ones on the harness; the job's own read is built from the person's
 * store; the kernel's Job Apply device route answers one chosen, connected computer that can fill in a form.
 * @returns {Promise<{page:object,context:object,posts:string[]}>}
 */
async function open(person, size) {
  const context = await browser.newContext({ ...size, locale: 'en-US', timezoneId: 'UTC' }), posts = [];
  const computer = { id: 'orbit-laptop', clientId: 'orbit-laptop', kind: 'orbit', hostname: 'Dana’s laptop', platform: 'linux', arch: 'x64', connected: true, canControl: true,
    tools: ['browser.control'], features: ['holds-person-mark', 'browser-apply'], owned: true, available: true, state: 'ready' };
  const job = () => { const state = saved(person); return { id: 7, company: 'Example Freight Co', title: 'Office Manager', status: 'generated', favorite: true, active: 1, has_resume: true, has_cover: true,
    workplaceType: 'onsite', location: 'Springfield, IL', url: WORKDAY, description: 'A made-up description.', generated_at: person.signal().generated_at || state.completedAt, board: state,
    application: { needsGeneration: false, draft: { revision: 1, guidance: '', experienceIds: [] } } }; };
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
  test(`${label}: Approve and start on documents a day old writes them again and, on the next press, opens the form`, async () => {
    const person = personWithOldDocuments(`dana-loop-${label}`), started = h.port.started.length, was = stale();
    const { page, context, posts } = await open(person, size);
    try {
      await page.getByRole('heading', { name: 'Send your application' }).waitFor();
      await press(size, page.locator('#sendAssist').getByRole('button', { name: 'Fill it in on my Chrome' }));
      await page.getByRole('heading', { name: 'Approve Career filling in this form' }).waitFor();
      await press(size, page.getByRole('button', { name: 'Approve and start' }));
      // The refusal: it names the job, and what it says Career is doing is so on a host that drops a refused request's writes.
      await page.locator('#assistRewrite').waitFor();
      assert.equal(await text(page.locator('#assistRewriteTitle')), 'Career is writing the documents again');
      assert.equal(await text(page.locator('#assistRewriteLine')), `Career’s documents for Office Manager did not match your record (${was}). Career is writing them again now. ${NEXT}`);
      assert.doesNotMatch(await text(page.locator('main')), /Your approval is kept/, 'no approval was recorded, and the page does not say one was');
      assert.equal(await page.getByRole('button', { name: 'Approve and start' }).count(), 0, 'nothing to press again while Career writes');
      assert.ok(await fits(page), 'nothing is wider than the screen');
      assert.equal(h.dropped.filter((drop) => drop.sub === person.sub).length, 0, 'the refusal was answered under 400, so the host dropped nothing of it');
      // The page moves Generate again on by itself; the stood-in engine writes the job once.
      await page.locator('#assistNew').waitFor({ timeout: 30000 });
      assert.equal(await text(page.locator('#assistNew')), NEW);
      assert.deepEqual(h.generated.filter((made) => made.sub === person.sub).map((made) => made.id), [7], 'Generate again wrote this job, once');
      assert.equal((await queueOf(person.sub)).entries.find((entry) => entry.postingId === 7)?.state, 'done');
      assert.match(readFileSync(join(person.folder, 'CoverLetter.html'), 'utf8'), new RegExp(dayWords(Date.now()).replace(/(\d+),/, '0?$1,')), 'the letter carries today’s date');
      assert.equal((await runsOf(person.sub)).length, 0, 'writing the documents again approved and started nothing');
      assert.equal(h.port.started.length, started);
      assert.equal(await page.getByRole('heading', { name: 'Approve Career filling in this form' }).count(), 1, 'the approval is shown again, from the new documents');
      for (const button of await page.locator('footer.footer button').all()) assert.ok(Math.round((await button.boundingBox()).height) >= 44, 'a 44px target');
      assert.ok(await fits(page), 'nothing is wider than the screen');
      // One press starts it.
      await press(size, page.getByRole('button', { name: 'Approve and start' }));
      await page.locator('#assistState').waitFor();
      assert.equal(await text(page.locator('#assistState')), 'Opening the form');
      assert.equal((await runsOf(person.sub)).length, 1, 'his second press is the approval');
      assert.equal(h.port.started.length, started + 1);
      assert.equal(saved(person).documentsCheck ?? null, null, 'clean documents clear what the check kept');
      assert.deepEqual(posts.filter((path) => path === '/apply-runs').length, 2, 'two presses, two approvals asked');
    } finally { await context.close(); }
  });
}

test('the first refusal is answered under 400 with the job named, and its writes are the person’s: the check on the job, the job in Generate again', async () => {
  const person = personWithOldDocuments('dana-first');
  const said = await approve(person.sub);
  assert.equal(said.code, 200);
  assert.deepEqual([said.body.ok, said.body.refused, said.body.code], [false, true, 'documents_rewriting']);
  assert.equal(said.body.error, `Career’s documents for Office Manager did not match your record (${stale()}). Career is writing them again now. ${NEXT}`);
  assert.deepEqual([said.body.documents.state, said.body.documents.queued, said.body.documents.job], ['writing', true, 'Office Manager']);
  assert.ok(Number.isFinite(Date.parse(said.body.documents.since)));
  const queue = await queueOf(person.sub);
  assert.deepEqual(queue.entries.map((entry) => [entry.postingId, entry.state]), [[7, 'queued']], 'Generate again holds the job');
  assert.match(queue.entries[0].retry, /^Writing again: résumé: the email on it /, 'with why on its line');
  assert.equal(saved(person).documentsCheck.final, false);
  assert.equal((await runsOf(person.sub)).length, 0);
});

test('a second Approve while the job is still in line says it is still being written and since when, and queues nothing more', async () => {
  const person = personWithOldDocuments('dana-still');
  const first = await approve(person.sub), second = await approve(person.sub);
  assert.equal(second.code, 200);
  assert.equal(second.body.code, 'documents_rewriting');
  assert.equal(second.body.error, `Career is still writing the documents for Office Manager again; it began less than a minute ago. ${NEXT}`);
  assert.notEqual(second.body.error, first.body.error, 'never the same refusal again');
  assert.equal(second.body.documents.since, first.body.documents.since, 'counted from when the job went in line');
  assert.equal((await queueOf(person.sub)).entries.length, 1, 'still one entry');
});

test('documents written again that still do not match are refused with which and what to do, and the job is kept for Didn’t go through', async () => {
  const person = personWithOldDocuments('dana-mismatch');
  assert.equal((await approve(person.sub)).body.code, 'documents_rewriting');
  // The rewrite gets the first job's dates wrong, as production 1.79.3 once wrote them.
  h.rewrites = (record, who) => { if (who.sub === person.sub) record.generated.resume.experience[0].span = 'Apr 2018 to Present'; };
  try { await writeAgain(person.sub); } finally { h.rewrites = null; }
  const said = await approve(person.sub);
  assert.equal(said.code, 200);
  assert.deepEqual([said.body.refused, said.body.code, said.body.documents.state], [true, 'documents_mismatch', 'mismatch']);
  assert.equal(said.body.error, 'Career wrote the documents for Office Manager again and they still do not match your record: résumé: dates for Office Manager should read Apr 2019 to Present. Go back to step 1 · Tailor and press Generate résumé & cover letter, or correct them in step 2 · Review documents.');
  assert.equal(saved(person).documentsCheck.final, true, 'kept, on a host that drops a refused request’s writes');
  const listed = await h.call('GET', '/didnt-go-through', null, person.sub);
  assert.equal(listed.code, 200);
  assert.match(JSON.stringify(listed.body), /Career’s documents did not match your record: résumé: dates for Office Manager should read Apr 2019 to Present\./, 'Didn’t go through lists it with its words');
  assert.equal((await queueOf(person.sub)).entries.filter((entry) => entry.state !== 'done').length, 0, 'and it is not written a second time');
});

test('documents Career wrote again on an earlier day are written again today, not held against the job', async () => {
  const person = personWithOldDocuments('dana-earlier');
  // Two days ago the check refused them; yesterday they were written again and nobody approved; today the letter is a day old.
  board.updateBoardState(person.dir, 7, { documentsCheck: { at: new Date(Date.now() - 2 * DAY).toISOString(), problems: ['cover letter: dated an earlier day'], final: false } });
  const said = await approve(person.sub);
  assert.deepEqual([said.code, said.body.code, said.body.documents.queued], [200, 'documents_rewriting', true]);
  assert.equal(saved(person).documentsCheck.final, false);
  await writeAgain(person.sub);
  const again = await approve(person.sub);
  assert.deepEqual([again.code, again.body.ok], [200, true], JSON.stringify(again.body));
});

test('Go on after a refused start keeps the ticket it bound, on a host that drops a refused request’s writes', async () => {
  const person = h.person('dana-go-on'), sub = person.sub;
  writeLetter(person.folder, Date.now());
  const approved = await approve(sub);
  assert.deepEqual([approved.code, approved.body.ok], [200, true], JSON.stringify(approved.body));
  const id = approved.body.run.id, bound = await h.call('POST', `/apply-runs/${id}/bind`, {}, sub), first = bound.body.run.nativeTicketId;
  h.port.refuseStart = Object.assign(Error('Your chosen Job Apply device is not connected.'), { code: 'apply_device_unavailable' });
  try {
    const refused = await h.call('POST', `/apply-runs/${id}/start`, {}, sub);
    assert.deepEqual([refused.code, refused.body.code], [409, 'apply_device_unavailable'], 'a start that wrote nothing is refused as before');
    h.port.ticketStatus.set(first, 'failed');
    const again = await h.call('POST', `/apply-runs/${id}/go-on`, {}, sub);
    assert.deepEqual([again.code, again.body.ok, again.body.refused, again.body.code], [200, false, true, 'apply_device_unavailable']);
    assert.equal(again.body.error, 'Your chosen Job Apply device is not connected.');
    const now = (await runsOf(sub))[0].nativeTicketId;
    assert.notEqual(now, first, 'the fresh ticket Go on bound is the run’s ticket');
    assert.equal(now, h.port.created.at(-1) && 'a2000000-0000-0000-0000-00000000000' + h.port.created.length);
  } finally { h.port.refuseStart = null; }
});

test('a cover letter written yesterday approves on the first press with zero engine generation and today’s submission date', async () => {
  const person = h.person('dana-yesterday-clean'), then = Date.now() - DAY;
  writeLetter(person.folder, then);
  board.updateBoardState(person.dir, 7, { completedAt: new Date(then).toISOString() });
  const approved = await approve(person.sub);
  assert.deepEqual([approved.code, approved.body.ok], [200, true], JSON.stringify(approved.body));
  assert.deepEqual(h.generated.filter((made) => made.sub === person.sub), [], 'zero engine regeneration');
  assert.equal(await queueOf(person.sub), null, 'nothing queued in Generate again');
  assert.match(readFileSync(join(person.folder, 'CoverLetter.html'), 'utf8'), new RegExp(dayWords(Date.now()).replace(/(\d+),/, '0?$1,')));
});
