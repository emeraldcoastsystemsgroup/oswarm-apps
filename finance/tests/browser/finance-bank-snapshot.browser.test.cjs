'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.resolve(__dirname, '../../..');
const PAGE = process.env.FINANCE_BANK_HTML || path.join(ROOT, 'finance/tools/finance.html');
const KERNEL = path.resolve(ROOT, '../oshal-kernel/platform/src');
const { chromium } = require(path.join(ROOT, 'scripts/toolchain/node_modules/playwright'));
const ORIGIN = 'http://bank-snapshot.fixture.test';
const STAMP = '2026-11-10T18:15:00.000Z';
const BRIEF_STAMP = '2026-11-09T17:05:00.000Z';
const SYNC_STAMP = '2026-11-12T19:00:00.000Z';
const REFRESH_STAMP = '2026-11-12T19:05:00.000Z';
const status = () => ({ configured: true, env: 'sandbox', connected: 1, hasData: true,
  items: [{ itemId: 'synthetic-item', institution: 'Example Bank', linkedAt: STAMP }], syncedAt: STAMP });
const summary = () => ({ syncedAt: STAMP, aggregate: { currency: 'USD', sourceEnvironment: 'sandbox',
  netWorth: { assets: null, liabilities: 0, net: null },
  accounts: [{ name: 'Everyday', institution: 'Example Bank', type: 'depository', balance: null },
    { name: 'Zero balance', institution: 'Example Bank', type: 'depository', balance: 0 },
    { name: 'Loan', institution: 'Example Bank', type: 'loan', balance: null }],
  holdings: [], topSpending: [], notes: [] } });

