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
  if (s.startsWith('SELECT * FROM svc_businesses WHERE owner_sub = $1 AND slug = $2')) return { rows: db.businesses.filter((b) => b.owner_sub === p[0] && b.slug === p[1]) };
  if (s.startsWith('SELECT * FROM svc_businesses WHERE owner_sub = $1 AND id = $2')) return { rows: db.businesses.filter((b) => b.owner_sub === p[0] && b.id === p[1]) };
  if (s.includes('FROM svc_businesses WHERE owner_sub = $1 AND (id = $2 OR slug = $2)')) return { rows: db.businesses.filter((b) => b.owner_sub === p[0] && (b.id === p[1] || b.slug === p[1])) };
  if (s.includes('FROM svc_businesses WHERE owner_sub = $1')) return { rows: db.businesses.filter((b) => b.owner_sub === p[0]) };
  if (s.includes('FROM svc_customers WHERE owner_sub = $1 AND business_id = $2')) return { rows: db.customers.filter((c) => c.owner_sub === p[0] && c.business_id === p[1] && c.phone === p[2]) };
  if (s.includes('FROM svc_customers WHERE owner_sub = $1 AND id = $2')) return { rows: db.customers.filter((c) => c.owner_sub === p[0] && c.id === p[1]) };
  if (s.includes('FROM svc_visits')) return { rows: db.visits.filter((v) => v.owner_sub === p[0]) };
  if (s.startsWith('SELECT id FROM svc_leads WHERE owner_sub = $1 AND source_ref = $2')) return { rows: db.leads.filter((l) => l.owner_sub === p[0] && l.source_ref === p[1]) };
  if (s.includes('FROM svc_leads')) return { rows: db.leads.filter((l) => l.owner_sub === p[0]) };
  if (s.includes('FROM svc_quotes')) return { rows: db.quotes.filter((q) => q.owner_sub === p[0]) };
  if (s.includes('FROM svc_invoices')) return { rows: db.invoices.filter((i) => i.owner_sub === p[0]) };
  if (s.includes('FROM svc_contractors')) return { rows: db.contractors.filter((c) => c.owner_sub === p[0]) };
  if (s.includes('FROM svc_comms_opt_outs')) return { rows: [] };
  return null;
}

function queryWrite(db, s, p) {
  if (s.startsWith('INSERT INTO svc_businesses')) { db.businesses.push({ id: p[0], owner_sub: p[1], slug: p[2], display_name: p[3], trade_pack: p[4], ledger_book_slug: p[5], ledger_line_slug: p[6], compliance_pack: p[7], phone_number: p[8], owner_forward_phone: p[9], voicemail_greeting: p[10], drive_buffer_minutes: p[11], deposit_bps: p[12] }); return { rows: [] }; }
  if (s.startsWith('INSERT INTO svc_customers')) { db.customers.push({ id: p[0], owner_sub: p[1], business_id: p[2], full_name: p[3], phone: p[4], email: p[5], contact_pref: p[6], sms_opted_in: p[7] }); return { rows: [] }; }
  if (s.startsWith('INSERT INTO svc_leads')) { const b = db.businesses.find((x) => x.id === p[2]) || {}; const c = db.customers.find((x) => x.id === p[3]) || {}; db.leads.push({ id: p[0], owner_sub: p[1], business_id: p[2], business_slug: b.slug || '', business_name: b.display_name || '', customer_id: p[3], full_name: c.full_name || '', phone: c.phone || '', source: p[4], source_ref: p[5], caller_phone: p[6], summary: p[7], details: p[8], estimate_low_cents: Number(p[9] || 0), estimate_high_cents: Number(p[10] || 0), urgency: p[11], status: p[12], sla_due_at: p[13] }); return { rows: [] }; }
  if (s.startsWith('INSERT INTO svc_timeline') || s.startsWith('INSERT INTO svc_outbox')) return { rows: [] };
  return null;
}

function makePool() {
  const db = { businesses: [], customers: [], visits: [], leads: [], quotes: [], invoices: [], contractors: [] };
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
    const modPath = path.join(PKG, 'routes/service-ops-routes.js');
    delete require.cache[require.resolve(modPath)];
    return require(modPath).createServiceOpsRoutes;
  } finally { Module._load = origLoad; }
}

