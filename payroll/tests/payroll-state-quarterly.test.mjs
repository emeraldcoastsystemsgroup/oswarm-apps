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

const {
  STATE_QUARTERLY_SPECS,
  supportedStateQuarterlyCatalog,
  parseQuarterlyStateCode,
  stateQuarterlyDueDate,
  formStateQuarterly,
  validateStateQuarterlyFilingRecord,
} = require('../routes/payroll-state-quarterly.js');
const { createPayrollRoutes } = require('../routes/payroll-routes.js');

function lineCents(worksheet, lineCode) {
  const row = worksheet.lines.find((l) => l.line === lineCode);
  assert.ok(row, `expected line ${lineCode} in ${worksheet.form}`);
  return row.valueCents;
}

function makeStatefulPool(seedLines = []) {
  const filings = [];
  const audits = [];
  const company = {
    user_sub: 'owner-1', company_name: 'Emerald Coast LLC', state_code: 'CA',
    suta_rate_pct: 3.4, suta_wage_base_cents: 700_000, pay_frequency: 'biweekly',
  };

  return {
    filings,
    audits,
    async query(rawSql, params = []) {
      const sql = String(rawSql).replace(/\s+/g, ' ').trim();
      if (/FROM payroll_company/.test(sql)) return { rows: [{ ...company }] };
      if (/INSERT INTO payroll_audit/.test(sql)) { audits.push(params); return { rows: [], rowCount: 1 }; }
      if (/INSERT INTO payroll_filings/.test(sql)) {
        const rec = {
          filing_id: params[0], user_sub: params[1], kind: 'state_quarterly', period: params[2],
          totals: params[3], note: params[4], produced_by: params[5], produced_at: '2026-04-20T12:00:00.000Z',
        };
        filings.push(rec);
        return { rows: [rec], rowCount: 1 };
      }
      if (/DELETE FROM payroll_filings/.test(sql)) {
        const idx = filings.findIndex((f) => f.filing_id === params[0] && f.user_sub === params[1]);
        if (idx < 0) return { rows: [], rowCount: 0 };
        const [removed] = filings.splice(idx, 1);
        return { rows: [removed], rowCount: 1 };
      }
      if (/FROM payroll_filings/.test(sql)) {
        return { rows: filings.filter((f) => f.user_sub === params[0] && f.period === params[1]) };
      }
      if (/COUNT\(DISTINCT l\.employee_id\)/.test(sql)) {
        const [sub, st, d1, d2, d3] = params;
        const countOn = (day) => new Set(seedLines
          .filter((r) => r.user_sub === sub && r.work_state === st && r.period_start <= day && r.period_end >= day)
          .map((r) => r.employee_id)).size;
        return { rows: [{ m1: countOn(d1), m2: countOn(d2), m3: countOn(d3) }] };
      }
      if (/FROM payroll_run_lines l/.test(sql)) {
        const [sub, year, st] = params;
        const matched = seedLines.filter((r) => r.user_sub === sub && Number(r.pay_date.slice(0, 4)) === Number(year) && r.work_state === st);
        return { rows: matched };
      }
      return { rows: [], rowCount: 0 };
    },
  };
}

test('supported catalog exposes all 50 verified 2026 states & DC (+ FL RT-6 = 51/51 US jurisdictions) with primary-source wage bases and due dates', () => {
  const list = supportedStateQuarterlyCatalog();
  assert.deepEqual(list.map((s) => s.code), [
    'CA', 'TX', 'NY', 'PA', 'IL', 'OH', 'GA', 'NC', 'MI', 'NJ',
    'VA', 'WA', 'AZ', 'MA', 'TN', 'IN', 'MD', 'MO', 'WI', 'CO',
    'MN', 'SC', 'AL', 'LA', 'KY', 'OR', 'OK', 'CT', 'UT', 'IA',
    'NV', 'AR', 'MS', 'KS', 'NM',
    'NE', 'ID', 'WV', 'HI', 'NH', 'ME', 'MT', 'RI', 'DE', 'SD',
    'ND', 'AK', 'DC', 'VT', 'WY',
  ]);
  // Verify exact 51/51 US jurisdiction set (50 in STATE_QUARTERLY_SPECS + FL on /forms/rt6)
  const all51 = new Set([...list.map((s) => s.code), 'FL']);
  assert.equal(all51.size, 51, 'all 50 US states + DC covered with zero duplicates');
  assert.equal(STATE_QUARTERLY_SPECS.NE.wageBaseCents, 900_000);
  assert.equal(STATE_QUARTERLY_SPECS.ID.wageBaseCents, 5_830_000);
  assert.equal(STATE_QUARTERLY_SPECS.WV.wageBaseCents, 950_000);
  assert.equal(STATE_QUARTERLY_SPECS.HI.wageBaseCents, 6_450_000);
  assert.equal(STATE_QUARTERLY_SPECS.NH.wageBaseCents, 1_400_000);
  assert.equal(STATE_QUARTERLY_SPECS.ME.wageBaseCents, 1_200_000);
  assert.equal(STATE_QUARTERLY_SPECS.MT.wageBaseCents, 4_730_000);
  assert.equal(STATE_QUARTERLY_SPECS.RI.wageBaseCents, 3_080_000);
  assert.equal(STATE_QUARTERLY_SPECS.DE.wageBaseCents, 1_450_000);
  assert.equal(STATE_QUARTERLY_SPECS.SD.wageBaseCents, 1_500_000);
  assert.equal(STATE_QUARTERLY_SPECS.ND.wageBaseCents, 4_660_000);
  assert.equal(STATE_QUARTERLY_SPECS.AK.wageBaseCents, 5_420_000);
  assert.equal(STATE_QUARTERLY_SPECS.DC.wageBaseCents, 900_000);
  assert.equal(STATE_QUARTERLY_SPECS.VT.wageBaseCents, 1_540_000);
  assert.equal(STATE_QUARTERLY_SPECS.WY.wageBaseCents, 3_380_000);
  assert.equal(STATE_QUARTERLY_SPECS.MN.wageBaseCents, 4_400_000);
  assert.equal(STATE_QUARTERLY_SPECS.SC.wageBaseCents, 1_400_000);
  assert.equal(STATE_QUARTERLY_SPECS.AL.wageBaseCents, 800_000);
  assert.equal(STATE_QUARTERLY_SPECS.LA.wageBaseCents, 700_000);
  assert.equal(STATE_QUARTERLY_SPECS.KY.wageBaseCents, 1_200_000);
  assert.equal(STATE_QUARTERLY_SPECS.OR.wageBaseCents, 5_670_000);
  assert.equal(STATE_QUARTERLY_SPECS.OK.wageBaseCents, 2_500_000);
  assert.equal(STATE_QUARTERLY_SPECS.CT.wageBaseCents, 2_700_000);
  assert.equal(STATE_QUARTERLY_SPECS.UT.wageBaseCents, 5_070_000);
  assert.equal(STATE_QUARTERLY_SPECS.IA.wageBaseCents, 2_040_000, 'Iowa SF 607 2026 base = $20,400');
  assert.equal(STATE_QUARTERLY_SPECS.NV.wageBaseCents, 4_370_000);
  assert.equal(STATE_QUARTERLY_SPECS.AR.wageBaseCents, 700_000);
  assert.equal(STATE_QUARTERLY_SPECS.MS.wageBaseCents, 1_400_000);
  assert.equal(STATE_QUARTERLY_SPECS.KS.wageBaseCents, 1_510_000);
  assert.equal(STATE_QUARTERLY_SPECS.NM.wageBaseCents, 3_480_000);
  assert.equal(STATE_QUARTERLY_SPECS.CA.wageBaseCents, 700_000);
  assert.equal(STATE_QUARTERLY_SPECS.TX.wageBaseCents, 900_000);
  assert.equal(STATE_QUARTERLY_SPECS.NY.wageBaseCents, 1_760_000);
  assert.equal(STATE_QUARTERLY_SPECS.PA.wageBaseCents, 1_000_000);
  assert.equal(STATE_QUARTERLY_SPECS.IL.wageBaseCents, 1_425_000);
  assert.equal(STATE_QUARTERLY_SPECS.OH.wageBaseCents, 900_000);
  assert.equal(STATE_QUARTERLY_SPECS.GA.wageBaseCents, 950_000);
  assert.equal(STATE_QUARTERLY_SPECS.NC.wageBaseCents, 3_420_000);
  assert.equal(STATE_QUARTERLY_SPECS.MI.wageBaseCents, 900_000);
  assert.equal(STATE_QUARTERLY_SPECS.NJ.wageBaseCents, 4_480_000);
  assert.equal(STATE_QUARTERLY_SPECS.VA.wageBaseCents, 800_000);
  assert.equal(STATE_QUARTERLY_SPECS.WA.wageBaseCents, 7_820_000);
  assert.equal(STATE_QUARTERLY_SPECS.AZ.wageBaseCents, 800_000);
  assert.equal(STATE_QUARTERLY_SPECS.MA.wageBaseCents, 1_500_000);
  assert.equal(STATE_QUARTERLY_SPECS.TN.wageBaseCents, 700_000);
  assert.equal(STATE_QUARTERLY_SPECS.IN.wageBaseCents, 950_000);
  assert.equal(STATE_QUARTERLY_SPECS.MD.wageBaseCents, 850_000);
  assert.equal(STATE_QUARTERLY_SPECS.MO.wageBaseCents, 900_000);
  assert.equal(STATE_QUARTERLY_SPECS.WI.wageBaseCents, 1_400_000);
  assert.equal(STATE_QUARTERLY_SPECS.CO.wageBaseCents, 3_060_000);
  assert.equal(stateQuarterlyDueDate(2026, 1), '2026-04-30');
  assert.equal(stateQuarterlyDueDate(2026, 2), '2026-07-31');
  assert.equal(stateQuarterlyDueDate(2026, 3), '2026-10-31');
  assert.equal(stateQuarterlyDueDate(2026, 4), '2027-01-31');
  assert.equal(parseQuarterlyStateCode('ny'), 'NY');
  assert.throws(() => parseQuarterlyStateCode('FL'), /Unsupported quarterly return state/);
});

