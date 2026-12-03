/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | File a held and running alert from the signed-in queue and follow the exact ticket.
 */
import assert from 'node:assert/strict';
import { lstat, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { setTimeout } from 'node:timers/promises';

const [journal, toolchain] = process.argv.slice(2);
assert.equal((await lstat(journal)).mode & 0o077, 0);
const { origin, owner, other, denied, answer, withReader, requireFixed } = JSON.parse(await readFile(journal, 'utf8'));
assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
assert.ok(!['38788', '38798'].includes(new URL(origin).port));
const { chromium } = createRequire(toolchain)('playwright');
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome-stable' });
const app = 'intelligent-processing';
const title = 'Synthetic inventory freshness exceeds five minutes';
const heldTitle = 'Synthetic inventory freshness operator hold';
const detail = 'Fixture only. An inventory refresh completed at 10:00 UTC. The local read model still displayed its 09:52 UTC snapshot at 10:07 UTC.';
const submission = '/api/v1/tickets';
const board = '/cockpit/?app=' + app;
const counts = '/api/' + app + '/queue';

async function signIn(token, allowFiling) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  context.setDefaultTimeout(6500);
  await context.route('**/*', route => {
    const request = route.request(), url = new URL(request.url()), method = request.method();
    if (url.origin !== origin) return route.abort();
    if (method === 'GET' || method === 'HEAD') return route.continue();
    if (method === 'POST' && url.pathname === '/api/cockpit/recents') return route.continue();
    if (allowFiling && method === 'POST' && url.pathname === submission) {
      const form = request.postDataJSON();
      assert.deepEqual(form, { kind: app, title: form.start ? title : heldTitle, start: form.start, description: detail });
      return route.continue();
    }
    return route.abort();
  });
  assert.equal((await context.request.post(origin + '/sessions', { data: {token}, maxRedirects: 0 })).status(), 201);
  return context.newPage();
}

async function openQueue(page) {
  assert.equal((await page.goto(origin + board)).status(), 200);
  const frame = page.frameLocator('iframe[src^="/apps/intelligent-processing/"]');
  await frame.getByRole('heading', { name: 'File an alert' }).waitFor().catch(async error => {
    console.error('Frames:', page.frames().map(frame => new URL(frame.url()).pathname));
    throw error;
  });
  await frame.locator('#status').getByText(/tickets? on this queue/).waitFor();
  return frame;
}

async function post(page, frame, start) {
  await frame.getByLabel('Alert title').fill(start ? title : heldTitle);
  await frame.getByLabel('Alert text').fill(detail);
  await frame.getByRole('checkbox', {name: /Start the investigation now/}).setChecked(start);
  const sent = page.waitForResponse(response => response.request().method() === 'POST'
    && new URL(response.url()).pathname === submission);
  sent.catch(() => {});
  await frame.getByRole('button', {name: 'File the alert'}).click();
  const response = await sent;
  assert.equal(response.status(), 200, await response.text());
  const result = await response.json();
  const { ticket } = result;
  assert.ok(ticket.id);
  assert.equal(ticket.workflow, app + ':' + app);
  const record = await read(page, submission + '/' + ticket.id);
  assert.equal(record.status, 200, JSON.stringify(record.body));
  assert.equal((record.body.ticket ?? record.body).title, start ? title : heldTitle);
  const notice = frame.locator('#file-result');
  await notice.getByText(/Filed/).waitFor();
  const message = await notice.innerText();
  const startResult = result.start || {};
  if (requireFixed) {
    const acknowledgement = start
      ? (withReader ? /Investigation queued/ : /did not start.*Intelligent Operations Reader/i)
      : /waits in the queue/;
    assert.match(message, acknowledgement);
    const saved = notice.getByRole('link', {name: 'Open filed alert'});
    assert.equal(new URL(await saved.getAttribute('href'), origin).searchParams.get('ticket'), ticket.id);
  }
  return { id: ticket.id, status: ticket.status, message,
    dispatch: { status: startResult.status, refusal: startResult.refused, detail: startResult.detail } };
}

async function read(page, path) {
  return page.evaluate(async url => {
    const response = await fetch(url, {credentials: 'same-origin', cache: 'no-store'});
    return {status: response.status, body: await response.json()};
  }, path);
}

