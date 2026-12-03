/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Check the owner’s saved day summary from a signed-in browser after a controlled writer failure.
 */
import assert from 'node:assert/strict';
import { lstat, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const [journal, toolchain] = process.argv.slice(2);
assert.equal((await lstat(journal)).mode & 0o077, 0);
const { origin, actors, summary, candidate } = JSON.parse(await readFile(journal, 'utf8'));
assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
assert.ok(!['38788', '38798'].includes(new URL(origin).port));
const { chromium } = createRequire(toolchain)('playwright');
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome-stable' });
const base = '/api/email';
const day = origin + base + '/my-day';

async function enter(name) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  context.setDefaultTimeout(15000);
  await context.route('**/*', route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin !== origin) return route.abort();
    if (req.method() === 'GET' || (name === 'owner' && req.method() === 'POST' && url.pathname === base + '/summary')) return route.continue();
    return route.abort();
  });
  const login = await context.request.post(origin + '/sessions', { data: { token: actors[name] }, maxRedirects: 0 });
  assert.equal(login.status(), 201);
  return context.newPage();
}

async function digest(page) {
  return page.evaluate(async endpoint => {
    const response = await fetch(endpoint, { cache: 'no-store' });
    return { status: response.status, body: await response.json() };
  }, base + '/summary/cached');
}

async function openDay(page, action) {
  const [attempt, navigation] = await Promise.all([
    page.waitForResponse(r => new URL(r.url()).pathname === base + '/summary' && r.request().method() === 'POST'),
    action(),
  ]);
  assert.equal(navigation.status(), 200);
  return attempt.status();
}

async function showSavedAndRefresh(page, summary) {
  let posts = 0;
  page.on('request', request => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === base + '/summary') posts += 1;
  });
  const reloaded = await page.reload({ waitUntil: 'domcontentloaded' });
  assert.equal(reloaded.status(), 200);
  await page.locator('#aiBody').getByText(summary, { exact: true }).waitFor();
  await page.locator('#aiStatus').getByText(/^Last saved /).waitFor();
  assert.equal(posts, 0);
  const [refusal] = await Promise.all([
    page.waitForResponse(r => new URL(r.url()).pathname === base + '/summary' && r.request().method() === 'POST'),
    page.getByRole('button', { name: 'Refresh summary', exact: true }).click(),
  ]);
  assert.equal(refusal.status(), 502);
  await page.getByText('Could not refresh. Showing your last saved summary.', { exact: true }).waitFor();
  assert.equal(await page.locator('#aiBody').textContent(), summary);
  assert.equal(posts, 1);
  return { automaticRefreshOnReload: false, manualRefreshHttp: refusal.status(), cachedSummaryVisibleOnReload: true };
}

async function observeBaselineFailure(owner){
  const failure = await openDay(owner, () => owner.reload({ waitUntil: 'domcontentloaded' }));
  assert.equal(failure, 502);
  await owner.getByText('Summary unavailable right now.', { exact: true }).waitFor();
  assert.equal(await owner.locator('#aiBody').getByText(summary, { exact: true }).count(), 0);
  return { automaticRefreshHttp: failure, cachedSummaryVisibleOnReload: false };
}

async function run() {
  const owner = await enter('owner');
  assert.equal(await openDay(owner, () => owner.goto(day, { waitUntil: 'domcontentloaded' })), 200);
  await owner.locator('#aiBody').getByText(summary, { exact: true }).waitFor();
  const original = await digest(owner);
  assert.equal(original.status, 200);
  assert.equal(original.body.cached.summary, summary);
  const reload = await (candidate ? showSavedAndRefresh(owner, summary) : observeBaselineFailure(owner));
  assert.deepEqual(await digest(owner), original);
  const other = await enter('other');
  await other.goto(origin + base + '/inbox', { waitUntil: 'domcontentloaded' });
  assert.deepEqual(await digest(other), { status: 200, body: { cached: null } });
  return { ownerInitialSummaryHttp: 200, ...reload, cachedSummaryRemainedIntact: true, unrelatedUserCacheEmpty: true };
}

try {
  console.log(JSON.stringify(await run()));
} finally {
  await browser.close();
}
