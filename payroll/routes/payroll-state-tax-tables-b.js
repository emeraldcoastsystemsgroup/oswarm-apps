"use strict";
/**
 * Verified 2026 state income-tax withholding rules (Part B: MS–WV + known unsupported).
 *
 * Every entry cites the official state revenue publication retrieved and verified
 * against primary-source tables and worked examples. Unverified states stay absent.
 *
 *
 * @module payroll-state-tax-tables-b
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.KNOWN_UNSUPPORTED = exports.STATE_RULES_B = void 0;
const payroll_tax_tables_1 = require("./payroll-tax-tables");
exports.STATE_RULES_B = {
    /* ── MISSISSIPPI — 0% first $10,000 taxable income, 4.0% over $10,000. ──── */
    MS: {
        kind: 'brackets',
        brackets: [
            { upToCents: 1_000_000, rate: 0.00 },
            { upToCents: Infinity, rate: 0.04 },
        ],
        standardDeductionCents: { single: 830_000, married: 1_660_000, hoh: 1_290_000 },
        marriedSpouseWorksDeductionCents: 830_000,
        allowanceValueCents: 150_000,
        roundToDollar: true,
        note: '0% on first $10,000 of taxable income and 4.0% above $10,000 after Form 89-350 standard deduction + base exemption ($8,300 single/both-working, $12,900 HoH, $16,600 married one-earner) and $1,500 per dependent; rounds to whole dollars.',
        source: 'MS DOR 2026 Withholding Tax Guide Form 89-700 (Rev. 01-13-2026) & Computer Payroll Flowchart (For Periods in 2026): 0% first $10,000, 4.0% over $10,000; STDED $2,300/$3,400/$4,600 + base exemption $6,000/$9,500/$12,000 + $1,500/dependent; matches Bi-weekly 2026 Table A.',
    },
    /* ── MONTANA — 4.70% / 5.65% (HB 337) after federal-aligned standard deduction. ── */
    MT: {
        kind: 'brackets',
        bracketsByStatus: {
            single: [
                { upToCents: 4_750_000, rate: 0.0470 },
                { upToCents: Infinity, rate: 0.0565 },
            ],
            married: [
                { upToCents: 9_500_000, rate: 0.0470 },
                { upToCents: Infinity, rate: 0.0565 },
            ],
            hoh: [
                { upToCents: 7_125_000, rate: 0.0470 },
                { upToCents: Infinity, rate: 0.0565 },
            ],
        },
        marriedSpouseWorksUsesSingleBrackets: true,
        standardDeductionCents: payroll_tax_tables_1.STANDARD_DEDUCTION_CENTS,
        marriedSpouseWorksDeductionCents: payroll_tax_tables_1.STANDARD_DEDUCTION_CENTS.single,
        note: 'Two graduated brackets (4.70% / 5.65%, top rate lowered from 5.9% by HB 337) after federal-aligned 2026 standard deduction ($16,100 single/both-working, $24,150 HoH, $32,200 MFJ); zero state allowances on 2026 Form MW-4.',
        source: 'MT DOR 2026 Employer and Information Agent Guide (HB 337) & USDA NFC Bulletin NFC-26-1767632355 (eff. 2026 PP 05): federal-aligned std deduction ($16,100/$24,150/$32,200); 4.70% up to $47,500 Single / $71,250 HoH / $95,000 MFJ, 5.65% above.',
    },
    /* ── NORTH CAROLINA — flat 4.09% (3.99% + 0.1%), $12,750/$19,125, $2,500 allowance. ── */
    NC: {
        kind: 'flat',
        ratePct: 4.09,
        standardDeductionCents: { single: 1_275_000, married: 1_275_000, hoh: 1_912_500 },
        allowanceValueCents: 250_000,
        roundToDollar: true,
        note: 'Flat 4.09% (2026 statutory 3.99% + 0.1% NC-30 withholding margin) after $12,750 single/married or $19,125 HoH standard deduction and $2,500 per NC-4 allowance; rounds to the nearest whole dollar.',
        source: 'NCDOR Tax Rate Schedules (2026 individual income tax rate 3.99%) and Form NC-30 Annualized & Percentage Method Tables (pp. 17 & 19): withholding rate equals statutory rate plus 0.1% (4.09% for 2026); standard deduction $12,750 Single/Married/Surviving Spouse and $19,125 Head of Household; $2,500 per allowance; nearest whole dollar.',
    },
    /* ── NORTH DAKOTA — 0% / 1.95% / 2.50% per-status tables (2020+ Form W-4). ── */
    ND: {
        kind: 'brackets',
        bracketsByStatus: {
            single: [
                { upToCents: 5_762_500, rate: 0.0000 },
                { upToCents: 25_845_000, rate: 0.0195 },
                { upToCents: Infinity, rate: 0.0250 },
            ],
            married: [
                { upToCents: 5_750_000, rate: 0.0000 },
                { upToCents: 16_852_500, rate: 0.0195 },
                { upToCents: Infinity, rate: 0.0250 },
            ],
            hoh: [
                { upToCents: 7_847_500, rate: 0.0000 },
                { upToCents: 28_967_500, rate: 0.0195 },
                { upToCents: Infinity, rate: 0.0250 },
            ],
        },
        roundToDollar: true,
        note: 'Three brackets (0% / 1.95% / 2.50%) using the 2026 North Dakota Section 2 (2020+ Form W-4) per-status tables (zero-tax band to $57,625 single, $57,500 married per spouse, $78,475 HoH); rounds to nearest whole dollar.',
        source: 'ND Office of State Tax Commissioner 2026 Income Tax Withholding Rates & Instructions, Section 2 pp. 45 & 47 (Forms W-4 2020+): Single 1.95% over $57,625 / 2.50% over $258,450; MFJ 1.95% over $57,500 / 2.50% over $168,525; HoH 1.95% over $78,475 / 2.50% over $289,675; matches Weekly Table p. 47.',
    },
    /* ── NEBRASKA — 2026 Circular EN Percentage Method (0%–4.60%, $2,440/allowance). ── */
    NE: {
        kind: 'brackets',
        bracketsByStatus: {
            single: [
                { upToCents: 343_000, rate: 0.0000, baseTaxCents: 0 },
                { upToCents: 671_000, rate: 0.0226, baseTaxCents: 0 },
                { upToCents: 2_181_000, rate: 0.0322, baseTaxCents: 7_413 },
                { upToCents: 3_161_000, rate: 0.0421, baseTaxCents: 56_035 },
                { upToCents: 4_013_000, rate: 0.0435, baseTaxCents: 97_293 },
                { upToCents: 7_537_000, rate: 0.0448, baseTaxCents: 134_355 },
                { upToCents: Infinity, rate: 0.0460, baseTaxCents: 292_230 },
            ],
            married: [
                { upToCents: 819_000, rate: 0.0000, baseTaxCents: 0 },
                { upToCents: 1_301_000, rate: 0.0226, baseTaxCents: 0 },
                { upToCents: 3_240_000, rate: 0.0322, baseTaxCents: 10_893 },
                { upToCents: 5_040_000, rate: 0.0421, baseTaxCents: 73_329 },
                { upToCents: 6_253_000, rate: 0.0435, baseTaxCents: 149_109 },
                { upToCents: 8_292_000, rate: 0.0448, baseTaxCents: 201_875 },
                { upToCents: Infinity, rate: 0.0460, baseTaxCents: 293_222 },
            ],
            hoh: [
                { upToCents: 343_000, rate: 0.0000, baseTaxCents: 0 },
                { upToCents: 671_000, rate: 0.0226, baseTaxCents: 0 },
                { upToCents: 2_181_000, rate: 0.0322, baseTaxCents: 7_413 },
                { upToCents: 3_161_000, rate: 0.0421, baseTaxCents: 56_035 },
                { upToCents: 4_013_000, rate: 0.0435, baseTaxCents: 97_293 },
                { upToCents: 7_537_000, rate: 0.0448, baseTaxCents: 134_355 },
                { upToCents: Infinity, rate: 0.0460, baseTaxCents: 292_230 },
            ],
        },
        marriedSpouseWorksUsesSingleBrackets: true,
        allowanceValueCents: 244_000,
        note: 'Six graduated brackets (2.26% / 3.22% / 4.21% / 4.35% / 4.48% / 4.60%) over zero-tax threshold ($3,430 single/HoH, $8,190 married) after $2,440 per Form W-4N allowance.',
        source: 'NE DOR 2026 Circular EN (2026_instruct.pdf p. 9 & 2026_percent.pdf pp. 11–13 Table 7 Annual, eff. Jan 1, 2026): $2,440/allowance; Single over $3,430/$6,710/$21,810/$31,610/$40,130/$75,370; Married over $8,190/$13,010/$32,400/$50,400/$62,530/$82,920; matches Biweekly Table 2 ($67.92 single, $118.44 married).',
    },
    /* ── NEW JERSEY — NJ-WT Annual Rate Tables A (Single) & B (MFJ/HoH), $1,000/allowance. ── */
    NJ: {
        kind: 'brackets',
        bracketsByStatus: {
            single: [
                { upToCents: 2_000_000, rate: 0.015, baseTaxCents: 0 },
                { upToCents: 3_500_000, rate: 0.020, baseTaxCents: 30_000 },
                { upToCents: 4_000_000, rate: 0.039, baseTaxCents: 60_000 },
                { upToCents: 7_500_000, rate: 0.061, baseTaxCents: 79_500 },
                { upToCents: 50_000_000, rate: 0.070, baseTaxCents: 293_000 },
                { upToCents: 100_000_000, rate: 0.099, baseTaxCents: 3_268_000 },
                { upToCents: Infinity, rate: 0.118, baseTaxCents: 8_218_000 },
            ],
            married: [
                { upToCents: 2_000_000, rate: 0.015, baseTaxCents: 0 },
                { upToCents: 5_000_000, rate: 0.020, baseTaxCents: 30_000 },
                { upToCents: 7_000_000, rate: 0.027, baseTaxCents: 90_000 },
                { upToCents: 8_000_000, rate: 0.039, baseTaxCents: 144_000 },
                { upToCents: 15_000_000, rate: 0.061, baseTaxCents: 183_000 },
                { upToCents: 50_000_000, rate: 0.070, baseTaxCents: 610_000 },
                { upToCents: 100_000_000, rate: 0.099, baseTaxCents: 3_060_000 },
                { upToCents: Infinity, rate: 0.118, baseTaxCents: 8_010_000 },
            ],
            hoh: [
                { upToCents: 2_000_000, rate: 0.015, baseTaxCents: 0 },
                { upToCents: 5_000_000, rate: 0.020, baseTaxCents: 30_000 },
                { upToCents: 7_000_000, rate: 0.027, baseTaxCents: 90_000 },
                { upToCents: 8_000_000, rate: 0.039, baseTaxCents: 144_000 },
                { upToCents: 15_000_000, rate: 0.061, baseTaxCents: 183_000 },
                { upToCents: 50_000_000, rate: 0.070, baseTaxCents: 610_000 },
                { upToCents: 100_000_000, rate: 0.099, baseTaxCents: 3_060_000 },
                { upToCents: Infinity, rate: 0.118, baseTaxCents: 8_010_000 },
            ],
        },
        marriedSpouseWorksUsesSingleBrackets: true,
        allowanceValueCents: 100_000,
        note: 'NJ-WT Annual Rate Table A (Single/MFS/Step 2, 1.5%–11.8%) and Rate Table B (MFJ/HoH, 1.5%–11.8%) after $1,000 per NJ-W4 withholding allowance. NJ TDI/FLI payroll contributions remain outside state income-tax scope.',
        source: 'NJ Division of Taxation Publication NJ-WT (pp. 24–25 Annual Percentage Method Rate Tables A & B, effective through 2026): $1,000/allowance; Rate A 1.5%/2.0%/3.9%/6.1%/7.0%/9.9%/11.8%; Rate B 1.5%/2.0%/2.7%/3.9%/6.1%/7.0%/9.9%/11.8%.',
    },
    /* ── NEW MEXICO — TRD FYI-104 (2026) 6-bracket schedule (1.5%–5.9%) + federal std ded. ── */
    NM: {
        kind: 'brackets',
        bracketsByStatus: {
            single: [
                { upToCents: 550_000, rate: 0.015, baseTaxCents: 0 },
                { upToCents: 1_650_000, rate: 0.032, baseTaxCents: 8_250 },
                { upToCents: 3_350_000, rate: 0.043, baseTaxCents: 43_450 },
                { upToCents: 6_650_000, rate: 0.047, baseTaxCents: 116_550 },
                { upToCents: 21_000_000, rate: 0.049, baseTaxCents: 271_650 },
                { upToCents: Infinity, rate: 0.059, baseTaxCents: 974_800 },
            ],
            married: [
                { upToCents: 800_000, rate: 0.015, baseTaxCents: 0 },
                { upToCents: 2_500_000, rate: 0.032, baseTaxCents: 12_000 },
                { upToCents: 5_000_000, rate: 0.043, baseTaxCents: 66_400 },
                { upToCents: 10_000_000, rate: 0.047, baseTaxCents: 173_900 },
                { upToCents: 31_500_000, rate: 0.049, baseTaxCents: 408_900 },
                { upToCents: Infinity, rate: 0.059, baseTaxCents: 1_462_400 },
            ],
            hoh: [
                { upToCents: 800_000, rate: 0.015, baseTaxCents: 0 },
                { upToCents: 2_500_000, rate: 0.032, baseTaxCents: 12_000 },
                { upToCents: 5_000_000, rate: 0.043, baseTaxCents: 66_400 },
                { upToCents: 10_000_000, rate: 0.047, baseTaxCents: 173_900 },
                { upToCents: 31_500_000, rate: 0.049, baseTaxCents: 408_900 },
                { upToCents: Infinity, rate: 0.059, baseTaxCents: 1_462_400 },
            ],
        },
        standardDeductionCents: payroll_tax_tables_1.STANDARD_DEDUCTION_CENTS,
        marriedSpouseWorksDeductionCents: payroll_tax_tables_1.STANDARD_DEDUCTION_CENTS.single,
        marriedSpouseWorksUsesSingleBrackets: true,
        note: 'Six graduated brackets (1.5% / 3.2% / 4.3% / 4.7% / 4.9% / 5.9%) after the 2026 federal-aligned standard deduction ($16,100 single/Step 2, $24,150 HoH, $32,200 MFJ) under 2020+ Form W-4.',
        source: 'NM TRD Publication FYI-104 (New Mexico Withholding Tax, 2026) & USDA NFC Bulletin NFC-26-1776874663 (eff. 2026): federal std ded $16,100/$24,150/$32,200; Single 1.5%/3.2%/4.3%/4.7%/4.9%/5.9% over $0/$5.5k/$16.5k/$33.5k/$66.5k/$210k; MFJ/HoH over $0/$8k/$25k/$50k/$100k/$315k.',
    },
    /* ── NEW YORK — NYS-50-T-NYS (1/26) Method II + Method III top flat rates. ── */
    NY: {
        kind: 'brackets',
        bracketsByStatus: {
            single: [
                { upToCents: 850_000, rate: 0.0390, baseTaxCents: 0 },
                { upToCents: 1_170_000, rate: 0.0440, baseTaxCents: 33_200 },
                { upToCents: 1_390_000, rate: 0.0515, baseTaxCents: 47_200 },
                { upToCents: 8_065_000, rate: 0.0540, baseTaxCents: 58_600 },
                { upToCents: 9_680_000, rate: 0.0590, baseTaxCents: 419_000 },
                { upToCents: 10_765_000, rate: 0.0703, baseTaxCents: 514_300 },
                { upToCents: 15_765_000, rate: 0.0753, baseTaxCents: 590_600 },
                { upToCents: 21_540_000, rate: 0.0640, baseTaxCents: 967_300 },
                { upToCents: 26_540_000, rate: 0.1144, baseTaxCents: 1_336_900 },
                { upToCents: Infinity, rate: 0.0735, baseTaxCents: 1_909_100 },
            ],
            married: [
                { upToCents: 850_000, rate: 0.0390, baseTaxCents: 0 },
                { upToCents: 1_170_000, rate: 0.0440, baseTaxCents: 33_200 },
                { upToCents: 1_390_000, rate: 0.0515, baseTaxCents: 47_200 },
                { upToCents: 8_065_000, rate: 0.0540, baseTaxCents: 58_600 },
                { upToCents: 9_680_000, rate: 0.0590, baseTaxCents: 419_000 },
                { upToCents: 10_765_000, rate: 0.0657, baseTaxCents: 514_300 },
                { upToCents: 15_765_000, rate: 0.0707, baseTaxCents: 585_500 },
                { upToCents: 21_155_000, rate: 0.0801, baseTaxCents: 938_800 },
                { upToCents: 32_320_000, rate: 0.0640, baseTaxCents: 1_370_800 },
                { upToCents: 37_320_000, rate: 0.1349, baseTaxCents: 2_085_400 },
                { upToCents: 107_755_000, rate: 0.0735, baseTaxCents: 2_760_000 },
                { upToCents: Infinity, rate: 0.0765, baseTaxCents: 7_936_900 },
            ],
            hoh: [
                { upToCents: 850_000, rate: 0.0390, baseTaxCents: 0 },
                { upToCents: 1_170_000, rate: 0.0440, baseTaxCents: 33_200 },
                { upToCents: 1_390_000, rate: 0.0515, baseTaxCents: 47_200 },
                { upToCents: 8_065_000, rate: 0.0540, baseTaxCents: 58_600 },
                { upToCents: 9_680_000, rate: 0.0590, baseTaxCents: 419_000 },
                { upToCents: 10_765_000, rate: 0.0703, baseTaxCents: 514_300 },
                { upToCents: 15_765_000, rate: 0.0753, baseTaxCents: 590_600 },
                { upToCents: 21_540_000, rate: 0.0640, baseTaxCents: 967_300 },
                { upToCents: 26_540_000, rate: 0.1144, baseTaxCents: 1_336_900 },
                { upToCents: Infinity, rate: 0.0735, baseTaxCents: 1_909_100 },
            ],
        },
        topFlatRateByStatus: {
            single: [{ minCents: 107_755_000, rate: 0.1045 }, { minCents: 500_000_000, rate: 0.1110 }, { minCents: 2_500_000_000, rate: 0.1170 }],
            married: [{ minCents: 215_535_000, rate: 0.1045 }, { minCents: 500_000_000, rate: 0.1110 }, { minCents: 2_500_000_000, rate: 0.1170 }],
            hoh: [{ minCents: 107_755_000, rate: 0.1045 }, { minCents: 500_000_000, rate: 0.1110 }, { minCents: 2_500_000_000, rate: 0.1170 }],
        },
        marriedSpouseWorksUsesSingleBrackets: true,
        standardDeductionCents: { single: 740_000, married: 795_000, hoh: 740_000 },
        marriedSpouseWorksDeductionCents: 740_000,
        allowanceValueCents: 100_000,
        note: 'NYS Method II exact annual brackets + Method III top-income flat rates (10.45%–11.70%) after $7,400 single / $7,950 married deduction and $1,000 per IT-2104 exemption. NYC/Yonkers local taxes and NY DBL/PFL are outside state income-tax scope.',
        source: 'NY DTF Publication NYS-50-T-NYS (1/26, effective Jan 1–Dec 31, 2026, pp. 14–22): Table B $7,400/$7,950 deduction; Table C $1,000/exemption; Method II Annual Schedules + Method III Top Rates (10.45%/11.10%/11.70%); matches p. 16–18 examples.',
    },
    /* ── OHIO — HB 96 Rev. 07/26 (Effective Aug 1, 2026): 1.6%/2.99%/3.4%. ──── */
    OH: {
        kind: 'brackets',
        brackets: [
            { upToCents: 2_605_000, rate: 0.0160 },
            { upToCents: 10_000_000, rate: 0.0299 },
            { upToCents: Infinity, rate: 0.0340 },
        ],
        allowanceValueCents: 65_000,
        note: 'Three brackets (1.60% to $26,050 / 2.99% to $100,000 / 3.40% over $100,000) after $650 per IT 4 exemption. Ohio municipal and school district taxes are outside state-only scope.',
        source: 'Ohio Dept. of Taxation WHT_OptionalComputerFormula_2026.pdf & WHT_PercentageMethod_2026.pdf (Rev. 07/26, effective Aug 1, 2026 under HB 96): TW = gross×PP - $650×exemptions; 1.60%/2.99%/3.40%; matches Tables 1–4.',
    },
    /* ── OKLAHOMA — 0% / 2.50% / 3.50% / 4.50% per-status, $1,000/allowance. ── */
    OK: {
        kind: 'brackets',
        bracketsByStatus: {
            single: [
                { upToCents: 1_010_000, rate: 0.000 },
                { upToCents: 1_125_000, rate: 0.025 },
                { upToCents: 1_355_000, rate: 0.035 },
                { upToCents: Infinity, rate: 0.045 },
            ],
            married: [
                { upToCents: 2_020_000, rate: 0.000 },
                { upToCents: 2_250_000, rate: 0.025 },
                { upToCents: 2_710_000, rate: 0.035 },
                { upToCents: Infinity, rate: 0.045 },
            ],
            hoh: [
                { upToCents: 1_010_000, rate: 0.000 },
                { upToCents: 1_125_000, rate: 0.025 },
                { upToCents: 1_355_000, rate: 0.035 },
                { upToCents: Infinity, rate: 0.045 },
            ],
        },
        marriedSpouseWorksUsesSingleBrackets: true,
        allowanceValueCents: 100_000,
        roundToDollar: true,
        note: 'Four brackets (0% / 2.50% / 3.50% / 4.50%) per status after $1,000 per OK-W-4 allowance; rounds to nearest whole dollar.',
        source: 'Oklahoma Tax Commission 2026 Withholding Tables Packet OW-2 (Rev. 11-2025, effective Jan 1, 2026, pp. 6–9 Table 7): $1,000/allowance; Single 0%/2.5%/3.5%/4.5% over $10,100/$11,250/$13,550; Married over $20,200/$22,500/$27,100; matches p. 7 example ($37).',
    },
    /* ── PENNSYLVANIA — flat, and genuinely bare: no deduction, no exemption. ── */
    PA: {
        kind: 'flat',
        ratePct: 3.07,
        note: 'Flat 3.07% of compensation; Pennsylvania provides no standard deduction and no personal exemption.',
        source: 'PA Dept. of Revenue, Personal Income Tax (retrieved 2026-08-01): "levied at the rate of 3.07 percent"; "does not provide for a standard deduction or personal exemption."',
    },
    /* ── RHODE ISLAND — 3.75% / 4.75% / 5.99%, $1,000/exemption cutoff $290.8k. ── */
    RI: {
        kind: 'brackets',
        brackets: [
            { upToCents: 8_205_000, rate: 0.0375 },
            { upToCents: 18_645_000, rate: 0.0475 },
            { upToCents: Infinity, rate: 0.0599 },
        ],
        allowanceValueCents: 100_000,
        allowanceCutoffAnnualCents: 29_080_000,
        note: 'Three brackets (3.75% to $82,050 / 4.75% to $186,450 / 5.99% over $186,450) for all filing statuses after $1,000 per RI W-4 exemption ($0 exemption above $290,800 annual wages).',
        source: 'RI Division of Taxation 2026 Withholding Tax Booklet (pp. 9–10 Table 7, effective Jan 1, 2026): $1,000/exemption ($0 when annual wages > $290,800); 3.75%/4.75%/5.99% over $82,050/$186,450; matches p. 9 example ($87.57/wk).',
    },
    /* ── SOUTH CAROLINA — 0%/3%/6% after $5,000/allowance + 10% std ded (cap $7,500). ── */
    SC: {
        kind: 'brackets',
        brackets: [
            { upToCents: 364_000, rate: 0.00 },
            { upToCents: 1_823_000, rate: 0.03 },
            { upToCents: Infinity, rate: 0.06 },
        ],
        allowanceValueCents: 500_000,
        pctStandardDeduction: { rate: 0.10, maxCents: 750_000, requiresAllowance: true },
        note: 'Three brackets (0% to $3,640 / 3.0% to $18,230 / 6.0% over $18,230) after $5,000 per allowance plus 10% standard deduction (capped at $7,500) when claiming at least one allowance.',
        source: 'SC DOR Form WH-1603F (Rev. 11/4/25), Formula for Computing South Carolina 2026 Withholding Tax: $5,000/allowance; 10% std deduction up to $7,500 when allowances >= 1 ($0 at 0 allowances); 0%/3%/6% over $3,640/$18,230; matches worked example ($10.58/wk).',
    },
    /* ── UTAH — Pub 14 Rev. 04/26 (S.B. 60 eff. June 1, 2026): 4.45% minus phased credit. ── */
    UT: {
        kind: 'flat',
        ratePct: 4.45,
        phasedCreditByStatus: {
            single: { baseCents: 48_500, thresholdCents: 934_800, phaseoutRate: 0.013 },
            married: { baseCents: 97_000, thresholdCents: 1_869_600, phaseoutRate: 0.013 },
            hoh: { baseCents: 48_500, thresholdCents: 934_800, phaseoutRate: 0.013 },
        },
        marriedSpouseWorksUsesSingleBrackets: true,
        note: 'Flat 4.45% (S.B. 60 eff. June 1, 2026) minus annual base allowance credit ($485 single/HoH/both-working, $970 married one-earner) phased out at 1.3% of wages over $9,348 / $18,696.',
        source: 'UT STC Publication 14 (Rev. 04/26, S.B. 60 eff. June 1, 2026, Annual Schedule 7) & USDA NFC Bulletin NFC-26-1782763921 (eff. 2026 PP 12): 4.45% flat rate minus phased base allowance ($485/$970 less 1.3% over $9,348/$18,696).',
    },
    /* ── VIRGINIA — 2%/3%/5%/5.75% after $8,750 std deduction & $930/exemption. ── */
    VA: {
        kind: 'brackets',
        brackets: [
            { upToCents: 300_000, rate: 0.0200 },
            { upToCents: 500_000, rate: 0.0300 },
            { upToCents: 1_700_000, rate: 0.0500 },
            { upToCents: Infinity, rate: 0.0575 },
        ],
        standardDeductionCents: { single: 875_000, married: 875_000, hoh: 875_000 },
        allowanceValueCents: 93_000,
        note: 'Four graduated brackets (2% / 3% / 5% / 5.75%) after $8,750 annual standard deduction and $930 per VA-4 personal/dependent exemption.',
        source: 'VA Dept. of Taxation Employer Withholding Tables (July 1, 2025 – Dec 31, 2026, pp. 1–2): T = (G×P) - [$8,750 + $930×E1]; 2% to $3,000, 3% to $5,000, 5% to $17,000, 5.75% over $17,000.',
    },
    /* ── VERMONT — four brackets (3.35%–8.75%) per status, $5,400/allowance. ── */
    VT: {
        kind: 'brackets',
        bracketsByStatus: {
            single: [
                { upToCents: 392_500, rate: 0.0000 },
                { upToCents: 5_467_500, rate: 0.0335 },
                { upToCents: 12_677_500, rate: 0.0660 },
                { upToCents: 26_022_500, rate: 0.0760 },
                { upToCents: Infinity, rate: 0.0875 },
            ],
            married: [
                { upToCents: 1_177_500, rate: 0.0000 },
                { upToCents: 9_647_500, rate: 0.0335 },
                { upToCents: 21_652_500, rate: 0.0660 },
                { upToCents: 32_382_500, rate: 0.0760 },
                { upToCents: Infinity, rate: 0.0875 },
            ],
            hoh: [
                { upToCents: 392_500, rate: 0.0000 },
                { upToCents: 5_467_500, rate: 0.0335 },
                { upToCents: 12_677_500, rate: 0.0660 },
                { upToCents: 26_022_500, rate: 0.0760 },
                { upToCents: Infinity, rate: 0.0875 },
            ],
        },
        marriedSpouseWorksUsesSingleBrackets: true,
        allowanceValueCents: 540_000,
        note: 'Four graduated brackets (3.35% / 6.60% / 7.60% / 8.75%) after $5,400 per W-4VT withholding allowance.',
        source: 'VT Dept. of Taxes 2026 Withholding Instructions, Tables, and Charts GB-1210-2026 (pp. 5–6, effective Jan 1, 2026): $5,400/allowance; Single over $3,925/$54,675/$126,775/$260,225; Married over $11,775/$96,475/$216,525/$323,825; matches p. 6 example.',
    },
    /* ── WISCONSIN — 3.54%–7.65% after phased deduction & $400/exemption. ──── */
    WI: {
        kind: 'brackets',
        brackets: [
            { upToCents: 1_276_000, rate: 0.0354 },
            { upToCents: 2_552_000, rate: 0.0465 },
            { upToCents: 28_095_000, rate: 0.0530 },
            { upToCents: Infinity, rate: 0.0765 },
        ],
        phasedDeductionByStatus: {
            single: { baseCents: 670_200, startCents: 1_778_000, endCents: 7_363_000 },
            married: { baseCents: 946_100, startCents: 2_572_700, endCents: 7_303_200 },
            hoh: { baseCents: 670_200, startCents: 1_778_000, endCents: 7_363_000 },
        },
        marriedSpouseWorksUsesSingleBrackets: true,
        allowanceValueCents: 40_000,
        note: 'Four brackets (3.54% / 4.65% / 5.30% / 7.65%) after Wisconsin phased standard deduction ($6,702 single / $9,461 married) and $400 per WT-4 exemption.',
        source: 'WI DOR Publication W-166 (Rev. 1/26, p. 26 Alternate Method): Single deduction $6,702 phasing 12% over $17,780 to $0 at $73,630; Married $9,461 phasing 20% over $25,727 to $0 at $73,032; $400/exemption; 3.54%/4.65%/5.30%/7.65%; matches Examples 1–3 ($7.59, $14.34, $22.08).',
    },
    /* ── WEST VIRGINIA — Form WV IT-100.2A (March 2026) one- vs two-earner. ── */
    WV: {
        kind: 'brackets',
        brackets: [
            { upToCents: 1_000_000, rate: 0.0211 }, { upToCents: 2_500_000, rate: 0.0281 },
            { upToCents: 4_000_000, rate: 0.0316 }, { upToCents: 6_000_000, rate: 0.0422 },
            { upToCents: Infinity, rate: 0.0458 },
        ],
        marriedSpouseWorksBrackets: [
            { upToCents: 750_000, rate: 0.0211 }, { upToCents: 1_875_000, rate: 0.0281 },
            { upToCents: 3_000_000, rate: 0.0316 }, { upToCents: 4_500_000, rate: 0.0422 },
            { upToCents: Infinity, rate: 0.0458 },
        ],
        allowanceValueCents: 200_000,
        note: 'Five brackets (2.11% / 2.81% / 3.16% / 4.22% / 4.58%) with separate one-earner ($10k–$60k) and two-earner ($7.5k–$45k) schedules after $2,000 per IT-104 exemption.',
        source: 'WV Tax Division Form WV IT-100.2A (March 2026, pp. 1–4 Table 5 Annual): $2,000/exemption; One-earner over $10k/$25k/$40k/$60k; Two-earner over $7.5k/$18.75k/$30k/$45k; 2.11%/2.81%/3.16%/4.22%/4.58%.',
    },
};
/** Researched jurisdictions deliberately NOT shipped, so the decision is on the record. */
exports.KNOWN_UNSUPPORTED = [
    {
        code: 'PR',
        reason: 'Puerto Rico income tax withholding is governed by the Puerto Rico Internal Revenue Code (Hacienda Publication 15-PR / Title 13 L.P.R.A.), a separate territorial tax code outside the 50-state + DC federal-aligned payroll scope.',
        source: 'PR Departamento de Hacienda — Employer’s Guide for Income Tax Withholding on Wages (13 L.P.R.A. § 30271); separate Form 499R-4 and territorial tax brackets.',
    },
];
