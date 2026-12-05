/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Real Chromium through the real editor screen, the real compiled routes and a disposable PostgreSQL: import two clips and music with the native picker, trim, split and reorder on the keyboard, title, clip and music volume, undo and redo, save, reopen and export; the unsaved draft survives a theme change, a failed save, a reload and a conflict; every portal palette and a phone-width layout keep the controls usable; missing permissions disable exactly what they must and send nothing.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Delete project: declining the confirmation sends nothing; accepting deletes the open project (gone from the list and from the route) and returns to a new project; without editor.delete the button is disabled with its reason and no DELETE is sent.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | Extend the existing private timeline/store/export contract with bounded v2 tracks, linked clips, color/fades/keyframes and timed captions.
 * 4 | maintainer@emeraldcoastsystemsgroup.com | A storage refusal on upload names its cause on the screen instead of "Something went wrong", and the media list stays as it was.
 * 5 | maintainer@emeraldcoastsystemsgroup.com | Video 1.13.0 (the oshal design standard): the export controls are pressed in the Export sheet the app row's Export opens, Duplicate and Delete project come from the Project menu, Delete project asks in the page (no native confirm), the first status is "Ready.", on a phone a tapped clip adjusts in a sheet from the tool row, and the contrast check reads a colour the design tokens mix (color(srgb …), channels 0 to 1).
 * 6 | maintainer@emeraldcoastsystemsgroup.com | Compare actual title preview bounds and font scale with the compiled export on desktop and phone.
 * 7 | maintainer@emeraldcoastsystemsgroup.com | Confirm an entered project name on a phone before any other control takes focus.
 * 8 | maintainer@emeraldcoastsystemsgroup.com | A refused upload explains the format in the open Add media sheet and a compatible retry keeps the draft.
 * 9 | maintainer@emeraldcoastsystemsgroup.com | Keep the open Project menu in sync with a delayed real saved-project list.
 * 10 | maintainer@emeraldcoastsystemsgroup.com | Check WebM picker advertising and keep the malformed file recovery flow.
 */
import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { startPostgres, resetPostgres } from './video-editor-postgres.fixture.mjs';
import { mediaBytes, clipProbe, bedProbe, loadCompiled } from './video-editor.fixture.mjs';
import { chromium, openEditor as openSourceEditor, PALETTES } from './video-editor-browser.fixture.mjs';

// Existing detailed workflows deliberately expand the grouped tools they exercise.
async function openEditor(...args){const value=await openSourceEditor(...args);await value.page.locator('details').evaluateAll(nodes=>nodes.forEach(node=>{node.open=true;}));return value;}
let database, cleanup, browser;
before(async () => { database = await startPostgres(callback => { cleanup = callback; }); browser = await chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); await cleanup?.(); });
beforeEach(async () => { await resetPostgres(database.admin); });

const file = (name, kind, probe) => ({ name, mimeType: kind === 'video' ? 'video/mp4' : 'audio/wav', buffer: mediaBytes(kind, probe) });
const segments = page => page.locator('#track .segment').allTextContents();
async function setRange(page, selector, value, event = 'change') {
  await page.locator(selector).evaluate((node, next) => { node.value = String(next.value); node.dispatchEvent(new Event('input', { bubbles: true }));
    node.dispatchEvent(new Event(next.event, { bubbles: true })); }, { value, event });
}
async function status(page, text) { await page.locator('#status').filter({ hasText: text }).waitFor(); }
/** Video 1.13.0: the export controls live in the Export sheet the app row's Export opens; the project actions in the Project menu. */
async function openExport(page) { await page.locator('button.video-export').click(); await page.locator('dialog.ds-layer[open] #exportMp4').waitFor(); }
async function projectAction(page, name) { await page.getByRole('button', { name: 'Project', exact: true }).click(); await page.getByRole('menuitem', { name }).click(); }
/** Press a key with nothing focused, the way a person uses the timeline shortcuts. */
async function key(page, combo) { await page.evaluate(() => document.activeElement?.blur?.()); await page.keyboard.press(combo); }
async function addMedia(page) {
  await page.locator('#addClip').setInputFiles(file('Beach.mp4', 'video', clipProbe({ seconds: 3 })));
  await status(page, 'Beach.mp4 added.');
  await page.locator('#addClip').setInputFiles(file('Street.mp4', 'video', clipProbe({ seconds: 2, audio: false, width: 180, height: 320 })));
  await status(page, 'Street.mp4 added.');
  await page.locator('#addBed').setInputFiles(file('Tune.wav', 'audio', bedProbe({ seconds: 10 })));
  await status(page, 'Tune.wav added.');
}

