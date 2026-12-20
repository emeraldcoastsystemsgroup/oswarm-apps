/**
 * -----------------------------------------------------------------------------
 * @module social-drafts-brief-browser.test
 */
'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');

const PKG = path.resolve(__dirname, '..');
const {
  CALLER_OVERRIDE_HEADERS,
  hasOverrideHeader,
  scrubSocialText,
  parseDraftFilters,
  draftsToMarkdown,
} = require(path.join(PKG, 'routes', 'social-drafts-export.js'));

const UUID_1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const UUID_2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const UUID_OTHER = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const FAKE_BEARER = 'Bearer ' + 'replaceWithFixtureJwt12345';
const FAKE_FB = 'EAA' + 'ReplaceWithFixtureGraphToken998877';

function loadToolchain(name) {
  const roots = [
    process.env.STORE_CI_TOOLCHAIN,
    process.env.OSHAL_CORE_ROOT && path.join(process.env.OSHAL_CORE_ROOT, 'node_modules'),
    path.resolve(PKG, '../scripts/toolchain/node_modules'),
  ].filter(Boolean);
  for (const root of roots) {
    const candidate = path.join(root, name);
    if (fs.existsSync(candidate)) return require(candidate);
  }
  return require(name);
}

function loadContentFactory(expressMod) {
  const stubs = {
    express: expressMod,
    '@/shared/logger': { createChildLogger: () => ({ error() {}, info() {}, warn() {}, debug() {} }) },
    '@/features/agent-management': { BotNodeClient: class {}, createRegistryEndpointResolver: () => ({}) },
    '@/app/routes/inline-bot-execution': { executeBotOrInline: async () => ({ response: 'draft' }) },
  };
  const origLoad = Module._load;
  Module._load = function patched(request, parent, isMain) {
    if (Object.prototype.hasOwnProperty.call(stubs, request)) return stubs[request];
    return origLoad.call(this, request, parent, isMain);
  };
  try {
    const file = require.resolve(path.join(PKG, 'routes', 'social-content-routes.js'));
    delete require.cache[file];
    return require(file).createSocialContentRoutes;
  } finally {
    Module._load = origLoad;
  }
}

function makeSeedDrafts() {
  return [
    {
      draft_id: UUID_1,
      user_sub: 'browser-owner',
      topic: 'Hotload architecture',
      take: 'Sub-second cycle',
      draft: `Shipped update with ${FAKE_BEARER} and access_token=replace-with-token.`,
      target: 'linkedin',
      created_at: '2026-12-18T15:00:00.000Z',
    },
    {
      draft_id: UUID_2,
      user_sub: 'browser-owner',
      topic: 'X release brief',
      take: 'Short note',
      draft: `Launch note without leaking ${FAKE_FB} token.`,
      target: 'twitter',
      created_at: '2026-12-17T10:00:00.000Z',
    },
    {
      draft_id: UUID_OTHER,
      user_sub: 'foreign-owner',
      topic: 'Foreign secret',
      take: 'Hidden',
      draft: 'Must never appear to browser-owner.',
      target: 'facebook',
      created_at: '2026-12-18T18:00:00.000Z',
    },
  ];
}

function createPool(rowsRef) {
  return {
    async query(sql, params = []) {
      const s = String(sql).trim();
      if (/FROM social_content_focus/i.test(s)) return { rows: [{ focus: 'systems, agents' }] };
      if (/FROM social_content_settings/i.test(s)) return { rows: [{ email_social_scan: false }] };
      if (/SELECT draft_id, topic, take, draft, target, created_at FROM social_content_drafts/i.test(s)) {
        return { rows: rowsRef().filter((r) => r.user_sub === params[0]) };
      }
      if (/DELETE FROM social_content_drafts WHERE draft_id = \$1 AND user_sub = \$2/i.test(s)) {
        const list = rowsRef();
        const idx = list.findIndex((r) => r.draft_id === params[0] && r.user_sub === params[1]);
        if (idx < 0) return { rows: [] };
        return { rows: [{ draft_id: list.splice(idx, 1)[0].draft_id }] };
      }
      return { rows: [] };
    },
  };
}

let browser;
let server;
let origin;
let rows;
let authedSub = 'browser-owner';

