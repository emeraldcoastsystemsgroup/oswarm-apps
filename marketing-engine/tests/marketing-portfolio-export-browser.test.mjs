import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
const pkgDir = join(here, '..');
const { ORIGIN, playwright, sideways } = require('./browser/today-phone-fixture.cjs');
const model = require(join(pkgDir, 'routes', 'marketing-portfolio-export-model.js'));
const PAGE = join(pkgDir, 'tools', 'marketing-engine.html');

let browser;
before(async () => { browser = await playwright().chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

function createDataset() {
  return {
    campaigns: [
      {
        campaign_id: 'c1', slug: 'launch-q4', name: '=CMD|calc Launch Q4', product: 'Open Swarm Pro',
        motion: 'revenue', status: 'active', stage: 2, budget_monthly_usd: '400.00', channels: ['linkedin', 'email'],
        updated_at: '2026-12-18T10:00:00Z',
      },
      {
        campaign_id: 'c2', slug: 'community-guide', name: 'Community Guide', product: 'Open Swarm Core',
        motion: 'adoption', status: 'draft', stage: 0, budget_monthly_usd: '50.00', channels: ['mastodon'],
        updated_at: '2026-12-17T10:00:00Z',
      },
    ],
    channels: [
      { channel: 'linkedin', enabled: true, standing_authorization: false, daily_cap: 3 },
      { channel: 'email', enabled: true, standing_authorization: false, daily_cap: 0 },
      { channel: 'mastodon', enabled: false, standing_authorization: false, daily_cap: 0 },
      { channel: 'bluesky', enabled: false, standing_authorization: false, daily_cap: 0 },
    ],
    content: [
      { campaign_id: 'c1', status: 'draft' },
      { campaign_id: 'c1', status: 'published' },
    ],
    proposals: [{ campaign_id: 'c1', status: 'proposed' }],
  };
}

async function openHarness(viewport) {
  const phone = viewport.width <= 640;
  const context = await browser.newContext({ viewport, isMobile: phone, hasTouch: phone, deviceScaleFactor: phone ? 2 : 1 });
  const dataset = createDataset();
  const errors = [];
  const dialogs = [];
  await context.route('**/*', (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin !== ORIGIN) return route.abort();
    const json = (status, body, headers = {}) => route.fulfill({ status, contentType: 'application/json', headers, body: JSON.stringify(body) });
    if (url.pathname === '/api/marketing') return route.fulfill({ status: 200, path: PAGE, contentType: 'text/html; charset=utf-8' });
    if (url.pathname.startsWith('/shared/ui/')) return route.fulfill({ status: 200, contentType: url.pathname.endsWith('.css') ? 'text/css' : 'application/javascript', body: '' });
    if (url.pathname === '/cockpit/js/app-workflows.js') return route.fulfill({ status: 200, contentType: 'application/javascript', body: 'export function mountConnectedActions(){return Promise.resolve();}' });
    if (url.pathname === '/cockpit/js/app-handoff.js') return route.fulfill({ status: 200, contentType: 'application/javascript', body: 'export function receiveHandoff(){return Promise.resolve(null);}' });
    if (url.pathname === '/api/marketing/overview') return json(200, { campaigns: dataset.campaigns, channels: dataset.channels, scorecard: [], pendingProposals: [], experiments: [], recentRuns: [] });
    if (url.pathname === '/api/marketing/scorecard') return json(200, { rows: [], weekStart: '2026-12-14' });
    if (url.pathname === '/api/marketing/attribution/funnel') return json(200, { opensNote: 'Opens omitted', totals: {}, campaigns: [] });
    if (url.pathname === '/api/marketing/attribution/roi') return json(200, { totals: {}, channels: [], campaigns: [] });
    if (url.pathname.startsWith('/api/marketing/campaigns/portfolio-summary') || url.pathname.startsWith('/api/marketing/campaigns/export.')) {
      const parsed = model.parsePortfolioFilters(Object.fromEntries(url.searchParams.entries()));
      if (!parsed.ok) return json(400, { error: parsed.error });
      const summary = model.buildCampaignPortfolioSummary({ ...dataset, filters: parsed.filters });
      const sec = { 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' };
      if (url.pathname.endsWith('.csv')) {
        const body = model.renderPortfolioCsv(summary);
        return route.fulfill({
          status: 200,
          contentType: 'text/csv; charset=utf-8',
          headers: { ...sec, 'content-disposition': 'attachment; filename="marketing-campaigns.csv"', 'content-length': String(Buffer.byteLength(body)) },
          body: req.method() === 'HEAD' ? '' : body,
        });
      }
      if (url.pathname.endsWith('.json')) {
        const body = JSON.stringify(model.buildPortfolioExportSnapshot(summary));
        return route.fulfill({
          status: 200,
          contentType: 'application/json; charset=utf-8',
          headers: { ...sec, 'content-disposition': 'attachment; filename="marketing-campaigns.json"', 'content-length': String(Buffer.byteLength(body)) },
          body: req.method() === 'HEAD' ? '' : body,
        });
      }
      return json(200, { generatedAt: '2026-12-19T12:00:00Z', ...summary }, sec);
    }
    return json(200, {});
  });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => { dialogs.push(d.message()); d.dismiss(); });
  return { context, page, errors, dialogs };
}

for (const [label, viewport, mobile] of [['desktop 1440x900', { width: 1440, height: 900 }, false], ['phone 412x915', { width: 412, height: 915 }, true]]) {
  test(`${label}: Campaign Portfolio Summary & Export card filters, exports CSV/JSON, and keeps >= 44px phone taps`, { timeout: 90000 }, async () => {
    const { context, page, errors, dialogs } = await openHarness(viewport);
    try {
      await page.goto(`${ORIGIN}/api/marketing`, { waitUntil: 'load' });
      await page.waitForSelector('#tab-scorecard');
      await page.click('#tab-scorecard');
      await page.waitForSelector('#pane-scorecard.on #pfCampaignTable tbody tr', { timeout: 10000 });
      assert.equal(await page.locator('#pfCampaignTable tbody tr').count(), 2);
      assert.match(await page.locator('#pfBudgetBadge').textContent(), /\$450\.00/);
      assert.match(await page.locator('#pfArmedBadge').textContent(), /Armed channels: 1/);

      await page.selectOption('#pfStatus', 'active');
      await page.waitForFunction(() => document.querySelectorAll('#pfCampaignTable tbody tr').length === 1, undefined, { timeout: 10000 });
      const csvHref = await page.locator('#pfDownloadCsv').getAttribute('href');
      const jsonHref = await page.locator('#pfDownloadJson').getAttribute('href');
      assert.equal(csvHref, '/api/marketing/campaigns/export.csv?status=active');
      assert.equal(jsonHref, '/api/marketing/campaigns/export.json?status=active');

      const probe = await page.evaluate(async ([c, j]) => {
        const cr = await fetch(c);
        const jr = await fetch(j, { method: 'HEAD' });
        const jg = await fetch(j);
        return {
          csvStatus: cr.status, csvCache: cr.headers.get('cache-control'), csvNoSniff: cr.headers.get('x-content-type-options'),
          csvDisp: cr.headers.get('content-disposition'), csvBody: await cr.text(),
          jsonHeadStatus: jr.status, jsonHeadCache: jr.headers.get('cache-control'), jsonBody: await jg.json(),
        };
      }, [csvHref, jsonHref]);
      assert.equal(probe.csvStatus, 200);
      assert.equal(probe.csvCache, 'private, no-store');
      assert.equal(probe.csvNoSniff, 'nosniff');
      assert.match(probe.csvDisp || '', /attachment; filename="marketing-campaigns\.csv"/);
      assert.match(probe.csvBody, /'=CMD\|calc Launch Q4/);
      assert.doesNotMatch(probe.csvBody, /Community Guide/);
      assert.equal(probe.jsonHeadStatus, 200);
      assert.equal(probe.jsonHeadCache, 'private, no-store');
      assert.equal(probe.jsonBody.format, 'marketing-portfolio-v1');
      assert.equal(probe.jsonBody.campaigns.length, 1);

      if (mobile) {
        const small = await page.evaluate(() => ['#pfSearch', '#pfStatus', '#pfMotion', '#pfApplyBtn', '#pfDownloadCsv', '#pfDownloadJson']
          .map((s) => { const el = document.querySelector(s); return { s, h: el ? Math.round(el.getBoundingClientRect().height) : 0 }; })
          .filter((x) => x.h < 44));
        assert.deepEqual(small, [], `all phone controls >= 44px: ${JSON.stringify(small)}`);
      }
      const fit = await sideways(page.mainFrame());
      assert.ok(fit.scrollWidth <= fit.clientWidth, `zero horizontal overflow on ${label} (${fit.scrollWidth} > ${fit.clientWidth})`);
      assert.deepEqual(dialogs, []);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });
}
