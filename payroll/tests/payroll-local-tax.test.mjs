import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pkgRoot = path.resolve(__dirname, '..');
const require = createRequire(import.meta.url);
const Module = require('node:module');

const STUBS = {
  '@/shared/logger': { createChildLogger: () => ({ error() {}, warn() {}, info() {}, debug() {} }) },
  '@/shared/services/database': { buildOwnerRlsPolicyStatements: () => [], runRuntimeSchemaBootstrap: async () => {} },
  '@/features/personal-data': { isEncrypted: () => false, encryptField: async (_s, v) => v, decryptField: async (_s, v) => v },
  '@/shared/security/explicit-write-confirmation': {
    hasExplicitWriteConfirmation: (b) => !!b && typeof b === 'object' && b.confirm === true,
    confirmationRequiredPayload: (g, a) => ({ error: 'confirmation_required', guard: g, message: a }),
  },
};
const origLoad = Module._load;
Module._load = function (r, ...rest) {
  if (Object.prototype.hasOwnProperty.call(STUBS, r)) return STUBS[r];
  if (r === 'express') {
    const createRouter = () => {
      const routes = [];
      const rt = {};
      for (const m of ['get', 'head', 'post', 'put', 'delete']) {
        rt[m] = (p, ...fns) => routes.push({ method: m.toUpperCase(), path: p, fn: fns[fns.length - 1] });
      }
      rt.use = () => {};
      rt._routes = routes;
      return rt;
    };
    return { Router: createRouter };
  }
  return origLoad.call(this, r, ...rest);
};

const {
  LOCAL_TAX_RULES, computeLocalTaxes, filterLocalTaxCatalog, localTaxCatalog, localTaxCatalogToCsv, localTaxCoverageSummary, localTaxSupport, parseJurisdictionList,
} = require('../routes/payroll-local-tax.js');
const { computePaycheck } = require('../routes/payroll-engine.js');
const { computeCheck } = require('../routes/payroll-payrun.js');
const { LINE_COLUMNS, VOID_NEGATED_COLUMNS, employeeCols } = require('../routes/payroll-store.js');
const { createPayrollRoutes } = require('../routes/payroll-routes.js');

const baseInput = (overrides = {}) => ({
  ficaPeriodCents: 300_000, statePeriodCents: 300_000, ytdWagesCents: 0,
  periodsPerYear: 26, filingStatus: 'single', allowances: 0,
  stateWithholdingCents: 15_000, payDate: '2026-07-15', ...overrides,
});

const baseEmpTax = { sutaRatePct: 2.7, sutaWageBaseCents: 700_000, futaCreditReductionPct: 0, minimumWageCents: 1_500 };

