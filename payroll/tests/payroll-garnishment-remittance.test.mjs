/**
 * Payroll Backlog Item 7 — void garnishment balance rollback and per-order
 * garnishment remittance schedule.
 *
 * Runs directly against the COMPILED routes (`routes/payroll-routes.js`,
 * `routes/payroll-ledger.js`, `routes/payroll-reports.js`) with a stateful
 * in-memory database so approve -> void round-trips assert real persisted
 * balances rather than mock return values.
 *
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import * as path from 'node:path';

const require = createRequire(import.meta.url);
const Module = require('node:module');
const here = path.dirname(fileURLToPath(import.meta.url));

function fakeRouter() {
  const routes = new Map();
  const reg = (m) => (p, h) => { routes.set(`${m} ${p}`, h); };
  return { routes, get: reg('get'), post: reg('post'), put: reg('put'), delete: reg('delete') };
}

const STUBS = {
  express: { Router: () => fakeRouter() },
  '@/shared/logger': { createChildLogger: () => ({ error() {}, warn() {}, info() {}, debug() {} }) },
  '@/shared/services/database': { buildOwnerRlsPolicyStatements: () => [], runRuntimeSchemaBootstrap: async () => {} },
  '@/features/personal-data': {
    isEncrypted: (v) => typeof v === 'string' && v.startsWith('enc:'),
    encryptField: async (_sub, v) => (v === null || v === undefined ? null : `enc:${v}`),
    decryptField: async (_sub, v) => (typeof v === 'string' && v.startsWith('enc:') ? v.slice(4) : v),
  },
  '@/shared/security/explicit-write-confirmation': {
    hasExplicitWriteConfirmation: (b) => !!b && typeof b === 'object' && b.confirm === true,
    confirmationRequiredPayload: (guard, action) => ({ error: 'confirmation_required', guard, message: `${action} requires confirm: true.` }),
  },
};
const origLoad = Module._load;
Module._load = function (request, ...rest) {
  if (Object.prototype.hasOwnProperty.call(STUBS, request)) return STUBS[request];
  return origLoad.call(this, request, ...rest);
};
const { createPayrollRoutes } = require('../routes/payroll-routes.js');
const { computeRestoredBalances } = require('../routes/payroll-ledger.js');
const { buildGarnishmentRemittance } = require('../routes/payroll-reports.js');
Module._load = origLoad;

const SUB = 'user-remit-1';
const AUTHED = { oidc: { user: { sub: SUB } } };

function makeRes() {
  const r = { statusCode: 200, body: null };
  r.status = (n) => { r.statusCode = n; return r; };
  r.json = (o) => { r.body = o; return r; };
  r.send = (o) => { r.body = o; return r; };
  return r;
}

async function call(pool, method, route, req) {
  const h = createPayrollRoutes({ pool, appPackageDir: path.join(here, '..') }).routes.get(`${method} ${route}`);
  assert.ok(h, `route ${method} ${route} must be registered`);
  const res = makeRes();
  await h({ body: {}, params: {}, query: {}, ...req }, res);
  return res;
}

/** Stateful in-memory payroll database supporting approve -> void -> remittance round-trips. */
function makeStatefulPool() {
  const state = {
    company: { user_sub: SUB, company_name: 'Emerald Test Co', pay_frequency: 'biweekly', state_code: 'FL', suta_rate_pct: 2.7, suta_wage_base_cents: 700000, workweek_start_day: 0 },
    employees: [{
      employee_id: 'emp-1', user_sub: SUB, first_name: 'Jordan', last_name: 'Vale',
      comp_type: 'hourly', hourly_rate_cents: 2500, default_hours: 80, filing_status: 'single',
      state_code: 'FL', pay_method: 'check', status: 'active',
    }],
    elections: [
      {
        election_id: 'el-support', user_sub: SUB, employee_id: 'emp-1', code: 'GARN_SUPPORT',
        amount_cents: 90000, percent_of_gross: null, order_pct: null, support_ccpa_pct: 50,
        served_on: '2026-01-05', entered_on: '2026-01-02', priority_rank: null,
        levy_filing_status: '', levy_dependents: 0, levy_additional_std: 0, levy_statement_on: null,
        payee: 'Florida SDU', case_number: 'FL-2026-88412',
        ytd_cents: 40000, lifetime_cents: 120000, arrears_cents: 15000, active: true,
      },
      {
        election_id: 'el-levy', user_sub: SUB, employee_id: 'emp-1', code: 'GARN_LEVY',
        amount_cents: 500000, percent_of_gross: null, order_pct: null, support_ccpa_pct: null,
        served_on: '2026-02-01', entered_on: null, priority_rank: 1,
        levy_filing_status: 'single', levy_dependents: 0, levy_additional_std: 0, levy_statement_on: '2026-02-02',
        payee: 'IRS Cincinnati', case_number: '668W-2026-901',
        ytd_cents: 30000, lifetime_cents: 90000, arrears_cents: 0, active: true,
      },
    ],
    runs: [{
      run_id: 'run-1', user_sub: SUB, period_start: '2026-06-01', period_end: '2026-06-14',
      pay_date: '2026-06-19', pay_frequency: 'biweekly', status: 'draft', kind: 'regular',
      corrects_run_id: null, approved_by: null, approved_at: null, note: null,
    }],
    runLines: [{
      run_id: 'run-1', employee_id: 'emp-1', user_sub: SUB, hours: 80, ot_hours: 0,
      bonus_cents: 0, tips_cents: 0, reimbursement_cents: 0, prorate_pct: 100,
      bonus_method: 'aggregate', ot_flsa_qualified: true, bonus_is_discretionary: false,
      uses_earning_rows: false, gross_cents: 200000, net_cents: 100000,
    }],
    lineDeductions: [],
    payments: [],
    audits: [],
    calls: [],
  };

  function filterOwner(arr, sub) { return arr.filter((x) => x.user_sub === sub); }

  const pool = {
    state,
    async query(rawSql, params = []) {
      const sql = String(rawSql).replace(/\s+/g, ' ').trim();
      state.calls.push({ sql, params });

      if (/^SELECT \* FROM payroll_company WHERE user_sub/.test(sql)) {
        return { rows: state.company.user_sub === params[0] ? [state.company] : [], rowCount: 1 };
      }
      if (/^SELECT \* FROM payroll_runs WHERE run_id = \$1 AND user_sub = \$2/.test(sql)) {
        const draftOnly = /status = 'draft'/.test(sql);
        const found = state.runs.filter((r) => r.run_id === params[0] && r.user_sub === params[1] && (!draftOnly || r.status === 'draft'));
        return { rows: found.map((r) => ({ ...r })), rowCount: found.length };
      }
      if (/^SELECT \* FROM payroll_run_lines WHERE run_id = \$1 AND user_sub = \$2/.test(sql)) {
        const rows = state.runLines.filter((l) => l.run_id === params[0] && l.user_sub === params[1]);
        return { rows: rows.map((l) => ({ ...l })), rowCount: rows.length };
      }
      if (/^SELECT l\.employee_id, e\.first_name, e\.last_name, l\.net_cents/.test(sql)) {
        const bad = state.runLines.filter((l) => l.run_id === params[0] && l.user_sub === params[1] && Number(l.net_cents) < 0);
        return { rows: bad, rowCount: bad.length };
      }
      if (/^SELECT \* FROM payroll_employees WHERE employee_id = \$1 AND user_sub = \$2/.test(sql)) {
        const rows = state.employees.filter((e) => e.employee_id === params[0] && e.user_sub === params[1]);
        return { rows: rows.map((e) => ({ ...e })), rowCount: rows.length };
      }
      if (/^SELECT COALESCE\(SUM\(l\.fica_taxable_cents\)/.test(sql)) {
        return { rows: [{ wages: 0, deferral: 0, supplemental: 0 }], rowCount: 1 };
      }
      if (/^SELECT \* FROM payroll_deduction_elections WHERE user_sub = \$1 AND employee_id = \$2 AND active = true/.test(sql)) {
        const rows = state.elections.filter((e) => e.user_sub === params[0] && e.employee_id === params[1] && e.active);
        return { rows: rows.map((e) => ({ ...e })), rowCount: rows.length };
      }
      if (/^SELECT arrears_cents FROM payroll_deduction_elections/.test(sql)) {
        const byEl = /election_id = \$3/.test(sql);
        const found = state.elections.find((e) => e.user_sub === params[0] && e.employee_id === params[1] && e.active && (byEl ? e.election_id === params[2] : e.code === params[2]));
        return { rows: found ? [{ arrears_cents: found.arrears_cents }] : [], rowCount: found ? 1 : 0 };
      }
      if (/^SELECT \* FROM payroll_deduction_elections WHERE user_sub = \$1 AND employee_id = \$2/.test(sql)) {
        const byEl = /election_id = \$3/.test(sql);
        const found = state.elections.find((e) => e.user_sub === params[0] && e.employee_id === params[1] && (byEl ? e.election_id === params[2] : e.code === params[2]));
        return { rows: found ? [{ ...found }] : [], rowCount: found ? 1 : 0 };
      }
      if (/^INSERT INTO payroll_run_lines \(run_id, employee_id, user_sub, hours, ot_hours/.test(sql) && /SELECT \$1, employee_id/.test(sql)) {
        const [voidRunId, origRunId, sub] = params;
        const origLines = state.runLines.filter((l) => l.run_id === origRunId && l.user_sub === sub);
        for (const l of origLines) state.runLines.push({ ...l, run_id: voidRunId, gross_cents: -l.gross_cents, net_cents: -l.net_cents });
        return { rows: [], rowCount: origLines.length };
      }
      if (/^INSERT INTO payroll_run_lines/.test(sql)) {
        const [runId, empId, sub] = params;
        const idx = state.runLines.findIndex((l) => l.run_id === runId && l.employee_id === empId && l.user_sub === sub);
        const netCents = Number(params[30]);
        const grossCents = Number(params[12]);
        const row = { ...(idx >= 0 ? state.runLines[idx] : {}), run_id: runId, employee_id: empId, user_sub: sub, gross_cents: grossCents, net_cents: netCents };
        if (idx >= 0) state.runLines[idx] = row; else state.runLines.push(row);
        return { rows: [], rowCount: 1 };
      }
      if (/^DELETE FROM payroll_line_deductions/.test(sql)) {
        state.lineDeductions = state.lineDeductions.filter((d) => !(d.user_sub === params[0] && d.run_id === params[1] && d.employee_id === params[2]));
        return { rows: [], rowCount: 1 };
      }
      if (/^INSERT INTO payroll_line_deductions/.test(sql)) {
        const rec = {
          deduction_id: params[0], user_sub: params[1], run_id: params[2], employee_id: params[3],
          code: params[4], requested_cents: Number(params[5]), applied_cents: Number(params[6]),
          arrears_added_cents: Number(params[7]), reason: params[8], election_id: params[9],
          prior_arrears_cents: params.length > 10 ? params[10] : null,
        };
        state.lineDeductions.push(rec);
        return { rows: [rec], rowCount: 1 };
      }
      if (/^UPDATE payroll_line_deductions SET prior_arrears_cents/.test(sql)) {
        const row = state.lineDeductions.find((d) => d.user_sub === params[0] && d.deduction_id === params[1]);
        if (row) row.prior_arrears_cents = Number(params[2]);
        return { rows: [], rowCount: row ? 1 : 0 };
      }
      if (/^SELECT deduction_id, employee_id, code/.test(sql) && /FROM payroll_line_deductions/.test(sql)) {
        const rows = state.lineDeductions.filter((d) => d.user_sub === params[0] && d.run_id === params[1]);
        return { rows: rows.map((d) => ({ ...d })), rowCount: rows.length };
      }
      if (/^UPDATE payroll_runs SET status = 'paid'/.test(sql)) {
        const run = state.runs.find((r) => r.run_id === params[0] && r.user_sub === params[1] && r.status === 'draft');
        if (!run) return { rows: [], rowCount: 0 };
        run.status = 'paid';
        run.approved_by = params[2];
        return { rows: [{ ...run }], rowCount: 1 };
      }
      if (/^UPDATE payroll_deduction_elections SET ytd_cents = ytd_cents \+ \$4/.test(sql)) {
        const byEl = /election_id = \$3/.test(sql);
        const el = state.elections.find((e) => e.user_sub === params[0] && e.employee_id === params[1] && e.active && (byEl ? e.election_id === params[2] : e.code === params[2]));
        if (el) {
          el.ytd_cents += Number(params[3]);
          el.lifetime_cents += Number(params[3]);
          el.arrears_cents = Number(params[4]);
        }
        return { rows: el ? [{ ...el }] : [], rowCount: el ? 1 : 0 };
      }
      if (/^UPDATE payroll_deduction_elections SET ytd_cents = \$4, lifetime_cents = \$5, arrears_cents = \$6/.test(sql)) {
        const el = state.elections.find((e) => e.user_sub === params[0] && e.employee_id === params[1] && e.election_id === params[2]);
        if (el) {
          el.ytd_cents = Number(params[3]);
          el.lifetime_cents = Number(params[4]);
          el.arrears_cents = Number(params[5]);
        }
        return { rows: el ? [{ ...el }] : [], rowCount: el ? 1 : 0 };
      }
      if (/^INSERT INTO payroll_runs \(run_id, user_sub/.test(sql) && /'void'/.test(sql)) {
        if (state.runs.some((r) => r.user_sub === params[1] && r.corrects_run_id === params[6] && r.kind === 'void')) {
          throw new Error('duplicate key value violates unique constraint "payroll_runs_one_void_per_run"');
        }
        const voidRun = {
          run_id: params[0], user_sub: params[1], period_start: params[2], period_end: params[3],
          pay_date: params[4], pay_frequency: params[5], status: 'paid', kind: 'void',
          corrects_run_id: params[6], approved_by: params[7], note: params[8],
        };
        state.runs.push(voidRun);
        return { rows: [{ ...voidRun }], rowCount: 1 };
      }
      if (/^SELECT l\.employee_id, l\.net_cents, e\.pay_method/.test(sql)) {
        const rows = state.runLines.filter((l) => l.user_sub === params[0] && l.run_id === params[1] && Number(l.net_cents) !== 0)
          .map((l) => ({ employee_id: l.employee_id, net_cents: l.net_cents, pay_method: 'check' }));
        return { rows, rowCount: rows.length };
      }
      if (/^INSERT INTO payroll_payments/.test(sql)) {
        state.payments.push({ payment_id: params[0], user_sub: params[1], run_id: params[2], employee_id: params[3], amount_cents: params[4] });
        return { rows: [], rowCount: 1 };
      }
      if (/^INSERT INTO payroll_audit/.test(sql)) {
        state.audits.push({ user_sub: params[0], entity: params[1], entity_id: params[2], action: params[3], actor: params[4], before: JSON.parse(params[5]), after: JSON.parse(params[6]) });
        return { rows: [], rowCount: 1 };
      }
      if (/FROM payroll_line_deductions d JOIN payroll_runs r/.test(sql) && /voided_by_run_id/.test(sql)) {
        const [sub, from, to, runId, empId] = params;
        const rows = [];
        for (const d of filterOwner(state.lineDeductions, sub)) {
          if (!['GARN_SUPPORT', 'GARN_LEVY', 'GARN_STUDENT', 'GARN_CREDITOR'].includes(d.code)) continue;
          const r = state.runs.find((x) => x.run_id === d.run_id && x.user_sub === sub);
          if (!r || r.status !== 'paid' || r.kind === 'void') continue;
          if (r.pay_date < from || r.pay_date > to) continue;
          if (runId && d.run_id !== runId) continue;
          if (empId && d.employee_id !== empId) continue;
          const e = state.employees.find((x) => x.employee_id === d.employee_id && x.user_sub === sub);
          const el = state.elections.find((x) => x.election_id === d.election_id && x.user_sub === sub);
          const voidRow = state.runs.find((x) => x.corrects_run_id === r.run_id && x.user_sub === sub && x.kind === 'void');
          rows.push({
            deduction_id: d.deduction_id, run_id: d.run_id, employee_id: d.employee_id, code: d.code,
            requested_cents: d.requested_cents, applied_cents: d.applied_cents, arrears_added_cents: d.arrears_added_cents,
            election_id: d.election_id, pay_date: r.pay_date, period_start: r.period_start, period_end: r.period_end,
            first_name: e?.first_name || '', last_name: e?.last_name || '',
            payee: el?.payee || '', case_number: el?.case_number || '',
            order_amount_cents: el?.amount_cents ?? null, order_ytd_cents: el?.ytd_cents ?? 0,
            order_lifetime_cents: el?.lifetime_cents ?? 0, order_arrears_cents: el?.arrears_cents ?? 0,
            voided_by_run_id: voidRow ? voidRow.run_id : null,
          });
        }
        return { rows, rowCount: rows.length };
      }
      return { rows: [], rowCount: 0 };
    },
  };
  return pool;
}

/* ── pure balance rollback arithmetic ────────────────────────────────────── */

test('computeRestoredBalances reverses YTD, lifetime, and increased arrears exactly', () => {
  const afterApprove = { ytd_cents: 140_000, lifetime_cents: 290_000, arrears_cents: 25_000, amount_cents: 50_000 };
  const row = { code: 'GARN_SUPPORT', requested_cents: 65_000, applied_cents: 40_000, arrears_added_cents: 25_000, prior_arrears_cents: 15_000 };
  assert.deepEqual(computeRestoredBalances(afterApprove, row), { ytdCents: 100_000, lifetimeCents: 250_000, arrearsCents: 15_000 });
});

test('computeRestoredBalances restores prior arrears that the voided check had paid off', () => {
  const afterApprove = { ytd_cents: 65_000, lifetime_cents: 65_000, arrears_cents: 0, amount_cents: 50_000 };
  const row = { code: 'GARN_SUPPORT', requested_cents: 65_000, applied_cents: 65_000, arrears_added_cents: 0, prior_arrears_cents: 15_000 };
  assert.deepEqual(computeRestoredBalances(afterApprove, row), { ytdCents: 0, lifetimeCents: 0, arrearsCents: 15_000 });
});

test('computeRestoredBalances restores a federal tax levy balance and falls back cleanly on legacy rows', () => {
  const levy = { ytd_cents: 80_000, lifetime_cents: 140_000, arrears_cents: 0, amount_cents: 500_000 };
  assert.deepEqual(
    computeRestoredBalances(levy, { code: 'GARN_LEVY', requested_cents: 30_000, applied_cents: 30_000, arrears_added_cents: 0, prior_arrears_cents: null }),
    { ytdCents: 50_000, lifetimeCents: 110_000, arrearsCents: 0 },
  );
  const legacySupport = { ytd_cents: 50_000, lifetime_cents: 50_000, arrears_cents: 20_000, amount_cents: 50_000, order_pct: null, percent_of_gross: null };
  assert.deepEqual(
    computeRestoredBalances(legacySupport, { code: 'GARN_SUPPORT', requested_cents: 62_000, applied_cents: 42_000, arrears_added_cents: 20_000, prior_arrears_cents: null }),
    { ytdCents: 8_000, lifetimeCents: 8_000, arrearsCents: 12_000 },
  );
});

/* ── approve-then-void round-trip proof ──────────────────────────────────── */

test('approve-then-void leaves every garnishment election balance (YTD, lifetime, arrears) exactly where it began', async () => {
  const pool = makeStatefulPool();
  const snapshot = () => pool.state.elections.map((e) => ({
    id: e.election_id, ytd: e.ytd_cents, lifetime: e.lifetime_cents, arrears: e.arrears_cents,
  }));
  const initial = snapshot();

  const approved = await call(pool, 'post', '/runs/:id/approve', { ...AUTHED, params: { id: 'run-1' }, body: { confirm: true } });
  assert.equal(approved.statusCode, 200, JSON.stringify(approved.body));
  const afterApprove = snapshot();
  assert.ok(afterApprove[0].ytd > initial[0].ytd, 'support YTD moved on approval');
  assert.ok(afterApprove[0].lifetime > initial[0].lifetime, 'support lifetime moved on approval');
  assert.notEqual(afterApprove[0].arrears, initial[0].arrears, 'support arrears moved when capped by CCPA ceiling');
  assert.ok(afterApprove[1].ytd > initial[1].ytd, 'levy YTD moved on approval');
  assert.ok(afterApprove[1].lifetime > initial[1].lifetime, 'levy lifetime moved on approval');

  // Remittance lists both orders with payee and case number while run is paid.
  const remitPaid = await call(pool, 'get', '/reports/garnishment-remittance', {
    ...AUTHED, query: { from: '2026-06-01', to: '2026-06-30' },
  });
  assert.equal(remitPaid.statusCode, 200);
  assert.equal(remitPaid.body.items.length, 2);
  assert.equal(remitPaid.body.totalsByOrder.length, 2);
  assert.deepEqual(remitPaid.body.items.map((x) => [x.payDate, x.payee, x.caseNumber]), [
    ['2026-06-19', 'Florida SDU', 'FL-2026-88412'],
    ['2026-06-19', 'IRS Cincinnati', '668W-2026-901'],
  ]);
  assert.equal(remitPaid.body.totalWithheldCents, remitPaid.body.items.reduce((s, x) => s + x.withheldCents, 0));

  // Void the paid run: every election balance returns to its exact starting cent.
  const voided = await call(pool, 'post', '/runs/:id/void', {
    ...AUTHED, params: { id: 'run-1' }, body: { confirm: true, note: 'Wrong pay rate' },
  });
  assert.equal(voided.statusCode, 200, JSON.stringify(voided.body));
  assert.equal(voided.body.balancesRolledBack, 2);
  assert.deepEqual(snapshot(), initial, 'approve-then-void must leave every election balance where it began');

  // Void deduction rows were recorded as exact negatives on the void run.
  const voidDeds = pool.state.lineDeductions.filter((d) => d.run_id === voided.body.run.run_id);
  assert.equal(voidDeds.length, 2);
  const origDeds = pool.state.lineDeductions.filter((d) => d.run_id === 'run-1');
  assert.equal(origDeds.reduce((s, d) => s + d.applied_cents, 0) + voidDeds.reduce((s, d) => s + d.applied_cents, 0), 0);
  assert.equal(pool.state.audits.filter((a) => a.action === 'void-rollback').length, 2, 'each balance rollback is audited');

  // Duplicate void is refused 409 and never rolls back balances a second time.
  const dup = await call(pool, 'post', '/runs/:id/void', { ...AUTHED, params: { id: 'run-1' }, body: { confirm: true } });
  assert.equal(dup.statusCode, 409);
  assert.equal(dup.body.error, 'already_voided');
  assert.deepEqual(snapshot(), initial, 'duplicate void must not touch balances');

  // Remittance excludes the voided run by default, and surfaces it cleanly when includeVoided=true.
  const remitAfter = await call(pool, 'get', '/reports/garnishment-remittance', {
    ...AUTHED, query: { from: '2026-06-01', to: '2026-06-30' },
  });
  assert.equal(remitAfter.statusCode, 200);
  assert.deepEqual(remitAfter.body.items, []);
  assert.equal(remitAfter.body.totalWithheldCents, 0);

  const remitWithVoid = await call(pool, 'get', '/reports/garnishment-remittance', {
    ...AUTHED, query: { from: '2026-06-01', to: '2026-06-30', includeVoided: 'true' },
  });
  assert.equal(remitWithVoid.statusCode, 200);
  assert.equal(remitWithVoid.body.items.length, 2);
  assert.equal(remitWithVoid.body.voidedCount, 2);
  assert.equal(remitWithVoid.body.totalWithheldCents, 0, 'voided lines never enter the remittable total');
  assert.ok(remitWithVoid.body.items.every((x) => x.voided === true && x.remittableCents === 0));
});

/* ── remittance clean-tenant, auth, isolation & order edit ───────────────── */

test('garnishment remittance refuses unauthenticated calls with 401 before querying and answers clean-tenant empty output', async () => {
  const pool = makeStatefulPool();
  const unauth = await call(pool, 'get', '/reports/garnishment-remittance', { query: { from: '2026-01-01', to: '2026-12-31' } });
  assert.equal(unauth.statusCode, 401);
  assert.equal(pool.state.calls.length, 0, '401 must return before any query');

  const empty = await call(pool, 'get', '/reports/garnishment-remittance', {
    oidc: { user: { sub: 'clean-company-sub' } },
    query: { from: '2026-01-01', to: '2026-12-31' },
  });
  assert.equal(empty.statusCode, 200);
  assert.deepEqual(empty.body.items, []);
  assert.deepEqual(empty.body.totalsByOrder, []);
  assert.equal(empty.body.totalWithheldCents, 0);
  assert.equal(empty.body.remittableCount, 0);
  assert.match(empty.body.note, /Open Swarm does not transmit funds/);
  const sqlCall = pool.state.calls.find((c) => /voided_by_run_id/.test(c.sql));
  assert.match(sqlCall.sql, /d\.user_sub = \$1/, 'remittance query must be owner-scoped');
});

test('buildGarnishmentRemittance aggregates multi-payday orders and flags missing payee or case number', () => {
  const report = buildGarnishmentRemittance([
    {
      run_id: 'r1', employee_id: 'e1', first_name: 'Ana', last_name: 'Cruz', election_id: 'el-1',
      code: 'GARN_SUPPORT', requested_cents: 25_000, applied_cents: 25_000, arrears_added_cents: 0,
      pay_date: '2026-07-03', period_start: '2026-06-15', period_end: '2026-06-28',
      payee: 'State Disbursement Unit', case_number: 'CASE-44', order_amount_cents: 25_000,
      order_ytd_cents: 50_000, order_lifetime_cents: 50_000, order_arrears_cents: 0, voided_by_run_id: null,
    },
    {
      run_id: 'r2', employee_id: 'e1', first_name: 'Ana', last_name: 'Cruz', election_id: 'el-1',
      code: 'GARN_SUPPORT', requested_cents: 25_000, applied_cents: 25_000, arrears_added_cents: 0,
      pay_date: '2026-07-17', period_start: '2026-06-29', period_end: '2026-07-12',
      payee: 'State Disbursement Unit', case_number: 'CASE-44', order_amount_cents: 25_000,
      order_ytd_cents: 50_000, order_lifetime_cents: 50_000, order_arrears_cents: 0, voided_by_run_id: null,
    },
    {
      run_id: 'r2', employee_id: 'e2', first_name: 'Ben', last_name: 'Ng', election_id: 'el-2',
      code: 'GARN_CREDITOR', requested_cents: 10_000, applied_cents: 10_000, arrears_added_cents: 0,
      pay_date: '2026-07-17', period_start: '2026-06-29', period_end: '2026-07-12',
      payee: '', case_number: '', order_amount_cents: 10_000,
      order_ytd_cents: 10_000, order_lifetime_cents: 10_000, order_arrears_cents: 0, voided_by_run_id: null,
    },
  ], { from: '2026-07-01', to: '2026-07-31' });
  assert.equal(report.totalWithheldCents, 60_000);
  assert.equal(report.totalsByOrder.length, 2);
  const support = report.totalsByOrder.find((o) => o.electionId === 'el-1');
  assert.equal(support.paymentCount, 2);
  assert.equal(support.totalWithheldCents, 50_000);
  assert.deepEqual(support.payDates, ['2026-07-03', '2026-07-17']);
  assert.deepEqual(support.missingRemittanceInfo, []);
  const creditor = report.totalsByOrder.find((o) => o.electionId === 'el-2');
  assert.deepEqual(creditor.missingRemittanceInfo, ['payee', 'case number']);
});

test('PUT /employees/:id/deductions/:electionId/order persists updated payee and caseNumber when supplied', async () => {
  const captured = [];
  const before = { election_id: 'el-7', employee_id: 'emp-1', user_sub: SUB, code: 'GARN_CREDITOR', payee: 'Old Court', case_number: 'OLD-1' };
  const pool = {
    async query(sql, params) {
      captured.push({ sql: String(sql), params });
      if (/SELECT \* FROM payroll_deduction_elections WHERE election_id/.test(sql)) return { rows: [before], rowCount: 1 };
      if (/UPDATE payroll_deduction_elections/.test(sql)) return { rows: [{ ...before, payee: params[12], case_number: params[13] }], rowCount: 1 };
      return { rows: [], rowCount: 0 };
    },
  };
  const res = await call(pool, 'put', '/employees/:id/deductions/:electionId/order', {
    ...AUTHED, params: { id: 'emp-1', electionId: 'el-7' },
    body: { amountCents: 12_000, servedOn: '2026-03-01', priorityRank: 1, payee: 'County Clerk', caseNumber: 'CV-2026-55' },
  });
  assert.equal(res.statusCode, 200);
  const upd = captured.find((c) => /UPDATE payroll_deduction_elections/.test(c.sql));
  assert.equal(upd.params[12], 'County Clerk');
  assert.equal(upd.params[13], 'CV-2026-55');
});
