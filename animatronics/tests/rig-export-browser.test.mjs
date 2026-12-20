import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import Module, { createRequire } from 'node:module';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PKG = path.resolve(__dirname, '..');

function loadFromToolchain(pkgName) {
  const roots = [
    process.env.STORE_CI_TOOLCHAIN && path.join(process.env.STORE_CI_TOOLCHAIN, 'node_modules'),
    process.env.STORE_CI_TOOLCHAIN,
    process.env.OSHAL_CORE_ROOT && path.join(process.env.OSHAL_CORE_ROOT, 'node_modules'),
    path.resolve(__dirname, '../../scripts/toolchain/node_modules'),
  ].filter(Boolean);
  for (const root of roots) {
    const candidate = path.join(root, pkgName);
    if (fs.existsSync(candidate)) return require(candidate);
  }
  return require(pkgName);
}

const express = loadFromToolchain('express');
const { chromium } = loadFromToolchain('playwright');

function parseCookie(header, name) {
  for (const part of String(header || '').split(';')) {
    const [k, ...rest] = part.trim().split('=');
    if (k === name) return decodeURIComponent(rest.join('='));
  }
  return null;
}

function loadCreateAnimatronicsRoutes() {
  const stubs = {
    express,
    '@/shared/logger': { createChildLogger: () => ({ info() {}, warn() {}, error() {}, debug() {} }) },
    '@/shared/security/explicit-write-confirmation': {
      hasExplicitWriteConfirmation: (body) => !!body && body.confirm === true,
      confirmationRequiredPayload: (guard, action) => ({ error: 'confirmation_required', guard, message: `${action}` }),
    },
  };
  const origLoad = Module._load;
  const entry = path.join(PKG, 'routes', 'animatronics-routes.js');
  Module._load = function patched(req, parent, isMain) {
    if (Object.prototype.hasOwnProperty.call(stubs, req)) return stubs[req];
    return origLoad.call(this, req, parent, isMain);
  };
  try {
    for (const f of ['animatronics-routes.js', 'rig-routes.js', 'rig-export.js']) {
      const p = path.join(PKG, 'routes', f);
      if (require.cache[p]) delete require.cache[p];
    }
    return require(entry).createAnimatronicsRoutes;
  } finally {
    Module._load = origLoad;
  }
}

function makePool() {
  const E = require(path.join(PKG, 'routes', 'engine', 'index.js'));
  const cat = E.loadServoCatalog(path.join(PKG, 'catalog', 'servos.json'));
  const templates = E.buildTemplates(E.servoMap(cat.servos));
  const skull = templates.find((t) => t.id === 'skull');
  const eyes = templates.find((t) => t.id === 'two-axis-eyes');
  const rigs = [
    {
      rig_id: '11111111-1111-4111-8111-111111111111',
      owner_sub: 'e2e-owner',
      title: '=HYPERLINK("https://example.invalid") Skull Prop',
      rig: skull.rig,
      poses: skull.poses,
      scenarios: skull.scenarios,
      armed: false,
      armed_at: null,
      current_pose: E.neutralPose(skull.rig),
      run_count: 1,
      last_report: null,
      source: { kind: 'template', template: 'skull' },
      created_at: '2026-12-18T10:00:00Z',
      updated_at: '2026-12-19T08:00:00Z',
    },
    {
      rig_id: '22222222-2222-4222-8222-222222222222',
      owner_sub: 'e2e-owner',
      title: 'Eyes Gimbal Demo',
      rig: eyes.rig,
      poses: eyes.poses,
      scenarios: eyes.scenarios,
      armed: false,
      armed_at: null,
      current_pose: E.neutralPose(eyes.rig),
      run_count: 0,
      last_report: null,
      source: { kind: 'template', template: 'two-axis-eyes' },
      created_at: '2026-12-18T11:00:00Z',
      updated_at: '2026-12-19T07:00:00Z',
    },
    {
      rig_id: '33333333-3333-4333-8333-333333333333',
      owner_sub: 'other-owner',
      title: 'Other Owner Skull Prop',
      rig: skull.rig,
      poses: skull.poses,
      scenarios: skull.scenarios,
      armed: false,
      armed_at: null,
      current_pose: E.neutralPose(skull.rig),
      run_count: 0,
      last_report: null,
      source: { kind: 'template', template: 'skull' },
      created_at: '2026-12-18T12:00:00Z',
      updated_at: '2026-12-19T06:00:00Z',
    },
  ];
  const runs = [
    { rig_id: rigs[0].rig_id, owner_sub: 'e2e-owner', run: 1, kind: 'rehearse', scenario: 'BLINK', frames: 25, verdict: '=formula ok', created_at: '2026-12-19T08:05:00Z' },
  ];
  return {
    async query(sql, params = []) {
      const s = String(sql).replace(/\s+/g, ' ').trim();
      if (/FROM animatronic_rig WHERE owner_sub = \$1 AND rig_id = \$2/i.test(s)) {
        const rows = rigs.filter((r) => r.owner_sub === params[0] && r.rig_id === params[1]);
        return { rows, rowCount: rows.length };
      }
      if (/FROM animatronic_rig WHERE owner_sub = \$1/i.test(s)) {
        const rows = rigs.filter((r) => r.owner_sub === params[0]);
        return { rows, rowCount: rows.length };
      }
      if (/FROM animatronic_run WHERE owner_sub = \$1 AND rig_id = \$2/i.test(s)) {
        const rows = runs.filter((r) => r.owner_sub === params[0] && r.rig_id === params[1]);
        return { rows, rowCount: rows.length };
      }
      return { rows: [], rowCount: 0 };
    },
  };
}

