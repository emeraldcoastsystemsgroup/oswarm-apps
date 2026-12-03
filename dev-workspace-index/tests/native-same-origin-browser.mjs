/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Verify the actual signed-in workspace switch, cited lookup and closure.
 */
import assert from 'node:assert/strict';
import { lstat, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const [journal, toolchain] = process.argv.slice(2);
const stat = await lstat(journal);
assert.ok(stat.isFile() && (stat.mode & 0o077) === 0);
const { origin, token, ordinary, doc } = JSON.parse(await readFile(journal, 'utf8'));
assert.match(origin, /^https?:\/\/127\.0\.0\.1:\d+$/);
assert.ok(!['38788', '38798'].includes(new URL(origin).port));
const { chromium } = createRequire(toolchain)('playwright');
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome-stable' });
const base = '/api/dev-workspace-index';
const action = 'developer-workspace.dev-mode';

async function contextFor(user) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 },
    ignoreHTTPSErrors: origin.startsWith('https:') });
  context.setDefaultTimeout(8500);
  const login = await context.request.post(origin + '/sessions', { data: { token: user }, maxRedirects: 0 });
  assert.equal(login.status(), 201);
  return context;
}

async function responseFor(page, route, method, click) {
  const [response] = await Promise.all([
    page.waitForResponse(r => new URL(r.url()).pathname === base + route && r.request().method() === method),
    click(),
  ]);
  return { response, body: await response.json() };
}

async function status(page, click) {
  const { response, body } = await responseFor(page, '/dev-mode', click.method, click.perform);
  assert.equal(response.status(), 200, JSON.stringify(body));
  const headers = await response.request().allHeaders();
  const request = response.request().postDataJSON();
  assert.equal(headers.origin, origin);
  assert.equal(request.action, action);
  if (origin.startsWith('https:')) assert.equal(headers['sec-fetch-site'], 'same-origin');
  return { enabled: body.devMode.enabled, site: headers['sec-fetch-site'] || null };
}

async function query(page, input, code) {
  const { response, body } = await responseFor(page, '/query', 'GET', () => input.press('Enter'));
  assert.equal(response.status(), code, JSON.stringify(body));
  return body;
}

async function refusals(context, page) {
  const proof = { 'Content-Type': 'application/json', Origin: origin, Authorization: `Bearer ${token}` };
  const path = origin + base + '/dev-mode';
  const missing = await page.evaluate(async url => {
    const response = await fetch(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
    });
    return { status: response.status, body: await response.json() };
  }, path);
  assert.equal(missing.status, 403, JSON.stringify(missing.body));
  assert.equal(missing.body.error, 'same_origin_action_required');
  const foreign = await context.request.post(path, {
    headers: { ...proof, Origin: 'https://different.example.invalid' }, data: { action },
  });
  const foreignBody = await foreign.json();
  assert.equal(foreign.status(), 403, JSON.stringify(foreignBody));
  assert.equal(foreignBody.error, 'same_origin_action_required');
  if (origin.startsWith('https:')) {
    const withoutMetadata = await context.request.post(path, { headers: proof, data: { action } });
    const metadataBody = await withoutMetadata.json();
    assert.equal(withoutMetadata.status(), 403, JSON.stringify(metadataBody));
    assert.equal(metadataBody.error, 'same_origin_action_required');
  }
  const other = await contextFor(ordinary);
  try {
    const otherPage = await other.newPage();
    await otherPage.goto(origin + base + '/app', { waitUntil: 'domcontentloaded' });
    const toggle = otherPage.getByRole('button', { name: 'Turn dev mode on', exact: true });
    const { response, body } = await responseFor(otherPage, '/dev-mode', 'POST', () => toggle.click());
    assert.equal(response.status(), 403, JSON.stringify(body));
    assert.equal(body.reason, 'super_admin_required');
  } finally {
    await other.close();
  }
}

async function run() {
  const context = await contextFor(token);
  try {
    const page = await context.newPage();
    const home = await page.goto(origin + base + '/app', { waitUntil: 'domcontentloaded' });
    assert.equal(home.status(), 200);
    await page.getByRole('heading', { name: 'Developer Workspace Index' }).waitFor();
    const state = page.locator('#state');
    await state.getByText(/Dev mode is off. Turn it on to search/).waitFor();
    const input = page.getByRole('textbox', { name: 'Query' });
    await input.fill('copper cardinal');
    assert.equal((await query(page, input, 403)).reason, 'dev_mode_off');
    await refusals(context, page);

    const enable = page.getByRole('button', { name: 'Turn dev mode on', exact: true });
    const on = await status(page, { method: 'POST', perform: () => enable.click() });
    assert.ok(on.enabled);
    await state.getByText(/Dev mode is on until/).waitFor();
    const found = await query(page, input, 200);
    const match = found.results.find(row => row.doc_id === doc.doc_id);
    assert.equal(match?.path, doc.path);
    assert.ok(match.excerpt.includes('A copper cardinal marks the dry-run review.'));
    const answer = page.locator('#out');
    await answer.getByText(doc.doc_id, { exact: false }).waitFor();

    const disable = page.getByRole('button', { name: 'Turn dev mode off', exact: true });
    const off = await status(page, { method: 'DELETE', perform: () => disable.click() });
    assert.equal(off.enabled, false);
    await state.getByText(/Dev mode is off. Turn it on to search/).waitFor();
    assert.equal((await query(page, input, 403)).reason, 'dev_mode_off');
    return { protocol: new URL(origin).protocol, enabled: on.enabled, citation: { id: match.doc_id, path: match.path },
      disabled: !off.enabled, ordinaryDeveloperRefused: true, foreignOriginRefused: true, evidence: on.site };
  } finally {
    await context.close();
  }
}

try {
  console.log(JSON.stringify(await run()));
} finally {
  await browser.close();
}
