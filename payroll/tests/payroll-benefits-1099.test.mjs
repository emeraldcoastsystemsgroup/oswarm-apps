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
const engine = require('../routes/payroll-benefits-1099.js');
const { createPayrollRoutes } = require('../routes/payroll-routes.js');
Module._load = origLoad;

test('leave accrual engine computes per-hour & per-period accruals and enforces annual & carryover caps', () => {
  const pol = {
    policyId: 'p1', employeeId: 'e1', leaveType: 'pto', accrualMethod: 'per_hour',
    rateTenThousandths: 500, annualCapHundredths: 1000, carryoverCapHundredths: 1200,
    balanceHundredths: 700, ytdAccruedHundredths: 800, ytdUsedHundredths: 100,
  };
  // 80h worked * 0.05 = 4.00h raw; remaining annual cap = 10.00 - 8.00 = 2.00h!
  const step = engine.computeRunAccrual(pol, 8000, 150);
  assert.equal(step.rawAccrualHundredths, 400);
  assert.equal(step.accruedHundredths, 200);
  assert.equal(step.cappedByAnnualHundredths, 200);
  assert.equal(step.nextBalanceHundredths, 750); // 7.00 + 2.00 - 1.50
  assert.equal(step.nextYtdAccruedHundredths, 1000);
  assert.equal(step.nextYtdUsedHundredths, 250);
  assert.equal(step.overdrawn, false);

  // Per-period policy capped by carryover balance ceiling (12.00h max, already at 10.50h)
  const fixedPol = { ...pol, accrualMethod: 'per_period', rateTenThousandths: 40000, annualCapHundredths: 0, balanceHundredths: 1050 };
  const step2 = engine.computeRunAccrual(fixedPol, 0, 0);
  assert.equal(step2.rawAccrualHundredths, 400);
  assert.equal(step2.accruedHundredths, 150);
  assert.equal(step2.cappedByBalanceHundredths, 250);
  assert.equal(step2.nextBalanceHundredths, 1200);

  // Manual usage beyond balance flags overdrawn cleanly
  const over = engine.applyManualLeaveEntry({ ...pol, balanceHundredths: 200 }, 'usage', 500);
  assert.equal(over.nextBalanceHundredths, -300);
  assert.equal(over.overdrawn, true);
});

