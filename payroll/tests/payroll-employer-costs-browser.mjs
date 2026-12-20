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
Module._load = function (r, ...rest) {
  if (Object.prototype.hasOwnProperty.call(STUBS, r)) return STUBS[r];
  if (r === 'express') return express;
  return origLoad.call(this, r, ...rest);
};
const { createPayrollRoutes } = require('../routes/payroll-routes.js');

function buildFixturePool() {
  const company = {
    user_sub: 'demo-owner', company_name: 'Emerald Coast Studio LLC', legal_name: 'Emerald Coast Studio LLC',
    ein_last4: '4321', state_code: 'FL', pay_frequency: 'biweekly', depositor_status: 'semiweekly',
    suta_rate_pct: 2.7, suta_wage_base_cents: 700_000, futa_credit_reduction_pct: 0,
    workweek_start_day: 0, workweek_start_time: '00:00',
  };
  const employees = [
    { employee_id: 'emp-w2', user_sub: 'demo-owner', first_name: 'Elena', last_name: 'Vega', worker_type: 'w2', comp_type: 'hourly', hourly_rate_cents: 5000, annual_salary_cents: 0, work_state: 'FL', state_code: 'FL', filing_status: 'single', status: 'active', ssn_last4: '6789' },
  ];
  const paidLines = [
    { run_id: 'run-1', pay_date: '2026-01-16', employee_id: 'emp-w2', employee_name: 'Elena Vega', gross_cents: 400_000, deferral_cents: 24_000, qualified_ot_cents: 20_000 },
  ];
  const plans = [];

  return {
    async query(rawSql, params = []) {
      const sql = String(rawSql).replace(/\s+/g, ' ').trim();
      if (/FROM payroll_company/.test(sql)) return { rows: [{ ...company }] };
      if (/FROM payroll_employees WHERE user_sub = \$1 AND employee_id = \$2/.test(sql)) {
        const hit = employees.find((e) => e.employee_id === params[1]);
        return { rows: hit ? [{ ...hit }] : [] };
      }
      if (/FROM payroll_employees/.test(sql)) return { rows: employees.map((e) => ({ ...e })) };
      if (/FROM payroll_runs/.test(sql)) return { rows: [] };
      if (/FROM payroll_run_lines l JOIN payroll_runs/.test(sql)) return { rows: paidLines };
      if (/FROM payroll_employer_benefit_plans p JOIN/.test(sql)) {
        return { rows: plans.map((p) => ({ ...p, employee_name: 'Elena Vega' })) };
      }
      if (/^SELECT .* FROM payroll_employer_benefit_plans WHERE user_sub = \$1 AND plan_id = \$2/.test(sql)) {
        const hit = plans.find((p) => p.plan_id === params[1]);
        return { rows: hit ? [{ ...hit }] : [] };
      }
      if (/^INSERT INTO payroll_employer_benefit_plans/.test(sql)) {
        plans.push({
          plan_id: params[0], user_sub: params[1], employee_id: params[2], plan_kind: params[3], plan_name: params[4],
          class_code: params[5], match_tier1_pct: params[6], match_tier1_cap_pct: params[7], match_tier2_pct: params[8],
          match_tier2_cap_pct: params[9], employer_premium_cents: params[10], wc_rate_per_100_cents: params[11],
          wc_exp_mod_thousandths: params[12], wc_exclude_ot_premium: params[13], active: true,
        });
        return { rows: [], rowCount: 1 };
      }
      if (/^DELETE FROM payroll_employer_benefit_plans/.test(sql)) {
        const idx = plans.findIndex((p) => p.plan_id === params[1]);
        if (idx >= 0) plans.splice(idx, 1);
        return { rows: [], rowCount: idx >= 0 ? 1 : 0 };
      }
      return { rows: [], rowCount: 0 };
    },
  };
}

async function startServer() {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.oidc = { user: { sub: 'demo-owner' } }; next(); });
  app.use('/shared/ui', express.static(path.join(platformRoot, 'src/shared/ui')));
  app.use('/cockpit/css/themes', express.static(path.join(platformRoot, 'src/pages/cockpit/css/themes')));
  app.get('/cockpit/css/themes/:file', (_req, res) => res.type('text/css').send(''));
  app.get('/fonts/codicon.css', (_req, res) => res.type('text/css').send(''));
  app.get('/cockpit/js/app-workflows.js', (_req, res) => res.type('application/javascript').send('export async function mountConnectedActions(){return {destroy(){}};}'));
  app.get('/api/trial/status', (_req, res) => res.json({ active: false }));
  app.get('/favicon.ico', (_req, res) => res.sendStatus(204));
  app.use('/api/payroll', createPayrollRoutes({ pool: buildFixturePool(), appPackageDir: path.resolve(__dirname, '..') }));
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { server, baseUrl: `http://127.0.0.1:${server.address().port}` };
}

