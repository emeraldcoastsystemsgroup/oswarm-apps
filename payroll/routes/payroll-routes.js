"use strict";
/**
 * Payroll routes — HTTP surface over the payroll store and the deterministic
 * engine. Run an ADP-style payroll for the caller's own company.
 *
 * NO LLM: every dollar comes from payroll-engine.ts over the primary-source
 * constants in payroll-tax-tables.ts. Persistence lives in payroll-store.ts;
 * this file is HTTP only.
 *
 * The two money actions — approving a run and voiding a paid one — sit behind
 * the explicit-confirm 428 gate and are recorded with the approving sub. A paid
 * run is NEVER mutated: a mistake is corrected by a linked void run.
 *
 * oshal records payroll. It does not move funds, remit deposits, or file returns.
 *
 *
 * @module payroll-routes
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
exports.createPayrollRoutes = createPayrollRoutes;
const express_1 = require("express");
const path = __importStar(require("path"));
const crypto = __importStar(require("crypto"));
const logger_1 = require("@/shared/logger");
const explicit_write_confirmation_1 = require("@/shared/security/explicit-write-confirmation");
const payroll_state_tax_1 = require("./payroll-state-tax");
const payroll_local_tax_1 = require("./payroll-local-tax");
const payroll_calendar_1 = require("./payroll-calendar");
const payroll_routes_v2_1 = require("./payroll-routes-v2");
const payroll_routes_settle_1 = require("./payroll-routes-settle");
const payroll_routes_benefits_1 = require("./payroll-routes-benefits");
const payroll_routes_employer_costs_1 = require("./payroll-routes-employer-costs");
const payroll_routes_self_service_1 = require("./payroll-routes-self-service");
const payroll_self_service_1 = require("./payroll-self-service");
const payroll_garnish_waterfall_1 = require("./payroll-garnish-waterfall");
const payroll_ledger_1 = require("./payroll-ledger");
const payroll_tax_tables_1 = require("./payroll-tax-tables");
const payroll_store_1 = require("./payroll-store");
const logger = (0, logger_1.createChildLogger)({ module: 'payroll-routes' });
/** Package install dir — set by the loader on the context; env fallback at load time. */
let packageDir = process.env.OSHAL_APP_PACKAGE_DIR || '';
/** Default hours PER PAY PERIOD for a new hourly employee, by frequency. */
const DEFAULT_PERIOD_HOURS = { weekly: 40, biweekly: 80, semimonthly: 86.67, monthly: 173.33 };
/** Signed-in caller's OIDC sub. */
function callerSub(req) {
    const u = req.oidc?.user;
    const sub = u?.sub || u?.oid;
    return sub ? String(sub) : null;
}
/** Serve a static surface file from the package's tools dir. */
function servePage(surfaceDir, file) {
    return (_req, res) => {
        res.sendFile(path.join(surfaceDir, file), (err) => {
            if (err) {
                logger.error({ err, file }, 'serve payroll surface failed');
                res.status(404).send('Not found');
            }
        });
    };
}
/** Read-only reference table ops that do not touch employer records. */
const REFERENCE_OPS = new Set(['states', 'states.preview', 'localTaxes.catalog', 'localTaxes.csv', 'localTaxes.preview']);
/** Confirm-gated ops that must reject unconfirmed calls (428) before any pool query. */
const CONFIRM_GATED_OPS = new Set([
    'runs.approve', 'runs.void', 'employee.ssn.reveal', 'deposits.confirm', 'deposits.confirm.delete',
    'ach.build', 'forms.w2', 'repayments.create', 'repayments.delete', 'returns.apply',
    'forms.rt6.record', 'forms.rt6.delete', 'forms.state_quarterly.record', 'forms.state_quarterly.delete',
    'forms.efw2', 'checks.issue', 'leave.policy', 'leave.ledger', 'leave.sync',
    'contractors.pay', 'contractors.void', 'employer-benefits.save', 'employer-benefits.delete',
    'selfService.invite', 'selfService.revoke',
]);
/** Wrap an employer handler with auth + schema + self-service isolation + uniform error reporting. */
function guarded(ctx, op, fn, allowSelfServiceOnly = false) {
    return async (req, res) => {
        const sub = callerSub(req);
        if (!sub) {
            res.status(401).json({ error: 'not_authenticated' });
            return;
        }
        try {
            await (0, payroll_store_1.ensurePayrollSchema)(ctx.pool);
            const deferredToConfirmGate = CONFIRM_GATED_OPS.has(op) && !(0, explicit_write_confirmation_1.hasExplicitWriteConfirmation)(req.body);
            if (!allowSelfServiceOnly && !REFERENCE_OPS.has(op) && !deferredToConfirmGate && await (0, payroll_self_service_1.isSelfServiceOnlyAccount)(ctx.pool, sub)) {
                res.status(403).json({
                    error: 'employee_self_service_only',
                    message: 'Your account has employee self-service access only. Open My pay stubs and W-2 to view your own statements.',
                });
                return;
            }
            await fn(req, res, sub);
        }
        catch (err) {
            // A date in a year a calendar table does not hold is a refusal the person
            // can act on, not a fault: say which table and which year.
            if ((0, payroll_calendar_1.isCalendarCoverageError)(err)) {
                logger.warn({ op, table: err.table, year: err.year }, 'payroll calendar year not covered');
                if (!res.headersSent) {
                    res.status(422).json({
                        error: err.code, message: err.message, table: err.table, year: err.year, covered: err.covered,
                    });
                }
                return;
            }
            logger.error({ err, op }, 'payroll route failed');
            if (!res.headersSent)
                res.status(500).json({ error: 'internal_error', message: err.message });
        }
    };
}
/**
 * @description Refuse a pay date the tax tables do not cover, in words.
 * @param payDate - The pay date, YYYY-MM-DD.
 * @returns A 422 body, or null when the date is in the tax year the tables hold.
 */
