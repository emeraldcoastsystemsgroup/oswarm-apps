/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                  | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Real Playwright Chromium test at 1440x900 and 390x844 over a local HTTP server proving Career Settings shows the current apply computer with platform label ("Career applies from desk-pc, your Windows computer"), switches computers via PUT /api/apply-operator/workers, updates the line to "Career applies from workstation, your Linux computer", and has zero console/page errors and zero horizontal overflow.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { playwright } from './helpers/ux-page.mjs';

const toolsDir = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'tools');
const ABLE = ['holds-person-mark', 'browser-apply'];

const SIZES = [
  ['desktop-1440x900', { viewport: { width: 1440, height: 900 } }],
  ['phone-390x844', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }],
];

function startFixtureServer() {
  const workers = [
    {
      id: 'win-desk-1',
      clientId: 'win-desk-1',
      kind: 'orbit',
      hostname: 'desk-pc',
      platform: 'windows',
      arch: 'x64',
      connected: true,
      canControl: true,
      available: true,
      tools: ['browser.control'],
      features: ABLE,
    },
    {
      id: 'linux-ws-2',
      clientId: 'linux-ws-2',
      kind: 'orbit',
      hostname: 'workstation',
      platform: 'linux',
      arch: 'x64',
      connected: true,
      canControl: true,
      available: true,
      tools: ['browser.control'],
      features: ABLE,
    },
  ];
  let selectedDeviceId = 'win-desk-1';
  const puts = [];

  const workersPayload = () => {
    const hit = workers.find((w) => w.id === selectedDeviceId) || null;
    return {
      workers,
      selectionConfigured: true,
      selectedDeviceId,
      selectedDeviceName: hit?.hostname || null,
      defaultClientId: hit?.available ? hit.id : null,
      available: hit?.available === true,
      reason: null,
      observedBrowserNodes: [],
    };
  };

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const p = url.pathname;
    const sendJson = (body, status = 200) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(body));
    };

    if (p === '/api/career-hunter/settings' || p === '/settings') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(readFileSync(join(toolsDir, 'career-settings.html')));
      return;
    }

    const asset = p.match(/^\/api\/career-hunter\/static\/([\w.-]+)$/);
    if (asset && existsSync(join(toolsDir, asset[1]))) {
      const ext = asset[1].split('.').pop();
      const contentType = ext === 'css' ? 'text/css; charset=utf-8'
        : ext === 'json' ? 'application/json; charset=utf-8'
        : 'application/javascript; charset=utf-8';
      res.writeHead(200, { 'Content-Type': contentType });
      res.end(readFileSync(join(toolsDir, asset[1])));
      return;
    }

    if (p.startsWith('/shared/') || p.startsWith('/cockpit/') || p.startsWith('/ui/')) {
      res.writeHead(200, { 'Content-Type': p.endsWith('.css') ? 'text/css' : 'application/javascript' });
      res.end('');
      return;
    }

    if (p === '/api/apply-operator/workers') {
      if (req.method === 'GET') return sendJson(workersPayload());
      if (req.method === 'PUT') {
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
        puts.push(body);
        if (!workers.some((w) => w.id === body.deviceId)) {
          return sendJson({ error: 'deny_tier', detail: 'Unknown device.' }, 403);
        }
        selectedDeviceId = body.deviceId;
        return sendJson(workersPayload());
      }
      return sendJson({ error: 'method_not_allowed' }, 405);
    }

    if (p === '/api/career-hunter/companies-admin') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<!doctype html>');
      return;
    }
    if (p === '/api/career-hunter/companies-admin/list') return sendJson({ companies: [] });
    if (p === '/api/career-hunter/run/refresh') {
      return sendJson({ running: false, refreshMode: 'installation-managed', manualRefreshAvailable: false, observationAvailable: false });
    }
    if (p === '/api/career-hunter/title-profile/state') {
      return sendJson({ remoteOnly: false, titleTerms: ['Operations Manager'], searchScope: { near: 'Denver, CO', radiusMiles: 50, includeRemote: true } });
    }
    if (p === '/api/career-hunter/workflow/state') return sendJson({ enabled: false, mode: 'review' });
    if (p === '/api/career-hunter/settings/state') return sendJson({ anthropicConnected: false, firecrawlSet: false });
    if (p === '/api/career-hunter/settings/targets') return sendJson({ targets: [] });
    if (p === '/api/career-hunter/artifacts') return sendJson({ importedJobs: [] });
    if (p === '/api/v1/agent/schedules') return sendJson({ schedules: [] });
    if (p === '/api/providers/access') return sendJson({ hasActive: true });
    if (p === '/api/auth/user') return sendJson({ authenticated: true, sub: 'settings-test-user' });
    if (p === '/api/guest/session') return sendJson({ guest: false });

    return sendJson({});
  });

  return new Promise((resolveReady) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolveReady({
        origin: `http://127.0.0.1:${port}`,
        puts,
        reset: () => { selectedDeviceId = 'win-desk-1'; puts.length = 0; },
        close: () => new Promise((done) => server.close(done)),
      });
    });
  });
}

