'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

delete process.env.DISPLAY;
delete process.env.WAYLAND_DISPLAY;

const PKG_ROOT = path.resolve(__dirname, '..');
const STORE_ROOT = path.resolve(PKG_ROOT, '..');
const CANDIDATES = [
  process.env.STORE_CI_TOOLCHAIN,
  process.env.OSHAL_FRAMEWORK,
  process.env.OSHAL_CORE_ROOT,
  path.join(STORE_ROOT, 'scripts/toolchain'),
  '/app',
].filter(Boolean);
const DEPS_ROOT = CANDIDATES.map(dir => path.resolve(dir)).find(dir => fs.existsSync(path.join(dir, 'node_modules/express')));
assert.ok(DEPS_ROOT, 'Missing express/playwright toolchain root');
const depsRequire = Module.createRequire(path.join(DEPS_ROOT, 'package.json'));
const express = depsRequire('express');
const originalLoad = Module._load;
Module._load = function patchedLoad(request, parent, isMain) {
  if (request === 'express') return express;
  return originalLoad.call(this, request, parent, isMain);
};
const { chromium } = depsRequire('playwright');

const THEME_CSS = 'html[data-theme="light-blue"]{--bg-primary:rgb(244,248,252);--bg-secondary:rgb(234,241,248);--bg-card:rgb(255,255,255);--border-color:rgb(214,226,240);--text-primary:rgb(15,23,42);--text-secondary:rgb(51,65,85);--text-muted:rgb(71,85,105);--accent-primary:rgb(37,99,235);--text-on-accent:rgb(255,255,255);}';
const TOKENS_CSS = ':where(:root,[data-theme]){--ds-page:var(--bg-primary);--ds-surface:var(--bg-card);--ds-surface-2:var(--bg-secondary);--ds-edge:var(--border-color);--ds-ink:var(--text-primary);--ds-ink-2:var(--text-secondary);--ds-radius-s:6px;--ds-radius-m:10px;--ds-radius-l:14px;--ds-target:44px;}';

function loadRoutes() {
  const routePath = path.join(PKG_ROOT, 'routes/futures-research-routes.js');
  delete require.cache[require.resolve(routePath)];
  return require(routePath);
}

function sampleState() {
  return {
    tickets: [
      { ticketId: 't-es-open', ticketType: 'futures-research', title: '=HYPERLINK("https://evil.example","ES window")', status: 'awaiting_approval', position: { name: 'review' }, createdAt: '2026-12-18T10:00:00Z' },
      { ticketId: 't-cl-done', ticketType: 'futures-research', title: 'CL walk-forward audit', status: 'done', position: { name: 'complete' }, createdAt: '2026-12-17T10:00:00Z' },
      { ticketId: 't-mes-fail', ticketType: 'futures-research', title: '+CMD|MES lag failure', status: 'failed', position: { name: 'ingest' }, createdAt: '2026-12-16T10:00:00Z' },
      { ticketId: 't-foreign', ticketType: 'build', title: 'Ignored build ticket', status: 'running', createdAt: '2026-12-18T11:00:00Z' },
    ],
    futures: {
      ok: true,
      schedule: { id: 'native', status: 'saved' },
      runs: [
        { runId: 'run-es-01', status: 'completed', createdAt: '2026-12-18T08:00:00Z', markets: [{ root: 'ES', quality: { sampleStatus: 'sufficient', minOosTradesPerWindow: 15 } }], review: { status: 'awaiting_approval', ticketId: 't-es-open', result: { summary: 'ES regular-hours opening range held positive expectancy.', evidence: ['ES:sha-es-01'] } } },
        { runId: 'run-mes-02', status: 'completed', createdAt: '2026-12-17T08:00:00Z', markets: [{ root: 'MES', quality: { sampleStatus: 'insufficient', minOosTradesPerWindow: 6 } }], review: { status: 'done', ticketId: 't-mes-done', result: { summary: 'MES micro sample remained thin across night session.', evidence: ['MES:sha-mes-02'] } } },
        { runId: 'run-cl-03', status: 'completed', createdAt: '2026-12-16T08:00:00Z', markets: [{ root: 'CL', quality: { sampleStatus: 'sufficient', minOosTradesPerWindow: 12 } }], review: { status: 'done', ticketId: 't-cl-done', result: { summary: 'CL inventory window stayed within lag threshold.', evidence: ['CL:sha-cl-03'] } } },
      ],
    },
    predictions: [
      { predictionId: 'p-es', contract: 'ESZ26', status: 'graded', issuedAt: '2026-12-18T09:00:00Z', snapshot: { horizonHours: 24, observation: { bias: 'long' } }, outcome: { signedTicks: 4.5, correct: true } },
      { predictionId: 'p-mes', contract: 'MESZ26', status: 'graded', issuedAt: '2026-12-18T09:00:00Z', snapshot: { horizonHours: 24, observation: { bias: 'short' } }, outcome: { signedTicks: -2.0, correct: false } },
      { predictionId: 'p-cl', contract: 'CLZ26', status: 'pending', issuedAt: '2026-12-18T09:00:00Z', snapshot: { horizonHours: 12, observation: { bias: 'long' } }, outcome: null },
    ],
  };
}

