/**
 * Verified 2026 state income-tax withholding rules (Part A: types, names, zero-tax states, CA–MO).
 *
 * Every entry cites the official state revenue publication retrieved and verified
 * against primary-source tables and worked examples. Unverified states stay absent.
 *
 *
 * @module payroll-state-tax-tables-a
 */

import { STANDARD_DEDUCTION_CENTS, type FilingStatus, type TaxBracket } from './payroll-tax-tables';

/** A linear phase-out standard deduction schedule (full base up to start, zero at/above end). */
export interface PhasedDeduction { baseCents: number; startCents: number; endCents: number }

/** A linear phase-out annual tax credit schedule (e.g. Utah Pub 14 base allowance minus 1.3% over threshold). */
export interface PhasedCredit { baseCents: number; thresholdCents: number; phaseoutRate: number }

/** A progressive state tax bracket with optional published cumulative base tax or minus-adjustment constant. */
export interface StateBracket extends TaxBracket { baseTaxCents?: number; minusAdjustmentCents?: number }

/** A stepped linear recapture band (e.g. AR $94,701–$97,600 stepping minus-adjustment down $10 per $100). */
export interface RecaptureBand {
  startCents: number;
  endCents: number;
  stepCents: number;
  rate: number;
  baseMinusCents: number;
  stepMinusCents: number;
}

/** A top-income flat-rate override tier (e.g. NY Method III: apply flat rate to ALL annualized net wages). */
export interface TopFlatTier { minCents: number; rate: number }

/** A verified state rule. Absent from STATE_RULES = unsupported, by design. */
export interface StateTaxRule {
  kind: 'none' | 'flat' | 'brackets';
  /** kind 'flat': the statutory withholding rate, percent. */
  ratePct?: number;
  /** kind 'brackets': shared annual thresholds in cents, last one Infinity. */
  brackets?: StateBracket[];
  /** kind 'brackets': filing-status-specific annual thresholds in cents. */
  bracketsByStatus?: Record<FilingStatus, StateBracket[]>;
  /** Dedicated bracket schedule used when married AND spouse works (e.g. WV IT-100.2A two-earner). */
  marriedSpouseWorksBrackets?: StateBracket[];
  /** Top-income flat-rate recapture override by status (e.g. NY Method III). */
  topFlatRateByStatus?: Record<FilingStatus, TopFlatTier[]>;
  /** When true, married + step2 uses the single bracket schedule (and single phased deduction/credit). */
  marriedSpouseWorksUsesSingleBrackets?: boolean;
  /** Annual low-income gross-wage exemption ceiling below/at which withholding is $0 (e.g. CA Table 1). */
  lowIncomeExemptionCents?: { single: number; married: number; hoh: number; marriedSingleAllowanceUsesSingle?: boolean };
  /** Annual state standard deduction by filing status. Applies to BOTH kinds. */
  standardDeductionCents?: Record<FilingStatus, number>;
  /** When true, married claiming 0 or 1 allowance uses the single standard deduction (e.g. CA Table 3). */
  marriedSingleAllowanceUsesSingleStdDed?: boolean;
  /** Linearly phased-out annual standard deduction by filing status (e.g. ME, WI). */
  phasedDeductionByStatus?: Record<FilingStatus, PhasedDeduction>;
  /** Linearly phased-out annual tax credit by filing status (e.g. UT Pub 14). */
  phasedCreditByStatus?: Record<FilingStatus, PhasedCredit>;
  /** Percentage-of-gross standard deduction with annual cap (e.g. SC 10% up to $7,500 when allowances >= 1). */
  pctStandardDeduction?: { rate: number; maxCents: number; requiresAllowance?: boolean };
  /** Deduction used instead when the filer is married AND the spouse works. */
  marriedSpouseWorksDeductionCents?: number;
  /** Annual wage-reduction value of ONE withholding allowance, cents. */
  allowanceValueCents?: number;
  /** Annual gross wage threshold strictly above which withholding allowance value drops to $0 (e.g. RI $290,800). */
  allowanceCutoffAnnualCents?: number;
  /** Annual tax-credit value of ONE withholding allowance (subtracted after tax), cents. */
  allowanceCreditCents?: number;
  /** State requires the period withholding rounded to the nearest whole dollar. */
  roundToDollar?: boolean;
  /** Round annual gross tax to nearest whole dollar before credits and period division (e.g. AR Step 3). */
  roundAnnualGrossTaxToDollar?: boolean;
  /** Look up annual net taxable income at $50 midrange of each $100 band when below this threshold (e.g. AR $100,001). */
  midrangeLookupBelowCents?: number;
  /** Stepped recapture band for bracket benefit phase-out (e.g. AR $94,701–$97,600). */
  recaptureBand?: RecaptureBand;
  /** Annual employee FICA deduction cap subtracted before tax (e.g. MA $2,000). */
  ficaDeductionCapCents?: number;
  /** Extra base allowance added only when allowances >= 1 (e.g. MA $3,400 + $1,000 * allowances). */
  allowanceBaseWhenClaimedCents?: number;
  /** Low-income gross threshold below which withholding is $0 when allowances >= 1 (e.g. MA $8,000). */
  lowIncomeWithAllowancesCents?: number;
  /** Fixed annual Head-of-Household tax credit subtracted after tax (e.g. MA $120). */
  hohAnnualCreditCents?: number;
  /** Non-silent local/county tax warning emitted whenever state-only tax is computed (e.g. IN, MD). */
  localTaxWarning?: string;
  note: string;
  source: string;
}

