import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../..');
const require = createRequire(import.meta.url);
const Module = require('node:module');
const toolchainRequire = createRequire(path.resolve(repoRoot, 'scripts/toolchain/package.json'));
const express = toolchainRequire('express');

const STUBS = {
  '@/shared/logger': { createChildLogger: () => ({ error() {}, warn() {}, info() {}, debug() {} }) },
  '@/shared/services/database': { buildOwnerRlsPolicyStatements: () => [], runRuntimeSchemaBootstrap: async () => {} },
  '@/features/personal-data': {
    isEncrypted: (v) => typeof v === 'string' && v.startsWith('enc:'),
    encryptField: async (_sub, v) => (v == null ? null : `enc:${v}`),
    decryptField: async (_sub, v) => (typeof v === 'string' && v.startsWith('enc:') ? v.slice(4) : v),
  },
  '@/shared/security/explicit-write-confirmation': {
    hasExplicitWriteConfirmation: (b) => !!b && typeof b === 'object' && b.confirm === true,
    confirmationRequiredPayload: (guard, action) => ({ error: 'confirmation_required', guard, message: `${action} requires confirm: true.` }),
  },
};
const origLoad = Module._load;
Module._load = function (r, ...rest) {
  if (Object.prototype.hasOwnProperty.call(STUBS, r)) return STUBS[r];
  if (r === 'express') return express;
  return origLoad.call(this, r, ...rest);
};
const costs = require('../routes/payroll-employer-costs.js');
const { createPayrollRoutes } = require('../routes/payroll-routes.js');
Module._load = origLoad;

test('computeEmployer401kMatch matches exact IRS Safe Harbor two-tier formula (26 U.S.C. 401(k)(12)(B))', () => {
  const safeHarbor = { matchTier1Pct: 100, matchTier1CapPct: 3, matchTier2Pct: 50, matchTier2CapPct: 2 };
  // $4,000 gross, 6% deferral ($240): 100% of first 3% ($120) + 50% of next 2% ($40) = $160.00!
  assert.equal(costs.computeEmployer401kMatch(400_000, 24_000, safeHarbor), 16_000);
  // 4% deferral ($160): $120 + 50% of $40 ($20) = $140.00!
  assert.equal(costs.computeEmployer401kMatch(400_000, 16_000, safeHarbor), 14_000);
  // 2% deferral ($80): 100% of $80 = $80.00!
  assert.equal(costs.computeEmployer401kMatch(400_000, 8_000, safeHarbor), 8_000);
  // 0% deferral -> $0.00
  assert.equal(costs.computeEmployer401kMatch(400_000, 0, safeHarbor), 0);
});

test('computeWorkersCompPremium applies NCCI Rule 2-C-2 OT-premium exclusion and experience mod', () => {
  // $4,000 gross with $200 OT half-time premium -> $3,800 subject remuneration * $2.00/$100 * 1.000 = $76.00
  const excl = costs.computeWorkersCompPremium(400_000, 20_000, { wcRatePer100Cents: 200, wcExpModThousandths: 1000, wcExcludeOtPremium: true });
  assert.deepEqual(excl, { remunerationCents: 380_000, manualPremiumCents: 7_600, premiumCents: 7_600 });

  // With 0.900 experience mod and OT included -> $4,000 * $2.00/$100 = $80.00 manual * 0.900 = $72.00
  const incl = costs.computeWorkersCompPremium(400_000, 20_000, { wcRatePer100Cents: 200, wcExpModThousandths: 900, wcExcludeOtPremium: false });
  assert.deepEqual(incl, { remunerationCents: 400_000, manualPremiumCents: 8_000, premiumCents: 7_200 });
});

