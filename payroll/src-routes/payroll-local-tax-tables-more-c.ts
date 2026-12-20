/**
 * Primary-source verified 2026 local withholding rules — additional Ohio RITA/CCA/municipal
 * income taxes (43 cities -> 127 Ohio municipalities total) and Kentucky county/city
 * occupational license taxes (2 jurisdictions -> 41 KY total), pushing the verified local/SDI/PFML
 * catalog past the 400+ milestone (415 verified 2026 rules).
 *
 *
 * @module payroll-local-tax-tables-more-c
 */

import type { LocalTaxCategory, LocalTaxRule } from './payroll-local-tax-tables';

type OhRow = readonly [code: string, name: string, rate: number, source: string, note: string];
type KyRow = readonly [code: string, name: string, category: LocalTaxCategory, rate: number, source: string, note: string];

/** 43 additional primary-source verified 2026 Ohio RITA, CCA, and municipal income taxes. */
const OH_MORE_C_ROWS: readonly OhRow[] = [
  ['OH_AURORA', 'Aurora City Income Tax, OH', 0.02,
    'RITA 2026 Municipal Tax Rates Table (ritaohio.com): 2.000%.',
    '2.00% Aurora municipal workplace income tax (RITA administered).'],
  ['OH_AVON_LAKE', 'Avon Lake City Income Tax, OH', 0.015,
    'RITA 2026 Municipal Tax Rates Table (ritaohio.com): 1.500%.',
    '1.50% Avon Lake municipal workplace income tax (RITA administered).'],
  ['OH_BEDFORD', 'Bedford City Income Tax, OH', 0.03,
    'RITA 2026 Municipal Tax Rates Table (ritaohio.com): 3.000%.',
    '3.00% Bedford municipal workplace income tax (RITA administered).'],
  ['OH_BEDFORD_HEIGHTS', 'Bedford Heights City Income Tax, OH', 0.02,
    'RITA 2026 Municipal Tax Rates Table (ritaohio.com): 2.000%.',
    '2.00% Bedford Heights municipal workplace income tax (RITA administered).'],
  ['OH_CHARDON', 'Chardon City Income Tax, OH', 0.02,
    'RITA 2026 Municipal Tax Rates Table (ritaohio.com): 2.000%.',
    '2.00% Chardon municipal workplace income tax (RITA administered).'],
  ['OH_CIRCLEVILLE', 'Circleville City Income Tax, OH', 0.025,
    'RITA 2026 Municipal Tax Rates Table (ritaohio.com): 2.500%.',
    '2.50% Circleville municipal workplace income tax (RITA administered).'],
  ['OH_CUYAHOGA_HEIGHTS', 'Cuyahoga Heights Village Income Tax, OH', 0.025,
    'RITA 2026 Municipal Tax Rates Table (ritaohio.com): 2.500%.',
    '2.50% Cuyahoga Heights municipal workplace income tax (RITA administered).'],
  ['OH_ENGLEWOOD', 'Englewood City Income Tax, OH', 0.0175,
    'CCA Division of Taxation 2026 Tax Rate Schedule (ccaohio.gov): 1.75%.',
    '1.75% Englewood municipal workplace income tax (CCA administered).'],
  ['OH_FAIRBORN', 'Fairborn City Income Tax, OH', 0.02,
    'RITA 2026 Municipal Tax Rates Table (ritaohio.com): 2.000%.',
    '2.00% Fairborn municipal workplace income tax (RITA administered).'],
  ['OH_GALION', 'Galion City Income Tax, OH', 0.02,
    'RITA 2026 Municipal Tax Rates Table (ritaohio.com): 2.000%.',
    '2.00% Galion municipal workplace income tax (RITA administered).'],
  ['OH_GROVEPORT', 'Groveport City Income Tax, OH', 0.02,
    'RITA 2026 Municipal Tax Rates Table (ritaohio.com): 2.000%.',
    '2.00% Groveport municipal workplace income tax (RITA administered).'],
  ['OH_HARRISON', 'Harrison City Income Tax, OH', 0.01,
    'RITA 2026 Municipal Tax Rates Table (ritaohio.com): 1.000%.',
    '1.00% Harrison municipal workplace income tax (RITA administered).'],
  ['OH_HUDSON', 'Hudson City Income Tax, OH', 0.02,
    'RITA 2026 Municipal Tax Rates Table (ritaohio.com): 2.000%.',
    '2.00% Hudson municipal workplace income tax (RITA administered).'],
  ['OH_INDEPENDENCE', 'Independence City Income Tax, OH', 0.02,
    'RITA 2026 Municipal Tax Rates Table (ritaohio.com): 2.000%.',
    '2.00% Independence municipal workplace income tax (RITA administered).'],
  ['OH_LOVELAND', 'Loveland City Income Tax, OH', 0.01,
    'RITA 2026 Municipal Tax Rates Table (ritaohio.com): 1.000%.',
    '1.00% Loveland municipal workplace income tax (RITA administered).'],
  ['OH_MACEDONIA', 'Macedonia City Income Tax, OH', 0.025,
    'RITA 2026 Municipal Tax Rates Table (ritaohio.com): 2.500%.',
    '2.50% Macedonia municipal workplace income tax (RITA administered).'],
  ['OH_MAYFIELD_VILLAGE', 'Mayfield Village Income Tax, OH', 0.02,
    'RITA 2026 Municipal Tax Rates Table (ritaohio.com): 2.000%.',
    '2.00% Mayfield Village municipal workplace income tax (RITA administered).'],
  ['OH_MILFORD', 'Milford City Income Tax, OH', 0.01,
    'RITA 2026 Municipal Tax Rates Table (ritaohio.com): 1.000%.',
    '1.00% Milford municipal workplace income tax (RITA administered).'],
  ['OH_NORTH_CANTON', 'North Canton City Income Tax, OH', 0.02,
    'RITA 2026 Municipal Tax Rates Table (ritaohio.com): 2.000% eff. Jan 1, 2026 (up from 1.50%).',
    '2.00% North Canton municipal workplace income tax (increased effective Jan 1, 2026).'],
  ['OH_NORTH_RIDGEVILLE', 'North Ridgeville City Income Tax, OH', 0.01,
    'RITA 2026 Municipal Tax Rates Table (ritaohio.com): 1.000%.',
    '1.00% North Ridgeville municipal workplace income tax (RITA administered).'],
  ['OH_NORWALK', 'Norwalk City Income Tax, OH', 0.015,
    'RITA 2026 Municipal Tax Rates Table (ritaohio.com): 1.500%.',
    '1.50% Norwalk municipal workplace income tax (RITA administered).'],
  ['OH_OAKWOOD', 'Oakwood City Income Tax (Montgomery County), OH', 0.025,
    'RITA 2026 Municipal Tax Rates Table (ritaohio.com): 2.500%.',
    '2.50% Oakwood municipal workplace income tax (RITA administered).'],
  ['OH_OBERLIN', 'Oberlin City Income Tax, OH', 0.025,
    'RITA 2026 Municipal Tax Rates Table (ritaohio.com): 2.500%.',
    '2.50% Oberlin municipal workplace income tax (RITA administered).'],
  ['OH_OXFORD', 'Oxford City Income Tax, OH', 0.02,
    'RITA 2026 Municipal Tax Rates Table (ritaohio.com): 2.000%.',
    '2.00% Oxford municipal workplace income tax (RITA administered).'],
  ['OH_PERRYSBURG', 'Perrysburg City Income Tax, OH', 0.015,
    'City of Perrysburg Income Tax Division (perrysburgoh.gov, 2026): 1.50%.',
    '1.50% Perrysburg municipal workplace income tax (city-administered).'],
  ['OH_POWELL', 'Powell City Income Tax, OH', 0.02,
    'RITA 2026 Municipal Tax Rates Table (ritaohio.com): 2.000%.',
    '2.00% Powell municipal workplace income tax (RITA administered).'],
  ['OH_RAVENNA', 'Ravenna City Income Tax, OH', 0.025,
    'RITA 2026 Municipal Tax Rates Table (ritaohio.com): 2.500%.',
    '2.50% Ravenna municipal workplace income tax (RITA administered).'],
  ['OH_RICHMOND_HEIGHTS', 'Richmond Heights City Income Tax, OH', 0.0225,
    'RITA 2026 Municipal Tax Rates Table (ritaohio.com): 2.250%.',
    '2.25% Richmond Heights municipal workplace income tax (RITA administered).'],
  ['OH_SEVEN_HILLS', 'Seven Hills City Income Tax, OH', 0.025,
    'RITA 2026 Municipal Tax Rates Table (ritaohio.com): 2.500%.',
    '2.50% Seven Hills municipal workplace income tax (RITA administered).'],
  ['OH_SHARONVILLE', 'Sharonville City Income Tax, OH', 0.015,
    'City of Sharonville Tax Office (sharonville.org, 2026): 1.50%.',
    '1.50% Sharonville municipal workplace income tax (city-administered).'],
  ['OH_SOUTH_EUCLID', 'South Euclid City Income Tax, OH', 0.02,
    'RITA 2026 Municipal Tax Rates Table (ritaohio.com): 2.000%.',
    '2.00% South Euclid municipal workplace income tax (RITA administered).'],
  ['OH_STEUBENVILLE', 'Steubenville City Income Tax, OH', 0.02,
    'RITA 2026 Municipal Tax Rates Table (ritaohio.com): 2.000%.',
    '2.00% Steubenville municipal workplace income tax (RITA administered).'],
  ['OH_STREETSBORO', 'Streetsboro City Income Tax, OH', 0.02,
    'RITA 2026 Municipal Tax Rates Table (ritaohio.com): 2.000%.',
    '2.00% Streetsboro municipal workplace income tax (RITA administered).'],
  ['OH_TALLMADGE', 'Tallmadge City Income Tax, OH', 0.0225,
    'City of Tallmadge / RITA 2026 Tax Rates Table (tallmadgeoh.gov, ritaohio.com): 2.250%.',
    '2.25% Tallmadge municipal workplace income tax (RITA administered).'],
  ['OH_UNIVERSITY_HEIGHTS', 'University Heights City Income Tax, OH', 0.025,
    'RITA 2026 Municipal Tax Rates Table (ritaohio.com): 2.500%.',
    '2.50% University Heights municipal workplace income tax (RITA administered).'],
  ['OH_VANDALIA', 'Vandalia City Income Tax, OH', 0.02,
    'City of Vandalia Income Tax Division (vandaliaohio.org, 2026): 2.00%.',
    '2.00% Vandalia municipal workplace income tax (city-administered).'],
  ['OH_VERMILION', 'Vermilion City Income Tax, OH', 0.015,
    'RITA 2026 Municipal Tax Rates Table (ritaohio.com): 1.500%.',
    '1.50% Vermilion municipal workplace income tax (RITA administered).'],
  ['OH_WARRENSVILLE_HEIGHTS', 'Warrensville Heights City Income Tax, OH', 0.026,
    'RITA 2026 Municipal Tax Rates Table (ritaohio.com): 2.600%.',
    '2.60% Warrensville Heights municipal workplace income tax (RITA administered).'],
  ['OH_WICKLIFFE', 'Wickliffe City Income Tax, OH', 0.02,
    'RITA 2026 Municipal Tax Rates Table (ritaohio.com): 2.000%.',
    '2.00% Wickliffe municipal workplace income tax (RITA administered).'],
  ['OH_WILLOUGHBY_HILLS', 'Willoughby Hills City Income Tax, OH', 0.02,
    'RITA 2026 Municipal Tax Rates Table (ritaohio.com): 2.000%.',
    '2.00% Willoughby Hills municipal workplace income tax (RITA administered).'],
  ['OH_WILLOWICK', 'Willowick City Income Tax, OH', 0.02,
    'RITA 2026 Municipal Tax Rates Table (ritaohio.com): 2.000%.',
    '2.00% Willowick municipal workplace income tax (RITA administered).'],
  ['OH_WORTHINGTON', 'Worthington City Income Tax, OH', 0.025,
    'RITA 2026 Municipal Tax Rates Table (ritaohio.com): 2.500%.',
    '2.50% Worthington municipal workplace income tax (RITA administered).'],
  ['OH_YOUNGSTOWN', 'Youngstown City Income Tax, OH', 0.0275,
    'RITA 2026 Municipal Tax Rates Table (ritaohio.com): 2.750%.',
    '2.75% Youngstown municipal workplace income tax (RITA administered).'],
];

