"use strict";
/**
 * v2 HTTP surface — identity, elections, earning rows, gross-up, payments,
 * the audit trail, and the reports that connect payroll to accounting.
 *
 * Mounted by createPayrollRoutes onto the same router, so everything still lives
 * under /api/payroll behind one OIDC gate. Split into its own module because
 * payroll-routes.ts was approaching the file cap and these are a coherent set.
 *
 * THE SSN RULE, enforced here rather than merely documented: exactly ONE route
 * returns a full Social Security number, it requires an explicit confirm, and it
 * writes an audit row before returning. Every other route sees ***-**-1234.
 *
 *
 * @module payroll-routes-v2
 */
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.createPayments = void 0;
exports.recomputeEarningRowLine = recomputeEarningRowLine;
exports.registerV2Routes = registerV2Routes;
const crypto = __importStar(require("crypto"));
const explicit_write_confirmation_1 = require("@/shared/security/explicit-write-confirmation");
const payroll_codes_1 = require("./payroll-codes");
const payroll_grossup_1 = require("./payroll-grossup");
const payroll_ledger_1 = require("./payroll-ledger");
Object.defineProperty(exports, "createPayments", { enumerable: true, get: function () { return payroll_ledger_1.createPayments; } });
const payroll_identity_1 = require("./payroll-identity");
const payroll_reports_1 = require("./payroll-reports");
const payroll_nacha_1 = require("./payroll-nacha");
const payroll_deposits_1 = require("./payroll-deposits");
const payroll_local_tax_1 = require("./payroll-local-tax");
const payroll_repayments_1 = require("./payroll-repayments");
const payroll_garnish_1 = require("./payroll-garnish");
const payroll_garnish_waterfall_1 = require("./payroll-garnish-waterfall");
const payroll_engine_1 = require("./payroll-engine");
const payroll_workweek_1 = require("./payroll-workweek");
const payroll_flsa_records_1 = require("./payroll-flsa-records");
const payroll_forms_1 = require("./payroll-forms");
const payroll_tax_tables_1 = require("./payroll-tax-tables");
const payroll_store_1 = require("./payroll-store");
/** Fetch a row owned by the caller. */
async function owned(ctx, table, idCol, id, sub) {
    const r = await ctx.pool.query(`SELECT * FROM ${table} WHERE ${idCol} = $1 AND user_sub = $2`, [id, sub]);
    return r.rows[0] || null;
}
/** Engine options for one employee on one run, read through any client (a pool, or approval's transaction). */
async function engineOpts(q, sub, run, emp) {
    const company = await (0, payroll_store_1.getCompany)(q, sub);
    const payDate = (0, payroll_store_1.isoDate)(run.pay_date);
    const year = Number(payDate.slice(0, 4));
    return {
        periodsPerYear: payroll_tax_tables_1.PAY_PERIODS[String(run.pay_frequency)] || 26,
        age: (0, payroll_store_1.ageAtYearEnd)(emp.birth_date, year),
        state: {
            code: String(emp.state_code || company.state_code || ''),
            manualRatePct: (0, payroll_store_1.num)(emp.state_rate_pct),
            allowances: (0, payroll_store_1.num)(emp.state_allowances),
        },
        ytd: await (0, payroll_store_1.ytdBefore)(q, sub, emp, payDate, String(run.run_id)),
        employerTax: {
            sutaRatePct: (0, payroll_store_1.num)(company.suta_rate_pct, payroll_tax_tables_1.DEFAULT_SUTA_RATE_PCT),
            sutaWageBaseCents: (0, payroll_store_1.money)(company.suta_wage_base_cents, payroll_tax_tables_1.DEFAULT_SUTA_WAGE_BASE_CENTS),
            futaCreditReductionPct: (0, payroll_store_1.num)(company.futa_credit_reduction_pct),
            minimumWageCents: (0, payroll_tax_tables_1.minimumWageCents)(String(emp.state_code || company.state_code || ''), payDate),
        },
        suppressVoluntaryDeductions: run.suppress_voluntary === true,
        payDate,
        localJurisdictions: (0, payroll_local_tax_1.parseJurisdictionList)(emp.local_jurisdictions),
    };
}
/**
 * @description Recompute a line built from earning rows, with that engine, on any
 * client. Approval passes this in so a paid line keeps its earning rows and its
 * deduction elections instead of being recomputed from hours and rate.
 * @param q - The approving transaction's client.
 * @param sub - Owning OIDC sub.
 * @param run - The run being approved.
 * @param emp - The employee row.
 * @returns The recomputed check, including any garnishment refusals.
 */
async function recomputeEarningRowLine(q, sub, run, emp) {
    const empId = String(emp.employee_id);
    const dated = await datedEarnings(q, sub, run, emp, await (0, payroll_ledger_1.getLineEarnings)(q, sub, String(run.run_id), empId));
    const deductions = withSettings(emp, await (0, payroll_ledger_1.getDeductionRows)(q, sub, empId, (0, payroll_store_1.isoDate)(run.pay_date)));
    return (0, payroll_ledger_1.recomputeLineV2)(q, sub, run, emp, dated.rows, deductions, { ...await engineOpts(q, sub, run, emp), ...dated.opts });
}
/**
 * The deductions set on the employee form (401(k) and Roth percentages, health
 * premium, other post-tax, the single garnishment amount) as rows, for every code
 * no election already covers, so a line moved to earning rows (Hours by day)
 * keeps the deductions the hours-and-rate line took. The single garnishment
 * amount stays unused once garnishment orders are on file, as on that line.
 */
function withSettings(emp, elections) {
    const has = new Set(elections.map((e) => e.code));
    const out = [...elections];
    const add = (row) => { if (!has.has(row.code))
        out.push(row); };
    if ((0, payroll_store_1.num)(emp.k401_pct) > 0)
        add({ code: 'K401', amountCents: 0, percentOfGross: (0, payroll_store_1.num)(emp.k401_pct) });
    if ((0, payroll_store_1.num)(emp.roth_pct) > 0)
        add({ code: 'ROTH401', amountCents: 0, percentOfGross: (0, payroll_store_1.num)(emp.roth_pct) });
    if ((0, payroll_store_1.money)(emp.health_per_period_cents) > 0)
        add({ code: 'MED125', amountCents: (0, payroll_store_1.money)(emp.health_per_period_cents) });
    if ((0, payroll_store_1.money)(emp.other_posttax_cents) > 0)
        add({ code: 'OTHER_POST', amountCents: (0, payroll_store_1.money)(emp.other_posttax_cents) });
    if ((0, payroll_store_1.money)(emp.garnishment_cents) > 0 && !elections.some((e) => (0, payroll_garnish_1.isGarnishmentCode)(e.code))) {
        add({ code: 'GARN_CREDITOR', amountCents: (0, payroll_store_1.money)(emp.garnishment_cents) });
    }
    return out;
}
/**
 * Place dated rows in the company's workweeks and read what earlier paid checks
 * recorded for a workweek this check shares (payroll-workweek). Undated rows
 * pass through as entered.
 */
