import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Module = require('node:module');
const stateTax = require('../routes/payroll-state-tax.js');
const engine = require('../routes/payroll-engine.js');

const BASE_W4 = { filingStatus: 'single', step2: false, step3CreditsCents: 0, step4aOtherIncomeCents: 0, step4bDeductionsCents: 0, step4cExtraCents: 0, exempt: false };
const BASE_COMP = {
  compType: 'salary', hourlyRateCents: 0, annualSalaryCents: 5_200_000, w4: BASE_W4,
  state: { code: 'FL', manualRatePct: 0, allowances: 0 },
  preTax401kPct: 0, preTaxHealthCents: 0, rothPct: 0, otherPostTaxCents: 0, garnishmentPct: 0,
};
const NO_INPUT = { hours: 0, otHours: 0, bonusCents: 0, tipsCents: 0, reimbursementCents: 0, proratePct: 100, bonusMethod: 'aggregate', otIsFlsaQualified: true, bonusIsDiscretionary: false };
const NO_YTD = { ssWagesCents: 0, medicareWagesCents: 0, futaWagesCents: 0, sutaWagesCents: 0, deferralCents: 0 };
const NO_SUTA = { sutaRatePct: 0, sutaWageBaseCents: 0, futaCreditReductionPct: 0 };

function makeRouteHarness() {
  const routes = new Map();
  const fakeRouter = () => ({
    get(p, h) { routes.set(`get ${p}`, h); },
    post(p, h) { routes.set(`post ${p}`, h); },
    put(p, h) { routes.set(`put ${p}`, h); },
    delete(p, h) { routes.set(`delete ${p}`, h); },
  });
  const stubs = {
    express: { Router: fakeRouter },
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
    if (Object.prototype.hasOwnProperty.call(stubs, r)) return stubs[r];
    return origLoad.call(this, r, ...rest);
  };
  try {
    delete require.cache[require.resolve('../routes/payroll-routes.js')];
    const { createPayrollRoutes } = require('../routes/payroll-routes.js');
    const calls = [];
    const pool = { query: async (sql, params) => { calls.push({ sql, params }); return { rows: [], rowCount: 0 }; } };
    createPayrollRoutes({ pool });
    return { routes, calls };
  } finally {
    Module._load = origLoad;
  }
}

async function invoke(routes, key, req) {
  const h = routes.get(key);
  assert.ok(h, `missing route ${key}`);
  const res = { statusCode: 200, body: null, headersSent: false, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; this.headersSent = true; } };
  await h({ query: {}, params: {}, body: {}, ...req }, res);
  return res;
}

test('state GA: matches Georgia DOR 2026 Table E Example #1 ($2,000 semimonthly, married, 1 dep -> $27.03)', () => {
  // GA DOR 2026 Employers' Tax Guide (updated Sept 2026), p. 51 Example #1:
  // Married, spouse does not work, semimonthly $2,000.00, 1 dependent allowance -> $27.03.
  const r = stateTax.stateWithholding(
    { code: 'GA', manualRatePct: 0, allowances: 1 },
    200_000,
    { filingStatus: 'married', step2: false },
    24,
  );
  assert.equal(r.supported, true);
  assert.deepEqual(r.warnings, []);
  assert.equal(r.cents, 2_703);
});

test('state GA: matches Georgia DOR 2026 Table F Example #2 ($935 biweekly HoH, 2 deps -> $0.00) and step2 both-working', () => {
  const ex2 = stateTax.stateWithholding(
    { code: 'GA', manualRatePct: 0, allowances: 2 },
    93_500,
    { filingStatus: 'hoh', step2: false },
    26,
  );
  assert.equal(ex2.cents, 0);
  const bothWork = stateTax.stateWithholding(
    { code: 'GA', manualRatePct: 0, allowances: 0 },
    200_000,
    { filingStatus: 'married', step2: true },
    24,
  );
  // Annualized: $48,000 - $15,000 = $33,000 * 4.99% / 24 = $68.6125 -> $68.61
  assert.equal(bothWork.cents, 6_861);
});

test('state ID: matches Idaho STC 2026 EPB00744 worked examples ($31 single biweekly, $20 married weekly)', () => {
  // Idaho STC Computing Withholding Example 1: Single, $1,212 biweekly, 4 allowances ($0 ICTCAT) -> $31.00
  const singleEx = stateTax.stateWithholding(
    { code: 'ID', manualRatePct: 0, allowances: 4 },
    121_200,
    { filingStatus: 'single', step2: false },
    26,
  );
  assert.equal(singleEx.supported, true);
  assert.equal(singleEx.cents, 3_100);
  assert.equal(singleEx.cents % 100, 0);

  // Idaho STC Computing Withholding Example 2: Married, $1,000 weekly, 4 allowances ($0 ICTCAT) -> $20.00
  const marriedEx = stateTax.stateWithholding(
    { code: 'ID', manualRatePct: 0, allowances: 4 },
    100_000,
    { filingStatus: 'married', step2: false },
    52,
  );
  assert.equal(marriedEx.cents, 2_000);
  assert.equal(marriedEx.cents % 100, 0);
});

test('state MI: matches Michigan Form 446 (2026) 4.25% rate and $5,900 MI-W4 personal exemption', () => {
  // MI Treasury 2026 calculator formula: ($2,500 - 2 * $5,900 / 26) * 0.0425 = $86.96
  const twoEx = stateTax.stateWithholding(
    { code: 'MI', manualRatePct: 0, allowances: 2 },
    250_000,
    { filingStatus: 'single', step2: false },
    26,
  );
  assert.equal(twoEx.supported, true);
  assert.deepEqual(twoEx.warnings, []);
  assert.equal(twoEx.cents, 8_696);

  const zeroEx = stateTax.stateWithholding(
    { code: 'MI', manualRatePct: 0, allowances: 0 },
    250_000,
    { filingStatus: 'married', step2: false },
    26,
  );
  assert.equal(zeroEx.cents, 10_625);
});

