/**
 * Employee self-service (backlog item 5) — isolated per-employee pay stubs & W-2s.
 *
 * ISOLATION CONTRACT:
 *   - Employers (user_sub) invite an employee by binding an active grant to that
 *     employee's verified OIDC sub (employee_sub !== user_sub) and publish scrubbed
 *     snapshots of ONLY that employee's paid stubs and annual W-2 statements.
 *   - Employees (employee_sub) read ONLY rows matching WHERE employee_sub = $1
 *     joined to an active grant — NEVER trusting caller-supplied employeeId or
 *     employer identifiers, and NEVER receiving raw SSN ciphertext, full SSN,
 *     encrypted EIN, encrypted bank details, or any other employee's records.
 *   - Pure employee self-service accounts (active grant, no employer company row)
 *     are refused 403 employee_self_service_only on every company-level route.
 *
 *
 * @module payroll-self-service
 */

import * as crypto from 'crypto';
import type { AppContext } from '@/app/composition/app-context';
import { recordAudit } from './payroll-ledger';
import { formatStubGarnishments, type StubGarnishmentItem } from './payroll-garnish-waterfall';
import { RUN_PAID, getCompany, isoDate, money, normalizeDates, type Row } from './payroll-store';
import { TAX_YEAR } from './payroll-tax-tables';

type Pool = AppContext['pool'];

const MAX_SUB_LENGTH = 160;
const SUB_PATTERN = /^[A-Za-z0-9._:@|+=-]{2,160}$/;

export interface SafeStubSnapshot {
  company: { name: string; legalName: string; city: string; state: string };
  employee: { id: string; firstName: string; lastName: string; title: string; department: string; workState: string; ssnLast4: string };
  run: { runId: string; kind: string; periodStart: string; periodEnd: string; payDate: string };
  line: {
    grossCents: number; pretaxCents: number; fitCents: number; ssCents: number;
    medicareCents: number; addlMedicareCents: number; stateCents: number;
    localTaxCents: number; localTaxBreakdown: unknown[];
    posttaxCents: number; garnishmentCents: number; garnishments?: StubGarnishmentItem[]; netCents: number;
    regularHours: number; overtimeHours: number;
    k401Cents: number; healthCents: number; rothCents: number; tipsCents: number;
  };
  ytd: { gross: number; fit: number; ss: number; medicare: number; state: number; pretax: number; posttax: number; net: number };
  priorYtdIncluded: boolean;
}

export interface SafeW2Snapshot {
  taxYear: number;
  company: { name: string; legalName: string; address: string; city: string; state: string; zip: string };
  employee: { id: string; firstName: string; lastName: string; ssnMasked: string; workState: string };
  boxes: {
    box1: number; box2: number; box3: number; box4: number;
    box5: number; box6: number; box7: number; box17: number;
  };
  box12: { D: number; TT: number; TP: number };
  box14b: string;
  priorYtdIncluded: boolean;
  caveat: string;
}

/** Validate a target employee's OIDC subject identifier before writing a grant. */
export function validateEmployeeSub(raw: unknown, employerSub: string): string {
  const value = String(raw ?? '').trim();
  if (!value || value.length > MAX_SUB_LENGTH || !SUB_PATTERN.test(value)) {
    throw new RangeError('Employee user ID must be 2 to 160 safe identifier characters (letters, digits, or . _ : @ | + = -).');
  }
  if (value === employerSub) {
    throw new RangeError('Employee self-service user ID must be a distinct account from the employer account.');
  }
  return value;
}

/** Produce a redacted preview of an OIDC subject for employer tables (never leaking full external tokens unnecessarily). */
export function maskSubPreview(sub: string): string {
  const s = String(sub || '');
  if (s.length <= 8) return s;
  return `${s.slice(0, 4)}…${s.slice(-4)}`;
}

function safeLocalBreakdown(raw: unknown): unknown[] {
  if (Array.isArray(raw)) return raw;
  if (typeof raw === 'string' && raw.trim()) {
    try { const parsed = JSON.parse(raw); return Array.isArray(parsed) ? parsed : []; }
    catch { return []; }
  }
  return [];
}

