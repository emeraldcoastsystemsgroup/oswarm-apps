'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

const PKG = path.resolve(__dirname, '..');
const rawTc = process.env.STORE_CI_TOOLCHAIN || path.resolve(PKG, '../scripts/toolchain/node_modules');
const TOOLCHAIN = fs.existsSync(path.join(rawTc, 'node_modules', 'express')) ? path.join(rawTc, 'node_modules') : rawTc;
const express = require(path.join(TOOLCHAIN, 'express'));
const { chromium } = require(path.join(TOOLCHAIN, 'playwright'));
const reports = require('../lib/ledger-reports');
const { CHART_OF_ACCOUNTS } = require('../lib/ledger-seed');

function makeLedgerPool() {
  const db = { entities: [], lines: [], accounts: [], rules: [], periods: [], entries: [], jlines: [] };
  const query = async (sql, p = []) => {
    const s = sql.replace(/\s+/g, ' ').trim();
    if (/^(BEGIN|COMMIT|ROLLBACK|SELECT pg_advisory_xact_lock)/i.test(s)) return { rows: [] };
    if (s.startsWith('SELECT id, slug, display_name, legal_name FROM ledger_entities')) return { rows: db.entities.filter((e) => e.owner_sub === p[0] && e.status === p[1]) };
    if (s.startsWith('SELECT id FROM ledger_entities WHERE owner_sub = $1 AND slug = $2')) return { rows: db.entities.filter((e) => e.owner_sub === p[0] && e.slug === p[1]) };
    if (s.startsWith('SELECT * FROM ledger_entities WHERE owner_sub = $1 AND id = $2')) return { rows: db.entities.filter((e) => e.owner_sub === p[0] && e.id === p[1]) };
    if (s.startsWith('INSERT INTO ledger_entities')) { db.entities.push({ id: p[0], owner_sub: p[1], slug: p[2], display_name: p[3], legal_name: p[4], status: 'active' }); return { rows: [] }; }
    if (s.startsWith('INSERT INTO ledger_business_lines')) { if (!db.lines.some((x) => x.owner_sub === p[1] && x.entity_id === p[2] && x.slug === p[3])) db.lines.push({ id: p[0], owner_sub: p[1], entity_id: p[2], slug: p[3], display_name: p[4], status: 'active' }); return { rows: [] }; }
    if (s.startsWith('SELECT * FROM ledger_business_lines')) return { rows: db.lines.filter((x) => x.owner_sub === p[0] && x.entity_id === p[1] && x.status === p[2]).sort((a, b) => a.slug.localeCompare(b.slug)) };
    if (s.startsWith('INSERT INTO ledger_accounts')) { if (!db.accounts.some((x) => x.owner_sub === p[1] && x.entity_id === p[2] && x.code === p[3])) db.accounts.push({ id: p[0], owner_sub: p[1], entity_id: p[2], code: p[3], name: p[4], account_type: p[5], normal_balance: p[6], system_role: p[7], tax_line: p[8], is_active: true }); return { rows: [] }; }
    if (s.startsWith('SELECT * FROM ledger_accounts')) return { rows: db.accounts.filter((x) => x.owner_sub === p[0] && x.entity_id === p[1]).sort((a, b) => a.code.localeCompare(b.code)) };
    if (s.startsWith('INSERT INTO ledger_posting_rules')) { if (!db.rules.some((x) => x.owner_sub === p[1] && x.entity_id === p[2] && x.source_app === p[3] && x.event_type === p[4])) db.rules.push({ id: p[0], owner_sub: p[1], entity_id: p[2], source_app: p[3], event_type: p[4], memo: p[5], lines_json: p[6], is_active: true }); return { rows: [] }; }
    if (s.startsWith('SELECT * FROM ledger_posting_rules')) return { rows: db.rules.filter((x) => x.owner_sub === p[0] && x.entity_id === p[1] && x.is_active) };
    if (s.startsWith('SELECT * FROM ledger_periods WHERE owner_sub = $1 AND entity_id = $2 AND period_key = $3')) return { rows: db.periods.filter((x) => x.owner_sub === p[0] && x.entity_id === p[1] && x.period_key === p[2]) };
    if (s.startsWith('INSERT INTO ledger_periods')) { db.periods.push({ id: p[0], owner_sub: p[1], entity_id: p[2], period_key: p[3], status: p[4], changed_at: new Date().toISOString() }); return { rows: [] }; }
    if (s.startsWith('SELECT id, entry_number FROM ledger_journal_entries WHERE owner_sub = $1 AND entity_id = $2 AND idempotency_key = $3')) return { rows: [] };
    if (s.startsWith('SELECT MAX(entry_number)')) { const nums = db.entries.filter((x) => x.owner_sub === p[0] && x.entity_id === p[1]).map((x) => x.entry_number); return { rows: [{ n: nums.length ? Math.max(...nums) : 0 }] }; }
    if (s.startsWith('INSERT INTO ledger_journal_entries')) { db.entries.push({ id: p[0], owner_sub: p[1], entity_id: p[2], entry_number: p[3], entry_date: p[4], period_key: p[5], source_app: p[6], event_type: p[7], source_ref_id: p[8], idempotency_key: p[9], memo: p[10], reverses_entry_id: p[11], total_cents: p[12], posted_at: new Date().toISOString() }); return { rows: [] }; }
    if (s.startsWith('INSERT INTO ledger_journal_lines')) { db.jlines.push({ id: p[0], owner_sub: p[1], entity_id: p[2], entry_id: p[3], line_no: p[4], entry_date: p[5], account_id: p[6], business_line_id: p[7], debit_cents: p[8], credit_cents: p[9], description: p[10], customer_ref: p[11], vendor_ref: p[12], job_ref: p[13] }); return { rows: [] }; }
    if (s.includes('FROM ledger_journal_entries') && s.includes('ORDER BY entry_number DESC')) return { rows: db.entries.filter((x) => x.owner_sub === p[0] && x.entity_id === p[1]).sort((a, b) => b.entry_number - a.entry_number) };
    if (s.includes('SUM(l.debit_cents)')) {
      const grouped = new Map();
      const fromM = s.match(/entry_date >= \$(\d+)/), toM = s.match(/entry_date <= \$(\d+)/), blM = s.match(/b\.slug = \$(\d+)/);
      const from = fromM ? p[Number(fromM[1]) - 1] : null, to = toM ? p[Number(toM[1]) - 1] : null, bl = blM ? p[Number(blM[1]) - 1] : null;
      for (const l of db.jlines) {
        if (l.owner_sub !== p[0] || l.entity_id !== p[1]) continue;
        if (from && l.entry_date < from) continue;
        if (to && l.entry_date > to) continue;
        const slug = (db.lines.find((x) => x.id === l.business_line_id) || {}).slug || '';
        if (bl && slug !== bl) continue;
        const k = `${l.account_id}|${slug}`;
        const cur = grouped.get(k) || { account_id: l.account_id, business_line: slug, debit_cents: 0, credit_cents: 0 };
        cur.debit_cents += Number(l.debit_cents || 0); cur.credit_cents += Number(l.credit_cents || 0);
        grouped.set(k, cur);
      }
      return { rows: [...grouped.values()] };
    }
    if (s.includes('SELECT e.entry_number, l.entry_date')) {
      const fromM = s.match(/entry_date >= \$(\d+)/), toM = s.match(/entry_date <= \$(\d+)/), blM = s.match(/b\.slug = \$(\d+)/), codeM = s.match(/a\.code = \$(\d+)/);
      const from = fromM ? p[Number(fromM[1]) - 1] : null, to = toM ? p[Number(toM[1]) - 1] : null, bl = blM ? p[Number(blM[1]) - 1] : null, code = codeM ? p[Number(codeM[1]) - 1] : null;
      const out = [];
      for (const l of db.jlines) {
        if (l.owner_sub !== p[0] || l.entity_id !== p[1]) continue;
        const e = db.entries.find((x) => x.id === l.entry_id), a = db.accounts.find((x) => x.id === l.account_id), b = db.lines.find((x) => x.id === l.business_line_id);
        if (!e || !a || !b) continue;
        if (from && l.entry_date < from) continue;
        if (to && l.entry_date > to) continue;
        if (bl && b.slug !== bl) continue;
        if (code && a.code !== code) continue;
        out.push({ entry_number: e.entry_number, entry_date: l.entry_date, business_line: b.slug, account_code: a.code, account_name: a.name, tax_line: a.tax_line, debit_cents: l.debit_cents, credit_cents: l.credit_cents, description: l.description, memo: e.memo, source_app: e.source_app, source_ref_id: e.source_ref_id, vendor_ref: l.vendor_ref, line_no: l.line_no });
      }
      return { rows: out.sort((a, b) => a.entry_number - b.entry_number || a.line_no - b.line_no) };
    }
    throw new Error('Unhandled SQL: ' + s);
  };
  return { query, connect: async () => ({ query, release() {} }) };
}

