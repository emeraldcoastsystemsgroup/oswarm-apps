import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Module = require('node:module');

const STUBS = {
  express: { Router: () => fakeRouter() },
  '@/shared/logger': { createChildLogger: () => ({ error() {}, warn() {}, info() {}, debug() {} }) },
  '@/shared/services/database': { buildOwnerRlsPolicyStatements: () => [], runRuntimeSchemaBootstrap: async () => {} },
  '@/features/personal-data': {
    isEncrypted: (v) => typeof v === 'string' && v.startsWith('enc:'),
    encryptField: async (_sub, v) => (v === null || v === undefined ? null : `enc:${v}`),
    decryptField: async (_sub, v) => (typeof v === 'string' && v.startsWith('enc:') ? v.slice(4) : v),
  },
  '@/shared/security/explicit-write-confirmation': {
    hasExplicitWriteConfirmation: (b) => !!b && typeof b === 'object' && b.confirm === true,
    confirmationRequiredPayload: (guard, action) => ({ error: 'confirmation_required', guard, message: `${action} requires confirm: true.` }),
  },
};
function fakeRouter() {
  const routes = new Map();
  const reg = (m) => (p, h) => { routes.set(`${m} ${p}`, h); };
  return { routes, get: reg('get'), post: reg('post'), put: reg('put'), delete: reg('delete') };
}
const origLoad = Module._load;
Module._load = function (r, ...rest) {
  if (Object.prototype.hasOwnProperty.call(STUBS, r)) return STUBS[r];
  return origLoad.call(this, r, ...rest);
};

const {
  CLAIM_OF_RIGHT_THRESHOLD_CENTS, buildW2cWorksheet, classifyRepayment, computeRepayment,
} = require('../routes/payroll-repayments.js');
const { createPayrollRoutes } = require('../routes/payroll-routes.js');

function invoke(handler, { sub, query = {}, params = {}, body = {} } = {}) {
  return new Promise((resolve) => {
    const out = { status: 200, body: null };
    const req = { oidc: sub ? { user: { sub } } : undefined, headers: {}, query, params, body };
    const res = {
      headersSent: false,
      status(c) { out.status = c; return res; },
      json(b) { out.body = b; res.headersSent = true; resolve(out); return res; },
      send(b) { out.body = b; res.headersSent = true; resolve(out); return res; },
      type() { return res; },
      set() { return res; },
    };
    Promise.resolve(handler(req, res, () => {})).then(() => { if (!res.headersSent) resolve(out); });
  });
}

test('prior-year overpayment repayment leaves Box 1 and Box 2 UNCHANGED while moving Boxes 3-6 via Form W-2c (Pub 15 § 13 / IRC § 1341)', () => {
  // Employee overpaid $4,000.00 in 2025, repaid in 2026: SS tax = $248.00, Med tax = $58.00, FIT = $600.00.
  const withoutStmt = computeRepayment({
    employeeId: 'e1', originalTaxYear: 2025, repaymentDate: '2026-02-15',
    grossRepaidCents: 400_000, fitWithheldCents: 60_000, ficaStatementObtained: false,
  });
  assert.equal(withoutStmt.kind, 'prior_year');
  assert.equal(withoutStmt.requiresW2c, true);
  assert.equal(withoutStmt.box1DeltaCents, 0, 'Box 1 MUST NOT move on a prior-year repayment');
  assert.equal(withoutStmt.box2DeltaCents, 0, 'Box 2 MUST NOT move on a prior-year repayment');
  assert.equal(withoutStmt.box3DeltaCents, -400_000);
  assert.equal(withoutStmt.box4DeltaCents, -24_800, '6.2% of $4,000');
  assert.equal(withoutStmt.box5DeltaCents, -400_000);
  assert.equal(withoutStmt.box6DeltaCents, -5_800, '1.45% of $4,000');
  assert.equal(withoutStmt.employeeRepaysCents, 400_000, 'without FICA statement, employee repays full gross');
  assert.equal(withoutStmt.claimOfRightEligible, true, '$4,000 > $3,000 IRC 1341 threshold');
  assert.equal(CLAIM_OF_RIGHT_THRESHOLD_CENTS, 300_000);
  assert.match(withoutStmt.warnings.join(' '), /26 CFR 31\.6413\(a\)-1/);
  assert.match(withoutStmt.citation, /Publication 15/);

  // With written FICA non-claim statement, employee repays gross minus SS + Medicare tax, and Additional Medicare is NOT refunded by employer.
  const withStmt = computeRepayment({
    employeeId: 'e1', originalTaxYear: 2025, repaymentDate: '2026-02-15',
    grossRepaidCents: 400_000, fitWithheldCents: 60_000, addlMedicareTaxCents: 3_600, ficaStatementObtained: true,
  });
  assert.equal(withStmt.employeeRepaysCents, 400_000 - 24_800 - 5_800);
  assert.equal(withStmt.box6DeltaCents, -5_800, 'prior-year Additional Medicare is NOT included in employer Box 6 W-2c delta');
  assert.match(withStmt.warnings.join(' '), /Form 8959/);

  const w2c = buildW2cWorksheet('Elena Vega', 'Emerald Coast LLC', {
    box1: 8_000_000, box2: 1_200_000, box3: 8_000_000, box4: 496_000, box5: 8_000_000, box6: 116_000,
  }, withStmt);
  const byBox = Object.fromEntries(w2c.rows.map((r) => [r.box, r]));
  assert.equal(byBox['1'].correctInformationCents, 8_000_000, 'W-2c leaves Box 1 strictly equal to Previously Reported');
  assert.equal(byBox['1'].unchangedByRule, true);
  assert.equal(byBox['2'].correctInformationCents, 1_200_000, 'W-2c leaves Box 2 strictly equal to Previously Reported');
  assert.equal(byBox['3'].correctInformationCents, 7_600_000);
  assert.equal(byBox['4'].correctInformationCents, 471_200);
  assert.equal(byBox['5'].correctInformationCents, 7_600_000);
  assert.equal(byBox['6'].correctInformationCents, 110_200);
  assert.match(w2c.receipt, /IRC § 1341/);
  assert.match(w2c.caveat, /Open Swarm/);
});

