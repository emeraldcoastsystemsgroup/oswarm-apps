"use strict";
/**
 * Verified 2026 state income-tax withholding rules (Part C: AL, CT, HI, IN, MA, MD, OR).
 *
 * Completes all 50 US states + DC (51 verified jurisdictions). Every entry cites the
 * official 2026 state revenue publication or USDA NFC payroll formula; mandatory county
 * local taxes in IN and MD surface explicit non-silent localTaxWarning notices.
 *
 *
 * @module payroll-state-tax-tables-c
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.STATE_RULES_C = void 0;
exports.computeCustomStateAnnualTax = computeCustomStateAnnualTax;
function bracketSum(taxableCents, brackets) {
    if (!(taxableCents > 0))
        return 0;
    let tax = 0;
    let prev = 0;
    for (const b of brackets) {
        if (taxableCents <= b.upToCents) {
            if (b.baseTaxCents !== undefined)
                return b.baseTaxCents + Math.max(0, taxableCents - prev) * b.rate;
            return tax + Math.max(0, taxableCents - prev) * b.rate;
        }
        tax += (b.upToCents - prev) * b.rate;
        prev = b.upToCents;
    }
    return tax;
}
const AL_SINGLE = [
    { upToCents: 50_000, rate: 0.02 },
    { upToCents: 300_000, rate: 0.04 },
    { upToCents: Infinity, rate: 0.05 },
];
const AL_MARRIED = [
    { upToCents: 100_000, rate: 0.02 },
    { upToCents: 600_000, rate: 0.04 },
    { upToCents: Infinity, rate: 0.05 },
];
/** Alabama ALDOR 2026 formula: stepped std ded, federal tax subtraction, tiered dep exemptions, 2%/4%/5%. */
function computeAlAnnualTax(annualGross, annualFed, allowances, w4) {
    const status = (w4.filingStatus === 'married' && w4.step2) ? 'single' : w4.filingStatus;
    const steps = annualGross <= 2_599_900 ? 0 : Math.min(20, Math.floor((annualGross - 2_600_000) / 50_000) + 1);
    const stdDed = status === 'married'
        ? Math.max(500_000, 850_000 - steps * 17_500)
        : status === 'hoh'
            ? Math.max(250_000, 520_000 - steps * 13_500)
            : Math.max(250_000, 300_000 - steps * 2_500);
    const personalEx = status === 'single' ? 150_000 : 300_000;
    const depPer = annualGross <= 5_000_000 ? 100_000 : annualGross <= 10_000_000 ? 50_000 : 30_000;
    const taxable = Math.max(0, annualGross - annualFed - stdDed - personalEx - depPer * allowances);
    return bracketSum(taxable, status === 'married' ? AL_MARRIED : AL_SINGLE);
}
const CT_BRACKETS = {
    single: [
        { upToCents: 1_000_000, rate: 0.020, baseTaxCents: 0 },
        { upToCents: 5_000_000, rate: 0.045, baseTaxCents: 20_000 },
        { upToCents: 10_000_000, rate: 0.055, baseTaxCents: 200_000 },
        { upToCents: 20_000_000, rate: 0.060, baseTaxCents: 475_000 },
        { upToCents: 25_000_000, rate: 0.065, baseTaxCents: 1_075_000 },
        { upToCents: 50_000_000, rate: 0.069, baseTaxCents: 1_400_000 },
        { upToCents: Infinity, rate: 0.0699, baseTaxCents: 3_125_000 },
    ],
    hoh: [
        { upToCents: 1_600_000, rate: 0.020, baseTaxCents: 0 },
        { upToCents: 8_000_000, rate: 0.045, baseTaxCents: 32_000 },
        { upToCents: 16_000_000, rate: 0.055, baseTaxCents: 320_000 },
        { upToCents: 32_000_000, rate: 0.060, baseTaxCents: 760_000 },
        { upToCents: 40_000_000, rate: 0.065, baseTaxCents: 1_720_000 },
        { upToCents: 80_000_000, rate: 0.069, baseTaxCents: 2_240_000 },
        { upToCents: Infinity, rate: 0.0699, baseTaxCents: 5_000_000 },
    ],
    married: [
        { upToCents: 2_000_000, rate: 0.020, baseTaxCents: 0 },
        { upToCents: 10_000_000, rate: 0.045, baseTaxCents: 40_000 },
        { upToCents: 20_000_000, rate: 0.055, baseTaxCents: 400_000 },
        { upToCents: 40_000_000, rate: 0.060, baseTaxCents: 950_000 },
        { upToCents: 50_000_000, rate: 0.065, baseTaxCents: 2_150_000 },
        { upToCents: 100_000_000, rate: 0.069, baseTaxCents: 2_800_000 },
        { upToCents: Infinity, rate: 0.0699, baseTaxCents: 6_250_000 },
    ],
};
/** Connecticut DRS TPG-211 (2026) Tables A–E: exemption, initial tax, 2% add-back, recapture, credit. */
function computeCtAnnualTax(annualGross, w4) {
    const status = (w4.filingStatus === 'married' && w4.step2) ? 'single' : w4.filingStatus;
    const exCfg = status === 'married' ? [2_400_000, 4_800_000] : status === 'hoh' ? [1_900_000, 3_800_000] : [1_500_000, 3_000_000];
    const exDrop = annualGross > exCfg[1] ? Math.ceil((annualGross - exCfg[1]) / 100_000) * 100_000 : 0;
    const taxable = Math.max(0, annualGross - Math.max(0, exCfg[0] - exDrop));
    if (!(taxable > 0))
        return 0;
    const initTax = bracketSum(taxable, CT_BRACKETS[status]);
    const cCfg = status === 'married'
        ? [10_050_000, 500_000, 5_000, 50_000] : status === 'hoh'
        ? [7_850_000, 400_000, 4_000, 40_000] : [5_650_000, 500_000, 2_500, 25_000];
    const addBack = annualGross > cCfg[0] ? Math.min(cCfg[3], Math.ceil((annualGross - cCfg[0]) / cCfg[1]) * cCfg[2]) : 0;
    const dCfg = status === 'married'
        ? [40_000_000, 1_000_000, 18_000, 540_000] : status === 'hoh'
        ? [32_000_000, 800_000, 14_000, 420_000] : [20_000_000, 500_000, 9_000, 270_000];
    const recapture = annualGross > dCfg[0] ? Math.min(dCfg[3], Math.ceil((annualGross - dCfg[0]) / dCfg[1]) * dCfg[2]) : 0;
    const creditEnd = status === 'married' ? 9_600_000 : status === 'hoh' ? 7_850_000 : 6_450_000;
    const creditStart = status === 'married' ? 3_000_000 : status === 'hoh' ? 2_400_000 : 1_630_000;
    const creditPct = annualGross >= creditEnd ? 0 : annualGross <= creditStart
        ? 0.75 : Math.max(0, Math.round((0.75 * (creditEnd - annualGross) / (creditEnd - creditStart)) * 20) / 20);
    return Math.max(0, (initTax + addBack + recapture) * (1 - creditPct));
}
function orFedCap(annualGross, isMarriedPhaseout) {
    const start = isMarriedPhaseout ? 25_000_000 : 12_500_000;
    const step = isMarriedPhaseout ? 1_000_000 : 500_000;
    if (annualGross < start)
        return 875_000;
    const drop = (Math.floor((annualGross - start) / step) + 1) * 175_000;
    return Math.max(0, 875_000 - drop);
}
/** Oregon DOR 150-206-436 (Rev. 12-31-25, eff. Jan 1, 2026) pages 6–7 Computer Formula. */
function computeOrAnnualTax(annualGross, annualFed, allowances, w4) {
    const isMarriedStatus = w4.filingStatus === 'married' && !w4.step2;
    const useMarriedTable = isMarriedStatus || (!isMarriedStatus && allowances >= 3);
    const effAllow = (isMarriedStatus && annualGross > 20_000_000) || (!isMarriedStatus && annualGross > 10_000_000) ? 0 : allowances;
    const stdDed = useMarriedTable ? 582_000 : 291_000;
    const fedSub = Math.min(annualFed, orFedCap(annualGross, isMarriedStatus));
    const base = Math.max(0, annualGross - fedSub - stdDed);
    let grossTax;
    if (annualGross < 5_000_000) {
        if (useMarriedTable) {
            grossTax = base <= 910_000 ? 26_300 + base * 0.0475
                : base <= 2_280_000 ? 69_500 + (base - 910_000) * 0.0675
                    : 162_000 + (base - 2_280_000) * 0.0875;
        }
        else {
            grossTax = base <= 455_000 ? 26_300 + base * 0.0475
                : base <= 1_140_000 ? 47_900 + (base - 455_000) * 0.0675
                    : 94_100 + (base - 1_140_000) * 0.0875;
        }
    }
    else if (useMarriedTable) {
        grossTax = base <= 25_000_000 ? 135_700 + Math.max(0, base - 2_280_000) * 0.0875
            : 2_123_700 + (base - 25_000_000) * 0.099;
    }
    else {
        grossTax = base <= 12_500_000 ? 67_800 + Math.max(0, base - 1_140_000) * 0.0875
            : 1_061_800 + (base - 12_500_000) * 0.099;
    }
    return Math.max(0, Math.round(grossTax / 100) * 100 - 26_300 * effAllow);
}
/** Dispatch specialized statutory annual tax formulas (AL, CT, OR), or null for declarative rules. */
function computeCustomStateAnnualTax(code, annualGross, annualFed, allowances, w4) {
    if (code === 'AL')
        return computeAlAnnualTax(annualGross, annualFed, allowances, w4);
    if (code === 'CT')
        return computeCtAnnualTax(annualGross, w4);
    if (code === 'OR')
        return computeOrAnnualTax(annualGross, annualFed, allowances, w4);
    return null;
}
exports.STATE_RULES_C = {
    AL: {
        kind: 'brackets',
        bracketsByStatus: { single: AL_SINGLE, married: AL_MARRIED, hoh: AL_SINGLE },
        standardDeductionCents: { single: 300_000, married: 850_000, hoh: 520_000 },
        marriedSpouseWorksDeductionCents: 300_000,
        allowanceValueCents: 100_000,
        note: 'Three graduated brackets (2% / 4% / 5%) after Alabama stepped standard deduction ($3,000–$2,500 single, $8,500–$5,000 married, $5,200–$2,500 HoH), annualized federal tax withheld, personal exemption ($1,500/$3,000), and income-tiered dependent exemptions ($1,000/$500/$300).',
        source: 'AL DOR Withholding Tax Tables & Instructions / Ala. Admin. Code r. 810-3-71-.02 (Act 2022-292, 2026): stepped std ded ($26k–$35.5k), FIT subtraction, $1,500/$3,000 personal ex, $1k/$500/$300 dep ex ($50k/$100k tiers), 2%/4%/5% brackets.',
    },
    CT: {
        kind: 'brackets',
        bracketsByStatus: CT_BRACKETS,
        marriedSpouseWorksUsesSingleBrackets: true,
        note: 'Connecticut TPG-211 Tables A–E: stepped personal exemptions ($15k/$19k/$24k), seven graduated brackets (2.0%–6.99%), 2% phase-out add-back, high-income recapture, and Table E personal tax credit.',
        source: 'CT DRS Publication TPG-211 (2026 Withholding Calculation Rules, Rev. 12/25, eff. Jan 1, 2026): Table A exemptions ($15k/$19k/$24k), Table B 2%/4.5%/5.5%/6%/6.5%/6.9%/6.99%, Table C 2% add-back ($250/$400/$500 max), Table D recapture, Table E credit. CT Paid Leave stays under item 2.',
    },
    HI: {
        kind: 'brackets',
        bracketsByStatus: {
            single: [
                { upToCents: 960_000, rate: 0.014 }, { upToCents: 1_440_000, rate: 0.032 },
                { upToCents: 1_920_000, rate: 0.055 }, { upToCents: 2_400_000, rate: 0.064 },
                { upToCents: 3_600_000, rate: 0.068 }, { upToCents: 4_800_000, rate: 0.072 },
                { upToCents: 12_500_000, rate: 0.076 }, { upToCents: 17_500_000, rate: 0.079 },
                { upToCents: 22_500_000, rate: 0.0825 }, { upToCents: 27_500_000, rate: 0.090 },
                { upToCents: 32_500_000, rate: 0.100 }, { upToCents: Infinity, rate: 0.110 },
            ],
            married: [
                { upToCents: 1_920_000, rate: 0.014 }, { upToCents: 2_880_000, rate: 0.032 },
                { upToCents: 3_840_000, rate: 0.055 }, { upToCents: 4_800_000, rate: 0.064 },
                { upToCents: 7_200_000, rate: 0.068 }, { upToCents: 9_600_000, rate: 0.072 },
                { upToCents: 25_000_000, rate: 0.076 }, { upToCents: 35_000_000, rate: 0.079 },
                { upToCents: 45_000_000, rate: 0.0825 }, { upToCents: 55_000_000, rate: 0.090 },
                { upToCents: 65_000_000, rate: 0.100 }, { upToCents: Infinity, rate: 0.110 },
            ],
            hoh: [
                { upToCents: 1_440_000, rate: 0.014 }, { upToCents: 2_160_000, rate: 0.032 },
                { upToCents: 2_880_000, rate: 0.055 }, { upToCents: 3_600_000, rate: 0.064 },
                { upToCents: 5_400_000, rate: 0.068 }, { upToCents: 7_200_000, rate: 0.072 },
                { upToCents: 18_750_000, rate: 0.076 }, { upToCents: 26_250_000, rate: 0.079 },
                { upToCents: 33_750_000, rate: 0.0825 }, { upToCents: 41_250_000, rate: 0.090 },
                { upToCents: 48_750_000, rate: 0.100 }, { upToCents: Infinity, rate: 0.110 },
            ],
        },
        marriedSpouseWorksUsesSingleBrackets: true,
        standardDeductionCents: { single: 435_000, married: 435_000, hoh: 435_000 },
        allowanceValueCents: 114_400,
        note: 'Twelve graduated brackets (1.4%–11.0%) after the 2026 Hawaii extra lump-sum withholding allowance ($4,350) and $1,144 per Form HW-4 withholding allowance.',
        source: 'HI DOT 2026 Booklet A & USDA NFC Bulletin NFC-26-1768321238 (eff. 2026): $4,350 extra lump-sum allowance (up from $1,650), $1,144/HW-4 allowance, 12 brackets 1.4%–11.0% (Tax Rate Schedules I, II, III).',
    },
    IN: {
        kind: 'flat',
        ratePct: 2.95,
        allowanceValueCents: 100_000,
        localTaxWarning: 'Indiana state withholding (2.95%) uses IN DOR Departmental Notice #1 (2026); Indiana also levies a mandatory county income tax (0.50%–3.00% by county of residence) which is outside state-only scope — add county withholding separately.',
        note: 'Flat 2.95% state income tax after $1,000 per Form WH-4 personal exemption. Emits a non-silent warning for Indiana mandatory county income tax (tracked under item 2).',
        source: 'IN DOR Departmental Notice #1 (R46/01-26) & USDA NFC Bulletin NFC-26-1774379018 (eff. Jan 1, 2026): 2.95% state rate, $1,000/WH-4 personal exemption; mandatory county tax surfaced via localTaxWarning.',
    },
    MA: {
        kind: 'brackets',
        brackets: [
            { upToCents: 110_775_000, rate: 0.05 },
            { upToCents: Infinity, rate: 0.09 },
        ],
        ficaDeductionCapCents: 200_000,
        allowanceBaseWhenClaimedCents: 340_000,
        allowanceValueCents: 100_000,
        lowIncomeWithAllowancesCents: 800_000,
        hohAnnualCreditCents: 12_000,
        note: 'Flat 5.0% up to $1,107,750 and 9.0% (5% + 4% Fair Share surtax) above $1,107,750 after FICA deduction (up to $2,000/yr), Form M-4 exemption factor ($3,400 + $1,000/exemption when claiming >=1), $8,000 low-income cutoff, and $120/yr HoH credit. MA PFML stays under item 2.',
        source: 'MA DOR 2026 Circular M (Rev. 12/25, eff. Jan 1, 2026, pp. 2, 4, 12): $2,000 FICA cap, $4,400 (1 ex) / $3,400+$1,000*E (>1 ex), $1,107,750 4% surtax threshold, $120/yr HoH credit; matches Weekly/Biweekly tables to the exact cent ($7.16, $23.83, $19.60).',
    },
    MD: {
        kind: 'brackets',
        bracketsByStatus: {
            single: [
                { upToCents: 100_000, rate: 0.0200 }, { upToCents: 200_000, rate: 0.0300 },
                { upToCents: 300_000, rate: 0.0400 }, { upToCents: 10_000_000, rate: 0.0475 },
                { upToCents: 12_500_000, rate: 0.0500 }, { upToCents: 15_000_000, rate: 0.0525 },
                { upToCents: 25_000_000, rate: 0.0550 }, { upToCents: 50_000_000, rate: 0.0575 },
                { upToCents: 100_000_000, rate: 0.0625 }, { upToCents: Infinity, rate: 0.0650 },
            ],
            married: [
                { upToCents: 100_000, rate: 0.0200 }, { upToCents: 200_000, rate: 0.0300 },
                { upToCents: 300_000, rate: 0.0400 }, { upToCents: 15_000_000, rate: 0.0475 },
                { upToCents: 17_500_000, rate: 0.0500 }, { upToCents: 22_500_000, rate: 0.0525 },
                { upToCents: 30_000_000, rate: 0.0550 }, { upToCents: 60_000_000, rate: 0.0575 },
                { upToCents: 120_000_000, rate: 0.0625 }, { upToCents: Infinity, rate: 0.0650 },
            ],
            hoh: [
                { upToCents: 100_000, rate: 0.0200 }, { upToCents: 200_000, rate: 0.0300 },
                { upToCents: 300_000, rate: 0.0400 }, { upToCents: 15_000_000, rate: 0.0475 },
                { upToCents: 17_500_000, rate: 0.0500 }, { upToCents: 22_500_000, rate: 0.0525 },
                { upToCents: 30_000_000, rate: 0.0550 }, { upToCents: 60_000_000, rate: 0.0575 },
                { upToCents: 120_000_000, rate: 0.0625 }, { upToCents: Infinity, rate: 0.0650 },
            ],
        },
        marriedSpouseWorksUsesSingleBrackets: true,
        lowIncomeExemptionCents: { single: 499_999, married: 499_999, hoh: 499_999 },
        standardDeductionCents: { single: 340_000, married: 340_000, hoh: 340_000 },
        allowanceValueCents: 320_000,
        localTaxWarning: 'Maryland state withholding uses the 2026 MD Comptroller Employer Withholding Guide (2.0%–6.50%); Maryland also levies a mandatory county local income tax (2.25%–3.30% by county) which is outside state-only scope — add local withholding separately.',
        note: 'Ten graduated state brackets (2.0%–6.50%) after $3,400 standard deduction and $3,200 per Form MW507 exemption ($0 under $5,000). Emits a non-silent warning for Maryland mandatory county piggyback tax (item 2).',
        source: 'MD Comptroller 2026 Employer Withholding Guide & USDA NFC 2026 Maryland Formula: $3,400 std ded, $3,200/MW507 exemption, 10 brackets 2.0%–6.50% (new 6.25%/6.50% tiers); mandatory local county rate surfaced via localTaxWarning.',
    },
    OR: {
        kind: 'brackets',
        brackets: [
            { upToCents: 455_000, rate: 0.0475 }, { upToCents: 1_140_000, rate: 0.0675 },
            { upToCents: 12_500_000, rate: 0.0875 }, { upToCents: Infinity, rate: 0.099 },
        ],
        standardDeductionCents: { single: 291_000, married: 582_000, hoh: 291_000 },
        marriedSpouseWorksDeductionCents: 291_000,
        allowanceCreditCents: 26_300,
        note: 'Four graduated brackets (4.75% / 6.75% / 8.75% / 9.90%) after $2,910/$5,820 standard deduction, phased federal-tax subtraction (up to $8,750), and $263 per OR-W-4 allowance credit ($0 >$100k single / $200k married). Paid Leave Oregon stays under item 2.',
        source: 'OR DOR Withholding Tax Formulas 150-206-436 (Rev. 12-31-25, eff. Jan 1, 2026, pp. 5–8): $2,910/$5,820 std ded, $8,750 phased FIT subtraction, $263/allowance credit, 4.75%/6.75%/8.75%/9.90%; matches Examples 1 & 2 ($1,789/yr, $149/mo).',
    },
};