test('buildEmployerBenefitsReport produces empty-and-correct output on clean company and exact rollups across all three plan kinds', () => {
  const empty = costs.buildEmployerBenefitsReport(2026, [], []);
  assert.equal(empty.summary.planCount, 0);
  assert.equal(empty.summary.totalEmployerBenefitsCents, 0);
  assert.deepEqual(empty.employees, []);
  assert.deepEqual(empty.workersCompByClass, []);

  const plans = [
    { planId: 'p1', employeeId: 'e1', employeeName: 'Elena Vega', planKind: 'k401_match', planName: 'Safe Harbor', classCode: '', matchTier1Pct: 100, matchTier1CapPct: 3, matchTier2Pct: 50, matchTier2CapPct: 2, employerPremiumCents: 0, wcRatePer100Cents: 0, wcExpModThousandths: 1000, wcExcludeOtPremium: true, active: true },
    { planId: 'p2', employeeId: 'e1', employeeName: 'Elena Vega', planKind: 'benefit_premium', planName: 'Employer Medical', classCode: 'MED', matchTier1Pct: 0, matchTier1CapPct: 0, matchTier2Pct: 0, matchTier2CapPct: 0, employerPremiumCents: 25_000, wcRatePer100Cents: 0, wcExpModThousandths: 1000, wcExcludeOtPremium: true, active: true },
    { planId: 'p3', employeeId: 'e1', employeeName: 'Elena Vega', planKind: 'workers_comp', planName: 'Clerical 8810', classCode: '8810', matchTier1Pct: 0, matchTier1CapPct: 0, matchTier2Pct: 0, matchTier2CapPct: 0, employerPremiumCents: 0, wcRatePer100Cents: 200, wcExpModThousandths: 1000, wcExcludeOtPremium: true, active: true },
  ];
  const lines = [
    { runId: 'r1', payDate: '2026-01-15', employeeId: 'e1', employeeName: 'Elena Vega', grossCents: 400_000, deferralCents: 24_000, otPremiumCents: 20_000 },
    { runId: 'r2', payDate: '2026-01-29', employeeId: 'e1', employeeName: 'Elena Vega', grossCents: 400_000, deferralCents: 24_000, otPremiumCents: 0 },
  ];
  const rep = costs.buildEmployerBenefitsReport(2026, plans, lines);
  assert.equal(rep.summary.totalK401MatchCents, 32_000);
  assert.equal(rep.summary.totalEmployerPremiumCents, 50_000);
  assert.equal(rep.summary.totalWcRemunerationCents, 780_000);
  assert.equal(rep.summary.totalWorkersCompCents, 15_600);
  assert.equal(rep.summary.totalEmployerBenefitsCents, 97_600);
  assert.equal(rep.workersCompByClass.length, 1);
  assert.equal(rep.workersCompByClass[0].classCode, '8810');
});