async function datedEarnings(q, sub, run, emp, rows) {
    const company = await (0, payroll_store_1.getCompany)(q, sub);
    const placed = (0, payroll_workweek_1.assignWorkweeks)(rows, (0, payroll_store_1.isoDate)(run.period_start), (0, payroll_store_1.isoDate)(run.period_end), (0, payroll_store_1.num)(company.workweek_start_day));
    if (placed.refusal || !Object.keys(placed.weekStarts).length)
        return { rows: placed.rows, opts: {}, refusal: placed.refusal };
    const carried = await (0, payroll_workweek_1.carriedWorkweeks)(q, sub, String(emp.employee_id), String(run.run_id), placed.weekStarts, (0, payroll_store_1.isoDate)(run.period_start));
    return { rows: placed.rows, opts: { carriedWorkweeks: carried, weekStarts: placed.weekStarts }, refusal: '' };
}
/** Register identity + PII routes. */
function identityRoutes(router, ctx, guarded) {
    router.put('/company/identity', guarded('company.identity', async (req, res, sub) => {
        const b = (req.body || {});
        const before = await (0, payroll_store_1.getCompany)(ctx.pool, sub);
        const ein = (0, payroll_identity_1.normalizeEin)(b.ein);
        if (b.ein && !ein) {
            res.status(400).json({ error: 'bad_ein', message: 'An EIN must be 9 digits.' });
            return;
        }
        const r = await ctx.pool.query(`UPDATE payroll_company SET legal_name=$2, trade_name=$3, address_line1=$4, address_line2=$5,
              city=$6, postal_code=$7, state_account_number=$8, depositor_status=$9,
              workweek_start_day=$10, ein_encrypted=COALESCE($11, ein_encrypted),
              ein_last4=COALESCE($12, ein_last4), workweek_start_time=$13, updated_at=now()
        WHERE user_sub=$1 RETURNING *`, [sub, String(b.legalName || '').slice(0, 200), String(b.tradeName || '').slice(0, 200),
            String(b.addressLine1 || '').slice(0, 200), String(b.addressLine2 || '').slice(0, 200),
            String(b.city || '').slice(0, 100), String(b.postalCode || '').slice(0, 20),
            String(b.stateAccountNumber || '').slice(0, 40),
            b.depositorStatus === 'semiweekly' ? 'semiweekly' : 'monthly',
            Math.min(6, Math.max(0, Math.trunc((0, payroll_store_1.num)(b.workweekStartDay)))),
            ein ? await (0, payroll_identity_1.sealIdentifier)(sub, ein) : null, ein ? (0, payroll_identity_1.last4)(ein) : null,
            // 29 CFR 516.2(a)(5): the time of day the workweek begins, beside its day.
            /^([01]\d|2[0-3]):[0-5]\d$/.test(String(b.workweekStartTime || '')) ? String(b.workweekStartTime) : '00:00']);
        await (0, payroll_ledger_1.recordAudit)(ctx.pool, sub, 'company', sub, 'update', sub, before, r.rows[0]);
        res.json({ company: (0, payroll_store_1.scrubSecrets)(r.rows[0]) });
    }));
    router.put('/employees/:id/identity', guarded('employee.identity', async (req, res, sub) => {
        const b = (req.body || {});
        const id = String(req.params.id);
        const before = await owned(ctx, 'payroll_employees', 'employee_id', id, sub);
        if (!before) {
            res.status(404).json({ error: 'not_found' });
            return;
        }
        const ssn = b.ssn === undefined || b.ssn === '' ? null : (0, payroll_identity_1.normalizeSsn)(b.ssn);
        if (b.ssn && !ssn) {
            res.status(400).json({ error: 'bad_ssn', message: 'That is not a structurally valid Social Security number.' });
            return;
        }
        const r = await ctx.pool.query(`UPDATE payroll_employees SET address_line1=$3, address_line2=$4, city=$5, postal_code=$6,
              worker_type=$7, flsa_exempt=$8, department=$9, cost_center=$10, work_location=$11,
              pay_method=$12, ssn_encrypted=COALESCE($13, ssn_encrypted),
              ssn_last4=COALESCE($14, ssn_last4), updated_at=now()
        WHERE employee_id=$1 AND user_sub=$2 RETURNING *`, [id, sub, String(b.addressLine1 || '').slice(0, 200), String(b.addressLine2 || '').slice(0, 200),
            String(b.city || '').slice(0, 100), String(b.postalCode || '').slice(0, 20),
            b.workerType === '1099' ? '1099' : 'w2', b.flsaExempt === true,
            String(b.department || '').slice(0, 80), String(b.costCenter || '').slice(0, 80),
            String(b.workLocation || '').slice(0, 80),
            b.payMethod === 'direct_deposit' ? 'direct_deposit' : 'check',
            ssn ? await (0, payroll_identity_1.sealIdentifier)(sub, ssn) : null, ssn ? (0, payroll_identity_1.last4)(ssn) : null]);
        await (0, payroll_ledger_1.recordAudit)(ctx.pool, sub, 'employee', id, 'update', sub, before, r.rows[0]);
        const out = (0, payroll_store_1.normalizeDates)(r.rows[0]);
        out.ssn_masked = (0, payroll_identity_1.maskSsn)(String(out.ssn_last4 || ''));
        res.json({ employee: out });
    }));
    /** The ONE route that returns a full SSN. Confirm-gated and audited. */
    router.post('/employees/:id/ssn', guarded('employee.ssn.reveal', async (req, res, sub) => {
        if (!(0, explicit_write_confirmation_1.hasExplicitWriteConfirmation)(req.body)) {
            res.status(428).json((0, explicit_write_confirmation_1.confirmationRequiredPayload)('no-reveal', 'Revealing a full Social Security number'));
            return;
        }
        const id = String(req.params.id);
        const emp = await owned(ctx, 'payroll_employees', 'employee_id', id, sub);
        if (!emp) {
            res.status(404).json({ error: 'not_found' });
            return;
        }
        const ssn = await (0, payroll_identity_1.openIdentifier)(sub, emp.ssn_encrypted);
        if (!ssn) {
            res.status(409).json({ error: 'no_ssn', message: 'No SSN is on file for this employee.' });
            return;
        }
        // Audited BEFORE the value leaves — a read that is not recorded did not happen.
        await (0, payroll_ledger_1.recordAudit)(ctx.pool, sub, 'employee', id, 'ssn-reveal', sub, null, { revealed: true, reason: String(req.body.reason || '') });
        res.json({ ssn, reason: 'This read has been recorded on the audit trail.' });
    }));
    router.get('/employees/:id/bank-accounts', guarded('bank.list', async (req, res, sub) => {
        const rows = (await ctx.pool.query(`SELECT account_id, nickname, routing_last4, account_last4, account_type, split_order,
              split_amount_cents, split_percent, active
         FROM payroll_bank_accounts WHERE user_sub=$1 AND employee_id=$2 ORDER BY split_order`, [sub, String(req.params.id)])).rows;
        res.json({ accounts: rows.map((a) => ({ ...a, account_masked: (0, payroll_identity_1.maskAccount)(String(a.account_last4 || '')) })) });
    }));
    router.post('/employees/:id/bank-accounts', guarded('bank.create', async (req, res, sub) => {
        const b = (req.body || {});
        const id = String(req.params.id);
        if (!await owned(ctx, 'payroll_employees', 'employee_id', id, sub)) {
            res.status(404).json({ error: 'not_found' });
            return;
        }
        const routing = (0, payroll_identity_1.normalizeRouting)(b.routing);
        if (!routing) {
            res.status(400).json({ error: 'bad_routing', message: 'That routing number fails its ABA check digit.' });
            return;
        }
        const account = String(b.account || '').replace(/\D/g, '');
        if (account.length < 4) {
            res.status(400).json({ error: 'bad_account' });
            return;
        }
        const accountId = crypto.randomUUID();
        await ctx.pool.query(`INSERT INTO payroll_bank_accounts (account_id, user_sub, employee_id, nickname, routing_encrypted,
          routing_last4, account_encrypted, account_last4, account_type, split_order, split_amount_cents, split_percent)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`, [accountId, sub, id, String(b.nickname || '').slice(0, 60), await (0, payroll_identity_1.sealIdentifier)(sub, routing), (0, payroll_identity_1.last4)(routing),
            await (0, payroll_identity_1.sealIdentifier)(sub, account), (0, payroll_identity_1.last4)(account),
            b.accountType === 'savings' ? 'savings' : 'checking',
            Math.max(1, Math.trunc((0, payroll_store_1.num)(b.splitOrder, 1))),
            b.splitAmountCents === undefined ? null : (0, payroll_store_1.money)(b.splitAmountCents),
            b.splitPercent === undefined ? null : (0, payroll_store_1.num)(b.splitPercent)]);
        await (0, payroll_ledger_1.recordAudit)(ctx.pool, sub, 'bank_account', accountId, 'create', sub, null, { employee_id: id });
        res.json({ ok: true, accountId });
    }));
}
/** Register deduction-election routes. */
function electionRoutes(router, ctx, guarded) {
    router.get('/codes', guarded('codes', async (_req, res) => {
        res.json({
            earnings: Object.values(payroll_codes_1.EARNINGS_CODES).map((e) => ({
                code: e.code, label: e.label, entry: e.entry, multiplier: e.multiplier,
                paid: e.paid, hoursWorked: e.hoursWorked, note: e.note,
            })),
            deductions: Object.values(payroll_codes_1.DEDUCTION_CODES).map((d) => ({
                code: d.code, label: d.label, reduces: d.reduces, statutory: d.statutory,
                garnishmentPriority: d.garnishmentPriority, note: d.note,
            })),
        });
    }));
    router.get('/employees/:id/deductions', guarded('elections.list', async (req, res, sub) => {
        const rows = (await ctx.pool.query('SELECT * FROM payroll_deduction_elections WHERE user_sub=$1 AND employee_id=$2 ORDER BY code', [sub, String(req.params.id)])).rows;
        res.json({ elections: (0, payroll_store_1.normalizeRows)(rows) });
    }));
    router.delete('/employees/:id/deductions/:electionId', guarded('elections.delete', async (req, res, sub) => {
        const eid = String(req.params.electionId);
        const before = await owned(ctx, 'payroll_deduction_elections', 'election_id', eid, sub);
        if (!before) {
            res.status(404).json({ error: 'not_found' });
            return;
        }
        // Never hard-delete an election with history — deactivate it so the audit
        // trail and any arrears balance survive.
        const r = await ctx.pool.query('UPDATE payroll_deduction_elections SET active=false, updated_at=now() WHERE election_id=$1 AND user_sub=$2 RETURNING *', [eid, sub]);
        await (0, payroll_ledger_1.recordAudit)(ctx.pool, sub, 'deduction_election', eid, 'deactivate', sub, before, r.rows[0]);
        res.json({ ok: true, deactivated: true });
    }));
}
/** Register earning-row + gross-up routes. */
function earningsRoutes(router, ctx, guarded) {
    router.get('/runs/:id/lines/:employeeId/earnings', guarded('earnings.list', async (req, res, sub) => {
        res.json({ earnings: await (0, payroll_ledger_1.getLineEarnings)(ctx.pool, sub, String(req.params.id), String(req.params.employeeId)) });
    }));
    router.put('/runs/:id/lines/:employeeId/earnings', guarded('earnings.set', async (req, res, sub) => {
        const runId = String(req.params.id);
        const empId = String(req.params.employeeId);
        const run = await owned(ctx, 'payroll_runs', 'run_id', runId, sub);
        if (!run) {
            res.status(404).json({ error: 'not_found' });
            return;
        }
        if (run.status !== 'draft') {
            res.status(409).json({ error: 'run_not_draft', message: 'Only a draft run can be edited. Void the paid run to correct it.' });
            return;
        }
        const emp = await owned(ctx, 'payroll_employees', 'employee_id', empId, sub);
        if (!emp) {
            res.status(404).json({ error: 'employee_not_found' });
            return;
        }
        const rows = Array.isArray((req.body || {}).earnings) ? req.body.earnings : [];
        const unknown = rows.map((r) => String(r.code || '').toUpperCase()).filter((c) => !payroll_codes_1.EARNINGS_CODES[c]);
        if (unknown.length) {
            res.status(400).json({ error: 'unknown_earnings_code', message: `Unknown code(s): ${[...new Set(unknown)].join(', ')}.` });
            return;
        }
        const entered = rows.map((r) => ({
            code: String(r.code).toUpperCase(), hours: (0, payroll_store_1.num)(r.hours), rateCents: (0, payroll_store_1.money)(r.rateCents),
            amountCents: (0, payroll_store_1.money)(r.amountCents), workweek: Math.max(1, Math.trunc((0, payroll_store_1.num)(r.workweek, 1)) || 1),
            memo: String(r.memo || ''), ...(r.workDate ? { workDate: String(r.workDate).slice(0, 10) } : {}),
        }));
        // A dated row's workweek comes from its date (29 CFR 516.2(a)(7)), never from the typed index.
        const dated = await datedEarnings(ctx.pool, sub, run, emp, entered);
        if (dated.refusal) {
            res.status(422).json({ error: 'bad_work_date', message: dated.refusal });
            return;
        }
        await (0, payroll_ledger_1.setLineEarnings)(ctx.pool, sub, runId, empId, dated.rows);
        const deductions = withSettings(emp, await (0, payroll_ledger_1.getDeductionRows)(ctx.pool, sub, empId, (0, payroll_store_1.isoDate)(run.pay_date)));
        const check = await (0, payroll_ledger_1.recomputeLineV2)(ctx.pool, sub, run, emp, dated.rows, deductions, { ...await engineOpts(ctx.pool, sub, run, emp), ...dated.opts });
        res.json({ ok: true, check, warnings: check.warnings });
    }));
    router.post('/grossup', guarded('grossup', async (req, res, sub) => {
        const b = (req.body || {});
        const empId = String(b.employeeId || '');
        const runId = String(b.runId || '');
        const run = await owned(ctx, 'payroll_runs', 'run_id', runId, sub);
        const emp = await owned(ctx, 'payroll_employees', 'employee_id', empId, sub);
        if (!run || !emp) {
            res.status(404).json({ error: 'not_found' });
            return;
        }
        const code = String(b.code || 'BONUS_D').toUpperCase();
        if (!payroll_codes_1.EARNINGS_CODES[code]) {
            res.status(400).json({ error: 'unknown_earnings_code' });
            return;
        }
        const base = await (0, payroll_ledger_1.getLineEarnings)(ctx.pool, sub, runId, empId);
        const deductions = await (0, payroll_ledger_1.getDeductionRows)(ctx.pool, sub, empId, (0, payroll_store_1.isoDate)(run.pay_date));
        const result = (0, payroll_grossup_1.grossUp)((0, payroll_store_1.money)(b.targetNetCents), code, base, deductions, {
            filingStatus: emp.filing_status || 'single',
            step2: emp.w4_step2 === true,
            dependentsCreditCents: (0, payroll_store_1.money)(emp.w4_dependents_credit_cents),
            otherIncomeCents: (0, payroll_store_1.money)(emp.w4_other_income_cents),
            deductionsCents: (0, payroll_store_1.money)(emp.w4_deductions_cents),
            extraWithholdingCents: (0, payroll_store_1.money)(emp.w4_extra_withholding_cents),
            exempt: emp.w4_exempt === true,
        }, await engineOpts(ctx.pool, sub, run, emp));
        res.json({
            grossCents: result.grossCents, achievedNetCents: result.achievedNetCents,
            exact: result.exact, iterations: result.iterations, warnings: result.warnings,
        });
    }));
}
/** Insert one deduction election; a garnishment order's facts come checked from orderFactsFromInput. */
async function insertElection(ctx, sub, employeeId, code, b, f) {
    const electionId = crypto.randomUUID();
    const r = await ctx.pool.query(`INSERT INTO payroll_deduction_elections (election_id, user_sub, employee_id, code, amount_cents,
        percent_of_gross, annual_limit_cents, support_ccpa_pct, payee, case_number, effective_from, effective_to,
        served_on, entered_on, priority_rank, order_pct, levy_filing_status, levy_dependents, levy_additional_std,
        levy_statement_on)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20) RETURNING *`, [electionId, sub, employeeId, code, f ? f.amountCents : (0, payroll_store_1.money)(b.amountCents),
        b.percentOfGross === undefined || f ? null : (0, payroll_store_1.num)(b.percentOfGross),
        b.annualLimitCents === undefined ? null : (0, payroll_store_1.money)(b.annualLimitCents),
        f ? f.supportCcpaPct : (b.supportCcpaPct === undefined ? null : Math.min(65, (0, payroll_store_1.num)(b.supportCcpaPct))),
        String(b.payee || '').slice(0, 120), String(b.caseNumber || '').slice(0, 60),
        b.effectiveFrom || null, b.effectiveTo || null,
        f ? f.servedOn : null, f ? f.enteredOn : null, f ? f.priorityRank : null, f ? f.orderPct : null,
        f ? f.levyFilingStatus : '', f ? f.levyDependents : 0, f ? f.levyAdditionalStd : 0, f ? f.levyStatementOn : null]);
    return { electionId, row: r.rows[0] };
}
/** Register the routes that create an election and correct a garnishment order's facts. */
function orderRoutes(router, ctx, guarded) {
    router.post('/employees/:id/deductions', guarded('elections.create', async (req, res, sub) => {
        const b = (req.body || {});
        const id = String(req.params.id);
        const code = String(b.code || '').toUpperCase();
        if (!(0, payroll_codes_1.deductionCode)(code)) {
            res.status(400).json({ error: 'unknown_code', message: `Unknown deduction code ${code}.` });
            return;
        }
        // A garnishment order carries the facts its limit and priority depend on (payroll-garnish).
        const order = (0, payroll_garnish_1.isGarnishmentCode)(code) ? (0, payroll_garnish_1.orderFactsFromInput)(code, b) : null;
        if (order && order.message) {
            res.status(400).json({ error: 'bad_order', message: order.message });
            return;
        }
        if (!await owned(ctx, 'payroll_employees', 'employee_id', id, sub)) {
            res.status(404).json({ error: 'not_found' });
            return;
        }
        const { electionId, row } = await insertElection(ctx, sub, id, code, b, order?.facts);
        await (0, payroll_ledger_1.recordAudit)(ctx.pool, sub, 'deduction_election', electionId, 'create', sub, null, row);
        res.json({ election: (0, payroll_store_1.normalizeDates)(row) });
    }));
    /** PUT /employees/:id/deductions/:electionId/order — correct a garnishment order's facts; audited. */
    router.put('/employees/:id/deductions/:electionId/order', guarded('elections.order', async (req, res, sub) => {
        const eid = String(req.params.electionId);
        const before = await owned(ctx, 'payroll_deduction_elections', 'election_id', eid, sub);
        if (!before || String(before.employee_id) !== String(req.params.id)) {
            res.status(404).json({ error: 'not_found' });
            return;
        }
        const code = String(before.code);
        if (!(0, payroll_garnish_1.isGarnishmentCode)(code)) {
            res.status(400).json({ error: 'not_an_order', message: 'Only a garnishment order has order facts.' });
            return;
        }
        const order = (0, payroll_garnish_1.orderFactsFromInput)(code, { ...(req.body || {}) });
        if (!order.facts) {
            res.status(400).json({ error: 'bad_order', message: order.message });
            return;
        }
        const f = order.facts;
        const b = (req.body || {});
        const payee = b.payee === undefined ? null : String(b.payee || '').slice(0, 120);
        const caseNumber = b.caseNumber === undefined ? null : String(b.caseNumber || '').slice(0, 60);
        const r = await ctx.pool.query(`UPDATE payroll_deduction_elections SET amount_cents=$3, order_pct=$4, support_ccpa_pct=$5, served_on=$6,
          entered_on=$7, priority_rank=$8, levy_filing_status=$9, levy_dependents=$10, levy_additional_std=$11,
          levy_statement_on=$12, payee=COALESCE($13, payee), case_number=COALESCE($14, case_number), updated_at=now()
        WHERE election_id=$1 AND user_sub=$2 RETURNING *`, [eid, sub, f.amountCents, f.orderPct, f.supportCcpaPct, f.servedOn, f.enteredOn, f.priorityRank,
            f.levyFilingStatus, f.levyDependents, f.levyAdditionalStd, f.levyStatementOn, payee, caseNumber]);
        await (0, payroll_ledger_1.recordAudit)(ctx.pool, sub, 'deduction_election', eid, 'order-facts', sub, before, r.rows[0]);
        res.json({ election: (0, payroll_store_1.normalizeDates)(r.rows[0]) });
    }));
    /** POST /employees/:id/orders/preview — read-only statutory garnishment priority waterfall simulator. */
    router.post('/employees/:id/orders/preview', guarded('elections.preview', async (req, res, sub) => {
        const id = String(req.params.id);
        const emp = await owned(ctx, 'payroll_employees', 'employee_id', id, sub);
        if (!emp) {
            res.status(404).json({ error: 'not_found' });
            return;
        }
        const company = await (0, payroll_store_1.getCompany)(ctx.pool, sub);
        const b = (req.body || {});
        const payDate = /^\d{4}-\d{2}-\d{2}$/.test(String(b.payDate || '')) ? String(b.payDate) : (0, payroll_store_1.isoDate)(new Date());
        const freq = String(b.payFrequency || company?.pay_frequency || 'biweekly');
        const periodsPerYear = Number(b.periodsPerYear) || payroll_tax_tables_1.PAY_PERIODS[freq] || 26;
        const rawOrders = (await ctx.pool.query(`SELECT * FROM payroll_deduction_elections
        WHERE user_sub=$1 AND employee_id=$2 AND active = TRUE
          AND code IN ('GARN_SUPPORT', 'GARN_LEVY', 'GARN_STUDENT', 'GARN_CREDITOR')
          AND (effective_from IS NULL OR effective_from <= $3::date)
          AND (effective_to IS NULL OR effective_to >= $3::date)
        ORDER BY COALESCE(priority_rank, 999), election_id`, [sub, id, payDate])).rows;
        const labels = {
            GARN_SUPPORT: 'Child / spousal support', GARN_LEVY: 'Federal tax levy (IRS Form 668-W)',
            GARN_STUDENT: 'Federal agency wage garnishment', GARN_CREDITOR: 'Creditor garnishment',
        };
        const orders = rawOrders.map((r) => {
            const e = (0, payroll_garnish_1.electionFromRow)(r);
            const code = e.code;
            return {
                electionId: e.electionId, code, label: labels[code],
                payee: String(r.payee || ''), caseNumber: String(r.case_number || ''),
                amountCents: e.amountCents + e.arrearsCents, orderPct: e.orderPct, supportCcpaPct: e.supportCcpaPct,
                servedOn: e.servedOn, enteredOn: e.enteredOn, priorityRank: e.priorityRank, levy: e.levy,
            };
        });
        const hasOverride = b.disposableCents !== undefined && b.disposableCents !== null && b.disposableCents !== '';
        let disposableCents = Math.max(0, Math.round(Number(b.disposableCents || 0)));
        let healthPremiumCents = Math.max(0, Math.round(Number(b.healthPremiumCents || 0)));
        let cashCents = b.cashCents !== undefined && b.cashCents !== '' ? Math.max(0, Math.round(Number(b.cashCents))) : disposableCents;
        let voluntaryPostTaxCents = Math.max(0, Math.round(Number(b.voluntaryPostTaxCents || 0)));
        if (!hasOverride) {
            const year = Number(payDate.slice(0, 4)) || payroll_tax_tables_1.TAX_YEAR;
            const defaultHours = emp.comp_type === 'hourly' ? (0, payroll_store_1.num)(emp.default_hours, Math.round(2080 / periodsPerYear)) : 0;
            const ytd = await (0, payroll_store_1.ytdBefore)(ctx.pool, sub, emp, payDate, '');
            const check = (0, payroll_engine_1.computePaycheck)({ ...(0, payroll_store_1.rowToComp)(emp, year), payDate }, { hours: defaultHours, otHours: 0, bonusCents: 0, tipsCents: 0, reimbursementCents: 0,
                proratePct: 100, bonusMethod: 'aggregate', otIsFlsaQualified: true, bonusIsDiscretionary: false }, periodsPerYear, ytd, { sutaRatePct: (0, payroll_store_1.num)(company?.suta_rate_pct, payroll_tax_tables_1.DEFAULT_SUTA_RATE_PCT),
                sutaWageBaseCents: (0, payroll_store_1.money)(company?.suta_wage_base_cents, payroll_tax_tables_1.DEFAULT_SUTA_WAGE_BASE_CENTS),
                futaCreditReductionPct: (0, payroll_store_1.num)(company?.futa_credit_reduction_pct),
                minimumWageCents: (0, payroll_tax_tables_1.minimumWageCents)(String(emp.state_code || company?.state_code || ''), payDate) });
            const taxes = check.fitCents + check.ssCents + check.medicareCents + check.addlMedicareCents + check.stateCents + (check.localTaxCents || 0);
            disposableCents = check.disposableEarningsCents;
            healthPremiumCents = check.healthCents;
            cashCents = Math.max(0, check.grossCents - check.tipsCreditedCents - check.healthCents - check.k401Cents - taxes);
            voluntaryPostTaxCents = check.rothCents + check.otherPostTaxCents;
        }
        const waterfall = (0, payroll_garnish_waterfall_1.explainGarnishmentWaterfall)(orders, {
            payDate, periodsPerYear, federalMinWageCents: payroll_tax_tables_1.FEDERAL_MIN_WAGE_CENTS,
            disposableCents, healthPremiumCents, cashCents, voluntaryPostTaxCents,
        });
        res.json({
            employeeId: id,
            employeeName: `${String(emp.first_name || '')} ${String(emp.last_name || '')}`.trim(),
            source: hasOverride ? 'override' : 'employee_default',
            waterfall,
        });
    }));
}
/** Register the 29 CFR 516.2 payroll record. */
function recordRoutes(router, ctx, guarded) {
    /** GET /reports/flsa-records/:employeeId?from&to — the FLSA record from stored rows; reads only. */
    router.get('/reports/flsa-records/:employeeId', guarded('reports.flsa', async (req, res, sub) => {
        const from = (0, payroll_store_1.isoDate)(req.query.from || `${payroll_tax_tables_1.TAX_YEAR}-01-01`);
        const to = (0, payroll_store_1.isoDate)(req.query.to || `${payroll_tax_tables_1.TAX_YEAR}-12-31`);
        const record = await (0, payroll_flsa_records_1.flsaRecords)(ctx.pool, sub, String(req.params.employeeId), from, to);
        if (!record) {
            res.status(404).json({ error: 'not_found' });
            return;
        }
        res.json(record);
    }));
}
/** Register the federal deposit schedule and the lookback status routes. */
function depositRoutes(router, ctx, guarded) {
    /**
     * GET /reports/deposits — what each deposit period owes and when. A due date
     * in a year the IRS calendar does not hold travels as words on that row.
     */
    router.get('/reports/deposits', guarded('reports.deposits', async (req, res, sub) => {
        const year = Number(String(req.query.year || payroll_tax_tables_1.TAX_YEAR).replace(/\D/g, '')) || payroll_tax_tables_1.TAX_YEAR;
        const company = await (0, payroll_store_1.getCompany)(ctx.pool, sub);
        const status = String(company.depositor_status || 'monthly');
        const schedule = await (0, payroll_reports_1.depositSchedule)(ctx.pool, sub, year, status, (0, payroll_store_1.isoDate)(new Date()));
        res.json({ ...schedule, depositorStatus: status });
    }));
    /**
     * GET /deposits/lookback — monthly or semiweekly from the four lookback
     * quarters the person enters. Computes only; nothing is saved here.
     */
    router.get('/deposits/lookback', guarded('deposits.lookback', async (req, res) => {
        const year = Number(String(req.query.year || payroll_tax_tables_1.TAX_YEAR).replace(/\D/g, '')) || payroll_tax_tables_1.TAX_YEAR;
        const filed944 = String(req.query.filed944 || '') === 'true';
        const amounts = ['q1', 'q2', 'q3', 'q4'].map((k) => req.query[k]);
        try {
            // With no amounts yet, answer which quarters to look up; with all four, the status.
            res.json(amounts.some((a) => a === undefined || a === '')
                ? { year, filed944, period: (0, payroll_deposits_1.requireLookbackYear)(year, filed944) }
                : { ...(0, payroll_deposits_1.depositorStatusFromLookback)(year, amounts.map((a) => String(a)), filed944), filed944 });
        }
        catch (err) {
            if (!(err instanceof payroll_deposits_1.LookbackInputError))
                throw err;
            res.status(422).json({ error: err.code, message: err.message });
        }
    }));
    /** POST /deposits/confirm — record an employer-submitted EFTPS confirmation number (confirm-gated, audited). */
    router.post('/deposits/confirm', guarded('deposits.confirm', async (req, res, sub) => {
        if (!(0, explicit_write_confirmation_1.hasExplicitWriteConfirmation)(req.body)) {
            res.status(428).json((0, explicit_write_confirmation_1.confirmationRequiredPayload)('no-deposit-confirm', 'Recording a federal tax deposit confirmation'));
            return;
        }
        try {
            const c = (0, payroll_deposits_1.validateDepositConfirmation)((req.body || {}));
            const filingId = crypto.randomUUID();
            const r = await ctx.pool.query(`INSERT INTO payroll_filings (filing_id, user_sub, kind, period, totals, note, produced_by)
         VALUES ($1,$2,'eftps_deposit',$3,$4,$5,$6) RETURNING *`, [filingId, sub, c.periodKey, JSON.stringify({
                    taxKind: c.taxKind, year: c.year, quarter: c.quarter, dueDate: c.dueDate,
                    confirmationNumber: c.confirmationNumber, depositedOn: c.depositedOn, amountCents: c.amountCents,
                }), c.note, sub]);
            await (0, payroll_ledger_1.recordAudit)(ctx.pool, sub, 'deposit_confirmation', filingId, 'create', sub, null, r.rows[0] || c);
            res.json({ ok: true, confirmation: { filingId, ...c } });
        }
        catch (err) {
            if (!(err instanceof payroll_deposits_1.LookbackInputError))
                throw err;
            res.status(422).json({ error: err.code, message: err.message });
        }
    }));
    /** DELETE /deposits/confirm/:filingId — remove a mistaken manual deposit confirmation (confirm-gated, audited). */
    router.delete('/deposits/confirm/:filingId', guarded('deposits.confirm.delete', async (req, res, sub) => {
        if (!(0, explicit_write_confirmation_1.hasExplicitWriteConfirmation)(req.body)) {
            res.status(428).json((0, explicit_write_confirmation_1.confirmationRequiredPayload)('no-deposit-confirm-delete', 'Removing a federal tax deposit confirmation'));
            return;
        }
        const filingId = String(req.params.filingId);
        const del = await ctx.pool.query(`DELETE FROM payroll_filings WHERE filing_id = $1 AND user_sub = $2 AND kind = 'eftps_deposit' RETURNING *`, [filingId, sub]);
        if (!del.rows.length) {
            res.status(404).json({ error: 'not_found' });
            return;
        }
        await (0, payroll_ledger_1.recordAudit)(ctx.pool, sub, 'deposit_confirmation', filingId, 'delete', sub, del.rows[0], null);
        res.json({ ok: true, deleted: filingId });
    }));
}
/** Register report + audit routes. */
function reportRoutes(router, ctx, guarded) {
    router.get('/reports/journal/:runId', guarded('reports.journal', async (req, res, sub) => {
        const j = await (0, payroll_reports_1.runJournal)(ctx.pool, sub, String(req.params.runId));
        if (!j) {
            res.status(404).json({ error: 'not_found' });
            return;
        }
        res.json(j);
    }));
    router.get('/reports/deduction-register', guarded('reports.deductions', async (req, res, sub) => {
        const from = (0, payroll_store_1.isoDate)(req.query.from || `${payroll_tax_tables_1.TAX_YEAR}-01-01`);
        const to = (0, payroll_store_1.isoDate)(req.query.to || `${payroll_tax_tables_1.TAX_YEAR}-12-31`);
        res.json({ from, to, rows: await (0, payroll_reports_1.deductionRegister)(ctx.pool, sub, from, to) });
    }));
    router.get('/reports/garnishment-remittance', guarded('reports.remittance', async (req, res, sub) => {
        const from = (0, payroll_store_1.isoDate)(req.query.from || `${payroll_tax_tables_1.TAX_YEAR}-01-01`);
        const to = (0, payroll_store_1.isoDate)(req.query.to || `${payroll_tax_tables_1.TAX_YEAR}-12-31`);
        const runId = typeof req.query.runId === 'string' ? req.query.runId : '';
        const employeeId = typeof req.query.employeeId === 'string' ? req.query.employeeId : '';
        const includeVoided = String(req.query.includeVoided || '') === 'true';
        res.json(await (0, payroll_reports_1.garnishmentRemittance)(ctx.pool, sub, { from, to, runId, employeeId, includeVoided }));
    }));
    router.get('/reports/labor', guarded('reports.labor', async (req, res, sub) => {
        const from = (0, payroll_store_1.isoDate)(req.query.from || `${payroll_tax_tables_1.TAX_YEAR}-01-01`);
        const to = (0, payroll_store_1.isoDate)(req.query.to || `${payroll_tax_tables_1.TAX_YEAR}-12-31`);
        res.json({ from, to, rows: await (0, payroll_reports_1.laborDistribution)(ctx.pool, sub, from, to) });
    }));
    router.get('/reports/w2-readiness/:employeeId', guarded('reports.w2ready', async (req, res, sub) => {
        const emp = await owned(ctx, 'payroll_employees', 'employee_id', String(req.params.employeeId), sub);
        if (!emp) {
            res.status(404).json({ error: 'not_found' });
            return;
        }
        res.json((0, payroll_identity_1.w2Readiness)(await (0, payroll_store_1.getCompany)(ctx.pool, sub), emp));
    }));
    router.get('/payments', guarded('payments.list', async (req, res, sub) => {
        const runId = String(req.query.runId || '');
        const rows = (await ctx.pool.query(`SELECT p.*, e.first_name, e.last_name FROM payroll_payments p
         JOIN payroll_employees e ON e.employee_id = p.employee_id AND e.user_sub = p.user_sub
        WHERE p.user_sub = $1 AND ($2 = '' OR p.run_id = $2)
        ORDER BY p.issued_on DESC, e.last_name LIMIT 500`, [sub, runId])).rows;
        res.json({ payments: (0, payroll_store_1.normalizeRows)(rows) });
    }));
    router.get('/audit/:entity/:entityId', guarded('audit.read', async (req, res, sub) => {
        res.json({ trail: await (0, payroll_ledger_1.auditTrail)(ctx.pool, sub, String(req.params.entity), String(req.params.entityId)) });
    }));
}
/** Register the disbursement + filing ARTIFACT routes. */
function artifactRoutes(router, ctx, guarded) {
    /**
     * POST /runs/:id/ach — build the NACHA file for a paid run.
     *
     * Generating the file is not sending money, but it IS the artifact a bank
     * executes, so it sits behind the same explicit confirm as the other money
     * actions and is recorded on the audit trail.
     */
    router.post('/runs/:id/ach', guarded('ach.build', async (req, res, sub) => {
        if (!(0, explicit_write_confirmation_1.hasExplicitWriteConfirmation)(req.body)) {
            res.status(428).json((0, explicit_write_confirmation_1.confirmationRequiredPayload)('no-ach', 'Generating an ACH file your bank will execute'));
            return;
        }
        const runId = String(req.params.id);
        const run = await owned(ctx, 'payroll_runs', 'run_id', runId, sub);
        if (!run) {
            res.status(404).json({ error: 'not_found' });
            return;
        }
        if (run.status !== 'paid') {
            res.status(409).json({ error: 'run_not_paid', message: 'Approve the run before generating its ACH file.' });
            return;
        }
        const company = await (0, payroll_store_1.getCompany)(ctx.pool, sub);
        const rows = (await ctx.pool.query(`SELECT p.amount_cents, e.first_name, e.last_name, e.employee_id,
              b.routing_encrypted, b.account_encrypted, b.account_type
         FROM payroll_payments p
         JOIN payroll_employees e ON e.employee_id = p.employee_id AND e.user_sub = p.user_sub
         LEFT JOIN payroll_bank_accounts b ON b.account_id = p.bank_account_id AND b.user_sub = p.user_sub
        WHERE p.user_sub = $1 AND p.run_id = $2 AND p.method = 'direct_deposit' AND p.amount_cents > 0
        ORDER BY e.last_name, e.first_name`, [sub, runId])).rows;
        if (!rows.length) {
            res.status(409).json({
                error: 'no_direct_deposits',
                message: 'No direct-deposit payments on this run. Employees paid by check need no ACH file.',
            });
            return;
        }
        const entries = await Promise.all(rows.map(async (r) => ({
            routingNumber: (await (0, payroll_identity_1.openIdentifier)(sub, r.routing_encrypted)) || '',
            accountNumber: (await (0, payroll_identity_1.openIdentifier)(sub, r.account_encrypted)) || '',
            accountType: r.account_type === 'savings' ? 'savings' : 'checking',
            amountCents: (0, payroll_store_1.money)(r.amount_cents),
            name: `${r.last_name} ${r.first_name}`,
            // NOT truncated here. buildAchFile truncates to 15 characters for the
            // record's Individual Identification Number field, but it also hands the
            // id back on the trace, and THAT value is used as a database key.
            // Employee ids are UUIDs, so pre-truncating made `WHERE employee_id = $4`
            // match nothing: ach_trace was never written, and every subsequent return
            // was permanently unmatchable — the exact failure this feature exists to
            // prevent, hidden because the guard used a two-character fixture id.
            employeeId: String(r.employee_id),
        })));
        const now = new Date();
        // Continue the trace sequence across files. Restarting at 1 would let two
        // runs mint identical traces, and since a return is matched on the trace
        // alone, one run's return could then mark another run's payment.
        const traceStart = await (0, payroll_nacha_1.allocateTraceStart)(ctx.pool, sub, entries.length);
        const file = (0, payroll_nacha_1.buildAchFile)(entries, {
            traceStart,
            odfiRoutingNumber: String(company.ach_odfi_routing || ''),
            odfiName: String(company.ach_odfi_name || ''),
            companyName: String(company.legal_name || company.company_name || ''),
            companyId: String(company.ach_company_id || ''),
            entryDescription: String(company.ach_entry_description || 'PAYROLL'),
            effectiveDate: (0, payroll_store_1.isoDate)(run.pay_date),
            fileDate: (0, payroll_store_1.isoDate)(now),
            fileTime: `${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}`,
        }, req.body.prenote === true);
        await (0, payroll_ledger_1.recordAudit)(ctx.pool, sub, 'run', runId, 'ach-generated', sub, null, { entries: file.entryCount, totalCents: file.totalCreditCents, valid: file.valid });
        if (!file.valid) {
            res.status(409).json({ error: 'ach_invalid', problems: file.problems });
            return;
        }
        // Persist the trace numbers. A return or notification of change identifies
        // the entry it concerns ONLY by its original trace, so a file sent without
        // recording these leaves every returned deposit unmatchable — and a failed
        // deposit then looks exactly like a successful one. A prenote moves no
        // money, so its traces are not recorded against the payments.
        if (req.body.prenote !== true) {
            for (const t of file.traces) {
                await ctx.pool.query(`UPDATE payroll_payments SET ach_trace = $3, updated_at = now()
            WHERE user_sub = $1 AND run_id = $2 AND employee_id = $4 AND method = 'direct_deposit'`, [sub, runId, t.trace, t.employeeId]);
            }
        }
        res.type('text/plain').set('Content-Disposition', `attachment; filename="payroll-${(0, payroll_store_1.isoDate)(run.pay_date)}.ach"`).send(file.content);
    }));
    router.get('/forms/941', guarded('forms.941', async (req, res, sub) => {
        const year = Number(String(req.query.year || payroll_tax_tables_1.TAX_YEAR).replace(/\D/g, '')) || payroll_tax_tables_1.TAX_YEAR;
        const quarter = Math.min(4, Math.max(1, Number(req.query.quarter) || 1));
        res.json(await (0, payroll_forms_1.form941)(ctx.pool, sub, year, quarter));
    }));
    router.get('/forms/940', guarded('forms.940', async (req, res, sub) => {
        const year = Number(String(req.query.year || payroll_tax_tables_1.TAX_YEAR).replace(/\D/g, '')) || payroll_tax_tables_1.TAX_YEAR;
        res.json(await (0, payroll_forms_1.form940)(ctx.pool, sub, year));
    }));
    /**
     * POST /forms/w2/:employeeId — the real W-2.
     *
     * Confirm-gated and audited because producing it decrypts the SSN and the EIN.
     * When identity is incomplete it returns `issuable: false` with the missing
     * fields named, rather than a document that cannot legally be filed.
     */
    router.post('/forms/w2/:employeeId', guarded('forms.w2', async (req, res, sub) => {
        if (!(0, explicit_write_confirmation_1.hasExplicitWriteConfirmation)(req.body)) {
            res.status(428).json((0, explicit_write_confirmation_1.confirmationRequiredPayload)('no-w2', 'Producing a W-2 (this decrypts the SSN and EIN)'));
            return;
        }
        const year = Number(String(req.body.year || payroll_tax_tables_1.TAX_YEAR)) || payroll_tax_tables_1.TAX_YEAR;
        const emp = await owned(ctx, 'payroll_employees', 'employee_id', String(req.params.employeeId), sub);
        if (!emp) {
            res.status(404).json({ error: 'not_found' });
            return;
        }
        const company = await (0, payroll_store_1.getCompany)(ctx.pool, sub);
        const doc = await (0, payroll_forms_1.w2Document)(ctx.pool, sub, emp, company, year, {
            ssn: await (0, payroll_identity_1.openIdentifier)(sub, emp.ssn_encrypted),
            ein: await (0, payroll_identity_1.openIdentifier)(sub, company.ein_encrypted),
        });
        await (0, payroll_ledger_1.recordAudit)(ctx.pool, sub, 'employee', String(emp.employee_id), 'w2-produced', sub, null, { year, issuable: doc.issuable });
        res.json(doc);
    }));
}
/** Map a stored payroll_repayments row into a clean JSON summary. */
function repaymentFromRow(row) {
    const rec = (0, payroll_store_1.normalizeDates)(row);
    return {
        repaymentId: String(rec.repayment_id), employeeId: String(rec.employee_id),
        employeeName: rec.first_name ? `${rec.first_name} ${rec.last_name}`.trim() : undefined,
        kind: String(rec.kind), originalTaxYear: Number(rec.original_tax_year),
        repaymentDate: String(rec.repayment_date || '').slice(0, 10),
        grossRepaidCents: Number(rec.gross_repaid_cents || 0),
        fitWithheldCents: Number(rec.fit_withheld_cents || 0),
        ssWagesCents: Number(rec.ss_wages_cents || 0), ssTaxCents: Number(rec.ss_tax_cents || 0),
        medicareWagesCents: Number(rec.medicare_wages_cents || 0), medicareTaxCents: Number(rec.medicare_tax_cents || 0),
        addlMedicareTaxCents: Number(rec.addl_medicare_tax_cents || 0),
        ficaStatementObtained: Boolean(rec.fica_statement_obtained),
        box1DeltaCents: Number(rec.box1_delta_cents || 0), box2DeltaCents: Number(rec.box2_delta_cents || 0),
        box3DeltaCents: Number(rec.box3_delta_cents || 0), box4DeltaCents: Number(rec.box4_delta_cents || 0),
        box5DeltaCents: Number(rec.box5_delta_cents || 0), box6DeltaCents: Number(rec.box6_delta_cents || 0),
        employeeRepaysCents: Number(rec.employee_repays_cents || 0),
        requiresW2c: String(rec.kind) === 'prior_year',
        claimOfRightEligible: String(rec.kind) === 'prior_year' && Number(rec.gross_repaid_cents || 0) > 300_000,
        note: String(rec.note || ''), recordedAt: rec.recorded_at,
    };
}
async function recordRepaymentHandler(ctx, req, res, sub) {
    if (!(0, explicit_write_confirmation_1.hasExplicitWriteConfirmation)(req.body)) {
        res.status(428).json((0, explicit_write_confirmation_1.confirmationRequiredPayload)('repayment-record', 'Recording an overpayment repayment adjustment'));
        return;
    }
    const body = (req.body || {});
    let calc;
    try {
        calc = (0, payroll_repayments_1.computeRepayment)(body);
    }
    catch (e) {
        res.status(400).json({ error: 'invalid_repayment', message: e instanceof Error ? e.message : String(e) });
        return;
    }
    const emp = await owned(ctx, 'payroll_employees', 'employee_id', String(body.employeeId), sub);
    if (!emp) {
        res.status(404).json({ error: 'not_found' });
        return;
    }
    const id = crypto.randomUUID();
    const ins = await ctx.pool.query(`INSERT INTO payroll_repayments (
       repayment_id, user_sub, employee_id, kind, original_tax_year, repayment_date,
       gross_repaid_cents, fit_withheld_cents, ss_wages_cents, ss_tax_cents,
       medicare_wages_cents, medicare_tax_cents, addl_medicare_tax_cents, fica_statement_obtained,
       box1_delta_cents, box2_delta_cents, box3_delta_cents, box4_delta_cents, box5_delta_cents, box6_delta_cents,
       employee_repays_cents, note, recorded_by
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23) RETURNING *`, [id, sub, String(emp.employee_id), calc.kind, calc.originalTaxYear, calc.repaymentDate,
        calc.grossRepaidCents, calc.fitWithheldCents, calc.ssWagesCents, calc.ssTaxCents,
        calc.medicareWagesCents, calc.medicareTaxCents, calc.addlMedicareTaxCents, calc.ficaStatementObtained,
        calc.box1DeltaCents, calc.box2DeltaCents, calc.box3DeltaCents, calc.box4DeltaCents, calc.box5DeltaCents, calc.box6DeltaCents,
        calc.employeeRepaysCents, calc.note, sub]);
    await (0, payroll_ledger_1.recordAudit)(ctx.pool, sub, 'repayment', id, 'record', sub, null, ins.rows[0]);
    res.status(201).json({
        repayment: repaymentFromRow({ ...ins.rows[0], first_name: emp.first_name, last_name: emp.last_name }),
        citation: calc.citation, warnings: calc.warnings,
    });
}
async function repaymentW2cHandler(ctx, req, res, sub) {
    const repRow = await owned(ctx, 'payroll_repayments', 'repayment_id', String(req.params.repaymentId), sub);
    if (!repRow) {
        res.status(404).json({ error: 'not_found' });
        return;
    }
    const emp = await owned(ctx, 'payroll_employees', 'employee_id', String(repRow.employee_id), sub);
    if (!emp) {
        res.status(404).json({ error: 'not_found' });
        return;
    }
    const company = await (0, payroll_store_1.getCompany)(ctx.pool, sub);
    const yr = Number(repRow.original_tax_year);
    const agg = (await ctx.pool.query(`SELECT COALESCE(SUM(l.fit_taxable_cents),0) AS box1, COALESCE(SUM(l.fit_cents),0) AS box2,
            COALESCE(SUM(l.ss_wages_cents),0) AS box3, COALESCE(SUM(l.ss_cents),0) AS box4,
            COALESCE(SUM(l.medicare_wages_cents),0) AS box5, COALESCE(SUM(l.medicare_cents + l.addl_medicare_cents),0) AS box6
       FROM payroll_run_lines l JOIN payroll_runs r ON r.run_id = l.run_id AND r.user_sub = l.user_sub
      WHERE l.user_sub = $1 AND l.employee_id = $2 AND r.status = 'paid' AND date_part('year', r.pay_date) = $3`, [sub, emp.employee_id, yr])).rows[0] || {};
    const prev = {
        box1: Number(agg.box1 || 0), box2: Number(agg.box2 || 0), box3: Number(agg.box3 || 0),
        box4: Number(agg.box4 || 0), box5: Number(agg.box5 || 0), box6: Number(agg.box6 || 0),
    };
    const calc = (0, payroll_repayments_1.computeRepayment)({
        employeeId: String(repRow.employee_id), originalTaxYear: yr,
        repaymentDate: String((0, payroll_store_1.normalizeDates)(repRow).repayment_date || '').slice(0, 10),
        grossRepaidCents: Number(repRow.gross_repaid_cents || 0), fitWithheldCents: Number(repRow.fit_withheld_cents || 0),
        ssWagesCents: Number(repRow.ss_wages_cents || 0), ssTaxCents: Number(repRow.ss_tax_cents || 0),
        medicareWagesCents: Number(repRow.medicare_wages_cents || 0), medicareTaxCents: Number(repRow.medicare_tax_cents || 0),
        addlMedicareTaxCents: Number(repRow.addl_medicare_tax_cents || 0),
        ficaStatementObtained: Boolean(repRow.fica_statement_obtained), note: String(repRow.note || ''),
    });
    res.json((0, payroll_repayments_1.buildW2cWorksheet)(`${emp.first_name || ''} ${emp.last_name || ''}`.trim(), String(company.legal_name || company.company_name || 'Employer'), prev, calc));
}
/** Register same-year and prior-year overpayment repayment + Form W-2c routes (item 6). */
function repaymentRoutes(router, ctx, guarded) {
    router.get('/repayments', guarded('repayments.list', async (req, res, sub) => {
        const empId = typeof req.query.employeeId === 'string' && req.query.employeeId.trim() ? req.query.employeeId.trim() : null;
        const year = req.query.year ? Math.trunc(Number(req.query.year)) : null;
        const conds = ['rp.user_sub = $1'];
        const params = [sub];
        if (empId) {
            params.push(empId);
            conds.push(`rp.employee_id = $${params.length}`);
        }
        if (year && Number.isInteger(year)) {
            params.push(year);
            conds.push(`rp.original_tax_year = $${params.length}`);
        }
        const r = await ctx.pool.query(`SELECT rp.*, e.first_name, e.last_name
         FROM payroll_repayments rp
         LEFT JOIN payroll_employees e ON e.employee_id = rp.employee_id AND e.user_sub = rp.user_sub
        WHERE ${conds.join(' AND ')}
        ORDER BY rp.repayment_date DESC, rp.recorded_at DESC`, params);
        res.json({ repayments: r.rows.map(repaymentFromRow) });
    }));
    router.post('/repayments/preview', guarded('repayments.preview', async (req, res) => {
        try {
            res.json({ preview: (0, payroll_repayments_1.computeRepayment)((req.body || {})) });
        }
        catch (e) {
            res.status(400).json({ error: 'invalid_repayment', message: e instanceof Error ? e.message : String(e) });
        }
    }));
    router.post('/repayments', guarded('repayments.create', (req, res, sub) => recordRepaymentHandler(ctx, req, res, sub)));
    router.delete('/repayments/:repaymentId', guarded('repayments.delete', async (req, res, sub) => {
        if (!(0, explicit_write_confirmation_1.hasExplicitWriteConfirmation)(req.body)) {
            res.status(428).json((0, explicit_write_confirmation_1.confirmationRequiredPayload)('repayment-delete', 'Removing a recorded overpayment repayment'));
            return;
        }
        const id = String(req.params.repaymentId);
        const del = await ctx.pool.query('DELETE FROM payroll_repayments WHERE repayment_id=$1 AND user_sub=$2 RETURNING *', [id, sub]);
        if (!del.rows.length) {
            res.status(404).json({ error: 'not_found' });
            return;
        }
        await (0, payroll_ledger_1.recordAudit)(ctx.pool, sub, 'repayment', id, 'remove', sub, del.rows[0], null);
        res.json({ removed: true, repaymentId: id });
    }));
    router.get('/repayments/:repaymentId/w2c', guarded('repayments.w2c', (req, res, sub) => repaymentW2cHandler(ctx, req, res, sub)));
}
/**
 * @description Mount every v2 route onto the payroll router.
 * @param router - The router createPayrollRoutes built.
 * @param ctx - App context.
 * @param guarded - The shared auth + schema + error wrapper.
 */
function registerV2Routes(router, ctx, guarded) {
    identityRoutes(router, ctx, guarded);
    electionRoutes(router, ctx, guarded);
    orderRoutes(router, ctx, guarded);
    earningsRoutes(router, ctx, guarded);
    reportRoutes(router, ctx, guarded);
    depositRoutes(router, ctx, guarded);
    recordRoutes(router, ctx, guarded);
    artifactRoutes(router, ctx, guarded);
    repaymentRoutes(router, ctx, guarded);
}
