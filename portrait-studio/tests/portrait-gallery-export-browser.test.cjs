/**
 * -----------------------------------------------------------------------------
 * @module portrait-gallery-export-browser.test
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const fs = require('node:fs');
const Module = require('node:module');
const { createRequire } = require('node:module');

const PKG = path.resolve(__dirname, '..');
const exportLib = require('../routes/portrait-export.js');

/** Resolve Express and Playwright from STORE_CI_TOOLCHAIN or the repo toolchain directory. */
function loadToolchain() {
  const candidates = [];
  if (process.env.STORE_CI_TOOLCHAIN) {
    const raw = path.resolve(process.env.STORE_CI_TOOLCHAIN);
    candidates.push(path.join(raw, 'node_modules'), raw);
  }
  candidates.push(path.join(PKG, '..', 'scripts', 'toolchain', 'node_modules'));
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'express')) && fs.existsSync(path.join(dir, 'playwright'))) {
      const req = createRequire(path.join(dir, 'index.js'));
      return { express: req('express'), playwright: req('playwright') };
    }
  }
  return null;
}

const SAMPLE_ROWS = [
  {
    portrait_id: '11111111-1111-4111-8111-111111111111',
    user_sub: 'owner-a',
    owner_issuer: 'https://idp.example',
    title: '=CMD Executive, Headshot',
    mode: 'professional',
    style: 'executive',
    status: 'done',
    subjects: 1,
    model: 'native:flux',
    cost_usd: '0.0450',
    has_source: true,
    output_path: '/var/private/secret-owner-a.png',
    created_at: '2026-12-19T11:00:00.000Z',
    updated_at: '2026-12-19T11:01:00.000Z',
  },
  {
    portrait_id: '22222222-2222-4222-8222-222222222222',
    user_sub: 'owner-a',
    owner_issuer: 'https://idp.example',
    title: '+Astronaut Dog',
    mode: 'character',
    style: 'astronaut',
    status: 'done',
    subjects: 1,
    model: 'native:flux',
    cost_usd: null,
    has_source: true,
    output_path: '/var/private/secret-dog.png',
    created_at: '2026-12-18T10:00:00.000Z',
    updated_at: '2026-12-18T10:01:00.000Z',
  },
  {
    portrait_id: '33333333-3333-4333-8333-333333333333',
    user_sub: 'owner-a',
    owner_issuer: 'https://idp.example',
    title: 'Pirate Crew',
    mode: 'group',
    style: 'pirates',
    status: 'failed',
    error: 'Model timed out',
    subjects: 4,
    model: null,
    cost_usd: null,
    has_source: true,
    created_at: '2026-12-17T09:00:00.000Z',
    updated_at: '2026-12-17T09:01:00.000Z',
  },
  {
    portrait_id: '44444444-4444-4444-8444-444444444444',
    user_sub: 'owner-b',
    owner_issuer: 'https://idp.example',
    title: 'Foreign Owner Portrait',
    mode: 'professional',
    style: 'executive',
    status: 'done',
    subjects: 1,
    model: 'native:flux',
    cost_usd: '0.0900',
    has_source: true,
    created_at: '2026-12-19T12:00:00.000Z',
    updated_at: '2026-12-19T12:01:00.000Z',
  },
];