test('1099-NEC worksheet enforces $600 threshold, Box 4 backup WH rule, card/1099-K exclusion, void exclusion, and clean empty output', () => {
  const empty = engine.build1099NecWorksheet(2026, { legalName: 'Clean Co', einLast4: '1234' }, [], []);
  assert.equal(empty.summary.totalContractors, 0);
  assert.equal(empty.summary.reportableCount, 0);
  assert.equal(empty.summary.totalBox1Cents, 0);

  const workers = [
    { employeeId: 'w2-1', name: 'W2 Staff', workerType: 'w2', tinLast4: '1111', addressLine1: '1 Main', city: 'Pensacola', stateCode: 'FL', postalCode: '32501', status: 'active' },
    { employeeId: 'c-over', name: 'Alpha Design', workerType: '1099', tinLast4: '2222', addressLine1: '2 Oak', city: 'Pensacola', stateCode: 'FL', postalCode: '32501', status: 'active' },
    { employeeId: 'c-under', name: 'Beta Copy', workerType: '1099', tinLast4: '', addressLine1: '', city: '', stateCode: 'FL', postalCode: '', status: 'active' },
    { employeeId: 'c-wh', name: 'Gamma BackupWH', workerType: '1099', tinLast4: '', addressLine1: '3 Pine', city: 'Pensacola', stateCode: 'FL', postalCode: '32501', status: 'active' },
    { employeeId: 'c-card', name: 'Delta CardOnly', workerType: '1099', tinLast4: '4444', addressLine1: '4 Bay', city: 'Pensacola', stateCode: 'FL', postalCode: '32501', status: 'active' },
  ];
  const payments = [
    { paymentId: 'p1', employeeId: 'c-over', taxYear: 2026, paymentDate: '2026-03-01', grossCents: 60000, fedBackupWhCents: 0, method: 'ach', referenceNumber: 'INV-1', description: 'Logo', voided: false },
    { paymentId: 'p2', employeeId: 'c-over', taxYear: 2026, paymentDate: '2026-04-01', grossCents: 25000, fedBackupWhCents: 0, method: 'check', referenceNumber: 'CHK-2', description: 'Voided', voided: true },
    { paymentId: 'p3', employeeId: 'c-under', taxYear: 2026, paymentDate: '2026-05-01', grossCents: 59999, fedBackupWhCents: 0, method: 'ach', referenceNumber: 'INV-3', description: 'Copy', voided: false },
    { paymentId: 'p4', employeeId: 'c-wh', taxYear: 2026, paymentDate: '2026-06-01', grossCents: 25000, fedBackupWhCents: 6000, method: 'check', referenceNumber: 'CHK-4', description: 'Consulting', voided: false },
    { paymentId: 'p5', employeeId: 'c-card', taxYear: 2026, paymentDate: '2026-07-01', grossCents: 150000, fedBackupWhCents: 0, method: 'card', referenceNumber: 'CC-5', description: 'Card pay', voided: false },
  ];

  const ws = engine.build1099NecWorksheet(2026, { legalName: 'Studio LLC', einLast4: '9999' }, workers, payments);
  assert.equal(ws.summary.totalContractors, 4, 'W-2 worker excluded from 1099-NEC');
  assert.equal(ws.summary.reportableCount, 2, 'Alpha ($600) and Gamma (Box 4 WH > $0) reportable');
  assert.equal(ws.summary.totalBox1Cents, 144999);
  assert.equal(ws.summary.totalBox4Cents, 6000);
  assert.equal(ws.summary.totalCardExcludedCents, 150000);
  assert.equal(ws.summary.missingW9Count, 1, 'Gamma missing TIN triggers W-9 count; Beta below threshold does not');

  const alpha = ws.contractors.find((c) => c.employeeId === 'c-over');
  assert.equal(alpha.box1NonemployeeCompCents, 60000, 'voided payment excluded');
  assert.equal(alpha.filingRequired, true);
  const beta = ws.contractors.find((c) => c.employeeId === 'c-under');
  assert.equal(beta.filingRequired, false, '$599.99 is below $600 threshold');
  const gamma = ws.contractors.find((c) => c.employeeId === 'c-wh');
  assert.equal(gamma.filingRequired, true, 'Box 4 backup WH triggers 1099-NEC below $600');
  assert.ok(gamma.warnings.some((w) => /Missing W-9 TIN/.test(w)));
  const delta = ws.contractors.find((c) => c.employeeId === 'c-card');
  assert.equal(delta.box1NonemployeeCompCents, 0, 'card payments excluded from Box 1 per 26 U.S.C. 6050W');
  assert.equal(delta.cardExcludedCents, 150000);
  assert.equal(delta.filingRequired, false);
});

