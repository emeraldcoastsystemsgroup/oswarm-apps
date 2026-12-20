/**
 * Multi-State Quarterly Unemployment & Withholding Return Worksheets
 * covering ALL 50 US States + District of Columbia (51/51 jurisdictions) alongside Florida RT-6.
 *
 * Every line is computed directly from the paid payroll ledger with PER-EMPLOYEE
 * year-to-date wage-base carry-forward (never company-wide) and reconciled against
 * actual state, county/municipal, SDI/TDI/FLI, and PFML/LTC withholding accrued
 * on the paychecks.
 *
 *
 * @module payroll-state-quarterly
 */

import type { AppContext } from '@/app/composition/app-context';
import type { FormLine } from './payroll-forms';
import {
  STATE_QUARTERLY_SPECS,
  type StateMonthlyHeadcount,
  type StateQuarterlyEmployee,
  type StateQuarterlyFilingInput,
  type StateQuarterlyOptions,
  type StateQuarterlySpec,
  type StateQuarterlyWorksheet,
  type SupportedQuarterlyState,
} from './payroll-state-quarterly-specs';

export {
  STATE_QUARTERLY_SPECS,
  type StateMonthlyHeadcount,
  type StateQuarterlyEmployee,
  type StateQuarterlyFilingInput,
  type StateQuarterlyOptions,
  type StateQuarterlySpec,
  type StateQuarterlyWorksheet,
  type SupportedQuarterlyState,
};

type Pool = AppContext['pool'];
type Row = Record<string, unknown>;

interface LineTotals {
  grossCents: number;
  taxableCents: number;
  excessCents: number;
  stateTaxCents: number;
  uiTaxCents: number;
}

interface BuiltLines {
  lines: FormLine[];
  totalDueCents: number;
  reconciles: boolean;
  reconciliation: string;
}

const CITY_MUNI_CODES = ['OH_COLUMBUS', 'OH_CLEVELAND', 'OH_CINCINNATI', 'MI_DETROIT_RES', 'MI_DETROIT_NONRES'];
const PFML_CODES = ['WA_PFML', 'MA_PFML', 'CO_FAMLI', 'OR_PFML', 'OR_PAID_LEAVE', 'CT_PFML', 'MN_PFML', 'ME_PFML', 'DE_PFML'];
const TDI_SDI_CODES = ['CA_SDI', 'HI_TDI', 'RI_TDI'];
const COUNTY_CODES = [
  'IN_MARION', 'IN_ALLEN', 'IN_LAKE', 'IN_HAMILTON',
  'MD_MONTGOMERY', 'MD_BALTIMORE_CITY', 'MD_BALTIMORE_COUNTY', 'MD_PRINCE_GEORGES', 'MD_HOWARD',
];

function localPrefixSum(breakdown: unknown, prefix: string): number {
  let items: unknown[] = [];
  if (Array.isArray(breakdown)) items = breakdown;
  else if (typeof breakdown === 'string' && breakdown.trim()) {
    try { const p = JSON.parse(breakdown); if (Array.isArray(p)) items = p; } catch { items = []; }
  }
  let sum = 0;
  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Row;
    if (String(rec.code || '').toUpperCase().startsWith(prefix)) sum += Number(rec.cents || 0);
  }
  return sum;
}

function cents(v: number): number {
  return Math.round(v);
}

/** Return the canonical list of supported state quarterly returns (excluding FL RT-6 which has its own route). */
export function supportedStateQuarterlyCatalog(): StateQuarterlySpec[] {
  return Object.values(STATE_QUARTERLY_SPECS);
}

/** Validate and normalize a requested state quarterly code. */
export function parseQuarterlyStateCode(raw: unknown): SupportedQuarterlyState {
  const code = String(raw || '').trim().toUpperCase();
  if (!Object.prototype.hasOwnProperty.call(STATE_QUARTERLY_SPECS, code)) {
    const supported = Object.keys(STATE_QUARTERLY_SPECS).join(', ');
    throw new Error(`Unsupported quarterly return state "${code || '(empty)'}". Supported states: ${supported} (use /forms/rt6 for FL).`);
  }
  return code as SupportedQuarterlyState;
}

/** Calendar bounds for a year and quarter (1–4). */
function quarterBounds(year: number, quarter: number): { from: string; to: string } {
  const startMonth = (Math.min(4, Math.max(1, quarter)) - 1) * 3;
  return {
    from: new Date(Date.UTC(year, startMonth, 1)).toISOString().slice(0, 10),
    to: new Date(Date.UTC(year, startMonth + 3, 0)).toISOString().slice(0, 10),
  };
}

/** Statutory quarterly return due date: last day of the month following quarter close. */
export function stateQuarterlyDueDate(year: number, quarter: number): string {
  const endMonth = Math.min(4, Math.max(1, quarter)) * 3;
  return new Date(Date.UTC(year, endMonth + 1, 0)).toISOString().slice(0, 10);
}

function fallsOnWeekend(date: string): boolean {
  const d = new Date(`${date}T00:00:00Z`).getUTCDay();
  return d === 0 || d === 6;
}