/** Build a strictly allowlisted, secret-free pay stub snapshot safe for employee self-service. */
export function buildSafeStubSnapshot(
  company: Row,
  emp: Row,
  run: Row,
  line: Row,
  ytd: { gross: number; fit: number; ss: number; medicare: number; state: number; pretax: number; posttax: number; net: number },
  priorYtdIncluded: boolean,
  garnishments: StubGarnishmentItem[] = [],
): SafeStubSnapshot {
  const last4 = String(emp.ssn_last4 || '').replace(/\D/g, '').slice(-4);
  return {
    company: {
      name: String(company.company_name || company.name || ''),
      legalName: String(company.legal_name || company.company_name || company.name || ''),
      city: String(company.city || ''),
      state: String(company.state_code || company.state || ''),
    },
    employee: {
      id: String(emp.employee_id || ''),
      firstName: String(emp.first_name || ''),
      lastName: String(emp.last_name || ''),
      title: String(emp.occupation || emp.job_title || ''),
      department: String(emp.department || ''),
      workState: String(emp.state_code || emp.work_state || ''),
      ssnLast4: last4,
    },
    run: {
      runId: String(run.run_id || ''),
      kind: String(run.kind || 'regular'),
      periodStart: isoDate(run.period_start),
      periodEnd: isoDate(run.period_end),
      payDate: isoDate(run.pay_date),
    },
    line: {
      grossCents: money(line.gross_cents),
      pretaxCents: money(line.pretax_cents),
      fitCents: money(line.fit_cents),
      ssCents: money(line.ss_cents),
      medicareCents: money(line.medicare_cents),
      addlMedicareCents: money(line.addl_medicare_cents),
      stateCents: money(line.state_cents),
      localTaxCents: money(line.local_tax_cents),
      localTaxBreakdown: safeLocalBreakdown(line.local_tax_breakdown),
      posttaxCents: money(line.posttax_cents),
      garnishmentCents: garnishments.length ? garnishments.reduce((s, g) => s + g.appliedCents, 0) : money(line.garnishment_cents),
      garnishments,
      netCents: money(line.net_cents),
      regularHours: Number(line.hours ?? line.regular_hours ?? 0),
      overtimeHours: Number(line.ot_hours ?? line.overtime_hours ?? 0),
      k401Cents: money(line.k401_cents),
      healthCents: money(line.health_cents),
      rothCents: money(line.roth_cents),
      tipsCents: money(line.tips_cents),
    },
    ytd,
    priorYtdIncluded,
  };
}

/** Build a strictly allowlisted, secret-free annual W-2 statement snapshot for employee self-service. */
export function buildSafeW2Snapshot(
  company: Row,
  emp: Row,
  taxYear: number,
  totals: Row,
  priorYtdIncluded: boolean,
): SafeW2Snapshot {
  const last4 = String(emp.ssn_last4 || '').replace(/\D/g, '').slice(-4);
  return {
    taxYear,
    company: {
      name: String(company.company_name || company.name || ''),
      legalName: String(company.legal_name || company.company_name || company.name || ''),
      address: String(company.address_line1 || ''),
      city: String(company.city || ''),
      state: String(company.state_code || company.state || ''),
      zip: String(company.postal_code || company.zip || ''),
    },
    employee: {
      id: String(emp.employee_id || ''),
      firstName: String(emp.first_name || ''),
      lastName: String(emp.last_name || ''),
      ssnMasked: last4 ? `***-**-${last4}` : 'On file with employer',
      workState: String(emp.state_code || emp.work_state || ''),
    },
    boxes: {
      box1: money(totals.box1),
      box2: money(totals.box2),
      box3: money(totals.box3),
      box4: money(totals.box4),
      box5: money(totals.box5),
      box6: money(totals.box6),
      box7: money(totals.box7),
      box17: money(totals.box17),
    },
    box12: {
      D: money(totals.code_d),
      TT: money(totals.code_tt),
      TP: money(totals.code_tp),
    },
    box14b: String(emp.tipped_occupation_code || ''),
    priorYtdIncluded,
    caveat: priorYtdIncluded
      ? 'Open Swarm employee self-service statement covering runs paid in this system only. Combine with any prior payroll provider W-2 before filing.'
      : 'Open Swarm employee self-service statement over paid payroll runs. Verify against the official W-2 furnished by your employer.',
  };
}

