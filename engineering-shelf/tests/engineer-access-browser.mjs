import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {lstat, readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';

const [journal, dependencies] = process.argv.slice(2);
assert.equal((await lstat(journal)).mode & 0o077, 0);
const {origin, administrator} = JSON.parse(await readFile(journal, 'utf8'));
assert.equal(typeof administrator, 'string');
assert.ok(administrator.length >= 32);
assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
assert.ok(!['38748', '38758', '38788', '38789', '38791', '38798', '47831'].includes(new URL(origin).port));
const {chromium} = createRequire(dependencies)('playwright');
const phone = {width: 390, height: 844};
const desktop = {width: 1440, height: 1000};
const members = {
  'design-studio': {path: '/projects', heading: 'Products'},
  'cad-studio': {path: '/models', heading: 'CAD Studio'},
  'circuit-lab': {path: '/designs', heading: 'Circuit Lab'},
  embodied: {path: '/physics/status', heading: 'Embodied Swarm'},
  'scan-to-print': {path: '/printers', heading: 'Scan to Print'},
};
const template = 'engineering-shelf';
const people = [];
let browser;
let phase = 'sign-in';

async function session(token, viewport) {
  const context = await browser.newContext({viewport});
  context.setDefaultTimeout(15000);
  await context.route(/^https?:/, route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  const reply = await context.request.post(origin + '/sessions', {data: {token}, maxRedirects: 0});
  assert.equal(reply.status(), 201);
  const page = await context.newPage();
  assert.equal((await page.goto(origin + '/api/authorization/me')).status(), 200);
  return page;
}

async function verifyMembers(page, token, expected) {
  const result = {};
  for (const [app, {path}] of Object.entries(members)) {
    const response = await page.request.get(origin + '/api/' + app + path, {
      maxRedirects: 0, headers: {Authorization: `Bearer ${token}`},
    });
    result[app] = response.status();
    assert.equal(response.status(), expected, app);
  }
  return result;
}

function accessUrl(engineer) {
  return origin + '/access?user=' + encodeURIComponent(engineer.principal) + '&app=' + template;
}

async function assignRole(page, engineer) {
  assert.equal((await page.goto(accessUrl(engineer))).status(), 200);
  await page.getByRole('heading', {name: 'Application access', exact: true}).waitFor();
  await page.waitForFunction(id => document.querySelector('#application-access-user')?.value === id, engineer.principal);
  await page.getByRole('button', {name: 'Add access', exact: true}).click();
  await page.locator('#application-access-app').selectOption(template);
  assert.equal(await page.locator('#application-access-mode').inputValue(), 'composite');
  assert.equal(await page.locator('#application-access-role').inputValue(), 'engineer');
  const preview = page.locator('#application-access-members tbody');
  await preview.locator('td[data-app="engineering-shelf"]').waitFor();
  const apps = (await preview.locator('td[data-app]').evaluateAll(cells => cells.map(cell => cell.dataset.app))).sort();
  assert.deepEqual(apps, [...Object.keys(members), template].sort());
  const submit = page.waitForResponse(reply => new URL(reply.url()).pathname === '/api/authorization/composites/apply');
  const [response] = await Promise.all([submit, page.getByRole('button', {name: 'Assign role', exact: true}).click()]);
  assert.equal(response.status(), 200);
  const applied = response.request().postDataJSON();
  assert.equal(applied.target, engineer.principal);
  assert.deepEqual(applied.selection, {kind: 'composite', app: template, template: 'engineer', optional_apps: []});
  await page.getByText('Application access saved.', {exact: true}).waitFor();
  return apps;
}

async function openMembers(page) {
  const opened = [];
  for (const [app, {heading}] of Object.entries(members)) {
    const path = `/api/${app}/app`;
    const ready = page.waitForResponse(response => new URL(response.url()).pathname === path);
    const [frameResponse, shell] = await Promise.all([ready, page.goto(`${origin}/cockpit/?app=${app}`)]);
    assert.equal(shell.status(), 200);
    assert.equal(frameResponse.status(), 200);
    const frame = page.frameLocator(`iframe[src^="${path}"]`);
    const title = frame.locator('h1').filter({hasText: new RegExp(`^${heading}$`)});
    await title.waitFor({state: 'attached'});
    opened.push(app);
  }
  return opened;
}

async function removeRole(page, engineer) {
  assert.equal((await page.goto(accessUrl(engineer))).status(), 200);
  await page.waitForFunction(id => document.querySelector('#application-access-user')?.value === id, engineer.principal);
  const row = page.locator('#application-access-assignments tr[data-assignment]').filter({hasText: 'engineer'});
  await row.waitFor();
  assert.equal(await page.locator('#application-access-assignments tr[data-assignment]').count(), 1);
  await row.locator('summary').click();
  await row.getByRole('menuitem', {name: 'Remove', exact: true}).click();
  const question = page.locator('#application-access-confirm');
  await question.getByRole('button', {name: 'Keep access'}).click();
  await row.getByRole('cell', {name: 'active', exact: true}).waitFor();
  await row.locator('summary').click();
  await row.getByRole('menuitem', {name: 'Remove', exact: true}).click();
  await question.getByRole('button', {name: 'Remove access'}).click();
  await page.getByText('Access removed.', {exact: true}).waitFor();
  await row.getByRole('cell', {name: 'revoked', exact: true}).waitFor();
  assert.equal(await row.locator('summary').count(), 0);
}


async function request(path, token, {method = 'GET', body, confirmation} = {}) {
  const headers = {Accept: 'application/json'};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (confirmation) headers['X-Oshal-Confirm'] = confirmation;
  return fetch(origin + path, {method, headers, body: JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(20000)});
}

async function requireFixture() {
  const ready = await request('/readyz');
  assert.equal(ready.status, 200);
  assert.equal((await ready.json()).schedulerEnabled, false);
  const catalog = await request('/api/test-lab/catalog', administrator);
  assert.equal(catalog.status, 200);
  const packages = (await catalog.json()).applications;
  const names = new Set(packages.filter(row => row.state === 'active' && !row.catalogError).map(row => row.name));
  const expected = new Set([template, ...Object.keys(members)]);
  assert.ok([...expected].every(app => names.has(app)));
}

async function enroll() {
  const subject = 'qa-engineering-shelf-' + randomUUID();
  const invited = await request('/people/invitations', administrator, {method: 'POST',
    body: {invitee: subject, tier: 'viewer', lifetime_ms: 600000}});
  assert.ok(invited.ok);
  const {token} = await invited.json();
  const accepted = await request('/people/invitations/' + encodeURIComponent(token) + '/accept', '', {
    method: 'POST', body: {subject},
  });
  assert.ok(accepted.ok);
  const person = await accepted.json();
  assert.match(person.principal, /^[a-f0-9-]{36}$/);
  people.push(person);
  return person;
}

async function retire() {
  const refusals = [];
  const errors = [];
  for (const person of people) {
    try {
      const prepared = await request('/confirmations', administrator, {method: 'POST', body: {}});
      assert.ok(prepared.ok);
      const {confirmation} = await prepared.json();
      const removal = await request('/people/' + person.principal, administrator, {method: 'DELETE', confirmation});
      assert.equal(removal.status, 200);
      assert.equal((await removal.json()).status, 'erased');
      const refused = await request('/api/authorization/me', person.token);
      assert.equal(refused.status, 401);
      refusals.push(refused.status);
    } catch (error) {
      errors.push(error.name);
    }
  }
  assert.deepEqual(errors, [], 'Disposable Engineering Shelf fixture cleanup');
  return refusals;
}

async function check(engineer, unrelated) {
  const operatorPhone = await session(administrator, phone);
  const operatorDesktop = await session(administrator, desktop);
  const member = await session(engineer.token, phone);
  const outsider = await session(unrelated.token, phone);
  const before = await verifyMembers(member, engineer.token, 403);
  phase = 'Access assign at 390px';
  const preview = await assignRole(operatorPhone, engineer);
  const after = await verifyMembers(member, engineer.token, 200);
  const separate = await verifyMembers(outsider, unrelated.token, 403);
  phase = 'Cockpit member surfaces';
  const opened = await openMembers(member);
  const catalog = await request('/api/authorization/composites', engineer.token);
  assert.equal(catalog.status, 200);
  const personal = await catalog.json();
  assert.equal(personal.administrator, false);
  phase = 'Access remove at 1440px';
  await removeRole(operatorDesktop, engineer);
  const removed = await verifyMembers(member, engineer.token, 403);
  return {before, preview, after, separate, opened, removed, workspaceAdministrator: false, phone, desktop};
}

let result;
let retiredCredentials;
try {
  await requireFixture();
  const engineer = await enroll();
  const unrelated = await enroll();
  const executablePath = process.env.OSHAL_CHROMIUM_EXECUTABLE;
  browser = await chromium.launch({executablePath});
  result = await check(engineer, unrelated);
} catch (error) {
  console.error('Engineering Shelf browser phase:', phase);
  throw error;
} finally {
  try {
    await browser?.close();
  } finally {
    retiredCredentials = await retire();
  }
}
assert.deepEqual(retiredCredentials, [401, 401]);
console.log(JSON.stringify({browser: result, retiredCredentials}));