test('long title preview scales with the export canvas on desktop and phone', async t => {
  const {page, api, errors} = await openSourceEditor(t, browser, database);
  await status(page, 'Ready.');
  await page.getByRole('button', {name:'Add a clip', exact:true}).click();
  await page.locator('#addClip').setInputFiles(file('Title clip.mp4','video',clipProbe({seconds:3})));
  await status(page,'Title clip.mp4 added.');
  await page.getByRole('button',{name:'Text',exact:true}).click();
  await page.locator('#titleText').fill('Open Swarm — Create. Save. Share.');
  await page.locator('#titleSize').selectOption('large');
  await page.locator('#addTitle').click();
  await page.getByRole('button',{name:'Done',exact:true}).click();
  await page.locator('#saveProject').click();await status(page,'Saved · revision 1');
  const id=new URL(page.url()).searchParams.get('project');
  const document=(await api.call(`/editor/projects/${id}`)).body.project.document;
  const {compileTimeline}=loadCompiled('video-edit-compiler.js');
  const output=compileTimeline({document,media:{v1:'/tmp/title-fixture.mp4'},variant:'export',fontFile:'/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf'});
  const outputFont=Number(/fontsize=(\d+)/.exec(output.filterGraph)[1]);
  for(const width of [1440,412]) {
    await page.setViewportSize({width,height:900});
    await page.waitForFunction(ratio => Math.abs(parseFloat(getComputedStyle(document.getElementById('titleOverlay')).fontSize)
      / document.getElementById('previewScreen').clientWidth - ratio) < 0.004,outputFont/output.width);
    const bounds=await page.locator('#titleOverlay').evaluate(node=>{const range=document.createRange();range.selectNodeContents(node);const text=range.getBoundingClientRect(),screen=document.getElementById('previewScreen').getBoundingClientRect();return {left:text.left-screen.left,right:screen.right-text.right,width:screen.width};});
    assert.ok(bounds.left>=bounds.width*0.03 && bounds.right>=bounds.width*0.03,'all title glyphs remain within the preview');
  }
  assert.deepEqual(errors,[]);
});

