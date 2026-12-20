/**
 * Reports that connect payroll to the rest of the business.
 *
 * Two of these are the difference between a calculator and a system:
 *
 * GL JOURNAL — payroll's output is an accounting entry, and without one the
 * numbers never reach the books. Gross wages are an expense, every withholding
 * is a LIABILITY the employer holds and later remits (not a reduction of
 * expense), net pay is cash out, and the employer's own taxes are a second
 * expense with a matching liability. The entry must balance to the cent, and the
 * generator asserts that rather than trusting it.
 *
 * DEPOSIT SCHEDULE — federal employment taxes are not due quarterly, which is
 * the mistake the v1 quarterly-liability report invited. A monthly depositor owes
 * by the 15th of the following month; a semiweekly depositor owes on a Wednesday
 * or Friday depending on the payday; and taxes ACCUMULATING to $100,000 within
 * a deposit period are due the NEXT BUSINESS DAY regardless of status. Reporting
 * the quarter total tells an employer nothing about whether they are already late.
 *
 *
 * @module payroll-reports
 */

import type { AppContext } from '@/app/composition/app-context';
import { deductionCode } from './payroll-codes';
import {
  buildDepositSchedule, buildFutaSchedule, reconcileDepositConfirmations,
  type DepositConfirmation, type DepositSchedule,
} from './payroll-deposits';
import { isoDate, money, type Row } from './payroll-store';

type Pool = AppContext['pool'];

/** One side of a journal entry. */
export interface JournalLine {
  account: string;
  label: string;
  debitCents: number;
  creditCents: number;
  department?: string;
}

/** A balanced journal entry for one pay run. */
export interface Journal {
  runId: string;
  payDate: string;
  lines: JournalLine[];
  totalDebitsCents: number;
  totalCreditsCents: number;
  balanced: boolean;
}

/** Chart-of-accounts codes. Deliberately conventional; an export maps them. */
const ACCT = {
  wageExpense: '6000',
  employerTaxExpense: '6010',
  fitPayable: '2100',
  ficaPayable: '2110',
  statePayable: '2120',
  futaPayable: '2130',
  sutaPayable: '2140',
  deductionsPayable: '2150',
  cash: '1000',
};

/**
 * @description Build the balancing journal entry for one paid run.
 *
 * Withholdings are credited to LIABILITY accounts because the employer is
 * holding someone else's money until it is remitted — booking them against wage
 * expense (a common shortcut) understates both payroll cost and what is owed.
 * @param pool - Postgres pool.
 * @param sub - Owning OIDC sub.
 * @param runId - The run to post.
 * @returns The journal, with a computed balance check.
 */