test('CA EDD Form DE 9/DE 9C enforces per-employee $7,000 YTD carry-forward, 0.1% ETT, and 1.30% uncapped SB 951 SDI reconciliation', async () => {
  const pool = makeStatefulPool([
    // Q1 prior wages: Alice $5,000, Bob $9,000 (already above $7,000 base)
    { user_sub: 'owner-1', employee_id: 'e-ca-1', first_name: 'Alice', last_name: 'Chen', ssn_last4: '1111', work_state: 'CA', pay_date: '2026-03-15', period_start: '2026-03-01', period_end: '2026-03-15', gross_cents: 500_000, state_cents: 25_000, local_tax_breakdown: JSON.stringify([{ code: 'CA_SDI', cents: 6_500 }]) },
    { user_sub: 'owner-1', employee_id: 'e-ca-2', first_name: 'Bob', last_name: 'Diaz', ssn_last4: '2222', work_state: 'CA', pay_date: '2026-03-15', period_start: '2026-03-01', period_end: '2026-03-15', gross_cents: 900_000, state_cents: 60_000, local_tax_breakdown: JSON.stringify([{ code: 'CA_SDI', cents: 11_700 }]) },
    // Q2 wages: Alice $4,000 ($2,000 taxable, $2,000 excess); Bob $4,000 ($0 taxable, $4,000 excess)
    { user_sub: 'owner-1', employee_id: 'e-ca-1', first_name: 'Alice', last_name: 'Chen', ssn_last4: '1111', work_state: 'CA', pay_date: '2026-04-15', period_start: '2026-04-01', period_end: '2026-04-15', gross_cents: 400_000, state_cents: 20_000, local_tax_breakdown: JSON.stringify([{ code: 'CA_SDI', cents: 5_200 }]) },
    { user_sub: 'owner-1', employee_id: 'e-ca-2', first_name: 'Bob', last_name: 'Diaz', ssn_last4: '2222', work_state: 'CA', pay_date: '2026-04-15', period_start: '2026-04-01', period_end: '2026-04-15', gross_cents: 400_000, state_cents: 24_000, local_tax_breakdown: JSON.stringify([{ code: 'CA_SDI', cents: 5_200 }]) },
  ]);
  const w = await formStateQuarterly(pool, 'owner-1', { state_code: 'CA', suta_rate_pct: 3.4 }, 'CA', 2026, 2);
  assert.equal(lineCents(w, 'C'), 200_000, 'only Alice remaining $2,000 room is UI taxable');
  assert.equal(lineCents(w, 'D'), 6_800, 'UI 3.4% of $2,000 = $68.00');
  assert.equal(lineCents(w, 'E'), 200, 'ETT 0.1% of $2,000 = $2.00');
  assert.equal(lineCents(w, 'F'), 800_000, 'SDI uncapped = full $8,000');
  assert.equal(lineCents(w, 'G'), 10_400, 'SDI 1.30% of $8,000 = $104.00');
  assert.equal(lineCents(w, 'H'), 44_000, 'CA PIT withheld = $440.00');
  assert.equal(lineCents(w, 'I'), 61_400, 'Total = $68 + $2 + $104 + $440 = $614.00');
  assert.equal(w.reconciles, true);
  assert.deepEqual(w.monthlyEmployment.map((m) => m.count), [2, 0, 0]);
});

test('NY Form NYS-45 applies 2026 $17,600 UI base, mandatory 0.075% RSF, and Part B NYS/NYC/Yonkers withholding split', async () => {
  const pool = makeStatefulPool([
    {
      user_sub: 'owner-1', employee_id: 'e-ny-1', first_name: 'Nora', last_name: 'King', ssn_last4: '3333', work_state: 'NY',
      pay_date: '2026-02-15', period_start: '2026-02-01', period_end: '2026-02-15',
      gross_cents: 2_000_000, state_cents: 105_000,
      local_tax_breakdown: JSON.stringify([{ code: 'NY_NYC', cents: 68_000 }, { code: 'NY_PFL', cents: 8_640 }]),
    },
    {
      user_sub: 'owner-1', employee_id: 'e-ny-2', first_name: 'Sam', last_name: 'Lee', ssn_last4: '4444', work_state: 'NY',
      pay_date: '2026-02-15', period_start: '2026-02-01', period_end: '2026-02-15',
      gross_cents: 1_000_000, state_cents: 45_000,
      local_tax_breakdown: JSON.stringify([{ code: 'NY_YONKERS_RES', cents: 7_538 }]),
    },
  ]);
  const w = await formStateQuarterly(pool, 'owner-1', { state_code: 'NY', suta_rate_pct: 4.025 }, 'NY', 2026, 1);
  // Nora: $17,600 taxable, $2,400 excess; Sam: $10,000 taxable, $0 excess -> Total taxable = $27,600
  assert.equal(lineCents(w, 'A-1'), 3_000_000);
  assert.equal(lineCents(w, 'A-2'), 240_000);
  assert.equal(lineCents(w, 'A-3'), 2_760_000);
  assert.equal(lineCents(w, 'A-4'), 111_090, '4.025% of $27,600 = $1,110.90');
  assert.equal(lineCents(w, 'A-5'), 2_070, '0.075% RSF of $27,600 = $20.70');
  assert.equal(lineCents(w, 'A-6'), 113_160);
  assert.equal(lineCents(w, 'B-12'), 150_000);
  assert.equal(lineCents(w, 'B-13'), 68_000);
  assert.equal(lineCents(w, 'B-14'), 7_538);
  assert.equal(lineCents(w, 'B-15'), 225_538);
});

