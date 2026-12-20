"use strict";
/**
 * Payroll Backlog Item 9 HTTP routes — Employer 401(k) match, employer benefit
 * premiums, and workers' compensation class rates and annual audit report.
 *
 * Every mutation checks explicit write confirmation (428) BEFORE touching the
 * pool and writes an audit record to payroll_audit. Every query is user_sub
 * scoped over FORCE RLS tables. Open Swarm records and computes; it remits nothing.
 *
 *
 * @module payroll-routes-employer-costs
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
exports.registerEmployerCostRoutes = registerEmployerCostRoutes;
const crypto = __importStar(require("crypto"));
const explicit_write_confirmation_1 = require("@/shared/security/explicit-write-confirmation");
const payroll_store_1 = require("./payroll-store");
const payroll_ledger_1 = require("./payroll-ledger");
const payroll_tax_tables_1 = require("./payroll-tax-tables");
const payroll_employer_costs_1 = require("./payroll-employer-costs");
function toPlan(row) {
    return {
        planId: String(row.plan_id),
        employeeId: String(row.employee_id),
        employeeName: String(row.employee_name || ''),
        planKind: String(row.plan_kind),
        planName: String(row.plan_name || ''),
        classCode: String(row.class_code || ''),
        matchTier1Pct: Number(row.match_tier1_pct ?? 100),
        matchTier1CapPct: Number(row.match_tier1_cap_pct ?? 3),
        matchTier2Pct: Number(row.match_tier2_pct ?? 50),
        matchTier2CapPct: Number(row.match_tier2_cap_pct ?? 2),
        employerPremiumCents: Number(row.employer_premium_cents || 0),
        wcRatePer100Cents: Number(row.wc_rate_per_100_cents || 0),
        wcExpModThousandths: Number(row.wc_exp_mod_thousandths ?? 1000),
        wcExcludeOtPremium: row.wc_exclude_ot_premium !== false,
        active: row.active !== false,
    };
}
function parsePlanInput(b) {
    const employeeId = String(b.employeeId || '').trim();
    const planKind = String(b.planKind || '').toLowerCase();
    const planName = String(b.planName || '').trim().slice(0, 120);
    const classCode = String(b.classCode || '').trim().slice(0, 32).toUpperCase();
    const matchTier1Pct = (0, payroll_store_1.num)(b.matchTier1Pct, 100);
    const matchTier1CapPct = (0, payroll_store_1.num)(b.matchTier1CapPct, 3);
    const matchTier2Pct = (0, payroll_store_1.num)(b.matchTier2Pct, 50);
    const matchTier2CapPct = (0, payroll_store_1.num)(b.matchTier2CapPct, 2);
    const employerPremiumCents = (0, payroll_store_1.money)(b.employerPremiumCents, 0);
    const wcRatePer100Cents = Math.round((0, payroll_store_1.num)(b.wcRatePer100, 0) * 100);
    const wcExpModThousandths = Math.round((0, payroll_store_1.num)(b.wcExpMod, 1) * 1000);
    const wcExcludeOtPremium = b.wcExcludeOtPremium !== false;
    const base = {
        employeeId, planKind, planName, classCode, matchTier1Pct, matchTier1CapPct, matchTier2Pct,
        matchTier2CapPct, employerPremiumCents, wcRatePer100Cents, wcExpModThousandths, wcExcludeOtPremium,
    };
    if (!employeeId)
        return { ...base, error: 'employee_required', message: 'Choose a W-2 employee.' };
    if (!payroll_employer_costs_1.EMPLOYER_PLAN_KINDS.includes(planKind))
        return { ...base, error: 'invalid_plan_kind', message: 'Use k401_match, benefit_premium, or workers_comp.' };
    if (planKind === 'k401_match' && (matchTier1Pct < 0 || matchTier1Pct > 200 || matchTier1CapPct < 0 || matchTier1CapPct > 100 || matchTier2Pct < 0 || matchTier2Pct > 200 || matchTier2CapPct < 0 || matchTier2CapPct > 100)) {
        return { ...base, error: 'invalid_match_formula', message: 'Match percentages and caps must be valid non-negative percentages.' };
    }
    if (planKind === 'benefit_premium' && employerPremiumCents <= 0) {
        return { ...base, error: 'invalid_premium', message: 'Employer benefit premium per pay period must be greater than $0.00.' };
    }
    if (planKind === 'workers_comp' && (wcRatePer100Cents <= 0 || wcRatePer100Cents > 10000 || wcExpModThousandths < 200 || wcExpModThousandths > 5000)) {
        return { ...base, error: 'invalid_wc_rate', message: 'Workers\' comp rate must be between $0.01 and $100.00 per $100 payroll, with experience mod between 0.200 and 5.000.' };
    }
    return base;
}
async function handleGetEmployerBenefits(ctx, req, res, sub) {
    const year = Math.max(2020, Math.min(2099, Math.round((0, payroll_store_1.num)(req.query.year, payroll_tax_tables_1.TAX_YEAR))));
    const planRows = (await ctx.pool.query(`SELECT p.*, (e.first_name || ' ' || e.last_name) AS employee_name
       FROM payroll_employer_benefit_plans p
       JOIN payroll_employees e ON e.employee_id = p.employee_id AND e.user_sub = p.user_sub
      WHERE p.user_sub = $1 AND p.active = true
      ORDER BY e.last_name, e.first_name, p.plan_kind, p.plan_name`, [sub])).rows;
    const lineRows = (await ctx.pool.query(`SELECT l.run_id, r.pay_date, l.employee_id, (e.first_name || ' ' || e.last_name) AS employee_name,
            l.gross_cents, l.deferral_cents, l.qualified_ot_cents
       FROM payroll_run_lines l
       JOIN payroll_runs r ON r.run_id = l.run_id AND r.user_sub = l.user_sub
       JOIN payroll_employees e ON e.employee_id = l.employee_id AND e.user_sub = l.user_sub
      WHERE l.user_sub = $1 AND r.status = '${payroll_store_1.RUN_PAID}' AND r.kind <> 'void'
        AND date_part('year', r.pay_date) = $2
      ORDER BY r.pay_date, e.last_name, e.first_name`, [sub, year])).rows;
    const paidLines = lineRows.map((r) => ({
        runId: String(r.run_id), payDate: String((0, payroll_store_1.normalizeDates)(r).pay_date), employeeId: String(r.employee_id),
        employeeName: String(r.employee_name || ''), grossCents: Number(r.gross_cents || 0),
        deferralCents: Number(r.deferral_cents || 0), otPremiumCents: Number(r.qualified_ot_cents || 0),
    }));
    res.json((0, payroll_employer_costs_1.buildEmployerBenefitsReport)(year, planRows.map(toPlan), paidLines));
}
async function handleSaveEmployerPlan(ctx, req, res, sub) {
    if (!(0, explicit_write_confirmation_1.hasExplicitWriteConfirmation)(req.body)) {
        res.status(428).json((0, explicit_write_confirmation_1.confirmationRequiredPayload)('employer-benefit-save', 'Saving an employer benefit, 401(k) match, or workers\' comp plan'));
        return;
    }
    const p = parsePlanInput((req.body ?? {}));
    if (p.error) {
        res.status(400).json({ error: p.error, message: p.message });
        return;
    }
    const emp = (await ctx.pool.query(`SELECT employee_id, first_name, last_name, worker_type FROM payroll_employees WHERE user_sub = $1 AND employee_id = $2`, [sub, p.employeeId])).rows[0];
    if (!emp) {
        res.status(404).json({ error: 'employee_not_found' });
        return;
    }
    if (String(emp.worker_type || 'w2') !== 'w2') {
        res.status(400).json({ error: 'contractor_not_eligible', message: 'Employer 401(k) match, benefit premiums, and workers\' comp apply to W-2 employees only, not 1099 contractors.' });
        return;
    }
    const defaultName = p.planKind === 'k401_match' ? '401(k) Employer Match' : p.planKind === 'workers_comp' ? `Workers' Comp ${p.classCode || ''}`.trim() : 'Employer Benefit Premium';
    const planName = p.planName || defaultName;
    const planId = crypto.randomUUID();
    await ctx.pool.query(`INSERT INTO payroll_employer_benefit_plans
      (plan_id, user_sub, employee_id, plan_kind, plan_name, class_code,
       match_tier1_pct, match_tier1_cap_pct, match_tier2_pct, match_tier2_cap_pct,
       employer_premium_cents, wc_rate_per_100_cents, wc_exp_mod_thousandths, wc_exclude_ot_premium, active)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,true)`, [planId, sub, p.employeeId, p.planKind, planName, p.classCode,
        p.matchTier1Pct, p.matchTier1CapPct, p.matchTier2Pct, p.matchTier2CapPct,
        p.employerPremiumCents, p.wcRatePer100Cents, p.wcExpModThousandths, p.wcExcludeOtPremium]);
    await (0, payroll_ledger_1.recordAudit)(ctx.pool, sub, 'employer_benefit_plan', planId, 'create', sub, null, { ...p, planName });
    res.status(201).json({ planId, employeeId: p.employeeId, planKind: p.planKind, planName });
}
async function handleDeleteEmployerPlan(ctx, req, res, sub) {
    if (!(0, explicit_write_confirmation_1.hasExplicitWriteConfirmation)(req.body)) {
        res.status(428).json((0, explicit_write_confirmation_1.confirmationRequiredPayload)('employer-benefit-delete', 'Removing an employer benefit, 401(k) match, or workers\' comp plan'));
        return;
    }
    const planId = String(req.params.planId || '').trim();
    const existing = (await ctx.pool.query(`SELECT * FROM payroll_employer_benefit_plans WHERE user_sub = $1 AND plan_id = $2`, [sub, planId])).rows[0];
    if (!existing) {
        res.status(404).json({ error: 'plan_not_found' });
        return;
    }
    await ctx.pool.query(`DELETE FROM payroll_employer_benefit_plans WHERE user_sub = $1 AND plan_id = $2`, [sub, planId]);
    await (0, payroll_ledger_1.recordAudit)(ctx.pool, sub, 'employer_benefit_plan', planId, 'delete', sub, existing, null);
    res.json({ planId, removed: true });
}
/**
 * @description Mount employer 401(k) match, benefit premium, and workers' comp routes on the Payroll router.
 * @param router Parent payroll Express router.
 * @param ctx App context (pool).
 * @param guard Caller auth + schema bootstrap wrapper.
 * @returns void
 */
function registerEmployerCostRoutes(router, ctx, guard) {
    router.get('/reports/employer-benefits', guard('employer-benefits.report', (req, res, sub) => handleGetEmployerBenefits(ctx, req, res, sub)));
    router.post('/employer-benefits/plans', guard('employer-benefits.save', (req, res, sub) => handleSaveEmployerPlan(ctx, req, res, sub)));
    router.delete('/employer-benefits/plans/:planId', guard('employer-benefits.delete', (req, res, sub) => handleDeleteEmployerPlan(ctx, req, res, sub)));
}
//# sourceMappingURL=payroll-routes-employer-costs.js.map