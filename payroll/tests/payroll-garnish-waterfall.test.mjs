
import test from 'node:test';
import assert from 'node:assert/strict';
import Module from 'node:module';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROUTES_DIR = path.resolve(__dirname, '../routes');
const require = createRequire(import.meta.url);

function loadPayrollModules() {
  const orig = Module._load;
  Module._load = function load(req, parent, isMain) {
    if (req === '@/shared/logger') return { createChildLogger: () => ({ debug() {}, info() {}, warn() {}, error() {} }) };
    if (req === '@/shared/services/database') return { isNativeAppDb: () => true, buildOwnerRlsPolicyStatements: () => [], runRuntimeSchemaBootstrap: async () => {} };
    if (req === '@/shared/services/vault') return { encryptValue: async (v) => `enc:${v}`, decryptValue: async (v) => String(v).replace(/^enc:/, '') };
    if (req === '@/features/personal-data') return { sealSensitiveValue: async (v) => `seal:${v}`, openSensitiveValue: async (v) => String(v).replace(/^seal:/, '') };
    if (req === '@/shared/security/explicit-write-confirmation') {
      return {
        hasExplicitWriteConfirmation: (body) => body?.confirm === true,
        confirmationRequiredPayload: (action) => ({ error: 'confirmation_required', action }),
      };
    }
    if (req === 'express') {
      return {
        Router() {
          const routes = [];
          const r = { routes };
          for (const m of ['get', 'post', 'put', 'patch', 'delete', 'use']) {
            r[m] = (p, ...fns) => { routes.push({ method: m, path: p, fns }); };
          }
          return r;
        },
      };
    }
    return orig.call(this, req, parent, isMain);
  };
  try {
    return {
      waterfall: require(path.join(ROUTES_DIR, 'payroll-garnish-waterfall.js')),
      routes: require(path.join(ROUTES_DIR, 'payroll-routes.js')),
      selfService: require(path.join(ROUTES_DIR, 'payroll-self-service.js')),
    };
  } finally {
    Module._load = orig;
  }
}

const { waterfall, routes, selfService } = loadPayrollModules();
const { explainGarnishmentWaterfall, formatStubGarnishments } = waterfall;

const AUTHED = { oidc: { isAuthenticated: () => true, user: { sub: 'employer-sub-1' } } };

function makePool(handler) {
  const calls = [];
  return {
    calls,
    async query(sql, params = []) {
      calls.push({ sql: String(sql), params });
      return handler(String(sql), params);
    },
    async connect() {
      return {
        query: (sql, params) => this.query(sql, params),
        release() {},
      };
    },
  };
}

async function callRoute(pool, method, routePath, reqExtra = {}) {
  const router = routes.createPayrollRoutes({ pool, appPackageDir: path.resolve(__dirname, '..') });
  const hit = router.routes.find((r) => r.method === method && r.path === routePath);
  assert.ok(hit, `expected ${method.toUpperCase()} ${routePath}`);
  const req = { method: method.toUpperCase(), path: routePath, params: {}, query: {}, body: {}, ...reqExtra };
  const res = {
    statusCode: 200,
    headers: {},
    body: undefined,
    setHeader(k, v) { this.headers[k.toLowerCase()] = v; return this; },
    set(k, v) { this.headers[String(k).toLowerCase()] = v; return this; },
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
    send(b) { this.body = b; return this; },
  };
  let idx = 0;
  async function next() {
    const fn = hit.fns[idx++];
    if (fn) await fn(req, res, next);
  }
  await next();
  return res;
}

