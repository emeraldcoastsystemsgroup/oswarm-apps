/**
 * Ledger operations for the v2 entities — earning rows, deduction elections,
 * payments, and the change audit log.
 *
 * payroll-store.ts still owns the v1 scalar path (kept working so no shipped
 * install breaks); this module owns the row-based model and the records a real
 * payroll system is expected to be able to produce afterwards: what was paid,
 * how it was sent, and who changed what.
 *
 * THE AUDIT LOG IS THE POINT of half this file. An employee's rate, W-4 or
 * garnishment changing with no before/after record is the single thing an
 * auditor, an unemployment claim, or a wage dispute will ask for and this app
 * previously could not answer. Every master-data write goes through
 * `recordAudit` in the SAME transaction as the change, so the trail can never
 * disagree with the store.
 *
 *
 * @module payroll-ledger
 */

import * as crypto from 'crypto';
import type { AppContext } from '@/app/composition/app-context';
import { computeCheck, type DeductionRow, type EarningRow, type PayCheck } from './payroll-payrun';
import { deductionCode } from './payroll-codes';
import { electionFromRow } from './payroll-garnish';
import { money, num, type Row } from './payroll-store';

type Pool = AppContext['pool'];

/** Anything that can run a query — a pool or a transaction client. */
export type Queryable = { query: Pool['query'] };

/** Fields never written to the audit trail in the clear. */
const REDACTED_COLUMNS = ['ssn_encrypted', 'ein_encrypted', 'routing_encrypted', 'account_encrypted'];

/** Strip encrypted blobs from an audited snapshot — the trail records that a value CHANGED, never the value. */
function redact(row: Row | null): Row | null {
  if (!row) return null;
  const out: Row = {};
  for (const [k, v] of Object.entries(row)) out[k] = REDACTED_COLUMNS.includes(k) ? (v ? '[encrypted]' : null) : v;
  return out;
}

/**
 * @description Append a change to the audit log.
 * @param q - Pool or transaction client — pass the CLIENT so the trail commits with the change.
 * @param sub - Owning OIDC sub.
 * @param entity - Table/entity name.
 * @param entityId - The row's id.
 * @param action - create | update | delete | approve | void | pay.
 * @param actor - Who did it.
 * @param before - Row state before, or null on create.
 * @param after - Row state after, or null on delete.
 */
export async function recordAudit(
  q: Queryable, sub: string, entity: string, entityId: string, action: string,
  actor: string, before: Row | null, after: Row | null,
): Promise<void> {
  await q.query(
    `INSERT INTO payroll_audit (user_sub, entity, entity_id, action, actor, before_json, after_json)
     VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [sub, entity, entityId, action, actor,
      JSON.stringify(redact(before)), JSON.stringify(redact(after))]);
}

/** The audit trail for one entity, newest first. */
export async function auditTrail(pool: Pool, sub: string, entity: string, entityId: string): Promise<Row[]> {
  const r = await pool.query(
    `SELECT audit_id, action, actor, before_json, after_json, at
       FROM payroll_audit WHERE user_sub = $1 AND entity = $2 AND entity_id = $3
      ORDER BY at DESC, audit_id DESC LIMIT 200`, [sub, entity, entityId]);
  return r.rows;
}

/** Replace the earning rows for one check. */
export async function setLineEarnings(
  q: Queryable, sub: string, runId: string, employeeId: string, rows: EarningRow[],
): Promise<void> {
  await q.query(
    'DELETE FROM payroll_line_earnings WHERE user_sub = $1 AND run_id = $2 AND employee_id = $3 AND derived = false',
    [sub, runId, employeeId]);
  for (const r of rows) {
    await q.query(
      `INSERT INTO payroll_line_earnings
         (earning_id, user_sub, run_id, employee_id, code, hours, rate_cents, amount_cents, workweek, memo, work_date)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [crypto.randomUUID(), sub, runId, employeeId, String(r.code || '').toUpperCase(),
        num(r.hours), money(r.rateCents), money(r.amountCents),
        Math.max(1, Math.trunc(num(r.workweek, 1)) || 1), String(r.memo || ''), r.workDate || null]);
  }
}