function createPool() {
  const company = { user_sub: 'owner-1', company_name: 'Emerald Studio LLC', legal_name: 'Emerald Studio LLC', ein_last4: '4321' };
  const employees = [
    { employee_id: 'emp-w2', user_sub: 'owner-1', first_name: 'Elena', last_name: 'Vega', worker_type: 'w2', ssn_last4: '1111', address_line1: '10 Main', city: 'Pensacola', state_code: 'FL', postal_code: '32501', status: 'active', pto_balance_hours: 0, sick_balance_hours: 0 },
    { employee_id: 'emp-1099', user_sub: 'owner-1', first_name: 'Marcus', last_name: 'Chen', worker_type: '1099', ssn_last4: '2222', address_line1: '20 Bay', city: 'Pensacola', state_code: 'FL', postal_code: '32501', status: 'active', pto_balance_hours: 0, sick_balance_hours: 0 },
  ];
  const runs = [
    { run_id: 'run-1', user_sub: 'owner-1', kind: 'regular', status: 'paid', pay_date: '2026-01-15' },
    { run_id: 'run-2', user_sub: 'owner-1', kind: 'regular', status: 'paid', pay_date: '2026-01-29' },
  ];
  const runLines = [
    { run_id: 'run-1', user_sub: 'owner-1', employee_id: 'emp-w2', regular_hours: 80, ot_hours: 0 },
    { run_id: 'run-2', user_sub: 'owner-1', employee_id: 'emp-w2', regular_hours: 72, ot_hours: 0 },
  ];
  const lineEarnings = [
    { run_id: 'run-2', user_sub: 'owner-1', employee_id: 'emp-w2', code: 'PTO', hours: 8 },
  ];
  const policies = [];
  const ledger = [];
  const contractorPayments = [];

  return {
    employees, policies, ledger, contractorPayments,
    async query(rawSql, params = []) {
      const sql = String(rawSql).replace(/\s+/g, ' ').trim();
      if (/FROM payroll_company/.test(sql)) return { rows: [{ ...company }], rowCount: 1 };
      if (/FROM payroll_employees WHERE user_sub = \$1 AND employee_id = \$2/.test(sql)) {
        const hit = employees.find((e) => e.user_sub === params[0] && e.employee_id === params[1]);
        return { rows: hit ? [{ ...hit }] : [], rowCount: hit ? 1 : 0 };
      }
      if (/UPDATE payroll_employees SET pto_balance_hours/.test(sql)) {
        const hit = employees.find((e) => e.user_sub === params[0] && e.employee_id === params[1]);
        if (hit) hit.pto_balance_hours = params[2];
        return { rows: [], rowCount: hit ? 1 : 0 };
      }
      if (/FROM payroll_employees WHERE user_sub = \$1 ORDER/.test(sql)) {
        return { rows: employees.filter((e) => e.user_sub === params[0]).map((e) => ({ ...e })), rowCount: 2 };
      }
      if (/FROM payroll_runs WHERE user_sub = \$1 AND run_id = \$2/.test(sql)) {
        const hit = runs.find((r) => r.user_sub === params[0] && r.run_id === params[1]);
        return { rows: hit ? [{ ...hit }] : [], rowCount: hit ? 1 : 0 };
      }
      if (/FROM payroll_run_lines WHERE user_sub = \$1 AND run_id = \$2/.test(sql)) {
        return { rows: runLines.filter((l) => l.user_sub === params[0] && l.run_id === params[1]) };
      }
      if (/FROM payroll_line_earnings WHERE user_sub = \$1 AND run_id = \$2/.test(sql)) {
        return { rows: lineEarnings.filter((l) => l.user_sub === params[0] && l.run_id === params[1]) };
      }
      if (/FROM payroll_leave_policies p JOIN payroll_employees/.test(sql)) {
        return { rows: policies.filter((p) => p.user_sub === params[0]).map((p) => { const e = employees.find((x) => x.employee_id === p.employee_id); return { ...p, employee_name: `${e.first_name} ${e.last_name}` }; }) };
      }
      if (/FROM payroll_leave_policies WHERE user_sub = \$1 AND employee_id = \$2 AND leave_type = \$3/.test(sql)) {
        const hit = policies.find((p) => p.user_sub === params[0] && p.employee_id === params[1] && p.leave_type === params[2]);
        return { rows: hit ? [{ ...hit }] : [] };
      }
      if (/FROM payroll_leave_policies WHERE user_sub = \$1 AND policy_id = \$2/.test(sql)) {
        const hit = policies.find((p) => p.user_sub === params[0] && p.policy_id === params[1]);
        return { rows: hit ? [{ ...hit }] : [] };
      }
      if (/FROM payroll_leave_policies WHERE user_sub = \$1 AND active = true/.test(sql)) {
        return { rows: policies.filter((p) => p.user_sub === params[0] && p.active).map((p) => ({ ...p })) };
      }
      if (/^INSERT INTO payroll_leave_policies/.test(sql)) {
        policies.push({
          policy_id: params[0], user_sub: params[1], employee_id: params[2], leave_type: params[3],
          accrual_method: params[4], rate_ten_thousandths: params[5], annual_cap_hundredths: params[6],
          carryover_cap_hundredths: params[7], balance_hundredths: params[8],
          ytd_accrued_hundredths: 0, ytd_used_hundredths: 0, active: true,
        });
        return { rows: [], rowCount: 1 };
      }
      if (/^UPDATE payroll_leave_policies SET balance_hundredths/.test(sql)) {
        const hit = policies.find((p) => p.user_sub === params[0] && p.policy_id === params[1]);
        if (hit) { hit.balance_hundredths = params[2]; hit.ytd_accrued_hundredths = params[3]; hit.ytd_used_hundredths = params[4]; }
        return { rows: [], rowCount: hit ? 1 : 0 };
      }
      if (/FROM payroll_leave_ledger l JOIN payroll_employees/.test(sql)) {
        return { rows: ledger.filter((x) => x.user_sub === params[0]).map((x) => { const e = employees.find((m) => m.employee_id === x.employee_id); return { ...x, employee_name: `${e.first_name} ${e.last_name}` }; }) };
      }
      if (/SELECT policy_id FROM payroll_leave_ledger WHERE user_sub = \$1 AND run_id = \$2/.test(sql)) {
        return { rows: ledger.filter((x) => x.user_sub === params[0] && x.run_id === params[1]).map((x) => ({ policy_id: x.policy_id })) };
      }
      if (/^INSERT INTO payroll_leave_ledger/.test(sql)) {
        const hasRun = sql.includes('VALUES ($1,$2,$3,$4,$5,$6,\'run_sync\'');
        ledger.push(hasRun
          ? { entry_id: params[0], user_sub: params[1], policy_id: params[2], employee_id: params[3], run_id: params[4], leave_type: params[5], entry_kind: 'run_sync', entry_date: params[6], hours_hundredths: params[7], balance_after_hundredths: params[8], note: params[9] }
          : { entry_id: params[0], user_sub: params[1], policy_id: params[2], employee_id: params[3], run_id: null, leave_type: params[4], entry_kind: params[5], entry_date: params[6], hours_hundredths: params[7], balance_after_hundredths: params[8], note: params[9] });
        return { rows: [], rowCount: 1 };
      }
      if (/FROM payroll_contractor_payments p JOIN payroll_employees/.test(sql)) {
        return { rows: contractorPayments.filter((p) => p.user_sub === params[0] && p.tax_year === params[1]).map((p) => { const e = employees.find((m) => m.employee_id === p.employee_id); return { ...p, contractor_name: `${e.first_name} ${e.last_name}` }; }) };
      }
      if (/FROM payroll_contractor_payments WHERE user_sub = \$1 AND payment_id = \$2/.test(sql)) {
        const hit = contractorPayments.find((p) => p.user_sub === params[0] && p.payment_id === params[1]);
        return { rows: hit ? [{ ...hit }] : [] };
      }
      if (/^INSERT INTO payroll_contractor_payments/.test(sql)) {
        contractorPayments.push({
          payment_id: params[0], user_sub: params[1], employee_id: params[2], tax_year: params[3],
          payment_date: params[4], gross_cents: params[5], fed_backup_wh_cents: params[6],
          method: params[7], reference_number: params[8], description: params[9], voided: false,
        });
        return { rows: [], rowCount: 1 };
      }
      if (/^UPDATE payroll_contractor_payments SET voided = true/.test(sql)) {
        const hit = contractorPayments.find((p) => p.user_sub === params[0] && p.payment_id === params[1]);
        if (hit) hit.voided = true;
        return { rows: [], rowCount: hit ? 1 : 0 };
      }
      return { rows: [], rowCount: 0 };
    },
  };
}

