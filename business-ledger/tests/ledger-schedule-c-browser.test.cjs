'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const Module = require('node:module');

const PKG = path.resolve(__dirname, '..');
const TOOLCHAIN = process.env.STORE_CI_TOOLCHAIN || path.resolve(PKG, '../scripts/toolchain/node_modules');
const express = require(path.join(TOOLCHAIN, 'express'));
const { chromium } = require(path.join(TOOLCHAIN, 'playwright'));

function aggregateBalances(db, s, p) {
  const grouped = new Map();
  const fromM = s.match(/entry_date >= \$(\d+)/);
  const toM = s.match(/entry_date <= \$(\d+)/);
  const blM = s.match(/b\.slug = \$(\d+)/);
  const from = fromM ? p[Number(fromM[1]) - 1] : null;
  const to = toM ? p[Number(toM[1]) - 1] : null;
  const bl = blM ? p[Number(blM[1]) - 1] : null;
  for (const l of db.jlines) {
    if (l.owner_sub !== p[0] || l.entity_id !== p[1]) continue;
    if (from && l.entry_date < from) continue;
    if (to && l.entry_date > to) continue;
    const slug = (db.lines.find((x) => x.id === l.business_line_id) || {}).slug || '';
    if (bl && slug !== bl) continue;
    const k = `${l.account_id}|${slug}`;
    const cur = grouped.get(k) || { account_id: l.account_id, business_line: slug, debit_cents: 0, credit_cents: 0 };
    cur.debit_cents += Number(l.debit_cents || 0);
    cur.credit_cents += Number(l.credit_cents || 0);
    grouped.set(k, cur);
  }
  return { rows: [...grouped.values()] };
}

function queryJournalLines(db, s, p) {
  const fromM = s.match(/entry_date >= \$(\d+)/);
  const toM = s.match(/entry_date <= \$(\d+)/);
  const blM = s.match(/b\.slug = \$(\d+)/);
  const codeM = s.match(/a\.code = \$(\d+)/);
  const from = fromM ? p[Number(fromM[1]) - 1] : null;
  const to = toM ? p[Number(toM[1]) - 1] : null;
  const bl = blM ? p[Number(blM[1]) - 1] : null;
  const code = codeM ? p[Number(codeM[1]) - 1] : null;
  const out = [];
  for (const l of db.jlines) {
    if (l.owner_sub !== p[0] || l.entity_id !== p[1]) continue;
    const e = db.entries.find((x) => x.id === l.entry_id);
    const a = db.accounts.find((x) => x.id === l.account_id);
    const b = db.lines.find((x) => x.id === l.business_line_id);
    if (!e || !a || !b) continue;
    if (from && l.entry_date < from) continue;
    if (to && l.entry_date > to) continue;
    if (bl && b.slug !== bl) continue;
    if (code && a.code !== code) continue;
    out.push({ entry_number: e.entry_number, entry_date: l.entry_date, business_line: b.slug, account_code: a.code, account_name: a.name, tax_line: a.tax_line, debit_cents: l.debit_cents, credit_cents: l.credit_cents, description: l.description, memo: e.memo, source_app: e.source_app, source_ref_id: e.source_ref_id, line_no: l.line_no });
  }
  return { rows: out.sort((a, b) => a.entry_number - b.entry_number || a.line_no - b.line_no) };
}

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
    if (s.includes('SUM(l.debit_cents)')) return aggregateBalances(db, s, p);
    if (s.includes('SELECT e.entry_number, l.entry_date')) return queryJournalLines(db, s, p);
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

async function selectAccountByCode(locator, code) {
  const value = await locator.locator('option').evaluateAll((opts, c) => opts.find((o) => o.textContent.startsWith(`${c} `))?.value || '', code);
  assert.ok(value, `account option ${code} must exist`);
  await locator.selectOption(value);
}

async function postTwoLineEntry(page, expectedNum, { date, memo, debitCode, creditCode, amount }) {
  await page.click('button[data-tab="entry"]');
  await page.fill('#je-date', date);
  await page.fill('#je-memo', memo);
  const lines = page.locator('#je-lines .je-line');
  await selectAccountByCode(lines.nth(0).locator('select[data-f="account_id"]'), debitCode);
  await lines.nth(0).locator('input[data-f="debit"]').fill(amount);
  await selectAccountByCode(lines.nth(1).locator('select[data-f="account_id"]'), creditCode);
  await lines.nth(1).locator('input[data-f="credit"]').fill(amount);
  await page.locator('#je-confirm').scrollIntoViewIfNeeded();
  await page.locator('#je-confirm').check();
  await page.click('#entry-form button[type="submit"]');
  await page.waitForFunction((n) => (document.getElementById('status')?.textContent || '').includes(`Posted entry #${n}`), expectedNum, { timeout: 10000 });
}