/** 2 additional primary-source verified 2026 Kentucky occupational license taxes. */
const KY_MORE_C_ROWS: readonly KyRow[] = [
  ['KY_SCOTT_COUNTY', 'Scott County Occupational License Tax, KY', 'county', 0.01,
    'Georgetown-Scott County Revenue Commission (gscrevenue.org, 2026): 1.00% countywide.',
    '1.00% Scott County occupational tax; stacks with Georgetown (1.00%) for 2.00% combined.'],
  ['KY_VERSAILLES', 'Versailles Occupational License Tax, KY', 'city', 0.015,
    'City of Versailles / KY League of Cities (versailles.ky.gov, 2026): 1.50%.',
    '1.50% Versailles municipal occupational license tax on wages earned inside city limits.'],
];

function buildMoreCRules(): Record<string, LocalTaxRule> {
  const out: Record<string, LocalTaxRule> = {};
  for (const [code, name, rate, source, note] of OH_MORE_C_ROWS) {
    out[code] = { code, name, state: 'OH', category: 'city', kind: 'flat_fica', rate, source, note };
  }
  for (const [code, name, category, rate, source, note] of KY_MORE_C_ROWS) {
    out[code] = { code, name, state: 'KY', category, kind: 'flat_fica', rate, source, note };
  }
  return out;
}

export const LOCAL_TAX_RULES_MORE_C: Record<string, LocalTaxRule> = buildMoreCRules();
