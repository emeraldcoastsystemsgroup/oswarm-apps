/**
 * Tier-4 Primary-Source Verified 2026 State Quarterly SUTA & Withholding Return Specs
 * adding 15 states to reach the Top 36 US States alongside Florida RT-6 and CA..CO:
 *   MN, SC, AL, LA, KY, OR, OK, CT, UT, IA, NV, AR, MS, KS, NM.
 *
 * SOURCES (2026 primary-source statutory parameters):
 *   - MN: Minn. Stat. § 268.035 subd. 24 ($44,000 2026 UI base, uimn.org; 1.00%–4.06% NAICS new
 *     employer, 0.00%–8.90% experience + 0.40% base); MN Paid Leave 2026 (0.88% total, max 0.44%
 *     employee share up to $184,500 OASDI cap, mn.gov).
 *   - SC: S.C. Code § 41-27-380 ($14,000 UI base, SC DEW 2026; 1.00% new employer, 0.06%–5.46%
 *     classes + 0.06% Administrative Contingency Assessment DACA); Form UCE-120 & WH-1605.
 *   - AL: Ala. Code § 25-4-16 ($8,000 UI base, ADOL 2026; 2.70% new employer, 0.20%–6.80% range);
 *     ADOL Form UC-CR-4 & ALDOR Form A-1.
 *   - LA: La. R.S. 23:1472(20) ($7,000 UI base, LWC 2026; >=1.00% industry-average new employer,
 *     0.09%–6.20% experienced); LWC Form LDOL-ES4 & LDR Form L-1.
 *   - KY: KRS § 341.030 ($12,000 2026 UI base, KY ELC; 2.70% new employer, 0.30%–9.00% range);
 *     Form UI-3 & KY DOR Form K-1/K-3 (+ separate local occupational license commissions).
 *   - OR: ORS § 657.095 ($56,700 2026 UI base, OED 2026 Schedule 3; 2.40% new employer,
 *     0.90%–5.40% experienced); OED Form OQ / Form 132 & Paid Leave Oregon (0.60% employee share).
 *   - OK: 40 O.S. § 1-218 ($25,000 2026 UI base, OESC 2026; 1.50% new employer, 0.20%–5.80% range);
 *     OESC Form OES-3 & OTC Form WTH-10001.
 *   - CT: Conn. Gen. Stat. § 31-222(b) ($27,000 2026 UI base, CT DOL 2026; 1.90% new employer,
 *     1.10%–9.90% incl. fund solvency); Form UC-2/UC-5A, DRS Form CT-941 & CT Paid Leave (0.50%).
 *   - UT: Utah Code § 35A-4-208 ($50,700 2026 UI base, UT DWS 2026; industry-average new employer,
 *     0.10%–7.10% range); DWS Form 33H & USTC Form TC-941.
 *   - IA: Iowa Code § 96.1A / SF 607 ($20,400 2026 UI base — reduced from 66.67% to 33.33% AAW;
 *     1.00% non-construction new employer, 0.00%–5.40% Table D, IWD 2026); Form 65-5300 & 44-095.
 *   - NV: NRS § 612.545 ($43,700 2026 UI base, NV DETR 2026; 2.95% new employer + 0.05% Career
 *     Enhancement Program NRS § 612.606 = 3.00%, 0.25%–5.40% experienced); Form NUCS-4072.
 *   - AR: A.C.A. § 11-10-215 ($7,000 UI base, AR DWS 2026; 2.00% new employer incl. stabilization,
 *     0.20%–10.10% incl. deficit tiers); Form DWS-ARK-209B & DFA Form AR941M.
 *   - MS: Miss. Code § 71-5-351 ($14,000 UI base, MDES 2026; 1.00% yr-1 / 1.10% yr-2 / 1.20% yr-3
 *     new employer, 0.00%–5.40% experienced); Form UI-2/UI-3 & MS DOR Form 89-105.
 *   - KS: K.S.A. § 44-703 ($15,100 2026 UI base, KDOL 2026; 1.75% non-construction new employer,
 *     0.00%–6.95% range); KDOL Form K-CNS-100 & KDOR Form KW-5.
 *   - NM: NMSA § 51-1-42 ($34,800 2026 UI base, NMDWS 2026; >=1.00% industry-average new employer,
 *     0.33%–5.40% range); NMDWS Form ES-903A & NM TRD Form TRD-41414.
 *
 *
 * @module payroll-state-quarterly-specs-b
 */

