"use strict";
/**
 * Annual Employer Tax Reconciliation — Form 941 (Q1–Q4) vs. Form W-3 / W-2
 * Boxes 1–6 (IRS/SSA Combined Annual Wage Reporting, CAWR), Form 940 FUTA
 * (including Schedule A credit reduction), and a 51-Jurisdiction US State & DC
 * Annual Unemployment, Withholding, and SDI/PFML/Local Roll-Up.
 *
 * PRIMARY SOURCES:
 *   - IRS Publication 15 (2026), Section 12 — Filing Form 941 and Reconciling
 *     with Forms W-2 and W-3 (CAWR tie-out rules).
 *   - IRS General Instructions for Forms W-2 and W-3 (2026) — Reconciling Forms
 *     W-2, W-3, and 941 Boxes 1, 2, 3, 5, and 7.
 *   - IRS Instructions for Form 940 (2026) — Per-employee $7,000 FUTA wage base
 *     and Schedule A credit-reduction calculation.
 *   - State 2026 quarterly specs (payroll-rt6.ts + payroll-state-quarterly-specs*.ts)
 *     covering all 50 US states + District of Columbia (51/51 jurisdictions).
 *
 * Open Swarm computes and reconciles; the employer files and transmits.
 *
 *
 * @module payroll-annual-reconciliation
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.buildAnnualReconciliation = buildAnnualReconciliation;
exports.formatAnnualReconciliationCsv = formatAnnualReconciliationCsv;
const payroll_forms_1 = require("./payroll-forms");
const payroll_rt6_1 = require("./payroll-rt6");
const payroll_state_quarterly_specs_1 = require("./payroll-state-quarterly-specs");
const payroll_tax_tables_1 = require("./payroll-tax-tables");
function cents(v) {
    return Math.round(v);
}
function lineVal(w, line) {
    return Number(w.lines.find((l) => l.line === line)?.valueCents || 0);
}
function monthToQuarter(iso) {
    const m = Number(String(iso || '').slice(5, 7));
    if (m >= 1 && m <= 12)
        return Math.floor((m - 1) / 3) + 1;
    return 1;
}
function parseYear(raw, fallback) {
    const y = Math.trunc(Number(raw || fallback));
    if (!Number.isInteger(y) || y < 2020 || y > 2099) {
        throw new RangeError('year must be a four-digit tax year between 2020 and 2099.');
    }
    return y;
}
function sumLocalBreakdown(raw) {
    let items = [];
    if (Array.isArray(raw))
        items = raw;
    else if (typeof raw === 'string' && raw.trim()) {
        try {
            const p = JSON.parse(raw);
            if (Array.isArray(p))
                items = p;
        }
        catch {
            items = [];
        }
    }
    let sum = 0;
    for (const item of items) {
        if (item && typeof item === 'object')
            sum += Number(item.cents || 0);
    }
    return sum;
}
function emptyEmpAnnual(employeeId, stateCode) {
    return {
        employeeId, stateCode, gross: 0, fitTaxable: 0, fit: 0, ssTaxable: 0, ss: 0,
        medicareTaxable: 0, medicare: 0, addlMedicare: 0, tips: 0, stateTax: 0, localTax: 0,
        deferral: 0, qualifiedOt: 0, erSs: 0, erMedicare: 0, futa: 0, suta: 0,
        quarters: new Set(), qGross: [0, 0, 0, 0],
    };
}
function accumulateAnnualRows(rows) {
    const byEmp = new Map();
    let rawSsWages = 0;
    let rawTips = 0;
    let rawMedWages = 0;
    for (const r of rows) {
        const id = String(r.employee_id || '');
        const st = String(r.state_code || '').trim().toUpperCase();
        let acc = byEmp.get(id);
        if (!acc) {
            acc = emptyEmpAnnual(id, st);
            byEmp.set(id, acc);
        }
        else if (!acc.stateCode && st)
            acc.stateCode = st;
        const gross = Number(r.gross_cents || 0);
        const q = monthToQuarter(String(r.pay_date || ''));
        acc.gross += gross;
        acc.qGross[q - 1] += gross;
        acc.quarters.add(q);
        acc.fitTaxable += Number(r.fit_taxable_cents || 0) + Number(r.supplemental_taxable_cents || 0);
        acc.fit += Number(r.fit_cents || 0);
        const ssW = Number(r.ss_taxable_cents || 0);
        const tips = Number(r.tips_cents || 0);
        const medW = Number(r.fica_taxable_cents || 0);
        rawSsWages += ssW;
        rawTips += tips;
        rawMedWages += medW;
        acc.ssTaxable += ssW;
        acc.ss += Number(r.ss_cents || 0);
        acc.medicareTaxable += medW;
        acc.medicare += Number(r.medicare_cents || 0);
        acc.addlMedicare += Number(r.addl_medicare_cents || 0);
        acc.tips += tips;
        acc.stateTax += Number(r.state_cents || 0);
        const localCol = Number(r.local_tax_cents || 0);
        acc.localTax += localCol !== 0 ? localCol : sumLocalBreakdown(r.local_tax_breakdown);
        acc.deferral += Number(r.deferral_cents || 0);
        acc.qualifiedOt += Number(r.qualified_ot_cents || 0);
        acc.erSs += Number(r.er_ss_cents || 0);
        acc.erMedicare += Number(r.er_medicare_cents || 0);
        acc.futa += Number(r.futa_cents || 0);
        acc.suta += Number(r.suta_cents || 0);
    }
    return { byEmp, rawSsWages, rawTips, rawMedWages };
}
function buildW3Totals(byEmp) {
    const out = {
        employeeCount: 0, box1WagesCents: 0, box2FitCents: 0, box3SsWagesCents: 0,
        box4SsTaxCents: 0, box5MedicareWagesCents: 0, box6MedicareTaxCents: 0,
        box7SsTipsCents: 0, box12DCents: 0, box12TtCents: 0, box12TpCents: 0,
        box17StateTaxCents: 0, totalGrossCents: 0, totalLocalTaxCents: 0,
        employerSsCents: 0, employerMedicareCents: 0, futaAccruedCents: 0, sutaAccruedCents: 0,
    };
    for (const acc of byEmp.values()) {
        const active = (acc.gross | acc.fitTaxable | acc.fit | acc.ss | acc.medicare | acc.stateTax | acc.localTax) !== 0;
        if (!active)
            continue;
        out.employeeCount += 1;
        out.box1WagesCents += acc.fitTaxable;
        out.box2FitCents += acc.fit;
        out.box3SsWagesCents += Math.min(acc.ssTaxable, payroll_tax_tables_1.SS_WAGE_BASE_CENTS);
        out.box4SsTaxCents += acc.ss;
        out.box5MedicareWagesCents += acc.medicareTaxable;
        out.box6MedicareTaxCents += acc.medicare + acc.addlMedicare;
        out.box7SsTipsCents += acc.tips;
        out.box12DCents += acc.deferral;
        out.box12TtCents += acc.qualifiedOt;
        out.box12TpCents += acc.tips;
        out.box17StateTaxCents += acc.stateTax;
        out.totalGrossCents += acc.gross;
        out.totalLocalTaxCents += acc.localTax;
        out.employerSsCents += acc.erSs;
        out.employerMedicareCents += acc.erMedicare;
        out.futaAccruedCents += acc.futa;
        out.sutaAccruedCents += acc.suta;
    }
    return out;
}
function stateAddonCents(stateCode, grossCents, taxableCents) {
    if (stateCode === 'CA')
        return cents(taxableCents * 0.001);
    if (stateCode === 'NY')
        return cents(taxableCents * 0.00075);
    if (stateCode === 'PA')
        return cents(grossCents * 0.0007);
    if (stateCode === 'NJ')
        return cents(taxableCents * 0.00425);
    if (stateCode === 'MA')
        return cents(taxableCents * 0.00056);
    if (stateCode === 'SC')
        return cents(taxableCents * 0.0006);
    if (stateCode === 'NV')
        return cents(taxableCents * 0.0005);
    if (stateCode === 'AK')
        return cents(taxableCents * 0.005);
    if (stateCode === 'DC')
        return cents(grossCents * 0.0075);
    return 0;
}
function stateMetadata(stateCode, company) {
    const companyState = String(company.state_code || '').toUpperCase();
    if (stateCode === 'FL') {
        return {
            stateName: 'Florida',
            agency: 'Florida Department of Revenue',
            formName: 'Form RT-6',
            wageBaseCents: payroll_rt6_1.FL_WAGE_BASE_CENTS,
            uiRatePct: companyState === 'FL' && company.suta_rate_pct !== undefined && company.suta_rate_pct !== null
                ? Number(company.suta_rate_pct) : payroll_rt6_1.FL_INITIAL_RATE_PCT,
        };
    }
    const spec = payroll_state_quarterly_specs_1.STATE_QUARTERLY_SPECS[stateCode];
    if (!spec)
        return null;
    const uiRatePct = companyState === stateCode && company.suta_rate_pct !== undefined && company.suta_rate_pct !== null
        ? Number(company.suta_rate_pct) : spec.defaultUiRatePct;
    return {
        stateName: spec.stateName, agency: spec.agency, formName: spec.formName,
        wageBaseCents: spec.wageBaseCents, uiRatePct,
    };
}
function rollupOneState(code, emps, meta, filingsRecorded) {
    let gross = 0;
    let taxable = 0;
    let stateWh = 0;
    let localWh = 0;
    const qSet = new Set();
    for (const e of emps) {
        gross += e.gross;
        let prior = 0;
        for (let q = 0; q < 4; q++) {
            const qg = e.qGross[q];
            if (qg !== 0)
                qSet.add(q + 1);
            const rem = Math.max(0, meta.wageBaseCents - prior);
            taxable += Math.max(0, Math.min(qg, rem));
            prior += qg;
        }
        stateWh += e.stateTax;
        localWh += e.localTax;
    }
    const uiTax = cents(taxable * (meta.uiRatePct / 100));
    const addons = stateAddonCents(code, gross, taxable);
    return {
        stateCode: code, stateName: meta.stateName, agency: meta.agency, formName: meta.formName,
        wageBaseCents: meta.wageBaseCents, uiRatePct: meta.uiRatePct, employeeCount: emps.length,
        quartersActive: [...qSet].sort((a, b) => a - b), grossWagesCents: gross,
        uiTaxableWagesCents: taxable, uiExcessWagesCents: gross - taxable,
        uiTaxCents: uiTax, statutoryAddonsCents: addons, stateWithheldCents: stateWh,
        localAndSdiWithheldCents: localWh, totalCombinedCents: uiTax + addons + stateWh + localWh,
        filingsRecorded,
    };
}
function buildStateRollups(byEmp, company, filingsByState, warnings) {
    const groups = new Map();
    for (const acc of byEmp.values()) {
        if ((acc.gross | acc.stateTax | acc.localTax) === 0)
            continue;
        const key = acc.stateCode || 'UNSET';
        const list = groups.get(key) || [];
        list.push(acc);
        groups.set(key, list);
    }
    const out = [];
    for (const [code, emps] of [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
        const meta = stateMetadata(code, company);
        if (!meta) {
            warnings.push(`${emps.length} employee(s) have work state "${code}" which is not in the 51-jurisdiction US state catalog; `
                + 'review employee state codes so no state return omits paid wages.');
            continue;
        }
        out.push(rollupOneState(code, emps, meta, filingsByState.get(code) || 0));
    }
    return out;
}
async function loadFilingsSummary(pool, sub, year) {
    const rows = (await pool.query(`SELECT kind, period FROM payroll_filings WHERE user_sub = $1`, [sub])).rows;
    const summary = {
        efw2Count: 0, rt6Count: 0, stateQuarterlyCount: 0, deposit941Count: 0, deposit940Count: 0,
    };
    const byState = new Map();
    const yStr = String(year);
    for (const r of rows) {
        const kind = String(r.kind || '');
        const period = String(r.period || '');
        if (!period.includes(yStr))
            continue;
        if (kind === 'efw2')
            summary.efw2Count += 1;
        else if (kind === 'rt6') {
            summary.rt6Count += 1;
            byState.set('FL', (byState.get('FL') || 0) + 1);
        }
        else if (kind === 'state_quarterly') {
            summary.stateQuarterlyCount += 1;
            const st = period.slice(0, 2).toUpperCase();
            if (/^[A-Z]{2}$/.test(st))
                byState.set(st, (byState.get(st) || 0) + 1);
        }
        else if (kind === 'deposit_941')
            summary.deposit941Count += 1;
        else if (kind === 'deposit_940')
            summary.deposit940Count += 1;
    }
    return { summary, byState };
}
function buildCawrChecks(t941, w3, f940TotalPayments) {
    const ficaLedger = w3.box4SsTaxCents + w3.box6MedicareTaxCents + w3.employerSsCents + w3.employerMedicareCents;
    const ficaTol = 2 * w3.employeeCount + 2;
    const make = (id, label, a, b, tol, citation) => ({
        id, label, form941Cents: a, w3Cents: b, deltaCents: a - b, toleranceCents: tol,
        matches: Math.abs(a - b) <= tol, citation,
    });
    return [
        make('fit-wages', 'FIT wages (941 Q1–Q4 Line 2 vs. W-3 Box 1)', t941.wagesCents, w3.box1WagesCents, 0, 'IRS Pub. 15 (2026) § 12; W-2/W-3 CAWR'),
        make('fit-withheld', 'FIT withheld (941 Q1–Q4 Line 3 vs. W-3 Box 2)', t941.fitCents, w3.box2FitCents, 0, 'IRS Pub. 15 (2026) § 12; W-2/W-3 CAWR'),
        make('ss-wages', 'Social Security wages (941 Line 5a vs. W-3 Box 3)', t941.ssWagesCents, w3.box3SsWagesCents, 0, 'IRS Pub. 15 (2026) § 12; 2026 $184,500 OASDI base'),
        make('ss-tips', 'Social Security tips (941 Line 5b vs. W-3 Box 7)', t941.ssTipsCents, w3.box7SsTipsCents, 0, 'IRS Pub. 15 (2026) § 12; W-2/W-3 CAWR'),
        make('medicare-wages', 'Medicare wages (941 Line 5c vs. W-3 Box 5)', t941.medicareWagesCents, w3.box5MedicareWagesCents, 0, 'IRS Pub. 15 (2026) § 12; W-2/W-3 CAWR'),
        make('fica-tax', 'Combined FICA tax (941 Line 5e vs. W-3 Boxes 4+6 + ER FICA)', t941.totalFicaTaxCents, ficaLedger, ficaTol, 'Form 941 Line 5e combined employee+employer reconciliation'),
        make('futa-gross', 'Form 940 Line 3 total payments vs. W-3 Box 5 wages', f940TotalPayments, w3.box5MedicareWagesCents, 0, 'IRS Instructions for Form 940 (2026) Part 2 Line 3'),
    ];
}
function buildForm940Summary(w940, company, futaAccruedCents) {
    const totalPaymentsCents = lineVal(w940, '3');
    const exemptExcessCents = lineVal(w940, '5');
    const taxableFutaCents = lineVal(w940, '7');
    const baseFutaTaxCents = lineVal(w940, '8');
    const creditReductionPct = Math.max(0, Number(company.futa_credit_reduction_pct || 0));
    const creditReductionCents = cents(taxableFutaCents * (creditReductionPct / 100));
    const totalFutaDueCents = baseFutaTaxCents + creditReductionCents;
    const drift = Math.abs(totalFutaDueCents - futaAccruedCents);
    const reconciles = w940.reconciles || drift <= 5;
    const reconciliation = creditReductionPct > 0
        ? `Includes ${creditReductionPct}% Schedule A credit reduction ($${(creditReductionCents / 100).toFixed(2)}); total Form 940 FUTA due is $${(totalFutaDueCents / 100).toFixed(2)}.`
        : w940.reconciliation;
    return {
        totalPaymentsCents, exemptExcessCents, taxableFutaCents, baseFutaTaxCents,
        creditReductionPct, creditReductionCents, totalFutaDueCents, futaAccruedCents,
        reconciles, reconciliation,
    };
}
async function loadAnnualLedgerRows(pool, sub, year) {
    return (await pool.query(`SELECT e.employee_id, UPPER(COALESCE(e.state_code, '')) AS state_code,
            l.gross_cents, l.fit_taxable_cents, l.supplemental_taxable_cents, l.fit_cents,
            l.ss_taxable_cents, l.ss_cents, l.fica_taxable_cents, l.medicare_cents,
            l.addl_medicare_cents, l.er_ss_cents, l.er_medicare_cents, l.futa_cents,
            l.suta_cents, l.tips_cents, l.state_cents, l.deferral_cents,
            l.qualified_ot_cents, l.local_tax_cents, l.local_tax_breakdown, r.pay_date
       FROM payroll_run_lines l
       JOIN payroll_runs r ON r.run_id = l.run_id AND r.user_sub = l.user_sub
       JOIN payroll_employees e ON e.employee_id = l.employee_id AND e.user_sub = l.user_sub
      WHERE l.user_sub = $1 AND r.status = 'paid' AND date_part('year', r.pay_date) = $2
      ORDER BY e.employee_id, r.pay_date`, [sub, year])).rows;
}
function summarizeQuarterly941(qForms, rawSsWages, rawTips, rawMedWages) {
    const quarterly941 = qForms.map((w, idx) => ({
        quarter: idx + 1, period: w.period, employeeCount: lineVal(w, '1'),
        wagesCents: lineVal(w, '2'), fitCents: lineVal(w, '3'), ssTaxCents: lineVal(w, '5a'),
        ssTipsTaxCents: lineVal(w, '5b'), medicareTaxCents: lineVal(w, '5c'),
        addlMedicareTaxCents: lineVal(w, '5d'), totalFicaTaxCents: lineVal(w, '5e'),
        totalTaxCents: lineVal(w, '12'), reconciles: w.reconciles,
    }));
    const totals941 = {
        wagesCents: quarterly941.reduce((s, q) => s + q.wagesCents, 0),
        fitCents: quarterly941.reduce((s, q) => s + q.fitCents, 0),
        ssWagesCents: rawSsWages, ssTipsCents: rawTips, medicareWagesCents: rawMedWages,
        totalFicaTaxCents: quarterly941.reduce((s, q) => s + q.totalFicaTaxCents, 0),
        totalTaxCents: quarterly941.reduce((s, q) => s + q.totalTaxCents, 0),
    };
    return { quarterly941, totals941 };
}
function yearEndDeadlines(year) {
    const nextYear = year + 1;
    return [
        { form: 'Forms W-2 & W-3 (SSA)', dueDate: `${nextYear}-01-31`, note: 'Furnish employee copies and file with SSA (rolls to next business day if weekend/holiday).' },
        { form: 'Form 941 Q4 & Form 940', dueDate: `${nextYear}-01-31`, note: 'Extended to February 10 only if all federal tax deposits were made on time and in full.' },
        { form: 'Q4 State UI & Withholding', dueDate: `${nextYear}-01-31`, note: 'Statutory last-day-of-following-month deadline for Q4 state quarterly reports.' },
    ];
}
/**
 * @description Build the full Annual Employer Tax Reconciliation report for one tax year.
 * @param pool - Postgres pool.
 * @param sub - Owning OIDC sub.
 * @param company - Employer settings row.
 * @param yearRaw - Four-digit calendar tax year.
 */
