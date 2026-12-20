import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import Module from 'node:module';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const pkgRoot = path.resolve(here, '..');
const repoRoot = path.resolve(pkgRoot, '..');
const toolchainRequire = createRequire(path.join(repoRoot, 'scripts', 'toolchain', 'package.json'));
const express = toolchainRequire('express');
const { chromium } = toolchainRequire('playwright');

function loadCalendarRouter() {
  const stubs = {
    express,
    '@/shared/logger': { createChildLogger: () => ({ debug() {}, info() {}, warn() {}, error() {} }) },
    '@/shared/services/database': {
      runRuntimeSchemaBootstrap: async () => {},
      buildOwnerRlsPolicyStatements: () => [],
    },
    '@/shared/services/database/request-identity': { runWithSystemIdentity: async (fn) => fn() },
    './switchboard-compose-routes': { publishTo: async () => ({ ok: true }) },
  };
  const origLoad = Module._load;
  Module._load = function patched(req, parent, isMain) {
    if (Object.prototype.hasOwnProperty.call(stubs, req)) return stubs[req];
    return origLoad.call(this, req, parent, isMain);
  };
  try {
    const policyPath = path.join(pkgRoot, 'routes', 'switchboard-publish-policy.js');
    const calPath = path.join(pkgRoot, 'routes', 'switchboard-calendar-routes.js');
    delete require.cache[require.resolve(policyPath)];
    delete require.cache[require.resolve(calPath)];
    return require(calPath).createCalendarRoutes;
  } finally {
    Module._load = origLoad;
  }
}

function makePool() {
  const policies = new Map();
  const approvals = new Map();
  const postId = '10000000-0000-4000-8000-000000000001';
  const now = new Date();
  const posts = new Map([[postId, {
    post_id: postId,
    user_sub: 'alice',
    workspace_id: null,
    platform: 'x',
    body: 'Launch day post ready for pre-approval',
    media_ref: null,
    scheduled_at: now.toISOString(),
    status: 'needs_approval',
    created_at: now.toISOString(),
    updated_at: now.toISOString(),
  }]]);

  return {
    postId,
    async query(sql, params = []) {
      const q = String(sql).replace(/\s+/g, ' ').trim();
      if (/^SELECT scheduled_publish_opt_in/i.test(q)) {
        const row = policies.get(params[0]);
        return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
      }
      if (/^INSERT INTO oshal_switchboard_publish_policy/i.test(q)) {
        const [sub, optIn] = params;
        const ts = new Date().toISOString();
        const next = { user_sub: sub, scheduled_publish_opt_in: optIn === true, armed_at: optIn ? ts : null, disarmed_at: optIn ? null : ts, updated_at: ts };
        policies.set(sub, next);
        return { rows: [next], rowCount: 1 };
      }
      if (/^SELECT post_id, user_sub, body_sha256, platform, approved_at FROM oshal_switchboard_post_approvals/i.test(q)) {
        const ids = new Set(params[0] || []);
        const rows = [...approvals.values()].filter((r) => ids.has(r.post_id));
        return { rows, rowCount: rows.length };
      }
      if (/^INSERT INTO oshal_switchboard_post_approvals/i.test(q)) {
        const [id, sub, hash, platform] = params;
        const row = { post_id: id, user_sub: sub, body_sha256: hash, platform, approved_at: new Date().toISOString() };
        approvals.set(id, row);
        return { rows: [row], rowCount: 1 };
      }
      if (/^SELECT post_id, workspace_id, platform, body, media_ref, scheduled_at, status, created_at, updated_at FROM oshal_switchboard_scheduled_posts WHERE user_sub = \$1 AND post_id = \$2/i.test(q)) {
        const row = posts.get(params[1]);
        return row && row.user_sub === params[0] ? { rows: [row], rowCount: 1 } : { rows: [], rowCount: 0 };
      }
      if (/^SELECT post_id, workspace_id, platform, body/i.test(q)) {
        const rows = [...posts.values()].filter((r) => r.user_sub === params[0]);
        return { rows, rowCount: rows.length };
      }
      if (/^UPDATE oshal_switchboard_scheduled_posts SET status = 'scheduled'/i.test(q)) {
        const row = posts.get(params[1]);
        if (row && row.user_sub === params[0]) { row.status = 'scheduled'; return { rows: [], rowCount: 1 }; }
        return { rows: [], rowCount: 0 };
      }
      return { rows: [], rowCount: 0 };
    },
  };
}

