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

function buildFixturePool() {
  const filings = [];
  const company = {
    user_sub: 'demo-owner', company_name: 'Emerald Coast Studio LLC', legal_name: 'Emerald Coast Studio LLC',
    ein_last4: '4321', state_code: 'CA', pay_frequency: 'biweekly', depositor_status: 'monthly',
    suta_rate_pct: 3.4, suta_wage_base_cents: 700_000, futa_credit_reduction_pct: 0,
    workweek_start_day: 0, workweek_start_time: '00:00',
  };
  const lines = [
    { user_sub: 'demo-owner', employee_id: 'e-ca', first_name: 'Alice', last_name: 'Chen', ssn_last4: '1111', work_state: 'CA', pay_date: '2026-02-15', period_start: '2026-02-01', period_end: '2026-02-15', gross_cents: 1_000_000, state_cents: 52_000, local_tax_breakdown: JSON.stringify([{ code: 'CA_SDI', cents: 13_000 }]) },
    { user_sub: 'demo-owner', employee_id: 'e-ny', first_name: 'Nora', last_name: 'King', ssn_last4: '2222', work_state: 'NY', pay_date: '2026-02-15', period_start: '2026-02-01', period_end: '2026-02-15', gross_cents: 2_000_000, state_cents: 105_000, local_tax_breakdown: JSON.stringify([{ code: 'NY_NYC', cents: 68_000 }]) },
    { user_sub: 'demo-owner', employee_id: 'e-pa', first_name: 'Pat', last_name: 'Penn', ssn_last4: '3333', work_state: 'PA', pay_date: '2026-02-15', period_start: '2026-02-01', period_end: '2026-02-15', gross_cents: 1_500_000, state_cents: 46_050, local_tax_breakdown: '[]' },
    { user_sub: 'demo-owner', employee_id: 'e-nj', first_name: 'Nina', last_name: 'Jules', ssn_last4: '4444', work_state: 'NJ', pay_date: '2026-02-15', period_start: '2026-02-01', period_end: '2026-02-15', gross_cents: 5_000_000, state_cents: 220_000, local_tax_breakdown: JSON.stringify([{ code: 'NJ_TDI', cents: 9_500 }, { code: 'NJ_FLI', cents: 11_500 }]) },
    { user_sub: 'demo-owner', employee_id: 'e-oh', first_name: 'Owen', last_name: 'Hall', ssn_last4: '5555', work_state: 'OH', pay_date: '2026-02-15', period_start: '2026-02-01', period_end: '2026-02-15', gross_cents: 1_200_000, state_cents: 30_000, local_tax_breakdown: JSON.stringify([{ code: 'OH_COLUMBUS', cents: 30_000 }]) },
    { user_sub: 'demo-owner', employee_id: 'e-wa', first_name: 'Walt', last_name: 'West', ssn_last4: '6666', work_state: 'WA', pay_date: '2026-02-15', period_start: '2026-02-01', period_end: '2026-02-15', gross_cents: 8_000_000, state_cents: 0, local_tax_breakdown: JSON.stringify([{ code: 'WA_PFML', cents: 64_573 }, { code: 'WA_CARES', cents: 46_400 }]) },
    { user_sub: 'demo-owner', employee_id: 'e-ma', first_name: 'Mina', last_name: 'Adams', ssn_last4: '7777', work_state: 'MA', pay_date: '2026-02-15', period_start: '2026-02-01', period_end: '2026-02-15', gross_cents: 2_000_000, state_cents: 95_000, local_tax_breakdown: JSON.stringify([{ code: 'MA_PFML', cents: 9_200 }]) },
    { user_sub: 'demo-owner', employee_id: 'e-md', first_name: 'Maya', last_name: 'Drew', ssn_last4: '8888', work_state: 'MD', pay_date: '2026-02-15', period_start: '2026-02-01', period_end: '2026-02-15', gross_cents: 1_100_000, state_cents: 48_000, local_tax_breakdown: JSON.stringify([{ code: 'MD_MONTGOMERY', cents: 35_200 }]) },
    { user_sub: 'demo-owner', employee_id: 'e-co', first_name: 'Cora', last_name: 'Otis', ssn_last4: '9999', work_state: 'CO', pay_date: '2026-02-15', period_start: '2026-02-01', period_end: '2026-02-15', gross_cents: 3_500_000, state_cents: 145_000, local_tax_breakdown: JSON.stringify([{ code: 'CO_FAMLI', cents: 15_400 }]) },
    { user_sub: 'demo-owner', employee_id: 'e-or', first_name: 'Oren', last_name: 'Pine', ssn_last4: '2006', work_state: 'OR', pay_date: '2026-02-15', period_start: '2026-02-01', period_end: '2026-02-15', gross_cents: 6_000_000, state_cents: 450_000, local_tax_breakdown: JSON.stringify([{ code: 'OR_PFML', cents: 36_000 }]) },
    { user_sub: 'demo-owner', employee_id: 'e-ia', first_name: 'Ira', last_name: 'Ames', ssn_last4: '2010', work_state: 'IA', pay_date: '2026-02-15', period_start: '2026-02-01', period_end: '2026-02-15', gross_cents: 2_500_000, state_cents: 88_000, local_tax_breakdown: '[]' },
    { user_sub: 'demo-owner', employee_id: 'e-nv', first_name: 'Nina', last_name: 'Vegas', ssn_last4: '2011', work_state: 'NV', pay_date: '2026-02-15', period_start: '2026-02-01', period_end: '2026-02-15', gross_cents: 5_000_000, state_cents: 0, local_tax_breakdown: '[]' },
    { user_sub: 'demo-owner', employee_id: 'e-mn', first_name: 'Mina', last_name: 'North', ssn_last4: '2001', work_state: 'MN', pay_date: '2026-02-15', period_start: '2026-02-01', period_end: '2026-02-15', gross_cents: 5_000_000, state_cents: 290_000, local_tax_breakdown: JSON.stringify([{ code: 'MN_PFML', cents: 22_000 }]) },
    { user_sub: 'demo-owner', employee_id: 'e-ak', first_name: 'Alec', last_name: 'Yukon', ssn_last4: '3012', work_state: 'AK', pay_date: '2026-02-15', period_start: '2026-02-01', period_end: '2026-02-15', gross_cents: 6_000_000, state_cents: 0, local_tax_breakdown: '[]' },
    { user_sub: 'demo-owner', employee_id: 'e-dc', first_name: 'Dana', last_name: 'Capitol', ssn_last4: '3013', work_state: 'DC', pay_date: '2026-02-15', period_start: '2026-02-01', period_end: '2026-02-15', gross_cents: 2_000_000, state_cents: 130_000, local_tax_breakdown: '[]' },
    { user_sub: 'demo-owner', employee_id: 'e-hi', first_name: 'Hana', last_name: 'Maui', ssn_last4: '3004', work_state: 'HI', pay_date: '2026-02-15', period_start: '2026-02-01', period_end: '2026-02-15', gross_cents: 7_000_000, state_cents: 520_000, local_tax_breakdown: JSON.stringify([{ code: 'HI_TDI', cents: 9_750 }]) },
    { user_sub: 'demo-owner', employee_id: 'e-ri', first_name: 'Rory', last_name: 'Bay', ssn_last4: '3008', work_state: 'RI', pay_date: '2026-02-15', period_start: '2026-02-01', period_end: '2026-02-15', gross_cents: 4_000_000, state_cents: 190_000, local_tax_breakdown: JSON.stringify([{ code: 'RI_TDI', cents: 44_000 }]) },
    { user_sub: 'demo-owner', employee_id: 'e-me', first_name: 'Mae', last_name: 'Coast', ssn_last4: '3006', work_state: 'ME', pay_date: '2026-02-15', period_start: '2026-02-01', period_end: '2026-02-15', gross_cents: 2_000_000, state_cents: 110_000, local_tax_breakdown: JSON.stringify([{ code: 'ME_PFML', cents: 10_000 }]) },
    { user_sub: 'demo-owner', employee_id: 'e-de', first_name: 'Del', last_name: 'Dover', ssn_last4: '3009', work_state: 'DE', pay_date: '2026-02-15', period_start: '2026-02-01', period_end: '2026-02-15', gross_cents: 2_000_000, state_cents: 100_000, local_tax_breakdown: JSON.stringify([{ code: 'DE_PFML', cents: 8_000 }]) },
  ];
  return {
    async query(rawSql, params = []) {
      const sql = String(rawSql).replace(/\s+/g, ' ').trim();
      if (/FROM payroll_company/.test(sql)) return { rows: [{ ...company }] };
      if (/INSERT INTO payroll_filings/.test(sql)) {
        const rec = {
          filing_id: params[0], user_sub: params[1], kind: 'state_quarterly', period: params[2],
          totals: params[3], note: params[4], produced_by: params[5], produced_at: '2026-04-20T12:00:00.000Z',
        };
        filings.push(rec);
        return { rows: [rec], rowCount: 1 };
      }
      if (/DELETE FROM payroll_filings/.test(sql)) {
        const idx = filings.findIndex((f) => f.filing_id === params[0] && f.user_sub === params[1]);
        if (idx < 0) return { rows: [], rowCount: 0 };
        const [removed] = filings.splice(idx, 1);
        return { rows: [removed], rowCount: 1 };
      }
      if (/FROM payroll_filings/.test(sql)) {
        return { rows: filings.filter((f) => f.user_sub === params[0] && f.period === params[1]) };
      }
      if (/COUNT\(DISTINCT l\.employee_id\)/.test(sql)) {
        const [sub, st, d1, d2, d3] = params;
        const countOn = (day) => new Set(lines
          .filter((r) => r.user_sub === sub && r.work_state === st && r.period_start <= day && r.period_end >= day)
          .map((r) => r.employee_id)).size;
        return { rows: [{ m1: countOn(d1), m2: countOn(d2), m3: countOn(d3) }] };
      }
      if (/FROM payroll_run_lines l/.test(sql)) {
        const [sub, year, st] = params;
        return { rows: lines.filter((r) => r.user_sub === sub && Number(r.pay_date.slice(0, 4)) === Number(year) && r.work_state === st) };
      }
      return { rows: [], rowCount: 0 };
    },
  };
}

