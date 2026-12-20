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

test('filterArAging, arAgingToCsv, and arAgingSnapshotJson enforce exact integer cents, formula safety, and credential-free output', () => {
  const base = {
    as_of: '2026-12-19',
    business_line: 'main',
    ...reports.arAging([
      { id: 'inv-1', customer_ref: '=CMD("calc")', due_date: '2026-11-01', total_cents: 125050 },
      { id: 'inv-2', customer_ref: 'Bay Harbor, LLC', due_date: '2026-12-01', total_cents: 40000 },
      { id: 'inv-3', customer_ref: 'Current Client', due_date: '2026-12-25', total_cents: 15000 },
    ], [{ invoice_id: 'inv-1', amount_cents: 25050, applied_on: '2026-11-15' }], '2026-12-19'),
  };
  const overdue = reports.filterArAging(base, { bucket: 'overdue', minBalanceCents: 30000 });
  assert.equal(overdue.total_open_count, 3);
  assert.equal(overdue.overdue_count, 2);
  assert.equal(overdue.overdue_total_cents, 140000);
  assert.equal(overdue.filtered_count, 2);
  assert.equal(overdue.filtered_total_cents, 140000);
  assert.equal(overdue.open[0].invoice_id, 'inv-1', 'oldest overdue invoice sorted first');
  assert.equal(overdue.open[0].balance_cents, 100000);

  const csv = reports.arAgingToCsv(overdue);
  assert.match(csv, /^as_of,business_line,invoice_id,customer_ref,bucket,days_past_due,balance\r\n/);
  assert.match(csv, /2026-12-19,main,inv-1,"'=CMD\(""calc""\)",d31_60,48,1000\.00\r\n/);
  assert.match(csv, /2026-12-19,main,inv-2,"Bay Harbor, LLC",d1_30,18,400\.00\r\n/);
  assert.match(csv, /FILTERED_TOTAL,Filtered open AR total,summary,,1400\.00/);
  assert.match(csv, /OVERDUE_TOTAL,Overdue AR total,summary,,1400\.00/);

  const snap = reports.arAgingSnapshotJson(
    { id: 'b1', slug: 'harbor', display_name: 'Harbor Co', legal_name: 'Harbor Co LLC', owner_sub: 'secret-owner-sub' },
    overdue,
    { exportedAt: '2026-12-19T18:00:00.000Z', truncated: false },
  );
  assert.equal(snap.schema_version, 'business-ledger.ar-aging.v1');
  assert.equal(snap.summary.filtered_total_cents, 140000);
  assert.doesNotMatch(JSON.stringify(snap), /secret-owner-sub|owner_sub/, 'snapshot must be credential-free');

  assert.throws(() => reports.filterArAging(base, { bucket: 'invalid' }), RangeError);
  assert.throws(() => reports.filterArAging(base, { minBalanceCents: -1 }), RangeError);
});

async function startServer(t) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const sub = req.headers['x-test-user'];
    if (sub) {
      req.oidc = { user: { sub: String(sub), roles: ['owner'] } };
      req.authorization = { roles: ['owner'] };
    }
    next();
  });
  app.get('/shared/ui/css/surface-themes.css', (_q, r) => r.type('css').send(''));
  app.get('/shared/ui/js/surface-theme.js', (_q, r) => r.type('js').send(''));
  app.use('/api/business-ledger', loadCreateLedgerRoutes()({ pool: makeLedgerPool(), appPackageDir: PKG }));
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  t.after(() => new Promise((r) => { server.closeAllConnections?.(); server.close(r); }));
  return 'http://127.0.0.1:' + server.address().port;
}

async function postArInvoice(page, expectedNum, date, memo, amount) {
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
  await pickCode(0, '1100');
  await lines.nth(0).locator('input[data-f="debit"]').fill(amount);
  await lines.nth(0).locator('input[data-f="description"]').fill(memo);
  await pickCode(1, '4000');
  await lines.nth(1).locator('input[data-f="credit"]').fill(amount);
  await page.locator('#je-confirm').scrollIntoViewIfNeeded();
  await page.locator('#je-confirm').check();
  await page.click('#entry-form button[type="submit"]');
  await page.waitForFunction((n) => (document.getElementById('status')?.textContent || '').includes(`Posted entry #${n}`), expectedNum, { timeout: 10000 });
}