/** A state researched and DELIBERATELY not shipped, with the reason. */
export interface UnsupportedReason { code: string; reason: string; source: string }

export const STATE_NAMES: Record<string, string> = {
  AK: 'Alaska', AL: 'Alabama', AR: 'Arkansas', AZ: 'Arizona', CA: 'California', CO: 'Colorado',
  CT: 'Connecticut', DC: 'District of Columbia', DE: 'Delaware', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii',
  IA: 'Iowa', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana',
  MA: 'Massachusetts', MD: 'Maryland', ME: 'Maine', MI: 'Michigan', MN: 'Minnesota', MO: 'Missouri',
  MS: 'Mississippi', MT: 'Montana', NC: 'North Carolina', ND: 'North Dakota', NE: 'Nebraska',
  NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NV: 'Nevada', NY: 'New York', OH: 'Ohio',
  OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina',
  SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VA: 'Virginia', VT: 'Vermont',
  WA: 'Washington', WI: 'Wisconsin', WV: 'West Virginia', WY: 'Wyoming',
};

/**
 * States with NO tax on wage income. Withholding is a known zero.
 *
 * New Hampshire and Washington are here for WAGES specifically: NH's interest
 * and dividends tax is repealed and never reached wages; Washington taxes only
 * certain long-term capital gains, which does not reach payroll.
 */
const NO_WAGE_INCOME_TAX = ['AK', 'FL', 'NH', 'NV', 'SD', 'TN', 'TX', 'WA', 'WY'];

