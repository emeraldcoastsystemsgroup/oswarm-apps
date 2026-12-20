'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

const PKG = path.resolve(__dirname, '..');
const TOOLCHAIN = process.env.STORE_CI_TOOLCHAIN || path.resolve(PKG, '../scripts/toolchain/node_modules');
const express = require(path.join(TOOLCHAIN, 'express'));
const { chromium } = require(path.join(TOOLCHAIN, 'playwright'));

function makePool() {
  const db = { charters: [], gates: [], items: [], cycles: [], briefs: [], requests: [], reports: [] };
  const query = async (sql, p = []) => {
    const s = sql.replace(/\s+/g, ' ').trim();
    if (/^(BEGIN|COMMIT|ROLLBACK)/i.test(s)) return { rows: [] };
    if (s.startsWith('SELECT * FROM advocate_charters WHERE owner_sub = $1 ORDER BY')) return { rows: db.charters.filter((c) => c.owner_sub === p[0]).slice().reverse() };
    if (s.startsWith('SELECT id FROM advocate_charters WHERE owner_sub = $1 AND slug = $2')) return { rows: db.charters.filter((c) => c.owner_sub === p[0] && c.slug === p[1]) };
    if (s.startsWith('SELECT * FROM advocate_charters WHERE owner_sub = $1 AND slug = $2')) return { rows: db.charters.filter((c) => c.owner_sub === p[0] && c.slug === p[1]) };
    if (s.includes('FROM advocate_charters WHERE owner_sub = $1 AND (id = $2 OR slug = $2)')) return { rows: db.charters.filter((c) => c.owner_sub === p[0] && (c.id === p[1] || c.slug === p[1])) };
    if (s.startsWith('SELECT * FROM advocate_gates WHERE owner_sub = $1 AND charter_id = $2')) return { rows: db.gates.filter((g) => g.owner_sub === p[0] && g.charter_id === p[1]).sort((a, b) => a.sequence - b.sequence) };
    if (s.startsWith('SELECT * FROM advocate_workspace_items')) return { rows: db.items.filter((i) => i.owner_sub === p[0] && i.charter_id === p[1]) };
    if (s.startsWith('SELECT * FROM advocate_cycles')) return { rows: db.cycles.filter((c) => c.owner_sub === p[0] && c.charter_id === p[1]) };
    if (s.startsWith('SELECT * FROM advocate_briefs')) return { rows: db.briefs.filter((b) => b.owner_sub === p[0] && b.charter_id === p[1]) };
    if (s.startsWith('SELECT * FROM advocate_swarm_requests')) return { rows: db.requests.filter((r) => r.owner_sub === p[0] && r.charter_id === p[1]) };
    if (s.startsWith('SELECT * FROM advocate_reports')) return { rows: db.reports.filter((r) => r.owner_sub === p[0] && r.charter_id === p[1]) };
    if (s.startsWith('INSERT INTO advocate_charters')) { db.charters.push({ id: p[0], owner_sub: p[1], slug: p[2], title: p[3], goal_statement: p[4], status: 'active', budget_stage: p[5] || 'stage_0', autonomous_spend_cap_cents: 0 }); return { rows: [] }; }
    if (s.startsWith('INSERT INTO advocate_gates')) { db.gates.push({ id: p[0], owner_sub: p[1], charter_id: p[2], sequence: Number(p[3]), code: p[4], name: p[5], status: p[6], scope_allowed_json: p[7], exit_criteria_json: p[8] }); return { rows: [] }; }
    if (s.startsWith('INSERT INTO advocate_workspace_items')) { db.items.push({ id: p[0], owner_sub: p[1], charter_id: p[2], gate_id: p[3], kind: p[4], criterion: p[5], title: p[6], detail: p[7], status: p[8] }); return { rows: [] }; }
    if (s.startsWith('INSERT INTO advocate_briefs')) { db.briefs.push({ id: p[0], owner_sub: p[1], charter_id: p[2], gate_id: p[3], kind: p[4], title: p[5], recommendation: p[6], options_json: p[7], pros_cons_json: p[8], one_time_cents: Number(p[9]), monthly_cents: Number(p[10]), status: 'pending' }); return { rows: [] }; }
    throw new Error('Unhandled SQL: ' + s);
  };
  return { query, connect: async () => ({ query, release() {} }) };
}

function loadFactory() {
  const origLoad = Module._load;
  Module._load = function patched(req, ...rest) {
    if (req === 'express') return express;
    return origLoad.call(this, req, ...rest);
  };
  try {
    const modPath = path.join(PKG, 'routes/advocate-routes.js');
    delete require.cache[require.resolve(modPath)];
    return require(modPath).createAdvocateRoutes;
  } finally { Module._load = origLoad; }
}

function parseCookieSub(cookieHeader) {
  const m = /(?:^|;\s*)adv_sub=([^;]+)/.exec(String(cookieHeader || ''));
  return m ? decodeURIComponent(m[1]) : null;
}

async function readDownloadText(download) {
  const filePath = await download.path();
  assert.ok(filePath, 'download should materialize a local file');
  return fs.readFileSync(filePath, 'utf8');
}

async function verifyA11yAndDrawerEscape(page) {
  const skipHref = await page.locator('#skip-advocate').getAttribute('href');
  assert.equal(skipHref, '#main-content');
  assert.equal(await page.locator('main#main-content').getAttribute('tabindex'), '-1');
  await page.click('#btn-new-charter');
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'nc-title');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#new-charter-panel').isHidden(), true);
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'btn-new-charter');
}