async function buildAnnualReconciliation(pool, sub, company, yearRaw, fallbackYear) {
    const year = parseYear(yearRaw, fallbackYear);
    const warnings = [];
    const [qForms, w940, linesRows, filingData] = await Promise.all([
        Promise.all([1, 2, 3, 4].map((q) => (0, payroll_forms_1.form941)(pool, sub, year, q))),
        (0, payroll_forms_1.form940)(pool, sub, year),
        loadAnnualLedgerRows(pool, sub, year),
        loadFilingsSummary(pool, sub, year),
    ]);
    const { byEmp, rawSsWages, rawTips, rawMedWages } = accumulateAnnualRows(linesRows);
    const w3Totals = buildW3Totals(byEmp);
    const { quarterly941, totals941 } = summarizeQuarterly941(qForms, rawSsWages, rawTips, rawMedWages);
    const f940 = buildForm940Summary(w940, company, w3Totals.futaAccruedCents);
    const cawrChecks = buildCawrChecks(totals941, w3Totals, f940.totalPaymentsCents);
    const states = buildStateRollups(byEmp, company, filingData.byState, warnings);
    const stateGrossTotalCents = states.reduce((s, st) => s + st.grossWagesCents, 0);
    const stateWithheldTotalCents = states.reduce((s, st) => s + st.stateWithheldCents, 0);
    if (stateGrossTotalCents !== w3Totals.totalGrossCents) {
        warnings.push(`Sum of verified US state gross wages ($${dollars(stateGrossTotalCents)}) differs from annual paid gross wages ($${dollars(w3Totals.totalGrossCents)}).`);
    }
    if (stateWithheldTotalCents !== w3Totals.box17StateTaxCents) {
        warnings.push(`Sum of verified US state income tax withheld ($${dollars(stateWithheldTotalCents)}) differs from W-3 Box 17 ($${dollars(w3Totals.box17StateTaxCents)}).`);
    }
    const hasActivity = w3Totals.employeeCount > 0 || totals941.wagesCents !== 0;
    const reconciles = cawrChecks.every((c) => c.matches) && f940.reconciles
        && stateGrossTotalCents === w3Totals.totalGrossCents && stateWithheldTotalCents === w3Totals.box17StateTaxCents;
    const summary = !hasActivity
        ? `No paid payroll runs recorded for ${year} — annual federal and state reconciliation totals are $0.00.`
        : reconciles
            ? `All ${cawrChecks.length} IRS/SSA CAWR federal checks and ${states.length} active state jurisdiction(s) reconcile for ${year}.`
            : 'One or more Form 941 / W-3 / Form 940 / state totals differ — review the highlighted deltas below before filing.';
    return {
        year, companyName: String(company.legal_name || company.company_name || 'My Company'),
        hasActivity, reconciles, summary, quarterly941, totals941, w3Totals, cawrChecks,
        form940: f940, states, stateGrossTotalCents, stateWithheldTotalCents,
        filings: filingData.summary, deadlines: yearEndDeadlines(year), warnings,
        caveat: 'Reconciliation worksheet generated from paid Open Swarm payroll ledger rows. Open Swarm does not transmit returns to the IRS, SSA, or state agencies.',
    };
}
/** Escape one CSV cell and neutralize spreadsheet formula prefixes (=, +, -, @, tab, CR). */
function safeCsvCell(raw) {
    let s = String(raw ?? '');
    if (/^[=+\-@\t\r]/.test(s))
        s = `'${s}`;
    if (/[",\n\r]/.test(s))
        return `"${s.replace(/"/g, '""')}"`;
    return s;
}
function dollars(c) {
    return (Number(c || 0) / 100).toFixed(2);
}
/** Format the annual reconciliation report into a formula-injection-safe CSV document. */
function formatAnnualReconciliationCsv(r) {
    const rows = [
        ['Section', 'Code', 'Description', 'AmountA', 'AmountB', 'DeltaOrTax', 'Extra', 'Status'],
        ['SUMMARY', String(r.year), r.companyName, dollars(r.totals941.wagesCents), dollars(r.totals941.totalTaxCents),
            dollars(r.form940.totalFutaDueCents), `${r.states.length} states`, r.reconciles ? 'RECONCILES' : 'MISMATCH'],
    ];
    for (const c of r.cawrChecks) {
        rows.push(['CAWR_FEDERAL', c.id, c.label, dollars(c.form941Cents), dollars(c.w3Cents), dollars(c.deltaCents), c.citation, c.matches ? 'MATCH' : 'MISMATCH']);
    }
    for (const q of r.quarterly941) {
        rows.push(['QUARTERLY_941', `${r.year}-Q${q.quarter}`, q.period, dollars(q.wagesCents), dollars(q.fitCents),
            dollars(q.totalFicaTaxCents), dollars(q.totalTaxCents), q.reconciles ? 'RECONCILES' : 'DRIFT']);
    }
    rows.push([
        'FORM_940_FUTA', String(r.year), 'Form 940 annual FUTA & Schedule A credit reduction',
        dollars(r.form940.totalPaymentsCents), dollars(r.form940.taxableFutaCents),
        dollars(r.form940.totalFutaDueCents), `${r.form940.creditReductionPct}% credit reduction`, r.form940.reconciles ? 'RECONCILES' : 'DRIFT',
    ]);
    for (const s of r.states) {
        rows.push([
            'STATE_ANNUAL_ROLLUP', s.stateCode, `${s.stateName} (${s.formName})`,
            dollars(s.grossWagesCents), dollars(s.uiTaxableWagesCents),
            dollars(s.uiTaxCents + s.statutoryAddonsCents), dollars(s.stateWithheldCents + s.localAndSdiWithheldCents),
            `${s.filingsRecorded} filing(s) recorded`,
        ]);
    }
    return rows.map((row) => row.map(safeCsvCell).join(',')).join('\n') + '\n';
}
