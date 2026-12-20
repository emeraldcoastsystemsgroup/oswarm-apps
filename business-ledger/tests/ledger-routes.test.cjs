'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const path = require('node:path');

/** Minimal stand-in for express.Router: records handlers and dispatches by method and path pattern. */
function fakeRouter() {
  const routes = [];
  const add = (method) => (pattern, handler) => routes.push({ method, pattern, handler });
  return {
    get: add('GET'), post: add('POST'),
    async dispatch(method, url, req = {}) {
      for (const r of routes) {
        if (r.method !== method) continue;
        const params = match(r.pattern, url);
        if (!params) continue;
        const res = fakeResponse();
        await r.handler({ body: {}, query: {}, ...req, params }, res);
        return res;
      }
      throw new Error(`no route for ${method} ${url}`);
    },
  };
}

function match(pattern, url) {
  const a = pattern.split('/'); const b = url.split('/');
  if (a.length !== b.length) return null;
  const params = {};
  for (let i = 0; i < a.length; i += 1) {
    if (a[i].startsWith(':')) params[a[i].slice(1)] = b[i];
    else if (a[i] !== b[i]) return null;
  }
  return params;
}

function fakeResponse() {
  return { statusCode: 200, headers: {}, body: undefined, setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; }, type() { return this; }, send(b) { this.body = b; return this; }, end() { return this; } };
}

function loadRoutes(pool) {
  const load = Module._load;
  Module._load = function patched(request, ...rest) {
    if (request === 'express') return { Router: fakeRouter };
    return load.call(this, request, ...rest);
  };
  try {
    const modPath = path.join(__dirname, '..', 'routes', 'ledger-routes.js');
    delete require.cache[require.resolve(modPath)];
    return require(modPath).createLedgerRoutes({ pool, appPackageDir: path.join(__dirname, '..') });
  } finally {
    Module._load = load;
  }
}

const owner = { oidc: { user: { sub: 'person-a' } } };
const untouchedPool = { query() { throw new Error('database must not be touched'); }, connect() { throw new Error('database must not be touched'); } };

test('no signed-in owner is refused with 401', async () => {
  const router = loadRoutes(untouchedPool);
  const res = await router.dispatch('GET', '/books', {});
  assert.equal(res.statusCode, 401);
});

test('every write without confirm:true is 428 and never reaches the database', async () => {
  const router = loadRoutes(untouchedPool);
  const writes = [['POST', '/books'], ['POST', '/books/b1/entries'], ['POST', '/books/b1/events'], ['POST', '/books/b1/reconcile/import'], ['POST', '/books/b1/entries/e1/reverse'], ['POST', '/books/b1/periods/2026-12']];
  for (const [method, url] of writes) {
    const res = await router.dispatch(method, url, { ...owner, body: { confirm: false } });
    assert.equal(res.statusCode, 428, url);
  }
});

test('a period change without a valid key, status and reason is 422', async () => {
  const router = loadRoutes(untouchedPool);
  const res = await router.dispatch('POST', '/books/b1/periods/2026-13x', { ...owner, body: { confirm: true, status: 'closed', reason: '' } });
  assert.equal(res.statusCode, 422);
});

test('reads pass the caller\'s own sub to the query', async () => {
  const seen = [];
  const pool = { async query(sql, params) { seen.push(params); return { rows: [{ id: 'b1', slug: 'company', display_name: 'Test Co', legal_name: 'Test Co LLC' }] }; } };
  const router = loadRoutes(pool);
  const res = await router.dispatch('GET', '/books', owner);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.books.length, 1);
  assert.equal(seen[0][0], 'person-a');
});

test('callerRole never escalates bookkeeper or accountant roles to owner', () => {
  const { callerRole } = require(path.join(__dirname, '..', 'routes', 'ledger-routes.js'));
  assert.equal(callerRole({ authorization: { roles: ['bookkeeper'] } }), 'bookkeeper');
  assert.equal(callerRole({ authorization: { roles: ['accountant-viewer'] } }), 'accountant');
  assert.equal(callerRole({ authorization: { roles: ['administrator'] } }), 'owner');
  assert.equal(callerRole({ oidc: { user: { sub: 'u1', role: 'bookkeeper' } } }), 'bookkeeper');
});

