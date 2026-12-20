'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const Module = require('node:module');

const PKG = path.resolve(__dirname, '..');
const TOOLCHAIN = path.resolve(PKG, '../scripts/toolchain/node_modules');
const express = require(path.join(TOOLCHAIN, 'express'));
const { chromium } = require(path.join(TOOLCHAIN, 'playwright'));

function makeLedgerPool() {
  const db = { entities: [], lines: [], accounts: [], rules: [], periods: [], audit: [], entries: [], jlines: [] };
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
    if (s.startsWith('SELECT period_key, status, changed_at FROM ledger_periods')) return { rows: db.periods.filter((x) => x.owner_sub === p[0] && x.entity_id === p[1]).sort((a, b) => b.period_key.localeCompare(a.period_key)) };
    if (s.startsWith('INSERT INTO ledger_periods')) { db.periods.push({ id: p[0], owner_sub: p[1], entity_id: p[2], period_key: p[3], status: p[4], changed_at: new Date().toISOString() }); return { rows: [] }; }
    if (s.startsWith('UPDATE ledger_periods SET status = $1')) { for (const per of db.periods) if (per.owner_sub === p[1] && per.entity_id === p[2] && per.period_key === p[3]) { per.status = p[0]; per.changed_at = new Date().toISOString(); } return { rows: [] }; }
    if (s.startsWith('INSERT INTO ledger_period_audit')) { db.audit.push({ id: p[0], owner_sub: p[1], entity_id: p[2], period_key: p[3], from_status: p[4], to_status: p[5], reason: p[6], at: new Date().toISOString() }); return { rows: [] }; }
    if (s.startsWith('SELECT period_key, from_status, to_status, reason, at FROM ledger_period_audit')) return { rows: db.audit.filter((x) => x.owner_sub === p[0] && x.entity_id === p[1]).reverse() };
    if (s.startsWith('SELECT id, entry_number FROM ledger_journal_entries WHERE owner_sub = $1 AND entity_id = $2 AND idempotency_key = $3')) return { rows: db.entries.filter((x) => x.owner_sub === p[0] && x.entity_id === p[1] && x.idempotency_key === p[2]) };
    if (s.startsWith('SELECT * FROM ledger_journal_entries WHERE owner_sub = $1 AND entity_id = $2 AND id = $3')) return { rows: db.entries.filter((x) => x.owner_sub === p[0] && x.entity_id === p[1] && x.id === p[2]) };
    if (s.startsWith('SELECT MAX(entry_number)')) { const nums = db.entries.filter((x) => x.owner_sub === p[0] && x.entity_id === p[1]).map((x) => x.entry_number); return { rows: [{ n: nums.length ? Math.max(...nums) : 0 }] }; }
    if (s.startsWith('INSERT INTO ledger_journal_entries')) { db.entries.push({ id: p[0], owner_sub: p[1], entity_id: p[2], entry_number: p[3], entry_date: p[4], period_key: p[5], source_app: p[6], event_type: p[7], source_ref_id: p[8], idempotency_key: p[9], memo: p[10], reverses_entry_id: p[11], total_cents: p[12], posted_at: new Date().toISOString() }); return { rows: [] }; }
    if (s.startsWith('INSERT INTO ledger_journal_lines')) { db.jlines.push({ id: p[0], owner_sub: p[1], entity_id: p[2], entry_id: p[3], line_no: p[4], entry_date: p[5], account_id: p[6], business_line_id: p[7], debit_cents: p[8], credit_cents: p[9], description: p[10], customer_ref: p[11], vendor_ref: p[12], job_ref: p[13] }); return { rows: [] }; }
    if (s.includes('FROM ledger_journal_entries') && s.includes('ORDER BY entry_number DESC')) return { rows: db.entries.filter((x) => x.owner_sub === p[0] && x.entity_id === p[1]).sort((a, b) => b.entry_number - a.entry_number).slice(0, 100) };
    if (s.includes('FROM ledger_journal_lines l JOIN ledger_business_lines b') && s.includes('WHERE l.owner_sub = $1 AND l.entry_id = $2')) {
      return { rows: db.jlines.filter((l) => l.owner_sub === p[0] && l.entry_id === p[1]).map((l) => ({ ...l, business_line: (db.lines.find((x) => x.id === l.business_line_id) || {}).slug || '' })) };
    }
    if (s.includes('SUM(l.debit_cents)')) {
      const grouped = new Map();
      const fromMatch = s.match(/entry_date >= \$(\d+)/), toMatch = s.match(/entry_date <= \$(\d+)/), blMatch = s.match(/b\.slug = \$(\d+)/);
      const from = fromMatch ? p[Number(fromMatch[1]) - 1] : null, to = toMatch ? p[Number(toMatch[1]) - 1] : null, bl = blMatch ? p[Number(blMatch[1]) - 1] : null;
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
      const out = [];
      for (const l of db.jlines) {
        if (l.owner_sub !== p[0] || l.entity_id !== p[1]) continue;
        const e = db.entries.find((x) => x.id === l.entry_id), a = db.accounts.find((x) => x.id === l.account_id), b = db.lines.find((x) => x.id === l.business_line_id);
        if (e && a && b) out.push({ entry_number: e.entry_number, entry_date: l.entry_date, business_line: b.slug, account_code: a.code, account_name: a.name, tax_line: a.tax_line, debit_cents: l.debit_cents, credit_cents: l.credit_cents, description: l.description, memo: e.memo, source_app: e.source_app, source_ref_id: e.source_ref_id, line_no: l.line_no });
      }
      return { rows: out.sort((a, b) => a.entry_number - b.entry_number || a.line_no - b.line_no) };
    }
    throw new Error('Unhandled SQL: ' + s);
  };
  return { query, connect: async () => ({ query, release() {} }) };
}