test('portrait-export unit: formula neutralization, query validation, honest cost summary, and path-free exports', () => {
  assert.equal(exportLib.csvCell('=SUM(A1)'), "'=SUM(A1)");
  assert.equal(exportLib.csvCell('=CMD, A'), `"'=CMD, A"`);
  assert.equal(exportLib.csvCell('  =SUM(A1)'), "'  =SUM(A1)");
  assert.equal(exportLib.csvCell('\t+CMD'), "'\t+CMD");

  assert.deepEqual(exportLib.parsePortraitExportFilter({ mode: 'Character', status: 'Done', sort: 'Title', q: 'astro' }), {
    ok: true, mode: 'character', status: 'done', sort: 'title', q: 'astro',
  });
  assert.equal(exportLib.parsePortraitExportFilter({ userSub: 'owner-b' }).ok, false);
  assert.equal(exportLib.parsePortraitExportFilter({ mode: 'invalid' }).ok, false);
  assert.equal(exportLib.parsePortraitExportFilter({ mode: ['character'] }).ok, false);
  assert.equal(exportLib.parsePortraitExportFilter({ status: 'unknown' }).ok, false);
  assert.equal(exportLib.parsePortraitExportFilter({ status: ['done'] }).ok, false);
  assert.equal(exportLib.parsePortraitExportFilter({ sort: 'random' }).ok, false);
  assert.equal(exportLib.parsePortraitExportFilter({ sort: ['title'] }).ok, false);
  assert.equal(exportLib.parsePortraitExportFilter({ q: ['astro'] }).ok, false);
  assert.equal(exportLib.parsePortraitExportFilter({ q: 'a'.repeat(121) }).ok, false);

  const tied = [
    { portrait_id: 'b-id', title: 'Same', mode: 'professional', style: 's', status: 'done', subjects: 1, cost_usd: '0.05', created_at: '2026-12-19T00:00:00Z' },
    { portrait_id: 'a-id', title: 'Same', mode: 'professional', style: 's', status: 'done', subjects: 1, cost_usd: '0.05', created_at: '2026-12-19T00:00:00Z' },
  ];
  assert.deepEqual(exportLib.sortPortraits(tied, 'newest').map((r) => r.portrait_id), ['a-id', 'b-id']);
  assert.deepEqual(exportLib.sortPortraits(tied, 'title').map((r) => r.portrait_id), ['a-id', 'b-id']);
  assert.deepEqual(exportLib.sortPortraits(tied, 'cost_desc').map((r) => r.portrait_id), ['a-id', 'b-id']);

  const ownerA = SAMPLE_ROWS.filter((r) => r.user_sub === 'owner-a');
  const summary = exportLib.summarizePortraits(ownerA);
  assert.deepEqual(summary, {
    total: 3, done: 2, failed: 1, pending: 0,
    byMode: { professional: 1, character: 1, group: 1 },
    knownCostCount: 1, totalCostUsd: 0.045,
  });
  assert.deepEqual(exportLib.sortPortraits(ownerA, 'oldest').map((r) => r.portrait_id), [ownerA[2].portrait_id, ownerA[1].portrait_id, ownerA[0].portrait_id]);
  assert.deepEqual(exportLib.sortPortraits(ownerA, 'cost_desc').map((r) => r.portrait_id), [ownerA[0].portrait_id, ownerA[1].portrait_id, ownerA[2].portrait_id]);

  const csv = exportLib.portraitsToCsv(ownerA);
  const lines = csv.trimEnd().split('\r\n');
  assert.equal(lines[0], 'Created At,Title,Mode,Style,Status,Subjects,Model,Cost USD,Image Path');
  assert.match(lines[1], /^2026-12-19T11:00:00\.000Z,"'=CMD Executive, Headshot",professional,executive,done,1,native:flux,0\.0450,\/api\/portrait-studio\/portraits\/11111111/);
  assert.match(lines[2], /^2026-12-18T10:00:00\.000Z,'\+Astronaut Dog,character,astronaut,done,1,native:flux,,\/api\/portrait-studio\/portraits\/22222222/);
  assert.equal(csv.includes('/var/private'), false);

  const json = exportLib.buildPortraitsJsonExport(ownerA, { mode: '', status: '', q: '' }, '2026-12-19T13:00:00.000Z');
  const text = JSON.stringify(json);
  assert.equal(text.includes('/var/private'), false);
  assert.equal(text.includes('owner-a'), false);
  assert.equal(json.portraits[2].imageUrl, null);
});

/** Mount the real compiled Portrait Studio router on an in-process Express server with explicit authz seam. */
async function startPortraitServer(express) {
  let activeSub = 'owner-a';
  let activeIssuer = 'https://idp.example';
  let allowRead = true;
  let queryCount = 0;

  const stubs = {
    express,
    multer: Object.assign(() => ({ single: () => (_req, _res, next) => next() }), { memoryStorage: () => ({}) }),
    sharp: () => ({}),
    '@/shared/logger': { createChildLogger: () => ({ error() {}, info() {}, warn() {}, debug() {} }) },
    '@/features/video-generation': {
      resolveStoryboardImageProvider: async () => ({ id: 'stub', available: async () => false }),
      recordStoryboardImageCost: async () => {},
    },
  };
  const routePath = path.join(PKG, 'routes', 'portrait-studio-routes.js');
  for (const modName of ['portrait-studio-routes.js', 'portrait-authorization.js', 'portrait-parity.js', 'portrait-export.js']) {
    delete require.cache[path.join(PKG, 'routes', modName)];
  }
  const origLoad = Module._load;
  Module._load = function (request, ...rest) {
    if (Object.prototype.hasOwnProperty.call(stubs, request)) return stubs[request];
    return origLoad.call(this, request, ...rest);
  };
  let createPortraitStudioRoutes;
  try {
    ({ createPortraitStudioRoutes } = require(routePath));
  } finally {
    Module._load = origLoad;
  }

  const pool = {
    async query(sql, params = []) {
      const s = String(sql).replace(/\s+/g, ' ').trim();
      if (/^SELECT portrait_id, title, mode/.test(s)) {
        queryCount += 1;
        return { rows: SAMPLE_ROWS.filter((r) => r.user_sub === params[0] && r.owner_issuer === params[1]) };
      }
      return { rows: [] };
    },
  };
  const ctx = {
    appPackageDir: PKG,
    pool,
    authorization: {
      registerResource() {},
      currentActor: () => (activeSub ? { isActive: true, sub: activeSub, issuer: activeIssuer } : null),
      authorize: async ({ permission }) => ({
        allowed: Boolean(activeSub) && (permission === 'portrait.view' || (permission === 'portrait.read' && allowRead)),
        reason: allowRead ? 'allowed' : 'portrait_permission_denied',
      }),
    },
  };
  const router = createPortraitStudioRoutes(ctx);
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    activeSub = req.headers['x-test-anon'] === '1' ? '' : String(req.headers['x-test-sub'] || 'owner-a');
    activeIssuer = String(req.headers['x-test-issuer'] || 'https://idp.example');
    allowRead = req.headers['x-test-deny-read'] !== '1';
    next();
  });
  app.get('/favicon.ico', (_req, res) => res.status(204).end());
  const platform = process.env.OSHAL_KERNEL_PLATFORM || process.env.OSHAL_PLATFORM_ROOT || '';
  if (platform && fs.existsSync(path.join(platform, 'src/shared/ui'))) {
    app.use('/shared/ui', express.static(path.join(platform, 'src/shared/ui')));
    app.use('/cockpit/css/themes', express.static(path.join(platform, 'src/pages/cockpit/css/themes')));
  } else {
    app.get('/shared/ui/css/surface-themes.css', (_req, res) => res.type('text/css').send(''));
    app.get('/shared/ui/css/surface-glass.css', (_req, res) => res.type('text/css').send(''));
    app.get('/shared/ui/css/app-view.css', (_req, res) => res.type('text/css').send(''));
    app.get('/shared/ui/css/editor-foundation.css', (_req, res) => res.type('text/css').send(''));
    app.get('/shared/ui/css/pro-suite.css', (_req, res) => res.type('text/css').send(''));
    app.get('/shared/ui/js/surface-theme.js', (_req, res) => res.type('application/javascript').send(''));
    app.get('/shared/ui/js/app-view.js', (_req, res) => res.type('application/javascript').send('window.AppView={boot(){},active(){return null;}};'));
    app.get('/shared/ui/js/editor-foundation.js', (_req, res) => res.type('application/javascript').send('export function createEditorFoundation(){return{refresh(){},showPanel(){},hasPending(){return false;}};}'));
    app.get('/shared/ui/js/editor-assistant.js', (_req, res) => res.type('application/javascript').send('export async function createRegisteredEditorAssistant(){const el=document.createElement("div");return{element:el,refresh(){}};}'));
    app.get('/shared/ui/js/document-handoff.js', (_req, res) => res.type('application/javascript').send('export function registerDocumentSession(){}'));
    app.get('/shared/ui/js/jarvis-chat-frame.js', (_req, res) => res.type('application/javascript').send(''));
  }
  app.get('/api/artifacts/picker.js', (_req, res) => res.type('application/javascript').send('window.oshalPickArtifact=async()=>null;'));
  app.get('/api/artifacts/send-to.js', (_req, res) => res.type('application/javascript').send('window.oshalSendTo=()=>{};'));
  app.get('/api/create/brand-kit', (_req, res) => res.json({}));
  app.get('/api/portrait-studio/source-projects', (_req, res) => res.json({ projects: [] }));
  app.get('/api/portrait-studio/portraits/:id/image', (_req, res) => {
    const png1x1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
    res.type('image/png').send(png1x1);
  });
  app.use('/api/portrait-studio', router);
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { server, baseUrl: `http://127.0.0.1:${server.address().port}`, queries: () => queryCount };
}