function buildApp(state) {
  const { createFuturesResearchRoutes } = loadRoutes();
  const app = express();
  app.use((req, _res, next) => {
    const cookieSub = /(?:^|;\s*)fr_test_sub=([^;]+)/.exec(String(req.headers.cookie || ''))?.[1] || '';
    const sub = req.headers['x-test-sub'] || cookieSub;
    req.oidc = typeof sub === 'string' && sub.trim()
      ? { isAuthenticated: () => true, user: { sub: sub.trim() } }
      : { isAuthenticated: () => false };
    next();
  });
  app.get('/shared/ui/css/surface-themes.css', (_req, res) => res.type('text/css').send(THEME_CSS));
  app.get('/shared/ui/css/design-tokens.css', (_req, res) => res.type('text/css').send(TOKENS_CSS));
  app.get('/shared/ui/js/surface-theme.js', (_req, res) => res.type('text/javascript').send(''));
  app.use('/api/futures-research', createFuturesResearchRoutes({
    appPackageDir: PKG_ROOT,
    ticketService: { listTickets: async () => state.tickets },
  }));
  app.get('/api/tickets', (_req, res) => res.json({ tickets: state.tickets }));
  app.get('/api/trading/autopilot/futures', (_req, res) => res.json(state.futures));
  app.get('/api/trading/autopilot/futures/predictions', (_req, res) => res.json({ predictions: state.predictions }));
  return app;
}

async function withServer(state, fn) {
  const server = await new Promise(resolve => { const s = buildApp(state).listen(0, '127.0.0.1', () => resolve(s)); });
  try {
    await fn(`http://127.0.0.1:${server.address().port}`);
  } finally {
    await new Promise((resolve, reject) => server.close(err => err ? reject(err) : resolve()));
  }
}

test('pure helpers filter queue rows and neutralize spreadsheet formulas in CSV export', () => {
  const { normalizeQueueFilter, filterFuturesQueue, renderFuturesExportCsv, buildFuturesExportPayload, findCallerOverrideHeader } = loadRoutes();
  assert.deepEqual(normalizeQueueFilter({ status: 'AWAITING_REVIEW', q: '  ES  ' }), { ok: true, filter: { status: 'awaiting_review', q: 'ES' } });
  assert.equal(normalizeQueueFilter({ status: 'unknown' }).ok, false);
  assert.deepEqual(normalizeQueueFilter({ ownerSub: 'bob' }), { ok: false, error: 'unsupported_query_param', param: 'ownerSub' });
  assert.deepEqual(normalizeQueueFilter({ status: ['open', 'failed'] }), { ok: false, error: 'invalid_query_param', param: 'status' });
  assert.equal(findCallerOverrideHeader({ 'X-Owner-Sub': 'bob' }), 'x-owner-sub');
  assert.equal(findCallerOverrideHeader({ accept: 'application/json' }), null);
  const rows = [
    { ticketId: 't-1', status: 'awaiting_approval', phase: 'review', title: '=SUM(A1:A2)', createdAt: '2026-12-18T10:00:00.000Z', updatedAt: null },
    { ticketId: 't-2', status: 'done', phase: 'complete', title: '@ALERT', createdAt: '2026-12-17T10:00:00.000Z', updatedAt: null },
    { ticketId: 't-3', status: 'failed', phase: 'ingest', title: '-1+2', createdAt: '2026-12-16T10:00:00.000Z', updatedAt: null },
  ];
  assert.deepEqual(filterFuturesQueue(rows, { status: 'awaiting_review', q: '' }).map(r => r.ticketId), ['t-1']);
  assert.deepEqual(filterFuturesQueue(rows, { status: 'all', q: 'ingest' }).map(r => r.ticketId), ['t-3']);
  const payload = buildFuturesExportPayload({ counts: { total: 3, open: 2, awaitingReview: 1, running: 0, completed: 1, failed: 1 }, queue: rows }, { status: 'all', q: '' }, rows, '2026-12-19T00:00:00.000Z');
  assert.equal(payload.schema, 'oshal.futures-research.queue.v1');
  assert.equal(payload.version, '1.2.2');
  const csv = renderFuturesExportCsv(rows);
  assert.match(csv, /^ticket_id,status,phase,title,created_at,updated_at,posture,execution_authorized\r\n/);
  assert.ok(csv.includes("'=SUM(A1:A2)"), 'leading = neutralized');
  assert.ok(csv.includes("'@ALERT"), 'leading @ neutralized');
  assert.ok(csv.includes("'-1+2"), 'leading - neutralized');
  assert.ok(csv.includes('research-only,false'));
});

