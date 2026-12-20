'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const Module = require('node:module');

const PKG = path.resolve(__dirname, '..');
const TOOLCHAIN = process.env.STORE_CI_TOOLCHAIN || path.resolve(PKG, '../scripts/toolchain/node_modules');
const express = require(path.join(TOOLCHAIN, 'express'));
const { chromium } = require(path.join(TOOLCHAIN, 'playwright'));

function querySelect(db, s, p) {
  if (s.startsWith('SELECT * FROM advocate_charters WHERE owner_sub = $1 ORDER BY')) return { rows: db.charters.filter((c) => c.owner_sub === p[0]).slice().reverse() };
  if (s.startsWith('SELECT id FROM advocate_charters WHERE owner_sub = $1 AND slug = $2')) return { rows: db.charters.filter((c) => c.owner_sub === p[0] && c.slug === p[1]) };
  if (s.startsWith('SELECT * FROM advocate_charters WHERE owner_sub = $1 AND slug = $2')) return { rows: db.charters.filter((c) => c.owner_sub === p[0] && c.slug === p[1]) };
  if (s.includes('FROM advocate_charters WHERE owner_sub = $1 AND (id = $2 OR slug = $2)')) return { rows: db.charters.filter((c) => c.owner_sub === p[0] && (c.id === p[1] || c.slug === p[1])) };
  if (s.startsWith('SELECT * FROM advocate_gates WHERE owner_sub = $1 AND charter_id = $2')) return { rows: db.gates.filter((g) => g.owner_sub === p[0] && g.charter_id === p[1]).sort((a, b) => a.sequence - b.sequence) };
  if (s.startsWith('SELECT * FROM advocate_gates WHERE owner_sub = $1 AND id = $2')) return { rows: db.gates.filter((g) => g.owner_sub === p[0] && g.id === p[1]) };
  if (s.startsWith('SELECT id FROM advocate_gates WHERE owner_sub = $1 AND charter_id = $2 AND sequence > $3')) return { rows: db.gates.filter((g) => g.owner_sub === p[0] && g.charter_id === p[1] && g.sequence > Number(p[2])).sort((a, b) => a.sequence - b.sequence).slice(0, 1) };
  if (s.startsWith('SELECT id FROM advocate_workspace_items')) return { rows: db.items.filter((i) => i.owner_sub === p[0] && i.charter_id === p[1] && i.id === p[2]) };
  if (s.startsWith('SELECT * FROM advocate_workspace_items')) return { rows: db.items.filter((i) => i.owner_sub === p[0] && i.charter_id === p[1]) };
  if (s.startsWith('SELECT * FROM advocate_cycles')) return { rows: db.cycles.filter((c) => c.owner_sub === p[0] && c.charter_id === p[1]).slice().reverse().slice(0, 10) };
  if (s.startsWith('SELECT id FROM advocate_briefs')) return { rows: db.briefs.filter((b) => b.owner_sub === p[0] && b.id === p[1]) };
  if (s.startsWith('SELECT * FROM advocate_briefs')) return { rows: db.briefs.filter((b) => b.owner_sub === p[0] && b.charter_id === p[1]).slice().reverse() };
  if (s.startsWith('SELECT * FROM advocate_swarm_requests')) return { rows: db.requests.filter((r) => r.owner_sub === p[0] && r.charter_id === p[1]).slice().reverse() };
  if (s.startsWith('SELECT * FROM advocate_reports')) return { rows: db.reports.filter((r) => r.owner_sub === p[0] && r.charter_id === p[1]).slice().reverse() };
  return null;
}