test('import, trim, split, reorder, title, volume, undo, save, reopen and export on the real screen', async t => {
  const { page, api, errors, external, requests } = await openEditor(t, browser, database);
  await status(page, 'Ready.');
  await page.locator('#projectName').fill('Holiday cut'); await page.locator('#projectName').press('Tab');
  await addMedia(page);
  assert.deepEqual(await segments(page), ['Beach.mp4 · 0:03.00', 'Street.mp4 · 0:02.00']);
  assert.equal(await page.locator('#bedSource').inputValue(), 'm1', 'the first music file becomes the bed');
  await page.locator('#track .segment').first().click();
  await page.locator('#trimIn').fill('15'); await page.locator('#trimIn').press('Tab');
  await page.locator('#trimOut').fill('75'); await page.locator('#trimOut').press('Tab');
  assert.deepEqual(await segments(page), ['Beach.mp4 · 0:02.00', 'Street.mp4 · 0:02.00']);
  await setRange(page, '#playhead', 30, 'input');
  await key(page, 's');
  assert.deepEqual(await segments(page), ['Beach.mp4 · 0:01.00', 'Beach.mp4 · 0:01.00', 'Street.mp4 · 0:02.00'], 'S splits at the playhead');
  await page.locator('#track .segment').last().click();
  await key(page, '['); await key(page, '[');
  assert.deepEqual(await segments(page), ['Street.mp4 · 0:02.00', 'Beach.mp4 · 0:01.00', 'Beach.mp4 · 0:01.00'], '[ moves the selection earlier');
  await setRange(page, '#playhead', 0, 'input');
  await page.locator('#titleText').fill('Hello'); await page.locator('#titleSeconds').fill('1'); await page.locator('#titlePosition').selectOption('top');
  await page.locator('#addTitle').click();
  assert.match(await page.locator('#titles').innerText(), /“Hello”[\s\S]*0:00\.00–0:01\.00 · top · medium/);
  await setRange(page, '#segmentVolume', 150);
  await setRange(page, '#bedVolume', 30);
  await key(page, 'Control+z');
  assert.equal(await page.locator('#bedVolume').inputValue(), '40', 'Ctrl+Z undoes the music volume');
  await key(page, 'Control+Shift+z');
  assert.equal(await page.locator('#bedVolume').inputValue(), '30', 'Ctrl+Shift+Z redoes it');
  await key(page, 'Control+s');
  await status(page, 'Saved · revision 1');
  const id = new URL(page.url()).searchParams.get('project');
  const saved = (await api.call(`/editor/projects/${id}`)).body.project.document;
  assert.deepEqual(saved.segments.map(s => [s.source, s.in, s.out, s.volume]), [['v2', 0, 60, 150], ['v1', 15, 45, 100], ['v1', 45, 75, 100]]);
  assert.deepEqual([saved.name, saved.titles.map(title => [title.text, title.start, title.end, title.position]), saved.audioBed], ['Holiday cut', [['Hello', 0, 30, 'top']], { source: 'm1', volume: 30 }]);
  await page.reload(); await page.locator('html[data-editor-ready="true"]').waitFor();await page.locator('details').evaluateAll(nodes=>nodes.forEach(node=>{node.open=true;}));
  await status(page, 'Saved · revision 1');
  assert.deepEqual(await segments(page), ['Street.mp4 · 0:02.00', 'Beach.mp4 · 0:01.00', 'Beach.mp4 · 0:01.00'], 'reopened exactly');
  assert.equal(await page.locator('#projectName').inputValue(), 'Holiday cut');
  await openExport(page); await page.locator('#exportMp4').click();
  await page.locator('#exportStatus').filter({ hasText: 'Export ready.' }).waitFor();
  const href = await page.locator('#downloadExport').getAttribute('href');
  const download = await page.request.get(api.origin + href);
  assert.equal(download.status(), 200); assert.equal(download.headers()['content-type'], 'video/mp4');
  await page.locator('#renderPreview').click();
  await page.locator('#exportStatus').filter({ hasText: 'Preview ready.' }).waitFor();
  assert.match((await page.locator('#watchExport').getAttribute('href')) ?? '', /\/download\?inline=1$/);
  assert.equal(api.state.decisions.includes('editor.export'), true);
  assert.ok(requests.filter(line => line.startsWith('POST /api/video/editor/projects/') && line.endsWith('/exports')).length === 2);
  assert.deepEqual(errors, []); assert.deepEqual(external, []);
});