test('explainGarnishmentWaterfall enforces cumulative 29 CFR 870.11 & 31 CFR 285.11(i) caps across support + student loan + creditor writ', () => {
  // Biweekly disposable earnings = $2,000.00, health = $200.00 -> disposable pay = $1,800.00.
  // Ordinary 25% cap = $500.00 (30x $7.25 x 2 = $435.00 floor -> excess $1,565.00, min is $500.00).
  // Step 1: Child Support (50% cap = $1,000) asks $350 -> takes $350 (cumulative $350).
  // Step 2: Federal Agency Student Loan AWG (rank #1) asks $270 (15% of $1,800) ->
  //   capped by 25% of disposable pay ($450) minus prior support ($350) = $100! Shortfall $170.
  // Step 3: Ordinary Creditor Writ (rank #2) asks $300 ->
  //   capped by 25% of disposable earnings ($500) minus prior ($450) = $50! Shortfall $250.
  const out = explainGarnishmentWaterfall([
    { electionId: 'e-cred', code: 'GARN_CREDITOR', label: 'Creditor garnishment', payee: 'Apex Collections', caseNumber: 'CW-9', amountCents: 30_000, servedOn: '2026-02-01', priorityRank: 2 },
    { electionId: 'e-stu', code: 'GARN_STUDENT', label: 'Federal agency wage garnishment', payee: 'US Dept of Ed', caseNumber: 'AWG-7', amountCents: 0, orderPct: 15, servedOn: '2026-01-15', priorityRank: 1 },
    { electionId: 'e-sup', code: 'GARN_SUPPORT', label: 'Child / spousal support', payee: 'FL SDU', caseNumber: 'CS-1', amountCents: 35_000, supportCcpaPct: 50, servedOn: '2025-11-01', enteredOn: '2025-10-15' },
  ], {
    payDate: '2026-06-12', periodsPerYear: 26, federalMinWageCents: 725,
    disposableCents: 200_000, healthPremiumCents: 20_000, cashCents: 180_000, voluntaryPostTaxCents: 0,
  });

  assert.equal(out.readyToApprove, true);
  assert.equal(out.protectedFloorCents, 43_500);
  assert.equal(out.ordinary25CapCents, 50_000);
  assert.equal(out.disposablePayCents, 180_000);
  assert.equal(out.steps.length, 3);
  assert.deepEqual(out.steps.map((s) => s.code), ['GARN_SUPPORT', 'GARN_STUDENT', 'GARN_CREDITOR']);
  assert.equal(out.steps[0].appliedCents, 35_000);
  assert.equal(out.steps[0].capped, false);
  assert.equal(out.steps[1].appliedCents, 10_000);
  assert.equal(out.steps[1].shortfallCents, 17_000);
  assert.equal(out.steps[1].capped, true);
  assert.equal(out.steps[2].appliedCents, 5_000);
  assert.equal(out.steps[2].shortfallCents, 25_000);
  assert.equal(out.steps[2].capped, true);
  assert.equal(out.totalWithheldCents, 50_000);
  assert.equal(out.totalShortfallCents, 42_000);
});

test('explainGarnishmentWaterfall applies 26 U.S.C. 6334(a)(8) pre-levy vs post-levy support ordering and Pub 1494 exempt amount', () => {
  // Single, 0 dependents, biweekly 2026 Pub 1494 exempt = $619.23 (61,923 cents).
  const ctx = {
    payDate: '2026-06-12', periodsPerYear: 26, federalMinWageCents: 725,
    disposableCents: 200_000, healthPremiumCents: 0, cashCents: 180_000, voluntaryPostTaxCents: 0,
  };
  const preLevy = explainGarnishmentWaterfall([
    { electionId: 'levy', code: 'GARN_LEVY', label: 'Federal tax levy', payee: 'IRS', caseNumber: '668W-1', amountCents: 500_000, servedOn: '2026-03-01', levy: { filingStatus: 'single', dependents: 0, additionalStandardDeductions: 0, balanceCents: 500_000 } },
    { electionId: 'sup-pre', code: 'GARN_SUPPORT', label: 'Child / spousal support', payee: 'FL SDU', caseNumber: 'CS-PRE', amountCents: 40_000, supportCcpaPct: 50, servedOn: '2026-01-10', enteredOn: '2025-12-01' },
  ], ctx);
  assert.equal(preLevy.readyToApprove, true);
  assert.equal(preLevy.levyExemptCents, 61_923);
  assert.deepEqual(preLevy.steps.map((s) => s.code), ['GARN_SUPPORT', 'GARN_LEVY']);
  assert.match(preLevy.steps[0].priorityRule, /Pre-levy support/);
  assert.equal(preLevy.steps[0].appliedCents, 40_000);
  // Take-home after pre-levy support = 180,000 - 40,000 = 140,000; above 61,923 exempt = 78,077.
  assert.equal(preLevy.steps[1].appliedCents, 78_077);

  const postLevy = explainGarnishmentWaterfall([
    { electionId: 'levy', code: 'GARN_LEVY', label: 'Federal tax levy', payee: 'IRS', caseNumber: '668W-2', amountCents: 80_000, servedOn: '2026-03-01', levy: { filingStatus: 'single', dependents: 0, additionalStandardDeductions: 0, balanceCents: 80_000 } },
    { electionId: 'sup-post', code: 'GARN_SUPPORT', label: 'Child / spousal support', payee: 'FL SDU', caseNumber: 'CS-POST', amountCents: 40_000, supportCcpaPct: 50, servedOn: '2026-04-05', enteredOn: '2026-04-01' },
  ], ctx);
  assert.equal(postLevy.readyToApprove, true);
  assert.deepEqual(postLevy.steps.map((s) => s.code), ['GARN_LEVY', 'GARN_SUPPORT']);
  assert.equal(postLevy.steps[0].appliedCents, 80_000);
  // Support 50% cap = 100,000 minus 80,000 prior levy = 20,000 remaining room!
  assert.equal(postLevy.steps[1].appliedCents, 20_000);
  assert.equal(postLevy.steps[1].shortfallCents, 20_000);
});