test('PA UC-2/REV-1667 computes 0.07% uncapped employee UC, $10,000 employer cap & 3.07% PIT; TX C-3 ($9k) and IL UI-3/40 ($14,250) compute exact bases', async () => {
  const pool = makeStatefulPool([
    { user_sub: 'owner-1', employee_id: 'e-pa-1', first_name: 'Pat', last_name: 'Penn', ssn_last4: '5555', work_state: 'PA', pay_date: '2026-01-31', period_start: '2026-01-01', period_end: '2026-01-31', gross_cents: 1_500_000, state_cents: 46_050, local_tax_breakdown: '[]' },
    { user_sub: 'owner-1', employee_id: 'e-tx-1', first_name: 'Tex', last_name: 'Lone', ssn_last4: '6666', work_state: 'TX', pay_date: '2026-01-31', period_start: '2026-01-01', period_end: '2026-01-31', gross_cents: 1_200_000, state_cents: 0, local_tax_breakdown: '[]' },
    { user_sub: 'owner-1', employee_id: 'e-il-1', first_name: 'Ida', last_name: 'Lake', ssn_last4: '7777', work_state: 'IL', pay_date: '2026-01-31', period_start: '2026-01-01', period_end: '2026-01-31', gross_cents: 2_000_000, state_cents: 99_000, local_tax_breakdown: '[]' },
  ]);

  const pa = await formStateQuarterly(pool, 'owner-1', { state_code: 'PA' }, 'PA', 2026, 1, { ratePct: 3.822 });
  assert.equal(lineCents(pa, 'UC-2 L2'), 1_500_000);
  assert.equal(lineCents(pa, 'UC-2 L3'), 1_050, '0.07% uncapped of $15,000 = $10.50');
  assert.equal(lineCents(pa, 'UC-2 L4'), 1_000_000, 'capped at $10,000');
  assert.equal(lineCents(pa, 'UC-2 L5'), 38_220, '3.822% of $10,000 = $382.20');
  assert.equal(lineCents(pa, 'UC-2 L6'), 39_270);
  assert.equal(lineCents(pa, 'REV-1667'), 46_050, '3.07% of $15,000 = $460.50');

  const tx = await formStateQuarterly(pool, 'owner-1', { state_code: 'TX' }, 'TX', 2026, 1, { ratePct: 2.7 });
  assert.equal(lineCents(tx, '1'), 1_200_000);
  assert.equal(lineCents(tx, '2'), 900_000, 'capped at $9,000');
  assert.equal(lineCents(tx, '3'), 300_000);
  assert.equal(lineCents(tx, '4'), 24_300, '2.7% of $9,000 = $243.00');

  const il = await formStateQuarterly(pool, 'owner-1', { state_code: 'IL' }, 'IL', 2026, 1, { ratePct: 3.35 });
  assert.equal(lineCents(il, 'UI L2'), 2_000_000);
  assert.equal(lineCents(il, 'UI L3'), 575_000, '$20,000 - $14,250 = $5,750 excess');
  assert.equal(lineCents(il, 'UI L4'), 1_425_000, 'capped at 2026 $14,250');
  assert.equal(lineCents(il, 'UI L5'), 47_738, '3.35% of $14,250 = $477.38');
  assert.equal(lineCents(il, 'IL-941 L2'), 99_000);
});

test('OH ($9k + Columbus), GA ($9.5k), NC ($34.2k), MI ($9k + Detroit), and NJ ($44.8k + 0.425% worker UI + TDI/FLI) compute exact 2026 totals', async () => {
  const pool = makeStatefulPool([
    { user_sub: 'owner-1', employee_id: 'e-oh', first_name: 'Owen', last_name: 'Hall', ssn_last4: '1234', work_state: 'OH', pay_date: '2026-02-15', period_start: '2026-02-01', period_end: '2026-02-15', gross_cents: 1_200_000, state_cents: 30_000, local_tax_breakdown: JSON.stringify([{ code: 'OH_COLUMBUS', cents: 30_000 }]) },
    { user_sub: 'owner-1', employee_id: 'e-ga', first_name: 'Gina', last_name: 'Bell', ssn_last4: '2345', work_state: 'GA', pay_date: '2026-02-15', period_start: '2026-02-01', period_end: '2026-02-15', gross_cents: 1_200_000, state_cents: 50_000, local_tax_breakdown: '[]' },
    { user_sub: 'owner-1', employee_id: 'e-nc', first_name: 'Noah', last_name: 'Cole', ssn_last4: '3456', work_state: 'NC', pay_date: '2026-02-15', period_start: '2026-02-01', period_end: '2026-02-15', gross_cents: 4_000_000, state_cents: 150_000, local_tax_breakdown: '[]' },
    { user_sub: 'owner-1', employee_id: 'e-mi', first_name: 'Mina', last_name: 'Ford', ssn_last4: '4567', work_state: 'MI', pay_date: '2026-02-15', period_start: '2026-02-01', period_end: '2026-02-15', gross_cents: 1_200_000, state_cents: 48_000, local_tax_breakdown: JSON.stringify([{ code: 'MI_DETROIT_RES', cents: 28_800 }]) },
    { user_sub: 'owner-1', employee_id: 'e-nj', first_name: 'Nina', last_name: 'Jules', ssn_last4: '5678', work_state: 'NJ', pay_date: '2026-02-15', period_start: '2026-02-01', period_end: '2026-02-15', gross_cents: 5_000_000, state_cents: 220_000, local_tax_breakdown: JSON.stringify([{ code: 'NJ_TDI', cents: 9_500 }, { code: 'NJ_FLI', cents: 11_500 }]) },
  ]);

  const oh = await formStateQuarterly(pool, 'owner-1', { state_code: 'OH' }, 'OH', 2026, 1, { ratePct: 2.7 });
  assert.equal(lineCents(oh, 'JFS L4'), 900_000);
  assert.equal(lineCents(oh, 'JFS L5'), 24_300);
  assert.equal(lineCents(oh, 'MUNI'), 30_000);

  const ga = await formStateQuarterly(pool, 'owner-1', { state_code: 'GA' }, 'GA', 2026, 1, { ratePct: 2.7 });
  assert.equal(lineCents(ga, 'DOL-4N L6'), 950_000);
  assert.equal(lineCents(ga, 'DOL-4N L7'), 25_650);

  const nc = await formStateQuarterly(pool, 'owner-1', { state_code: 'NC' }, 'NC', 2026, 1, { ratePct: 1.0 });
  assert.equal(lineCents(nc, 'NCUI L3'), 580_000, '$40,000 - $34,200 = $5,800 excess');
  assert.equal(lineCents(nc, 'NCUI L4'), 3_420_000);
  assert.equal(lineCents(nc, 'NCUI L5'), 34_200, '1.0% of $34,200 = $342.00');

  const mi = await formStateQuarterly(pool, 'owner-1', { state_code: 'MI' }, 'MI', 2026, 1, { ratePct: 2.7 });
  assert.equal(lineCents(mi, 'UIA L4'), 900_000);
  assert.equal(lineCents(mi, 'DETROIT'), 28_800);

  const nj = await formStateQuarterly(pool, 'owner-1', { state_code: 'NJ' }, 'NJ', 2026, 1, { ratePct: 2.8 });
  assert.equal(lineCents(nj, 'NJ-927 L7'), 520_000, '$50,000 - $44,800 = $5,200 excess');
  assert.equal(lineCents(nj, 'NJ-927 L8'), 4_480_000);
  assert.equal(lineCents(nj, 'NJ-927 L9E'), 125_440, '2.8% of $44,800 = $1,254.40');
  assert.equal(lineCents(nj, 'NJ-927 L9W'), 19_040, '0.425% of $44,800 = $190.40 annual max');
  assert.equal(lineCents(nj, 'NJ-927 L10'), 9_500);
  assert.equal(lineCents(nj, 'NJ-927 L11'), 11_500);
});

