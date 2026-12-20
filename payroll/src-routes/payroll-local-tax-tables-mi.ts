/**
 * Primary-source verified 2026 Michigan Uniform City Income Tax Act (Act 284 of 1964,
 * MCL 141.601 et seq.) rules — all 21 remaining taxing cities (42 resident & nonresident rules,
 * combining with Detroit, Grand Rapids, and Lansing in payroll-local-tax-tables*.ts to reach
 * 24/24 = 100% of Michigan cities imposing a local income tax; 48 MI entries total).
 *
 * Primary sources: Michigan Department of Treasury City Income Tax list (24 taxing cities) and
 * individual municipal city income tax ordinances / withholding guides for resident & nonresident
 * rates (nonresident capped at half of resident rate per MCL 141.611) and per-city personal
 * exemption amounts ($600 baseline; $700 Ionia; $750 Battle Creek, Benton Harbor, Saginaw,
 * Springfield; $1,000 Hudson, Portland; $3,000 Grayling).
 *
 *
 * @module payroll-local-tax-tables-mi
 */

import type { LocalTaxRule } from './payroll-local-tax-tables';

type MiCityRow = readonly [slug: string, name: string, resRate: number, nonresRate: number, exemptionDollars: number, sourceDetail: string];

const MICHIGAN_REMAINING_CITIES: readonly MiCityRow[] = [
  ['HIGHLAND_PARK', 'Highland Park', 0.02, 0.01, 600, 'City of Highland Park Income Tax Ordinance (2.00% res / 1.00% nonres, $600/exemption)'],
  ['SAGINAW', 'Saginaw', 0.015, 0.0075, 750, 'City of Saginaw Income Tax Division (1.50% res / 0.75% nonres, $750/exemption)'],
  ['ALBION', 'Albion', 0.01, 0.005, 600, 'City of Albion Income Tax Ordinance (1.00% res / 0.50% nonres, $600/exemption)'],
  ['BATTLE_CREEK', 'Battle Creek', 0.01, 0.005, 750, 'City of Battle Creek Income Tax Division (1.00% res / 0.50% nonres, $750/exemption)'],
  ['BENTON_HARBOR', 'Benton Harbor', 0.01, 0.005, 750, 'City of Benton Harbor Income Tax Division (1.00% res / 0.50% nonres, $750/exemption)'],
  ['BIG_RAPIDS', 'Big Rapids', 0.01, 0.005, 600, 'City of Big Rapids Income Tax Division (1.00% res / 0.50% nonres, $600/exemption)'],
  ['EAST_LANSING', 'East Lansing', 0.01, 0.005, 600, 'City of East Lansing Income Tax Division (1.00% res / 0.50% nonres, $600/exemption)'],
  ['FLINT', 'Flint', 0.01, 0.005, 600, 'City of Flint Income Tax Division (1.00% res / 0.50% nonres, $600/exemption)'],
  ['GRAYLING', 'Grayling', 0.01, 0.005, 3000, 'City of Grayling Income Tax Ordinance (1.00% res / 0.50% nonres, $3,000/exemption)'],
  ['HAMTRAMCK', 'Hamtramck', 0.01, 0.005, 600, 'City of Hamtramck Income Tax Division (1.00% res / 0.50% nonres, $600/exemption)'],
  ['HUDSON', 'Hudson', 0.01, 0.005, 1000, 'City of Hudson Income Tax Ordinance (1.00% res / 0.50% nonres, $1,000/exemption)'],
  ['IONIA', 'Ionia', 0.01, 0.005, 700, 'City of Ionia Income Tax Ordinance (1.00% res / 0.50% nonres, $700/exemption)'],
  ['JACKSON', 'Jackson', 0.01, 0.005, 600, 'City of Jackson Income Tax Division (1.00% res / 0.50% nonres, $600/exemption)'],
  ['LAPEER', 'Lapeer', 0.01, 0.005, 600, 'City of Lapeer Income Tax Division (1.00% res / 0.50% nonres, $600/exemption)'],
  ['MUSKEGON', 'Muskegon', 0.01, 0.005, 600, 'City of Muskegon Income Tax Division (1.00% res / 0.50% nonres, $600/exemption)'],
  ['MUSKEGON_HEIGHTS', 'Muskegon Heights', 0.01, 0.005, 600, 'City of Muskegon Heights Income Tax Ordinance (1.00% res / 0.50% nonres, $600/exemption)'],
  ['PONTIAC', 'Pontiac', 0.01, 0.005, 600, 'City of Pontiac Income Tax Division (1.00% res / 0.50% nonres, $600/exemption)'],
  ['PORT_HURON', 'Port Huron', 0.01, 0.005, 600, 'City of Port Huron Income Tax Division (1.00% res / 0.50% nonres, $600/exemption)'],
  ['PORTLAND', 'Portland', 0.01, 0.005, 1000, 'City of Portland Income Tax Ordinance (1.00% res / 0.50% nonres, $1,000/exemption)'],
  ['SPRINGFIELD', 'Springfield', 0.01, 0.005, 750, 'City of Springfield Income Tax Ordinance (1.00% res / 0.50% nonres, $750/exemption)'],
  ['WALKER', 'Walker', 0.01, 0.005, 600, 'City of Walker Income Tax Division (1.00% res / 0.50% nonres, $600/exemption)'],
];

function pctLabel(rate: number): string {
  return `${Math.round(rate * 1_000_000) / 10_000}%`;
}

function buildMichiganCityRules(rows: readonly MiCityRow[]): Record<string, LocalTaxRule> {
  const out: Record<string, LocalTaxRule> = {};
  for (const [slug, name, resRate, nonresRate, ex, sourceDetail] of rows) {
    const exCents = ex * 100;
    const source = `MI Uniform City Income Tax Act (MCL 141.601) / ${sourceDetail}.`;
    out[`MI_${slug}_RES`] = {
      code: `MI_${slug}_RES`,
      name: `${name} Resident City Tax, MI`,
      state: 'MI',
      category: 'city',
      kind: 'flat_income',
      rate: resRate,
      allowanceCents: exCents,
      source,
      note: `${pctLabel(resRate)} ${name} resident city income tax after $${ex.toLocaleString('en-US')} annual exemption per allowance.`,
    };
    out[`MI_${slug}_NONRES`] = {
      code: `MI_${slug}_NONRES`,
      name: `${name} Nonresident City Tax, MI`,
      state: 'MI',
      category: 'city',
      kind: 'flat_income',
      rate: nonresRate,
      allowanceCents: exCents,
      source,
      note: `${pctLabel(nonresRate)} ${name} nonresident city income tax on city-sourced wages after $${ex.toLocaleString('en-US')} annual exemption per allowance.`,
    };
  }
  return out;
}

export const LOCAL_TAX_RULES_MI: Record<string, LocalTaxRule> = buildMichiganCityRules(MICHIGAN_REMAINING_CITIES);