let server;
let baseUrl;
let browser;

before(async () => {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const sub = req.headers['x-test-sub'] || parseCookie(req.headers.cookie, 'an_test_sub');
    if (sub) req.oidc = { user: { sub: String(sub) } };
    next();
  });
  app.get('/favicon.ico', (_req, res) => res.status(204).end());
  app.get('/shared/ui/css/:f', (_req, res) => res.type('text/css').send(''));
  app.get('/shared/ui/js/:f', (_req, res) => res.type('application/javascript').send(''));
  app.get('/cockpit/js/app-workflows.js', (_req, res) => res.type('application/javascript').send('export async function mountConnectedActions(){}'));
  app.get('/cockpit/js/app-handoff.js', (_req, res) => res.type('application/javascript').send('export function receiveHandoff(){}'));
  const createAnimatronicsRoutes = loadCreateAnimatronicsRoutes();
  app.use('/api/animatronics', createAnimatronicsRoutes({ pool: makePool(), appPackageDir: PKG }));

  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ headless: true });
});

after(async () => {
  if (browser) await browser.close();
  if (server) await new Promise((resolve) => server.close(resolve));
});

async function assertSetupControls(page, isMobile) {
  const a11y = await page.evaluate(() => {
    const skip = document.querySelector('.an-skip-link');
    const main = document.getElementById('animatronics-workspace');
    const chips = [...document.querySelectorAll('#rig-summary-chips .rig-summary-chip')].map((el) => el.textContent.trim());
    const ids = ['rig-filter-q', 'rig-filter-board', 'rig-filter-sort', 'export-rigs-csv', 'export-rigs-json'];
    const boxes = ids.map((id) => {
      const el = document.getElementById(id);
      const r = el.getBoundingClientRect();
      return { id, h: Math.round(r.height), fontSize: parseFloat(getComputedStyle(el).fontSize) };
    });
    return {
      skipHref: skip ? skip.getAttribute('href') : null,
      skipW: skip ? Math.round(skip.getBoundingClientRect().width) : -1,
      mainTabindex: main ? main.getAttribute('tabindex') : null,
      chips,
      boxes,
    };
  });
  assert.equal(a11y.skipHref, '#animatronics-workspace');
  assert.ok(a11y.skipW <= 1, `skip link collapsed before focus: ${a11y.skipW}`);
  assert.equal(a11y.mainTabindex, '-1');
  assert.equal(a11y.chips.length, 4, `expected 4 summary chips: ${JSON.stringify(a11y.chips)}`);
  assert.ok(a11y.chips.some((c) => c.includes('2 rigs')));
  if (isMobile) {
    for (const b of a11y.boxes) {
      assert.ok(b.h >= 44, `phone ${b.id} height >= 44px: ${JSON.stringify(b)}`);
      if (b.id.startsWith('rig-filter-')) assert.ok(b.fontSize >= 16, `phone ${b.id} font >= 16px: ${JSON.stringify(b)}`);
    }
  }
}

