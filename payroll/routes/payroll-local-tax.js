"use strict";
/**
 * Local, county, city, state disability (SDI/TDI/DBL), and paid-leave (PFML/LTC)
 * employee withholding — primary-source verified 2026 tables, honest about coverage.
 *
 *
 * @module payroll-local-tax
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.LOCAL_TAX_RULES = void 0;
exports.parseJurisdictionList = parseJurisdictionList;
exports.computeLocalTaxes = computeLocalTaxes;
exports.localTaxCatalog = localTaxCatalog;
exports.filterLocalTaxCatalog = filterLocalTaxCatalog;
exports.localTaxCatalogToCsv = localTaxCatalogToCsv;
exports.localTaxCoverageSummary = localTaxCoverageSummary;
exports.localTaxSupport = localTaxSupport;
const payroll_local_tax_tables_1 = require("./payroll-local-tax-tables");
const payroll_local_tax_tables_b_1 = require("./payroll-local-tax-tables-b");
const payroll_local_tax_tables_in_1 = require("./payroll-local-tax-tables-in");
const payroll_local_tax_tables_mi_1 = require("./payroll-local-tax-tables-mi");
const payroll_local_tax_tables_more_1 = require("./payroll-local-tax-tables-more");
const payroll_local_tax_tables_more_b_1 = require("./payroll-local-tax-tables-more-b");
const payroll_local_tax_tables_more_c_1 = require("./payroll-local-tax-tables-more-c");
/** 415 primary-source verified 2026 local, county, city, transit, OPT, LST, CSF, SDI, and PFML withholding rules. */
exports.LOCAL_TAX_RULES = {
    ...payroll_local_tax_tables_1.LOCAL_TAX_RULES_A,
    ...payroll_local_tax_tables_b_1.LOCAL_TAX_RULES_B,
    ...payroll_local_tax_tables_in_1.LOCAL_TAX_RULES_IN,
    ...payroll_local_tax_tables_mi_1.LOCAL_TAX_RULES_MI,
    ...payroll_local_tax_tables_more_1.LOCAL_TAX_RULES_MORE,
    ...payroll_local_tax_tables_more_b_1.LOCAL_TAX_RULES_MORE_B,
    ...payroll_local_tax_tables_more_c_1.LOCAL_TAX_RULES_MORE_C,
};
/** Parse and normalize an employee's local/statutory jurisdiction code list (max 12). */
function parseJurisdictionList(raw) {
    let list = [];
    if (Array.isArray(raw))
        list = raw;
    else if (typeof raw === 'string') {
        const trimmed = raw.trim();
        if (!trimmed)
            return [];
        if (trimmed.startsWith('[')) {
            try {
                const parsed = JSON.parse(trimmed);
                if (Array.isArray(parsed))
                    list = parsed;
            }
            catch {
                list = [];
            }
        }
        else {
            list = trimmed.split(/[,;\s]+/);
        }
    }
    const seen = new Set();
    for (const item of list) {
        const code = String(item || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 32);
        if (code)
            seen.add(code);
        if (seen.size >= 12)
            break;
    }
    return [...seen];
}
function effectiveRuleRate(rule, payDate) {
    if (rule.midYearSwitch) {
        const dt = String(payDate || '2026-07-01');
        return dt < rule.midYearSwitch.effectiveDate ? rule.midYearSwitch.beforeRate : rule.midYearSwitch.afterRate;
    }
    return rule.rate ?? 0;
}
function progressiveAnnualCents(taxableAnnual, brackets) {
    if (!(taxableAnnual > 0))
        return 0;
    let prevTop = 0;
    for (const b of brackets) {
        if (taxableAnnual <= b.upToCents)
            return Math.round(b.baseTaxCents + (taxableAnnual - prevTop) * b.rate);
        prevTop = b.upToCents;
    }
    const last = brackets[brackets.length - 1];
    return Math.round(last.baseTaxCents + (taxableAnnual - prevTop) * last.rate);
}
function selectBrackets(rule, filingStatus) {
    if (rule.bracketsByStatus) {
        if (filingStatus === 'married')
            return rule.bracketsByStatus.married;
        if (filingStatus === 'hoh')
            return rule.bracketsByStatus.hoh ?? rule.bracketsByStatus.married;
        return rule.bracketsByStatus.single;
    }
    return rule.brackets ?? null;
}
function computeFicaStyle(rule, ficaBase, ytd, periods, rate) {
    let taxable = ficaBase;
    let capped = false;
    if (rule.wageBaseCents != null) {
        taxable = Math.min(ficaBase, Math.max(0, rule.wageBaseCents - ytd));
        if (taxable < ficaBase)
            capped = true;
    }
    let cents = Math.round(taxable * rate);
    if (rule.weeklyCapCents != null) {
        const periodCap = Math.round(rule.weeklyCapCents * (52 / periods));
        if (cents > periodCap) {
            cents = periodCap;
            capped = true;
        }
    }
    if (rule.annualMaxCents != null) {
        const priorApprox = Math.min(rule.annualMaxCents, Math.round(ytd * rate));
        const room = Math.max(0, rule.annualMaxCents - priorApprox);
        if (cents > room) {
            cents = room;
            capped = true;
        }
    }
    return { taxable, cents, capped };
}
function computeIncomeStyle(rule, input, incomeBase, periods, rate) {
    const annualGross = incomeBase * periods;
    if (rule.lowIncomeCutoffCents && annualGross < rule.lowIncomeCutoffCents)
        return 0;
    const stdDed = input.filingStatus === 'married' ? (rule.stdDedMarriedCents ?? 0) : (rule.stdDedSingleCents ?? 0);
    const ex = Math.max(0, Math.floor(input.allowances || 0)) * (rule.allowanceCents ?? 0);
    const taxableAnnual = Math.max(0, annualGross - stdDed - ex);
    const brackets = rule.kind === 'brackets_income' ? selectBrackets(rule, input.filingStatus) : null;
    const annualTax = brackets ? progressiveAnnualCents(taxableAnnual, brackets) : Math.round(taxableAnnual * rate);
    return Math.round(annualTax / periods);
}
function computeFixedRule(rule, ficaBase, periods) {
    if (!(ficaBase > 0))
        return { taxable: 0, cents: 0, capped: false };
    if (rule.kind === 'flat_weekly') {
        return { taxable: ficaBase, cents: Math.round((rule.weeklyFlatCents ?? 0) * (52 / periods)), capped: false };
    }
    if (rule.kind === 'flat_monthly') {
        const monthlyGross = Math.round(ficaBase * (periods / 12));
        if (rule.monthlyThresholdCents != null && monthlyGross < rule.monthlyThresholdCents)
            return { taxable: 0, cents: 0, capped: false };
        return { taxable: ficaBase, cents: Math.round((rule.monthlyFlatCents ?? 0) * (12 / periods)), capped: false };
    }
    const annualGross = ficaBase * periods;
    if (rule.lowIncomeCutoffCents != null && annualGross < rule.lowIncomeCutoffCents)
        return { taxable: 0, cents: 0, capped: false };
    return { taxable: ficaBase, cents: Math.round((rule.annualFlatCents ?? 0) / periods), capped: false };
}
function computeOneRule(rule, input) {
    const periods = Math.max(1, input.periodsPerYear || 26);
    const ficaBase = Math.max(0, Math.round(input.ficaPeriodCents || 0));
    const incomeBase = Math.max(0, Math.round(input.statePeriodCents || 0));
    const ytd = Math.max(0, Math.round(input.ytdWagesCents || 0));
    const rate = effectiveRuleRate(rule, input.payDate);
    let taxableWagesCents = ficaBase;
    let rawCents = 0;
    let capped = false;
    if (rule.kind === 'flat_fica') {
        const out = computeFicaStyle(rule, ficaBase, ytd, periods, rate);
        taxableWagesCents = out.taxable;
        rawCents = out.cents;
        capped = out.capped;
    }
    else if (rule.kind === 'flat_weekly' || rule.kind === 'flat_monthly' || rule.kind === 'flat_annual') {
        const out = computeFixedRule(rule, ficaBase, periods);
        taxableWagesCents = out.taxable;
        rawCents = out.cents;
        capped = out.capped;
    }
    else if (rule.kind === 'surcharge_state') {
        taxableWagesCents = Math.max(0, Math.round(input.stateWithholdingCents || 0));
        rawCents = Math.round(taxableWagesCents * rate);
    }
    else {
        taxableWagesCents = incomeBase;
        rawCents = computeIncomeStyle(rule, input, incomeBase, periods, rate);
    }
    const denom = rule.kind === 'surcharge_state' ? Math.max(incomeBase, 1) : Math.max(taxableWagesCents, 1);
    const effectiveRatePct = rawCents > 0 ? Math.round((rawCents / denom) * 10_000) / 100 : 0;
    return {
        code: rule.code, name: rule.name, state: rule.state, category: rule.category, supported: true,
        taxableWagesCents, cents: Math.max(0, rawCents), effectiveRatePct,
        wageBaseCents: rule.wageBaseCents ?? null, annualMaxCents: rule.annualMaxCents ?? null,
        capped, source: rule.source, note: rule.note,
    };
}
/** Compute all local/county/city/SDI/PFML withholdings for one employee check. */
function computeLocalTaxes(jurisdictions, input) {
    const codes = parseJurisdictionList(jurisdictions);
    const items = [];
    const warnings = [];
    const coveredStates = new Set();
    let totalCents = 0;
    for (const code of codes) {
        const rule = exports.LOCAL_TAX_RULES[code];
        if (!rule) {
            warnings.push(`Local/statutory jurisdiction "${code}" has no verified 2026 withholding table — $0.00 withheld. `
                + `Confirm and record local tax separately until ${code} is modelled.`);
            items.push({
                code, name: code, state: code.slice(0, 2), category: 'unmodelled', supported: false,
                taxableWagesCents: Math.max(0, Math.round(input.ficaPeriodCents || 0)), cents: 0,
                effectiveRatePct: 0, wageBaseCents: null, annualMaxCents: null, capped: false,
                source: '', note: `Unmodelled jurisdiction "${code}" — $0.00 withheld.`,
            });
            continue;
        }
        const line = computeOneRule(rule, input);
        items.push(line);
        totalCents += line.cents;
        if (rule.coversStateLocal)
            coveredStates.add(rule.state);
    }
    return { totalCents, items, warnings, coveredStates: [...coveredStates] };
}
/** Return sorted catalog of verified 2026 local, county, city, SDI, and PFML jurisdictions. */
function localTaxCatalog(payDate = '2026-07-01') {
    return Object.values(exports.LOCAL_TAX_RULES)
        .sort((a, b) => a.state.localeCompare(b.state) || a.code.localeCompare(b.code))
        .map((r) => ({
        code: r.code, name: r.name, state: r.state, category: r.category, kind: r.kind,
        ratePct: (r.kind === 'brackets_income' || r.kind === 'flat_weekly' || r.kind === 'flat_monthly' || r.kind === 'flat_annual')
            ? null : Math.round(effectiveRuleRate(r, payDate) * 1_000_000) / 10_000,
        wageBaseCents: r.wageBaseCents ?? null, annualMaxCents: r.annualMaxCents ?? null,
        source: r.source, note: r.note,
    }));
}
/** Filter verified local/SDI/PFML catalog rows by optional state, category, and free-text query. */
function filterLocalTaxCatalog(entries, filters = {}) {
    const st = String(filters.state || '').trim().toUpperCase();
    const cat = String(filters.category || '').trim().toLowerCase();
    const q = String(filters.q || '').trim().toLowerCase();
    return (entries || []).filter((j) => {
        if (st && j.state !== st)
            return false;
        if (cat && j.category !== cat)
            return false;
        if (!q)
            return true;
        return `${j.code} ${j.name} ${j.state} ${j.category} ${j.source} ${j.note}`.toLowerCase().includes(q);
    });
}
function csvCell(value) {
    const s = String(value ?? '');
    const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
    return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}
