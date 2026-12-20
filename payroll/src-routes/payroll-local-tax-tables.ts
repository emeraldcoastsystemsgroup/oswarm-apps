/**
 * Primary-source verified 2026 local, county, city, SDI, PFML, and LTC rules — Part A (35 base rules).
 *
 *
 * @module payroll-local-tax-tables
 */

import { SS_WAGE_BASE_CENTS, type FilingStatus } from './payroll-tax-tables';

export type LocalTaxCategory = 'sdi' | 'pfml' | 'ltc' | 'transit' | 'city' | 'county';

export interface LocalTaxBracket {
  upToCents: number;
  rate: number;
  baseTaxCents: number;
}

export interface LocalTaxRule {
  code: string;
  name: string;
  state: string;
  category: LocalTaxCategory;
  kind: 'flat_fica' | 'flat_income' | 'brackets_income' | 'surcharge_state' | 'flat_weekly' | 'flat_monthly' | 'flat_annual';
  rate?: number;
  weeklyFlatCents?: number;
  monthlyFlatCents?: number;
  monthlyThresholdCents?: number;
  annualFlatCents?: number;
  midYearSwitch?: { effectiveDate: string; beforeRate: number; afterRate: number };
  brackets?: LocalTaxBracket[];
  bracketsByStatus?: { single: LocalTaxBracket[]; married: LocalTaxBracket[]; hoh?: LocalTaxBracket[] };
  wageBaseCents?: number | null;
  annualMaxCents?: number | null;
  weeklyCapCents?: number | null;
  stdDedSingleCents?: number;
  stdDedMarriedCents?: number;
  allowanceCents?: number;
  lowIncomeCutoffCents?: number;
  coversStateLocal?: boolean;
  source: string;
  note: string;
}

export interface LocalTaxLine {
  code: string;
  name: string;
  state: string;
  category: LocalTaxCategory | 'unmodelled';
  supported: boolean;
  taxableWagesCents: number;
  cents: number;
  effectiveRatePct: number;
  wageBaseCents: number | null;
  annualMaxCents: number | null;
  capped: boolean;
  source: string;
  note: string;
}

export interface LocalTaxResult {
  totalCents: number;
  items: LocalTaxLine[];
  warnings: string[];
  coveredStates: string[];
}

export interface LocalTaxComputeInput {
  ficaPeriodCents: number;
  statePeriodCents: number;
  ytdWagesCents: number;
  periodsPerYear: number;
  filingStatus: FilingStatus;
  allowances: number;
  stateWithholdingCents: number;
  payDate?: string;
}

const NYC_ANNUAL_BRACKETS: LocalTaxBracket[] = [
  { upToCents: 800_000, rate: 0.0205, baseTaxCents: 0 },
  { upToCents: 870_000, rate: 0.0280, baseTaxCents: 16_400 },
  { upToCents: 1_500_000, rate: 0.0325, baseTaxCents: 18_400 },
  { upToCents: 2_500_000, rate: 0.0395, baseTaxCents: 38_800 },
  { upToCents: 6_000_000, rate: 0.0415, baseTaxCents: 78_300 },
  { upToCents: Infinity, rate: 0.0425, baseTaxCents: 223_600 },
];

export const MD_COUNTY_BASE = {
  state: 'MD',
  category: 'county' as const,
  kind: 'flat_income' as const,
  stdDedSingleCents: 340_000,
  stdDedMarriedCents: 340_000,
  allowanceCents: 320_000,
  lowIncomeCutoffCents: 500_000,
  coversStateLocal: true,
  source: 'MD Comptroller 2026 Employer Withholding Guide (2026 Local Income Tax Rates).',
};

export const IN_COUNTY_BASE = {
  state: 'IN',
  category: 'county' as const,
  kind: 'flat_income' as const,
  allowanceCents: 100_000,
  coversStateLocal: true,
  source: 'IN DOR Departmental Notice #1 (2026 County Local Income Tax Rates).',
};

