/**
 * -----------------------------------------------------------------------------
 * @module audio-mixdown-history-export-browser.test
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { SecurityMiddleware } = require('../lib/security.js');
const exportLib = require('../lib/session_export.js');
const { playwright, toneWav, studioFixture } = require('./fixtures/studio-server.cjs');

test('session_export unit: formula neutralization, query guard, Mix Sheet CSV, Mixdowns CSV, and Session Report JSON', () => {
  assert.equal(exportLib.csvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.equal(exportLib.csvCell('+Lead, Vox'), `"'` + `+Lead, Vox"`);
  assert.equal(exportLib.validateExportQuery({}).ok, true);
  assert.equal(exportLib.validateExportQuery({ ownerSub: 'other' }).ok, false);

  const project = {
    id: 'proj-1',
    title: '=CMD Studio Mix',
    revision: 3,
    tempo: 124,
    sampleRate: 48000,
    owner_sub: 'secret-owner',
    master: { masterGainDb: -0.5, targetLufs: -14.0 },
    stems: [
      { id: 's1', name: '=CMD Vocals', trackName: 'vocals', gainDb: 1.5, pan: -0.15, eqLowDb: -1.0, eqMidDb: 2.0, eqHighDb: 1.5, compRatio: 3.5, reverbMix: 0.12, hpf: true, ducking: false, muted: false, solo: false, durationSeconds: 4.0 },
      { id: 's2', name: 'Bass, Sub', trackName: 'bass', gainDb: -2.0, pan: 0, eqLowDb: 2.5, eqMidDb: 0, eqHighDb: -1.0, compRatio: 4.0, reverbMix: 0, hpf: false, ducking: true, muted: true, solo: false, durationSeconds: 4.0 },
    ],
  };
  const mixdowns = [
    { id: 'm1', blobHash: 'abc123', format: 'wav', durationSeconds: 4.0, sampleRate: 48000, lufsIntegrated: -14.02, truePeakDb: -1.05, createdAt: '2026-12-19T12:00:00.000Z' },
  ];

  const mixCsv = exportLib.stemsToMixSheetCsv(project);
  const mixLines = mixCsv.trimEnd().split('\r\n');
  assert.equal(mixLines[0], 'Track,Role,Gain dB,Pan,EQ Low dB,EQ Mid dB,EQ High dB,Comp Ratio,Reverb Mix,HPF 85Hz,Ducking,Muted,Solo,Duration (s)');
  assert.equal(mixLines[1], "'=CMD Vocals,vocals,1.5,-0.15,-1.0,2.0,1.5,3.50,0.12,yes,no,no,no,4.000");
  assert.equal(mixLines[2], '"Bass, Sub",bass,-2.0,0.00,2.5,0.0,-1.0,4.00,0.00,no,yes,yes,no,4.000');

  const dlCsv = exportLib.mixdownsToCsv(mixdowns);
  const dlLines = dlCsv.trimEnd().split('\r\n');
  assert.equal(dlLines[0], 'Rendered At,Format,Duration (s),Sample Rate (Hz),Integrated LUFS,True Peak (dBTP),Download Path');
  assert.equal(dlLines[1], '2026-12-19T12:00:00.000Z,WAV,4.000,48000,-14.02,-1.05,/api/audio/blobs/abc123?download=1');

  const report = exportLib.buildSessionReportJson(project, mixdowns, '2026-12-19T12:05:00.000Z');
  assert.equal(JSON.stringify(report).includes('secret-owner'), false);
  assert.deepEqual(report.summary, {
    stemCount: 2, activeStemCount: 1, mutedCount: 1, soloCount: 0, mixdownCount: 1, latestLufs: -14.02, latestTruePeakDb: -1.05,
  });
});

test('Audio export routes enforce auth, RBAC, owner isolation, query validation, and native attachments', async (t) => {
  const fixture = await studioFixture();
  t.after(() => fixture.close());

  const created = await fixture.call('POST', '/api/audio/editor/agent-projects', { title: '=CMD Mastering Session', tempo: 126, sampleRate: 48000 });
  assert.equal(created.status, 201);
  const pid = created.body.project.id;

  const wav = toneWav();
  const ingest = await fixture.call('POST', `/api/audio/projects/${pid}/stems`, {
    name: '=CMD Lead Tone',
    trackName: 'vocals',
    audioBase64: wav.toString('base64'),
  });
  assert.equal(ingest.status, 201);

  const rendered = await fixture.call('POST', `/api/audio/editor/projects/${pid}/render`, { id: pid, format: 'wav', normalize: true });
  assert.equal(rendered.status, 201);
  const blobHash = rendered.body.mixdown.blobHash;

  // Anonymous refused 401; viewer refused 403; foreign owner isolated 404; unexpected query refused 400.
  const anonRes = await fetch(`${fixture.base}/api/audio/editor/projects/${pid}/mix-sheet.csv`);
  assert.equal(anonRes.status, 401);

  const viewerRes = await fetch(`${fixture.base}/api/audio/editor/projects/${pid}/mix-sheet.csv`, {
    headers: { authorization: `Bearer ${fixture.viewerToken}` },
  });
  assert.equal(viewerRes.status, 403);

  const foreignToken = SecurityMiddleware.generateToken({ sub: 'foreign-audio-owner', role: 'editor' });
  const foreignRes = await fetch(`${fixture.base}/api/audio/editor/projects/${pid}/report.json`, {
    headers: { authorization: `Bearer ${foreignToken}` },
  });
  assert.equal(foreignRes.status, 404);

  const badQuery = await fetch(`${fixture.base}/api/audio/editor/projects/${pid}/mixdowns.csv?userSub=other`, {
    headers: { authorization: `Bearer ${fixture.token}` },
  });
  assert.equal(badQuery.status, 400);

  // Authorized exports carry attachment headers, nosniff, no-store, and formula neutralization.
  const sheetRes = await fetch(`${fixture.base}/api/audio/editor/projects/${pid}/mix-sheet.csv`, {
    headers: { authorization: `Bearer ${fixture.token}` },
  });
  assert.equal(sheetRes.status, 200);
  assert.equal(sheetRes.headers.get('content-disposition'), 'attachment; filename="audio-mix-sheet.csv"');
  assert.equal(sheetRes.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(sheetRes.headers.get('cache-control'), 'no-store');
  assert.match(await sheetRes.text(), /'=CMD Lead Tone,vocals,/);

  const mixRes = await fetch(`${fixture.base}/api/audio/editor/projects/${pid}/mixdowns.csv`, {
    headers: { authorization: `Bearer ${fixture.token}` },
  });
  assert.equal(mixRes.status, 200);
  assert.equal(mixRes.headers.get('content-disposition'), 'attachment; filename="audio-mixdowns.csv"');
  assert.match(await mixRes.text(), new RegExp(`/api/audio/blobs/${blobHash}\\?download=1`));

  const jsonRes = await fetch(`${fixture.base}/api/audio/editor/projects/${pid}/report.json`, {
    headers: { authorization: `Bearer ${fixture.token}` },
  });
  assert.equal(jsonRes.status, 200);
  assert.equal(jsonRes.headers.get('content-disposition'), 'attachment; filename="audio-session-report.json"');
  const rep = await jsonRes.json();
  assert.equal(rep.summary.stemCount, 1);
  assert.equal(rep.summary.mixdownCount, 1);

  const blobDl = await fetch(`${fixture.base}/api/audio/blobs/${blobHash}?download=1`, {
    headers: { authorization: `Bearer ${fixture.token}` },
  });
  assert.equal(blobDl.status, 200);
  assert.equal(blobDl.headers.get('content-disposition'), 'attachment; filename="audio-master.wav"');
  assert.equal(blobDl.headers.get('x-content-type-options'), 'nosniff');
  const bytes = Buffer.from(await blobDl.arrayBuffer());
  assert.equal(bytes.subarray(0, 4).toString('ascii'), 'RIFF');
});

for (const vp of [
  { name: '1440x900', width: 1440, height: 900, hasTouch: false },
  { name: '412x915', width: 412, height: 915, hasTouch: true },
]) {
  test(`${vp.name}: Audio Studio filters saved sessions safely, shows Rendered masters vault, and downloads native attachments`, { timeout: 60000 }, async (t) => {
    const fixture = await studioFixture();
    const browser = await playwright().chromium.launch({ headless: true });
    t.after(async () => {
      await browser.close().catch(() => {});
      await fixture.close();
    });

    const p1 = await fixture.call('POST', '/api/audio/editor/agent-projects', { title: '=CMD <img src=x onerror=window.__xss=1> Mix', tempo: 120, sampleRate: 48000 });
    const p2 = await fixture.call('POST', '/api/audio/editor/agent-projects', { title: 'Evening Podcast Master', tempo: 112, sampleRate: 48000 });
    await fixture.call('POST', `/api/audio/projects/${p2.body.project.id}/stems`, {
      name: 'Host Voice', trackName: 'vocals', audioBase64: toneWav().toString('base64'),
    });
    const rendered = await fixture.call('POST', `/api/audio/editor/projects/${p2.body.project.id}/render`, { id: p2.body.project.id, format: 'wav', normalize: true });
    assert.equal(rendered.status, 201);
    assert.equal(p1.status, 201);

    const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, hasTouch: vp.hasTouch });
    await fixture.authenticate(context);
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`); });

    await page.goto(`${fixture.base}/api/audio/ui`, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => document.querySelectorAll('#projects-tbody tr').length === 2);
    assert.equal(await page.evaluate(() => window.__xss), undefined, 'project title must never execute HTML');

    if (vp.hasTouch) await page.click('#btn-nav-sources-view');
    await page.fill('#input-project-filter', 'Podcast');
    assert.equal(await page.locator('#projects-tbody tr').count(), 1);
    await page.locator('#projects-tbody tr').first().click();

    if (vp.hasTouch) await page.click('#btn-nav-editor-view');
    await page.waitForSelector('#mixdown-history-box:not([hidden])');
    await page.waitForSelector('#mixdown-history-list .mixdown-row');

    const sheetHref = await page.getAttribute('#link-export-mix-sheet', 'href');
    const mixHref = await page.getAttribute('#link-export-mixdowns-csv', 'href');
    const jsonHref = await page.getAttribute('#link-export-session-json', 'href');
    const masterHref = await page.locator('#mixdown-history-list .mixdown-row a').first().getAttribute('href');
    assert.match(sheetHref, /\/mix-sheet\.csv$/);
    assert.match(mixHref, /\/mixdowns\.csv$/);
    assert.match(jsonHref, /\/report\.json$/);
    assert.match(masterHref, /\/api\/audio\/blobs\/[a-f0-9]+\?download=1$/);

    const [r1, r2, r3, r4] = await Promise.all([sheetHref, mixHref, jsonHref, masterHref].map((h) => context.request.get(`${fixture.base}${h}`)));
    for (const resp of [r1, r2, r3, r4]) {
      assert.equal(resp.status(), 200);
      assert.match(resp.headers()['content-disposition'] || '', /^attachment;/);
    }

    const metrics = await page.evaluate((isPhone) => {
      const overflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
      const sels = ['#link-export-mix-sheet', '#link-export-mixdowns-csv', '#link-export-session-json', '#mixdown-history-list .mixdown-row a'];
      const boxes = sels.map((sel) => {
        const rect = document.querySelector(sel).getBoundingClientRect();
        return { sel, width: Math.round(rect.width), height: Math.round(rect.height) };
      });
      const smallText = isPhone ? [] : [...document.querySelectorAll('#mixdown-history-box *')]
        .filter((el) => el.getClientRects().length && [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()))
        .filter((el) => parseFloat(getComputedStyle(el).fontSize) < 12)
        .map((el) => `${el.tagName}:${getComputedStyle(el).fontSize}`);
      return { overflow, boxes, smallText };
    }, vp.hasTouch);
    assert.ok(metrics.overflow <= 1, `${vp.name}: horizontal overflow ${metrics.overflow}px`);
    if (vp.hasTouch) {
      for (const b of metrics.boxes) assert.ok(b.height >= 44, `${vp.name}: ${b.sel} height ${b.height}px < 44px`);
    } else {
      assert.deepEqual(metrics.smallText, [], 'desktop pro skin keeps all Rendered masters text >= 12px');
    }
    assert.deepEqual(errors, [], `${vp.name}: unexpected browser errors: ${errors.join('; ')}`);
  });
}