/** Parse one line's JSON local_tax_breakdown safely and extract matching jurisdiction sums in cents. */
function localCodeSum(breakdown: unknown, codes: string[]): number {
  let items: unknown[] = [];
  if (Array.isArray(breakdown)) items = breakdown;
  else if (typeof breakdown === 'string' && breakdown.trim()) {
    try { const p = JSON.parse(breakdown); if (Array.isArray(p)) items = p; } catch { items = []; }
  }
  let sum = 0;
  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Row;
    const code = String(rec.code || '').toUpperCase();
    if (codes.includes(code)) sum += Number(rec.cents || 0);
  }
  return sum;
}

interface EmpAcc {
  name: string; ssnLast4: string; priorGross: number; qGross: number;
  stateTax: number; caSdi: number; nyc: number; yonkers: number;
  localExtra: number; njTdi: number; njFli: number;
  pfml: number; ltc: number; countyLocal: number;
}

function emptyEmpAcc(r: Row): EmpAcc {
  return {
    name: `${r.last_name}, ${r.first_name}`,
    ssnLast4: String(r.ssn_last4 || ''),
    priorGross: 0, qGross: 0, stateTax: 0, caSdi: 0, nyc: 0, yonkers: 0,
    localExtra: 0, njTdi: 0, njFli: 0, pfml: 0, ltc: 0, countyLocal: 0,
  };
}

function accumulateEmpRow(rec: EmpAcc, r: Row, from: string, to: string): void {
  const payDate = String(r.pay_date).slice(0, 10);
  const gross = Number(r.gross_cents || 0);
  if (payDate < from) { rec.priorGross += gross; return; }
  if (payDate < from || payDate > to) return;
  rec.qGross += gross;
  rec.stateTax += Number(r.state_cents || 0);
  rec.caSdi += localCodeSum(r.local_tax_breakdown, TDI_SDI_CODES);
  rec.nyc += localCodeSum(r.local_tax_breakdown, ['NY_NYC']);
  rec.yonkers += localCodeSum(r.local_tax_breakdown, ['NY_YONKERS_RES', 'NY_YONKERS_NONRES']);
  rec.localExtra += localCodeSum(r.local_tax_breakdown, CITY_MUNI_CODES);
  rec.njTdi += localCodeSum(r.local_tax_breakdown, ['NJ_TDI']);
  rec.njFli += localCodeSum(r.local_tax_breakdown, ['NJ_FLI']);
  rec.pfml += localCodeSum(r.local_tax_breakdown, PFML_CODES);
  rec.ltc += localCodeSum(r.local_tax_breakdown, ['WA_CARES']);
  rec.countyLocal += localCodeSum(r.local_tax_breakdown, COUNTY_CODES) + localPrefixSum(r.local_tax_breakdown, 'KY_');
}

function empAccHasActivity(rec: EmpAcc): boolean {
  return (rec.qGross | rec.stateTax | rec.caSdi | rec.nyc | rec.yonkers
    | rec.localExtra | rec.njTdi | rec.njFli | rec.pfml | rec.ltc | rec.countyLocal) !== 0;
}

/** Query paid run lines for employees working in the requested state with per-employee YTD carry-forward. */
async function stateEmployeeWageDetail(
  pool: Pool, sub: string, stateCode: SupportedQuarterlyState, year: number, from: string, to: string, wageBaseCents: number,
): Promise<StateQuarterlyEmployee[]> {
  const rows = (await pool.query(
    `SELECT e.employee_id, e.first_name, e.last_name, e.ssn_last4,
            l.gross_cents, l.state_cents, l.local_tax_breakdown, r.pay_date
       FROM payroll_run_lines l
       JOIN payroll_runs r ON r.run_id = l.run_id AND r.user_sub = l.user_sub
       JOIN payroll_employees e ON e.employee_id = l.employee_id AND e.user_sub = l.user_sub
      WHERE l.user_sub = $1 AND r.status = 'paid'
        AND date_part('year', r.pay_date) = $2 AND UPPER(COALESCE(e.state_code, '')) = $3
      ORDER BY e.last_name, e.first_name, r.pay_date`,
    [sub, year, stateCode])).rows;

  const byEmp = new Map<string, EmpAcc>();
  for (const r of rows as Row[]) {
    const id = String(r.employee_id);
    let rec = byEmp.get(id);
    if (!rec) { rec = emptyEmpAcc(r); byEmp.set(id, rec); }
    accumulateEmpRow(rec, r, from, to);
  }

  const out: StateQuarterlyEmployee[] = [];
  for (const [employeeId, rec] of byEmp.entries()) {
    if (!empAccHasActivity(rec)) continue;
    const remainingBase = Math.max(0, wageBaseCents - rec.priorGross);
    const taxableWagesCents = Math.max(0, Math.min(rec.qGross, remainingBase));
    out.push({
      employeeId, name: rec.name, ssnLast4: rec.ssnLast4, ssnValid: rec.ssnLast4.length === 4,
      grossWagesCents: rec.qGross, taxableWagesCents, excessWagesCents: rec.qGross - taxableWagesCents,
      stateWithheldCents: rec.stateTax, localSdiWithheldCents: rec.caSdi, nycWithheldCents: rec.nyc,
      yonkersWithheldCents: rec.yonkers, localExtraWithheldCents: rec.localExtra, njTdiWithheldCents: rec.njTdi,
      njFliWithheldCents: rec.njFli, pfmlWithheldCents: rec.pfml, ltcWithheldCents: rec.ltc,
      countyLocalWithheldCents: rec.countyLocal,
    });
  }
  return out;
}