export const LOCAL_TAX_RULES_A: Record<string, LocalTaxRule> = {
  CA_SDI: {
    code: 'CA_SDI', name: 'California SDI / PFL', state: 'CA', category: 'sdi', kind: 'flat_fica',
    rate: 0.013, wageBaseCents: null,
    source: 'CA EDD 2026 Payroll Tax Rates (SDI 1.3%, no taxable wage ceiling under SB 951).',
    note: '1.30% employee contribution on all subject wages; no annual wage cap in 2026.',
  },
  NY_DBL: {
    code: 'NY_DBL', name: 'New York DBL (Disability)', state: 'NY', category: 'sdi', kind: 'flat_fica',
    rate: 0.005, weeklyCapCents: 60,
    source: 'NY Workers’ Compensation Law § 209 (0.5% of wages, max $0.60/week).',
    note: '0.50% employee contribution capped at $0.60 per week ($1.20 biweekly, $31.20/yr).',
  },
  NY_PFL: {
    code: 'NY_PFL', name: 'New York Paid Family Leave (PFL)', state: 'NY', category: 'pfml', kind: 'flat_fica',
    rate: 0.00432, annualMaxCents: 41_191,
    source: 'NY DFS 2026 Paid Family Leave Rate Decision (0.432%, max $411.91/yr; NYSAWW $1,833.63).',
    note: '0.432% employee contribution capped at $411.91 per calendar year.',
  },
  NJ_TDI: {
    code: 'NJ_TDI', name: 'New Jersey TDI (Temporary Disability)', state: 'NJ', category: 'sdi', kind: 'flat_fica',
    rate: 0.0019, wageBaseCents: 17_110_000, annualMaxCents: 32_509,
    source: 'NJ Dept. of Labor 2026 Tax Rates (TDI employee 0.19% up to $171,100; max $325.09).',
    note: '0.19% employee contribution on wages up to $171,100 ($325.09 annual max).',
  },
  NJ_FLI: {
    code: 'NJ_FLI', name: 'New Jersey FLI (Family Leave)', state: 'NJ', category: 'pfml', kind: 'flat_fica',
    rate: 0.0023, wageBaseCents: 17_110_000, annualMaxCents: 39_353,
    source: 'NJ Dept. of Labor 2026 Tax Rates (FLI employee 0.23% up to $171,100; max $393.53).',
    note: '0.23% employee contribution on wages up to $171,100 ($393.53 annual max).',
  },
  WA_PFML: {
    code: 'WA_PFML', name: 'Washington PFML (Employee Share)', state: 'WA', category: 'pfml', kind: 'flat_fica',
    rate: 0.0113 * 0.7143, wageBaseCents: SS_WAGE_BASE_CENTS,
    source: 'WA ESD 2026 PFML Rate Notice (1.13% total × 71.43% employee share = 0.807159% up to $184,500 OASDI cap).',
    note: '0.807159% employee share of 1.13% total rate up to the $184,500 Social Security cap.',
  },
  WA_CARES: {
    code: 'WA_CARES', name: 'Washington WA Cares Fund (LTC)', state: 'WA', category: 'ltc', kind: 'flat_fica',
    rate: 0.0058, wageBaseCents: null,
    source: 'WA ESD / RCW 50B.04 (0.58% employee-only premium, uncapped).',
    note: '0.58% employee long-term care premium on all subject wages (exempt workers omitted).',
  },
  MA_PFML: {
    code: 'MA_PFML', name: 'Massachusetts PFML (Employee Share)', state: 'MA', category: 'pfml', kind: 'flat_fica',
    rate: 0.0046, wageBaseCents: SS_WAGE_BASE_CENTS,
    source: 'MA DFML 2026 PFML Contribution Rates (0.28% medical + 0.18% family = 0.46% max employee share up to $184,500).',
    note: '0.46% maximum employee share (0.28% medical + 0.18% family) up to $184,500.',
  },
  CT_PFML: {
    code: 'CT_PFML', name: 'Connecticut Paid Leave', state: 'CT', category: 'pfml', kind: 'flat_fica',
    rate: 0.005, wageBaseCents: SS_WAGE_BASE_CENTS,
    source: 'CT Paid Leave Authority 2026 Rate & Cap (0.50% employee contribution up to $184,500 OASDI cap).',
    note: '0.50% employee contribution on wages up to the $184,500 Social Security cap.',
  },
  OR_PFML: {
    code: 'OR_PFML', name: 'Paid Leave Oregon (Employee Share)', state: 'OR', category: 'pfml', kind: 'flat_fica',
    rate: 0.006, wageBaseCents: SS_WAGE_BASE_CENTS,
    source: 'OR Employment Dept 2026 Paid Leave Oregon Rate (60% employee share of 1.0% = 0.60% up to $184,500).',
    note: '0.60% employee share (60% of 1.0% total rate) up to $184,500.',
  },
  CO_FAMLI: {
    code: 'CO_FAMLI', name: 'Colorado FAMLI (Employee Share)', state: 'CO', category: 'pfml', kind: 'flat_fica',
    rate: 0.0044, wageBaseCents: SS_WAGE_BASE_CENTS,
    source: 'CO CDLE FAMLI Division 2026 Rate (50% employee share of 0.88% = 0.44% up to $184,500).',
    note: '0.44% employee share (half of 0.88% 2026 total rate) up to $184,500.',
  },
  HI_TDI: {
    code: 'HI_TDI', name: 'Hawaii TDI (Temporary Disability)', state: 'HI', category: 'sdi', kind: 'flat_fica',
    rate: 0.005, weeklyCapCents: 750,
    source: 'HI DLIR 2026 TDI Notice / HRS § 392-43 (0.50% employee share capped at $7.50/week on $1,500.21 weekly base).',
    note: '0.50% employee contribution capped at $7.50 per week ($15.00 biweekly, $390/yr).',
  },
  RI_TDI: {
    code: 'RI_TDI', name: 'Rhode Island TDI / TCI', state: 'RI', category: 'sdi', kind: 'flat_fica',
    rate: 0.011, wageBaseCents: 10_000_000, annualMaxCents: 110_000,
    source: 'RI DLT 2026 TDI/TCI Rate Notice / R.I. Gen. Laws § 28-40-1 (1.10% up to $100,000; max $1,100.00/yr).',
    note: '1.10% employee-paid TDI/TCI contribution on wages up to $100,000 ($1,100.00 annual max).',
  },
  ME_PFML: {
    code: 'ME_PFML', name: 'Maine Paid Family & Medical Leave', state: 'ME', category: 'pfml', kind: 'flat_fica',
    rate: 0.005, wageBaseCents: SS_WAGE_BASE_CENTS,
    source: 'ME DOL 2026 PFML Rate / 26 M.R.S. § 850-F (0.50% employee share of 1.00% total up to $184,500 OASDI cap).',
    note: '0.50% employee share up to the $184,500 Social Security wage base.',
  },
  DE_PFML: {
    code: 'DE_PFML', name: 'Delaware Paid Leave (PFML)', state: 'DE', category: 'pfml', kind: 'flat_fica',
    rate: 0.004, wageBaseCents: SS_WAGE_BASE_CENTS,
    source: 'DE DOL 2026 Paid Leave / 19 Del. C. § 3705 (0.40% max employee share of 0.80% total up to $184,500 OASDI cap).',
    note: '0.40% maximum employee share (half of 0.80% total rate) up to $184,500.',
  },
  MN_PFML: {
    code: 'MN_PFML', name: 'Minnesota Paid Leave (PFML)', state: 'MN', category: 'pfml', kind: 'flat_fica',
    rate: 0.0044, wageBaseCents: SS_WAGE_BASE_CENTS,
    source: 'MN DEED 2026 Paid Leave Rate (0.44% max employee share of 0.88% total up to $184,500 OASDI cap).',
    note: '0.44% maximum employee share (half of 0.88% total rate) up to $184,500.',
  },
  NY_NYC: {
    code: 'NY_NYC', name: 'New York City Resident Tax', state: 'NY', category: 'city', kind: 'brackets_income',
    brackets: NYC_ANNUAL_BRACKETS, stdDedSingleCents: 500_000, stdDedMarriedCents: 550_000, allowanceCents: 100_000,
    source: 'NY DTF Publication NYS-50-T-NYC (1/26) Method II Exact Calculation Schedule (pp. 24–27).',
    note: 'Progressive 2.05%–4.25% resident schedule after $5,000/$5,500 deduction + $1,000/allowance.',
  },
  NY_YONKERS_RES: {
    code: 'NY_YONKERS_RES', name: 'Yonkers Resident Surcharge', state: 'NY', category: 'city', kind: 'surcharge_state',
    rate: 0.1675,
    source: 'NY DTF Publication NYS-50-T-Y (1/26) — 16.75% of NYS resident tax withheld.',
    note: '16.75% surcharge applied to computed New York State income tax withholding.',
  },
  NY_YONKERS_NONRES: {
    code: 'NY_YONKERS_NONRES', name: 'Yonkers Nonresident Earnings Tax', state: 'NY', category: 'city', kind: 'flat_income',
    rate: 0.005,
    source: 'NY DTF Publication NYS-50-T-Y (1/26) — 0.50% nonresident earnings tax.',
    note: '0.50% flat tax on wages earned within Yonkers by nonresidents.',
  },
  MD_MONTGOMERY: { ...MD_COUNTY_BASE, code: 'MD_MONTGOMERY', name: 'Montgomery County, MD', rate: 0.032, note: '3.20% MD county local income tax on MD taxable wages.' },
  MD_BALTIMORE_CITY: { ...MD_COUNTY_BASE, code: 'MD_BALTIMORE_CITY', name: 'Baltimore City, MD', rate: 0.032, note: '3.20% Baltimore City local income tax on MD taxable wages.' },
  MD_BALTIMORE_COUNTY: { ...MD_COUNTY_BASE, code: 'MD_BALTIMORE_COUNTY', name: 'Baltimore County, MD', rate: 0.032, note: '3.20% Baltimore County local income tax on MD taxable wages.' },
  MD_PRINCE_GEORGES: { ...MD_COUNTY_BASE, code: 'MD_PRINCE_GEORGES', name: 'Prince George’s County, MD', rate: 0.032, note: '3.20% Prince George’s County local income tax on MD taxable wages.' },
  MD_HOWARD: { ...MD_COUNTY_BASE, code: 'MD_HOWARD', name: 'Howard County, MD', rate: 0.032, note: '3.20% Howard County local income tax on MD taxable wages.' },
  IN_MARION: { ...IN_COUNTY_BASE, code: 'IN_MARION', name: 'Marion County (Indianapolis), IN', rate: 0.0202, note: '2.02% County 49 LIT after $1,000/WH-4 exemption.' },
  IN_ALLEN: { ...IN_COUNTY_BASE, code: 'IN_ALLEN', name: 'Allen County (Fort Wayne), IN', rate: 0.0159, note: '1.59% County 02 LIT after $1,000/WH-4 exemption.' },
  IN_LAKE: { ...IN_COUNTY_BASE, code: 'IN_LAKE', name: 'Lake County (Gary/Crown Point), IN', rate: 0.015, note: '1.50% County 45 LIT after $1,000/WH-4 exemption.' },
  IN_HAMILTON: { ...IN_COUNTY_BASE, code: 'IN_HAMILTON', name: 'Hamilton County (Carmel/Noblesville), IN', rate: 0.011, note: '1.10% County 29 LIT after $1,000/WH-4 exemption.' },
  PA_PHILADELPHIA_RES: {
    code: 'PA_PHILADELPHIA_RES', name: 'Philadelphia Resident Wage Tax', state: 'PA', category: 'city', kind: 'flat_fica',
    midYearSwitch: { effectiveDate: '2026-07-01', beforeRate: 0.0374, afterRate: 0.03735 },
    source: 'City of Philadelphia Dept. of Revenue 2026 Wage Tax (3.74% Jan–Jun; 3.735% eff. July 1, 2026).',
    note: '3.74% Jan 1 – Jun 30, 2026; 3.735% from Jul 1, 2026 on gross resident wages.',
  },
  PA_PHILADELPHIA_NONRES: {
    code: 'PA_PHILADELPHIA_NONRES', name: 'Philadelphia Nonresident Wage Tax', state: 'PA', category: 'city', kind: 'flat_fica',
    midYearSwitch: { effectiveDate: '2026-07-01', beforeRate: 0.0343, afterRate: 0.03425 },
    source: 'City of Philadelphia Dept. of Revenue 2026 Wage Tax (3.43% Jan–Jun; 3.425% eff. July 1, 2026).',
    note: '3.43% Jan 1 – Jun 30, 2026; 3.425% from Jul 1, 2026 on Philadelphia work wages.',
  },
  MI_DETROIT_RES: {
    code: 'MI_DETROIT_RES', name: 'Detroit Resident City Tax', state: 'MI', category: 'city', kind: 'flat_income',
    rate: 0.024, allowanceCents: 60_000,
    source: 'MI Treasury 2026 City of Detroit Income Tax Withholding Guide (Form 5527: 2.40%, $600/exemption).',
    note: '2.40% resident tax after $600 annual exemption per Form 5527 allowance.',
  },
  MI_DETROIT_NONRES: {
    code: 'MI_DETROIT_NONRES', name: 'Detroit Nonresident City Tax', state: 'MI', category: 'city', kind: 'flat_income',
    rate: 0.012, allowanceCents: 60_000,
    source: 'MI Treasury 2026 City of Detroit Income Tax Withholding Guide (Form 5527: 1.20%, $600/exemption).',
    note: '1.20% nonresident tax after $600 annual exemption per Form 5527 allowance.',
  },
  OH_COLUMBUS: {
    code: 'OH_COLUMBUS', name: 'Columbus, OH Municipal Tax', state: 'OH', category: 'city', kind: 'flat_fica',
    rate: 0.025,
    source: 'City of Columbus Income Tax Division / CCA (2.50% municipal withholding rate).',
    note: '2.50% flat municipal income tax on gross qualifying wages.',
  },
  OH_CLEVELAND: {
    code: 'OH_CLEVELAND', name: 'Cleveland, OH Municipal Tax', state: 'OH', category: 'city', kind: 'flat_fica',
    rate: 0.025,
    source: 'City of Cleveland / Central Collection Agency CCA (2.50% municipal withholding rate).',
    note: '2.50% flat municipal income tax on gross qualifying wages.',
  },
  OH_CINCINNATI: {
    code: 'OH_CINCINNATI', name: 'Cincinnati, OH Municipal Tax', state: 'OH', category: 'city', kind: 'flat_fica',
    rate: 0.018,
    source: 'City of Cincinnati Income Tax Division (1.80% municipal withholding rate).',
    note: '1.80% flat municipal income tax on gross qualifying wages.',
  },
};
