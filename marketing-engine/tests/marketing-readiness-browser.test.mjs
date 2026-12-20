import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
const pkgDir = join(here, '..');
const { ORIGIN, playwright, sideways } = require('./browser/today-phone-fixture.cjs');
const PAGE = join(pkgDir, 'tools', 'marketing-engine.html');

let browser;
before(async () => { browser = await playwright().chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

async function openChannelsHarness(viewport, responses) {
  const phone = viewport.width <= 640;
  const context = await browser.newContext({
    viewport,
    isMobile: phone,
    hasTouch: phone,
    deviceScaleFactor: phone ? 2 : 1,
  });
  const errors = [];
  const dialogs = [];
  let readinessCalls = 0;

  await context.route('**/*', (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin !== ORIGIN) return route.abort();
    const json = (status, body) => route.fulfill({
      status,
      contentType: 'application/json',
      body: JSON.stringify(body),
    });
    if (url.pathname === '/api/marketing') {
      return route.fulfill({ status: 200, path: PAGE, contentType: 'text/html; charset=utf-8' });
    }
    if (url.pathname.startsWith('/shared/ui/')) {
      return route.fulfill({
        status: 200,
        contentType: url.pathname.endsWith('.css') ? 'text/css' : 'application/javascript',
        body: '',
      });
    }
    if (url.pathname === '/cockpit/js/app-workflows.js') {
      return route.fulfill({
        status: 200,
        contentType: 'application/javascript',
        body: 'export function mountConnectedActions(){return Promise.resolve();}',
      });
    }
    if (url.pathname === '/cockpit/js/app-handoff.js') {
      return route.fulfill({
        status: 200,
        contentType: 'application/javascript',
        body: 'export function receiveHandoff(){return Promise.resolve(null);}',
      });
    }
    if (url.pathname === '/api/marketing/overview') {
      return json(200, {
        campaigns: [{ campaign_id: 'c1', name: 'Launch Q4', product: 'Open Swarm', stage: 1, status: 'active' }],
        channels: [{ channel: 'email', enabled: true, daily_cap: 0, standing_authorization: false }],
        scorecard: [],
        pendingProposals: [],
        experiments: [],
        recentRuns: [],
      });
    }
    if (url.pathname === '/api/marketing-engine/readiness') {
      const idx = Math.min(readinessCalls, responses.length - 1);
      readinessCalls += 1;
      const next = responses[idx];
      return json(next.status, next.body);
    }
    return json(200, { items: [] });
  });

  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  page.on('dialog', (d) => { dialogs.push(d.message()); d.dismiss(); });
  await page.goto(`${ORIGIN}/api/marketing`, { waitUntil: 'load' });
  await page.waitForSelector('#tab-channels');
  return { context, page, errors, dialogs, getCalls: () => readinessCalls };
}

const PARTIAL_READY = {
  status: 200,
  body: {
    campaign: { ready: true, detail: '1 campaigns, 1 active.' },
    channels: { ready: false, detail: 'email is enabled with a daily cap of 0 — zero means nothing sends.' },
    sender: { ready: false, detail: 'No sender address set and Resend is not connected.' },
  },
};

const ALL_READY = {
  status: 200,
  body: {
    campaign: { ready: true, detail: '1 campaigns, 1 active.' },
    channels: { ready: true, detail: 'email armed (cap 10/day).' },
    sender: { ready: true, detail: 'Sender address set and Resend connected.' },
  },
};

test('1440x900 desktop Channels: #readinessCard surfaces cap-0 trap, refreshes to 3/3 ready, and handles 503 honestly', async () => {
  const { context, page, errors, dialogs, getCalls } = await openChannelsHarness(
    { width: 1440, height: 900 },
    [PARTIAL_READY, ALL_READY, { status: 503, body: { error: 'service_unavailable' } }],
  );
  try {
    assert.equal(getCalls(), 0, 'readiness must not fire before Channels tab is opened');
    await page.click('#tab-channels');
    await page.waitForSelector('#pane-channels.on #readinessCard [data-readiness-probe="channels"]');

    assert.match(await page.textContent('#readinessSummaryBadge'), /1 \/ 3 ready — setup needed/);
    assert.match(
      await page.textContent('[data-readiness-probe="channels"]'),
      /daily cap of 0 — zero means nothing sends/,
    );

    await page.click('#btnCheckReadiness');
    await page.waitForFunction(
      () => /3 \/ 3 ready/.test(document.getElementById('readinessSummaryBadge')?.textContent || ''),
      null,
      { timeout: 5000 },
    );
    assert.match(await page.textContent('[data-readiness-probe="sender"]'), /Ready/);

    await page.click('#btnCheckReadiness');
    await page.waitForFunction(
      () => /Readiness unavailable/.test(document.getElementById('readinessSummaryBadge')?.textContent || ''),
      null,
      { timeout: 5000 },
    );
    assert.match(await page.textContent('#readinessErr'), /HTTP 503/);

    const fit = await sideways(page.mainFrame());
    assert.ok(fit.scrollWidth <= fit.clientWidth, `desktop overflow (${fit.scrollWidth} > ${fit.clientWidth})`);
    assert.deepEqual(dialogs, []);
    const nonHttpErrors = errors.filter((e) => !/Failed to load resource: the server responded with a status of 503/.test(e));
    assert.deepEqual(nonHttpErrors, [], `unexpected desktop errors: ${nonHttpErrors.join('; ')}`);
  } finally {
    await context.close();
  }
});

test('412x915 phone Channels: #btnCheckReadiness >= 44px with zero horizontal overflow', async () => {
  const { context, page, errors, dialogs } = await openChannelsHarness(
    { width: 412, height: 915 },
    [PARTIAL_READY, ALL_READY],
  );
  try {
    await page.click('#tab-channels');
    await page.waitForSelector('#pane-channels.on #readinessCard [data-readiness-probe="campaign"]');

    const btnBox = await page.locator('#btnCheckReadiness').boundingBox();
    assert.ok(btnBox && btnBox.height >= 44, `phone #btnCheckReadiness height >= 44px (got ${btnBox?.height})`);

    await page.click('#btnCheckReadiness');
    await page.waitForFunction(
      () => /3 \/ 3 ready/.test(document.getElementById('readinessSummaryBadge')?.textContent || ''),
      null,
      { timeout: 5000 },
    );

    const fit = await sideways(page.mainFrame());
    assert.ok(fit.scrollWidth <= fit.clientWidth, `phone overflow (${fit.scrollWidth} > ${fit.clientWidth})`);
    assert.deepEqual(dialogs, []);
    assert.deepEqual(errors, [], `unexpected phone errors: ${errors.join('; ')}`);
  } finally {
    await context.close();
  }
});