test('home-summary returns truthful empty tile when owner has no books', async () => {
  const load = Module._load;
  Module._load = function patched(request, ...rest) {
    if (request === 'express') return { Router: fakeRouter };
    return load.call(this, request, ...rest);
  };
  try {
    const modPath = path.join(__dirname, '..', 'routes', 'home-summary.js');
    delete require.cache[require.resolve(modPath)];
    const router = require(modPath).createHomeSummaryRoutes({ pool: { async query() { return { rows: [] }; } } });
    const res = await router.dispatch('GET', '/', owner);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.tiles[0].value, 'None yet');
  } finally {
    Module._load = load;
  }
});

function makeReportPool() {
  const entity = { id: 'b1', owner_sub: 'person-a', slug: 'acme', display_name: 'Acme LLC', legal_name: 'Acme LLC', status: 'active' };
  const accounts = [
    { id: 'a-cash', code: '1000', name: 'Operating Cash', account_type: 'asset', normal_balance: 'debit', system_role: 'operating_cash', tax_line: 'balance-sheet', is_active: true },
    { id: 'a-tax', code: '1010', name: 'Tax Reserve Savings', account_type: 'asset', normal_balance: 'debit', system_role: 'tax_reserve', tax_line: 'balance-sheet', is_active: true },
    { id: 'a-rev', code: '4000', name: '=Service Revenue', account_type: 'revenue', normal_balance: 'credit', system_role: 'rev_handyman_labor', tax_line: 'C-1', is_active: true },
    { id: 'a-exp', code: '6010', name: 'Domains and Hosting', account_type: 'expense', normal_balance: 'debit', system_role: 'opex_software', tax_line: 'C-27a', is_active: true },
  ];
  const lines = [
    { entry_number: 1, line_no: 1, entry_date: '2026-11-20', business_line: 'ops', account_code: '1000', account_name: 'Operating Cash', debit_cents: 50000, credit_cents: 0, description: 'Prior cash', memo: 'Nov', source_app: 'manual', source_ref_id: '' },
    { entry_number: 2, line_no: 1, entry_date: '2026-12-05', business_line: 'ops', account_code: '1000', account_name: 'Operating Cash', debit_cents: 25000, credit_cents: 0, description: '=SUM(A1:A2)', memo: 'Dec', source_app: 'manual', source_ref_id: '' },
  ];
  const balances = [
    { account_id: 'a-cash', business_line: 'ops', debit_cents: 60000, credit_cents: 0 },
    { account_id: 'a-tax', business_line: 'ops', debit_cents: 5000, credit_cents: 0 },
    { account_id: 'a-rev', business_line: 'ops', debit_cents: 0, credit_cents: 75000 },
    { account_id: 'a-exp', business_line: 'ops', debit_cents: 10000, credit_cents: 0 },
  ];
  return {
    async query(sql) {
      const s = String(sql).replace(/\s+/g, ' ');
      if (s.includes('FROM ledger_entities')) return { rows: [entity] };
      if (s.includes('FROM ledger_business_lines')) return { rows: [{ id: 'bl-1', slug: 'ops', display_name: 'Ops' }] };
      if (s.includes('FROM ledger_accounts')) return { rows: accounts };
      if (s.includes('FROM ledger_posting_rules')) return { rows: [] };
      if (s.includes('SUM(l.debit_cents)')) return { rows: balances };
      if (s.includes('SELECT e.entry_number')) return { rows: lines };
      return { rows: [] };
    },
  };
}

test('GET /reports/general-ledger validates account_code (400/404) and returns exact opening, running and closing balances', async () => {
  const router = loadRoutes(makeReportPool());
  assert.equal((await router.dispatch('GET', '/books/b1/reports/general-ledger', { ...owner, query: {} })).statusCode, 400);
  assert.equal((await router.dispatch('GET', '/books/b1/reports/general-ledger', { ...owner, query: { account_code: '9999' } })).statusCode, 404);
  const res = await router.dispatch('GET', '/books/b1/reports/general-ledger', { ...owner, query: { account_code: '1000', from: '2026-12-01', to: '2026-12-31' } });
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.account.code, '1000');
  assert.equal(res.body.opening_balance_cents, 50000);
  assert.equal(res.body.rows.length, 1);
  assert.equal(res.body.rows[0].running_balance_cents, 75000);
  assert.equal(res.body.closing_balance_cents, 75000);
});