test('state NC: matches NCDOR 2026 NC-30 4.09% annualized method and removes NC from KNOWN_UNSUPPORTED', () => {
  // Single, weekly $450, 2 NC-4 allowances: ($23,400 - $12,750 - $5,000) * 4.09% / 52 = $4.44 -> $4.00
  const wk = stateTax.stateWithholding(
    { code: 'NC', manualRatePct: 0, allowances: 2 },
    45_000,
    { filingStatus: 'single', step2: false },
    52,
  );
  assert.equal(wk.supported, true);
  assert.equal(wk.cents, 400);
  assert.equal(wk.cents % 100, 0);

  // Married uses $12,750 (same as Single per NC-30 p. 19): ($52,000 - $12,750) * 4.09% / 26 = $61.74 -> $62.00
  const married = stateTax.stateWithholding(
    { code: 'NC', manualRatePct: 0, allowances: 0 },
    200_000,
    { filingStatus: 'married', step2: false },
    26,
  );
  assert.equal(married.cents, 6_200);

  // Head of Household uses $19,125: ($52,000 - $19,125 - $2,500) * 4.09% / 26 = $47.78 -> $48.00
  const hoh = stateTax.stateWithholding(
    { code: 'NC', manualRatePct: 0, allowances: 1 },
    200_000,
    { filingStatus: 'hoh', step2: false },
    26,
  );
  assert.equal(hoh.cents, 4_800);
  assert.equal(stateTax.unsupportedStates().some((u) => u.code === 'NC'), false);
});

test('state IA: matches Iowa DOR 2026 Withholding Formula Examples 1, 2, 3, 6 & 10 to the exact cent', () => {
  // Example 1: Biweekly $2,100, Single/Other, 1 allowance ($40 credit) -> $59.26
  const ex1 = stateTax.stateWithholding({ code: 'IA', manualRatePct: 0, allowances: 1 }, 210_000, { filingStatus: 'single', step2: false }, 26);
  assert.equal(ex1.cents, 5_926);
  // Example 2: Biweekly $2,100, Married one-earner, 2 allowances ($80 credit) -> $38.72
  const ex2 = stateTax.stateWithholding({ code: 'IA', manualRatePct: 0, allowances: 2 }, 210_000, { filingStatus: 'married', step2: false }, 26);
  assert.equal(ex2.cents, 3_872);
  // Example 3: Biweekly $2,100, HoH, 4 allowances ($160 credit) -> $45.15
  const ex3 = stateTax.stateWithholding({ code: 'IA', manualRatePct: 0, allowances: 4 }, 210_000, { filingStatus: 'hoh', step2: false }, 26);
  assert.equal(ex3.cents, 4_515);
  // Example 6: Monthly $5,000, HoH, 4 allowances ($160 credit) -> $114.92
  const ex6 = stateTax.stateWithholding({ code: 'IA', manualRatePct: 0, allowances: 4 }, 500_000, { filingStatus: 'hoh', step2: false }, 12);
  assert.equal(ex6.cents, 11_492);
  // Example 10: Monthly $5,000, Married one-earner, 2 allowances ($80 credit) -> $101.00
  const ex10 = stateTax.stateWithholding({ code: 'IA', manualRatePct: 0, allowances: 2 }, 500_000, { filingStatus: 'married', step2: false }, 12);
  assert.equal(ex10.cents, 10_100);
});

test('state KS: matches Kansas DOR KW-100 p. 6 Esmeralda Espinoza worked example ($41 whole dollar) and step2 single table', () => {
  // KW-100 p. 6: Married, spouse does not work, semimonthly $2,000, 1 dependent -> $41.00 rounded
  const ex = stateTax.stateWithholding({ code: 'KS', manualRatePct: 0, allowances: 1 }, 200_000, { filingStatus: 'married', step2: false }, 24);
  assert.equal(ex.supported, true);
  assert.equal(ex.cents, 4_100);
  assert.equal(ex.cents % 100, 0);
  // Married both-working uses Single personal exemption ($9,160) and Single brackets (5.2%/5.58%)
  const both = stateTax.stateWithholding({ code: 'KS', manualRatePct: 0, allowances: 0 }, 200_000, { filingStatus: 'married', step2: true }, 24);
  const single = stateTax.stateWithholding({ code: 'KS', manualRatePct: 0, allowances: 0 }, 200_000, { filingStatus: 'single', step2: false }, 24);
  assert.equal(both.cents, single.cents);
  assert.ok(both.cents > ex.cents);
});

test('state MS: matches Mississippi DOR Bi-weekly 2026 Table A ($12, $10, $28)', () => {
  // Single $1,010 biweekly, $6,000 base exemption (0 dependents) -> $12.00
  const r0 = stateTax.stateWithholding({ code: 'MS', manualRatePct: 0, allowances: 0 }, 101_000, { filingStatus: 'single', step2: false }, 26);
  assert.equal(r0.cents, 1_200);
  // Single $1,010 biweekly, 1 dependent ($7,500 total exemption) -> $10.00
  const r1 = stateTax.stateWithholding({ code: 'MS', manualRatePct: 0, allowances: 1 }, 101_000, { filingStatus: 'single', step2: false }, 26);
  assert.equal(r1.cents, 1_000);
  // Single $1,410 biweekly, 0 dependents -> $28.00
  const r2 = stateTax.stateWithholding({ code: 'MS', manualRatePct: 0, allowances: 0 }, 141_000, { filingStatus: 'single', step2: false }, 26);
  assert.equal(r2.cents, 2_800);
});