async function runViewportCheck(viewport, isMobile) {
  const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile, acceptDownloads: true });
  await context.addCookies([{ name: 'an_test_sub', value: 'e2e-owner', url: baseUrl }]);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  try {
    await page.goto(`${baseUrl}/api/animatronics/app#view=setup`, { waitUntil: 'networkidle' });
    await page.waitForSelector('#rigs .rig-item');
    assert.equal(await page.locator('#rigs .rig-item').count(), 2, 'both caller rigs render');
    await assertSetupControls(page, isMobile);

    await page.selectOption('#rig-filter-sort', 'updated_asc');
    const firstAsc = await page.locator('#rigs .rig-item .rig-title').first().textContent();
    assert.equal(firstAsc.trim(), 'Eyes Gimbal Demo', 'updated_asc sorts older Eyes rig first');
    await page.selectOption('#rig-filter-sort', 'runs_desc');
    const firstRuns = await page.locator('#rigs .rig-item .rig-title').first().textContent();
    assert.ok(firstRuns.includes('Skull Prop'), 'runs_desc sorts 1-run Skull rig first');
    await page.selectOption('#rig-filter-board', 'pca9685');
    await page.fill('#rig-filter-q', 'Skull');
    assert.equal(await page.locator('#rigs .rig-item').count(), 1, 'live search + board filters rigs');
    const rigHref = await page.getAttribute('#export-rigs-csv', 'href');
    assert.ok(rigHref.includes('format=csv') && rigHref.includes('q=Skull') && rigHref.includes('board=pca9685') && rigHref.includes('sort=runs_desc'), `synced href: ${rigHref}`);

    const [rigsDownload] = await Promise.all([page.waitForEvent('download'), page.click('#export-rigs-csv')]);
    assert.equal(rigsDownload.suggestedFilename(), 'animatronics-rigs.csv');
    const rigsCsv = fs.readFileSync(await rigsDownload.path(), 'utf8');
    assert.ok(rigsCsv.includes("'=HYPERLINK(") && !rigsCsv.includes('Eyes Gimbal Demo') && !rigsCsv.includes('Other Owner Skull Prop'));

    if (isMobile) { await page.click('#tab-more'); await page.click('[data-sheet="log"]'); } else { await page.click('#tab-perform'); }
    await page.waitForSelector('#export-runs-csv:not([hidden])');
    const [runsDownload] = await Promise.all([page.waitForEvent('download'), page.click('#export-runs-csv')]);
    assert.equal(runsDownload.suggestedFilename(), 'animatronics-runs.csv');
    assert.ok(fs.readFileSync(await runsDownload.path(), 'utf8').includes("'=formula ok"), 'runs CSV neutralizes formula');

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
    assert.equal(overflow, false, 'zero horizontal overflow');
    assert.deepEqual(errors, [], `zero console/page errors: ${errors.join('; ')}`);
  } finally {
    await context.close();
  }
}

test('live Express HEAD /summary and strict allowlists enforce headers and 400/401 fail-closed guards', async () => {
  const headSum = await fetch(`${baseUrl}/api/animatronics/summary?sort=runs_desc`, { method: 'HEAD', headers: { 'x-test-sub': 'e2e-owner' } });
  assert.equal(headSum.status, 200);
  assert.equal(headSum.headers.get('cache-control'), 'private, no-store');
  assert.equal(headSum.headers.get('x-content-type-options'), 'nosniff');
  assert.ok(Number(headSum.headers.get('content-length')) > 20);
  assert.equal(await headSum.text(), '');
  const badKey = await fetch(`${baseUrl}/api/animatronics/summary?owner_sub=other`, { headers: { 'x-test-sub': 'e2e-owner' } });
  assert.equal(badKey.status, 400);
  const unauth = await fetch(`${baseUrl}/api/animatronics/summary`);
  assert.equal(unauth.status, 401);
});

test('desktop 1440x900: Animatronics filters, sorts, and downloads neutralized rigs and command-log CSVs', async () => {
  await runViewportCheck({ width: 1440, height: 900 }, false);
});

test('phone 412x915: Animatronics export controls meet >= 44px and >= 16px mobile font with zero overflow', async () => {
  await runViewportCheck({ width: 412, height: 915 }, true);
});
