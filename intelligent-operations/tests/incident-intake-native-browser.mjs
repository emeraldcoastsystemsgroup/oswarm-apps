/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Verify an ordinary editor can file and reopen the exact owned incident on Native.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Follow the documented RCA library address through the phone cockpit.
 */
import assert from 'node:assert/strict';
import { lstat, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const [journal, toolchain] = process.argv.slice(2);
assert.equal((await lstat(journal)).mode & 0o077, 0);
const { origin, owner, other, denied } = JSON.parse(await readFile(journal, 'utf8'));
assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
assert.ok(!['38788', '38798'].includes(new URL(origin).port));
const { chromium } = createRequire(toolchain)('playwright');
const viewport = { width: 390, height: 844 };
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome-stable' });
const app = 'intelligent-operations';
const title = 'Synthetic inventory service delay';
const description = 'Only a generated fixture is affected. Response time rose from 120 ms to 800 ms after a configuration change.';
const writes = [];

async function login(token, mayCreate = false) {
  const context = await browser.newContext({ viewport });
  context.setDefaultTimeout(8000);
  await context.route('**/*', route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin) return route.abort();
    if (request.method() === 'GET' || request.method() === 'HEAD') return route.continue();
    if (request.method() === 'POST' && url.pathname === '/api/cockpit/recents') return route.continue();
    if (mayCreate && request.method() === 'POST' && url.pathname === '/api/v1/tickets') {
      const form = request.postDataJSON();
      assert.equal(form.ticketType, app);
      assert.equal(form.title, title);
      assert.equal(form.description, description);
      writes.push(url.pathname);
      return route.continue();
    }
    return route.abort();
  });
  const session = await context.request.post(origin + '/sessions', {data: {token}, maxRedirects: 0});
  assert.equal(session.status(), 201);
  return context.newPage();
}

async function fileIncident(page) {
  const route = '/cockpit/?app=' + app + '&screen=tickets';
  assert.equal((await page.goto(origin + route)).status(), 200);
  await page.locator('#tvCreateTicket').click();
  await page.locator('#ctTitle').fill(title);
  await page.locator('#ctDescription').fill(description);
  await page.locator('#ctType option[value="' + app + '"]').waitFor({state: 'attached'});
  await page.locator('#ctType').selectOption(app);
  const accepted = page.waitForResponse(reply => reply.request().method() === 'POST'
    && new URL(reply.url()).pathname === '/api/v1/tickets');
  accepted.catch(() => {});
  await page.locator('#createTicketForm button[type=submit]').click();
  const reply = await accepted;
  assert.equal(reply.status(), 200, await reply.text());
  const {ticket} = await reply.json();
  assert.ok(ticket.id);
  assert.equal(ticket.status, 'queued');
  assert.equal(ticket.workflow, app + ':' + app);
  return ticket.id;
}

function record(page) {
  return library(page).locator('#rca-list').getByRole('button', {name: new RegExp(title)});
}

function library(page) {
  return page.frameLocator('iframe[src^="/api/' + app + '/app"]');
}

async function openLibrary(page) {
  const route = '/cockpit/?app=' + app + '&screen=operations-library';
  assert.equal((await page.goto(origin + route)).status(), 200);
  await library(page).locator('#rca-list').waitFor();
}

async function reopen(page, id) {
  await openLibrary(page);
  await record(page).waitFor();
  await page.reload();
  await record(page).click();
  await library(page).locator('#rca-detail').getByText(/Ticket state: Queued/).waitFor();
  const original = library(page).getByRole('link', {name: 'Open original ticket'});
  assert.equal(await original.getAttribute('href'), '/cockpit/?app=' + app + '&ticket=' + id);
  await original.click();
  await page.locator('#tvDetailPane').getByText(title, {exact: true}).waitFor();
}

async function checkIsolation(id) {
  const admitted = await login(other);
  await openLibrary(admitted);
  await library(admitted).locator('#rca-status').filter({hasText: /0 matching records/}).waitFor();
  assert.equal(await record(admitted).count(), 0);
  const ungranted = await login(denied);
  const detail = await ungranted.goto(origin + '/api/v1/tickets/' + encodeURIComponent(id));
  assert.equal(detail.status(), 404);
  return {otherAdmittedEditorSawRecord: false, ungrantedHttp: detail.status()};
}

try {
  const first = await login(owner, true);
  const id = await fileIncident(first);
  await reopen(first, id);
  assert.deepEqual(writes, ['/api/v1/tickets']);
  console.log(JSON.stringify({viewport, ownedQueuedIncidentReopened: true, creates: writes.length, ...await checkIsolation(id)}));
} finally {
  await browser.close();
}
