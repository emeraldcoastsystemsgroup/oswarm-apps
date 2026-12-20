import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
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
  '@/features/personal-data': { isEncrypted: () => false, encryptField: async (_s, v) => v, decryptField: async (_s, v) => v },
  '@/shared/security/explicit-write-confirmation': {
    hasExplicitWriteConfirmation: (b) => !!b && typeof b === 'object' && b.confirm === true,
    confirmationRequiredPayload: (g, a) => ({ error: 'confirmation_required', guard: g, message: a }),
  },
};
const origLoad = Module._load;
Module._load = function (r, ...rest) {
  if (Object.prototype.hasOwnProperty.call(STUBS, r)) return STUBS[r];
  if (r === 'express') return express;
  return origLoad.call(this, r, ...rest);
};

const { buildAnnualReconciliation, formatAnnualReconciliationCsv } = require('../routes/payroll-annual-reconciliation.js');
const { createPayrollRoutes } = require('../routes/payroll-routes.js');

function makeLine(over) {
  const gross = over.gross_cents;
  const ssWages = over.ss_taxable_cents ?? gross;
  const tips = over.tips_cents ?? 0;
  const medWages = over.fica_taxable_cents ?? gross;
  const ssEmp = Math.round(ssWages * 0.062);
  const erSs = Math.round(ssWages * 0.062);
  const medEmp = Math.round(medWages * 0.0145);
  const erMed = Math.round(medWages * 0.0145);
  const addlMed = over.addl_medicare_cents ?? 0;
  return {
    user_sub: over.user_sub || 'owner-1',
    employee_id: over.employee_id,
    state_code: over.state_code,
    pay_date: over.pay_date,
    gross_cents: gross,
    fit_taxable_cents: over.fit_taxable_cents ?? gross,
    supplemental_taxable_cents: over.supplemental_taxable_cents ?? 0,
    fit_cents: over.fit_cents ?? Math.round(gross * 0.12),
    ss_taxable_cents: ssWages,
    ss_cents: ssEmp,
    fica_taxable_cents: medWages,
    medicare_cents: medEmp,
    addl_medicare_cents: addlMed,
    er_ss_cents: erSs,
    er_medicare_cents: erMed,
    futa_cents: over.futa_cents ?? 0,
    suta_cents: over.suta_cents ?? 0,
    tips_cents: tips,
    state_cents: over.state_cents ?? 0,
    deferral_cents: over.deferral_cents ?? 0,
    qualified_ot_cents: over.qualified_ot_cents ?? 0,
    local_tax_cents: over.local_tax_cents ?? 0,
    local_tax_breakdown: over.local_tax_breakdown ?? '[]',
  };
}

function buildMockPool({ lines = [], filings = [], companies = {}, selfServiceSubs = new Set() } = {}) {
  return {
    async query(rawSql, params = []) {
      const sql = String(rawSql).replace(/\s+/g, ' ').trim();
      if (/AS has_company/.test(sql)) {
        return { rows: [{ has_company: Boolean(companies[params[0]]), has_grant: selfServiceSubs.has(params[0]) }] };
      }
      if (/FROM payroll_self_service_grants/.test(sql)) {
        return { rows: selfServiceSubs.has(params[0]) ? [{ grant_id: 'g-1', employee_sub: params[0], status: 'active' }] : [] };
      }
      if (/FROM payroll_company/.test(sql)) {
        const c = companies[params[0]];
        return { rows: c ? [{ ...c }] : [] };
      }
      if (/FROM payroll_filings/.test(sql)) {
        return { rows: filings.filter((f) => f.user_sub === params[0]) };
      }
      if (/COUNT\(DISTINCT l\.employee_id\) AS employees/.test(sql)) {
        const [sub, from, to] = params;
        const m = lines.filter((r) => r.user_sub === sub && r.pay_date >= from && r.pay_date <= to);
        const sum = (fn) => m.reduce((s, r) => s + fn(r), 0);
        return {
          rows: [{
            employees: new Set(m.map((r) => r.employee_id)).size,
            wages: sum((r) => r.fit_taxable_cents + r.supplemental_taxable_cents),
            fit: sum((r) => r.fit_cents),
            ss_wages: sum((r) => r.ss_taxable_cents),
            tips: sum((r) => r.tips_cents),
            medicare_wages: sum((r) => r.fica_taxable_cents),
            addl_withheld: sum((r) => r.addl_medicare_cents),
            fica_actual: sum((r) => r.ss_cents + r.medicare_cents + r.addl_medicare_cents + r.er_ss_cents + r.er_medicare_cents),
          }],
        };
      }
      if (/GROUP BY l\.employee_id/.test(sql) && /AS futa/.test(sql)) {
        const [sub, year] = params;
        const byEmp = new Map();
        for (const r of lines.filter((x) => x.user_sub === sub && Number(x.pay_date.slice(0, 4)) === Number(year))) {
          const cur = byEmp.get(r.employee_id) || { employee_id: r.employee_id, wages: 0, futa: 0 };
          cur.wages += r.fica_taxable_cents;
          cur.futa += r.futa_cents;
          byEmp.set(r.employee_id, cur);
        }
        return { rows: [...byEmp.values()] };
      }
      if (/FROM payroll_run_lines l/.test(sql)) {
        const [sub, year] = params;
        return { rows: lines.filter((r) => r.user_sub === sub && Number(r.pay_date.slice(0, 4)) === Number(year)) };
      }
      return { rows: [], rowCount: 0 };
    },
  };
}

