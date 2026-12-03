/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Read an existing paper session in the ordinary signed-in Recap Review.
 */
import assert from 'node:assert/strict';
import {lstat, readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';

const [journal, toolchain] = process.argv.slice(2);
assert.equal((await lstat(journal)).mode & 0o077, 0);
const {origin, token, day, label, candidate} = JSON.parse(await readFile(journal, 'utf8'));
assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
assert.ok(!['38788', '38798'].includes(new URL(origin).port));
const {chromium} = createRequire(toolchain)('playwright');
const browser = await chromium.launch({executablePath: '/usr/bin/google-chrome-stable'});
try {
  const context = await browser.newContext({viewport: {width: 390, height: 844}});
  context.setDefaultTimeout(9500);
  await context.route('**/*', route => {
    const request = route.request();
    return new URL(request.url()).origin === origin && request.method() === 'GET' ? route.continue() : route.abort();
  });
  assert.equal((await context.request.post(origin + '/sessions', {data: {token}, maxRedirects: 0})).status(), 201);
  const page = await context.newPage();
  await page.goto(origin + '/cockpit/?app=daily-trade-recap', {waitUntil: 'domcontentloaded'});
  const frame = page.frameLocator('iframe[src^="/api/daily-trade-recap"]');
  const record = frame.getByRole('row').filter({hasText: 'Recap recorded for ' + day});
  await record.waitFor();
  const disclosure = record.getByText('Read recap', {exact: true});
  const body = record.getByText(label, {exact: true});
  const recordCanOpen = await disclosure.isVisible();
  assert.equal(recordCanOpen, candidate);
  assert.equal(await body.isVisible(), false);
  if (candidate) {
    await disclosure.click();
    await body.waitFor();
    assert.equal(await record.getByText(/Zebra is the earlier/).count(), 0);
    await disclosure.click();
    await body.waitFor({state: 'hidden'});
  }
  await frame.locator('#refresh').click();
  await record.waitFor();
  if (candidate) {
    await disclosure.click();
    await body.waitFor();
  }
  console.log(JSON.stringify({signedInRecordVisible: true, signedInSummaryVisible: await body.isVisible(),
    recordCanOpen, openedAgainAfterRefresh: candidate}));
} finally {
  await browser.close();
}
