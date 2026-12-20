"use strict";
/**
 * Primary-source verified 2026 local, county, and city withholding rules — Part B (35 additional rules):
 * completes ALL 24/24 Maryland counties (+ Baltimore City & MD Nonresident, including Anne Arundel
 * and Frederick County graduated brackets) plus major 2026 OH, PA Act 32, MI, and KY municipal taxes.
 *
 *
 * @module payroll-local-tax-tables-b
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.LOCAL_TAX_RULES_B = void 0;
const payroll_local_tax_tables_1 = require("./payroll-local-tax-tables");
const MD_ANNE_ARUNDEL_SINGLE = [
    { upToCents: 5_000_000, rate: 0.027, baseTaxCents: 0 },
    { upToCents: 40_000_000, rate: 0.0294, baseTaxCents: 135_000 },
    { upToCents: Infinity, rate: 0.032, baseTaxCents: 1_164_000 },
];
const MD_ANNE_ARUNDEL_MARRIED = [
    { upToCents: 7_500_000, rate: 0.027, baseTaxCents: 0 },
    { upToCents: 48_000_000, rate: 0.0294, baseTaxCents: 202_500 },
    { upToCents: Infinity, rate: 0.032, baseTaxCents: 1_393_200 },
];
const MD_FREDERICK_SINGLE = [
    { upToCents: 2_500_000, rate: 0.0225, baseTaxCents: 0 },
    { upToCents: 5_000_000, rate: 0.0275, baseTaxCents: 56_250 },
    { upToCents: 15_000_000, rate: 0.0296, baseTaxCents: 125_000 },
    { upToCents: Infinity, rate: 0.032, baseTaxCents: 421_000 },
];
const MD_FREDERICK_MARRIED = [
    { upToCents: 2_500_000, rate: 0.0225, baseTaxCents: 0 },
    { upToCents: 10_000_000, rate: 0.0275, baseTaxCents: 56_250 },
    { upToCents: 25_000_000, rate: 0.0296, baseTaxCents: 262_500 },
    { upToCents: Infinity, rate: 0.032, baseTaxCents: 706_500 },
];
exports.LOCAL_TAX_RULES_B = {
    // ── Remaining 19 Maryland Counties + Special Nonresident (24/24 MD coverage) ─
    MD_ALLEGANY: { ...payroll_local_tax_tables_1.MD_COUNTY_BASE, code: 'MD_ALLEGANY', name: 'Allegany County, MD', rate: 0.032, note: '3.20% Allegany County 2026 local income tax (increased from 3.03%).' },
    MD_ANNE_ARUNDEL: {
        ...payroll_local_tax_tables_1.MD_COUNTY_BASE, code: 'MD_ANNE_ARUNDEL', name: 'Anne Arundel County, MD', kind: 'brackets_income',
        bracketsByStatus: { single: MD_ANNE_ARUNDEL_SINGLE, married: MD_ANNE_ARUNDEL_MARRIED, hoh: MD_ANNE_ARUNDEL_MARRIED },
        source: 'MD Comptroller 2026 Employer Withholding Guide (Anne Arundel County graduated 2.70% / 2.94% / 3.20% schedule).',
        note: 'Graduated 2.70% / 2.94% / 3.20% schedule (Single $50k/$400k; MFJ/HoH $75k/$480k).',
    },
    MD_CALVERT: { ...payroll_local_tax_tables_1.MD_COUNTY_BASE, code: 'MD_CALVERT', name: 'Calvert County, MD', rate: 0.032, note: '3.20% Calvert County local income tax on MD taxable wages.' },
    MD_CAROLINE: { ...payroll_local_tax_tables_1.MD_COUNTY_BASE, code: 'MD_CAROLINE', name: 'Caroline County, MD', rate: 0.032, note: '3.20% Caroline County local income tax on MD taxable wages.' },
    MD_CARROLL: { ...payroll_local_tax_tables_1.MD_COUNTY_BASE, code: 'MD_CARROLL', name: 'Carroll County, MD', rate: 0.0303, note: '3.03% Carroll County local income tax on MD taxable wages.' },
    MD_CECIL: { ...payroll_local_tax_tables_1.MD_COUNTY_BASE, code: 'MD_CECIL', name: 'Cecil County, MD', rate: 0.0274, note: '2.74% Cecil County local income tax on MD taxable wages.' },
    MD_CHARLES: { ...payroll_local_tax_tables_1.MD_COUNTY_BASE, code: 'MD_CHARLES', name: 'Charles County, MD', rate: 0.0303, note: '3.03% Charles County local income tax on MD taxable wages.' },
    MD_DORCHESTER: { ...payroll_local_tax_tables_1.MD_COUNTY_BASE, code: 'MD_DORCHESTER', name: 'Dorchester County, MD', rate: 0.033, note: '3.30% Dorchester County local income tax (MD statutory ceiling / missing-MW507 rate).' },
    MD_FREDERICK: {
        ...payroll_local_tax_tables_1.MD_COUNTY_BASE, code: 'MD_FREDERICK', name: 'Frederick County, MD', kind: 'brackets_income',
        bracketsByStatus: { single: MD_FREDERICK_SINGLE, married: MD_FREDERICK_MARRIED, hoh: MD_FREDERICK_MARRIED },
        source: 'MD Comptroller 2026 Withholding Tax Facts (Frederick County graduated 2.25% / 2.75% / 2.96% / 3.20% schedule).',
        note: 'Graduated 2.25% / 2.75% / 2.96% / 3.20% schedule (Single $25k/$50k/$150k; MFJ/HoH $25k/$100k/$250k).',
    },
    MD_GARRETT: { ...payroll_local_tax_tables_1.MD_COUNTY_BASE, code: 'MD_GARRETT', name: 'Garrett County, MD', rate: 0.0265, note: '2.65% Garrett County local income tax on MD taxable wages.' },
    MD_HARFORD: { ...payroll_local_tax_tables_1.MD_COUNTY_BASE, code: 'MD_HARFORD', name: 'Harford County, MD', rate: 0.0306, note: '3.06% Harford County local income tax on MD taxable wages.' },
    MD_KENT: { ...payroll_local_tax_tables_1.MD_COUNTY_BASE, code: 'MD_KENT', name: 'Kent County, MD', rate: 0.033, note: '3.30% Kent County 2026 local income tax (MD statutory ceiling).' },
    MD_QUEEN_ANNES: { ...payroll_local_tax_tables_1.MD_COUNTY_BASE, code: 'MD_QUEEN_ANNES', name: 'Queen Anne’s County, MD', rate: 0.032, note: '3.20% Queen Anne’s County local income tax on MD taxable wages.' },
    MD_SOMERSET: { ...payroll_local_tax_tables_1.MD_COUNTY_BASE, code: 'MD_SOMERSET', name: 'Somerset County, MD', rate: 0.032, note: '3.20% Somerset County local income tax on MD taxable wages.' },
    MD_ST_MARYS: { ...payroll_local_tax_tables_1.MD_COUNTY_BASE, code: 'MD_ST_MARYS', name: 'St. Mary’s County, MD', rate: 0.03, note: '3.00% St. Mary’s County local income tax on MD taxable wages.' },
    MD_TALBOT: { ...payroll_local_tax_tables_1.MD_COUNTY_BASE, code: 'MD_TALBOT', name: 'Talbot County, MD', rate: 0.024, note: '2.40% Talbot County local income tax on MD taxable wages.' },
    MD_WASHINGTON: { ...payroll_local_tax_tables_1.MD_COUNTY_BASE, code: 'MD_WASHINGTON', name: 'Washington County, MD', rate: 0.028, note: '2.80% Washington County local income tax on MD taxable wages.' },
    MD_WICOMICO: { ...payroll_local_tax_tables_1.MD_COUNTY_BASE, code: 'MD_WICOMICO', name: 'Wicomico County, MD', rate: 0.032, note: '3.20% Wicomico County local income tax on MD taxable wages.' },
    MD_WORCESTER: { ...payroll_local_tax_tables_1.MD_COUNTY_BASE, code: 'MD_WORCESTER', name: 'Worcester County, MD', rate: 0.0225, note: '2.25% Worcester County local income tax (lowest county rate in MD).' },
    MD_NONRESIDENT: { ...payroll_local_tax_tables_1.MD_COUNTY_BASE, code: 'MD_NONRESIDENT', name: 'Maryland Special Nonresident Tax', rate: 0.0225, note: '2.25% MD special nonresident tax rate in lieu of county local tax (Md. Tax-Gen. § 10-106.1).' },
    // ── Major Ohio Municipal Income Taxes ────────────────────────────────────
    OH_TOLEDO: {
        code: 'OH_TOLEDO', name: 'Toledo, OH Municipal Tax', state: 'OH', category: 'city', kind: 'flat_fica',
        rate: 0.025,
        source: 'City of Toledo Division of Taxation / Ohio Dept. of Taxation 2026 Municipal Tax Table (2.50%).',
        note: '2.50% flat municipal income tax on qualifying wages.',
    },
    OH_AKRON: {
        code: 'OH_AKRON', name: 'Akron, OH Municipal Tax', state: 'OH', category: 'city', kind: 'flat_fica',
        rate: 0.025,
        source: 'City of Akron Income Tax Division / Ohio Dept. of Taxation 2026 Municipal Tax Table (2.50%).',
        note: '2.50% flat municipal income tax on qualifying wages.',
    },
    OH_DAYTON: {
        code: 'OH_DAYTON', name: 'Dayton, OH Municipal Tax', state: 'OH', category: 'city', kind: 'flat_fica',
        rate: 0.025,
        source: 'City of Dayton Division of Revenue & Taxation 2026 Rate (2.25% base + 0.25% levy = 2.50%).',
        note: '2.50% flat municipal income tax on qualifying wages.',
    },
    // ── Pennsylvania Act 32 Major City EIT Schedules ─────────────────────────
    PA_PITTSBURGH_RES: {
        code: 'PA_PITTSBURGH_RES', name: 'Pittsburgh Resident EIT, PA', state: 'PA', category: 'city', kind: 'flat_fica',
        rate: 0.03,
        source: 'PA DCED Act 32 Official Tax Register & City of Pittsburgh 2026 EIT (1.00% City + 2.00% PSD = 3.00%).',
        note: '3.00% resident Earned Income Tax (1.00% City of Pittsburgh + 2.00% Pittsburgh School District).',
    },
    PA_PITTSBURGH_NONRES: {
        code: 'PA_PITTSBURGH_NONRES', name: 'Pittsburgh Nonresident EIT, PA', state: 'PA', category: 'city', kind: 'flat_fica',
        rate: 0.01,
        source: 'PA DCED Act 32 Official Tax Register & City of Pittsburgh 2026 Nonresident EIT (1.00%).',
        note: '1.00% nonresident Earned Income Tax on wages earned in Pittsburgh (higher-of Act 32 rule applies).',
    },
    PA_ALLENTOWN_RES: {
        code: 'PA_ALLENTOWN_RES', name: 'Allentown Resident EIT, PA', state: 'PA', category: 'city', kind: 'flat_fica',
        rate: 0.01975,
        source: 'PA DCED Act 32 Official Tax Register 2026 (City of Allentown / Allentown SD combined 1.975%).',
        note: '1.975% combined resident Earned Income Tax under PA Act 32.',
    },
    PA_SCRANTON_RES: {
        code: 'PA_SCRANTON_RES', name: 'Scranton Resident EIT, PA', state: 'PA', category: 'city', kind: 'flat_fica',
        rate: 0.034,
        source: 'PA DCED Act 32 Official Tax Register 2026 (City of Scranton / Scranton SD combined 3.40%).',
        note: '3.40% combined resident Earned Income Tax under PA Act 32.',
    },
    // ── Michigan Major City Income Taxes (Uniform City Income Tax Ordinance) ─
    MI_GRAND_RAPIDS_RES: {
        code: 'MI_GRAND_RAPIDS_RES', name: 'Grand Rapids Resident City Tax, MI', state: 'MI', category: 'city', kind: 'flat_income',
        rate: 0.015, allowanceCents: 60_000,
        source: 'City of Grand Rapids Income Tax Dept. / MCL 141.631 2026 (1.50% resident, $600/exemption).',
        note: '1.50% resident city tax after $600 annual exemption per allowance.',
    },
    MI_GRAND_RAPIDS_NONRES: {
        code: 'MI_GRAND_RAPIDS_NONRES', name: 'Grand Rapids Nonresident City Tax, MI', state: 'MI', category: 'city', kind: 'flat_income',
        rate: 0.0075, allowanceCents: 60_000,
        source: 'City of Grand Rapids Income Tax Dept. / MCL 141.631 2026 (0.75% nonresident, $600/exemption).',
        note: '0.75% nonresident city tax after $600 annual exemption per allowance.',
    },
    MI_LANSING_RES: {
        code: 'MI_LANSING_RES', name: 'Lansing Resident City Tax, MI', state: 'MI', category: 'city', kind: 'flat_income',
        rate: 0.01, allowanceCents: 60_000,
        source: 'City of Lansing Income Tax Division / MCL 141.631 2026 (1.00% resident, $600/exemption).',
        note: '1.00% resident city tax after $600 annual exemption per allowance.',
    },
    MI_LANSING_NONRES: {
        code: 'MI_LANSING_NONRES', name: 'Lansing Nonresident City Tax, MI', state: 'MI', category: 'city', kind: 'flat_income',
        rate: 0.005, allowanceCents: 60_000,
        source: 'City of Lansing Income Tax Division / MCL 141.631 2026 (0.50% nonresident, $600/exemption).',
        note: '0.50% nonresident city tax after $600 annual exemption per allowance.',
    },
    // ── Kentucky Local Occupational License Taxes ────────────────────────────
    KY_LOUISVILLE_RES: {
        code: 'KY_LOUISVILLE_RES', name: 'Louisville Metro Resident Occupational Tax, KY', state: 'KY', category: 'city', kind: 'flat_fica',
        rate: 0.022,
        source: 'Louisville Metro Revenue Commission 2026 Occupational License Tax (2.20% Jefferson County resident).',
        note: '2.20% resident occupational license fee (Metro + TARC + JCPS school component).',
    },
    KY_LOUISVILLE_NONRES: {
        code: 'KY_LOUISVILLE_NONRES', name: 'Louisville Metro Nonresident Occupational Tax, KY', state: 'KY', category: 'city', kind: 'flat_fica',
        rate: 0.0145,
        source: 'Louisville Metro Revenue Commission 2026 Occupational License Tax (1.45% nonresident).',
        note: '1.45% nonresident occupational license fee on wages earned in Louisville / Jefferson County.',
    },
    KY_LEXINGTON_RES: {
        code: 'KY_LEXINGTON_RES', name: 'Lexington-Fayette Resident Occupational Tax, KY', state: 'KY', category: 'city', kind: 'flat_fica',
        rate: 0.0275,
        source: 'LFUCG Division of Revenue 2026 Occupational License Fee (2.25% LFUCG + 0.50% FCPS = 2.75% resident).',
        note: '2.75% resident combined occupational fee (2.25% urban county + 0.50% Fayette County schools).',
    },
    KY_LEXINGTON_NONRES: {
        code: 'KY_LEXINGTON_NONRES', name: 'Lexington-Fayette Nonresident Occupational Tax, KY', state: 'KY', category: 'city', kind: 'flat_fica',
        rate: 0.0225,
        source: 'LFUCG Division of Revenue 2026 Occupational License Fee (2.25% nonresident).',
        note: '2.25% nonresident occupational license fee on wages earned in Lexington-Fayette County.',
    },
};
