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

function makeLine(employeeId, stateCode, payDate, gross, stateCents = 0, localCents = 0, futaCents = 0) {
  const ss = Math.round(gross * 0.062);
  const med = Math.round(gross * 0.0145);
  return {
    user_sub: 'demo-owner', employee_id: employeeId, state_code: stateCode, pay_date: payDate,
    gross_cents: gross, fit_taxable_cents: gross, supplemental_taxable_cents: 0,
    fit_cents: Math.round(gross * 0.12), ss_taxable_cents: gross, ss_cents: ss,
    fica_taxable_cents: gross, medicare_cents: med, addl_medicare_cents: 0,
    er_ss_cents: ss, er_medicare_cents: med, futa_cents: futaCents, suta_cents: 0,
    tips_cents: 0, state_cents: stateCents, deferral_cents: 0, qualified_ot_cents: 0,
    local_tax_cents: localCents, local_tax_breakdown: '[]',
  };
}

function buildFixturePool() {
  const company = {
    user_sub: 'demo-owner',
    company_name: 'Emerald Studio',
    legal_name: '=SUM(A1) <img src=x onerror=window.__xss=1>',
    ein_last4: '4321', state_code: 'FL', pay_frequency: 'biweekly', depositor_status: 'monthly',
    suta_rate_pct: 2.7, suta_wage_base_cents: 700_000, futa_credit_reduction_pct: 0.9,
    workweek_start_day: 0, workweek_start_time: '00:00',
  };
  const lines = [
    makeLine('e-fl', 'FL', '2026-02-15', 1_000_000, 0, 0, 10_500),
    makeLine('e-ca', 'CA', '2026-03-15', 1_000_000, 52_000, 13_000, 10_500),
    makeLine('e-ny', 'NY', '2026-06-15', 2_000_000, 110_000, 68_000, 10_500),
    makeLine('e-ak', 'AK', '2026-09-15', 6_000_000, 0, 0, 10_500),
    makeLine('e-dc', 'DC', '2026-12-15', 2_000_000, 130_000, 0, 10_500),
  ];
  const filings = [
    { user_sub: 'demo-owner', kind: 'rt6', period: '2026-Q1' },
    { user_sub: 'demo-owner', kind: 'state_quarterly', period: 'CA-2026-Q1' },
    { user_sub: 'demo-owner', kind: 'state_quarterly', period: 'DC-2026-Q4' },
  ];
  return {
    async query(rawSql, params = []) {
      const sql = String(rawSql).replace(/\s+/g, ' ').trim();
      if (/FROM payroll_company/.test(sql)) return { rows: [{ ...company }] };
      if (/FROM payroll_filings/.test(sql)) return { rows: filings.filter((f) => f.user_sub === params[0]) };
      if (/COUNT\(DISTINCT l\.employee_id\) AS employees/.test(sql)) {
        const [sub, from, to] = params;
        const m = lines.filter((r) => r.user_sub === sub && r.pay_date >= from && r.pay_date <= to);
        const sum = (fn) => m.reduce((s, r) => s + fn(r), 0);
        return {
          rows: [{
            employees: new Set(m.map((r) => r.employee_id)).size,
            wages: sum((r) => r.fit_taxable_cents), fit: sum((r) => r.fit_cents),
            ss_wages: sum((r) => r.ss_taxable_cents), tips: 0,
            medicare_wages: sum((r) => r.fica_taxable_cents), addl_withheld: 0,
            fica_actual: sum((r) => r.ss_cents + r.medicare_cents + r.er_ss_cents + r.er_medicare_cents),
          }],
        };
      }
      if (/GROUP BY l\.employee_id/.test(sql) && /AS futa/.test(sql)) {
        const [sub, year] = params;
        const byEmp = new Map();
        for (const r of lines.filter((x) => x.user_sub === sub && Number(x.pay_date.slice(0, 4)) === Number(year))) {
          const cur = byEmp.get(r.employee_id) || { employee_id: r.employee_id, wages: 0, futa: 0 };
          cur.wages += r.fica_taxable_cents; cur.futa += r.futa_cents;
          byEmp.set(r.employee_id, cur);
        }
        return { rows: [...byEmp.values()] };
      }
      if (/FROM payroll_run_lines l/.test(sql)) {
        const [sub, year] = params;
        return { rows: lines.filter((r) => r.user_sub === sub && Number(r.pay_date.slice(0, 4)) === Number(year)) };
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

async function openFilingView(page, isPhone) {
  if (isPhone) {
    await page.locator('#phoneMoreBtn').click();
    await page.locator('[data-more-tab="filing"]').click();
  } else {
    await page.locator('#tab-filing').click();
  }
  await page.locator('#loadAnnualReconBtn').waitFor({ state: 'visible' });
}

test('Payroll 2.4.27 Annual Employer Reconciliation passes headless Chromium E2E at 1440x900 and 412x915', async () => {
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

        await page.fill('#fYear', '2026');
        await page.locator('#loadAnnualReconBtn').click();
        await page.waitForSelector('#annualStatesTable');

        const summaryText = await page.locator('#annualReconSummary').textContent();
        assert.match(summaryText, /Reconciles/, `${label}: CAWR summary must reconcile`);
        assert.match(summaryText, /\$525\.00/, `${label}: Form 940 FUTA due incl. 0.9% credit reduction = $525.00`);

        const cawrRows = await page.locator('#annualCawrTable tbody tr').count();
        assert.equal(cawrRows, 7, `${label}: all 7 CAWR checks rendered`);
        assert.equal(await page.locator('#annualCawrTable').textContent().then((t) => (t.match(/Mismatch/g) || []).length), 0);

        const qRows = await page.locator('#annualQ941Table tbody tr').count();
        assert.equal(qRows, 4, `${label}: Q1-Q4 breakdown rendered`);

        const statesText = await page.locator('#annualStatesTable').textContent();
        for (const st of ['FL — Florida', 'CA — California', 'NY — New York', 'AK — Alaska', 'DC — District of Columbia']) {
          assert.ok(statesText.includes(st), `${label}: state roll-up includes ${st}`);
        }
        assert.match(statesText, /\$1,084\.00/, `${label}: AK UI ($813.00 @ 1.50%) + emp SUTA ($271.00 @ 0.50%) = $1,084.00`);
        assert.match(statesText, /\$393\.00/, `${label}: DC UI ($243.00) + DC PFL ($150.00) = $393.00`);

        // Native GET/HEAD CSV download href (zero blob: URLs) + formula neutralization
        const href = await page.locator('#downloadAnnualReconCsv').getAttribute('href');
        assert.equal(href, '/api/payroll/forms/annual-reconciliation/csv?year=2026');
        assert.ok(!href.startsWith('blob:'));
        const headRes = await fetch(`${baseUrl}${href}`, { method: 'HEAD' });
        assert.equal(headRes.status, 200);
        assert.equal(headRes.headers.get('content-disposition'), 'attachment; filename="payroll-annual-reconciliation-2026.csv"');

        const csvVal = await page.locator('#annualReconCsvText').inputValue();
        assert.ok(csvVal.includes("'=SUM(A1)"), `${label}: CSV neutralizes leading formula character =`);

        // Zero XSS execution from untrusted legal_name
        assert.equal(await page.evaluate(() => window.__xss || null), null, `${label}: zero XSS`);

        // >= 44px tap targets on key buttons
        for (const sel of ['#loadAnnualReconBtn', '#downloadAnnualReconCsv', '#copyAnnualReconCsvBtn']) {
          const box = await page.locator(sel).boundingBox();
          assert.ok(box && box.height >= 43.5, `${label}: ${sel} height=${box?.height} must be >= 44px`);
        }

        // Zero horizontal overflow
        const overflow = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
        assert.ok(overflow.sw <= overflow.iw + 2, `${label}: horizontal overflow ${overflow.sw} > ${overflow.iw}`);
        assert.deepEqual(errors, [], `${label}: zero console/page errors`);
      } finally {
        await ctx.close();
      }
    }
  } finally {
    await browser.close();
    await new Promise((r) => server.close(r));
  }
});
