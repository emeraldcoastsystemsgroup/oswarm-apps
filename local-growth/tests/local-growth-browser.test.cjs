'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

const PKG = path.resolve(__dirname, '..');
const TOOLCHAIN = process.env.STORE_CI_TOOLCHAIN || path.resolve(PKG, '../scripts/toolchain/node_modules');
const express = require(path.join(TOOLCHAIN, 'express'));
const { chromium } = require(path.join(TOOLCHAIN, 'playwright'));

function querySelect(db, s, p) {
  if (s.startsWith('SELECT id FROM growth_gbp_locations WHERE owner_sub = $1 AND business_slug = $2')) return { rows: db.locations.filter((l) => l.owner_sub === p[0] && l.business_slug === p[1]) };
  if (s.startsWith('SELECT * FROM growth_gbp_locations WHERE owner_sub = $1 AND business_slug = $2')) return { rows: db.locations.filter((l) => l.owner_sub === p[0] && l.business_slug === p[1]) };
  if (s.includes('FROM growth_gbp_locations WHERE owner_sub = $1')) return { rows: db.locations.filter((l) => l.owner_sub === p[0]) };
  if (s.includes('FROM growth_gbp_content WHERE owner_sub = $1')) return { rows: db.content.filter((c) => c.owner_sub === p[0]) };
  if (s.startsWith('SELECT id FROM growth_phone_orders WHERE owner_sub = $1 AND business_slug = $2')) return { rows: db.phones.filter((o) => o.owner_sub === p[0] && o.business_slug === p[1]) };
  if (s.startsWith('SELECT id FROM growth_phone_orders WHERE owner_sub = $1 AND id = $2')) return { rows: db.phones.filter((o) => o.owner_sub === p[0] && o.id === p[1]) };
  if (s.includes('FROM growth_phone_orders WHERE owner_sub = $1')) return { rows: db.phones.filter((o) => o.owner_sub === p[0] && (!s.includes("status = 'pending_approval'") || o.status === 'pending_approval')) };
  if (s.startsWith('SELECT utm_campaign FROM growth_ad_campaigns')) return { rows: db.campaigns.filter((c) => c.owner_sub === p[0]) };
  if (s.startsWith('SELECT id FROM growth_ad_campaigns WHERE owner_sub = $1 AND id = $2')) return { rows: db.campaigns.filter((c) => c.owner_sub === p[0] && c.id === p[1]) };
  if (s.includes('FROM growth_ad_campaigns WHERE owner_sub = $1')) return { rows: db.campaigns.filter((c) => c.owner_sub === p[0] && (!s.includes("status = 'pending_approval'") || c.status === 'pending_approval')) };
  if (s.includes('FROM growth_citations WHERE owner_sub = $1')) return { rows: db.citations.filter((c) => c.owner_sub === p[0]) };
  if (s.startsWith('SELECT COUNT(*) AS n FROM growth_outreach_targets')) return { rows: [{ n: db.outreach.filter((o) => o.owner_sub === p[0]).length }] };
  if (s.includes('FROM growth_outreach_targets WHERE owner_sub = $1')) return { rows: db.outreach.filter((o) => o.owner_sub === p[0]) };
  if (s.includes('FROM svc_businesses')) return { rows: [] };
  return null;
}