/** Serve real HTML and record every synthetic request. */
async function openFixture(browser, options = {}) {
  const context = await browser.newContext({ viewport: options.viewport || { width: 1280, height: 900 }, locale: 'en-US', timezoneId: 'UTC' });
  const requests = [], errors = [];
  let snapshot = structuredClone(options.summary || summary());
  let brief = options.noBrief ? null : { brief: '## Account observations\nSaved fixture commentary.', briefAt: BRIEF_STAMP };
  await context.route('**/*', async (route) => {
    const req = route.request(), url = new URL(req.url());
    requests.push(`${req.method()} ${url.pathname}${url.search}`);
    if (url.origin !== ORIGIN) return route.abort();
    const json = (body, code = 200) => route.fulfill({ status: code, contentType: 'application/json', body: JSON.stringify(body) });
    if (url.pathname === '/api/finance/') return route.fulfill({ contentType: 'text/html', path: PAGE });
    if (url.pathname === '/api/finance/status') return json({ ...status(), ...options.status });
    if (url.pathname === '/api/finance/summary') return options.failReadAfterSync && requests.includes('POST /api/finance/sync') ? json({ message: 'Snapshot could not be read.' }, 503) : json(snapshot);
    if (url.pathname === '/api/finance/brief') return brief ? json({ ...brief, cached: true }) : json({ error: 'no_saved_brief' }, 404);
    if (url.pathname === '/api/finance/brief/refresh') {
      if (options.failBrief) return json({ message: 'The example analyst did not answer.' }, 502);
      brief = { brief: '## New analysis\nExplicit fixture commentary.', briefAt: REFRESH_STAMP };
      return json({ ...brief, cached: false });
    }
    if (url.pathname === '/api/finance/sync') {
      if (options.failSync) return json({ error: 'fixture_sync_refused', message: 'Example Bank did not answer.' }, 502);
      snapshot.syncedAt = SYNC_STAMP;
      return json({ ok: true });
    }
    if (url.pathname === '/api/finance/payments') return json({ payments: [] });
    if (url.pathname === '/api/finance/link-token') return json({ linkToken: 'synthetic-link-token' });
    if (url.pathname === '/api/finance/exchange') return json({ institution: 'Example Bank' });
    if (url.pathname === '/cockpit/js/app-handoff.js') return route.fulfill({ contentType: 'application/javascript', body: 'export function receiveHandoff(){}' });
    if (url.pathname === '/cockpit/js/app-workflows.js') return route.fulfill({ contentType: 'application/javascript', body: 'export async function mountConnectedActions(){}' });
    if (url.pathname.startsWith('/shared/ui/css/') && fs.existsSync(path.join(KERNEL, url.pathname))) return route.fulfill({ contentType: 'text/css', path: path.join(KERNEL, url.pathname) });
    if (url.pathname.endsWith('.css')) return route.fulfill({ contentType: 'text/css', body: ':root{--bg-primary:#101827;--bg-card:#162238;--bg-tertiary:#22314b;--border-color:#526073;--text-primary:#eef3ff;--text-muted:#bdc9da;--text-secondary:#c7d3e6}' });
    if (url.pathname.endsWith('.js')) return route.fulfill({ contentType: 'application/javascript', body: '' });
    return json({ error: 'unexpected_fixture_request' }, 404);
  });
  await context.addInitScript(({ oauth }) => {
    window.Plaid = { create: (options) => { window.fixtureLinkOptions = options; return { open: () => options.onSuccess('synthetic-public-token') }; } };
    if (oauth) localStorage.setItem('finance.plaidLink', JSON.stringify({ token: 'synthetic-resume-token', at: Date.now() }));
  }, { oauth: options.oauth });
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${ORIGIN}/api/finance/${options.oauth ? '?oauth_state_id=synthetic-resume' : options.banks ? '?view=banks' : ''}`, { waitUntil: 'networkidle' });
  return { page, context, requests, errors };
}

let browser;
test.before(async () => { browser = await chromium.launch({ headless: true }); });
test.after(async () => { await browser?.close(); });

test('saved snapshot has dated source, unknown balances stay unknown and opening only reads', async () => {
  const f = await openFixture(browser);
  try {
    assert.match(await f.page.locator('body').innerText(), /Test bank data/);
    assert.match(await f.page.locator('body').innerText(), /Snapshot saved/);
    assert.equal(await f.page.locator('.stat').filter({ hasText: 'net worth' }).locator('.n').textContent(), 'Unknown');
    assert.equal(await f.page.locator('tr').filter({ hasText: 'Everyday' }).locator('td.num').textContent(), 'Unknown');
    assert.equal(await f.page.locator('tr').filter({ hasText: 'Loan' }).locator('td.num').textContent(), 'Unknown');
    assert.equal(await f.page.locator('tr').filter({ hasText: 'Zero balance' }).locator('td.num').textContent(), '$0');
    assert.match(await f.page.locator('#briefPanel').innerText(), /Saved analysis/);
    assert.match(await f.page.locator('#briefPanel').innerText(), /Nov 9, 2026/);
    assert.deepEqual(f.requests.filter((r) => !r.startsWith('GET ')), []);
    assert.deepEqual(f.errors, []);
    if (process.env.FINANCE_SHOTS) { fs.mkdirSync(process.env.FINANCE_SHOTS, { recursive: true }); await f.page.screenshot({ path: path.join(process.env.FINANCE_SHOTS, 'bank-snapshot-desktop.png'), fullPage: true }); }
  } finally { await f.context.close(); }
});

test('Sync accounts refreshes only the snapshot; analysis requires its own click', async () => {
  const f = await openFixture(browser);
  try {
    const saved = f.page.waitForResponse((r) => /\/brief(?:\/refresh)?$/.test(new URL(r.url()).pathname));
    await f.page.getByRole('button', { name: 'Sync accounts', exact: true }).click();
    await saved;
    assert.equal(f.requests.filter((r) => r === 'POST /api/finance/sync').length, 1);
    assert.equal(f.requests.filter((r) => r === 'POST /api/finance/brief/refresh').length, 0, 'sync must not commission analysis');
    assert.match(await f.page.locator('.snapshot-date').innerText(), /Nov 12, 2026/);
    assert.match(await f.page.locator('#briefPanel').innerText(), /Nov 9, 2026/);
    assert.match(await f.page.locator('#briefPanel').innerText(), /analysis was saved before the account snapshot/);
    await f.page.reload({ waitUntil: 'networkidle' });
    assert.match(await f.page.locator('#briefPanel').innerText(), /Saved fixture commentary\./);
    assert.match(await f.page.locator('#briefPanel').innerText(), /Nov 9, 2026/);
    await f.page.getByRole('button', { name: 'Request analysis', exact: true }).click();
    await f.page.getByText('Explicit fixture commentary.').waitFor();
    assert.equal(f.requests.filter((r) => r === 'POST /api/finance/brief/refresh').length, 1);
    assert.match(await f.page.locator('#briefPanel').innerText(), /Nov 12, 2026.*7:05 PM/);
    assert.equal(await f.page.locator('.analysis-stale').count(), 0);
    await f.page.reload({ waitUntil: 'networkidle' });
    assert.match(await f.page.locator('#briefPanel').innerText(), /Explicit fixture commentary\./);
    assert.match(await f.page.locator('#briefPanel').innerText(), /Nov 12, 2026.*7:05 PM/);
    assert.deepEqual(f.errors, []);
  } finally { await f.context.close(); }
});

test('Sync without prior analysis keeps the truthful no-saved-analysis notice', async () => {
  const f = await openFixture(browser, { noBrief: true });
  try {
    await f.page.getByRole('button', { name: 'Sync accounts', exact: true }).click();
    await f.page.getByText('Account snapshot refreshed. Saved analysis has not been changed.').waitFor();
    assert.match(await f.page.locator('#briefPanel').innerText(), /No saved analysis yet/);
    assert.equal(f.requests.filter((r) => r === 'POST /api/finance/brief/refresh').length, 0);
    assert.deepEqual(f.errors, []);
  } finally { await f.context.close(); }
});

test('a refused sync preserves the saved snapshot and gives an explicit retry', async () => {
  const f = await openFixture(browser, { failSync: true });
  try {
    await f.page.getByRole('button', { name: 'Sync accounts', exact: true }).click();
    await f.page.getByText('Example Bank did not answer.').waitFor();
    assert.equal(await f.page.locator('table.accounts tr').filter({ hasText: 'Everyday' }).isVisible(), true);
    assert.equal(await f.page.getByRole('button', { name: 'Sync accounts', exact: true }).isEnabled(), true);
    assert.equal(f.requests.filter((r) => r === 'POST /api/finance/brief/refresh').length, 0);
  } finally { await f.context.close(); }
});

test('linking a synthetic institution performs its initial sync without commissioning analysis', async () => {
  const f = await openFixture(browser, { banks: true });
  try {
    const saved = f.page.waitForResponse((r) => /\/brief(?:\/refresh)?$/.test(new URL(r.url()).pathname));
    await f.page.getByRole('button', { name: 'Add account', exact: true }).click();
    await saved;
    assert.equal(f.requests.filter((r) => r === 'POST /api/finance/exchange').length, 1);
    assert.equal(f.requests.filter((r) => r === 'POST /api/finance/sync').length, 1);
    assert.equal(f.requests.filter((r) => r === 'POST /api/finance/brief/refresh').length, 0);
    assert.deepEqual(f.errors, []);
  } finally { await f.context.close(); }
});

test('unconfigured linked-bank screen explains unavailable linking without enabling it', async () => {
  const f = await openFixture(browser, { banks: true, status: { configured: false } });
  try {
    assert.equal(await f.page.getByRole('button', { name: 'Add account', exact: true }).isDisabled(), true);
    assert.match(await f.page.locator('body').innerText(), /Bank linking is not set up/);
    assert.deepEqual(f.requests.filter((r) => !r.startsWith('GET ')), []);
  } finally { await f.context.close(); }
});

test('a 412 px bank snapshot has readable controls without document overflow', async () => {
  const f = await openFixture(browser, { viewport: { width: 412, height: 915 } });
  try {
    const targets = f.page.getByRole('button', { name: /^(Sync accounts|Request analysis)$/ });
    assert.equal(await targets.count(), 2);
    for (const box of await targets.evaluateAll((nodes) => nodes.map((n) => ({ width: n.getBoundingClientRect().width, height: n.getBoundingClientRect().height })))) assert.ok(box.width >= 44 && box.height >= 44);
    assert.ok(await f.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    assert.deepEqual(f.errors, []);
    if (process.env.FINANCE_SHOTS) { fs.mkdirSync(process.env.FINANCE_SHOTS, { recursive: true }); await f.page.screenshot({ path: path.join(process.env.FINANCE_SHOTS, 'bank-snapshot-phone.png'), fullPage: true }); }
  } finally { await f.context.close(); }
});

test('malformed saved values stay unknown and account labels are rendered as text', async () => {
  const saved = summary();
  saved.syncedAt = 'not-a-date';
  saved.aggregate.sourceEnvironment = null;
  saved.aggregate.netWorth = {};
  saved.aggregate.accounts = [{ name: '<b>Literal account</b>', institution: '<i>Example</i>', type: 'loan', balance: 'not-a-number' }];
  const f = await openFixture(browser, { summary: saved });
  try {
    assert.match(await f.page.locator('body').innerText(), /Source unknown/);
    assert.match(await f.page.locator('body').innerText(), /Snapshot date unknown/);
    assert.match(await f.page.locator('body').innerText(), /<b>Literal account<\/b>/);
    assert.equal(await f.page.locator('table.accounts b, table.accounts i').count(), 0);
    assert.equal(await f.page.locator('tr').filter({ hasText: 'Literal account' }).locator('td.num').textContent(), 'Unknown');
    assert.doesNotMatch(await f.page.locator('body').innerText(), /NaN|Invalid Date/);
    assert.deepEqual(f.errors, []);
  } finally { await f.context.close(); }
});

test('failed explicit analysis retains its dated saved result and remains retryable', async () => {
  const f = await openFixture(browser, { failBrief: true });
  try {
    await f.page.getByRole('button', { name: 'Request analysis', exact: true }).click();
    await f.page.getByText('The example analyst did not answer.').waitFor();
    assert.match(await f.page.locator('#briefPanel').innerText(), /Saved fixture commentary\./);
    assert.equal(await f.page.getByRole('button', { name: 'Request analysis', exact: true }).isEnabled(), true);
    assert.equal(await f.page.locator('table.accounts tr').filter({ hasText: 'Everyday' }).isVisible(), true);
    assert.equal(f.requests.filter((r) => r === 'POST /api/finance/sync').length, 0);
  } finally { await f.context.close(); }
});

test('OAuth return resumes the real Link flow without a new link-token or automatic analysis', async () => {
  const f = await openFixture(browser, { oauth: true });
  try {
    assert.equal(await f.page.evaluate(() => window.fixtureLinkOptions.token), 'synthetic-resume-token');
    assert.match(await f.page.evaluate(() => window.fixtureLinkOptions.receivedRedirectUri), /oauth_state_id=synthetic-resume/);
    assert.equal(new URL(f.page.url()).search, '');
    assert.equal(f.requests.filter((r) => r === 'POST /api/finance/link-token').length, 0);
    assert.equal(f.requests.filter((r) => r === 'POST /api/finance/exchange').length, 1);
    assert.equal(f.requests.filter((r) => r === 'POST /api/finance/sync').length, 1);
    assert.equal(f.requests.filter((r) => r === 'POST /api/finance/brief/refresh').length, 0);
    assert.deepEqual(f.errors, []);
  } finally { await f.context.close(); }
});

test('a successful link followed by refused sync states both outcomes', async () => {
  const f = await openFixture(browser, { banks: true, failSync: true });
  try {
    await f.page.getByRole('button', { name: 'Add account', exact: true }).click();
    await f.page.getByText('Bank linked. Sync failed: Example Bank did not answer.').waitFor();
    assert.equal(await f.page.locator('table.accounts tr').filter({ hasText: 'Everyday' }).isVisible(), true);
    assert.equal(f.requests.filter((r) => r === 'POST /api/finance/brief/refresh').length, 0);
    assert.deepEqual(f.errors, []);
  } finally { await f.context.close(); }
});

test('a failed read after sync keeps the dated saved account context', async () => {
  const f = await openFixture(browser, { failReadAfterSync: true });
  try {
    await f.page.getByRole('button', { name: 'Sync accounts', exact: true }).click();
    await f.page.getByText('Snapshot could not be read.').waitFor();
    assert.equal(await f.page.locator('table.accounts tr').filter({ hasText: 'Everyday' }).isVisible(), true);
    assert.match(await f.page.locator('.snapshot-date').innerText(), /Nov 10, 2026/);
    assert.equal(await f.page.getByRole('button', { name: 'Sync accounts', exact: true }).isEnabled(), true);
    assert.equal(f.requests.filter((r) => r === 'POST /api/finance/brief/refresh').length, 0);
  } finally { await f.context.close(); }
});