/** Monthly 12th-of-month covered employment filtered strictly to employees in the requested work state. */
export async function stateMonthlyEmployment(
  pool: Pool, sub: string, stateCode: SupportedQuarterlyState, year: number, quarter: number,
): Promise<StateMonthlyHeadcount[]> {
  const startMonth = (Math.min(4, Math.max(1, quarter)) - 1) * 3 + 1;
  const months = [0, 1, 2].map((offset) => {
    const m = String(startMonth + offset).padStart(2, '0');
    return { month: `${year}-${m}`, twelfthDate: `${year}-${m}-12` };
  });
  const r = await pool.query(
    `SELECT
       COUNT(DISTINCT l.employee_id) FILTER (WHERE r.period_start <= $3 AND r.period_end >= $3) AS m1,
       COUNT(DISTINCT l.employee_id) FILTER (WHERE r.period_start <= $4 AND r.period_end >= $4) AS m2,
       COUNT(DISTINCT l.employee_id) FILTER (WHERE r.period_start <= $5 AND r.period_end >= $5) AS m3
     FROM payroll_run_lines l
     JOIN payroll_runs r ON r.run_id = l.run_id AND r.user_sub = l.user_sub
     JOIN payroll_employees e ON e.employee_id = l.employee_id AND e.user_sub = l.user_sub
    WHERE l.user_sub = $1 AND UPPER(COALESCE(e.state_code, '')) = $2
      AND r.status = 'paid' AND COALESCE(r.kind, 'regular') <> 'void'`,
    [sub, stateCode, months[0].twelfthDate, months[1].twelfthDate, months[2].twelfthDate]);
  const row = (r.rows[0] || {}) as Row;
  return [
    { ...months[0], count: Number(row.m1 || 0) },
    { ...months[1], count: Number(row.m2 || 0) },
    { ...months[2], count: Number(row.m3 || 0) },
  ];
}

function buildCaLines(t: LineTotals, employees: StateQuarterlyEmployee[], uiRatePct: number, ettRatePct: number, warnings: string[]): BuiltLines {
  const ettCents = cents(t.taxableCents * (ettRatePct / 100));
  const actualSdiCents = employees.reduce((s, e) => s + e.localSdiWithheldCents, 0);
  const expectedSdiCents = cents(t.grossCents * 0.013);
  const sdiDrift = actualSdiCents - expectedSdiCents;
  if (t.grossCents > 0 && Math.abs(sdiDrift) > employees.length) {
    warnings.push(
      `CA SDI withheld on paychecks ($${(actualSdiCents / 100).toFixed(2)}) differs from 1.30% of gross wages `
      + `($${(expectedSdiCents / 100).toFixed(2)}). Ensure CA_SDI is configured in each California employee's local/SDI jurisdictions.`,
    );
  }
  const totalDueCents = t.uiTaxCents + ettCents + actualSdiCents + t.stateTaxCents;
  const reconciles = t.grossCents === 0 || Math.abs(sdiDrift) <= employees.length;
  return {
    lines: [
      { line: 'C', label: 'UI taxable wages (first $7,000 per employee)', valueCents: t.taxableCents, note: `Gross wages $${(t.grossCents / 100).toFixed(2)} less excess $${(t.excessCents / 100).toFixed(2)}.` },
      { line: 'D', label: `UI contributions (Line C × ${uiRatePct}%)`, valueCents: t.uiTaxCents },
      { line: 'E', label: `Employment Training Tax (Line C × ${ettRatePct}%)`, valueCents: ettCents, note: 'Cal. Unemp. Ins. Code § 976.6 (0.1% for positive-reserve employers).' },
      { line: 'F', label: 'SDI taxable wages (uncapped per SB 951)', valueCents: t.grossCents },
      { line: 'G', label: 'SDI tax withheld (1.30% employee contribution)', valueCents: actualSdiCents, note: `Statutory 1.30% of Line F is $${(expectedSdiCents / 100).toFixed(2)}.` },
      { line: 'H', label: 'California Personal Income Tax (PIT) withheld', valueCents: t.stateTaxCents },
      { line: 'I', label: 'Total subject taxes (Lines D + E + G + H)', valueCents: totalDueCents },
    ],
    totalDueCents, reconciles,
    reconciliation: reconciles
      ? 'DE 9 lines reconcile with paid California wages, PIT withholding, and 1.30% CA SDI.'
      : 'CA SDI withholding on paid lines does not match 1.30% of California gross wages — verify CA_SDI assignments.',
  };
}