function parseCookieSub(cookieHeader) {
  const m = /(?:^|;\s*)so_sub=([^;]+)/.exec(String(cookieHeader || ''));
  return m ? decodeURIComponent(m[1]) : null;
}

async function readDownloadText(download) {
  const filePath = await download.path();
  assert.ok(filePath, 'download should materialize a file');
  return fs.readFileSync(filePath, 'utf8');
}

async function checkLayout(page, width, mobile) {
  if (mobile) {
    const small = await page.evaluate(() => {
      const vis = (el) => { const r = el.getBoundingClientRect(), cs = getComputedStyle(el); return r.width > 1 && r.height > 1 && cs.display !== 'none' && cs.visibility !== 'hidden'; };
      return [...document.querySelectorAll('button, a.btn, input:not([type="hidden"]), select, textarea')]
        .filter(vis).map((el) => ({ id: el.id || el.textContent.trim().slice(0, 20), h: Math.round(el.getBoundingClientRect().height) })).filter((x) => x.h < 44);
    });
    assert.deepEqual(small, [], `all phone controls >= 44px: ${JSON.stringify(small)}`);
  }
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(overflow <= 1, `zero horizontal overflow at ${width}px (delta=${overflow})`);
}

async function seedAndVerifyLeads(page, base, db, user, width, mobile) {
  await page.goto(`${base}/api/service-ops/`, { waitUntil: 'networkidle' });
  await page.click('#btn-seed');
  await page.waitForFunction(() => (document.getElementById('status-banner')?.textContent || '').includes('Harborview Handyman'), undefined, { timeout: 10000 });

  db.leads.push({ id: `l-xss-${width}`, owner_sub: user, business_slug: 'sample-handyman', business_name: 'Harborview Handyman', source: 'website', full_name: 'Sam Guest', caller_phone: '+15550100155', summary: '=CMD("vm") <img src=x onerror="window.__xss=1"> urgent slider stuck', urgency: 'urgent', status: 'new', estimate_low_cents: 12000, estimate_high_cents: 18000 });
  db.quotes.push({ id: `q-${width}`, owner_sub: user, quote_number: 'Q-2026-1', business_slug: 'sample-handyman', full_name: 'Alex Homeowner', title: '-Slider Repair', status: 'accepted', total_cents: 42000, deposit_cents: 10500, public_token: 'replace-with-quote-token' });
  db.invoices.push({ id: `i-${width}`, owner_sub: user, invoice_number: 'INV-2026-1', business_slug: 'sample-handyman', business_name: 'Harborview Handyman', full_name: 'Alex Homeowner', due_date: '2026-12-30', status: 'issued', total_cents: 42000, balance_cents: 31500, public_token: 'replace-with-inv-token' });
  db.contractors.push({ id: `c-${width}`, owner_sub: user, display_name: '@Bay Crew', trade: 'handyman', status: 'active', w9_on_file: true, coi_expires_on: '2027-06-01', w9_doc_ref: 'vault://w9-private', payout_bps: 6500, ytd_paid_cents: 240000, zones_json: '["harborview"]' });

  await page.click('#tab-leads');
  await page.click('#btn-open-vm');
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'btn-open-vm', 'Escape closes voicemail dialog and restores trigger focus');

  await page.click('#btn-open-vm');
  await page.fill('#vm-phone', '(555) 010-0199');
  await page.fill('#vm-transcript', 'Balcony slider stuck, guests arrive Friday.');
  await page.click('#vm-form button[type="submit"]');
  await page.waitForFunction(() => (document.getElementById('leads-body')?.textContent || '').includes('Call back +15550100199'), undefined, { timeout: 10000 });
  assert.equal(await page.evaluate(() => window.__xss), undefined, 'XSS lead summary stays escaped');

  await page.fill('#leads-filter-q', 'nonexistent-filter-term');
  await page.waitForSelector('#leads-body .empty-cell button');
  await page.click('#leads-body .empty-cell button');
  assert.equal(await page.inputValue('#leads-filter-q'), '', 'filtered-empty Clear filters button resets search');
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'leads-filter-q');

  await page.fill('#leads-filter-q', 'urgent slider');
  const [leadsDl] = await Promise.all([page.waitForEvent('download'), page.click('#btn-export-leads-csv')]);
  assert.equal(leadsDl.suggestedFilename(), 'service-ops-leads.csv');
  const leadsCsv = await readDownloadText(leadsDl);
  assert.match(leadsCsv, /"'=CMD\(""vm""\)/);
  assert.equal(leadsCsv.includes(user), false);

  const [leadsMdDl] = await Promise.all([page.waitForEvent('download'), page.click('#btn-export-leads-md')]);
  assert.equal(leadsMdDl.suggestedFilename(), 'service-ops-leads.md');
  const leadsMd = await readDownloadText(leadsMdDl);
  assert.match(leadsMd, /# Service Ops Leads Export/);
  assert.equal(leadsMd.includes('<img'), false);
  await checkLayout(page, width, mobile);
}

async function verifyQuotesUnpaidContractorsPhone(page, user, width, mobile) {
  await page.click('#tab-quotes');
  const [quotesDl] = await Promise.all([page.waitForEvent('download'), page.click('#btn-export-quotes-json')]);
  assert.equal(quotesDl.suggestedFilename(), 'service-ops-quotes.json');
  const quotesJson = await readDownloadText(quotesDl);
  assert.equal(JSON.parse(quotesJson).count, 1);
  assert.equal(quotesJson.includes('replace-with-quote-token'), false);
  await checkLayout(page, width, mobile);

  await page.click('#tab-unpaid');
  const [unpaidDl] = await Promise.all([page.waitForEvent('download'), page.click('#btn-export-unpaid-csv')]);
  assert.equal(unpaidDl.suggestedFilename(), 'service-ops-unpaid.csv');
  const unpaidCsv = await readDownloadText(unpaidDl);
  assert.match(unpaidCsv, /INV-2026-1/);
  assert.equal(unpaidCsv.includes('replace-with-inv-token'), false);

  await page.click('#tab-contractors');
  await page.waitForFunction(() => (document.getElementById('contractors-body')?.textContent || '').includes('Bay Crew'), undefined, { timeout: 10000 });
  const [conDl] = await Promise.all([page.waitForEvent('download'), page.click('#btn-export-contractors-csv')]);
  assert.equal(conDl.suggestedFilename(), 'service-ops-contractors.csv');
  const conCsv = await readDownloadText(conDl);
  assert.match(conCsv, /'@Bay Crew/);
  assert.equal(conCsv.includes('vault://w9-private'), false);
  assert.equal(conCsv.includes(user), false);
  await checkLayout(page, width, mobile);

  await page.click('#tab-phone');
  await page.waitForFunction(() => (document.getElementById('phone-cards')?.textContent || '').includes('<Response>'), undefined, { timeout: 10000 });
  assert.equal(await page.locator('a.skip-link[href="#main-content"]').count(), 1);
  assert.equal(await page.locator('main#main-content[tabindex="-1"]').count(), 1);
  await page.focus('#tab-today');
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'tab-leads', 'ArrowRight advances ARIA tablist');
  await checkLayout(page, width, mobile);
}

test('service-ops.js stays pure DOM with zero innerHTML or URL.createObjectURL', () => {
  const src = fs.readFileSync(path.join(PKG, 'tools/service-ops.js'), 'utf8');
  assert.doesNotMatch(src, /\binnerHTML\b|URL\.createObjectURL/);
});

test('desktop 1440x900 & phone 412x915: Service Ops summary, voicemail, filters, native CSV/JSON exports & TwiML pass', async (t) => {
  const pool = makePool();
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const sub = req.headers['x-test-user'] || parseCookieSub(req.headers.cookie);
    req.oidc = sub ? { user: { sub } } : null;
    next();
  });
  app.use('/api/service-ops', loadFactory()({ pool, appPackageDir: PKG }));
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  t.after(() => new Promise((r) => server.close(r)));
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());

  for (const [width, height, mobile] of [[1440, 900, false], [412, 915, true]]) {
    const user = `so-${width}`;
    const ctx = await browser.newContext({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile, acceptDownloads: true, extraHTTPHeaders: { 'x-test-user': user } });
    await ctx.addCookies([{ name: 'so_sub', value: user, url: base }]);
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await seedAndVerifyLeads(page, base, pool.db, user, width, mobile);
    await verifyQuotesUnpaidContractorsPhone(page, user, width, mobile);
    assert.deepEqual(errors, [], `zero console/page errors at ${width}px: ${errors.join('; ')}`);
    await ctx.close();
  }
});