test('state ND: matches North Dakota 2026 Section 2 Weekly Table p. 47 across Single, MFJ and HoH', () => {
  // $1,487.50 weekly -> Single $7, MFJ $7, HoH $0
  assert.equal(stateTax.stateWithholding({ code: 'ND', manualRatePct: 0, allowances: 0 }, 148_750, { filingStatus: 'single', step2: false }, 52).cents, 700);
  assert.equal(stateTax.stateWithholding({ code: 'ND', manualRatePct: 0, allowances: 0 }, 148_750, { filingStatus: 'married', step2: false }, 52).cents, 700);
  assert.equal(stateTax.stateWithholding({ code: 'ND', manualRatePct: 0, allowances: 0 }, 148_750, { filingStatus: 'hoh', step2: false }, 52).cents, 0);
  // $1,812.50 weekly -> Single $14, MFJ $14, HoH $6
  assert.equal(stateTax.stateWithholding({ code: 'ND', manualRatePct: 0, allowances: 0 }, 181_250, { filingStatus: 'single', step2: false }, 52).cents, 1_400);
  assert.equal(stateTax.stateWithholding({ code: 'ND', manualRatePct: 0, allowances: 0 }, 181_250, { filingStatus: 'hoh', step2: false }, 52).cents, 600);
  // $2,912.50 weekly -> Single $35, HoH $27
  assert.equal(stateTax.stateWithholding({ code: 'ND', manualRatePct: 0, allowances: 0 }, 291_250, { filingStatus: 'single', step2: false }, 52).cents, 3_500);
  assert.equal(stateTax.stateWithholding({ code: 'ND', manualRatePct: 0, allowances: 0 }, 291_250, { filingStatus: 'hoh', step2: false }, 52).cents, 2_700);
});

test('state MN: matches Minnesota DOR 2026 wh-inst-26 p. 34 Computer Formula ($159 single, $111 married, step2 single table)', () => {
  // Single biweekly $3,000, 1 W-4MN allowance ($5,300): $72,700 taxable -> $4,141.005 / 26 = $159.27 -> $159.00
  const s = stateTax.stateWithholding({ code: 'MN', manualRatePct: 0, allowances: 1 }, 300_000, { filingStatus: 'single', step2: false }, 26);
  assert.equal(s.supported, true);
  assert.equal(s.cents, 15_900);
  assert.equal(s.cents % 100, 0);
  // Married biweekly $3,000, 2 W-4MN allowances ($10,600): $67,400 taxable -> $2,877.45 / 26 = $110.67 -> $111.00
  const m = stateTax.stateWithholding({ code: 'MN', manualRatePct: 0, allowances: 2 }, 300_000, { filingStatus: 'married', step2: false }, 26);
  assert.equal(m.cents, 11_100);
  // Married both-working uses Single brackets
  const both = stateTax.stateWithholding({ code: 'MN', manualRatePct: 0, allowances: 1 }, 300_000, { filingStatus: 'married', step2: true }, 26);
  assert.equal(both.cents, s.cents);
});

test('state SC: matches South Carolina WH-1603F (2026) worked example ($10.58), zero-allowance rule ($32.38), and $7,500 cap', () => {
  // WH-1603F printed worked example: weekly $750, 3 allowances -> $39,000 - $15,000 - $3,900 = $20,100 -> $549.90 / 52 = $10.58
  const ex = stateTax.stateWithholding({ code: 'SC', manualRatePct: 0, allowances: 3 }, 75_000, { filingStatus: 'single', step2: false }, 52);
  assert.equal(ex.supported, true);
  assert.equal(ex.cents, 1_058);
  // 0 allowances gets $0 standard deduction per WH-1603F: $39,000 taxable -> $1,683.90 / 52 = $32.38
  const zero = stateTax.stateWithholding({ code: 'SC', manualRatePct: 0, allowances: 0 }, 75_000, { filingStatus: 'single', step2: false }, 52);
  assert.equal(zero.cents, 3_238);
  // High earner ($100,000/yr, 1 allowance): 10% std deduction capped at $7,500 -> $87,500 taxable -> $4,593.90 / 26 = $176.69
  const capped = stateTax.stateWithholding({ code: 'SC', manualRatePct: 0, allowances: 1 }, 10_000_000 / 26, { filingStatus: 'single', step2: false }, 26);
  assert.equal(capped.cents, 17_669);
});

test('state VA: matches Virginia 2025-2026 Employer Withholding Formula p. 2 ($109.48 semimonthly, $8,750 std ded, $930/exemption)', () => {
  // John example p. 2: semimonthly $2,649.00, 5 exemptions -> T = $50,176 -> W = $2,627.62 / 24 = $109.48
  const ex = stateTax.stateWithholding({ code: 'VA', manualRatePct: 0, allowances: 5 }, 264_900, { filingStatus: 'single', step2: false }, 24);
  assert.equal(ex.supported, true);
  assert.equal(ex.cents, 10_948);
});

test('state VT: matches Vermont GB-1210-2026 p. 6 worked example ($45.76 married weekly) and step2 single brackets', () => {
  // GB-1210-2026 p. 6: weekly $1,800, Married, 2 allowances ($10,800) -> $82,800 taxable -> ($82,800 - $11,775)*3.35%/52 = $45.76
  const ex = stateTax.stateWithholding({ code: 'VT', manualRatePct: 0, allowances: 2 }, 180_000, { filingStatus: 'married', step2: false }, 52);
  assert.equal(ex.supported, true);
  assert.equal(ex.cents, 4_576);
  const both = stateTax.stateWithholding({ code: 'VT', manualRatePct: 0, allowances: 2 }, 180_000, { filingStatus: 'married', step2: true }, 52);
  const single = stateTax.stateWithholding({ code: 'VT', manualRatePct: 0, allowances: 2 }, 180_000, { filingStatus: 'single', step2: false }, 52);
  assert.equal(both.cents, single.cents);
  assert.ok(both.cents > ex.cents);
});