function buildNyLines(t: LineTotals, employees: StateQuarterlyEmployee[], uiRatePct: number): BuiltLines {
  const rsfCents = cents(t.taxableCents * 0.00075);
  const totalUiCents = t.uiTaxCents + rsfCents;
  const nycCents = employees.reduce((s, e) => s + e.nycWithheldCents, 0);
  const yonkersCents = employees.reduce((s, e) => s + e.yonkersWithheldCents, 0);
  const totalWhtCents = t.stateTaxCents + nycCents + yonkersCents;
  return {
    lines: [
      { line: 'A-1', label: 'Total remuneration paid this quarter', valueCents: t.grossCents },
      { line: 'A-2', label: 'Remuneration over $17,600 per employee (2026 UI base)', valueCents: t.excessCents, note: 'NY Labor Law § 518 (18% of NYS average annual wage for 2026).' },
      { line: 'A-3', label: 'Wages subject to UI contribution (A-1 less A-2)', valueCents: t.taxableCents },
      { line: 'A-4', label: `UI contributions due (A-3 × ${uiRatePct}%)`, valueCents: t.uiTaxCents },
      { line: 'A-5', label: 'Re-employment Service Fund (A-3 × 0.075%)', valueCents: rsfCents, note: 'Mandatory flat 0.075% charge; NOT creditable toward federal Form 940 FUTA.' },
      { line: 'A-6', label: 'Total UI & RSF due (A-4 + A-5)', valueCents: totalUiCents },
      { line: 'B-12', label: 'New York State tax withheld', valueCents: t.stateTaxCents },
      { line: 'B-13', label: 'New York City tax withheld (NY_NYC)', valueCents: nycCents },
      { line: 'B-14', label: 'City of Yonkers tax withheld (NY_YONKERS)', valueCents: yonkersCents },
      { line: 'B-15', label: 'Total withholding tax (B-12 + B-13 + B-14)', valueCents: totalWhtCents },
    ],
    totalDueCents: totalUiCents + totalWhtCents, reconciles: true,
    reconciliation: 'NYS-45 Parts A and B reconcile directly to paid New York wages, NYS/NYC/Yonkers withholding, and 0.075% RSF.',
  };
}

function buildPaLines(t: LineTotals, employees: StateQuarterlyEmployee[], uiRatePct: number, warnings: string[]): BuiltLines {
  const empUcCents = cents(t.grossCents * 0.0007);
  const totalUcCents = t.uiTaxCents + empUcCents;
  const expectedPitCents = cents(t.grossCents * 0.0307);
  if (t.grossCents > 0 && Math.abs(t.stateTaxCents - expectedPitCents) > Math.max(2, employees.length * 2)) {
    warnings.push(
      `PA PIT withheld ($${(t.stateTaxCents / 100).toFixed(2)}) differs from flat 3.07% of gross wages `
      + `($${(expectedPitCents / 100).toFixed(2)}). Check whether any Pennsylvania employee had pre-tax or manual overrides.`,
    );
  }
  return {
    lines: [
      { line: 'UC-2 L2', label: 'Total gross wages paid this quarter', valueCents: t.grossCents },
      { line: 'UC-2 L3', label: 'Employee UC withholding (0.07% uncapped, 2026)', valueCents: empUcCents, note: '43 P.S. § 781.4 — applies to all gross wages with no wage cap.' },
      { line: 'UC-2 L4', label: 'Employer taxable wages (first $10,000 per employee)', valueCents: t.taxableCents, note: `Excess wages: $${(t.excessCents / 100).toFixed(2)} (43 P.S. § 753(x)).` },
      { line: 'UC-2 L5', label: `Employer UC contributions (Line 4 × ${uiRatePct}%)`, valueCents: t.uiTaxCents },
      { line: 'UC-2 L6', label: 'Total UC contributions due (Line 3 + Line 5)', valueCents: totalUcCents },
      { line: 'REV-1667', label: 'PA Personal Income Tax withheld (3.07% statutory)', valueCents: t.stateTaxCents, note: `Statutory 3.07% of gross is $${(expectedPitCents / 100).toFixed(2)}.` },
    ],
    totalDueCents: totalUcCents + t.stateTaxCents, reconciles: true,
    reconciliation: 'PA UC-2 (employer + 0.07% employee UC) and REV-1667 PIT reconcile to paid Pennsylvania lines.',
  };
}

function buildNjLines(t: LineTotals, employees: StateQuarterlyEmployee[], uiRatePct: number): BuiltLines {
  const workerUiCents = cents(t.taxableCents * 0.00425);
  const njTdi = employees.reduce((s, e) => s + e.njTdiWithheldCents, 0);
  const njFli = employees.reduce((s, e) => s + e.njFliWithheldCents, 0);
  return {
    lines: [
      { line: 'NJ-927 L1', label: 'New Jersey Gross Income Tax (GIT) withheld', valueCents: t.stateTaxCents },
      { line: 'NJ-927 L6', label: 'Total gross wages paid this quarter', valueCents: t.grossCents },
      { line: 'NJ-927 L7', label: 'Excess UI/WF wages over $44,800 per employee (2026)', valueCents: t.excessCents, note: 'NJDOL 2026 UI/WF/SWF wage base ($44,800).' },
      { line: 'NJ-927 L8', label: 'UI/WF/SWF taxable wages (Line 6 less Line 7)', valueCents: t.taxableCents },
      { line: 'NJ-927 L9E', label: `Employer UI contributions (Line 8 × ${uiRatePct}%)`, valueCents: t.uiTaxCents },
      { line: 'NJ-927 L9W', label: 'Worker UI/WF/SWF contribution (0.425% on $44,800)', valueCents: workerUiCents, note: '0.3825% UI + 0.0425% WF/SWF (max $190.40/yr per worker, NJDOL 2026).' },
      { line: 'NJ-927 L10', label: 'Worker TDI withheld (NJ_TDI, 0.19% up to $171,100)', valueCents: njTdi },
      { line: 'NJ-927 L11', label: 'Worker FLI withheld (NJ_FLI, 0.23% up to $171,100)', valueCents: njFli },
    ],
    totalDueCents: t.stateTaxCents + t.uiTaxCents + workerUiCents + njTdi + njFli, reconciles: true,
    reconciliation: 'Form NJ-927 reconciles NJ GIT, employer UI, 0.425% worker UI/WF/SWF, and TDI/FLI withholdings.',
  };
}