async function settled(page, ticket) {
  const end = Date.now() + (withReader ? 82000 : 10000);
  let record;
  while (Date.now() < end) {
    const reply = await read(page, submission + '/' + ticket.id);
    assert.equal(reply.status, 200, JSON.stringify(reply.body));
    record = reply.body.ticket ?? reply.body;
    if (['failed', 'done', 'blocked', 'cancelled'].includes(record.status)) break;
    await setTimeout(750);
  }
  const history = await read(page, submission + '/' + ticket.id + '/history');
  const work = await read(page, '/tickets/' + ticket.id + '/work');
  const events = history.body.events ?? history.body.history ?? history.body;
  const rows = Array.isArray(events) ? events : [];
  const cause = rows.map(row => ({ reason: row.reason ?? row.detail ?? row.message, to: row.to }));
  const phases = (work.body.work || []).map(row => ({
    phase: row.phase.name, status: row.state, retainedAnswer: JSON.stringify(row.answer).includes(answer),
  }));
  return {status: record.status, phase: record.position?.name, history: cause, workHttp: work.status, phases};
}

async function downloadAnswer(page) {
  await page.locator('.td-tab[data-tab="artifacts"]').click();
  const link = page.getByRole('link', {name: 'Download answer.md', exact: true}).first();
  const downloading = page.waitForEvent('download');
  downloading.catch(() => {});
  await link.click();
  const download = await downloading;
  assert.equal(await readFile(await download.path(), 'utf8'), answer);
  return download.suggestedFilename();
}

async function openOriginal(page, frame, ticket) {
  await frame.getByLabel('Show').selectOption('all');
  const row = frame.getByRole('row').filter({hasText: title});
  const link = row.getByRole('link', {name: 'Open'});
  const href = await link.getAttribute('href');
  assert.equal(new URL(href, origin).searchParams.get('ticket'), ticket.id);
  await link.click();
  await page.waitForURL(url => url.searchParams.get('ticket') === ticket.id);
  const detail = page.locator('#tvDetailPane');
  await detail.getByText(title, {exact: true}).waitFor();
  return {path: new URL(href, origin).pathname, openedDetail: true};
}

try {
  const page = await signIn(owner, true);
  const queue = await openQueue(page);
  const held = await post(page, queue, false);
  const started = await post(page, queue, true);
  assert.equal(held.status, 'queued');
  assert.equal(started.dispatch.status, withReader ? 'queued' : 'refused');
  if (!withReader) assert.equal(started.dispatch.refusal, 'deny_tier');
  const final = await settled(page, started);
  if (withReader) {
    assert.equal(final.status, 'done', JSON.stringify(final));
    const expected = ['investigate', 'review', 'revise'];
    assert.deepEqual(final.phases.map(row => row.phase).sort(), expected.sort());
    assert.ok(final.phases.every(row => row.status === 'completed' && row.retainedAnswer));
  } else {
    assert.equal(final.status, 'failed');
    assert.equal(final.phases.length, 0);
  }
  if (requireFixed) {
    await queue.locator('#file-result').getByRole('link', {name: 'Open filed alert'}).click();
    await page.waitForURL(url => url.searchParams.get('ticket') === started.id);
    await page.locator('#tvDetailPane').getByText(title, {exact: true}).waitFor();
  }
  await page.reload();
  const persisted = await openQueue(page);
  const opened = await openOriginal(page, persisted, started);
  if (withReader) opened.downloaded = await downloadAnswer(page);
  const separate = await signIn(other, false);
  const separateQueue = await openQueue(separate);
  assert.match(await separateQueue.locator('#status').innerText(), /^0 tickets/);
  const otherTicket = await read(separate, submission + '/' + started.id);
  assert.equal(otherTicket.status, 404);
  const refused = await signIn(denied, false);
  await refused.goto(origin + board);
  const denial = await read(refused, counts);
  assert.equal(denial.status, 403);
  console.log(JSON.stringify({viewport: '390x844', held: held.status, submitted: started.status, initialMessage: started.message, dispatch: started.dispatch,
    final, opened, otherQueueRows: 0, otherTicketHttp: otherTicket.status, deniedQueueHttp: denial.status}));
} finally {
  await browser.close();
}