function loadCreateLedgerRoutes() {
  const origLoad = Module._load;
  Module._load = function patched(req, ...rest) {
    if (req === 'express') return express;
    return origLoad.call(this, req, ...rest);
  };
  try {
    const modPath = path.join(PKG, 'routes/ledger-routes.js');
    delete require.cache[require.resolve(modPath)];
    return require(modPath).createLedgerRoutes;
  } finally { Module._load = origLoad; }
}

test('form1099NecWorksheet() enforces 2025 ($600) vs 2026 ($2,000) federal thresholds, nets reversals, and flags missing vendor_ref', () => {
  const accounts = CHART_OF_ACCOUNTS.map((a) => ({ ...a, id: `acc-${a.code}` }));
  const lines = [
    { account_code: '5200', business_line: 'main', entry_date: '2025-07-01', debit_cents: 80000, credit_cents: 0, vendor_ref: 'Delta Electrical' },
    { account_code: '5200', business_line: 'main', entry_date: '2026-03-10', debit_cents: 250000, credit_cents: 0, vendor_ref: 'Alpha Framing' },
    { account_code: '5200', business_line: 'main', entry_date: '2026-04-02', debit_cents: 0, credit_cents: 70000, vendor_ref: 'Alpha Framing' },
    { account_code: '5200', business_line: 'main', entry_date: '2026-05-15', debit_cents: 225000, credit_cents: 0, vendor_ref: 'Gulf Drywall' },
    { account_code: '5200', business_line: 'main', entry_date: '2026-06-01', debit_cents: 15000, credit_cents: 0, vendor_ref: null },
    { account_code: '5000', business_line: 'main', entry_date: '2026-06-02', debit_cents: 90000, credit_cents: 0, vendor_ref: 'Materials Co' },
  ];
  const r2025 = reports.form1099NecWorksheet(lines, accounts, { year: '2025' });
  assert.equal(r2025.threshold_cents, 60000);
  assert.equal(r2025.reportable_vendor_count, 1);
  assert.equal(r2025.vendors[0].vendor_ref, 'Delta Electrical');
  assert.equal(r2025.vendors[0].requires_1099, true);

  const r2026 = reports.form1099NecWorksheet(lines, accounts, { year: '2026' });
  assert.equal(r2026.threshold_cents, 200000);
  assert.equal(r2026.reportable_vendor_count, 1);
  assert.equal(r2026.reportable_total_cents, 225000);
  assert.equal(r2026.unassigned_cents, 15000);
  assert.equal(r2026.unassigned_line_count, 1);
  assert.equal(r2026.total_paid_cents, 420000);
  const alpha = r2026.vendors.find((v) => v.vendor_ref === 'Alpha Framing');
  assert.equal(alpha.total_cents, 180000, 'reversal netted $2,500 down to $1,800');
  assert.equal(alpha.requires_1099, false);
  assert.equal(alpha.remaining_to_threshold_cents, 20000);

  assert.throws(() => reports.form1099NecWorksheet(lines, accounts, { year: '26' }), RangeError);
});