test('same-year overpayment repayment reduces Boxes 1-6 directly and collects net amount with no W-2c', () => {
  const same = computeRepayment({
    employeeId: 'e1', originalTaxYear: 2026, repaymentDate: '2026-06-10',
    grossRepaidCents: 200_000, fitWithheldCents: 30_000,
  });
  assert.equal(same.kind, 'same_year');
  assert.equal(same.requiresW2c, false);
  assert.equal(same.claimOfRightEligible, false);
  assert.equal(same.box1DeltaCents, -200_000);
  assert.equal(same.box2DeltaCents, -30_000);
  assert.equal(same.box3DeltaCents, -200_000);
  assert.equal(same.box4DeltaCents, -12_400);
  assert.equal(same.box5DeltaCents, -200_000);
  assert.equal(same.box6DeltaCents, -2_900);
  assert.equal(same.employeeRepaysCents, 200_000 - 30_000 - 12_400 - 2_900);

  assert.throws(() => classifyRepayment(2026, '2025-12-31'), /cannot be earlier/);
  assert.throws(() => computeRepayment({ employeeId: 'e1', originalTaxYear: 2025, repaymentDate: '2026-01-01', grossRepaidCents: 0 }), /greater than zero/);
  assert.throws(() => computeRepayment({ employeeId: 'e1', originalTaxYear: 2025, repaymentDate: '2026-01-01', grossRepaidCents: 100_000, ssWagesCents: 200_000 }), /cannot exceed/);
});

