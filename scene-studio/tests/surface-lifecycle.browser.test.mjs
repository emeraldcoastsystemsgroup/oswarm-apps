import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Module, { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PKG = path.resolve(HERE, '..');
const REPO = path.resolve(PKG, '..');
const PLATFORM = process.env.OSHAL_KERNEL_PLATFORM || process.env.OSHAL_PLATFORM_ROOT;
assert.ok(
  PLATFORM && fs.existsSync(path.join(PLATFORM, 'src/shared/ui/js/editor-foundation.js')),
  'Set OSHAL_KERNEL_PLATFORM (or OSHAL_PLATFORM_ROOT) to the kernel platform tree that ships the shared editor',
);

const toolchain = createRequire(path.join(process.env.STORE_CI_TOOLCHAIN || path.join(REPO, 'scripts/toolchain'), 'package.json'));
const express = toolchain('express');
const { chromium } = toolchain('playwright');
const require = createRequire(import.meta.url);

function loadSceneRoutes() {
  const stubs = {
    '@/shared/logger': { createChildLogger: () => ({ debug() {}, info() {}, warn() {}, error() {} }) },
    '@/shared/security/explicit-write-confirmation': {
      hasExplicitWriteConfirmation: (body) => Boolean(body && body.confirm === true),
      confirmationRequiredPayload: (guard, action) => ({ error: 'confirmation_required', guard, message: `${action} requires confirm: true.` }),
    },
  };
  const originalLoad = Module._load;
  Module._load = function patched(request, parent, isMain) {
    if (stubs[request]) return stubs[request];
    if (!request.startsWith('.') && !path.isAbsolute(request) && !request.startsWith('node:') && !Module.builtinModules.includes(request) && String(parent?.filename || '').startsWith(PKG + path.sep)) {
      return originalLoad.call(this, toolchain.resolve(request), parent, isMain);
    }
    return originalLoad.call(this, request, parent, isMain);
  };
  try {
    return require(path.join(PKG, 'routes', 'scene-studio-routes.js')).createSceneStudioRoutes;
  } finally {
    Module._load = originalLoad;
  }
}

const createSceneStudioRoutes = loadSceneRoutes();
const { HASH, fakePool, fakeEngine } = require('./scene.fixture.cjs');

let engine, browser, dataRoot;
const servers = [];

before(async () => {
  engine = await fakeEngine({ fn: () => ({ text: 'ok', isError: false, changed: false, delta: { added: [], modified: [], deleted: [] } }) });
  dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'scene-lifecycle-'));
  browser = await chromium.launch({ headless: true });
}, { timeout: 120000 });

after(async () => {
  await browser?.close();
  for (const s of servers) { s.closeAllConnections(); await new Promise((r) => s.close(r)); }
  engine?.close();
  if (dataRoot) fs.rmSync(dataRoot, { recursive: true, force: true });
}, { timeout: 60000 });

async function startStudio() {
  const app = express();
  app.get('/favicon.ico', (_req, res) => res.status(204).end());
  app.get('/api/jarvis/', (_req, res) => res.type('text/html').send('<!doctype html><html><body></body></html>'));
  app.use((req, _res, next) => { req.oidc = { user: { sub: 'lifecycle-owner' }, isAuthenticated: () => true }; next(); });
  app.use(express.json({ limit: '1mb' }));
  app.use('/shared/ui', express.static(path.join(PLATFORM, 'src/shared/ui')));
  app.use('/cockpit/css/themes', express.static(path.join(PLATFORM, 'src/pages/cockpit/css/themes')));
  app.use('/api/scene-studio', createSceneStudioRoutes({ pool: fakePool(), appPackageDir: PKG }, {
    dataRoot, env: { SCENE_STUDIO_ENGINE_ADDR: `127.0.0.1:${engine.port}` }, engineBuild: HASH,
  }));
  const server = app.listen(0, '127.0.0.1');
  servers.push(server);
  await new Promise((r) => server.once('listening', r));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, suffix, body) => {
    const res = await fetch(`${origin}/api/scene-studio${suffix}`, {
      method,
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const json = await res.json();
    assert.ok(res.ok, `${method} ${suffix}: ${res.status} ${JSON.stringify(json)}`);
    return json;
  };
  return { origin, call };
}

async function openStudioPage(origin, { width = 1440, height = 900, phone = false, query = '', fastPoll = false, fastList = false } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, isMobile: phone, hasTouch: phone });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    if (/Failed to load resource: the server responded with a status of 404/.test(m.text())) return;
    errors.push(`console: ${m.text()}`);
  });
  page.on('response', (res) => {
    if (res.status() >= 400) errors.push(`HTTP ${res.status()} ${res.url()}`);
  });
  await page.addInitScript(({ speedPoll, speedList }) => {
    try { localStorage.setItem('cockpit-theme', 'light-blue'); } catch {}
    const origTimeout = window.setTimeout;
    const origInterval = window.setInterval;
    window.setTimeout = (fn, delay, ...rest) => origTimeout(fn, delay === 4000 ? (speedPoll ? 120 : 3600000) : delay, ...rest);
    window.setInterval = (fn, delay, ...rest) => origInterval(fn, delay >= 4000 ? (speedList ? 120 : 3600000) : delay, ...rest);
  }, { speedPoll: fastPoll, speedList: fastList });
  await page.goto(`${origin}/api/scene-studio/app${query}`);
  await page.locator('.ef-shell').waitFor({ timeout: 15000 });
  return { context, page, errors };
}