/** Determine whether callerSub is strictly an invited employee account (active grant, no employer company). */
export async function isSelfServiceOnlyAccount(pool: Pool, sub: string): Promise<boolean> {
  const res = await pool.query(
    `SELECT EXISTS(SELECT 1 FROM payroll_company WHERE user_sub = $1) AS has_company,
            EXISTS(SELECT 1 FROM payroll_self_service_grants WHERE employee_sub = $1 AND status = 'active') AS has_grant`,
    [sub],
  );
  const row = res.rows[0] as { has_company?: boolean; has_grant?: boolean } | undefined;
  return Boolean(row?.has_grant) && !row?.has_company;
}

async function computeYtdThroughRun(pool: Pool, employerSub: string, emp: Row, run: Row): Promise<{
  ytd: SafeStubSnapshot['ytd']; priorYtdIncluded: boolean;
}> {
  const payDate = isoDate(run.pay_date);
  const year = payDate.slice(0, 4);
  const row = (await pool.query(
    `SELECT COALESCE(SUM(l.gross_cents),0) gross, COALESCE(SUM(l.fit_cents),0) fit, COALESCE(SUM(l.ss_cents),0) ss,
            COALESCE(SUM(l.medicare_cents + l.addl_medicare_cents),0) medicare, COALESCE(SUM(l.state_cents),0) state,
            COALESCE(SUM(l.pretax_cents),0) pretax, COALESCE(SUM(l.posttax_cents),0) posttax,
            COALESCE(SUM(l.net_cents),0) net
       FROM payroll_run_lines l JOIN payroll_runs r ON r.run_id = l.run_id AND r.user_sub = l.user_sub
      WHERE l.user_sub = $1 AND l.employee_id = $2 AND (r.status = '${RUN_PAID}' OR r.run_id = $3)
        AND r.pay_date::date <= $4::date AND date_part('year', r.pay_date) = $5`,
    [employerSub, emp.employee_id, run.run_id, payDate, year],
  )).rows[0] || {};
  const priorApplies = Number(emp.prior_ytd_year || 0) === Number(year);
  const prior = (col: string) => (priorApplies ? money(emp[col]) : 0);
  return {
    priorYtdIncluded: priorApplies,
    ytd: {
      gross: money(row.gross) + prior('prior_ytd_gross_cents'),
      fit: money(row.fit) + prior('prior_ytd_fit_cents'),
      ss: money(row.ss) + prior('prior_ytd_ss_cents'),
      medicare: money(row.medicare) + prior('prior_ytd_medicare_cents'),
      state: money(row.state) + prior('prior_ytd_state_cents'),
      pretax: money(row.pretax),
      posttax: money(row.posttax),
      net: money(row.net),
    },
  };
}