test('state ME: matches Maine 2026 Examples 1, 2, 3 ($0, $32, $256) plus 2% surcharge over $1M', () => {
  assert.equal(stateTax.stateWithholding({ code: 'ME', manualRatePct: 0, allowances: 2 }, 30_000, { filingStatus: 'single', step2: false }, 52).cents, 0);
  assert.equal(stateTax.stateWithholding({ code: 'ME', manualRatePct: 0, allowances: 2 }, 100_000, { filingStatus: 'single', step2: false }, 52).cents, 3_200);
  assert.equal(stateTax.stateWithholding({ code: 'ME', manualRatePct: 0, allowances: 2 }, 450_000, { filingStatus: 'married', step2: false }, 52).cents, 25_600);
  // Note (1): 2% surcharge above $1,000,000 single -> extra $4,000/yr on $1,200,000 taxable ($100k/mo, 0 allowances)
  const at1m = stateTax.stateWithholding({ code: 'ME', manualRatePct: 0, allowances: 0 }, 100_000_000 / 12, { filingStatus: 'single', step2: false }, 12).cents;
  const at12m = stateTax.stateWithholding({ code: 'ME', manualRatePct: 0, allowances: 0 }, 120_000_000 / 12, { filingStatus: 'single', step2: false }, 12).cents;
  assert.equal(at12m - at1m, Math.round((20_000_000 * 0.0915) / 12 / 100) * 100);
});

test('state OK: matches Oklahoma Packet OW-2 2026 p. 7 example ($37 semimonthly) and step2 single table', () => {
  const ex = stateTax.stateWithholding({ code: 'OK', manualRatePct: 0, allowances: 2 }, 182_500, { filingStatus: 'married', step2: false }, 24);
  assert.equal(ex.supported, true);
  assert.equal(ex.cents, 3_700);
  assert.equal(ex.cents % 100, 0);
  const both = stateTax.stateWithholding({ code: 'OK', manualRatePct: 0, allowances: 2 }, 182_500, { filingStatus: 'married', step2: true }, 24);
  const single = stateTax.stateWithholding({ code: 'OK', manualRatePct: 0, allowances: 2 }, 182_500, { filingStatus: 'single', step2: false }, 24);
  assert.equal(both.cents, single.cents);
  assert.ok(both.cents > ex.cents);
});

test('state RI: matches Rhode Island 2026 p. 9 example ($87.57/wk) and $290,800 exemption cutoff', () => {
  const ex = stateTax.stateWithholding({ code: 'RI', manualRatePct: 0, allowances: 1 }, 219_500, { filingStatus: 'single', step2: false }, 52);
  assert.equal(ex.supported, true);
  assert.equal(ex.cents, 8_757);
  // Above $290,800 annual wages ($300,000/yr = $25,000/mo), exemptions drop to $0
  const hi0 = stateTax.stateWithholding({ code: 'RI', manualRatePct: 0, allowances: 0 }, 2_500_000, { filingStatus: 'single', step2: false }, 12);
  const hi3 = stateTax.stateWithholding({ code: 'RI', manualRatePct: 0, allowances: 3 }, 2_500_000, { filingStatus: 'single', step2: false }, 12);
  assert.equal(hi3.cents, hi0.cents);
});

test('state WI: matches Wisconsin Pub. W-166 (1/26) p. 26 Examples 1, 2 & 3 ($7.59, $14.34, $22.08) to the exact cent', () => {
  assert.equal(stateTax.stateWithholding({ code: 'WI', manualRatePct: 0, allowances: 1 }, 35_000, { filingStatus: 'single', step2: false }, 52).cents, 759);
  assert.equal(stateTax.stateWithholding({ code: 'WI', manualRatePct: 0, allowances: 3 }, 50_000, { filingStatus: 'single', step2: false }, 52).cents, 1_434);
  assert.equal(stateTax.stateWithholding({ code: 'WI', manualRatePct: 0, allowances: 3 }, 100_000, { filingStatus: 'married', step2: false }, 26).cents, 2_208);
});

test('state CA: matches California EDD 2026 Method B Annualized Examples A ($0), E ($4.13) & F ($7.17) to the exact cent', () => {
  // Example A: low-income exemption (<= $18,896 single) -> $0.00
  assert.equal(stateTax.stateWithholding({ code: 'CA', manualRatePct: 0, allowances: 1 }, 21_000, { filingStatus: 'single', step2: false }, 52).cents, 0);
  // Example E: semimonthly $2,400 married 4 allowances -> $4.13
  assert.equal(stateTax.stateWithholding({ code: 'CA', manualRatePct: 0, allowances: 4 }, 240_000, { filingStatus: 'married', step2: false }, 24).cents, 413);
  // Example F: monthly $4,750 ($57,000/yr) married 4 allowances -> $7.17
  assert.equal(stateTax.stateWithholding({ code: 'CA', manualRatePct: 0, allowances: 4 }, 475_000, { filingStatus: 'married', step2: false }, 12).cents, 717);
});

test('state NY: matches NYS-50-T-NYS (1/26) Method II Column 5 examples & Method III 10.45% top-income flat rate', () => {
  // Single Example 3 ($50,000/mo, 3 exemptions): printed monthly table $3,576.63; exact annual schedule $3,576.64
  assert.equal(stateTax.stateWithholding({ code: 'NY', manualRatePct: 0, allowances: 3 }, 5_000_000, { filingStatus: 'single', step2: false }, 12).cents, 357_664);
  // Married Example 3 ($50,000/mo, 3 exemptions): printed monthly table $3,622.09; exact annual schedule $3,622.08
  assert.equal(stateTax.stateWithholding({ code: 'NY', manualRatePct: 0, allowances: 3 }, 5_000_000, { filingStatus: 'married', step2: false }, 12).cents, 362_208);
  // Method III top flat rate: Single $100,000/mo ($1.2M/yr, net $1,192,600 >= $1,077,550) @ 10.45% -> $10,385.56
  assert.equal(stateTax.stateWithholding({ code: 'NY', manualRatePct: 0, allowances: 0 }, 10_000_000, { filingStatus: 'single', step2: false }, 12).cents, 1_038_556);
});