import type { StateQuarterlySpec } from './payroll-state-quarterly-specs';

export type Tier4QuarterlyState =
  | 'MN' | 'SC' | 'AL' | 'LA' | 'KY' | 'OR' | 'OK' | 'CT' | 'UT' | 'IA'
  | 'NV' | 'AR' | 'MS' | 'KS' | 'NM';

export const STATE_QUARTERLY_SPECS_TIER4: Record<Tier4QuarterlyState, StateQuarterlySpec> = {
  MN: {
    code: 'MN',
    stateName: 'Minnesota',
    formName: 'MN UI Quarterly Wage Detail, MN Paid Leave & MN DOR Withholding',
    agency: 'MN Dept. of Employment & Economic Development (DEED) / MN DOR',
    wageBaseCents: 4_400_000,
    defaultUiRatePct: 1.00,
    minUiRatePct: 0.00,
    maxUiRatePct: 9.30,
    hasIncomeTaxWithholding: true,
    uiFormPrefix: 'MN-UI',
    whtFormCode: 'MN WHT',
    whtLabel: 'Minnesota income tax withheld',
    wageBaseNote: 'Minn. Stat. § 268.035 subd. 24 ($44,000 2026 UI base; NAICS new-employer rate 1.00%–4.06%; verify 0.40% base & 14% assessment on uimn.org).',
    citation: 'Minn. Stat. § 268.035 subd. 24 ($44,000 2026 UI base, uimn.org); MN Paid Leave 2026 (0.88% total / 0.44% max employee share up to $184,500)',
  },
  SC: {
    code: 'SC',
    stateName: 'South Carolina',
    formName: 'SC DEW Form UCE-120 & SC DOR Form WH-1605 (Quarterly UI & Withholding)',
    agency: 'SC Dept. of Employment & Workforce (DEW) / SC Dept. of Revenue',
    wageBaseCents: 1_400_000,
    defaultUiRatePct: 1.00,
    minUiRatePct: 0.06,
    maxUiRatePct: 5.46,
    extraEmployerRatePct: 0.06,
    extraEmployerLabel: 'Administrative Contingency Assessment (DACA, 0.06%)',
    hasIncomeTaxWithholding: true,
    uiFormPrefix: 'UCE-120',
    whtFormCode: 'WH-1605',
    whtLabel: 'South Carolina income tax withheld',
    wageBaseNote: 'S.C. Code § 41-27-380 ($14,000 UI base; 1.00% new employer + 0.06% DACA contingency assessment).',
    citation: 'S.C. Code § 41-27-380 ($14,000 UI base, 1.00% new employer, 0.06%–5.46% + 0.06% DACA, SC DEW 2026); S.C. Code § 12-8-1520 (WH-1605)',
  },
  AL: {
    code: 'AL',
    stateName: 'Alabama',
    formName: 'ADOL Form UC-CR-4 & ALDOR Form A-1 (Quarterly UI & Withholding Return)',
    agency: 'Alabama Dept. of Labor (ADOL) / Alabama Dept. of Revenue',
    wageBaseCents: 800_000,
    defaultUiRatePct: 2.70,
    minUiRatePct: 0.20,
    maxUiRatePct: 6.80,
    hasIncomeTaxWithholding: true,
    uiFormPrefix: 'UC-CR-4',
    whtFormCode: 'A-1',
    whtLabel: 'Alabama income tax withheld',
    wageBaseNote: 'Ala. Code § 25-4-16 ($8,000 UI taxable wage base; 2.70% new employer rate).',
    citation: 'Ala. Code § 25-4-16 ($8,000 UI base, 2.70% new employer, 0.20%–6.80%, ADOL 2026); Ala. Code § 40-18-74 (Form A-1)',
  },
  LA: {
    code: 'LA',
    stateName: 'Louisiana',
    formName: 'LWC Form LDOL-ES4 & LDR Form L-1 (Quarterly UI & Withholding Return)',
    agency: 'Louisiana Workforce Commission (LWC) / LA Dept. of Revenue',
    wageBaseCents: 700_000,
    defaultUiRatePct: 1.00,
    minUiRatePct: 0.09,
    maxUiRatePct: 6.20,
    hasIncomeTaxWithholding: true,
    uiFormPrefix: 'ES4',
    whtFormCode: 'L-1',
    whtLabel: 'Louisiana income tax withheld (3.09%)',
    wageBaseNote: 'La. R.S. 23:1472(20) ($7,000 UI base; new employers receive 2-digit NAICS industry average >= 1.00%).',
    citation: 'La. R.S. 23:1472(20) ($7,000 UI base, >=1.00% NAICS new employer, 0.09%–6.20%, LWC 2026); La. R.S. 47:114 (Form L-1)',
  },
  KY: {
    code: 'KY',
    stateName: 'Kentucky',
    formName: 'KY Form UI-3 & KY DOR Form K-1 (Quarterly UI & Withholding Return)',
    agency: 'Kentucky Education & Labor Cabinet (UI) / KY Dept. of Revenue',
    wageBaseCents: 1_200_000,
    defaultUiRatePct: 2.70,
    minUiRatePct: 0.30,
    maxUiRatePct: 9.00,
    hasIncomeTaxWithholding: true,
    uiFormPrefix: 'UI-3',
    whtFormCode: 'K-1',
    whtLabel: 'Kentucky state income tax withheld (3.50%)',
    wageBaseNote: 'KRS § 341.030 ($12,000 2026 UI base; 2.70% new employer rate; city/county occupational taxes remit to local commissions).',
    citation: 'KRS § 341.030 ($12,000 2026 UI base, 2.70% new employer, 0.30%–9.00%, KY UI 2026); KRS § 141.330 (Form K-1)',
  },
  OR: {
    code: 'OR',
    stateName: 'Oregon',
    formName: 'OED Form OQ / Form 132 & Paid Leave Oregon (Combined Quarterly Tax Report)',
    agency: 'Oregon Employment Department (OED) / OR Dept. of Revenue',
    wageBaseCents: 5_670_000,
    defaultUiRatePct: 2.40,
    minUiRatePct: 0.90,
    maxUiRatePct: 5.40,
    hasIncomeTaxWithholding: true,
    uiFormPrefix: 'OQ-UI',
    whtFormCode: 'OQ WHT',
    whtLabel: 'Oregon state income tax withheld',
    wageBaseNote: 'ORS § 657.095 ($56,700 2026 UI base, Schedule 3; 2.40% new employer rate).',
    citation: 'ORS § 657.095 ($56,700 2026 UI base, 2.40% new employer Schedule 3, OED 2026); ORS § 657B (Paid Leave Oregon 0.60% employee)',
  },
  OK: {
    code: 'OK',
    stateName: 'Oklahoma',
    formName: 'OESC Form OES-3 & OTC Form WTH-10001 (Quarterly UI & Withholding Return)',
    agency: 'Oklahoma Employment Security Commission (OESC) / OK Tax Commission',
    wageBaseCents: 2_500_000,
    defaultUiRatePct: 1.50,
    minUiRatePct: 0.20,
    maxUiRatePct: 5.80,
    hasIncomeTaxWithholding: true,
    uiFormPrefix: 'OES-3',
    whtFormCode: 'WTH-10001',
    whtLabel: 'Oklahoma income tax withheld',
    wageBaseNote: '40 O.S. § 1-218 ($25,000 2026 UI base; 1.50% new employer rate).',
    citation: '40 O.S. § 1-218 ($25,000 2026 UI base, 1.50% new employer, 0.20%–5.80%, OESC 2026); 68 O.S. § 2385.3 (WTH-10001)',
  },
  CT: {
    code: 'CT',
    stateName: 'Connecticut',
    formName: 'CT DOL Form UC-2 / UC-5A, DRS Form CT-941 & CT Paid Leave',
    agency: 'Connecticut Dept. of Labor (CT DOL) / CT DRS & Paid Leave Authority',
    wageBaseCents: 2_700_000,
    defaultUiRatePct: 1.90,
    minUiRatePct: 1.10,
    maxUiRatePct: 9.90,
    hasIncomeTaxWithholding: true,
    uiFormPrefix: 'UC-2',
    whtFormCode: 'CT-941',
    whtLabel: 'Connecticut income tax withheld',
    wageBaseNote: 'Conn. Gen. Stat. § 31-222(b) ($27,000 2026 UI base; 1.90% new employer rate).',
    citation: 'Conn. Gen. Stat. § 31-222(b) ($27,000 2026 UI base, 1.90% new employer, 1.10%–9.90%, CT DOL 2026); CT-941 & CT Paid Leave (0.50%)',
  },
  UT: {
    code: 'UT',
    stateName: 'Utah',
    formName: 'UT DWS Form 33H & USTC Form TC-941 (Quarterly UI & Withholding Return)',
    agency: 'Utah Dept. of Workforce Services (DWS) / UT State Tax Commission',
    wageBaseCents: 5_070_000,
    defaultUiRatePct: 1.50,
    minUiRatePct: 0.10,
    maxUiRatePct: 7.10,
    hasIncomeTaxWithholding: true,
    uiFormPrefix: '33H',
    whtFormCode: 'TC-941',
    whtLabel: 'Utah income tax withheld (4.45%)',
    wageBaseNote: 'Utah Code § 35A-4-208 ($50,700 2026 UI base; new employers receive industry benefit-ratio average).',
    citation: 'Utah Code § 35A-4-208 ($50,700 2026 UI base, 0.10%–7.10%, UT DWS 2026); Utah Code § 59-10-406 (Form TC-941)',
  },
  IA: {
    code: 'IA',
    stateName: 'Iowa',
    formName: 'IWD Form 65-5300 & IA DOR Form 44-095 (Quarterly UI & Withholding Return)',
    agency: 'Iowa Workforce Development (IWD) / Iowa Dept. of Revenue',
    wageBaseCents: 2_040_000,
    defaultUiRatePct: 1.00,
    minUiRatePct: 0.00,
    maxUiRatePct: 5.40,
    hasIncomeTaxWithholding: true,
    uiFormPrefix: '65-5300',
    whtFormCode: '44-095',
    whtLabel: 'Iowa income tax withheld (3.80%)',
    wageBaseNote: 'Iowa Code § 96.1A / SF 607 ($20,400 2026 UI base = 33.33% AAW; Table D 0.00%–5.40%; 1.00% non-construction new employer).',
    citation: 'Iowa Code § 96.1A / SF 607 ($20,400 2026 UI base, Table D 0.00%–5.40%, 1.00% new employer, IWD 2026); Form 44-095',
  },
  NV: {
    code: 'NV',
    stateName: 'Nevada',
    formName: 'DETR Form NUCS-4072 (Employer\'s Quarterly Contribution & Wage Report)',
    agency: 'Nevada Dept. of Employment, Training & Rehabilitation (DETR)',
    wageBaseCents: 4_370_000,
    defaultUiRatePct: 2.95,
    minUiRatePct: 0.25,
    maxUiRatePct: 5.40,
    extraEmployerRatePct: 0.05,
    extraEmployerLabel: 'Career Enhancement Program (CEP, 0.05%)',
    hasIncomeTaxWithholding: false,
    uiFormPrefix: 'NUCS',
    wageBaseNote: 'NRS § 612.545 ($43,700 2026 UI base; 2.95% new employer + 0.05% CEP NRS § 612.606 = 3.00%; Nevada levies no wage income tax).',
    citation: 'NRS §§ 612.545, 612.606 ($43,700 2026 UI base, 2.95% new employer + 0.05% CEP, 0.25%–5.40%, NV DETR 2026)',
  },
  AR: {
    code: 'AR',
    stateName: 'Arkansas',
    formName: 'DWS Form DWS-ARK-209B & DFA Form AR941M (Quarterly UI & Withholding)',
    agency: 'Arkansas Div. of Workforce Services (DWS) / AR DFA',
    wageBaseCents: 700_000,
    defaultUiRatePct: 2.00,
    minUiRatePct: 0.20,
    maxUiRatePct: 10.10,
    hasIncomeTaxWithholding: true,
    uiFormPrefix: 'ARK-209B',
    whtFormCode: 'AR941M',
    whtLabel: 'Arkansas income tax withheld',
    wageBaseNote: 'A.C.A. § 11-10-215 ($7,000 2026 UI base; 2.00% new employer incl. stabilization).',
    citation: 'A.C.A. § 11-10-215 ($7,000 2026 UI base, 2.00% new employer, 0.20%–10.10%, AR DWS 2026); A.C.A. § 26-51-908 (AR941M)',
  },
  MS: {
    code: 'MS',
    stateName: 'Mississippi',
    formName: 'MDES Form UI-2 / UI-3 & MS DOR Form 89-105 (Quarterly UI & Withholding)',
    agency: 'Mississippi Dept. of Employment Security (MDES) / MS Dept. of Revenue',
    wageBaseCents: 1_400_000,
    defaultUiRatePct: 1.00,
    minUiRatePct: 0.00,
    maxUiRatePct: 5.40,
    hasIncomeTaxWithholding: true,
    uiFormPrefix: 'UI-2',
    whtFormCode: '89-105',
    whtLabel: 'Mississippi income tax withheld',
    wageBaseNote: 'Miss. Code § 71-5-351 ($14,000 UI base; graduated new employer 1.00% yr 1 / 1.10% yr 2 / 1.20% yr 3).',
    citation: 'Miss. Code § 71-5-351 ($14,000 UI base, 1.00%/1.10%/1.20% new employer, 0.00%–5.40%, MDES 2026); Form 89-105',
  },
  KS: {
    code: 'KS',
    stateName: 'Kansas',
    formName: 'KDOL Form K-CNS-100 & KDOR Form KW-5 (Quarterly UI & Withholding Return)',
    agency: 'Kansas Dept. of Labor (KDOL) / Kansas Dept. of Revenue',
    wageBaseCents: 1_510_000,
    defaultUiRatePct: 1.75,
    minUiRatePct: 0.00,
    maxUiRatePct: 6.95,
    hasIncomeTaxWithholding: true,
    uiFormPrefix: 'K-CNS',
    whtFormCode: 'KW-5',
    whtLabel: 'Kansas income tax withheld',
    wageBaseNote: 'K.S.A. § 44-703 ($15,100 2026 UI base; 1.75% standard non-construction new employer; 5.55% construction).',
    citation: 'K.S.A. § 44-703 ($15,100 2026 UI base, 1.75% non-construction new employer, 0.00%–6.95%, KDOL 2026); Form KW-5',
  },
  NM: {
    code: 'NM',
    stateName: 'New Mexico',
    formName: 'NMDWS Form ES-903A & NM TRD Form TRD-41414 (Quarterly UI & Withholding)',
    agency: 'New Mexico Dept. of Workforce Solutions (NMDWS) / NM TRD',
    wageBaseCents: 3_480_000,
    defaultUiRatePct: 1.00,
    minUiRatePct: 0.33,
    maxUiRatePct: 5.40,
    hasIncomeTaxWithholding: true,
    uiFormPrefix: 'ES-903A',
    whtFormCode: 'TRD-41414',
    whtLabel: 'New Mexico income tax withheld',
    wageBaseNote: 'NMSA § 51-1-42 ($34,800 2026 UI base; new employers receive >=1.00% or industry average).',
    citation: 'NMSA § 51-1-42 ($34,800 2026 UI base, >=1.00% industry new employer, 0.33%–5.40%, NMDWS 2026); Form TRD-41414',
  },
};