function taxYearRefusal(payDate) {
    const year = Number(payDate.slice(0, 4));
    if (year === payroll_tax_tables_1.TAX_YEAR)
        return null;
    return {
        error: 'tax_year_not_covered',
        message: `Pay date ${payDate} is in ${year}. The federal tax tables held here are for tax year ${payroll_tax_tables_1.TAX_YEAR} only, `
            + `so a ${year} payroll cannot be computed. Nothing was taken from another year's tables.`,
        table: 'federal tax tables', year, covered: [payroll_tax_tables_1.TAX_YEAR],
    };
}
/** Derive the next pay period from the frequency and the last run's end. */
function derivePeriod(frequency, lastEnd, today) {
    const start = lastEnd ? (0, payroll_store_1.addDays)(lastEnd, 1) : today;
    let end;
    if (frequency === 'weekly')
        end = (0, payroll_store_1.addDays)(start, 6);
    else if (frequency === 'biweekly')
        end = (0, payroll_store_1.addDays)(start, 13);
    else if (frequency === 'semimonthly') {
        const d = new Date(`${start}T00:00:00Z`);
        end = d.getUTCDate() <= 15
            ? (0, payroll_store_1.fmtUtc)(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 15)))
            : (0, payroll_store_1.fmtUtc)(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)));
    }
    else {
        const d = new Date(`${start}T00:00:00Z`);
        end = (0, payroll_store_1.fmtUtc)(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)));
    }
    return { start, end, payDate: (0, payroll_store_1.addDays)(end, 5) };
}
/** Read per-line pay inputs from a request body. */
function payInputs(b) {
    return {
        hours: (0, payroll_store_1.num)(b.hours),
        otHours: (0, payroll_store_1.num)(b.otHours),
        bonusCents: (0, payroll_store_1.money)(b.bonusCents),
        tipsCents: (0, payroll_store_1.money)(b.tipsCents),
        reimbursementCents: (0, payroll_store_1.money)(b.reimbursementCents),
        proratePct: Math.min(100, (0, payroll_store_1.num)(b.proratePct, 100)),
        bonusMethod: b.bonusMethod === 'flat' ? 'flat' : 'aggregate',
        otIsFlsaQualified: b.otIsFlsaQualified !== false,
        bonusIsDiscretionary: b.bonusIsDiscretionary === true,
    };
}
/** Whole days between two YYYY-MM-DD dates, inclusive of both endpoints. */
function daysInclusive(a, b) {
    return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000) + 1;
}
/**
 * @description Proration percentage for a SALARY employee whose hire or
 * termination date falls inside the pay period. Calendar-day based, which is the
 * common convention and is at least explicit; 100 when they worked the whole
 * period or are hourly (hours already carry it).
 * @param emp - Employee row.
 * @param start - Period start, YYYY-MM-DD.
 * @param end - Period end, YYYY-MM-DD.
 * @returns 0–100.
 */
