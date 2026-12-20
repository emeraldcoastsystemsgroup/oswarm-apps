'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const { createDevWorkspaceIndexRoutes } = require('../routes/dev-workspace');

delete process.env.DISPLAY;
delete process.env.WAYLAND_DISPLAY;

function loadPlaywright() {
  const roots = [
    process.env.STORE_CI_TOOLCHAIN,
    process.env.OSHAL_CORE_ROOT && path.join(process.env.OSHAL_CORE_ROOT, 'node_modules'),
    path.resolve(__dirname, '../../scripts/toolchain/node_modules'),
  ].filter(Boolean);
  for (const root of roots) {
    const candidate = path.join(root, 'playwright');
    if (fs.existsSync(candidate)) return require(candidate);
  }
  return require('playwright');
}

const { chromium } = loadPlaywright();
const SILENT = { debug() {}, info() {}, warn() {}, error() {} };
const ADMIN = { sub: 'admin-e2e', issuer: 'https://identity.example.test', isActive: true };

function buildServer(indexFile) {
  let actor = ADMIN;
  const handler = createDevWorkspaceIndexRoutes({
    appPackageDir: path.resolve(__dirname, '..'),
    authorization: { currentActor: () => actor },
    devWorkspaceLogger: SILENT,
    devWorkspaceGates: { devConsoleEnabled: () => true, isSuperAdminSub: (sub) => sub === ADMIN.sub },
  });
  return http.createServer((req, res) => {
    const url = req.url || '/';
    if (url.startsWith('/shared/ui/css/')) { res.writeHead(200, { 'content-type': 'text/css' }); res.end(''); return; }
    if (url.startsWith('/shared/ui/js/')) { res.writeHead(200, { 'content-type': 'text/javascript' }); res.end(''); return; }
    if (url === '/favicon.ico') { res.writeHead(204); res.end(); return; }
    if (!url.startsWith('/api/dev-workspace-index')) { res.writeHead(404); res.end('not found'); return; }
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      let body = null;
      try { body = raw ? JSON.parse(raw) : null; } catch { body = null; }
      const subUrl = url.slice('/api/dev-workspace-index'.length) || '/';
      const fakeReq = {
        method: req.method,
        url: subUrl,
        protocol: 'http',
        body,
        get: (name) => req.headers[String(name).toLowerCase()],
      };
      const fakeRes = {
        statusCode: 200,
        setHeader: (k, v) => { res.setHeader(k, v); return fakeRes; },
        status: (code) => { res.statusCode = code; fakeRes.statusCode = code; return fakeRes; },
        type: (t) => { res.setHeader('content-type', t === 'html' ? 'text/html; charset=utf-8' : t); return fakeRes; },
        json: (obj) => { res.setHeader('content-type', 'application/json; charset=utf-8'); res.end(JSON.stringify(obj)); return fakeRes; },
        send: (payload) => { res.end(payload); return fakeRes; },
        end: (payload) => { res.end(payload); return fakeRes; },
      };
      actor = ADMIN;
      handler(fakeReq, fakeRes, () => { res.writeHead(404); res.end('not found'); });
    });
  });
}

async function runViewport(browser, base, width, height) {
  const context = await browser.newContext({
    viewport: { width, height },
    isMobile: width < 640,
    hasTouch: width < 640,
    acceptDownloads: true,
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  try {
    await page.goto(`${base}/api/dev-workspace-index/app`, { waitUntil: 'networkidle' });
    await page.click('#on');
    await page.waitForFunction(() => document.querySelectorAll('#docs li').length === 2);

    await page.selectOption('#src', 'local-notes');
    await page.waitForFunction(() => document.querySelectorAll('#docs li').length === 1);
    const metrics = await page.evaluate(() => ({
      summary: document.getElementById('idxSummary').textContent,
      docsText: document.getElementById('docs').innerText,
      href: document.getElementById('expCsv').getAttribute('href'),
      overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      heights: ['on', 'off', 'q', 'src', 'go', 'expCsv', 'expJson'].map((id) => document.getElementById(id).getBoundingClientRect().height),
    }));
    assert.match(metrics.summary, /Showing 1 of 1 matching/);
    assert.ok(metrics.docsText.includes('local-notes/handover.md') && !metrics.docsText.includes('docs/adr/077'));
    assert.equal(metrics.href, '/api/dev-workspace-index/export?format=csv&source=local-notes');
    assert.equal(metrics.overflowX, false, `zero horizontal overflow at ${width}x${height}`);
    assert.ok(metrics.heights.every((h) => h >= 44), `all controls >= 44px at ${width}x${height}`);

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.click('#expCsv'),
    ]);
    assert.equal(download.suggestedFilename(), 'dev-workspace-index.csv');
    const csv = fs.readFileSync(await download.path(), 'utf8');
    assert.ok(csv.includes('doc-note-1') && csv.includes("'=HYPERLINK(") && !csv.includes('doc-adr-077'));

    await page.click('#docs li button');
    await page.waitForFunction(() => document.getElementById('out').textContent.includes('doc-note-1'));
    assert.deepEqual(errors, [], `zero console/page errors at ${width}x${height}`);
  } finally {
    await context.close();
  }
}

test('Chromium 1440x900 and 412x915 filter indexed documents and download native CSV attachment', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dwi-browser-'));
  const file = path.join(tmp, 'index.json');
  fs.writeFileSync(file, JSON.stringify({
    collection: 'dev-workspace-local',
    generated_at: '2026-12-19T12:00:00.000Z',
    counts: { documents: 2, chunks: 2, skipped: 0 },
    documents: [
      { doc_id: 'doc-adr-077', path: 'docs/adr/077-platform.md', title: 'ADR-077 Platform', source: 'checkout', chunks: [{ id: 'c1', text: 'Super-admin gate.' }] },
      { doc_id: 'doc-note-1', path: 'local-notes/handover.md', title: '=HYPERLINK("https://evil.example","Handover")', source: 'local-notes', chunks: [{ id: 'c2', text: 'Tonight handover doc-note-1.' }] },
    ],
  }));
  const prevPath = process.env.OSHAL_DEV_WORKSPACE_INDEX_PATH;
  const prevEnabled = process.env.OSHAL_DEV_WORKSPACE_INDEX_ENABLED;
  process.env.OSHAL_DEV_WORKSPACE_INDEX_PATH = file;
  process.env.OSHAL_DEV_WORKSPACE_INDEX_ENABLED = 'true';
  const server = buildServer(file);
  const browser = await chromium.launch({ headless: true });
  try {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    await runViewport(browser, base, 1440, 900);
    await runViewport(browser, base, 412, 915);
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
    if (prevPath === undefined) delete process.env.OSHAL_DEV_WORKSPACE_INDEX_PATH;
    else process.env.OSHAL_DEV_WORKSPACE_INDEX_PATH = prevPath;
    if (prevEnabled === undefined) delete process.env.OSHAL_DEV_WORKSPACE_INDEX_ENABLED;
    else process.env.OSHAL_DEV_WORKSPACE_INDEX_ENABLED = prevEnabled;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
