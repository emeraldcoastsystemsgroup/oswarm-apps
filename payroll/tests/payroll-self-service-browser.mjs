import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../..');
const platformRoot = process.env.OSHAL_PLATFORM_ROOT || path.resolve(repoRoot, '../oshal-kernel/platform');
const require = createRequire(import.meta.url);
const Module = require('node:module');
const toolchainRequire = createRequire(path.resolve(repoRoot, 'scripts/toolchain/package.json'));
const express = toolchainRequire('express');
const { chromium } = toolchainRequire('playwright');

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
const { createPayrollRoutes } = require('../routes/payroll-routes.js');

function buildState() {
  return {
    companies: new Map([
      ['demo-owner', {
        user_sub: 'demo-owner', name: 'Emerald Coast Studio', legal_name: 'Emerald Coast Studio LLC',
        ein_last4: '4321', state_code: 'FL', pay_frequency: 'biweekly', depositor_status: 'monthly',
        suta_rate_pct: 2.7, suta_wage_base_cents: 700_000, workweek_start_day: 0, workweek_start_time: '00:00',
      }],
    ]),
    employees: [
      {
        employee_id: 'emp-alice', user_sub: 'demo-owner', first_name: 'Alice', last_name: 'Rivera',
        email: 'alice@example.test', pay_type: 'hourly', hourly_rate_cents: 5000, default_hours: 80,
        filing_status: 'single', work_state: 'FL', ssn_last4: '1111', worker_type: 'w2', active: true, prior_ytd_year: 0,
      },
    ],
    runs: [
      { run_id: 'run-1', user_sub: 'demo-owner', kind: 'regular', status: 'paid', period_start: '2026-01-01', period_end: '2026-01-14', pay_date: '2026-01-16' },
    ],
    lines: [
      {
        run_id: 'run-1', user_sub: 'demo-owner', employee_id: 'emp-alice',
        gross_cents: 400_000, pretax_cents: 20_000, fit_taxable_cents: 380_000, supplemental_taxable_cents: 0,
        fit_cents: 45_000, ss_taxable_cents: 400_000, ss_cents: 24_800, fica_taxable_cents: 400_000,
        medicare_cents: 5_800, addl_medicare_cents: 0, state_cents: 0, local_tax_cents: 0, local_tax_breakdown: '[]',
        posttax_cents: 0, garnishment_cents: 0, net_cents: 304_400, regular_hours: 80, overtime_hours: 0,
        k401_cents: 20_000, health_cents: 0, roth_cents: 0, tips_cents: 0, deferral_cents: 20_000, qualified_ot_cents: 0,
      },
    ],
    grants: [], stubs: [], w2s: [],
  };
}

function handlePoolQuery(st, sql, params) {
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
    const rec = { stub_id: params[0], user_sub: params[1], employee_sub: params[2], employee_id: params[3], run_id: params[4], pay_date: params[5], period_start: params[6], period_end: params[7], run_kind: params[8], company_name: params[9], employee_name: params[10], gross_cents: params[11], net_cents: params[12], stub_json: JSON.parse(params[13]), published_at: '2026-02-01T00:01:00Z' };
    const idx = st.stubs.findIndex((s) => s.user_sub === rec.user_sub && s.run_id === rec.run_id && s.employee_id === rec.employee_id);
    if (idx >= 0) st.stubs[idx] = rec; else st.stubs.push(rec);
    return { rows: [] };
  }
  if (/INSERT INTO payroll_self_service_w2/.test(sql)) {
    const rec = { w2_id: params[0], user_sub: params[1], employee_sub: params[2], employee_id: params[3], tax_year: params[4], company_name: params[5], employee_name: params[6], ssn_last4: params[7], wages_box1_cents: params[8], fit_box2_cents: params[9], w2_json: JSON.parse(params[10]), published_at: '2026-02-01T00:01:00Z' };
    const idx = st.w2s.findIndex((w) => w.user_sub === rec.user_sub && w.employee_id === rec.employee_id && w.tax_year === rec.tax_year);
    if (idx >= 0) st.w2s[idx] = rec; else st.w2s.push(rec);
    return { rows: [] };
  }
  return null;
}