function salaryProratePct(emp, start, end) {
    if (emp.comp_type !== 'salary')
        return 100;
    const hire = (0, payroll_store_1.isoDateOrNull)(emp.hire_date);
    const term = (0, payroll_store_1.isoDateOrNull)(emp.termination_date);
    const from = hire && hire > start ? hire : start;
    const to = term && term < end ? term : end;
    if (from === start && to === end)
        return 100;
    const total = daysInclusive(start, end);
    const worked = daysInclusive(from, to);
    if (!(total > 0) || !(worked > 0))
        return 0;
    return Math.max(0, Math.min(100, (worked / total) * 100));
}
/** Fetch a run owned by the caller, or null. */
async function ownedRun(ctx, sub, id) {
    const r = await ctx.pool.query('SELECT * FROM payroll_runs WHERE run_id = $1 AND user_sub = $2', [id, sub]);
    return r.rows[0] || null;
}
/** Fetch an employee owned by the caller, or null. */
async function ownedEmployee(ctx, sub, id) {
    const r = await ctx.pool.query('SELECT * FROM payroll_employees WHERE employee_id = $1 AND user_sub = $2', [id, sub]);
    return r.rows[0] || null;
}
/** Register company + state-coverage routes. */
function companyRoutes(router, ctx) {
    router.get('/company', guarded(ctx, 'company.read', async (_req, res, sub) => {
        res.json({ company: (0, payroll_store_1.scrubSecrets)(await (0, payroll_store_1.getCompany)(ctx.pool, sub)), taxYear: payroll_tax_tables_1.TAX_YEAR });
    }));
    router.put('/company', guarded(ctx, 'company.update', async (req, res, sub) => {
        const b = (req.body || {});
        await (0, payroll_store_1.getCompany)(ctx.pool, sub);
        const company = await (0, payroll_store_1.updateCompany)(ctx.pool, sub, {
            company_name: String(b.companyName || 'My Company').trim().slice(0, 120),
            pay_frequency: payroll_tax_tables_1.PAY_PERIODS[String(b.payFrequency)] ? String(b.payFrequency) : 'biweekly',
            state_code: String(b.stateCode || 'FL').trim().toUpperCase().slice(0, 2),
            suta_rate_pct: Math.min(100, (0, payroll_store_1.num)(b.sutaRatePct, payroll_tax_tables_1.DEFAULT_SUTA_RATE_PCT)),
            suta_wage_base_cents: (0, payroll_store_1.money)(b.sutaWageBaseCents, payroll_tax_tables_1.DEFAULT_SUTA_WAGE_BASE_CENTS),
            futa_credit_reduction_pct: Math.min(100, (0, payroll_store_1.num)(b.futaCreditReductionPct)),
            shift_pay_date: b.shiftPayDate !== false,
            // ACH origination — shapes the file the employer's own bank executes.
            ach_odfi_routing: String(b.achOdfiRouting || '').replace(/\D/g, '').slice(0, 9),
            ach_odfi_name: String(b.achOdfiName || '').slice(0, 60),
            ach_company_id: String(b.achCompanyId || '').replace(/\D/g, '').slice(0, 10),
            ach_entry_description: String(b.achEntryDescription || 'PAYROLL').slice(0, 10),
            // v2.2 settlement. The BSO User ID names the person attesting to an EFW2
            // submission, and SSA rejects a file with no contact e-mail — both are
            // identity, not secrets, so they live here rather than on the audited
            // identity route.
            bank_name: String(b.bankName || '').slice(0, 80),
            bso_user_id: String(b.bsoUserId || '').trim().toUpperCase().slice(0, 8),
            contact_name: String(b.contactName || '').slice(0, 27),
            contact_phone: String(b.contactPhone || '').replace(/\D/g, '').slice(0, 15),
            contact_email: String(b.contactEmail || '').slice(0, 40),
            kind_of_employer: ['F', 'S', 'T', 'Y', 'N'].includes(String(b.kindOfEmployer)) ? String(b.kindOfEmployer) : 'N',
            employment_code: ['A', 'H', 'M', 'Q', 'X', 'F', 'R'].includes(String(b.employmentCode)) ? String(b.employmentCode) : 'R',
        });
        res.json({ company: (0, payroll_store_1.scrubSecrets)(company) });
    }));
}
/** Register verified state-withholding catalog and read-only preview routes. */
function stateRoutes(router, ctx) {
    /** GET /states — which states this build computes from a verified table, honestly. */
    router.get('/states', guarded(ctx, 'states', async (req, res) => {
        const code = String(req.query.code || '');
        res.json({
            taxYear: payroll_tax_tables_1.TAX_YEAR,
            supported: (0, payroll_state_tax_1.supportedStates)(),
            catalog: (0, payroll_state_tax_1.stateCatalog)(),
            unsupported: (0, payroll_state_tax_1.unsupportedStates)(),
            detail: code ? (0, payroll_state_tax_1.stateSupport)(code) : null,
        });
    }));
    /** POST /states/preview — read-only deterministic state withholding preview for any state. */
    router.post('/states/preview', guarded(ctx, 'states.preview', async (req, res) => {
        const b = (req.body || {});
        const code = String(b.stateCode || '').trim().toUpperCase().slice(0, 2);
        const freq = payroll_tax_tables_1.PAY_PERIODS[String(b.payFrequency)] ? String(b.payFrequency) : 'biweekly';
        const periods = payroll_tax_tables_1.PAY_PERIODS[freq];
        const rawWages = Number(b.taxablePeriodCents);
        if (!Number.isFinite(rawWages) || rawWages < 0) {
            res.status(400).json({ error: 'invalid_wages', message: 'taxablePeriodCents must be a non-negative number.' });
            return;
        }
        const taxablePeriodCents = Math.round(rawWages);
        const filingStatus = (b.filingStatus === 'married' || b.filingStatus === 'hoh') ? b.filingStatus : 'single';
        const step2 = b.step2 === true;
        const allowances = Math.max(0, Math.floor((0, payroll_store_1.num)(b.allowances)));
        const manualRatePct = Math.min(100, Math.max(0, (0, payroll_store_1.num)(b.manualRatePct)));
        const result = (0, payroll_state_tax_1.stateWithholding)({ code, manualRatePct, allowances }, taxablePeriodCents, { filingStatus, step2 }, periods);
        const info = (0, payroll_state_tax_1.stateSupport)(code);
        const effectiveRatePct = taxablePeriodCents > 0 ? Math.round((result.cents / taxablePeriodCents) * 10_000) / 100 : 0;
        res.json({
            taxYear: payroll_tax_tables_1.TAX_YEAR, stateCode: code, payFrequency: freq, periodsPerYear: periods,
            taxablePeriodCents, annualizedWagesCents: taxablePeriodCents * periods,
            filingStatus, step2, allowances, manualRatePct,
            withholdingCents: result.cents, annualizedWithholdingCents: result.cents * periods,
            effectiveRatePct, supported: result.supported, kind: info.kind,
            note: info.note, source: info.source, warnings: result.warnings,
        });
    }));
}
/** Extract optional catalog filter params from GET /local-taxes and /local-taxes/csv. */
function localTaxFilterFromQuery(req) {
    return {
        payDate: (0, payroll_store_1.isoDateOrNull)(req.query.payDate) || '2026-07-01',
        state: String(req.query.state || '').trim().toUpperCase().slice(0, 2),
        category: String(req.query.category || '').trim().toLowerCase().slice(0, 20),
        q: String(req.query.q || '').trim().slice(0, 80),
    };
}
/** Stream formula-safe RFC-4180 CSV attachment for GET or HEAD /local-taxes/csv. */
function sendLocalCatalogCsv(req, res, headOnly) {
    const f = localTaxFilterFromQuery(req);
    const rows = (0, payroll_local_tax_1.filterLocalTaxCatalog)((0, payroll_local_tax_1.localTaxCatalog)(f.payDate), f);
    const csv = (0, payroll_local_tax_1.localTaxCatalogToCsv)(rows);
    const byteLen = Buffer.byteLength(csv, 'utf8');
    const suffix = f.state ? `-${f.state.toLowerCase()}` : '';
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="payroll-local-taxes-${payroll_tax_tables_1.TAX_YEAR}${suffix}.csv"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Length', String(byteLen));
    if (headOnly) {
        res.status(200).end();
        return;
    }
    res.status(200).send(csv);
}
/** Handle POST /local-taxes/preview read-only withholding calculation. */
function handleLocalTaxPreview(req, res) {
    const b = (req.body || {});
    const jurisdictions = (0, payroll_local_tax_1.parseJurisdictionList)(b.jurisdictions);
    const freq = payroll_tax_tables_1.PAY_PERIODS[String(b.payFrequency)] ? String(b.payFrequency) : 'biweekly';
    const periods = payroll_tax_tables_1.PAY_PERIODS[freq];
    const rawWages = Number(b.taxablePeriodCents);
    if (!Number.isFinite(rawWages) || rawWages < 0) {
        res.status(400).json({ error: 'invalid_wages', message: 'taxablePeriodCents must be a non-negative number.' });
        return;
    }
    const taxablePeriodCents = Math.round(rawWages);
    const ytdWagesCents = Math.max(0, Math.round((0, payroll_store_1.num)(b.ytdWagesCents)));
    const filingStatus = (b.filingStatus === 'married' || b.filingStatus === 'hoh') ? b.filingStatus : 'single';
    const allowances = Math.max(0, Math.floor((0, payroll_store_1.num)(b.allowances)));
    const payDate = (0, payroll_store_1.isoDateOrNull)(b.payDate) || '2026-07-01';
    const stateCode = String(b.stateCode || '').trim().toUpperCase().slice(0, 2);
    const stateWithholdingCents = b.stateWithholdingCents !== undefined
        ? Math.max(0, Math.round((0, payroll_store_1.num)(b.stateWithholdingCents)))
        : (stateCode ? (0, payroll_state_tax_1.stateWithholding)({ code: stateCode, manualRatePct: 0, allowances }, taxablePeriodCents, { filingStatus, step2: false }, periods).cents : 0);
    const result = (0, payroll_local_tax_1.computeLocalTaxes)(jurisdictions, {
        ficaPeriodCents: taxablePeriodCents, statePeriodCents: taxablePeriodCents, ytdWagesCents,
        periodsPerYear: periods, filingStatus, allowances, stateWithholdingCents, payDate,
    });
    const effectiveRatePct = taxablePeriodCents > 0 ? Math.round((result.totalCents / taxablePeriodCents) * 10_000) / 100 : 0;
    res.json({
        taxYear: payroll_tax_tables_1.TAX_YEAR, payDate, payFrequency: freq, periodsPerYear: periods,
        taxablePeriodCents, ytdWagesCents, filingStatus, allowances, stateCode, stateWithholdingCents,
        jurisdictions, totalCents: result.totalCents, annualizedTotalCents: result.totalCents * periods,
        effectiveRatePct, items: result.items, warnings: result.warnings, coveredStates: result.coveredStates,
    });
}
/** Register local/SDI/PFML catalog, CSV download, and read-only preview routes. */
function localTaxRoutes(router, ctx) {
    router.get('/local-taxes', guarded(ctx, 'localTaxes.catalog', async (req, res) => {
        const code = String(req.query.code || '').trim().toUpperCase();
        const f = localTaxFilterFromQuery(req);
        const full = (0, payroll_local_tax_1.localTaxCatalog)(f.payDate);
        const filtered = (0, payroll_local_tax_1.filterLocalTaxCatalog)(full, f);
        res.json({
            taxYear: payroll_tax_tables_1.TAX_YEAR, payDate: f.payDate, totalCount: full.length, count: filtered.length,
            coverage: (0, payroll_local_tax_1.localTaxCoverageSummary)(full),
            filters: { state: f.state || null, category: f.category || null, q: f.q || null },
            jurisdictions: filtered, detail: code ? (0, payroll_local_tax_1.localTaxSupport)(code) : null,
        });
    }));
    router.get('/local-taxes/csv', guarded(ctx, 'localTaxes.csv', async (req, res) => {
        sendLocalCatalogCsv(req, res, false);
    }));
    if (typeof router.head === 'function') {
        router.head('/local-taxes/csv', guarded(ctx, 'localTaxes.csv', async (req, res) => {
            sendLocalCatalogCsv(req, res, true);
        }));
    }
    router.post('/local-taxes/preview', guarded(ctx, 'localTaxes.preview', async (req, res) => {
        handleLocalTaxPreview(req, res);
    }));
}
/** Register employee CRUD routes. */
function employeeRoutes(router, ctx) {
    router.get('/employees', guarded(ctx, 'employees.list', async (_req, res, sub) => {
        const rows = (await ctx.pool.query('SELECT * FROM payroll_employees WHERE user_sub = $1 ORDER BY last_name, first_name', [sub])).rows;
        res.json({ employees: (0, payroll_store_1.normalizeRows)(rows) });
    }));
    router.post('/employees', guarded(ctx, 'employees.create', async (req, res, sub) => {
        const cols = (0, payroll_store_1.employeeCols)((req.body || {}));
        if (!cols.first_name || !cols.last_name) {
            res.status(400).json({ error: 'name_required', message: 'firstName and lastName are required.' });
            return;
        }
        res.json({ employee: (0, payroll_store_1.normalizeDates)(await (0, payroll_store_1.insertEmployee)(ctx.pool, sub, cols)) });
    }));
    router.put('/employees/:id', guarded(ctx, 'employees.update', async (req, res, sub) => {
        // partial: true — an edit form that omits a field must NEVER blank it.
        const cols = (0, payroll_store_1.employeeCols)((req.body || {}), true);
        const employee = await (0, payroll_store_1.updateEmployee)(ctx.pool, sub, String(req.params.id), cols);
        if (!employee) {
            res.status(404).json({ error: 'not_found' });
            return;
        }
        res.json({ employee: (0, payroll_store_1.normalizeDates)(employee) });
    }));
    router.delete('/employees/:id', guarded(ctx, 'employees.delete', async (req, res, sub) => {
        const id = String(req.params.id);
        const used = (await ctx.pool.query('SELECT 1 FROM payroll_run_lines WHERE employee_id = $1 AND user_sub = $2 LIMIT 1', [id, sub])).rowCount;
        if (used) {
            const r = await ctx.pool.query("UPDATE payroll_employees SET status = 'terminated', updated_at = now() WHERE employee_id = $1 AND user_sub = $2 RETURNING employee_id", [id, sub]);
            if (!r.rows[0]) {
                res.status(404).json({ error: 'not_found' });
                return;
            }
            res.json({ ok: true, terminated: true, reason: 'Employee has pay history, which is immutable — terminated instead of deleted.' });
            return;
        }
        const r = await ctx.pool.query('DELETE FROM payroll_employees WHERE employee_id = $1 AND user_sub = $2 RETURNING employee_id', [id, sub]);
        if (!r.rows[0]) {
            res.status(404).json({ error: 'not_found' });
            return;
        }
        res.json({ ok: true, deleted: true });
    }));
}
/** Register pay-run lifecycle routes. */
function runRoutes(router, ctx) {
    router.get('/runs', guarded(ctx, 'runs.list', async (_req, res, sub) => {
        const rows = (await ctx.pool.query(`SELECT r.*, COALESCE(t.n,0) AS line_count, COALESCE(t.gross,0) AS total_gross_cents,
              COALESCE(t.net,0) AS total_net_cents, COALESCE(t.er,0) AS total_employer_cents
         FROM payroll_runs r
         LEFT JOIN (SELECT run_id, COUNT(*) n, SUM(gross_cents) gross, SUM(net_cents) net,
                           SUM(er_ss_cents + er_medicare_cents + futa_cents + suta_cents) er
                      FROM payroll_run_lines WHERE user_sub = $1 GROUP BY run_id) t ON t.run_id = r.run_id
        WHERE r.user_sub = $1 ORDER BY r.pay_date DESC, r.created_at DESC LIMIT 60`, [sub])).rows;
        res.json({ runs: (0, payroll_store_1.normalizeRows)(rows) });
    }));
    router.post('/runs', guarded(ctx, 'runs.create', async (req, res, sub) => {
        const b = (req.body || {});
        const company = await (0, payroll_store_1.getCompany)(ctx.pool, sub);
        const freq = String(company.pay_frequency);
        const last = (await ctx.pool.query("SELECT period_end FROM payroll_runs WHERE user_sub = $1 AND kind = 'regular' ORDER BY period_end DESC LIMIT 1", [sub])).rows[0];
        const auto = derivePeriod(freq, last ? (0, payroll_store_1.isoDate)(last.period_end) : null, (0, payroll_store_1.isoDate)(new Date()));
        const start = (0, payroll_store_1.isoDateOrNull)(b.periodStart) || auto.start;
        const end = (0, payroll_store_1.isoDateOrNull)(b.periodEnd) || auto.end;
        const requestedPayDate = (0, payroll_store_1.isoDateOrNull)(b.payDate) || auto.payDate;
        const refusal = taxYearRefusal(requestedPayDate);
        if (refusal) {
            res.status(422).json(refusal);
            return;
        }
        // The Federal Reserve calendar decides whether the date funds. A year K.8
        // does not print throws, and the guard turns that into a 422 in words.
        const funding = (0, payroll_calendar_1.resolvePayDate)(requestedPayDate, 'earlier');
        const payDate = company.shift_pay_date !== false ? funding.payDate : requestedPayDate;
        if (end < start) {
            res.status(400).json({ error: 'bad_period', message: 'periodEnd is before periodStart.' });
            return;
        }
        if (payDate < end) {
            res.status(400).json({ error: 'bad_pay_date', message: 'payDate cannot precede the period end.' });
            return;
        }
        const runId = crypto.randomUUID();
        const run = (await ctx.pool.query(`INSERT INTO payroll_runs (run_id, user_sub, period_start, period_end, pay_date, pay_frequency, kind)
       VALUES ($1,$2,$3,$4,$5,$6,'${payroll_store_1.KIND_REGULAR}') RETURNING *`, [runId, sub, start, end, payDate, freq])).rows[0];
        // Only employees actually employed during the period get a line.
        const employees = (await ctx.pool.query(`SELECT * FROM payroll_employees
        WHERE user_sub = $1 AND status = 'active'
          AND (hire_date IS NULL OR hire_date <= $2)
          AND (termination_date IS NULL OR termination_date >= $3)`, [sub, end, start])).rows;
        for (const emp of employees) {
            const hours = emp.comp_type === 'hourly' ? (0, payroll_store_1.num)(emp.default_hours, DEFAULT_PERIOD_HOURS[freq] || 80) : 0;
            await (0, payroll_store_1.recomputeLine)(ctx.pool, sub, run, emp, {
                hours, otHours: 0, bonusCents: 0, tipsCents: 0, reimbursementCents: 0,
                // A salaried mid-period hire or termination is pre-prorated so the
                // default draft never pays a full period for partial work.
                proratePct: salaryProratePct(emp, start, end),
                bonusMethod: 'aggregate', otIsFlsaQualified: true, bonusIsDiscretionary: false,
            });
        }
        res.json({
            run: (0, payroll_store_1.normalizeDates)(run),
            lineCount: employees.length,
            payDate: {
                requested: requestedPayDate,
                payDate,
                shifted: payDate !== requestedPayDate,
                // Why the date moved, or — when moving is turned off — why it will not fund.
                reason: payDate !== requestedPayDate ? funding.reason
                    : funding.shifted ? `${funding.reason.split(' Moved to ')[0]} The date was kept because moving pay dates is turned off in Settings.` : '',
            },
        });
    }));
    router.get('/runs/:id', guarded(ctx, 'runs.read', async (req, res, sub) => {
        const run = await ownedRun(ctx, sub, String(req.params.id));
        if (!run) {
            res.status(404).json({ error: 'not_found' });
            return;
        }
        const lines = (await ctx.pool.query(`SELECT l.*, e.first_name, e.last_name, e.comp_type, e.hourly_rate_cents FROM payroll_run_lines l
         JOIN payroll_employees e ON e.employee_id = l.employee_id AND e.user_sub = l.user_sub
        WHERE l.run_id = $1 AND l.user_sub = $2 ORDER BY e.last_name, e.first_name`, [run.run_id, sub])).rows;
        const garnRows = (await ctx.pool.query(`SELECT d.deduction_id, d.employee_id, d.election_id, d.code, d.requested_cents, d.applied_cents, d.arrears_added_cents,
              COALESCE(el.payee, '') AS payee, COALESCE(el.case_number, '') AS case_number, el.priority_rank
         FROM payroll_line_deductions d
         LEFT JOIN payroll_deduction_elections el ON el.election_id = d.election_id AND el.user_sub = d.user_sub
        WHERE d.user_sub = $1 AND d.run_id = $2
          AND d.code IN ('GARN_SUPPORT', 'GARN_LEVY', 'GARN_STUDENT', 'GARN_CREDITOR')
        ORDER BY COALESCE(el.priority_rank, 999), d.deduction_id`, [sub, run.run_id])).rows;
        const byEmp = new Map();
        for (const g of garnRows) {
            const k = String(g.employee_id || '');
            const list = byEmp.get(k) || [];
            list.push(g);
            byEmp.set(k, list);
        }
        const enrichedLines = lines.map((l) => ({
            ...l,
            garnishmentOrders: (0, payroll_garnish_waterfall_1.formatStubGarnishments)(byEmp.get(String(l.employee_id || '')) || []).items,
        }));
        const garnishmentSummary = (0, payroll_garnish_waterfall_1.formatStubGarnishments)(garnRows);
        const voided = (await ctx.pool.query('SELECT run_id FROM payroll_runs WHERE user_sub = $1 AND corrects_run_id = $2', [sub, run.run_id])).rows[0];
        res.json({
            run: (0, payroll_store_1.normalizeDates)(run),
            lines: enrichedLines,
            garnishmentSummary: {
                orderCount: garnishmentSummary.items.length,
                totalRequestedCents: garnishmentSummary.totalRequestedCents,
                totalAppliedCents: garnishmentSummary.totalAppliedCents,
                totalArrearsAddedCents: garnishmentSummary.totalArrearsAddedCents,
            },
            voidedBy: voided ? voided.run_id : null,
        });
    }));
    router.put('/runs/:id/lines/:employeeId', guarded(ctx, 'runs.line', async (req, res, sub) => {
        const run = await ownedRun(ctx, sub, String(req.params.id));
        if (!run) {
            res.status(404).json({ error: 'not_found' });
            return;
        }
        if (run.status !== payroll_store_1.RUN_DRAFT) {
            res.status(409).json({ error: 'run_not_draft', message: 'Only a draft run can be edited. Void the paid run to correct it.' });
            return;
        }
        const emp = await ownedEmployee(ctx, sub, String(req.params.employeeId));
        if (!emp) {
            res.status(404).json({ error: 'employee_not_found' });
            return;
        }
        const check = await (0, payroll_store_1.recomputeLine)(ctx.pool, sub, run, emp, payInputs((req.body || {})));
        res.json({ ok: true, line: check, warnings: check.warnings });
    }));
    router.post('/runs/:id/approve', guarded(ctx, 'runs.approve', async (req, res, sub) => {
        if (!(0, explicit_write_confirmation_1.hasExplicitWriteConfirmation)(req.body)) {
            res.status(428).json((0, explicit_write_confirmation_1.confirmationRequiredPayload)('no-pay', 'Approving a payroll run'));
            return;
        }
        // Every line is recomputed against the year-to-date as of NOW inside the
        // approving transaction, so two drafts prepared in parallel cannot each
        // consume the same wage-base room. Fail closed on an unpayable check.
        const override = req.body?.acceptNegativeNet === true;
        try {
            const run = await (0, payroll_store_1.approveRun)(ctx.pool, sub, String(req.params.id), sub, override, {
                recomputeRowsLine: (q, r, emp) => (0, payroll_routes_v2_1.recomputeEarningRowLine)(q, sub, r, emp),
                settleBalances: (q, runId) => (0, payroll_ledger_1.settleDeductionBalances)(q, sub, runId),
            });
            if (!run) {
                res.status(409).json({ error: 'not_draft_or_missing', message: 'Run is missing or already approved.' });
                return;
            }
            // Record HOW the money is being sent and WHO approved it. This app moves no
            // money, which is exactly why the record has to exist to reconcile against.
            const payments = await (0, payroll_ledger_1.createPayments)(ctx.pool, sub, String(run.run_id), (0, payroll_store_1.isoDate)(run.pay_date));
            await (0, payroll_self_service_1.syncActiveGrantsForRun)(ctx.pool, sub, String(run.run_id)).catch((err) => {
                logger.warn({ err, runId: run.run_id }, 'self-service post-approve sync skipped');
            });
            await (0, payroll_ledger_1.recordAudit)(ctx.pool, sub, 'run', String(run.run_id), 'approve', sub, null, { pay_date: (0, payroll_store_1.isoDate)(run.pay_date), payments });
            res.json({ ok: true, run: (0, payroll_store_1.normalizeDates)(run), payments });
        }
        catch (err) {
            if (err instanceof payroll_store_1.GarnishmentRefusalError) {
                res.status(409).json({
                    error: 'garnishment_facts_missing',
                    message: `${err.refusals.length} employee(s) have a garnishment order that cannot be computed. Nothing was approved. `
                        + err.refusals.map((r) => `${r.name}: ${r.reasons.join(' ')}`).join(' '),
                    employees: err.refusals,
                });
                return;
            }
            if (err instanceof payroll_store_1.NegativeNetError) {
                res.status(409).json({
                    error: 'negative_net_pay',
                    message: `${err.employees.length} employee(s) have a negative net on this run. Fix the lines, or re-submit with acceptNegativeNet: true to record it anyway.`,
                    employees: err.employees,
                });
                return;
            }
            throw err;
        }
    }));
    /** POST /runs/:id/void — the correction mechanism: a linked, negated reversal. */
    router.post('/runs/:id/void', guarded(ctx, 'runs.void', async (req, res, sub) => {
        if (!(0, explicit_write_confirmation_1.hasExplicitWriteConfirmation)(req.body)) {
            res.status(428).json((0, explicit_write_confirmation_1.confirmationRequiredPayload)('no-void', 'Voiding a paid payroll run'));
            return;
        }
        const b = (req.body || {});
        const run = await ownedRun(ctx, sub, String(req.params.id));
        if (!run) {
            res.status(404).json({ error: 'not_found' });
            return;
        }
        if (run.status !== payroll_store_1.RUN_PAID) {
            res.status(409).json({ error: 'run_not_paid', message: 'Only a paid run can be voided; discard a draft instead.' });
            return;
        }
        if (run.kind === payroll_store_1.KIND_VOID) {
            res.status(409).json({ error: 'cannot_void_a_void', message: 'A void run cannot itself be voided.' });
            return;
        }
        // The void's pay date drives every report it touches, so it may not wander
        // into another tax year or land before the work it reverses.
        const originalPayDate = (0, payroll_store_1.isoDate)(run.pay_date);
        const voidPayDate = (0, payroll_store_1.isoDateOrNull)(b.payDate) || originalPayDate;
        if (voidPayDate.slice(0, 4) !== originalPayDate.slice(0, 4) || voidPayDate < (0, payroll_store_1.isoDate)(run.period_end)) {
            res.status(400).json({
                error: 'bad_void_pay_date',
                message: `A void must be dated in the same tax year as the run it reverses (${originalPayDate.slice(0, 4)}) and no earlier than that run's period end.`,
            });
            return;
        }
        try {
            let balancesRolledBack = 0;
            const voidRun = await (0, payroll_store_1.createVoidRun)(ctx.pool, sub, run, voidPayDate, sub, String(b.note || ''), {
                rollbackBalances: async (q, origId, voidId) => {
                    balancesRolledBack = await (0, payroll_ledger_1.rollbackDeductionBalances)(q, sub, origId, voidId, sub);
                    return balancesRolledBack;
                },
            });
            await (0, payroll_self_service_1.syncActiveGrantsForRun)(ctx.pool, sub, String(voidRun.run_id)).catch((err) => {
                logger.warn({ err, runId: voidRun.run_id }, 'self-service post-void sync skipped');
            });
            res.json({ ok: true, run: (0, payroll_store_1.normalizeDates)(voidRun), balancesRolledBack });
        }
        catch (err) {
            // The partial unique index makes a second void impossible at the database
            // level; surface that as a clean conflict rather than a 500.
            if (/payroll_runs_one_void|duplicate key/i.test(String(err.message))) {
                res.status(409).json({ error: 'already_voided', message: 'This run has already been voided.' });
                return;
            }
            throw err;
        }
    }));
    router.delete('/runs/:id', guarded(ctx, 'runs.delete', async (req, res, sub) => {
        const run = await ownedRun(ctx, sub, String(req.params.id));
        if (!run) {
            res.status(404).json({ error: 'not_found' });
            return;
        }
        if (run.status !== payroll_store_1.RUN_DRAFT) {
            res.status(409).json({ error: 'run_not_draft', message: 'A paid run is immutable history — void it instead.' });
            return;
        }
        await ctx.pool.query('DELETE FROM payroll_run_lines WHERE run_id = $1 AND user_sub = $2', [run.run_id, sub]);
        await ctx.pool.query('DELETE FROM payroll_runs WHERE run_id = $1 AND user_sub = $2', [run.run_id, sub]);
        res.json({ ok: true });
    }));
}
/** Register stub + report routes. */
function reportRoutes(router, ctx) {
    router.get('/stub/:runId/:employeeId', guarded(ctx, 'stub', async (req, res, sub) => {
        const run = await ownedRun(ctx, sub, String(req.params.runId));
        if (!run) {
            res.status(404).json({ error: 'not_found' });
            return;
        }
        const emp = await ownedEmployee(ctx, sub, String(req.params.employeeId));
        if (!emp) {
            res.status(404).json({ error: 'employee_not_found' });
            return;
        }
        const line = (await ctx.pool.query('SELECT * FROM payroll_run_lines WHERE run_id = $1 AND employee_id = $2 AND user_sub = $3', [run.run_id, emp.employee_id, sub])).rows[0];
        if (!line) {
            res.status(404).json({ error: 'line_not_found' });
            return;
        }
        const year = (0, payroll_store_1.isoDate)(run.pay_date).slice(0, 4);
        const ytd = (await ctx.pool.query(`SELECT COALESCE(SUM(l.gross_cents),0) gross, COALESCE(SUM(l.fit_cents),0) fit, COALESCE(SUM(l.ss_cents),0) ss,
              COALESCE(SUM(l.medicare_cents + l.addl_medicare_cents),0) medicare, COALESCE(SUM(l.state_cents),0) state,
              COALESCE(SUM(l.pretax_cents),0) pretax, COALESCE(SUM(l.posttax_cents),0) posttax,
              COALESCE(SUM(l.net_cents),0) net
         FROM payroll_run_lines l JOIN payroll_runs r ON r.run_id = l.run_id AND r.user_sub = l.user_sub
        WHERE l.user_sub = $1 AND l.employee_id = $2 AND (r.status = '${payroll_store_1.RUN_PAID}' OR r.run_id = $3)
          AND r.pay_date::date <= $4::date AND date_part('year', r.pay_date) = $5`, [sub, emp.employee_id, run.run_id, (0, payroll_store_1.isoDate)(run.pay_date), year])).rows[0];
        // The stub is the document the EMPLOYEE reads, so its YTD must include wages
        // this employer paid through a previous payroll system — otherwise a mid-year
        // switch shows them a wildly understated year and they reasonably panic.
        const priorApplies = Number(emp.prior_ytd_year || 0) === Number(year);
        const prior = (col) => (priorApplies ? (0, payroll_store_1.money)(emp[col]) : 0);
        const combined = {
            gross: Number(ytd.gross) + prior('prior_ytd_gross_cents'),
            fit: Number(ytd.fit) + prior('prior_ytd_fit_cents'),
            ss: Number(ytd.ss) + prior('prior_ytd_ss_cents'),
            medicare: Number(ytd.medicare) + prior('prior_ytd_medicare_cents'),
            state: Number(ytd.state) + prior('prior_ytd_state_cents'),
            pretax: Number(ytd.pretax),
            posttax: Number(ytd.posttax),
            net: Number(ytd.net),
        };
        const garnRows = (await ctx.pool.query(`SELECT d.deduction_id, d.election_id, d.code, d.requested_cents, d.applied_cents, d.arrears_added_cents,
              COALESCE(el.payee, '') AS payee, COALESCE(el.case_number, '') AS case_number, el.priority_rank
         FROM payroll_line_deductions d
         LEFT JOIN payroll_deduction_elections el ON el.election_id = d.election_id AND el.user_sub = d.user_sub
        WHERE d.user_sub = $1 AND d.run_id = $2 AND d.employee_id = $3
          AND d.code IN ('GARN_SUPPORT', 'GARN_LEVY', 'GARN_STUDENT', 'GARN_CREDITOR')
        ORDER BY COALESCE(el.priority_rank, 999), d.deduction_id`, [sub, run.run_id, emp.employee_id])).rows;
        const garn = (0, payroll_garnish_waterfall_1.formatStubGarnishments)(garnRows);
        const localTaxBreakdown = Array.isArray(line.local_tax_breakdown) ? line.local_tax_breakdown : [];
        const disposableEarningsCents = (0, payroll_store_1.money)(line.computed && line.computed.disposableEarningsCents);
        res.json({
            company: (0, payroll_store_1.scrubSecrets)(await (0, payroll_store_1.getCompany)(ctx.pool, sub)), run: (0, payroll_store_1.normalizeDates)(run), employee: (0, payroll_store_1.normalizeDates)(emp), line,
            ytd: combined, priorYtdIncluded: priorApplies,
            garnishments: garn.items,
            garnishmentTotalCents: garn.items.length ? garn.totalAppliedCents : (0, payroll_store_1.money)(line.computed && line.computed.garnishmentCents),
            localTaxCents: (0, payroll_store_1.money)(line.local_tax_cents),
            localTaxBreakdown,
            disposableEarningsCents,
        });
    }));
    router.get('/reports/liability', guarded(ctx, 'reports.liability', async (req, res, sub) => {
        const year = String(req.query.year || payroll_tax_tables_1.TAX_YEAR).replace(/\D/g, '').slice(0, 4) || String(payroll_tax_tables_1.TAX_YEAR);
        const rows = (await ctx.pool.query(`SELECT date_part('quarter', r.pay_date)::int AS quarter,
              COALESCE(SUM(l.gross_cents),0) gross, COALESCE(SUM(l.fit_cents),0) fit,
              COALESCE(SUM(l.ss_cents + l.er_ss_cents),0) ss,
              COALESCE(SUM(l.medicare_cents + l.addl_medicare_cents + l.er_medicare_cents),0) medicare,
              COALESCE(SUM(l.state_cents),0) state, COALESCE(SUM(l.futa_cents),0) futa,
              COALESCE(SUM(l.suta_cents),0) suta
         FROM payroll_run_lines l JOIN payroll_runs r ON r.run_id = l.run_id AND r.user_sub = l.user_sub
        WHERE l.user_sub = $1 AND r.status = '${payroll_store_1.RUN_PAID}' AND date_part('year', r.pay_date) = $2
        GROUP BY 1 ORDER BY 1`, [sub, year])).rows;
        res.json({ year: Number(year), quarters: rows });
    }));
    router.get('/reports/w2/:employeeId', guarded(ctx, 'reports.w2', async (req, res, sub) => {
        const year = String(req.query.year || payroll_tax_tables_1.TAX_YEAR).replace(/\D/g, '').slice(0, 4) || String(payroll_tax_tables_1.TAX_YEAR);
        const emp = await ownedEmployee(ctx, sub, String(req.params.employeeId));
        if (!emp) {
            res.status(404).json({ error: 'not_found' });
            return;
        }
        const t = (await ctx.pool.query(`SELECT COALESCE(SUM(l.fit_taxable_cents + l.supplemental_taxable_cents),0) box1, COALESCE(SUM(l.fit_cents),0) box2,
              COALESCE(SUM(l.ss_taxable_cents),0) box3, COALESCE(SUM(l.ss_cents),0) box4,
              COALESCE(SUM(l.fica_taxable_cents),0) box5,
              COALESCE(SUM(l.medicare_cents + l.addl_medicare_cents),0) box6,
              COALESCE(SUM(l.tips_cents),0) box7, COALESCE(SUM(l.state_cents),0) box17,
              COALESCE(SUM(l.deferral_cents),0) code_d, COALESCE(SUM(l.qualified_ot_cents),0) code_tt,
              COALESCE(SUM(l.tips_cents),0) code_tp
         FROM payroll_run_lines l JOIN payroll_runs r ON r.run_id = l.run_id AND r.user_sub = l.user_sub
        WHERE l.user_sub = $1 AND l.employee_id = $2 AND r.status = '${payroll_store_1.RUN_PAID}'
          AND date_part('year', r.pay_date) = $3`, [sub, emp.employee_id, year])).rows[0];
        const priorApplies = Number(emp.prior_ytd_year || 0) === Number(year);
        res.json({
            year: Number(year),
            employee: (0, payroll_store_1.normalizeDates)(emp),
            boxes: t,
            box12: { D: Number(t.code_d || 0), TT: Number(t.code_tt || 0), TP: Number(t.code_tp || 0) },
            box14b: String(emp.tipped_occupation_code || ''),
            priorYtdIncluded: priorApplies,
            preview: true,
            caveat: priorApplies
                ? 'Preview over runs paid in this system ONLY. Prior-YTD figures entered for a mid-year switch are NOT added here — combine with the prior provider\'s W-2 data before filing.'
                : 'Preview over runs paid in this system. Not a filing.',
        });
    }));
}
/**
 * @description Builds the payroll router (mounted at /api/payroll behind OIDC by
 * the app loader). The surface HTML serves from this package's tools/ dir.
 * @param ctx - App context (Postgres pool + appPackageDir).
 * @returns Express router.
 */
