import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PKG = path.resolve(__dirname, '..');
const HTML_PATH = path.join(PKG, 'tools', 'switchboard-compose.html');
const require = createRequire(import.meta.url);

function loadPlaywright() {
  const roots = [
    process.env.STORE_CI_TOOLCHAIN,
    process.env.OSHAL_CORE_ROOT && path.join(process.env.OSHAL_CORE_ROOT, 'node_modules'),
    path.resolve(PKG, '../scripts/toolchain/node_modules'),
  ].filter(Boolean);
  for (const root of roots) {
    const candidate = path.join(root, 'playwright');
    if (fs.existsSync(candidate)) return require(candidate);
  }
  return require('playwright');
}

const { chromium } = loadPlaywright();
const ORIGIN = 'http://switchboard-media-e2e.test';
const SAMPLE_MP4 = Buffer.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32, 0x00, 0x00, 0x00, 0x00]);
const SAMPLE_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO7Z0lQAAAAASUVORK5CYII=', 'base64');

async function openCompose(browser, viewport, isMobile, query = '') {
  const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
  const page = await context.newPage();
  const errors = [];
  const published = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

  await context.route(`${ORIGIN}/**`, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const p = url.pathname;
    if (p === '/api/switchboard/compose') {
      return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: fs.readFileSync(HTML_PATH, 'utf8') });
    }
    if (p === '/api/artifacts/art-video-1') {
      return route.fulfill({ status: 200, contentType: 'video/mp4', body: SAMPLE_MP4 });
    }
    if (p === '/api/switchboard/workspaces') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ workspaces: [] }) });
    }
    if (p === '/api/switchboard/compose/targets') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          targets: [
            { platform: 'x', label: 'X', limit: 280, publishable: true, connected: true, inWorkspace: true },
            { platform: 'linkedin', label: 'LinkedIn', limit: 3000, publishable: true, connected: true, inWorkspace: true },
            { platform: 'facebook', label: 'Facebook', limit: 63206, publishable: true, connected: true, inWorkspace: true },
          ],
        }),
      });
    }
    if (p === '/api/switchboard/compose/publish' && req.method() === 'POST') {
      const body = req.postDataJSON() || {};
      published.push(body);
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, target: body.platform, postId: 'post-1', mediaId: 'm-1' }) });
    }
    if (p === '/cockpit/js/app-handoff.js') return route.fulfill({ status: 200, contentType: 'application/javascript', body: 'export function receiveHandoff() {}' });
    if (p === '/cockpit/js/app-workflows.js') return route.fulfill({ status: 200, contentType: 'application/javascript', body: 'export async function mountConnectedActions() {}' });
    if (p.endsWith('.css')) return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
    if (p.endsWith('.js')) return route.fulfill({ status: 200, contentType: 'application/javascript', body: '' });
    return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
  });

  await page.goto(`${ORIGIN}/api/switchboard/compose${query}`, { waitUntil: 'load' });
  await page.locator('#plats .plat').first().waitFor();
  return { context, page, errors, published };
}

let browser;
before(async () => { browser = await chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

test('desktop 1440x900: ADR-139 ?artifact= MP4 intake attaches video, sends mediaRef to X and LinkedIn, keeps Facebook text-only, and swaps cleanly to PNG', async () => {
  const { context, page, errors, published } = await openCompose(browser, { width: 1440, height: 900 }, false, '?artifact=art-video-1');
  try {
    await page.locator('#attachBar:not([hidden])').waitFor();
    await page.locator('#attachVideo:not([hidden])').waitFor();
    assert.match(await page.locator('#attachWords').textContent(), /MP4 video.*X and LinkedIn/);

    // Switch on Same text everywhere and generate cards for X, LinkedIn, and Facebook.
    await page.locator('#sameTextSwitch').click();
    await page.locator('#src').fill('New product demo clip is live.');
    await page.locator('#src').dispatchEvent('input');
    await page.locator('#variantsWrap .vcard[data-platform="linkedin"]').waitFor();

    assert.match(await page.locator('.vcard[data-platform="x"] .medianote').textContent(), /Posts with the attached video/);
    assert.match(await page.locator('.vcard[data-platform="linkedin"] .medianote').textContent(), /Posts with the attached video/);
    assert.match(await page.locator('.vcard[data-platform="facebook"] .medianote').textContent(), /Posts without the video/);

    // Confirm publish on LinkedIn with the attached MP4.
    await page.locator('.vcard[data-platform="linkedin"] .pubbtn').click();
    await page.locator('.vcard[data-platform="linkedin"] .doconfirm').click();
    await page.locator('.vcard[data-platform="linkedin"] .res.ok').waitFor();
    assert.equal(published.length, 1);
    assert.equal(published[0].platform, 'linkedin');
    assert.match(published[0].mediaRef, /^data:video\/mp4;base64,/);

    // Replace attachment with a local PNG via #mediaFileInput and publish to X.
    await page.locator('#mediaFileInput').setInputFiles({ name: 'poster.png', mimeType: 'image/png', buffer: SAMPLE_PNG });
    await page.locator('#attachThumb:not([hidden])').waitFor();
    assert.match(await page.locator('#attachTitle').textContent(), /poster\.png/);
    await page.locator('.vcard[data-platform="x"] .pubbtn').click();
    await page.locator('.vcard[data-platform="x"] .doconfirm').click();
    await page.locator('.vcard[data-platform="x"] .res.ok').waitFor();
    assert.equal(published.length, 2);
    assert.equal(published[1].platform, 'x');
    assert.match(published[1].mediaRef, /^data:image\/png;base64,/);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('phone 412x915: media upload and attachment controls meet >= 44px touch targets with zero overflow', async () => {
  const { context, page, errors } = await openCompose(browser, { width: 412, height: 915 }, true, '?artifact=art-video-1');
  try {
    await page.locator('#attachBar:not([hidden])').waitFor();
    const metrics = await page.evaluate(() => {
      const box = (id) => {
        const el = document.getElementById(id);
        const r = el.getBoundingClientRect();
        return { id, h: Math.round(r.height), w: Math.round(r.width) };
      };
      return {
        upload: box('mediaUploadLabel'),
        remove: box('attachRemove'),
        scrollW: document.documentElement.scrollWidth,
        clientW: document.documentElement.clientWidth,
      };
    });
    assert.ok(metrics.scrollW <= metrics.clientW + 1, `zero phone overflow (${metrics.scrollW} <= ${metrics.clientW})`);
    assert.ok(metrics.upload.h >= 44, `#mediaUploadLabel height >= 44px (${metrics.upload.h})`);
    assert.ok(metrics.remove.h >= 44, `#attachRemove height >= 44px (${metrics.remove.h})`);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});
