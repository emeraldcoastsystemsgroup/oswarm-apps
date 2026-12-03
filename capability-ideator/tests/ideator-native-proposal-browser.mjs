/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Replay a complete Capability Ideator proposal in the ordinary operator cockpit.
 */
import assert from 'node:assert/strict';
import { lstat, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const [journal, toolchain] = process.argv.slice(2);
assert.equal((await lstat(journal)).mode & 0o077, 0);
const fixture = JSON.parse(await readFile(journal, 'utf8'));
const { origin, operator, member, title, brief, proposal, follow, followReply } = fixture;
assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
assert.ok(!['38788', '38798'].includes(new URL(origin).port));
const { chromium } = createRequire(toolchain)('playwright');
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome-stable' });
const review = '/api/capability-ideator/review';
const ask = '/api/jarvis/ask';
const botId = 'c1de0000-0000-0000-0000-000000000001';
const concierge = '/api/swarm/bots/' + botId + '/ask';
const ownWrites = new Set([concierge, '/api/cockpit/recents']);
const requests = [];
const responses = [];
const observed = { errors: [], blocked: [], frame: null };

function watch(page) {
  page.on('pageerror', error => observed.errors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error') observed.errors.push(message.text());
  });
  page.on('request', req => {
    if (new URL(req.url()).pathname === concierge && req.method() === 'POST') requests.push(req.postDataJSON());
  });
  page.on('response', async response => {
    const path = new URL(response.url()).pathname;
    if (path !== concierge && path !== ask + '/result') return;
    const body = await response.json().catch(() => ({}));
    responses.push({ status: response.status(), body });
  });
}

async function login(token) {
  const context = await browser.newContext({ viewport: { width: 1380, height: 900 } });
  context.setDefaultTimeout(18000);
  await context.route('**/*', route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin !== origin) return route.abort();
    if (req.method() === 'GET' || (req.method() === 'POST' && ownWrites.has(url.pathname))) return route.continue();
    observed.blocked.push([req.method(), url.pathname]);
    return route.abort();
  });
  const response = await context.request.post(origin + '/sessions', { data: { token }, maxRedirects: 0 });
  assert.equal(response.status(), 201);
  return context;
}

async function fillAndOpen(page) {
  const opened = await page.goto(origin + review, { waitUntil: 'domcontentloaded' });
  assert.equal(opened.status(), 200);
  await page.locator('#title').fill(title);
  await page.locator('#notes').fill(brief);
  await page.getByText('In Cockpit, choose Develop this idea.', { exact: false }).waitFor();
  await Promise.all([
    page.waitForURL(url => url.pathname === '/cockpit/' && url.searchParams.get('app') === 'capability-ideator'),
    page.getByRole('button', { name: 'Open in Cockpit' }).click(),
  ]);
  const app = page.frameLocator('iframe[src*="' + review + '"]');
  await app.locator('#title').waitFor();
  assert.equal(await app.locator('#title').inputValue(), title);
  assert.equal(await app.locator('#notes').inputValue(), brief);
  assert.equal(requests.length, 0);
  return app;
}

async function verifyProposal(page, rail) {
  try {
    await rail.locator('.jc-input').waitFor({timeout: 9000});
  } catch (error) {
    observed.frame = await surfaceState(page);
    throw error;
  }
  for (const paragraph of proposal.split('\n\n')) {
    try {
      await rail.getByText(paragraph, { exact: true }).first().waitFor({timeout: 15000});
    } catch (error) {
      observed.frame = await surfaceState(page);
      throw error;
    }
  }
  assert.match(await page.locator('#chatWorkspaceFrame').getAttribute('src'),
               /(?:capability-ideator|c1de0000-0000-0000-0000-000000000001)/);
  assert.equal(requests.length, 1);
  assert.ok(requests[0].message.includes(title) && requests[0].message.includes(brief));
  assert.equal(requests[0].context.app, 'capability-ideator');
  assert.equal(await rail.getByRole('button', { name: /^(Approve|Allow once)$/i }).count(), 0);
}