test('VA, WA, AZ, MA, TN, IN, MD, MO, WI, and CO 2026 worked examples reconcile wage bases, YTD carry-forward, PFML/LTC, WTF, and county taxes', async () => {
  const pool = makeStatefulPool([
    { user_sub: 'owner-1', employee_id: 'e-va', first_name: 'Vera', last_name: 'Ames', ssn_last4: '1001', work_state: 'VA', pay_date: '2026-02-15', period_start: '2026-02-01', period_end: '2026-02-15', gross_cents: 1_200_000, state_cents: 55_000, local_tax_breakdown: '[]' },
    { user_sub: 'owner-1', employee_id: 'e-wa', first_name: 'Walt', last_name: 'West', ssn_last4: '1002', work_state: 'WA', pay_date: '2026-02-15', period_start: '2026-02-01', period_end: '2026-02-15', gross_cents: 5_000_000, state_cents: 0, local_tax_breakdown: JSON.stringify([{ code: 'WA_PFML', cents: 40_358 }, { code: 'WA_CARES', cents: 29_000 }]) },
    { user_sub: 'owner-1', employee_id: 'e-wa', first_name: 'Walt', last_name: 'West', ssn_last4: '1002', work_state: 'WA', pay_date: '2026-05-15', period_start: '2026-05-01', period_end: '2026-05-15', gross_cents: 4_000_000, state_cents: 0, local_tax_breakdown: JSON.stringify([{ code: 'WA_PFML', cents: 32_286 }, { code: 'WA_CARES', cents: 23_200 }]) },
    { user_sub: 'owner-1', employee_id: 'e-az', first_name: 'Ada', last_name: 'Zane', ssn_last4: '1003', work_state: 'AZ', pay_date: '2026-02-15', period_start: '2026-02-01', period_end: '2026-02-15', gross_cents: 1_000_000, state_cents: 20_000, local_tax_breakdown: '[]' },
    { user_sub: 'owner-1', employee_id: 'e-ma', first_name: 'Mina', last_name: 'Adams', ssn_last4: '1004', work_state: 'MA', pay_date: '2026-02-15', period_start: '2026-02-01', period_end: '2026-02-15', gross_cents: 2_000_000, state_cents: 95_000, local_tax_breakdown: JSON.stringify([{ code: 'MA_PFML', cents: 9_200 }]) },
    { user_sub: 'owner-1', employee_id: 'e-tn', first_name: 'Tate', last_name: 'Nash', ssn_last4: '1005', work_state: 'TN', pay_date: '2026-02-15', period_start: '2026-02-01', period_end: '2026-02-15', gross_cents: 900_000, state_cents: 0, local_tax_breakdown: '[]' },
    { user_sub: 'owner-1', employee_id: 'e-in', first_name: 'Ian', last_name: 'Nolan', ssn_last4: '1006', work_state: 'IN', pay_date: '2026-02-15', period_start: '2026-02-01', period_end: '2026-02-15', gross_cents: 1_200_000, state_cents: 35_400, local_tax_breakdown: JSON.stringify([{ code: 'IN_MARION', cents: 24_240 }]) },
    { user_sub: 'owner-1', employee_id: 'e-md', first_name: 'Maya', last_name: 'Drew', ssn_last4: '1007', work_state: 'MD', pay_date: '2026-02-15', period_start: '2026-02-01', period_end: '2026-02-15', gross_cents: 1_100_000, state_cents: 48_000, local_tax_breakdown: JSON.stringify([{ code: 'MD_MONTGOMERY', cents: 35_200 }]) },
    { user_sub: 'owner-1', employee_id: 'e-mo', first_name: 'Milo', last_name: 'Orr', ssn_last4: '1008', work_state: 'MO', pay_date: '2026-02-15', period_start: '2026-02-01', period_end: '2026-02-15', gross_cents: 1_000_000, state_cents: 40_000, local_tax_breakdown: '[]' },
    { user_sub: 'owner-1', employee_id: 'e-wi', first_name: 'Will', last_name: 'Ives', ssn_last4: '1009', work_state: 'WI', pay_date: '2026-02-15', period_start: '2026-02-01', period_end: '2026-02-15', gross_cents: 1_800_000, state_cents: 80_000, local_tax_breakdown: '[]' },
    { user_sub: 'owner-1', employee_id: 'e-co', first_name: 'Cora', last_name: 'Otis', ssn_last4: '1010', work_state: 'CO', pay_date: '2026-02-15', period_start: '2026-02-01', period_end: '2026-02-15', gross_cents: 3_500_000, state_cents: 145_000, local_tax_breakdown: JSON.stringify([{ code: 'CO_FAMLI', cents: 15_400 }]) },
  ]);

  const va = await formStateQuarterly(pool, 'owner-1', { state_code: 'VA' }, 'VA', 2026, 1, { ratePct: 2.5 });
  assert.equal(lineCents(va, 'FC-20 L2'), 400_000, '$12,000 - $8,000 = $4,000 excess');
  assert.equal(lineCents(va, 'FC-20 L3'), 800_000);
  assert.equal(lineCents(va, 'FC-20 L4'), 20_000, '2.5% of $8,000 = $200.00');
  assert.equal(lineCents(va, 'VA-5'), 55_000);

  // WA Q1 ($50k < $78.2k base) + Q2 ($40k -> only $28.2k taxable due to per-employee YTD carry-forward)
  const waQ1 = await formStateQuarterly(pool, 'owner-1', { state_code: 'WA' }, 'WA', 2026, 1, { ratePct: 2.0 });
  assert.equal(lineCents(waQ1, 'EMS L3'), 5_000_000);
  assert.equal(lineCents(waQ1, 'EMS L4'), 100_000);
  assert.equal(lineCents(waQ1, 'PFML'), 40_358);
  assert.equal(lineCents(waQ1, 'CARES'), 29_000);
  const waQ2 = await formStateQuarterly(pool, 'owner-1', { state_code: 'WA' }, 'WA', 2026, 2, { ratePct: 2.0 });
  assert.equal(lineCents(waQ2, 'EMS L3'), 2_820_000, 'WA Q2 remaining base = $78,200 - $50,000 = $28,200');
  assert.equal(lineCents(waQ2, 'EMS L2'), 1_180_000, 'WA Q2 excess = $40,000 - $28,200 = $11,800');
  assert.equal(lineCents(waQ2, 'EMS L4'), 56_400);

  const az = await formStateQuarterly(pool, 'owner-1', { state_code: 'AZ' }, 'AZ', 2026, 1, { ratePct: 2.0 });
  assert.equal(lineCents(az, 'UC-018 L3'), 800_000);
  assert.equal(lineCents(az, 'UC-018 L4'), 16_000, '2.0% of $8,000 = $160.00');
  assert.equal(lineCents(az, 'A1-QRT'), 20_000);

  const ma = await formStateQuarterly(pool, 'owner-1', { state_code: 'MA' }, 'MA', 2026, 1, { ratePct: 2.42 });
  assert.equal(lineCents(ma, 'DUA L2'), 500_000, '$20,000 - $15,000 = $5,000 excess');
  assert.equal(lineCents(ma, 'DUA L3'), 1_500_000);
  assert.equal(lineCents(ma, 'DUA L4'), 36_300, '2.42% of $15,000 = $363.00');
  assert.equal(lineCents(ma, 'DUA WTF'), 840, '0.056% of $15,000 = $8.40 Workforce Training Fund');
  assert.equal(lineCents(ma, 'M-941'), 95_000);
  assert.equal(lineCents(ma, 'PFML'), 9_200);

  const tn = await formStateQuarterly(pool, 'owner-1', { state_code: 'TN' }, 'TN', 2026, 1, { ratePct: 2.7 });
  assert.equal(lineCents(tn, 'LB-0456 L2'), 200_000, '$9,000 - $7,000 = $2,000 excess');
  assert.equal(lineCents(tn, 'LB-0456 L4'), 18_900, '2.7% of $7,000 = $189.00');
  assert.equal(tn.totalDueCents, 18_900);

  const ind = await formStateQuarterly(pool, 'owner-1', { state_code: 'IN' }, 'IN', 2026, 1, { ratePct: 2.5 });
  assert.equal(lineCents(ind, 'UC-1 L3'), 950_000);
  assert.equal(lineCents(ind, 'UC-1 L4'), 23_750, '2.5% of $9,500 = $237.50');
  assert.equal(lineCents(ind, 'WH-1 ST'), 35_400);
  assert.equal(lineCents(ind, 'WH-1 LIT'), 24_240);

  const md = await formStateQuarterly(pool, 'owner-1', { state_code: 'MD' }, 'MD', 2026, 1, { ratePct: 2.6 });
  assert.equal(lineCents(md, 'OUI-15 L3'), 850_000);
  assert.equal(lineCents(md, 'OUI-15 L4'), 22_100, '2.6% of $8,500 = $221.00');
  assert.equal(lineCents(md, 'MW506 ST'), 48_000);
  assert.equal(lineCents(md, 'MW506 LOC'), 35_200);

  const mo = await formStateQuarterly(pool, 'owner-1', { state_code: 'MO' }, 'MO', 2026, 1, { ratePct: 2.376 });
  assert.equal(lineCents(mo, 'MODES-4 L3'), 900_000);
  assert.equal(lineCents(mo, 'MODES-4 L4'), 21_384, '2.376% of $9,000 = $213.84');
  assert.equal(lineCents(mo, 'MO-941'), 40_000);

  const wi = await formStateQuarterly(pool, 'owner-1', { state_code: 'WI' }, 'WI', 2026, 1, { ratePct: 3.05 });
  assert.equal(lineCents(wi, 'UCT-101 L2'), 400_000, '$18,000 - $14,000 = $4,000 excess');
  assert.equal(lineCents(wi, 'UCT-101 L4'), 42_700, '3.05% of $14,000 = $427.00');
  assert.equal(lineCents(wi, 'WT-6'), 80_000);

  const co = await formStateQuarterly(pool, 'owner-1', { state_code: 'CO' }, 'CO', 2026, 1, { ratePct: 3.05 });
  assert.equal(lineCents(co, 'UITR-1 L2'), 440_000, '$35,000 - $30,600 = $4,400 excess');
  assert.equal(lineCents(co, 'UITR-1 L3'), 3_060_000);
  assert.equal(lineCents(co, 'UITR-1 L4'), 93_330, '3.05% of $30,600 = $933.30');
  assert.equal(lineCents(co, 'DR 1094'), 145_000);
  assert.equal(lineCents(co, 'FAMLI'), 15_400);
});