test('Annual reconciliation reconciles Form 941 Q1-Q4 vs. W-3 CAWR, Form 940 FUTA + credit reduction, and 51-state roll-up (FL, CA, NY, AK, DC)', async () => {
  const company = {
    user_sub: 'owner-1', legal_name: 'Emerald Coast Studio LLC', state_code: 'FL',
    suta_rate_pct: 2.7, futa_credit_reduction_pct: 0.9,
  };
  const lines = [
    // FL employee paid Q1 ($5k) + Q2 ($5k) = $10k gross, $7k UI taxable, $3k excess, $42 base FUTA + $63 credit reduction = $105
    makeLine({ employee_id: 'e-fl', state_code: 'FL', pay_date: '2026-02-15', gross_cents: 500_000, futa_cents: 7_500 }),
    makeLine({ employee_id: 'e-fl', state_code: 'FL', pay_date: '2026-05-15', gross_cents: 500_000, futa_cents: 3_000 }),
    // CA employee paid Q1 ($10k): $7k UI taxable * 3.4% = $238 UI + 0.1% ETT = $7.00; CA SDI = $130
    makeLine({ employee_id: 'e-ca', state_code: 'CA', pay_date: '2026-03-15', gross_cents: 1_000_000, state_cents: 52_000, local_tax_cents: 13_000, futa_cents: 10_500 }),
    // NY employee paid Q2 ($10k) + Q3 ($10k) = $20k: $17,600 UI taxable * 4.1% = $721.60 UI + 0.075% RSF = $13.20; NYC $680
    makeLine({ employee_id: 'e-ny', state_code: 'NY', pay_date: '2026-06-15', gross_cents: 1_000_000, state_cents: 55_000, local_tax_cents: 34_000, futa_cents: 10_500 }),
    makeLine({ employee_id: 'e-ny', state_code: 'NY', pay_date: '2026-08-15', gross_cents: 1_000_000, state_cents: 55_000, local_tax_cents: 34_000, futa_cents: 0 }),
    // AK employee paid Q3 ($40k) + Q4 ($20k) = $60k: $54,200 UI taxable * 1.18% = $639.56 UI + 0.50% emp SUTA = $271.00
    makeLine({ employee_id: 'e-ak', state_code: 'AK', pay_date: '2026-09-15', gross_cents: 4_000_000, futa_cents: 10_500 }),
    makeLine({ employee_id: 'e-ak', state_code: 'AK', pay_date: '2026-11-15', gross_cents: 2_000_000, futa_cents: 0 }),
    // DC employee paid Q4 ($20k): $9k UI taxable * 2.7% = $243 UI + 0.75% uncapped DC PFL = $150.00
    makeLine({ employee_id: 'e-dc', state_code: 'DC', pay_date: '2026-12-15', gross_cents: 2_000_000, state_cents: 130_000, futa_cents: 10_500 }),
  ];
  const filings = [
    { user_sub: 'owner-1', kind: 'rt6', period: '2026-Q1' },
    { user_sub: 'owner-1', kind: 'rt6', period: '2026-Q2' },
    { user_sub: 'owner-1', kind: 'state_quarterly', period: 'CA-2026-Q1' },
    { user_sub: 'owner-1', kind: 'state_quarterly', period: 'DC-2026-Q4' },
    { user_sub: 'owner-1', kind: 'efw2', period: '2026' },
  ];
  const pool = buildMockPool({ lines, filings, companies: { 'owner-1': company } });
  const r = await buildAnnualReconciliation(pool, 'owner-1', company, 2026, 2026);

  assert.equal(r.year, 2026);
  assert.equal(r.hasActivity, true);
  assert.equal(r.reconciles, true, `Expected full reconciliation, warnings: ${JSON.stringify(r.warnings)}`);
  assert.equal(r.warnings.length, 0);
  assert.equal(r.cawrChecks.length, 7);
  for (const c of r.cawrChecks) assert.equal(c.matches, true, `CAWR ${c.id} mismatch delta=${c.deltaCents}`);

  // Annual totals across all 5 employees = $120,000 gross
  assert.equal(r.w3Totals.employeeCount, 5);
  assert.equal(r.w3Totals.box1WagesCents, 12_000_000);
  assert.equal(r.totals941.wagesCents, 12_000_000);

  // Form 940 FUTA: 5 employees all >= $7,000 -> $35,000 taxable FUTA; base 0.6% = $210, 0.9% credit reduction = $315, total = $525
  assert.equal(r.form940.taxableFutaCents, 3_500_000);
  assert.equal(r.form940.baseFutaTaxCents, 21_000);
  assert.equal(r.form940.creditReductionCents, 31_500);
  assert.equal(r.form940.totalFutaDueCents, 52_500);

  // Per-state roll-up checks
  const bySt = Object.fromEntries(r.states.map((s) => [s.stateCode, s]));
  assert.deepEqual(Object.keys(bySt).sort(), ['AK', 'CA', 'DC', 'FL', 'NY']);
  assert.equal(bySt.FL.uiTaxableWagesCents, 700_000);
  assert.equal(bySt.FL.uiExcessWagesCents, 300_000);
  assert.equal(bySt.FL.uiTaxCents, 18_900); // $7,000 * 2.7%
  assert.equal(bySt.FL.filingsRecorded, 2);

  assert.equal(bySt.CA.uiTaxableWagesCents, 700_000);
  assert.equal(bySt.CA.statutoryAddonsCents, 700); // 0.1% ETT
  assert.equal(bySt.CA.localAndSdiWithheldCents, 13_000);
  assert.equal(bySt.CA.filingsRecorded, 1);

  assert.equal(bySt.NY.uiTaxableWagesCents, 1_760_000);
  assert.equal(bySt.NY.uiExcessWagesCents, 240_000);
  assert.equal(bySt.NY.statutoryAddonsCents, 1_320); // 0.075% RSF
  assert.equal(bySt.NY.localAndSdiWithheldCents, 68_000);

  assert.equal(bySt.AK.uiTaxableWagesCents, 5_420_000);
  assert.equal(bySt.AK.uiExcessWagesCents, 580_000);
  assert.equal(bySt.AK.statutoryAddonsCents, 27_100); // 0.50% emp SUTA max $271.00

  assert.equal(bySt.DC.uiTaxableWagesCents, 900_000);
  assert.equal(bySt.DC.statutoryAddonsCents, 15_000); // 0.75% employer PFL on $20k gross
  assert.equal(bySt.DC.filingsRecorded, 1);
  assert.equal(r.filings.efw2Count, 1);
});