function queryWrite(db, s, p) {
  if (s.startsWith('INSERT INTO growth_gbp_locations')) { db.locations.push({ id: p[0], owner_sub: p[1], business_slug: p[2], title: p[3], primary_category_gcid: p[4], additional_categories_json: p[5], service_areas_json: p[6], website_url: p[7], description: p[8], hours_json: p[9], verification_status: 'draft', payload_json: p[10], phone_e164: null }); return { rows: [] }; }
  if (s.startsWith('INSERT INTO growth_gbp_content')) { db.content.push({ id: p[0], owner_sub: p[1], business_slug: p[2], content_kind: p[3], title: p[4], body: p[5], status: p[p.length - 1] }); return { rows: [] }; }
  if (s.startsWith('INSERT INTO growth_phone_orders')) { db.phones.push({ id: p[0], owner_sub: p[1], business_slug: p[2], area_code: p[3], monthly_cents: Number(p[4]), status: p[5], assigned_phone_e164: null }); return { rows: [] }; }
  if (s.startsWith('INSERT INTO growth_citations')) { if (!db.citations.some((c) => c.owner_sub === p[1] && c.business_slug === p[2] && c.directory === p[3])) db.citations.push({ id: p[0], owner_sub: p[1], business_slug: p[2], directory: p[3], status: 'ready', listing_url: null, notes: p[4] }); return { rows: [] }; }
  if (s.startsWith('INSERT INTO growth_ad_campaigns')) { db.campaigns.push({ id: p[0], owner_sub: p[1], business_slug: p[2], channel: p[3], name: p[4], objective: p[5], geo_zips_json: p[6], keywords_json: p[7], negative_keywords_json: p[8], creatives_json: p[9], utm_campaign: p[10], daily_cap_cents: Number(p[11]), monthly_cap_cents: Number(p[12]), spent_cents: 0, leads_count: 0, booked_count: 0, revenue_cents: 0, status: p[13] }); return { rows: [] }; }
  if (s.startsWith('INSERT INTO growth_outreach_targets')) { db.outreach.push({ id: p[0], owner_sub: p[1], business_slug: p[2], segment: p[3], org_name: p[4], estimated_units: Number(p[5]), draft_subject: p[6], draft_message: p[7], status: 'draft' }); return { rows: [] }; }
  if (s.startsWith('UPDATE growth_gbp_locations SET phone_e164 = $1')) { const l = db.locations.find((x) => x.owner_sub === p[3] && x.id === p[4]); if (l) { l.phone_e164 = p[0]; l.website_url = p[1]; l.verification_status = 'ready_to_submit'; l.payload_json = p[2]; } return { rows: [] }; }
  if (s.startsWith('UPDATE growth_phone_orders SET assigned_phone_e164 = $1')) { const o = db.phones.find((x) => x.owner_sub === p[1] && x.business_slug === p[2]); if (o) { o.assigned_phone_e164 = p[0]; o.status = 'published_to_site'; } return { rows: [] }; }
  if (s.startsWith('UPDATE growth_ad_campaigns SET status = $1')) { const c = db.campaigns.find((x) => x.owner_sub === p[2] && x.id === p[3]); if (c) { c.status = p[0]; c.approval_note = p[1]; } return { rows: [] }; }
  if (s.startsWith('UPDATE svc_businesses')) return { rows: [] };
  return null;
}

function makePool() {
  const db = { locations: [], content: [], phones: [], campaigns: [], citations: [], outreach: [] };
  const query = async (sql, p = []) => {
    const s = sql.replace(/\s+/g, ' ').trim();
    if (/^(BEGIN|COMMIT|ROLLBACK)/i.test(s)) return { rows: [] };
    const hit = querySelect(db, s, p) || queryWrite(db, s, p);
    if (hit) return hit;
    throw new Error('Unhandled SQL: ' + s);
  };
  return { db, query, connect: async () => ({ query, release() {} }) };
}

function loadFactory() {
  const origLoad = Module._load;
  Module._load = function patched(req, ...rest) {
    if (req === 'express') return express;
    return origLoad.call(this, req, ...rest);
  };
  try {
    const modPath = path.join(PKG, 'routes/growth-routes.js');
    delete require.cache[require.resolve(modPath)];
    return require(modPath).createLocalGrowthRoutes;
  } finally { Module._load = origLoad; }
}

function parseCookieSub(cookieHeader) {
  const m = /(?:^|;\s*)lg_sub=([^;]+)/.exec(String(cookieHeader || ''));
  return m ? decodeURIComponent(m[1]) : null;
}

async function readDownloadText(download) {
  const filePath = await download.path();
  assert.ok(filePath, 'download should write a file');
  return fs.readFileSync(filePath, 'utf8');
}