test('Tier-4 15 states (MN, SC, AL, LA, KY, OR, OK, CT, UT, IA, NV, AR, MS, KS, NM) reconcile 2026 wage bases, DACA, CEP, PFML, KY local & YTD carry-forward', async () => {
  const pool = makeStatefulPool([
    { user_sub: 'owner-1', employee_id: 'e-mn', first_name: 'Mina', last_name: 'North', ssn_last4: '2001', work_state: 'MN', pay_date: '2026-02-15', period_start: '2026-02-01', period_end: '2026-02-15', gross_cents: 5_000_000, state_cents: 290_000, local_tax_breakdown: JSON.stringify([{ code: 'MN_PFML', cents: 22_000 }]) },
    { user_sub: 'owner-1', employee_id: 'e-sc', first_name: 'Sam', last_name: 'Cove', ssn_last4: '2002', work_state: 'SC', pay_date: '2026-02-15', period_start: '2026-02-01', period_end: '2026-02-15', gross_cents: 2_000_000, state_cents: 80_000, local_tax_breakdown: '[]' },
    { user_sub: 'owner-1', employee_id: 'e-al', first_name: 'Al', last_name: 'Bama', ssn_last4: '2003', work_state: 'AL', pay_date: '2026-02-15', period_start: '2026-02-01', period_end: '2026-02-15', gross_cents: 1_000_000, state_cents: 38_000, local_tax_breakdown: '[]' },
    { user_sub: 'owner-1', employee_id: 'e-la', first_name: 'Lou', last_name: 'Bayou', ssn_last4: '2004', work_state: 'LA', pay_date: '2026-02-15', period_start: '2026-02-01', period_end: '2026-02-15', gross_cents: 1_000_000, state_cents: 30_900, local_tax_breakdown: '[]' },
    { user_sub: 'owner-1', employee_id: 'e-ky', first_name: 'Ken', last_name: 'Derby', ssn_last4: '2005', work_state: 'KY', pay_date: '2026-02-15', period_start: '2026-02-01', period_end: '2026-02-15', gross_cents: 1_500_000, state_cents: 52_500, local_tax_breakdown: JSON.stringify([{ code: 'KY_LOUISVILLE', cents: 33_000 }]) },
    { user_sub: 'owner-1', employee_id: 'e-or', first_name: 'Oren', last_name: 'Pine', ssn_last4: '2006', work_state: 'OR', pay_date: '2026-02-15', period_start: '2026-02-01', period_end: '2026-02-15', gross_cents: 4_000_000, state_cents: 310_000, local_tax_breakdown: JSON.stringify([{ code: 'OR_PFML', cents: 24_000 }]) },
    { user_sub: 'owner-1', employee_id: 'e-or', first_name: 'Oren', last_name: 'Pine', ssn_last4: '2006', work_state: 'OR', pay_date: '2026-05-15', period_start: '2026-05-01', period_end: '2026-05-15', gross_cents: 3_000_000, state_cents: 230_000, local_tax_breakdown: JSON.stringify([{ code: 'OR_PAID_LEAVE', cents: 18_000 }]) },
    { user_sub: 'owner-1', employee_id: 'e-ok', first_name: 'Otis', last_name: 'Plains', ssn_last4: '2007', work_state: 'OK', pay_date: '2026-02-15', period_start: '2026-02-01', period_end: '2026-02-15', gross_cents: 3_000_000, state_cents: 120_000, local_tax_breakdown: '[]' },
    { user_sub: 'owner-1', employee_id: 'e-ct', first_name: 'Cora', last_name: 'Hart', ssn_last4: '2008', work_state: 'CT', pay_date: '2026-02-15', period_start: '2026-02-01', period_end: '2026-02-15', gross_cents: 3_000_000, state_cents: 150_000, local_tax_breakdown: JSON.stringify([{ code: 'CT_PFML', cents: 15_000 }]) },
    { user_sub: 'owner-1', employee_id: 'e-ut', first_name: 'Uma', last_name: 'Peak', ssn_last4: '2009', work_state: 'UT', pay_date: '2026-02-15', period_start: '2026-02-01', period_end: '2026-02-15', gross_cents: 6_000_000, state_cents: 267_000, local_tax_breakdown: '[]' },
    { user_sub: 'owner-1', employee_id: 'e-ia', first_name: 'Ira', last_name: 'Ames', ssn_last4: '2010', work_state: 'IA', pay_date: '2026-02-15', period_start: '2026-02-01', period_end: '2026-02-15', gross_cents: 2_500_000, state_cents: 88_000, local_tax_breakdown: '[]' },
    { user_sub: 'owner-1', employee_id: 'e-nv', first_name: 'Nina', last_name: 'Vegas', ssn_last4: '2011', work_state: 'NV', pay_date: '2026-02-15', period_start: '2026-02-01', period_end: '2026-02-15', gross_cents: 5_000_000, state_cents: 0, local_tax_breakdown: '[]' },
    { user_sub: 'owner-1', employee_id: 'e-ar', first_name: 'Art', last_name: 'Rock', ssn_last4: '2012', work_state: 'AR', pay_date: '2026-02-15', period_start: '2026-02-01', period_end: '2026-02-15', gross_cents: 1_000_000, state_cents: 32_000, local_tax_breakdown: '[]' },
    { user_sub: 'owner-1', employee_id: 'e-ms', first_name: 'Mae', last_name: 'Delta', ssn_last4: '2013', work_state: 'MS', pay_date: '2026-02-15', period_start: '2026-02-01', period_end: '2026-02-15', gross_cents: 1_800_000, state_cents: 50_000, local_tax_breakdown: '[]' },
    { user_sub: 'owner-1', employee_id: 'e-ks', first_name: 'Kai', last_name: 'Sun', ssn_last4: '2014', work_state: 'KS', pay_date: '2026-02-15', period_start: '2026-02-01', period_end: '2026-02-15', gross_cents: 2_000_000, state_cents: 90_000, local_tax_breakdown: '[]' },
    { user_sub: 'owner-1', employee_id: 'e-nm', first_name: 'Nora', last_name: 'Mesa', ssn_last4: '2015', work_state: 'NM', pay_date: '2026-02-15', period_start: '2026-02-01', period_end: '2026-02-15', gross_cents: 4_000_000, state_cents: 180_000, local_tax_breakdown: '[]' },
  ]);

  const mn = await formStateQuarterly(pool, 'owner-1', { state_code: 'MN' }, 'MN', 2026, 1, { ratePct: 1.0 });
  assert.equal(lineCents(mn, 'MN-UI L2'), 600_000, '$50k - $44k = $6k excess');
  assert.equal(lineCents(mn, 'MN-UI L4'), 44_000);
  assert.equal(lineCents(mn, 'MN PFML'), 22_000);

  const sc = await formStateQuarterly(pool, 'owner-1', { state_code: 'SC' }, 'SC', 2026, 1, { ratePct: 1.0 });
  assert.equal(lineCents(sc, 'UCE-120 L3'), 1_400_000);
  assert.equal(lineCents(sc, 'UCE-120 L4'), 14_000);
  assert.equal(lineCents(sc, 'UCE-120 ACA'), 840, '0.06% DACA on $14,000 = $8.40');
  assert.equal(lineCents(sc, 'WH-1605'), 80_000);

  const al = await formStateQuarterly(pool, 'owner-1', { state_code: 'AL' }, 'AL', 2026, 1, { ratePct: 2.7 });
  assert.equal(lineCents(al, 'UC-CR-4 L4'), 21_600);
  assert.equal(lineCents(al, 'A-1'), 38_000);

  const la = await formStateQuarterly(pool, 'owner-1', { state_code: 'LA' }, 'LA', 2026, 1, { ratePct: 1.0 });
  assert.equal(lineCents(la, 'ES4 L3'), 700_000);
  assert.equal(lineCents(la, 'L-1'), 30_900);

  const ky = await formStateQuarterly(pool, 'owner-1', { state_code: 'KY' }, 'KY', 2026, 1, { ratePct: 2.7 });
  assert.equal(lineCents(ky, 'UI-3 L3'), 1_200_000);
  assert.equal(lineCents(ky, 'UI-3 L4'), 32_400);
  assert.equal(lineCents(ky, 'KY LOC'), 33_000);

  // Oregon Q1 ($40k < $56.7k) + Q2 ($30k -> only $16.7k taxable due to per-employee YTD carry-forward)
  const orQ1 = await formStateQuarterly(pool, 'owner-1', { state_code: 'OR' }, 'OR', 2026, 1, { ratePct: 2.4 });
  assert.equal(lineCents(orQ1, 'OQ-UI L3'), 4_000_000);
  assert.equal(lineCents(orQ1, 'OR PFML'), 24_000);
  const orQ2 = await formStateQuarterly(pool, 'owner-1', { state_code: 'OR' }, 'OR', 2026, 2, { ratePct: 2.4 });
  assert.equal(lineCents(orQ2, 'OQ-UI L3'), 1_670_000, '$56,700 - $40,000 = $16,700 remaining base');
  assert.equal(lineCents(orQ2, 'OQ-UI L2'), 1_330_000);
  assert.equal(lineCents(orQ2, 'OR PFML'), 18_000, 'recognizes OR_PAID_LEAVE alias too');

  const ok = await formStateQuarterly(pool, 'owner-1', { state_code: 'OK' }, 'OK', 2026, 1, { ratePct: 1.5 });
  assert.equal(lineCents(ok, 'OES-3 L4'), 37_500);
  assert.equal(lineCents(ok, 'WTH-10001'), 120_000);

  const ct = await formStateQuarterly(pool, 'owner-1', { state_code: 'CT' }, 'CT', 2026, 1, { ratePct: 1.9 });
  assert.equal(lineCents(ct, 'UC-2 L3'), 2_700_000);
  assert.equal(lineCents(ct, 'UC-2 L4'), 51_300);
  assert.equal(lineCents(ct, 'CT PFML'), 15_000);

  const ut = await formStateQuarterly(pool, 'owner-1', { state_code: 'UT' }, 'UT', 2026, 1, { ratePct: 1.5 });
  assert.equal(lineCents(ut, '33H L2'), 930_000, '$60k - $50.7k = $9.3k excess');
  assert.equal(lineCents(ut, '33H L4'), 76_050);

  const ia = await formStateQuarterly(pool, 'owner-1', { state_code: 'IA' }, 'IA', 2026, 1, { ratePct: 1.0 });
  assert.equal(lineCents(ia, '65-5300 L2'), 460_000, '$25k - $20.4k SF 607 = $4.6k excess');
  assert.equal(lineCents(ia, '65-5300 L3'), 2_040_000);
  assert.equal(lineCents(ia, '65-5300 L4'), 20_400);

  const nv = await formStateQuarterly(pool, 'owner-1', { state_code: 'NV' }, 'NV', 2026, 1, { ratePct: 2.95 });
  assert.equal(lineCents(nv, 'NUCS L3'), 4_370_000);
  assert.equal(lineCents(nv, 'NUCS L4'), 128_915, '2.95% of $43,700 = $1,289.15');
  assert.equal(lineCents(nv, 'NUCS CEP'), 2_185, '0.05% CEP of $43,700 = $21.85');
  assert.equal(nv.totalDueCents, 131_100, '3.00% combined UI + CEP on $43,700 = $1,311.00');

  const ar = await formStateQuarterly(pool, 'owner-1', { state_code: 'AR' }, 'AR', 2026, 1, { ratePct: 2.0 });
  assert.equal(lineCents(ar, 'ARK-209B L4'), 14_000);

  const ms = await formStateQuarterly(pool, 'owner-1', { state_code: 'MS' }, 'MS', 2026, 1, { ratePct: 1.0 });
  assert.equal(lineCents(ms, 'UI-2 L4'), 14_000);

  const ks = await formStateQuarterly(pool, 'owner-1', { state_code: 'KS' }, 'KS', 2026, 1, { ratePct: 1.75 });
  assert.equal(lineCents(ks, 'K-CNS L3'), 1_510_000);
  assert.equal(lineCents(ks, 'K-CNS L4'), 26_425);

  const nm = await formStateQuarterly(pool, 'owner-1', { state_code: 'NM' }, 'NM', 2026, 1, { ratePct: 1.0 });
  assert.equal(lineCents(nm, 'ES-903A L2'), 520_000, '$40k - $34.8k = $5.2k excess');
  assert.equal(lineCents(nm, 'ES-903A L4'), 34_800);
});