async function postSubcontractorEntry(page, expectedNum, date, memo, amount, vendor) {
  await page.click('button[data-tab="entry"]');
  await page.fill('#je-date', date);
  await page.fill('#je-memo', memo);
  const lines = page.locator('#je-lines .je-line');
  const pickCode = async (idx, code) => {
    const val = await lines.nth(idx).locator('select[data-f="account_id"] option')
      .evaluateAll((opts, c) => opts.find((o) => o.textContent.startsWith(`${c} `))?.value || '', code);
    assert.ok(val, `Account ${code} option found`);
    await lines.nth(idx).locator('select[data-f="account_id"]').selectOption(val);
  };
  await pickCode(0, '5200');
  await lines.nth(0).locator('input[data-f="debit"]').fill(amount);
  await lines.nth(0).locator('input[data-f="description"]').fill(memo);
  if (vendor) await lines.nth(0).locator('input[data-f="vendor_ref"]').fill(vendor);
  await pickCode(1, '1000');
  await lines.nth(1).locator('input[data-f="credit"]').fill(amount);
  await page.locator('#je-confirm').scrollIntoViewIfNeeded();
  await page.locator('#je-confirm').check();
  await page.click('#entry-form button[type="submit"]');
  await page.waitForFunction((n) => (document.getElementById('status')?.textContent || '').includes(`Posted entry #${n}`), expectedNum, { timeout: 10000 });
}