test('explainGarnishmentWaterfall surfaces 409 approval refusals and handles empty clean-employee state', () => {
  const ctx = {
    payDate: '2026-06-12', periodsPerYear: 26, federalMinWageCents: 725,
    disposableCents: 150_000, healthPremiumCents: 0, cashCents: 150_000, voluntaryPostTaxCents: 0,
  };
  const empty = explainGarnishmentWaterfall([], ctx);
  assert.equal(empty.orderCount, 0);
  assert.equal(empty.totalWithheldCents, 0);
  assert.equal(empty.readyToApprove, true);
  assert.deepEqual(empty.steps, []);

  const unranked = explainGarnishmentWaterfall([
    { electionId: 'a', code: 'GARN_STUDENT', label: 'AWG', amountCents: 10_000, servedOn: '2026-02-01' },
    { electionId: 'b', code: 'GARN_CREDITOR', label: 'Writ', amountCents: 10_000, servedOn: '2026-02-02' },
  ], ctx);
  assert.equal(unranked.readyToApprove, false);
  assert.match(unranked.refusals[0], /29 CFR 870\.1\(a\)/);

  const squeezedSupport = explainGarnishmentWaterfall([
    { electionId: 's1', code: 'GARN_SUPPORT', label: 'Support A', amountCents: 60_000, supportCcpaPct: 50, servedOn: '2026-01-01', enteredOn: '2026-01-01' },
    { electionId: 's2', code: 'GARN_SUPPORT', label: 'Support B', amountCents: 60_000, supportCcpaPct: 50, servedOn: '2026-01-02', enteredOn: '2026-01-02' },
  ], ctx);
  assert.equal(squeezedSupport.readyToApprove, false);
  assert.match(squeezedSupport.refusals[0], /42 U\.S\.C\. 666\(b\)\(6\)\(A\)\(i\)\(IV\)/);
});