async function surfaceState(page) {
  const cockpit = await page.evaluate(() => {
    const select = document.querySelector('#botSelector');
    return { chat: document.querySelector('#chatWorkspaceFrame')?.getAttribute('src'), selected: select?.value,
      options: [...(select?.options || [])].map(option => option.textContent.trim()) };
  });
  const railFrame = page.frames().find(frame => frame.url().includes('/api/jarvis/'));
  const railText = railFrame ? (await railFrame.locator('body').innerText()).slice(0, 750) : null;
  return { ...cockpit, railText };
}

async function fetchJson(page, route) {
  return page.evaluate(async path => {
    const response = await fetch(path, { cache: 'no-store' });
    return { status: response.status, body: await response.json() };
  }, route);
}

async function followAndReadBack(page, rail) {
  const input = rail.locator('.jc-input');
  await input.fill(follow);
  await input.press('Enter');
  await rail.getByText(followReply, { exact: true }).first().waitFor({timeout: 39000});
  assert.equal(requests.length, 2);
  assert.equal(requests[1].message, follow);
  const turns = responses.map(({body}) => body);
  const developed = turns.find(turn => (turn.answer ?? turn.reply)?.includes(proposal));
  const clarified = turns.find(turn => (turn.answer ?? turn.reply)?.includes(followReply));
  assert.ok(developed && clarified, JSON.stringify(turns.map(turn => Object.keys(turn))));
  const sessionId = clarified.sessionId || requests[1].sessionId;
  assert.ok(sessionId && sessionId === (developed.sessionId || requests[0].sessionId));
  await page.reload({ waitUntil: 'domcontentloaded' });
  const history = await fetchJson(page, '/api/jarvis/history?sessionId=' + encodeURIComponent(sessionId));
  assert.equal(history.status, 200);
  const answers = history.body.turns.filter(turn => turn.role === 'assistant').map(turn => turn.text);
  assert.ok(answers.some(text => text.includes(proposal)), JSON.stringify(answers));
  assert.ok(answers.some(text => text.includes(followReply)), JSON.stringify(answers));
  return { firstSaved: developed.jobId, firstAnswer: proposal, followAnswer: followReply };
}

async function run() {
  const context = await login(operator);
  const page = await context.newPage();
  watch(page);
  const app = await fillAndOpen(page);
  const rail = page.frameLocator('#chatWorkspaceFrame');
  await app.getByRole('button', { name: 'Develop this idea' }).click();
  await verifyProposal(page, rail);
  const save = await followAndReadBack(page, rail);
  const guest = await login(member);
  const guestPage = await guest.newPage();
  const guestReview = await guestPage.goto(origin + review, { waitUntil: 'domcontentloaded' });
  assert.ok([403, 404].includes(guestReview.status()), guestReview.status());
  const savedUrl = ask + '/result?jobId=' + encodeURIComponent(save.firstSaved);
  const guestResult = await fetchJson(guestPage, savedUrl);
  assert.equal(guestResult.status, 404);
  return { standaloneAction: 'Open in Cockpit', cockpitAction: 'Develop this idea', draftCarried: true,
    noUnintendedApproval: true, bot: 'capability-ideator', draftAndFollowupReopened: true,
    firstAnswer: save.firstAnswer, followAnswer: save.followAnswer, ordinaryPersonReview: guestReview.status(),
    ordinaryPersonSavedAnswer: guestResult.status };
}

try {
  console.log(JSON.stringify(await run()));
} catch (error) {
  console.error(JSON.stringify({observed}));
  if (requests.length || responses.length) {
    const turns = responses.map(({status, body}) => ({status, transport: body.status, detail: body.detail,
      error: body.error, answer: body.answer || body.reply, answeredBy: body.answeredBy}));
    console.error(JSON.stringify({ askCount: requests.length, turns }));
  }
  throw error;
} finally {
  await browser.close();
}
