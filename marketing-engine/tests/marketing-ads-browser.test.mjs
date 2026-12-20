import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
const pkgDir = join(here, '..');
const { ORIGIN, playwright, sideways } = require('./browser/today-phone-fixture.cjs');
const model = require(join(pkgDir, 'routes', 'marketing-ads-model.js'));
const PAGE = join(pkgDir, 'tools', 'marketing-engine.html');

const CAMP_ID = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';

let browser;
before(async () => { browser = await playwright().chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

async function openAdsHarness(viewport) {
  const phone = viewport.width <= 640;
  const context = await browser.newContext({ viewport, isMobile: phone, hasTouch: phone, deviceScaleFactor: phone ? 2 : 1 });
  const spendRows = [];
  const proposals = [];
  const errors = [];
  const dialogs = [];
  let seq = 1;

  await context.route('**/*', (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin !== ORIGIN) return route.abort();
    const json = (status, body) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (url.pathname === '/api/marketing') return route.fulfill({ status: 200, path: PAGE, contentType: 'text/html; charset=utf-8' });
    if (url.pathname.startsWith('/shared/ui/')) return route.fulfill({ status: 200, contentType: url.pathname.endsWith('.css') ? 'text/css' : 'application/javascript', body: '' });
    if (url.pathname === '/cockpit/js/app-workflows.js') return route.fulfill({ status: 200, contentType: 'application/javascript', body: 'export function mountConnectedActions(){return Promise.resolve();}' });
    if (url.pathname === '/cockpit/js/app-handoff.js') return route.fulfill({ status: 200, contentType: 'application/javascript', body: 'export function receiveHandoff(){return Promise.resolve(null);}' });
    if (url.pathname === '/api/marketing/overview') {
      return json(200, {
        campaigns: [{ campaign_id: CAMP_ID, name: 'Q4 Search Launch', product: 'Open Swarm', stage: 'active', status: 'active' }],
        channels: [], content: [], scorecard: [], experiments: [], proposals: [], ledger: [],
      });
    }
    if (url.pathname === '/api/marketing/budget/proposals') return json(200, { proposals: [], approvals: [] });
    if (url.pathname === '/api/marketing/ads/summary') {
      return json(200, { ...model.summarizeAdPlatformSpend(spendRows, proposals), spendRows, proposals });
    }
    if (url.pathname === '/api/marketing/ads/spend' && req.method() === 'POST') {
      const norm = model.normalizeAdSpendInput(req.postDataJSON());
      if (!norm.ok) return json(400, { error: norm.error, message: norm.message });
      const v = norm.value;
      const row = {
        spend_id: `sp-${seq++}`, campaign_id: v.campaignId, platform: v.platform,
        external_campaign_ref: v.externalCampaignRef, spend_date: v.spendDate,
        spend_cents: v.spendCents, impressions: v.impressions, clicks: v.clicks, conversions: v.conversions,
      };
      spendRows.unshift(row);
      return json(201, { ok: true, spend: row, actualReferenceId: v.actualReferenceId });
    }
    if (url.pathname === '/api/marketing/ads/proposals' && req.method() === 'POST') {
      const norm = model.normalizeAdBudgetProposalInput(req.postDataJSON());
      if (!norm.ok) return json(400, { error: norm.error, message: norm.message });
      const v = norm.value;
      const row = {
        proposal_id: `prop-${seq++}`, campaign_id: v.campaignId, platform: v.platform,
        external_campaign_ref: v.externalCampaignRef, cycle_month: v.cycleMonth,
        current_daily_cents: v.currentDailyCents, proposed_daily_cents: v.proposedDailyCents,
        rationale: v.rationale, status: 'proposed', proposed_by: v.proposedBy,
        apply_receipt: null,
      };
      proposals.unshift(row);
      return json(201, { ok: true, proposal: row });
    }
    const decMatch = url.pathname.match(/^\/api\/marketing\/ads\/proposals\/([^/]+)\/decide$/);
    if (decMatch && req.method() === 'POST') {
      const b = req.postDataJSON();
      const row = proposals.find((p) => p.proposal_id === decMatch[1]);
      if (!row) return json(404, { error: 'proposal_not_found' });
      if (b.decision === 'approve' && b.confirm !== true) return json(428, { error: 'confirmation_required' });
      row.status = b.decision === 'approve' ? 'approved' : 'rejected';
      return json(200, { ok: true, proposal: row });
    }
    const appMatch = url.pathname.match(/^\/api\/marketing\/ads\/proposals\/([^/]+)\/apply$/);
    if (appMatch && req.method() === 'POST') {
      const b = req.postDataJSON();
      const row = proposals.find((p) => p.proposal_id === appMatch[1]);
      if (!row) return json(404, { error: 'proposal_not_found' });
      const gate = model.evaluateAdBudgetApplyGate(row, b.confirm === true);
      if (!gate.ok) return json(gate.status, { error: gate.error, message: gate.message });
      const receipt = model.buildAdWriteIntentReceipt(row);
      row.status = 'applied';
      row.apply_receipt = receipt;
      return json(200, { ok: true, proposal: row, writeIntent: receipt });
    }
    return json(200, { items: [], contacts: [], lists: [], suppressions: [], templates: [], forms: [], broadcasts: [], sequences: [] });
  });

  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  page.on('dialog', (d) => { dialogs.push(d.message()); d.dismiss(); });
  await page.goto(`${ORIGIN}/api/marketing`, { waitUntil: 'load' });
  await page.waitForSelector('#tab-approvals');
  return { context, page, errors, dialogs };
}

test('1440x900 desktop Approvals: record ad spend, propose change (Apply locked), approve & apply write intent', async () => {
  const { context, page, errors, dialogs } = await openAdsHarness({ width: 1440, height: 900 });
  try {
    await page.click('#tab-approvals');
    await page.waitForSelector('#pane-approvals.on #adsOpsCard');

    // 1. Record daily Google Ads spend ($45.00, 30 clicks, 3 conversions -> CPC $1.50, CPA $15.00)
    await page.fill('#adsSpendRef', 'gads-search-01');
    await page.fill('#adsSpendUsd', '45.00');
    await page.fill('#adsSpendClicks', '30');
    await page.fill('#adsSpendConv', '3');
    await page.click('#adsSpendBtn');
    await page.waitForFunction(() => /\$45\.00 spend/.test(document.getElementById('adsSummaryBadge')?.textContent || ''), null, { timeout: 5000 });
    const gadsBadge = await page.textContent('[data-ads-platform="google_ads"]');
    assert.match(gadsBadge, /\$45\.00 · CPC \$1\.50 · CPA \$15\.00/);

    // 2. Propose budget change -> appears proposed with Apply locked until approved
    await page.fill('#adsPropRef', 'gads-search-01');
    await page.fill('#adsPropCycle', '2026-12');
    await page.fill('#adsPropCurrUsd', '50.00');
    await page.fill('#adsPropNextUsd', '75.00');
    await page.fill('#adsPropRationale', 'Strong search CPA under target');
    await page.click('#adsPropBtn');
    await page.waitForSelector('[data-ads-locked]');
    assert.equal(await page.isDisabled('[data-ads-locked]'), true, 'Apply must be disabled before approval');

    // 3. Approve through in-page confirm dialog -> Apply button unlocks
    await page.click('[data-ads-approve]');
    await page.waitForSelector('#cfScrim.show #cfGo');
    await page.click('#cfGo');
    await page.waitForSelector('[data-ads-apply]');

    // 4. Apply approved change through in-page confirm dialog -> deterministic write intent recorded
    await page.click('[data-ads-apply]');
    await page.waitForSelector('#cfScrim.show #cfGo');
    await page.click('#cfGo');
    await page.waitForFunction(() => /Write intent recorded · hash [0-9a-f]{16}/.test(document.getElementById('adsProposalsList')?.textContent || ''), null, { timeout: 5000 });
    assert.match(await page.textContent('#adsSummaryBadge'), /1 applied cycle/);

    const fit = await sideways(page.mainFrame());
    assert.ok(fit.scrollWidth <= fit.clientWidth, `desktop overflow (${fit.scrollWidth} > ${fit.clientWidth})`);
    assert.deepEqual(dialogs, []);
    assert.deepEqual(errors, [], `unexpected desktop errors: ${errors.join('; ')}`);
  } finally {
    await context.close();
  }
});

test('412x915 phone Approvals: Paid Ads card buttons >= 44px with zero horizontal overflow', async () => {
  const { context, page, errors, dialogs } = await openAdsHarness({ width: 412, height: 915 });
  try {
    await page.click('#tab-approvals');
    await page.waitForSelector('#pane-approvals.on #adsOpsCard');

    const spendBox = await page.locator('#adsSpendBtn').boundingBox();
    const propBox = await page.locator('#adsPropBtn').boundingBox();
    assert.ok(spendBox && spendBox.height >= 44, `phone #adsSpendBtn height >= 44px (got ${spendBox?.height})`);
    assert.ok(propBox && propBox.height >= 44, `phone #adsPropBtn height >= 44px (got ${propBox?.height})`);

    await page.fill('#adsSpendRef', 'meta-feed-01');
    await page.selectOption('#adsSpendPlatform', 'meta_ads');
    await page.fill('#adsSpendUsd', '25.00');
    await page.click('#adsSpendBtn');
    await page.waitForFunction(() => /\$25\.00 spend/.test(document.getElementById('adsSummaryBadge')?.textContent || ''), null, { timeout: 5000 });

    const fit = await sideways(page.mainFrame());
    assert.ok(fit.scrollWidth <= fit.clientWidth, `phone overflow (${fit.scrollWidth} > ${fit.clientWidth})`);
    assert.deepEqual(dialogs, []);
    assert.deepEqual(errors, [], `unexpected phone errors: ${errors.join('; ')}`);
  } finally {
    await context.close();
  }
});