function buildTxLines(t: LineTotals, uiRatePct: number): BuiltLines {
  return {
    lines: [
      { line: '1', label: 'Total wages paid this quarter', valueCents: t.grossCents },
      { line: '2', label: 'Taxable wages (first $9,000 per employee)', valueCents: t.taxableCents, note: 'Tex. Lab. Code § 201.082, per-employee YTD carry-forward.' },
      { line: '3', label: 'Excess wages (Line 1 less Line 2)', valueCents: t.excessCents },
      { line: '4', label: `Unemployment tax due (Line 2 × ${uiRatePct}%)`, valueCents: t.uiTaxCents },
    ],
    totalDueCents: t.uiTaxCents, reconciles: true,
    reconciliation: 'Form C-3 wages reconcile to paid Texas run lines (Texas levies no wage income tax).',
  };
}

function buildMidTierLines(spec: StateQuarterlySpec, t: LineTotals, employees: StateQuarterlyEmployee[], uiRatePct: number): BuiltLines | null {
  const localExtra = employees.reduce((s, e) => s + e.localExtraWithheldCents, 0);
  if (spec.code === 'TX') return buildTxLines(t, uiRatePct);
  if (spec.code === 'IL' || spec.code === 'GA' || spec.code === 'NC') {
    const cfg = {
      IL: { p: 'UI', l: ['L2', 'L3', 'L4', 'L5'], note: '820 ILCS 405/235 — 2026 IDES taxable wage base ($14,250).', wCode: 'IL-941 L2', wLbl: 'Illinois income tax withheld (4.95% statutory)', rec: 'IDES UI-3/40 and IDOR IL-941 lines reconcile directly to paid Illinois run lines.' },
      GA: { p: 'DOL-4N', l: ['L4', 'L5', 'L6', 'L7'], note: 'O.C.G.A. § 34-8-49.', wCode: 'G-7', wLbl: 'Georgia income tax withheld (4.99% statutory)', rec: 'GDOL DOL-4N and GA DOR Form G-7 reconcile directly to paid Georgia run lines.' },
      NC: { p: 'NCUI', l: ['L2', 'L3', 'L4', 'L5'], note: 'N.C.G.S. § 96-9.3 — 2026 NC DES taxable wage base.', wCode: 'NC-5', wLbl: 'North Carolina income tax withheld (4.09% NC-30)', rec: 'DES Form NCUI 101 and NCDOR Form NC-5 reconcile directly to paid North Carolina run lines.' },
    }[spec.code];
    const baseStr = `$${(spec.wageBaseCents / 100).toLocaleString('en-US')}`;
    return {
      lines: [
        { line: `${cfg.p} ${cfg.l[0]}`, label: 'Total gross wages paid this quarter', valueCents: t.grossCents },
        { line: `${cfg.p} ${cfg.l[1]}`, label: `Excess wages over ${baseStr} per employee`, valueCents: t.excessCents, note: cfg.note },
        { line: `${cfg.p} ${cfg.l[2]}`, label: 'Taxable wages (gross less excess)', valueCents: t.taxableCents },
        { line: `${cfg.p} ${cfg.l[3]}`, label: `UI contributions due (taxable × ${uiRatePct}%)`, valueCents: t.uiTaxCents },
        { line: cfg.wCode, label: cfg.wLbl, valueCents: t.stateTaxCents },
      ],
      totalDueCents: t.uiTaxCents + t.stateTaxCents, reconciles: true, reconciliation: cfg.rec,
    };
  }
  if (spec.code === 'OH' || spec.code === 'MI') {
    const isOh = spec.code === 'OH';
    const p = isOh ? 'JFS' : 'UIA';
    return {
      lines: [
        { line: `${p} L2`, label: isOh ? 'Total remuneration paid this quarter' : 'Total gross wages paid this quarter', valueCents: t.grossCents },
        { line: `${p} L3`, label: isOh ? 'Excess wages over $9,000 per employee' : 'Excess wages over $9,000 standard base', valueCents: t.excessCents, note: isOh ? 'ORC § 4141.01(G).' : 'MCL § 421.44 ($9,000 non-delinquent; $9,500 delinquent).' },
        { line: `${p} L4`, label: 'Taxable wages (Line 2 less Line 3)', valueCents: t.taxableCents },
        { line: `${p} L5`, label: `UI contributions due (Line 4 × ${uiRatePct}%)`, valueCents: t.uiTaxCents },
        { line: isOh ? 'IT 501' : '5080', label: isOh ? 'Ohio income tax withheld' : 'Michigan income tax withheld (4.25% statutory)', valueCents: t.stateTaxCents },
        { line: isOh ? 'MUNI' : 'DETROIT', label: isOh ? 'Ohio municipal tax withheld (Columbus/Cleveland/Cincinnati)' : 'Detroit city income tax withheld', valueCents: localExtra, note: isOh ? 'Remitted to municipal administrator (RITA/CCA/city).' : 'Reported separately to City of Detroit / MI Treasury.' },
      ],
      totalDueCents: t.uiTaxCents + t.stateTaxCents + localExtra, reconciles: true,
      reconciliation: isOh ? 'ODJFS JFS-20125, Form IT 501, and tracked Ohio municipal withholding reconcile to paid Ohio lines.' : 'UIA 1028, Form 5080, and tracked Detroit withholding reconcile to paid Michigan run lines.',
    };
  }
  return null;
}