test('the unsaved draft survives a theme change, a failed save, a reload and a conflict', async t => {
  const { page, api, errors } = await openEditor(t, browser, database);
  await page.locator('#addClip').setInputFiles(file('Beach.mp4', 'video', clipProbe({ seconds: 3 })));
  await status(page, 'Beach.mp4 added.');
  await key(page, 'Control+s'); await status(page, 'Saved · revision 1');
  await page.locator('#projectName').fill('Draft name'); await page.locator('#projectName').press('Tab');
  await page.evaluate(() => { localStorage.setItem('cockpit-theme', 'daylight'); window.dispatchEvent(new StorageEvent('storage', { key: 'cockpit-theme', newValue: 'daylight' })); });
  await page.locator('html[data-theme="daylight"]').waitFor();
  assert.equal(await page.locator('#projectName').inputValue(), 'Draft name', 'a theme change keeps the draft');
  assert.equal(await page.locator('#dirtyFlag').isVisible(), true);
  let failNext = true;
  await page.route('**/api/video/editor/projects/*/revisions', route => {
    if (failNext && route.request().method() === 'POST') { failNext = false; return route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"video_edit_service_unavailable"}' }); }
    return route.continue();
  });
  await key(page, 'Control+s');
  await status(page, 'Not saved. Your edits are still here.');
  assert.equal(await page.locator('#projectName').inputValue(), 'Draft name', 'a failed save keeps the draft');
  await page.reload(); await page.locator('html[data-editor-ready="true"]').waitFor();await page.locator('details').evaluateAll(nodes=>nodes.forEach(node=>{node.open=true;}));
  await status(page, 'Restored your unsaved edits.');
  assert.equal(await page.locator('#projectName').inputValue(), 'Draft name', 'a reload restores the draft from this browser');
  const id = new URL(page.url()).searchParams.get('project');
  const current = (await api.call(`/editor/projects/${id}`)).body.project;
  await api.call(`/editor/projects/${id}/revisions`, 'POST', { baseRevision: 1, title: 'Other tab', document: { ...current.document, name: 'Other tab' } });
  await key(page, 'Control+s');
  await page.locator('#error').filter({ hasText: 'saved somewhere else' }).waitFor();
  assert.equal(await page.locator('#reloadSaved').isVisible(), true);
  assert.equal(await page.locator('#projectName').inputValue(), 'Draft name', 'a conflict keeps the draft');
  await projectAction(page, 'Duplicate'); await status(page, 'Saved · revision 1');
  assert.notEqual(new URL(page.url()).searchParams.get('project'), id, 'saved as a new project');
  assert.equal((await api.call(`/editor/projects/${id}`)).body.project.title, 'Other tab', 'the other tab kept its save');
  assert.deepEqual(errors, []);
});

test('a storage refusal on upload says why and keeps the edits', async t => {
  const { page, errors } = await openEditor(t, browser, database);
  await page.route('**/api/video/editor/media*', route => route.request().method() === 'POST'
    ? route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"video_edit_storage_unavailable"}' }) : route.continue());
  await page.locator('#addClip').setInputFiles(file('Beach.mp4', 'video', clipProbe({ seconds: 3 })));
  await status(page, 'Upload failed. Your edits are still here.');
  assert.equal(await page.locator('#error').textContent(),
    'The video editor cannot store files right now, so nothing was added or changed. Try again in a minute.');
  assert.deepEqual(await segments(page), [], 'nothing was added to the timeline');
  assert.deepEqual(errors, []);
});

test('the phone Add media sheet explains a refused format and allows a retry', async t => {
  const { page, errors } = await openSourceEditor(t, browser, database, {
    viewport: { width: 390, height: 844 },
    device: { isMobile: true, hasTouch: true },
  });
  await page.locator('#projectName').fill('Camera recording');
  await page.locator('#projectName').press('Enter');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Add media' });
  const picker = sheet.locator('#addClip');
  const feedback = sheet.getByRole('alert');
  assert.match(await picker.getAttribute('accept'), /video\/webm/);
  await picker.setInputFiles({ name: 'Camera.webm', mimeType: 'video/webm', buffer: Buffer.from([0x1a, 0x45, 0xdf, 0xa3]) });
  await status(page, 'Upload failed. Your edits are still here.');
  await feedback.filter({ hasText: 'Choose an H.264 MP4 or a VP8 or VP9 WebM clip' }).waitFor({ timeout: 3500 });
  assert.deepEqual(await segments(page), []);

  await picker.setInputFiles(file('Camera.mp4', 'video', clipProbe({ seconds: 3 })));
  await status(page, 'Camera.mp4 added.');
  await feedback.waitFor({ state: 'hidden' });
  await sheet.getByRole('button', { name: 'Done', exact: true }).click();
  assert.equal(await page.locator('#projectName').inputValue(), 'Camera recording');
  assert.equal((await segments(page)).length, 1);
  assert.deepEqual(errors, []);
});

