/**
 * -----------------------------------------------------------------------------
 * @module dev-workspace-brief-browser.test
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const PKG = path.resolve(__dirname, '..');
const {
  CALLER_OVERRIDE_HEADERS,
  createDevWorkspaceIndexRoutes,
  documentsToMarkdown,
  scrubWorkspaceText,
} = require(path.join(PKG, 'routes', 'dev-workspace'));

delete process.env.DISPLAY;
delete process.env.WAYLAND_DISPLAY;

const FAKE_BEARER = 'Bearer ' + 'replaceWithFixtureWsJwt77';
const SILENT = { debug() {}, info() {}, warn() {}, error() {} };
const ADMIN = { sub: 'admin-wave130', issuer: 'https://identity.example.test', isActive: true };
const MEMBER = { sub: 'member-wave130', issuer: 'https://identity.example.test', isActive: true };

function loadToolchain(pkg) {
  const roots = [
    process.env.STORE_CI_TOOLCHAIN,
    process.env.OSHAL_CORE_ROOT && path.join(process.env.OSHAL_CORE_ROOT, 'node_modules'),
    path.resolve(PKG, '../scripts/toolchain/node_modules'),
  ].filter(Boolean);
  for (const root of roots) {
    const candidate = path.join(root, pkg);
    if (fs.existsSync(candidate)) return require(candidate);
  }
  return require(pkg);
}

const { chromium } = loadToolchain('playwright');

function sampleIndex() {
  return {
    collection: 'dev-workspace-local',
    generated_at: '2026-12-19T12:00:00.000Z',
    counts: { documents: 2, chunks: 3, skipped: 0 },
    documents: [
      {
        doc_id: 'doc-adr-077',
        path: 'docs/adr/077-platform.md',
        title: `ADR-077 ${FAKE_BEARER}`,
        source: 'checkout',
        chunks: [{ id: 'c1', text: 'Super-admin double gate.' }, { id: 'c2', text: 'Same-origin POST.' }],
      },
      {
        doc_id: 'doc-note-1',
        path: 'local-notes/handover.md',
        title: 'Tonight Handover token=replace-secret-ws',
        source: 'local-notes',
        chunks: [{ id: 'c3', text: 'Handover verification notes.' }],
      },
    ],
  };
}

function buildServer(actorRef) {
  const handler = createDevWorkspaceIndexRoutes({
    appPackageDir: PKG,
    authorization: { currentActor: () => actorRef.current },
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
      const fakeReq = {
        method: req.method,
        url: url.slice('/api/dev-workspace-index'.length) || '/',
        protocol: 'http',
        body,
        headers: req.headers,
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
      handler(fakeReq, fakeRes, () => { res.writeHead(404); res.end('not found'); });
    });
  });
}

test('scrubWorkspaceText, documentsToMarkdown, and authorization.yaml bindings (<= 256) work deterministically', () => {
  assert.equal(CALLER_OVERRIDE_HEADERS.length, 7);
  const scrubbed = scrubWorkspaceText(`${FAKE_BEARER} api_key=replace-key`);
  assert.doesNotMatch(scrubbed, /replaceWithFixture|replace-key/);

  const md = documentsToMarkdown({
    collection: 'dev-workspace-local',
    sources: { checkout: 1, 'local-notes': 1 },
    filters: { source: 'local-notes', q: '' },
    total: 2,
    matched: 1,
    documents: [{ doc_id: 'doc-note-1', path: 'local-notes/handover.md', title: 'Handover token=replace-x', source: 'local-notes', chunkCount: 1 }],
  }, '2026-12-19T12:00:00.000Z');
  assert.match(md, /^# Developer Workspace Index Brief\n/);
  assert.doesNotMatch(md, /replace-x/);

  const authz = fs.readFileSync(path.join(PKG, 'authorization.yaml'), 'utf8');
  assert.match(authz, /method: GET, path: \/summary, allOf: \[workspace\.read\]/);
  assert.match(authz, /method: HEAD, path: \/summary, allOf: \[workspace\.read\]/);
  const count = (authz.match(/method:\s*(GET|HEAD|POST|PUT|PATCH|DELETE)/g) || []).length;
  assert.ok(count <= 256, `bindings.http (${count}) <= 256`);
});

async function verifyHttpContract(base, actorRef) {
  actorRef.current = null;
  assert.equal((await fetch(`${base}/api/dev-workspace-index/summary`)).status, 401);
  actorRef.current = MEMBER;
  assert.equal((await fetch(`${base}/api/dev-workspace-index/summary`)).status, 403);
  actorRef.current = ADMIN;
  assert.equal((await fetch(`${base}/api/dev-workspace-index/summary`)).status, 403);

  const on = await fetch(`${base}/api/dev-workspace-index/dev-mode`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: base, 'sec-fetch-site': 'same-origin', 'x-oshal-dev-workspace': '1' },
    body: JSON.stringify({ action: 'developer-workspace.dev-mode' }),
  });
  assert.equal(on.status, 200);

  for (const h of CALLER_OVERRIDE_HEADERS) {
    const r = await fetch(`${base}/api/dev-workspace-index/summary`, { headers: { [h]: 'spoof' } });
    assert.equal(r.status, 400, `summary refuses ${h}`);
    assert.equal((await r.json()).error, 'caller_override_refused');
    const rMd = await fetch(`${base}/api/dev-workspace-index/export?format=md`, { headers: { [h]: 'spoof' } });
    assert.equal(rMd.status, 400, `export?format=md refuses ${h}`);
  }
  assert.equal((await fetch(`${base}/api/dev-workspace-index/summary?owner=bob`)).status, 400);
  assert.equal((await fetch(`${base}/api/dev-workspace-index/export?format=md&extra=1`)).status, 400);

  for (const method of ['GET', 'HEAD']) {
    const sumRes = await fetch(`${base}/api/dev-workspace-index/summary?source=local-notes`, { method });
    assert.equal(sumRes.status, 200, `${method} /summary`);
    assert.equal(sumRes.headers.get('cache-control'), 'private, no-store');
    assert.equal(sumRes.headers.get('x-content-type-options'), 'nosniff');
    const sumText = await sumRes.text();
    if (method === 'HEAD') assert.equal(sumText.length, 0);
    else assert.equal(JSON.parse(sumText).matched, 1);

    const mdRes = await fetch(`${base}/api/dev-workspace-index/export?format=md`, { method });
    assert.equal(mdRes.status, 200, `${method} /export?format=md`);
    assert.equal(mdRes.headers.get('cache-control'), 'private, no-store');
    assert.equal(mdRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(mdRes.headers.get('content-disposition'), 'attachment; filename="dev-workspace-index.md"');
    const mdText = await mdRes.text();
    if (method === 'HEAD') assert.equal(mdText.length, 0);
    else assert.doesNotMatch(mdText, /replaceWithFixture|replace-secret-ws/);
  }
}

async function runViewport(browser, base, label, viewport, isMobile) {
  const ctx = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
  const page = await ctx.newPage();
  const errors = [];
  const failedReqs = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  page.on('response', (r) => { if (r.status() >= 400) failedReqs.push(`${r.status()} ${r.url()}`); });
  try {
    await page.goto(`${base}/api/dev-workspace-index/app`, { waitUntil: 'networkidle' });
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'skipWorkspace');

    await page.locator('#srcChips .dw-chip').first().waitFor({ state: 'visible', timeout: 10000 });
    const notesChip = page.locator('#srcChips .dw-chip[data-source="local-notes"]');
    await notesChip.click();
    await page.waitForFunction(() => document.querySelectorAll('#docs li').length === 1);
    assert.equal(await page.locator('#srcChips .dw-chip[data-source="local-notes"]').getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('#src').inputValue(), 'local-notes');

    const mdHref = await page.locator('#expMd').getAttribute('href');
    assert.equal(mdHref, '/api/dev-workspace-index/export?format=md&source=local-notes');
    const mdRes = await ctx.request.get(`${base}${mdHref}`);
    assert.equal(mdRes.status(), 200);
    assert.equal(mdRes.headers()['cache-control'], 'private, no-store');
    assert.equal(mdRes.headers()['x-content-type-options'], 'nosniff');
    assert.equal(mdRes.headers()['content-disposition'], 'attachment; filename="dev-workspace-index.md"');
    assert.doesNotMatch(await mdRes.text(), /replace-secret-ws|doc-adr-077/);

    const metrics = await page.evaluate(() => {
      const ids = ['on', 'off', 'q', 'src', 'go', 'expCsv', 'expJson', 'expMd'];
      const heights = Object.fromEntries(ids.map((id) => [id, Math.round(document.getElementById(id).getBoundingClientRect().height)]));
      const chipHeights = Array.from(document.querySelectorAll('#srcChips .dw-chip')).map((el) => Math.round(el.getBoundingClientRect().height));
      return { overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1, heights, chipHeights };
    });
    assert.equal(metrics.overflowX, false, `zero horizontal overflow at ${label}`);
    for (const [id, h] of Object.entries(metrics.heights)) assert.ok(h >= 44, `${label} #${id} >= 44px (${h})`);
    for (const h of metrics.chipHeights) assert.ok(h >= 44, `${label} chip >= 44px (${h})`);
    assert.deepEqual(failedReqs, [], `zero failed responses: ${failedReqs.join('; ')}`);
    assert.deepEqual(errors, [], `zero console/page errors: ${errors.join('; ')}`);
  } finally {
    await ctx.close();
  }
}

test('HTTP guards plus Chromium 1440x900 and 412x915 E2E verify /summary, Brief (.md), skip link, and source chips', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dwi-brief-'));
  const file = path.join(tmp, 'index.json');
  fs.writeFileSync(file, JSON.stringify(sampleIndex()));
  const prevPath = process.env.OSHAL_DEV_WORKSPACE_INDEX_PATH;
  const prevEnabled = process.env.OSHAL_DEV_WORKSPACE_INDEX_ENABLED;
  process.env.OSHAL_DEV_WORKSPACE_INDEX_PATH = file;
  process.env.OSHAL_DEV_WORKSPACE_INDEX_ENABLED = 'true';
  const actorRef = { current: ADMIN };
  const server = buildServer(actorRef);
  const browser = await chromium.launch({ headless: true });
  try {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    await verifyHttpContract(base, actorRef);
    await runViewport(browser, base, 'desktop 1440x900', { width: 1440, height: 900 }, false);
    await runViewport(browser, base, 'phone 412x915', { width: 412, height: 915 }, true);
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