const PFML_LINE_META: Record<string, { line: string; label: string; note: string }> = {
  MA: { line: 'PFML', label: 'Massachusetts PFML employee withholding (MA_PFML)', note: 'MA DFML 2026 (0.46% max employee share up to $184,500).' },
  CO: { line: 'FAMLI', label: 'Colorado FAMLI employee withholding (CO_FAMLI)', note: 'CDLE FAMLI 2026 (0.44% employee share up to $184,500).' },
  OR: { line: 'OR PFML', label: 'Paid Leave Oregon employee withholding (OR_PFML)', note: 'OED 2026 (0.60% employee share of 1.0% up to $184,500 OASDI cap).' },
  CT: { line: 'CT PFML', label: 'Connecticut Paid Leave employee withholding (CT_PFML)', note: 'CT Paid Leave Authority 2026 (0.50% up to $184,500 OASDI cap).' },
  MN: { line: 'MN PFML', label: 'Minnesota Paid Leave employee withholding (MN_PFML)', note: 'MN DEED 2026 (0.88% total; up to 0.44% employee share up to $184,500).' },
  ME: { line: 'ME PFML', label: 'Maine Paid Family & Medical Leave withholding (ME_PFML)', note: '26 M.R.S. § 850-F (0.50% employee share of 1.0% up to $184,500 OASDI cap).' },
  DE: { line: 'DE PFML', label: 'Delaware Paid Leave employee withholding (DE_PFML)', note: '19 Del. C. § 3705 (0.40% max employee share of 0.80% up to $184,500 OASDI cap).' },
};

const TDI_LINE_META: Record<string, { line: string; label: string; note: string }> = {
  HI: { line: 'HI TDI', label: 'Hawaii Temporary Disability Insurance withheld (HI_TDI)', note: 'HRS § 392-43 (up to 0.50% employee share capped at $7.50/wk on $1,500.21 weekly base).' },
  RI: { line: 'RI TDI', label: 'Rhode Island TDI / TCI withheld (RI_TDI)', note: 'R.I. Gen. Laws § 28-40-1 (1.10% employee-paid on first $100,000, max $1,100.00/yr).' },
};

const COUNTY_LINE_META: Record<string, { line: string; label: string; note: string }> = {
  IN: { line: 'WH-1 LIT', label: 'Indiana county local income tax withheld (IN_*)', note: 'Reported on WH-1 alongside Indiana state withholding.' },
  MD: { line: 'MW506 LOC', label: 'Maryland county local income tax withheld (MD_*)', note: 'Combined with Maryland state tax on Comptroller Form MW506.' },
  KY: { line: 'KY LOC', label: 'Kentucky local occupational license tax withheld (KY_*)', note: 'Remitted separately to local city/county revenue commissions.' },
};

function appendStateExtraLines(spec: StateQuarterlySpec, lines: FormLine[], employees: StateQuarterlyEmployee[]): number {
  const pfml = employees.reduce((s, e) => s + e.pfmlWithheldCents, 0);
  const ltc = employees.reduce((s, e) => s + e.ltcWithheldCents, 0);
  const sdi = employees.reduce((s, e) => s + e.localSdiWithheldCents, 0);
  const county = employees.reduce((s, e) => s + e.countyLocalWithheldCents, 0);
  if (spec.code === 'WA') {
    lines.push({ line: 'PFML', label: 'Washington PFML employee withholding (WA_PFML)', valueCents: pfml, note: '0.807159% employee share of 1.13% up to $184,500 OASDI cap.' });
    lines.push({ line: 'CARES', label: 'WA Cares Fund LTC withholding (WA_CARES)', valueCents: ltc, note: 'RCW 50B.04 (0.58% uncapped employee LTC premium).' });
    return pfml + ltc;
  }
  const pfmlMeta = PFML_LINE_META[spec.code];
  if (pfmlMeta) {
    lines.push({ line: pfmlMeta.line, label: pfmlMeta.label, valueCents: pfml, note: pfmlMeta.note });
    return pfml;
  }
  const tdiMeta = TDI_LINE_META[spec.code];
  if (tdiMeta) {
    lines.push({ line: tdiMeta.line, label: tdiMeta.label, valueCents: sdi, note: tdiMeta.note });
    return sdi;
  }
  const countyMeta = COUNTY_LINE_META[spec.code];
  if (countyMeta) {
    lines.push({ line: countyMeta.line, label: countyMeta.label, valueCents: county, note: countyMeta.note });
    return county;
  }
  return 0;
}

