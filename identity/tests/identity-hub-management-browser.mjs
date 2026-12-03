/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Verify saved connections refresh on return from their management tab.
 */
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {lstat, readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';

const [journal, toolchain] = process.argv.slice(2);
const file = await lstat(journal);
assert.ok(file.isFile() && (file.mode & 0o077) === 0);
const {origin, token, otherToken, candidate} = JSON.parse(await readFile(journal, 'utf8'));
assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
assert.ok(!['38788', '38798'].includes(new URL(origin).port));
const {chromium} = createRequire(toolchain)('playwright');

async function connectionsTab(context, app) {
  const opening = context.waitForEvent('page');
  opening.catch(() => {});
  await app.locator('#manageBtn').click();
  const tab = await opening;
  await tab.waitForURL(origin + '/utilities');
  await tab.bringToFront();
  return tab;
}

function response(page, path, method) {
  const pending = page.waitForResponse(reply => new URL(reply.url()).pathname === path
    && reply.request().method() === method);
  pending.catch(() => {});
  return pending;
}

async function connect(tab, provider, key) {
  await tab.locator('#connections-search').fill(provider.id);
  const row = tab.locator('#connections-list tr').filter({hasText: provider.label}).first();
  await row.getByRole('button', {name: 'Connect', exact: true}).click();
  const dialog = tab.getByRole('dialog');
  await dialog.getByLabel('Provider token or API key').fill(key);
  const submitted = response(tab, '/connectors/' + provider.id + '/connect', 'POST');
  await dialog.getByRole('button', {name: 'Save connection'}).click();
  const reply = await submitted;
  assert.equal(reply.status(), 200, 'Expected local synthetic credential write to succeed');
  assert.ok(!(await reply.text()).includes(key));
  await tab.locator('#configured-connections-list tr').filter({hasText: provider.label})
    .getByText('Active', {exact: true}).waitFor();
}

async function revoke(tab, provider, accept) {
  const row = tab.locator('#configured-connections-list tr').filter({hasText: provider.label});
  await row.getByText('Active', {exact: true}).waitFor();
  tab.once('dialog', prompt => accept ? prompt.accept() : prompt.dismiss());
  const pending = accept && response(tab, '/connectors/' + provider.id, 'DELETE');
  await row.getByRole('button', {name: 'Revoke Access'}).click();
  if (pending) {
    assert.equal((await pending).status(), 200);
    await tab.locator('#connections-list tr').filter({hasText: provider.label})
      .getByText('Revoked', {exact: true}).waitFor();
  }
}

async function returnToHub(tab, page, marker) {
  await page.bringToFront();
  await tab.close();
  return marker.waitFor({timeout: 2800}).then(() => true, () => false);
}

async function exercise(context) {
  const page = await context.newPage();
  await page.goto(origin + '/cockpit/?app=identity', {waitUntil: 'domcontentloaded'});
  const app = page.frameLocator('iframe[src^="/api/identity"]');
  await app.getByText('No accounts connected yet', {exact: true}).waitFor();
  await app.locator('#reviewBtn').click();
  await app.locator('#review').getByText(/haven't connected any accounts yet/).waitFor();
  const catalog = await page.evaluate(async () => {
    const reply = await fetch('/api/connect/list');
    return {status: reply.status, body: await reply.json()};
  });
  assert.equal(catalog.status, 200, JSON.stringify(catalog.body));
  const {providers} = catalog.body;
  const provider = providers.find(row => row.id === 'tmdb' && row.configured && !row.connected);
  assert.ok(provider, 'The unconnected disposable TMDB declaration is required');
  const key = randomBytes(24).toString('hex');
  const card = app.locator('#view-accounts .card').filter({hasText: provider.label});
  const first = await connectionsTab(context, app);
  await connect(first, provider, key);
  const foreign = await context.request.get(origin + '/connectors', {
    headers: {authorization: 'Bearer ' + otherToken},
  });
  assert.equal(foreign.status(), 200);
  assert.deepEqual((await foreign.json()).connections, []);

  const autoConnect = await returnToHub(first, page, card.getByText('Connected', {exact: true}).first());
  if (!autoConnect) await page.reload({waitUntil: 'domcontentloaded'});
  await card.getByText('Connected', {exact: true}).first().waitFor();
  assert.ok(!(await app.locator('body').innerText()).includes(key));
  const second = await connectionsTab(context, app);
  await revoke(second, provider, false);
  await revoke(second, provider, true);
  const autoRevoke = await returnToHub(second, page, card.getByText('Reconnect', {exact: true}).first());
  if (!autoRevoke) await page.reload({waitUntil: 'domcontentloaded'});
  await card.getByText('Reconnect', {exact: true}).first().waitFor();
  if (candidate) assert.deepEqual({autoConnect, autoRevoke}, {autoConnect: true, autoRevoke: true});
  return {provider: provider.id, reopenedWithoutReloadAfterSetup: autoConnect,
    reopenedWithoutReloadAfterRevoke: autoRevoke, explicitCancellationAndRevocation: true,
    emptyAccessReview: true, activeConnectionHiddenFromOtherPerson: true};
}

const browser = await chromium.launch({executablePath: process.env.OSHAL_IDENTITY_HUB_CHROME});
try {
  const context = await browser.newContext({viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true});
  context.setDefaultTimeout(8000);
  await context.route('**/*', route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin) return route.abort();
    if (request.method() === 'GET'
      || (request.method() === 'POST' && url.pathname === '/connectors/tmdb/connect')
      || (request.method() === 'DELETE' && url.pathname === '/connectors/tmdb')) return route.continue();
    return route.abort();
  });
  const actor = await context.request.get(origin + '/api/cli-tokens/whoami', {headers: {authorization: 'Bearer ' + token}});
  const who = await actor.json();
  assert.equal(who.operator, false);
  assert.match(who.sub, /^qa-identity-hub-[0-9a-f]{32}$/);
  assert.equal((await context.request.post(origin + '/sessions', {data: {token}, maxRedirects: 0})).status(), 201);
  try {
    console.log(JSON.stringify(await exercise(context)));
  } catch (error) {
    for (const page of context.pages()) for (const frame of page.frames()) {
      if (new URL(frame.url()).origin !== origin) continue;
      console.error(JSON.stringify({path: new URL(frame.url()).pathname,
        text: (await frame.locator('body').innerText({timeout: 800}).catch(() => '')).slice(0, 1200)}));
    }
    throw error;
  }
} finally {
  await browser.close();
}
