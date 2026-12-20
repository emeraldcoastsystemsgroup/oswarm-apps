import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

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
  FL_WAGE_BASE_CENTS, buildRt6InstallmentPlan, formRt6, rt6MonthlyEmployment, validateRt6FilingRecord,
} = require('../routes/payroll-rt6.js');
const { flsaSummary } = require('../routes/payroll-flsa-records.js');
const { createPayrollRoutes } = require('../routes/payroll-routes.js');

function invoke(handler, { sub, query = {}, params = {}, body = {} } = {}) {
  return new Promise((resolve) => {
    const out = { status: 200, body: null };
    const req = {
      oidc: sub ? { user: { sub } } : undefined,
      headers: {},
      query, params, body,
    };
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

test('buildRt6InstallmentPlan splits tax evenly across Q1-Q3, puts remainder and $5 fee on #1, and refuses Q4 installments', async () => {
  const q1 = buildRt6InstallmentPlan(2026, 1, 10_001, 500, 0, 0);
  assert.equal(q1.length, 4);
  assert.deepEqual(q1.map((p) => p.dueDate), ['2026-04-30', '2026-07-31', '2026-10-31', '2026-12-31']);
  assert.equal(q1[0].amountCents, 2_500 + 1 + 500);
  assert.equal(q1[0].includesFeeCents, 500);
  assert.equal(q1[1].amountCents, 2_500);
  assert.equal(q1.reduce((s, p) => s + p.amountCents, 0), 10_501);

  const q2 = buildRt6InstallmentPlan(2026, 2, 18_900, 500, 2_500, 85);
  assert.equal(q2.length, 3);
  assert.equal(q2.reduce((s, p) => s + p.amountCents, 0), 18_900 + 500 + 2_500 + 85);

  assert.deepEqual(buildRt6InstallmentPlan(2026, 4, 18_900, 500), []);

  // Q4 installment election in formRt6 warns and does not charge the $5 fee.
  const q4Pool = {
    query: async (sql) => (/suta_cents/.test(sql) ? { rows: [{ suta: 2_700 }] } : {
      rows: [{ employee_id: 'e1', first_name: 'Ana', last_name: 'Cruz', ssn_last4: '1234', quarter_gross: 100_000, prior_gross: 0 }],
    }),
  };
  const q4 = await formRt6(q4Pool, 'u1', { state_code: 'FL', suta_rate_pct: 2.7, suta_wage_base_cents: FL_WAGE_BASE_CENTS }, 2026, 4, { installment: true });
  assert.deepEqual(q4.installments, []);
  assert.equal(q4.lines.find((l) => l.line === '8').valueCents, 0);
  assert.match(q4.warnings.join(' '), /Q4 has no installment option/);
});

test('rt6MonthlyEmployment computes 12th-of-month dates per quarter and handles empty clean-tenant results', async () => {
  let capturedParams = null;
  const filled = await rt6MonthlyEmployment({
    query: async (_sql, params) => { capturedParams = params; return { rows: [{ m1: '3', m2: '4', m3: '4' }] }; },
  }, 'u1', 2026, 2);
  assert.deepEqual(capturedParams, ['u1', '2026-04-12', '2026-05-12', '2026-06-12']);
  assert.deepEqual(filled, [
    { month: '2026-04', twelfthDate: '2026-04-12', count: 3 },
    { month: '2026-05', twelfthDate: '2026-05-12', count: 4 },
    { month: '2026-06', twelfthDate: '2026-06-12', count: 4 },
  ]);

  const clean = await rt6MonthlyEmployment({ query: async () => ({ rows: [{ m1: '0', m2: '0', m3: '0' }] }) }, 'u-clean', 2026, 1);
  assert.deepEqual(clean.map((m) => m.count), [0, 0, 0]);
});

test('validateRt6FilingRecord accepts valid filings including $0 zero-wage returns and refuses invalid input in words', () => {
  const zero = validateRt6FilingRecord({ year: 2026, quarter: 1, confirmationNumber: 'FL-ZERO-1', filedOn: '2026-04-15', amountCents: 0 });
  assert.equal(zero.period, '2026-Q1');
  assert.equal(zero.amountCents, 0);

  assert.throws(() => validateRt6FilingRecord({ year: 1999, quarter: 1, confirmationNumber: 'X', filedOn: '2026-04-15', amountCents: 0 }), /year/);
  assert.throws(() => validateRt6FilingRecord({ year: 2026, quarter: 5, confirmationNumber: 'X', filedOn: '2026-04-15', amountCents: 0 }), /quarter/);
  assert.throws(() => validateRt6FilingRecord({ year: 2026, quarter: 1, confirmationNumber: '', filedOn: '2026-04-15', amountCents: 0 }), /confirmation number/);
  assert.throws(() => validateRt6FilingRecord({ year: 2026, quarter: 1, confirmationNumber: 'X', filedOn: 'bad', amountCents: 0 }), /YYYY-MM-DD/);
  assert.throws(() => validateRt6FilingRecord({ year: 2026, quarter: 1, confirmationNumber: 'X', filedOn: '2026-04-15', amountCents: -1 }), /non-negative/);
});

test('flsaSummary rolls up hours, pay, gaps, and retention bounds across periods and empty clean-tenant rosters', () => {
  const empty = flsaSummary([], 2);
  assert.deepEqual(empty, {
    periodCount: 0, totalHours: 0, straightTimeCents: 0, premiumCents: 0,
    totalWagesCents: 0, netPaidCents: 0, gapCount: 2, earliestKeepUntil: null, latestKeepUntil: null,
  });
  const rolled = flsaSummary([
    {
      runId: 'r1', kind: 'regular', payDate: '2026-03-13', periodStart: '2026-02-23', periodEnd: '2026-03-08',
      daily: [{ date: '2026-02-23', hours: 8 }],
      workweeks: [{ start: '2026-02-22', hours: 45, straightTimeCents: 90_000, premiumCents: 5_000, regularRateCents: 2_000 }],
      excludedPayments: [], straightTimeCents: 90_000, premiumCents: 5_000, additionsAndDeductions: [],
      totalWagesCents: 95_000, netPaidCents: 78_000, keepUntil: '2029-03-13', gaps: [],
    },
    {
      runId: 'r2', kind: 'regular', payDate: '2026-06-19', periodStart: '2026-06-01', periodEnd: '2026-06-14',
      daily: null,
      workweeks: [{ start: 'pay period', hours: 40, straightTimeCents: 80_000, premiumCents: 0, regularRateCents: null }],
      excludedPayments: [], straightTimeCents: 80_000, premiumCents: 0, additionsAndDeductions: [],
      totalWagesCents: 80_000, netPaidCents: 66_000, keepUntil: '2029-06-19', gaps: ['daily missing'],
    },
  ], 1);
  assert.equal(rolled.periodCount, 2);
  assert.equal(rolled.totalHours, 85);
  assert.equal(rolled.straightTimeCents, 170_000);
  assert.equal(rolled.premiumCents, 5_000);
  assert.equal(rolled.totalWagesCents, 175_000);
  assert.equal(rolled.netPaidCents, 144_000);
  assert.equal(rolled.gapCount, 2);
  assert.equal(rolled.earliestKeepUntil, '2029-03-13');
  assert.equal(rolled.latestKeepUntil, '2029-06-19');
});

test('GET /forms/rt6 and POST/DELETE /forms/rt6/record enforce 401, 428 confirm, owner scoping, and round-trip confirmation state', async () => {
  const filings = [];
  let queries = 0;
  const pool = {
    async query(rawSql, params = []) {
      queries += 1;
      const sql = String(rawSql).replace(/\s+/g, ' ').trim();
      if (/FROM payroll_company/.test(sql)) {
        return { rows: [{ user_sub: params[0], state_code: 'FL', suta_rate_pct: 2.7, suta_wage_base_cents: FL_WAGE_BASE_CENTS }], rowCount: 1 };
      }
      if (/COUNT\(DISTINCT l\.employee_id\)/.test(sql)) {
        return { rows: [{ m1: '2', m2: '2', m3: '2' }], rowCount: 1 };
      }
      if (/SUM\(l\.suta_cents\)/.test(sql)) {
        return { rows: [{ suta: 18_900 }], rowCount: 1 };
      }
      if (/FROM payroll_run_lines l/.test(sql)) {
        return {
          rows: [
            { employee_id: 'e1', first_name: 'Ana', last_name: 'Cruz', ssn_last4: '4321', quarter_gross: 400_000, prior_gross: 0 },
            { employee_id: 'e2', first_name: 'Ben', last_name: 'Diaz', ssn_last4: '8765', quarter_gross: 400_000, prior_gross: 400_000 },
          ],
          rowCount: 2,
        };
      }
      if (/^SELECT filing_id, period, totals/.test(sql)) {
        const owned = filings.filter((f) => f.user_sub === params[0] && f.period === params[1]);
        return { rows: owned.map((f) => ({ ...f })), rowCount: owned.length };
      }
      if (/^INSERT INTO payroll_filings/.test(sql)) {
        const rec = { filing_id: params[0], user_sub: params[1], kind: 'rt6', period: params[2], totals: params[3], note: params[4], produced_by: params[5], produced_at: '2026-07-15T12:00:00Z' };
        filings.push(rec);
        return { rows: [rec], rowCount: 1 };
      }
      if (/^DELETE FROM payroll_filings/.test(sql)) {
        const idx = filings.findIndex((f) => f.filing_id === params[0] && f.user_sub === params[1]);
        if (idx < 0) return { rows: [], rowCount: 0 };
        const [removed] = filings.splice(idx, 1);
        return { rows: [removed], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    },
  };

  const router = createPayrollRoutes({ pool });
  const getRt6 = router.routes.get('get /forms/rt6');
  const postRec = router.routes.get('post /forms/rt6/record');
  const delRec = router.routes.get('delete /forms/rt6/record/:filingId');

  // 401 unauthenticated before touching the database.
  assert.equal((await invoke(getRt6)).status, 401);
  assert.equal((await invoke(postRec, { body: { confirm: true } })).status, 401);
  assert.equal((await invoke(delRec, { params: { filingId: 'x' }, body: { confirm: true } })).status, 401);
  assert.equal(queries, 0);

  // 428 without confirm: true.
  const noConf = await invoke(postRec, { sub: 'alice', body: { year: 2026, quarter: 2, confirmationNumber: 'FL-1', filedOn: '2026-07-15', amountCents: 18_900 } });
  assert.equal(noConf.status, 428);

  // Initial GET returns Line 1 monthly employment, installment plan, and filingRecord: null.
  const before = await invoke(getRt6, { sub: 'alice', query: { year: '2026', quarter: '2', installment: 'true' } });
  assert.equal(before.status, 200);
  assert.equal(before.body.monthlyEmployment.length, 3);
  assert.equal(before.body.monthlyEmployment[0].count, 2);
  assert.equal(before.body.installments.length, 3);
  assert.equal(before.body.filingRecord, null);

  // POST records confirmation -> GET reflects it.
  const created = await invoke(postRec, {
    sub: 'alice',
    body: { confirm: true, year: 2026, quarter: 2, confirmationNumber: 'FL-RT6-2026Q2-77', filedOn: '2026-07-15', amountCents: 19_400, installment: true },
  });
  assert.equal(created.status, 201);
  const fid = created.body.filing.filingId;

  const after = await invoke(getRt6, { sub: 'alice', query: { year: '2026', quarter: '2', installment: 'true' } });
  assert.equal(after.body.filingRecord.confirmationNumber, 'FL-RT6-2026Q2-77');

  // Owner isolation: bob cannot see or delete alice's filing.
  const bobView = await invoke(getRt6, { sub: 'bob', query: { year: '2026', quarter: '2' } });
  assert.equal(bobView.body.filingRecord, null);
  const bobDel = await invoke(delRec, { sub: 'bob', params: { filingId: fid }, body: { confirm: true } });
  assert.equal(bobDel.status, 404);

  // Alice removes her confirmation -> back to null.
  const aliceDel = await invoke(delRec, { sub: 'alice', params: { filingId: fid }, body: { confirm: true } });
  assert.equal(aliceDel.status, 200);
  const cleared = await invoke(getRt6, { sub: 'alice', query: { year: '2026', quarter: '2' } });
  assert.equal(cleared.body.filingRecord, null);
});

test('every payroll/migrations/*.sql file on disk is declared under migrations: in payroll/oshal-app.yaml', () => {
  const pkgDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const onDisk = fs.readdirSync(path.join(pkgDir, 'migrations')).filter((f) => f.endsWith('.sql')).sort();
  const manifest = fs.readFileSync(path.join(pkgDir, 'oshal-app.yaml'), 'utf8');
  for (const file of onDisk) {
    assert.ok(manifest.includes(`migrations/${file}`), `oshal-app.yaml migrations: must declare migrations/${file}`);
  }
});
