/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Verify an owned Business project and private assistant conversation in signed-in Native.
 */
import assert from 'node:assert/strict';
import { lstat, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const [journal, toolchain] = process.argv.slice(2);
assert.equal((await lstat(journal)).mode & 0o077, 0);
const { origin, actors, ticket, title, description, prompt, answer } = JSON.parse(await readFile(journal, 'utf8'));
assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
assert.ok(!['38788', '38798'].includes(new URL(origin).port));
const { chromium } = createRequire(toolchain)('playwright');
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome-stable' });
const openPath = '/api/ui/experiences/business-experience/open';
const allowedWrites = new Set(['/api/jarvis/ask', '/api/cockpit/recents']);
const sourcePaths = ['/api/jarvis/tasks', '/api/tickets', '/api/jarvis/overview'];

async function open(person) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  context.setDefaultTimeout(14000);
  await context.route('**/*', route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin) return route.abort();
    if (request.method() === 'GET' || (person === 'owner' && request.method() === 'POST' && allowedWrites.has(url.pathname))) {
      return route.continue();
    }
    return route.abort();
  });
  const signIn = await context.request.post(origin + '/sessions', { data: { token: actors[person] }, maxRedirects: 0 });
  assert.equal(signIn.status(), 201);
  const page = await context.newPage();
  const responses = sourcePaths.map(path => page.waitForResponse(response =>
    new URL(response.url()).pathname === path && response.request().method() === 'GET'));
  assert.equal((await page.goto(origin + openPath, { waitUntil: 'domcontentloaded' })).status(), 200);
  const reads = await Promise.all(responses);
  assert.deepEqual(reads.map(reply => reply.status()), [200, 200, 200]);
  return { page, sources: Object.fromEntries(sourcePaths.map((path, i) => [path, reads[i].status()])) };
}

async function read(page, route) {
  return page.evaluate(async path => {
    const reply = await fetch(path, { cache: 'no-store' });
    return { status: reply.status, body: await reply.json() };
  }, route);
}

async function project(page) {
  await page.getByRole('button', { name: 'Projects', exact: true }).click();
  const rows = page.locator('[data-module=projects] .project-row').filter({ hasText: title });
  const openTicket = rows.locator('button[data-work="ticket:' + ticket + '"]');
  await openTicket.waitFor();
  const ticketRead = page.waitForResponse(response => new URL(response.url()).pathname === '/api/tickets/' + ticket);
  await openTicket.click();
  const dialog = page.getByRole('dialog');
  await dialog.getByText(description, { exact: true }).waitFor();
  const detail = await ticketRead;
  assert.equal(detail.status(), 200);
  const detailBody = await detail.json();
  assert.equal(detailBody.ticket.ticketId, ticket);
  const details = dialog.getByRole('link', { name: 'Open ↗', exact: true });
  assert.equal(await details.getAttribute('href'), '/cockpit/?ticket=' + ticket);
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
}

async function assistant(page) {
  const composer = page.locator('#composer-input');
  await composer.fill(prompt);
  await composer.press('Enter');
  await page.getByText(answer, { exact: true }).first().waitFor({ timeout: 30000 });
  const shelf = await read(page, '/api/jarvis/tasks');
  assert.equal(shelf.status, 200);
  const finished = shelf.body.tasks.find(task => task.status === 'done' && String(task.result || '').includes(answer));
  assert.ok(finished?.id, JSON.stringify(shelf.body.tasks.map(task => ({status: task.status, title: task.title, keys: Object.keys(task)}))));
  return finished;
}

async function reopen(page) {
  const history = page.waitForResponse(response => new URL(response.url()).pathname === '/api/jarvis/history');
  assert.equal((await page.reload({ waitUntil: 'domcontentloaded' })).status(), 200);
  assert.equal((await history).status(), 200);
  await page.getByRole('button', { name: 'Ask', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByText(prompt, { exact: true }).waitFor();
  await dialog.getByText(answer, { exact: true }).waitFor();
}

async function run() {
  const { page, sources } = await open('owner');
  await project(page);
  const finished = await assistant(page);
  await reopen(page);
  const other = (await open('other')).page;
  await other.getByRole('button', { name: 'Projects', exact: true }).click();
  await other.locator('[data-module=projects]').waitFor();
  const otherRows = await read(other, '/api/tickets?limit=100');
  assert.equal(otherRows.status, 200);
  assert.ok(!otherRows.body.tickets.some(row => row.ticketId === ticket));
  assert.equal(await other.getByText(title, { exact: true }).count(), 0);
  const denied = await read(other, '/api/jarvis/ask/result?jobId=' + encodeURIComponent(finished.id));
  assert.equal(denied.status, 404);
  return { case: 'BUSINESS-NATIVE-WORK-SHELF-001', sources, projectDialog: true, exactTicketLink: true, exactAssistantAnswer: answer,
    finishedShelfTitle: finished.title, reopenedAssistantAnswer: true, secondStaffSawTicket: false,
    secondStaffSavedAnswerHttp: denied.status };
}

try {
  console.log(JSON.stringify(await run()));
} finally {
  await browser.close();
}
