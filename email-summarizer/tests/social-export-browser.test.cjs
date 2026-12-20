'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const Module = require('node:module');
const path = require('node:path');

const PKG = path.resolve(__dirname, '..');

function loadFromToolchain(pkgName) {
  const roots = [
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

function makeDb() {
  const futureIso = new Date(Date.now() + 7200e3).toISOString();
  const posts = [
    {
      post_id: 'post_launch', user_sub: 'e2e-owner', status: 'scheduled',
      body: '=HYPERLINK("https://example.invalid") Launch Queue Update',
      variants: '{}', channels: '["x","slack"]', media_url: '', event_id: '',
      scheduled_at: futureIso, sent_at: null, outcomes: '{}',
      created_at: '2026-12-18T10:00:00Z', updated_at: '2026-12-19T08:00:00Z',
    },
    {
      post_id: 'post_recap', user_sub: 'e2e-owner', status: 'scheduled',
      body: 'Weekly engineering recap for partners',
      variants: '{}', channels: '["x"]', media_url: '', event_id: '',
      scheduled_at: futureIso, sent_at: null, outcomes: '{}',
      created_at: '2026-12-18T11:00:00Z', updated_at: '2026-12-19T08:30:00Z',
    },
    {
      post_id: 'post_other', user_sub: 'other-owner', status: 'scheduled',
      body: 'Private Other Owner Launch Note',
      variants: '{}', channels: '["x"]', media_url: '', event_id: '',
      scheduled_at: futureIso, sent_at: null, outcomes: '{}',
      created_at: '2026-12-18T12:00:00Z', updated_at: '2026-12-19T09:00:00Z',
    },
  ];
  return {
    async query(sql, params = []) {
      const s = String(sql).replace(/\s+/g, ' ').trim();
      if (/FROM oshal_email_social_posts/i.test(s)) {
        const sub = params[0];
        let rows = posts.filter((r) => r.user_sub === sub);
        if (s.includes('status = $3') && params[2]) rows = rows.filter((r) => r.status === params[2]);
        return { rows, rowCount: rows.length };
      }
      if (/FROM oshal_email_social_settings/i.test(s)) {
        return { rows: [{ plan: '{"days":[1,2,3,4,5],"times":["09:00"]}', slack_channel: 'C1', slack_label: '#general', timezone: 'UTC' }], rowCount: 1 };
      }
      if (/FROM oshal_email_social_events/i.test(s)) return { rows: [], rowCount: 0 };
      return { rows: [], rowCount: 0 };
    },
  };
}

function loadCreateSocialDeskRoutes() {
  const stubs = {
    express,
    '@/shared/logger': { createChildLogger: () => ({ info() {}, warn() {}, error() {}, debug() {} }) },
  };
  const origLoad = Module._load;
  const deskPath = path.join(PKG, 'routes', 'social-desk.js');
  Module._load = function patched(req, parent, isMain) {
    if (Object.prototype.hasOwnProperty.call(stubs, req)) return stubs[req];
    return origLoad.call(this, req, parent, isMain);
  };
  try {
    delete require.cache[require.resolve(deskPath)];
    return require(deskPath).createSocialDeskRoutes;
  } finally {
    Module._load = origLoad;
  }
}

let server;
let baseUrl;
let browser;

before(async () => {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const sub = req.headers['x-test-sub'] || parseCookie(req.headers.cookie, 'es_test_sub');
    if (sub) req.oidc = { user: { sub: String(sub) } };
    next();
  });
  app.get('/shared/ui/css/:f', (_req, res) => res.type('text/css').send(''));
  app.get('/shared/ui/js/surface-theme.js', (_req, res) => res.type('application/javascript').send(''));
  app.get('/api/v1/agent/schedules', (_req, res) => res.json({ schedules: [] }));
  app.get('/api/connect/list', (_req, res) => res.json({ providers: [{ id: 'twitter', configured: true }, { id: 'slack', configured: true }] }));
  const createSocialDeskRoutes = loadCreateSocialDeskRoutes();
  const ctx = {
    pool: makeDb(),
    appPackageDir: PKG,
    intent: async (op) => (op === 'connectors.metadata'
      ? { connections: [{ provider: 'twitter', revoked: false }, { provider: 'slack', revoked: false }] }
      : null),
  };
  app.use('/api/email-social', createSocialDeskRoutes(ctx));
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ headless: true });
});

after(async () => {
  if (browser) await browser.close();
  if (server) await new Promise((resolve) => server.close(resolve));
});

