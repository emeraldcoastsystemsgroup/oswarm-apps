'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { createRequire } = require('node:module');

const ROOT = path.resolve(__dirname, '..', '..');
const PKG_DIR = path.resolve(__dirname, '..');
const { registerPrintExportRoutes } = require('../routes/print-export.js');

function loadFromToolchain(pkgs) {
  const dirs = [
    process.env.STORE_CI_TOOLCHAIN,
    path.join(ROOT, 'scripts', 'toolchain'),
    ROOT,
  ].filter(Boolean);
  for (const dir of dirs) {
    const req = createRequire(path.join(dir, 'package.json'));
    for (const pkg of pkgs) {
      try { return req(pkg); } catch { /* next */ }
    }
  }
  return require(pkgs[0]);
}

const express = loadFromToolchain(['express']);
const { chromium } = loadFromToolchain(['playwright', 'playwright-core']);

const DOCS = [
  {
    intakeId: 'doc-1',
    title: 'Office Printer Invoice',
    state: 'awaiting_approval',
    textChars: 420,
    sidecar: { source: 'printer', printerName: 'Office Laser', originatingComputer: 'workstation-1', textPages: 2, bytes: 4096 },
    recommendation: {
      proposals: [{ id: 'private', label: 'Private to me', recommended: true, confidence: 'high', reason: 'personal bill', readableBy: 'only you' }],
    },
    createdAt: '2026-12-19T10:00:00Z',
    decidedAt: null,
  },
  {
    intakeId: 'doc-2',
    title: 'Shared Contract Draft',
    state: 'awaiting_approval',
    textChars: 980,
    sidecar: { source: 'artifact', artifactRef: 'art_99887766' },
    recommendation: {
      proposals: [{ id: 'private', label: 'Private to me', recommended: true, confidence: 'medium', reason: 'review draft', readableBy: 'only you' }],
    },
    createdAt: '2026-12-19T09:00:00Z',
    decidedAt: null,
  },
];

function startInboxServer() {
  const app = express();
  app.use(express.json());
  app.get('/shared/ui/css/:file', (_req, res) => res.type('text/css').send(''));
  app.get('/shared/ui/js/surface-theme.js', (_req, res) => res.type('application/javascript').send(''));
  app.get('/shared/ui/js/app-view.js', (_req, res) => res.type('application/javascript').send('window.AppView={boot(){},active(){return false;}};'));
  app.get('/api/print-ingest/app', (_req, res) => res.sendFile(path.join(PKG_DIR, 'ui', 'index.html')));
  app.post('/api/print-ingest/printed/collect', (_req, res) => res.json({ taken: 0, waiting: 0 }));
  app.get('/api/print-ingest/documents', (req, res) => {
    const st = String(req.query.state || '');
    const list = st ? DOCS.filter((d) => d.state === st) : DOCS;
    res.json({ documents: list });
  });

  const exportRouter = express.Router();
  registerPrintExportRoutes(exportRouter, {
    callerSub: () => 'owner-browser',
    listOwnerDocuments: async () => DOCS,
    resolveUiFile: (name) => path.join(PKG_DIR, 'ui', name),
  });
  app.use('/api/print-ingest', exportRouter);

  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${port}` });
    });
  });
}

async function runViewport(browser, baseUrl, viewport, isMobile, label) {
  const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
  const page = await context.newPage();
  const errors = [];
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
  page.on('pageerror', (err) => errors.push(String(err)));

  await page.goto(`${baseUrl}/api/print-ingest/app`, { waitUntil: 'networkidle' });
  await page.locator('#printInboxExportBar').waitFor();
  assert.equal(await page.locator('a.skip-link').getAttribute('href'), '#list');

  assert.match(await page.locator('#printInboxSummary').textContent(), /2 documents · 2 awaiting · 1 from printer/);
  assert.match(await page.locator('#printSummaryChips').textContent(), /Showing:\s*2\/2/);
  assert.equal(await page.evaluate(() => document.getElementById('printClearFiltersBtn').hidden), true);
  assert.equal(await page.locator('#list .doc:visible').count(), 2);

  await page.selectOption('#printInboxSourceFilter', 'printer');
  assert.equal(await page.locator('#list .doc:visible').count(), 1);
  assert.equal(await page.evaluate(() => document.getElementById('printClearFiltersBtn').hidden), false);
  assert.equal(
    await page.locator('#printExportCsvLink').getAttribute('href'),
    '/api/print-ingest/documents/export.csv?state=awaiting_approval&source=printer',
  );
  assert.equal(
    await page.locator('#printExportJsonLink').getAttribute('href'),
    '/api/print-ingest/documents/export.json?state=awaiting_approval&source=printer',
  );

  await page.fill('#printInboxSearch', 'Invoice');
  const href = await page.locator('#printExportCsvLink').getAttribute('href');
  const jsonHref = await page.locator('#printExportJsonLink').getAttribute('href');
  assert.equal(href, '/api/print-ingest/documents/export.csv?state=awaiting_approval&source=printer&q=Invoice');
  assert.equal(jsonHref, '/api/print-ingest/documents/export.json?state=awaiting_approval&source=printer&q=Invoice');

  const csvResp = await page.request.get(`${baseUrl}${href}`);
  assert.equal(csvResp.status(), 200);
  assert.equal(csvResp.headers()['content-disposition'], 'attachment; filename="print-inbox.csv"');
  const csvText = await csvResp.text();
  assert.equal(csvText.trim().split('\r\n').length, 2);
  assert.match(csvText, /doc-1,Office Printer Invoice,awaiting_approval,printer,workstation-1,Office Laser,420,/);

  const jsonResp = await page.request.get(`${baseUrl}${jsonHref}`);
  assert.equal(jsonResp.status(), 200);
  const jsonData = await jsonResp.json();
  assert.equal(jsonData.schema, 'oshal.print-ingest.documents.v1');
  assert.equal(jsonData.documents.length, 1);

  const metrics = await page.evaluate((checkTouch) => {
    const overflow = document.documentElement.scrollWidth - window.innerWidth;
    const bar = document.getElementById('printInboxExportBar');
    const items = Array.from(bar.querySelectorAll('input, select, a, button')).filter((el) => !el.hidden);
    const tooSmall = checkTouch
      ? items.filter((el) => el.getBoundingClientRect().height < 43.5).map((el) => el.id)
      : [];
    return { overflow, tooSmall };
  }, isMobile);
  assert.ok(metrics.overflow <= 1, `${label}: horizontal overflow ${metrics.overflow}px`);
  assert.deepEqual(metrics.tooSmall, [], `${label}: phone export controls below 44px`);

  await page.focus('#printInboxSearch');
  await page.keyboard.press('Escape');
  assert.equal(await page.inputValue('#printInboxSearch'), '');
  assert.equal(await page.locator('#list .doc:visible').count(), 2);
  assert.equal(await page.evaluate(() => document.getElementById('printClearFiltersBtn').hidden), true);
  assert.deepEqual(errors, [], `${label}: unexpected console/page errors`);
  await context.close();
}

test('Print Inbox search, source filter, summary, and native CSV export work at 1440x900 and 412x915', async () => {
  const { server, baseUrl } = await startInboxServer();
  const browser = await chromium.launch({ headless: true });
  try {
    await runViewport(browser, baseUrl, { width: 1440, height: 900 }, false, 'desktop');
    await runViewport(browser, baseUrl, { width: 412, height: 915 }, true, 'phone');
  } finally {
    await browser.close();
    await new Promise((r) => server.close(r));
  }
});