/** The operator-entered earning rows for one check (derived premium rows excluded). */
export async function getLineEarnings(q: Queryable, sub: string, runId: string, employeeId: string): Promise<EarningRow[]> {
  const r = await q.query(
    `SELECT code, hours, rate_cents, amount_cents, workweek, memo, work_date
       FROM payroll_line_earnings
      WHERE user_sub = $1 AND run_id = $2 AND employee_id = $3 AND derived = false
      ORDER BY workweek, created_at`, [sub, runId, employeeId]);
  return r.rows.map((x: Row) => ({
    code: String(x.code), hours: num(x.hours), rateCents: money(x.rate_cents),
    amountCents: money(x.amount_cents), workweek: num(x.workweek, 1), memo: String(x.memo || ''),
    ...(x.work_date ? { workDate: x.work_date instanceof Date ? x.work_date.toISOString().slice(0, 10) : String(x.work_date).slice(0, 10) } : {}),
  }));
}

/** The active deduction elections for an employee, as engine rows. */
export async function getDeductionRows(q: Queryable, sub: string, employeeId: string, onDate: string): Promise<DeductionRow[]> {
  const r = await q.query(
    `SELECT * FROM payroll_deduction_elections
      WHERE user_sub = $1 AND employee_id = $2 AND active = true
        AND (effective_from IS NULL OR effective_from <= $3)
        AND (effective_to IS NULL OR effective_to >= $3)
      ORDER BY code`, [sub, employeeId, onDate]);
  // One reader for both engines (payroll-garnish), so a garnishment order's
  // dates, priority and levy statement reach the check the same way everywhere.
  return r.rows.map((e: Row) => electionFromRow(e));
}

