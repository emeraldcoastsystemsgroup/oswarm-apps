/**
 * Primary-Source Verified 2026 State Quarterly SUTA & Withholding Return Specs
 * covering the Top 21 US States alongside Florida RT-6:
 *   CA, TX, NY, PA, IL, OH, GA, NC, MI, NJ,
 *   VA, WA, AZ, MA, TN, IN, MD, MO, WI, CO.
 *
 * SOURCES (2026 primary-source statutory parameters):
 *   - CA: Cal. Unemp. Ins. Code § 930 ($7,000 UI/ETT base), § 976.6 (0.1% ETT),
 *     SB 951 / CA EDD 2026 (1.30% uncapped SDI), Schedule F+ (1.5%–6.2%, 3.4% new); EDD DE 9 & DE 9C.
 *   - TX: Tex. Lab. Code § 201.082 ($9,000 SUTA base), § 204.006 (2.7% new, 0.25%–6.25%); TWC Form C-3.
 *   - NY: NY Labor Law § 518 ($17,600 2026 UI base), NYSDOL 2026 (0.075% non-FUTA-creditable RSF;
 *     4.025% new-employer UI + 0.075% RSF = 4.10%); NYS DTF Form NYS-45 Parts A/B/C.
 *   - PA: 43 P.S. § 753(x) ($10,000 employer UC base), § 781.4 (0.07% uncapped employee UC),
 *     72 P.S. § 7302 (3.07% PIT); PA L&I Form UC-2/UC-2A & PA DOR Form REV-1667.
 *   - IL: 820 ILCS 405/235 ($14,250 2026 UI base, IDES EA-50; 3.35% new, 0.75%–7.05%); UI-3/40 & IL-941.
 *   - OH: ORC § 4141.01(G) ($9,000 UI base; 2.7% new, 0.4%–10.2%); ODJFS JFS-20125 & OH IT 501.
 *   - GA: O.C.G.A. § 34-8-49 ($9,500 UI base; 2.7% new, 0.04%–8.10%); GDOL DOL-4N & GA DOR Form G-7.
 *   - NC: N.C.G.S. § 96-9.3 ($34,200 2026 UI base; 1.0% new, 0.06%–5.76%); DES NCUI 101 & NCDOR NC-5.
 *   - MI: MCL § 421.44 ($9,000 standard non-delinquent base / $9,500 delinquent; 2.7% new, 0.06%–10.3%);
 *     UIA 1028 & MI Treasury Form 5080.
 *   - NJ: N.J.S.A. 43:21-7 ($44,800 2026 UI/WF base; 2.8% new, 0.5%–5.8%; 0.425% worker UI/WF/SWF;
 *     $171,100 TDI/FLI at 0.19%/0.23%); Form NJ-927 & WR-30.
 *   - VA: Va. Code § 60.2-229 ($8,000 UI base; 2.50% new employer, 0.10%–6.20% base range);
 *     VEC Form FC-20/FC-21 & VA Tax Form VA-5.
 *   - WA: RCW 50.24.010 ($78,200 2026 UI base, WA ESD 2026; 0.27%–6.02% qualified range incl.
 *     social cost & EAF; industry-average new-employer rate); ESD Form EMS 5208A/5208B + WA PFML/WA Cares.
 *   - AZ: A.R.S. § 23-622 ($8,000 UI base; 2.00% new employer, 0.03%–8.36% 2026 DES range);
 *     DES Form UC-018/UC-020 & ADOR Form A1-QRT.
 *   - MA: M.G.L. c. 151A, § 14 ($15,000 UI base; 2.42% standard new employer, 0.56%–18.55% Schedules A–G,
 *     0.056% Workforce Training Fund); MA DUA Quarterly Contribution Report, DOR M-941 & DFML PFML.
 *   - TN: T.C.A. § 50-7-213 ($7,000 UI base; 2.70% new employer, 0.01%–10.00% Table 6);
 *     TDLWD Form LB-0456 / LB-0851 (no wage income tax).
 *   - IN: IC § 22-4-4-2 ($9,500 UI base; 2.50% standard new employer, 0.50%–7.40% experienced range);
 *     DWD Form UC-1/UC-5A & IN DOR Form WH-1 (state + county LIT).
 *   - MD: Md. Lab. & Emp. Code § 8-607 ($8,500 UI base; 2.60% new employer, 0.30%–7.50% Table A);
 *     MD DOL Form OUI 15 & Comptroller Form MW506 (combined state + county local tax).
 *   - MO: RSMo § 288.036 ($9,000 UI base; 2.376% standard new employer, 0.00%–8.10% base range);
 *     DOLIR Form MODES-4 & MO DOR Form MO-941.
 *   - WI: Wis. Stat. § 108.02(26) ($14,000 UI base; 3.05% new employer <$500k / 3.25% >=$500k,
 *     0.00%–12.00% Schedule D); WI DWD Form UCT-101 & WI DOR Form WT-6.
 *   - CO: C.R.S. § 8-70-103 ($30,600 2026 UI base, CDLE 2026; 3.05% new employer, 0.72%–10.85%);
 *     CDLE Form UITR-1, FAMLI & CO DOR Form DR 1094.
 *
 *
 * @module payroll-state-quarterly-specs
 */