async function publishStubsForEmployee(
  pool: Pool, employerSub: string, employeeSub: string, company: Row, emp: Row,
): Promise<{ stubsPublished: number; years: number[] }> {
  const paidLines = (await pool.query(
    `SELECT r.run_id, r.kind, r.period_start, r.period_end, r.pay_date, l.*
       FROM payroll_run_lines l JOIN payroll_runs r ON r.run_id = l.run_id AND r.user_sub = l.user_sub
      WHERE l.user_sub = $1 AND l.employee_id = $2 AND r.status = '${RUN_PAID}'
      ORDER BY r.pay_date DESC`,
    [employerSub, emp.employee_id],
  )).rows;
  const years = new Set<number>();
  const companyName = String(company.legal_name || company.company_name || company.name || '');
  const empName = `${String(emp.first_name || '')} ${String(emp.last_name || '')}`.trim();
  for (const row of paidLines) {
    const payDate = isoDate(row.pay_date);
    years.add(Number(payDate.slice(0, 4)) || TAX_YEAR);
    const { ytd, priorYtdIncluded } = await computeYtdThroughRun(pool, employerSub, emp, row);
    const garnRows = (await pool.query(
      `SELECT d.deduction_id, d.election_id, d.code, d.requested_cents, d.applied_cents, d.arrears_added_cents,
              COALESCE(el.payee, '') AS payee, COALESCE(el.case_number, '') AS case_number, el.priority_rank
         FROM payroll_line_deductions d
         LEFT JOIN payroll_deduction_elections el ON el.election_id = d.election_id AND el.user_sub = d.user_sub
        WHERE d.user_sub = $1 AND d.run_id = $2 AND d.employee_id = $3
          AND d.code IN ('GARN_SUPPORT', 'GARN_LEVY', 'GARN_STUDENT', 'GARN_CREDITOR')
        ORDER BY COALESCE(el.priority_rank, 999), d.deduction_id`,
      [employerSub, row.run_id, emp.employee_id],
    )).rows;
    const snapshot = buildSafeStubSnapshot(company, emp, row, row, ytd, priorYtdIncluded, formatStubGarnishments(garnRows).items);
    const stubId = `ss_stub_${crypto.createHash('sha256').update(`${employerSub}|${row.run_id}|${emp.employee_id}`).digest('hex').slice(0, 20)}`;
    await pool.query(
      `INSERT INTO payroll_self_service_stubs
         (stub_id, user_sub, employee_sub, employee_id, run_id, pay_date, period_start, period_end,
          run_kind, company_name, employee_name, gross_cents, net_cents, stub_json, published_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,now())
       ON CONFLICT (user_sub, run_id, employee_id) DO UPDATE SET
         employee_sub = EXCLUDED.employee_sub, company_name = EXCLUDED.company_name,
         employee_name = EXCLUDED.employee_name, gross_cents = EXCLUDED.gross_cents,
         net_cents = EXCLUDED.net_cents, stub_json = EXCLUDED.stub_json, published_at = now()`,
      [stubId, employerSub, employeeSub, emp.employee_id, row.run_id, payDate, isoDate(row.period_start),
        isoDate(row.period_end), String(row.kind || 'regular'), companyName, empName,
        money(row.gross_cents), money(row.net_cents), JSON.stringify(snapshot)],
    );
  }
  return { stubsPublished: paidLines.length, years: [...years].sort((a, b) => b - a) };
}

async function publishW2sForEmployee(
  pool: Pool, employerSub: string, employeeSub: string, company: Row, emp: Row, years: number[],
): Promise<number> {
  const companyName = String(company.legal_name || company.company_name || company.name || '');
  const empName = `${String(emp.first_name || '')} ${String(emp.last_name || '')}`.trim();
  const last4 = String(emp.ssn_last4 || '').replace(/\D/g, '').slice(-4);
  for (const year of years) {
    const totals = (await pool.query(
      `SELECT COALESCE(SUM(l.fit_taxable_cents + l.supplemental_taxable_cents),0) box1, COALESCE(SUM(l.fit_cents),0) box2,
              COALESCE(SUM(l.ss_taxable_cents),0) box3, COALESCE(SUM(l.ss_cents),0) box4,
              COALESCE(SUM(l.fica_taxable_cents),0) box5, COALESCE(SUM(l.medicare_cents + l.addl_medicare_cents),0) box6,
              COALESCE(SUM(l.tips_cents),0) box7, COALESCE(SUM(l.state_cents),0) box17,
              COALESCE(SUM(l.deferral_cents),0) code_d, COALESCE(SUM(l.qualified_ot_cents),0) code_tt,
              COALESCE(SUM(l.tips_cents),0) code_tp
         FROM payroll_run_lines l JOIN payroll_runs r ON r.run_id = l.run_id AND r.user_sub = l.user_sub
        WHERE l.user_sub = $1 AND l.employee_id = $2 AND r.status = '${RUN_PAID}' AND date_part('year', r.pay_date) = $3`,
      [employerSub, emp.employee_id, year],
    )).rows[0] || {};
    const priorApplies = Number(emp.prior_ytd_year || 0) === year;
    const snapshot = buildSafeW2Snapshot(company, emp, year, totals, priorApplies);
    const w2Id = `ss_w2_${crypto.createHash('sha256').update(`${employerSub}|${emp.employee_id}|${year}`).digest('hex').slice(0, 20)}`;
    await pool.query(
      `INSERT INTO payroll_self_service_w2
         (w2_id, user_sub, employee_sub, employee_id, tax_year, company_name, employee_name,
          ssn_last4, wages_box1_cents, fit_box2_cents, w2_json, published_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,now())
       ON CONFLICT (user_sub, employee_id, tax_year) DO UPDATE SET
         employee_sub = EXCLUDED.employee_sub, company_name = EXCLUDED.company_name,
         employee_name = EXCLUDED.employee_name, ssn_last4 = EXCLUDED.ssn_last4,
         wages_box1_cents = EXCLUDED.wages_box1_cents, fit_box2_cents = EXCLUDED.fit_box2_cents,
         w2_json = EXCLUDED.w2_json, published_at = now()`,
      [w2Id, employerSub, employeeSub, emp.employee_id, year, companyName, empName, last4,
        money(totals.box1), money(totals.box2), JSON.stringify(snapshot)],
    );
  }
  return years.length;
}

