import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../..');
const require = createRequire(import.meta.url);
const Module = require('node:module');
const toolchainRequire = createRequire(path.resolve(repoRoot, 'scripts/toolchain/package.json'));
const express = toolchainRequire('express');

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
  if (r === 'express') return express;
  return origLoad.call(this, r, ...rest);
};

const {
  validateEmployeeSub, maskSubPreview, buildSafeStubSnapshot, buildSafeW2Snapshot,
} = require('../routes/payroll-self-service.js');
const { createPayrollRoutes } = require('../routes/payroll-routes.js');

function makeFixtureState() {
  return {
    companies: new Map([
      ['emp_co', {
        user_sub: 'emp_co', name: 'Gulf Coast Labs', legal_name: 'Gulf Coast Labs LLC',
        ein_encrypted: 'ENC_EIN_SUPERSECRET_99', ein_last4: '4321',
        address_line1: '100 Harbor Blvd', city: 'Tampa', state: 'FL', zip: '32541',
        state_code: 'FL', pay_frequency: 'biweekly', depositor_status: 'monthly',
      }],
    ]),
    employees: [
      {
        employee_id: 'emp-alice', user_sub: 'emp_co', first_name: 'Alice', last_name: 'Rivera',
        ssn_encrypted: 'ENC_SSN_ALICE_SUPERSECRET', ssn_last4: '1111', work_state: 'FL',
        worker_type: 'w2', occupation: 'Engineer', department: 'R&D', prior_ytd_year: 0,
      },
      {
        employee_id: 'emp-bob', user_sub: 'emp_co', first_name: 'Bob', last_name: 'Vance',
        ssn_encrypted: 'ENC_SSN_BOB_SUPERSECRET', ssn_last4: '2222', work_state: 'CA',
        worker_type: 'w2', occupation: 'Designer', department: 'Design', prior_ytd_year: 0,
      },
    ],
    runs: [
      { run_id: 'run-1', user_sub: 'emp_co', kind: 'regular', status: 'paid', period_start: '2026-01-01', period_end: '2026-01-14', pay_date: '2026-01-16' },
    ],
    lines: [
      {
        run_id: 'run-1', user_sub: 'emp_co', employee_id: 'emp-alice',
        gross_cents: 400_000, pretax_cents: 20_000, fit_taxable_cents: 380_000, supplemental_taxable_cents: 0,
        fit_cents: 45_000, ss_taxable_cents: 400_000, ss_cents: 24_800, fica_taxable_cents: 400_000,
        medicare_cents: 5_800, addl_medicare_cents: 0, state_cents: 0, local_tax_cents: 0, local_tax_breakdown: '[]',
        posttax_cents: 0, garnishment_cents: 0, net_cents: 304_400, regular_hours: 80, overtime_hours: 0,
        k401_cents: 20_000, health_cents: 0, roth_cents: 0, tips_cents: 0, deferral_cents: 20_000, qualified_ot_cents: 0,
      },
      {
        run_id: 'run-1', user_sub: 'emp_co', employee_id: 'emp-bob',
        gross_cents: 500_000, pretax_cents: 0, fit_taxable_cents: 500_000, supplemental_taxable_cents: 0,
        fit_cents: 70_000, ss_taxable_cents: 500_000, ss_cents: 31_000, fica_taxable_cents: 500_000,
        medicare_cents: 7_250, addl_medicare_cents: 0, state_cents: 25_000, local_tax_cents: 6_500, local_tax_breakdown: '[{"code":"CA_SDI","cents":6500}]',
        posttax_cents: 0, garnishment_cents: 0, net_cents: 360_250, regular_hours: 80, overtime_hours: 0,
        k401_cents: 0, health_cents: 0, roth_cents: 0, tips_cents: 0, deferral_cents: 0, qualified_ot_cents: 0,
      },
    ],
    grants: [],
    stubs: [],
    w2s: [],
    audits: [],
  };
}

