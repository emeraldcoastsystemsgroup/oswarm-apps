"use strict";
/**
 * Tier-5 Primary-Source Verified 2026 State Quarterly SUTA & Withholding Return Specs
 * completing ALL 50 US States + District of Columbia (51/51 jurisdictions) alongside
 * Florida RT-6 and Tiers 1–4 (CA..NM):
 *   NE, ID, WV, HI, NH, ME, MT, RI, DE, SD, ND, AK, DC, VT, WY.
 *
 * SOURCES (2026 primary-source statutory parameters):
 *   - NE: Neb. Rev. Stat. § 48-648.01 ($9,000 standard 2026 UI base / $24,000 Category 20,
 *     dol.nebraska.gov; 1.25% new employer, 0.00%–5.40%); Form UI-11T/UI-11W & Form 941N.
 *   - ID: Idaho Code § 72-1350 ($58,300 2026 UI base, labor.idaho.gov; 1.00% new employer,
 *     0.208%–5.40%); Form TAX020/TAX026 & Form 910.
 *   - WV: W. Va. Code § 21A-5-10 ($9,500 2026 UI base, WorkForce WV; 2.70% new employer,
 *     1.50%–8.50%); Form WVUC-A-154 & Form WV/IT-101Q.
 *   - HI: HRS § 383-61 ($64,500 2026 UI base, Schedule C, labor.hawaii.gov; 2.40% new employer,
 *     0.00%–5.60%); HRS § 392-43 (HI TDI 0.50% up to $7.50/wk on $1,500.21 max weekly base);
 *     Form UC-B6 & Form HW-14.
 *   - NH: RSA 282-A:15 ($14,000 UI base, nhes.nh.gov; 1.70% new employer, 0.10%–7.50%);
 *     Form DES 200 (no state wage income tax).
 *   - ME: 26 M.R.S. § 1043(19) ($12,000 UI base, Schedule A, maine.gov; 2.54% new employer,
 *     0.00%–6.29%); 26 M.R.S. § 850-F (Maine PFML 0.50% employee share up to $184,500 OASDI cap);
 *     Form ME UC-1 & Form 941ME.
 *   - MT: MCA § 39-51-1108 ($47,300 2026 UI base, dli.mt.gov; 1.00% new employer, 0.00%–6.12%);
 *     Form UI-5 & Form MW-1.
 *   - RI: R.I. Gen. Laws § 28-43-7 ($30,800 standard 2026 UI base / $32,300 max-rate tier,
 *     dlt.ri.gov; 1.21% new employer, 0.90%–9.40%); R.I. Gen. Laws § 28-40-1 (RI TDI/TCI 1.10%
 *     employee-paid on first $100,000, max $1,100.00/yr); Form TX-17 & Form RI-941.
 *   - DE: 19 Del. C. § 3302(18) ($14,500 2026 phase-in UI base, labor.delaware.gov; 1.90% new
 *     employer, 0.10%–5.40%); 19 Del. C. § 3705 (DE PFML 0.40% max employee share up to $184,500);
 *     Form UC-8/UC-8A & Form W1Q.
 *   - SD: SDCL § 61-1-46 ($15,000 UI base, dlr.sd.gov; 1.20% new employer, 0.00%–9.39% plus
 *     0.00%–0.55% investment fee); Form 21 (no state wage income tax).
 *   - ND: N.D.C.C. § 52-04-03 ($46,600 2026 UI base = 70% AAW, jobsnd.com; 1.00% non-construction
 *     new employer, 0.08%–9.67%); Form SFN 41263 & Form 306.
 *   - AK: AS § 23.20.175 ($54,200 2026 UI base, labor.alaska.gov; 1.50% standard new employer,
 *     1.00%–5.40%); AS § 23.20.165 (0.50% employee-paid SUTA on $54,200, max $271.00/yr);
 *     Form TQ01C (no state wage income tax).
 *   - DC: D.C. Code § 51-103 ($9,000 UI base, does.dc.gov; 2.70% new employer, 1.90%–7.40%);
 *     D.C. Code § 32-541.03 (DC PFL 0.75% employer-only on uncapped gross wages, employee
 *     deductions prohibited); Form UC-30 & Form FR-900Q.
 *   - VT: 21 V.S.A. § 1321 ($15,400 2026 UI base, labor.vermont.gov; 1.00% new employer,
 *     0.40%–5.40%); Form C-101 & Form WHT-436.
 *   - WY: W.S. § 27-3-503 ($33,800 2026 UI base, dws.wyo.gov; industry-average new employer,
 *     0.18%–8.72%); Form WYO-056/WYO-078 (no state wage income tax).
 *
 *
 * @module payroll-state-quarterly-specs-c
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.STATE_QUARTERLY_SPECS_TIER5 = void 0;
exports.STATE_QUARTERLY_SPECS_TIER5 = {
    NE: {
        code: 'NE',
        stateName: 'Nebraska',
        formName: 'NE DOL Form UI-11T / UI-11W & Form 941N (Quarterly UI & Withholding)',
        agency: 'Nebraska Dept. of Labor (NDOL) / Nebraska Dept. of Revenue',
        wageBaseCents: 900_000,
        defaultUiRatePct: 1.25,
        minUiRatePct: 0.00,
        maxUiRatePct: 5.40,
        hasIncomeTaxWithholding: true,
        uiFormPrefix: 'UI-11T',
        whtFormCode: '941N',
        whtLabel: 'Nebraska income tax withheld',
        wageBaseNote: 'Neb. Rev. Stat. § 48-648.01 ($9,000 standard 2026 UI base; Category 20 high-rate employers use $24,000 per LB428).',
        citation: 'Neb. Rev. Stat. § 48-648.01 ($9,000 standard / $24,000 Cat 20 base, 1.25% new employer, NDOL 2026); Form 941N',
    },
    ID: {
        code: 'ID',
        stateName: 'Idaho',
        formName: 'ID DOL Form TAX020 / TAX026 & Form 910 (Quarterly UI & Withholding)',
        agency: 'Idaho Dept. of Labor / Idaho State Tax Commission',
        wageBaseCents: 5_830_000,
        defaultUiRatePct: 1.00,
        minUiRatePct: 0.208,
        maxUiRatePct: 5.40,
        hasIncomeTaxWithholding: true,
        uiFormPrefix: 'TAX020',
        whtFormCode: '910',
        whtLabel: 'Idaho income tax withheld (5.30%)',
        wageBaseNote: 'Idaho Code § 72-1350 ($58,300 2026 UI taxable wage base; 1.00% standard new employer).',
        citation: 'Idaho Code § 72-1350 ($58,300 2026 UI base, 1.00% new employer, 0.208%–5.40%, labor.idaho.gov 2026); Form 910',
    },
    WV: {
        code: 'WV',
        stateName: 'West Virginia',
        formName: 'WorkForce WV Form WVUC-A-154 & WV/IT-101Q (Quarterly UI & Withholding)',
        agency: 'WorkForce West Virginia / WV State Tax Department',
        wageBaseCents: 950_000,
        defaultUiRatePct: 2.70,
        minUiRatePct: 1.50,
        maxUiRatePct: 8.50,
        hasIncomeTaxWithholding: true,
        uiFormPrefix: 'WVUC',
        whtFormCode: 'IT-101Q',
        whtLabel: 'West Virginia income tax withheld',
        wageBaseNote: 'W. Va. Code § 21A-5-10 ($9,500 2026 UI taxable wage base; 2.70% standard new employer).',
        citation: 'W. Va. Code § 21A-5-10 ($9,500 2026 UI base, 2.70% new employer, 1.50%–8.50%, WorkForce WV 2026); Form WV/IT-101Q',
    },
    HI: {
        code: 'HI',
        stateName: 'Hawaii',
        formName: 'DLIR Form UC-B6, Form HW-14 & HI TDI (Quarterly UI, Withholding & TDI)',
        agency: 'Hawaii Dept. of Labor & Industrial Relations (DLIR) / HI Dept. of Taxation',
        wageBaseCents: 6_450_000,
        defaultUiRatePct: 2.40,
        minUiRatePct: 0.00,
        maxUiRatePct: 5.60,
        hasIncomeTaxWithholding: true,
        uiFormPrefix: 'UC-B6',
        whtFormCode: 'HW-14',
        whtLabel: 'Hawaii income tax withheld',
        wageBaseNote: 'HRS § 383-61 ($64,500 2026 UI base, Contribution Rate Schedule C; 2.40% new employer).',
        citation: 'HRS § 383-61 ($64,500 2026 UI base Schedule C, labor.hawaii.gov); HRS § 392-43 (HI TDI 0.50% max $7.50/wk); Form HW-14',
    },
    NH: {
        code: 'NH',
        stateName: 'New Hampshire',
        formName: 'NHES Form DES 200 (Employer Quarterly Tax & Wage Report)',
        agency: 'New Hampshire Employment Security (NHES)',
        wageBaseCents: 1_400_000,
        defaultUiRatePct: 1.70,
        minUiRatePct: 0.10,
        maxUiRatePct: 7.50,
        hasIncomeTaxWithholding: false,
        uiFormPrefix: 'DES-200',
        wageBaseNote: 'RSA 282-A:15 ($14,000 UI base, nhes.nh.gov; 1.70% new employer; New Hampshire levies no wage income tax).',
        citation: 'RSA 282-A:15 ($14,000 UI base, 1.70% new employer, 0.10%–7.50%, NHES 2026); Form DES 200',
    },
    ME: {
        code: 'ME',
        stateName: 'Maine',
        formName: 'Form ME UC-1, Form 941ME & Maine PFML (Quarterly UI, Withholding & PFML)',
        agency: 'Maine Dept. of Labor / Maine Revenue Services',
        wageBaseCents: 1_200_000,
        defaultUiRatePct: 2.54,
        minUiRatePct: 0.00,
        maxUiRatePct: 6.29,
        hasIncomeTaxWithholding: true,
        uiFormPrefix: 'UC-1',
        whtFormCode: '941ME',
        whtLabel: 'Maine income tax withheld',
        wageBaseNote: '26 M.R.S. § 1043(19) ($12,000 2026 UI base, Schedule A; 2.54% new employer incl. CSSF/UPAF assessments).',
        citation: '26 M.R.S. § 1043(19) ($12,000 UI base Schedule A, maine.gov 2026); 26 M.R.S. § 850-F (Maine PFML 0.50% employee up to $184,500); Form 941ME',
    },
    MT: {
        code: 'MT',
        stateName: 'Montana',
        formName: 'MT DLI Form UI-5 & MT DOR Form MW-1 (Quarterly UI & Withholding)',
        agency: 'Montana Dept. of Labor & Industry / MT Dept. of Revenue',
        wageBaseCents: 4_730_000,
        defaultUiRatePct: 1.00,
        minUiRatePct: 0.00,
        maxUiRatePct: 6.12,
        hasIncomeTaxWithholding: true,
        uiFormPrefix: 'UI-5',
        whtFormCode: 'MW-1',
        whtLabel: 'Montana income tax withheld',
        wageBaseNote: 'MCA § 39-51-1108 ($47,300 2026 UI taxable wage base; new employers assigned industry-average rate).',
        citation: 'MCA § 39-51-1108 ($47,300 2026 UI base, 0.00%–6.12%, dli.mt.gov 2026); Form UI-5 & Form MW-1',
    },
    RI: {
        code: 'RI',
        stateName: 'Rhode Island',
        formName: 'Form TX-17 & Form RI-941 (Quarterly UI, TDI/TCI & Withholding Return)',
        agency: 'RI Dept. of Labor & Training (DLT) / RI Div. of Taxation',
        wageBaseCents: 3_080_000,
        defaultUiRatePct: 1.21,
        minUiRatePct: 0.90,
        maxUiRatePct: 9.40,
        hasIncomeTaxWithholding: true,
        uiFormPrefix: 'TX-17',
        whtFormCode: 'RI-941',
        whtLabel: 'Rhode Island income tax withheld',
        wageBaseNote: 'R.I. Gen. Laws § 28-43-7 ($30,800 standard 2026 UI base; $32,300 for >=9.19% max-rate employers; combined notice includes 0.21% JDF).',
        citation: 'R.I. Gen. Laws § 28-43-7 ($30,800/$32,300 2026 UI base, dlt.ri.gov); § 28-40-1 (RI TDI/TCI 1.10% on $100,000, max $1,100); Form RI-941',
    },
    DE: {
        code: 'DE',
        stateName: 'Delaware',
        formName: 'DE DOL Form UC-8 / UC-8A, Form W1Q & Delaware Paid Leave',
        agency: 'Delaware Dept. of Labor / DE Div. of Revenue',
        wageBaseCents: 1_450_000,
        defaultUiRatePct: 1.90,
        minUiRatePct: 0.10,
        maxUiRatePct: 5.40,
        hasIncomeTaxWithholding: true,
        uiFormPrefix: 'UC-8',
        whtFormCode: 'W1Q',
        whtLabel: 'Delaware income tax withheld',
        wageBaseNote: '19 Del. C. § 3302(18) ($14,500 2026 phase-in UI base, up from $12,500 in 2025; verify annual assessment on labor.delaware.gov).',
        citation: '19 Del. C. § 3302(18) ($14,500 2026 UI base, labor.delaware.gov); 19 Del. C. § 3705 (DE PFML 0.40% max employee up to $184,500); Form W1Q',
    },
    SD: {
        code: 'SD',
        stateName: 'South Dakota',
        formName: 'SD DLR Form 21 (Quarterly Reemployment Assistance Contribution & Wage Report)',
        agency: 'South Dakota Dept. of Labor & Regulation (DLR)',
        wageBaseCents: 1_500_000,
        defaultUiRatePct: 1.20,
        minUiRatePct: 0.00,
        maxUiRatePct: 9.39,
        hasIncomeTaxWithholding: false,
        uiFormPrefix: 'FORM-21',
        wageBaseNote: 'SDCL § 61-1-46 ($15,000 UI base; confirm 0.00%–0.55% investment fee on dlr.sd.gov; South Dakota levies no wage income tax).',
        citation: 'SDCL § 61-1-46 ($15,000 UI base, 1.20% new employer + investment fee, 0.00%–9.39%, dlr.sd.gov 2026); Form 21',
    },
    ND: {
        code: 'ND',
        stateName: 'North Dakota',
        formName: 'Job Service ND Form SFN 41263 & Form 306 (Quarterly UI & Withholding)',
        agency: 'Job Service North Dakota / ND Office of State Tax Commissioner',
        wageBaseCents: 4_660_000,
        defaultUiRatePct: 1.00,
        minUiRatePct: 0.08,
        maxUiRatePct: 9.67,
        hasIncomeTaxWithholding: true,
        uiFormPrefix: 'SFN-41263',
        whtFormCode: '306',
        whtLabel: 'North Dakota income tax withheld',
        wageBaseNote: 'N.D.C.C. § 52-04-03 ($46,600 2026 UI base = 70% statewide AAW; 1.00% non-construction new employer; 9.67% new construction).',
        citation: 'N.D.C.C. § 52-04-03 ($46,600 2026 UI base, 1.00% non-construction new employer, 0.08%–9.67%, jobsnd.com 2026); Form 306',
    },
    AK: {
        code: 'AK',
        stateName: 'Alaska',
        formName: 'AK DOLWD Form TQ01C (Quarterly Contribution Report — Employer & Employee UI)',
        agency: 'Alaska Dept. of Labor & Workforce Development (DOLWD)',
        wageBaseCents: 5_420_000,
        defaultUiRatePct: 1.50,
        minUiRatePct: 1.00,
        maxUiRatePct: 5.40,
        employeeSutaRatePct: 0.50,
        hasIncomeTaxWithholding: false,
        uiFormPrefix: 'TQ01C',
        wageBaseNote: 'AS § 23.20.175 ($54,200 2026 UI base; 0.50% employee-paid SUTA max $271.00/yr per AS § 23.20.165; no state wage income tax).',
        citation: 'AS §§ 23.20.165, 23.20.175 ($54,200 2026 UI base, 1.00%–5.40% employer, 0.50% employee SUTA max $271.00, labor.alaska.gov 2026)',
    },
    DC: {
        code: 'DC',
        stateName: 'District of Columbia',
        formName: 'DOES Form UC-30, DC PFL & OTR Form FR-900Q (Quarterly UI, PFL & Withholding)',
        agency: 'DC Dept. of Employment Services (DOES) / DC Office of Tax & Revenue (OTR)',
        wageBaseCents: 900_000,
        defaultUiRatePct: 2.70,
        minUiRatePct: 1.90,
        maxUiRatePct: 7.40,
        hasIncomeTaxWithholding: true,
        uiFormPrefix: 'UC-30',
        whtFormCode: 'FR-900Q',
        whtLabel: 'District of Columbia income tax withheld',
        wageBaseNote: 'D.C. Code § 51-103 ($9,000 UI base, 2.70% new employer) & § 32-541.03 (0.75% employer-only DC Paid Family Leave on uncapped gross wages).',
        citation: 'D.C. Code § 51-103 ($9,000 UI base, 1.90%–7.40%, does.dc.gov 2026); § 32-541.03 (0.75% employer-only DC PFL uncapped); Form FR-900Q',
    },
    VT: {
        code: 'VT',
        stateName: 'Vermont',
        formName: 'VT DOL Form C-101 & Form WHT-436 (Quarterly UI & Withholding Reconciliation)',
        agency: 'Vermont Dept. of Labor / Vermont Dept. of Taxes',
        wageBaseCents: 1_540_000,
        defaultUiRatePct: 1.00,
        minUiRatePct: 0.40,
        maxUiRatePct: 5.40,
        hasIncomeTaxWithholding: true,
        uiFormPrefix: 'C-101',
        whtFormCode: 'WHT-436',
        whtLabel: 'Vermont income tax withheld',
        wageBaseNote: '21 V.S.A. § 1321 ($15,400 2026 UI base, up from $14,800 in 2025; 1.00% standard new employer).',
        citation: '21 V.S.A. § 1321 ($15,400 2026 UI base, 1.00% new employer, 0.40%–5.40%, labor.vermont.gov 2026); Form WHT-436',
    },
    WY: {
        code: 'WY',
        stateName: 'Wyoming',
        formName: 'WY DWS Form WYO-056 / WYO-078 (Quarterly Unemployment Insurance Summary)',
        agency: 'Wyoming Dept. of Workforce Services (DWS)',
        wageBaseCents: 3_380_000,
        defaultUiRatePct: 1.20,
        minUiRatePct: 0.18,
        maxUiRatePct: 8.72,
        hasIncomeTaxWithholding: false,
        uiFormPrefix: 'WYO-056',
        wageBaseNote: 'W.S. § 27-3-503 ($33,800 2026 UI base, dws.wyo.gov; industry-average new employer; Wyoming levies no wage income tax).',
        citation: 'W.S. § 27-3-503 ($33,800 2026 UI base, 0.18%–8.72%, dws.wyo.gov 2026); Form WYO-056 / WYO-078',
    },
};