async function runViewportCheck(viewport, isMobile) {
  const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile, acceptDownloads: true });
  await context.addCookies([{ name: 'es_test_sub', value: 'e2e-owner', url: baseUrl }]);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  try {
    await page.goto(`${baseUrl}/api/email-social/`, { waitUntil: 'networkidle' });
    await page.waitForSelector('#deskFilterQ');
    assert.equal(await page.locator('a.skip-link').count(), 1);
    assert.equal(await page.locator('.post').count(), 2, 'initial queue shows both caller posts');
    assert.equal(await page.locator('#deskClearFilter').isDisabled(), true);
    assert.match(await page.locator('#deskSummaryChips').innerText(), /X: 2/);

    // Filter by channel Slack -> narrows to 1 post and updates both CSV & JSON links.
    await page.selectOption('#deskFilterChannel', 'slack');
    assert.equal(await page.locator('.post').count(), 1, 'channel filter narrows visible posts to 1');
    assert.equal(await page.locator('#deskClearFilter').isDisabled(), false);
    assert.match(await page.getAttribute('#exportPostsJson', 'href'), /channel=slack/);

    await page.fill('#deskFilterQ', 'Launch');
    assert.equal(await page.locator('.post').count(), 1, 'live search narrows visible posts to 1');
    assert.match(await page.locator('#deskSummary').innerText(), /1 of 2 posts/);
    const href = await page.getAttribute('#exportPostsCsv', 'href');
    const jsonHref = await page.getAttribute('#exportPostsJson', 'href');
    assert.ok(href.includes('format=csv') && href.includes('status=queue') && href.includes('channel=slack') && href.includes('q=Launch'), `synced href: ${href}`);
    assert.ok(jsonHref.includes('format=json') && jsonHref.includes('channel=slack') && jsonHref.includes('q=Launch'), `synced json href: ${jsonHref}`);

    const [jsonResp, jsonHead] = await Promise.all([
      context.request.get(`${baseUrl}${jsonHref}`),
      context.request.head(`${baseUrl}${jsonHref}`),
    ]);
    assert.equal(jsonResp.status(), 200);
    assert.equal(jsonResp.headers()['x-export-count'], '1');
    assert.equal(JSON.parse(await jsonResp.text()).schema, 'oshal.email-social.posts.v1');
    assert.equal(jsonHead.status(), 200);
    assert.equal(jsonHead.headers()['x-export-count'], '1');

    if (isMobile) {
      const heights = await page.evaluate(() => ({
        search: Math.round(document.getElementById('deskFilterQ').getBoundingClientRect().height),
        channel: Math.round(document.getElementById('deskFilterChannel').getBoundingClientRect().height),
        clear: Math.round(document.getElementById('deskClearFilter').getBoundingClientRect().height),
        csv: Math.round(document.getElementById('exportPostsCsv').getBoundingClientRect().height),
        json: Math.round(document.getElementById('exportPostsJson').getBoundingClientRect().height),
      }));
      assert.ok(heights.search >= 44 && heights.channel >= 44 && heights.clear >= 44 && heights.csv >= 44 && heights.json >= 44, `phone taps >= 44px: ${JSON.stringify(heights)}`);
    }
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.click('#exportPostsCsv'),
    ]);
    assert.equal(download.suggestedFilename(), 'social-posts.csv');
    const csv = fs.readFileSync(await download.path(), 'utf8');
    assert.ok(csv.includes("'=HYPERLINK("), 'downloaded CSV neutralizes spreadsheet formula');
    assert.ok(!csv.includes('Weekly engineering recap'), 'downloaded CSV respects search filter');
    assert.ok(!csv.includes('Private Other Owner'), 'downloaded CSV enforces owner isolation');

    // Escape in #deskFilterQ clears both search and channel filter.
    await page.focus('#deskFilterQ');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#deskFilterQ').inputValue(), '');
    assert.equal(await page.locator('#deskFilterChannel').inputValue(), '');
    assert.equal(await page.locator('#deskClearFilter').isDisabled(), true);
    assert.equal(await page.locator('.post').count(), 2);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
    assert.equal(overflow, false, 'zero horizontal overflow');
    assert.deepEqual(errors, [], `zero console/page errors: ${errors.join('; ')}`);
  } finally {
    await context.close();
  }
}

test('desktop 1440x900: Social desk filters Queue posts and downloads formula-safe CSV', async () => {
  await runViewportCheck({ width: 1440, height: 900 }, false);
});

test('phone 412x915: Social desk filter and export controls meet >= 44px with zero overflow and native download', async () => {
  await runViewportCheck({ width: 412, height: 915 }, true);
});