async function checkLayout(page, width, mobile) {
  if (mobile) {
    const small = await page.evaluate(() => {
      const vis = (el) => { const r = el.getBoundingClientRect(), cs = getComputedStyle(el); return r.width > 1 && r.height > 1 && cs.display !== 'none' && cs.visibility !== 'hidden'; };
      return [...document.querySelectorAll('button, a.btn, input:not([type="hidden"]), select')]
        .filter(vis).map((el) => ({ id: el.id || el.textContent.trim().slice(0, 20), h: Math.round(el.getBoundingClientRect().height) })).filter((x) => x.h < 44);
    });
    assert.deepEqual(small, [], `all phone controls >= 44px: ${JSON.stringify(small)}`);
  }
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(overflow <= 1, `zero horizontal overflow at ${width}px (delta=${overflow})`);
}

async function verifySeedAndPhone(page, base, db, user, width, mobile) {
  await page.goto(`${base}/api/local-growth/`, { waitUntil: 'networkidle' });
  assert.equal(await page.locator('#skip-growth').getAttribute('href'), '#main-content');
  assert.equal(await page.locator('main#main-content').getAttribute('tabindex'), '-1');
  await page.click('#btn-seed');
  await page.waitForFunction(() => !document.getElementById('growth-summary')?.hidden, undefined, { timeout: 10000 });
  assert.match((await page.locator('#growth-summary-cards').textContent()) || '', /0 verified \/ 2 total/);

  db.campaigns.push({
    id: `ad-xss-${width}`, owner_sub: user, business_slug: 'sample-handyman', channel: 'google_search',
    name: '=CMD("x") <img src=x onerror="window.__xss=1"> Bearer replace-with-demo-token-8888', objective: '+Formula Check',
    geo_zips_json: '[]', keywords_json: '[]', negative_keywords_json: '[]', creatives_json: '[]',
    utm_campaign: 'formula-proof', daily_cap_cents: 1000, monthly_cap_cents: 10000,
    spent_cents: 0, leads_count: 0, booked_count: 0, revenue_cents: 0, status: 'approved',
  });
  await page.click('#btn-refresh');

  await page.click('#tab-phone');
  await page.locator('#phone-orders input[type="tel"]').first().fill('+15550100199');
  await page.locator('#phone-orders button', { hasText: 'Publish to Site & GBP' }).first().click();
  await page.waitForFunction(() => (document.getElementById('site-config-pre')?.textContent || '').includes('+15550100199'), undefined, { timeout: 10000 });
  await checkLayout(page, width, mobile);
}

