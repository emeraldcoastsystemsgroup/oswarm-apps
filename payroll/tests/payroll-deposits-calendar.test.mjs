/**
 * Payroll Backlog Items 8 & 14 — quarterly FUTA ($500 rule) deposit schedule,
 * manual EFTPS confirmation paid-vs-owed reconciliation, and annual dual-calendar
 * payday preview (Federal Reserve K.8 funding shifts + IRS Pub 15 deposit dates).
 *
 * Runs directly against the COMPILED routes (`routes/payroll-deposits.js`,
 * `routes/payroll-calendar.js`, `routes/payroll-routes.js`) in plain Node.
 *
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import * as path from 'node:path';

const require = createRequire(import.meta.url);
const Module = require('node:module');
const here = path.dirname(fileURLToPath(import.meta.url));

function fakeRouter() {
  const routes = new Map();
  const reg = (m) => (p, h) => { routes.set(`${m} ${p}`, h); };
  return { routes, get: reg('get'), post: reg('post'), put: reg('put'), delete: reg('delete') };
}
const STUBS = {
  express: { Router: () => fakeRouter() },
  '@/shared/logger': { createChildLogger: () => ({ error() {}, warn() {}, info() {}, debug() {} }) },
  '@/shared/services/database': { buildOwnerRlsPolicyStatements: () => [], runRuntimeSchemaBootstrap: async () => {} },
  '@/features/personal-data': {
    isEncrypted: (v) => typeof v === 'string' && v.startsWith('enc:'),
    encryptField: async (_sub, v) => (v == null ? null : `enc:${v}`),
    decryptField: async (_sub, v) => (typeof v === 'string' && v.startsWith('enc:') ? v.slice(4) : v),
  },
  '@/shared/security/explicit-write-confirmation': {
    hasExplicitWriteConfirmation: (b) => !!b && typeof b === 'object' && b.confirm === true,
    confirmationRequiredPayload: (guard, action) => ({ error: 'confirmation_required', guard, message: `${action} requires confirm: true.` }),
  },
};
const origLoad = Module._load;
Module._load = function (request, ...rest) {
  if (Object.prototype.hasOwnProperty.call(STUBS, request)) return STUBS[request];
  return origLoad.call(this, request, ...rest);
};
const { createPayrollRoutes } = require('../routes/payroll-routes.js');
const {
  buildDepositSchedule, buildFutaSchedule, reconcileDepositConfirmations, validateDepositConfirmation,
} = require('../routes/payroll-deposits.js');
const { buildPaydayCalendar } = require('../routes/payroll-calendar.js');
Module._load = origLoad;

const SUB = 'user-dep-cal-1';
const AUTHED = { oidc: { user: { sub: SUB } } };

function makeRes() {
  const r = { statusCode: 200, body: null };
  r.status = (n) => { r.statusCode = n; return r; };
  r.json = (o) => { r.body = o; return r; };
  r.send = (o) => { r.body = o; return r; };
  return r;
}

async function call(pool, method, route, req) {
  const h = createPayrollRoutes({ pool, appPackageDir: path.join(here, '..') }).routes.get(`${method} ${route}`);
  assert.ok(h, `route ${method} ${route} must be registered`);
  const res = makeRes();
  await h({ body: {}, params: {}, query: {}, ...req }, res);
  return res;
}

/* ── FUTA $500 carry-forward schedule ────────────────────────────────────── */

test('buildFutaSchedule applies the $500 cumulative threshold and holiday-rolled quarter due dates (26 CFR 31.6302(c)-3)', () => {
  const rows = buildFutaSchedule({ 1: 30_000, 2: 35_000, 3: 20_000, 4: 15_000 }, 2026);
  assert.equal(rows.length, 4);
  // Q1 $300 <= $500 -> carry forward, $0 due
  assert.equal(rows[0].carryForward, true);
  assert.equal(rows[0].amountDueCents, 0);
  assert.equal(rows[0].dueDate, '2026-04-30');
  // Q2 $300 + $350 = $650 > $500 -> deposit $650 by 2026-07-31
  assert.equal(rows[1].carryForward, false);
  assert.equal(rows[1].amountDueCents, 65_000);
  assert.equal(rows[1].dueDate, '2026-07-31');
  // Q3 $200 <= $500 -> carry forward, $0 due; Oct 31 2026 is Saturday -> rolls to Monday 2026-11-02
  assert.equal(rows[2].carryForward, true);
  assert.equal(rows[2].amountDueCents, 0);
  assert.equal(rows[2].dueDate, '2026-11-02');
  // Q4 $200 + $150 = $350 due by 2027-02-01 (Jan 31 2027 is Sunday) or with Form 940
  assert.equal(rows[3].carryForward, false);
  assert.equal(rows[3].amountDueCents, 35_000);
  assert.equal(rows[3].dueDate, '2027-02-01');
  assert.match(rows[3].note, /Form 940/);
  // Clean company produces empty FUTA schedule.
  assert.deepEqual(buildFutaSchedule({ 1: 0, 2: 0, 3: 0, 4: 0 }, 2026), []);
});