let browser, fixture;
before(async () => {
  browser = await playwright().chromium.launch({ headless: true });
  fixture = await startFixtureServer();
});
after(async () => {
  await browser?.close();
  await fixture?.close();
});

for (const [label, size] of SIZES) {
  test(`${label}: Career Settings shows current apply computer and switches via PUT /api/apply-operator/workers with zero errors and zero overflow`, async () => {
    fixture.reset();
    const context = await browser.newContext({ ...size, locale: 'en-US', timezoneId: 'UTC' });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
    });

    try {
      await page.goto(`${fixture.origin}/api/career-hunter/settings`, { waitUntil: 'load' });
      const home = page.getByRole('list', { name: 'Settings sections' });
      await home.waitFor();

      // Reachable directly from Settings home list.
      const deviceLink = page.locator('#applyDeviceLink');
      await deviceLink.waitFor();
      await page.waitForFunction(() => /Career applies from desk-pc, your Windows computer/.test(document.querySelector('#applyDeviceLink')?.textContent || ''));
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true, 'no overflow on Settings home');

      if (size.hasTouch) await deviceLink.tap(); else await deviceLink.click();

      const fromLine = page.locator('#settingsApplyDevice #applyReadyFrom');
      await fromLine.waitFor();
      assert.equal((await fromLine.innerText()).replace(/\s+/g, ' ').trim(), 'Career applies from desk-pc, your Windows computer');
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true, 'no overflow on refresh section');

      const changeBtn = page.locator('#settingsApplyDevice').getByRole('button', { name: 'Change computer' });
      if (size.hasTouch) await changeBtn.tap(); else await changeBtn.click();

      const list = page.locator('#settingsApplyDevice #applyReadyFromList');
      await list.waitFor();
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true, 'no overflow with computer switcher open');

      const useLinux = list.getByRole('button', { name: 'Use workstation, your Linux computer' });
      if (size.hasTouch) await useLinux.tap(); else await useLinux.click();

      await page.locator('#settingsApplyDevice #applyReadyFrom', { hasText: 'workstation, your Linux computer' }).waitFor();
      assert.equal((await fromLine.innerText()).replace(/\s+/g, ' ').trim(), 'Career applies from workstation, your Linux computer');
      assert.deepEqual(fixture.puts, [{ deviceId: 'linux-ws-2' }]);
      assert.match(await page.locator('#settingsApplyDeviceNotice').innerText(), /Career applies from workstation, your Linux computer now\./);

      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true, 'no overflow after switching computer');
      assert.deepEqual(errors, [], `unexpected browser errors: ${errors.join('; ')}`);
    } finally {
      await context.close();
    }
  });
}
