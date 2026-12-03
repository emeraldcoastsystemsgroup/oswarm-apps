/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Follow a feed article through the selected Social authoring format on signed-in Native.
 */
import assert from 'node:assert/strict';
import { lstat, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const [journal, toolchain] = process.argv.slice(2);
assert.equal((await lstat(journal)).mode & 0o077, 0);
const { origin, actors, article, answers, candidate } = JSON.parse(await readFile(journal, 'utf8'));
assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
assert.ok(!['38788', '38798'].includes(new URL(origin).port));
const { chromium } = createRequire(toolchain)('playwright');
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome-stable' });
const content = '/api/social/content';
const operations = [content + '/draft', content + '/refine', content + '/drafts'];
const limit = 280;

async function open(person) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  context.setDefaultTimeout(12000);
  await context.route('**/*', route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin !== origin) return route.abort();
    if (req.method() === 'GET' && url.pathname === content + '/topics') {
      return route.fulfill({ json: { cards: [article] } });
    }
    if (req.method() === 'GET' || (person === 'owner' && req.method() === 'POST' && operations.includes(url.pathname))) return route.continue();
    return route.abort();
  });
  const login = await context.request.post(origin + '/sessions', { data: { token: actors[person] }, maxRedirects: 0 });
  assert.equal(login.status(), 201);
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  page.setDefaultNavigationTimeout(10000);
  const reply = await page.goto(origin + '/api/social/workspace', { waitUntil: 'domcontentloaded' });
  if (reply.status() !== 200) assert.fail(`Social workspace returned ${reply.status()}: ${await page.locator('body').innerText()}`);
  return page;
}

async function postReply(page, action, control) {
  const [reply] = await Promise.all([
    page.waitForResponse(r => new URL(r.url()).pathname === content + action && r.request().method() === 'POST'),
    control.click(),
  ]);
  assert.equal(reply.status(), 200);
  return reply;
}

async function authored(page, action, selector, exact) {
  const reply = await postReply(page, action, page.locator(selector));
  const body = await reply.json();
  assert.equal(reply.request().postDataJSON().target || null, candidate ? 'twitter' : null);
  assert.equal(body.draft, exact);
  assert.equal(body.tooLong, undefined);
  await page.waitForFunction(expected => document.querySelector('#text').value === expected, exact);
  assert.equal(await page.locator('#count').textContent(), `${exact.length} / ${limit}`);
  return exact.length;
}

async function saved(page) {
  return page.evaluate(async endpoint => {
    const reply = await fetch(endpoint, { cache: 'no-store' });
    if (!reply.ok) throw new Error(`Draft list returned ${reply.status}`);
    return (await reply.json()).drafts;
  }, content + '/drafts');
}

async function keep(page, text) {
  await postReply(page, '/drafts', page.locator('#saveBtn'));
  await page.getByRole('button', { name: 'Saved ✓', exact: true }).waitFor();
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('#wbar [data-go="saved"]').click();
  await page.locator('#saved').getByText(article.title, { exact: true }).waitFor();
  await page.getByRole('button', { name: /More for/ }).click();
  await page.getByRole('menuitem', { name: 'Open', exact: true }).click();
  assert.equal(await page.locator('#text').inputValue(), text);
  const records = await saved(page);
  assert.equal(records.length, 1);
  assert.equal(records[0].draft, text);
}

async function run() {
  const owner = await open('owner');
  await owner.locator('#feed .art').getByText(article.title, { exact: true }).click();
  await owner.getByRole('button', { name: /𝕏 X/ }).click();
  assert.equal(await owner.getByRole('button', { name: /𝕏 X/ }).getAttribute('aria-pressed'), 'true');
  const initial = candidate ? answers.fitDraft : answers.longDraft;
  const refined = candidate ? answers.fitRefine : answers.longRefine;
  const articleCharacters = await authored(owner, '/draft', '#draftBtn', initial);
  await owner.locator('#refineInput').fill('Keep the exact synthetic article link and write one sharper sentence.');
  const refineCharacters = await authored(owner, '/refine', '#refineBtn', refined);
  if (!candidate) return { target: null, articleCharacters, refineCharacters, retainedExactLink: refined.includes(article.url) };
  await keep(owner, refined);
  const other = await open('other');
  assert.deepEqual(await saved(other), []);
  return { target: candidate ? 'twitter' : null, articleCharacters, refineCharacters, retainedExactLink: refined.includes(article.url), savedReopened: true, separatePersonEmpty: true };
}

try {
  console.log(JSON.stringify(await run()));
} catch (error) {
  process.stderr.write(`${error.stack}\n`);
  process.exitCode = 1;
} finally {
  await browser.close();
}