test('POST /employees/:id/orders/preview, GET /stub, GET /runs/:id, and self-service stubs expose itemized garnishments cleanly', async () => {
  const empRow = {
    employee_id: 'emp-1', first_name: 'Maya', last_name: 'Rivera', comp_type: 'salary',
    annual_salary_cents: 7_800_000, filing_status: 'single', state_code: 'FL', status: 'active',
  };
  const electionRows = [
    { election_id: 'el-1', code: 'GARN_SUPPORT', amount_cents: 45_000, support_ccpa_pct: 50, served_on: '2025-11-01', entered_on: '2025-10-15', payee: 'FL SDU', case_number: 'FL-2026-01', arrears_cents: 0, ytd_cents: 0, lifetime_cents: 0 },
    { election_id: 'el-2', code: 'GARN_CREDITOR', amount_cents: 30_000, served_on: '2026-02-01', priority_rank: 1, payee: 'Harbor Debt LLC', case_number: 'CW-442', arrears_cents: 0, ytd_cents: 0, lifetime_cents: 0 },
  ];
  const lineDeductionRows = [
    { deduction_id: 'd-1', employee_id: 'emp-1', election_id: 'el-1', code: 'GARN_SUPPORT', requested_cents: 45_000, applied_cents: 45_000, arrears_added_cents: 0, payee: 'FL SDU', case_number: 'FL-2026-01', priority_rank: null },
    { deduction_id: 'd-2', employee_id: 'emp-1', election_id: 'el-2', code: 'GARN_CREDITOR', requested_cents: 30_000, applied_cents: 5_000, arrears_added_cents: 25_000, payee: 'Harbor Debt LLC', case_number: 'CW-442', priority_rank: 1 },
  ];

  const pool = makePool((sql, params) => {
    if (sql.includes('payroll_self_service_grants') && sql.includes('has_company')) {
      return { rows: [{ has_company: params[0] === 'employer-sub-1', has_grant: params[0] === 'emp-only-sub' }] };
    }
    if (sql.includes('FROM payroll_employees') && sql.includes('employee_id')) return { rows: params.includes('emp-1') ? [empRow] : [] };
    if (sql.includes('FROM payroll_companies')) return { rows: [{ company_name: 'Emerald Payroll', pay_frequency: 'biweekly', state_code: 'FL' }] };
    if (sql.includes('FROM payroll_deduction_elections')) return { rows: electionRows };
    if (sql.includes('FROM payroll_runs') && sql.includes('corrects_run_id')) return { rows: [] };
    if (sql.includes('FROM payroll_runs')) return { rows: [{ run_id: 'r1', status: 'paid', kind: 'regular', period_start: '2026-06-01', period_end: '2026-06-14', pay_date: '2026-06-19' }] };
    if (sql.includes('FROM payroll_run_lines') && sql.includes('SUM(l.gross_cents)')) return { rows: [{ gross: 300_000, fit: 35_000, ss: 18_600, medicare: 4_350, state: 0, pretax: 0, posttax: 50_000, net: 192_050 }] };
    if (sql.includes('FROM payroll_run_lines')) return { rows: [{ employee_id: 'emp-1', first_name: 'Maya', last_name: 'Rivera', comp_type: 'salary', gross_cents: 300_000, fit_cents: 35_000, ss_cents: 18_600, medicare_cents: 4_350, addl_medicare_cents: 0, state_cents: 0, local_tax_cents: 1_500, local_tax_breakdown: [{ code: 'WA_CARES', amountCents: 1_500 }], posttax_cents: 50_000, net_cents: 190_550, computed: { disposableEarningsCents: 240_550, garnishmentCents: 50_000 } }] };
    if (sql.includes('FROM payroll_line_deductions')) return { rows: lineDeductionRows };
    return { rows: [] };
  });

  // 1. Preview with explicit disposable override
  const prev = await callRoute(pool, 'post', '/employees/:id/orders/preview', {
    ...AUTHED, params: { id: 'emp-1' }, body: { payDate: '2026-06-19', disposableCents: 200_000 },
  });
  assert.equal(prev.statusCode, 200);
  assert.equal(prev.body.source, 'override');
  assert.equal(prev.body.waterfall.steps.length, 2);
  assert.equal(prev.body.waterfall.steps[0].appliedCents, 45_000);
  assert.equal(prev.body.waterfall.steps[1].appliedCents, 5_000);
  assert.equal(prev.body.waterfall.steps[1].shortfallCents, 25_000);

  // 2. Preview with auto employee default check
  const autoPrev = await callRoute(pool, 'post', '/employees/:id/orders/preview', {
    ...AUTHED, params: { id: 'emp-1' }, body: { payDate: '2026-06-19' },
  });
  assert.equal(autoPrev.statusCode, 200);
  assert.equal(autoPrev.body.source, 'employee_default');
  assert.ok(autoPrev.body.waterfall.disposableEarningsCents > 200_000);

  // 3. Pure self-service account refused 403 on employer preview route
  const blocked = await callRoute(pool, 'post', '/employees/:id/orders/preview', {
    oidc: { isAuthenticated: () => true, user: { sub: 'emp-only-sub' } },
    params: { id: 'emp-1' }, body: { payDate: '2026-06-19' },
  });
  assert.equal(blocked.statusCode, 403);
  assert.equal(blocked.body.error, 'employee_self_service_only');

  // 4. GET /stub returns itemized garnishments + local tax + disposable earnings
  const stub = await callRoute(pool, 'get', '/stub/:runId/:employeeId', {
    ...AUTHED, params: { runId: 'r1', employeeId: 'emp-1' },
  });
  assert.equal(stub.statusCode, 200);
  assert.equal(stub.body.garnishments.length, 2);
  assert.equal(stub.body.garnishmentTotalCents, 50_000);
  assert.equal(stub.body.localTaxCents, 1_500);
  assert.equal(stub.body.garnishments[1].arrearsAddedCents, 25_000);
  assert.equal(stub.body.garnishments[1].capped, true);

  // 5. GET /runs/:id returns per-line garnishmentOrders + garnishmentSummary
  const runRes = await callRoute(pool, 'get', '/runs/:id', { ...AUTHED, params: { id: 'r1' } });
  assert.equal(runRes.statusCode, 200);
  assert.equal(runRes.body.lines[0].garnishmentOrders.length, 2);
  assert.equal(runRes.body.garnishmentSummary.totalAppliedCents, 50_000);
  assert.equal(runRes.body.garnishmentSummary.totalArrearsAddedCents, 25_000);

  // 6. Self-service stub snapshot carries secret-free itemized garnishments
  const formatted = formatStubGarnishments(lineDeductionRows);
  const snap = selfService.buildSafeStubSnapshot(
    { name: 'Emerald Payroll' }, empRow,
    { run_id: 'r1', kind: 'regular', period_start: '2026-06-01', period_end: '2026-06-14', pay_date: '2026-06-19' },
    { gross_cents: 300_000, net_cents: 190_550, posttax_cents: 50_000 },
    { gross: 300_000, fit: 35_000, ss: 18_600, medicare: 4_350, state: 0, pretax: 0, posttax: 50_000, net: 190_550 },
    false,
    formatted.items,
  );
  assert.equal(snap.line.garnishments.length, 2);
  assert.equal(snap.line.garnishmentCents, 50_000);
});