async function assertNoOverflow(page, label) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  assert.equal(overflow, false, `${label}: zero horizontal overflow`);
}

test('B5: late replies for another project (detail and file read) never repaint the open project', { timeout: 60000 }, async () => {
  const s = await startStudio();
  const alpha = (await s.call('POST', '/projects', { kind: 'godot', title: 'Alpha Scene', template: '3d' })).project;
  const beta = (await s.call('POST', '/projects', { kind: 'godot', title: 'Beta Scene', template: '3d' })).project;
  await s.call('PUT', `/projects/${beta.projectId}/files`, { path: 'main.tscn', text: '[gd_scene format=3]\n[node name="BetaRoot" type="Node3D"]\n' });

  const { context, page, errors } = await openStudioPage(s.origin, { width: 1440, height: 900 });
  try {
    let releaseAlphaDetail;
    const alphaDetailGate = new Promise((r) => { releaseAlphaDetail = r; });
    let alphaHeld = false;
    await page.route(`**/api/scene-studio/projects/${alpha.projectId}`, async (route) => {
      if (route.request().method() === 'GET' && !alphaHeld) {
        alphaHeld = true;
        await alphaDetailGate;
      }
      await route.continue();
    });

    await page.waitForFunction(() => document.querySelectorAll('#home-cards .scene-card').length === 2);
    await page.locator('#home-cards .scene-card', { hasText: 'Alpha Scene' }).click();
    await page.waitForFunction(() => true);
    await page.locator('#home-cards .scene-card', { hasText: 'Beta Scene' }).click();
    await page.waitForFunction(() => document.querySelector('#project-heading')?.textContent === 'Beta Scene');
    await page.getByRole('tab', { name: 'Script & build' }).click();
    await page.locator('#file-list .path', { hasText: 'main.tscn' }).click();
    await page.waitForFunction(() => document.querySelector('#file-text')?.value.includes('BetaRoot'));

    releaseAlphaDetail();
    await page.waitForTimeout(300);
    assert.equal(await page.textContent('#project-heading'), 'Beta Scene', 'late Alpha detail reply did not repaint Beta');
    assert.equal(await page.textContent('#project-rev'), 'revision 2', 'Beta revision stayed intact');
    assert.match(await page.inputValue('#file-text'), /BetaRoot/, 'Beta file content stayed intact');
    assert.ok(page.url().includes(`project=${beta.projectId}`), 'URL stayed on Beta');
    await assertNoOverflow(page, 'desktop 1440x900 late-reply');
    assert.deepEqual(errors, [], `zero errors: ${errors.join('; ')}`);
  } finally {
    await context.close();
  }
});

test('B5: live poll pulls a director revision without reload, refreshes clean open file, and preserves unsaved local edits', { timeout: 60000 }, async () => {
  const s = await startStudio();
  const alpha = (await s.call('POST', '/projects', { kind: 'godot', title: 'Polled Scene', template: '3d' })).project;
  const { context, page, errors } = await openStudioPage(s.origin, {
    width: 1440, height: 900, query: `?project=${alpha.projectId}`, fastPoll: true,
  });
  try {
    await page.waitForFunction(() => document.querySelector('#project-rev')?.textContent === 'revision 1');
    await page.getByRole('tab', { name: 'Script & build' }).click();
    await page.locator('#file-list .path', { hasText: 'main.tscn' }).click();
    await page.waitForFunction(() => document.querySelector('#file-text')?.value.includes('gd_scene'));

    await s.call('PUT', `/projects/${alpha.projectId}/files`, { path: 'main.tscn', text: '[gd_scene format=3]\n[node name="DirectorLamp" type="OmniLight3D"]\n' });
    await page.waitForFunction(() => document.querySelector('#project-rev')?.textContent === 'revision 2', null, { timeout: 10000 });
    await page.waitForFunction(() => document.querySelector('#file-text')?.value.includes('DirectorLamp'), null, { timeout: 10000 });
    assert.match(await page.textContent('#status'), /Updated to revision 2/);
    assert.match(await page.textContent('#project-list'), /r2/);

    await page.locator('#file-text').fill('[gd_scene format=3]\n[node name="UnsavedUserEdit" type="Node3D"]\n');
    await s.call('PUT', `/projects/${alpha.projectId}/files`, { path: 'main.tscn', text: '[gd_scene format=3]\n[node name="DirectorV3" type="Node3D"]\n' });
    await page.waitForFunction(() => document.querySelector('#project-rev')?.textContent === 'revision 3', null, { timeout: 10000 });
    assert.match(await page.inputValue('#file-text'), /UnsavedUserEdit/, 'unsaved user draft survived live poll revision advance');
    assert.deepEqual(errors, [], `zero errors: ${errors.join('; ')}`);
  } finally {
    await context.close();
  }
});

