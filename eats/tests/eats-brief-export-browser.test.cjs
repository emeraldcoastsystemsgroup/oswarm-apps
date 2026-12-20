'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { createRequire } = require('node:module');
const { loadRoutes, fakePool } = require('./eats-routes-harness.js');

const PKG = path.resolve(__dirname, '..');
const REPO = path.resolve(PKG, '..');
const exp = require(path.join(PKG, 'routes', 'eats-history-export.js'));

function loadTool(name) {
  const roots = [
    process.env.STORE_CI_TOOLCHAIN && path.join(process.env.STORE_CI_TOOLCHAIN, 'node_modules'),
    process.env.STORE_CI_TOOLCHAIN,
    path.join(REPO, 'scripts', 'toolchain', 'node_modules'),
  ].filter(Boolean);
  for (const root of roots) {
    if (fs.existsSync(path.join(root, name))) return createRequire(path.join(root, 'index.js'))(name);
  }
  throw new Error(`Toolchain dependency ${name} not found`);
}

const express = loadTool('express');
const { chromium } = loadTool('playwright');

const OVERRIDE_HEADERS = [
  'x-oshal-owner', 'x-owner', 'x-user-sub', 'x-caller-sub',
  'x-actor-sub', 'x-forwarded-user', 'x-impersonate-user',
];
const NOW_ISO = new Date(Date.now() - 86_400_000).toISOString();
const OLD_ISO = new Date(Date.now() - 45 * 86_400_000).toISOString();

const SAMPLE_ORDERS = [
  { user_sub: 'diner-a', store_id: 'p1', store_name: 'Thai Garden Bearer tok999', handoff_url: 'https://www.ubereats.com/search?q=Thai&token=abc123', created_at: NOW_ISO },
  { user_sub: 'diner-a', store_id: 'p1', store_name: 'Thai Garden', handoff_url: 'https://www.ubereats.com/search?q=Thai', created_at: OLD_ISO },
  { user_sub: 'diner-b', store_id: 'p9', store_name: 'Foreign Secret Diner', handoff_url: 'https://www.ubereats.com/search?q=Secret', created_at: NOW_ISO },
];