function queryWrite(db, s, p) {
  if (s.startsWith('INSERT INTO advocate_charters')) { db.charters.push({ id: p[0], owner_sub: p[1], slug: p[2], title: p[3], goal_statement: p[4], status: 'active', budget_stage: p[5] || 'stage_0', autonomous_spend_cap_cents: 0, stuck_limit: p[6] || 4, drift_limit: p[7] || 3, created_at: new Date().toISOString() }); return { rows: [] }; }
  if (s.startsWith('INSERT INTO advocate_gates')) { db.gates.push({ id: p[0], owner_sub: p[1], charter_id: p[2], sequence: Number(p[3]), code: p[4], name: p[5], status: p[6], scope_allowed_json: p[7], exit_criteria_json: p[8], owner_note: p[9] || null, decided_at: p[10] || null }); return { rows: [] }; }
  if (s.startsWith('INSERT INTO advocate_workspace_items')) { db.items.push({ id: p[0], owner_sub: p[1], charter_id: p[2], gate_id: p[3], kind: p[4], criterion: p[5], title: p[6], detail: p[7], status: p[8] }); return { rows: [] }; }
  if (s.startsWith('INSERT INTO advocate_briefs')) { db.briefs.push({ id: p[0], owner_sub: p[1], charter_id: p[2], gate_id: p[3], kind: p[4], title: p[5], recommendation: p[6], options_json: p[7], pros_cons_json: p[8], one_time_cents: Number(p[9]), monthly_cents: Number(p[10]), status: 'pending', decision_note: null, decided_at: null }); return { rows: [] }; }
  if (s.startsWith('INSERT INTO advocate_cycles')) { db.cycles.push({ id: p[0], owner_sub: p[1], charter_id: p[2], gate_id: p[3], decision_kind: p[4], outcome: p[5], on_task: true, summary: p[6], next_wake_minutes: p[7] }); return { rows: [] }; }
  if (s.startsWith('INSERT INTO advocate_swarm_requests')) { db.requests.push({ id: p[0], owner_sub: p[1], charter_id: p[2], request_kind: p[3], title: p[4], detail: p[5], priority: p[6], status: 'open' }); return { rows: [] }; }
  if (s.startsWith('INSERT INTO advocate_reports')) { db.reports.push({ id: p[0], owner_sub: p[1], charter_id: p[2], period_label: p[3], report_kind: p[4], summary_md: p[5], metrics_json: p[6] }); return { rows: [] }; }
  if (s.startsWith('UPDATE advocate_gates SET status = $1, owner_note = $2')) { const g = db.gates.find((x) => x.owner_sub === p[2] && x.id === p[3]); if (g) { g.status = p[0]; g.owner_note = p[1]; g.decided_at = new Date().toISOString(); } return { rows: [] }; }
  if (s.startsWith('UPDATE advocate_gates SET status = $1 WHERE owner_sub = $2 AND id = $3 AND status = $4')) { const g = db.gates.find((x) => x.owner_sub === p[1] && x.id === p[2] && x.status === p[3]); if (g) g.status = p[0]; return { rows: [] }; }
  if (s.startsWith('UPDATE advocate_gates SET status = $1 WHERE owner_sub = $2 AND id = $3')) { const g = db.gates.find((x) => x.owner_sub === p[1] && x.id === p[2]); if (g) g.status = p[0]; return { rows: [] }; }
  if (s.startsWith('UPDATE advocate_briefs SET status = $1')) { const b = db.briefs.find((x) => x.owner_sub === p[2] && x.id === p[3]); if (b) { b.status = p[0]; b.decision_note = p[1]; b.decided_at = new Date().toISOString(); } return { rows: [] }; }
  if (s.startsWith('UPDATE advocate_workspace_items SET status = $1')) { const i = db.items.find((x) => x.owner_sub === p[1] && x.charter_id === p[2] && x.id === p[3]); if (i) i.status = p[0]; return { rows: [] }; }
  return null;
}

function makeAdvocatePool() {
  const db = { charters: [], gates: [], items: [], cycles: [], briefs: [], requests: [], reports: [] };
  const query = async (sql, p = []) => {
    const s = sql.replace(/\s+/g, ' ').trim();
    if (/^(BEGIN|COMMIT|ROLLBACK)/i.test(s)) return { rows: [] };
    const hit = querySelect(db, s, p) || queryWrite(db, s, p);
    if (hit) return hit;
    throw new Error('Unhandled SQL: ' + s);
  };
  return { query, connect: async () => ({ query, release() {} }) };
}

