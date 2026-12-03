/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Exercise the released Career Coaching browser with actual Native roles and approval.
 */
import assert from 'node:assert/strict';
import { lstat, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const [journal, toolchain] = process.argv.slice(2);
assert.equal((await lstat(journal)).mode & 0o077, 0);
const { origin, actors, alias, note } = JSON.parse(await readFile(journal, 'utf8'));
assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
assert.ok(!['38788','38798'].includes(new URL(origin).port));
const { chromium } = createRequire(toolchain)('playwright');
const base = '/api/career-coaching';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome-stable' });

async function open(name, screen) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  context.setDefaultTimeout(8500);
  await context.route('**/*', route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin) return route.abort();
    if (request.method() === 'GET' || (request.method() === 'POST' &&
      (url.pathname.startsWith(base + '/') || /^\/tickets\/[^/]+\/application\/(confirmation|decision)$/.test(url.pathname)))) return route.continue();
    return route.abort();
  });
  const session = await context.request.post(origin + '/sessions', { data: { token: actors[name] }, maxRedirects: 0 });
  assert.equal(session.status(), 201);
  const page = await context.newPage();
  const observed = [];
  page.on('response', reply => {
    const path = new URL(reply.url()).pathname;
    if (path.startsWith(base) || path.endsWith('/application/decision')) {
      observed.push({ method: reply.request().method(), path: path.replace(/[a-f0-9-]{36}/g, '<fixture>'), http: reply.status() });
    }
  });
  await page.goto(origin + '/cockpit/?app=career-coaching&screen=' + screen, { waitUntil: 'domcontentloaded' });
  return { page, view: page.frameLocator('iframe[src^="/api/career-coaching"]'), observed };
}

async function fill(seeker, code) {
  await seeker.view.locator('#alias').fill(alias);
  await seeker.view.locator('#coach-code').fill(code);
  await seeker.view.locator('#days').selectOption('1');
  await seeker.view.locator('#include-steps').check();
  await seeker.view.locator('.step-text').first().fill(note);
  await seeker.view.getByRole('button', { name: 'Review', exact: true }).click();
  await seeker.view.locator('#review-snapshot').getByText(note, { exact: true }).waitFor();
  await seeker.view.locator('#review-terms').getByText(/1 day/).waitFor();
  await seeker.view.locator('#review-share').click();
  await seeker.view.locator('#confirm').waitFor();
}

async function coachCode(coach) {
  await coach.view.getByRole('button', { name: 'Get my code', exact: true }).click();
  await coach.view.getByRole('button', { name: 'New code', exact: true }).waitFor();
  const code = (await coach.view.locator('#code-value').innerText()).trim();
  assert.match(code, /^[A-Z2-9]{4}(?:-[A-Z2-9]{4}){2}$/);
  return code;
}

async function detail(actor, path) {
  return actor.page.evaluate(async (url) => {
    const res = await fetch(url, { cache: 'no-store' });
    return { status: res.status, body: await res.json() };
  }, path);
}

async function workflow(seeker, coach, other) {
  const code = await coachCode(coach);
  await seeker.view.locator('#share-empty').waitFor();
  await fill(seeker, code);
  await seeker.view.locator('#confirm-cancel').click();
  const notShared = await detail(coach, base + '/shared-with-me');
  assert.equal(notShared.status, 200);
  assert.equal(notShared.body.clients.length, 0);
  await seeker.view.locator('#review-share').click();
  await seeker.view.locator('#confirm-share').click();
  await seeker.view.getByRole('button', { name: 'Stop sharing', exact: true }).waitFor();
  assert.equal(seeker.observed.filter(row => row.path.endsWith('/application/decision') && row.http === 200).length, 1);
  await coach.page.reload({ waitUntil: 'domcontentloaded' });
  await coach.view.getByRole('heading', { name: alias, exact: true }).waitFor();
  await coach.view.getByText(note, { exact: true }).waitFor();
  const shared = await detail(coach, base + '/shared-with-me');
  assert.equal(shared.status, 200);
  const [entry] = shared.body.clients;
  assert.equal(shared.body.clients.length, 1);
  assert.equal(entry.alias, alias);
  assert.equal(Date.parse(entry.expiresAt) - Date.parse(entry.publishedAt), 86400000);
  assert.ok(!JSON.stringify(entry).includes('qa-coaching-client'));
  const distinct = await detail(other, base + '/shared-with-me');
  assert.equal(distinct.status, 200);
  assert.equal(distinct.body.clients.length, 0);
  await seeker.view.getByRole('button', { name: 'Stop sharing', exact: true }).click();
  await seeker.view.getByText('Stopped', { exact: true }).waitFor();
  const revoked = await detail(coach, base + '/shared-with-me');
  assert.equal(revoked.status, 200);
  assert.equal(revoked.body.clients.length, 0);
  await coach.page.reload({ waitUntil: 'domcontentloaded' });
  await coach.view.locator('#client-empty').waitFor();
  assert.equal((await detail(coach, base + '/shared-with-me')).body.clients.length, 0);
  return { canceledWithoutSharing: true, confirmedShares: 1, recipientCanReopen: true,
    sharedOneDay: true, thirdCoachEmpty: true, revokedImmediately: true };
}

try {
  const people = await Promise.all([open('client','coaching-share'), open('coach','coaching-shared-with-me'),
    open('other','coaching-shared-with-me')]);
  try {
    console.log(JSON.stringify(await workflow(...people)));
  } catch (error) {
    for (const person of people) {
      const bodies = [];
      for (const frame of person.page.frames()) {
        if (!frame.url().includes(base)) continue;
        const body = await frame.locator('body').innerText({timeout: 1000}).catch(() => '');
        bodies.push(body.replace(/[A-Z2-9]{4}(?:-[A-Z2-9]{4}){2}/g, '<synthetic code>').slice(0, 1600));
      }
      console.error(JSON.stringify({ observed: person.observed, bodies }));
    }
    throw error;
  }
} finally {
  await browser.close();
}