test('Unverified territory (PR) triggers non-silent warning and CSV formatter neutralizes spreadsheet formula injection', async () => {
  const company = { user_sub: 'owner-2', legal_name: '=CMD|calc!A0', state_code: 'FL', suta_rate_pct: 2.7 };
  const lines = [
    makeLine({ user_sub: 'owner-2', employee_id: 'e-pr', state_code: 'PR', pay_date: '2026-04-15', gross_cents: 400_000, futa_cents: 2_400 }),
  ];
  const pool = buildMockPool({ lines, companies: { 'owner-2': company } });
  const r = await buildAnnualReconciliation(pool, 'owner-2', company, 2026, 2026);
  assert.equal(r.reconciles, false);
  assert.ok(r.warnings.some((w) => w.includes('"PR"')));
  const csv = formatAnnualReconciliationCsv(r);
  assert.ok(csv.includes("'=CMD|calc!A0"), 'Formula prefix = must be neutralized with leading apostrophe');
  assert.ok(!csv.includes(',=CMD|calc!A0'));
});

test('Clean-tenant company returns empty-and-correct $0.00 annual reconciliation with reconciles=true', async () => {
  const company = { user_sub: 'clean-co', legal_name: 'Fresh Start LLC', state_code: 'FL' };
  const pool = buildMockPool({ lines: [], filings: [], companies: { 'clean-co': company } });
  const r = await buildAnnualReconciliation(pool, 'clean-co', company, 2026, 2026);
  assert.equal(r.hasActivity, false);
  assert.equal(r.reconciles, true);
  assert.equal(r.w3Totals.employeeCount, 0);
  assert.equal(r.totals941.wagesCents, 0);
  assert.equal(r.form940.totalFutaDueCents, 0);
  assert.deepEqual(r.states, []);
  assert.match(r.summary, /No paid payroll runs recorded for 2026/);
});

