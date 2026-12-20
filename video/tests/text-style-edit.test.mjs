import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createRequire } from 'node:module';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { startPostgres, resetPostgres } from './video-editor-postgres.fixture.mjs';
import { clipProbe, mediaBytes, mediaForm, startApi } from './video-editor.fixture.mjs';
import { chromium, openEditor } from './video-editor-browser.fixture.mjs';
import { addSource, addTitle, appendSegment, createTimeline, updateTitle } from '../tools/editor/timeline-model.mjs';
import { migrateMultitrack } from '../tools/editor/multitrack-model.mjs';
import { applyAgentOperations, blankProject, editingContract } from '../tools/editor/agent-tools.mjs';

const run = promisify(execFile);
const require = createRequire(import.meta.url);
const { compileTimeline } = require('../routes/video-edit-compiler.js');
const FONT = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf';
const PHONE = { viewport: { width: 412, height: 915 }, device: { isMobile: true, hasTouch: true, deviceScaleFactor: 2.625 } };
const DESKTOP = { viewport: { width: 1440, height: 900 } };
const SRC = { asset: 'aaaaaaaa-0000-4000-8000-000000000001', kind: 'video', name: 'Clip A', frames: 90, width: 1280, height: 720, audio: true };

let database, cleanup, browser, workRoot;
before(async () => {
  workRoot = await mkdtemp(join(tmpdir(), 'video-text-style-'));
  database = await startPostgres(cb => { cleanup = cb; });
  browser = await chromium.launch({ headless: true });
});
after(async () => { await browser?.close(); await cleanup?.(); await rm(workRoot, { recursive: true, force: true }); });
beforeEach(async () => { await resetPostgres(database.admin); });

function countColors(rgb) {
  let redText = 0, blueBox = 0, greenText = 0, goldBox = 0;
  for (let i = 0; i < rgb.length; i += 3) {
    const r = rgb[i], g = rgb[i + 1], b = rgb[i + 2];
    if (r > 180 && g < 85 && b < 85) redText += 1;
    if (b > 110 && r < 60 && g < 90) blueBox += 1;
    if (g > 170 && r < 90 && b < 90) greenText += 1;
    if (r > 130 && g > 110 && b < 60) goldBox += 1;
  }
  return { redText, blueBox, greenText, goldBox };
}

test('v1, v2 and concierge models edit title words, font, colour and background in place and reject unsafe inputs', () => {
  const contract = editingContract();
  assert.equal(contract.sourceVersion, '1.14.22');
  assert.match(contract.conventions.text, /font\?:sans\|serif\|mono/);
  assert.match(contract.conventions.text, /updateText/);

  let v1 = appendSegment(addSource(createTimeline('Styled V1'), SRC).document, 'v1');
  const added = addTitle(v1, { text: 'Opening', start: 0, end: 45, position: 'bottom', size: 'medium' });
  v1 = added.document;
  assert.equal(v1.titles[0].font, undefined, 'default sans omits redundant field');
  const styledV1 = updateTitle(v1, added.id, { text: 'Chapter One', font: 'serif', color: '#FFCC00', background: '#112233' });
  assert.equal(styledV1.titles.length, 1);
  assert.equal(styledV1.titles[0].id, added.id, 'in-place update preserves title id');
  assert.deepEqual(styledV1.titles[0], {
    id: added.id, text: 'Chapter One', start: 0, end: 45, position: 'bottom', size: 'medium',
    font: 'serif', color: '#ffcc00', background: '#112233',
  });
  const resetV1 = updateTitle(styledV1, added.id, { font: 'sans', color: '#ffffff', background: 'none' });
  assert.equal(resetV1.titles[0].font, undefined);
  assert.equal(resetV1.titles[0].color, undefined);
  assert.equal(resetV1.titles[0].background, undefined);

  assert.throws(() => updateTitle(v1, added.id, { font: 'comic' }), /font/i);
  assert.throws(() => updateTitle(v1, added.id, { color: 'red' }), /hex color/i);
  assert.throws(() => updateTitle(v1, added.id, { background: 'black:box=1' }), /background/i);
  assert.throws(() => updateTitle(v1, added.id, { text: 'Bad\u0007control' }), /control/i);

  let v2 = applyAgentOperations(blankProject({ title: 'Styled V2' }), [
    { type: 'addSource', sourceMetadata: SRC },
    { type: 'addClip', track: 'video1', sourceKey: 'v1', start: 0, in: 0, out: 60 },
    { type: 'text', track: 'titles', entry: { text: 'Intro', start: 0, end: 30, position: 'center', size: 'large' } },
  ]);
  const textId = v2.titles[0].id;
  v2 = applyAgentOperations(v2, [
    { type: 'updateText', track: 'titles', id: textId, patch: { text: 'Revised Intro', font: 'mono', color: '#22ff66', background: '#0f172a' } },
  ]);
  assert.equal(v2.titles.length, 1);
  assert.equal(v2.titles[0].id, textId, 'concierge updateText keeps the exact same id');
  assert.equal(v2.titles[0].text, 'Revised Intro');
  assert.equal(v2.titles[0].font, 'mono');
  assert.equal(v2.titles[0].color, '#22ff66');
  assert.equal(v2.titles[0].background, '#0f172a');
});

