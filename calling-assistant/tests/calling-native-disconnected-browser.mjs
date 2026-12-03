/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Verify disconnected Calling, in-page retry and private saved setup on Native.
 */
import assert from 'node:assert/strict';
import {lstat, readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';

const [journal, toolchain] = process.argv.slice(2);
const file = await lstat(journal);
assert.ok(file.isFile() && (file.mode & 0o077) === 0);
const {origin, owner, other, denied} = JSON.parse(await readFile(journal, 'utf8'));
assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
assert.ok(!['38788', '38798'].includes(new URL(origin).port));
const {chromium} = createRequire(toolchain)('playwright');
const browser = await chromium.launch({executablePath: '/usr/bin/google-chrome-stable'});
const api = '/api/calling-assistant';
const app = '/cockpit/?app=calling-assistant';
const sample = 'Synthetic disclosure for setup verification only';

async function login(token, width, canSave = false) {
  const context = await browser.newContext({viewport: {width, height: 844}});
  context.setDefaultTimeout(8500);
  await context.route('**/*', route => {
    const req = route.request(), url = new URL(req.url());
    if (url.origin !== origin) return route.abort();
    if (['GET', 'HEAD'].includes(req.method())) return route.continue();
    if (req.method() === 'POST' && url.pathname === '/api/cockpit/recents') return route.continue();
    if (canSave && req.method() === 'PUT' && url.pathname === api + '/config') {
      const data = req.postDataJSON();
      assert.equal(data.introduction, sample);
      assert.equal(data.enabled, false);
      assert.equal(data.consent, false);
      assert.equal(data.connectionId, null);
      assert.deepEqual(data.allowedNumbers, []);
      return route.continue();
    }
    return route.abort();
  });
  const signed = await context.request.post(origin + '/sessions', {data: {token}, maxRedirects: 0});
  assert.equal(signed.status(), 201);
  return context;
}

async function open(page, configIntroduction = '') {
  const loaded = page.waitForResponse(response => new URL(response.url()).pathname === api + '/config' && response.status() === 200);
  assert.equal((await page.goto(origin + app, {waitUntil:'domcontentloaded'})).status(), 200);
  const frame = page.frameLocator(`iframe[src^="${api}/app"]`);
  await frame.getByRole('heading', {name: 'Connect Twilio to place calls', exact: true}).waitFor();
  assert.ok(await frame.locator('#startCall').isHidden());
  const settings = (await (await loaded).json()).config;
  assert.equal(settings.introduction, configIntroduction);
  assert.equal(settings.enabled, false);
  return frame;
}

async function retry(context, page, frame) {
  const check = frame.getByRole('button', {name:'Check again', exact:true});
  let requests = 0;
  let release;
  const hold = new Promise(resolve => { release = resolve; });
  const unavailable = async route => {
    requests++;
    await hold;
    await route.fulfill({status:503, json:{error:'calling_service_unavailable'}});
  };
  await context.route('**/api/calling-assistant/config', unavailable);
  const failed = page.waitForResponse(response => new URL(response.url()).pathname === api + '/config' && response.status() === 503);
  await check.focus();
  try {
    await page.keyboard.press('Enter');
    await frame.getByText('Checking…', {exact:true}).waitFor();
    await page.keyboard.press('Enter');
  } finally {
    release();
  }
  await failed;
  await frame.getByText('Could not check the Twilio connection. Try again.', {exact:true}).waitFor();
  assert.equal(requests, 1);
  assert.ok(await check.evaluate(button => button.ownerDocument.activeElement === button));
  const afterRefusal = (await frame.locator('#checkResult').innerText()).trim();
  const globalError = (await frame.locator('#message').textContent()).trim();
  assert.equal(globalError, '');
  await context.unroute('**/api/calling-assistant/config', unavailable);
  const retried = page.waitForResponse(response => new URL(response.url()).pathname === api + '/config' && response.status() === 200);
  await page.keyboard.press('Enter');
  assert.equal((await retried).status(), 200);
  await frame.getByText('Still no Twilio connection.', {exact: true}).waitFor();
  const staleGlobalError = (await frame.locator('#message').textContent()).trim();
  assert.equal(staleGlobalError, '');
  return {afterRefusal, globalError, disconnectedAfterRetry: true, staleGlobalError, requestsWhilePending: requests};
}

async function save(page, frame) {
  await frame.getByRole('tab', {name:'Calling settings'}).click();
  const disclosure = frame.getByLabel('Opening disclosure');
  await disclosure.fill(sample);
  const reply = page.waitForResponse(response => new URL(response.url()).pathname === api + '/config' && response.request().method() === 'PUT');
  await frame.getByRole('button', {name:'Save configuration', exact:true}).click();
  const readback = await reply;
  assert.equal(readback.status(), 200, await readback.text());
  assert.equal((await readback.json()).config.introduction, sample);
  await page.reload({waitUntil:'domcontentloaded'});
  const current = page.frameLocator(`iframe[src^="${api}/app"]`);
  const remembered = await current.getByRole('tab', {name: 'Calling settings'}).getAttribute('aria-selected') === 'true';
  if (!remembered) await current.getByRole('tab', {name: 'Calling settings'}).click();
  await disclosure.evaluate(async el => {
    const end = Date.now() + 6500;
    while (!el.value && Date.now() < end) await new Promise(resolve => setTimeout(resolve, 35));
  });
  assert.equal(await disclosure.inputValue(), sample);
  return {savedAndReopened: true, settingsReopenedByOuterRefresh: remembered};
}

try {
  const phoneContext = await login(owner, 390, true);
  const page = await phoneContext.newPage();
  const frame = await open(page);
  const phone = await retry(phoneContext, page, frame);
  const settings = await save(page, frame);
  const otherContext = await login(other, 1440);
  const desktopPage = await otherContext.newPage();
  const otherFrame = await open(desktopPage);
  const desktop = await retry(otherContext, desktopPage, otherFrame);
  const outsider = await login(denied, 390);
  const refusal = await outsider.request.get(origin + api + '/config', {headers: {'X-Oshal-Calling':'1'}});
  assert.ok([401,403].includes(refusal.status()));
  console.log(JSON.stringify({phone, desktop, settings, separateAccountUnchanged: true, outsiderHttp: refusal.status()}));
} finally {
  await browser.close();
}