test('compiled Portrait Studio gallery export routes enforce auth, pre-read permission guard, issuer/sub isolation, and attachments', async (t) => {
  const tc = loadToolchain();
  if (!tc) { t.skip('Express toolchain not installed'); return; }
  const { server, baseUrl, queries } = await startPortraitServer(tc.express);
  t.after(async () => { server.closeAllConnections?.(); await new Promise((r) => server.close(r)); });

  const anonRes = await fetch(`${baseUrl}/api/portrait-studio/gallery/export.csv`, { headers: { 'x-test-anon': '1' } });
  assert.equal(anonRes.status, 401);
  assert.equal(anonRes.headers.get('cache-control'), 'private, no-store');
  assert.equal(anonRes.headers.get('x-content-type-options'), 'nosniff');

  const beforeDenied = queries();
  const deniedRes = await fetch(`${baseUrl}/api/portrait-studio/gallery/export.csv`, { headers: { 'x-test-deny-read': '1' } });
  assert.equal(deniedRes.status, 403);
  assert.equal(deniedRes.headers.get('cache-control'), 'private, no-store');
  assert.equal(deniedRes.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(queries(), beforeDenied, 'pre-read permission denial must execute zero SQL queries');

  const badQuery = await fetch(`${baseUrl}/api/portrait-studio/gallery/export.json?userSub=owner-b`);
  assert.equal(badQuery.status, 400);
  assert.equal(badQuery.headers.get('cache-control'), 'private, no-store');
  assert.equal(badQuery.headers.get('x-content-type-options'), 'nosniff');

  const csvRes = await fetch(`${baseUrl}/api/portrait-studio/gallery/export.csv?mode=professional&status=done`);
  assert.equal(csvRes.status, 200);
  assert.equal(csvRes.headers.get('content-disposition'), 'attachment; filename="portrait-gallery.csv"');
  assert.equal(csvRes.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(csvRes.headers.get('cache-control'), 'private, no-store');
  const csvBody = await csvRes.text();
  assert.match(csvBody, /"'=CMD Executive, Headshot",professional,executive,done,1,native:flux,0\.0450/);
  assert.doesNotMatch(csvBody, /Foreign Owner Portrait/);
  assert.doesNotMatch(csvBody, /Astronaut Dog/);

  const jsonRes = await fetch(`${baseUrl}/api/portrait-studio/gallery/export.json?sort=oldest`);
  assert.equal(jsonRes.status, 200);
  assert.equal(jsonRes.headers.get('content-disposition'), 'attachment; filename="portrait-gallery.json"');
  const parsed = JSON.parse(await jsonRes.text());
  assert.equal(parsed.summary.total, 3);
  assert.equal(parsed.summary.done, 2);
  assert.equal(parsed.summary.failed, 1);
  assert.deepEqual(parsed.summary.byMode, { professional: 1, character: 1, group: 1 });
  assert.equal(parsed.portraits[0].title, 'Pirate Crew');
  assert.equal(JSON.stringify(parsed).includes('Foreign Owner Portrait'), false);
  assert.equal(JSON.stringify(parsed).includes('/var/private'), false);

  const sumRes = await fetch(`${baseUrl}/api/portrait-studio/gallery/summary?mode=professional`);
  assert.equal(sumRes.status, 200);
  assert.equal(sumRes.headers.get('cache-control'), 'private, no-store');
  assert.equal(sumRes.headers.get('x-content-type-options'), 'nosniff');
  const sumBody = await sumRes.json();
  assert.equal(sumBody.count, 1);
  assert.equal(sumBody.allSummary.total, 3);
  assert.equal(sumBody.summary.totalCostUsd, 0.045);

  for (const p of ['/gallery/summary', '/gallery/export.csv', '/gallery/export.json']) {
    const getRes = await fetch(`${baseUrl}/api/portrait-studio${p}`);
    const getBytes = Buffer.byteLength(await getRes.text(), 'utf8');
    const headRes = await fetch(`${baseUrl}/api/portrait-studio${p}`, { method: 'HEAD' });
    assert.equal(headRes.status, 200, `HEAD ${p}`);
    assert.equal(headRes.headers.get('cache-control'), 'private, no-store');
    assert.equal(headRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(await headRes.text(), '', `HEAD ${p} empty body`);
    const headLen = Number(headRes.headers.get('content-length'));
    assert.ok(Number.isFinite(headLen) && headLen > 0, `HEAD ${p} Content-Length positive`);
    if (p !== '/gallery/export.json') assert.equal(headLen, getBytes, `HEAD ${p} Content-Length matches GET`);
  }

  const authzText = fs.readFileSync(path.join(PKG, 'authorization.yaml'), 'utf8');
  for (const p of ['/gallery/summary', '/gallery/export.csv', '/gallery/export.json']) {
    assert.match(authzText, new RegExp(`method: GET, path: ${p.replace('.', '\\.')}`));
    assert.match(authzText, new RegExp(`method: HEAD, path: ${p.replace('.', '\\.')}`));
  }
  const httpCount = (authzText.match(/method:\s*(GET|HEAD|POST|PUT|PATCH|DELETE)/g) || []).length;
  assert.ok(httpCount <= 256, `portrait-studio bindings.http (${httpCount}) <= 256`);
});

for (const vp of [
  { name: '1440x900', width: 1440, height: 900, hasTouch: false },
  { name: '412x915', width: 412, height: 915, hasTouch: true },
]) {
  test(`${vp.name}: Portrait Studio gallery search, mode/status filter, and native CSV/JSON exports work cleanly`, async (t) => {
    const tc = loadToolchain();
    if (!tc) { t.skip('Playwright/Express toolchain not installed'); return; }
    const { server, baseUrl } = await startPortraitServer(tc.express);
    const browser = await tc.playwright.chromium.launch({ headless: true });
    t.after(async () => {
      await browser.close().catch(() => {});
      server.closeAllConnections?.();
      await new Promise((r) => server.close(r));
    });

    const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, hasTouch: vp.hasTouch });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`); });

    await page.goto(`${baseUrl}/api/portrait-studio/app`, { waitUntil: 'networkidle' });
    await page.waitForSelector('#galleryToolsWrap:not([hidden])');
    await page.waitForFunction(() => document.querySelectorAll('#galleryGrid .g-item:not([hidden])').length === 3);
    assert.match(await page.locator('#gallerySummary').innerText(), /3 portraits · 2 ready · 1 failed/);
    const chipTexts = await page.locator('#gallerySummaryChips .gal-chip').allInnerTexts();
    assert.equal(chipTexts.length, 4);
    assert.equal(chipTexts[0], '3/3 shown');
    assert.equal(chipTexts[1], '2 ready');
    assert.equal(chipTexts[2], '1 failed');
    assert.equal(chipTexts[3], '3 modes');

    // Filter by mode + status + sort + keyword and verify native attachment links follow.
    await page.selectOption('#gallerySort', 'oldest');
    const firstOldest = await page.locator('#galleryGrid .g-item').first().getAttribute('data-portrait-title');
    assert.equal(firstOldest, 'Pirate Crew');
    await page.selectOption('#galleryModeFilter', 'character');
    await page.selectOption('#galleryStatusFilter', 'done');
    await page.fill('#gallerySearch', 'Astronaut');
    assert.equal(await page.locator('#galleryGrid .g-item:not([hidden])').count(), 1);
    assert.match(await page.locator('#gallerySummary').innerText(), /Showing 1 of 3 portraits · 1 ready/);

    const csvHref = await page.getAttribute('#galleryExportCsv', 'href');
    const jsonHref = await page.getAttribute('#galleryExportJson', 'href');
    assert.equal(csvHref, '/api/portrait-studio/gallery/export.csv?mode=character&status=done&sort=oldest&q=Astronaut');
    assert.equal(jsonHref, '/api/portrait-studio/gallery/export.json?mode=character&status=done&sort=oldest&q=Astronaut');

    const [csvResp, jsonResp] = await Promise.all([csvHref, jsonHref].map((h) => context.request.get(`${baseUrl}${h}`)));
    assert.equal(csvResp.status(), 200);
    assert.equal(csvResp.headers()['content-disposition'], 'attachment; filename="portrait-gallery.csv"');
    assert.match(await csvResp.text(), /'\+Astronaut Dog,character,astronaut,done/);
    assert.equal(jsonResp.status(), 200);
    assert.equal(jsonResp.headers()['content-disposition'], 'attachment; filename="portrait-gallery.json"');
    assert.equal(JSON.parse(await jsonResp.text()).summary.total, 1);

    await page.locator('#gallerySearch').focus();
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#gallerySearch').inputValue(), '', 'Escape clears #gallerySearch');

    await page.click('#galleryClearFilter');
    assert.equal(await page.locator('#galleryGrid .g-item:not([hidden])').count(), 3);

    const metrics = await page.evaluate(() => {
      const overflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
      const sels = ['#gallerySearch', '#galleryModeFilter', '#galleryStatusFilter', '#gallerySort', '#galleryExportCsv', '#galleryExportJson'];
      const boxes = sels.map((sel) => {
        const el = document.querySelector(sel);
        const rect = el.getBoundingClientRect();
        return { sel, width: Math.round(rect.width), height: Math.round(rect.height), fontSize: parseFloat(getComputedStyle(el).fontSize || '0') };
      });
      return { skipHref: document.getElementById('skipStudio')?.getAttribute('href'), overflow, boxes };
    });
    assert.equal(metrics.skipHref, '#studioWrap');
    assert.ok(metrics.overflow <= 1, `${vp.name}: horizontal overflow ${metrics.overflow}px`);
    const minHeight = vp.hasTouch ? 44 : 24;
    for (const b of metrics.boxes) {
      assert.ok(b.height >= minHeight, `${vp.name}: ${b.sel} height ${b.height}px < ${minHeight}px`);
      assert.ok(b.width >= 44, `${vp.name}: ${b.sel} width ${b.width}px < 44px`);
      if (vp.hasTouch && ['#gallerySearch', '#galleryModeFilter', '#galleryStatusFilter', '#gallerySort'].includes(b.sel)) {
        assert.ok(b.fontSize >= 16, `${vp.name}: ${b.sel} fontSize ${b.fontSize}px < 16px`);
      }
    }
    assert.deepEqual(errors, [], `${vp.name}: unexpected browser errors: ${errors.join('; ')}`);
  });
}