/** Persist what each deduction actually did on this check. */
async function storeLineDeductions(q: Queryable, sub: string, runId: string, employeeId: string, check: PayCheck): Promise<void> {
  await q.query('DELETE FROM payroll_line_deductions WHERE user_sub = $1 AND run_id = $2 AND employee_id = $3',
    [sub, runId, employeeId]);
  for (const d of check.deductions) {
    await q.query(
      `INSERT INTO payroll_line_deductions
         (deduction_id, user_sub, run_id, employee_id, code, requested_cents, applied_cents, arrears_added_cents, reason,
          election_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [crypto.randomUUID(), sub, runId, employeeId, d.code,
        d.requestedCents, d.appliedCents, d.arrearsAddedCents, d.reason || '', d.electionId || '']);
  }
}

/** Persist the derived FLSA premium rows so the register shows where they came from. */
async function storeDerivedEarnings(q: Queryable, sub: string, runId: string, employeeId: string, check: PayCheck): Promise<void> {
  await q.query(
    'DELETE FROM payroll_line_earnings WHERE user_sub = $1 AND run_id = $2 AND employee_id = $3 AND derived = true',
    [sub, runId, employeeId]);
  for (const e of check.earnings) {
    if (!String(e.memo || '').includes('derived') && !String(e.memo || '').includes('top-up')) continue;
    await q.query(
      `INSERT INTO payroll_line_earnings
         (earning_id, user_sub, run_id, employee_id, code, hours, rate_cents, amount_cents, workweek, gross_cents, derived, memo,
          work_date)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,true,$11,$12)`,
      [crypto.randomUUID(), sub, runId, employeeId, e.code, num(e.hours), money(e.rateCents),
        money(e.amountCents), num(e.workweek, 1), money(e.grossCents), String(e.memo || ''), e.workDate || null]);
  }
}

/**
 * @description Compute and persist ONE check from earning rows + elections, and
 * store the per-row detail a register and a stub need.
 * @param q - Pool or transaction client.
 * @param sub - Owning OIDC sub.
 * @param run - The run row.
 * @param emp - The employee row.
 * @param earnings - Operator-entered earning rows.
 * @param deductions - Resolved deduction elections.
 * @param opts - Engine options (periods, age, state, ytd, employer tax, suppression).
 * @returns The computed check.
 */
export async function recomputeLineV2(
  q: Queryable, sub: string, run: Row, emp: Row,
  earnings: EarningRow[], deductions: DeductionRow[],
  opts: Parameters<typeof computeCheck>[3],
): Promise<PayCheck> {
  const check = computeCheck(earnings, deductions, {
    filingStatus: (emp.filing_status as 'single' | 'married' | 'hoh') || 'single',
    step2: emp.w4_step2 === true,
    dependentsCreditCents: money(emp.w4_dependents_credit_cents),
    otherIncomeCents: money(emp.w4_other_income_cents),
    deductionsCents: money(emp.w4_deductions_cents),
    extraWithholdingCents: money(emp.w4_extra_withholding_cents),
    exempt: emp.w4_exempt === true,
  }, opts);

  const t = check.taxes;
  await q.query(
    `INSERT INTO payroll_run_lines (
        run_id, employee_id, user_sub, gross_cents, cash_earnings_cents, imputed_cents,
        nontaxable_paid_cents, fit_taxable_cents, fica_taxable_cents, ss_taxable_cents,
        supplemental_taxable_cents, fit_cents, supplemental_fit_cents, ss_cents, medicare_cents,
        addl_medicare_cents, state_cents, local_tax_cents, local_tax_breakdown, pretax_cents, posttax_cents, garnishment_cents,
        disposable_cents, qualified_ot_cents, tips_cents, net_cents, er_ss_cents, er_medicare_cents,
        futa_cents, suta_cents, uses_earning_rows, workweek_hours, computed, warnings, updated_at)
     SELECT $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,true,$31,$32,$33,now()
      WHERE EXISTS (SELECT 1 FROM payroll_runs r WHERE r.run_id = $1 AND r.user_sub = $3 AND r.status = 'draft')
     ON CONFLICT (run_id, employee_id) DO UPDATE SET
        gross_cents = EXCLUDED.gross_cents, cash_earnings_cents = EXCLUDED.cash_earnings_cents,
        imputed_cents = EXCLUDED.imputed_cents, nontaxable_paid_cents = EXCLUDED.nontaxable_paid_cents,
        fit_taxable_cents = EXCLUDED.fit_taxable_cents, fica_taxable_cents = EXCLUDED.fica_taxable_cents,
        ss_taxable_cents = EXCLUDED.ss_taxable_cents, supplemental_taxable_cents = EXCLUDED.supplemental_taxable_cents,
        fit_cents = EXCLUDED.fit_cents, supplemental_fit_cents = EXCLUDED.supplemental_fit_cents,
        ss_cents = EXCLUDED.ss_cents, medicare_cents = EXCLUDED.medicare_cents,
        addl_medicare_cents = EXCLUDED.addl_medicare_cents, state_cents = EXCLUDED.state_cents,
        local_tax_cents = EXCLUDED.local_tax_cents, local_tax_breakdown = EXCLUDED.local_tax_breakdown,
        pretax_cents = EXCLUDED.pretax_cents, posttax_cents = EXCLUDED.posttax_cents,
        garnishment_cents = EXCLUDED.garnishment_cents, disposable_cents = EXCLUDED.disposable_cents,
        qualified_ot_cents = EXCLUDED.qualified_ot_cents, tips_cents = EXCLUDED.tips_cents,
        net_cents = EXCLUDED.net_cents, er_ss_cents = EXCLUDED.er_ss_cents,
        er_medicare_cents = EXCLUDED.er_medicare_cents, futa_cents = EXCLUDED.futa_cents,
        suta_cents = EXCLUDED.suta_cents, uses_earning_rows = true,
        workweek_hours = EXCLUDED.workweek_hours, computed = EXCLUDED.computed,
        warnings = EXCLUDED.warnings, updated_at = now()`,
    [run.run_id, emp.employee_id, sub, check.grossCents, check.cashEarningsCents, check.imputedCents,
      check.nontaxablePaidCents, check.bases.fitCents, check.bases.ficaCents, t.ssTaxableCents,
      check.bases.supplementalCents, t.fitCents, t.supplementalFitCents, t.ssCents, t.medicareCents,
      t.addlMedicareCents, t.stateCents, t.localTaxCents, JSON.stringify(t.localTaxes || []), check.preTaxCents, check.postTaxCents, check.garnishmentCents,
      check.disposableEarningsCents, check.qualifiedOvertimeCents, check.reportedTipsCents, check.netCents,
      t.employer.ssCents, t.employer.medicareCents, t.employer.futaCents, t.employer.sutaCents,
      JSON.stringify(check.workweekHours), JSON.stringify(check), JSON.stringify(check.warnings)]);

  await storeDerivedEarnings(q, sub, String(run.run_id), String(emp.employee_id), check);
  await storeLineDeductions(q, sub, String(run.run_id), String(emp.employee_id), check);
  return check;
}

/**
 * @description Write back what each deduction consumed: YTD toward its annual
 * ceiling, the lifetime total (a levy's balance is its amount less this), and
 * the arrears balance carried forward.
 *
 * Called only at APPROVAL, never on a draft recompute — otherwise editing a
 * draft twice would double-count the year-to-date and shrink the ceiling.
 *
 * The arrears carried forward is this check's shortfall, nothing more: what was
 * asked for already included the arrears brought in, so "old arrears minus what
 * was taken plus the shortfall" counted the old balance twice. A row records the
 * election it came from, so two orders under one code each move their own
 * balance; a row from before that was recorded falls back to the code.
 * @param q - Transaction client.
 * @param sub - Owning OIDC sub.
 * @param runId - The run being approved.
 */
export async function settleDeductionBalances(q: Queryable, sub: string, runId: string): Promise<void> {
  const rows = (await q.query(
    `SELECT deduction_id, employee_id, code, applied_cents, arrears_added_cents, election_id
       FROM payroll_line_deductions WHERE user_sub = $1 AND run_id = $2`, [sub, runId])).rows;
  for (const d of rows) {
    if (!deductionCode(String(d.code))) continue;
    const byElection = String(d.election_id || '') !== '';
    const key = byElection ? d.election_id : d.code;
    if (d.deduction_id) {
      const before = (await q.query(
        `SELECT arrears_cents FROM payroll_deduction_elections
          WHERE user_sub = $1 AND employee_id = $2 AND active = true
            AND ${byElection ? 'election_id = $3' : 'code = $3'} LIMIT 1`,
        [sub, d.employee_id, key])).rows[0];
      if (before) {
        await q.query(
          `UPDATE payroll_line_deductions SET prior_arrears_cents = $3
            WHERE user_sub = $1 AND deduction_id = $2`,
          [sub, d.deduction_id, money(before.arrears_cents)]);
      }
    }
    await q.query(
      `UPDATE payroll_deduction_elections
          SET ytd_cents = ytd_cents + $4,
              lifetime_cents = lifetime_cents + $4,
              arrears_cents = $5,
              updated_at = now()
        WHERE user_sub = $1 AND employee_id = $2 AND active = true
          AND ${byElection ? 'election_id = $3' : 'code = $3'}`,
      [sub, d.employee_id, key, money(d.applied_cents), money(d.arrears_added_cents)]);
  }
}

/**
 * @description Compute the restored year-to-date, lifetime, and arrears balances
 * for one election when a paid run is voided.
 *
 * Approval added `applied_cents` to both year-to-date and lifetime, and moved
 * `arrears_cents` from `prior_arrears_cents` to `arrears_added_cents` (a delta
 * of `arrears_added_cents - prior_arrears_cents`). Subtracting both moves leaves
 * every balance exactly where it began after approve-then-void, and also remains
 * exact if a later run changed arrears in between.
 * @param election - Current stored election row.
 * @param row - Deduction row from the run being voided.
 * @returns Restored non-negative balances in cents.
 */
export function computeRestoredBalances(
  election: Row, row: Row,
): { ytdCents: number; lifetimeCents: number; arrearsCents: number } {
  const applied = money(row.applied_cents);
  const ytdCents = Math.max(0, money(election.ytd_cents) - applied);
  const lifetimeCents = Math.max(0, money(election.lifetime_cents) - applied);
  const hasPrior = row.prior_arrears_cents !== null && row.prior_arrears_cents !== undefined;
  let priorArrears: number;
  if (hasPrior) {
    priorArrears = money(row.prior_arrears_cents);
  } else if (String(row.code || '') === 'GARN_LEVY') {
    priorArrears = 0;
  } else if (election.order_pct === null || election.order_pct === undefined) {
    const fixedOnly = election.percent_of_gross === null || election.percent_of_gross === undefined;
    priorArrears = fixedOnly ? Math.max(0, money(row.requested_cents) - money(election.amount_cents)) : 0;
  } else {
    priorArrears = 0;
  }
  const deltaArrears = money(row.arrears_added_cents) - priorArrears;
  const arrearsCents = Math.max(0, money(election.arrears_cents) - deltaArrears);
  return { ytdCents, lifetimeCents, arrearsCents };
}

/**
 * @description Roll back every deduction election balance that a paid run moved
 * at approval, and record negated deduction rows on the void run so period
 * deduction registers self-correct cleanly.
 *
 * Runs inside the void transaction: the unique index `payroll_runs_one_void`
 * guarantees a run can be voided at most once, so balances can never be rolled
 * back twice.
 * @param q - Void transaction client.
 * @param sub - Owning OIDC sub.
 * @param originalRunId - The paid run being voided.
 * @param voidRunId - The linked void run receiving negated deduction rows.
 * @param actor - Caller recorded on the audit trail.
 */
export async function rollbackDeductionBalances(
  q: Queryable, sub: string, originalRunId: string, voidRunId: string, actor: string,
): Promise<number> {
  const rows = (await q.query(
    `SELECT deduction_id, employee_id, code, requested_cents, applied_cents, arrears_added_cents,
            prior_arrears_cents, election_id
       FROM payroll_line_deductions WHERE user_sub = $1 AND run_id = $2`, [sub, originalRunId])).rows;
  let restored = 0;
  for (const d of rows) {
    await q.query(
      `INSERT INTO payroll_line_deductions
         (deduction_id, user_sub, run_id, employee_id, code, requested_cents, applied_cents, arrears_added_cents,
          reason, election_id, prior_arrears_cents)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [crypto.randomUUID(), sub, voidRunId, d.employee_id, d.code,
        -money(d.requested_cents), -money(d.applied_cents), -money(d.arrears_added_cents),
        'Void reversal', String(d.election_id || ''), null]);
    if (!deductionCode(String(d.code))) continue;
    const byElection = String(d.election_id || '') !== '';
    const key = byElection ? d.election_id : d.code;
    const current = (await q.query(
      `SELECT * FROM payroll_deduction_elections
        WHERE user_sub = $1 AND employee_id = $2 AND ${byElection ? 'election_id = $3' : 'code = $3'}
        ORDER BY active DESC LIMIT 1`, [sub, d.employee_id, key])).rows[0];
    if (!current) continue;
    const next = computeRestoredBalances(current, d);
    const updated = (await q.query(
      `UPDATE payroll_deduction_elections
          SET ytd_cents = $4, lifetime_cents = $5, arrears_cents = $6, updated_at = now()
        WHERE user_sub = $1 AND employee_id = $2 AND election_id = $3 RETURNING *`,
      [sub, d.employee_id, current.election_id, next.ytdCents, next.lifetimeCents, next.arrearsCents])).rows[0];
    await recordAudit(q, sub, 'deduction_election', String(current.election_id), 'void-rollback', actor, current, updated || null);
    restored += 1;
  }
  return restored;
}