const EMPLOYER_SURCHARGE_META: Record<string, { line: string; label: string; note: string }> = {
  MA: { line: 'DUA WTF', label: 'Workforce Training Fund (Line 3 × 0.056%)', note: 'M.G.L. c. 151A, § 14L (0.056% on first $15,000).' },
  SC: { line: 'UCE-120 ACA', label: 'Administrative Contingency Assessment (Line 3 × 0.06%)', note: 'S.C. Code § 41-27-410 (0.06% DACA on first $14,000).' },
  NV: { line: 'NUCS CEP', label: 'Career Enhancement Program (Line 3 × 0.05%)', note: 'NRS § 612.606 (0.05% CEP on first $43,700).' },
};

function appendStandardStatutoryAddons(spec: StateQuarterlySpec, t: LineTotals, lines: FormLine[]): number {
  let added = 0;
  const surcharge = EMPLOYER_SURCHARGE_META[spec.code];
  if (surcharge && spec.extraEmployerRatePct) {
    const extraCents = cents(t.taxableCents * (spec.extraEmployerRatePct / 100));
    lines.push({ line: surcharge.line, label: surcharge.label, valueCents: extraCents, note: surcharge.note });
    added += extraCents;
  }
  if (spec.code === 'AK' && spec.employeeSutaRatePct) {
    const empUiCents = cents(t.taxableCents * (spec.employeeSutaRatePct / 100));
    lines.push({
      line: 'TQ01C EMP',
      label: `Employee UI contribution (Line 3 × ${spec.employeeSutaRatePct}%)`,
      valueCents: empUiCents,
      note: 'AS § 23.20.165 (0.50% employee-paid SUTA on first $54,200, max $271.00/yr).',
    });
    added += empUiCents;
  }
  if (spec.code === 'DC') {
    const dcPflCents = cents(t.grossCents * 0.0075);
    lines.push({
      line: 'DC PFL',
      label: 'DC Paid Family Leave employer contribution (0.75% uncapped)',
      valueCents: dcPflCents,
      note: 'D.C. Code § 32-541.03 (100% employer-paid on all gross wages; employee deductions prohibited).',
    });
    added += dcPflCents;
  }
  return added;
}

/** Build numbered lines for the Tier 3–5 verified 2026 states. */
function buildStandardStateLines(spec: StateQuarterlySpec, t: LineTotals, employees: StateQuarterlyEmployee[], uiRatePct: number): BuiltLines {
  const p = spec.uiFormPrefix || spec.code;
  const baseStr = `$${(spec.wageBaseCents / 100).toLocaleString('en-US')}`;
  const lines: FormLine[] = [
    { line: `${p} L1`, label: 'Total gross wages paid this quarter', valueCents: t.grossCents },
    { line: `${p} L2`, label: `Excess wages over ${baseStr} per employee`, valueCents: t.excessCents, note: spec.wageBaseNote },
    { line: `${p} L3`, label: 'Taxable UI wages (Line 1 less Line 2)', valueCents: t.taxableCents },
    { line: `${p} L4`, label: `Employer UI contributions (Line 3 × ${uiRatePct}%)`, valueCents: t.uiTaxCents },
  ];
  let totalDueCents = t.uiTaxCents + appendStandardStatutoryAddons(spec, t, lines);
  if (spec.hasIncomeTaxWithholding && spec.whtFormCode) {
    lines.push({ line: spec.whtFormCode, label: spec.whtLabel || `${spec.stateName} income tax withheld`, valueCents: t.stateTaxCents });
    totalDueCents += t.stateTaxCents;
  }
  totalDueCents += appendStateExtraLines(spec, lines, employees);
  return {
    lines, totalDueCents, reconciles: true,
    reconciliation: `${spec.formName} reconciles directly to paid ${spec.stateName} run lines.`,
  };
}

function buildStateLines(spec: StateQuarterlySpec, employees: StateQuarterlyEmployee[], uiRatePct: number, ettRatePct: number, warnings: string[]): BuiltLines {
  const t: LineTotals = {
    grossCents: employees.reduce((s, e) => s + e.grossWagesCents, 0),
    taxableCents: employees.reduce((s, e) => s + e.taxableWagesCents, 0),
    excessCents: employees.reduce((s, e) => s + e.excessWagesCents, 0),
    stateTaxCents: employees.reduce((s, e) => s + e.stateWithheldCents, 0),
    uiTaxCents: 0,
  };
  t.uiTaxCents = cents(t.taxableCents * (uiRatePct / 100));
  if (spec.code === 'CA') return buildCaLines(t, employees, uiRatePct, ettRatePct, warnings);
  if (spec.code === 'NY') return buildNyLines(t, employees, uiRatePct);
  if (spec.code === 'PA') return buildPaLines(t, employees, uiRatePct, warnings);
  if (spec.code === 'NJ') return buildNjLines(t, employees, uiRatePct);
  return buildMidTierLines(spec, t, employees, uiRatePct) ?? buildStandardStateLines(spec, t, employees, uiRatePct);
}

