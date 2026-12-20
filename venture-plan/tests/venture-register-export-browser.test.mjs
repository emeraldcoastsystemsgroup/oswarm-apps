/**
 * -----------------------------------------------------------------------------
 * @module venture-register-export-browser.test
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PKG = path.resolve(__dirname, '..');
const REPO = path.resolve(PKG, '..');
const require = createRequire(import.meta.url);
const exportLib = require('../routes/venture-register-export');

function loadPlaywright() {
  const roots = [
    process.env.STORE_CI_TOOLCHAIN ? path.join(process.env.STORE_CI_TOOLCHAIN, 'node_modules') : '',
    process.env.STORE_CI_TOOLCHAIN || '',
    path.join(REPO, 'scripts', 'toolchain', 'node_modules'),
  ].filter(Boolean);
  for (const root of roots) {
    if (fs.existsSync(path.join(root, 'playwright'))) return require(path.join(root, 'playwright'));
  }
  throw new Error('Playwright not found in toolchain');
}

const VENTURE = {
  id: 'v-reg-1', name: 'Solar Lantern', idea: 'Portable solar lantern',
  scope: { productName: 'Solar Lantern', category: 'outdoor', targetPrice: '$29' },
  createdAt: '2026-12-19T08:00:00.000Z', updatedAt: '2026-12-19T09:00:00.000Z',
};

const ASSUMPTIONS = [
  {
    id: 'a1', ventureId: 'v-reg-1', key: 'bom.panel.unit', domain: 'bom',
    label: '=Solar cell array, 5W', unit: 'micros',
    valueNum: 3200000, valueText: null, lowNum: 2800000, highNum: 3900000,
    sourceKind: 'vendor-quote', sourceDetail: 'Shenzhen Solar Co RFQ', sourceUrl: 'https://example.test/solar',
    confidence: 'high', grade: 'quoted', authoredBy: 'user:owner-1',
    runId: null, supersededBy: null, createdAt: '2026-12-19T09:00:00.000Z', provenance: 'assumed',
  },
  {
    id: 'a2', ventureId: 'v-reg-1', key: 'freight.ocean.rate', domain: 'logistics',
    label: '+Container freight rate', unit: 'micros',
    valueNum: 4200000000, valueText: null, lowNum: 3400000000, highNum: 5500000000,
    sourceKind: 'model-estimate', sourceDetail: 'Estimated Q4 spot rate', sourceUrl: null,
    confidence: 'low', grade: 'guessed', authoredBy: 'venture-ops-analyst',
    runId: null, supersededBy: null, createdAt: '2026-12-19T09:05:00.000Z', provenance: 'assumed',
  },
  {
    id: 'a3', ventureId: 'v-reg-1', key: 'channel.fba.fee', domain: 'channel',
    label: 'Amazon pick-pack fee', unit: 'micros',
    valueNum: 4850000, valueText: null, lowNum: 4600000, highNum: 5100000,
    sourceKind: 'published-source', sourceDetail: '2026 FBA rate table', sourceUrl: null,
    confidence: 'high', grade: 'benchmarked', authoredBy: 'venture-market-analyst',
    runId: null, supersededBy: null, createdAt: '2026-12-19T09:10:00.000Z', provenance: 'assumed',
  },
];

function startFixture() {
  const html = fs.readFileSync(path.join(PKG, 'tools', 'venture.html'), 'utf8');
  const fxJs = fs.readFileSync(path.join(PKG, 'tools', 'venture-fx-console.js'), 'utf8');
  const sendJson = (res, data, code = 200) => {
    res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(data));
  };
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1');
    const p = u.pathname;
    if (p === '/api/venture' || p === '/api/venture/' || p === '/api/venture/app') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
      return;
    }
    if (p === '/api/venture/venture-fx-console.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(fxJs);
      return;
    }
    if (p === '/api/venture/ventures') return sendJson(res, { ventures: [VENTURE] });
    if (p === '/api/venture/ventures/v-reg-1') return sendJson(res, { venture: VENTURE, scenarios: [], latestModel: null });
    if (p === '/api/venture/ventures/v-reg-1/assumptions') return sendJson(res, { assumptions: ASSUMPTIONS, summary: {} });
    if (p === '/api/venture/ventures/v-reg-1/assumptions/summary') {
      const parsed = exportLib.parseRegisterExportQuery(Object.fromEntries(u.searchParams.entries()));
      if ('error' in parsed) return sendJson(res, { error: parsed.error }, 400);
      const body = JSON.stringify(exportLib.buildAssumptionsSummary(VENTURE.name, ASSUMPTIONS, parsed.filter));
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, no-store',
        'Content-Length': String(Buffer.byteLength(body, 'utf8')),
      });
      res.end(req.method === 'HEAD' ? '' : body);
      return;
    }
    if (p === '/api/venture/ventures/v-reg-1/assumptions/export.csv' || p === '/api/venture/ventures/v-reg-1/assumptions/export.json') {
      const parsed = exportLib.parseRegisterExportQuery(Object.fromEntries(u.searchParams.entries()));
      if ('error' in parsed) return sendJson(res, { error: parsed.error }, 400);
      const isCsv = p.endsWith('.csv');
      const body = isCsv
        ? exportLib.assumptionsToCsv(ASSUMPTIONS, parsed.filter)
        : JSON.stringify(exportLib.buildAssumptionsJsonExport(VENTURE.name, ASSUMPTIONS, parsed.filter), null, 2);
      res.writeHead(200, {
        'Content-Type': isCsv ? 'text/csv; charset=utf-8' : 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="solar-lantern-assumptions.${isCsv ? 'csv' : 'json'}"`,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, no-store',
        'Content-Length': String(Buffer.byteLength(body, 'utf8')),
      });
      res.end(req.method === 'HEAD' ? '' : body);
      return;
    }
    if (p === '/api/venture/ventures/v-reg-1/documents') return sendJson(res, { catalog: [], documents: [] });
    if (p === '/api/venture/ventures/v-reg-1/fx-assumptions') return sendJson(res, { fxAssumptions: [] });
    if (p === '/api/venture/ventures/v-reg-1/quotes') return sendJson(res, { quotes: [] });
    if (p === '/api/venture/ventures/v-reg-1/vendors') return sendJson(res, { vendors: [] });
    if (p === '/api/venture/ventures/v-reg-1/bom') return sendJson(res, { lines: [] });
    if (p === '/api/venture/ventures/v-reg-1/quote-inbox') return sendJson(res, { items: [] });
    if (p === '/api/venture/ventures/v-reg-1/runs') return sendJson(res, { runs: [] });
    if (p === '/cockpit/js/app-handoff.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript' });
      res.end('export function receiveHandoff() {}');
      return;
    }
    if (p === '/cockpit/js/app-workflows.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript' });
      res.end('export async function mountConnectedActions() {}');
      return;
    }
    if (p.endsWith('.css')) { res.writeHead(200, { 'Content-Type': 'text/css' }); res.end(''); return; }
    if (p.endsWith('.js')) { res.writeHead(200, { 'Content-Type': 'application/javascript' }); res.end(''); return; }
    sendJson(res, {});
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({
      origin: `http://127.0.0.1:${server.address().port}`,
      close: () => new Promise((done) => { server.closeAllConnections(); server.close(done); }),
    }));
  });
}

let fixture, browser;
test.before(async () => {
  fixture = await startFixture();
  const { chromium } = loadPlaywright();
  browser = await chromium.launch({ headless: true });
});
test.after(async () => {
  await browser?.close();
  await fixture?.close();
});

async function assertVentureRegisterA11y(page, phone, width, height) {
  const metrics = await page.evaluate(() => {
    const skip = document.querySelector('.vp-skip-link');
    const main = document.getElementById('vp-main');
    const chips = [...document.querySelectorAll('#asmSummaryChips .asm-chip')].map((el) => el.textContent.trim());
    const overflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
    const selectors = ['#asmSearch', '#asmConfFilter', '#asmDomainFilter', '#asmSortFilter', '#asmClearBtn', '#asmExportCsv', '#asmExportJson'];
    const boxes = selectors.map((sel) => {
      const el = document.querySelector(sel);
      return { sel, h: el ? Math.round(el.getBoundingClientRect().height) : 0, fontSize: el ? parseFloat(getComputedStyle(el).fontSize) : 0 };
    });
    return {
      skipHref: skip ? skip.getAttribute('href') : null,
      skipW: skip ? Math.round(skip.getBoundingClientRect().width) : -1,
      mainTabindex: main ? main.getAttribute('tabindex') : null,
      chips,
      overflow,
      boxes,
    };
  });
  assert.equal(metrics.skipHref, '#vp-main');
  assert.ok(metrics.skipW <= 1, `skip link collapsed before focus (${metrics.skipW})`);
  assert.equal(metrics.mainTabindex, '-1');
  assert.equal(metrics.chips.length, 4, `expected 4 summary chips: ${JSON.stringify(metrics.chips)}`);
  assert.ok(metrics.overflow <= 1, `unexpected horizontal overflow (${metrics.overflow}px) at ${width}x${height}`);
  if (phone) {
    for (const item of metrics.boxes) {
      assert.ok(item.h >= 44, `${item.sel} height ${item.h}px < 44px at ${width}x${height}`);
      if (['#asmSearch', '#asmConfFilter', '#asmDomainFilter', '#asmSortFilter'].includes(item.sel)) {
        assert.ok(item.fontSize >= 16, `${item.sel} phone fontSize ${item.fontSize}px < 16px`);
      }
    }
  }
}

test('live HTTP HEAD summary/CSV/JSON parity and strict query allowlist fail closed', async () => {
  for (const tail of ['summary?sort=key_asc', 'export.csv?sort=key_asc', 'export.json?sort=newest_desc']) {
    const resp = await fetch(`${fixture.origin}/api/venture/ventures/v-reg-1/assumptions/${tail}`, { method: 'HEAD' });
    assert.equal(resp.status, 200);
    assert.equal(resp.headers.get('cache-control'), 'private, no-store');
    assert.equal(resp.headers.get('x-content-type-options'), 'nosniff');
    assert.ok(Number(resp.headers.get('content-length')) > 20);
    assert.equal(await resp.text(), '');
  }
  assert.equal((await fetch(`${fixture.origin}/api/venture/ventures/v-reg-1/assumptions/summary?owner_sub=other`)).status, 400);
});

for (const [width, height] of [[1440, 900], [412, 915]]) {
  test(`${width}x${height}: Venture Plan assumption triage filter, sort, chips, Clear/Escape, and native CSV/JSON exports work cleanly`, { timeout: 60000 }, async () => {
    const phone = width <= 640;
    const context = await browser.newContext({ viewport: { width, height }, isMobile: phone, hasTouch: phone });
    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));
    await context.route('**/*', (r) => (new URL(r.request().url()).origin === fixture.origin ? r.continue() : r.abort()));
    try {
      await page.goto(`${fixture.origin}/api/venture/app`, { waitUntil: 'networkidle' });
      await page.click('.tab[data-view="assumptions"]');
      await page.waitForSelector('#asmFilterBar');
      assert.match(await page.locator('#asmFilterCount').textContent(), /3 assumptions/);
      assert.equal(await page.locator('#asmClearBtn').isDisabled(), true);

      await page.selectOption('#asmConfFilter', 'needs-quote');
      assert.match(await page.locator('#asmFilterCount').textContent(), /Showing 1 of 3 assumptions/);
      assert.equal(await page.locator('#asmGroupsHost tbody tr').count(), 1);
      const csvHref = await page.locator('#asmExportCsv').getAttribute('href');
      assert.equal(csvHref, '/api/venture/ventures/v-reg-1/assumptions/export.csv?confidence=needs-quote');

      const csvResp = await page.request.get(`${fixture.origin}${csvHref}`);
      assert.equal(csvResp.status(), 200);
      assert.equal(csvResp.headers()['content-disposition'], 'attachment; filename="solar-lantern-assumptions.csv"');
      const csvText = await csvResp.text();
      assert.match(csvText, /freight\.ocean\.rate/);
      assert.match(csvText, /'\+Container freight rate/);
      assert.doesNotMatch(csvText, /bom\.panel\.unit/);

      await page.selectOption('#asmConfFilter', 'all');
      await page.selectOption('#asmDomainFilter', 'bom');
      await page.selectOption('#asmSortFilter', 'key_asc');
      await page.fill('#asmSearch', 'solar');
      assert.equal(await page.locator('#asmGroupsHost tbody tr').count(), 1);
      const jsonHref = await page.locator('#asmExportJson').getAttribute('href');
      assert.equal(jsonHref, '/api/venture/ventures/v-reg-1/assumptions/export.json?domain=bom&sort=key_asc&q=solar');
      const jsonResp = await page.request.get(`${fixture.origin}${jsonHref}`);
      assert.equal(jsonResp.status(), 200);
      const jsonData = await jsonResp.json();
      assert.equal(jsonData.matched, 1);
      assert.equal(jsonData.filter.sort, 'key_asc');
      assert.equal(jsonData.assumptions[0].key, 'bom.panel.unit');
      assert.equal(jsonData.assumptions[0].authoredBy, 'owner');

      await assertVentureRegisterA11y(page, phone, width, height);
      await page.locator('#asmSearch').press('Escape');
      assert.equal(await page.locator('#asmSearch').inputValue(), '');
      await page.click('#asmClearBtn');
      assert.match(await page.locator('#asmFilterCount').textContent(), /3 assumptions/);
      assert.equal(await page.locator('#asmClearBtn').isDisabled(), true);

      await page.click('.tab[data-view="documents"]');
      await page.waitForSelector('#view-documents a[href$="/assumptions/export.csv"]');
      await page.waitForSelector('#view-documents a[href$="/assumptions/export.json"]');
      assert.deepEqual(pageErrors, []);
    } finally {
      await context.close();
    }
  });
}
