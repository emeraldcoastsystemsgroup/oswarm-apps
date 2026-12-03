/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Exercise real Payments setup in signed-in Native without a provider credential.
 */
import assert from 'node:assert/strict';
import { lstat, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const [journal, toolchain] = process.argv.slice(2);
const stat = await lstat(journal);
assert.ok(stat.isFile() && (stat.mode & 0o077) === 0);
const { origin, token, ungranted } = JSON.parse(await readFile(journal, 'utf8'));
const url = new URL(origin);
assert.equal(url.hostname, '127.0.0.1');
assert.ok(!['38788', '38798'].includes(url.port));
const { chromium } = createRequire(toolchain)('playwright');
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome-stable' });

async function session(access, width) {
  const context = await browser.newContext({ viewport: { width, height: 844 } });
  await context.route('**/*', route => {
    const request = route.request();
    const target = new URL(request.url());
    const passive = ['GET', 'HEAD'].includes(request.method());
    const shellRecent = request.method() === 'POST' && target.pathname === '/api/cockpit/recents';
    return target.origin === origin && (passive || shellRecent) ? route.continue() : route.abort();
  });
  const signIn = await context.request.post(origin + '/sessions', { data: { token: access }, maxRedirects: 0 });
  assert.equal(signIn.status(), 201);
  context.setDefaultTimeout(10000);
  return context;
}

async function inspectPayments(context, width) {
  const page = await context.newPage();
  const denied = [];
  page.on('response', response => {
    const path = new URL(response.url()).pathname;
    if (path.startsWith('/api/payments') && response.status() >= 400) denied.push([path, response.status()]);
  });
  assert.equal((await page.goto(origin + '/cockpit/?app=payments')).status(), 200);
  const shell = page.locator('iframe[src^="/api/payments/"]');
  const frame = shell.contentFrame();
  const setup = frame.getByRole('heading', { name: 'Connect Stripe to take payments', exact: true });
  await setup.waitFor().catch(async error => {
    console.error('Payments display', (await frame.locator('body').innerText().catch(() => '')).slice(0, 1600));
    throw error;
  });
  const connect = frame.getByRole('link', { name: 'Connect Stripe', exact: true });
  const check = frame.getByRole('button', { name: 'Check again', exact: true });
  assert.equal(await connect.count(), 1);
  assert.ok(await frame.getByRole('button', { name: 'Create link', exact: true }).isDisabled());
  const [reply] = await Promise.all([
    page.waitForResponse(response => new URL(response.url()).pathname === '/api/payments/providers'),
    check.click(),
  ]);
  assert.equal(reply.status(), 200);
  await frame.getByText('Still not connected', { exact: false }).waitFor();
  const [popup] = await Promise.all([context.waitForEvent('page'), connect.click()]);
  await popup.waitForURL(target => target.origin === origin && target.pathname === '/utilities');
  const destination = new URL(popup.url());
  await popup.getByRole('heading', {name: 'Connections', exact: true}).waitFor();
  assert.equal(destination.origin, origin);
  await popup.close();
  assert.ok(await setup.isVisible());
  assert.ok(await check.isEnabled());
  await check.focus();
  const viaKeyboard = page.waitForResponse(response => response.url().endsWith('/api/payments/providers') && response.status() === 200);
  await check.press('Enter');
  await viaKeyboard;
  await frame.getByText('Still not connected', { exact: false }).waitFor();
  const checkFocus = await check.evaluate(el => el.ownerDocument.activeElement === el);
  let interceptedFailures = 0;
  const refuse = route => {
    interceptedFailures++;
    return route.fulfill({status: 503, json: {error: 'Temporary provider read failure'}});
  };
  await context.route('**/api/payments/providers', refuse);
  for (let attempt = 0; attempt < 2; attempt++) {
    const failed = page.waitForResponse(response => response.url().endsWith('/api/payments/providers') && response.status() === 503);
    await check.click();
    await failed;
    await frame.getByText(/Could not check the connection:/).last().waitFor();
    await check.waitFor();
  }
  assert.equal(interceptedFailures, 2);
  const refusalMessages = await frame.getByText(/Could not check the connection:/).count();
  await context.unroute('**/api/payments/providers', refuse);
  const retried = page.waitForResponse(response => response.url().endsWith('/api/payments/providers') && response.status() === 200);
  await check.click();
  await retried;
  await frame.getByText('Still not connected', {exact: false}).waitFor();
  const refusalCleared = await frame.getByText(/Could not check the connection:/).count() === 0;
  assert.equal(checkFocus, true, 'Keyboard focus returns to Check again');
  assert.equal(refusalMessages, 1, 'Only the current connection failure is shown');
  assert.equal(refusalCleared, true, 'A successful refresh clears the error');
  const frameGeometry = await frame.locator('body').evaluate(body => ({
    viewport: body.ownerDocument.documentElement.clientWidth,
    content: body.ownerDocument.documentElement.scrollWidth,
  }));
  return { width, providerReadback: reply.status(), disabledCheckout: true, settingsPath: destination.pathname,
    connectionsHeadingVisible: true, paymentsRemainedOpen: true, frameGeometry, checkFocus, refusalMessages, refusalCleared, denied };
}

try {
  const phone = await inspectPayments(await session(token, 390), 390);
  const desktop = await inspectPayments(await session(token, 1440), 1440);
  const outside = await session(ungranted, 390);
  const forbidden = await outside.request.get(origin + '/api/payments/providers');
  assert.ok([401, 403].includes(forbidden.status()));
  console.log(JSON.stringify({phone, desktop, outsideProvidersStatus: forbidden.status(), providerCredentialUsed: false}));
} finally {
  await browser.close();
}
