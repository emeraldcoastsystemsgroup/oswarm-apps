"use strict";
/**
 * Payroll schema — every table, in one place.
 *
 * Split out of payroll-store.ts when the v2 entities landed: the DDL was half
 * that file and growing, and the queries are easier to read without it.
 *
 * THE V2 SHAPE. v1 had four tables and put a paycheck in scalar columns. That
 * could not express PTO, a second job at a second rate, two garnishments with
 * different priorities, or an imputed amount that is taxed but never paid — so
 * the model is now rows:
 *
 *   payroll_company          one per OIDC sub, now carrying legal identity (EIN,
 *                            address) so a W-2 can stop being a preview
 *   payroll_employees        the worker, now with SSN, address, classification
 *   payroll_bank_accounts    direct-deposit destinations (encrypted, split-ordered)
 *   payroll_deduction_elections  what a worker has elected, effective-dated
 *   payroll_runs             the pay run, now typed (regular/offcycle/final/void)
 *   payroll_run_lines        one check
 *   payroll_line_earnings    EARNING ROWS per check, workweek-tagged
 *   payroll_line_deductions  DEDUCTION ROWS per check, with what went to arrears
 *   payroll_payments         how the money was actually sent, for reconciliation
 *   payroll_audit            before/after for every master-data change
 *
 * EVERY table is user_sub-scoped with tier-1 owner RLS applied here, at the
 * lazy-DDL chokepoint, so a fresh database enforces isolation the moment the
 * tables exist rather than waiting for a migration to be re-run.
 *
 * ADDITIVE ONLY: every v2 column arrives as ALTER ... ADD COLUMN IF NOT EXISTS,
 * so an existing v1 install upgrades in place without a migration step and
 * without losing a row.
 *
 *
 * @module payroll-schema
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.PAYROLL_SCHEMA_LOCK_KEY = exports.EDITABLE_KINDS = exports.KIND_VOID = exports.KIND_FINAL = exports.KIND_OFFCYCLE = exports.KIND_REGULAR = exports.RUN_PAID = exports.RUN_DRAFT = void 0;
exports.ensurePayrollSchema = ensurePayrollSchema;
const database_1 = require("@/shared/services/database");
const payroll_tax_tables_1 = require("./payroll-tax-tables");
/** Run lifecycle statuses. */
exports.RUN_DRAFT = 'draft';
exports.RUN_PAID = 'paid';
/**
 * Run kinds.
 *   regular   on the pay calendar, auto-lines every eligible employee
 *   offcycle  an extra or corrected check; created EMPTY, employees added by hand
 *   final     a termination check; one employee, usually with a leave payout
 *   void      the exact negation of a paid run
 */
exports.KIND_REGULAR = 'regular';
exports.KIND_OFFCYCLE = 'offcycle';
exports.KIND_FINAL = 'final';
exports.KIND_VOID = 'void';
/** Kinds that behave as a normal editable draft. */
exports.EDITABLE_KINDS = [exports.KIND_REGULAR, exports.KIND_OFFCYCLE, exports.KIND_FINAL];
/**
 * Advisory-lock key for the payroll schema bootstrap, owned by this package.
 *
 * The kernel reserves its own keys in SCHEMA_LOCK_KEYS (the 4711xxxx block:
 * 47110001 work items ... 47110009 trading). Package keys stay out of that
 * block so a new kernel key can never collide with one: this package uses the
 * 4712xxxx block, and 0123 is the payroll design record (ADR-123). The value
 * must stay stable across releases — two installs of different versions on one
 * database have to serialise on the SAME key.
 */
exports.PAYROLL_SCHEMA_LOCK_KEY = 47120123;
/**
 * @description Create/upgrade every payroll table (idempotent), with RLS at the
 * chokepoint. Every guarded request calls this, so on a fresh database several
 * requests arrive here at once; CREATE TABLE IF NOT EXISTS is not race-safe in
 * Postgres (the loser raises 23505 on pg_type_typname_nsp_index), hence the
 * package-owned advisory lock that makes concurrent bootstraps run one at a time.
 * @param pool - The package's database pool from the app context.
 * @returns Resolves once the schema is applied (or validated, under a
 * validate-only bootstrap policy).
 */
