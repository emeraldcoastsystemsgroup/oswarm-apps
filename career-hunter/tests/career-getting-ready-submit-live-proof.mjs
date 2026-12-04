#!/usr/bin/env node
/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                  | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.38 (the owner, 2026-12-04, on a prepared job in Getting ready: "there is no path to submit them"). The check of Fill it in on my Chrome on an installed Career, on a test slot, as a test person with a made-up résumé and two prepared jobs (made and removed by tests/career-regenerate-live-proof.mjs `person` and `remove`), signed in on the slot's own sign-in page, at 1366x900 and 412x915 (touch). It reads what the pages say and records it word for word, so the same run on the version before shows what a person saw then. Three states: (1) a saved Job Apply computer that is gone while two computers can apply: Getting ready's panel and the row's button, the Send card, and one press on Use that saves the choice and opens the approval; (2) no computer connected, as the slot's own kernel answers for this person, and then with one computer of theirs switched off; (3) Applications paused, said on the Send card and above the jobs, lifted there by Turn the pause off. A test person has no computer of their own, and one enrolled on a test slot is copied into production's device records, so in state 1, the second half of state 2 and state 3 the kernel's Job Apply device answer (GET and PUT /api/apply-operator/workers) is stood in for this browser only, in the shape the kernel gives; everything else is the slot's own kernel and Career. The check never presses Approve and start: no run is made and no employer site is contacted. It writes only this person's own Applications paused switch.
 *
 * Usage (a loopback test slot only; it refuses port 38788; the person's credential stays in its 0600 file and is typed only
 * into the slot's own sign-in page):
 *   node career-hunter/tests/career-getting-ready-submit-live-proof.mjs check http://127.0.0.1:38798 <person file> <out folder>
 * Playwright comes from STORE_CI_TOOLCHAIN or the store's scripts/toolchain (npm ci --prefix scripts/toolchain).
 */
import fs from 'node:fs';
import path from 'node:path';
import { playwright } from './helpers/ux-page.mjs';

const API = '/api/career-hunter', WORKERS = '/api/apply-operator/workers';
const BOARD_LINK = '/cockpit/?app=career-hunter&screen=career-board', BOARD = /\/api\/career-hunter\/board-native/;
const SIZES = [{ name: 'desktop', width: 1366, height: 900, touch: false }, { name: 'phone', width: 412, height: 915, touch: true }];
const GONE = 'The computer you chose for applying is no longer on your account. A computer that was set up again is listed as a new one.';
const OFFLINE = 'None of your computers is connected right now. Start Open Swarm Orbit on the computer you apply from, then press Check again.';
const NONE = 'No computer is connected, so Career cannot send this for you yet. You can apply yourself with the buttons above.';
const LIFTED = 'The pause is off. Career starts only what you approve.';
/** The writes this check lets through: sign-in and sign-out, the person's own pause switch, the cockpit's own recents. */
const ALLOWED = [['POST', '/sessions'], ['DELETE', '/sessions'], ['POST', `${API}/saved-answers`], ['POST', '/api/cockpit/recents']];

const say = (step, data = {}) => console.log(JSON.stringify({ step, ...data }));
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const message = (error) => String((error && error.message) || error).split('\n')[0].slice(0, 300);
const flat = (text) => String(text ?? '').replace(/\s+/g, ' ').trim();

/** @description The test slot's origin, or a refusal: a loopback kernel that is not production's port. @param {string} base @returns {string} */
function testSlot(base) {
  const origin = new URL(String(base || '')).origin;
  if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(origin)) throw new Error('this check runs only against a loopback kernel, http://127.0.0.1:<port>');
  if (new URL(origin).port === '38788') throw new Error('this check switches the test person’s pause; it runs on the test slot, never on production');
  return origin;
}
/** @description One request to the kernel as the person; a failure names the method, the route and the status, nothing else. */
async function http(origin, credential, method, route, { body, accepted = [200] } = {}) {
  const url = new URL(route, origin);
  if (url.origin !== origin) throw new Error('refusing a request outside the kernel');
  const response = await fetch(url, { method, redirect: 'error', signal: AbortSignal.timeout(120000),
    headers: { authorization: `Bearer ${credential}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const text = await response.text();
  if (!accepted.includes(response.status)) throw new Error(`${method} ${route.split('?')[0]}: ${response.status}`);
  try { return { status: response.status, body: JSON.parse(text) }; } catch { return { status: response.status, body: null }; }
}
/** @description Poll until a check answers truthy. */
async function until(check, ms, label) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await Promise.resolve().then(check).catch(() => null);
    if (value) return value;
    if (Date.now() > end) throw new Error(`timed out: ${label}`);
    await wait(500);
  }
}
/** One made-up computer as the kernel lists it. */
const computer = (id, hostname) => ({ id, clientId: id, kind: 'orbit', hostname, platform: 'linux', arch: 'x64', connected: true, canControl: true,
  tools: ['browser.control'], features: ['holds-person-mark', 'browser-apply'], owned: true, available: true, state: 'ready' });
/**
 * @description The kernel's Job Apply device routes for this browser only, in the kernel's own answer shape
 * (crates/api/src/browser_observations.rs). `real` passes the request to the slot's kernel instead.
 * @returns {{real:boolean,workers:object[],chosen:string|null,puts:object[],answer:Function}}
 */
function deviceStandIn() {
  const kernel = { real: true, workers: [], chosen: null, puts: [] };
  kernel.answer = () => {
    const hit = kernel.workers.find((worker) => worker.id === kernel.chosen), available = hit?.available === true;
    if (!kernel.chosen) return { workers: kernel.workers, selectedDeviceId: null, selectedDeviceName: null, selectionConfigured: false, defaultClientId: null, available: false, reason: 'application_submission_dispatcher_not_connected', observedBrowserNodes: [] };
    return { workers: kernel.workers, selectedDeviceId: kernel.chosen, selectedDeviceName: hit?.hostname ?? null, selectionConfigured: true, defaultClientId: available ? kernel.chosen : null, available,
      reason: available ? null : 'selected_apply_device_not_connected', observedBrowserNodes: [] };
  };
  return kernel;
}
/** @description Stop every write this check does not name, stand in the device routes when asked, and note what Career's pages could not load. */
async function guard(context, origin, kernel, row) {
  await context.route((url) => new URL(url).origin !== origin, (route) => route.abort());
  await context.route((url) => new URL(url).origin === origin, (route) => {
    const request = route.request(), where = new URL(request.url()).pathname, method = request.method();
    if (where === WORKERS && !kernel.real) {
      if (method === 'GET') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(kernel.answer()) });
      if (method === 'PUT') {
        const body = JSON.parse(request.postData() || '{}'); kernel.puts.push(body);
        if (!kernel.workers.some((worker) => worker.id === body.deviceId)) return route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ error: 'deny_tier', detail: 'You can only choose a device connected to your own account.' }) });
        kernel.chosen = body.deviceId;
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(kernel.answer()) });
      }
    }
    if (method === 'GET' || method === 'HEAD') return route.continue();
    if (ALLOWED.some(([verb, at]) => verb === method && at === where)) { row.writes.push(`${method} ${where}`); return route.continue(); }
    row.stopped.push(`${method} ${where}`);
    return route.abort();
  });
  context.on('response', (response) => {
    const url = new URL(response.url());
    if (url.origin === origin && url.pathname.startsWith(`${API}/`) && response.status() >= 400) row.refused.push(`${response.status()} ${url.pathname}`);
  });
}
const frameAt = (page, test) => page.frames().find((frame) => { try { return BOARD.test(frame.url()) && test(new URL(frame.url()).searchParams); } catch { return false; } });
/** @description My jobs on Getting ready, in the cockpit's own frame. */
async function gettingReady(page, origin) {
  const board = await until(() => page.frames().find((frame) => BOARD.test(frame.url())), 120000, 'My jobs');
  await board.goto(`${origin}${API}/board-native?view=queue`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  const frame = await until(() => frameAt(page, (query) => query.get('view') === 'queue' && !query.get('application')), 60000, 'Getting ready');
  await frame.locator('.job-row').first().waitFor({ timeout: 120000 });
  await wait(2500);
  return frame;
}
/** @description A job's page on step 3 · Send, opened at its own address in the cockpit's frame, once the computer has been read. */
async function sendStep(page, origin, id) {
  const board = await until(() => page.frames().find((frame) => BOARD.test(frame.url())), 120000, 'a Career page');
  await board.goto(`${origin}${API}/board-native?view=queue&application=${id}&step=review`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  return sendFrame(page, id);
}
async function sendFrame(page, id) {
  const frame = await until(() => frameAt(page, (query) => query.get('application') === String(id)), 60000, 'the job’s page');
  await frame.getByRole('heading', { name: 'Send your application' }).waitFor({ timeout: 120000 });
  await frame.locator('#sendComputer:not(:has([role="status"]))').waitFor({ timeout: 60000 });
  return frame;
}
const texts = (frame, selector) => frame.locator(selector).evaluateAll((nodes) => nodes.filter((node) => node.getClientRects().length).map((node) => node.textContent.replace(/\s+/g, ' ').trim()));
const one = async (frame, selector) => (await frame.locator(selector).count()) ? flat(await frame.locator(selector).first().innerText()) : null;
const sideways = (frame) => frame.evaluate(() => document.scrollingElement.scrollWidth > window.innerWidth + 1);
const short = (frame, selector) => frame.locator(selector).evaluateAll((nodes) => nodes.filter((node) => node.getClientRects().length && node.getBoundingClientRect().height < 44).map((node) => node.textContent.trim()));
const pausedNow = async (origin, person) => (await http(origin, person.token, 'GET', `${API}/saved-answers`)).body?.paused?.on === true;
/** @description Set the person's own Applications paused switch through Career's route, as the Saved answers page does. */
async function setPause(origin, person, on) {
  const now = (await http(origin, person.token, 'GET', `${API}/saved-answers`)).body;
  if ((now.paused?.on === true) === on) return;
  await http(origin, person.token, 'POST', `${API}/saved-answers`, { body: { revision: now.revision, paused: { on } } });
}
const runsOf = async (origin, person, id) => ((await http(origin, person.token, 'GET', `${API}/apply-runs?postingId=${id}`)).body?.runs || []).length;
const expect = (row, ok, words) => { if (!ok) row.failures.push(words); };

/** @description State 1: the saved Job Apply computer is gone and two computers can apply. */
async function goneChoice(page, origin, person, kernel, row, shot) {
  const seen = row.gone = {}, id = person.jobs[0];
  Object.assign(kernel, { real: false, workers: [computer('stand-in-laptop', 'Test laptop'), computer('stand-in-desk', 'Test desk computer')], chosen: 'stand-in-retired', puts: [] });
  let frame = await gettingReady(page, origin);
  seen.panel = { heading: await one(frame, '#applyReady:not([hidden]) h2'), why: await one(frame, '#applyReady:not([hidden]) #applyReadyWhy'), buttons: await texts(frame, '#applyReady button') };
  seen.rowButtons = await texts(frame, `.job-row[data-job-id="${id}"] .row-actions button`);
  seen.gettingReadySideways = await sideways(frame);
  seen.gettingReadyShort = await short(frame, `#applyReady button, .job-row[data-job-id="${id}"] .row-actions button`);
  await shot('1-getting-ready-gone');
  expect(row, seen.panel.why === GONE, `Getting ready does not say the choice is gone: ${JSON.stringify(seen.panel)}`);
  expect(row, JSON.stringify(seen.panel.buttons) === JSON.stringify(['Use Test laptop', 'Use Test desk computer']), `Getting ready offers ${JSON.stringify(seen.panel.buttons)}`);
  expect(row, seen.rowButtons[0] === 'Fill it in on my Chrome', `the prepared job's row has ${JSON.stringify(seen.rowButtons)}`);
  expect(row, !seen.gettingReadySideways && !seen.gettingReadyShort.length, `Getting ready: sideways ${seen.gettingReadySideways}, short buttons ${JSON.stringify(seen.gettingReadyShort)}`);
  // The row's own button when it is there (the press a person makes); the job's Send step by its address when it is not.
  const fill = frame.locator(`.job-row[data-job-id="${id}"] [data-fill]`);
  if (await fill.count()) { await fill.click(); frame = await sendFrame(page, id); seen.openedBy = 'the row’s Fill it in on my Chrome'; }
  else { frame = await sendStep(page, origin, id); seen.openedBy = 'the job’s Send step by its address (the row has no such button)'; }
  seen.card = { heading: await one(frame, '#sendAssist h3'), why: await one(frame, '#assistDevice'), buttons: await texts(frame, '#sendAssist button') };
  seen.computerBlock = await one(frame, '#computerNeeded');
  seen.saysNoneConnected = /No computer is connected/.test(flat(await frame.locator('main').innerText()));
  seen.sendSideways = await sideways(frame);
  await shot('2-send-gone');
  expect(row, seen.card.why === GONE, `Send's card: ${JSON.stringify(seen.card)}`);
  expect(row, JSON.stringify(seen.card.buttons) === JSON.stringify(['Use Test laptop', 'Use Test desk computer']), `Send's card offers ${JSON.stringify(seen.card.buttons)}`);
  expect(row, !seen.saysNoneConnected, `Send says No computer is connected while two are: "${seen.computerBlock}"`);
  expect(row, !seen.sendSideways, 'Send scrolls sideways');
  if (!seen.card.buttons.includes('Use Test desk computer')) return;
  const before = await runsOf(origin, person, id);
  await frame.getByRole('button', { name: 'Use Test desk computer' }).click();
  const approval = await frame.getByRole('heading', { name: 'Approve Career filling in this form' }).waitFor({ timeout: 60000 }).then(() => true).catch(() => false);
  seen.afterUse = { saved: kernel.puts, approvalOpened: approval, computerLine: approval ? (flat(await frame.locator('main').innerText()).match(/Your computer (.{0,60}?\((?:ready)\))/) || [])[1] || null : null,
    buttons: approval ? (await texts(frame, '#application button')).filter((name) => /Approve|Back|Cancel/.test(name)) : [], runsBefore: before, runsAfter: await runsOf(origin, person, id), message: await one(frame, '#message') };
  await shot('3-approval-after-use');
  expect(row, JSON.stringify(kernel.puts) === JSON.stringify([{ deviceId: 'stand-in-desk' }]), `the press sent ${JSON.stringify(kernel.puts)}`);
  expect(row, approval && seen.afterUse.computerLine === 'Test desk computer (ready)', `after Use: ${JSON.stringify(seen.afterUse)}`);
  expect(row, seen.afterUse.runsAfter === before, 'choosing a computer made a run');
}
/** @description State 2: no computer connected, as the slot's own kernel answers for this person. */
async function noComputer(page, origin, person, kernel, row, shot) {
  const seen = row.none = {}, id = person.jobs[0];
  Object.assign(kernel, { real: true, puts: [] });
  const real = (await http(origin, person.token, 'GET', WORKERS)).body || {};
  seen.kernelAnswer = { computers: (real.workers || []).length, selectionConfigured: real.selectionConfigured === true, available: real.available === true, reason: real.reason ?? null };
  let frame = await gettingReady(page, origin);
  seen.panelShown = await frame.locator('#applyReady:not([hidden])').count() > 0;
  seen.rowButtons = await texts(frame, `.job-row[data-job-id="${id}"] .row-actions button`);
  await shot('4-getting-ready-no-computer');
  frame = await sendStep(page, origin, id);
  seen.card = await frame.locator('#sendAssist').count() > 0;
  seen.computerBlock = await one(frame, '#computerNeeded');
  seen.ways = await texts(frame, '.send-ways .btn');
  await shot('5-send-no-computer');
  expect(row, !seen.kernelAnswer.computers, `this person has ${seen.kernelAnswer.computers} computers on the slot; the state is not "none connected"`);
  expect(row, !seen.panelShown && !seen.rowButtons.includes('Fill it in on my Chrome'), `with no computer Getting ready shows the panel ${seen.panelShown} and ${JSON.stringify(seen.rowButtons)}`);
  expect(row, !seen.card && seen.computerBlock === NONE, `with no computer Send shows the card ${seen.card} and says "${seen.computerBlock}"`);
  // The same person with one computer on their account that is switched off (stood in): the card says so.
  Object.assign(kernel, { real: false, workers: [{ ...computer('stand-in-laptop', 'Test laptop'), connected: false, available: false, state: 'offline' }], chosen: null, puts: [] });
  frame = await sendStep(page, origin, id);
  seen.switchedOff = { card: await one(frame, '#assistDevice'), buttons: await texts(frame, '#sendAssist button'), computerBlock: await one(frame, '#computerNeeded') };
  await shot('5b-send-computer-switched-off');
  expect(row, seen.switchedOff.card === OFFLINE && JSON.stringify(seen.switchedOff.buttons) === JSON.stringify(['Check again']) && seen.switchedOff.computerBlock === NONE, `with the person's computer switched off Send shows ${JSON.stringify(seen.switchedOff)}`);
}
/** @description State 3: Applications paused, with a Job Apply computer that can apply. */
async function paused(page, origin, person, kernel, row, shot) {
  const seen = row.paused = {}, id = person.jobs[0];
  Object.assign(kernel, { real: false, workers: [computer('stand-in-laptop', 'Test laptop')], chosen: 'stand-in-laptop', puts: [] });
  await setPause(origin, person, true);
  let frame = await sendStep(page, origin, id);
  seen.card = { notice: await one(frame, '#assistPaused'), fillDisabled: await frame.locator('#sendAssist [data-action="assist"]').isDisabled().catch(() => null) };
  await shot('6-send-paused');
  expect(row, /^Applications are paused\. You paused all applications on .+\. Career starts no application until you turn the pause off\. Turn the pause off$/.test(seen.card.notice || ''), `Send's card while paused: ${JSON.stringify(seen.card)}`);
  expect(row, seen.card.fillDisabled === true, 'Fill it in on my Chrome can be pressed while paused');
  if (seen.card.notice) {
    const before = await runsOf(origin, person, id);
    await frame.locator('#assistPaused').getByRole('button', { name: 'Turn the pause off' }).click();
    await frame.locator('#assistPaused').waitFor({ state: 'detached', timeout: 60000 }).catch(() => {});
    seen.afterLift = { noticeGone: await frame.locator('#assistPaused').count() === 0, message: await one(frame, '#message'), storePaused: await pausedNow(origin, person),
      fillDisabled: await frame.locator('#sendAssist [data-action="assist"]').isDisabled().catch(() => null), runsBefore: before, runsAfter: await runsOf(origin, person, id) };
    await shot('7-send-pause-lifted');
    expect(row, seen.afterLift.noticeGone && seen.afterLift.message === LIFTED && seen.afterLift.storePaused === false && seen.afterLift.fillDisabled === false && seen.afterLift.runsAfter === before, `after Turn the pause off on Send: ${JSON.stringify(seen.afterLift)}`);
  }
  await setPause(origin, person, true);
  frame = await gettingReady(page, origin);
  seen.myJobs = { line: await one(frame, '#applyBatchPaused'), buttons: await texts(frame, '#applyBatch button') };
  await shot('8-getting-ready-paused');
  expect(row, /^Applications are paused\./.test(seen.myJobs.line || '') && seen.myJobs.buttons.includes('Turn the pause off'), `My jobs while paused: ${JSON.stringify(seen.myJobs)}`);
  if (seen.myJobs.buttons.includes('Turn the pause off')) {
    await frame.locator('#applyBatch').getByRole('button', { name: 'Turn the pause off' }).click();
    await frame.locator('#applyBatchPaused').waitFor({ state: 'detached', timeout: 60000 }).catch(() => {});
    seen.myJobsAfterLift = { lineGone: await frame.locator('#applyBatchPaused').count() === 0, said: await one(frame, '#actionState'), storePaused: await pausedNow(origin, person) };
    await shot('9-getting-ready-pause-lifted');
    expect(row, seen.myJobsAfterLift.lineGone && seen.myJobsAfterLift.storePaused === false, `after Turn the pause off on My jobs: ${JSON.stringify(seen.myJobsAfterLift)}`);
  }
}

/** @description One size: sign in on the slot's own page, then the three states; the session is ended and the pause left off. */
async function checkSize(browser, origin, person, size, out, receipt) {
  const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, isMobile: size.touch, hasTouch: size.touch, deviceScaleFactor: size.touch ? 2.625 : 1 });
  const row = { size: `${size.width}x${size.height}`, failures: [], stopped: [], writes: [], refused: [] }, kernel = deviceStandIn();
  receipt.sizes.push(row);
  try {
    await guard(context, origin, kernel, row);
    const page = await context.newPage();
    const shot = (name) => page.screenshot({ path: path.join(out, `${size.name}-${name}.png`) });
    await page.goto(`${origin}/login?next=${encodeURIComponent(BOARD_LINK)}`, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await page.locator('#loginTokenBox > summary').click();
    await page.locator('#loginTokenValue').fill(person.token);
    await page.locator('#loginToken button[type="submit"]').click();
    await page.waitForURL((url) => url.pathname.startsWith('/cockpit'), { timeout: 90000 });
    for (const state of [goneChoice, noComputer, paused]) await state(page, origin, person, kernel, row, shot).catch((error) => row.failures.push(`${state.name}: ${message(error)}`));
    const own = row.stopped.filter((line) => line.includes(`${API}/`));
    if (own.length) row.failures.push(`a Career page tried a write this check does not allow: ${[...new Set(own)].join('; ')}`);
    if (row.refused.length) row.failures.push(`Career answered an error to its own page: ${[...new Set(row.refused)].join('; ')}`);
    row.signedOut = await page.evaluate(() => fetch('/sessions', { method: 'DELETE', credentials: 'same-origin' }).then((response) => response.status).catch(() => 0)).catch(() => 0);
  } catch (error) { row.failures.push(message(error)); }
  finally {
    await setPause(origin, person, false).catch((error) => row.failures.push(`leaving the pause off: ${message(error)}`));
    await context.close();
  }
}

/** @description `check`: both sizes as the test person; exit 0 when every state read as 1.80.38 says it. */
async function check(origin, file, out) {
  const person = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!Array.isArray(person.jobs) || !person.jobs.length) throw new Error('the person file names no prepared job (make the person with career-regenerate-live-proof.mjs person)');
  fs.mkdirSync(out, { recursive: true });
  const served = await http(origin, person.token, 'GET', `${API}/_smoke`, { accepted: [200, 401, 403, 404] }).catch(() => ({ body: null }));
  const receipt = { origin, at: new Date().toISOString(), career: served.body && served.body.version, sizes: [] };
  const browser = await playwright().chromium.launch({ headless: true, args: ['--mute-audio'] });
  try { for (const size of SIZES) await checkSize(browser, origin, person, size, out, receipt); }
  finally { await browser.close(); }
  fs.writeFileSync(path.join(out, 'career-getting-ready-submit-live.json'), JSON.stringify(receipt, null, 2));
  say('check', receipt);
  return receipt.sizes.some((row) => row.failures.length) ? 1 : 0;
}

const [mode, base, file, out] = process.argv.slice(2);
try {
  if (mode !== 'check' || !base || !file || !out) throw new Error('usage: check <base> <person file> <out folder>');
  process.exitCode = await check(testSlot(base), file, out);
} catch (error) {
  console.error(`career-getting-ready-submit-live-proof: ${message(error)}`);
  process.exitCode = 1;
}