export async function runJournal(pool: Pool, sub: string, runId: string): Promise<Journal | null> {
  const run = (await pool.query(
    'SELECT run_id, pay_date FROM payroll_runs WHERE run_id = $1 AND user_sub = $2', [runId, sub])).rows[0];
  if (!run) return null;

  const t = (await pool.query(
    `SELECT COALESCE(SUM(l.gross_cents),0) gross, COALESCE(SUM(l.fit_cents),0) fit,
            COALESCE(SUM(l.ss_cents + l.medicare_cents + l.addl_medicare_cents),0) fica_ee,
            COALESCE(SUM(l.state_cents),0) state,
            COALESCE(SUM(l.pretax_cents + l.posttax_cents),0) deductions,
            COALESCE(SUM(l.net_cents),0) net,
            COALESCE(SUM(l.er_ss_cents + l.er_medicare_cents),0) fica_er,
            COALESCE(SUM(l.futa_cents),0) futa, COALESCE(SUM(l.suta_cents),0) suta,
            COALESCE(SUM(l.imputed_cents),0) imputed, COALESCE(SUM(l.tips_cents),0) tips
       FROM payroll_run_lines l WHERE l.user_sub = $1 AND l.run_id = $2`, [sub, runId])).rows[0];

  const n = (k: string) => Number(t[k] || 0);
  const lines: JournalLine[] = [];
  const push = (account: string, label: string, debit: number, credit: number) => {
    if (debit === 0 && credit === 0) return;
    lines.push({ account, label, debitCents: debit, creditCents: credit });
  };

  // Imputed income and reported cash tips are wages that never became cash, so
  // they are backed out of the credit side rather than shown as money paid.
  const nonCashWages = n('imputed') + n('tips');

  push(ACCT.wageExpense, 'Gross wages', n('gross'), 0);
  push(ACCT.employerTaxExpense, 'Employer payroll taxes', n('fica_er') + n('futa') + n('suta'), 0);
  push(ACCT.fitPayable, 'Federal income tax withheld', 0, n('fit'));
  push(ACCT.ficaPayable, 'FICA payable (employee + employer)', 0, n('fica_ee') + n('fica_er'));
  push(ACCT.statePayable, 'State income tax withheld', 0, n('state'));
  push(ACCT.futaPayable, 'FUTA payable', 0, n('futa'));
  push(ACCT.sutaPayable, 'SUTA payable', 0, n('suta'));
  push(ACCT.deductionsPayable, 'Employee deductions payable', 0, n('deductions'));
  push(ACCT.cash, 'Net pay', 0, n('net'));
  // The balancing contra for wages that were taxed but never paid in cash.
  push(ACCT.wageExpense, 'Less: imputed income and reported cash tips (non-cash wages)', 0, nonCashWages);

  const totalDebitsCents = lines.reduce((a, l) => a + l.debitCents, 0);
  const totalCreditsCents = lines.reduce((a, l) => a + l.creditCents, 0);
  return {
    runId: String(run.run_id), payDate: isoDate(run.pay_date), lines,
    totalDebitsCents, totalCreditsCents, balanced: totalDebitsCents === totalCreditsCents,
  };
}

/**
 * @description The federal employment-tax deposit schedule for a year.
 *
 * Liability per payday = federal income tax withheld + BOTH halves of FICA
 * (26 CFR 31.6302-1(e)(1): the employee tax under section 3102, the employer
 * tax under section 3111 and the income tax withheld under section 3402). A
 * void is a paid run of negated amounts on its own pay date, so it counts
 * against the period it falls in. Grouping, due dates, the One-Day rule and the
 * $2,500 test are payroll-deposits, which reads the IRS legal-holiday calendar.
 * @param pool - Postgres pool.
 * @param sub - Owning OIDC sub.
 * @param year - Tax year.
 * @param depositorStatus - 'monthly' or 'semiweekly'.
 * @param today - Today, YYYY-MM-DD.
 * @returns Obligations by deposit period, any forced status change, and the quarter summary.
 */