test('Switchboard Calendar scheduled-publish opt-in & pre-approval E2E (1440x900 desktop & 412x915 phone)', async () => {
  const prevEnv = process.env.SWITCHBOARD_PUBLISH_EXECUTOR;
  process.env.SWITCHBOARD_PUBLISH_EXECUTOR = 'true';
  const createCalendarRoutes = loadCalendarRouter();
  const pool = makePool();
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.oidc = { user: { sub: 'alice' } }; next(); });
  app.get('/favicon.ico', (_req, res) => res.status(204).end());
  app.get('/shared/ui/css/:file', (_req, res) => res.type('text/css').send(''));
  app.get('/shared/ui/js/:file', (_req, res) => res.type('application/javascript').send(''));
  app.get('/api/switchboard/workspaces', (_req, res) => res.json({ workspaces: [] }));
  app.use('/api/switchboard/calendar', createCalendarRoutes({ pool, appPackageDir: pkgRoot }));

  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ headless: true });

  try {
    // Desktop 1440x900
    const deskCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await deskCtx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });

    await page.goto(`${baseUrl}/api/switchboard/calendar`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.getElementById('deploySwitchBadge')?.textContent?.includes('Armed'));
    assert.match(await page.locator('#ownerOptInBadge').textContent(), /Off/);

    // Inline confirm-gated arm
    await page.click('#toggleAutoPublishBtn');
    await page.waitForSelector('#autoPublishConfirm.show');
    await page.click('#confirmArmBtn');
    await page.waitForFunction(() => document.getElementById('ownerOptInBadge')?.textContent?.includes('On'));
    assert.equal((await page.locator('#toggleAutoPublishBtn').textContent()).trim(), 'Disarm');

    // Open post modal and pre-approve post
    await page.click(`.post[data-id="${pool.postId}"]`);
    await page.waitForSelector('#approveBtn', { state: 'visible' });
    await page.click('#approveBtn');
    await page.waitForFunction(() => document.getElementById('approvalState')?.textContent?.includes('Pre-approved'));
    await page.click('#cancelBtn');
    await page.waitForSelector('.pill.approved');

    // Instant disarm
    await page.click('#toggleAutoPublishBtn');
    await page.waitForFunction(() => document.getElementById('ownerOptInBadge')?.textContent?.includes('Off'));

    const deskOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(deskOverflow <= 1, `desktop overflow ${deskOverflow}px`);
    assert.deepEqual(errors, [], `desktop errors: ${errors.join('; ')}`);
    await deskCtx.close();

    // Phone 412x915
    const phoneCtx = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });
    const pPage = await phoneCtx.newPage();
    const pErrors = [];
    pPage.on('pageerror', (e) => pErrors.push(`pageerror: ${e.message}`));
    pPage.on('console', (m) => { if (m.type() === 'error') pErrors.push(`console: ${m.text()}`); });

    await pPage.goto(`${baseUrl}/api/switchboard/calendar`, { waitUntil: 'domcontentloaded' });
    await pPage.waitForFunction(() => document.getElementById('deploySwitchBadge')?.textContent?.includes('Armed'));
    await pPage.click('#toggleAutoPublishBtn');
    await pPage.waitForSelector('#autoPublishConfirm.show');

    const toggleBox = await pPage.locator('#toggleAutoPublishBtn').boundingBox();
    const confirmBox = await pPage.locator('#confirmArmBtn').boundingBox();
    assert.ok(toggleBox && toggleBox.height >= 44, `phone #toggleAutoPublishBtn height >= 44px (got ${toggleBox?.height})`);
    assert.ok(confirmBox && confirmBox.height >= 44, `phone #confirmArmBtn height >= 44px (got ${confirmBox?.height})`);

    const phoneOverflow = await pPage.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(phoneOverflow <= 1, `phone overflow ${phoneOverflow}px`);
    assert.deepEqual(pErrors, [], `phone errors: ${pErrors.join('; ')}`);
    await phoneCtx.close();
  } finally {
    await browser.close();
    await new Promise((r) => server.close(r));
    if (prevEnv === undefined) delete process.env.SWITCHBOARD_PUBLISH_EXECUTOR;
    else process.env.SWITCHBOARD_PUBLISH_EXECUTOR = prevEnv;
  }
});