test('state OH: matches Ohio HB 96 (Rev. 07/26) Optional Computer Formula across 2.99% and 3.40% tiers', () => {
  // Biweekly $2,000, 2 exemptions ($650 each): TW=$50,700 -> ($24,650*0.0299 + $416.80)/26 = $44.38
  assert.equal(stateTax.stateWithholding({ code: 'OH', manualRatePct: 0, allowances: 2 }, 200_000, { filingStatus: 'single', step2: false }, 26).cents, 4_438);
  // Biweekly $5,000, 1 exemption: TW=$129,350 -> ($29,350*0.034 + $2,627.905)/26 = $139.45
  assert.equal(stateTax.stateWithholding({ code: 'OH', manualRatePct: 0, allowances: 1 }, 500_000, { filingStatus: 'single', step2: false }, 26).cents, 13_945);
});

test('state WV: matches Form WV IT-100.2A (March 2026) one-earner ($99.68) and two-earner ($107.35) tables', () => {
  const one = stateTax.stateWithholding({ code: 'WV', manualRatePct: 0, allowances: 2 }, 300_000, { filingStatus: 'married', step2: false }, 26);
  const two = stateTax.stateWithholding({ code: 'WV', manualRatePct: 0, allowances: 2 }, 300_000, { filingStatus: 'married', step2: true }, 26);
  assert.equal(one.cents, 9_968);
  assert.equal(two.cents, 10_735);
  assert.ok(two.cents > one.cents);
});

test('state CO: matches Colorado DR 1098 (2026) 4.40% flat rate, $5,500/$11,000 deduction & whole-dollar rounding', () => {
  // Single $2,000 biweekly ($52,000 annual): ($52,000 - $5,500) * 4.40% / 26 = $78.69 -> $79.00
  assert.equal(stateTax.stateWithholding({ code: 'CO', manualRatePct: 0, allowances: 0 }, 200_000, { filingStatus: 'single', step2: false }, 26).cents, 7_900);
  // MFJ $3,000 biweekly ($78,000 annual): ($78,000 - $11,000) * 4.40% / 26 = $113.38 -> $113.00
  assert.equal(stateTax.stateWithholding({ code: 'CO', manualRatePct: 0, allowances: 0 }, 300_000, { filingStatus: 'married', step2: false }, 26).cents, 11_300);
  // Married Step 2 uses $5,500 single deduction: ($78,000 - $5,500) * 4.40% / 26 = $122.69 -> $123.00
  assert.equal(stateTax.stateWithholding({ code: 'CO', manualRatePct: 0, allowances: 0 }, 300_000, { filingStatus: 'married', step2: true }, 26).cents, 12_300);
});

test('state LA: matches Louisiana R-1306 (1/26) 3.09% flat formula with $12,875/$25,750 standard deductions', () => {
  // Single $2,000 biweekly ($52,000): ($52,000 - $12,875) * 3.09% / 26 = $46.50
  assert.equal(stateTax.stateWithholding({ code: 'LA', manualRatePct: 0, allowances: 0 }, 200_000, { filingStatus: 'single', step2: false }, 26).cents, 4_650);
  // MFJ $3,000 biweekly ($78,000): ($78,000 - $25,750) * 3.09% / 26 = $62.10
  assert.equal(stateTax.stateWithholding({ code: 'LA', manualRatePct: 0, allowances: 0 }, 300_000, { filingStatus: 'married', step2: false }, 26).cents, 6_210);
  // Married Step 2 uses one-half ($12,875): ($78,000 - $12,875) * 3.09% / 26 = $77.40
  assert.equal(stateTax.stateWithholding({ code: 'LA', manualRatePct: 0, allowances: 0 }, 300_000, { filingStatus: 'married', step2: true }, 26).cents, 7_740);
});

test('state MT: matches Montana HB 337 (2026) 4.70%/5.65% brackets after federal-aligned standard deduction', () => {
  // Single $3,000 biweekly ($78,000): taxable $61,900 -> ($47,500*4.7% + $14,400*5.65%)/26 = $3,046.10/26 = $117.16
  assert.equal(stateTax.stateWithholding({ code: 'MT', manualRatePct: 0, allowances: 0 }, 300_000, { filingStatus: 'single', step2: false }, 26).cents, 11_716);
  // MFJ $5,500 biweekly ($143,000): taxable $110,800 -> ($95,000*4.7% + $15,800*5.65%)/26 = $5,357.70/26 = $206.07
  assert.equal(stateTax.stateWithholding({ code: 'MT', manualRatePct: 0, allowances: 0 }, 550_000, { filingStatus: 'married', step2: false }, 26).cents, 20_607);
});

test('state NE: matches Nebraska 2026 Circular EN Table 2 Biweekly & Table 7 Annual ($67.92 single, $118.44 married)', () => {
  // Single $2,000 biweekly, 1 W-4N allowance ($2,440/yr): net $49,560 -> ($1,343.55 + ($49,560-$40,130)*4.48%)/26 = $67.92 (exact Table 2a match!)
  assert.equal(stateTax.stateWithholding({ code: 'NE', manualRatePct: 0, allowances: 1 }, 200_000, { filingStatus: 'single', step2: false }, 26).cents, 6_792);
  // Married $3,500 biweekly, 2 W-4N allowances ($4,880/yr): net $86,120 -> ($2,932.22 + ($86,120-$82,920)*4.60%)/26 = $118.44
  assert.equal(stateTax.stateWithholding({ code: 'NE', manualRatePct: 0, allowances: 2 }, 350_000, { filingStatus: 'married', step2: false }, 26).cents, 11_844);
});