import type { FormWorksheet } from './payroll-forms';
import { STATE_QUARTERLY_SPECS_TIER4, type Tier4QuarterlyState } from './payroll-state-quarterly-specs-b';
import { STATE_QUARTERLY_SPECS_TIER5, type Tier5QuarterlyState } from './payroll-state-quarterly-specs-c';

export type Tier1To3QuarterlyState =
  | 'CA' | 'TX' | 'NY' | 'PA' | 'IL' | 'OH' | 'GA' | 'NC' | 'MI' | 'NJ'
  | 'VA' | 'WA' | 'AZ' | 'MA' | 'TN' | 'IN' | 'MD' | 'MO' | 'WI' | 'CO';

export type SupportedQuarterlyState = Tier1To3QuarterlyState | Tier4QuarterlyState | Tier5QuarterlyState;

export interface StateQuarterlySpec {
  code: SupportedQuarterlyState;
  stateName: string;
  formName: string;
  agency: string;
  wageBaseCents: number;
  defaultUiRatePct: number;
  minUiRatePct: number;
  maxUiRatePct: number;
  extraEmployerRatePct?: number;
  extraEmployerLabel?: string;
  employeeSutaRatePct?: number;
  sdiRatePct?: number;
  hasIncomeTaxWithholding: boolean;
  /** Short form identifiers for standardized quarterly line builders. */
  uiFormPrefix?: string;
  whtFormCode?: string;
  whtLabel?: string;
  wageBaseNote?: string;
  citation: string;
}