test('Tier-5 final 15 US jurisdictions (NE..WY) complete 51/51 US coverage incl. HI_TDI, RI_TDI, ME_PFML, DE_PFML, AK 0.50% emp SUTA & DC 0.75% PFL', async () => {
  const pool = makeStatefulPool([
    { user_sub: 'owner-1', employee_id: 'e-ne', first_name: 'Ned', last_name: 'Plains', ssn_last4: '3001', work_state: 'NE', pay_date: '2026-02-15', period_start: '2026-02-01', period_end: '2026-02-15', gross_cents: 1_200_000, state_cents: 50_000, local_tax_breakdown: '[]' },
    { user_sub: 'owner-1', employee_id: 'e-id', first_name: 'Ida', last_name: 'Boise', ssn_last4: '3002', work_state: 'ID', pay_date: '2026-02-15', period_start: '2026-02-01', period_end: '2026-02-15', gross_cents: 6_500_000, state_cents: 344_500, local_tax_breakdown: '[]' },
    { user_sub: 'owner-1', employee_id: 'e-wv', first_name: 'Wes', last_name: 'Ridge', ssn_last4: '3003', work_state: 'WV', pay_date: '2026-02-15', period_start: '2026-02-01', period_end: '2026-02-15', gross_cents: 1_200_000, state_cents: 45_000, local_tax_breakdown: '[]' },
    { user_sub: 'owner-1', employee_id: 'e-hi', first_name: 'Hana', last_name: 'Maui', ssn_last4: '3004', work_state: 'HI', pay_date: '2026-02-15', period_start: '2026-02-01', period_end: '2026-02-15', gross_cents: 7_000_000, state_cents: 520_000, local_tax_breakdown: JSON.stringify([{ code: 'HI_TDI', cents: 9_750 }]) },
    { user_sub: 'owner-1', employee_id: 'e-nh', first_name: 'Noah', last_name: 'Granite', ssn_last4: '3005', work_state: 'NH', pay_date: '2026-02-15', period_start: '2026-02-01', period_end: '2026-02-15', gross_cents: 2_000_000, state_cents: 0, local_tax_breakdown: '[]' },
    { user_sub: 'owner-1', employee_id: 'e-me', first_name: 'Mae', last_name: 'Coast', ssn_last4: '3006', work_state: 'ME', pay_date: '2026-02-15', period_start: '2026-02-01', period_end: '2026-02-15', gross_cents: 2_000_000, state_cents: 110_000, local_tax_breakdown: JSON.stringify([{ code: 'ME_PFML', cents: 10_000 }]) },
    { user_sub: 'owner-1', employee_id: 'e-mt', first_name: 'Milo', last_name: 'Sky', ssn_last4: '3007', work_state: 'MT', pay_date: '2026-02-15', period_start: '2026-02-01', period_end: '2026-02-15', gross_cents: 5_000_000, state_cents: 250_000, local_tax_breakdown: '[]' },
    { user_sub: 'owner-1', employee_id: 'e-ri', first_name: 'Rory', last_name: 'Bay', ssn_last4: '3008', work_state: 'RI', pay_date: '2026-02-15', period_start: '2026-02-01', period_end: '2026-02-15', gross_cents: 4_000_000, state_cents: 190_000, local_tax_breakdown: JSON.stringify([{ code: 'RI_TDI', cents: 44_000 }]) },
    { user_sub: 'owner-1', employee_id: 'e-de', first_name: 'Del', last_name: 'Dover', ssn_last4: '3009', work_state: 'DE', pay_date: '2026-02-15', period_start: '2026-02-01', period_end: '2026-02-15', gross_cents: 2_000_000, state_cents: 100_000, local_tax_breakdown: JSON.stringify([{ code: 'DE_PFML', cents: 8_000 }]) },
    { user_sub: 'owner-1', employee_id: 'e-sd', first_name: 'Sam', last_name: 'Hills', ssn_last4: '3010', work_state: 'SD', pay_date: '2026-02-15', period_start: '2026-02-01', period_end: '2026-02-15', gross_cents: 2_000_000, state_cents: 0, local_tax_breakdown: '[]' },
    { user_sub: 'owner-1', employee_id: 'e-nd', first_name: 'Nora', last_name: 'Fargo', ssn_last4: '3011', work_state: 'ND', pay_date: '2026-02-15', period_start: '2026-02-01', period_end: '2026-02-15', gross_cents: 5_000_000, state_cents: 95_000, local_tax_breakdown: '[]' },
    { user_sub: 'owner-1', employee_id: 'e-ak', first_name: 'Alec', last_name: 'Yukon', ssn_last4: '3012', work_state: 'AK', pay_date: '2026-02-15', period_start: '2026-02-01', period_end: '2026-02-15', gross_cents: 4_000_000, state_cents: 0, local_tax_breakdown: '[]' },
    { user_sub: 'owner-1', employee_id: 'e-ak', first_name: 'Alec', last_name: 'Yukon', ssn_last4: '3012', work_state: 'AK', pay_date: '2026-05-15', period_start: '2026-05-01', period_end: '2026-05-15', gross_cents: 3_000_000, state_cents: 0, local_tax_breakdown: '[]' },
    { user_sub: 'owner-1', employee_id: 'e-dc', first_name: 'Dana', last_name: 'Capitol', ssn_last4: '3013', work_state: 'DC', pay_date: '2026-02-15', period_start: '2026-02-01', period_end: '2026-02-15', gross_cents: 2_000_000, state_cents: 130_000, local_tax_breakdown: '[]' },
    { user_sub: 'owner-1', employee_id: 'e-vt', first_name: 'Vera', last_name: 'Green', ssn_last4: '3014', work_state: 'VT', pay_date: '2026-02-15', period_start: '2026-02-01', period_end: '2026-02-15', gross_cents: 2_000_000, state_cents: 105_000, local_tax_breakdown: '[]' },
    { user_sub: 'owner-1', employee_id: 'e-wy', first_name: 'Wade', last_name: 'Teton', ssn_last4: '3015', work_state: 'WY', pay_date: '2026-02-15', period_start: '2026-02-01', period_end: '2026-02-15', gross_cents: 4_000_000, state_cents: 0, local_tax_breakdown: '[]' },
  ]);

  const ne = await formStateQuarterly(pool, 'owner-1', { state_code: 'NE' }, 'NE', 2026, 1, { ratePct: 1.25 });
  assert.equal(lineCents(ne, 'UI-11T L3'), 900_000);
  assert.equal(lineCents(ne, 'UI-11T L4'), 11_250);
  assert.equal(lineCents(ne, '941N'), 50_000);

  const id = await formStateQuarterly(pool, 'owner-1', { state_code: 'ID' }, 'ID', 2026, 1, { ratePct: 1.0 });
  assert.equal(lineCents(id, 'TAX020 L2'), 670_000, '$65k - $58.3k = $6.7k excess');
  assert.equal(lineCents(id, 'TAX020 L4'), 58_300);

  const wv = await formStateQuarterly(pool, 'owner-1', { state_code: 'WV' }, 'WV', 2026, 1, { ratePct: 2.7 });
  assert.equal(lineCents(wv, 'WVUC L3'), 950_000);
  assert.equal(lineCents(wv, 'WVUC L4'), 25_650);

  const hi = await formStateQuarterly(pool, 'owner-1', { state_code: 'HI' }, 'HI', 2026, 1, { ratePct: 2.4 });
  assert.equal(lineCents(hi, 'UC-B6 L2'), 550_000, '$70k - $64.5k = $5.5k excess');
  assert.equal(lineCents(hi, 'UC-B6 L4'), 154_800, '2.4% of $64,500 = $1,548.00');
  assert.equal(lineCents(hi, 'HW-14'), 520_000);
  assert.equal(lineCents(hi, 'HI TDI'), 9_750);

  const nh = await formStateQuarterly(pool, 'owner-1', { state_code: 'NH' }, 'NH', 2026, 1, { ratePct: 1.7 });
  assert.equal(lineCents(nh, 'DES-200 L3'), 1_400_000);
  assert.equal(nh.totalDueCents, 23_800, 'no wage income tax in NH');

  const me = await formStateQuarterly(pool, 'owner-1', { state_code: 'ME' }, 'ME', 2026, 1, { ratePct: 2.54 });
  assert.equal(lineCents(me, 'UC-1 L3'), 1_200_000);
  assert.equal(lineCents(me, 'UC-1 L4'), 30_480);
  assert.equal(lineCents(me, 'ME PFML'), 10_000);

  const mt = await formStateQuarterly(pool, 'owner-1', { state_code: 'MT' }, 'MT', 2026, 1, { ratePct: 1.0 });
  assert.equal(lineCents(mt, 'UI-5 L2'), 270_000, '$50k - $47.3k = $2.7k excess');
  assert.equal(lineCents(mt, 'UI-5 L4'), 47_300);

  const ri = await formStateQuarterly(pool, 'owner-1', { state_code: 'RI' }, 'RI', 2026, 1, { ratePct: 1.21 });
  assert.equal(lineCents(ri, 'TX-17 L2'), 920_000, '$40k - $30.8k = $9.2k excess');
  assert.equal(lineCents(ri, 'TX-17 L4'), 37_268, '1.21% of $30,800 = $372.68');
  assert.equal(lineCents(ri, 'RI TDI'), 44_000, 'RI TDI 1.10% of $40k = $440.00');

  const de = await formStateQuarterly(pool, 'owner-1', { state_code: 'DE' }, 'DE', 2026, 1, { ratePct: 1.9 });
  assert.equal(lineCents(de, 'UC-8 L2'), 550_000, '$20k - $14.5k = $5.5k excess');
  assert.equal(lineCents(de, 'UC-8 L4'), 27_550);
  assert.equal(lineCents(de, 'DE PFML'), 8_000);

  const sd = await formStateQuarterly(pool, 'owner-1', { state_code: 'SD' }, 'SD', 2026, 1, { ratePct: 1.2 });
  assert.equal(lineCents(sd, 'FORM-21 L3'), 1_500_000);
  assert.equal(sd.totalDueCents, 18_000, 'no wage income tax in SD');

  const nd = await formStateQuarterly(pool, 'owner-1', { state_code: 'ND' }, 'ND', 2026, 1, { ratePct: 1.0 });
  assert.equal(lineCents(nd, 'SFN-41263 L2'), 340_000, '$50k - $46.6k = $3.4k excess');
  assert.equal(lineCents(nd, 'SFN-41263 L4'), 46_600);

  // Alaska Q1 ($40k < $54.2k) + Q2 ($30k -> $14.2k remaining taxable base, combined emp SUTA = $271.00 annual max!)
  const akQ1 = await formStateQuarterly(pool, 'owner-1', { state_code: 'AK' }, 'AK', 2026, 1, { ratePct: 1.5 });
  assert.equal(lineCents(akQ1, 'TQ01C L3'), 4_000_000);
  assert.equal(lineCents(akQ1, 'TQ01C L4'), 60_000, '1.5% employer UI of $40k = $600');
  assert.equal(lineCents(akQ1, 'TQ01C EMP'), 20_000, '0.50% employee SUTA of $40k = $200');
  const akQ2 = await formStateQuarterly(pool, 'owner-1', { state_code: 'AK' }, 'AK', 2026, 2, { ratePct: 1.5 });
  assert.equal(lineCents(akQ2, 'TQ01C L3'), 1_420_000, '$54,200 - $40,000 = $14,200 remaining base');
  assert.equal(lineCents(akQ2, 'TQ01C EMP'), 7_100, '0.50% of $14,200 = $71 -> YTD emp SUTA = $271.00 exact max');
  assert.equal(akQ2.totalDueCents, 21_300 + 7_100, 'no wage income tax in AK');

  // District of Columbia: $9,000 UI base + 0.75% employer-only DC PFL on uncapped $20,000 gross!
  const dc = await formStateQuarterly(pool, 'owner-1', { state_code: 'DC' }, 'DC', 2026, 1, { ratePct: 2.7 });
  assert.equal(lineCents(dc, 'UC-30 L3'), 900_000);
  assert.equal(lineCents(dc, 'UC-30 L4'), 24_300, '2.7% of $9,000 = $243.00');
  assert.equal(lineCents(dc, 'DC PFL'), 15_000, '0.75% employer-only DC PFL on uncapped $20,000 = $150.00');
  assert.equal(lineCents(dc, 'FR-900Q'), 130_000);
  assert.equal(dc.totalDueCents, 24_300 + 15_000 + 130_000);

  const vt = await formStateQuarterly(pool, 'owner-1', { state_code: 'VT' }, 'VT', 2026, 1, { ratePct: 1.0 });
  assert.equal(lineCents(vt, 'C-101 L2'), 460_000, '$20k - $15.4k = $4.6k excess');
  assert.equal(lineCents(vt, 'C-101 L4'), 15_400);

  const wy = await formStateQuarterly(pool, 'owner-1', { state_code: 'WY' }, 'WY', 2026, 1, { ratePct: 1.2 });
  assert.equal(lineCents(wy, 'WYO-056 L2'), 620_000, '$40k - $33.8k = $6.2k excess');
  assert.equal(lineCents(wy, 'WYO-056 L3'), 3_380_000);
  assert.equal(wy.totalDueCents, 40_560, 'no wage income tax in WY');
});