/**
 * @description Create the payment records for an approved run — one per employee,
 * split across their direct-deposit accounts in split order with the remainder to
 * the last, or a single check row when they are paid by check.
 *
 * This app does not move money. Recording HOW it was sent is what makes the
 * register reconcile against a bank statement afterwards, which is the whole
 * reason the record matters.
 * @param q - Transaction client.
 * @param sub - Owning OIDC sub.
 * @param runId - The approved run.
 * @param payDate - Issue date.
 * @returns Number of payment rows written.
 */
export async function createPayments(q: Queryable, sub: string, runId: string, payDate: string): Promise<number> {
  const lines = (await q.query(
    `SELECT l.employee_id, l.net_cents, e.pay_method
       FROM payroll_run_lines l
       JOIN payroll_employees e ON e.employee_id = l.employee_id AND e.user_sub = l.user_sub
      WHERE l.user_sub = $1 AND l.run_id = $2 AND l.net_cents <> 0`, [sub, runId])).rows;
  let written = 0;
  for (const line of lines) {
    const net = Number(line.net_cents);
    const accounts = line.pay_method === 'direct_deposit'
      ? (await q.query(
        `SELECT * FROM payroll_bank_accounts
          WHERE user_sub = $1 AND employee_id = $2 AND active = true ORDER BY split_order`,
        [sub, line.employee_id])).rows
      : [];

    if (!accounts.length) {
      await q.query(
        `INSERT INTO payroll_payments (payment_id, user_sub, run_id, employee_id, method, amount_cents, status, issued_on)
         VALUES ($1,$2,$3,$4,'check',$5,'pending',$6)`,
        [crypto.randomUUID(), sub, runId, line.employee_id, net, payDate]);
      written += 1;
      continue;
    }

    let remaining = net;
    for (let i = 0; i < accounts.length; i += 1) {
      const a = accounts[i];
      const isLast = i === accounts.length - 1;
      let amount: number;
      if (isLast) {
        amount = remaining; // the remainder always lands on the last account
      } else if (a.split_percent !== null && a.split_percent !== undefined) {
        amount = Math.min(remaining, Math.round((net * num(a.split_percent)) / 100));
      } else {
        amount = Math.min(remaining, money(a.split_amount_cents));
      }
      if (amount <= 0) continue;
      remaining -= amount;
      await q.query(
        `INSERT INTO payroll_payments (payment_id, user_sub, run_id, employee_id, method, amount_cents, bank_account_id, status, issued_on)
         VALUES ($1,$2,$3,$4,'direct_deposit',$5,$6,'pending',$7)`,
        [crypto.randomUUID(), sub, runId, line.employee_id, amount, a.account_id, payDate]);
      written += 1;
    }
  }
  return written;
}