test('HTTP route security: 401 unauth, 400 scope-override & bad filters, 404 cross-owner, GET/HEAD headers, and authorization.yaml cap <= 256', async (t) => {
  const base = await startServer(t);
  const create = await fetch(`${base}/api/business-ledger/books`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-test-user': 'alice' },
    body: JSON.stringify({ confirm: true, slug: 'coastal-co', display_name: 'Coastal Co', legal_name: 'Coastal Co LLC', business_lines: [{ slug: 'ops', display_name: 'Ops' }] }),
  });
  assert.equal(create.status, 200);
  const created = await create.json();
  const bookId = created.entity?.id || created.id || (await (await fetch(`${base}/api/business-ledger/books`, { headers: { 'x-test-user': 'alice' } })).json()).books[0].id;

  // Unauthenticated -> 401
  for (const [method, suffix] of [
    ['GET', '/reports/ar-aging'], ['GET', '/export/ar-aging.csv'], ['HEAD', '/export/ar-aging.csv'],
    ['GET', '/export/ar-aging.json'], ['HEAD', '/export/ar-aging.json'],
  ]) {
    const res = await fetch(`${base}/api/business-ledger/books/${bookId}${suffix}`, { method });
    assert.equal(res.status, 401, `${method} ${suffix} must reject unauthenticated`);
  }

  // Scope override & malformed filters -> 400
  for (const q of ['owner_sub=bob', 'user_id=bob', 'tenant_id=other', 'bucket=bogus', 'min_balance_cents=-5']) {
    const res = await fetch(`${base}/api/business-ledger/books/${bookId}/export/ar-aging.json?${q}`, { headers: { 'x-test-user': 'alice' } });
    assert.equal(res.status, 400, `query ${q} must return 400`);
  }

  // Foreign user -> 404
  const foreign = await fetch(`${base}/api/business-ledger/books/${bookId}/export/ar-aging.csv`, { headers: { 'x-test-user': 'bob' } });
  assert.equal(foreign.status, 404, 'foreign owner must not access alice book');

  // HEAD returns exact attachment headers with empty body
  for (const [ext, mime] of [['csv', /text\/csv/], ['json', /application\/json/]]) {
    const head = await fetch(`${base}/api/business-ledger/books/${bookId}/export/ar-aging.${ext}?to=2026-12-19`, {
      method: 'HEAD', headers: { 'x-test-user': 'alice' },
    });
    assert.equal(head.status, 200);
    assert.match(head.headers.get('content-type') || '', mime);
    assert.equal(head.headers.get('cache-control'), 'private, no-store');
    assert.equal(head.headers.get('x-content-type-options'), 'nosniff');
    assert.match(head.headers.get('content-disposition') || '', new RegExp(`attachment; filename="coastal-co-ar-aging-2026-12-19\\.${ext}"`));
    assert.equal(head.headers.get('x-export-count'), '0');
    assert.ok(Number(head.headers.get('content-length')) > 0);
    assert.equal(await head.text(), '');
  }

  const authz = fs.readFileSync(path.join(PKG, 'authorization.yaml'), 'utf8');
  assert.match(authz, /ar-aging-export-csv[\s\S]*?method: GET[\s\S]*?\/books\/:id\/export\/ar-aging\.csv[\s\S]*?ledger\.export/);
  assert.match(authz, /ar-aging-export-csv-head[\s\S]*?method: HEAD[\s\S]*?\/books\/:id\/export\/ar-aging\.csv[\s\S]*?ledger\.export/);
  assert.match(authz, /ar-aging-export-json[\s\S]*?method: GET[\s\S]*?\/books\/:id\/export\/ar-aging\.json[\s\S]*?ledger\.export/);
  assert.match(authz, /ar-aging-export-json-head[\s\S]*?method: HEAD[\s\S]*?\/books\/:id\/export\/ar-aging\.json[\s\S]*?ledger\.export/);
  const bindingCount = (authz.match(/^\s+-\s+\{\s*id:/gm) || []).length;
  assert.ok(bindingCount <= 256, `authorization bindings.http (${bindingCount}) must stay <= 256`);
});