function handleSelfServiceSql(st, sql, params) {
  if (/SELECT EXISTS\(SELECT 1 FROM payroll_company WHERE user_sub = \$1\) AS has_company, EXISTS\(SELECT 1 FROM payroll_self_service_grants/.test(sql)) {
    return { rows: [{ has_company: st.companies.has(params[0]), has_grant: st.grants.some((g) => g.employee_sub === params[0] && g.status === 'active') }] };
  }
  if (/SELECT EXISTS\(SELECT 1 FROM payroll_company WHERE user_sub = \$1\) AS has_company/.test(sql)) {
    return { rows: [{ has_company: st.companies.has(params[0]) }] };
  }
  if (/INSERT INTO payroll_self_service_grants/.test(sql)) {
    const [grant_id, user_sub, employee_id, employee_sub] = params;
    const idx = st.grants.findIndex((g) => g.user_sub === user_sub && g.employee_id === employee_id);
    const rec = { grant_id: idx >= 0 ? st.grants[idx].grant_id : grant_id, user_sub, employee_id, employee_sub, status: 'active', invited_by: user_sub, invited_at: '2026-02-01T00:00:00Z', revoked_at: null, revoked_by: '', last_synced_at: null };
    if (idx >= 0) st.grants[idx] = rec; else st.grants.push(rec);
    return { rows: [{ ...rec }] };
  }
  if (/UPDATE payroll_self_service_grants SET last_synced_at/.test(sql)) {
    const g = st.grants.find((x) => x.user_sub === params[0] && x.employee_id === params[1]);
    if (g) g.last_synced_at = '2026-02-01T00:01:00Z';
    return { rows: [] };
  }
  if (/UPDATE payroll_self_service_grants SET status = 'revoked'/.test(sql)) {
    const g = st.grants.find((x) => x.grant_id === params[0] && x.user_sub === params[1]);
    if (!g) return { rows: [] };
    g.status = 'revoked'; g.revoked_at = '2026-02-02T00:00:00Z'; g.revoked_by = params[2];
    return { rows: [{ ...g }] };
  }
  if (/DELETE FROM payroll_self_service_stubs/.test(sql)) {
    st.stubs = st.stubs.filter((s) => !(s.user_sub === params[0] && s.employee_id === params[1] && (params.length < 3 || s.employee_sub !== params[2])));
    return { rows: [] };
  }
  if (/DELETE FROM payroll_self_service_w2/.test(sql)) {
    st.w2s = st.w2s.filter((w) => !(w.user_sub === params[0] && w.employee_id === params[1] && (params.length < 3 || w.employee_sub !== params[2])));
    return { rows: [] };
  }
  if (/INSERT INTO payroll_self_service_stubs/.test(sql)) {
    const rec = {
      stub_id: params[0], user_sub: params[1], employee_sub: params[2], employee_id: params[3], run_id: params[4],
      pay_date: params[5], period_start: params[6], period_end: params[7], run_kind: params[8],
      company_name: params[9], employee_name: params[10], gross_cents: params[11], net_cents: params[12],
      stub_json: JSON.parse(params[13]), published_at: '2026-02-01T00:01:00Z',
    };
    const idx = st.stubs.findIndex((s) => s.user_sub === rec.user_sub && s.run_id === rec.run_id && s.employee_id === rec.employee_id);
    if (idx >= 0) st.stubs[idx] = rec; else st.stubs.push(rec);
    return { rows: [] };
  }
  if (/INSERT INTO payroll_self_service_w2/.test(sql)) {
    const rec = {
      w2_id: params[0], user_sub: params[1], employee_sub: params[2], employee_id: params[3], tax_year: params[4],
      company_name: params[5], employee_name: params[6], ssn_last4: params[7],
      wages_box1_cents: params[8], fit_box2_cents: params[9], w2_json: JSON.parse(params[10]), published_at: '2026-02-01T00:01:00Z',
    };
    const idx = st.w2s.findIndex((w) => w.user_sub === rec.user_sub && w.employee_id === rec.employee_id && w.tax_year === rec.tax_year);
    if (idx >= 0) st.w2s[idx] = rec; else st.w2s.push(rec);
    return { rows: [] };
  }
  return null;
}

function handleSelfServiceReads(st, sql, params) {
  if (/SELECT employee_id FROM payroll_self_service_grants WHERE user_sub = \$1 AND employee_sub = \$2/.test(sql)) {
    return { rows: st.grants.filter((g) => g.user_sub === params[0] && g.employee_sub === params[1] && g.status === 'active' && g.employee_id !== params[2]) };
  }
  if (/SELECT \* FROM payroll_self_service_grants WHERE grant_id = \$1 AND user_sub = \$2/.test(sql)) {
    return { rows: st.grants.filter((g) => g.grant_id === params[0] && g.user_sub === params[1]) };
  }
  if (/SELECT grant_id, employee_id, employee_sub FROM payroll_self_service_grants WHERE grant_id = \$1/.test(sql)) {
    return { rows: st.grants.filter((g) => g.grant_id === params[0] && g.user_sub === params[1] && g.status === 'active') };
  }
  if (/FROM payroll_self_service_grants g LEFT JOIN payroll_employees/.test(sql)) {
    return {
      rows: st.grants.filter((g) => g.user_sub === params[0]).map((g) => {
        const emp = st.employees.find((e) => e.employee_id === g.employee_id) || {};
        return {
          ...g, first_name: emp.first_name || '', last_name: emp.last_name || '', worker_type: emp.worker_type || 'w2',
          stub_count: st.stubs.filter((s) => s.user_sub === g.user_sub && s.employee_id === g.employee_id).length,
          w2_years: st.w2s.filter((w) => w.user_sub === g.user_sub && w.employee_id === g.employee_id).map((w) => w.tax_year),
        };
      }),
    };
  }
  if (/FROM payroll_self_service_grants WHERE employee_sub = \$1 AND status = 'active'/.test(sql)) {
    return { rows: st.grants.filter((g) => g.employee_sub === params[0] && g.status === 'active') };
  }
  if (/SELECT COUNT\(\*\)::int AS c FROM payroll_self_service_stubs s/.test(sql)) {
    const active = st.stubs.filter((s) => s.employee_sub === params[0] && st.grants.some((g) => g.user_sub === s.user_sub && g.employee_id === s.employee_id && g.employee_sub === params[0] && g.status === 'active'));
    return { rows: [{ c: active.length }] };
  }
  if (/SELECT DISTINCT w\.tax_year FROM payroll_self_service_w2 w/.test(sql)) {
    const yrs = [...new Set(st.w2s.filter((w) => w.employee_sub === params[0] && st.grants.some((g) => g.user_sub === w.user_sub && g.employee_id === w.employee_id && g.employee_sub === params[0] && g.status === 'active')).map((w) => w.tax_year))];
    return { rows: yrs.map((tax_year) => ({ tax_year })) };
  }
  if (/FROM payroll_self_service_stubs s JOIN payroll_self_service_grants g/.test(sql)) {
    const hasId = /WHERE s\.stub_id = \$1/.test(sql);
    const sub = hasId ? params[1] : params[0];
    const matching = st.stubs.filter((s) => (!hasId || s.stub_id === params[0]) && s.employee_sub === sub
      && st.grants.some((g) => g.user_sub === s.user_sub && g.employee_id === s.employee_id && g.employee_sub === sub && g.status === 'active'));
    return { rows: matching };
  }
  if (/FROM payroll_self_service_w2 w JOIN payroll_self_service_grants g/.test(sql)) {
    const sub = params[0], year = params[1];
    const matching = st.w2s.filter((w) => w.employee_sub === sub && (!year || w.tax_year === year)
      && st.grants.some((g) => g.user_sub === w.user_sub && g.employee_id === w.employee_id && g.employee_sub === sub && g.status === 'active'));
    return { rows: matching };
  }
  return null;
}

function makePool(st) {
  return {
    async query(rawSql, params = []) {
      const sql = String(rawSql).replace(/\s+/g, ' ').trim();
      const ssWrite = handleSelfServiceSql(st, sql, params);
      if (ssWrite) return ssWrite;
      const ssRead = handleSelfServiceReads(st, sql, params);
      if (ssRead) return ssRead;
      if (/INSERT INTO payroll_audit/.test(sql)) { st.audits.push({ params }); return { rows: [] }; }
      if (/FROM payroll_company WHERE user_sub = \$1/.test(sql)) {
        const c = st.companies.get(params[0]);
        return { rows: c ? [{ ...c }] : [] };
      }
      if (/FROM payroll_employees WHERE employee_id = \$1 AND user_sub = \$2/.test(sql)) {
        return { rows: st.employees.filter((e) => e.employee_id === params[0] && e.user_sub === params[1]) };
      }
      if (/SELECT r\.run_id, r\.kind, r\.period_start/.test(sql)) {
        return {
          rows: st.lines.filter((l) => l.user_sub === params[0] && l.employee_id === params[1]).map((l) => {
            const run = st.runs.find((r) => r.run_id === l.run_id);
            return { ...l, kind: run.kind, period_start: run.period_start, period_end: run.period_end, pay_date: run.pay_date };
          }),
        };
      }
      if (/COALESCE\(SUM\(l\.gross_cents\),0\) gross/.test(sql)) {
        const ls = st.lines.filter((l) => l.user_sub === params[0] && l.employee_id === params[1]);
        const sum = (k) => ls.reduce((a, x) => a + Number(x[k] || 0), 0);
        return { rows: [{ gross: sum('gross_cents'), fit: sum('fit_cents'), ss: sum('ss_cents'), medicare: sum('medicare_cents') + sum('addl_medicare_cents'), state: sum('state_cents'), pretax: sum('pretax_cents'), posttax: sum('posttax_cents'), net: sum('net_cents') }] };
      }
      if (/COALESCE\(SUM\(l\.fit_taxable_cents/.test(sql)) {
        const ls = st.lines.filter((l) => l.user_sub === params[0] && l.employee_id === params[1]);
        const sum = (k) => ls.reduce((a, x) => a + Number(x[k] || 0), 0);
        return { rows: [{ box1: sum('fit_taxable_cents'), box2: sum('fit_cents'), box3: sum('ss_taxable_cents'), box4: sum('ss_cents'), box5: sum('fica_taxable_cents'), box6: sum('medicare_cents'), box7: sum('tips_cents'), box17: sum('state_cents'), code_d: sum('deferral_cents'), code_tt: sum('qualified_ot_cents'), code_tp: sum('tips_cents') }] };
      }
      return { rows: [] };
    },
  };
}

async function startServer(st) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const sub = req.headers['x-test-sub'];
    if (sub) req.oidc = { user: { sub: String(sub) } };
    next();
  });
  app.use('/api/payroll', createPayrollRoutes({ pool: makePool(st), appPackageDir: path.resolve(__dirname, '..') }));
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  return { server, baseUrl: `http://127.0.0.1:${port}` };
}