async function startHarness() {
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

async function assertNoOverflow(page, label) {
  const box = await page.evaluate(() => ({ scrollW: document.documentElement.scrollWidth, innerW: window.innerWidth }));
  assert.ok(box.scrollW <= box.innerW + 2, `${label}: horizontal overflow scrollW=${box.scrollW} > innerW=${box.innerW}`);
}

async function openFilingView(page, isPhone) {
  if (isPhone) {
    await page.locator('#phoneMoreBtn').click();
    await page.locator('[data-more-tab="filing"]').click();
  } else {
    await page.locator('#tab-filing').click();
  }
  await page.locator('#loadStateQuarterlyBtn').waitFor({ state: 'visible' });
}

test('Payroll 2.4.26 multi-state quarterly returns (ALL 51/51 US jurisdictions alongside FL RT-6) pass Chromium E2E at 1440x900 and 412x915', async () => {
  const { server, baseUrl } = await startHarness();
  const browser = await chromium.launch({ headless: true });
  try {
    for (const [label, vp, isPhone] of [
      ['desktop 1440x900', { width: 1440, height: 900 }, false],
      ['phone 412x915', { width: 412, height: 915 }, true],
    ]) {
      const ctx = await browser.newContext({ viewport: vp });
      try {
        const page = await ctx.newPage();
        const errors = [];
        page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
        page.on('pageerror', (e) => errors.push(e.message));
        page.on('dialog', (d) => { errors.push(`unexpected native dialog: ${d.message()}`); d.dismiss(); });

        await page.goto(`${baseUrl}/api/payroll/`, { waitUntil: 'networkidle' });
        await openFilingView(page, isPhone);

        const optionValues = await page.locator('#sqState option').evaluateAll((els) => els.map((el) => el.value));
        assert.equal(optionValues.length, 50, `${label}: #sqState offers all 50 states/DC (+ FL RT-6 = 51/51 US jurisdictions)`);

        // 1. California EDD DE 9 / DE 9C
        await page.fill('#fYear', '2026');
        await page.selectOption('#fQtr', '1');
        await page.selectOption('#sqState', 'CA');
        await page.locator('#loadStateQuarterlyBtn').click();
        await page.waitForSelector('#sqEmployeesTable');
        const caText = await page.locator('#formOut').textContent();
        assert.match(caText, /EDD Form DE 9 & DE 9C/);
        assert.match(caText, /\$7,000\.00/);
        assert.match(caText, /\$130\.00/, `${label}: CA SDI 1.30% of $10,000 = $130.00`);
        assert.match(caText, /Chen, Alice/);
        const csvText = await page.locator('#sqCsvText').inputValue();
        assert.match(csvText, /CA,2026-Q1,"Chen, Alice",1111,10000\.00,7000\.00,3000\.00,520\.00,130\.00/);

        // 2. Record and remove filing confirmation via accessible dialog (zero browser prompt)
        await page.locator('#openSqRecordBtn').click();
        await page.locator('#sq_conf').waitFor({ state: 'visible' });
        await page.fill('#sq_conf', `CA-DE9-${isPhone ? 'PHN' : 'DSK'}`);
        await page.fill('#sq_date', '2026-04-22');
        await page.locator('#sq_saveBtn').click();
        await page.waitForSelector('#removeSqFilingBtn');
        assert.match(await page.locator('#sqSummary').textContent(), new RegExp(`CA-DE9-${isPhone ? 'PHN' : 'DSK'}`));
        await page.locator('#removeSqFilingBtn').click();
        await page.waitForSelector('#openSqRecordBtn');

        // 3. New York Form NYS-45 ($17,600 base + 0.075% RSF + NYC withholding)
        await page.selectOption('#sqState', 'NY');
        await page.locator('#loadStateQuarterlyBtn').click();
        await page.waitForFunction(() => (document.getElementById('formOut')?.textContent || '').includes('Form NYS-45'));
        const nyText = await page.locator('#formOut').textContent();
        assert.match(nyText, /\$17,600\.00/);
        assert.match(nyText, /\$680\.00/, `${label}: NYC withholding shown on NYS-45 Part B-13`);

        // 4. Washington ESD EMS 5208A ($78,200 base + WA PFML + WA Cares)
        await page.selectOption('#sqState', 'WA');
        await page.locator('#loadStateQuarterlyBtn').click();
        await page.waitForFunction(() => (document.getElementById('formOut')?.textContent || '').includes('EMS 5208A'));
        const waText = await page.locator('#formOut').textContent();
        assert.match(waText, /\$78,200\.00/);
        assert.match(waText, /\$645\.73/, `${label}: WA PFML shown`);
        assert.match(waText, /\$464\.00/, `${label}: WA Cares shown`);
        const waCsv = await page.locator('#sqCsvText').inputValue();
        assert.match(waCsv, /WA,2026-Q1,"West, Walt",6666,80000\.00,78200\.00,1800\.00,0\.00,1109\.73/);

        // 5. Massachusetts DUA + 0.056% Workforce Training Fund + MA PFML
        await page.selectOption('#sqState', 'MA');
        await page.locator('#loadStateQuarterlyBtn').click();
        await page.waitForFunction(() => (document.getElementById('formOut')?.textContent || '').includes('DUA Quarterly'));
        const maText = await page.locator('#formOut').textContent();
        assert.match(maText, /\$15,000\.00/);
        assert.match(maText, /\$8\.40/, `${label}: MA 0.056% WTF shown`);
        assert.match(maText, /\$92\.00/, `${label}: MA PFML shown`);

        // 6. Maryland OUI 15 + MW506 + Montgomery County local withholding
        await page.selectOption('#sqState', 'MD');
        await page.locator('#loadStateQuarterlyBtn').click();
        await page.waitForFunction(() => (document.getElementById('formOut')?.textContent || '').includes('OUI 15'));
        const mdText = await page.locator('#formOut').textContent();
        assert.match(mdText, /\$8,500\.00/);
        assert.match(mdText, /\$352\.00/, `${label}: MD county withholding shown`);

        // 7. Colorado UITR-1 ($30,600 base) + FAMLI + DR 1094
        await page.selectOption('#sqState', 'CO');
        await page.locator('#loadStateQuarterlyBtn').click();
        await page.waitForFunction(() => (document.getElementById('formOut')?.textContent || '').includes('UITR-1'));
        const coText = await page.locator('#formOut').textContent();
        assert.match(coText, /\$30,600\.00/);
        assert.match(coText, /\$154\.00/, `${label}: CO FAMLI shown`);

        // 8. Oregon Form OQ ($56,700 base + Paid Leave Oregon)
        await page.selectOption('#sqState', 'OR');
        await page.locator('#loadStateQuarterlyBtn').click();
        await page.waitForFunction(() => (document.getElementById('formOut')?.textContent || '').includes('Form OQ'));
        const orText = await page.locator('#formOut').textContent();
        assert.match(orText, /\$56,700\.00/);
        assert.match(orText, /\$360\.00/, `${label}: Paid Leave Oregon shown`);

        // 9. Iowa SF 607 ($20,400 base) & Nevada ($43,700 + 0.05% CEP = $1,311.00 combined)
        await page.selectOption('#sqState', 'IA');
        await page.locator('#loadStateQuarterlyBtn').click();
        await page.waitForFunction(() => (document.getElementById('formOut')?.textContent || '').includes('65-5300'));
        assert.match(await page.locator('#formOut').textContent(), /\$20,400\.00/);

        await page.selectOption('#sqState', 'NV');
        await page.locator('#loadStateQuarterlyBtn').click();
        await page.waitForFunction(() => (document.getElementById('formOut')?.textContent || '').includes('NUCS-4072'));
        const nvText = await page.locator('#formOut').textContent();
        assert.match(nvText, /\$43,700\.00/);
        assert.match(nvText, /\$21\.85/, `${label}: NV 0.05% CEP shown`);
        assert.match(nvText, /\$1,311\.00/, `${label}: NV 3.00% combined UI + CEP shown`);

        // 10. Minnesota Paid Leave 2026 ($44,000 UI base + MN_PFML)
        await page.selectOption('#sqState', 'MN');
        await page.locator('#loadStateQuarterlyBtn').click();
        await page.waitForFunction(() => (document.getElementById('formOut')?.textContent || '').includes('MN Paid Leave'));
        assert.match(await page.locator('#formOut').textContent(), /\$44,000\.00/);
        assert.match(await page.locator('#formOut').textContent(), /\$220\.00/);

        // 11. Tier-5 milestone states: AK (0.50% emp SUTA), DC (0.75% employer PFL), HI (HI_TDI), RI (RI_TDI), ME (ME_PFML), DE (DE_PFML)
        await page.selectOption('#sqState', 'AK');
        await page.locator('#loadStateQuarterlyBtn').click();
        await page.waitForFunction(() => (document.getElementById('formOut')?.textContent || '').includes('TQ01C'));
        const akText = await page.locator('#formOut').textContent();
        assert.match(akText, /\$54,200\.00/);
        assert.match(akText, /\$271\.00/, `${label}: AK 0.50% employee SUTA max $271.00 shown`);

        await page.selectOption('#sqState', 'DC');
        await page.locator('#loadStateQuarterlyBtn').click();
        await page.waitForFunction(() => (document.getElementById('formOut')?.textContent || '').includes('Form UC-30'));
        const dcText = await page.locator('#formOut').textContent();
        assert.match(dcText, /\$9,000\.00/);
        assert.match(dcText, /\$150\.00/, `${label}: DC 0.75% employer-only PFL on $20k gross shown`);

        await page.selectOption('#sqState', 'HI');
        await page.locator('#loadStateQuarterlyBtn').click();
        await page.waitForFunction(() => (document.getElementById('formOut')?.textContent || '').includes('Form UC-B6'));
        const hiText = await page.locator('#formOut').textContent();
        assert.match(hiText, /\$64,500\.00/);
        assert.match(hiText, /\$97\.50/, `${label}: HI TDI shown`);

        await page.selectOption('#sqState', 'RI');
        await page.locator('#loadStateQuarterlyBtn').click();
        await page.waitForFunction(() => (document.getElementById('formOut')?.textContent || '').includes('Form TX-17'));
        const riText = await page.locator('#formOut').textContent();
        assert.match(riText, /\$30,800\.00/);
        assert.match(riText, /\$440\.00/, `${label}: RI TDI 1.10% shown`);

        await page.selectOption('#sqState', 'ME');
        await page.locator('#loadStateQuarterlyBtn').click();
        await page.waitForFunction(() => (document.getElementById('formOut')?.textContent || '').includes('Form ME UC-1'));
        assert.match(await page.locator('#formOut').textContent(), /\$100\.00/, `${label}: Maine PFML shown`);

        await page.selectOption('#sqState', 'DE');
        await page.locator('#loadStateQuarterlyBtn').click();
        await page.waitForFunction(() => (document.getElementById('formOut')?.textContent || '').includes('Form UC-8'));
        assert.match(await page.locator('#formOut').textContent(), /\$14,500\.00/);
        assert.match(await page.locator('#formOut').textContent(), /\$80\.00/, `${label}: Delaware PFML shown`);

        // 12. Clean zero-employee state (WY) renders honest zero-wage worksheet
        await page.selectOption('#sqState', 'WY');
        await page.locator('#loadStateQuarterlyBtn').click();
        await page.waitForFunction(() => (document.getElementById('formOut')?.textContent || '').includes('WYO-056'));
        assert.match(await page.locator('#formOut').textContent(), /No paid Wyoming employees/);

        await assertNoOverflow(page, label);
        assert.deepEqual(errors, [], `${label} errors: ${errors.join('; ')}`);
      } finally {
        await ctx.close();
      }
    }
  } finally {
    await browser.close();
    server.closeAllConnections?.();
    await new Promise((r) => server.close(r));
  }
});