/* ── confirmation validation & paid-vs-owed reconciliation ───────────────── */

test('reconcileDepositConfirmations classifies overdue, due-soon, partial, paid, and upcoming obligations accurately', () => {
  const base = buildDepositSchedule([
    { payDate: '2026-01-30', liabilityCents: 200_000 }, // monthly due 2026-02-17
    { payDate: '2026-02-27', liabilityCents: 300_000 }, // monthly due 2026-03-16
    { payDate: '2026-03-27', liabilityCents: 400_000 }, // monthly due 2026-04-15
    { payDate: '2026-04-24', liabilityCents: 500_000 }, // monthly due 2026-05-15
  ], 'monthly', 2026, '2026-04-13');
  const reconciled = reconcileDepositConfirmations(base, [], [
    { filingId: 'f1', periodKey: base.obligations[0].periodKey, taxKind: '941', year: 2026, quarter: 1, dueDate: '2026-02-17', confirmationNumber: 'EFTPS-1', depositedOn: '2026-02-17', amountCents: 200_000, note: '', recordedAt: '' },
    { filingId: 'f2', periodKey: base.obligations[1].periodKey, taxKind: '941', year: 2026, quarter: 1, dueDate: '2026-03-16', confirmationNumber: 'EFTPS-2', depositedOn: '2026-03-16', amountCents: 100_000, note: '', recordedAt: '' },
  ], '2026-04-13');

  assert.equal(reconciled.obligations[0].status, 'paid');
  assert.equal(reconciled.obligations[0].remainingCents, 0);
  // 2026-03-16 < 2026-04-13 with remaining > 0 -> overdue even with partial payment
  assert.equal(reconciled.obligations[1].status, 'overdue');
  assert.equal(reconciled.obligations[1].paidCents, 100_000);
  assert.equal(reconciled.obligations[1].remainingCents, 200_000);
  // 2026-04-15 is 2 days from 2026-04-13 -> due-soon
  assert.equal(reconciled.obligations[2].status, 'due-soon');
  // 2026-05-15 is > 3 days away -> upcoming
  assert.equal(reconciled.obligations[3].status, 'upcoming');
  assert.equal(reconciled.summary.totalOwedCents, 1_400_000);
  assert.equal(reconciled.summary.totalPaidCents, 300_000);
  assert.equal(reconciled.summary.totalRemainingCents, 1_100_000);
  assert.equal(reconciled.summary.paidCount, 1);
  assert.equal(reconciled.summary.overdueCount, 1);
  assert.equal(reconciled.summary.dueSoonCount, 1);
  assert.equal(reconciled.summary.upcomingCount, 1);
});

test('validateDepositConfirmation accepts valid EFTPS inputs and refuses bad inputs in words', () => {
  const ok = validateDepositConfirmation({
    periodKey: '2026|monthly|2026-01', confirmationNumber: ' 2026-EFTPS-991 ', depositedOn: '2026-02-17',
    amountCents: 300_000, year: 2026, quarter: 1, dueDate: '2026-02-17', taxKind: '941',
  });
  assert.equal(ok.confirmationNumber, '2026-EFTPS-991');
  assert.throws(() => validateDepositConfirmation({ periodKey: '', confirmationNumber: 'X', depositedOn: '2026-02-17', amountCents: 100, year: 2026 }), /periodKey/);
  assert.throws(() => validateDepositConfirmation({ periodKey: 'k', confirmationNumber: '', depositedOn: '2026-02-17', amountCents: 100, year: 2026 }), /confirmation number/);
  assert.throws(() => validateDepositConfirmation({ periodKey: 'k', confirmationNumber: 'X', depositedOn: 'bad', amountCents: 100, year: 2026 }), /YYYY-MM-DD/);
  assert.throws(() => validateDepositConfirmation({ periodKey: 'k', confirmationNumber: 'X', depositedOn: '2026-02-17', amountCents: 0, year: 2026 }), /positive whole number/);
});