async function reqJson(baseUrl, method, p, sub, body) {
  const res = await fetch(`${baseUrl}/api/payroll${p}`, {
    method,
    headers: { 'content-type': 'application/json', ...(sub ? { 'x-test-sub': sub } : {}) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

test('validateEmployeeSub, maskSubPreview, and snapshot builders scrub all secrets', () => {
  assert.equal(validateEmployeeSub('emp-sub-01', 'owner-sub'), 'emp-sub-01');
  assert.throws(() => validateEmployeeSub('owner-sub', 'owner-sub'), /distinct account/);
  assert.throws(() => validateEmployeeSub('bad sub with space', 'owner-sub'), /safe identifier/);
  assert.equal(maskSubPreview('auth0|1234567890abcdef'), 'auth…cdef');

  const st = makeFixtureState();
  const stub = buildSafeStubSnapshot(st.companies.get('emp_co'), st.employees[0], st.runs[0], st.lines[0], { gross: 400_000, fit: 45_000, ss: 24_800, medicare: 5_800, state: 0, pretax: 20_000, posttax: 0, net: 304_400 }, false);
  const w2 = buildSafeW2Snapshot(st.companies.get('emp_co'), st.employees[0], 2026, { box1: 380_000, box2: 45_000, box3: 400_000, box4: 24_800, box5: 400_000, box6: 5_800, box7: 0, box17: 0, code_d: 20_000, code_tt: 0, code_tp: 0 }, false);
  const serialized = JSON.stringify({ stub, w2 });
  assert.doesNotMatch(serialized, /SUPERSECRET|ssn_encrypted|ein_encrypted|routing_encrypted/);
  assert.equal(w2.employee.ssnMasked, '***-**-1111');
  assert.equal(stub.line.netCents, 304_400);
});

test('clean company returns empty grants list and employer profile without error', async () => {
  const st = { companies: new Map(), employees: [], runs: [], lines: [], grants: [], stubs: [], w2s: [], audits: [] };
  const { server, baseUrl } = await startServer(st);
  try {
    const grants = await reqJson(baseUrl, 'GET', '/self-service/grants', 'brand-new-owner');
    assert.equal(grants.status, 200);
    assert.deepEqual(grants.body, { grants: [] });
    const prof = await reqJson(baseUrl, 'GET', '/my/profile', 'brand-new-owner');
    assert.equal(prof.status, 200);
    assert.equal(prof.body.mode, 'employer');
    assert.equal(prof.body.selfServiceOnly, false);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('adversarial isolation spec: invited employee reads ONLY own stubs & W-2 and is blocked 403/404 from every other employee and company route', async () => {
  const st = makeFixtureState();
  const { server, baseUrl } = await startServer(st);
  try {
    // Confirm gate (428) on invite & validation
    assert.equal((await reqJson(baseUrl, 'POST', '/self-service/grants', 'emp_co', { employeeId: 'emp-alice', employeeSub: 'sub-alice' })).status, 428);
    assert.equal((await reqJson(baseUrl, 'POST', '/self-service/grants', 'emp_co', { employeeId: 'emp-alice', employeeSub: 'emp_co', confirm: true })).status, 400);

    // Employer invites Alice and Bob
    const invA = await reqJson(baseUrl, 'POST', '/self-service/grants', 'emp_co', { employeeId: 'emp-alice', employeeSub: 'sub-alice', confirm: true });
    assert.equal(invA.status, 201);
    assert.equal(invA.body.stubsPublished, 1);
    assert.deepEqual(invA.body.w2YearsPublished, [2026]);
    assert.equal((await reqJson(baseUrl, 'POST', '/self-service/grants', 'emp_co', { employeeId: 'emp-bob', employeeSub: 'sub-alice', confirm: true })).status, 409);

    const invB = await reqJson(baseUrl, 'POST', '/self-service/grants', 'emp_co', { employeeId: 'emp-bob', employeeSub: 'sub-bob', confirm: true });
    assert.equal(invB.status, 201);

    // Alice reads ONLY Alice's stubs and W-2
    const profA = await reqJson(baseUrl, 'GET', '/my/profile', 'sub-alice');
    assert.equal(profA.status, 200);
    assert.equal(profA.body.mode, 'self-service');
    assert.equal(profA.body.selfServiceOnly, true);
    assert.equal(profA.body.stubCount, 1);

    const stubsA = await reqJson(baseUrl, 'GET', '/my/stubs?employeeId=emp-bob&userSub=emp_co', 'sub-alice');
    assert.equal(stubsA.status, 200);
    assert.equal(stubsA.body.stubs.length, 1);
    assert.equal(stubsA.body.stubs[0].employee_name, 'Alice Rivera');
    const aliceStubId = stubsA.body.stubs[0].stub_id;

    const stubsB = await reqJson(baseUrl, 'GET', '/my/stubs', 'sub-bob');
    const bobStubId = stubsB.body.stubs[0].stub_id;
    assert.notEqual(aliceStubId, bobStubId);

    // Alice can read own stub detail, secret-free
    const detailA = await reqJson(baseUrl, 'GET', `/my/stubs/${aliceStubId}`, 'sub-alice');
    assert.equal(detailA.status, 200);
    assert.equal(detailA.body.stub.stub_json.line.netCents, 304_400);
    assert.doesNotMatch(JSON.stringify(detailA.body), /SUPERSECRET|Bob|Vance/);

    // Alice CANNOT read Bob's stub ID -> uniform 404
    assert.equal((await reqJson(baseUrl, 'GET', `/my/stubs/${bobStubId}`, 'sub-alice')).status, 404);
    assert.equal((await reqJson(baseUrl, 'GET', '/my/stubs/ss_stub_does_not_exist', 'sub-alice')).status, 404);

    // Alice reads ONLY own 2026 W-2 (ignores forged employeeId param)
    const w2A = await reqJson(baseUrl, 'GET', '/my/w2?year=2026&employeeId=emp-bob', 'sub-alice');
    assert.equal(w2A.status, 200);
    assert.equal(w2A.body.statements.length, 1);
    assert.equal(w2A.body.statements[0].employee_name, 'Alice Rivera');
    assert.equal(w2A.body.statements[0].w2_json.boxes.box1, 380_000);
    assert.equal(w2A.body.statements[0].w2_json.employee.ssnMasked, '***-**-1111');
    assert.doesNotMatch(JSON.stringify(w2A.body), /SUPERSECRET|Bob|Vance/);

    // Alice is refused 403 employee_self_service_only on EVERY company-level route
    for (const [method, endpoint, body] of [
      ['GET', '/company'],
      ['PUT', '/company', { name: 'Hijack' }],
      ['GET', '/employees'],
      ['POST', '/employees', { first_name: 'X', last_name: 'Y' }],
      ['GET', '/runs'],
      ['GET', '/stub/run-1/emp-bob'],
      ['GET', '/reports/liability'],
      ['GET', '/reports/w2/emp-bob'],
      ['GET', '/reports/flsa-records/emp-bob'],
      ['GET', '/forms/941'],
      ['GET', '/forms/rt6'],
      ['GET', '/forms/state-quarterly?state=CA'],
      ['GET', '/self-service/grants'],
      ['POST', '/self-service/grants', { employeeId: 'emp-bob', employeeSub: 'sub-alice', confirm: true }],
    ]) {
      const denied = await reqJson(baseUrl, method, endpoint, 'sub-alice', body);
      assert.equal(denied.status, 403, `${method} ${endpoint} must refuse pure employee self-service account with 403`);
      assert.equal(denied.body.error, 'employee_self_service_only');
    }

    // Revoke requires 428 confirmation and immediately deletes published snapshots
    assert.equal((await reqJson(baseUrl, 'DELETE', `/self-service/grants/${invA.body.grant.grant_id}`, 'emp_co', {})).status, 428);
    const rev = await reqJson(baseUrl, 'DELETE', `/self-service/grants/${invA.body.grant.grant_id}`, 'emp_co', { confirm: true });
    assert.equal(rev.status, 200);
    assert.equal((await reqJson(baseUrl, 'GET', '/my/stubs', 'sub-alice')).body.stubs.length, 0);
    assert.equal((await reqJson(baseUrl, 'GET', `/my/stubs/${aliceStubId}`, 'sub-alice')).status, 404);
    assert.equal((await reqJson(baseUrl, 'GET', '/my/w2', 'sub-alice')).body.statements.length, 0);
    // Bob's statements remain intact
    assert.equal((await reqJson(baseUrl, 'GET', '/my/stubs', 'sub-bob')).body.stubs.length, 1);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('migration 009-payroll-self-service.sql enforces FORCE RLS, separated policies, manifest declaration, and zero owner-locale defaults', () => {
  const migSql = fs.readFileSync(path.resolve(__dirname, '../migrations/009-payroll-self-service.sql'), 'utf8');
  const manifest = fs.readFileSync(path.resolve(__dirname, '../oshal-app.yaml'), 'utf8');
  assert.match(manifest, /migrations\/009-payroll-self-service\.sql/);
  for (const tbl of ['payroll_self_service_grants', 'payroll_self_service_stubs', 'payroll_self_service_w2']) {
    assert.match(migSql, new RegExp(`ALTER TABLE ${tbl} ENABLE ROW LEVEL SECURITY`));
    assert.match(migSql, new RegExp(`ALTER TABLE ${tbl} FORCE ROW LEVEL SECURITY`));
    assert.match(migSql, new RegExp(`CREATE POLICY ${tbl}_select ON ${tbl}\\s+FOR SELECT`));
    assert.match(migSql, new RegExp(`CREATE POLICY ${tbl}_insert ON ${tbl}\\s+FOR INSERT`));
    assert.match(migSql, new RegExp(`CREATE POLICY ${tbl}_delete ON ${tbl}\\s+FOR DELETE`));
  }
  assert.doesNotMatch(migSql, /DEFAULT\s+'(FL|US|USD|America\/|UTC)'/i, 'zero owner-locale SQL DEFAULT literals');
});