async function verifyScheduleCFlow(page, base, user, width, mobile) {
  await page.goto(`${base}/api/business-ledger/`, { waitUntil: 'networkidle' });
  await page.fill('#legal_name', 'Harbor Tax Books LLC');
  await page.fill('#lines', 'Field Ops');
  await page.click('#setup-form button[type="submit"]');
  await page.locator('#tabs').waitFor({ state: 'visible', timeout: 10000 });

  await postTwoLineEntry(page, 1, { date: '2026-12-05', memo: 'December service jobs', debitCode: '1000', creditCode: '4000', amount: '1200.00' });
  await postTwoLineEntry(page, 2, { date: '2026-12-08', memo: 'Advertising flyer print', debitCode: '6100', creditCode: '1000', amount: '200.00' });

  await page.waitForFunction(() => (document.getElementById('scheduleC')?.textContent || '').includes('Shortfall: $250.00'), undefined, { timeout: 10000 });
  const sc25 = await page.locator('#scheduleC').textContent();
  assert.match(sc25, /Schedule C net profit: \$1,000\.00/);
  assert.match(sc25, /Target \(25%\): \$250\.00/);
  assert.match(sc25, /C-1/);
  assert.match(sc25, /C-8/);

  await page.fill('#tax-reserve-pct', '30');
  await page.locator('#tax-reserve-pct').dispatchEvent('change');
  await page.waitForFunction(() => (document.getElementById('scheduleC')?.textContent || '').includes('Shortfall: $300.00'), undefined, { timeout: 10000 });

  await page.click('#stageReserveTransfer');
  assert.equal(await page.locator('#je-confirm').isChecked(), false, 'staged transfer must keep owner confirmation unchecked');
  await page.locator('#je-confirm').check();
  await page.click('#entry-form button[type="submit"]');
  await page.waitForFunction(() => (document.getElementById('scheduleC')?.textContent || '').includes('Funded'), undefined, { timeout: 10000 });
  assert.match(await page.locator('#scheduleC').textContent(), /1010 reserve: \$300\.00/);
  assert.equal(await page.locator('#stageReserveTransfer').isHidden(), true, 'stage button hides once funded');

  for (const [id, pattern] of [['exportBsCsv', /TOTAL_ASSETS,Total assets,balanced,1000\.00/], ['exportSchedCCsv', /NET_PROFIT,summary,Schedule C net profit or loss \(Line 31\),,1000\.00/]]) {
    const href = await page.locator(`#${id}`).getAttribute('href');
    const res = await fetch(`${base}${href}`, { headers: { 'x-test-user': user } });
    assert.equal(res.status, 200, `${id} HTTP 200`);
    assert.match(await res.text(), pattern, `${id} exact content`);
  }

  if (mobile) {
    for (const sel of ['#exportBsCsv', '#exportSchedCCsv', '#tax-reserve-pct']) {
      const box = await page.locator(sel).first().boundingBox();
      assert.ok(box && box.height >= 44, `phone ${sel} height >= 44px (${box && box.height})`);
    }
  }
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(overflow <= 1, `zero horizontal overflow at ${width}px (delta=${overflow})`);
}

test('desktop 1440x900 & phone 412x915: Schedule C rollups, quarterly tax set-aside staging, and Balance Sheet / Schedule C CSV downloads pass', async (t) => {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const sub = req.headers['x-test-user'] || 'sc-owner';
    req.oidc = { user: { sub, roles: ['owner'] } };
    req.authorization = { roles: ['owner'] };
    next();
  });
  app.get('/shared/ui/css/surface-themes.css', (_q, r) => r.type('css').send(''));
  app.get('/shared/ui/js/surface-theme.js', (_q, r) => r.type('js').send(''));
  app.use('/api/business-ledger', loadCreateLedgerRoutes()({ pool: makeLedgerPool(), appPackageDir: PKG }));
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  t.after(() => new Promise((r) => server.close(r)));
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());

  for (const [width, height, mobile] of [[1440, 900, false], [412, 915, true]]) {
    const user = `sc-${width}`;
    const ctx = await browser.newContext({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile, extraHTTPHeaders: { 'x-test-user': user } });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await verifyScheduleCFlow(page, base, user, width, mobile);
    assert.deepEqual(errors, [], `zero pageerrors at ${width}px: ${errors.join('; ')}`);
    await ctx.close();
  }
});