test('real FFmpeg exports render edited font, text colour and background box pixels across v1 and v2', async () => {
  const source = join(workRoot, 'black.mp4');
  await run('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=black:s=64x36:r=30', '-frames:v', '3',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-y', source], { timeout: 20000 });
  let base = appendSegment(addSource(createTimeline('Pixel Proof'), {
    kind: 'video', asset: SRC.asset, name: 'Black', frames: 3, width: 64, height: 36, audio: false,
  }).document, 'v1');
  const added = addTitle(base, {
    text: 'STYLE PROOF', start: 0, end: 3, position: 'center', size: 'large',
    font: 'serif', color: '#ff2020', background: '#0040ff',
  });
  const edited = updateTitle(added.document, added.id, {
    text: 'UPDATED MONO', font: 'mono', color: '#20ff20', background: '#e0d000',
  });

  for (const [tag, docA, docB] of [
    ['v1', added.document, edited],
    ['v2', migrateMultitrack(added.document), migrateMultitrack(edited)],
  ]) {
    const compA = compileTimeline({ document: docA, media: { v1: source }, variant: 'preview', fontFile: FONT });
    const compB = compileTimeline({ document: docB, media: { v1: source }, variant: 'preview', fontFile: FONT });
    assert.match(compA.filterGraph, /DejaVuSerif-Bold\.ttf|LiberationSerif-Bold\.ttf/, `${tag} uses serif font`);
    assert.match(compA.filterGraph, /fontcolor=0xFF2020.*box=1:boxcolor=0x0040FF@0\.75:boxborderw=12/);
    assert.match(compB.filterGraph, /DejaVuSansMono-Bold\.ttf|LiberationMono-Bold\.ttf/, `${tag} uses mono font`);
    assert.match(compB.filterGraph, /fontcolor=0x20FF20.*box=1:boxcolor=0xE0D000@0\.75:boxborderw=12/);

    const dirA = join(workRoot, `${tag}-a`), dirB = join(workRoot, `${tag}-b`);
    await mkdir(dirA); await mkdir(dirB);
    for (const file of compA.files) await writeFile(join(dirA, file.name), file.text);
    for (const file of compB.files) await writeFile(join(dirB, file.name), file.text);
    await run('ffmpeg', compA.args, { cwd: dirA, timeout: 30000 });
    await run('ffmpeg', compB.args, { cwd: dirB, timeout: 30000 });
    const decode = async dir => (await run('ffmpeg', ['-v', 'error', '-i', join(dir, 'output.mp4'), '-frames:v', '1',
      '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'], { encoding: 'buffer', maxBuffer: 640 * 360 * 3 + 65536, timeout: 20000 })).stdout;
    const statsA = countColors(await decode(dirA)), statsB = countColors(await decode(dirB));
    assert.ok(statsA.redText > 80 && statsA.blueBox > 500, `${tag} before edit renders red text on blue box: ${JSON.stringify(statsA)}`);
    assert.ok(statsB.greenText > 80 && statsB.goldBox > 500, `${tag} after edit renders green text on gold box: ${JSON.stringify(statsB)}`);
    assert.ok(statsB.blueBox < 20, `${tag} after edit replaced blue box cleanly`);
  }
});

test('HTTP concierge route updates an existing title in place over forced-RLS PostgreSQL', async t => {
  const api = await startApi(t, database.pool);
  const up = await api.call('/editor/media?kind=video', 'POST', mediaForm(mediaBytes('video', clipProbe({ seconds: 3 })), 'clip.mp4'));
  assert.equal(up.status, 201);
  const created = await api.call('/editor/agent-projects', 'POST', { title: 'Concierge Style Cut' });
  assert.equal(created.status, 201);
  const projectId = created.body.project.id;
  const srcMeta = (await api.call('/editor/media')).body.media[0].sourceMetadata;

  const rev2 = await api.call(`/editor/projects/${projectId}/operations`, 'POST', {
    id: projectId, baseRevision: 1,
    operations: [
      { type: 'addSource', sourceMetadata: srcMeta },
      { type: 'addClip', track: 'video1', sourceKey: 'v1', start: 0, in: 0, out: 60 },
      { type: 'text', track: 'titles', entry: { text: 'Original Title', start: 0, end: 45, position: 'bottom', size: 'medium' } },
    ],
  });
  assert.equal(rev2.status, 201, JSON.stringify(rev2.body));
  const titleId = rev2.body.project.document.titles[0].id;

  const rev3 = await api.call(`/editor/projects/${projectId}/operations`, 'POST', {
    id: projectId, baseRevision: 2,
    operations: [
      { type: 'updateText', track: 'titles', id: titleId, patch: { text: 'Concierge Styled', font: 'serif', color: '#ffe066', background: '#1e3a8a' } },
    ],
  });
  assert.equal(rev3.status, 201, JSON.stringify(rev3.body));
  assert.equal(rev3.body.project.document.titles.length, 1);
  assert.deepEqual(rev3.body.project.document.titles[0], {
    id: titleId, text: 'Concierge Styled', start: 0, end: 45, position: 'bottom', size: 'medium',
    font: 'serif', color: '#ffe066', background: '#1e3a8a',
  });

  const denied = await api.call(`/editor/projects/${projectId}/operations`, 'POST', {
    id: projectId, baseRevision: 3,
    operations: [{ type: 'updateText', track: 'titles', id: titleId, patch: { text: 'Hijack' } }],
  }, 'bob');
  assert.equal(denied.status, 404, 'foreign owner refused');
});

test('Playwright Chromium edits and styles an existing title in place at 1440x900 and 412x915 without deleting it', { timeout: 120000 }, async t => {
  for (const [label, options] of [['desktop 1440x900', DESKTOP], ['phone 412x915', PHONE]]) {
    const touch = label.startsWith('phone');
    const press = (page, loc) => touch ? loc.tap() : loc.click();
    const { page, api, errors } = await openEditor(t, browser, database, { ...options, theme: 'graphite' });
    await page.locator('#addClip').setInputFiles({ name: 'Shot.mp4', mimeType: 'video/mp4', buffer: mediaBytes('video', clipProbe({ seconds: 3 })) });
    await page.locator('#status').filter({ hasText: 'Shot.mp4 added.' }).waitFor();

    // 1) Open Text sheet and add an initial title.
    const textTool = page.locator('[data-ds-toolrow]').getByRole('button', { name: /^.?\s*Text$/ });
    await textTool.scrollIntoViewIfNeeded();
    await press(page, textTool);
    const sheet = page.locator('dialog.ds-layer[open][aria-label="Text"]');
    await sheet.waitFor();
    await sheet.locator('#titleText').fill('Draft Heading');
    await press(page, sheet.locator('#addTitle'));
    await sheet.locator('#titles li').filter({ hasText: 'Draft Heading' }).waitFor();

    if (touch) {
      const heights = await sheet.locator('#titleFont, #titleColor, #titleBgMode, #titles [data-edit-title]').evaluateAll(
        els => els.map(el => Math.round(el.getBoundingClientRect().height))
      );
      assert.ok(heights.every(h => h >= 44), `phone tap targets >= 44px: ${JSON.stringify(heights)}`);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'no horizontal overflow at 412x915');
    }

    // Save to capture initial title id from persisted project.
    await press(page, sheet.getByRole('button', { name: 'Done', exact: true }));
    await sheet.waitFor({ state: 'detached' });
    await press(page, page.locator('#saveProject'));
    await page.locator('#status').filter({ hasText: 'Saved · revision 1' }).waitFor();
    const projects = (await api.call('/editor/projects')).body.projects;
    const projectId = projects[0].id;
    const rev1 = (await api.call(`/editor/projects/${projectId}`)).body.project;
    assert.equal(rev1.document.titles.length, 1);
    const originalId = rev1.document.titles[0].id;

    // 2) Reopen Text sheet, click Edit on the existing title, change words, font, colour and background IN PLACE.
    await textTool.scrollIntoViewIfNeeded();
    await press(page, textTool);
    await sheet.waitFor();
    await press(page, sheet.locator(`#titles button[data-edit-title="${originalId}"]`));
    await sheet.locator('#titleEditBanner').filter({ hasText: 'Draft Heading' }).waitFor();
    assert.equal(await sheet.locator('#addTitle').textContent(), 'Save title changes');
    await sheet.locator('#titleText').fill('Final Headline');
    await sheet.locator('#titleFont').selectOption('serif');
    await sheet.locator('#titleColor').fill('#ffe066');
    await sheet.locator('#titleBgMode').selectOption('color');
    await sheet.locator('#titleBgColor').waitFor({ state: 'visible' });
    await sheet.locator('#titleBgColor').fill('#1e3a8a');
    await press(page, sheet.locator('#addTitle'));
    await sheet.locator('#titles li').filter({ hasText: 'Final Headline' }).waitFor();
    assert.equal(await sheet.locator('#titles li').count(), 1, `${label}: still one title, edited in place`);
    await press(page, sheet.getByRole('button', { name: 'Done', exact: true }));
    await sheet.waitFor({ state: 'detached' });

    // 3) Verify live preview styling matches the edited title.
    const overlayStyle = await page.locator('#titleOverlay').evaluate(node => {
      const cs = getComputedStyle(node);
      return {
        text: node.textContent,
        font: node.dataset.font,
        hasBg: node.dataset.hasBackground,
        fontFamily: cs.fontFamily,
        color: cs.color,
        backgroundColor: cs.backgroundColor,
      };
    });
    assert.equal(overlayStyle.text, 'Final Headline');
    assert.equal(overlayStyle.font, 'serif');
    assert.equal(overlayStyle.hasBg, 'true');
    assert.match(overlayStyle.fontFamily, /Georgia|Serif/i);
    assert.equal(overlayStyle.color, 'rgb(255, 224, 102)');
    assert.equal(overlayStyle.backgroundColor, 'rgba(30, 58, 138, 0.75)');

    // 4) Save revision 2 and confirm the exact same title id persisted with the new style.
    await press(page, page.locator('#saveProject'));
    await page.locator('#status').filter({ hasText: 'Saved · revision 2' }).waitFor();
    const rev2 = (await api.call(`/editor/projects/${projectId}`)).body.project;
    assert.equal(rev2.document.titles.length, 1);
    assert.equal(rev2.document.titles[0].id, originalId, `${label}: saved title kept exact same id`);
    assert.equal(rev2.document.titles[0].text, 'Final Headline');
    assert.equal(rev2.document.titles[0].font, 'serif');
    assert.equal(rev2.document.titles[0].color, '#ffe066');
    assert.equal(rev2.document.titles[0].background, '#1e3a8a');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${label}: zero horizontal overflow`);
    assert.deepEqual(errors, [], `${label}: zero pageErrors`);
  }
});