/** Publish all paid stubs and annual W-2 statements for one active employee self-service grant. */
export async function publishEmployeeSelfServiceData(
  pool: Pool, employerSub: string, employeeId: string, employeeSub: string,
): Promise<{ stubsPublished: number; w2YearsPublished: number[] }> {
  const company = await getCompany(pool, employerSub);
  const emp = (await pool.query(
    'SELECT * FROM payroll_employees WHERE employee_id = $1 AND user_sub = $2',
    [employeeId, employerSub],
  )).rows[0];
  if (!emp) return { stubsPublished: 0, w2YearsPublished: [] };
  const { stubsPublished, years } = await publishStubsForEmployee(pool, employerSub, employeeSub, company, emp);
  await publishW2sForEmployee(pool, employerSub, employeeSub, company, emp, years);
  await pool.query(
    'UPDATE payroll_self_service_grants SET last_synced_at = now() WHERE user_sub = $1 AND employee_id = $2',
    [employerSub, employeeId],
  );
  return { stubsPublished, w2YearsPublished: years };
}

/** Auto-sync every active self-service grant affected by a newly approved or voided run. */
export async function syncActiveGrantsForRun(pool: Pool, employerSub: string, runId: string): Promise<number> {
  const grants = (await pool.query(
    `SELECT g.employee_id, g.employee_sub
       FROM payroll_self_service_grants g
       JOIN payroll_run_lines l ON l.user_sub = g.user_sub AND l.employee_id = g.employee_id
      WHERE g.user_sub = $1 AND g.status = 'active' AND l.run_id = $2`,
    [employerSub, runId],
  )).rows;
  for (const g of grants) {
    await publishEmployeeSelfServiceData(pool, employerSub, String(g.employee_id), String(g.employee_sub));
  }
  return grants.length;
}

/** List all self-service grants owned by an employer with live published counts. */
export async function listEmployerGrants(pool: Pool, employerSub: string): Promise<Row[]> {
  const rows = (await pool.query(
    `SELECT g.grant_id, g.employee_id, g.employee_sub, g.status, g.invited_by, g.invited_at,
            g.revoked_at, g.revoked_by, g.last_synced_at, e.first_name, e.last_name, e.worker_type,
            (SELECT COUNT(*)::int FROM payroll_self_service_stubs s
              WHERE s.user_sub = g.user_sub AND s.employee_id = g.employee_id) AS stub_count,
            (SELECT COALESCE(array_agg(w.tax_year ORDER BY w.tax_year DESC), ARRAY[]::int[])
               FROM payroll_self_service_w2 w
              WHERE w.user_sub = g.user_sub AND w.employee_id = g.employee_id) AS w2_years
       FROM payroll_self_service_grants g
       LEFT JOIN payroll_employees e ON e.user_sub = g.user_sub AND e.employee_id = g.employee_id
      WHERE g.user_sub = $1
      ORDER BY g.status ASC, e.last_name ASC, e.first_name ASC`,
    [employerSub],
  )).rows;
  return rows.map((r) => ({
    ...normalizeDates(r),
    employee_sub_preview: maskSubPreview(String(r.employee_sub || '')),
  }));
}