test('desktop 1440x900 & phone 412x915: AR aging filter toolbar, drill-down table, and direct CSV/JSON exports render cleanly with >= 44px phone taps', async (t) => {
  const base = await startServer(t);
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());

  for (const [width, height, mobile] of [[1440, 900, false], [412, 915, true]]) {
    const user = `ar-owner-${width}`;
    const ctx = await browser.newContext({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile, extraHTTPHeaders: { 'x-test-user': user } });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

    await page.goto(`${base}/api/business-ledger/`, { waitUntil: 'networkidle' });
    await page.fill('#legal_name', 'Emerald Services LLC');
    await page.fill('#lines', 'Main Operations');
    await page.click('#setup-form button[type="submit"]');
    await page.locator('#tabs').waitFor({ state: 'visible', timeout: 10000 });
    await page.fill('#to', '2026-12-19');
    await page.locator('#to').dispatchEvent('change');

    await postArInvoice(page, 1, '2026-10-20', '=EVIL_CORP', '1200.00');
    await postArInvoice(page, 2, '2026-12-01', '<img src=x onerror=alert(1)> Harbor', '450.00');
    await postArInvoice(page, 3, '2026-12-19', 'Same Day Client', '200.00');

    await page.waitForFunction(() => (document.getElementById('taxAr')?.textContent || '').includes('Open invoices: 3 of 3'), undefined, { timeout: 10000 });
    assert.match(await page.locator('#taxAr').textContent(), /Overdue: \$1,650\.00 \(2\)/);

    // Filter to Overdue only
    await page.selectOption('#ar-bucket', 'overdue');
    await page.waitForFunction(() => (document.getElementById('taxAr')?.textContent || '').includes('Open invoices: 2 of 3'), undefined, { timeout: 10000 });
    const csvHref = await page.locator('#exportArCsv').getAttribute('href');
    const jsonHref = await page.locator('#exportArJson').getAttribute('href');
    assert.match(csvHref, /\/export\/ar-aging\.csv\?.*bucket=overdue/);
    assert.match(jsonHref, /\/export\/ar-aging\.json\?.*bucket=overdue/);

    const csvResp = await fetch(`${base}${csvHref}`, { headers: { 'x-test-user': user } });
    assert.equal(csvResp.status, 200);
    assert.equal(csvResp.headers.get('cache-control'), 'private, no-store');
    assert.equal(csvResp.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(csvResp.headers.get('x-export-count'), '2');
    const csvBody = await csvResp.text();
    assert.match(csvBody, /'=EVIL_CORP,d31_60,60,1200\.00/);
    assert.doesNotMatch(csvBody, /Same Day Client/);

    const jsonResp = await fetch(`${base}${jsonHref}`, { headers: { 'x-test-user': user } });
    assert.equal(jsonResp.status, 200);
    const jsonData = await jsonResp.json();
    assert.equal(jsonData.schema_version, 'business-ledger.ar-aging.v1');
    assert.equal(jsonData.summary.filtered_count, 2);
    assert.equal(jsonData.summary.filtered_total_cents, 165000);
    assert.doesNotMatch(JSON.stringify(jsonData), /owner_sub|ar-owner-/);

    // Narrow with search filter
    await page.fill('#ar-search', 'Harbor');
    await page.waitForFunction(() => (document.getElementById('taxAr')?.textContent || '').includes('Open invoices: 1 of 3'), undefined, { timeout: 10000 });
    assert.match(await page.locator('#taxAr').textContent(), /Filtered AR: \$450\.00/);

    if (mobile) {
      for (const sel of ['#ar-bucket', '#ar-search', '#exportArCsv', '#exportArJson']) {
        const box = await page.locator(sel).first().boundingBox();
        assert.ok(box && box.height >= 44, `${sel} phone height >= 44px (got ${box?.height})`);
      }
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
      assert.equal(overflow, false, 'zero horizontal overflow at 412x915');
    } else {
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
      assert.equal(overflow, false, 'zero horizontal overflow at 1440x900');
    }
    assert.deepEqual(errors, [], `zero page/console errors at ${width}x${height}`);
    await ctx.close();
  }
});
