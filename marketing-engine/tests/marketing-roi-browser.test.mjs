import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
const pkgDir = join(here, '..');
const { ORIGIN, playwright, sideways } = require('./browser/today-phone-fixture.cjs');
const roiModel = require(join(pkgDir, 'routes', 'marketing-roi-model.js'));
const PAGE = join(pkgDir, 'tools', 'marketing-engine.html');

let browser;
before(async () => { browser = await playwright().chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

function createRoiDataset() {
  return {
    campaigns: [
      { campaign_id: 'c1', slug: 'launch-q4', name: 'Launch Q4', status: 'active' },
      { campaign_id: 'c2', slug: 'nurture-drip', name: 'Nurture Drip', status: 'active' },
    ],
    events: [
      { campaign_slug: 'launch-q4', medium: 'social', source: 'linkedin', event: 'visits', value: 120, ts: '2026-11-10T10:00:00Z' },
      { campaign_slug: 'nurture-drip', medium: 'email', source: 'newsletter', event: 'visits', value: 40, ts: '2026-11-15T10:00:00Z' },
    ],
    actuals: [
      { campaign_id: 'c1', channel: 'social', amount_cents: 5000, occurred_on: '2026-11-10' },
      { campaign_id: 'c2', channel: 'email', amount_cents: 2000, occurred_on: '2026-11-15' },
    ],
    conversions: [
      { contact_id: 'u1', campaign_slug: 'launch-q4', medium: 'social', kind: 'signup', amount_cents: 0, occurred_at: '2026-11-10T11:00:00Z' },
      { contact_id: 'u1', campaign_slug: 'nurture-drip', medium: 'email', kind: 'purchase', amount_cents: 21000, occurred_at: '2026-11-16T11:00:00Z' },
    ],
    deliveries: [
      { campaign_id: 'c2', campaign_slug: 'nurture-drip', status: 'sent', clicked_at: '2026-11-15T12:00:00Z', created_at: '2026-11-15T10:00:00Z' },
    ],
  };
}

async function openRoiHarness(viewport) {
  const phone = viewport.width <= 640;
  const context = await browser.newContext({ viewport, isMobile: phone, hasTouch: phone, deviceScaleFactor: phone ? 2 : 1 });
  const dataset = createRoiDataset();
  const errors = [];
  const dialogs = [];
  await context.route('**/*', (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin !== ORIGIN) return route.abort();
    const json = (status, body) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (url.pathname === '/api/marketing') return route.fulfill({ status: 200, path: PAGE, contentType: 'text/html; charset=utf-8' });
    if (url.pathname.startsWith('/shared/ui/')) return route.fulfill({ status: 200, contentType: url.pathname.endsWith('.css') ? 'text/css' : 'application/javascript', body: '' });
    if (url.pathname === '/cockpit/js/app-workflows.js') return route.fulfill({ status: 200, contentType: 'application/javascript', body: 'export function mountConnectedActions(){return Promise.resolve();}' });
    if (url.pathname === '/cockpit/js/app-handoff.js') return route.fulfill({ status: 200, contentType: 'application/javascript', body: 'export function receiveHandoff(){return Promise.resolve(null);}' });
    if (url.pathname === '/api/marketing/overview') return json(200, { campaigns: dataset.campaigns, channels: [], content: [], scorecard: [], experiments: [], proposals: [], ledger: [] });
    if (url.pathname === '/api/marketing/scorecard') return json(200, { rows: [], weekStart: '2026-11-09' });
    if (url.pathname === '/api/marketing/attribution/funnel') return json(200, { opensNote: 'Opens are omitted as unreliable', totals: {}, campaigns: [] });
    if (url.pathname === '/api/marketing/attribution/roi' || url.pathname === '/api/marketing/attribution/roi.csv') {
      const from = roiModel.parseDateBoundary(url.searchParams.get('from'), false);
      const to = roiModel.parseDateBoundary(url.searchParams.get('to'), true);
      const report = roiModel.buildChannelRoiBreakdown({ ...dataset, fromIso: from.iso, toIso: to.iso, fromMs: from.ms, toMs: to.ms });
      if (url.pathname.endsWith('.csv')) {
        return route.fulfill({ status: 200, contentType: 'text/csv; charset=utf-8', body: roiModel.renderAttributionRoiCsv(report) });
      }
      return json(200, report);
    }
    return json(200, {});
  });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  page.on('dialog', (d) => { dialogs.push(d.message()); d.dismiss(); });
  await page.goto(`${ORIGIN}/api/marketing`, { waitUntil: 'load' });
  await page.waitForSelector('#tab-scorecard');
  return { context, page, errors, dialogs };
}

test('1440x900 desktop Scorecard: Channel ROI & multi-touch breakdown renders, filters by date window, and exports CSV', async () => {
  const { context, page, errors, dialogs } = await openRoiHarness({ width: 1440, height: 900 });
  try {
    await page.click('#tab-scorecard');
    await page.waitForSelector('#pane-scorecard.on #roiChannelTable tbody tr');
    assert.equal(await page.textContent('#roiSpendBadge'), 'Spend: $70.00');
    assert.equal(await page.textContent('#roiRevBadge'), 'Revenue: $210.00');
    assert.equal(await page.textContent('#roiRoasBadge'), 'ROAS: 3.00x');
    assert.equal(await page.textContent('#roiCacBadge'), 'CAC: $35.00');
    const campText = await page.textContent('#roiCampaignTable');
    assert.match(campText, /Launch Q4/);
    assert.match(campText, /Nurture Drip/);

    await page.fill('#roiFrom', '2026-11-14');
    await page.fill('#roiTo', '2026-11-20');
    await page.click('#roiApplyBtn');
    await page.waitForFunction(() => document.getElementById('roiSpendBadge')?.textContent === 'Spend: $20.00');
    assert.equal(await page.textContent('#roiRoasBadge'), 'ROAS: 10.50x');
    const href = await page.getAttribute('#roiDownloadCsv', 'href');
    assert.match(href, /\/api\/marketing\/attribution\/roi\.csv\?from=2026-11-14&to=2026-11-20/);

    await page.click('#roiCopyCsvBtn');
    await page.waitForSelector('#roiCsvWrap:not([hidden])');
    const csv = await page.inputValue('#roiCsvPreview');
    assert.match(csv, /^scope,key,label,status,/);
    assert.match(csv, /campaign,nurture-drip,Nurture Drip,ok,/);
    const fit = await sideways(page.mainFrame());
    assert.ok(fit.scrollWidth <= fit.clientWidth, `desktop overflow (${fit.scrollWidth} > ${fit.clientWidth})`);
    assert.deepEqual(dialogs, [], 'zero native browser dialogs');
    assert.deepEqual(errors, [], `unexpected desktop errors: ${errors.join('; ')}`);
  } finally {
    await context.close();
  }
});

test('412x915 phone Scorecard: Channel ROI card & CSV preview fit with zero horizontal overflow', async () => {
  const { context, page, errors, dialogs } = await openRoiHarness({ width: 412, height: 915 });
  try {
    await page.click('#tab-scorecard');
    await page.waitForSelector('#pane-scorecard.on #roiChannelTable tbody tr');
    await page.click('#roiCopyCsvBtn');
    await page.waitForSelector('#roiCsvWrap:not([hidden])');
    assert.equal(await page.textContent('#roiRoasBadge'), 'ROAS: 3.00x');
    const fit = await sideways(page.mainFrame());
    assert.ok(fit.scrollWidth <= fit.clientWidth, `phone overflow (${fit.scrollWidth} > ${fit.clientWidth})`);
    assert.deepEqual(dialogs, [], 'zero native browser dialogs');
    assert.deepEqual(errors, [], `unexpected phone errors: ${errors.join('; ')}`);
  } finally {
    await context.close();
  }
});