test('repayment routes enforce 401, 428 confirm, owner isolation, clean-tenant empty list, and full W-2c round-trip', async () => {
  const repayments = [];
  let queries = 0;
  const employees = [{ employee_id: 'emp-alice', user_sub: 'alice', first_name: 'Elena', last_name: 'Vega' }];
  const pool = {
    async query(rawSql, params = []) {
      queries += 1;
      const sql = String(rawSql).replace(/\s+/g, ' ').trim();
      if (/FROM payroll_company/.test(sql)) return { rows: [{ user_sub: params[0], company_name: 'Emerald Coast LLC' }], rowCount: 1 };
      if (/FROM payroll_employees WHERE employee_id = \$1 AND user_sub = \$2/.test(sql)) {
        const hit = employees.find((e) => e.employee_id === params[0] && e.user_sub === params[1]);
        return { rows: hit ? [hit] : [], rowCount: hit ? 1 : 0 };
      }
      if (/FROM payroll_repayments WHERE repayment_id = \$1 AND user_sub = \$2/.test(sql)) {
        const hit = repayments.find((r) => r.repayment_id === params[0] && r.user_sub === params[1]);
        return { rows: hit ? [hit] : [], rowCount: hit ? 1 : 0 };
      }
      if (/FROM payroll_repayments rp/.test(sql)) {
        const owned = repayments.filter((r) => r.user_sub === params[0]);
        return { rows: owned.map((r) => ({ ...r, first_name: 'Elena', last_name: 'Vega' })), rowCount: owned.length };
      }
      if (/^INSERT INTO payroll_repayments/.test(sql)) {
        const rec = {
          repayment_id: params[0], user_sub: params[1], employee_id: params[2], kind: params[3],
          original_tax_year: params[4], repayment_date: params[5], gross_repaid_cents: params[6],
          fit_withheld_cents: params[7], ss_wages_cents: params[8], ss_tax_cents: params[9],
          medicare_wages_cents: params[10], medicare_tax_cents: params[11], addl_medicare_tax_cents: params[12],
          fica_statement_obtained: params[13], box1_delta_cents: params[14], box2_delta_cents: params[15],
          box3_delta_cents: params[16], box4_delta_cents: params[17], box5_delta_cents: params[18],
          box6_delta_cents: params[19], employee_repays_cents: params[20], note: params[21],
          recorded_by: params[22], recorded_at: '2026-02-15T12:00:00Z',
        };
        repayments.push(rec);
        return { rows: [rec], rowCount: 1 };
      }
      if (/^DELETE FROM payroll_repayments/.test(sql)) {
        const idx = repayments.findIndex((r) => r.repayment_id === params[0] && r.user_sub === params[1]);
        if (idx < 0) return { rows: [], rowCount: 0 };
        const [removed] = repayments.splice(idx, 1);
        return { rows: [removed], rowCount: 1 };
      }
      if (/SUM\(l\.fit_taxable_cents\)/.test(sql)) {
        return { rows: [{ box1: 8_000_000, box2: 1_200_000, box3: 8_000_000, box4: 496_000, box5: 8_000_000, box6: 116_000 }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    },
  };

  const router = createPayrollRoutes({ pool });
  const listH = router.routes.get('get /repayments');
  const prevH = router.routes.get('post /repayments/preview');
  const postH = router.routes.get('post /repayments');
  const w2cH = router.routes.get('get /repayments/:repaymentId/w2c');
  const delH = router.routes.get('delete /repayments/:repaymentId');

  // 401 before touching pool.
  assert.equal((await invoke(listH)).status, 401);
  assert.equal((await invoke(prevH, { body: {} })).status, 401);
  assert.equal((await invoke(postH, { body: { confirm: true } })).status, 401);
  assert.equal(queries, 0);

  // Clean tenant gets empty list.
  const empty = await invoke(listH, { sub: 'clean-co' });
  assert.equal(empty.status, 200);
  assert.deepEqual(empty.body, { repayments: [] });

  // 428 without confirm: true.
  const payload = { employeeId: 'emp-alice', originalTaxYear: 2025, repaymentDate: '2026-02-15', grossRepaidCents: 400_000, fitWithheldCents: 60_000, ficaStatementObtained: true };
  assert.equal((await invoke(postH, { sub: 'alice', body: payload })).status, 428);

  // Preview works without writing.
  const prev = await invoke(prevH, { sub: 'alice', body: payload });
  assert.equal(prev.status, 200);
  assert.equal(prev.body.preview.box1DeltaCents, 0);
  assert.equal(repayments.length, 0);

  // Create -> GET -> W-2c -> Bob blocked (404) -> Delete.
  const created = await invoke(postH, { sub: 'alice', body: { confirm: true, ...payload } });
  assert.equal(created.status, 201);
  const id = created.body.repayment.repaymentId;

  const w2c = await invoke(w2cH, { sub: 'alice', params: { repaymentId: id } });
  assert.equal(w2c.status, 200);
  assert.equal(w2c.body.rows.find((r) => r.box === '1').deltaCents, 0);
  assert.equal(w2c.body.rows.find((r) => r.box === '3').correctInformationCents, 7_600_000);

  assert.equal((await invoke(w2cH, { sub: 'bob', params: { repaymentId: id } })).status, 404);
  assert.equal((await invoke(delH, { sub: 'bob', params: { repaymentId: id }, body: { confirm: true } })).status, 404);
  assert.equal((await invoke(delH, { sub: 'alice', params: { repaymentId: id }, body: { confirm: true } })).status, 200);
  assert.deepEqual((await invoke(listH, { sub: 'alice' })).body, { repayments: [] });
});