const STATE_QUARTERLY_SPECS_TIER1_TO_3: Record<Tier1To3QuarterlyState, StateQuarterlySpec> = {
  CA: {
    code: 'CA',
    stateName: 'California',
    formName: 'EDD Form DE 9 & DE 9C (Quarterly Contribution Return and Report of Wages)',
    agency: 'California Employment Development Department (EDD)',
    wageBaseCents: 700_000,
    defaultUiRatePct: 3.40,
    minUiRatePct: 1.50,
    maxUiRatePct: 6.20,
    extraEmployerRatePct: 0.10,
    extraEmployerLabel: 'Employment Training Tax (ETT, 0.1%)',
    sdiRatePct: 1.30,
    hasIncomeTaxWithholding: true,
    citation: 'Cal. Unemp. Ins. Code §§ 930, 976.6; SB 951 / CA EDD 2026 Schedule F+ & SDI (1.30% uncapped)',
  },
  TX: {
    code: 'TX',
    stateName: 'Texas',
    formName: 'TWC Form C-3 (Employer\'s Quarterly Report)',
    agency: 'Texas Workforce Commission (TWC)',
    wageBaseCents: 900_000,
    defaultUiRatePct: 2.70,
    minUiRatePct: 0.25,
    maxUiRatePct: 6.25,
    hasIncomeTaxWithholding: false,
    citation: 'Tex. Lab. Code §§ 201.082, 204.006; TWC 2026 Unemployment Tax Rates',
  },
  NY: {
    code: 'NY',
    stateName: 'New York',
    formName: 'Form NYS-45 (Quarterly Combined Withholding, Wage Reporting & UI Return)',
    agency: 'NYS Department of Taxation and Finance / NYSDOL',
    wageBaseCents: 1_760_000,
    defaultUiRatePct: 4.025,
    minUiRatePct: 0.60,
    maxUiRatePct: 9.825,
    extraEmployerRatePct: 0.075,
    extraEmployerLabel: 'Re-employment Service Fund (0.075%, non-FUTA-creditable)',
    hasIncomeTaxWithholding: true,
    citation: 'NY Labor Law § 518 ($17,600 2026 UI base); NYSDOL 2026 RSF 0.075% & Form NYS-45',
  },
  PA: {
    code: 'PA',
    stateName: 'Pennsylvania',
    formName: 'Form UC-2 / UC-2A & REV-1667 (Quarterly UC & Employer Withholding Return)',
    agency: 'PA Dept. of Labor & Industry / PA Dept. of Revenue',
    wageBaseCents: 1_000_000,
    defaultUiRatePct: 3.822,
    minUiRatePct: 1.419,
    maxUiRatePct: 10.3734,
    employeeSutaRatePct: 0.07,
    hasIncomeTaxWithholding: true,
    citation: '43 P.S. §§ 753(x), 781.4 (2026 $10,000 base & 0.07% employee UC); 72 P.S. § 7302 (3.07% PIT)',
  },
  IL: {
    code: 'IL',
    stateName: 'Illinois',
    formName: 'IDES Form UI-3/40 & IDOR Form IL-941 (Quarterly UI & Withholding Return)',
    agency: 'Illinois Dept. of Employment Security / IL Dept. of Revenue',
    wageBaseCents: 1_425_000,
    defaultUiRatePct: 3.35,
    minUiRatePct: 0.75,
    maxUiRatePct: 7.05,
    hasIncomeTaxWithholding: true,
    citation: '820 ILCS 405/235 ($14,250 2026 UI base, IDES 2026); 35 ILCS 5/701 (IL-941)',
  },
  OH: {
    code: 'OH',
    stateName: 'Ohio',
    formName: 'ODJFS Form JFS-20125 & OH Form IT 501 (Quarterly UI & Withholding Return)',
    agency: 'Ohio Dept. of Job & Family Services / OH Dept. of Taxation',
    wageBaseCents: 900_000,
    defaultUiRatePct: 2.70,
    minUiRatePct: 0.40,
    maxUiRatePct: 10.20,
    hasIncomeTaxWithholding: true,
    citation: 'ORC § 4141.01(G) ($9,000 UI base, ODJFS 2026); ORC § 5747.06 (IT 501)',
  },
  GA: {
    code: 'GA',
    stateName: 'Georgia',
    formName: 'GDOL Form DOL-4N & GA DOR Form G-7 (Quarterly Tax/Wage & Withholding Return)',
    agency: 'Georgia Dept. of Labor / Georgia Dept. of Revenue',
    wageBaseCents: 950_000,
    defaultUiRatePct: 2.70,
    minUiRatePct: 0.04,
    maxUiRatePct: 8.10,
    hasIncomeTaxWithholding: true,
    citation: 'O.C.G.A. § 34-8-49 ($9,500 UI base, GDOL 2026); O.C.G.A. § 48-7-103 (Form G-7)',
  },
  NC: {
    code: 'NC',
    stateName: 'North Carolina',
    formName: 'DES Form NCUI 101 & NCDOR Form NC-5 (Quarterly UI & Withholding Return)',
    agency: 'NC Division of Employment Security / NC Dept. of Revenue',
    wageBaseCents: 3_420_000,
    defaultUiRatePct: 1.00,
    minUiRatePct: 0.06,
    maxUiRatePct: 5.76,
    hasIncomeTaxWithholding: true,
    citation: 'N.C.G.S. § 96-9.3 ($34,200 2026 UI base, NC DES 2026); N.C.G.S. § 105-163.6 (Form NC-5)',
  },
  MI: {
    code: 'MI',
    stateName: 'Michigan',
    formName: 'UIA Form UIA 1028 & MI Treasury Form 5080 (Quarterly UI & Withholding Return)',
    agency: 'Michigan UIA / Michigan Dept. of Treasury',
    wageBaseCents: 900_000,
    defaultUiRatePct: 2.70,
    minUiRatePct: 0.06,
    maxUiRatePct: 10.30,
    hasIncomeTaxWithholding: true,
    citation: 'MCL § 421.44 ($9,000 standard non-delinquent 2026 UI base, MI UIA); MCL § 206.351 (Form 5080)',
  },
  NJ: {
    code: 'NJ',
    stateName: 'New Jersey',
    formName: 'Form NJ-927 & WR-30 (Employer\'s Quarterly Report & Wage Report)',
    agency: 'NJ Div. of Revenue & Enterprise Services / NJDOL',
    wageBaseCents: 4_480_000,
    defaultUiRatePct: 2.80,
    minUiRatePct: 0.50,
    maxUiRatePct: 5.80,
    employeeSutaRatePct: 0.425,
    hasIncomeTaxWithholding: true,
    citation: 'N.J.S.A. 43:21-7 ($44,800 2026 UI/WF base, 0.425% worker UI/WF/SWF, $171,100 TDI/FLI, NJDOL 2026)',
  },
  VA: {
    code: 'VA',
    stateName: 'Virginia',
    formName: 'VEC Form FC-20 / FC-21 & VA Tax Form VA-5 (Quarterly Tax, Payroll & Withholding)',
    agency: 'Virginia Employment Commission (VEC) / Virginia Dept. of Taxation',
    wageBaseCents: 800_000,
    defaultUiRatePct: 2.50,
    minUiRatePct: 0.10,
    maxUiRatePct: 6.20,
    hasIncomeTaxWithholding: true,
    uiFormPrefix: 'FC-20',
    whtFormCode: 'VA-5',
    whtLabel: 'Virginia income tax withheld',
    wageBaseNote: 'Va. Code § 60.2-229 ($8,000 taxable wage base; confirm variable pool/fund-builder factor on VEC notice).',
    citation: 'Va. Code § 60.2-229 ($8,000 UI base, 2.50% new employer, VEC 2026); Va. Code § 58.1-472 (Form VA-5)',
  },
  WA: {
    code: 'WA',
    stateName: 'Washington',
    formName: 'ESD Form EMS 5208A / 5208B & Paid Leave / WA Cares Quarterly Report',
    agency: 'Washington Employment Security Department (ESD)',
    wageBaseCents: 7_820_000,
    defaultUiRatePct: 2.70,
    minUiRatePct: 0.27,
    maxUiRatePct: 6.02,
    hasIncomeTaxWithholding: false,
    uiFormPrefix: 'EMS',
    wageBaseNote: 'RCW 50.24.010 ($78,200 2026 UI wage base; new employers are assigned an industry-average rate by ESD).',
    citation: 'RCW 50.24.010 ($78,200 2026 UI base, 0.27%–6.02% qualified range, WA ESD 2026); RCW 50A & 50B (PFML/WA Cares)',
  },
  AZ: {
    code: 'AZ',
    stateName: 'Arizona',
    formName: 'DES Form UC-018 / UC-020 & ADOR Form A1-QRT (Quarterly UI & Withholding Return)',
    agency: 'Arizona Dept. of Economic Security (DES) / AZ Dept. of Revenue',
    wageBaseCents: 800_000,
    defaultUiRatePct: 2.00,
    minUiRatePct: 0.03,
    maxUiRatePct: 8.36,
    hasIncomeTaxWithholding: true,
    uiFormPrefix: 'UC-018',
    whtFormCode: 'A1-QRT',
    whtLabel: 'Arizona income tax withheld',
    wageBaseNote: 'A.R.S. § 23-622 ($8,000 UI taxable wage base; 2.00% new employer rate).',
    citation: 'A.R.S. § 23-622 ($8,000 UI base, 2.00% new employer, 0.03%–8.36% 2026 DES range); A.R.S. § 43-401 (Form A1-QRT)',
  },
  MA: {
    code: 'MA',
    stateName: 'Massachusetts',
    formName: 'MA DUA Quarterly Contribution Report, DOR Form M-941 & DFML PFML',
    agency: 'MA Dept. of Unemployment Assistance (DUA) / MA DOR & DFML',
    wageBaseCents: 1_500_000,
    defaultUiRatePct: 2.42,
    minUiRatePct: 0.56,
    maxUiRatePct: 18.55,
    extraEmployerRatePct: 0.056,
    extraEmployerLabel: 'Workforce Training Fund (WTF, 0.056%)',
    hasIncomeTaxWithholding: true,
    uiFormPrefix: 'DUA',
    whtFormCode: 'M-941',
    whtLabel: 'Massachusetts income tax withheld',
    wageBaseNote: 'M.G.L. c. 151A, § 14 ($15,000 UI/WTF base; established employers >3 years also remit EMAC on MassTaxConnect/UI Online).',
    citation: 'M.G.L. c. 151A, § 14 ($15,000 UI base, 2.42% new employer, 0.056% WTF, MA DUA 2026); M.G.L. c. 62B (M-941) & c. 175M (PFML)',
  },
  TN: {
    code: 'TN',
    stateName: 'Tennessee',
    formName: 'TDLWD Form LB-0456 / LB-0851 (Quarterly Unemployment Premium & Wage Report)',
    agency: 'Tennessee Dept. of Labor & Workforce Development (TDLWD)',
    wageBaseCents: 700_000,
    defaultUiRatePct: 2.70,
    minUiRatePct: 0.01,
    maxUiRatePct: 10.00,
    hasIncomeTaxWithholding: false,
    uiFormPrefix: 'LB-0456',
    wageBaseNote: 'T.C.A. § 50-7-213 ($7,000 UI base, Table 6 2026; Tennessee levies no wage income tax).',
    citation: 'T.C.A. § 50-7-213 ($7,000 UI base, 2.70% new employer, 0.01%–10.00% Table 6, TDLWD 2026)',
  },
  IN: {
    code: 'IN',
    stateName: 'Indiana',
    formName: 'DWD Form UC-1 / UC-5A & DOR Form WH-1 (Quarterly UI & State/County Withholding)',
    agency: 'Indiana Dept. of Workforce Development (DWD) / IN Dept. of Revenue',
    wageBaseCents: 950_000,
    defaultUiRatePct: 2.50,
    minUiRatePct: 0.50,
    maxUiRatePct: 7.40,
    hasIncomeTaxWithholding: true,
    uiFormPrefix: 'UC-1',
    whtFormCode: 'WH-1 ST',
    whtLabel: 'Indiana state income tax withheld (2.95%)',
    wageBaseNote: 'IC § 22-4-4-2 ($9,500 UI base; 2.50% standard new employer rate).',
    citation: 'IC § 22-4-4-2 ($9,500 UI base, 2.50% new employer, 0.50%–7.40% DWD 2026); IC § 6-3-4-8 (Form WH-1 & County LIT)',
  },
  MD: {
    code: 'MD',
    stateName: 'Maryland',
    formName: 'MD DOL Form OUI 15 & Comptroller Form MW506 (Quarterly UI & Combined Withholding)',
    agency: 'Maryland Div. of Unemployment Insurance / Comptroller of Maryland',
    wageBaseCents: 850_000,
    defaultUiRatePct: 2.60,
    minUiRatePct: 0.30,
    maxUiRatePct: 7.50,
    hasIncomeTaxWithholding: true,
    uiFormPrefix: 'OUI-15',
    whtFormCode: 'MW506 ST',
    whtLabel: 'Maryland state income tax withheld',
    wageBaseNote: 'Md. Lab. & Emp. Code § 8-607 ($8,500 UI base; Table A 0.30%–7.50%).',
    citation: 'Md. Lab. & Emp. Code § 8-607 ($8,500 UI base, 2.60% new employer, Table A, MD DOL 2026); Md. Tax-Gen. § 10-906 (MW506)',
  },
  MO: {
    code: 'MO',
    stateName: 'Missouri',
    formName: 'DOLIR Form MODES-4 & MO DOR Form MO-941 (Quarterly UI & Withholding Return)',
    agency: 'Missouri Div. of Employment Security (DES) / MO Dept. of Revenue',
    wageBaseCents: 900_000,
    defaultUiRatePct: 2.376,
    minUiRatePct: 0.00,
    maxUiRatePct: 8.10,
    hasIncomeTaxWithholding: true,
    uiFormPrefix: 'MODES-4',
    whtFormCode: 'MO-941',
    whtLabel: 'Missouri income tax withheld',
    wageBaseNote: 'RSMo § 288.036 ($9,000 2026 UI base; 2.376% standard new employer rate).',
    citation: 'RSMo § 288.036 ($9,000 UI base, 2.376% new employer, 0.00%–8.10% MO DES 2026); RSMo § 143.221 (Form MO-941)',
  },
  WI: {
    code: 'WI',
    stateName: 'Wisconsin',
    formName: 'WI DWD Form UCT-101 & WI DOR Form WT-6 (Quarterly UI & Withholding Return)',
    agency: 'Wisconsin Dept. of Workforce Development (DWD) / WI Dept. of Revenue',
    wageBaseCents: 1_400_000,
    defaultUiRatePct: 3.05,
    minUiRatePct: 0.00,
    maxUiRatePct: 12.00,
    hasIncomeTaxWithholding: true,
    uiFormPrefix: 'UCT-101',
    whtFormCode: 'WT-6',
    whtLabel: 'Wisconsin income tax withheld',
    wageBaseNote: 'Wis. Stat. § 108.02(26) ($14,000 UI base; new employer 3.05% under $500k payroll or 3.25% at/above $500k).',
    citation: 'Wis. Stat. § 108.02(26) ($14,000 UI base, 3.05%/3.25% new employer, Schedule D, WI DWD 2026); Wis. Stat. § 71.65 (WT-6)',
  },
  CO: {
    code: 'CO',
    stateName: 'Colorado',
    formName: 'CDLE Form UITR-1, FAMLI & CO DOR Form DR 1094 (Quarterly UI, FAMLI & Withholding)',
    agency: 'Colorado Dept. of Labor & Employment (CDLE) / CO Dept. of Revenue',
    wageBaseCents: 3_060_000,
    defaultUiRatePct: 3.05,
    minUiRatePct: 0.72,
    maxUiRatePct: 10.85,
    hasIncomeTaxWithholding: true,
    uiFormPrefix: 'UITR-1',
    whtFormCode: 'DR 1094',
    whtLabel: 'Colorado income tax withheld (4.40%)',
    wageBaseNote: 'C.R.S. § 8-70-103 ($30,600 2026 UI chargeable wage base, CDLE 2026).',
    citation: 'C.R.S. § 8-70-103 ($30,600 2026 UI base, 3.05% new employer, 0.72%–10.85% CDLE 2026); C.R.S. § 8-13.3-507 (FAMLI) & § 39-22-604 (DR 1094)',
  },
};