async function verifyWorkspaceChipsAndDownloads(page) {
  await page.click('#ws-kind-chips button[data-kind="blocker"]');
  assert.equal(await page.locator('#ws-kind-chips button[data-kind="blocker"]').getAttribute('aria-pressed'), 'true');
  assert.equal(await page.locator('#ws-filter-kind').inputValue(), 'blocker');
  await page.fill('#ws-filter-q', 'no-such-workspace-needle');
  await page.waitForFunction(() => !document.getElementById('ws-empty-bar')?.hidden, undefined, { timeout: 10000 });
  await page.click('#btn-ws-clear-filters');
  await page.waitForFunction(() => document.getElementById('ws-empty-bar')?.hidden === true, undefined, { timeout: 10000 });

  await page.click('#ws-kind-chips button[data-kind="blocker"]');
  await page.fill('#ws-filter-q', 'Blocker');
  await page.waitForFunction(() => (document.getElementById('ws-filter-count')?.textContent || '').startsWith('Showing 1 of '), undefined, { timeout: 10000 });

  const [wsCsvDl] = await Promise.all([page.waitForEvent('download'), page.click('#btn-export-ws-csv')]);
  assert.match(wsCsvDl.suggestedFilename(), /-workspace\.csv$/);
  const wsCsv = await readDownloadText(wsCsvDl);
  assert.match(wsCsv, /'=CMD\|calc Blocker Item/);
  assert.match(wsCsv, /'\+Verify firewall rules/);

  const [wsJsonDl] = await Promise.all([page.waitForEvent('download'), page.click('#btn-export-ws-json')]);
  assert.match(wsJsonDl.suggestedFilename(), /-workspace\.json$/);
  const wsJson = await readDownloadText(wsJsonDl);
  assert.equal(JSON.parse(wsJson).count, 1);
  assert.equal(wsJson.includes('adv-exp-'), false, 'JSON export must omit owner_sub');

  const [wsMdDl] = await Promise.all([page.waitForEvent('download'), page.click('#btn-export-ws-md')]);
  assert.match(wsMdDl.suggestedFilename(), /-workspace\.md$/);
  const wsMd = await readDownloadText(wsMdDl);
  assert.match(wsMd, /# Workspace Brief/);
  assert.equal(wsMd.includes('replace-with-demo-token-7777'), false);
}

async function runExportJourney(page, base, width, mobile) {
  await page.goto(`${base}/api/advocate/`, { waitUntil: 'networkidle' });
  await verifyA11yAndDrawerEscape(page);
  await page.click('#btn-seed');
  await page.waitForFunction(() => !document.getElementById('portfolio-summary')?.hidden, undefined, { timeout: 10000 });
  const summaryText = await page.locator('#portfolio-summary-cards').textContent();
  assert.match(summaryText || '', /1 active \/ 1 total/);
  assert.match(summaryText || '', /\$0\.00 hard cap/);

  const [charterDl] = await Promise.all([page.waitForEvent('download'), page.click('#btn-export-charters-csv')]);
  assert.equal(charterDl.suggestedFilename(), 'advocate-charters.csv');
  assert.match(await readDownloadText(charterDl), /Local Service Business Launch/);
  const [charterMdDl] = await Promise.all([page.waitForEvent('download'), page.click('#btn-export-charters-md')]);
  assert.equal(charterMdDl.suggestedFilename(), 'advocate-charters.md');
  assert.match(await readDownloadText(charterMdDl), /# Business Advocate Portfolio Brief/);

  await page.click('#tab-workspace');
  await page.selectOption('#ws-kind', 'blocker');
  await page.fill('#ws-title', '=CMD|calc Blocker Item');
  await page.fill('#ws-detail', '+Verify firewall rules Bearer replace-with-demo-token-7777');
  await page.check('#ws-confirm');
  await page.click('#workspace-form button[type="submit"]');
  await page.waitForFunction(() => (document.getElementById('workspace-body')?.textContent || '').includes('Blocker Item'), undefined, { timeout: 10000 });
  await verifyWorkspaceChipsAndDownloads(page);

  if (mobile) {
    const small = await page.evaluate(() => {
      const vis = (el) => { const r = el.getBoundingClientRect(), cs = getComputedStyle(el); return r.width > 1 && r.height > 1 && cs.display !== 'none' && cs.visibility !== 'hidden'; };
      return [...document.querySelectorAll('button, a.btn, input:not([type="hidden"]):not([type="checkbox"]), select, textarea')]
        .filter(vis).map((el) => ({ id: el.id || el.textContent.trim().slice(0, 20), h: Math.round(el.getBoundingClientRect().height) })).filter((x) => x.h < 44);
    });
    assert.deepEqual(small, [], `all phone controls >= 44px: ${JSON.stringify(small)}`);
  }
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(overflow <= 1, `zero horizontal overflow at ${width}px (delta=${overflow})`);
}

test('desktop 1440x900 & phone 412x915: advocate portfolio summary, workspace filters, and native CSV/JSON downloads pass', async (t) => {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const sub = req.headers['x-test-user'] || parseCookieSub(req.headers.cookie);
    req.oidc = sub ? { user: { sub, principal_kind: 'person' } } : null;
    next();
  });
  app.use('/api/advocate', loadFactory()({ pool: makePool(), appPackageDir: PKG }));
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  t.after(() => new Promise((r) => server.close(r)));
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());

  for (const [width, height, mobile] of [[1440, 900, false], [412, 915, true]]) {
    const user = `adv-exp-${width}`;
    const ctx = await browser.newContext({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile, acceptDownloads: true, extraHTTPHeaders: { 'x-test-user': user } });
    await ctx.addCookies([{ name: 'adv_sub', value: user, url: base }]);
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await runExportJourney(page, base, width, mobile);
    assert.deepEqual(errors, [], `zero console/page errors at ${width}px: ${errors.join('; ')}`);
    await ctx.close();
  }
});