/* ── annual dual-calendar payday schedule preview ────────────────────────── */

test('buildPaydayCalendar shifts Federal Reserve holiday paydays, flags 2026-07-03 Fed/IRS divergence, and refuses unheld years', () => {
  const cal = buildPaydayCalendar(2026, 'biweekly', { firstPayDate: '2026-01-02', depositorStatus: 'semiweekly', shiftOffHolidays: true });
  assert.equal(cal.count, 26);
  // Juneteenth Friday 2026-06-19 -> shifts to 2026-06-18
  const juneteenth = cal.rows.find((r) => r.scheduledDate === '2026-06-19');
  assert.equal(juneteenth.fundedDate, '2026-06-18');
  assert.equal(juneteenth.shifted, true);
  // July 3 2026: Federal Reserve OPEN (Saturday July 4 costs Fed nothing), IRS legal holiday -> funded 2026-07-03 with fedIrsDivergence = true
  const july3 = cal.rows.find((r) => r.scheduledDate === '2026-07-03');
  assert.equal(july3.fundedDate, '2026-07-03');
  assert.equal(july3.shifted, false);
  assert.equal(july3.fedIrsDivergence, true);
  assert.equal(cal.shiftedCount, 1);
  assert.equal(cal.divergenceCount, 1);

  // Weekly Friday calendar hits both Juneteenth (2026-06-19) and Christmas (2026-12-25) plus July 3 divergence
  const weekly = buildPaydayCalendar(2026, 'weekly', { firstPayDate: '2026-01-02', depositorStatus: 'semiweekly', shiftOffHolidays: true });
  assert.equal(weekly.count, 52);
  const xmas = weekly.rows.find((r) => r.scheduledDate === '2026-12-25');
  assert.equal(xmas.fundedDate, '2026-12-24');
  assert.equal(xmas.shifted, true);
  assert.ok(weekly.shiftedCount >= 2);
  assert.equal(weekly.divergenceCount, 1);

  assert.throws(() => buildPaydayCalendar(2035, 'biweekly'), /Federal Reserve/);
});

/* ── HTTP route contract: confirm gates, owner scoping, round-trip ───────── */

