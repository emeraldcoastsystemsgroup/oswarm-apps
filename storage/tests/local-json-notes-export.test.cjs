'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const Module = require('node:module');
const path = require('node:path');

const PKG = path.resolve(__dirname, '..');
const rawTc = process.env.STORE_CI_TOOLCHAIN || path.resolve(PKG, '../scripts/toolchain/node_modules');
const TOOLCHAIN = fs.existsSync(path.join(rawTc, 'node_modules', 'express')) ? path.join(rawTc, 'node_modules') : rawTc;
const express = require(path.join(TOOLCHAIN, 'express'));
const { chromium } = require(path.join(TOOLCHAIN, 'playwright'));
const invMod = require(path.join(PKG, 'routes', 'local-inventory-export.js'));

function loadStorageRoutes() {
  const stubs = {
    express,
    '@/shared/logger': { createChildLogger: () => ({ error() {}, info() {}, warn() {} }) },
    '@/app/routes/connectors-routes': { getValidAccessToken: async () => null },
    '@/app/routes/storage-target': {
      getStoragePrefs: async () => ({ code: { provider: 'oshal-local' }, files: { provider: 'oshal-local' } }),
      setStoragePrefs: async () => undefined,
      ensureStoragePrefsSchema: async () => undefined,
      sanitizeSubfolder: (v) => String(v || ''),
    },
    '@/features/agent-management': { BotNodeClient: class {}, createRegistryEndpointResolver: () => ({}) },
    '@/app/routes/inline-bot-execution': { executeBotOrInline: async () => ({ response: '{}' }) },
  };
  const orig = Module._load;
  Module._load = function patched(req, ...rest) {
    if (Object.prototype.hasOwnProperty.call(stubs, req)) return stubs[req];
    return orig.call(this, req, ...rest);
  };
  try {
    const modPath = path.join(PKG, 'routes', 'storage-routes.js');
    delete require.cache[require.resolve(modPath)];
    return require(modPath);
  } finally { Module._load = orig; }
}

test('local-inventory-export unit: strict filters, JSON inventory allowlist, and Markdown notes bundle', () => {
  assert.equal(invMod.parseStrictInventoryFilters({ owner: 'bob' }).ok, false);
  assert.deepEqual(invMod.parseStrictInventoryFilters({ q: 'budget', ext: 'notes', sort: 'size-desc' }), {
    ok: true, filters: { q: 'budget', ext: 'notes', sort: 'size-desc' },
  });
  assert.equal(invMod.parseNotesExportQuery({ tenant: 'other' }).ok, false);
  assert.deepEqual(invMod.parseNotesExportQuery({ q: '  plan  ' }), { ok: true, q: 'plan' });

  const all = [
    { name: 'budget.txt', size: 64 },
    { name: 'deck.pdf', size: 4096 },
  ];
  const filtered = invMod.filterAndSortLocalFiles(all, { q: 'budget', ext: 'notes', sort: 'name' });
  const json = invMod.buildLocalInventoryJson(all, filtered, { q: 'budget', ext: 'notes', sort: 'name' }, 250 * 1024 * 1024, '2026-12-19T19:30:00Z');
  assert.equal(json.summary.totalFiles, 2);
  assert.equal(json.summary.matchedFiles, 1);
  assert.equal(json.files[0].name, 'budget.txt');
  assert.equal(json.files[0].sizeBytes, 64);

  const md = invMod.localNotesToMarkdown(
    [{ name: 'budget.txt', size: 64, text: 'Rent: $1,800' }],
    { q: 'budget', exportedAt: '2026-12-19T19:30:00Z' },
  );
  assert.match(md, /^# Open Swarm Local Notes/);
  assert.match(md, /Filter: budget/);
  assert.match(md, /## budget\.txt/);
  assert.match(md, /Rent: \$1,800/);
});

function createStorageFixtureContext() {
  const byCaller = {
    alice: {
      'budget.txt': 'Rent: $1,800\nGroceries: $600',
      'trip-plan.md': '# Packing\n- Passport\n- Charger',
      'quarterly-deck.pdf': 'PDFBYTES',
      'wireframe.png': 'PNGBYTES',
    },
    bob: { 'bob-secret.txt': 'Bob private note content' },
  };
  return {
    appPackageDir: PKG,
    pool: { query: async () => ({ rows: [] }) },
    intent: async (name, input) => {
      const store = byCaller[input.subject] || {};
      if (name === 'storage.list') {
        return { provider: 'oshal-local', files: Object.entries(store).map(([k, v]) => ({ name: k, size: Buffer.byteLength(v, 'utf8') })) };
      }
      if (name === 'storage.read') {
        const text = store[input.path];
        if (text === undefined) throw new Error('not found');
        return { content: Buffer.from(text, 'utf8').toString('base64') };
      }
      if (name === 'connectors.metadata') return { connections: [] };
      throw new Error(`unexpected intent ${name}`);
    },
  };
}

async function startStorageServer() {
  const ctx = createStorageFixtureContext();
  const prevEgress = process.env.OSHAL_EGRESS;
  process.env.OSHAL_EGRESS = 'kernel';
  const storageRoutes = loadStorageRoutes();

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const sub = req.headers['x-test-sub'] === 'none' ? null : (req.headers['x-test-sub'] || 'alice');
    req.oidc = sub ? { isAuthenticated: () => true, user: { sub } } : { isAuthenticated: () => false };
    next();
  });
  app.get('/favicon.ico', (_req, res) => res.status(204).end());
  app.get(/^\/shared\/.*\.css$/, (_req, res) => res.type('css').send(''));
  app.get(/^\/shared\/.*\.js$/, (_req, res) => res.type('js').send(''));
  app.use('/api/storage', storageRoutes.createStorageRoutes(ctx));

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    base: `http://127.0.0.1:${server.address().port}`,
    close: async () => {
      await new Promise((resolve) => server.close(resolve));
      if (prevEgress === undefined) delete process.env.OSHAL_EGRESS;
      else process.env.OSHAL_EGRESS = prevEgress;
    },
  };
}