test('state UT: matches Utah Pub 14 Rev. 04/26 (S.B. 60) 4.45% flat minus phased $485/$970 base allowance credit', () => {
  // Single $1,000 biweekly ($26,000): 4.45%=$1,157.00; credit=$485 - ($26,000-$9,348)*1.3%=$268.524 -> $888.476/26 = $34.17
  assert.equal(stateTax.stateWithholding({ code: 'UT', manualRatePct: 0, allowances: 0 }, 100_000, { filingStatus: 'single', step2: false }, 26).cents, 3_417);
  // Single $2,500 biweekly ($65,000 > $46,656 phaseout): credit=$0 -> $65,000*4.45%/26 = $111.25
  assert.equal(stateTax.stateWithholding({ code: 'UT', manualRatePct: 0, allowances: 0 }, 250_000, { filingStatus: 'single', step2: false }, 26).cents, 11_125);
  // MFJ $2,000 biweekly ($52,000): 4.45%=$2,314.00; credit=$970 - ($52,000-$18,696)*1.3%=$537.048 -> $1,776.952/26 = $68.34
  assert.equal(stateTax.stateWithholding({ code: 'UT', manualRatePct: 0, allowances: 0 }, 200_000, { filingStatus: 'married', step2: false }, 26).cents, 6_834);
});

test('state AR: matches Arkansas DFA 2026 Formula Method Gary p. 4 example ($36.50), midrange, recapture band & >=$100k', () => {
  // Gary official PDF p. 4 worked example: monthly $2,127, 2 exemptions -> $36.50 exact cent match
  assert.equal(stateTax.stateWithholding({ code: 'AR', manualRatePct: 0, allowances: 2 }, 212_700, { filingStatus: 'single', step2: false }, 12).cents, 3_650);
  // Biweekly $1,000, 1 exemption: $23,530 -> midrange $23,550 -> $513 - $29 = $484/26 = $18.62
  assert.equal(stateTax.stateWithholding({ code: 'AR', manualRatePct: 0, allowances: 1 }, 100_000, { filingStatus: 'single', step2: false }, 26).cents, 1_862);
  // Recapture band ($94,701-$97,600): biweekly $3,750, 0 exemptions -> net $95,030 -> midrange $95,050 -> $122.19
  assert.equal(stateTax.stateWithholding({ code: 'AR', manualRatePct: 0, allowances: 0 }, 375_000, { filingStatus: 'single', step2: false }, 26).cents, 12_219);
  // Exact dollar >= $100,001: biweekly $4,000, 2 exemptions -> net $101,530 -> $139.19
  assert.equal(stateTax.stateWithholding({ code: 'AR', manualRatePct: 0, allowances: 2 }, 400_000, { filingStatus: 'single', step2: false }, 26).cents, 13_919);
});

test('state AZ: matches Arizona DOR Form A-4 statutory 2.0% gross withholding default', () => {
  const r = stateTax.stateWithholding({ code: 'AZ', manualRatePct: 0, allowances: 0 }, 200_000, { filingStatus: 'single', step2: false }, 26);
  assert.equal(r.supported, true);
  assert.equal(r.cents, 4_000);
});

test('state DC: matches DC OTR FR-230 7-bracket schedule with $4,300 per D-4 allowance', () => {
  // Single biweekly $3,000 ($78,000/yr), 1 allowance ($4,300): net $73,700 -> ($3,500 + $13,700*8.5%)/26 = $179.40
  assert.equal(stateTax.stateWithholding({ code: 'DC', manualRatePct: 0, allowances: 1 }, 300_000, { filingStatus: 'single', step2: false }, 26).cents, 17_940);
});

test('state DE: matches Delaware bi-wk.pdf table cells to exact cent ($0.07, $4.40, $0.17, $10.06, $1.60, $0.90) & 6.60% top bracket', () => {
  assert.equal(stateTax.stateWithholding({ code: 'DE', manualRatePct: 0, allowances: 0 }, 20_500, { filingStatus: 'single', step2: false }, 26).cents, 7);
  assert.equal(stateTax.stateWithholding({ code: 'DE', manualRatePct: 0, allowances: 0 }, 36_500, { filingStatus: 'single', step2: false }, 26).cents, 440);
  assert.equal(stateTax.stateWithholding({ code: 'DE', manualRatePct: 0, allowances: 1 }, 36_500, { filingStatus: 'single', step2: false }, 26).cents, 17);
  assert.equal(stateTax.stateWithholding({ code: 'DE', manualRatePct: 0, allowances: 0 }, 51_000, { filingStatus: 'single', step2: false }, 26).cents, 1_006);
  assert.equal(stateTax.stateWithholding({ code: 'DE', manualRatePct: 0, allowances: 2 }, 51_000, { filingStatus: 'single', step2: false }, 26).cents, 160);
  assert.equal(stateTax.stateWithholding({ code: 'DE', manualRatePct: 0, allowances: 5 }, 76_000, { filingStatus: 'single', step2: false }, 26).cents, 90);
  // Above $60,000 taxable (30 Del. C. § 1102 6.60% top bracket): biweekly $2,850, 0 exemptions -> $140.75
  assert.equal(stateTax.stateWithholding({ code: 'DE', manualRatePct: 0, allowances: 0 }, 285_000, { filingStatus: 'single', step2: false }, 26).cents, 14_075);
});

test('state NJ: matches NJ-WT Annual Rate Tables A (Single/Step 2) & B (MFJ/HoH) with $1,000 allowance', () => {
  // Rate A Single biweekly $3,000, 1 allowance ($1,000): net $77,000 -> ($2,930 + $2,000*7%)/26 = $118.08
  assert.equal(stateTax.stateWithholding({ code: 'NJ', manualRatePct: 0, allowances: 1 }, 300_000, { filingStatus: 'single', step2: false }, 26).cents, 11_808);
  // Rate B MFJ biweekly $4,000, 2 allowances ($2,000): net $102,000 -> ($1,830 + $22,000*6.1%)/26 = $122.00
  assert.equal(stateTax.stateWithholding({ code: 'NJ', manualRatePct: 0, allowances: 2 }, 400_000, { filingStatus: 'married', step2: false }, 26).cents, 12_200);
  // Married Step 2 uses Rate A
  assert.equal(
    stateTax.stateWithholding({ code: 'NJ', manualRatePct: 0, allowances: 1 }, 300_000, { filingStatus: 'married', step2: true }, 26).cents,
    11_808,
  );
});