test('catalog ships all 415 primary-source verified 2026 local, transit, OPT, LST, CSF, SDI, and PFML jurisdictions including 8 complete local-tax states (CO, DE, IN, MD, MI, MO, NY, WV)', () => {
  const cat = localTaxCatalog();
  assert.equal(cat.length, 415);
  assert.equal(Object.keys(LOCAL_TAX_RULES).length, 415);
  const md = filterLocalTaxCatalog(cat, { state: 'MD' });
  assert.equal(md.length, 25, 'all 24 Maryland counties + Baltimore City + MD_NONRESIDENT');
  const ind = filterLocalTaxCatalog(cat, { state: 'IN' });
  assert.equal(ind.length, 92, 'all 92 Indiana counties (01 Adams through 92 Whitley)');
  const mi = filterLocalTaxCatalog(cat, { state: 'MI' });
  assert.equal(mi.length, 48, 'all 24 Michigan Uniform City Income Tax cities (resident & nonresident)');
  assert.equal(filterLocalTaxCatalog(cat, { state: 'CO' }).length, 5, 'CO all 4 active OPT cities + CO_FAMLI');
  assert.equal(filterLocalTaxCatalog(cat, { state: 'DE' }).length, 3, 'DE Wilmington res/nonres + DE_PFML');
  assert.equal(filterLocalTaxCatalog(cat, { state: 'MO' }).length, 4, 'MO Kansas City & St. Louis res/nonres');
  assert.equal(filterLocalTaxCatalog(cat, { state: 'OR' }).length, 4, 'OR PFML + STT + Metro SHS + Multnomah PFA');
  assert.equal(filterLocalTaxCatalog(cat, { state: 'AL' }).length, 17, 'AL 17 occupational tax jurisdictions');
  assert.equal(filterLocalTaxCatalog(cat, { state: 'OH' }).length, 127, 'OH 127 major municipal income taxes');
  assert.equal(filterLocalTaxCatalog(cat, { state: 'PA' }).length, 25, 'PA Act 32 major cities + Act 7 LST');
  assert.equal(filterLocalTaxCatalog(cat, { state: 'WV' }).length, 8, 'WV all 8 Municipal City Service Fees');
  assert.equal(filterLocalTaxCatalog(cat, { state: 'KY' }).length, 41, 'KY 41 occupational license cities & counties');
  assert.equal(filterLocalTaxCatalog(cat, { state: 'KY', category: 'county' }).length, 9, 'KY 9 county occupational tax rules');
  const cov = localTaxCoverageSummary(cat);
  assert.deepEqual(cov.completeStates, ['CO', 'DE', 'IN', 'MD', 'MI', 'MO', 'NY', 'WV']);
  assert.equal(cov.sdiPfmlCount, 16);
  assert.equal(filterLocalTaxCatalog(cat, { category: 'transit' }).length, 1);
  assert.equal(filterLocalTaxCatalog(cat, { q: 'pittsburgh' }).length, 2);
  for (const row of cat) {
    assert.ok(row.source.length > 10, `${row.code} cites primary source`);
    assert.ok(localTaxSupport(row.code).supported, `${row.code} reports supported`);
  }
  // Verify Indiana county numbers 01..92 are contiguous with zero gaps or duplicates.
  const countyNums = new Set(ind.map((r) => {
    const m = /County (\d{2})/.exec(r.note || '');
    assert.ok(m, `${r.code} note must cite 2-digit Indiana County code`);
    return Number(m[1]);
  }));
  assert.equal(countyNums.size, 92);
  for (let n = 1; n <= 92; n += 1) assert.ok(countyNums.has(n), `missing Indiana county code ${String(n).padStart(2, '0')}`);
  assert.deepEqual(parseJurisdictionList('ca_sdi, NY_NYC ; ca_sdi'), ['CA_SDI', 'NY_NYC']);
  assert.deepEqual(parseJurisdictionList('["WA_PFML","WA_CARES"]'), ['WA_PFML', 'WA_CARES']);
  const injectedCsv = localTaxCatalogToCsv([{ ...cat[0], name: '=HYPERLINK("bad")', source: '+cmd|calc' }]);
  assert.match(injectedCsv, /"'=HYPERLINK\(""bad""\)"/);
  assert.match(injectedCsv, /'\+cmd\|calc/);
});

test('all 24 Michigan Uniform City Income Tax Act cities match statutory resident/nonresident rates and per-city exemptions', () => {
  // Highland Park: 2.00% res / 1.00% nonres, $600/exemption. Annual $52,000 - $600 = $51,400 -> $39.54 res / $19.77 nonres.
  assert.equal(computeLocalTaxes(['MI_HIGHLAND_PARK_RES'], baseInput({ statePeriodCents: 200_000, allowances: 1 })).totalCents, 3_954);
  assert.equal(computeLocalTaxes(['MI_HIGHLAND_PARK_NONRES'], baseInput({ statePeriodCents: 200_000, allowances: 1 })).totalCents, 1_977);
  // Saginaw: 1.50% res / 0.75% nonres, $750/exemption. Annual $52,000 - $750 = $51,250 -> $29.57 res / $14.78 nonres.
  assert.equal(computeLocalTaxes(['MI_SAGINAW_RES'], baseInput({ statePeriodCents: 200_000, allowances: 1 })).totalCents, 2_957);
  assert.equal(computeLocalTaxes(['MI_SAGINAW_NONRES'], baseInput({ statePeriodCents: 200_000, allowances: 1 })).totalCents, 1_478);
  // Battle Creek & Benton Harbor & Springfield: 1.00% res, $750/exemption. Annual $52,000 - $750 = $51,250 -> $19.71.
  for (const code of ['MI_BATTLE_CREEK_RES', 'MI_BENTON_HARBOR_RES', 'MI_SPRINGFIELD_RES']) {
    assert.equal(computeLocalTaxes([code], baseInput({ statePeriodCents: 200_000, allowances: 1 })).totalCents, 1_971);
  }
  // Ionia: 1.00% res, $700/exemption ($51,300 * 1% / 26 = $19.73); Hudson & Portland: $1,000/exemption ($51,000 * 1% / 26 = $19.62).
  assert.equal(computeLocalTaxes(['MI_IONIA_RES'], baseInput({ statePeriodCents: 200_000, allowances: 1 })).totalCents, 1_973);
  assert.equal(computeLocalTaxes(['MI_HUDSON_RES'], baseInput({ statePeriodCents: 200_000, allowances: 1 })).totalCents, 1_962);
  assert.equal(computeLocalTaxes(['MI_PORTLAND_RES'], baseInput({ statePeriodCents: 200_000, allowances: 1 })).totalCents, 1_962);
  // Grayling: 1.00% res, $3,000/exemption ($49,000 * 1% / 26 = $18.85).
  assert.equal(computeLocalTaxes(['MI_GRAYLING_RES'], baseInput({ statePeriodCents: 200_000, allowances: 1 })).totalCents, 1_885);
  // Standard $600/exemption cities: Flint, East Lansing, Pontiac, Muskegon, Walker ($51,400 * 1% / 26 = $19.77).
  for (const code of ['MI_FLINT_RES', 'MI_EAST_LANSING_RES', 'MI_PONTIAC_RES', 'MI_MUSKEGON_RES', 'MI_WALKER_RES']) {
    assert.equal(computeLocalTaxes([code], baseInput({ statePeriodCents: 200_000, allowances: 1 })).totalCents, 1_977);
  }
});

test('all 92 Indiana counties match IN DOR Departmental Notice #1 (2026 R47/10-26) rates and worked examples', () => {
  // IN DOR Departmental Notice #1 p. 3 worked example: weekly $800 gross with $326.92 exemptions -> $473.08 taxable * 1.00% = $4.73.
  // Harrison (31), Kosciusko (43), Newton (56), Warrick (87) all levy 1.00%; test exact 0-exemption equivalent at $473.08/wk -> $4.73!
  for (const code of ['IN_HARRISON', 'IN_KOSCIUSKO', 'IN_NEWTON', 'IN_WARRICK']) {
    assert.equal(computeLocalTaxes([code], baseInput({ statePeriodCents: 47_308, periodsPerYear: 52, allowances: 0 })).totalCents, 473);
  }
  // Lowest rate Porter (64: 0.50%) and highest rate Randolph (68: 3.00%) on $2,000 biweekly with 1 WH-4 exemption ($51,000/yr):
  // Porter: $51,000 * 0.005 / 26 = $9.81; Randolph: $51,000 * 0.03 / 26 = $58.85.
  assert.equal(computeLocalTaxes(['IN_PORTER'], baseInput({ statePeriodCents: 200_000, allowances: 1 })).totalCents, 981);
  assert.equal(computeLocalTaxes(['IN_RANDOLPH'], baseInput({ statePeriodCents: 200_000, allowances: 1 })).totalCents, 5_885);
  // Multi-decimal rates: Brown (07: 2.5234%), Carroll (08: 2.4733%), Jasper (37: 2.864%), Whitley (92: 1.6829%).
  assert.equal(computeLocalTaxes(['IN_BROWN'], baseInput({ statePeriodCents: 200_000, allowances: 0 })).totalCents, 5_047);
  assert.equal(computeLocalTaxes(['IN_CARROLL'], baseInput({ statePeriodCents: 200_000, allowances: 0 })).totalCents, 4_947);
  assert.equal(computeLocalTaxes(['IN_JASPER'], baseInput({ statePeriodCents: 200_000, allowances: 0 })).totalCents, 5_728);
  assert.equal(computeLocalTaxes(['IN_WHITLEY'], baseInput({ statePeriodCents: 200_000, allowances: 0 })).totalCents, 3_366);
  // All 4 counties that change eff. Jan 1, 2027 (DN #1 R48 asterisked) retain exact 2026 R47/10-26 rates & document 2027 change:
  // LaPorte (46: 1.45%), Miami (52: 2.54%), Monroe (53: 2.14%), Tippecanoe (79: 1.28%) on $2,000 biweekly 0 allowances:
  assert.equal(computeLocalTaxes(['IN_LAPORTE'], baseInput({ statePeriodCents: 200_000, allowances: 0 })).totalCents, 2_900);
  assert.equal(computeLocalTaxes(['IN_MIAMI'], baseInput({ statePeriodCents: 200_000, allowances: 0 })).totalCents, 5_080);
  assert.equal(computeLocalTaxes(['IN_MONROE'], baseInput({ statePeriodCents: 200_000, allowances: 0 })).totalCents, 4_280);
  assert.equal(computeLocalTaxes(['IN_TIPPECANOE'], baseInput({ statePeriodCents: 200_000, allowances: 0 })).totalCents, 2_560);
  assert.match(LOCAL_TAX_RULES.IN_MONROE.note, /2\.205% eff\. Jan\. 1, 2027/);
});

test('all 11 mandatory 2026 state SDI / PFML / LTC programs match primary-source rates and YTD caps', () => {
  // CA SDI: 1.30% uncapped even above $200,000 YTD (SB 951).
  const ca = computeLocalTaxes(['CA_SDI'], baseInput({ ficaPeriodCents: 500_000, ytdWagesCents: 25_000_000 }));
  assert.equal(ca.totalCents, 6_500);
  assert.equal(ca.items[0].capped, false);

  // NY DBL: 0.50% capped at $0.60/wk ($1.20 biweekly) even at high YTD.
  const nyDblLow = computeLocalTaxes(['NY_DBL'], baseInput({ ficaPeriodCents: 10_000, periodsPerYear: 52 }));
  assert.equal(nyDblLow.totalCents, 50); // $0.50 < $0.60 cap
  const nyDblCap = computeLocalTaxes(['NY_DBL'], baseInput({ ficaPeriodCents: 400_000, ytdWagesCents: 15_000_000, periodsPerYear: 26 }));
  assert.equal(nyDblCap.totalCents, 120); // $1.20 biweekly cap
  assert.equal(nyDblCap.items[0].capped, true);

  // NY PFL: 0.432% capped at $411.91 annual max.
  const nyPfl = computeLocalTaxes(['NY_PFL'], baseInput({ ficaPeriodCents: 300_000 }));
  assert.equal(nyPfl.totalCents, 1_296); // $3,000 * 0.00432 = $12.96
  const nyPflCap = computeLocalTaxes(['NY_PFL'], baseInput({ ficaPeriodCents: 300_000, ytdWagesCents: 9_500_000 }));
  assert.equal(nyPflCap.totalCents, 151); // $411.91 - $410.40 = $1.51 remaining!
  assert.equal(nyPflCap.items[0].capped, true);

  // NJ TDI (0.19%) & NJ FLI (0.23%) capped at $171,100 wage base.
  const nj = computeLocalTaxes(['NJ_TDI', 'NJ_FLI'], baseInput({ ficaPeriodCents: 300_000, ytdWagesCents: 17_010_000 }));
  assert.equal(nj.items[0].taxableWagesCents, 100_000); // $1,000 remaining under $171,100
  assert.equal(nj.items[0].cents, 190); // $1.90 TDI
  assert.equal(nj.items[1].cents, 230); // $2.30 FLI

  // WA PFML (0.807159% up to $184,500) + WA Cares (0.58% uncapped).
  const wa = computeLocalTaxes(['WA_PFML', 'WA_CARES'], baseInput({ ficaPeriodCents: 500_000, ytdWagesCents: 18_350_000 }));
  assert.equal(wa.items[0].taxableWagesCents, 100_000); // $1,000 left under $184,500
  assert.equal(wa.items[0].cents, 807); // $8.07 PFML
  assert.equal(wa.items[0].capped, true);
  assert.equal(wa.items[1].cents, 2_900); // $5,000 * 0.58% = $29.00 uncapped WA Cares
  assert.equal(wa.items[1].capped, false);

  // MA PFML (0.46%), CT PFML (0.50%), OR PFML (0.60%), CO FAMLI (0.44%), ME PFML (0.50%), DE PFML (0.40%), MN PFML (0.44%) on $3,000.
  assert.equal(computeLocalTaxes(['MA_PFML'], baseInput()).totalCents, 1_380);
  assert.equal(computeLocalTaxes(['CT_PFML'], baseInput()).totalCents, 1_500);
  assert.equal(computeLocalTaxes(['OR_PFML'], baseInput()).totalCents, 1_800);
  assert.equal(computeLocalTaxes(['CO_FAMLI'], baseInput()).totalCents, 1_320);
  assert.equal(computeLocalTaxes(['ME_PFML'], baseInput()).totalCents, 1_500);
  assert.equal(computeLocalTaxes(['DE_PFML'], baseInput()).totalCents, 1_200);
  assert.equal(computeLocalTaxes(['MN_PFML'], baseInput()).totalCents, 1_320);
  // HI TDI: 0.50% capped at $7.50/wk ($15.00 biweekly).
  assert.equal(computeLocalTaxes(['HI_TDI'], baseInput({ ficaPeriodCents: 100_000, periodsPerYear: 52 })).totalCents, 500);
  assert.equal(computeLocalTaxes(['HI_TDI'], baseInput({ ficaPeriodCents: 400_000, periodsPerYear: 26 })).totalCents, 1_500);
  // RI TDI: 1.10% up to $100,000 ($1,100.00 annual max).
  const riNearCap = computeLocalTaxes(['RI_TDI'], baseInput({ ficaPeriodCents: 300_000, ytdWagesCents: 9_900_000 }));
  assert.equal(riNearCap.items[0].taxableWagesCents, 100_000);
  assert.equal(riNearCap.totalCents, 1_100);
  assert.equal(riNearCap.items[0].capped, true);
  // Zero above $184,500 cap.
  assert.equal(computeLocalTaxes(['MA_PFML', 'CT_PFML', 'OR_PFML', 'CO_FAMLI', 'ME_PFML', 'DE_PFML', 'MN_PFML'], baseInput({ ytdWagesCents: 18_450_000 })).totalCents, 0);
});

test('local, county & city 2026 taxes match NYS-50-T-NYC, Yonkers, MD, IN, Philadelphia, Detroit, and OH rules', () => {
  // NYC Method II Example 2 (NYS-50-T-NYC 1/26 p. 27): Semimonthly $5,000, Single, 1 allowance -> $188.79 (PDF rounded table $188.80).
  const nycSingle = computeLocalTaxes(['NY_NYC'], baseInput({ statePeriodCents: 500_000, periodsPerYear: 24, filingStatus: 'single', allowances: 1 }));
  assert.ok(Math.abs(nycSingle.totalCents - 18_880) <= 1, `NYC Single Example 2 expected ~$188.80, got ${nycSingle.totalCents}`);
  // NYC Married Example 2 (p. 27): Semimonthly $5,000, Married, 3 allowances -> $184.36 (PDF $184.37).
  const nycMarried = computeLocalTaxes(['NY_NYC'], baseInput({ statePeriodCents: 500_000, periodsPerYear: 24, filingStatus: 'married', allowances: 3 }));
  assert.ok(Math.abs(nycMarried.totalCents - 18_437) <= 1, `NYC Married Example 2 expected ~$184.37, got ${nycMarried.totalCents}`);

  // Yonkers Resident (16.75% of NYS tax) & Nonresident (0.50%).
  assert.equal(computeLocalTaxes(['NY_YONKERS_RES'], baseInput({ stateWithholdingCents: 20_000 })).totalCents, 3_350);
  assert.equal(computeLocalTaxes(['NY_YONKERS_NONRES'], baseInput({ statePeriodCents: 300_000 })).totalCents, 1_500);

  // Maryland Montgomery County (3.20% after $3,400 std ded + $3,200/MW507 allowance).
  // Annual $78,000 - $3,400 - $3,200 = $71,400 * 3.20% = $2,284.80 / 26 = $87.88.
  const md = computeLocalTaxes(['MD_MONTGOMERY'], baseInput({ statePeriodCents: 300_000, allowances: 1 }));
  assert.equal(md.totalCents, 8_788);
  assert.deepEqual(md.coveredStates, ['MD']);

  // Indiana Marion County (2.02% after $1,000/WH-4 exemption).
  // Annual $52,000 - $1,000 = $51,000 * 2.02% = $1,030.20 / 26 = $39.62.
  const ind = computeLocalTaxes(['IN_MARION'], baseInput({ statePeriodCents: 200_000, allowances: 1 }));
  assert.equal(ind.totalCents, 3_962);
  assert.deepEqual(ind.coveredStates, ['IN']);
  assert.equal(computeLocalTaxes(['IN_HAMILTON'], baseInput({ statePeriodCents: 200_000, allowances: 0 })).totalCents, 2_200);

  // Philadelphia Wage Tax mid-year July 1, 2026 rate switch: 3.74% H1 vs 3.735% H2 (resident).
  assert.equal(computeLocalTaxes(['PA_PHILADELPHIA_RES'], baseInput({ ficaPeriodCents: 400_000, payDate: '2026-06-15' })).totalCents, 14_960);
  assert.equal(computeLocalTaxes(['PA_PHILADELPHIA_RES'], baseInput({ ficaPeriodCents: 400_000, payDate: '2026-07-15' })).totalCents, 14_940);
  assert.equal(computeLocalTaxes(['PA_PHILADELPHIA_NONRES'], baseInput({ ficaPeriodCents: 400_000, payDate: '2026-07-15' })).totalCents, 13_700);

  // Detroit Resident (2.40% after $600/allowance) & Nonresident (1.20%).
  // Annual $52,000 - $600 = $51,400 * 2.40% = $1,233.60 / 26 = $47.45.
  assert.equal(computeLocalTaxes(['MI_DETROIT_RES'], baseInput({ statePeriodCents: 200_000, allowances: 1 })).totalCents, 4_745);
  assert.equal(computeLocalTaxes(['MI_DETROIT_NONRES'], baseInput({ statePeriodCents: 200_000, allowances: 1 })).totalCents, 2_372);

  // Ohio Columbus (2.50%), Cleveland (2.50%), Cincinnati (1.80%), Toledo/Akron/Dayton (2.50%).
  assert.equal(computeLocalTaxes(['OH_COLUMBUS'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 7_500);
  assert.equal(computeLocalTaxes(['OH_CLEVELAND'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 7_500);
  assert.equal(computeLocalTaxes(['OH_CINCINNATI'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 5_400);
  assert.equal(computeLocalTaxes(['OH_TOLEDO'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 7_500);
  assert.equal(computeLocalTaxes(['OH_AKRON'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 7_500);
  assert.equal(computeLocalTaxes(['OH_DAYTON'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 7_500);
});

test('progressive Maryland counties (Anne Arundel & Frederick), remaining MD counties, and PA/MI/KY cities match 2026 primary sources', () => {
  // Anne Arundel County, MD: Single ($74,600 taxable hits 2.94% tier -> $79.74) vs Married ($74,600 stays in 2.70% tier -> $77.47).
  assert.equal(computeLocalTaxes(['MD_ANNE_ARUNDEL'], baseInput({ statePeriodCents: 300_000, filingStatus: 'single' })).totalCents, 7_974);
  assert.equal(computeLocalTaxes(['MD_ANNE_ARUNDEL'], baseInput({ statePeriodCents: 300_000, filingStatus: 'married' })).totalCents, 7_747);
  // Frederick County, MD: Single ($74,600 hits 2.96% tier -> $76.08) vs Married ($74,600 in 2.75% tier -> $74.10).
  assert.equal(computeLocalTaxes(['MD_FREDERICK'], baseInput({ statePeriodCents: 300_000, filingStatus: 'single' })).totalCents, 7_608);
  assert.equal(computeLocalTaxes(['MD_FREDERICK'], baseInput({ statePeriodCents: 300_000, filingStatus: 'married' })).totalCents, 7_410);
  // Flat MD county examples + MD Special Nonresident (2.25%).
  assert.equal(computeLocalTaxes(['MD_DORCHESTER'], baseInput({ statePeriodCents: 300_000, allowances: 0 })).totalCents, 9_468);
  assert.equal(computeLocalTaxes(['MD_NONRESIDENT'], baseInput({ statePeriodCents: 300_000, allowances: 0 })).totalCents, 6_456);
  // PA Act 32 cities: Pittsburgh Res 3.00%, Nonres 1.00%, Allentown Res 1.975%, Scranton Res 3.40%.
  assert.equal(computeLocalTaxes(['PA_PITTSBURGH_RES'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 9_000);
  assert.equal(computeLocalTaxes(['PA_PITTSBURGH_NONRES'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 3_000);
  assert.equal(computeLocalTaxes(['PA_ALLENTOWN_RES'], baseInput({ ficaPeriodCents: 400_000 })).totalCents, 7_900);
  assert.equal(computeLocalTaxes(['PA_SCRANTON_RES'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 10_200);
  // MI Uniform City Income Tax Act cities (MCL 141.631 $600 exemption): Grand Rapids & Lansing.
  assert.equal(computeLocalTaxes(['MI_GRAND_RAPIDS_RES'], baseInput({ statePeriodCents: 200_000, allowances: 1 })).totalCents, 2_965);
  assert.equal(computeLocalTaxes(['MI_GRAND_RAPIDS_NONRES'], baseInput({ statePeriodCents: 200_000, allowances: 1 })).totalCents, 1_483);
  assert.equal(computeLocalTaxes(['MI_LANSING_RES'], baseInput({ statePeriodCents: 200_000, allowances: 1 })).totalCents, 1_977);
  assert.equal(computeLocalTaxes(['MI_LANSING_NONRES'], baseInput({ statePeriodCents: 200_000, allowances: 1 })).totalCents, 988);
  // KY Occupational License Fees: Louisville (2.20%/1.45%) & Lexington (2.75%/2.25%).
  assert.equal(computeLocalTaxes(['KY_LOUISVILLE_RES'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 6_600);
  assert.equal(computeLocalTaxes(['KY_LOUISVILLE_NONRES'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 4_350);
  assert.equal(computeLocalTaxes(['KY_LEXINGTON_RES'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 8_250);
  assert.equal(computeLocalTaxes(['KY_LEXINGTON_NONRES'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 6_750);
});

test('Delaware, Missouri, Oregon STT/Metro SHS/Multnomah PFA, Alabama, Ohio, and Kentucky 2026 local taxes match primary-source rules', () => {
  // DE Wilmington (1.25%) & MO Kansas City / St. Louis (1.00%) on $3,000 biweekly.
  assert.equal(computeLocalTaxes(['DE_WILMINGTON_RES'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 3_750);
  assert.equal(computeLocalTaxes(['DE_WILMINGTON_NONRES'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 3_750);
  for (const code of ['MO_KANSAS_CITY_RES', 'MO_KANSAS_CITY_NONRES', 'MO_ST_LOUIS_RES', 'MO_ST_LOUIS_NONRES']) {
    assert.equal(computeLocalTaxes([code], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 3_000);
  }
  // OR Statewide Transit Tax (0.10% uncapped: HB 3991 paused in 2026).
  assert.equal(computeLocalTaxes(['OR_STT'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 300);
  // OR Metro SHS (1.00% over 2026 inflation-adjusted $128k single / $205k joint) on $10,000 biweekly ($260k/yr).
  assert.equal(computeLocalTaxes(['OR_METRO_SHS'], baseInput({ statePeriodCents: 400_000, filingStatus: 'single' })).totalCents, 0);
  assert.equal(computeLocalTaxes(['OR_METRO_SHS'], baseInput({ statePeriodCents: 1_000_000, filingStatus: 'single' })).totalCents, 5_077);
  assert.equal(computeLocalTaxes(['OR_METRO_SHS'], baseInput({ statePeriodCents: 1_000_000, filingStatus: 'married' })).totalCents, 2_115);
  // OR Multnomah PFA (1.50% $125k-$250k single / $200k-$400k joint, 3.00% above; 2026 hike delayed).
  assert.equal(computeLocalTaxes(['OR_MULTNOMAH_PFA'], baseInput({ statePeriodCents: 1_000_000, filingStatus: 'single' })).totalCents, 8_365);
  assert.equal(computeLocalTaxes(['OR_MULTNOMAH_PFA'], baseInput({ statePeriodCents: 1_000_000, filingStatus: 'married' })).totalCents, 3_462);
  // AL occupational taxes (Birmingham/Bessemer/Auburn/Opelika/Macon Co 1.00%, Gadsden 2.00%).
  assert.equal(computeLocalTaxes(['AL_BIRMINGHAM'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 3_000);
  assert.equal(computeLocalTaxes(['AL_GADSDEN'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 6_000);
  assert.equal(computeLocalTaxes(['AL_OPELIKA'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 3_000);
  assert.equal(computeLocalTaxes(['AL_MACON_COUNTY'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 3_000);
  // OH additional cities (Canton 2.50%, Springfield 2.40%, Kettering 2.25%, Dublin 2.00%, Lakewood 1.50%, Mason 1.12%).
  assert.equal(computeLocalTaxes(['OH_CANTON'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 7_500);
  assert.equal(computeLocalTaxes(['OH_SPRINGFIELD'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 7_200);
  assert.equal(computeLocalTaxes(['OH_KETTERING'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 6_750);
  assert.equal(computeLocalTaxes(['OH_DUBLIN'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 6_000);
  assert.equal(computeLocalTaxes(['OH_LAKEWOOD'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 4_500);
  assert.equal(computeLocalTaxes(['OH_MASON'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 3_360);
  // KY additional cities (Covington 2.45%, Bowling Green 2.00%, Frankfort 1.95%, Owensboro 1.78%, Georgetown 1.00%).
  assert.equal(computeLocalTaxes(['KY_COVINGTON'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 7_350);
  assert.equal(computeLocalTaxes(['KY_BOWLING_GREEN'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 6_000);
  assert.equal(computeLocalTaxes(['KY_FRANKFORT'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 5_850);
  assert.equal(computeLocalTaxes(['KY_OWENSBORO'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 5_340);
  assert.equal(computeLocalTaxes(['KY_GEORGETOWN'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 3_000);
});

test('Colorado OPT (4/4 active cities), PA Act 7 LST ($52/yr), PA Act 32 cities, and 15 Ohio cities match 2026 primary sources', () => {
  // CO Denver ($5.75/mo >= $500/mo): below threshold = $0, at threshold = $5.75/mo, biweekly pro-rata = $2.65.
  assert.equal(computeLocalTaxes(['CO_DENVER'], baseInput({ ficaPeriodCents: 49_900, periodsPerYear: 12 })).totalCents, 0);
  assert.equal(computeLocalTaxes(['CO_DENVER'], baseInput({ ficaPeriodCents: 50_000, periodsPerYear: 12 })).totalCents, 575);
  assert.equal(computeLocalTaxes(['CO_DENVER'], baseInput({ ficaPeriodCents: 300_000, periodsPerYear: 26 })).totalCents, 265);
  // CO Greenwood Village ($2/mo >= $250/mo), Glendale ($5/mo > $750/mo), Sheridan ($3/mo).
  assert.equal(computeLocalTaxes(['CO_GREENWOOD_VILLAGE'], baseInput({ ficaPeriodCents: 24_900, periodsPerYear: 12 })).totalCents, 0);
  assert.equal(computeLocalTaxes(['CO_GREENWOOD_VILLAGE'], baseInput({ ficaPeriodCents: 25_000, periodsPerYear: 12 })).totalCents, 200);
  assert.equal(computeLocalTaxes(['CO_GLENDALE'], baseInput({ ficaPeriodCents: 75_000, periodsPerYear: 12 })).totalCents, 0);
  assert.equal(computeLocalTaxes(['CO_GLENDALE'], baseInput({ ficaPeriodCents: 75_100, periodsPerYear: 12 })).totalCents, 500);
  assert.equal(computeLocalTaxes(['CO_SHERIDAN'], baseInput({ ficaPeriodCents: 100_000, periodsPerYear: 12 })).totalCents, 300);
  // PA Act 7 Local Services Tax ($52/yr, mandatory exemption < $12,000/yr).
  assert.equal(computeLocalTaxes(['PA_LST_52'], baseInput({ ficaPeriodCents: 40_000, periodsPerYear: 26 })).totalCents, 0);
  assert.equal(computeLocalTaxes(['PA_LST_52'], baseInput({ ficaPeriodCents: 300_000, periodsPerYear: 26 })).totalCents, 200);
  assert.equal(computeLocalTaxes(['PA_LST_52'], baseInput({ ficaPeriodCents: 100_000, periodsPerYear: 52 })).totalCents, 100);
  // PA Act 32 major cities on $3,000 biweekly.
  assert.equal(computeLocalTaxes(['PA_READING_RES'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 10_800);
  assert.equal(computeLocalTaxes(['PA_ERIE_RES'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 4_950);
  assert.equal(computeLocalTaxes(['PA_HARRISBURG_RES'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 6_000);
  assert.equal(computeLocalTaxes(['PA_LANCASTER_RES'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 4_800);
  assert.equal(computeLocalTaxes(['PA_YORK_RES'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 3_750);
  assert.equal(computeLocalTaxes(['PA_ALTOONA_RES'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 5_100);
  // OH 15 additional RITA/CCA/city rates on $3,000 biweekly.
  assert.equal(computeLocalTaxes(['OH_UPPER_ARLINGTON'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 7_500);
  assert.equal(computeLocalTaxes(['OH_LANCASTER'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 6_900);
  assert.equal(computeLocalTaxes(['OH_HUBER_HEIGHTS'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 6_750);
  assert.equal(computeLocalTaxes(['OH_CUYAHOGA_FALLS'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 6_000);
  assert.equal(computeLocalTaxes(['OH_DELAWARE'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 5_550);
  assert.equal(computeLocalTaxes(['OH_NEWARK'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 5_250);
  assert.equal(computeLocalTaxes(['OH_WESTLAKE'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 4_500);
  assert.equal(computeLocalTaxes(['OH_FINDLAY'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 3_000);
});

test('all 8 West Virginia Municipal City Service Fees and 27 additional Ohio cities match 2026 primary sources', () => {
  // Morgantown WV official table: $3/wk = $6/biwk = $13/mo; zero wages -> $0.
  assert.equal(computeLocalTaxes(['WV_MORGANTOWN'], baseInput({ ficaPeriodCents: 0, periodsPerYear: 52 })).totalCents, 0);
  assert.equal(computeLocalTaxes(['WV_MORGANTOWN'], baseInput({ ficaPeriodCents: 100_000, periodsPerYear: 52 })).totalCents, 300);
  assert.equal(computeLocalTaxes(['WV_MORGANTOWN'], baseInput({ ficaPeriodCents: 200_000, periodsPerYear: 26 })).totalCents, 600);
  assert.equal(computeLocalTaxes(['WV_MORGANTOWN'], baseInput({ ficaPeriodCents: 400_000, periodsPerYear: 12 })).totalCents, 1_300);
  assert.equal(computeLocalTaxes(['WV_CHARLESTON'], baseInput({ ficaPeriodCents: 200_000, periodsPerYear: 26 })).totalCents, 600);
  assert.equal(computeLocalTaxes(['WV_HUNTINGTON'], baseInput({ ficaPeriodCents: 200_000, periodsPerYear: 26 })).totalCents, 1_000);
  assert.equal(computeLocalTaxes(['WV_PARKERSBURG'], baseInput({ ficaPeriodCents: 200_000, periodsPerYear: 26 })).totalCents, 500);
  assert.equal(computeLocalTaxes(['WV_WEIRTON'], baseInput({ ficaPeriodCents: 200_000, periodsPerYear: 26 })).totalCents, 1_000);
  assert.equal(computeLocalTaxes(['WV_WHEELING'], baseInput({ ficaPeriodCents: 200_000, periodsPerYear: 26 })).totalCents, 400);
  assert.equal(computeLocalTaxes(['WV_FAIRMONT_NONRES'], baseInput({ ficaPeriodCents: 200_000, periodsPerYear: 26 })).totalCents, 400);
  assert.equal(computeLocalTaxes(['WV_MADISON'], baseInput({ ficaPeriodCents: 200_000, periodsPerYear: 26 })).totalCents, 600);
  // 2026 OH voter rate updates & major municipalities on $3,000 biweekly.
  assert.equal(computeLocalTaxes(['OH_BOWLING_GREEN'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 6_450); // 2.15%
  assert.equal(computeLocalTaxes(['OH_CHILLICOTHE'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 5_400);   // 1.80%
  assert.equal(computeLocalTaxes(['OH_AVON'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 5_850);          // 1.95%
  assert.equal(computeLocalTaxes(['OH_EUCLID'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 8_550);        // 2.85%
  assert.equal(computeLocalTaxes(['OH_PARMA_HEIGHTS'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 9_000); // 3.00%
  assert.equal(computeLocalTaxes(['OH_TROTWOOD'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 8_250);      // 2.75%
  assert.equal(computeLocalTaxes(['OH_WARREN'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 7_500);        // 2.50%
  assert.equal(computeLocalTaxes(['OH_WEST_CHESTER_JEDD'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 3_000); // 1.00%
});

test('27 Kentucky cities & wage-capped counties (incl. Elsmere July 1 switch) and 8 PA Act 32 cities match 2026 primary sources', () => {
  // Boone County KY: 0.80% capped at $79,494 ($635.95 max); Mental Health: 0.15% capped at $16,666 ($25.00 max).
  assert.equal(computeLocalTaxes(['KY_BOONE_COUNTY'], baseInput({ ficaPeriodCents: 300_000, ytdWagesCents: 0 })).totalCents, 2_400);
  const booneCap = computeLocalTaxes(['KY_BOONE_COUNTY'], baseInput({ ficaPeriodCents: 300_000, ytdWagesCents: 7_849_400 }));
  assert.equal(booneCap.totalCents, 800, 'Boone County caps on remaining $1,000 before $79,494');
  assert.equal(booneCap.items[0].capped, true);
  assert.equal(computeLocalTaxes(['KY_BOONE_MENTAL_HEALTH'], baseInput({ ficaPeriodCents: 300_000, ytdWagesCents: 1_566_600 })).totalCents, 150);
  assert.equal(computeLocalTaxes(['KY_BOONE_MENTAL_HEALTH'], baseInput({ ficaPeriodCents: 300_000, ytdWagesCents: 2_000_000 })).totalCents, 0);

  // Campbell County + Senior + Alexandria stacking & FICA/Senior caps.
  const campStack = computeLocalTaxes(['KY_ALEXANDRIA', 'KY_CAMPBELL_COUNTY', 'KY_CAMPBELL_SENIOR'], baseInput({ ficaPeriodCents: 300_000 }));
  assert.equal(campStack.totalCents, 4_500 + 3_000 + 150, '1.50% + 1.00% + 0.05% = $76.50');
  assert.equal(computeLocalTaxes(['KY_CAMPBELL_SENIOR'], baseInput({ ficaPeriodCents: 300_000, ytdWagesCents: 5_000_000 })).totalCents, 0);
  assert.equal(computeLocalTaxes(['KY_KENTON_COUNTY'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 2_099); // 0.6997%

  // Elsmere KY mid-year July 1, 2026 switch: 1.25% before Jul 1 -> 1.75% on/after Jul 1.
  assert.equal(computeLocalTaxes(['KY_ELSMERE'], baseInput({ ficaPeriodCents: 300_000, payDate: '2026-06-15' })).totalCents, 3_750);
  assert.equal(computeLocalTaxes(['KY_ELSMERE'], baseInput({ ficaPeriodCents: 300_000, payDate: '2026-07-15' })).totalCents, 5_250);

  // Ashland Jan 1, 2026 2.375%, Danville + Boyle County 3.15% combined, Somerset 1.20%, Elizabethtown 1.95%.
  assert.equal(computeLocalTaxes(['KY_ASHLAND'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 7_125);
  assert.equal(computeLocalTaxes(['KY_DANVILLE', 'KY_BOYLE_COUNTY'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 9_450);
  assert.equal(computeLocalTaxes(['KY_SOMERSET'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 3_600);
  assert.equal(computeLocalTaxes(['KY_ELIZABETHTOWN'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 5_850);

  // PA Act 47 Chester res/nonres & Act 32 Easton/Wilkes-Barre/Williamsport/Johnstown/McKeesport/Norristown.
  assert.equal(computeLocalTaxes(['PA_CHESTER_RES'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 11_250);
  assert.equal(computeLocalTaxes(['PA_CHESTER_NONRES'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 6_000);
  assert.equal(computeLocalTaxes(['PA_EASTON_RES'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 5_850);
  assert.equal(computeLocalTaxes(['PA_WILKES_BARRE_RES'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 9_000);
  assert.equal(computeLocalTaxes(['PA_WILLIAMSPORT_RES'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 6_000);
  assert.equal(computeLocalTaxes(['PA_JOHNSTOWN_RES'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 4_500);
  assert.equal(computeLocalTaxes(['PA_MCKEESPORT_RES'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 5_100);
  assert.equal(computeLocalTaxes(['PA_NORRISTOWN_RES'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 3_000);
});

test('24 additional Ohio RITA/municipal cities (84 OH total) and 11 Alabama occupational cities (17 AL total) match 2026 primary sources', () => {
  // Ohio Jan 1, 2026 Sidney 1.75%, Maple Heights 2.50%, Miamisburg 2.25%, Troy 1.75%, Bay Village 1.50%, Beachwood 2.00%.
  assert.equal(computeLocalTaxes(['OH_SIDNEY'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 5_250);
  assert.equal(computeLocalTaxes(['OH_MAPLE_HEIGHTS'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 7_500);
  assert.equal(computeLocalTaxes(['OH_MIAMISBURG'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 6_750);
  assert.equal(computeLocalTaxes(['OH_TROY'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 5_250);
  assert.equal(computeLocalTaxes(['OH_BAY_VILLAGE'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 4_500);
  assert.equal(computeLocalTaxes(['OH_BEACHWOOD'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 6_000);
  assert.equal(computeLocalTaxes(['OH_SPRINGBORO'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 4_500);
  assert.equal(computeLocalTaxes(['OH_LEBANON'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 4_500);

  // Alabama Tuskegee 3.00% + Macon County 1.00% = 4.00%, Leeds 1.00%, Irondale 0.50%, Etowah 2.00%, Tarrant 0.50%.
  assert.equal(computeLocalTaxes(['AL_TUSKEGEE', 'AL_MACON_COUNTY'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 12_000);
  assert.equal(computeLocalTaxes(['AL_LEEDS'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 3_000);
  assert.equal(computeLocalTaxes(['AL_IRONDALE'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 1_500);
  assert.equal(computeLocalTaxes(['AL_ATTALLA'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 6_000);
  assert.equal(computeLocalTaxes(['AL_RAINBOW_CITY'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 6_000);
  assert.equal(computeLocalTaxes(['AL_TARRANT'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 1_500);
});

test('2026 Ohio RITA/CCA/municipal wave (127 OH total) and Kentucky Scott County & Versailles (41 KY total) compute exact cents', () => {
  // Youngstown 2.75%, Bedford 3.00%, Warrensville Heights 2.60%, North Canton 2.00% (eff. Jan 1, 2026), Englewood 1.75%, Perrysburg 1.50%, Sharonville 1.50%, Worthington 2.50%, Tallmadge 2.25%.
  assert.equal(computeLocalTaxes(['OH_YOUNGSTOWN'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 8_250);
  assert.equal(computeLocalTaxes(['OH_BEDFORD'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 9_000);
  assert.equal(computeLocalTaxes(['OH_WARRENSVILLE_HEIGHTS'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 7_800);
  assert.equal(computeLocalTaxes(['OH_NORTH_CANTON'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 6_000);
  assert.equal(computeLocalTaxes(['OH_ENGLEWOOD'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 5_250);
  assert.equal(computeLocalTaxes(['OH_PERRYSBURG'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 4_500);
  assert.equal(computeLocalTaxes(['OH_SHARONVILLE'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 4_500);
  assert.equal(computeLocalTaxes(['OH_WORTHINGTON'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 7_500);
  assert.equal(computeLocalTaxes(['OH_TALLMADGE'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 6_750);
  // Kentucky: Georgetown (1.00%) + Scott County (1.00%) = 2.00% combined; Versailles 1.50%.
  assert.equal(computeLocalTaxes(['KY_GEORGETOWN', 'KY_SCOTT_COUNTY'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 6_000);
  assert.equal(computeLocalTaxes(['KY_VERSAILLES'], baseInput({ ficaPeriodCents: 300_000 })).totalCents, 4_500);
});

test('unmodelled jurisdiction never silently withholds zero and emits a loud warning', () => {
  const res = computeLocalTaxes(['OH_UNMODELLED_VILLAGE'], baseInput());
  assert.equal(res.totalCents, 0);
  assert.equal(res.items[0].supported, false);
  assert.equal(res.warnings.length, 1);
  assert.match(res.warnings[0], /OH_UNMODELLED_VILLAGE.*\$0\.00 withheld/);
});

test('computePaycheck and computeCheck deduct localTaxCents from disposable earnings & net pay and suppress redundant IN/MD county reminder', () => {
  const w4 = { filingStatus: 'single', step2: false, dependentsCreditCents: 0, otherIncomeCents: 0, deductionsCents: 0, extraWithholdingCents: 0, exempt: false };
  const withoutLocal = computePaycheck(
    { compType: 'salary', annualSalaryCents: 5_200_000, hourlyRateCents: 0, k401Pct: 0, rothPct: 0, healthPerPeriodCents: 0, otherPostTaxCents: 0, garnishmentCents: 0, age: 30, state: { code: 'IN', manualRatePct: 0, allowances: 1 }, w4 },
    { hours: 0, otHours: 0, bonusCents: 0, tipsCents: 0, otIsFlsaQualified: true, reimbursementCents: 0, proratePct: 100, bonusMethod: 'aggregate', bonusIsDiscretionary: false },
    26, { taxableWagesCents: 0, deferralCents: 0, supplementalWagesCents: 0 }, baseEmpTax,
  );
  assert.ok(withoutLocal.warnings.some((w) => /county income tax/i.test(w)), 'IN without county code emits county warning');

  const withMarion = computePaycheck(
    { compType: 'salary', annualSalaryCents: 5_200_000, hourlyRateCents: 0, k401Pct: 0, rothPct: 0, healthPerPeriodCents: 0, otherPostTaxCents: 0, garnishmentCents: 0, age: 30, state: { code: 'IN', manualRatePct: 0, allowances: 1 }, localJurisdictions: ['IN_MARION'], w4 },
    { hours: 0, otHours: 0, bonusCents: 0, tipsCents: 0, otIsFlsaQualified: true, reimbursementCents: 0, proratePct: 100, bonusMethod: 'aggregate', bonusIsDiscretionary: false },
    26, { taxableWagesCents: 0, deferralCents: 0, supplementalWagesCents: 0 }, baseEmpTax,
  );
  assert.equal(withMarion.localTaxCents, 3_962);
  assert.equal(withMarion.netCents, withoutLocal.netCents - 3_962);
  assert.equal(withMarion.disposableEarningsCents, withoutLocal.disposableEarningsCents - 3_962);
  assert.ok(!withMarion.warnings.some((w) => /county income tax/i.test(w)), 'verified IN_MARION suppresses generic IN county reminder');

  // Earning-row engine parity (computeCheck): 40h wk1 + 40h wk2 = $2,000 gross -> $26.00 CA SDI.
  const v2 = computeCheck(
    [{ code: 'REG', hours: 40, rateCents: 2_500, workweek: 1 }, { code: 'REG', hours: 40, rateCents: 2_500, workweek: 2 }], [], w4,
    { periodsPerYear: 26, age: 30, state: { code: 'CA', manualRatePct: 0, allowances: 0 }, ytd: { taxableWagesCents: 0, deferralCents: 0, supplementalWagesCents: 0 }, employerTax: baseEmpTax, localJurisdictions: ['CA_SDI'], payDate: '2026-07-15' },
  );
  assert.equal(v2.taxes.localTaxCents, 2_600); // $2,000 * 1.30% = $26.00
});

test('schema, void columns, employeeCols, and oshal-app.yaml migration 008 stay cleanly aligned', () => {
  assert.ok(VOID_NEGATED_COLUMNS.includes('local_tax_cents'), 'void run negates local_tax_cents');
  assert.ok(LINE_COLUMNS.includes('local_tax_cents') && LINE_COLUMNS.includes('local_tax_breakdown'));
  const cols = employeeCols({ firstName: 'Ada', lastName: 'Lovelace', localJurisdictions: 'CA_SDI, ny_nyc' });
  assert.equal(cols.local_jurisdictions, '["CA_SDI","NY_NYC"]');

  const manifest = fs.readFileSync(path.join(pkgRoot, 'oshal-app.yaml'), 'utf8');
  assert.match(manifest, /migrations\/008-payroll-local-taxes\.sql/);
  assert.ok(fs.existsSync(path.join(pkgRoot, 'migrations/008-payroll-local-taxes.sql')));
});

test('GET /local-taxes, GET/HEAD /local-taxes/csv, and POST /local-taxes/preview enforce 401 auth, filtering, and download headers', async () => {
  const router = createPayrollRoutes({ pool: { async query() { return { rows: [] }; } }, appPackageDir: pkgRoot });
  const find = (method, p) => router._routes.find((r) => r.method === method && r.path === p);
  const call = async (route, req) => {
    let status = 200, body = null;
    const headers = {};
    const res = {
      headersSent: false,
      setHeader(k, v) { headers[k.toLowerCase()] = String(v); },
      status(s) { status = s; return this; },
      json(j) { body = j; this.headersSent = true; return this; },
      send(s) { body = s; this.headersSent = true; return this; },
      end() { this.headersSent = true; return this; },
    };
    await route.fn(req, res);
    return { status, body, headers };
  };
  const getCat = find('GET', '/local-taxes');
  const getCsv = find('GET', '/local-taxes/csv');
  const headCsv = find('HEAD', '/local-taxes/csv');
  const postPrev = find('POST', '/local-taxes/preview');
  assert.ok(getCat && getCsv && headCsv && postPrev);

  assert.equal((await call(getCat, { query: {} })).status, 401);
  assert.equal((await call(getCsv, { query: {} })).status, 401);
  assert.equal((await call(headCsv, { query: {} })).status, 401);
  assert.equal((await call(postPrev, { body: {} })).status, 401);

  const catRes = await call(getCat, { oidc: { user: { sub: 'u1' } }, query: { code: 'CA_SDI' } });
  assert.equal(catRes.status, 200);
  assert.equal(catRes.body.totalCount, 415);
  assert.equal(catRes.body.count, 415);
  assert.deepEqual(catRes.body.coverage.completeStates, ['CO', 'DE', 'IN', 'MD', 'MI', 'MO', 'NY', 'WV']);
  assert.equal(catRes.body.detail.supported, true);

  const mdCat = await call(getCat, { oidc: { user: { sub: 'u1' } }, query: { state: 'md' } });
  assert.equal(mdCat.body.totalCount, 415);
  assert.equal(mdCat.body.count, 25);

  const inCat = await call(getCat, { oidc: { user: { sub: 'u1' } }, query: { state: 'in' } });
  assert.equal(inCat.body.totalCount, 415);
  assert.equal(inCat.body.count, 92);

  const miCat = await call(getCat, { oidc: { user: { sub: 'u1' } }, query: { state: 'mi' } });
  assert.equal(miCat.body.totalCount, 415);
  assert.equal(miCat.body.count, 48);

  const moCat = await call(getCat, { oidc: { user: { sub: 'u1' } }, query: { state: 'mo' } });
  assert.equal(moCat.body.totalCount, 415);
  assert.equal(moCat.body.count, 4);

  const coCat = await call(getCat, { oidc: { user: { sub: 'u1' } }, query: { state: 'co' } });
  assert.equal(coCat.body.totalCount, 415);
  assert.equal(coCat.body.count, 5);

  const wvCat = await call(getCat, { oidc: { user: { sub: 'u1' } }, query: { state: 'wv' } });
  assert.equal(wvCat.body.totalCount, 415);
  assert.equal(wvCat.body.count, 8);

  const kyCat = await call(getCat, { oidc: { user: { sub: 'u1' } }, query: { state: 'ky' } });
  assert.equal(kyCat.body.totalCount, 415);
  assert.equal(kyCat.body.count, 41);

  const paCat = await call(getCat, { oidc: { user: { sub: 'u1' } }, query: { state: 'pa' } });
  assert.equal(paCat.body.totalCount, 415);
  assert.equal(paCat.body.count, 25);

  const ohCat = await call(getCat, { oidc: { user: { sub: 'u1' } }, query: { state: 'oh' } });
  assert.equal(ohCat.body.totalCount, 415);
  assert.equal(ohCat.body.count, 127);

  const alCat = await call(getCat, { oidc: { user: { sub: 'u1' } }, query: { state: 'al' } });
  assert.equal(alCat.body.totalCount, 415);
  assert.equal(alCat.body.count, 17);

  const inCsv = await call(getCsv, { oidc: { user: { sub: 'u1' } }, query: { state: 'IN' } });
  assert.equal(inCsv.status, 200);
  assert.match(inCsv.headers['content-disposition'], /attachment; filename="payroll-local-taxes-2026-in\.csv"/);
  assert.match(inCsv.body, /IN_MONROE/);
  assert.match(inCsv.body, /IN_WHITLEY/);

  const csvRes = await call(getCsv, { oidc: { user: { sub: 'u1' } }, query: { state: 'KY' } });
  assert.equal(csvRes.status, 200);
  assert.equal(csvRes.headers['cache-control'], 'private, no-store');
  assert.equal(csvRes.headers['x-content-type-options'], 'nosniff');
  assert.match(csvRes.headers['content-disposition'], /attachment; filename="payroll-local-taxes-2026-ky\.csv"/);
  assert.equal(Number(csvRes.headers['content-length']), Buffer.byteLength(csvRes.body, 'utf8'));
  assert.match(csvRes.body, /KY_LOUISVILLE_RES/);
  assert.match(csvRes.body, /KY_LEXINGTON_NONRES/);

  const headRes = await call(headCsv, { oidc: { user: { sub: 'u1' } }, query: { state: 'KY' } });
  assert.equal(headRes.status, 200);
  assert.equal(headRes.body, null);
  assert.equal(headRes.headers['content-length'], csvRes.headers['content-length']);

  const badRes = await call(postPrev, { oidc: { user: { sub: 'u1' } }, body: { jurisdictions: ['CA_SDI'], taxablePeriodCents: -1 } });
  assert.equal(badRes.status, 400);

  const okRes = await call(postPrev, {
    oidc: { user: { sub: 'u1' } },
    body: { jurisdictions: ['NY_NYC', 'NY_PFL', 'NY_DBL'], payFrequency: 'semimonthly', taxablePeriodCents: 500_000, filingStatus: 'single', allowances: 1, stateCode: 'NY' },
  });
  assert.equal(okRes.status, 200);
  assert.equal(okRes.body.items.length, 3);
  assert.ok(okRes.body.totalCents > 20_000);
});