function loadCreateAdvocateRoutes() {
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

async function verifyCharterAndBriefs(page, base) {
  await page.goto(`${base}/api/advocate/`, { waitUntil: 'networkidle' });
  assert.equal(await page.locator('#new-charter-panel').isHidden(), true, 'new charter form starts hidden');

  await page.click('#btn-seed');
  await page.waitForFunction(() => (document.getElementById('charter-head')?.textContent || '').includes('Local Service Business Launch'), undefined, { timeout: 10000 });

  await page.click('#btn-new-charter');
  await page.fill('#nc-title', '<img src=x onerror="window.__xss=1"> Growth Charter');
  await page.fill('#nc-goal', 'Verify custom charter gates and zero autonomous spend.');
  await page.fill('#nc-gates', 'Discovery | Research logged\nLaunch | Sign-off complete');
  await page.check('#nc-confirm');
  await page.click('#nc-submit');
  await page.waitForFunction(() => (document.getElementById('charter-head')?.textContent || '').includes('Growth Charter'), undefined, { timeout: 10000 });
  assert.equal(await page.evaluate(() => window.__xss), undefined, 'XSS charter title stays escaped');

  await page.click('#btn-toggle-brief-form');
  await page.fill('#bf-title', '=SUM(1,2) Domain Purchase');
  await page.fill('#bf-onetime', '24.50');
  await page.fill('#bf-rec', 'Register primary domain at wholesale cost.');
  await page.check('#bf-confirm');
  await page.click('#brief-form button[type="submit"]');
  await page.waitForFunction(() => (document.getElementById('briefs-list')?.textContent || '').includes('$24.50 one-time'), undefined, { timeout: 10000 });

  await page.locator('.brief-card button', { hasText: 'Approve' }).first().click();
  await page.waitForFunction(() => (document.getElementById('briefs-list')?.textContent || '').includes('SPEND · approved'), undefined, { timeout: 10000 });
}

async function verifyWorkspaceGateAndExport(page, base, user, width, mobile) {
  await page.click('#tab-workspace');
  await page.fill('#ws-criterion', 'Research logged');
  await page.fill('#ws-title', 'Customer interviews complete');
  await page.check('#ws-confirm');
  await page.click('#workspace-form button[type="submit"]');
  await page.waitForFunction(() => (document.getElementById('workspace-body')?.textContent || '').includes('Customer interviews complete'), undefined, { timeout: 10000 });

  await page.fill('#rq-title', 'Need staging SSL check');
  await page.fill('#rq-detail', 'Verify certificate chain before gate review.');
  await page.check('#rq-confirm');
  await page.click('#request-form button[type="submit"]');
  await page.waitForFunction(() => (document.getElementById('requests-list')?.textContent || '').includes('Need staging SSL check'), undefined, { timeout: 10000 });

  await page.click('#btn-cycle');
  await page.waitForFunction(() => (document.getElementById('status-banner')?.textContent || '').includes('gate_ready'), undefined, { timeout: 10000 });

  await page.click('#tab-gates');
  await page.waitForFunction(() => (document.getElementById('gates-list')?.textContent || '').includes('ready_for_review'), undefined, { timeout: 10000 });
  await page.locator('button[data-gate-code="G0"][data-decision="approve"]').click();
  await page.waitForFunction(() => (document.getElementById('gates-list')?.textContent || '').includes('G1: Launch (working)'), undefined, { timeout: 10000 });

  await page.click('#btn-report');
  await page.click('#tab-reports');
  await page.waitForFunction(() => (document.getElementById('reports-list')?.textContent || '').includes('# Executive Report'), undefined, { timeout: 10000 });

  const csvHref = await page.locator('#btn-export-csv').getAttribute('href');
  const csvRes = await fetch(`${base}${csvHref}`, { headers: { 'x-test-user': user } });
  assert.equal(csvRes.status, 200);
  const csvText = await csvRes.text();
  assert.match(csvText, /"'=SUM\(1,2\) Domain Purchase"/, 'CSV neutralizes formula prefix');
  assert.match(csvText, /,approved,/, 'CSV includes owner approval status');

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

async function verifyAdvocateJourney(page, base, user, width, mobile) {
  await verifyCharterAndBriefs(page, base);
  await verifyWorkspaceGateAndExport(page, base, user, width, mobile);
}

test('desktop 1440x900 & phone 412x915: Business Advocate custom charter, briefs, workspace evidence, owner gate approval, requests, reports & CSV export pass', async (t) => {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const sub = req.headers['x-test-user'] || 'adv-owner';
    req.oidc = { user: { sub, principal_kind: 'person' } };
    next();
  });
  app.use('/api/advocate', loadCreateAdvocateRoutes()({ pool: makeAdvocatePool(), appPackageDir: PKG }));
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  t.after(() => new Promise((r) => server.close(r)));
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());

  for (const [width, height, mobile] of [[1440, 900, false], [412, 915, true]]) {
    const user = `adv-${width}`;
    const ctx = await browser.newContext({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile, extraHTTPHeaders: { 'x-test-user': user } });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await verifyAdvocateJourney(page, base, user, width, mobile);
    assert.deepEqual(errors, [], `zero pageerrors at ${width}px: ${errors.join('; ')}`);
    await ctx.close();
  }
});
