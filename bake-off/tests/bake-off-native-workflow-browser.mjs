/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Check the ordinary Bake-Off console and private benchmark under released Native.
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
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome-stable' });
const base = '/api/bake-off';
const name = 'Synthetic Arithmetic Benchmark';
const prompt = 'Return the sum of 17 and 29 in one line and explain the arithmetic briefly.';

async function open(person) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  context.setDefaultTimeout(12000);
  await context.route('**/*', route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin !== origin) return route.abort();
    if (req.method() === 'GET' || (person === 'owner' && req.method() === 'POST' && url.pathname === base + '/jobs')) return route.continue();
    return route.abort();
  });
  const login = await context.request.post(origin + '/sessions', { data: { token: actors[person] }, maxRedirects: 0 });
  assert.equal(login.status(), 201);
  const page = await context.newPage();
  const reply = await page.goto(origin + base + '/app', { waitUntil: 'domcontentloaded' });
  return { page, http: reply.status() };
}

async function read(page, route) {
  const response = await page.evaluate(async path => {
    const fetched = await fetch(path, { cache: 'no-store' });
    return { status: fetched.status, body: await fetched.json() };
  }, base + route);
  assert.equal(response.status, 200);
  return response.body;
}

async function save(page) {
  await page.locator('#f-name').fill(name);
  await page.locator('#f-prompt').fill(prompt);
  const [reply] = await Promise.all([
    page.waitForResponse(r => new URL(r.url()).pathname === base + '/jobs' && r.request().method() === 'POST'),
    page.getByRole('button', { name: 'Save job', exact: true }).click(),
  ]);
  const body = await reply.json();
  assert.ok([200, 201].includes(reply.status()), JSON.stringify(body));
  assert.equal(body.job.name, name);
  assert.equal(body.job.prompt, prompt);
  await page.locator('#msg').getByText('Saved.', { exact: true }).waitFor();
  return reply.status();
}

async function run() {
  const {page, http} = await open('owner');
  assert.equal(http, 200);
  const lanes = await read(page, '/lanes');
  assert.equal(lanes.configured, false);
  assert.deepEqual(lanes.lanes, []);
  await page.locator('#lanes').getByText(lanes.detail, { exact: false }).waitFor();
  const saveHttp = await save(page);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('#jobs').getByRole('button', { name, exact: true }).click();
  assert.equal(await page.locator('#f-prompt').inputValue(), prompt);
  const runs = page.locator('#run');
  assert.equal(await runs.isDisabled(), true);
  const ownerJobs = (await read(page, '/jobs')).jobs;
  assert.equal(ownerJobs.length, 1);
  const ownerReport = await read(page, '/jobs/' + encodeURIComponent(ownerJobs[0].id) + '/report');
  assert.equal(ownerReport.run, null);
  const other = await open('other');
  assert.equal(other.http, 200);
  assert.deepEqual((await read(other.page, '/jobs')).jobs, []);
  return { consoleHttp: http, laneCount: lanes.lanes.length, providerReason: lanes.reason, visiblePrerequisite: lanes.detail,
    saveHttp, exactPromptReopened: true, runDisabled: true, runButtonVisible: await runs.isVisible(), secondPersonEmpty: true };
}

try {
  console.log(JSON.stringify(await run()));
} finally {
  await browser.close();
}
