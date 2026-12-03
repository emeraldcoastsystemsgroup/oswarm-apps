/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Exercise a person’s standalone brief, proposal and private saved answer on Native.
 */
import assert from 'node:assert/strict';
import { lstat, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const [journal, toolchain] = process.argv.slice(2);
assert.equal((await lstat(journal)).mode & 0o077, 0);
const { origin, owner, other, title, brief, proposal, botId } = JSON.parse(await readFile(journal, 'utf8'));
assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
assert.ok(!['38788', '38798'].includes(new URL(origin).port));
const { chromium } = createRequire(toolchain)('playwright');
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome-stable' });
const standalone = '/apps/capability-ideation/ui/index.html';
const concierge = '/api/swarm/bots/' + botId + '/ask';
const result = '/api/jarvis/ask/result';
const allowedPosts = new Set([concierge, '/api/cockpit/recents']);
const source = 'https://example.test/synthetic-reading-brief';
const requests = [];
const answers = [];

async function login(token) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  context.setDefaultTimeout(14000);
  await context.route('**/*', route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin) return route.abort();
    if (request.method() === 'GET' || (request.method() === 'POST' && allowedPosts.has(url.pathname))) {
      return route.continue();
    }
    return route.abort();
  });
  const signIn = await context.request.post(origin + '/sessions', { data: { token }, maxRedirects: 0 });
  assert.equal(signIn.status(), 201);
  return context.newPage();
}

function watchProposal(page) {
  page.on('request', request => {
    if (new URL(request.url()).pathname === concierge && request.method() === 'POST') {
      requests.push(request.postDataJSON());
    }
  });
  page.on('response', async response => {
    const pathname = new URL(response.url()).pathname;
    if (pathname !== result && pathname !== concierge) return;
    const body = await response.json().catch(() => ({}));
    answers.push({ status: response.status(), body });
  });
}

async function fetchJson(page, route) {
  return page.evaluate(async path => {
    const reply = await fetch(path, { cache: 'no-store' });
    return { status: reply.status, body: await reply.json() };
  }, route);
}

async function openCockpit(page) {
  assert.equal((await page.goto(origin + standalone, { waitUntil: 'domcontentloaded' })).status(), 200);
  await page.getByText('In Cockpit, choose Develop this idea.', { exact: false }).waitFor();
  await page.getByRole('button', { name: 'Open in Cockpit', exact: true }).click();
  await page.getByText('Write the brief first.', { exact: true }).waitFor();
  await page.locator('#title').fill(title);
  await page.locator('#notes').fill(brief);
  await page.locator('#sourceUrl').fill(source);
  await Promise.all([
    page.waitForURL(url => url.pathname === '/cockpit/' && url.searchParams.get('app') === 'capability-ideation'),
    page.getByRole('button', { name: 'Open in Cockpit', exact: true }).click(),
  ]);
  const app = page.frameLocator('iframe[src*="' + standalone + '"]');
  await app.locator('#title').waitFor();
  assert.equal(await app.locator('#title').inputValue(), title);
  assert.equal(await app.locator('#notes').inputValue(), brief);
  assert.equal(await app.locator('#sourceUrl').inputValue(), source);
  await app.getByText('Open the concierge’s recent conversations', { exact: false }).waitFor();
  assert.equal(requests.length, 0);
  return app;
}

async function submit(page, app) {
  await app.getByRole('button', { name: 'Develop this idea', exact: true }).click();
  const rail = page.frameLocator('#chatWorkspaceFrame');
  for (const paragraph of proposal.split('\n\n')) {
    await rail.getByText(paragraph, { exact: true }).first().waitFor({ timeout: 18000 });
  }
  assert.equal(requests.length, 1);
  assert.equal(requests[0].context.app, 'capability-ideation');
  assert.ok(requests[0].message.includes(brief) && requests[0].message.includes(source));
  assert.equal(await rail.getByRole('button', { name: /^(Approve|Allow once)$/i }).count(), 0);
  const turn = answers.map(({body}) => body).find(body => (body.answer ?? body.reply) === proposal);
  assert.ok(turn?.jobId, JSON.stringify(answers.map(({body}) => Object.keys(body))));
  const savedUrl = result + '?jobId=' + encodeURIComponent(turn.jobId);
  await page.reload({waitUntil: 'domcontentloaded'});
  const history = await fetchJson(page, '/api/jarvis/history?sessionId=' + encodeURIComponent(turn.sessionId || requests[0].sessionId));
  assert.equal(history.status, 200);
  assert.ok(history.body.turns.some(row => row.role === 'assistant' && row.text === proposal));
  const saved = await fetchJson(page, savedUrl);
  assert.equal(saved.status, 200);
  assert.equal(saved.body.answer, proposal);
  return savedUrl;
}

async function run() {
  const page = await login(owner);
  watchProposal(page);
  const app = await openCockpit(page);
  const savedUrl = await submit(page, app);
  const otherPage = await login(other);
  assert.equal((await otherPage.goto(origin + standalone, { waitUntil: 'domcontentloaded' })).status(), 200);
  const denied = await fetchJson(otherPage, savedUrl);
  assert.equal(denied.status, 404);
  const operator = await otherPage.goto(origin + '/api/capability-ideator/review', { waitUntil: 'domcontentloaded' });
  assert.ok([403, 404].includes(operator.status()));
  return { viewport: [390, 844], preservedTitleBriefAndSource: true, requests: requests.length,
    conciergePackage: requests[0].context.app, wholeProposalVisible: true, retainedAfterReload: true,
    otherPersonSavedResult: denied.status, separateIdeatorAccess: operator.status(), approvalPrompts: 0 };
}

try {
  console.log(JSON.stringify(await run()));
} catch (error) {
  console.error(JSON.stringify({ asks: requests.length, turns: answers.map(({status, body}) => ({
    status, transport: body.status, detail: body.detail, answer: body.answer ?? body.reply,
  })) }));
  throw error;
} finally {
  await browser.close();
}