test('compiled HTTP routes enforce 401/428/worker-class guards, idempotent cross-run leave carry-forward, and 1099-NEC lifecycle', async (t) => {
  const pool = createPool();
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    if (req.headers['x-test-auth'] !== 'none') req.oidc = { user: { sub: 'owner-1' } };
    next();
  });
  app.use('/api/payroll', createPayrollRoutes({ pool, appPackageDir: path.resolve(__dirname, '..') }));
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => server.close(r)));
  const base = `http://127.0.0.1:${server.address().port}/api/payroll`;
  const req = async (p, method = 'GET', body = undefined, headers = {}) => {
    const res = await fetch(`${base}${p}`, { method, headers: { 'content-type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, body: await res.json() };
  };

  // 401 unauthenticated
  assert.equal((await req('/leave', 'GET', undefined, { 'x-test-auth': 'none' })).status, 401);
  assert.equal((await req('/contractors/1099-nec', 'GET', undefined, { 'x-test-auth': 'none' })).status, 401);

  // Worker-class guards: 1099 refused on leave policy; W-2 refused on contractor payment
  assert.equal((await req('/leave/policies', 'POST', { confirm: true, employeeId: 'emp-1099', leaveType: 'pto', accrualMethod: 'per_hour', rate: 0.05 })).status, 400);
  assert.equal((await req('/contractors/payments', 'POST', { confirm: true, employeeId: 'emp-w2', paymentDate: '2026-04-01', grossCents: 75000 })).status, 400);

  // 428 explicit-confirm gate on mutations
  assert.equal((await req('/leave/policies', 'POST', { employeeId: 'emp-w2', leaveType: 'pto', accrualMethod: 'per_hour', rate: 0.05 })).status, 428);
  assert.equal((await req('/contractors/payments', 'POST', { employeeId: 'emp-1099', paymentDate: '2026-04-01', grossCents: 75000 })).status, 428);

  // Create PTO policy (0.05 hrs/hr worked, opening 10.00h) -> sync Run 1 (80h -> +4.00h = 14.00h)
  const created = await req('/leave/policies', 'POST', { confirm: true, employeeId: 'emp-w2', leaveType: 'pto', accrualMethod: 'per_hour', rate: 0.05, annualCapHours: 80, carryoverCapHours: 120, openingBalanceHours: 10 });
  assert.equal(created.status, 201);
  assert.equal(created.body.balanceHours, 10);

  const sync1 = await req('/leave/sync-run/run-1', 'POST', { confirm: true });
  assert.equal(sync1.status, 200);
  assert.equal(sync1.body.appliedCount, 1);
  assert.equal(sync1.body.entries[0].balanceAfterHours, 14);

  // Re-syncing Run 1 is strictly idempotent (zero double-accrual!)
  const sync1Again = await req('/leave/sync-run/run-1', 'POST', { confirm: true });
  assert.equal(sync1Again.body.appliedCount, 0);
  assert.equal(sync1Again.body.skippedCount, 1);

  // Carry forward into Run 2 (72h worked -> +3.60h accrued, 8h PTO used -> 14.00 + 3.60 - 8.00 = 9.60h)
  const sync2 = await req('/leave/sync-run/run-2', 'POST', { confirm: true });
  assert.equal(sync2.status, 200);
  assert.equal(sync2.body.entries[0].balanceAfterHours, 9.6);
  assert.equal(pool.employees[0].pto_balance_hours, 9.6, 'employee pto_balance_hours kept in sync');

  // Contractor payment -> 1099-NEC reportable -> void -> drops below threshold -> second void 409
  const paid = await req('/contractors/payments', 'POST', { confirm: true, employeeId: 'emp-1099', paymentDate: '2026-04-01', grossCents: 75000, method: 'ach', referenceNumber: 'INV-401' });
  assert.equal(paid.status, 201);
  const nec1 = await req('/contractors/1099-nec?year=2026');
  assert.equal(nec1.status, 200);
  assert.equal(nec1.body.summary.reportableCount, 1);
  assert.equal(nec1.body.summary.totalBox1Cents, 75000);

  const voided = await req(`/contractors/payments/${paid.body.paymentId}/void`, 'POST', { confirm: true });
  assert.equal(voided.status, 200);
  assert.equal((await req(`/contractors/payments/${paid.body.paymentId}/void`, 'POST', { confirm: true })).status, 409);
  const nec2 = await req('/contractors/1099-nec?year=2026');
  assert.equal(nec2.body.summary.reportableCount, 0);
  assert.equal(nec2.body.summary.totalBox1Cents, 0);
});
