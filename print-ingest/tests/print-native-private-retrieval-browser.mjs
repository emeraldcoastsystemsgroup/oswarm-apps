/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Approve a private synthetic print and exercise owner-scoped Jarvis retrieval on disposable Native.
 */
import assert from 'node:assert/strict';
import { lstat, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const [journal, toolchain] = process.argv.slice(2);
assert.equal((await lstat(journal)).mode & 0o077, 0);
const { origin, actors, title, fact, question, answers } = JSON.parse(await readFile(journal, 'utf8'));
assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
assert.ok(!['38788', '38798'].includes(new URL(origin).port));
assert.ok(!question.includes('37.42'));
const { chromium } = createRequire(toolchain)('playwright');
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome-stable' });
const inbox = '/api/print-ingest';
const ask = '/api/jarvis/ask';
const posted = new Set([ask, inbox + '/printed/collect']);

async function open(person) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  context.setDefaultTimeout(15000);
  await context.route('**/*', route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin !== origin) return route.abort();
    if (req.method() === 'GET') return route.continue();
    const approve = person === 'owner' && url.pathname.startsWith(inbox + '/documents/')
      && url.pathname.endsWith('/approve');
    if (req.method() === 'POST' && (approve || posted.has(url.pathname))) return route.continue();
    return route.abort();
  });
  const login = await context.request.post(origin + '/sessions', { data: { token: actors[person] }, maxRedirects: 0 });
  assert.equal(login.status(), 201);
  return context;
}

async function documentList(page) {
  const result = await page.evaluate(async path => {
    const reply = await fetch(path, { cache: 'no-store' });
    return { status: reply.status, body: await reply.json() };
  }, inbox + '/documents');
  assert.equal(result.status, 200);
  return result.body.documents;
}

async function savedAnswer(page, jobId) {
  return page.evaluate(async route => {
    const response = await fetch(route, { cache: 'no-store' });
    return { status: response.status, body: await response.json() };
  }, ask + '/result?jobId=' + encodeURIComponent(jobId));
}

async function queueAndFile(context) {
  const intake = await context.request.post(origin + inbox + '/documents', {
    headers: { Authorization: 'Bearer ' + actors.owner },
    data: { text: title + '\n\n' + fact, sidecar: { documentName: title, source: 'synthetic-review' } },
  });
  assert.equal(intake.status(), 201, await intake.text());
  const received = (await intake.json()).intake;
  assert.equal(received.state, 'awaiting_approval');
  const page = await context.newPage();
  assert.equal((await page.goto(origin + inbox + '/app', { waitUntil: 'domcontentloaded' })).status(), 200);
  const row = page.locator('article.doc[data-id="' + received.intakeId + '"]');
  await row.getByRole('textbox', { name: 'Document title' }).fill(title);
  const choices = row.locator('input[type=checkbox]');
  assert.ok(await choices.count());
  for (const choice of await choices.all()) {
    await choice.setChecked(await choice.getAttribute('value') === 'private');
  }
  await row.locator('input[value=private]').waitFor();
  const route = inbox + '/documents/' + received.intakeId + '/approve';
  const [reply] = await Promise.all([
    page.waitForResponse(r => new URL(r.url()).pathname === route && r.request().method() === 'POST'),
    row.getByRole('button', { name: 'Approve', exact: true }).click(),
  ]);
  assert.deepEqual(reply.request().postDataJSON().destinations, ['private']);
  assert.equal(reply.status(), 200);
  await page.getByRole('tab', { name: /^All/ }).click();
  await row.getByText('Private to me — filed', { exact: true }).waitFor();
  const [saved] = await documentList(page);
  assert.deepEqual(saved.approvedDestinations, ['private']);
  assert.equal(saved.title, title);
  assert.equal(saved.state, 'ingested', JSON.stringify(saved.fanout));
  return { intake: intake.status(), approval: reply.status(), state: saved.state,
    visual: 'Private to me — filed', ragDocument: saved.fanout[0].ragDocId };
}

async function chat(context, person) {
  const page = await context.newPage();
  assert.equal((await page.goto(origin + '/api/jarvis/', { waitUntil: 'domcontentloaded' })).status(), 200);
  const results = [];
  page.on('response', async reply => {
    const path = new URL(reply.url()).pathname;
    if (path !== ask && path !== ask + '/result') return;
    const body = await reply.json().catch(() => ({}));
    results.push({ status: reply.status(), body });
  });
  await page.locator('.jc-input').fill(question);
  await page.locator('.jc-input').press('Enter');
  try {
    await page.getByText(answers[person], { exact: true }).first().waitFor({timeout: 45000});
  } catch (error) {
    console.error(JSON.stringify(results.map(({status, body}) => ({status, keys: Object.keys(body),
      transport: body.status, reply: body.reply, detail: body.detail, error: body.error, recall: body.recall}))));
    throw error;
  }
  const turn = results.map(({body}) => body).find(body => (body.answer ?? body.reply) === answers[person]);
  assert.ok(turn, JSON.stringify(results.map(({body}) => Object.keys(body))));
  assert.equal(turn.label ?? question, question);
  const saved = await savedAnswer(page, turn.jobId);
  assert.equal(saved.status, 200);
  assert.equal(saved.body.answer, answers[person]);
  return { page, jobId: turn.jobId, visibleReply: saved.body.answer };
}

async function run() {
  const owner = await open('owner');
  const other = await open('other');
  const filing = await queueAndFile(owner);
  const otherPage = await other.newPage();
  assert.equal((await otherPage.goto(origin + inbox + '/app', {waitUntil: 'domcontentloaded'})).status(), 200);
  assert.deepEqual(await documentList(otherPage), []);
  await otherPage.getByText('Nothing here.', { exact: false }).waitFor();
  const ownerChat = await chat(owner, 'owner');
  const otherChat = await chat(other, 'other');
  const otherReadsOwner = await savedAnswer(otherChat.page, ownerChat.jobId);
  assert.equal(otherReadsOwner.status, 404);
  return { filing, secondInboxEmpty: true, sameQuestion: question, ownerAnswer: ownerChat.visibleReply,
    otherAnswer: otherChat.visibleReply, persistedAnswersVerified: true, otherReadsOwner: otherReadsOwner.status };
}

try {
  console.log(JSON.stringify(await run()));
} finally {
  await browser.close();
}
