import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
const pkgDir = join(here, '..');
const { ORIGIN, playwright, sideways } = require('./browser/today-phone-fixture.cjs');
const actualsModel = require(join(pkgDir, 'routes', 'marketing-actuals-model.js'));
const PAGE = join(pkgDir, 'tools', 'marketing-engine.html');
const CAMP_ID = '11111111-1111-4111-8111-111111111111';

let browser;
before(async () => { browser = await playwright().chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

function createActualsState() {
  const actuals = [];
  let seq = 1;
  const upsert = (item) => {
    const existing = item.referenceId
      ? actuals.find((a) => a.source === item.source && a.reference_id === item.referenceId)
      : null;
    if (existing) {
      Object.assign(existing, { channel: item.channel, amount_cents: item.amountCents, occurred_on: item.occurredOn, note: item.note, evidence: item.evidence });
      return existing;
    }
    const row = {
      actual_id: `aaaaaaaa-aaaa-4aaa-8aaa-${String(seq++).padStart(12, '0')}`,
      campaign_id: CAMP_ID, source: item.source, channel: item.channel,
      amount_cents: item.amountCents, occurred_on: item.occurredOn,
      reference_id: item.referenceId || null, note: item.note || '', evidence: item.evidence || {},
    };
    actuals.unshift(row);
    return row;
  };
  const summary = () => actualsModel.summarizeCampaignActuals(actuals);
  return { actuals, upsert, summary };
}

function routeActualsApi(req, url, store, json) {
  const base = `/api/marketing/campaigns/${CAMP_ID}/actuals`;
  if (url.pathname === base && req.method() === 'GET') {
    return json(200, { campaignId: CAMP_ID, actuals: store.actuals, summary: store.summary() });
  }
  if (url.pathname === base && req.method() === 'POST') {
    const parsed = actualsModel.normalizeActualInput(req.postDataJSON());
    if (!parsed.ok) return json(400, { error: parsed.error, message: parsed.message });
    return json(201, { actual: store.upsert(parsed.value), summary: store.summary() });
  }
  if (url.pathname === `${base}/sync-messaging` && req.method() === 'POST') {
    const computed = actualsModel.computeMessagingUsageActuals({
      emailDeliveryIds: Array.from({ length: 500 }, (_, i) => `e-${i}`),
      smsDeliveryIds: Array.from({ length: 100 }, (_, i) => `s-${i}`),
      occurredOn: '2026-11-28',
      windowKey: '2026-11-28',
    });
    const recordedActuals = computed.value.drafts.map((d) => store.upsert(d));
    return json(200, { synced: recordedActuals.length, recordedActuals, skippedChannels: [], summary: store.summary() });
  }
  if (url.pathname.startsWith(`${base}/by-tag/`) && req.method() === 'DELETE') {
    const txId = decodeURIComponent(url.pathname.slice(`${base}/by-tag/`.length));
    const idx = store.actuals.findIndex((a) => a.source === 'plaid' && a.reference_id === txId);
    if (idx < 0) return json(404, { error: 'tag_not_found' });
    const [removed] = store.actuals.splice(idx, 1);
    return json(200, { untagged: true, transactionId: txId, removedActualId: removed.actual_id, summary: store.summary() });
  }
  return null;
}

async function openActualsHarness(viewport) {
  const phone = viewport.width <= 640;
  const context = await browser.newContext({ viewport, isMobile: phone, hasTouch: phone, deviceScaleFactor: phone ? 2 : 1 });
  const store = createActualsState();
  const errors = [];
  const dialogs = [];
  const campaign = {
    campaign_id: CAMP_ID, name: 'Q4 Actuals Campaign', slug: 'q4-actuals',
    product: 'Open Swarm', motion: 'revenue', status: 'active', stage: 2,
    budget_monthly_usd: 1000, channels: ['email', 'sms', 'linkedin'],
    channel_allocations: { email: 40000, linkedin: 60000 },
    finance_project_id: null, updated_at: '2026-11-28T00:00:00Z',
  };
  await context.route('**/*', (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin !== ORIGIN) return route.abort();
    const json = (status, body) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (url.pathname === '/api/marketing') return route.fulfill({ status: 200, path: PAGE, contentType: 'text/html; charset=utf-8' });
    if (url.pathname === '/cockpit/js/app-workflows.js') return route.fulfill({ status: 200, contentType: 'application/javascript', body: 'export function mountConnectedActions(){return Promise.resolve();}' });
    if (url.pathname === '/cockpit/js/app-handoff.js') return route.fulfill({ status: 200, contentType: 'application/javascript', body: 'export function receiveHandoff(){return Promise.resolve(null);}' });
    if (/\.css$/.test(url.pathname)) return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
    if (/\.m?js$/.test(url.pathname)) return route.fulfill({ status: 200, contentType: 'application/javascript', body: '' });
    if (url.pathname === '/api/marketing/overview') return json(200, { campaigns: [campaign], channels: [], scorecard: [], pendingProposals: [], experiments: [], recentRuns: [] });
    if (url.pathname === '/api/marketing/content') return json(200, { items: [] });
    const handled = routeActualsApi(req, url, store, json);
    if (handled) return handled;
    return json(404, { error: 'not_found' });
  });
  const page = await context.newPage();
  page.on('pageerror', (err) => errors.push(String(err.message)));
  page.on('dialog', (d) => { dialogs.push(d.message()); d.dismiss(); });
  await page.goto(`${ORIGIN}/api/marketing`, { waitUntil: 'load' });
  await page.waitForSelector(`[data-camp="${CAMP_ID}"]`);
  return { context, page, errors, dialogs };
}

async function runActualsJourney(viewport) {
  const { context, page, errors, dialogs } = await openActualsHarness(viewport);
  try {
    await page.click(`[data-camp="${CAMP_ID}"] [data-toggle]`);
    await page.waitForSelector(`[data-actuals-box="${CAMP_ID}"]`);
    const form = page.locator(`[data-actuals-form="${CAMP_ID}"]`);

    await form.locator('[data-act-channel]').selectOption('linkedin');
    await form.locator('[data-act-amount]').fill('45.50');
    await form.locator('[data-act-note]').fill('Sponsored boost #42');
    await form.locator('[data-act-submit]').click();
    await page.waitForFunction((cid) => (document.querySelector(`[data-actuals-total="${cid}"]`)?.textContent || '').includes('$45.50'), CAMP_ID);

    await form.locator('[data-act-source]').selectOption('plaid');
    await form.locator('[data-act-channel]').selectOption('email');
    await form.locator('[data-act-amount]').fill('29.00');
    await form.locator('[data-act-tx]').fill('plaid_tx_777');
    await form.locator('[data-act-note]').fill('Resend monthly invoice');
    await form.locator('[data-act-submit]').click();
    await page.waitForFunction((cid) => (document.querySelector(`[data-actuals-total="${cid}"]`)?.textContent || '').includes('$74.50'), CAMP_ID);

    await page.click(`[data-sync-messaging="${CAMP_ID}"]`);
    await page.waitForFunction((cid) => (document.querySelector(`[data-actuals-total="${cid}"]`)?.textContent || '').includes('$75.79'), CAMP_ID);
    assert.equal(await page.locator(`[data-actuals-table="${CAMP_ID}"] tbody tr`).count(), 4);

    await page.locator(`[data-actual-ref="plaid_tx_777"] [data-remove-actual]`).click();
    await page.waitForFunction((cid) => (document.querySelector(`[data-actuals-total="${cid}"]`)?.textContent || '').includes('$46.79'), CAMP_ID);
    assert.equal(await page.locator('[data-actual-ref="plaid_tx_777"]').count(), 0, 'untagged Plaid transaction row removed');

    const fit = await sideways(page);
    assert.ok(fit.scrollWidth <= fit.clientWidth, `${viewport.width}x${viewport.height}: zero horizontal overflow (${fit.offenders.join(', ')})`);
    if (viewport.width <= 640) {
      const heights = await page.evaluate((cid) => {
        const formEl = document.querySelector(`[data-actuals-form="${cid}"]`);
        const h = (sel) => Math.round(formEl.querySelector(sel).getBoundingClientRect().height);
        return { sourceH: h('[data-act-source]'), amountH: h('[data-act-amount]'), submitH: h('[data-act-submit]') };
      }, CAMP_ID);
      assert.ok(heights.sourceH >= 44 && heights.amountH >= 44 && heights.submitH >= 44, `412x915 controls >= 44px: ${JSON.stringify(heights)}`);
    }
    assert.deepEqual(dialogs, [], 'zero native browser alert/confirm dialogs');
    assert.deepEqual(errors, [], `zero page errors: ${errors.join('; ')}`);
  } finally {
    await context.close();
  }
}

test('1440x900 desktop: manual actual, Plaid tag, messaging usage sync, and Untag removal', async () => {
  await runActualsJourney({ width: 1440, height: 900 });
});

test('412x915 phone: manual actual, Plaid tag, messaging usage sync, and Untag removal with zero overflow', async () => {
  await runActualsJourney({ width: 412, height: 915 });
});