export async function depositSchedule(
  pool: Pool, sub: string, year: number, depositorStatus: string, today: string,
): Promise<DepositSchedule> {
  const rows = (await pool.query(
    `SELECT r.pay_date,
            COALESCE(SUM(l.fit_cents + l.ss_cents + l.medicare_cents + l.addl_medicare_cents
                       + l.er_ss_cents + l.er_medicare_cents),0) AS liability,
            COALESCE(SUM(l.futa_cents),0) AS futa
       FROM payroll_run_lines l
       JOIN payroll_runs r ON r.run_id = l.run_id AND r.user_sub = l.user_sub
      WHERE l.user_sub = $1 AND r.status = 'paid' AND date_part('year', r.pay_date) = $2
      GROUP BY r.pay_date ORDER BY r.pay_date`, [sub, year])).rows;
  const paydays = rows.map((r: Row) => ({ payDate: isoDate(r.pay_date), liabilityCents: Number(r.liability || 0) }));
  const quarterFuta: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
  for (const r of rows) {
    const q = Math.floor((Number(isoDate(r.pay_date).slice(5, 7)) - 1) / 3) + 1;
    quarterFuta[q] = (quarterFuta[q] || 0) + Number(r.futa || 0);
  }
  const filingRows = (await pool.query(
    `SELECT filing_id, period, totals, note, produced_at
       FROM payroll_filings
      WHERE user_sub = $1 AND kind = 'eftps_deposit'
      ORDER BY produced_at ASC`, [sub])).rows;
  const confirmations: DepositConfirmation[] = [];
  for (const f of filingRows) {
    const t = (typeof f.totals === 'string' ? JSON.parse(f.totals) : f.totals || {}) as Row;
    if (Number(t.year) !== year) continue;
    confirmations.push({
      filingId: String(f.filing_id || ''), periodKey: String(f.period || ''),
      taxKind: t.taxKind === '940' ? '940' : '941', year: Number(t.year), quarter: Number(t.quarter) || 1,
      dueDate: t.dueDate ? String(t.dueDate) : null,
      confirmationNumber: String(t.confirmationNumber || ''),
      depositedOn: String(t.depositedOn || ''), amountCents: money(t.amountCents),
      note: String(f.note || ''), recordedAt: f.produced_at ? new Date(String(f.produced_at)).toISOString() : '',
    });
  }
  const base = buildDepositSchedule(paydays, depositorStatus === 'semiweekly' ? 'semiweekly' : 'monthly', year, today);
  return reconcileDepositConfirmations(base, buildFutaSchedule(quarterFuta, year), confirmations, today);
}

/** Every deduction taken in a period, by code — what each payee is owed. */
export async function deductionRegister(pool: Pool, sub: string, from: string, to: string): Promise<Row[]> {
  return (await pool.query(
    `SELECT d.code, COUNT(DISTINCT d.employee_id) AS employees,
            COALESCE(SUM(d.applied_cents),0) AS applied_cents,
            COALESCE(SUM(d.arrears_added_cents),0) AS arrears_added_cents
       FROM payroll_line_deductions d
       JOIN payroll_runs r ON r.run_id = d.run_id AND r.user_sub = d.user_sub
      WHERE d.user_sub = $1 AND r.status = 'paid' AND r.pay_date BETWEEN $2 AND $3
      GROUP BY d.code ORDER BY d.code`, [sub, from, to])).rows;
}

/** Payroll cost by department — the allocation an accountant needs to post. */
export async function laborDistribution(pool: Pool, sub: string, from: string, to: string): Promise<Row[]> {
  return (await pool.query(
    `SELECT COALESCE(NULLIF(e.department,''),'(unassigned)') AS department,
            COALESCE(NULLIF(e.cost_center,''),'(none)') AS cost_center,
            COUNT(DISTINCT l.employee_id) AS employees,
            COALESCE(SUM(l.gross_cents),0) AS gross_cents,
            COALESCE(SUM(l.er_ss_cents + l.er_medicare_cents + l.futa_cents + l.suta_cents),0) AS employer_tax_cents
       FROM payroll_run_lines l
       JOIN payroll_runs r ON r.run_id = l.run_id AND r.user_sub = l.user_sub
       JOIN payroll_employees e ON e.employee_id = l.employee_id AND e.user_sub = l.user_sub
      WHERE l.user_sub = $1 AND r.status = 'paid' AND r.pay_date BETWEEN $2 AND $3
      GROUP BY 1, 2 ORDER BY 1, 2`, [sub, from, to])).rows;
}

/** One withheld garnishment line to remit to an agency for a single pay date. */
export interface GarnishmentRemittanceItem {
  payDate: string;
  periodStart: string;
  periodEnd: string;
  runId: string;
  voided: boolean;
  voidedByRunId: string | null;
  employeeId: string;
  employeeName: string;
  electionId: string;
  code: string;
  orderLabel: string;
  payee: string;
  caseNumber: string;
  requestedCents: number;
  withheldCents: number;
  arrearsCents: number;
  remittableCents: number;
  orderYtdCents: number;
  orderLifetimeCents: number;
  orderArrearsCents: number;
  levyRemainingCents: number | null;
  missingRemittanceInfo: string[];
}