/** Render formula-safe RFC-4180 CSV for filtered local/SDI/PFML catalog rows. */
function localTaxCatalogToCsv(entries) {
    const header = 'code,name,state,category,rate_pct,wage_base,annual_max,primary_source';
    const rows = (entries || []).map((j) => [
        j.code, j.name, j.state, j.category,
        j.ratePct == null ? (j.kind === 'flat_weekly' ? 'flat_weekly' : j.kind === 'flat_monthly' ? 'flat_monthly' : j.kind === 'flat_annual' ? 'flat_annual' : 'progressive') : j.ratePct,
        j.wageBaseCents == null ? 'uncapped' : (j.wageBaseCents / 100).toFixed(2),
        j.annualMaxCents == null ? '' : (j.annualMaxCents / 100).toFixed(2),
        j.source || '',
    ].map(csvCell).join(','));
    return [header, ...rows].join('\r\n');
}
/** Summarize verified 2026 local/SDI/PFML coverage counts and complete-state badges. */
function localTaxCoverageSummary(entries) {
    const byState = {};
    let sdiPfmlCount = 0;
    let countyCount = 0;
    let cityCount = 0;
    for (const e of entries || []) {
        byState[e.state] = (byState[e.state] || 0) + 1;
        if (e.category === 'county')
            countyCount += 1;
        else if (e.category === 'city')
            cityCount += 1;
        else if (e.category === 'sdi' || e.category === 'pfml' || e.category === 'ltc')
            sdiPfmlCount += 1;
    }
    const completeStates = [];
    if ((byState.CO || 0) >= 5)
        completeStates.push('CO');
    if ((byState.DE || 0) >= 3)
        completeStates.push('DE');
    if ((byState.IN || 0) >= 92)
        completeStates.push('IN');
    if ((byState.MD || 0) >= 25)
        completeStates.push('MD');
    if ((byState.MI || 0) >= 48)
        completeStates.push('MI');
    if ((byState.MO || 0) >= 4)
        completeStates.push('MO');
    if ((byState.NY || 0) >= 5)
        completeStates.push('NY');
    if ((byState.WV || 0) >= 8)
        completeStates.push('WV');
    return { total: (entries || []).length, sdiPfmlCount, countyCount, cityCount, completeStates, byState };
}
/** Support metadata for a single local/statutory jurisdiction code. */
function localTaxSupport(code) {
    const c = String(code || '').trim().toUpperCase();
    const r = exports.LOCAL_TAX_RULES[c];
    if (!r)
        return { code: c, supported: false, note: `Jurisdiction "${c}" is not yet modelled; $0.00 withheld with warning.`, source: '' };
    return { code: r.code, name: r.name, state: r.state, category: r.category, supported: true, note: r.note, source: r.source };
}