test('eats-history-export 1.5.13 unit: strict query allowlist, override guards, secret scrubbing, and Markdown brief', () => {
  assert.throws(() => exp.parseEatsHistoryFilters({ owner: 'bob' }), /unsupported_query_param/);
  for (const h of OVERRIDE_HEADERS) {
    assert.equal(exp.hasOverrideHeader({ headers: { [h]: 'bob' } }), true, h);
  }
  const clean = exp.scrubEatsText('Spot Bearer tok999 token=abc123 api_key=k99');
  assert.equal(clean.includes('tok999'), false);
  assert.equal(clean.includes('abc123'), false);
  assert.equal(clean.includes('k99'), false);

  const md = exp.ordersToMarkdown(SAMPLE_ORDERS.filter((o) => o.user_sub === 'diner-a'), { days: null, q: '', repeatOnly: false }, '2026-12-19T20:00:00Z');
  assert.match(md, /^# Eats — Opened-in-Uber-Eats Hand-Off Brief/);
  assert.match(md, /Thai Garden/);
  assert.equal(md.includes('tok999'), false);
  assert.equal(md.includes('abc123'), false);
});

async function startEatsServer() {
  const pool = fakePool({
    profiles: { 'diner-a': { user_sub: 'diner-a', default_address: '1 Synthetic Way, Pensacola, FL', dietary: [], favorite_cuisines: ['Thai'], onboarded: true } },
    orders: SAMPLE_ORDERS,
  });
  const { router } = loadRoutes({ express, pool });
  const app = express();
  app.use(express.json());
  app.get('/favicon.ico', (_req, res) => res.status(204).end());
  app.get('/cockpit/js/app-handoff.js', (_req, res) => res.type('application/javascript').send('export function receiveHandoff() {}'));
  app.get('/cockpit/js/app-workflows.js', (_req, res) => res.type('application/javascript').send('export async function mountConnectedActions() {}'));
  app.get('/shared/ui/css/:file', (_req, res) => res.type('text/css').send(''));
  app.get('/shared/ui/js/jarvis-chat-frame.js', (_req, res) => res.type('application/javascript').send('export function mountJarvisChat() { return { focus() {} }; }'));
  app.get('/shared/ui/js/surface-bridge-client.js', (_req, res) => res.type('application/javascript').send('export function createSurfaceBridgeClient() { return { attach() {}, emitContext() {} }; }'));
  app.get('/shared/ui/js/surface-bridge-producer.js', (_req, res) => res.type('application/javascript').send('export function createSurfaceProducer() { return { emitOps() {} }; }'));
  app.get('/shared/ui/js/:file', (_req, res) => res.type('application/javascript').send(''));
  app.use('/api/eats', (req, _res, next) => {
    if (req.headers['x-test-sub'] !== 'none') {
      req.oidc = { isAuthenticated: () => true, user: { sub: String(req.headers['x-test-sub'] || 'diner-a') } };
    }
    next();
  }, router);
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { base: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((r) => server.close(r)) };
}

test('compiled GET and HEAD /orders/export.md enforce auth, all 7 override headers, scoping, and scrubbing', async (t) => {
  const srv = await startEatsServer();
  t.after(() => srv.close());

  assert.equal((await fetch(`${srv.base}/api/eats/orders/export.md`, { headers: { 'x-test-sub': 'none' } })).status, 401);
  assert.equal((await fetch(`${srv.base}/api/eats/orders/export.md?owner=diner-b`)).status, 400);
  for (const h of OVERRIDE_HEADERS) {
    assert.equal((await fetch(`${srv.base}/api/eats/orders/export.md`, { headers: { [h]: 'diner-b' } })).status, 400, h);
  }

  const headRes = await fetch(`${srv.base}/api/eats/orders/export.md?days=7`, { method: 'HEAD' });
  assert.equal(headRes.status, 200);
  assert.equal(headRes.headers.get('content-disposition'), 'attachment; filename="eats-opened-history.md"');
  assert.equal(headRes.headers.get('cache-control'), 'private, no-store');
  assert.equal(headRes.headers.get('x-content-type-options'), 'nosniff');

  const md = await (await fetch(`${srv.base}/api/eats/orders/export.md?days=7`)).text();
  assert.match(md, /Thai Garden/);
  assert.equal(md.includes('Foreign Secret Diner'), false);
  assert.equal(md.includes('tok999'), false);
  assert.equal(md.includes('abc123'), false);
});

async function verifyEatsViewport(browser, srv, viewport, isMobile, label) {
  const ctx = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

  await page.goto(`${srv.base}/api/eats/app`, { waitUntil: 'networkidle' });
  await page.locator('#handoffWindowChips button').first().waitFor({ state: 'visible' });

  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement?.classList.contains('skip-link')), true, `${label}: skip-link focus`);

  await page.click('#handoffWindowChips button[data-handoff-days="7"]');
  assert.equal(await page.locator('#handoffDays').inputValue(), '7');
  assert.equal(await page.locator('#handoffList .handoff-row').count(), 1);
  assert.equal(await page.getAttribute('#exportEatsMd', 'href'), '/api/eats/orders/export.md?days=7');

  const dl = await ctx.request.get(`${srv.base}/api/eats/orders/export.md?days=7`);
  assert.equal(dl.status(), 200);
  assert.equal(dl.headers()['content-disposition'], 'attachment; filename="eats-opened-history.md"');

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(overflow <= 1, `${label}: overflow ${overflow}px`);
  for (const sel of ['#handoffWindowChips button[data-handoff-days="7"]', '#exportEatsMd', '#exportEatsJson', '#exportEatsCsv']) {
    const box = await page.locator(sel).boundingBox();
    assert.ok(box && box.height >= 44, `${label}: ${sel} height ${box?.height} < 44px`);
  }
  assert.deepEqual(errors, [], `${label}: errors: ${errors.join('; ')}`);
  await ctx.close();
}

test('1440x900 and 412x915: Eats time-window chips, Brief link, and skip-link work cleanly', async (t) => {
  const srv = await startEatsServer();
  const browser = await chromium.launch({ headless: true });
  t.after(async () => { await browser.close(); await srv.close(); });
  await verifyEatsViewport(browser, srv, { width: 1440, height: 900 }, false, 'desktop');
  await verifyEatsViewport(browser, srv, { width: 412, height: 915 }, true, 'phone');
});