function handlePoolReads(st, sql, params) {
  if (/FROM payroll_self_service_grants g LEFT JOIN payroll_employees/.test(sql)) {
    return { rows: st.grants.filter((g) => g.user_sub === params[0]).map((g) => ({ ...g, first_name: 'Alice', last_name: 'Rivera', worker_type: 'w2', stub_count: st.stubs.filter((s) => s.employee_id === g.employee_id).length, w2_years: st.w2s.filter((w) => w.employee_id === g.employee_id).map((w) => w.tax_year) })) };
  }
  if (/SELECT \* FROM payroll_self_service_grants WHERE grant_id = \$1/.test(sql) || /SELECT grant_id, employee_id, employee_sub FROM payroll_self_service_grants WHERE grant_id = \$1/.test(sql)) {
    return { rows: st.grants.filter((g) => g.grant_id === params[0] && g.user_sub === params[1]) };
  }
  if (/FROM payroll_self_service_grants WHERE employee_sub = \$1 AND status = 'active'/.test(sql)) {
    return { rows: st.grants.filter((g) => g.employee_sub === params[0] && g.status === 'active') };
  }
  if (/SELECT COUNT\(\*\)::int AS c FROM payroll_self_service_stubs/.test(sql)) {
    return { rows: [{ c: st.stubs.filter((s) => s.employee_sub === params[0]).length }] };
  }
  if (/SELECT DISTINCT w\.tax_year FROM payroll_self_service_w2/.test(sql)) {
    return { rows: st.w2s.filter((w) => w.employee_sub === params[0]).map((w) => ({ tax_year: w.tax_year })) };
  }
  if (/FROM payroll_self_service_stubs s JOIN payroll_self_service_grants/.test(sql)) {
    const hasId = /WHERE s\.stub_id = \$1/.test(sql);
    const sub = hasId ? params[1] : params[0];
    return { rows: st.stubs.filter((s) => (!hasId || s.stub_id === params[0]) && s.employee_sub === sub && st.grants.some((g) => g.employee_sub === sub && g.status === 'active')) };
  }
  if (/FROM payroll_self_service_w2 w JOIN payroll_self_service_grants/.test(sql)) {
    const sub = params[0], year = params[1];
    return { rows: st.w2s.filter((w) => w.employee_sub === sub && (!year || w.tax_year === year) && st.grants.some((g) => g.employee_sub === sub && g.status === 'active')) };
  }
  if (/FROM payroll_company WHERE user_sub = \$1/.test(sql)) { const c = st.companies.get(params[0]); return { rows: c ? [{ ...c }] : [] }; }
  if (/FROM payroll_employees WHERE employee_id = \$1/.test(sql)) return { rows: st.employees.filter((e) => e.employee_id === params[0] && e.user_sub === params[1]) };
  if (/FROM payroll_employees WHERE user_sub = \$1/.test(sql)) return { rows: st.employees.filter((e) => e.user_sub === params[0]) };
  if (/FROM payroll_runs WHERE user_sub = \$1/.test(sql)) return { rows: st.runs.filter((r) => r.user_sub === params[0]) };
  if (/SELECT r\.run_id, r\.kind, r\.period_start/.test(sql)) return { rows: st.lines.map((l) => ({ ...l, kind: 'regular', period_start: '2026-01-01', period_end: '2026-01-14', pay_date: '2026-01-16' })) };
  if (/COALESCE\(SUM\(l\.gross_cents\),0\) gross/.test(sql)) return { rows: [{ gross: 400_000, fit: 45_000, ss: 24_800, medicare: 5_800, state: 0, pretax: 20_000, posttax: 0, net: 304_400 }] };
  if (/COALESCE\(SUM\(l\.fit_taxable_cents/.test(sql)) return { rows: [{ box1: 380_000, box2: 45_000, box3: 400_000, box4: 24_800, box5: 400_000, box6: 5_800, box7: 0, box17: 0, code_d: 20_000, code_tt: 0, code_tp: 0 }] };
  return { rows: [] };
}

async function startHarness() {
  const st = buildState();
  let activeSub = 'demo-owner';
  const app = express();
  app.use(express.json());
  app.get('/favicon.ico', (_req, res) => res.sendStatus(204));
  app.use('/shared/ui', express.static(path.join(platformRoot, 'src/shared/ui')));
  app.use('/cockpit/css/themes', express.static(path.join(platformRoot, 'src/pages/cockpit/css/themes')));
  app.get('/cockpit/css/themes/:file', (_req, res) => res.type('text/css').send(''));
  app.get('/fonts/codicon.css', (_req, res) => res.type('text/css').send(''));
  app.get('/api/trial/status', (_req, res) => res.json({ active: false }));
  app.get('/cockpit/js/app-workflows.js', (_req, res) => res.type('application/javascript').send('export async function mountConnectedActions(){return {destroy(){}};}'));
  app.use((req, _res, next) => { req.oidc = { user: { sub: activeSub } }; next(); });
  app.use('/api/payroll', createPayrollRoutes({
    pool: { async query(rawSql, params = []) { const sql = String(rawSql).replace(/\s+/g, ' ').trim(); return handlePoolQuery(st, sql, params) || handlePoolReads(st, sql, params); } },
    appPackageDir: path.resolve(__dirname, '..'),
  }));
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  return { server, baseUrl: `http://127.0.0.1:${port}`, setActor: (sub) => { activeSub = sub; } };
}

async function assertTapHeight(page, selector, label) {
  const box = await page.locator(selector).first().boundingBox();
  assert.ok(box && box.height >= 44, `${label}: ${selector} tap target >= 44px (got ${box?.height})`);
}

async function runViewportProof(browser, harness, label, vp) {
  const ctx = await browser.newContext({ viewport: vp });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => { errors.push(`unexpected dialog: ${d.message()}`); d.dismiss(); });

  // 1. Employer invites Alice via accessible dialog and syncs
  harness.setActor('demo-owner');
  await page.goto(`${harness.baseUrl}/api/payroll/`, { waitUntil: 'networkidle' });
  await page.locator('#openSsInviteBtn').waitFor({ state: 'visible' });
  await assertTapHeight(page, '#openSsInviteBtn', label);
  await page.locator('#openSsInviteBtn').click();
  await page.locator('#ss_sub').waitFor({ state: 'visible' });
  await page.fill('#ss_sub', 'sub-alice-e2e');
  await page.check('#ss_confirm');
  await page.locator('#ss_saveBtn').click();
  await page.locator('#ssGrantsTable').waitFor({ state: 'visible' });
  assert.match(await page.locator('#ssGrantsTable').textContent(), /Alice Rivera/);
  assert.match(await page.locator('#ssGrantsTable').textContent(), /2026/);

  // 2. Invited employee signs in -> sees ONLY My pay stubs & W-2 portal (employer tabs hidden!)
  harness.setActor('sub-alice-e2e');
  await page.goto(`${harness.baseUrl}/api/payroll/`, { waitUntil: 'networkidle' });
  await page.locator('#selfServicePortal').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#moduleTabs').isVisible(), false, `${label}: employer tabs hidden for self-service employee`);
  assert.equal(await page.locator('#phoneNavBar').isVisible(), false, `${label}: phone employer nav hidden for self-service employee`);
  await assertTapHeight(page, '#ssTabStubs', label);
  await assertTapHeight(page, '#ssTabW2', label);
  await page.locator('#ssStubsTable').waitFor({ state: 'visible' });
  assert.match(await page.locator('#ssStubsTable').textContent(), /\$3,044\.00/);
  await page.locator('#ssStubsTable button', { hasText: 'View stub' }).click();
  await page.locator('#ssStubDetailCard').waitFor({ state: 'visible' });
  assert.match(await page.locator('#ssStubDetailCard').textContent(), /Emerald Coast Studio LLC/);

  await page.locator('#ssTabW2').click();
  await page.locator('#ssW2Table_2026').waitFor({ state: 'visible' });
  assert.match(await page.locator('#ssW2List').textContent(), /\*\*\*-\*\*-1111/);
  assert.match(await page.locator('#ssW2List').textContent(), /\$3,800\.00/);

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 0, `${label}: zero horizontal overflow (got ${overflow}px)`);

  // 3. Employer revokes Alice cleanly via accessible dialog
  harness.setActor('demo-owner');
  await page.goto(`${harness.baseUrl}/api/payroll/`, { waitUntil: 'networkidle' });
  await page.locator('#ssGrantsTable button', { hasText: 'Revoke' }).click();
  await page.locator('#ss_revokeConfirm').waitFor({ state: 'visible' });
  await page.check('#ss_revokeConfirm');
  await page.locator('#ss_revokeBtn').click();
  await page.waitForFunction(() => (document.getElementById('ssGrantsTable')?.textContent || '').includes('revoked'));

  assert.deepEqual(errors, [], `${label} errors: ${errors.join('; ')}`);
  await ctx.close();
}

test('Payroll 2.4.22 employee self-service passes Chromium E2E at 1440x900 desktop and 412x915 phone', async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    for (const [label, vp] of [
      ['desktop 1440x900', { width: 1440, height: 900 }],
      ['phone 412x915', { width: 412, height: 915 }],
    ]) {
      const harness = await startHarness();
      try {
        await runViewportProof(browser, harness, label, vp);
      } finally {
        await new Promise((r) => harness.server.close(r));
      }
    }
  } finally {
    await browser.close();
  }
});