async function verifyAdsExports(page, user, width, mobile) {
  await page.click('#tab-ads');
  await page.waitForFunction(() => (document.getElementById('ads-body')?.textContent || '').includes('=CMD'), undefined, { timeout: 10000 });
  assert.equal(await page.evaluate(() => window.__xss), undefined, 'XSS campaign name stays escaped');
  await page.locator('#ads-body button', { hasText: 'Approve Budget' }).first().click();
  await page.waitForFunction(() => (document.getElementById('status-banner')?.textContent || '').includes('Approved budget'), undefined, { timeout: 10000 });

  await page.click('#ads-channel-chips button[data-channel="google_search"]');
  assert.equal(await page.locator('#ads-channel-chips button[data-channel="google_search"]').getAttribute('aria-pressed'), 'true');
  await page.fill('#ads-filter-q', 'no-such-campaign-needle');
  await page.waitForFunction(() => !document.getElementById('ads-empty-bar')?.hidden, undefined, { timeout: 10000 });
  await page.click('#btn-ads-clear-filters');
  await page.waitForFunction(() => document.getElementById('ads-empty-bar')?.hidden === true, undefined, { timeout: 10000 });

  await page.click('#ads-channel-chips button[data-channel="google_search"]');
  await page.fill('#ads-filter-q', 'formula-proof');
  await page.waitForFunction(() => (document.getElementById('ads-filter-count')?.textContent || '').startsWith('Showing 1 of '), undefined, { timeout: 10000 });
  const [adCsvDl] = await Promise.all([page.waitForEvent('download'), page.click('#btn-ads-export-csv')]);
  assert.equal(adCsvDl.suggestedFilename(), 'local-growth-campaigns.csv');
  const adCsv = await readDownloadText(adCsvDl);
  assert.match(adCsv, /"'=CMD\(""x""\)/);
  assert.equal(adCsv.includes(user), false);
  assert.equal(adCsv.includes('replace-with-demo-token-8888'), false);

  const [adJsonDl] = await Promise.all([page.waitForEvent('download'), page.click('#btn-ads-export-json')]);
  assert.equal(adJsonDl.suggestedFilename(), 'local-growth-campaigns.json');
  assert.equal(JSON.parse(await readDownloadText(adJsonDl)).count, 1);

  const [adMdDl] = await Promise.all([page.waitForEvent('download'), page.click('#btn-ads-export-md')]);
  assert.equal(adMdDl.suggestedFilename(), 'local-growth-campaigns.md');
  const adMd = await readDownloadText(adMdDl);
  assert.match(adMd, /# Local Growth Campaigns Brief/);
  assert.equal(adMd.includes('replace-with-demo-token-8888'), false);
  await checkLayout(page, width, mobile);
}

async function verifyTractionExports(page, width, mobile) {
  await page.click('#tab-traction');
  await page.click('#traction-business-chips button[data-business="sample-cleaning"]');
  assert.equal(await page.locator('#traction-business-chips button[data-business="sample-cleaning"]').getAttribute('aria-pressed'), 'true');
  await page.fill('#traction-filter-q', 'no-such-traction-needle');
  await page.waitForFunction(() => !document.getElementById('traction-empty-bar')?.hidden, undefined, { timeout: 10000 });
  await page.click('#btn-traction-clear-filters');
  await page.waitForFunction(() => document.getElementById('traction-empty-bar')?.hidden === true, undefined, { timeout: 10000 });

  await page.click('#traction-business-chips button[data-business="sample-cleaning"]');
  const [citCsvDl] = await Promise.all([page.waitForEvent('download'), page.click('#btn-export-citations-csv')]);
  assert.equal(citCsvDl.suggestedFilename(), 'local-growth-citations.csv');
  const citCsv = await readDownloadText(citCsvDl);
  assert.match(citCsv, /sample-cleaning,Google Business Profile/);
  assert.equal(citCsv.includes('sample-handyman'), false);

  const [citMdDl] = await Promise.all([page.waitForEvent('download'), page.click('#btn-export-citations-md')]);
  assert.equal(citMdDl.suggestedFilename(), 'local-growth-citations.md');
  assert.match(await readDownloadText(citMdDl), /# Local Growth NAP Citations Brief/);

  const [outMdDl] = await Promise.all([page.waitForEvent('download'), page.click('#btn-export-outreach-md')]);
  assert.equal(outMdDl.suggestedFilename(), 'local-growth-outreach.md');
  assert.match(await readDownloadText(outMdDl), /# Local Growth B2B Outreach Brief/);
  await checkLayout(page, width, mobile);
}

async function verifyGrowthJourney(page, base, db, user, width, mobile) {
  await verifySeedAndPhone(page, base, db, user, width, mobile);
  await verifyAdsExports(page, user, width, mobile);
  await verifyTractionExports(page, width, mobile);
}

test('desktop 1440x900 & phone 412x915: Local Growth Engine seeding, summary, phone publish, ad approval, filters & native CSV/JSON downloads pass', async (t) => {
  const pool = makePool();
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const sub = req.headers['x-test-user'] || parseCookieSub(req.headers.cookie);
    req.oidc = sub ? { user: { sub } } : null;
    next();
  });
  app.use('/api/local-growth', loadFactory()({ pool, appPackageDir: PKG }));
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  t.after(() => new Promise((r) => server.close(r)));
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());

  for (const [width, height, mobile] of [[1440, 900, false], [412, 915, true]]) {
    const user = `lg-${width}`;
    const ctx = await browser.newContext({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile, acceptDownloads: true, extraHTTPHeaders: { 'x-test-user': user } });
    await ctx.addCookies([{ name: 'lg_sub', value: user, url: base }]);
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await verifyGrowthJourney(page, base, pool.db, user, width, mobile);
    assert.deepEqual(errors, [], `zero console/page errors at ${width}px: ${errors.join('; ')}`);
    await ctx.close();
  }
});