async function runViewport(browser, viewport, label) {
  const { server, baseUrl } = await startServer();
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  const consoleErrors = [], pageErrors = [], unexpectedDialogs = [];
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('pageerror', (e) => pageErrors.push(e.message));
  page.on('dialog', (d) => { unexpectedDialogs.push(d.message()); d.dismiss(); });

  try {
    await page.goto(`${baseUrl}/api/payroll/`, { waitUntil: 'networkidle' });
    const phone = viewport.width < 600;
    await (phone ? page.locator('[data-phone-tab="reports"]') : page.locator('#tab-reports')).click();

    // 1. Add 401(k) Safe Harbor match (100% up to 3% + 50% next 2% -> $160.00 on $4,000 gross / $240 deferral).
    await page.locator('#openEmpBenBtn').click();
    await page.locator('#empBenDialog').waitFor({ state: 'visible' });
    await page.locator('#eb_kind').selectOption('k401_match');
    await page.locator('#eb_name').fill('Safe Harbor 401(k)');
    await page.locator('#eb_saveBtn').click();
    await page.locator('#empBenTable').waitFor();
    assert.match(await page.locator('#empBenTable').innerText(), /\$160\.00/, `${label}: 401(k) safe harbor match`);

    // 2. Add Employer Benefit Premium ($250.00 / period).
    await page.locator('#openEmpBenBtn').click();
    await page.locator('#eb_kind').selectOption('benefit_premium');
    await page.locator('#eb_name').fill('Employer Medical');
    await page.locator('#eb_code').fill('MED');
    await page.locator('#eb_prem').fill('250.00');
    await page.locator('#eb_saveBtn').click();
    await page.waitForFunction(() => (document.getElementById('empBenTable')?.innerText || '').includes('$250.00'));

    // 3. Add Workers' Comp NCCI 8810 ($2.00/$100, mod 1.000, OT premium excluded -> $3,800 * 2% = $76.00; total = $486.00).
    await page.locator('#openEmpBenBtn').click();
    await page.locator('#eb_kind').selectOption('workers_comp');
    await page.locator('#eb_name').fill('Clerical Office');
    await page.locator('#eb_code').fill('8810');
    await page.locator('#eb_wcRate').fill('2.00');
    await page.locator('#eb_wcMod').fill('1.000');
    await page.locator('#eb_saveBtn').click();
    await page.locator('#wcClassTable').waitFor();
    assert.match(await page.locator('#wcClassTable').innerText(), /8810.*\$3,800\.00.*\$76\.00/, `${label}: WC class audit schedule`);
    assert.match(await page.locator('#empBenTable').innerText(), /\$486\.00/, `${label}: combined employer benefits total`);
    assert.match(await page.locator('#empBenCsvText').inputValue(), /2026,Elena Vega,1,4000\.00,240\.00,160\.00,250\.00,3800\.00,76\.00,486\.00/);

    // 4. Remove one plan cleanly.
    await page.locator('#empBenPlansTable button[data-eb-del]').first().click();
    await page.waitForFunction(() => document.querySelectorAll('#empBenPlansTable tbody tr').length === 2);

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.equal(overflow, 0, `${label}: zero horizontal overflow`);
    assert.deepEqual(unexpectedDialogs, [], `${label}: zero native dialogs`);
    assert.deepEqual(consoleErrors, [], `${label}: zero console errors`);
    assert.deepEqual(pageErrors, [], `${label}: zero page errors`);
  } finally {
    await context.close();
    await new Promise((r) => server.close(r));
  }
}

test('Payroll Backlog Item 9 (Employer 401(k) Match, Benefit Premiums & Workers Comp) E2E in real Chromium at 1440x900 desktop and 412x915 phone', async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    await runViewport(browser, { width: 1440, height: 900 }, 'desktop 1440x900');
    await runViewport(browser, { width: 412, height: 915 }, 'phone 412x915');
  } finally {
    await browser.close();
  }
});