/** Per-order remittance rollup across pay dates in the requested window. */
export interface GarnishmentOrderRemittanceTotal {
  electionId: string;
  code: string;
  orderLabel: string;
  employeeId: string;
  employeeName: string;
  payee: string;
  caseNumber: string;
  payDates: string[];
  paymentCount: number;
  totalWithheldCents: number;
  currentArrearsCents: number;
  levyRemainingCents: number | null;
  missingRemittanceInfo: string[];
}

/** Full per-order garnishment remittance report for a pay-date range. */
export interface GarnishmentRemittanceReport {
  from: string;
  to: string;
  includeVoided: boolean;
  items: GarnishmentRemittanceItem[];
  totalsByOrder: GarnishmentOrderRemittanceTotal[];
  totalWithheldCents: number;
  totalArrearsCents: number;
  remittableCount: number;
  voidedCount: number;
  note: string;
}

const REMITTANCE_NOTE = 'Open Swarm lists what was withheld per order and pay date so you can remit each payment '
  + 'with its payee and case number. Open Swarm does not transmit funds to agencies.';

/** Map one joined SQL row into a structured remittance item. */
function mapRemittanceRow(r: Row): GarnishmentRemittanceItem {
  const code = String(r.code || '');
  const def = deductionCode(code);
  const payee = String(r.payee || '').trim();
  const caseNumber = String(r.case_number || '').trim();
  const voided = Boolean(r.voided_by_run_id);
  const withheldCents = money(r.applied_cents);
  const orderLifetimeCents = money(r.order_lifetime_cents);
  const levyRemainingCents = code === 'GARN_LEVY' && r.order_amount_cents !== null && r.order_amount_cents !== undefined
    ? Math.max(0, money(r.order_amount_cents) - orderLifetimeCents)
    : null;
  const missingRemittanceInfo: string[] = [];
  if (!payee) missingRemittanceInfo.push('payee');
  if (!caseNumber) missingRemittanceInfo.push('case number');
  return {
    payDate: isoDate(r.pay_date), periodStart: isoDate(r.period_start), periodEnd: isoDate(r.period_end),
    runId: String(r.run_id || ''), voided, voidedByRunId: voided ? String(r.voided_by_run_id) : null,
    employeeId: String(r.employee_id || ''),
    employeeName: `${String(r.first_name || '')} ${String(r.last_name || '')}`.trim(),
    electionId: String(r.election_id || ''), code, orderLabel: def ? def.label : code,
    payee, caseNumber, requestedCents: money(r.requested_cents), withheldCents,
    arrearsCents: money(r.arrears_added_cents), remittableCents: voided ? 0 : withheldCents,
    orderYtdCents: money(r.order_ytd_cents), orderLifetimeCents,
    orderArrearsCents: money(r.order_arrears_cents), levyRemainingCents, missingRemittanceInfo,
  };
}

/**
 * @description Assemble the per-order garnishment remittance schedule from joined rows.
 * @param rows - Joined deduction, run, employee, and election rows.
 * @param opts - Window bounds and void-inclusion toggle.
 * @returns Per-pay-date items, per-order totals, and clean-tenant empty summaries.
 */