test('GET/HEAD /overview and GET/HEAD /export enforce auth, strict query allowlist, override-header rejection, and attachments', async () => {
  const state = sampleState();
  const OVERRIDE_HEADERS = ['x-oshal-user-sub', 'x-user-sub', 'x-owner-sub', 'x-forwarded-user', 'x-tenant-id', 'x-act-as'];
  await withServer(state, async base => {
    for (const [method, url] of [
      ['GET', '/api/futures-research/overview'],
      ['HEAD', '/api/futures-research/overview'],
      ['GET', '/api/futures-research/export?format=csv'],
      ['HEAD', '/api/futures-research/export?format=csv'],
    ]) {
      const unauth = await fetch(base + url, { method });
      assert.equal(unauth.status, 401, `${method} ${url} rejects anonymous`);
      assert.equal(unauth.headers.get('cache-control'), 'private, no-store');
    }
    const headers = { 'x-test-sub': 'alice' };
    for (const badHeader of OVERRIDE_HEADERS) {
      const h = { ...headers, [badHeader]: 'bob' };
      const ovBad = await fetch(`${base}/api/futures-research/overview`, { headers: h });
      assert.equal(ovBad.status, 400, `overview rejects ${badHeader}`);
      const exBad = await fetch(`${base}/api/futures-research/export?format=json`, { headers: h });
      assert.equal(exBad.status, 400, `export rejects ${badHeader}`);
    }
    for (const badUrl of [
      '/api/futures-research/overview?status=bogus',
      '/api/futures-research/overview?ownerSub=bob',
      '/api/futures-research/overview?status=open&status=failed',
      '/api/futures-research/export?format=xml',
      '/api/futures-research/export?status=bogus',
      '/api/futures-research/export?format=csv&userSub=bob',
      '/api/futures-research/export?format=csv&format=json',
    ]) {
      assert.equal((await fetch(base + badUrl, { headers })).status, 400, `${badUrl} rejected with 400`);
    }

    const headOv = await fetch(`${base}/api/futures-research/overview?status=awaiting_review&q=ES`, { method: 'HEAD', headers });
    assert.equal(headOv.status, 200);
    assert.equal(headOv.headers.get('cache-control'), 'private, no-store');
    assert.equal(headOv.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(headOv.headers.get('x-export-count'), '1');
    assert.ok(Number(headOv.headers.get('content-length')) > 50);
    assert.equal(await headOv.text(), '');

    const ovRes = await fetch(`${base}/api/futures-research/overview?status=awaiting_review&q=ES`, { headers });
    assert.equal(ovRes.headers.get('cache-control'), 'private, no-store');
    assert.equal(ovRes.headers.get('x-export-count'), '1');
    const ov = await ovRes.json();
    assert.equal(ov.version, '1.2.2');
    assert.equal(ov.matched, 1);
    assert.deepEqual(ov.queue.map(r => r.ticketId), ['t-es-open']);

    const headCsv = await fetch(`${base}/api/futures-research/export?format=csv`, { method: 'HEAD', headers });
    assert.equal(headCsv.status, 200);
    assert.equal(headCsv.headers.get('cache-control'), 'private, no-store');
    assert.equal(headCsv.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(headCsv.headers.get('x-export-count'), '3');
    assert.equal(headCsv.headers.get('content-disposition'), 'attachment; filename="futures-research-queue.csv"');
    assert.ok(Number(headCsv.headers.get('content-length')) > 50);
    assert.equal(await headCsv.text(), '');

    const csvRes = await fetch(`${base}/api/futures-research/export?format=csv&status=awaiting_review`, { headers });
    assert.equal(csvRes.status, 200);
    assert.equal(csvRes.headers.get('x-export-count'), '1');
    const csv = await csvRes.text();
    assert.ok(csv.includes('t-es-open'));
    assert.ok(csv.includes("'=HYPERLINK("), 'formula injection neutralized in HTTP CSV');
    assert.ok(!csv.includes('t-cl-done'));

    const jsonRes = await fetch(`${base}/api/futures-research/export?format=json&q=CL`, { headers });
    assert.equal(jsonRes.status, 200);
    assert.equal(jsonRes.headers.get('cache-control'), 'private, no-store');
    assert.equal(jsonRes.headers.get('x-export-count'), '1');
    assert.equal(jsonRes.headers.get('content-disposition'), 'attachment; filename="futures-research-queue.json"');
    const payload = await jsonRes.json();
    assert.equal(payload.schema, 'oshal.futures-research.queue.v1');
    assert.equal(payload.version, '1.2.2');
    assert.equal(payload.executionAuthorized, false);
    assert.equal(payload.matched, 1);
    assert.equal(payload.queue[0].ticketId, 't-cl-done');
  });
});

async function runViewportFlow(browser, base, width, height) {
  const context = await browser.newContext({
    viewport: { width, height },
    isMobile: width < 600,
    hasTouch: width < 600,
    acceptDownloads: true,
    extraHTTPHeaders: { 'x-test-sub': 'alice' },
  });
  await context.addCookies([{ name: 'fr_test_sub', value: 'alice', url: base }]);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', err => errors.push(err.message));
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
  try {
    await page.goto(`${base}/api/futures-research/app`, { waitUntil: 'networkidle' });
    const initialA11y = await page.evaluate(() => ({
      skipHref: document.querySelector('a.skip-link')?.getAttribute('href'),
      summaryText: document.getElementById('frSummaryChips')?.textContent || '',
    }));
    assert.equal(initialA11y.skipHref, '#futuresResearchApp');
    assert.match(initialA11y.summaryText, /Studies:\s*3\/3/);

    await page.focus('#frRootChips button[data-root=""]');
    await page.keyboard.press('ArrowRight');
    const focusedRoot = await page.evaluate(() => document.activeElement?.getAttribute('data-root'));
    assert.equal(focusedRoot, 'MES', `ArrowRight roves root chip focus at ${width}x${height}`);

    await page.click('#frRootChips button[data-root="ES"]');
    const esState = await page.evaluate(() => ({
      studiesText: document.getElementById('frStudiesBody').innerText,
      forwardText: document.getElementById('frForwardBody').innerText,
      summaryText: document.getElementById('frSummaryChips')?.textContent || '',
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
      controlHeights: [...document.querySelectorAll('button, a.fr-link-btn, input, select')]
        .filter(el => el.offsetParent !== null)
        .map(el => el.getBoundingClientRect().height),
    }));
    assert.match(esState.summaryText, /Studies:\s*1\/3/);
    assert.match(esState.summaryText, /Root:\s*\/ES/);
    assert.ok(esState.studiesText.includes('run-es-01') && !esState.studiesText.includes('run-mes-02'), `/ES isolates ES study at ${width}x${height}`);
    assert.ok(esState.forwardText.includes('ESZ26') && !esState.forwardText.includes('MESZ26'), `/ES isolates ESZ26 without matching MESZ26 at ${width}x${height}`);
    assert.ok(esState.scrollWidth <= esState.clientWidth, `zero horizontal overflow at ${width}x${height}`);
    assert.ok(esState.controlHeights.every(h => h >= 44), `all visible controls >= 44px at ${width}x${height}`);

    await page.selectOption('#frStatusFilter', 'awaiting_review');
    await page.fill('#frSearchInput', 'ES');
    const href = await page.getAttribute('#frExportCsv', 'href');
    assert.equal(href, '/api/futures-research/export?status=awaiting_review&q=ES&format=csv');

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.click('#frExportCsv'),
    ]);
    assert.equal(download.suggestedFilename(), 'futures-research-queue.csv');
    const downloadedPath = await download.path();
    const csvText = fs.readFileSync(downloadedPath, 'utf8');
    assert.ok(csvText.includes('t-es-open') && csvText.includes("'=HYPERLINK(") && !csvText.includes('t-cl-done'));

    await page.focus('#frSearchInput');
    await page.keyboard.press('Escape');
    assert.equal(await page.inputValue('#frSearchInput'), '', `Escape clears search input at ${width}x${height}`);

    await page.click('#frClearFiltersBtn');
    const afterClear = await page.evaluate(() => ({
      studiesText: document.getElementById('frStudiesBody').innerText,
      clearHidden: document.getElementById('frClearFiltersBtn').hidden,
    }));
    assert.equal(afterClear.clearHidden, true);
    assert.ok(afterClear.studiesText.includes('run-mes-02') && afterClear.studiesText.includes('run-cl-03'));
    assert.deepEqual(errors, [], `zero console/page errors at ${width}x${height}`);
  } finally {
    await context.close();
  }
}

test('Chromium 1440x900 and 412x915 filter studies/queue/forward calls and download native CSV attachment', async () => {
  const state = sampleState();
  await withServer(state, async base => {
    const browser = await chromium.launch({ headless: true });
    try {
      await runViewportFlow(browser, base, 1440, 900);
      await runViewportFlow(browser, base, 412, 915);
    } finally {
      await browser.close();
    }
  });
});
