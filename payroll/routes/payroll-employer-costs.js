"use strict";
/**
 * Payroll Backlog Item 9 — Employer 401(k) Match, Employer Benefit Premiums,
 * and Workers' Compensation Class-Code Premium Engine.
 *
 * Pure deterministic integer-cent arithmetic; zero LLM involvement and zero
 * outbound transmission. Every figure comes from employer-configured plans
 * combined with paid payroll run lines.
 *
 * Primary-source citations:
 * - Safe Harbor 401(k) two-tier matching formula: 26 U.S.C. § 401(k)(12)(B)
 *   (basic match: 100% of elective deferrals up to 3% of compensation + 50% of
 *   elective deferrals between 3% and 5% of compensation; customizable tiers).
 * - Workers' compensation overtime-premium exclusion: NCCI Basic Manual Rule
 *   2-C-2 (remuneration excludes the half-time overtime premium above regular
 *   hourly wages unless the state/policy explicitly includes it).
 *
 *
 * @module payroll-employer-costs
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.EMPLOYER_PLAN_KINDS = void 0;
exports.computeEmployer401kMatch = computeEmployer401kMatch;
exports.computeWorkersCompPremium = computeWorkersCompPremium;
exports.buildEmployerBenefitsReport = buildEmployerBenefitsReport;
exports.EMPLOYER_PLAN_KINDS = ['k401_match', 'benefit_premium', 'workers_comp'];
/**
 * @description Compute employer 401(k) two-tier matching contribution for one paycheck.
 * @param grossCents Gross eligible compensation in cents.
 * @param deferralCents Employee elective deferral (401(k) + Roth) in cents.
 * @param plan Matching formula (tier 1 % up to tier 1 cap %, plus tier 2 % on next tier 2 cap %).
 * @returns Employer match in integer cents.
 */
function computeEmployer401kMatch(grossCents, deferralCents, plan) {
    const gross = Math.max(0, Math.round(grossCents));
    const deferral = Math.max(0, Math.round(deferralCents));
    if (gross <= 0 || deferral <= 0)
        return 0;
    const tier1Cap = (gross * Math.max(0, plan.matchTier1CapPct)) / 100;
    const tier2Cap = (gross * Math.max(0, plan.matchTier2CapPct)) / 100;
    const inTier1 = Math.min(deferral, tier1Cap);
    const inTier2 = Math.min(Math.max(0, deferral - tier1Cap), tier2Cap);
    const match = (inTier1 * Math.max(0, plan.matchTier1Pct)) / 100
        + (inTier2 * Math.max(0, plan.matchTier2Pct)) / 100;
    return Math.round(match);
}
/**
 * @description Compute workers' compensation remuneration and modified premium for one paycheck.
 * @param grossCents Gross wages in cents.
 * @param otPremiumCents Overtime half-time premium (qualified_ot_cents) in cents.
 * @param plan Workers' comp class rate (cents per $100), experience mod (thousandths), and OT exclusion flag.
 * @returns Subject remuneration and modified premium in integer cents.
 */