test('state NM: matches NM TRD FYI-104 (2026) 6-bracket schedule with federal-aligned standard deduction', () => {
  // Single biweekly $3,000 ($78,000 - $16,100 = $61,900): ($1,165.50 + ($61,900-$33,500)*4.7%)/26 = $96.17
  assert.equal(stateTax.stateWithholding({ code: 'NM', manualRatePct: 0, allowances: 0 }, 300_000, { filingStatus: 'single', step2: false }, 26).cents, 9_617);
  // MFJ biweekly $4,000 ($104,000 - $32,200 = $71,800): ($1,739 + ($71,800-$50,000)*4.7%)/26 = $106.29
  assert.equal(stateTax.stateWithholding({ code: 'NM', manualRatePct: 0, allowances: 0 }, 400_000, { filingStatus: 'married', step2: false }, 26).cents, 10_629);
});

test('state MA: matches 2026 Circular M printed Weekly table to exact cent ($7.16, $23.83, $19.60, $18.63), HoH credit & 9% surtax', () => {
  assert.equal(stateTax.stateWithholding({ code: 'MA', manualRatePct: 0, allowances: 0 }, 15_500, { filingStatus: 'single', step2: false }, 52).cents, 716);
  assert.equal(stateTax.stateWithholding({ code: 'MA', manualRatePct: 0, allowances: 0 }, 51_500, { filingStatus: 'single', step2: false }, 52).cents, 2_383);
  assert.equal(stateTax.stateWithholding({ code: 'MA', manualRatePct: 0, allowances: 1 }, 51_500, { filingStatus: 'single', step2: false }, 52).cents, 1_960);
  assert.equal(stateTax.stateWithholding({ code: 'MA', manualRatePct: 0, allowances: 2 }, 51_500, { filingStatus: 'single', step2: false }, 52).cents, 1_863);
  // Head of Household subtracts $120/yr ($10.00/mo exact, $4.62 biweekly before joint rounding -> $4.61 diff on $2,000)
  const s = stateTax.stateWithholding({ code: 'MA', manualRatePct: 0, allowances: 1 }, 200_000, { filingStatus: 'single', step2: false }, 26).cents;
  const h = stateTax.stateWithholding({ code: 'MA', manualRatePct: 0, allowances: 1 }, 200_000, { filingStatus: 'hoh', step2: false }, 26).cents;
  assert.equal(s - h, 461);
  const sMo = stateTax.stateWithholding({ code: 'MA', manualRatePct: 0, allowances: 1 }, 400_000, { filingStatus: 'single', step2: false }, 12).cents;
  const hMo = stateTax.stateWithholding({ code: 'MA', manualRatePct: 0, allowances: 1 }, 400_000, { filingStatus: 'hoh', step2: false }, 12).cents;
  assert.equal(sMo - hMo, 1_000);
  // 4% Fair Share surtax above $1,107,750 ($100k/mo = $1.2M/yr, 1 ex): $5,259.50/mo
  assert.equal(stateTax.stateWithholding({ code: 'MA', manualRatePct: 0, allowances: 1 }, 10_000_000, { filingStatus: 'single', step2: false }, 12).cents, 525_950);
  // Low-income threshold: < $8,000/yr with >=1 exemption -> $0
  assert.equal(stateTax.stateWithholding({ code: 'MA', manualRatePct: 0, allowances: 1 }, 15_000, { filingStatus: 'single', step2: false }, 52).cents, 0);
});

test('state OR: matches Oregon 150-206-436 (2026) Examples 1 & 2 ($1,789/yr -> $149.08/mo, $68.81/biwk) and high-income phaseout', () => {
  const exMo = stateTax.stateWithholding({ code: 'OR', manualRatePct: 0, allowances: 0 }, 2_500_000 / 12, { filingStatus: 'single', step2: false }, 12, { fedWithholdingPeriodCents: 100_000 / 12 });
  assert.equal(exMo.cents, 14_908);
  const exBi = stateTax.stateWithholding({ code: 'OR', manualRatePct: 0, allowances: 0 }, 2_500_000 / 26, { filingStatus: 'single', step2: false }, 26, { fedWithholdingPeriodCents: 100_000 / 26 });
  assert.equal(exBi.cents, 6_881);
  assert.equal(stateTax.stateWithholding({ code: 'OR', manualRatePct: 0, allowances: 1 }, 300_000, { filingStatus: 'single', step2: false }, 26).cents, 20_227);
});

test('state AL: matches Alabama ALDOR 2026 stepped deduction, FIT subtraction, tiered dependents & 2%/4%/5% brackets', () => {
  assert.equal(stateTax.stateWithholding({ code: 'AL', manualRatePct: 0, allowances: 1 }, 200_000, { filingStatus: 'single', step2: false }, 26).cents, 8_200);
  assert.equal(stateTax.stateWithholding({ code: 'AL', manualRatePct: 0, allowances: 2 }, 300_000, { filingStatus: 'married', step2: false }, 26).cents, 12_000);
});

test('state CT: matches Connecticut DRS TPG-211 (2026) Tables A-E across Single & Married', () => {
  assert.equal(stateTax.stateWithholding({ code: 'CT', manualRatePct: 0, allowances: 0 }, 300_000, { filingStatus: 'single', step2: false }, 26).cents, 14_096);
  assert.equal(stateTax.stateWithholding({ code: 'CT', manualRatePct: 0, allowances: 0 }, 400_000, { filingStatus: 'married', step2: false }, 26).cents, 16_423);
});

test('state HI: matches Hawaii 2026 Booklet A ($4,350 extra allowance, $1,144/HW-4, 12 brackets 1.4%-11%)', () => {
  assert.equal(stateTax.stateWithholding({ code: 'HI', manualRatePct: 0, allowances: 1 }, 300_000, { filingStatus: 'single', step2: false }, 26).cents, 16_929);
  assert.equal(stateTax.stateWithholding({ code: 'HI', manualRatePct: 0, allowances: 2 }, 400_000, { filingStatus: 'married', step2: false }, 26).cents, 19_930);
});