before(async () => {
  const express = loadToolchain('express');
  const { chromium } = loadToolchain('playwright');
  const createSocialContentRoutes = loadContentFactory(express);
  rows = makeSeedDrafts();
  const app = express();
  app.use(express.json());
  app.get('/favicon.ico', (_req, res) => res.status(204).end());
  app.get('/shared/ui/css/:file', (_req, res) => res.type('text/css').send(''));
  app.get('/shared/ui/js/:file', (_req, res) => res.type('application/javascript').send(''));
  app.get('/api/social/workspace', (_req, res) => res.sendFile(path.join(PKG, 'tools', 'social-workspace.html')));
  app.get('/api/social/profiles', (_req, res) => res.json({ profiles: { linkedin: { name: 'Demo Owner' } } }));
  app.get('/api/social/content/topics', (_req, res) => res.json({ cards: [] }));
  app.use('/api/social/content', (req, _res, next) => {
    req.oidc = authedSub ? { isAuthenticated: () => true, user: { sub: authedSub } } : undefined;
    next();
  }, createSocialContentRoutes({ pool: createPool(() => rows) }));
  server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ headless: true });
});

after(async () => {
  await browser?.close();
  if (server) await new Promise((resolve) => server.close(resolve));
});

test('scrubSocialText, strict query allowlist, override-header detection, and draftsToMarkdown work deterministically', () => {
  assert.equal(CALLER_OVERRIDE_HEADERS.length, 7);
  for (const h of CALLER_OVERRIDE_HEADERS) {
    assert.equal(hasOverrideHeader({ [h]: 'spoof-user' }), true);
  }
  assert.equal(hasOverrideHeader({ accept: 'application/json' }), false);
  assert.throws(() => parseDraftFilters({ owner: 'bob' }), /unsupported_query_param/);
  assert.throws(() => parseDraftFilters({ userSub: 'bob' }), /unsupported_query_param/);

  const scrubbed = scrubSocialText(`${FAKE_BEARER} api_key=replace-key ${FAKE_FB}`);
  assert.doesNotMatch(scrubbed, /replaceWithFixture|replace-key/);
  assert.match(scrubbed, /\[redacted\]/);

  const owned = makeSeedDrafts().filter((r) => r.user_sub === 'browser-owner');
  const md = draftsToMarkdown(owned, [owned[0]], { target: 'linkedin', q: '' }, '2026-12-19T12:00:00.000Z');
  assert.match(md, /^# Social Saved Drafts Brief\n/);
  assert.match(md, /Total saved: 2 \(LinkedIn: 1, X: 1, Facebook: 0, Unassigned: 0\)/);
  assert.match(md, /## 1\. Hotload architecture/);
  assert.doesNotMatch(md, /replaceWithFixture|replace-with-token|browser-owner/);
});

test('compiled /drafts/export.md and sibling routes refuse unauth, all 7 override headers, and unknown queries, and bind in authorization.yaml <= 256', async () => {
  rows = makeSeedDrafts();
  authedSub = null;
  const unauth = await fetch(`${origin}/api/social/content/drafts/export.md`);
  assert.equal(unauth.status, 401);
  authedSub = 'browser-owner';

  for (const h of CALLER_OVERRIDE_HEADERS) {
    const rMd = await fetch(`${origin}/api/social/content/drafts/export.md`, { headers: { [h]: 'other' } });
    assert.equal(rMd.status, 400, `export.md refuses ${h}`);
    assert.equal((await rMd.json()).error, 'caller_override_refused');
    const rDel = await fetch(`${origin}/api/social/content/drafts/${UUID_1}`, { method: 'DELETE', headers: { [h]: 'other' } });
    assert.equal(rDel.status, 400, `DELETE refuses ${h}`);
  }

  for (const url of [
    '/api/social/content/drafts/summary?owner=other',
    '/api/social/content/drafts/export.csv?userSub=other',
    '/api/social/content/drafts/export.json?extra=1',
    '/api/social/content/drafts/export.md?owner=other',
  ]) {
    const badQ = await fetch(`${origin}${url}`);
    assert.equal(badQ.status, 400, `${url} refuses unknown query`);
    assert.equal((await badQ.json()).error, 'unsupported_query_param');
  }

  const mdGet = await fetch(`${origin}/api/social/content/drafts/export.md?target=linkedin`);
  assert.equal(mdGet.status, 200);
  assert.equal(mdGet.headers.get('cache-control'), 'private, no-store');
  assert.equal(mdGet.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(mdGet.headers.get('content-disposition'), 'attachment; filename="social-saved-drafts.md"');
  const mdText = await mdGet.text();
  assert.match(mdText, /Hotload architecture/);
  assert.doesNotMatch(mdText, /replaceWithFixture|replace-with-token|Foreign secret|browser-owner/);

  const mdHead = await fetch(`${origin}/api/social/content/drafts/export.md?target=linkedin`, { method: 'HEAD' });
  assert.equal(mdHead.status, 200);
  assert.equal(mdHead.headers.get('cache-control'), 'private, no-store');
  assert.equal(mdHead.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(mdHead.headers.get('content-disposition'), 'attachment; filename="social-saved-drafts.md"');

  const authz = fs.readFileSync(path.join(PKG, 'authorization.yaml'), 'utf8');
  assert.match(authz, /method: GET, path: \/api\/social\/content\/drafts\/export\.md, allOf: \[app\.open\]/);
  assert.match(authz, /method: HEAD, path: \/api\/social\/content\/drafts\/export\.md, allOf: \[app\.open\]/);
  const count = (authz.match(/method:\s*(GET|HEAD|POST|PUT|PATCH|DELETE)/g) || []).length;
  assert.ok(count <= 256, `authorization.yaml bindings.http (${count}) <= 256`);
});

async function assertTouchMetrics(page, label) {
  const metrics = await page.evaluate(() => {
    const sels = ['#savedNetFilter', '#savedSearch', '#exportDraftsCsv', '#exportDraftsJson', '#exportDraftsMd'];
    const heights = {};
    for (const s of sels) heights[s] = Math.round(document.querySelector(s).getBoundingClientRect().height);
    const chipHeights = Array.from(document.querySelectorAll('#savedDraftsNetworkChips .saved-chip'))
      .map((el) => Math.round(el.getBoundingClientRect().height));
    return {
      overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
      heights,
      chipHeights,
    };
  });
  assert.equal(metrics.overflowX, false, `zero horizontal overflow at ${label}`);
  for (const [sel, h] of Object.entries(metrics.heights)) assert.ok(h >= 44, `${label} ${sel} >= 44px (${h})`);
  for (const h of metrics.chipHeights) assert.ok(h >= 44, `${label} chip height >= 44px (${h})`);
}

async function runViewportCheck(label, viewport, isMobile) {
  rows = makeSeedDrafts();
  authedSub = 'browser-owner';
  const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
  const page = await context.newPage();
  const errors = [];
  const failedReqs = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  page.on('response', (res) => { if (res.status() >= 400) failedReqs.push(`${res.status()} ${res.url()}`); });
  try {
    await page.goto(`${origin}/api/social/workspace?view=saved`, { waitUntil: 'load' });
    await page.locator('#savedDraftsNetworkChips .saved-chip').first().waitFor({ state: 'visible', timeout: 10000 });
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'skipWorkspace');

    const xChip = page.locator('#savedDraftsNetworkChips .saved-chip[data-target="twitter"]');
    await xChip.click();
    assert.equal(await xChip.getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('#savedNetFilter').inputValue(), 'twitter');
    await page.waitForFunction(() => document.querySelectorAll('#saved .saved').length === 1);

    const mdHref = await page.locator('#exportDraftsMd').getAttribute('href');
    assert.equal(mdHref, '/api/social/content/drafts/export.md?target=twitter');
    const mdRes = await context.request.get(`${origin}${mdHref}`);
    assert.equal(mdRes.status(), 200);
    assert.equal(mdRes.headers()['cache-control'], 'private, no-store');
    assert.equal(mdRes.headers()['x-content-type-options'], 'nosniff');
    assert.equal(mdRes.headers()['content-disposition'], 'attachment; filename="social-saved-drafts.md"');
    const body = await mdRes.text();
    assert.match(body, /X release brief/);
    assert.doesNotMatch(body, /replaceWithFixture|Foreign secret|browser-owner/);
    assert.equal((await context.request.head(`${origin}${mdHref}`)).status(), 200);

    await assertTouchMetrics(page, label);
    assert.deepEqual(failedReqs, [], `zero failed responses: ${failedReqs.join('; ')}`);
    assert.deepEqual(errors, [], `zero console/page errors: ${errors.join('; ')}`);
  } finally {
    await context.close();
  }
}

test('desktop 1440x900: Social Saved drafts network chips, keyboard skip link, and Brief (.md) export work cleanly', () => (
  runViewportCheck('desktop 1440x900', { width: 1440, height: 900 }, false)
));

test('phone 412x915: Social Saved drafts network chips, keyboard skip link, and Brief (.md) export work with >= 44px controls', () => (
  runViewportCheck('phone 412x915', { width: 412, height: 915 }, true)
));