test('compiled HTTP routes enforce 401/428 before DB access, refuse 1099 contractors, and round-trip save/report/delete', async (t) => {
  const plans = [];
  const employees = [
    { employee_id: 'emp-w2', user_sub: 'owner-1', first_name: 'Elena', last_name: 'Vega', worker_type: 'w2' },
    { employee_id: 'emp-1099', user_sub: 'owner-1', first_name: 'Marcus', last_name: 'Chen', worker_type: '1099' },
  ];
  const lines = [
    { run_id: 'r1', pay_date: '2026-01-15', employee_id: 'emp-w2', employee_name: 'Elena Vega', gross_cents: 400_000, deferral_cents: 24_000, qualified_ot_cents: 20_000 },
  ];
  let dbCalls = 0;
  const pool = {
    async query(rawSql, params = []) {
      dbCalls++;
      const sql = String(rawSql).replace(/\s+/g, ' ').trim();
      if (/FROM payroll_employees WHERE user_sub = \$1 AND employee_id = \$2/.test(sql)) {
        const hit = employees.find((e) => e.user_sub === params[0] && e.employee_id === params[1]);
        return { rows: hit ? [{ ...hit }] : [] };
      }
      if (/FROM payroll_employer_benefit_plans p JOIN/.test(sql)) {
        return { rows: plans.filter((p) => p.user_sub === params[0]).map((p) => ({ ...p, employee_name: 'Elena Vega' })) };
      }
      if (/^SELECT .* FROM payroll_employer_benefit_plans WHERE user_sub = \$1 AND plan_id = \$2/.test(sql)) {
        const hit = plans.find((p) => p.user_sub === params[0] && p.plan_id === params[1]);
        return { rows: hit ? [{ ...hit }] : [] };
      }
      if (/^INSERT INTO payroll_employer_benefit_plans/.test(sql)) {
        plans.push({
          plan_id: params[0], user_sub: params[1], employee_id: params[2], plan_kind: params[3], plan_name: params[4],
          class_code: params[5], match_tier1_pct: params[6], match_tier1_cap_pct: params[7], match_tier2_pct: params[8],
          match_tier2_cap_pct: params[9], employer_premium_cents: params[10], wc_rate_per_100_cents: params[11],
          wc_exp_mod_thousandths: params[12], wc_exclude_ot_premium: params[13], active: true,
        });
        return { rows: [], rowCount: 1 };
      }
      if (/^DELETE FROM payroll_employer_benefit_plans/.test(sql)) {
        const idx = plans.findIndex((p) => p.user_sub === params[0] && p.plan_id === params[1]);
        if (idx >= 0) plans.splice(idx, 1);
        return { rows: [], rowCount: idx >= 0 ? 1 : 0 };
      }
      if (/FROM payroll_run_lines l JOIN payroll_runs/.test(sql)) return { rows: lines };
      return { rows: [], rowCount: 0 };
    },
  };
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { if (req.headers['x-test-auth'] !== 'none') req.oidc = { user: { sub: 'owner-1' } }; next(); });
  app.use('/api/payroll', createPayrollRoutes({ pool, appPackageDir: path.resolve(__dirname, '..') }));
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => server.close(r)));
  const base = `http://127.0.0.1:${server.address().port}/api/payroll`;
  const req = async (p, method = 'GET', body = undefined, headers = {}) => {
    const res = await fetch(`${base}${p}`, { method, headers: { 'content-type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, body: await res.json() };
  };

  assert.equal((await req('/reports/employer-benefits', 'GET', undefined, { 'x-test-auth': 'none' })).status, 401);
  const callsBefore428 = dbCalls;
  assert.equal((await req('/employer-benefits/plans', 'POST', { employeeId: 'emp-w2', planKind: 'k401_match' })).status, 428);
  assert.equal((await req('/employer-benefits/plans/no-such-id', 'DELETE', {})).status, 428);
  assert.equal(dbCalls, callsBefore428, '428 refuses BEFORE any pool query');

  // 1099 contractor refused
  assert.equal((await req('/employer-benefits/plans', 'POST', { confirm: true, employeeId: 'emp-1099', planKind: 'k401_match' })).status, 400);

  // Create all 3 plan kinds -> report calculates exact totals -> delete cleans up
  const p1 = await req('/employer-benefits/plans', 'POST', { confirm: true, employeeId: 'emp-w2', planKind: 'k401_match', planName: 'Safe Harbor' });
  const p2 = await req('/employer-benefits/plans', 'POST', { confirm: true, employeeId: 'emp-w2', planKind: 'benefit_premium', planName: 'Medical', classCode: 'MED', employerPremiumCents: 25_000 });
  const p3 = await req('/employer-benefits/plans', 'POST', { confirm: true, employeeId: 'emp-w2', planKind: 'workers_comp', planName: 'Clerical', classCode: '8810', wcRatePer100: 2.0, wcExpMod: 1.0, wcExcludeOtPremium: true });
  assert.equal(p1.status, 201); assert.equal(p2.status, 201); assert.equal(p3.status, 201);

  const rep = await req('/reports/employer-benefits?year=2026');
  assert.equal(rep.status, 200);
  assert.equal(rep.body.summary.totalK401MatchCents, 16_000);
  assert.equal(rep.body.summary.totalEmployerPremiumCents, 25_000);
  assert.equal(rep.body.summary.totalWorkersCompCents, 7_600);
  assert.equal(rep.body.summary.totalEmployerBenefitsCents, 48_600);

  assert.equal((await req(`/employer-benefits/plans/${p3.body.planId}`, 'DELETE', { confirm: true })).status, 200);
  const afterDel = await req('/reports/employer-benefits?year=2026');
  assert.equal(afterDel.body.summary.totalWorkersCompCents, 0);
});