export const STATE_QUARTERLY_SPECS: Record<SupportedQuarterlyState, StateQuarterlySpec> = {
  ...STATE_QUARTERLY_SPECS_TIER1_TO_3,
  ...STATE_QUARTERLY_SPECS_TIER4,
  ...STATE_QUARTERLY_SPECS_TIER5,
};

export interface StateQuarterlyEmployee {
  employeeId: string;
  name: string;
  ssnLast4: string;
  ssnValid: boolean;
  grossWagesCents: number;
  taxableWagesCents: number;
  excessWagesCents: number;
  stateWithheldCents: number;
  localSdiWithheldCents: number;
  nycWithheldCents: number;
  yonkersWithheldCents: number;
  localExtraWithheldCents: number;
  njTdiWithheldCents: number;
  njFliWithheldCents: number;
  pfmlWithheldCents: number;
  ltcWithheldCents: number;
  countyLocalWithheldCents: number;
}

export interface StateMonthlyHeadcount {
  month: string;
  twelfthDate: string;
  count: number;
}

export interface StateQuarterlyWorksheet extends FormWorksheet {
  stateCode: SupportedQuarterlyState;
  stateName: string;
  agency: string;
  citation: string;
  year: number;
  quarter: number;
  dueDate: string;
  wageBaseCents: number;
  uiRatePct: number;
  rateWithinBounds: boolean;
  totalDueCents: number;
  employees: StateQuarterlyEmployee[];
  employeeCount: number;
  monthlyEmployment: StateMonthlyHeadcount[];
  warnings: string[];
}

export interface StateQuarterlyOptions {
  ratePct?: number;
  ettRatePct?: number;
}

export interface StateQuarterlyFilingInput {
  stateCode: SupportedQuarterlyState;
  year: number;
  quarter: number;
  period: string;
  confirmationNumber: string;
  filedOn: string;
  amountCents: number;
  note: string;
}