test('desktop 1440x900 & phone 412x915: 1099-NEC worksheet tracks tagged & untagged subcontractor payments, exports formula-safe CSV, updates by tax year, and meets >=44px phone taps', async (t) => {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const sub = req.headers['x-test-user'] || 'nec-owner';
    req.oidc = { user: { sub, roles: ['owner'] } };
    req.authorization = { roles: ['owner'] };
    next();
  });
  app.get('/shared/ui/css/surface-themes.css', (_q, r) => r.type('css').send(''));
  app.get('/shared/ui/js/surface-theme.js', (_q, r) => r.type('js').send(''));
  app.use('/api/business-ledger', loadCreateLedgerRoutes()({ pool: makeLedgerPool(), appPackageDir: PKG }));
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  t.after(() => new Promise((r) => { server.closeAllConnections?.(); server.close(r); }));
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());

  for (const [width, height, mobile] of [[1440, 900, false], [412, 915, true]]) {
    const user = `nec-${width}`;
    const ctx = await browser.newContext({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile, extraHTTPHeaders: { 'x-test-user': user } });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${base}/api/business-ledger/`, { waitUntil: 'networkidle' });
    await page.fill('#legal_name', 'Harbor Contracting LLC');
    await page.fill('#lines', 'Main Operations');
    await page.click('#setup-form button[type="submit"]');
    await page.locator('#tabs').waitFor({ state: 'visible', timeout: 10000 });
    await page.waitForFunction(() => (document.getElementById('status')?.textContent || '').includes('Book created'), undefined, { timeout: 10000 });

    await postSubcontractorEntry(page, 1, '2026-08-05', 'Roof framing crew', '2400.00', '=EVIL_CREW');
    await postSubcontractorEntry(page, 2, '2026-09-12', 'Plumbing rough-in', '850.00', 'Bay Plumbing');
    await postSubcontractorEntry(page, 3, '2026-09-15', 'Cash helper', '125.00', '');

    await page.waitForFunction(() => (document.getElementById('form1099')?.textContent || '').includes('1099-NEC required'), undefined, { timeout: 10000 });
    const text2026 = await page.locator('#form1099').textContent();
    assert.match(text2026, /2026 Threshold: \$2,000\.00/);
    assert.match(text2026, /Subcontractor paid: \$3,375\.00/);
    assert.match(text2026, /1099-NEC required: 1 \(\$2,400\.00\)/);
    assert.match(text2026, /Missing vendor tag: \$125\.00/);
    assert.match(text2026, /Bay Plumbing/);
    assert.match(text2026, /Below \(\$1,150\.00 left\)/);

    const href = await page.locator('#export1099Csv').getAttribute('href');
    assert.ok(href && href.includes('/export/1099-nec.csv?year=2026'), `unexpected href: ${href}`);
    const csvRes = await fetch(`${base}${href}`, { headers: { 'x-test-user': user } });
    assert.equal(csvRes.status, 200);
    assert.equal(csvRes.headers.get('x-content-type-options'), 'nosniff');
    assert.match(csvRes.headers.get('content-disposition') || '', /attachment; filename="harbor-contracting-llc-1099-nec-2026\.csv"/);
    const csv = await csvRes.text();
    assert.match(csv, /'=EVIL_CREW,1,2400\.00,2000\.00,yes,filing_required/);
    assert.match(csv, /UNASSIGNED_VENDOR,1,125\.00/);
    assert.match(csv, /REPORTABLE_TOTAL,1,2400\.00/);

    // Invalid year rejected cleanly with 400
    const badYear = await fetch(`${base}/api/business-ledger/books/${href.split('/')[4]}/reports/1099-nec?year=bad`, { headers: { 'x-test-user': user } });
    assert.equal(badYear.status, 400);

    // Switch tax year to 2025 -> $600 threshold displayed
    await page.fill('#nec-year', '2025');
    await page.locator('#nec-year').dispatchEvent('change');
    await page.waitForFunction(() => (document.getElementById('form1099')?.textContent || '').includes('2025 Threshold: $600.00'), undefined, { timeout: 10000 });

    if (mobile) {
      for (const sel of ['#nec-year', '#export1099Csv']) {
        const box = await page.locator(sel).first().boundingBox();
        assert.ok(box && box.height >= 44, `${sel} phone height >= 44px (got ${box?.height})`);
      }
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
      assert.equal(overflow, false, 'zero horizontal overflow at 412x915');
      await page.click('button[data-tab="entry"]');
      const vBox = await page.locator('input[data-f="vendor_ref"]').first().boundingBox();
      assert.ok(vBox && vBox.height >= 44, `vendor_ref input phone height >= 44px (got ${vBox?.height})`);
      const entryOverflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
      assert.equal(entryOverflow, false, 'zero horizontal overflow at 412x915 on entry tab');
    }

    assert.deepEqual(errors, [], `zero page errors at ${width}x${height}`);
    await ctx.close();
  }
});