/** Invite or reactivate an employee's self-service grant and publish their statements immediately. */
export async function inviteEmployeeSelfService(
  pool: Pool, employerSub: string, employeeId: string, rawEmployeeSub: unknown,
): Promise<{ grant: Row; stubsPublished: number; w2YearsPublished: number[] }> {
  const employeeSub = validateEmployeeSub(rawEmployeeSub, employerSub);
  const emp = (await pool.query(
    'SELECT employee_id, first_name, last_name, worker_type FROM payroll_employees WHERE employee_id = $1 AND user_sub = $2',
    [employeeId, employerSub],
  )).rows[0];
  if (!emp) throw Object.assign(new Error('Employee not found.'), { statusCode: 404, code: 'employee_not_found' });
  const conflict = (await pool.query(
    `SELECT employee_id FROM payroll_self_service_grants
      WHERE user_sub = $1 AND employee_sub = $2 AND status = 'active' AND employee_id <> $3`,
    [employerSub, employeeSub, employeeId],
  )).rows[0];
  if (conflict) {
    throw Object.assign(
      new Error('That user ID is already bound to another active employee in this company.'),
      { statusCode: 409, code: 'employee_sub_already_assigned' },
    );
  }
  const grantId = `ssg_${crypto.randomUUID().slice(0, 12)}`;
  const grant = (await pool.query(
    `INSERT INTO payroll_self_service_grants
       (grant_id, user_sub, employee_id, employee_sub, status, invited_by, invited_at, revoked_at, revoked_by)
     VALUES ($1,$2,$3,$4,'active',$2,now(),NULL,'')
     ON CONFLICT (user_sub, employee_id) DO UPDATE SET
       employee_sub = EXCLUDED.employee_sub, status = 'active', invited_by = EXCLUDED.invited_by,
       invited_at = now(), revoked_at = NULL, revoked_by = ''
     RETURNING *`,
    [grantId, employerSub, employeeId, employeeSub],
  )).rows[0];
  // Remove any stale snapshots previously published under an old employee_sub for this employee.
  await pool.query('DELETE FROM payroll_self_service_stubs WHERE user_sub = $1 AND employee_id = $2 AND employee_sub <> $3', [employerSub, employeeId, employeeSub]);
  await pool.query('DELETE FROM payroll_self_service_w2 WHERE user_sub = $1 AND employee_id = $2 AND employee_sub <> $3', [employerSub, employeeId, employeeSub]);
  const published = await publishEmployeeSelfServiceData(pool, employerSub, employeeId, employeeSub);
  await recordAudit(pool, employerSub, 'self_service_grant', String(grant.grant_id), 'self-service-invite', employerSub, null, {
    employee_id: employeeId, employee_sub_preview: maskSubPreview(employeeSub), ...published,
  });
  return { grant: { ...normalizeDates(grant), employee_sub_preview: maskSubPreview(employeeSub) }, ...published };
}

/** Revoke an employee's self-service grant and remove all published stubs and W-2s immediately. */
export async function revokeEmployeeSelfService(pool: Pool, employerSub: string, grantId: string): Promise<Row | null> {
  const grant = (await pool.query(
    'SELECT * FROM payroll_self_service_grants WHERE grant_id = $1 AND user_sub = $2',
    [grantId, employerSub],
  )).rows[0];
  if (!grant) return null;
  await pool.query('DELETE FROM payroll_self_service_stubs WHERE user_sub = $1 AND employee_id = $2', [employerSub, grant.employee_id]);
  await pool.query('DELETE FROM payroll_self_service_w2 WHERE user_sub = $1 AND employee_id = $2', [employerSub, grant.employee_id]);
  const updated = (await pool.query(
    `UPDATE payroll_self_service_grants
        SET status = 'revoked', revoked_at = now(), revoked_by = $3
      WHERE grant_id = $1 AND user_sub = $2 RETURNING *`,
    [grantId, employerSub, employerSub],
  )).rows[0];
  await recordAudit(pool, employerSub, 'self_service_grant', grantId, 'self-service-revoke', employerSub, {
    employee_id: grant.employee_id, status: grant.status,
  }, { status: 'revoked' });
  return normalizeDates(updated);
}

