/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Replay Ambient Recall teaching, lookup, and removal with two app-scoped people.
 */
import assert from 'node:assert/strict';
import { lstat, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const [journal, toolchain] = process.argv.slice(2);
assert.equal((await lstat(journal)).mode & 0o077, 0);
const { origin, actors } = JSON.parse(await readFile(journal, 'utf8'));
assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
assert.ok(!['38788', '38798'].includes(new URL(origin).port));
const { chromium } = createRequire(toolchain)('playwright');
const base = '/api/person-model';
const fact = 'My preferred workshop color is amber';
const explicitQuestion = 'What does my profile say about workshop color?';
const ordinaryQuestion = 'What is my preferred workshop color?';
const transcriptQuestion = 'How many times has Unknown Colleague mentioned workshop color?';
const profileRoute = base + '/recall';
const transcriptRoute = '/api/jarvis/ambient/person/recall';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome-stable' });

async function open(name) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  context.setDefaultTimeout(8500);
  await context.route('**/*', route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin) return route.abort();
    if (request.method() === 'GET' || (request.method() === 'POST' && url.pathname === base + '/profile-cards')) return route.continue();
    return route.abort();
  });
  const login = await context.request.post(origin + '/sessions', { data: { token: actors[name] }, maxRedirects: 0 });
  assert.equal(login.status(), 201);
  const page = await context.newPage();
  await page.goto(origin + '/cockpit/?app=person-model&screen=ambient-recall', { waitUntil: 'domcontentloaded' });
  const view = page.frameLocator('iframe[src^="/api/person-model"]');
  await view.getByRole('tab', { name: 'Recall', exact: true }).waitFor();
  return { page, view };
}

async function cards({view}) {
  await view.getByRole('tab', { name: 'Profile & Cards', exact: true }).click();
  await view.getByRole('heading', { name: /Learned Profile & Household Facts/ }).waitFor();
}

async function recall({page, view}, question) {
  await view.getByRole('tab', { name: 'Recall', exact: true }).click();
  await view.locator('#q').fill(question);
  const hits = [];
  function record(response) {
    const path = new URL(response.url()).pathname;
    if ((path === profileRoute || path === transcriptRoute) && response.request().method() === 'GET') {
      hits.push({ path, status: response.status() });
    }
  }
  page.on('response', record);
  try {
    const button = view.getByRole('button', { name: 'Recall', exact: true });
    await button.click();
    await button.and(view.locator(':enabled')).waitFor();
    const answer = await view.locator('#answer').innerText();
    return { hits, includesFact: answer.includes(fact) };
  } finally {
    page.off('response', record);
  }
}

async function teach({page, view}) {
  const [response] = await Promise.all([
    page.waitForResponse(r => new URL(r.url()).pathname === base + '/profile-cards' && r.request().method() === 'POST'),
    view.locator('#teach-fact-input').fill(fact).then(() => view.getByRole('button', { name: 'Teach Fact' }).click()),
  ]);
  assert.equal(response.status(), 200);
  await view.getByText(fact, { exact: true }).waitFor();
}

async function remove({page, view}) {
  const row = view.locator('.fact-item').filter({hasText: fact});
  const [response] = await Promise.all([
    page.waitForResponse(r => new URL(r.url()).pathname === base + '/profile-cards' && r.request().method() === 'POST'),
    row.getByTitle('Remove fact').click(),
  ]);
  assert.equal(response.status(), 200);
  await row.waitFor({state: 'detached'});
}

async function workflow(owner, other) {
  await cards(owner);
  await teach(owner);
  await owner.page.reload({ waitUntil: 'domcontentloaded' });
  await cards(owner);
  await owner.view.getByText(fact, { exact: true }).waitFor();
  const profileRead = { path: profileRoute, status: 200 };
  const unsupportedQuestion = { path: transcriptRoute, status: 400 };
  const ownerExplicit = await recall(owner, explicitQuestion);
  assert.deepEqual(ownerExplicit, { hits: [profileRead], includesFact: true });
  const ownerOrdinary = await recall(owner, ordinaryQuestion);
  assert.deepEqual(ownerOrdinary, { hits: [unsupportedQuestion, profileRead], includesFact: true });
  const ownerTranscript = await recall(owner, transcriptQuestion);
  assert.deepEqual(ownerTranscript, { hits: [{ path: transcriptRoute, status: 200 }], includesFact: false });
  await cards(other);
  assert.equal(await other.view.getByText(fact, { exact: true }).count(), 0);
  const otherOrdinary = await recall(other, ordinaryQuestion);
  assert.deepEqual(otherOrdinary, { hits: [unsupportedQuestion, profileRead], includesFact: false });
  await cards(owner);
  await remove(owner);
  await owner.page.reload({ waitUntil: 'domcontentloaded' });
  await cards(owner);
  assert.equal(await owner.view.getByText(fact, { exact: true }).count(), 0);
  const afterRemoval = await recall(owner, ordinaryQuestion);
  assert.deepEqual(afterRemoval, { hits: [unsupportedQuestion, profileRead], includesFact: false });
  return { factReopened: true, ownerExplicit, ownerOrdinary, ownerTranscript, otherOrdinary, removedAfterReload: true };
}

try {
  const [owner, other] = await Promise.all([open('owner'), open('other')]);
  console.log(JSON.stringify(await workflow(owner, other)));
} finally {
  await browser.close();
}