async function toggleAncestorsOf(page, id, open) {
  await page.evaluate(({ elId, shouldOpen }) => {
    let cur = document.getElementById(elId);
    while (cur) {
      if (cur.tagName === 'DETAILS') cur.open = shouldOpen;
      cur = cur.parentElement;
    }
  }, { elId: id, shouldOpen: open });
}

async function holdStaleProjectList(page, staleProjects) {
  let releaseStaleList, staleCaught;
  const staleListGate = new Promise((r) => { releaseStaleList = r; });
  const staleSeen = new Promise((r) => { staleCaught = r; });
  let heldFirstList = false;
  await page.route('**/api/scene-studio/projects', async (route) => {
    if (route.request().method() === 'GET' && !heldFirstList) {
      heldFirstList = true;
      staleCaught();
      await staleListGate;
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ projects: staleProjects }) });
      return;
    }
    await route.continue();
  });
  await staleSeen;
  return releaseStaleList;
}

async function runRestoreAndDeleteLifecycle(s, { width, height, phone }) {
  const keep = (await s.call('POST', '/projects', { kind: 'godot', title: 'Keep Scene', template: '3d' })).project;
  const target = (await s.call('POST', '/projects', { kind: 'godot', title: 'Restore Delete Target', template: '3d' })).project;
  await s.call('PUT', `/projects/${target.projectId}/files`, { path: 'main.tscn', text: '[gd_scene format=3]\n[node name="ModifiedV2" type="Node3D"]\n' });
  const { context, page, errors } = await openStudioPage(s.origin, {
    width, height, phone, query: `?project=${target.projectId}`, fastList: true,
  });
  try {
    await page.waitForFunction(() => document.querySelector('#project-rev')?.textContent === 'revision 2');
    await page.getByRole('tab', { name: 'Script & build' }).click();
    await page.locator('#file-list .path', { hasText: 'main.tscn' }).click();
    await page.waitForFunction(() => document.querySelector('#file-text')?.value.includes('ModifiedV2'));
    await assertNoOverflow(page, `${width}x${height} open project`);

    await toggleAncestorsOf(page, 'revision-list', true);
    await page.locator('#revision-list li', { hasText: 'r1' }).locator('button', { hasText: 'Restore' }).click();
    await page.locator('#action-sheet-ok').click();
    await page.waitForFunction(() => document.querySelector('#project-rev')?.textContent === 'revision 3', null, { timeout: 10000 });
    await page.waitForFunction(() => !document.querySelector('#file-text')?.value.includes('ModifiedV2'), null, { timeout: 10000 });
    await toggleAncestorsOf(page, 'revision-list', false);
    assert.match(await page.textContent('#project-list'), /Restore Delete Target.*r3/);

    const releaseStaleList = await holdStaleProjectList(page, [target, keep]);
    await toggleAncestorsOf(page, 'delete-project', true);
    await page.locator('#delete-project').click();
    await page.locator('#action-sheet-ok').click();
    await page.waitForFunction(() => !document.getElementById('home-list').hidden && document.querySelectorAll('#home-cards .scene-card').length === 1, null, { timeout: 10000 });
    releaseStaleList();
    await page.waitForTimeout(300);
    const titles = await page.locator('#home-cards .scene-card-title').allTextContents();
    assert.deepEqual(titles, ['Keep Scene'], `${width}x${height}: deleted project removed and late GET /projects never resurrected it`);
    await assertNoOverflow(page, `${width}x${height} after delete`);
    assert.deepEqual(errors, [], `${width}x${height}: zero errors: ${errors.join('; ')}`);
  } finally {
    await context.close();
  }
}

test('B5: Restore and Delete update the list cleanly at 1440x900 desktop and 412x915 phone', { timeout: 90000 }, async () => {
  await runRestoreAndDeleteLifecycle(await startStudio(), { width: 1440, height: 900, phone: false });
  await runRestoreAndDeleteLifecycle(await startStudio(), { width: 412, height: 915, phone: true });
});