function createPayrollRoutes(ctx) {
    if (ctx.appPackageDir)
        packageDir = ctx.appPackageDir;
    const surfaceDir = packageDir ? path.join(packageDir, 'tools') : path.resolve(process.cwd(), 'tools');
    const router = (0, express_1.Router)();
    router.get('/', servePage(surfaceDir, 'payroll.html'));
    router.get('/ui', servePage(surfaceDir, 'payroll.html'));
    companyRoutes(router, ctx);
    stateRoutes(router, ctx);
    localTaxRoutes(router, ctx);
    employeeRoutes(router, ctx);
    runRoutes(router, ctx);
    reportRoutes(router, ctx);
    // The v2 surface (identity, elections, earning rows, gross-up, payments,
    // audit, GL/deposit reports) mounts on the same router behind the same gate.
    (0, payroll_routes_v2_1.registerV2Routes)(router, ctx, (op, fn) => guarded(ctx, op, fn));
    (0, payroll_routes_settle_1.registerSettlementRoutes)(router, ctx, (op, fn) => guarded(ctx, op, fn));
    (0, payroll_routes_benefits_1.registerBenefits1099Routes)(router, ctx, (op, fn) => guarded(ctx, op, fn));
    (0, payroll_routes_employer_costs_1.registerEmployerCostRoutes)(router, ctx, (op, fn) => guarded(ctx, op, fn));
    (0, payroll_routes_self_service_1.registerSelfServiceRoutes)(router, ctx, (op, fn) => guarded(ctx, op, fn), (op, fn) => guarded(ctx, op, fn, true));
    return router;
}