test('HTTP /forms/annual-reconciliation and /csv enforce 401 auth, 403 self-service isolation, 400 year validation, and native GET/HEAD download headers', async () => {
  const company = { user_sub: 'owner-1', legal_name: 'Acme Studio', state_code: 'FL', suta_rate_pct: 2.7 };
  const lines = [makeLine({ employee_id: 'e-1', state_code: 'FL', pay_date: '2026-02-15', gross_cents: 600_000, futa_cents: 3_600 })];
  const pool = buildMockPool({ lines, companies: { 'owner-1': company }, selfServiceSubs: new Set(['emp-only']) });

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const sub = req.headers['x-test-sub'];
    if (sub) req.oidc = { user: { sub: String(sub) } };
    next();
  });
  app.use('/api/payroll', createPayrollRoutes({ pool, appPackageDir: path.resolve(__dirname, '..') }));
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    // 401 unauthenticated
    const r401 = await fetch(`${base}/api/payroll/forms/annual-reconciliation?year=2026`);
    assert.equal(r401.status, 401);

    // 403 employee self-service only
    const r403 = await fetch(`${base}/api/payroll/forms/annual-reconciliation?year=2026`, { headers: { 'x-test-sub': 'emp-only' } });
    assert.equal(r403.status, 403);
    const r403Csv = await fetch(`${base}/api/payroll/forms/annual-reconciliation/csv?year=2026`, { headers: { 'x-test-sub': 'emp-only' } });
    assert.equal(r403Csv.status, 403);

    // 400 invalid year
    const r400 = await fetch(`${base}/api/payroll/forms/annual-reconciliation?year=1999`, { headers: { 'x-test-sub': 'owner-1' } });
    assert.equal(r400.status, 400);

    // 200 JSON report
    const r200 = await fetch(`${base}/api/payroll/forms/annual-reconciliation?year=2026`, { headers: { 'x-test-sub': 'owner-1' } });
    assert.equal(r200.status, 200);
    const body = await r200.json();
    assert.equal(body.reconciles, true);
    assert.equal(body.states.length, 1);
    assert.equal(body.states[0].stateCode, 'FL');

    // 200 native GET & HEAD CSV download headers
    const rHead = await fetch(`${base}/api/payroll/forms/annual-reconciliation/csv?year=2026`, {
      method: 'HEAD', headers: { 'x-test-sub': 'owner-1' },
    });
    assert.equal(rHead.status, 200);
    assert.match(rHead.headers.get('content-type') || '', /^text\/csv/i);
    assert.equal(rHead.headers.get('content-disposition'), 'attachment; filename="payroll-annual-reconciliation-2026.csv"');
    assert.equal(rHead.headers.get('x-content-type-options'), 'nosniff');

    const rCsv = await fetch(`${base}/api/payroll/forms/annual-reconciliation/csv?year=2026`, { headers: { 'x-test-sub': 'owner-1' } });
    assert.equal(rCsv.status, 200);
    const csv = await rCsv.text();
    assert.match(csv, /CAWR_FEDERAL,fit-wages/);
    assert.match(csv, /STATE_ANNUAL_ROLLUP,FL/);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('SQL schema parity: quarterly and annual state queries reference real payroll_employees.state_code (never non-existent work_state)', () => {
  const mig001 = fs.readFileSync(path.resolve(__dirname, '../migrations/001-payroll.sql'), 'utf8');
  assert.match(mig001, /\bstate_code TEXT NOT NULL/);
  assert.doesNotMatch(mig001, /\bwork_state\b/);
  for (const rel of [
    '../src-routes/payroll-state-quarterly.ts',
    '../routes/payroll-state-quarterly.js',
    '../src-routes/payroll-annual-reconciliation.ts',
    '../routes/payroll-annual-reconciliation.js',
  ]) {
    const src = fs.readFileSync(path.resolve(__dirname, rel), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    assert.doesNotMatch(src, /\be\.work_state\b/, `${rel} must query e.state_code, not non-existent e.work_state`);
    assert.match(src, /\be\.state_code\b/, `${rel} should reference canonical e.state_code`);
  }
});