async function ensurePayrollSchema(pool) {
    await (0, database_1.runRuntimeSchemaBootstrap)({
        pool,
        moduleName: 'payroll schema',
        lockKey: exports.PAYROLL_SCHEMA_LOCK_KEY,
        statements: [
            // Declarations only: every table in its final shape. Indexes and the historical ALTER
            // evolution live in migrations/001-payroll.sql; a native kernel admits a reader's CREATE
            // TABLE IF NOT EXISTS as a verifiable declaration but refuses ALTER and ordered indexes.
            /* ── company ─────────────────────────────────────────────────────── */
            `CREATE TABLE IF NOT EXISTS payroll_company (
        user_sub TEXT PRIMARY KEY,
        company_name TEXT NOT NULL DEFAULT 'My Company',
        pay_frequency TEXT NOT NULL DEFAULT 'biweekly',
        state_code TEXT NOT NULL DEFAULT 'FL',
        suta_rate_pct NUMERIC NOT NULL DEFAULT ${payroll_tax_tables_1.DEFAULT_SUTA_RATE_PCT},
        suta_wage_base_cents BIGINT NOT NULL DEFAULT ${payroll_tax_tables_1.DEFAULT_SUTA_WAGE_BASE_CENTS},
        shift_pay_date BOOLEAN NOT NULL DEFAULT true,
        futa_credit_reduction_pct NUMERIC NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        legal_name TEXT NOT NULL DEFAULT '',
        trade_name TEXT NOT NULL DEFAULT '',
        ein_encrypted TEXT,
        ein_last4 TEXT NOT NULL DEFAULT '',
        address_line1 TEXT NOT NULL DEFAULT '',
        address_line2 TEXT NOT NULL DEFAULT '',
        city TEXT NOT NULL DEFAULT '',
        postal_code TEXT NOT NULL DEFAULT '',
        state_account_number TEXT NOT NULL DEFAULT '',
        depositor_status TEXT NOT NULL DEFAULT 'monthly',
        workweek_start_day INTEGER NOT NULL DEFAULT 0,
        ach_odfi_routing TEXT NOT NULL DEFAULT '',
        ach_odfi_name TEXT NOT NULL DEFAULT '',
        ach_company_id TEXT NOT NULL DEFAULT '',
        ach_entry_description TEXT NOT NULL DEFAULT 'PAYROLL',
        check_next_number INTEGER NOT NULL DEFAULT 1001,
        ach_next_trace INTEGER NOT NULL DEFAULT 1,
        bank_name TEXT NOT NULL DEFAULT '',
        bso_user_id TEXT NOT NULL DEFAULT '',
        contact_name TEXT NOT NULL DEFAULT '',
        contact_phone TEXT NOT NULL DEFAULT '',
        contact_email TEXT NOT NULL DEFAULT '',
        kind_of_employer TEXT NOT NULL DEFAULT 'N',
        employment_code TEXT NOT NULL DEFAULT 'R',
        workweek_start_time TEXT NOT NULL DEFAULT '00:00'
      )`,
            // Legal identity — without these a W-2 cannot be issued, only previewed.
            // Monthly vs semiweekly decides WHEN a deposit is due — see the deposits report.
            // FLSA requires a FIXED recurring 168-hour workweek; 0 = Sunday.
            // ACH origination — the employer's OWN bank receives the generated file.
            // oshal never moves money; these only shape the file the bank ingests.
            // v2.2 — settlement. The check sequence lives here so allocation is a
            // single UPDATE on one row: two operators printing at the same moment
            // serialise rather than being handed the same number.
            // The ACH trace sequence continues across files. Restarting it at 1 per
            // file makes two runs mint identical traces, and since the trace is the
            // only handle a return gives back, a return could then be matched to a
            // different pay run's payment.
            // EFW2 submitter identity. The BSO User ID names the person attesting to
            // the file's accuracy; SSA rejects a submission without a contact e-mail.
            /* ── employees ───────────────────────────────────────────────────── */
            `CREATE TABLE IF NOT EXISTS payroll_employees (
        employee_id TEXT PRIMARY KEY,
        user_sub TEXT NOT NULL,
        first_name TEXT NOT NULL,
        last_name TEXT NOT NULL,
        email TEXT,
        comp_type TEXT NOT NULL DEFAULT 'hourly',
        annual_salary_cents BIGINT NOT NULL DEFAULT 0,
        hourly_rate_cents BIGINT NOT NULL DEFAULT 0,
        default_hours NUMERIC NOT NULL DEFAULT 80,
        filing_status TEXT NOT NULL DEFAULT 'single',
        w4_step2 BOOLEAN NOT NULL DEFAULT false,
        w4_dependents_credit_cents BIGINT NOT NULL DEFAULT 0,
        w4_other_income_cents BIGINT NOT NULL DEFAULT 0,
        w4_deductions_cents BIGINT NOT NULL DEFAULT 0,
        w4_extra_withholding_cents BIGINT NOT NULL DEFAULT 0,
        k401_pct NUMERIC NOT NULL DEFAULT 0,
        roth_pct NUMERIC NOT NULL DEFAULT 0,
        health_per_period_cents BIGINT NOT NULL DEFAULT 0,
        other_posttax_cents BIGINT NOT NULL DEFAULT 0,
        state_rate_pct NUMERIC NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'active',
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        state_code TEXT NOT NULL DEFAULT '',
        state_allowances INTEGER NOT NULL DEFAULT 0,
        garnishment_cents BIGINT NOT NULL DEFAULT 0,
        birth_date DATE,
        w4_exempt BOOLEAN NOT NULL DEFAULT false,
        tipped_occupation_code TEXT NOT NULL DEFAULT '',
        hire_date DATE,
        termination_date DATE,
        prior_ytd_year INTEGER,
        prior_ytd_taxable_wages_cents BIGINT NOT NULL DEFAULT 0,
        prior_ytd_ss_taxable_cents BIGINT NOT NULL DEFAULT 0,
        prior_ytd_deferral_cents BIGINT NOT NULL DEFAULT 0,
        prior_ytd_supplemental_cents BIGINT NOT NULL DEFAULT 0,
        prior_ytd_gross_cents BIGINT NOT NULL DEFAULT 0,
        prior_ytd_fit_cents BIGINT NOT NULL DEFAULT 0,
        prior_ytd_ss_cents BIGINT NOT NULL DEFAULT 0,
        prior_ytd_medicare_cents BIGINT NOT NULL DEFAULT 0,
        prior_ytd_state_cents BIGINT NOT NULL DEFAULT 0,
        ssn_encrypted TEXT,
        ssn_last4 TEXT NOT NULL DEFAULT '',
        address_line1 TEXT NOT NULL DEFAULT '',
        address_line2 TEXT NOT NULL DEFAULT '',
        city TEXT NOT NULL DEFAULT '',
        postal_code TEXT NOT NULL DEFAULT '',
        worker_type TEXT NOT NULL DEFAULT 'w2',
        flsa_exempt BOOLEAN NOT NULL DEFAULT false,
        department TEXT NOT NULL DEFAULT '',
        cost_center TEXT NOT NULL DEFAULT '',
        work_location TEXT NOT NULL DEFAULT '',
        pay_method TEXT NOT NULL DEFAULT 'check',
        pto_balance_hours NUMERIC NOT NULL DEFAULT 0,
        sick_balance_hours NUMERIC NOT NULL DEFAULT 0,
        occupation TEXT NOT NULL DEFAULT '',
        name_prefix TEXT NOT NULL DEFAULT '',
        local_jurisdictions TEXT NOT NULL DEFAULT '[]'
      )`,
            // Identity + classification + org placement (v2).
            // W-2 employee vs 1099 contractor — different forms, different taxes.
            // FLSA exempt workers earn no overtime; non-exempt do. Getting this wrong is a wage claim.
            /* ── direct-deposit accounts ─────────────────────────────────────── */
            `CREATE TABLE IF NOT EXISTS payroll_bank_accounts (
        account_id TEXT PRIMARY KEY,
        user_sub TEXT NOT NULL,
        employee_id TEXT NOT NULL,
        nickname TEXT NOT NULL DEFAULT '',
        routing_encrypted TEXT,
        routing_last4 TEXT NOT NULL DEFAULT '',
        account_encrypted TEXT,
        account_last4 TEXT NOT NULL DEFAULT '',
        account_type TEXT NOT NULL DEFAULT 'checking',
        -- Splits apply in split_order; a null amount/percent means "the remainder".
        split_order INTEGER NOT NULL DEFAULT 1,
        split_amount_cents BIGINT,
        split_percent NUMERIC,
        active BOOLEAN NOT NULL DEFAULT true,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`,
            /* ── deduction elections ─────────────────────────────────────────── */
            `CREATE TABLE IF NOT EXISTS payroll_deduction_elections (
        election_id TEXT PRIMARY KEY,
        user_sub TEXT NOT NULL,
        employee_id TEXT NOT NULL,
        code TEXT NOT NULL,
        amount_cents BIGINT NOT NULL DEFAULT 0,
        percent_of_gross NUMERIC,
        annual_limit_cents BIGINT,
        lifetime_limit_cents BIGINT,
        ytd_cents BIGINT NOT NULL DEFAULT 0,
        lifetime_cents BIGINT NOT NULL DEFAULT 0,
        arrears_cents BIGINT NOT NULL DEFAULT 0,
        support_ccpa_pct NUMERIC,
        payee TEXT NOT NULL DEFAULT '',
        case_number TEXT NOT NULL DEFAULT '',
        effective_from DATE,
        effective_to DATE,
        active BOOLEAN NOT NULL DEFAULT true,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        served_on DATE,
        entered_on DATE,
        priority_rank INTEGER,
        order_pct NUMERIC,
        levy_filing_status TEXT NOT NULL DEFAULT '',
        levy_dependents INTEGER NOT NULL DEFAULT 0,
        levy_additional_std INTEGER NOT NULL DEFAULT 0,
        levy_statement_on DATE
      )`,
            /* ── runs ────────────────────────────────────────────────────────── */
            `CREATE TABLE IF NOT EXISTS payroll_runs (
        run_id TEXT PRIMARY KEY,
        user_sub TEXT NOT NULL,
        period_start DATE NOT NULL,
        period_end DATE NOT NULL,
        pay_date DATE NOT NULL,
        pay_frequency TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'draft',
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        kind TEXT NOT NULL DEFAULT 'regular',
        corrects_run_id TEXT,
        approved_by TEXT,
        approved_at TIMESTAMPTZ,
        note TEXT,
        suppress_voluntary BOOLEAN NOT NULL DEFAULT false
      )`,
            // One REGULAR run per period per company. Off-cycle runs are deliberately
            // exempt — the whole point of an off-cycle is a second check in a period.
            /* ── run lines ───────────────────────────────────────────────────── */
            `CREATE TABLE IF NOT EXISTS payroll_run_lines (
        run_id TEXT NOT NULL,
        employee_id TEXT NOT NULL,
        user_sub TEXT NOT NULL,
        hours NUMERIC NOT NULL DEFAULT 0,
        ot_hours NUMERIC NOT NULL DEFAULT 0,
        bonus_cents BIGINT NOT NULL DEFAULT 0,
        reimbursement_cents BIGINT NOT NULL DEFAULT 0,
        gross_cents BIGINT NOT NULL DEFAULT 0,
        fit_taxable_cents BIGINT NOT NULL DEFAULT 0,
        fica_taxable_cents BIGINT NOT NULL DEFAULT 0,
        ss_taxable_cents BIGINT NOT NULL DEFAULT 0,
        fit_cents BIGINT NOT NULL DEFAULT 0,
        ss_cents BIGINT NOT NULL DEFAULT 0,
        medicare_cents BIGINT NOT NULL DEFAULT 0,
        addl_medicare_cents BIGINT NOT NULL DEFAULT 0,
        state_cents BIGINT NOT NULL DEFAULT 0,
        pretax_cents BIGINT NOT NULL DEFAULT 0,
        posttax_cents BIGINT NOT NULL DEFAULT 0,
        net_cents BIGINT NOT NULL DEFAULT 0,
        er_ss_cents BIGINT NOT NULL DEFAULT 0,
        er_medicare_cents BIGINT NOT NULL DEFAULT 0,
        futa_cents BIGINT NOT NULL DEFAULT 0,
        suta_cents BIGINT NOT NULL DEFAULT 0,
        computed JSONB,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        PRIMARY KEY (run_id, employee_id),
        k401_cents BIGINT NOT NULL DEFAULT 0,
        health_cents BIGINT NOT NULL DEFAULT 0,
        roth_cents BIGINT NOT NULL DEFAULT 0,
        supplemental_fit_cents BIGINT NOT NULL DEFAULT 0,
        deferral_cents BIGINT NOT NULL DEFAULT 0,
        tips_cents BIGINT NOT NULL DEFAULT 0,
        qualified_ot_cents BIGINT NOT NULL DEFAULT 0,
        garnishment_cents BIGINT NOT NULL DEFAULT 0,
        disposable_cents BIGINT NOT NULL DEFAULT 0,
        supplemental_taxable_cents BIGINT NOT NULL DEFAULT 0,
        imputed_cents BIGINT NOT NULL DEFAULT 0,
        cash_earnings_cents BIGINT NOT NULL DEFAULT 0,
        nontaxable_paid_cents BIGINT NOT NULL DEFAULT 0,
        prorate_pct NUMERIC NOT NULL DEFAULT 100,
        bonus_method TEXT NOT NULL DEFAULT 'aggregate',
        ot_flsa_qualified BOOLEAN NOT NULL DEFAULT true,
        bonus_is_discretionary BOOLEAN NOT NULL DEFAULT false,
        warnings JSONB,
        workweek_hours JSONB,
        uses_earning_rows BOOLEAN NOT NULL DEFAULT false,
        local_tax_cents BIGINT NOT NULL DEFAULT 0,
        local_tax_breakdown TEXT NOT NULL DEFAULT '[]'
      )`,
            // Persisted because approveRun RECOMPUTES from the stored line: without the
            // column the flag read back as false and a bonus the operator marked
            // discretionary silently gained an FLSA overtime premium at approval.
            // v2: the line is assembled from earnings rows rather than scalar inputs.
            /* ── per-check earning rows ──────────────────────────────────────── */
            `CREATE TABLE IF NOT EXISTS payroll_line_earnings (
        earning_id TEXT PRIMARY KEY,
        user_sub TEXT NOT NULL,
        run_id TEXT NOT NULL,
        employee_id TEXT NOT NULL,
        code TEXT NOT NULL,
        hours NUMERIC NOT NULL DEFAULT 0,
        rate_cents BIGINT NOT NULL DEFAULT 0,
        amount_cents BIGINT NOT NULL DEFAULT 0,
        workweek INTEGER NOT NULL DEFAULT 1,
        gross_cents BIGINT NOT NULL DEFAULT 0,
        derived BOOLEAN NOT NULL DEFAULT false,
        memo TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        work_date DATE
      )`,
            /* ── per-check deduction rows ────────────────────────────────────── */
            `CREATE TABLE IF NOT EXISTS payroll_line_deductions (
        deduction_id TEXT PRIMARY KEY,
        user_sub TEXT NOT NULL,
        run_id TEXT NOT NULL,
        employee_id TEXT NOT NULL,
        code TEXT NOT NULL,
        requested_cents BIGINT NOT NULL DEFAULT 0,
        applied_cents BIGINT NOT NULL DEFAULT 0,
        arrears_added_cents BIGINT NOT NULL DEFAULT 0,
        reason TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        election_id TEXT NOT NULL DEFAULT '',
        prior_arrears_cents BIGINT
      )`,
            /* ── payment records ─────────────────────────────────────────────── */
            `CREATE TABLE IF NOT EXISTS payroll_payments (
        payment_id TEXT PRIMARY KEY,
        user_sub TEXT NOT NULL,
        run_id TEXT NOT NULL,
        employee_id TEXT NOT NULL,
        method TEXT NOT NULL DEFAULT 'check',
        amount_cents BIGINT NOT NULL DEFAULT 0,
        check_number TEXT NOT NULL DEFAULT '',
        bank_account_id TEXT,
        ach_trace TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'pending',
        issued_on DATE,
        cleared_on DATE,
        note TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        return_code TEXT NOT NULL DEFAULT '',
        return_reason TEXT NOT NULL DEFAULT '',
        returned_on DATE,
        noc_change_code TEXT NOT NULL DEFAULT ''
      )`,
            // A check number, once used, may not be reused — that is what makes a
            // register reconcile against a bank statement.
            // v2.2 — what the bank said back. Without these a payment sat at
            // 'pending' forever and a returned deposit was indistinguishable from a
            // successful one.
            // The trace is the ONLY handle a return gives us back, so it is indexed:
            // matching an imported return is a lookup on this column.
            /* ── imported ACH returns and notifications of change ─────────────── */
            `CREATE TABLE IF NOT EXISTS payroll_ach_events (
        event_id TEXT PRIMARY KEY,
        user_sub TEXT NOT NULL,
        kind TEXT NOT NULL,
        code TEXT NOT NULL,
        original_trace TEXT NOT NULL DEFAULT '',
        return_trace TEXT NOT NULL DEFAULT '',
        amount_cents BIGINT NOT NULL DEFAULT 0,
        individual_name TEXT NOT NULL DEFAULT '',
        payment_id TEXT,
        employee_id TEXT,
        -- Whether an NOC's correction has been written to the bank account.
        applied BOOLEAN NOT NULL DEFAULT false,
        detail JSONB,
        imported_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`,
            // The same return arriving twice must not double-count anyone as unpaid.
            /* ── artifacts produced, for traceability ─────────────────────────── */
            `CREATE TABLE IF NOT EXISTS payroll_filings (
        filing_id TEXT PRIMARY KEY,
        user_sub TEXT NOT NULL,
        kind TEXT NOT NULL,
        period TEXT NOT NULL,
        totals JSONB,
        note TEXT NOT NULL DEFAULT '',
        produced_by TEXT NOT NULL DEFAULT '',
        produced_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`,
            /* ── change audit log ────────────────────────────────────────────── */
            `CREATE TABLE IF NOT EXISTS payroll_audit (
        audit_id BIGSERIAL PRIMARY KEY,
        user_sub TEXT NOT NULL,
        entity TEXT NOT NULL,
        entity_id TEXT NOT NULL,
        action TEXT NOT NULL,
        actor TEXT NOT NULL,
        before_json JSONB,
        after_json JSONB,
        at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`,
            /* ── overpayment repayments across tax years (item 6) ─────────────── */
            `CREATE TABLE IF NOT EXISTS payroll_repayments (
        repayment_id TEXT PRIMARY KEY,
        user_sub TEXT NOT NULL,
        employee_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        original_tax_year INTEGER NOT NULL,
        repayment_date DATE NOT NULL,
        gross_repaid_cents BIGINT NOT NULL DEFAULT 0,
        fit_withheld_cents BIGINT NOT NULL DEFAULT 0,
        ss_wages_cents BIGINT NOT NULL DEFAULT 0,
        ss_tax_cents BIGINT NOT NULL DEFAULT 0,
        medicare_wages_cents BIGINT NOT NULL DEFAULT 0,
        medicare_tax_cents BIGINT NOT NULL DEFAULT 0,
        addl_medicare_tax_cents BIGINT NOT NULL DEFAULT 0,
        fica_statement_obtained BOOLEAN NOT NULL DEFAULT false,
        box1_delta_cents BIGINT NOT NULL DEFAULT 0,
        box2_delta_cents BIGINT NOT NULL DEFAULT 0,
        box3_delta_cents BIGINT NOT NULL DEFAULT 0,
        box4_delta_cents BIGINT NOT NULL DEFAULT 0,
        box5_delta_cents BIGINT NOT NULL DEFAULT 0,
        box6_delta_cents BIGINT NOT NULL DEFAULT 0,
        employee_repays_cents BIGINT NOT NULL DEFAULT 0,
        note TEXT NOT NULL DEFAULT '',
        recorded_by TEXT NOT NULL DEFAULT '',
        recorded_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`,
            /* ── leave accrual policies & ledger (item 9) ─────────────────────── */
            `CREATE TABLE IF NOT EXISTS payroll_leave_policies (
        policy_id TEXT PRIMARY KEY,
        user_sub TEXT NOT NULL,
        employee_id TEXT NOT NULL,
        leave_type TEXT NOT NULL,
        accrual_method TEXT NOT NULL DEFAULT 'per_hour',
        rate_ten_thousandths INTEGER NOT NULL DEFAULT 0,
        annual_cap_hundredths INTEGER NOT NULL DEFAULT 0,
        carryover_cap_hundredths INTEGER NOT NULL DEFAULT 0,
        balance_hundredths INTEGER NOT NULL DEFAULT 0,
        ytd_accrued_hundredths INTEGER NOT NULL DEFAULT 0,
        ytd_used_hundredths INTEGER NOT NULL DEFAULT 0,
        active BOOLEAN NOT NULL DEFAULT true,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`,
            `CREATE TABLE IF NOT EXISTS payroll_leave_ledger (
        entry_id TEXT PRIMARY KEY,
        user_sub TEXT NOT NULL,
        policy_id TEXT NOT NULL,
        employee_id TEXT NOT NULL,
        run_id TEXT,
        leave_type TEXT NOT NULL,
        entry_kind TEXT NOT NULL,
        entry_date DATE NOT NULL,
        hours_hundredths INTEGER NOT NULL DEFAULT 0,
        balance_after_hundredths INTEGER NOT NULL DEFAULT 0,
        note TEXT NOT NULL DEFAULT '',
        recorded_by TEXT NOT NULL DEFAULT '',
        recorded_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`,
            /* ── 1099-NEC contractor payments (item 9) ────────────────────────── */
            `CREATE TABLE IF NOT EXISTS payroll_contractor_payments (
        payment_id TEXT PRIMARY KEY,
        user_sub TEXT NOT NULL,
        employee_id TEXT NOT NULL,
        tax_year INTEGER NOT NULL,
        payment_date DATE NOT NULL,
        gross_cents BIGINT NOT NULL DEFAULT 0,
        fed_backup_wh_cents BIGINT NOT NULL DEFAULT 0,
        method TEXT NOT NULL DEFAULT 'ach',
        reference_number TEXT NOT NULL DEFAULT '',
        description TEXT NOT NULL DEFAULT '',
        voided BOOLEAN NOT NULL DEFAULT false,
        recorded_by TEXT NOT NULL DEFAULT '',
        recorded_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`,
            /* ── employer 401(k) match, benefit premiums & workers' comp (item 9) ─ */
            `CREATE TABLE IF NOT EXISTS payroll_employer_benefit_plans (
        plan_id TEXT PRIMARY KEY,
        user_sub TEXT NOT NULL,
        employee_id TEXT NOT NULL,
        plan_kind TEXT NOT NULL,
        plan_name TEXT NOT NULL DEFAULT '',
        class_code TEXT NOT NULL DEFAULT '',
        match_tier1_pct NUMERIC NOT NULL DEFAULT 100,
        match_tier1_cap_pct NUMERIC NOT NULL DEFAULT 3,
        match_tier2_pct NUMERIC NOT NULL DEFAULT 50,
        match_tier2_cap_pct NUMERIC NOT NULL DEFAULT 2,
        employer_premium_cents BIGINT NOT NULL DEFAULT 0,
        wc_rate_per_100_cents INTEGER NOT NULL DEFAULT 0,
        wc_exp_mod_thousandths INTEGER NOT NULL DEFAULT 1000,
        wc_exclude_ot_premium BOOLEAN NOT NULL DEFAULT true,
        active BOOLEAN NOT NULL DEFAULT true,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`,
            /* ── employee self-service grants, stubs & W-2s (item 5) ──────────── */
            `CREATE TABLE IF NOT EXISTS payroll_self_service_grants (
        grant_id TEXT PRIMARY KEY,
        user_sub TEXT NOT NULL,
        employee_id TEXT NOT NULL,
        employee_sub TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'active',
        invited_by TEXT NOT NULL DEFAULT '',
        invited_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        revoked_at TIMESTAMPTZ,
        revoked_by TEXT NOT NULL DEFAULT '',
        last_synced_at TIMESTAMPTZ
      )`,
            `CREATE UNIQUE INDEX IF NOT EXISTS payroll_ss_grants_emp ON payroll_self_service_grants (user_sub, employee_id)`,
            `CREATE INDEX IF NOT EXISTS payroll_ss_grants_sub ON payroll_self_service_grants (employee_sub, status)`,
            `CREATE TABLE IF NOT EXISTS payroll_self_service_stubs (
        stub_id TEXT PRIMARY KEY,
        user_sub TEXT NOT NULL,
        employee_sub TEXT NOT NULL,
        employee_id TEXT NOT NULL,
        run_id TEXT NOT NULL,
        pay_date DATE NOT NULL,
        period_start DATE NOT NULL,
        period_end DATE NOT NULL,
        run_kind TEXT NOT NULL DEFAULT 'regular',
        company_name TEXT NOT NULL DEFAULT '',
        employee_name TEXT NOT NULL DEFAULT '',
        gross_cents BIGINT NOT NULL DEFAULT 0,
        net_cents BIGINT NOT NULL DEFAULT 0,
        stub_json JSONB NOT NULL,
        published_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`,
            `CREATE UNIQUE INDEX IF NOT EXISTS payroll_ss_stubs_run_emp ON payroll_self_service_stubs (user_sub, run_id, employee_id)`,
            `CREATE INDEX IF NOT EXISTS payroll_ss_stubs_sub ON payroll_self_service_stubs (employee_sub, pay_date DESC)`,
            `CREATE TABLE IF NOT EXISTS payroll_self_service_w2 (
        w2_id TEXT PRIMARY KEY,
        user_sub TEXT NOT NULL,
        employee_sub TEXT NOT NULL,
        employee_id TEXT NOT NULL,
        tax_year INTEGER NOT NULL,
        company_name TEXT NOT NULL DEFAULT '',
        employee_name TEXT NOT NULL DEFAULT '',
        ssn_last4 TEXT NOT NULL DEFAULT '',
        wages_box1_cents BIGINT NOT NULL DEFAULT 0,
        fit_box2_cents BIGINT NOT NULL DEFAULT 0,
        w2_json JSONB NOT NULL,
        published_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`,
            `CREATE UNIQUE INDEX IF NOT EXISTS payroll_ss_w2_emp_year ON payroll_self_service_w2 (user_sub, employee_id, tax_year)`,
            `CREATE INDEX IF NOT EXISTS payroll_ss_w2_sub ON payroll_self_service_w2 (employee_sub, tax_year DESC)`,
            ...(0, database_1.buildOwnerRlsPolicyStatements)('payroll_company', 'user_sub'),
            ...(0, database_1.buildOwnerRlsPolicyStatements)('payroll_employees', 'user_sub'),
            ...(0, database_1.buildOwnerRlsPolicyStatements)('payroll_bank_accounts', 'user_sub'),
            ...(0, database_1.buildOwnerRlsPolicyStatements)('payroll_deduction_elections', 'user_sub'),
            ...(0, database_1.buildOwnerRlsPolicyStatements)('payroll_runs', 'user_sub'),
            ...(0, database_1.buildOwnerRlsPolicyStatements)('payroll_run_lines', 'user_sub'),
            ...(0, database_1.buildOwnerRlsPolicyStatements)('payroll_line_earnings', 'user_sub'),
            ...(0, database_1.buildOwnerRlsPolicyStatements)('payroll_line_deductions', 'user_sub'),
            ...(0, database_1.buildOwnerRlsPolicyStatements)('payroll_payments', 'user_sub'),
            ...(0, database_1.buildOwnerRlsPolicyStatements)('payroll_audit', 'user_sub'),
            ...(0, database_1.buildOwnerRlsPolicyStatements)('payroll_ach_events', 'user_sub'),
            ...(0, database_1.buildOwnerRlsPolicyStatements)('payroll_filings', 'user_sub'),
            ...(0, database_1.buildOwnerRlsPolicyStatements)('payroll_repayments', 'user_sub'),
            ...(0, database_1.buildOwnerRlsPolicyStatements)('payroll_leave_policies', 'user_sub'),
            ...(0, database_1.buildOwnerRlsPolicyStatements)('payroll_leave_ledger', 'user_sub'),
            ...(0, database_1.buildOwnerRlsPolicyStatements)('payroll_contractor_payments', 'user_sub'),
            ...(0, database_1.buildOwnerRlsPolicyStatements)('payroll_employer_benefit_plans', 'user_sub'),
            `ALTER TABLE payroll_self_service_grants ENABLE ROW LEVEL SECURITY`,
            `ALTER TABLE payroll_self_service_grants FORCE ROW LEVEL SECURITY`,
            `DROP POLICY IF EXISTS payroll_self_service_grants_select ON payroll_self_service_grants`,
            `CREATE POLICY payroll_self_service_grants_select ON payroll_self_service_grants FOR SELECT USING (user_sub = current_setting('oshal.current_sub', true) OR (employee_sub = current_setting('oshal.current_sub', true) AND status = 'active'))`,
            `DROP POLICY IF EXISTS payroll_self_service_grants_insert ON payroll_self_service_grants`,
            `CREATE POLICY payroll_self_service_grants_insert ON payroll_self_service_grants FOR INSERT WITH CHECK (user_sub = current_setting('oshal.current_sub', true))`,
            `DROP POLICY IF EXISTS payroll_self_service_grants_update ON payroll_self_service_grants`,
            `CREATE POLICY payroll_self_service_grants_update ON payroll_self_service_grants FOR UPDATE USING (user_sub = current_setting('oshal.current_sub', true)) WITH CHECK (user_sub = current_setting('oshal.current_sub', true))`,
            `DROP POLICY IF EXISTS payroll_self_service_grants_delete ON payroll_self_service_grants`,
            `CREATE POLICY payroll_self_service_grants_delete ON payroll_self_service_grants FOR DELETE USING (user_sub = current_setting('oshal.current_sub', true))`,
            `ALTER TABLE payroll_self_service_stubs ENABLE ROW LEVEL SECURITY`,
            `ALTER TABLE payroll_self_service_stubs FORCE ROW LEVEL SECURITY`,
            `DROP POLICY IF EXISTS payroll_self_service_stubs_select ON payroll_self_service_stubs`,
            `CREATE POLICY payroll_self_service_stubs_select ON payroll_self_service_stubs FOR SELECT USING (user_sub = current_setting('oshal.current_sub', true) OR employee_sub = current_setting('oshal.current_sub', true))`,
            `DROP POLICY IF EXISTS payroll_self_service_stubs_insert ON payroll_self_service_stubs`,
            `CREATE POLICY payroll_self_service_stubs_insert ON payroll_self_service_stubs FOR INSERT WITH CHECK (user_sub = current_setting('oshal.current_sub', true))`,
            `DROP POLICY IF EXISTS payroll_self_service_stubs_update ON payroll_self_service_stubs`,
            `CREATE POLICY payroll_self_service_stubs_update ON payroll_self_service_stubs FOR UPDATE USING (user_sub = current_setting('oshal.current_sub', true)) WITH CHECK (user_sub = current_setting('oshal.current_sub', true))`,
            `DROP POLICY IF EXISTS payroll_self_service_stubs_delete ON payroll_self_service_stubs`,
            `CREATE POLICY payroll_self_service_stubs_delete ON payroll_self_service_stubs FOR DELETE USING (user_sub = current_setting('oshal.current_sub', true))`,
            `ALTER TABLE payroll_self_service_w2 ENABLE ROW LEVEL SECURITY`,
            `ALTER TABLE payroll_self_service_w2 FORCE ROW LEVEL SECURITY`,
            `DROP POLICY IF EXISTS payroll_self_service_w2_select ON payroll_self_service_w2`,
            `CREATE POLICY payroll_self_service_w2_select ON payroll_self_service_w2 FOR SELECT USING (user_sub = current_setting('oshal.current_sub', true) OR employee_sub = current_setting('oshal.current_sub', true))`,
            `DROP POLICY IF EXISTS payroll_self_service_w2_insert ON payroll_self_service_w2`,
            `CREATE POLICY payroll_self_service_w2_insert ON payroll_self_service_w2 FOR INSERT WITH CHECK (user_sub = current_setting('oshal.current_sub', true))`,
            `DROP POLICY IF EXISTS payroll_self_service_w2_update ON payroll_self_service_w2`,
            `CREATE POLICY payroll_self_service_w2_update ON payroll_self_service_w2 FOR UPDATE USING (user_sub = current_setting('oshal.current_sub', true)) WITH CHECK (user_sub = current_setting('oshal.current_sub', true))`,
            `DROP POLICY IF EXISTS payroll_self_service_w2_delete ON payroll_self_service_w2`,
            `CREATE POLICY payroll_self_service_w2_delete ON payroll_self_service_w2 FOR DELETE USING (user_sub = current_setting('oshal.current_sub', true))`,
        ],
        requirements: [
            // Listed so a validate-only bootstrap policy fails LOUD on a half-upgraded
            // install instead of quietly running payroll against a missing column.
            { table: 'payroll_company', columns: ['user_sub', 'pay_frequency', 'legal_name', 'ein_encrypted', 'depositor_status', 'workweek_start_day', 'ach_odfi_routing', 'ach_company_id'] },
            { table: 'payroll_employees', columns: ['employee_id', 'user_sub', 'ssn_encrypted', 'ssn_last4', 'worker_type', 'flsa_exempt', 'department', 'pay_method'] },
            { table: 'payroll_bank_accounts', columns: ['account_id', 'user_sub', 'employee_id', 'routing_encrypted', 'split_order'] },
            { table: 'payroll_deduction_elections', columns: ['election_id', 'user_sub', 'employee_id', 'code', 'arrears_cents', 'served_on', 'priority_rank', 'levy_filing_status'] },
            { table: 'payroll_runs', columns: ['run_id', 'user_sub', 'kind', 'corrects_run_id', 'approved_by', 'suppress_voluntary'] },
            { table: 'payroll_run_lines', columns: ['run_id', 'employee_id', 'user_sub', 'net_cents', 'uses_earning_rows', 'workweek_hours', 'bonus_is_discretionary'] },
            { table: 'payroll_line_earnings', columns: ['earning_id', 'user_sub', 'run_id', 'employee_id', 'code', 'workweek', 'work_date'] },
            { table: 'payroll_line_deductions', columns: ['deduction_id', 'user_sub', 'run_id', 'employee_id', 'code', 'arrears_added_cents', 'election_id', 'prior_arrears_cents'] },
            { table: 'payroll_payments', columns: ['payment_id', 'user_sub', 'run_id', 'employee_id', 'method', 'status', 'ach_trace', 'return_code', 'returned_on'] },
            { table: 'payroll_audit', columns: ['user_sub', 'entity', 'entity_id', 'action', 'actor', 'before_json', 'after_json'] },
            { table: 'payroll_ach_events', columns: ['event_id', 'user_sub', 'kind', 'code', 'original_trace', 'payment_id', 'applied'] },
            { table: 'payroll_filings', columns: ['filing_id', 'user_sub', 'kind', 'period', 'totals', 'produced_by'] },
            { table: 'payroll_repayments', columns: ['repayment_id', 'user_sub', 'employee_id', 'kind', 'original_tax_year', 'repayment_date', 'gross_repaid_cents', 'box1_delta_cents', 'box3_delta_cents', 'employee_repays_cents'] },
            { table: 'payroll_leave_policies', columns: ['policy_id', 'user_sub', 'employee_id', 'leave_type', 'accrual_method', 'rate_ten_thousandths', 'balance_hundredths', 'ytd_accrued_hundredths', 'ytd_used_hundredths'] },
            { table: 'payroll_leave_ledger', columns: ['entry_id', 'user_sub', 'policy_id', 'employee_id', 'leave_type', 'entry_kind', 'entry_date', 'hours_hundredths', 'balance_after_hundredths'] },
            { table: 'payroll_contractor_payments', columns: ['payment_id', 'user_sub', 'employee_id', 'tax_year', 'payment_date', 'gross_cents', 'fed_backup_wh_cents', 'voided'] },
            { table: 'payroll_employer_benefit_plans', columns: ['plan_id', 'user_sub', 'employee_id', 'plan_kind', 'plan_name', 'class_code', 'employer_premium_cents', 'wc_rate_per_100_cents', 'active'] },
            { table: 'payroll_self_service_grants', columns: ['grant_id', 'user_sub', 'employee_id', 'employee_sub', 'status', 'invited_by', 'invited_at'] },
            { table: 'payroll_self_service_stubs', columns: ['stub_id', 'user_sub', 'employee_sub', 'employee_id', 'run_id', 'pay_date', 'gross_cents', 'net_cents', 'stub_json'] },
            { table: 'payroll_self_service_w2', columns: ['w2_id', 'user_sub', 'employee_sub', 'employee_id', 'tax_year', 'ssn_last4', 'wages_box1_cents', 'fit_box2_cents', 'w2_json'] },
        ],
    });
}