test('the open phone Project menu follows the delayed saved project list', async t => {
  const { page, api, errors, external } = await openSourceEditor(t, browser, database, {
    viewport: { width: 390, height: 844 },
    device: { isMobile: true, hasTouch: true },
  });
  const name = 'Saved while Project loads';
  await page.locator('#projectName').fill(name);
  await page.locator('#projectName').press('Enter');
  await page.locator('#addClip').setInputFiles(file('Harbor.mp4', 'video', clipProbe({ seconds: 1 })));
  await status(page, 'Harbor.mp4 added.');
  await page.locator('#saveProject').click();
  await status(page, 'Saved · revision 1');

  const savedProjects = Promise.withResolvers();
  await page.route('**/api/video/editor/projects', async route => {
    await savedProjects.promise;
    await route.continue();
  });
  try {
    await page.goto(api.origin + '/api/video/editor', { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Project', exact: true }).click();
    const projectMenu = page.getByRole('dialog', { name: 'Project', exact: true });
    const open = projectMenu.getByRole('menuitem', { name: 'Open…', exact: true });
    assert.equal(await open.isDisabled(), true);
    savedProjects.resolve();
    const label = name + ' · revision 1';
    await page.locator('#projectList option').filter({ hasText: label }).waitFor({ state: 'attached' });
    assert.equal(await open.isEnabled(), true, 'MEDIA-VIDEO-PROJECT-MENU-LOAD-002: The already-open menu enables Open when saved projects arrive');
    await open.click();
    await page.getByRole('dialog', { name: 'Your projects' }).getByRole('button', { name: label, exact: true }).click();
    await status(page, 'Saved · revision 1');
    assert.equal(await page.locator('#projectName').inputValue(), name);
    assert.deepEqual(errors, []);
    assert.deepEqual(external, []);
  } finally {
    savedProjects.resolve();
  }
});

test('every portal palette and a phone-width layout keep the editor readable and usable', async t => {
  const wide = await openEditor(t, browser, database);
  const contrast = selector => wide.page.locator(selector).evaluate(node => {
    // A colour the design tokens mix (color-mix) computes as color(srgb r g b) with channels from 0 to 1.
    const parse = value => (value.match(/[\d.]+/g) || []).slice(0, 3).map(Number).map(channel => value.startsWith('color(') ? channel * 255 : channel);
    const luminance = rgb => { const [r, g, b] = rgb.map(c => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    let background = 'rgba(0, 0, 0, 0)', from = node;
    while (from && /rgba\(0, 0, 0, 0\)|transparent/.test(background)) { background = getComputedStyle(from).backgroundColor; from = from.parentElement; }
    const a = luminance(parse(getComputedStyle(node).color)), b = luminance(parse(background));
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  });
  for (const palette of PALETTES) {
    await wide.page.evaluate(theme => { localStorage.setItem('cockpit-theme', theme); window.dispatchEvent(new StorageEvent('storage', { key: 'cockpit-theme', newValue: theme })); }, palette);
    await wide.page.locator(`html[data-theme="${palette}"]`).waitFor();
    assert.ok(await contrast('h1') >= 4.5, `${palette}: heading contrast`);
    assert.ok(await contrast('#status') >= 3, `${palette}: status contrast`);
    assert.ok(await contrast('#newProject') >= 3, `${palette}: button contrast`);
  }
  const narrow = await openEditor(t, browser, database, { viewport: { width: 390, height: 844 } });
  const overflow = await narrow.page.evaluate(() => document.scrollingElement.scrollWidth - document.scrollingElement.clientWidth);
  assert.ok(overflow <= 1, `no horizontal scrolling at phone width (${overflow}px)`);
  await narrow.page.locator('#addClip').setInputFiles(file('Beach.mp4', 'video', clipProbe({ seconds: 3 })));
  await narrow.page.locator('#status').filter({ hasText: 'Beach.mp4 added.' }).waitFor();
  for (const selector of ['#saveProject', '#play', '#track .segment', '#playhead', 'button.video-export', '#addTitle']) {
    if (selector === '#addTitle') await narrow.page.locator('[data-ds-toolrow]').getByRole('button', { name: 'Text', exact: true }).click();
    const box = await narrow.page.locator(selector).first().boundingBox();
    assert.ok(box && box.x >= 0 && box.x + box.width <= 391, `${selector} fits the phone width`);
  }
  await narrow.page.goBack(); await narrow.page.locator('dialog.ds-layer[open]').waitFor({ state: 'detached' });
  await narrow.page.locator('#track .segment').first().click();await narrow.page.locator('[data-ds-toolrow]').getByRole('button', { name: 'Adjust', exact: true }).click();
  assert.equal(await narrow.page.locator('dialog.ds-layer[open] [data-editor-property="in"]').isVisible(), true, 'a selected clip adjusts in a sheet');
});

test('missing permissions disable exactly what they must and send nothing', async t => {
  const noExport = await openEditor(t, browser, database, { denied: ['editor.export'] });
  await noExport.page.locator('#addClip').setInputFiles(file('Beach.mp4', 'video', clipProbe({ seconds: 3 })));
  await status(noExport.page, 'Beach.mp4 added.');
  await key(noExport.page, 'Control+s'); await status(noExport.page, 'Saved · revision 1');
  assert.equal(await noExport.page.locator('#exportMp4').isDisabled(), true);
  assert.equal(await noExport.page.locator('#renderPreview').isDisabled(), true);
  assert.equal(await noExport.page.locator('#exportHint').innerText(), 'Your access does not include exporting.');
  assert.equal(noExport.requests.some(line => line.endsWith('/exports')), false);
  const readOnly = await openEditor(t, browser, database, { denied: ['editor.create', 'editor.change'] });
  await status(readOnly.page, 'Your access does not include creating projects.');
  for (const selector of ['#addClip', '#addBed', '#saveProject', '#saveAsNew', '#newProject']) assert.equal(await readOnly.page.locator(selector).isDisabled(), true, selector);
  assert.equal(readOnly.requests.some(line => line.startsWith('POST')), false, 'nothing was written');
});

test('Delete project asks first, deletes the open project, and is disabled without delete access', async t => {
  const { page, api, errors, requests } = await openEditor(t, browser, database);
  assert.equal(await page.locator('#deleteProject').isDisabled(), true, 'nothing saved yet, nothing to delete');
  await page.locator('#projectName').fill('Throwaway cut'); await page.locator('#projectName').press('Tab');
  await page.locator('#addClip').setInputFiles(file('Beach.mp4', 'video', clipProbe({ seconds: 3 })));
  await status(page, 'Beach.mp4 added.');
  await key(page, 'Control+s'); await status(page, 'Saved · revision 1');
  const id = new URL(page.url()).searchParams.get('project');
  const native = []; page.on('dialog', dialog => { native.push(dialog.type()); void dialog.dismiss(); });
  await projectAction(page, 'Delete project');
  const asked = page.locator('dialog.ds-confirm[open]'); await asked.waitFor();
  assert.match(await asked.textContent(), /Delete "Throwaway cut"/);
  await asked.getByRole('button', { name: 'Cancel' }).click(); await asked.waitFor({ state: 'detached' });
  assert.equal(requests.some(line => line.startsWith('DELETE')), false, 'declining sends nothing');
  assert.equal((await api.call(`/editor/projects/${id}`)).status, 200);
  await projectAction(page, 'Delete project');
  await page.locator('dialog.ds-confirm[open]').getByRole('button', { name: 'Delete project' }).click();
  assert.deepEqual(native, [], 'the page asks, never a native dialog');
  await status(page, 'Deleted Throwaway cut.');
  assert.equal((await api.call(`/editor/projects/${id}`)).status, 404, 'the project is gone');
  assert.equal(await page.locator('#projectName').inputValue(), 'Untitled video');
  assert.equal(await page.locator('#projectList option').count(), 1, 'the list no longer offers it');
  assert.deepEqual(errors, []);

  const keep = await openEditor(t, browser, database, { denied: ['editor.delete'] });
  await keep.page.locator('#addClip').setInputFiles(file('Beach.mp4', 'video', clipProbe({ seconds: 3 })));
  await status(keep.page, 'Beach.mp4 added.');
  await key(keep.page, 'Control+s'); await status(keep.page, 'Saved · revision 1');
  assert.equal(await keep.page.locator('#deleteProject').isDisabled(), true);
  assert.equal(await keep.page.locator('#deleteProject').getAttribute('title'), 'Your access does not include deleting projects.');
  assert.equal(keep.requests.some(line => line.startsWith('DELETE')), false);
});

test('multitrack controls upgrade, edit effects and linked audio, save/reopen and use the existing export job', async t => {
  const value = await openEditor(t, browser, database), { page, api } = value; await addMedia(page);
  await page.locator('#upgradeMultitrack').click(); await page.locator('#multitrackEditor').waitFor();
  assert.equal(await page.locator('#multiTracks .multi-track').count(), 2);
  await page.locator('#multiTrackName').fill('Overlay'); await page.locator('#multiAddTrack').click();
  assert.equal(await page.locator('#multiTracks .multi-track').count(), 3);
  await page.locator('[data-multi-clip]').first().click(); await page.locator('#multi-opacity').fill('70'); await page.locator('#multi-opacity').press('Tab');
  await page.locator('#multiKeyProperty').selectOption('opacity'); await page.locator('#multiKeyFrame').fill('0'); await page.locator('#multiKeyValue').fill('40'); await page.locator('#multiAddKey').click();
  await page.locator('#multiText').fill('Multitrack caption'); await page.locator('#multiTextStart').fill('0'); await page.locator('#multiTextEnd').fill('30'); await page.locator('#multiAddText').click();
  await page.locator('#multiExtractAudio').click();
  await page.locator('#saveProject').click(); await status(page, 'Saved · revision 1');
  const id = new URL(page.url()).searchParams.get('project'), row = (await api.call(`/editor/projects/${id}`)).body.project;
  assert.equal(row.document.version, 2); assert.equal(row.document.tracks.length, 3); assert.equal(row.document.captions[0].text, 'Multitrack caption');
  assert.equal(row.document.tracks[0].clips[0].audioEnabled, false);
  assert.ok(row.document.tracks[1].clips.some(clip => clip.link));
  await page.reload(); await page.locator('html[data-editor-ready="true"]').waitFor();await status(page, 'Saved · revision 1');await page.locator('#multiTracks').waitFor();
  await openExport(page); await page.locator('#exportMp4').click(); await page.locator('#exportStatus').filter({ hasText: 'Export ready' }).waitFor();
  assert.deepEqual(value.errors, []); assert.deepEqual(value.external, []);
});

test('Enter commits a phone project name and the same name reopens from the saved revision', async t => {
  const { page, context, api } = await openEditor(t, browser, database, { viewport: { width: 390, height: 844 }, device: { isMobile: true, hasTouch: true } });
  await status(page, 'Ready.');
  let finishUpload;
  const uploadReady = new Promise(resolve => { finishUpload = resolve; });
  await context.route('**/api/video/editor/media?kind=video', async route => {
    await uploadReady;
    await route.continue();
  });
  await page.locator('#addClip').setInputFiles(file('Harbor.mp4', 'video', clipProbe({ seconds: 3 })));
  const title = page.locator('#projectName');
  await title.fill('Harbor cut');
  finishUpload();
  await status(page, 'Harbor.mp4 added.');
  assert.equal(await title.inputValue(), 'Harbor cut');
  await title.press('Enter');
  assert.equal(await title.evaluate(el => el === document.activeElement), true);
  assert.equal(await page.locator('#dirtyFlag').isVisible(), true);
  await page.locator('#projectAspectRatio').selectOption('9:16');
  const save = page.locator('#saveProject');
  await save.click();
  await status(page, 'Saved · revision 1');
  const id = new URL(page.url()).searchParams.get('project');
  assert.equal((await api.call('/editor/projects/' + id)).body.project.document.name, 'Harbor cut');
  await page.reload();
  await status(page, 'Saved · revision 1');
  assert.equal(await title.inputValue(), 'Harbor cut');
});
