/**
 * -----------------------------------------------------------------------------
 * @module audio-catalog-summary-head.test
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { SecurityMiddleware } = require('../lib/security.js');
const { MACRO_PRESETS } = require('../routes/audio-macro-presets.js');
const exportLib = require('../lib/session_export.js');
const { playwright, toneWav, studioFixture } = require('./fixtures/studio-server.cjs');

test('session_export unit: summarizeAudioStudio, parseCatalogFilter, and buildProjectsCatalogJson enforce honest telemetry and allowlisting', () => {
  assert.deepEqual(exportLib.parseCatalogFilter({ q: '  Anthem  ' }), { ok: true, q: 'Anthem' });
  assert.equal(exportLib.parseCatalogFilter({ ownerSub: 'bob' }).ok, false);
  assert.equal(exportLib.parseCatalogFilter({ q: 'a'.repeat(121) }).ok, false);

  const projects = [
    { id: 'p-1', title: 'Podcast Intro', revision: 2, tempo: 118, sampleRate: 48000, owner_sub: 'secret-sub', stems: [{ id: 's1' }, { id: 's2' }] },
    { id: 'p-2', title: 'Acoustic Demo', revision: 1, tempo: 96, sampleRate: 44100, stems: [] },
  ];
  const mixdowns = [
    { id: 'm-1', projectId: 'p-1', format: 'wav', durationSeconds: 12.5, lufsIntegrated: -14.2, truePeakDb: -1.1 },
    { id: 'm-2', projectId: 'p-1', format: 'mp3', durationSeconds: 12.5, lufsIntegrated: -13.8, truePeakDb: -0.9 },
  ];

  const sum = exportLib.summarizeAudioStudio(projects, mixdowns, MACRO_PRESETS, '2026-12-19T19:00:00.000Z');
  assert.equal(JSON.stringify(sum).includes('secret-sub'), false);
  assert.deepEqual(sum.summary, {
    projectCount: 2, totalStems: 2, mixdownCount: 2, wavCount: 1, mp3Count: 1,
    totalMixdownDurationSeconds: 25, avgLufs: -14, minLufs: -14.2, maxLufs: -13.8, maxTruePeakDb: -0.9,
  });
  assert.ok(sum.presets.length >= 6);

  const empty = exportLib.summarizeAudioStudio([{ id: 'p-empty', title: 'Blank', stems: [] }], [], MACRO_PRESETS);
  assert.equal(empty.summary.avgLufs, null);
  assert.equal(empty.summary.minLufs, null);
  assert.equal(empty.summary.maxLufs, null);
  assert.equal(empty.summary.maxTruePeakDb, null);

  const cat = exportLib.buildProjectsCatalogJson(projects, mixdowns, MACRO_PRESETS, { q: 'podcast' }, '2026-12-19T19:05:00.000Z');
  assert.equal(cat.summary.projectCount, 1);
  assert.equal(cat.summary.mixdownCount, 2);
  assert.equal(cat.projects[0].title, 'Podcast Intro');
});

async function seedStudioData(fixture) {
  const created1 = await fixture.call('POST', '/api/audio/editor/agent-projects', { title: 'Synth Anthem', tempo: 128, sampleRate: 48000 });
  assert.equal(created1.status, 201);
  const p1 = created1.body.project.id;
  const stemRes = await fixture.call('POST', `/api/audio/editor/projects/${p1}/stems`, {
    name: 'Lead Vocal', trackName: 'vocals', audioBase64: toneWav().toString('base64'), mimeType: 'audio/wav',
  });
  assert.equal(stemRes.status, 201);
  const wavRender = await fixture.call('POST', `/api/audio/editor/projects/${p1}/render`, { format: 'wav' });
  assert.equal(wavRender.status, 201);
  const mp3Render = await fixture.call('POST', `/api/audio/editor/projects/${p1}/render`, { format: 'mp3' });
  assert.equal(mp3Render.status, 201);

  const created2 = await fixture.call('POST', '/api/audio/editor/agent-projects', { title: 'Podcast Episode 9', tempo: 100, sampleRate: 48000 });
  assert.equal(created2.status, 201);
  return { p1, p2: created2.body.project.id };
}

test('Audio catalog summary, catalog JSON export, and HEAD export routes enforce RBAC, owner isolation, and headers', async (t) => {
  const fixture = await studioFixture();
  t.after(() => fixture.close());
  const { p1 } = await seedStudioData(fixture);
  const foreignToken = SecurityMiddleware.generateToken({ sub: 'foreign-audio-owner', role: 'editor' });

  for (const route of ['/api/audio/editor/catalog/summary', '/api/audio/editor/catalog/export.json']) {
    assert.equal((await fetch(`${fixture.base}${route}`)).status, 401);
    assert.equal((await fetch(`${fixture.base}${route}`, { headers: { authorization: `Bearer ${fixture.viewerToken}` } })).status, 403);
    assert.equal((await fetch(`${fixture.base}${route}?ownerSub=foreign`, { headers: { authorization: `Bearer ${fixture.token}` } })).status, 400);
  }

  const sumRes = await fetch(`${fixture.base}/api/audio/editor/catalog/summary`, { headers: { authorization: `Bearer ${fixture.token}` } });
  assert.equal(sumRes.status, 200);
  assert.equal(sumRes.headers.get('cache-control'), 'private, no-store');
  assert.equal(sumRes.headers.get('x-content-type-options'), 'nosniff');
  const sum = await sumRes.json();
  assert.equal(sum.summary.projectCount, 2);
  assert.equal(sum.summary.wavCount, 1);
  assert.equal(sum.summary.mp3Count, 1);

  const foreignSum = await fetch(`${fixture.base}/api/audio/editor/catalog/summary`, { headers: { authorization: `Bearer ${foreignToken}` } });
  assert.equal((await foreignSum.json()).summary.projectCount, 0);

  const catRes = await fetch(`${fixture.base}/api/audio/editor/catalog/export.json?q=Podcast`, { headers: { authorization: `Bearer ${fixture.token}` } });
  assert.equal(catRes.status, 200);
  assert.equal(catRes.headers.get('content-disposition'), 'attachment; filename="audio-sessions-catalog.json"');
  assert.equal(catRes.headers.get('cache-control'), 'private, no-store');
  assert.equal(catRes.headers.get('x-content-type-options'), 'nosniff');
  const cat = await catRes.json();
  assert.equal(cat.summary.projectCount, 1);
  assert.equal(cat.projects[0].title, 'Podcast Episode 9');

  for (const [route, disp] of [
    ['/api/audio/editor/catalog/summary', null],
    ['/api/audio/editor/catalog/export.json?q=Synth', 'attachment; filename="audio-sessions-catalog.json"'],
    [`/api/audio/editor/projects/${p1}/mix-sheet.csv`, 'attachment; filename="audio-mix-sheet.csv"'],
    [`/api/audio/editor/projects/${p1}/mixdowns.csv`, 'attachment; filename="audio-mixdowns.csv"'],
    [`/api/audio/editor/projects/${p1}/report.json`, 'attachment; filename="audio-session-report.json"'],
  ]) {
    const h = await fetch(`${fixture.base}${route}`, { method: 'HEAD', headers: { authorization: `Bearer ${fixture.token}` } });
    assert.equal(h.status, 200, `HEAD ${route} should succeed`);
    assert.equal(await h.text(), '', `HEAD ${route} must emit an empty body`);
    assert.equal(h.headers.get('x-content-type-options'), 'nosniff');
    if (disp) assert.equal(h.headers.get('content-disposition'), disp);
  }
});

async function verifyAudioViewport(browser, fixture, viewport, isMobile) {
  const ctx = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
  await fixture.authenticate(ctx);
  const page = await ctx.newPage();
  const pageErrors = [], consoleErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });

  await page.goto(`${fixture.base}/api/audio/ui`, { waitUntil: 'networkidle' });
  if (isMobile) await page.click('#btn-nav-sources-view');
  await page.waitForSelector('#session-catalog-summary');
  assert.match(await page.locator('#session-catalog-summary').textContent(), /2 sessions/);

  await page.fill('#input-project-filter', 'Podcast');
  assert.match(await page.locator('#session-catalog-summary').textContent(), /1 of 2 sessions/);
  const href = await page.locator('#link-export-sessions-json').getAttribute('href');
  assert.equal(href, '/api/audio/editor/catalog/export.json?q=Podcast');
  const dl = await page.evaluate(async (u) => {
    const r = await fetch(u);
    return { status: r.status, disp: r.headers.get('content-disposition'), body: await r.json() };
  }, href);
  assert.equal(dl.status, 200);
  assert.equal(dl.disp, 'attachment; filename="audio-sessions-catalog.json"');
  assert.equal(dl.body.projects.length, 1);

  await page.fill('#input-project-filter', '');
  await page.locator('#projects-tbody tr', { hasText: 'Synth Anthem' }).click();
  if (isMobile) {
    const catBox = await page.locator('#link-export-sessions-json').boundingBox();
    assert.ok(catBox && catBox.height >= 44 && catBox.width >= 44, `catalog export link too small: ${JSON.stringify(catBox)}`);
    await page.click('#btn-nav-editor-view');
  }
  await page.waitForSelector('#select-mixdown-format-filter');
  await page.waitForFunction(() => document.querySelectorAll('#mixdown-history-list .mixdown-row').length === 2);
  await page.selectOption('#select-mixdown-format-filter', 'mp3');
  assert.equal(await page.locator('#mixdown-history-list .mixdown-row').count(), 1);
  assert.match(await page.locator('#mixdown-history-list').textContent(), /MP3/);
  await page.selectOption('#select-mixdown-format-filter', 'wav');
  assert.equal(await page.locator('#mixdown-history-list .mixdown-row').count(), 1);
  assert.match(await page.locator('#mixdown-history-list').textContent(), /WAV/);
  if (isMobile) {
    const selBox = await page.locator('#select-mixdown-format-filter').boundingBox();
    assert.ok(selBox && selBox.height >= 44, `format filter too small on phone: ${JSON.stringify(selBox)}`);
  }

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(overflow <= 1, `horizontal overflow ${overflow}px at ${viewport.width}x${viewport.height}`);
  assert.deepEqual(pageErrors, []);
  assert.deepEqual(consoleErrors, []);
  await ctx.close();
}

for (const [viewport, isMobile] of [[{ width: 1440, height: 900 }, false], [{ width: 412, height: 915 }, true]]) {
  test(`${viewport.width}x${viewport.height}: Sessions catalog summary/export and Rendered masters WAV/MP3 filter work cleanly`, async (t) => {
    const fixture = await studioFixture();
    await seedStudioData(fixture);
    const browser = await playwright().chromium.launch({ headless: true });
    t.after(async () => { await browser.close(); await fixture.close(); });
    await verifyAudioViewport(browser, fixture, viewport, isMobile);
  });
}