function computeWorkersCompPremium(grossCents, otPremiumCents, plan) {
    const gross = Math.max(0, Math.round(grossCents));
    const otPrem = Math.max(0, Math.round(otPremiumCents));
    const remunerationCents = plan.wcExcludeOtPremium ? Math.max(0, gross - otPrem) : gross;
    const rate = Math.max(0, Math.round(plan.wcRatePer100Cents));
    const mod = Math.max(0, Math.round(plan.wcExpModThousandths));
    const manualPremiumCents = Math.round((remunerationCents * rate) / 10000);
    const premiumCents = Math.round((manualPremiumCents * mod) / 1000);
    return { remunerationCents, manualPremiumCents, premiumCents };
}
function accumulateLineIntoMaps(line, empPlans, empMap, wcMap) {
    const row = empMap.get(line.employeeId) || {
        employeeId: line.employeeId, employeeName: line.employeeName, paychecksCount: 0,
        grossCents: 0, employeeDeferralCents: 0, k401MatchCents: 0, employerPremiumCents: 0,
        wcRemunerationCents: 0, workersCompCents: 0, totalEmployerBenefitsCents: 0,
    };
    row.paychecksCount += 1;
    row.grossCents += line.grossCents;
    row.employeeDeferralCents += line.deferralCents;
    for (const plan of empPlans) {
        if (plan.planKind === 'k401_match') {
            row.k401MatchCents += computeEmployer401kMatch(line.grossCents, line.deferralCents, plan);
        }
        else if (plan.planKind === 'benefit_premium') {
            row.employerPremiumCents += Math.max(0, Math.round(plan.employerPremiumCents));
        }
        else if (plan.planKind === 'workers_comp') {
            const wc = computeWorkersCompPremium(line.grossCents, line.otPremiumCents, plan);
            row.wcRemunerationCents += wc.remunerationCents;
            row.workersCompCents += wc.premiumCents;
            const key = `${plan.classCode || 'UNSET'}|${plan.wcRatePer100Cents}|${plan.wcExpModThousandths}`;
            const bucket = wcMap.get(key) || {
                classCode: plan.classCode || 'UNSET', planName: plan.planName || 'Workers comp',
                empIds: new Set(), remunerationCents: 0, ratePer100Cents: plan.wcRatePer100Cents,
                expMod: plan.wcExpModThousandths / 1000, premiumCents: 0,
            };
            bucket.empIds.add(line.employeeId);
            bucket.remunerationCents += wc.remunerationCents;
            bucket.premiumCents += wc.premiumCents;
            wcMap.set(key, bucket);
        }
    }
    row.totalEmployerBenefitsCents = row.k401MatchCents + row.employerPremiumCents + row.workersCompCents;
    empMap.set(line.employeeId, row);
}
/**
 * @description Build the annual employer benefits, 401(k) match, and workers' compensation report.
 * @param year Calendar tax year.
 * @param plans Employer benefit plans configured for this company.
 * @param paidLines Non-void paid pay-run lines in `year`.
 * @returns Deterministic per-employee and per-WC-class-code report (empty-and-correct on clean company).
 */
function buildEmployerBenefitsReport(year, plans, paidLines) {
    const activePlans = plans.filter((p) => p.active);
    const plansByEmp = new Map();
    for (const p of activePlans) {
        const list = plansByEmp.get(p.employeeId) || [];
        list.push(p);
        plansByEmp.set(p.employeeId, list);
    }
    const empMap = new Map();
    const wcMap = new Map();
    for (const line of paidLines) {
        const empPlans = plansByEmp.get(line.employeeId) || [];
        if (!empPlans.length)
            continue;
        accumulateLineIntoMaps(line, empPlans, empMap, wcMap);
    }
    const employees = [...empMap.values()].sort((a, b) => a.employeeName.localeCompare(b.employeeName));
    const workersCompByClass = [...wcMap.values()].map((b) => ({
        classCode: b.classCode, planName: b.planName, employeeCount: b.empIds.size,
        remunerationCents: b.remunerationCents, ratePer100Cents: b.ratePer100Cents, expMod: b.expMod, premiumCents: b.premiumCents,
    })).sort((a, b) => a.classCode.localeCompare(b.classCode));
    return {
        year, plans: activePlans, employees, workersCompByClass,
        summary: {
            planCount: activePlans.length,
            coveredEmployeeCount: new Set(activePlans.map((p) => p.employeeId)).size,
            totalK401MatchCents: employees.reduce((s, r) => s + r.k401MatchCents, 0),
            totalEmployerPremiumCents: employees.reduce((s, r) => s + r.employerPremiumCents, 0),
            totalWcRemunerationCents: employees.reduce((s, r) => s + r.wcRemunerationCents, 0),
            totalWorkersCompCents: employees.reduce((s, r) => s + r.workersCompCents, 0),
            totalEmployerBenefitsCents: employees.reduce((s, r) => s + r.totalEmployerBenefitsCents, 0),
        },
        basis: 'Employer 401(k) match (26 U.S.C. § 401(k)(12)(B) two-tier formula), employer benefit premiums, and NCCI Basic Manual Rule 2-C-2 workers\' compensation remuneration. Open Swarm produces this employer cost schedule; it remits no premiums or plan contributions.',
    };
}
//# sourceMappingURL=payroll-employer-costs.js.map