test('compiled GET/HEAD /local/export.json and /local/notes/export.md enforce auth, override guards, and caller isolation', async (t) => {
  const srv = await startStorageServer();
  t.after(() => srv.close());

  for (const route of ['/api/storage/local/export.json', '/api/storage/local/notes/export.md']) {
    assert.equal((await fetch(`${srv.base}${route}`, { headers: { 'x-test-sub': 'none' } })).status, 401);
    assert.equal((await fetch(`${srv.base}${route}`, { headers: { 'x-oshal-owner': 'bob' } })).status, 400);
    assert.equal((await fetch(`${srv.base}${route}?bogus=1`)).status, 400);
  }

  const headJson = await fetch(`${srv.base}/api/storage/local/export.json?ext=notes`, { method: 'HEAD' });
  assert.equal(headJson.status, 200);
  assert.equal(headJson.headers.get('content-disposition'), 'attachment; filename="open-swarm-local-files.json"');
  assert.equal(headJson.headers.get('cache-control'), 'private, no-store');
  assert.equal(headJson.headers.get('x-content-type-options'), 'nosniff');

  const jsonRes = await fetch(`${srv.base}/api/storage/local/export.json?ext=notes`);
  const json = await jsonRes.json();
  assert.equal(json.summary.totalFiles, 4);
  assert.equal(json.summary.matchedFiles, 2);
  assert.equal(JSON.stringify(json).includes('bob-secret'), false);

  const headMd = await fetch(`${srv.base}/api/storage/local/notes/export.md?q=trip`, { method: 'HEAD' });
  assert.equal(headMd.status, 200);
  assert.equal(headMd.headers.get('content-disposition'), 'attachment; filename="open-swarm-local-notes.md"');
  assert.equal(headMd.headers.get('cache-control'), 'private, no-store');
  assert.equal(headMd.headers.get('x-content-type-options'), 'nosniff');

  const mdText = await (await fetch(`${srv.base}/api/storage/local/notes/export.md?q=trip`)).text();
  assert.match(mdText, /# Open Swarm Local Notes/);
  assert.match(mdText, /## trip-plan\.md/);
  assert.match(mdText, /Passport/);
  assert.equal(mdText.includes('Rent:'), false);
  assert.equal(mdText.includes('Bob private'), false);
});

async function verifyStorageViewport(browser, srv, viewport, isMobile) {
  const ctx = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
  const page = await ctx.newPage();
  const pageErrors = [], consoleErrors = [], failed404 = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('response', (r) => { if (r.status() === 404) failed404.push(r.url()); });

  await page.goto(`${srv.base}/api/storage`, { waitUntil: 'networkidle' });
  await page.waitForSelector('#local-category-pills button');

  await page.keyboard.press('Tab');
  const skipFocused = await page.evaluate(() => document.activeElement?.classList.contains('skip-link'));
  assert.equal(skipFocused, true, 'first Tab focuses skip-to-content link');

  await page.click('#local-category-pills button[data-inv-category="notes"]');
  assert.equal(await page.locator('#local-ext-filter').inputValue(), 'notes');
  assert.equal(await page.locator('#local-files-list .inv-row').count(), 2);

  await page.fill('#local-search', 'trip');
  const jsonHref = await page.locator('#export-local-json').getAttribute('href');
  assert.equal(jsonHref, '/api/storage/local/export.json?q=trip&ext=notes');
  const mdHref = await page.locator('#export-local-notes-md').getAttribute('href');
  assert.equal(mdHref, '/api/storage/local/notes/export.md?q=trip');

  const mdRes = await fetch(`${srv.base}${mdHref}`);
  assert.equal(mdRes.status, 200);
  assert.match(await mdRes.text(), /## trip-plan\.md/);

  for (const sel of ['#export-local-json', '#export-local-notes-md', '#local-category-pills button[data-inv-category="notes"]']) {
    const box = await page.locator(sel).boundingBox();
    assert.ok(box && box.width >= 44 && box.height >= 44, `${sel} target too small: ${JSON.stringify(box)}`);
  }
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(overflow <= 1, `horizontal overflow ${overflow}px at ${viewport.width}x${viewport.height}`);
  assert.deepEqual(pageErrors, []);
  assert.deepEqual(consoleErrors, []);
  assert.deepEqual(failed404, []);
  await ctx.close();
}

for (const [viewport, isMobile] of [[{ width: 1440, height: 900 }, false], [{ width: 412, height: 915 }, true]]) {
  test(`${viewport.width}x${viewport.height}: Storage Settings category pills, skip-link, JSON and Markdown exports work cleanly`, async (t) => {
    const srv = await startStorageServer();
    const browser = await chromium.launch({ headless: true });
    t.after(async () => { await browser.close(); await srv.close(); });
    await verifyStorageViewport(browser, srv, viewport, isMobile);
  });
}