test('POST/DELETE /deposits/confirm and GET /calendar/schedule enforce 401, 428 confirm, owner scoping, and round-trip reconciliation', async () => {
  const filings = [];
  const audits = [];
  const calls = [];
  const pool = {
    async query(rawSql, params = []) {
      const sql = String(rawSql).replace(/\s+/g, ' ').trim();
      calls.push({ sql, params });
      if (/FROM payroll_company/.test(sql)) {
        return { rows: [{ user_sub: params[0], pay_frequency: 'biweekly', depositor_status: 'semiweekly', shift_pay_date: true }], rowCount: 1 };
      }
      if (/FROM payroll_run_lines/.test(sql)) {
        return { rows: [{ pay_date: '2026-05-22', liability: '400000', futa: '60000' }], rowCount: 1 };
      }
      if (/^SELECT filing_id, period, totals/.test(sql)) {
        const owned = filings.filter((f) => f.user_sub === params[0]);
        return { rows: owned.map((f) => ({ ...f })), rowCount: owned.length };
      }
      if (/^INSERT INTO payroll_filings/.test(sql)) {
        const rec = { filing_id: params[0], user_sub: params[1], kind: 'eftps_deposit', period: params[2], totals: params[3], note: params[4], produced_by: params[5], produced_at: '2026-05-28T12:00:00Z' };
        filings.push(rec);
        return { rows: [rec], rowCount: 1 };
      }
      if (/^DELETE FROM payroll_filings/.test(sql)) {
        const idx = filings.findIndex((f) => f.filing_id === params[0] && f.user_sub === params[1]);
        if (idx < 0) return { rows: [], rowCount: 0 };
        const [removed] = filings.splice(idx, 1);
        return { rows: [removed], rowCount: 1 };
      }
      if (/^INSERT INTO payroll_audit/.test(sql)) { audits.push(params); return { rows: [], rowCount: 1 }; }
      return { rows: [], rowCount: 0 };
    },
  };

  // 401 before querying on all new routes.
  for (const [m, r] of [['post', '/deposits/confirm'], ['delete', '/deposits/confirm/:filingId'], ['get', '/calendar/schedule']]) {
    calls.length = 0;
    const unauth = await call(pool, m, r, { params: { filingId: 'x' } });
    assert.equal(unauth.statusCode, 401, `${m} ${r} must 401 unauthenticated`);
    assert.equal(calls.length, 0);
  }

  // 428 without confirm: true (zero writes).
  const noConfPost = await call(pool, 'post', '/deposits/confirm', { ...AUTHED, body: { periodKey: 'k', confirmationNumber: '123', depositedOn: '2026-05-28', amountCents: 400_000, year: 2026 } });
  assert.equal(noConfPost.statusCode, 428);
  assert.equal(filings.length, 0);

  // Check initial unpaid deposit schedule: Memorial Day shifts Friday 2026-05-22 due date from Wed 2026-05-27 to Thu 2026-05-28.
  const before = await call(pool, 'get', '/reports/deposits', { ...AUTHED, query: { year: '2026' } });
  assert.equal(before.statusCode, 200);
  assert.equal(before.body.obligations[0].dueDate, '2026-05-28');
  assert.equal(before.body.obligations[0].extraDaysForHolidays, 1);
  assert.equal(before.body.obligations[0].paidCents, 0);
  assert.equal(before.body.futaObligations[0].amountDueCents, 60_000);
  assert.equal(before.body.futaObligations[0].dueDate, '2026-07-31');

  // Record EFTPS confirmation -> paid status + summary updates.
  const key = before.body.obligations[0].periodKey;
  const saved = await call(pool, 'post', '/deposits/confirm', {
    ...AUTHED,
    body: { confirm: true, periodKey: key, taxKind: '941', year: 2026, quarter: 2, dueDate: '2026-05-28', confirmationNumber: 'EFTPS-2026-528', depositedOn: '2026-05-28', amountCents: 400_000 },
  });
  assert.equal(saved.statusCode, 200);
  const filingId = saved.body.confirmation.filingId;
  const after = await call(pool, 'get', '/reports/deposits', { ...AUTHED, query: { year: '2026' } });
  assert.equal(after.body.obligations[0].status, 'paid');
  assert.equal(after.body.obligations[0].paidCents, 400_000);
  assert.equal(after.body.obligations[0].remainingCents, 0);
  assert.equal(after.body.obligations[0].confirmations[0].confirmationNumber, 'EFTPS-2026-528');

  // Another tenant cannot delete the confirmation (404).
  const otherDel = await call(pool, 'delete', '/deposits/confirm/:filingId', {
    oidc: { user: { sub: 'other-sub' } }, params: { filingId }, body: { confirm: true },
  });
  assert.equal(otherDel.statusCode, 404);
  assert.equal(filings.length, 1);

  // Owner deletes without confirm -> 428; with confirm -> 200 and reverts unpaid.
  const noConfDel = await call(pool, 'delete', '/deposits/confirm/:filingId', { ...AUTHED, params: { filingId }, body: {} });
  assert.equal(noConfDel.statusCode, 428);
  const del = await call(pool, 'delete', '/deposits/confirm/:filingId', { ...AUTHED, params: { filingId }, body: { confirm: true } });
  assert.equal(del.statusCode, 200);
  assert.equal(filings.length, 0);
  assert.equal(audits.length, 2);

  // GET /calendar/schedule returns 200 for 2026 and 422 in words for an unheld year.
  const sched = await call(pool, 'get', '/calendar/schedule', { ...AUTHED, query: { year: '2026', firstPayDate: '2026-01-02' } });
  assert.equal(sched.statusCode, 200);
  assert.equal(sched.body.count, 26);
  assert.equal(sched.body.divergenceCount, 1);

  const badYr = await call(pool, 'get', '/calendar/schedule', { ...AUTHED, query: { year: '2035' } });
  assert.equal(badYr.statusCode, 422);
  assert.match(badYr.body.message, /Federal Reserve/);
});