export const STATE_RULES_A: Record<string, StateTaxRule> = {
  ...Object.fromEntries(NO_WAGE_INCOME_TAX.map((code) => [code, {
    kind: 'none',
    note: 'No state tax on wage income.',
    source: 'State statute — no wage income tax.',
  } as StateTaxRule])),

  /* ── ARKANSAS — 2026 Formula Method (0%–3.7%, $2,470 std ded, $29 credit). ── */
  AR: {
    kind: 'brackets',
    brackets: [
      { upToCents: 559_999, rate: 0.000, minusAdjustmentCents: 0 },
      { upToCents: 1_119_999, rate: 0.020, minusAdjustmentCents: 11_198 },
      { upToCents: 1_599_999, rate: 0.030, minusAdjustmentCents: 22_397 },
      { upToCents: 2_639_999, rate: 0.034, minusAdjustmentCents: 28_797 },
      { upToCents: 9_470_000, rate: 0.037, minusAdjustmentCents: 36_716 },
      { upToCents: Infinity, rate: 0.037, minusAdjustmentCents: 7_990 },
    ],
    standardDeductionCents: { single: 247_000, married: 247_000, hoh: 247_000 },
    midrangeLookupBelowCents: 10_000_100,
    recaptureBand: {
      startCents: 9_470_100, endCents: 9_760_000, stepCents: 10_000,
      rate: 0.037, baseMinusCents: 36_990, stepMinusCents: 1_000,
    },
    roundAnnualGrossTaxToDollar: true,
    allowanceCreditCents: 2_900,
    note: 'Five brackets (0% / 2.0% / 3.0% / 3.4% / 3.7%) plus $94,701–$97,600 recapture steps after $2,470 standard deduction, $50 midrange lookup below $100,001, rounded annual gross tax, and $29 per AR4EC exemption credit.',
    source: 'AR DFA Withholding Tax Formula Method (Effective 01/01/2026, pp. 2–4): $2,470 std ded; $50 midrange <$100,001; 0%/2%/3%/3.4%/3.7% minus $111.98/$223.97/$287.97/$367.16 + $94,701–$97,600 recapture ($369.90–$89.90) + $79.90 >=$97,601; $29/AR4EC credit; matches p. 4 example ($36.50).',
  },

  /* ── ARIZONA — statutory Form A-4 percentage-of-gross default (2.0%). ── */
  AZ: {
    kind: 'flat',
    ratePct: 2.0,
    note: 'Statutory Form A-4 default flat 2.0% of gross taxable wages (A.R.S. § 43-401). Employees electing another Form A-4 tier (0.5%, 1.0%, 1.5%, 2.5%, 3.0%, 3.5%) should record the delta in additional withholding.',
    source: 'AZ DOR Form A-4 (Employee’s Arizona Withholding Election) & A.R.S. § 43-401(B) / USDA NFC AZ Withholding Formula (effective 2023–2026): mandatory statutory default withholding rate is 2.0% of gross taxable wages with no standard deduction or allowance subtraction.',
  },

  /* ── CALIFORNIA — EDD 2026 Method B (1.1%–14.63%, low-income exempt, $168.30 credit). ── */
  CA: {
    kind: 'brackets',
    bracketsByStatus: {
      single: [
        { upToCents: 1_107_900, rate: 0.0110 }, { upToCents: 2_626_400, rate: 0.0220 },
        { upToCents: 4_145_200, rate: 0.0440 }, { upToCents: 5_754_200, rate: 0.0660 },
        { upToCents: 7_272_400, rate: 0.0880 }, { upToCents: 37_147_900, rate: 0.1023 },
        { upToCents: 44_577_100, rate: 0.1133 }, { upToCents: 74_295_300, rate: 0.1243 },
        { upToCents: 100_000_000, rate: 0.1353 }, { upToCents: Infinity, rate: 0.1463 },
      ],
      married: [
        { upToCents: 2_215_800, rate: 0.0110 }, { upToCents: 5_252_800, rate: 0.0220 },
        { upToCents: 8_290_400, rate: 0.0440 }, { upToCents: 11_508_400, rate: 0.0660 },
        { upToCents: 14_544_800, rate: 0.0880 }, { upToCents: 74_295_800, rate: 0.1023 },
        { upToCents: 89_154_200, rate: 0.1133 }, { upToCents: 100_000_000, rate: 0.1243 },
        { upToCents: 148_590_600, rate: 0.1353 }, { upToCents: Infinity, rate: 0.1463 },
      ],
      hoh: [
        { upToCents: 2_217_300, rate: 0.0110 }, { upToCents: 5_253_000, rate: 0.0220 },
        { upToCents: 6_771_600, rate: 0.0440 }, { upToCents: 8_380_500, rate: 0.0660 },
        { upToCents: 9_899_000, rate: 0.0880 }, { upToCents: 50_520_800, rate: 0.1023 },
        { upToCents: 60_625_100, rate: 0.1133 }, { upToCents: 100_000_000, rate: 0.1243 },
        { upToCents: 101_041_700, rate: 0.1353 }, { upToCents: Infinity, rate: 0.1463 },
      ],
    },
    marriedSpouseWorksUsesSingleBrackets: true,
    lowIncomeExemptionCents: { single: 1_889_600, married: 3_779_100, hoh: 3_779_100, marriedSingleAllowanceUsesSingle: true },
    standardDeductionCents: { single: 570_600, married: 1_141_200, hoh: 1_141_200 },
    marriedSpouseWorksDeductionCents: 570_600,
    marriedSingleAllowanceUsesSingleStdDed: true,
    allowanceCreditCents: 16_830,
    note: 'Ten brackets (1.1%–14.63%) with California Table 1 low-income exemption ($18,896 / $37,791), Table 3 standard deduction ($5,706 / $11,412), and $168.30 annual credit per DE 4 regular allowance. California SDI is outside state income-tax scope.',
    source: 'CA EDD 2026 California Withholding Schedules Method B (26methb.pdf, pp. 4–7 Tables 1, 3, 4, 5–7): low-income exemption $18,896/$37,791; std deduction $5,706/$11,412; $168.30/allowance credit; matches Annualized Examples E ($4.13) & F ($7.17).',
  },

  /* ── COLORADO — flat 4.40% after $5,500/$11,000 standard deduction, whole dollar. ── */
  CO: {
    kind: 'flat',
    ratePct: 4.4,
    standardDeductionCents: { single: 550_000, married: 1_100_000, hoh: 550_000 },
    marriedSpouseWorksDeductionCents: 550_000,
    roundToDollar: true,
    note: 'Flat 4.40% after $5,500 single/HoH/both-working or $11,000 married (one earner) DR 1098 standard deduction; rounds per-period withholding to the nearest whole dollar. Colorado FAMLI is outside state income-tax scope.',
    source: 'CO DOR Form DR 1098 (2026 Colorado Withholding Worksheet for Employers) & USDA NFC Bulletin NFC-26-1772551649 (eff. 2026 PP 02): 4.40% flat rate; annual deduction $11,000 MFJ / $5,500 all others; per-period withholding rounded to nearest whole dollar.',
  },

  /* ── DISTRICT OF COLUMBIA — OTR FR-230 7-bracket schedule, $4,300/allowance. ── */
  DC: {
    kind: 'brackets',
    brackets: [
      { upToCents: 1_000_000, rate: 0.0400, baseTaxCents: 0 },
      { upToCents: 4_000_000, rate: 0.0600, baseTaxCents: 40_000 },
      { upToCents: 6_000_000, rate: 0.0650, baseTaxCents: 220_000 },
      { upToCents: 25_000_000, rate: 0.0850, baseTaxCents: 350_000 },
      { upToCents: 50_000_000, rate: 0.0925, baseTaxCents: 1_965_000 },
      { upToCents: 100_000_000, rate: 0.0975, baseTaxCents: 4_277_500 },
      { upToCents: Infinity, rate: 0.1075, baseTaxCents: 9_152_500 },
    ],
    allowanceValueCents: 430_000,
    note: 'Seven graduated brackets (4.0% / 6.0% / 6.5% / 8.5% / 9.25% / 9.75% / 10.75%) after $4,300 per Form D-4 withholding allowance.',
    source: 'DC OTR Form FR-230 (Income Tax Withholding Tables and Instructions) & USDA NFC District of Columbia Tax Formula (2026): $4,300 per D-4 allowance; 4%/6%/6.5%/8.5%/9.25%/9.75%/10.75% over $0/$10k/$40k/$60k/$250k/$500k/$1M.',
  },

  /* ── DELAWARE — 7-bracket schedule (0%–6.60%), $3,250/$6,500 std ded, $110 credit. ── */
  DE: {
    kind: 'brackets',
    brackets: [
      { upToCents: 200_000, rate: 0.0000 },
      { upToCents: 500_000, rate: 0.0220 },
      { upToCents: 1_000_000, rate: 0.0390 },
      { upToCents: 2_000_000, rate: 0.0480 },
      { upToCents: 2_500_000, rate: 0.0520 },
      { upToCents: 6_000_000, rate: 0.0555 },
      { upToCents: Infinity, rate: 0.0660 },
    ],
    standardDeductionCents: { single: 325_000, married: 650_000, hoh: 325_000 },
    marriedSpouseWorksDeductionCents: 325_000,
    allowanceCreditCents: 11_000,
    note: 'Seven graduated brackets (0% / 2.2% / 3.9% / 4.8% / 5.2% / 5.55% / 6.60%) after $3,250 single/HoH/Step 2 or $6,500 married standard deduction and $110 annual credit per Form W-4DE exemption.',
    source: 'DE Division of Revenue Bi-Weekly Withholding Table (revenuefiles.delaware.gov/docs/bi-wk.pdf), 30 Del. C. § 1102 (6.60% above $60,000), & USDA NFC DE Formula (2026): $3,250/$6,500 std ded, $110/exemption credit; matches all verified DE bi-weekly table rows to the cent.',
  },

  /* ── GEORGIA — flat 4.99%, $30k/$15k std deduction, $5,000 dependent allowance. ── */
  GA: {
    kind: 'flat',
    ratePct: 4.99,
    standardDeductionCents: { single: 1_500_000, married: 3_000_000, hoh: 1_500_000 },
    marriedSpouseWorksDeductionCents: 1_500_000,
    allowanceValueCents: 500_000,
    note: 'Flat 4.99% after $30,000 married (one earner) or $15,000 single/HoH/both-working annual standard deduction and $5,000 per dependent allowance.',
    source: 'GA DOR 2026 Employers\' Tax Guide (updated Sept 2026, signed into law May 11, 2026), Percentage Method Table E pp. 51–52: 4.99% rate; annual standard deduction $30,000 MFJ / $15,000 Single, HoH, or Married both working; $5,000 dependent allowance (worked examples $27.03 and $0.00).',
  },

  /* ── IOWA — flat 3.80%, $13k/$19.5k/$26k deduction, $40 allowance credit. ── */
  IA: {
    kind: 'flat',
    ratePct: 3.8,
    standardDeductionCents: { single: 1_300_000, married: 2_600_000, hoh: 1_950_000 },
    marriedSpouseWorksDeductionCents: 1_300_000,
    allowanceCreditCents: 4_000,
    note: 'Flat 3.80% after $13,000 single/both-working, $19,500 HoH, or $26,000 married (one earner) annual deduction, minus $40 annual tax credit per IA W-4 allowance.',
    source: 'IA DOR 2026 Withholding Formula (Effective Jan 1, 2026, released Nov 2025): T1 = G - D ($13,000 / $19,500 / $26,000 annual); T2 = T1 × 3.80%; T3 = T2 - ($40 × allowances / P); matches DOR Examples 1–10.',
  },

  /* ── IDAHO — flat 5.3% over $16,100/$32,200, $0 ICTCAT allowance, whole dollar. ── */
  ID: {
    kind: 'flat',
    ratePct: 5.3,
    standardDeductionCents: { single: 1_610_000, married: 3_220_000, hoh: 1_610_000 },
    marriedSpouseWorksDeductionCents: 1_610_000,
    allowanceValueCents: 0,
    roundToDollar: true,
    note: 'Flat 5.3% over $16,100 single/HoH/both-working or $32,200 married annual threshold; Child Tax Credit allowance sunsetted ($0); rounds to the nearest whole dollar.',
    source: 'Idaho State Tax Commission EPB00744 (Rev. 07-23-2026) and Computing Withholding / ICTCAT: 5.3% over $16,100 (Single/HoH) or $32,200 (Married); Idaho Child Tax Credit sunsetted per Idaho Code § 63-3029L ($0.00 allowance); annualized method rounds to nearest whole dollar.',
  },

  /* ── ILLINOIS — flat 4.95%, each IL-W-4 allowance shelters $2,925. ───────── */
  IL: {
    kind: 'flat',
    ratePct: 4.95,
    allowanceValueCents: 292_500,
    note: 'Flat 4.95%. Each IL-W-4 allowance shelters $2,925 of annual wages.',
    source: 'IL DOR tax rates ("4.95 percent of net income") + Informational Bulletin FY 2026-15: "The personal exemption amount for tax year 2026 will increase to $2,925."',
  },

  /* ── KANSAS — two graduated brackets (5.20% / 5.58%) after personal exemption. ── */
  KS: {
    kind: 'brackets',
    bracketsByStatus: {
      single: [
        { upToCents: 360_500, rate: 0.000 },
        { upToCents: 2_660_500, rate: 0.052 },
        { upToCents: Infinity, rate: 0.0558 },
      ],
      married: [
        { upToCents: 824_000, rate: 0.000 },
        { upToCents: 5_424_000, rate: 0.052 },
        { upToCents: Infinity, rate: 0.0558 },
      ],
      hoh: [
        { upToCents: 360_500, rate: 0.000 },
        { upToCents: 2_660_500, rate: 0.052 },
        { upToCents: Infinity, rate: 0.0558 },
      ],
    },
    marriedSpouseWorksUsesSingleBrackets: true,
    standardDeductionCents: { single: 916_000, married: 1_832_000, hoh: 1_148_000 },
    marriedSpouseWorksDeductionCents: 916_000,
    allowanceValueCents: 232_000,
    roundToDollar: true,
    note: 'Two brackets (5.20% / 5.58%) after Kansas K-4 personal exemption ($9,160 single/both-working, $11,480 HoH, $18,320 married one-earner) and $2,320 per additional dependent allowance; rounds to nearest whole dollar.',
    source: 'KS DOR Pub. KW-100 (Rev. 10-24, current for 2026), pp. 6 & 20 Table 7: personal exemptions $9,160 / $18,320 (+$2,320 HoH / per dependent); Single/HoH 5.2% over $3,605 & 5.58% over $26,605; Married 5.2% over $8,240 & 5.58% over $54,240; matches p. 6 example ($41).',
  },

  /* ── KENTUCKY — flat 3.5% after a status-independent $3,360 deduction. ──── */
  KY: {
    kind: 'flat',
    ratePct: 3.5,
    standardDeductionCents: { single: 336_000, married: 336_000, hoh: 336_000 },
    note: 'Flat 3.5% after a $3,360 annual standard deduction (identical for every filing status).',
    source: 'KY DOR 2026 Withholding Tax Formula 42A003(TCF)(10-2025): "2026 Kentucky Tax Rate 3.5% of taxable income"; KY DOR release: "the standard deduction for 2026 is $3,360, an increase of $90."',
  },

  /* ── LOUISIANA — flat 3.09% withholding after $12,875 / $25,750 std deduction. ── */
  LA: {
    kind: 'flat',
    ratePct: 3.09,
    standardDeductionCents: { single: 1_287_500, married: 2_575_000, hoh: 2_575_000 },
    marriedSpouseWorksDeductionCents: 1_287_500,
    note: 'Flat 3.09% withholding rate after 2026 inflation-adjusted L-4 standard deduction ($12,875 single/married-separate/both-working; $25,750 married one-earner/HoH); per-dependent exemptions removed under post-Act-11 reform.',
    source: 'LA DOR Form R-1306 (Rev. 1/26, Effective Jan 1, 2026) & USDA NFC Bulletin NFC-26-1767639939 (eff. 2026 PP 15): 3.09% withholding formula rate; 2026 standard deduction $12,875 Single / $25,750 Married Joint or HoH; no per-dependent exemptions.',
  },

  /* ── MAINE — 5.80%/6.75%/7.15% (+2% surcharge >$1M/$1.5M), phased deduction. ── */
  ME: {
    kind: 'brackets',
    bracketsByStatus: {
      single: [
        { upToCents: 2_740_000, rate: 0.0580 },
        { upToCents: 6_485_000, rate: 0.0675 },
        { upToCents: 100_000_000, rate: 0.0715 },
        { upToCents: Infinity, rate: 0.0915 },
      ],
      married: [
        { upToCents: 5_485_000, rate: 0.0580 },
        { upToCents: 12_975_000, rate: 0.0675 },
        { upToCents: 150_000_000, rate: 0.0715 },
        { upToCents: Infinity, rate: 0.0915 },
      ],
      hoh: [
        { upToCents: 2_740_000, rate: 0.0580 },
        { upToCents: 6_485_000, rate: 0.0675 },
        { upToCents: 100_000_000, rate: 0.0715 },
        { upToCents: Infinity, rate: 0.0915 },
      ],
    },
    phasedDeductionByStatus: {
      single: { baseCents: 1_285_000, startCents: 10_225_000, endCents: 17_725_000 },
      married: { baseCents: 2_855_000, startCents: 20_455_000, endCents: 35_455_000 },
      hoh: { baseCents: 1_285_000, startCents: 10_225_000, endCents: 17_725_000 },
    },
    marriedSpouseWorksUsesSingleBrackets: true,
    allowanceValueCents: 530_000,
    roundToDollar: true,
    note: 'Three brackets (5.80% / 6.75% / 7.15%) plus 2026 2% surcharge above $1,000,000 single / $1,500,000 married after $5,300 per W-4ME allowance and phased Maine standard deduction ($12,850 / $28,550); rounds to nearest whole dollar.',
    source: 'Maine Revenue Services 2026 Withholding Tables and Instructions (26_wh_tab_instr_August2026.pdf, pp. 6–7): $5,300/allowance; Single std ded $12,850 phasing $102,250–$177,250; Married $28,550 phasing $204,550–$354,550; 5.80%/6.75%/7.15% + 2% surcharge over $1M/$1.5M; matches Examples 1–3 ($0, $32, $256).',
  },

  /* ── MICHIGAN — flat 4.25%, $5,900 per MI-W4 personal/dependency exemption. ── */
  MI: {
    kind: 'flat',
    ratePct: 4.25,
    allowanceValueCents: 590_000,
    note: 'Flat 4.25% after $5,900 annual exemption per MI-W4 allowance. Local Michigan city income taxes are outside state-only scope.',
    source: 'MI Dept. of Treasury Form 446 (Rev. 02-26), 2026 Michigan Income Tax Withholding Guide, and official Withholding Tax Calculator: "Withholding Rate: 4.25% Personal Exemption Amount: $5,900"; rate applied to compensation less exemptions.',
  },

  /* ── MINNESOTA — four brackets (5.35%–9.85%) per status, $5,300/allowance. ── */
  MN: {
    kind: 'brackets',
    bracketsByStatus: {
      single: [
        { upToCents: 470_000, rate: 0.0000 },
        { upToCents: 3_801_000, rate: 0.0535 },
        { upToCents: 11_413_000, rate: 0.0680 },
        { upToCents: 20_785_000, rate: 0.0785 },
        { upToCents: Infinity, rate: 0.0985 },
      ],
      married: [
        { upToCents: 1_470_000, rate: 0.0000 },
        { upToCents: 6_340_000, rate: 0.0535 },
        { upToCents: 20_818_000, rate: 0.0680 },
        { upToCents: 35_263_000, rate: 0.0785 },
        { upToCents: Infinity, rate: 0.0985 },
      ],
      hoh: [
        { upToCents: 470_000, rate: 0.0000 },
        { upToCents: 3_801_000, rate: 0.0535 },
        { upToCents: 11_413_000, rate: 0.0680 },
        { upToCents: 20_785_000, rate: 0.0785 },
        { upToCents: Infinity, rate: 0.0985 },
      ],
    },
    marriedSpouseWorksUsesSingleBrackets: true,
    allowanceValueCents: 530_000,
    roundToDollar: true,
    note: 'Four graduated brackets (5.35% / 6.80% / 7.85% / 9.85%) after $5,300 per W-4MN allowance; rounds to nearest whole dollar.',
    source: 'MN DOR 2026 Withholding Tax Instructions and Tables (wh-inst-26.pdf, p. 34 Computer Formula, effective Jan 1, 2026): $5,300/allowance; Single over $4,700/$38,010/$114,130/$207,850; Married over $14,700/$63,400/$208,180/$352,630.',
  },

  /* ── MISSOURI — progressive, deduction tracks the federal amounts. ──────── */
  MO: {
    kind: 'brackets',
    brackets: [
      { upToCents: 134_800, rate: 0.000 },
      { upToCents: 269_600, rate: 0.020 },
      { upToCents: 404_400, rate: 0.025 },
      { upToCents: 539_200, rate: 0.030 },
      { upToCents: 674_000, rate: 0.035 },
      { upToCents: 808_800, rate: 0.040 },
      { upToCents: 943_600, rate: 0.045 },
      { upToCents: Infinity, rate: 0.047 },
    ],
    standardDeductionCents: STANDARD_DEDUCTION_CENTS,
    marriedSpouseWorksDeductionCents: STANDARD_DEDUCTION_CENTS.single,
    roundToDollar: true,
    note: 'Eight graduated brackets, 0%–4.70%, after a standard deduction tracking the federal amounts. Withholding rounds to the nearest whole dollar.',
    source: 'MO DOR 2026 Missouri Withholding Tax Formula (retrieved + text-extracted 2026-08-01): annual table "$0.00 to $1,348.00 … 9,436.01 and over" at "0.00% 2.00% 2.50% 3.00% 3.50% 4.00% 4.50% 4.70%"; deductions "Single: $16,100 / Married and Spouse Works: $16,100 / Married and Spouse Does Not Work: $32,200 / Head of Household: $24,150".',
  },
};
