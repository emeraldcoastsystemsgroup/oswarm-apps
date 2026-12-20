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
  const company = {
    user_sub: 'demo-owner', company_name: 'Emerald Coast Studio LLC', legal_name: 'Emerald Coast Studio LLC',
    ein_last4: '4321', state_code: 'NC', pay_frequency: 'biweekly', depositor_status: 'monthly',
    suta_rate_pct: 2.7, suta_wage_base_cents: 700_000, futa_credit_reduction_pct: 0,
    workweek_start_day: 0, workweek_start_time: '00:00',
  };
  return {
    async query(rawSql) {
      const sql = String(rawSql).replace(/\s+/g, ' ').trim();
      if (/FROM payroll_company/.test(sql)) return { rows: [{ ...company }] };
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

async function runPreview(page, cfg, expectedText) {
  await page.selectOption('#st_code', cfg.code);
  await page.selectOption('#st_freq', cfg.freq);
  await page.fill('#st_wages', cfg.wages);
  await page.selectOption('#st_status', cfg.status);
  await page.fill('#st_allow', String(cfg.allow ?? 0));
  await page.fill('#st_manual', String(cfg.manual ?? 0));
  await page.locator('#previewStateTaxBtn').click();
  await page.waitForFunction((exp) => (document.getElementById('stateTaxPreviewOut')?.textContent || '').includes(exp), expectedText);
}

async function exerciseViewport(browser, baseUrl, viewport, label) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('dialog', async (d) => { errors.push(`unexpected dialog: ${d.type()}`); await d.dismiss(); });

  await page.goto(`${baseUrl}/api/payroll/`, { waitUntil: 'networkidle' });
  await assertNoOverflow(page, `${label} initial`);

  // Step 4 work-state picker lists NC, GA, ID, MI and displays NC-30 citation hint.
  await page.getByRole('button', { name: 'Add employee' }).click();
  await page.fill('#e_first', 'Jordan');
  await page.fill('#e_last', 'Lane');
  await page.fill('#e_rate', '40');
  await page.locator('#empNextBtn').click();
  await page.locator('#empNextBtn').click();
  await page.locator('#empNextBtn').click();
  const options = await page.locator('#e_statecode option').evaluateAll((els) => els.map((e) => e.value).filter(Boolean));
  assert.equal(options.length, 51, `${label}: #e_statecode lists all 51 US jurisdictions (50 states + DC)`);
  for (const code of ['AL', 'AR', 'AZ', 'CA', 'CO', 'CT', 'DC', 'DE', 'GA', 'HI', 'IA', 'ID', 'IN', 'KS', 'LA', 'MA', 'MD', 'ME', 'MI', 'MN', 'MS', 'MT', 'NC', 'ND', 'NE', 'NJ', 'NM', 'NY', 'OH', 'OK', 'OR', 'RI', 'SC', 'UT', 'VA', 'VT', 'WI', 'WV']) assert.ok(options.includes(code), `${label}: #e_statecode includes ${code}`);
  await page.selectOption('#e_statecode', 'MA');
  await page.waitForFunction(() => /Circular M/.test(document.getElementById('stateHint')?.textContent || ''));
  assert.match(await page.locator('#stateHint').textContent(), /MA DOR 2026/);
  await page.locator('#empCancelBtn').click();

  // Navigate to Reports (desktop tablist or phone bottom bar)
  if (viewport.width < 600) await page.locator('[data-phone-tab="reports"]').click();
  else await page.locator('#tab-reports').click();
  await page.waitForSelector('#stateTaxPanel');
  await assertNoOverflow(page, `${label} reports`);

  // Load verified 2026 state catalog and confirm all 51 US jurisdictions + PR deferred.
  await page.locator('#loadStateCatalogBtn').click();
  await page.waitForSelector('#stateCatalogTable');
  assert.equal(await page.locator('#stateCatalogTable tbody tr').count(), 51);
  assert.match(await page.locator('#stateDeferredTable').textContent(), /Puerto Rico|Hacienda/i);
  assert.match(await page.locator('#stateCatalogCsvText').inputValue(), /MA,Massachusetts,brackets/);

  // Live worked-example previews for final 7 states (AL, CT, HI, IN, MA, MD, OR) + representative states + PR territory warning.
  await runPreview(page, { code: 'AL', freq: 'biweekly', wages: '2000.00', status: 'single', allow: 1 }, '$82.00');
  await runPreview(page, { code: 'CT', freq: 'biweekly', wages: '3000.00', status: 'single', allow: 0 }, '$140.96');
  await runPreview(page, { code: 'HI', freq: 'biweekly', wages: '3000.00', status: 'single', allow: 1 }, '$169.29');
  await runPreview(page, { code: 'IN', freq: 'biweekly', wages: '2000.00', status: 'single', allow: 1 }, 'county income tax');
  await runPreview(page, { code: 'MA', freq: 'weekly', wages: '515.00', status: 'single', allow: 1 }, '$19.60');
  await runPreview(page, { code: 'MD', freq: 'biweekly', wages: '3000.00', status: 'single', allow: 1 }, 'county local income tax');
  await runPreview(page, { code: 'OR', freq: 'biweekly', wages: '3000.00', status: 'single', allow: 1 }, '$202.27');
  await runPreview(page, { code: 'AR', freq: 'monthly', wages: '2127.00', status: 'single', allow: 2 }, '$36.50');
  await runPreview(page, { code: 'CA', freq: 'semimonthly', wages: '2400.00', status: 'married', allow: 4 }, '$4.13');
  await runPreview(page, { code: 'NY', freq: 'monthly', wages: '50000.00', status: 'single', allow: 3 }, '$3,576.64');
  await runPreview(page, { code: 'NJ', freq: 'biweekly', wages: '3000.00', status: 'single', allow: 1 }, '$118.08');
  await runPreview(page, { code: 'GA', freq: 'semimonthly', wages: '2000.00', status: 'married', allow: 1 }, '$27.03');
  await runPreview(page, { code: 'NC', freq: 'biweekly', wages: '2000.00', status: 'married', allow: 0 }, '$62.00');
  await runPreview(page, { code: 'PR', freq: 'biweekly', wages: '2000.00', status: 'single', allow: 0, manual: 0 }, 'ZERO state income tax was withheld');
  await assertNoOverflow(page, `${label} after previews`);
  assert.deepEqual(errors, [], `${label} errors: ${errors.join('; ')}`);
  await context.close();
}

test('Payroll 2.4.18 all 51 US jurisdictions state withholding catalog and live preview pass Chromium E2E at 1440x900 and 412x915', async () => {
  const { server, baseUrl } = await startHarness();
  const browser = await chromium.launch({ headless: true });
  try {
    await exerciseViewport(browser, baseUrl, { width: 1440, height: 900 }, 'desktop 1440x900');
    await exerciseViewport(browser, baseUrl, { width: 412, height: 915 }, 'phone 412x915');
  } finally {
    await browser.close();
    server.close();
  }
});