test('state IN & MD: compute verified 2026 state withholding AND emit non-silent mandatory county localTaxWarning notices', () => {
  const inRes = stateTax.stateWithholding({ code: 'IN', manualRatePct: 0, allowances: 1 }, 200_000, { filingStatus: 'single', step2: false }, 26);
  assert.equal(inRes.supported, true);
  assert.equal(inRes.cents, 5_787);
  assert.match(inRes.warnings.join(' '), /county income tax/i);

  const mdRes = stateTax.stateWithholding({ code: 'MD', manualRatePct: 0, allowances: 1 }, 300_000, { filingStatus: 'single', step2: false }, 26);
  assert.equal(mdRes.supported, true);
  assert.equal(mdRes.cents, 12_842);
  assert.match(mdRes.warnings.join(' '), /county local income tax/i);
});

test('computePaycheck runs cleanly for all thirty-eight newly verified taxed jurisdictions (all 50 states + DC)', () => {
  const localWarnStates = new Set(['IN', 'MD']);
  for (const code of ['AL', 'AR', 'AZ', 'CA', 'CO', 'CT', 'DC', 'DE', 'GA', 'HI', 'IA', 'ID', 'IN', 'KS', 'LA', 'MA', 'MD', 'ME', 'MI', 'MN', 'MS', 'MT', 'NC', 'ND', 'NE', 'NJ', 'NM', 'NY', 'OH', 'OK', 'OR', 'RI', 'SC', 'UT', 'VA', 'VT', 'WI', 'WV']) {
    const p = engine.computePaycheck(
      { ...BASE_COMP, annualSalaryCents: 9_100_000, state: { code, manualRatePct: 0, allowances: 1 } },
      NO_INPUT, 26, NO_YTD, NO_SUTA,
    );
    assert.ok(p.stateCents > 0, `${code} should withhold positive state tax on $91k`);
    if (localWarnStates.has(code)) assert.match(p.warnings.join(' '), /county/i, `${code} must surface mandatory county tax warning`);
    else assert.deepEqual(p.warnings, [], `${code} should emit zero coverage warnings`);
  }
});

test('stateCatalog exports all 51 verified US jurisdictions (50 states + DC) with primary-source citations', () => {
  const catalog = stateTax.stateCatalog();
  assert.deepEqual(
    stateTax.supportedStates(),
    ['AK', 'AL', 'AR', 'AZ', 'CA', 'CO', 'CT', 'DC', 'DE', 'FL', 'GA', 'HI', 'IA', 'ID', 'IL', 'IN', 'KS', 'KY', 'LA', 'MA', 'MD', 'ME', 'MI', 'MN', 'MO', 'MS', 'MT', 'NC', 'ND', 'NE', 'NH', 'NJ', 'NM', 'NV', 'NY', 'OH', 'OK', 'OR', 'PA', 'RI', 'SC', 'SD', 'TN', 'TX', 'UT', 'VA', 'VT', 'WA', 'WI', 'WV', 'WY'],
  );
  assert.equal(catalog.length, 51);
  for (const entry of catalog) {
    assert.ok(entry.name.length > 2, `${entry.code} has full state name`);
    assert.ok(entry.source.length > 10, `${entry.code} cites primary source`);
  }
  assert.equal(catalog.find((e) => e.code === 'IA').allowanceCreditCents, 4_000);
});

test('GET /states and POST /states/preview enforce 401 before DB, validate inputs, and return verified or warned results', async () => {
  const { routes, calls } = makeRouteHarness();
  const unauthGet = await invoke(routes, 'get /states', {});
  const unauthPost = await invoke(routes, 'post /states/preview', { body: { stateCode: 'NC', taxablePeriodCents: 200_000 } });
  assert.equal(unauthGet.statusCode, 401);
  assert.equal(unauthPost.statusCode, 401);
  assert.equal(calls.length, 0);

  const authed = { oidc: { user: { sub: 'owner-1' } } };
  const listRes = await invoke(routes, 'get /states', { ...authed, query: { code: 'NC' } });
  assert.equal(listRes.statusCode, 200);
  assert.equal(listRes.body.taxYear, 2026);
  assert.equal(listRes.body.supported.length, 51);
  assert.equal(listRes.body.catalog.length, 51);
  assert.equal(listRes.body.unsupported.length, 1);
  assert.equal(listRes.body.unsupported[0].code, 'PR');
  assert.equal(listRes.body.detail.supported, true);
  assert.match(listRes.body.detail.source, /NC-30/);

  const badRes = await invoke(routes, 'post /states/preview', { ...authed, body: { stateCode: 'GA', taxablePeriodCents: -50 } });
  assert.equal(badRes.statusCode, 400);

  const gaRes = await invoke(routes, 'post /states/preview', {
    ...authed,
    body: { stateCode: 'GA', payFrequency: 'semimonthly', taxablePeriodCents: 200_000, filingStatus: 'married', step2: false, allowances: 1 },
  });
  assert.equal(gaRes.statusCode, 200);
  assert.equal(gaRes.body.withholdingCents, 2_703);
  assert.equal(gaRes.body.supported, true);
  assert.deepEqual(gaRes.body.warnings, []);

  const prRes = await invoke(routes, 'post /states/preview', {
    ...authed,
    body: { stateCode: 'PR', payFrequency: 'biweekly', taxablePeriodCents: 200_000, filingStatus: 'single', allowances: 0, manualRatePct: 0 },
  });
  assert.equal(prRes.statusCode, 200);
  assert.equal(prRes.body.supported, false);
  assert.equal(prRes.body.withholdingCents, 0);
  assert.match(prRes.body.warnings.join(' '), /ZERO state income tax was withheld/);
});