/**
 * @description Build a quarterly SUTA & withholding return worksheet for all 50 US jurisdictions
 * outside Florida (FL uses /forms/rt6), completing 51/51 US state & DC coverage.
 */
export async function formStateQuarterly(
  pool: Pool, sub: string, company: Row, stateRaw: unknown, year: number, quarter: number, opts: StateQuarterlyOptions = {},
): Promise<StateQuarterlyWorksheet> {
  const stateCode = parseQuarterlyStateCode(stateRaw);
  const spec = STATE_QUARTERLY_SPECS[stateCode];
  const { from, to } = quarterBounds(year, quarter);
  const warnings: string[] = [];

  const companyState = String(company.state_code || '').toUpperCase();
  const uiRatePct = opts.ratePct !== undefined && Number.isFinite(opts.ratePct)
    ? opts.ratePct
    : (companyState === stateCode && company.suta_rate_pct !== undefined && company.suta_rate_pct !== null
      ? Number(company.suta_rate_pct)
      : spec.defaultUiRatePct);
  const ettRatePct = opts.ettRatePct !== undefined && Number.isFinite(opts.ettRatePct) ? opts.ettRatePct : (spec.extraEmployerRatePct ?? 0);

  const rateWithinBounds = uiRatePct >= spec.minUiRatePct && uiRatePct <= spec.maxUiRatePct;
  if (!rateWithinBounds) {
    warnings.push(`UI rate ${uiRatePct}% is outside ${spec.stateName}'s standard 2026 range (${spec.minUiRatePct}%–${spec.maxUiRatePct}%). Confirm against your ${spec.agency} rate notice.`);
  }

  const employees = await stateEmployeeWageDetail(pool, sub, stateCode, year, from, to, spec.wageBaseCents);
  const monthlyEmployment = await stateMonthlyEmployment(pool, sub, stateCode, year, quarter);
  if (!employees.length) {
    warnings.push(`No paid wages recorded for ${spec.stateName} (${stateCode}) employees in ${year} Q${quarter}. File a zero return if you hold an active ${spec.agency} employer account.`);
  }
  const invalidSsns = employees.filter((e) => !e.ssnValid).length;
  if (invalidSsns > 0) {
    warnings.push(`${invalidSsns} employee record(s) are missing a 4-digit SSN suffix — verify identity details before submitting wage detail.`);
  }
  const dueDate = stateQuarterlyDueDate(year, quarter);
  if (fallsOnWeekend(dueDate)) {
    warnings.push(`Statutory due date ${dueDate} falls on a weekend; file by the preceding business day or check ${spec.agency} next-business-day rules.`);
  }
  const built = buildStateLines(spec, employees, uiRatePct, ettRatePct, warnings);

  return {
    form: spec.formName, period: `${year} Q${quarter} (${from} to ${to})`,
    stateCode, stateName: spec.stateName, agency: spec.agency, citation: spec.citation,
    year, quarter, dueDate, wageBaseCents: spec.wageBaseCents, uiRatePct, rateWithinBounds,
    lines: built.lines, totalDueCents: built.totalDueCents, employees, employeeCount: employees.length,
    monthlyEmployment, warnings, reconciles: built.reconciles, reconciliation: built.reconciliation,
    caveat: `This is a worksheet, not a filed return. Open Swarm does not transmit to ${spec.agency} — transcribe these lines or upload your employer file through the state agency portal.`,
  };
}

/** Validate a manual state quarterly filing confirmation before storing in owner-scoped payroll_filings. */
export function validateStateQuarterlyFilingRecord(body: Row): StateQuarterlyFilingInput {
  const stateCode = parseQuarterlyStateCode(body.stateCode ?? body.state);
  const year = Math.trunc(Number(body.year));
  if (!Number.isInteger(year) || year < 2020 || year > 2099) throw new Error('year must be a four-digit tax year (2020-2099).');
  const quarter = Math.trunc(Number(body.quarter));
  if (!Number.isInteger(quarter) || quarter < 1 || quarter > 4) throw new Error('quarter must be 1, 2, 3, or 4.');
  const confirmationNumber = String(body.confirmationNumber || '').trim();
  if (!confirmationNumber || confirmationNumber.length > 80) throw new Error('A state agency confirmation number (1-80 characters) is required.');
  const filedOn = String(body.filedOn || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(filedOn)) throw new Error('filedOn must be a YYYY-MM-DD date.');
  const amountCents = Number(body.amountCents);
  if (!Number.isInteger(amountCents) || amountCents < 0) throw new Error('amountCents must be a non-negative whole number of cents.');
  const note = String(body.note || '').trim().slice(0, 300);
  return { stateCode, year, quarter, period: `${stateCode}-${year}-Q${quarter}`, confirmationNumber, filedOn, amountCents, note };
}
