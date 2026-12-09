/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                  | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.38 (the owner, 2026-12-04, on a job in Getting ready whose documents were prepared: "there is no path to submit them"; and: "i connected everything properly so there is a process problem"). The shipped My jobs and job pages in Chromium at 1440x900 and 412x915, for made-up people: every Career call goes to Career's real routes on the person's real store (the approval, the run, Saved answers and Applications paused); the job list and the kernel's own routes are stood in, the Job Apply device routes with the shape the kernel answers (crates/api/src/browser_observations.rs: the saved choice, each computer, selected_apply_device_not_connected). Red on 1.80.37: with a saved Job Apply computer that is no longer one of the person's computers, and two of them connected and able, Send drew no Fill it in on my Chrome and said No computer is connected, and Getting ready had no way to start one. Now Send and Getting ready say the choice is gone and offer each connected computer; one press saves it with the kernel's own PUT and, on Send, opens the approval of the exact packet, which starts nothing until Approve and start. With no choice and two able computers Career asks which, and the page does not say none is connected. The kernel's reason selected_apply_device_gone, and a reason Career does not know for a chosen computer that is switched off, both give the same one-press choice and never No computer is connected. With no choice and the person's only computer switched off, Send says none is connected with Check again, and My jobs shows no panel. A chosen computer whose Chrome is not linked says so with Check again. A row with documents has Fill it in on my Chrome and opens that approval. While Applications paused is on, Send and My jobs say so with Turn the pause off, which switches it off in the person's store; until then nothing starts. Each button is a 44px target and nothing is wider than the screen.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | Career 1.81.0 (92e6852): expect platform-labeled computer names ('<hostname>, your Linux computer') for workers declaring platform: 'linux'.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.40 (the owner's design, 2026-12-04: the page says which computer Career applies from and he can change it there). At both sizes: Step 3 · Send says Career applies from <computer name> with Change computer, which lists his connected computers only (the one in use, a Use button for the other that can fill in a form, why a third cannot; one that is not connected is not listed); Keep saves nothing; Use sends the kernel's own PUT /api/apply-operator/workers with that computer and nothing else, the line names it, no approval opens and nothing starts, and the next approval names it. Getting ready says the same line with Change computer above the jobs; Saved does not; with one connected computer the list says no other is connected. Two older expectations moved with the words: the Send card said On <name>, and Getting ready's panel hid once a computer was picked.
 * 4 | maintainer@emeraldcoastsystemsgroup.com | Career 1.81.2: verify missing email and missing name+email prompt cleanly in #assistContactForm (refusing blank/invalid inputs without mutating career_db.json), save atomically into career_db.json via POST /apply-contact, wait smoothly through document regeneration (#assistRewrite -> #assistNew), pass Approve and start on the first press, support Change name or email from Approval, and match #assistDoes Submit wording across both Saved answers choices.
 * 5 | maintainer@emeraldcoastsystemsgroup.com | Career 1.82.0: move the steady-state "Career applies from <computer>" status card (#applyReadyFrom / Change computer) off Prepared onto Home (/api/career-hunter/home) while keeping missing/broken device alerts on Prepared.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { playwright, tools, ORIGIN, PHONE, DESKTOP } from './helpers/ux-page.mjs';
import { applyHarness, WORKDAY } from './helpers/career-apply-fixture.mjs';

const require = createRequire(import.meta.url);
const API = '/api/career-hunter', ABLE = ['holds-person-mark', 'browser-apply'];
const GONE = 'The computer you chose for applying is no longer on your account. A computer that was set up again is listed as a new one.';
let browser, h, board, store;
before(async () => { browser = await playwright().chromium.launch({ headless: true }); h = await applyHarness({ kernelWrites: true }); board = require('../lib/career-board-state'); store = require('../routes/career-user-store'); });
after(async () => { await browser?.close(); await h?.stop(); });

/** One of the person's computers as the kernel lists it. */
const computer = (id, hostname, more = {}) => ({ id, clientId: id, kind: 'orbit', hostname, platform: 'linux', arch: 'x64', connected: true, canControl: true,
  tools: ['browser.control'], features: ABLE, owned: true, available: true, state: 'ready', ...more });
const laptop = () => computer('orbit-laptop', 'Dana’s laptop'), desk = () => computer('orbit-desk', 'Dana’s desk computer');
/**
 * @description The kernel's Job Apply device routes for one made-up person: the answer of GET and PUT
 * /api/apply-operator/workers as the kernel shapes it, and every PUT it was sent.
 * @param {object[]} workers The person's computers. @param {string|null} chosen The saved choice, which may name none of them.
 * @returns {{puts:object[],chosen:string|null,answer:Function,put:Function}}
 */
function jobApply(workers, chosen) {
  const kernel = { puts: [], chosen };
  kernel.answer = () => {
    const hit = workers.find((worker) => worker.id === kernel.chosen), available = hit?.available === true;
    if (!kernel.chosen) return { workers, selectedDeviceId: null, selectedDeviceName: null, selectionConfigured: false, defaultClientId: null, available: false, reason: 'application_submission_dispatcher_not_connected', observedBrowserNodes: [] };
    return { workers, selectedDeviceId: kernel.chosen, selectedDeviceName: hit?.hostname ?? null, selectionConfigured: true, defaultClientId: available ? kernel.chosen : null, available,
      reason: available ? null : 'selected_apply_device_not_connected', observedBrowserNodes: [] };
  };
  kernel.put = (body) => {
    kernel.puts.push(body);
    if (!workers.some((worker) => worker.id === body.deviceId)) return { status: 403, body: { error: 'deny_tier', detail: 'You can only choose a device connected to your own account.' } };
    kernel.chosen = body.deviceId;
    return { status: 200, body: kernel.answer() };
  };
  return kernel;
}
const listJob = (id, company, extra = {}) => ({ id, company, title: 'Office Manager', status: 'generated', favorite: true, active: 1, has_resume: 1, has_cover: 1, workplaceType: 'onsite',
  location: 'Springfield, IL', url: id === 7 ? WORKDAY : `https://example${id}.wd1.myworkdayjobs.com/job/${id}`, description: 'A made-up description.', board: { favorite: true, savedAt: '2026-11-20T15:00:00Z' }, ...extra });
const JOBS = [listJob(7, 'Example Freight Co'), listJob(11, 'Sample Freight Five', { status: 'promoted', has_resume: 0, has_cover: 0 })];

/**
 * @description Open My jobs or a job's page for one made-up person, at the address Career serves them. Career's apply
 * and Saved answers routes are the real ones; the job list and the kernel's routes are stood in.
 * @returns {Promise<{page:object,context:object}>}
 */
async function open(sub, size, query, kernel) {
  const context = await browser.newContext({ ...size, locale: 'en-US', timezoneId: 'UTC' });
  await context.route('**/*', async (route) => {
    const req = route.request(), url = new URL(req.url()), p = url.pathname, json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (url.origin !== ORIGIN) return route.abort();
    if (p === `${API}/home`) return route.fulfill({ status: 200, contentType: 'text/html', body: readFileSync(join(tools, 'career-home.html')) });
    // The page the real route serves at this address (routes/career-surface-routes.js): a job's page when it names one.
    if (p === `${API}/board-native`) return route.fulfill({ status: 200, contentType: 'text/html', body: readFileSync(join(tools, /^[1-9]\d{0,14}$/.test(url.searchParams.get('application') || '') ? 'career-application.html' : 'career-job-lists.html')) });
    const asset = p.match(/^\/api\/career-hunter\/static\/([\w.-]+)$/);
    if (asset && existsSync(join(tools, asset[1]))) return route.fulfill({ status: 200, contentType: asset[1].endsWith('.css') ? 'text/css' : 'application/javascript', body: readFileSync(join(tools, asset[1])) });
    if (/^\/api\/career-hunter\/(apply-review|apply-runs|apply-batch|saved-answers|apply-contact|regenerate)/.test(p)) {
      const answer = await fetch(h.origin + p + url.search, { method: req.method(), headers: { 'content-type': 'application/json', 'x-test-person': sub }, body: req.postData() || undefined });
      return route.fulfill({ status: answer.status, contentType: answer.headers.get('content-type') || 'application/json', body: Buffer.from(await answer.arrayBuffer()) });
    }
    if (/^\/(shared|cockpit|ui)\//.test(p)) return route.fulfill({ status: 200, contentType: p.endsWith('.css') ? 'text/css' : 'application/javascript', body: '' });
    if (p === '/api/apply-operator/workers') {
      if (req.method() === 'GET') return json(kernel.answer());
      if (req.method() === 'PUT') { const said = kernel.put(JSON.parse(req.postData())); return json(said.body, said.status); }
      return json({ error: 'method' }, 405);
    }
    if (p === '/api/auth/user') return json({ authenticated: true, sub, tenant: 'tenant-1', principal_id: sub });
    if (p === '/api/guest/session') return json({ guest: false });
    if (p === `${API}/jobs`) return json({ jobs: JOBS, exhausted: true, exclusions: [], home: { known: true, label: 'Springfield, IL', radiusMiles: 50, line: '', settingsUrl: `${API}/settings` } });
    const one = p.match(/^\/api\/career-hunter\/jobs\/(\d+)$/);
    if (one) {
      const n = Number(one[1]), base = JOBS.find((job) => job.id === n), dir = store.userPaths(sub).userDir;
      const b = existsSync(dir) ? (board.readBoardState(dir).jobs[n] || {}) : {};
      const sigDb = store.openUserDb(sub);
      let sig = null; if (sigDb) { try { sig = sigDb.prepare('SELECT generated_at FROM user_signals WHERE posting_id=?').get(n); } finally { sigDb.close(); } }
      return json({ job: { ...base, has_resume: true, has_cover: true, generated_at: sig?.generated_at || b.completedAt || '2026-11-20T12:00:00.000Z', board: b, application: { needsGeneration: false, draft: { revision: 1, guidance: '', experienceIds: [] } } } });
    }
    if (p === `${API}/jobs/stats`) return json({ saved: JOBS.length, byStatus: [] });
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
  const dest = query === '__home__' ? `${ORIGIN}${API}/home` : `${ORIGIN}${API}/board-native?${query}`;
  await page.goto(dest, { waitUntil: 'load' });
  return { page, context };
}
const SEND = 'view=queue&application=7&step=review', READY = 'view=queue';
const press = (size, target) => (size === PHONE ? target.tap() : target.click());
const fits = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
const text = async (locator) => (await locator.innerText()).replace(/\s+/g, ' ').trim();
const names = (locator) => locator.evaluateAll((nodes) => nodes.map((node) => node.textContent.replace(/\s+/g, ' ').trim()));
const tall = async (locator) => Math.round((await locator.boundingBox()).height);
/** The person's runs of job 7, read from Career's own route. */
const runs = async (sub) => (await h.call('GET', '/apply-runs?postingId=7', null, sub)).body.runs;
/** Applications paused as the person's store keeps it. */
const paused = (person) => JSON.parse(readFileSync(join(person.dir, 'apply_profile.json'), 'utf8')).applications_paused;
/** Switch Applications paused on for a made-up person through Career's own route, as the Saved answers switch does. */
async function pause(sub) {
  const now = await h.call('GET', '/saved-answers', null, sub), said = await h.call('POST', '/saved-answers', { revision: now.body.revision, paused: { on: true } }, sub);
  assert.equal(said.code, 200); assert.equal(said.body.paused.on, true);
}
const dbProfile = (person) => JSON.parse(readFileSync(join(person.dir, 'career_db.json'), 'utf8')).profile;
const REFUSAL = /Add your name and email to your record/;
async function sendStep(page) {
  await page.getByRole('heading', { name: 'Send your application' }).waitFor();
  await page.locator('#sendComputer:not(:has([role="status"]))').waitFor();
}

for (const [label, size] of [['computer', DESKTOP], ['phone', PHONE]]) {
  test(`${label}: Send with a Job Apply computer that is gone says so, offers each connected one, and one press saves it and opens the approval`, async () => {
    const sub = `dana-gone-${label}`; h.person(sub);
    const kernel = jobApply([laptop(), desk()], 'orbit-retired'), started = h.port.started.length;
    const { page, context } = await open(sub, size, SEND, kernel);
    try {
      await sendStep(page);
      await page.locator('#sendAssist').waitFor();
      assert.equal(await text(page.locator('#sendAssist h3')), 'Submit with Chrome');
      assert.equal(await text(page.locator('#assistDevice')), GONE, 'the card says the saved choice is gone');
      assert.deepEqual(await names(page.locator('#sendAssist button')), ['Use Dana’s laptop, your Linux computer', 'Use Dana’s desk computer, your Linux computer'], 'and offers each connected computer that can fill in a form');
      assert.doesNotMatch(await text(page.locator('main')), /No computer is connected/, 'two computers are connected: the page never says none is');
      assert.match(await text(page.locator('#computerNeeded')), /^The computer you chose for applying is no longer on your account\./);
      assert.ok((await page.locator('#sendAssist').boundingBox()).y < (await page.locator('.send-ways').boundingBox()).y, 'it is the first way to send');
      for (const button of await page.locator('#sendAssist button').all()) assert.ok(await tall(button) >= 44, 'a 44px target');
      assert.ok(await fits(page), 'nothing is wider than the screen');
      assert.deepEqual(kernel.puts, [], 'Career saved no choice by itself');
      await press(size, page.getByRole('button', { name: 'Use Dana’s desk computer, your Linux computer' }));
      await page.getByRole('heading', { name: 'Approve Career filling in this form' }).waitFor();
      assert.deepEqual(kernel.puts, [{ deviceId: 'orbit-desk' }], 'the one press saved that computer with the kernel’s own request');
      assert.match(await text(page.locator('main')), /Your computer Dana’s desk computer, your Linux computer \(ready\)/, 'the approval names the computer he picked');
      assert.equal((await runs(sub)).length, 0, 'choosing a computer approves and starts nothing');
      assert.equal(h.port.started.length, started);
      await press(size, page.getByRole('button', { name: 'Approve and start' }));
      await page.locator('#assistState').waitFor();
      assert.equal(await text(page.locator('#assistState')), 'Opening the form');
      assert.equal((await runs(sub)).length, 1, 'his Approve and start is what starts it');
      assert.equal(h.port.started.length, started + 1);
    } finally { await context.close(); }
  });

  test(`${label}: with no choice saved and two computers that can fill in a form, Send asks which; a refused save changes nothing and says why`, async () => {
    const sub = `dana-two-${label}`; h.person(sub);
    const kernel = jobApply([laptop(), desk()], null);
    const { page, context } = await open(sub, size, SEND, kernel);
    try {
      await sendStep(page);
      assert.equal(await text(page.locator('#assistDevice')), 'More than one of your computers can fill in a form.');
      assert.deepEqual(await names(page.locator('#sendAssist button')), ['Use Dana’s laptop, your Linux computer', 'Use Dana’s desk computer, your Linux computer']);
      assert.equal(await page.locator('#sendAssist .btn.primary').count(), 0, 'neither is picked for him');
      assert.equal(await text(page.locator('#computerNeeded')), 'You have not chosen a computer for Career to send from, so Career cannot send this for you yet. Choose one under Submit with Chrome, above. You can apply yourself with the buttons above.',
        'two computers are connected: the page never says none is');
      kernel.put = (body) => { kernel.puts.push(body); return { status: 403, body: { error: 'deny_tier', detail: 'You can only choose a device connected to your own account.' } }; };
      await press(size, page.getByRole('button', { name: 'Use Dana’s laptop, your Linux computer' }));
      await page.locator('#message.error').waitFor();
      assert.equal(await text(page.locator('#message')), 'You can only choose a device connected to your own account.');
      assert.equal(await page.getByRole('heading', { name: 'Approve Career filling in this form' }).count(), 0);
      assert.equal((await runs(sub)).length, 0);
    } finally { await context.close(); }
  });

  test(`${label}: whatever reason the kernel gives for a chosen computer it cannot use, Send offers the choice and never says No computer is connected`, async () => {
    const sub = `dana-reasons-${label}`; h.person(sub);
    // A kernel that tells a choice that is gone from one that is not connected says so itself, with no name for it.
    const gone = jobApply([laptop(), desk()], 'orbit-retired'), read = gone.answer;
    gone.answer = () => ({ ...read(), reason: gone.chosen === 'orbit-retired' ? 'selected_apply_device_gone' : null });
    let opened = await open(sub, size, SEND, gone);
    try {
      await sendStep(opened.page);
      assert.equal(await text(opened.page.locator('#assistDevice')), GONE);
      assert.deepEqual(await names(opened.page.locator('#sendAssist button')), ['Use Dana’s laptop, your Linux computer', 'Use Dana’s desk computer, your Linux computer']);
      assert.equal(await text(opened.page.locator('#computerNeeded')), `${GONE} Choose one under Submit with Chrome, above. You can apply yourself with the buttons above.`);
    } finally { await opened.context.close(); }
    // A reason Career has never heard of, for a chosen computer that is listed and switched off, while another can apply.
    const off = computer('orbit-laptop', 'Dana’s laptop', { connected: false, available: false, state: 'offline' }), odd = jobApply([off, desk()], 'orbit-laptop'), was = odd.answer;
    odd.answer = () => ({ ...was(), ...(odd.chosen === 'orbit-laptop' ? { reason: 'a_reason_career_does_not_know' } : {}) });
    opened = await open(sub, size, SEND, odd);
    try {
      await sendStep(opened.page);
      assert.equal(await text(opened.page.locator('#assistDevice')), 'Dana’s laptop, your Linux computer is not connected right now.');
      assert.deepEqual(await names(opened.page.locator('#sendAssist button')), ['Use Dana’s desk computer, your Linux computer'], 'the one computer that can apply is offered; Career does not switch to it by itself');
      assert.deepEqual(odd.puts, []);
      assert.equal(await text(opened.page.locator('#computerNeeded')), 'Your chosen device (Dana’s laptop) is not connected right now, so Career cannot send this for you yet. You can apply yourself with the buttons above.');
      assert.doesNotMatch(await text(opened.page.locator('main')), /No computer is connected/);
      await press(size, opened.page.getByRole('button', { name: 'Use Dana’s desk computer, your Linux computer' }));
      await opened.page.getByRole('heading', { name: 'Approve Career filling in this form' }).waitFor();
      assert.deepEqual(odd.puts, [{ deviceId: 'orbit-desk' }]);
      assert.equal((await runs(sub)).length, 0);
    } finally { await opened.context.close(); }
  });

  test(`${label}: with no choice saved and the person's only computer switched off, Send says none is connected with Check again, and My jobs shows no panel`, async () => {
    const sub = `dana-off-${label}`; h.person(sub);
    const off = computer('orbit-laptop', 'Dana’s laptop', { connected: false, available: false, state: 'offline' }), kernel = jobApply([off], null);
    let opened = await open(sub, size, SEND, kernel);
    try {
      await sendStep(opened.page);
      assert.equal(await text(opened.page.locator('#assistDevice')), 'None of your computers is connected right now. Start Open Swarm Orbit on the computer you apply from, then press Check again.');
      assert.deepEqual(await names(opened.page.locator('#sendAssist button')), ['Check again']);
      assert.equal(await text(opened.page.locator('#computerNeeded')), 'No computer is connected, so Career cannot send this for you yet. You can apply yourself with the buttons above.');
      Object.assign(off, { connected: true, available: true, state: 'ready' });
      await press(size, opened.page.getByRole('button', { name: 'Check again' }));
      await opened.page.getByRole('button', { name: 'Submit with Chrome' }).waitFor();
    } finally { await opened.context.close(); }
    Object.assign(off, { connected: false, available: false, state: 'offline' });
    opened = await open(sub, size, READY, kernel);
    try {
      await opened.page.locator('.job-row[data-job-id="7"]').waitFor();
      await opened.page.waitForFunction(() => window.CareerApplyReady && document.querySelector('#applyReady'));
      await opened.page.waitForTimeout(600);
      assert.equal(await opened.page.locator('#applyReady').isHidden(), true, 'a person who never chose a computer is not told about one above their jobs');
      assert.equal(await opened.page.getByRole('button', { name: 'Submit with Chrome' }).count(), 0);
    } finally { await opened.context.close(); }
  });

  test(`${label}: a chosen computer whose Chrome is not linked says so on Send, with Check again and nothing to press that could start it`, async () => {
    const sub = `dana-unlinked-${label}`; h.person(sub);
    const unlinked = computer('orbit-laptop', 'Dana’s laptop', { features: ['holds-person-mark'] }), kernel = jobApply([unlinked], 'orbit-laptop');
    const { page, context } = await open(sub, size, SEND, kernel);
    try {
      await sendStep(page);
      assert.equal(await text(page.locator('#assistDevice')), 'Dana’s laptop, your Linux computer is connected, but Chrome there is not linked to Open Swarm Orbit right now. Open Chrome on it with the Orbit Browser add-on turned on and up to date.');
      assert.deepEqual(await names(page.locator('#sendAssist button')), ['Check again']);
      unlinked.features = ABLE;
      await press(size, page.getByRole('button', { name: 'Check again' }));
      await page.getByRole('button', { name: 'Submit with Chrome' }).waitFor();
      assert.equal(await text(page.locator('#assistFrom')), 'Career applies from Dana’s laptop, your Linux computer');
      assert.deepEqual(kernel.puts, []);
    } finally { await context.close(); }
  });

  test(`${label}: while Applications paused is on, Send says so on the card with Turn the pause off; switching it off there is what lets him start`, async () => {
    const sub = `dana-paused-${label}`, dana = h.person(sub);
    await pause(sub);
    const kernel = jobApply([laptop()], 'orbit-laptop');
    const { page, context } = await open(sub, size, SEND, kernel);
    try {
      await sendStep(page);
      await page.locator('#assistPaused').waitFor();
      assert.match(await text(page.locator('#assistPaused')), /^Applications are paused\. You paused all applications on [A-Z][a-z]{2} \d{1,2}\. Career starts no application until you turn the pause off\. Turn the pause off$/);
      assert.equal(await page.getByRole('button', { name: 'Submit with Chrome' }).isDisabled(), true, 'the action is there and cannot be pressed while paused');
      assert.ok(await tall(page.locator('#assistPaused button')) >= 44);
      assert.ok(await fits(page));
      assert.equal(paused(dana).on, true, 'opening the page lifted nothing');
      await press(size, page.locator('#assistPaused').getByRole('button', { name: 'Turn the pause off' }));
      await page.locator('#assistPaused').waitFor({ state: 'detached' });
      assert.equal(paused(dana).on, false, 'his press switched Applications paused off in his own store');
      assert.equal(await text(page.locator('#message')), 'The pause is off. Career starts only what you approve.');
      assert.equal((await runs(sub)).length, 0, 'lifting the pause starts nothing');
      assert.equal(await page.getByRole('button', { name: 'Submit with Chrome' }).isDisabled(), false);
      await press(size, page.getByRole('button', { name: 'Submit with Chrome' }));
      await page.getByRole('heading', { name: 'Approve Career filling in this form' }).waitFor();
    } finally { await context.close(); }
  });

  test(`${label}: Getting ready says a gone Job Apply computer at its top with each connected one; a row with documents has Fill it in on my Chrome and opens its approval`, async () => {
    const sub = `dana-ready-${label}`; h.person(sub);
    const kernel = jobApply([laptop(), desk()], 'orbit-retired');
    const { page, context } = await open(sub, size, READY, kernel);
    try {
      await page.locator('#applyReady:not([hidden])').waitFor();
      assert.equal(await text(page.locator('#applyReady h2')), 'Choose the computer Career applies from');
      assert.equal(await text(page.locator('#applyReadyWhy')), GONE);
      assert.deepEqual(await names(page.locator('#applyReady button')), ['Use Dana’s laptop, your Linux computer', 'Use Dana’s desk computer, your Linux computer']);
      const row = (id) => page.locator(`.job-row[data-job-id="${id}"]`);
      await row(7).getByRole('button', { name: 'Submit with Chrome' }).waitFor();
      assert.equal(await row(11).getByRole('button', { name: 'Submit with Chrome' }).count(), 0, 'a job with no documents yet has none');
      assert.deepEqual(await names(row(7).locator('.row-actions .btn.primary')), ['Submit with Chrome'], 'it is the row’s one filled button');
      for (const button of await page.locator('#applyReady button, .job-row[data-job-id="7"] .row-actions button').all()) assert.ok(await tall(button) >= 44, 'a 44px target');
      assert.ok(await fits(page), 'nothing is wider than the screen');
      await press(size, page.getByRole('button', { name: 'Use Dana’s laptop, your Linux computer' }));
      await page.waitForFunction(() => document.getElementById('applyReady')?.hidden === true);
      assert.equal(await page.locator('#applyReady').isHidden(), true, 'once a ready computer is picked, the warning steps aside on Prepared');
      assert.deepEqual(kernel.puts, [{ deviceId: 'orbit-laptop' }]);
      assert.equal(await text(page.locator('#actionState')), 'Career applies from Dana’s laptop, your Linux computer now.');
      await row(7).getByRole('button', { name: 'Submit with Chrome' }).waitFor();
      await press(size, row(7).getByRole('button', { name: 'Submit with Chrome' }));
      await page.getByRole('heading', { name: 'Approve Career filling in this form' }).waitFor();
      assert.match(await text(page.locator('main')), /Employer Example Freight Co Position Office Manager/);
      assert.match(await text(page.locator('main')), /Your computer Dana’s laptop, your Linux computer \(ready\)/);
      assert.equal((await runs(sub)).length, 0, 'the row’s button opens the approval; it starts nothing');
      assert.doesNotMatch(new URL(page.url()).search, /fill=/, 'the address does not keep the press, so reloading does not open the approval again');
    } finally { await context.close(); }
  });

  test(`${label}: Send says which computer Career applies from; Change computer lists his connected computers only, and Use saves the pick and opens no approval`, async () => {
    const sub = `dana-line-send-${label}`; h.person(sub);
    const held = computer('orbit-held', 'Dana’s old laptop', { canControl: false, available: false, state: 'control-off' }), away = computer('orbit-away', 'Dana’s travel laptop', { connected: false, available: false, state: 'offline' });
    const kernel = jobApply([laptop(), desk(), held, away], 'orbit-laptop');
    const { page, context } = await open(sub, size, SEND, kernel);
    try {
      await sendStep(page);
      assert.equal(await text(page.locator('#assistFrom')), 'Career applies from Dana’s laptop, your Linux computer');
      assert.deepEqual(await names(page.locator('#sendAssist button')), ['Change computer', 'Submit with Chrome']);
      await press(size, page.locator('#sendAssist').getByRole('button', { name: 'Change computer' }));
      const list = page.locator('#assistFromList'); await list.waitFor();
      assert.deepEqual(await names(list.locator('li')), ['Dana’s laptop, your Linux computer: Career applies from this one now.', 'Use Dana’s desk computer, your Linux computer',
        'Dana’s old laptop, your Linux computer is connected, but Let Jarvis control this computer is off in Open Swarm Orbit there.'], 'the one in use, the other that can, and why the third cannot; the one that is not connected is not listed');
      assert.deepEqual(await names(list.locator('button')), ['Use Dana’s desk computer, your Linux computer', 'Keep Dana’s laptop, your Linux computer']);
      for (const button of await page.locator('#sendAssist button').all()) assert.ok(await tall(button) >= 44, 'a 44px target');
      assert.ok(await fits(page), 'nothing is wider than the screen');
      // Keep closes the list and saves nothing.
      await press(size, list.getByRole('button', { name: 'Keep Dana’s laptop, your Linux computer' }));
      await list.waitFor({ state: 'detached' });
      assert.deepEqual(kernel.puts, []);
      // Use saves it with the kernel's own request, the one Job Apply's Save device sends.
      await press(size, page.locator('#sendAssist').getByRole('button', { name: 'Change computer' }));
      await press(size, page.locator('#assistFromList').getByRole('button', { name: 'Use Dana’s desk computer, your Linux computer' }));
      await page.locator('#assistFrom', { hasText: 'Dana’s desk computer, your Linux computer' }).waitFor();
      assert.deepEqual(kernel.puts, [{ deviceId: 'orbit-desk' }]);
      assert.equal(await text(page.locator('#assistFrom')), 'Career applies from Dana’s desk computer, your Linux computer');
      assert.equal(await text(page.locator('#message')), 'Career applies from Dana’s desk computer, your Linux computer now.');
      assert.equal(await page.locator('#assistFromList').count(), 0, 'the list is closed');
      assert.equal(await page.getByRole('heading', { name: 'Approve Career filling in this form' }).count(), 0, 'changing the computer opens no approval');
      assert.equal((await runs(sub)).length, 0, 'and starts nothing');
      await press(size, page.locator('#sendAssist').getByRole('button', { name: 'Submit with Chrome' }));
      await page.getByRole('heading', { name: 'Approve Career filling in this form' }).waitFor();
      assert.match(await text(page.locator('main')), /Your computer Dana’s desk computer, your Linux computer \(ready\)/, 'the approval names the computer he changed to');
    } finally { await context.close(); }
  });

  test(`${label}: Home says which computer Career applies from, with Change computer; Prepared and Saved keep the panel hidden once a computer is ready`, async () => {
    const sub = `dana-line-ready-${label}`; h.person(sub);
    const kernel = jobApply([laptop(), desk()], 'orbit-laptop');
    let opened = await open(sub, size, '__home__', kernel);
    try {
      const { page } = opened, panel = page.locator('#applyReady');
      await page.locator('#applyReadyFrom').waitFor();
      assert.equal(await text(page.locator('#applyReadyFrom')), 'Career applies from Dana’s laptop, your Linux computer');
      assert.equal(await panel.getAttribute('aria-label'), 'The computer Career applies from');
      assert.deepEqual(await names(panel.locator('button')), ['Change computer']);
      await press(size, panel.getByRole('button', { name: 'Change computer' }));
      await page.locator('#applyReadyFromList').waitFor();
      assert.deepEqual(await names(page.locator('#applyReadyFromList li')), ['Dana’s laptop, your Linux computer: Career applies from this one now.', 'Use Dana’s desk computer, your Linux computer']);
      for (const button of await panel.locator('button').all()) assert.ok(await tall(button) >= 44, 'a 44px target');
      assert.ok(await fits(page), 'nothing is wider than the screen');
      await press(size, panel.getByRole('button', { name: 'Use Dana’s desk computer, your Linux computer' }));
      await page.locator('#applyReadyFrom', { hasText: 'Dana’s desk computer, your Linux computer' }).waitFor();
      assert.deepEqual(kernel.puts, [{ deviceId: 'orbit-desk' }]);
      assert.equal(await text(page.locator('#homeOpsStatus')), 'Career applies from Dana’s desk computer, your Linux computer now.');
      assert.equal(await page.locator('#applyReadyFromList').count(), 0);
      assert.equal((await runs(sub)).length, 0, 'changing the computer starts nothing');
    } finally { await opened.context.close(); }
    for (const listQuery of [READY, '']) {
      opened = await open(sub, size, listQuery, kernel);
      try {
        await opened.page.locator('.job-row[data-job-id="7"]').waitFor();
        await opened.page.waitForFunction(() => window.CareerApplyReady && document.querySelector('#applyReady'));
        await opened.page.waitForTimeout(300);
        assert.equal(await opened.page.locator('#applyReady').isHidden(), true, 'My jobs lists hide the ready-computer card');
      } finally { await opened.context.close(); }
    }
    const alone = jobApply([laptop(), computer('orbit-away', 'Dana’s travel laptop', { connected: false, available: false, state: 'offline' })], 'orbit-laptop');
    opened = await open(sub, size, '__home__', alone);
    try {
      const { page } = opened;
      await press(size, page.locator('#applyReady').getByRole('button', { name: 'Change computer' }));
      await page.locator('#applyReadyFromList').waitFor();
      assert.deepEqual(await names(page.locator('#applyReadyFromList li')), ['Dana’s laptop, your Linux computer: Career applies from this one now.']);
      assert.equal(await text(page.locator('#applyReadyFromList .hint')), 'No other computer of yours that can fill in a form is connected right now. Start Open Swarm Orbit on the one you want, then press Change computer again.');
      assert.deepEqual(await names(page.locator('#applyReady button')), ['Keep Dana’s laptop, your Linux computer']);
      assert.deepEqual(alone.puts, []);
    } finally { await opened.context.close(); }
  });

  test(`${label}: while Applications paused is on, My jobs says so above the jobs with Turn the pause off, which switches it off in his store`, async () => {
    const sub = `dana-ready-paused-${label}`, dana = h.person(sub);
    await pause(sub);
    const kernel = jobApply([laptop()], 'orbit-laptop');
    const { page, context } = await open(sub, size, READY, kernel);
    try {
      await page.locator('#applyBatchPaused').waitFor();
      assert.match(await text(page.locator('#applyBatchPaused')), /^Applications are paused\./);
      const off = page.locator('#applyBatch').getByRole('button', { name: 'Turn the pause off' });
      assert.ok(await tall(off) >= 44);
      assert.ok(await fits(page));
      assert.equal(paused(dana).on, true);
      await press(size, off);
      await page.locator('#applyBatchPaused').waitFor({ state: 'detached' });
      assert.equal(paused(dana).on, false, 'his press switched Applications paused off in his own store');
      assert.equal((await runs(sub)).length, 0, 'and started nothing');
    } finally { await context.close(); }
  });

  test(`${label}: a record with no email asks on Send, saves to career_db.json, regenerates smoothly, and starts on the first approval press`, async () => {
    const sub = `dana-noemail-${label}`, dana = h.person(sub, { without: ['email'] });
    const kernel = jobApply([laptop()], 'orbit-laptop'), started = h.port.started.length;
    const refused = await h.call('GET', '/apply-review/7', null, sub);
    assert.equal(refused.code, 409); assert.equal(refused.body.code, 'profile_incomplete');
    assert.deepEqual(refused.body.missing, ['email']);
    const { page, context } = await open(sub, size, SEND, kernel);
    try {
      await sendStep(page);
      await press(size, page.getByRole('button', { name: 'Submit with Chrome' }));
      await page.locator('#assistContactForm').waitFor();
      assert.match(await text(page.locator('#assistContactWhy')), /^Career needs your email before it fills in a form\./);
      assert.deepEqual(await page.locator('#assistContactForm input').evaluateAll((nodes) => nodes.map((node) => node.name)), ['email']);
      assert.doesNotMatch(await text(page.locator('body')), REFUSAL);
      assert.equal(await page.locator('#sendAssist [data-action="assist"]').count(), 0);
      for (const control of await page.locator('#assistContactForm input, #assistContactForm button').all()) assert.ok(await tall(control) >= 44);
      assert.ok(await fits(page));
      await press(size, page.getByRole('button', { name: 'Save and continue' }));
      assert.equal(await text(page.locator('#assistContactError')), 'Write your email.');
      await page.locator('#assist-email').fill('dana at example');
      await press(size, page.getByRole('button', { name: 'Save and continue' }));
      await page.locator('#assistContactError', { hasText: 'Give an email address like name@example.com.' }).waitFor();
      assert.equal(dbProfile(dana).email, undefined);
      await page.locator('#assist-email').fill('dana.applies@example.test');
      await page.locator('#assist-email').press('Enter');
      await page.locator('#assistNew').waitFor({ timeout: 15000 });
      assert.equal(await text(page.locator('#assistNew')), 'The documents are new. Press Approve and start.');
      assert.equal(dbProfile(dana).email, 'dana.applies@example.test');
      assert.match(await text(page.locator('#assistFacts')), /dana\.applies@example\.test/);
      assert.equal((await runs(sub)).length, 0);
      await press(size, page.getByRole('button', { name: 'Approve and start' }));
      await page.locator('#assistState').waitFor();
      assert.equal(await text(page.locator('#assistState')), 'Opening the form');
      assert.equal((await runs(sub)).length, 1);
      assert.equal(h.port.started.length, started + 1);
    } finally { await context.close(); }
  });

  test(`${label}: missing name+email asks for both, Change name or email updates career_db.json, and Submit card sentence matches Saved answers`, async () => {
    const sub = `dana-nothing-${label}`, dana = h.person(sub, { without: ['name', 'email'] });
    const kernel = jobApply([laptop()], 'orbit-laptop');
    assert.deepEqual((await h.call('GET', '/apply-review/7', null, sub)).body.missing, ['name', 'email']);
    for (const bad of [{ extra: 'x', name: 'A' }, { email: 7 }, {}, { name: '' }]) {
      const said = await h.call('POST', '/apply-contact', { postingId: 7, ...bad }, sub);
      assert.equal(said.code, 400); assert.equal(said.body.code, 'contact_invalid');
    }
    let opened = await open(sub, size, SEND, kernel);
    try {
      const { page } = opened;
      await sendStep(page);
      await press(size, page.getByRole('button', { name: 'Submit with Chrome' }));
      await page.locator('#assistContactForm').waitFor();
      assert.deepEqual(await page.locator('#assistContactForm input').evaluateAll((nodes) => nodes.map((node) => node.name)), ['name', 'email']);
      await page.locator('#assist-email').fill('dana.applies@example.test');
      await press(size, page.getByRole('button', { name: 'Save and continue' }));
      assert.equal(await text(page.locator('#assistContactError')), 'Write your full name.');
      assert.equal(await page.locator('#assist-email').inputValue(), 'dana.applies@example.test');
      await page.locator('#assist-name').fill('Dana Typed Example');
      await press(size, page.getByRole('button', { name: 'Save and continue' }));
      await page.locator('#assistNew').waitFor({ timeout: 15000 });
      assert.equal(dbProfile(dana).name, 'Dana Typed Example');
      assert.equal(dbProfile(dana).email, 'dana.applies@example.test');
      await press(size, page.getByRole('button', { name: 'Change name or email' }));
      await page.locator('#assistContactForm').waitFor();
      assert.equal(await page.locator('#assist-name').inputValue(), 'Dana Typed Example');
      await page.locator('#assist-name').fill('Dana Updated Example');
      await press(size, page.getByRole('button', { name: 'Save', exact: true }));
      await page.locator('#assistNew').waitFor({ timeout: 15000 });
      assert.equal(dbProfile(dana).name, 'Dana Updated Example');
      assert.match(await text(page.locator('#assistFacts')), /Dana Updated Example/);
    } finally { await opened.context.close(); }

    const submitSub = `dana-submit-${label}`; h.person(submitSub);
    for (const [choice, card, approval] of [
      ['stop-before-submit', /and stops at Review\. You press Submit\.$/, 'Career stops at the employer’s Review page. You press Submit.'],
      ['submit-after-approval', /then checks the Review page and presses Submit once, after you approve\. You can stop it before then\.$/, 'Career checks the Review page and presses Submit once. You can stop it before then.'],
    ]) {
      const now = await h.call('GET', '/saved-answers', null, submitSub);
      assert.equal((await h.call('POST', '/saved-answers', { revision: now.body.revision, flags: { submit: choice } }, submitSub)).code, 200);
      const { page, context } = await open(submitSub, size, SEND, jobApply([laptop()], 'orbit-laptop'));
      try {
        await sendStep(page);
        const says = await text(page.locator('#assistDoes'));
        assert.match(says, card);
        await press(size, page.getByRole('button', { name: 'Submit with Chrome' }));
        await page.getByRole('heading', { name: 'Approve Career filling in this form' }).waitFor();
        assert.ok((await text(page.locator('#assistStop'))).startsWith(approval + ' '));
      } finally { await context.close(); }
    }
  });
}