/** Return the caller's self-service mode and active grants (strictly scoped to callerSub). */
export async function getMySelfServiceProfile(pool: Pool, sub: string): Promise<Record<string, unknown>> {
  const companyRes = await pool.query('SELECT EXISTS(SELECT 1 FROM payroll_company WHERE user_sub = $1) AS has_company', [sub]);
  const hasEmployerCompany = Boolean((companyRes.rows[0] as { has_company?: boolean } | undefined)?.has_company);
  const grants = (await pool.query(
    `SELECT grant_id, employee_id, status, invited_at, last_synced_at
       FROM payroll_self_service_grants
      WHERE employee_sub = $1 AND status = 'active'
      ORDER BY invited_at DESC`,
    [sub],
  )).rows;
  const stubCount = Number((await pool.query(
    `SELECT COUNT(*)::int AS c FROM payroll_self_service_stubs s
       JOIN payroll_self_service_grants g ON g.user_sub = s.user_sub AND g.employee_id = s.employee_id
      WHERE s.employee_sub = $1 AND g.employee_sub = $1 AND g.status = 'active'`,
    [sub],
  )).rows[0]?.c || 0);
  const w2Years = (await pool.query(
    `SELECT DISTINCT w.tax_year FROM payroll_self_service_w2 w
       JOIN payroll_self_service_grants g ON g.user_sub = w.user_sub AND g.employee_id = w.employee_id
      WHERE w.employee_sub = $1 AND g.employee_sub = $1 AND g.status = 'active'
      ORDER BY w.tax_year DESC`,
    [sub],
  )).rows.map((r) => Number(r.tax_year));
  const selfServiceOnly = grants.length > 0 && !hasEmployerCompany;
  const mode = selfServiceOnly ? 'self-service' : (grants.length > 0 ? 'hybrid' : 'employer');
  return { mode, selfServiceOnly, hasEmployerCompany, activeGrantCount: grants.length, stubCount, w2Years };
}

/** List ONLY callerSub's own published pay stubs (never accepts caller-supplied employeeId or company). */
export async function listMyPayStubs(pool: Pool, sub: string): Promise<Row[]> {
  const rows = (await pool.query(
    `SELECT s.stub_id, s.run_id, s.pay_date, s.period_start, s.period_end, s.run_kind,
            s.company_name, s.employee_name, s.gross_cents, s.net_cents, s.published_at
       FROM payroll_self_service_stubs s
       JOIN payroll_self_service_grants g ON g.user_sub = s.user_sub AND g.employee_id = s.employee_id
      WHERE s.employee_sub = $1 AND g.employee_sub = $1 AND g.status = 'active'
      ORDER BY s.pay_date DESC, s.published_at DESC`,
    [sub],
  )).rows;
  return rows.map((r) => normalizeDates(r));
}

/** Fetch ONE published pay stub belonging strictly to callerSub; foreign or absent returns null (404). */
export async function getMyPayStub(pool: Pool, sub: string, stubId: string): Promise<Row | null> {
  const row = (await pool.query(
    `SELECT s.stub_id, s.run_id, s.pay_date, s.period_start, s.period_end, s.run_kind,
            s.company_name, s.employee_name, s.gross_cents, s.net_cents, s.stub_json, s.published_at
       FROM payroll_self_service_stubs s
       JOIN payroll_self_service_grants g ON g.user_sub = s.user_sub AND g.employee_id = s.employee_id
      WHERE s.stub_id = $1 AND s.employee_sub = $2 AND g.employee_sub = $2 AND g.status = 'active'`,
    [stubId, sub],
  )).rows[0];
  return row ? normalizeDates(row) : null;
}

/** List ONLY callerSub's own published annual W-2 statements (optional tax year filter). */
export async function listMyW2Statements(pool: Pool, sub: string, year?: number): Promise<Row[]> {
  const params: unknown[] = [sub];
  const yearClause = year ? (params.push(year), ' AND w.tax_year = $2') : '';
  const rows = (await pool.query(
    `SELECT w.w2_id, w.tax_year, w.company_name, w.employee_name, w.ssn_last4,
            w.wages_box1_cents, w.fit_box2_cents, w.w2_json, w.published_at
       FROM payroll_self_service_w2 w
       JOIN payroll_self_service_grants g ON g.user_sub = w.user_sub AND g.employee_id = w.employee_id
      WHERE w.employee_sub = $1 AND g.employee_sub = $1 AND g.status = 'active'${yearClause}
      ORDER BY w.tax_year DESC, w.company_name ASC`,
    params,
  )).rows;
  return rows.map((r) => normalizeDates(r));
}