export function buildGarnishmentRemittance(
  rows: Row[], opts: { from: string; to: string; includeVoided?: boolean },
): GarnishmentRemittanceReport {
  const includeVoided = opts.includeVoided === true;
  const mapped = rows.map(mapRemittanceRow).filter((item) => includeVoided || !item.voided);
  const byOrder = new Map<string, GarnishmentOrderRemittanceTotal>();
  let totalWithheldCents = 0;
  let totalArrearsCents = 0;
  let remittableCount = 0;
  let voidedCount = 0;
  for (const item of mapped) {
    if (item.voided) { voidedCount += 1; continue; }
    remittableCount += 1;
    totalWithheldCents += item.remittableCents;
    totalArrearsCents += item.arrearsCents;
    const key = item.electionId || `${item.employeeId}:${item.code}`;
    let agg = byOrder.get(key);
    if (!agg) {
      agg = {
        electionId: item.electionId, code: item.code, orderLabel: item.orderLabel,
        employeeId: item.employeeId, employeeName: item.employeeName,
        payee: item.payee, caseNumber: item.caseNumber, payDates: [], paymentCount: 0,
        totalWithheldCents: 0, currentArrearsCents: item.orderArrearsCents,
        levyRemainingCents: item.levyRemainingCents, missingRemittanceInfo: [...item.missingRemittanceInfo],
      };
      byOrder.set(key, agg);
    }
    if (!agg.payDates.includes(item.payDate)) agg.payDates.push(item.payDate);
    agg.paymentCount += 1;
    agg.totalWithheldCents += item.remittableCents;
  }
  const totalsByOrder = [...byOrder.values()].sort((a, b) =>
    `${a.payee}|${a.caseNumber}|${a.employeeName}`.localeCompare(`${b.payee}|${b.caseNumber}|${b.employeeName}`));
  return {
    from: opts.from, to: opts.to, includeVoided, items: mapped, totalsByOrder,
    totalWithheldCents, totalArrearsCents, remittableCount, voidedCount, note: REMITTANCE_NOTE,
  };
}

/**
 * @description Query every garnishment order's withheld amounts per pay date with
 * its payee and case number for agency remittance. Excludes voided runs unless
 * `includeVoided` is explicitly requested.
 * @param pool - Postgres pool.
 * @param sub - Owning OIDC sub.
 * @param opts - Date range and optional run/employee filters.
 * @returns Per-order garnishment remittance report.
 */
export async function garnishmentRemittance(
  pool: Pool, sub: string,
  opts: { from: string; to: string; runId?: string; employeeId?: string; includeVoided?: boolean },
): Promise<GarnishmentRemittanceReport> {
  const runId = String(opts.runId || '');
  const employeeId = String(opts.employeeId || '');
  const rows = (await pool.query(
    `SELECT d.deduction_id, d.run_id, d.employee_id, d.code, d.requested_cents, d.applied_cents,
            d.arrears_added_cents, d.election_id,
            r.pay_date, r.period_start, r.period_end,
            e.first_name, e.last_name,
            COALESCE(el.payee, '') AS payee, COALESCE(el.case_number, '') AS case_number,
            el.amount_cents AS order_amount_cents,
            COALESCE(el.ytd_cents, 0) AS order_ytd_cents,
            COALESCE(el.lifetime_cents, 0) AS order_lifetime_cents,
            COALESCE(el.arrears_cents, 0) AS order_arrears_cents,
            v.run_id AS voided_by_run_id
       FROM payroll_line_deductions d
       JOIN payroll_runs r ON r.run_id = d.run_id AND r.user_sub = d.user_sub
       JOIN payroll_employees e ON e.employee_id = d.employee_id AND e.user_sub = d.user_sub
       LEFT JOIN payroll_deduction_elections el
              ON el.election_id = d.election_id AND el.user_sub = d.user_sub
       LEFT JOIN payroll_runs v
              ON v.corrects_run_id = r.run_id AND v.user_sub = r.user_sub AND v.kind = 'void'
      WHERE d.user_sub = $1
        AND r.status = 'paid'
        AND r.kind <> 'void'
        AND r.pay_date BETWEEN $2 AND $3
        AND d.code IN ('GARN_SUPPORT', 'GARN_LEVY', 'GARN_STUDENT', 'GARN_CREDITOR')
        AND ($4 = '' OR d.run_id = $4)
        AND ($5 = '' OR d.employee_id = $5)
      ORDER BY r.pay_date DESC, COALESCE(el.payee, ''), COALESCE(el.case_number, ''), e.last_name, e.first_name`,
    [sub, opts.from, opts.to, runId, employeeId])).rows;
  return buildGarnishmentRemittance(rows, opts);
}