test('statement CSV exports (trial-balance, pnl, general-ledger) emit exact totals and neutralize spreadsheet formulas', async () => {
  const router = loadRoutes(makeReportPool());
  const tbCsv = await router.dispatch('GET', '/books/b1/export/trial-balance.csv', { ...owner, query: { to: '2026-12-31' } });
  assert.equal(tbCsv.statusCode, 200);
  assert.match(tbCsv.headers['content-disposition'], /acme-trial-balance-2026-12-31\.csv/);
  assert.match(tbCsv.body, /1000,Operating Cash,asset,600\.00,0\.00,600\.00/);
  assert.match(tbCsv.body, /TOTALS,Balanced,,750\.00,750\.00,/);

  const pnlCsv = await router.dispatch('GET', '/books/b1/export/pnl.csv', { ...owner, query: { from: '2026-01-01', to: '2026-12-31' } });
  assert.equal(pnlCsv.statusCode, 200);
  assert.match(pnlCsv.headers['content-disposition'], /acme-pnl-2026-01-01-to-2026-12-31\.csv/);
  assert.match(pnlCsv.body, /NET_INCOME,Net income,summary,650\.00/);

  const glCsv = await router.dispatch('GET', '/books/b1/export/general-ledger.csv', { ...owner, query: { account_code: '1000', from: '2026-12-01', to: '2026-12-31' } });
  assert.equal(glCsv.statusCode, 200);
  assert.match(glCsv.headers['content-disposition'], /acme-gl-1000-2026-12-31\.csv/);
  assert.match(glCsv.body, /OPENING,2026-12-01,,,,500\.00,Opening balance/);
  assert.match(glCsv.body, /'=SUM\(A1:A2\)/, 'leading = must be formula-neutralized');
  assert.match(glCsv.body, /CLOSING,2026-12-31,,250\.00,0\.00,750\.00,Closing balance/);
});

test('GET /reports/schedule-c validates reserve_bps and exports formula-safe balance-sheet.csv and schedule-c.csv', async () => {
  const router = loadRoutes(makeReportPool());
  assert.equal((await router.dispatch('GET', '/books/b1/reports/schedule-c', { ...owner, query: { reserve_bps: '9999' } })).statusCode, 400);
  assert.equal((await router.dispatch('GET', '/books/b1/reports/schedule-c', { ...owner, query: { reserve_bps: 'abc' } })).statusCode, 400);

  const sc = await router.dispatch('GET', '/books/b1/reports/schedule-c', { ...owner, query: { from: '2026-01-01', to: '2026-12-31', reserve_bps: '3000' } });
  assert.equal(sc.statusCode, 200);
  assert.equal(sc.body.net_profit_cents, 65000);
  assert.equal(sc.body.tax_set_aside.recommended_reserve_cents, 19500);
  assert.equal(sc.body.tax_set_aside.tax_reserve_balance_cents, 5000);
  assert.equal(sc.body.tax_set_aside.shortfall_cents, 14500);
  assert.equal(sc.body.tax_set_aside.status, 'shortfall');

  const bsCsv = await router.dispatch('GET', '/books/b1/export/balance-sheet.csv', { ...owner, query: { to: '2026-12-31' } });
  assert.equal(bsCsv.statusCode, 200);
  assert.equal(bsCsv.headers['x-content-type-options'], 'nosniff');
  assert.match(bsCsv.headers['content-disposition'], /acme-balance-sheet-2026-12-31\.csv/);
  assert.match(bsCsv.body, /TOTAL_ASSETS,Total assets,balanced,650\.00/);
  assert.match(bsCsv.body, /CURRENT_EARNINGS,Earnings this year,balanced,650\.00/);

  const scCsv = await router.dispatch('GET', '/books/b1/export/schedule-c.csv', { ...owner, query: { from: '2026-01-01', to: '2026-12-31', reserve_bps: '3000' } });
  assert.equal(scCsv.statusCode, 200);
  assert.equal(scCsv.headers['x-content-type-options'], 'nosniff');
  assert.match(scCsv.headers['content-disposition'], /acme-schedule-c-2026-01-01-to-2026-12-31\.csv/);
  assert.match(scCsv.body, /NET_PROFIT,summary,Schedule C net profit or loss \(Line 31\),,650\.00/);
  assert.match(scCsv.body, /TAX_SHORTFALL,set_aside,Tax reserve shortfall,,145\.00/);

  const authz = require('node:fs').readFileSync(path.join(__dirname, '..', 'authorization.yaml'), 'utf8');
  assert.match(authz, /balance-sheet-export[\s\S]*?\/books\/:id\/export\/balance-sheet\.csv[\s\S]*?ledger\.export/);
  assert.match(authz, /schedule-c-export[\s\S]*?\/books\/:id\/export\/schedule-c\.csv[\s\S]*?ledger\.export/);
});
