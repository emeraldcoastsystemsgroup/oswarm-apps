/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Verify the signed-in Feeds dashboard saves one owned Slack index and reopens it after a Native restart.
 */
import assert from 'node:assert/strict';
import { lstat, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const [journal, toolchain, phase] = process.argv.slice(2);
assert.equal((await lstat(journal)).mode & 0o077, 0);
const { origin, owner, other, outsider } = JSON.parse(await readFile(journal, 'utf8'));
assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
assert.ok(!['38788', '38798'].includes(new URL(origin).port));
const { chromium } = createRequire(toolchain)('playwright');
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome-stable' });
const messages = '/api/feeds/messages';
const dashboard = '/api/feeds/dashboard';
const syncPath = '/api/feeds/sync';
const want = ['Synthetic private reply is ready.', 'Synthetic release checklist is ready.'];

async function asPerson(token, width) {
  const context = await browser.newContext({ viewport: { width, height: 844 } });
  context.setDefaultTimeout(10000);
  await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  const login = await context.request.post(origin + '/sessions', { data: { token } });
  assert.equal(login.status(), 201);
  return context;
}

async function navigate(context, path = dashboard) {
  const page = await context.newPage();
  const opened = await page.goto(origin + path, { waitUntil: 'domcontentloaded' });
  assert.equal(opened.status(), 200);
  return page;
}

async function read(page) {
  return page.evaluate(async path => {
    const response = await fetch(path);
    const data = await response.json();
    return { status: response.status, data };
  }, messages);
}

async function sync(page, root) {
  const button = root.getByRole('button', { name: 'Sync now', exact: true });
  const reply = page.waitForResponse(r => new URL(r.url()).pathname === syncPath && r.request().method() === 'POST');
  await button.click();
  const response = await reply;
  const body = await response.json();
  assert.equal(response.status(), 200, JSON.stringify(body));
  assert.equal(body.stored, 2);
  assert.equal(body.skipped, 1);
  await root.getByText(/Synced: 2 messages indexed\. Slack refused 1 conversation\./).waitFor();
}

async function verify(page, root) {
  for (const text of want) await root.getByText(text, { exact: true }).waitFor();
  assert.equal(await root.getByText('Synthetic join must stay out').count(), 0);
  const { status, data } = await read(page);
  assert.equal(status, 200);
  assert.equal(data.syncViaPost, true);
  assert.ok(data.lastSyncedAt);
  assert.equal(data.count, 2);
  assert.deepEqual(data.messages.map(row => row.text).sort(), want);
  assert.ok(data.messages.every(row => row.user === 'Fixture teammate'));
  assert.deepEqual(data.messages.map(row => row.type).sort(), ['channel', 'im']);
}

async function verifyOther() {
  const context = await asPerson(other, 390);
  const page = await navigate(context);
  await page.getByRole('button', { name: 'Connect Slack', exact: true }).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Sync now', exact: true }).isVisible(), false);
  const { status, data } = await read(page);
  assert.equal(status, 200);
  assert.equal(data.connected, false);
  assert.deepEqual(data.messages, []);
  const denied = await page.evaluate(async path => (await fetch(path, { method: 'POST' })).status, syncPath);
  assert.equal(denied, 409);
  await context.close();

  const noGrant = await asPerson(outsider, 390);
  const refused = await noGrant.request.get(origin + messages);
  assert.ok([401, 403].includes(refused.status()), refused.status());
  await noGrant.close();
  return { separatePersonCount: 0, disconnectedSync: denied, outsiderHttp: refused.status() };
}

try {
  const context = await asPerson(owner, phase === 'write' ? 390 : 1440);
  if (phase === 'write') {
    const page = await navigate(context);
    const before = await read(page);
    assert.equal(before.status, 200);
    assert.equal(before.data.connected, undefined, JSON.stringify(before.data));
    assert.deepEqual(before.data.messages, []);
    await sync(page, page);
    await verify(page, page);
    await sync(page, page);
    await verify(page, page);
  } else {
    const page = await navigate(context, '/cockpit/?app=feeds&screen=feeds-dashboard');
    const frame = page.frameLocator('iframe[src*="/api/feeds/dashboard"]').first();
    await verify(page, frame);
  }
  await context.close();
  console.log(JSON.stringify({ phase, indexed: want.length, ...await verifyOther() }));
} finally {
  await browser.close();
}