test('clean-tenant company returns empty-and-correct $0.00 worksheet with explicit zero-return note across all 50 states/DC', async () => {
  const pool = makeStatefulPool([]);
  for (const spec of supportedStateQuarterlyCatalog()) {
    const w = await formStateQuarterly(pool, 'clean-owner', { state_code: spec.code }, spec.code, 2026, 1);
    assert.equal(w.employeeCount, 0);
    assert.equal(w.totalDueCents, 0);
    assert.equal(w.reconciles, true);
    assert.ok(w.warnings.some((x) => /No paid wages recorded/.test(x)));
  }
});

test('HTTP /forms/state-quarterly and /record enforce 401 auth, 428 confirmation, 400 validation, and owner isolation', async (t) => {
  const pool = makeStatefulPool([
    { user_sub: 'owner-1', employee_id: 'e-tx-1', first_name: 'Tex', last_name: 'Lone', ssn_last4: '6666', work_state: 'TX', pay_date: '2026-02-15', period_start: '2026-02-01', period_end: '2026-02-15', gross_cents: 500_000, state_cents: 0, local_tax_breakdown: '[]' },
  ]);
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
  t.after(() => new Promise((r) => server.close(r)));
  const base = `http://127.0.0.1:${server.address().port}/api/payroll`;

  assert.equal((await fetch(`${base}/forms/state-quarterly?state=TX&year=2026&quarter=1`)).status, 401);
  assert.equal((await fetch(`${base}/forms/state-quarterly?state=ZZ&year=2026&quarter=1`, { headers: { 'x-test-sub': 'owner-1' } })).status, 400);

  const g1 = await (await fetch(`${base}/forms/state-quarterly?state=TX&year=2026&quarter=1`, { headers: { 'x-test-sub': 'owner-1' } })).json();
  assert.equal(g1.stateCode, 'TX');
  assert.equal(g1.employeeCount, 1);
  assert.equal(g1.filingRecord, null);

  // 428 without explicit confirm
  const r428 = await fetch(`${base}/forms/state-quarterly/record`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-test-sub': 'owner-1' },
    body: JSON.stringify({ stateCode: 'TX', year: 2026, quarter: 1, confirmationNumber: 'TX-C3-001', filedOn: '2026-04-20', amountCents: 13_500 }),
  });
  assert.equal(r428.status, 428);

  // 201 with explicit confirm
  const r201 = await fetch(`${base}/forms/state-quarterly/record`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-test-sub': 'owner-1' },
    body: JSON.stringify({ confirm: true, stateCode: 'TX', year: 2026, quarter: 1, confirmationNumber: 'TX-C3-001', filedOn: '2026-04-20', amountCents: 13_500, note: 'TWC portal' }),
  });
  assert.equal(r201.status, 201);
  const created = await r201.json();
  assert.equal(created.filing.confirmationNumber, 'TX-C3-001');

  // Another owner cannot see or delete owner-1's filing confirmation
  const otherGet = await (await fetch(`${base}/forms/state-quarterly?state=TX&year=2026&quarter=1`, { headers: { 'x-test-sub': 'owner-2' } })).json();
  assert.equal(otherGet.filingRecord, null);
  assert.equal(otherGet.employeeCount, 0);
  const otherDel = await fetch(`${base}/forms/state-quarterly/record/${created.filing.filingId}`, {
    method: 'DELETE',
    headers: { 'content-type': 'application/json', 'x-test-sub': 'owner-2' },
    body: JSON.stringify({ confirm: true }),
  });
  assert.equal(otherDel.status, 404);

  // Owner-1 deletes cleanly
  const del = await fetch(`${base}/forms/state-quarterly/record/${created.filing.filingId}`, {
    method: 'DELETE',
    headers: { 'content-type': 'application/json', 'x-test-sub': 'owner-1' },
    body: JSON.stringify({ confirm: true }),
  });
  assert.equal(del.status, 200);
  assert.equal((await del.json()).removed, true);

  // Validation guard
  assert.throws(() => validateStateQuarterlyFilingRecord({ stateCode: 'CA', year: 2026, quarter: 5, confirmationNumber: 'X', filedOn: '2026-04-20', amountCents: 0 }), /quarter/);
});