test('Business Ledger UI completes book setup, XSS-safe entry, reversal, period lock and bank GL import on desktop and phone', async (t) => {
  const origLoad = Module._load;
  Module._load = function patched(req, ...rest) {
    if (req === 'express') return express;
    return origLoad.call(this, req, ...rest);
  };
  let createLedgerRoutes;
  try {
    const modPath = path.join(PKG, 'routes/ledger-routes.js');
    delete require.cache[require.resolve(modPath)];
    createLedgerRoutes = require(modPath).createLedgerRoutes;
  } finally {
    Module._load = origLoad;
  }
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const sub = req.headers['x-test-user'] || 'alice';
    req.oidc = { user: { sub, roles: ['owner'] } };
    req.authorization = { roles: ['owner'] };
    next();
  });
  app.get('/shared/ui/css/surface-themes.css', (_q, r) => r.type('css').send(''));
  app.get('/shared/ui/js/surface-theme.js', (_q, r) => r.type('js').send(''));
  app.use('/api/business-ledger', createLedgerRoutes({ pool: makeLedgerPool(), appPackageDir: PKG }));
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  t.after(() => new Promise((r) => server.close(r)));
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  t.after(() => browser.close());

  for (const width of [1440, 412]) {
    const user = `u-${width}`;
    const ctx = await browser.newContext({ viewport: { width, height: 915 }, extraHTTPHeaders: { 'x-test-user': user } });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${base}/api/business-ledger/`, { waitUntil: 'networkidle' });
    await page.fill('#legal_name', 'Coastal Services LLC');
    await page.fill('#lines', 'Main Operations\nAdvisory');
    await page.click('#setup-form button[type="submit"]');
    await page.locator('#tabs').waitFor({ state: 'visible', timeout: 10000 });

    await page.click('button[data-tab="entry"]');
    await page.fill('#je-date', '2026-12-18');
    await page.fill('#je-memo', '<img src=x onerror="window.__xss=1"> Retainer');
    const lines = page.locator('#je-lines .je-line');
    await lines.nth(0).locator('input[data-f="debit"]').fill('1500.00');
    const revOpt = await lines.nth(1).locator('select[data-f="account_id"] option').evaluateAll((opts) => opts.find((o) => /4000|Revenue|Sales|Service/i.test(o.textContent))?.value || opts[1].value);
    await lines.nth(1).locator('select[data-f="account_id"]').selectOption(revOpt);
    await lines.nth(1).locator('input[data-f="credit"]').fill('1500.00');
    await page.check('#je-confirm');
    await page.click('#entry-form button[type="submit"]');
    await page.waitForFunction(() => (document.getElementById('status')?.textContent || '').includes('Posted entry'), { timeout: 10000 });
    assert.equal(await page.evaluate(() => window.__xss), undefined, 'XSS memo must stay escaped');

    const revBtn = page.locator('#entries button', { hasText: 'Reverse' }).first();
    await revBtn.click();
    assert.equal(await revBtn.innerText(), 'Confirm reverse');
    await revBtn.click();
    await page.waitForFunction(() => (document.getElementById('status')?.textContent || '').includes('Posted immutable reversal'), { timeout: 10000 });

    await page.click('button[data-tab="periods"]');
    await page.fill('#per-key', '2026-11');
    await page.selectOption('#per-status', 'soft_locked');
    await page.fill('#per-reason', 'Reconciled');
    await page.click('#period-form button[type="submit"]');
    await page.waitForFunction(() => (document.getElementById('status')?.textContent || '').includes('2026-11'), { timeout: 10000 });

    await page.click('button[data-tab="reconcile"]');
    await page.fill('#rec-csv', '2026-12-15,900.00,4000,Client deposit');
    await page.check('#rec-confirm');
    await page.click('#reconcile-form button[type="submit"]');
    await page.waitForFunction(() => (document.getElementById('status')?.textContent || '').includes('Reconciled and posted'), { timeout: 10000 });

    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2), 'zero horizontal overflow at width ' + width);
    assert.deepEqual(errors, [], 'zero pageerrors at width ' + width);
    await ctx.close();
  }
});
