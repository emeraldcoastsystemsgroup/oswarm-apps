'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { playwright, toneWav, studioFixture } = require('./fixtures/studio-server.cjs');

/** @description Open actual Audio controls with explicit fixture authentication and exact resource cleanup. @returns {Promise<object>} Page and API. */
async function open(t, prepare) {
  const f = await studioFixture();
  const browser = await playwright().chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true, extraHTTPHeaders: { authorization: 'Bearer ' + f.token } });
  await f.authenticate(context);
  const page = await context.newPage();
  t.after(async () => {
    if (process.env.OSHAL_AUDIO_REVIEW_PROOF_DIR) {
      await fs.mkdir(process.env.OSHAL_AUDIO_REVIEW_PROOF_DIR, { recursive: true });
      await page.screenshot({ path: path.join(process.env.OSHAL_AUDIO_REVIEW_PROOF_DIR, t.name.startsWith('removing') ? 'audio-removal.png' : 'audio-empty.png') });
      await fs.writeFile(path.join(process.env.OSHAL_AUDIO_REVIEW_PROOF_DIR, 'audio-' + t.name.replace(/[^a-z0-9]+/ig, '-').slice(0, 60) + '-requests.json'), JSON.stringify(f.requests, null, 2));
    }
    await context.close(); await browser.close(); await f.close();
  });
  if (prepare) await prepare(f);
  await page.goto(f.base + '/api/audio/ui');
  await page.locator('#btn-play').waitFor();
  return { ...f, page, browser };
}

/** @description Save through the actual control and require its real committed revision response. @returns {Promise<object>} Saved project. */
async function save(page, button = page.locator('#btn-save-project')) {
  const [response] = await Promise.all([page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname.endsWith('/operations')),
    button.click()]);
  assert.equal(response.status(), 201, await response.text());
  const { project } = await response.json();
  await page.waitForFunction(() => document.getElementById('status').textContent.startsWith('Saved revision'));
  return project;
}

/** @description Import a real fresh WAV as the only local track and save through the human flow. @returns {Promise<object>} Saved project. */
async function importedSession(page, title) {
  while (await page.locator('.btn-remove-trk').count()) await page.locator('.btn-remove-trk').first().click();
  await page.locator('#input-project-title').fill(title);
  await page.locator('#audio-file-input').setInputFiles({ name: 'Review tone.wav', mimeType: 'audio/wav', buffer: toneWav() });
  await page.waitForFunction(() => document.getElementById('status').textContent.startsWith('Imported'));
  const project = await save(page); assert.equal(project.stems.length, 1);
  return project;
}

test('removing a persisted audio stem stays removed after Save Revision and reopening', { timeout: 60000 }, async t => {
  const { page, call } = await open(t);
  await importedSession(page, 'Media Review Audio removal fixture');
  await page.locator('.btn-remove-trk').click();
  assert.equal(await page.locator('#track-list .track-card').count(), 0);
  const saved = await save(page);
  assert.equal(saved.stems.length, 0, 'removed stem must be absent from the committed project');
  await page.reload(); await page.waitForFunction(() => document.getElementById('status').textContent.startsWith('Loaded'));
  assert.equal(await page.locator('#track-list .track-card').count(), 0);
  assert.equal((await call('GET', '/api/audio/editor/projects/' + saved.id)).body.project.stems.length, 0);
});

test('opening an empty saved audio session shows zero tracks rather than the unsaved arrangement', { timeout: 60000 }, async t => {
  const { page } = await open(t, async f => {
    const created = await f.call('POST', '/api/audio/editor/agent-projects', { title: 'Media Review Audio empty fixture' });
    assert.equal(created.status, 201); assert.equal(created.body.project.stems.length, 0);
  });
  await page.waitForFunction(() => document.getElementById('status').textContent.startsWith('Loaded'));
  assert.equal(await page.locator('#project-title').textContent(), 'Media Review Audio empty fixture');
  assert.equal(await page.locator('#track-list .track-card').count(), 0, 'an empty owned session must not display another arrangement');
});

test('New Session clears the previous tracks while first Save retains the imported draft', { timeout: 60000 }, async t => {
  const { page, call } = await open(t);
  const original = await importedSession(page, 'Media Review Audio first fixture');
  await page.locator('#input-project-title').fill('Media Review Audio new fixture');
  const [response] = await Promise.all([page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname.endsWith('/agent-projects')),
    page.locator('#btn-create-project').click()]);
  assert.equal(response.status(), 201);
  const next = (await response.json()).project; assert.notEqual(next.id, original.id);
  await page.waitForFunction(() => document.getElementById('status').textContent.startsWith('Created session'));
  assert.equal(await page.locator('#track-list .track-card').count(), 0, 'a new owned session must clear prior persisted tracks');
  const saved = await save(page); assert.equal(saved.id, next.id); assert.equal(saved.stems.length, 0);
  assert.equal((await call('GET', '/api/audio/editor/projects/' + original.id)).body.project.stems.length, 1);
});

test('saving an explicit removal preserves a concurrent newly added stem', { timeout: 60000 }, async t => {
  const { page, call } = await open(t);
  const original = await importedSession(page, 'Media Review Audio concurrent fixture');
  await page.locator('.btn-remove-trk').click();
  const added = await call('POST', '/api/audio/editor/projects/' + original.id + '/stems', {
    name: 'Concurrent tone', trackName: 'other', audioBase64: toneWav().toString('base64'), mimeType: 'audio/wav',
  });
  assert.equal(added.status, 201);
  const saved = await save(page);
  assert.deepEqual(saved.stems.map(stem => stem.id), [added.body.stem.id]);
  assert.equal(saved.stems[0].name, 'Concurrent tone');
  assert.equal(await page.locator('#track-list .track-card').count(), 1);
});

test('a refused save keeps the pending removal for a later authorized retry', { timeout: 60000 }, async t => {
  const { page, call, token, viewerToken } = await open(t);
  const original = await importedSession(page, 'Media Review Audio refusal fixture');
  await page.locator('.btn-remove-trk').click();
  await page.context().setExtraHTTPHeaders({ authorization: 'Bearer ' + viewerToken });
  const [refused] = await Promise.all([page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname.endsWith('/operations')),
    page.locator('#btn-save-project').click()]);
  assert.equal(refused.status(), 403);
  await page.waitForFunction(() => document.getElementById('status').textContent === 'Failed to save revision.');
  assert.equal((await call('GET', '/api/audio/editor/projects/' + original.id)).body.project.stems.length, 1);
  await page.context().setExtraHTTPHeaders({ authorization: 'Bearer ' + token });
  assert.equal((await save(page)).stems.length, 0);
});

test('MEDIA-AUDIO-EXPORT-REFUSAL-002 keeps the current mix and retries in the selected format', { timeout: 60000 }, async t => {
  const { page, call, token, viewerToken, directory } = await open(t);
  const original = await importedSession(page, 'Synthetic export retry');
  const pan = page.locator('.trk-pan');
  await pan.fill('0.5');
  await pan.press('Tab');
  const downloads = [];
  page.on('download', file => downloads.push(file.suggestedFilename()));
  await page.context().setExtraHTTPHeaders({ authorization: 'Bearer ' + viewerToken });
  await page.locator('#select-export-format').selectOption('mp3');
  for (const [id, format] of [['btn-export-wav', 'WAV'], ['btn-render-mixdown', 'MP3']]) {
    const [refused] = await Promise.all([
      page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname.endsWith('/operations')),
      page.locator('#' + id).click(),
    ]);
    assert.equal(refused.status(), 403);
    await page.locator('#status').filter({ hasText: `No ${format} master exported. Failed to save revision.` })
      .waitFor({ timeout: 3000 });
  }
  assert.deepEqual(downloads, []);
  assert.equal(Number(await pan.inputValue()), 0.5);
  assert.equal((await call('GET', '/api/audio/editor/projects/' + original.id)).body.project.revision, original.revision);
  await page.context().setExtraHTTPHeaders({ authorization: 'Bearer ' + token });
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 15000 }),
    page.locator('#btn-render-mixdown').click(),
  ]);
  assert.match(download.suggestedFilename(), /\.mp3$/);
  const output = path.join(directory, 'retained-edit.mp3');
  await download.saveAs(output);
  const { inspectAudio } = await import('./installed-workflow-acceptance.mjs');
  await inspectAudio(output, 'mp3', 0.5);
  const saved = (await call('GET', '/api/audio/editor/projects/' + original.id)).body.project;
  assert.equal(saved.stems[0].pan, 0.5);
  assert.equal(saved.revision, original.revision + 1);
});

test('MEDIA-AUDIO-PHONE-MASTER-FEEDBACK-003 reports refusal and retry inside Channel Strip', { timeout: 60000 }, async t => {
  const fixture = await open(t);
  const original = await importedSession(fixture.page, 'Synthetic phone master feedback');
  const context = await fixture.browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true,
    isMobile: true, acceptDownloads: true, extraHTTPHeaders: { authorization: 'Bearer ' + fixture.token } });
  t.after(() => context.close());
  await fixture.authenticate(context);
  const phone = await context.newPage();
  await phone.goto(fixture.base + '/api/audio/ui');
  await phone.locator('#status').filter({ hasText: /^Loaded/ }).waitFor();
  await phone.getByRole('button', { name: 'Channel Strip', exact: true }).tap();
  const pan = phone.getByRole('spinbutton', { name: 'Stereo pan (-1..1)' });
  await pan.fill('0.35');
  await pan.press('Tab');
  const downloads = [];
  phone.on('download', output => downloads.push(output.suggestedFilename()));
  await context.setExtraHTTPHeaders({ authorization: 'Bearer ' + fixture.viewerToken });
  const render = phone.getByRole('button', { name: 'Render & Download', exact: true });
  const status = phone.locator('#master-export-status');
  for (const format of ['wav', 'mp3']) {
    await phone.getByRole('combobox', { name: 'Export format' }).selectOption(format);
    const [response] = await Promise.all([
      phone.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname.endsWith('/operations')),
      render.tap(),
    ]);
    assert.equal(response.status(), 403);
    await status.filter({ hasText: `No ${format.toUpperCase()} master exported.` }).waitFor({ state: 'visible', timeout: 3500 });
    assert.equal(Number(await pan.inputValue()), 0.35);
  }
  assert.deepEqual(downloads, []);
  assert.equal((await fixture.call('GET', '/api/audio/editor/projects/' + original.id)).body.project.revision, original.revision);
  await context.setExtraHTTPHeaders({ authorization: 'Bearer ' + fixture.token });
  const [download] = await Promise.all([phone.waitForEvent('download'), render.tap()]);
  await status.filter({ hasText: /Master rendered.*MP3/ }).waitFor({ state: 'visible' });
  assert.match(download.suggestedFilename(), /\.mp3$/);
  const output = path.join(fixture.directory, 'phone-master-retry.mp3');
  await download.saveAs(output);
  const { inspectAudio } = await import('./installed-workflow-acceptance.mjs');
  await inspectAudio(output, 'mp3', 0.35);
  const saved = (await fixture.call('GET', '/api/audio/editor/projects/' + original.id)).body.project;
  assert.equal(saved.stems[0].pan, 0.35);
  assert.equal(saved.revision, original.revision + 1);
});

test('an oversized revision is refused without silently dropping the last track change', { timeout: 60000 }, async t => {
  let project;
  const { page, call } = await open(t, async f => {
    const created = await f.call('POST', '/api/audio/editor/agent-projects', { title: 'Media Review Audio batch fixture' });
    project = created.body.project;
    for (let n = 0; n < 30; n++) assert.equal((await f.call('POST', '/api/audio/editor/projects/' + project.id + '/stems', {
      name: 'Tone ' + n, trackName: 'other', audioBase64: toneWav().toString('base64'), mimeType: 'audio/wav',
    })).status, 201);
  });
  await page.waitForFunction(() => document.getElementById('status').textContent.startsWith('Loaded'));
  const before = (await call('GET', '/api/audio/editor/projects/' + project.id)).body.project;
  await page.locator('.trk-gain').last().fill('2'); await page.locator('.trk-gain').last().press('Tab');
  const [refused] = await Promise.all([page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname.endsWith('/operations')),
    page.locator('#btn-save-project').click()]);
  assert.equal(refused.request().postDataJSON().operations.length, 33);
  assert.equal(refused.status(), 413);
  assert.equal((await refused.json()).error, 'too_many_operations');
  const after = (await call('GET', '/api/audio/editor/projects/' + project.id)).body.project;
  assert.equal(after.revision, before.revision); assert.equal(after.stems.at(-1).gainDb, before.stems.at(-1).gainDb);
  assert.equal(await page.locator('.trk-gain').last().inputValue(), '2.0');
});

test('MEDIA-AUDIO-STARTER-SAVE-001 saves every demo WAV and reopens the five-stem arrangement', { timeout: 60000 }, async t => {
  const { page } = await open(t);
  const uploads = [];
  page.on('request', request => {
    if (request.method() === 'POST' && request.url().endsWith('/stems')) {
      uploads.push(request.headers()['content-type']);
    }
  });
  await page.getByRole('button', { name: 'Load 5-Stem Mix' }).click();
  assert.equal(await page.locator('.track-card').count(), 5);
  await page.getByRole('textbox', { name: 'Project Title' }).fill('Media Review Audio starter fixture');
  const project = await save(page);
  assert.equal(uploads.length, 5);
  for (const type of uploads) assert.match(type, /^multipart\/form-data; boundary=/);
  assert.deepEqual(project.stems.map(stem => stem.name),
    ['Drums & Kit', 'Sub & Analog Bass', 'Rhythm Guitar', 'Lead Guitar', 'Lead Vocal Stem']);
  assert.ok(project.stems.every(stem => stem.blobHash && stem.durationSeconds === 6 && stem.channels === 2));
  await page.reload();
  await page.locator('#status').filter({ hasText: /^Loaded/ }).waitFor();
  assert.equal(await page.locator('.track-card').count(), 5);
});

test('a failed stem upload retains the whole draft and retries without duplicating saved stems', { timeout: 60000 }, async t => {
  const { page, call } = await open(t);
  const capture = '**/api/audio/editor/projects/*/stems';
  let uploads = 0;
  await page.route(capture, route => ++uploads === 2 ? route.abort() : route.continue());
  await page.getByRole('button', { name: 'Load 5-Stem Mix' }).click();
  await page.getByRole('textbox', { name: 'Project Title' }).fill('Media Review Audio retry starter fixture');
  await page.getByRole('button', { name: 'Save Revision' }).first().click();
  await page.locator('#status').filter({ hasText: /Could not save "Sub & Analog Bass"/ }).waitFor();
  assert.equal(await page.locator('.track-card').count(), 5);
  const listing = await call('GET', '/api/audio/editor/projects');
  const id = listing.body.projects[0].id;
  const partial = (await call('GET', '/api/audio/editor/projects/' + id)).body.project;
  assert.deepEqual(partial.stems.map(stem => stem.name), ['Drums & Kit']);
  await page.unroute(capture);
  const saved = await save(page);
  assert.equal(saved.id, id);
  assert.equal(saved.stems.length, 5);
  assert.equal(saved.stems[0].id, partial.stems[0].id);
  assert.equal(new Set(saved.stems.map(stem => stem.id)).size, 5);
});

test('MEDIA-AUDIO-CONCIERGE-RELAY-001 sends the saved mix to the Audio bot door', { timeout: 60000 }, async t => {
  const { base, page, call } = await open(t);
  const { kernelPlatform, windowAsset, windowKernel } = await import('../../scripts/one-chat-window/kernel-window.mjs');
  const platform = kernelPlatform(process.env.STORE_CI_KERNEL_PLATFORM);
  const bot = 'e404b2de-81f6-44c9-bad5-b4c042b7c4d7';
  const door = '/api/swarm/bots/' + bot + '/ask';
  const kernel = windowKernel();
  const host = `<!doctype html><iframe id="studio" src="/api/audio/ui" width="1050" height="810"></iframe>
    <div id="chatPanel" hidden><iframe id="chatWorkspaceFrame" title="Audio Chat"></iframe></div>
    <script type="module">
      import { CockpitEmbeddedChatPanelController } from '/cockpit/js/embedded-chat-panel-controller.js';
      new CockpitEmbeddedChatPanelController({
        getSelectedAgentId: () => '${bot}', getSelectedAgentLabel: () => 'Audio Studio concierge',
        showPanel: show => { document.getElementById('chatPanel').hidden = !show; }
      });
    </script>`;
  await page.route(base + '/**', async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.pathname === '/audio-concierge-test') return route.fulfill({ contentType: 'text/html', body: host });
    const asset = await windowAsset(platform, url.pathname);
    if (asset) return route.fulfill({ status: asset.status, contentType: asset.type, body: asset.body });
    const answer = kernel.handle({ method: request.method(), url, body: request.postData() || '', headers: request.headers() });
    if (answer) return route.fulfill({ status: answer.status, json: answer.json });
    return route.continue();
  });
  await page.goto(base + '/audio-concierge-test?app=audio');
  const studio = page.frameLocator('#studio');
  const message = 'Read the track names and saved revision of this mix.';
  await studio.getByRole('textbox', { name: 'Project Title' }).fill('Media Review Audio concierge fixture');
  await studio.getByRole('textbox', { name: 'Mixing recipe or Cockpit prompt' }).fill(message);
  const [turn] = await Promise.all([
    page.waitForRequest(request => request.method() === 'POST' && new URL(request.url()).pathname === door),
    studio.getByRole('button', { name: 'Open Cockpit Chat' }).click(),
  ]);
  const body = turn.postDataJSON();
  assert.equal(body.message, message);
  assert.equal(body.context.app, 'audio');
  assert.equal(body.context.surface, 'audio-studio');
  assert.equal(body.context.fields.trackCount, '5');
  const { project } = (await call('GET', '/api/audio/editor/projects/' + body.context.recordId)).body;
  assert.equal(project.title, 'Media Review Audio concierge fixture');
  assert.equal(Number(body.context.fields.revision), project.revision);
  assert.equal(project.stems.length, 5);
  await page.locator('#chatWorkspaceFrame').waitFor({ state: 'visible' });
});

test('desktop and touch-phone editing produce independently decoded WAV and MP3 artifacts', { timeout: 90000 }, async t => {
  const f = await open(t);
  const { exerciseStudio, exercisePhone } = await import('./installed-workflow-acceptance.mjs');
  const desktop = await exerciseStudio({ page: f.page, call: f.call, title: 'Media Review Audio artifact fixture', output: f.directory });
  const context = await f.browser.newContext({ viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true,
    extraHTTPHeaders: { authorization: 'Bearer ' + f.token }, acceptDownloads: true });
  try {
    await f.authenticate(context);
    const phone = await context.newPage(); await phone.goto(f.base + '/api/audio/ui');
    const mobile = await exercisePhone({ page: phone, call: f.call, project: desktop.project, output: f.directory });
    if (process.env.OSHAL_AUDIO_REVIEW_PROOF_DIR) {
      await fs.mkdir(process.env.OSHAL_AUDIO_REVIEW_PROOF_DIR, { recursive: true });
      for (const file of ['desktop.wav', 'desktop.mp3', 'phone.mp3']) await fs.copyFile(path.join(f.directory, file), path.join(process.env.OSHAL_AUDIO_REVIEW_PROOF_DIR, 'audio-source-' + file));
      await fs.writeFile(path.join(process.env.OSHAL_AUDIO_REVIEW_PROOF_DIR, 'audio-source-artifacts.json'), JSON.stringify({ desktop, mobile, boundary: 'Actual source page, router, SQLite and DSP; explicit local authentication fixture. Not installed acceptance.' }, null, 2));
    }
  } finally { await context.close(); }
});


test('MEDIA-AUDIO-IMPORT-RECOVERY-001 names a refused file in Sources and retries the same path', { timeout: 60000 }, async t => {
  const fixture = await open(t);
  const original = await importedSession(fixture.page, 'Media Review Audio recovery fixture');
  const context = await fixture.browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true,
    extraHTTPHeaders: { authorization: 'Bearer ' + fixture.token } });
  try {
    await fixture.authenticate(context);
    const phone = await context.newPage();
    await phone.goto(fixture.base + '/api/audio/ui');
    await phone.locator('#status').filter({ hasText: /^Loaded/ }).waitFor();
    await phone.getByRole('button', { name: 'Sources & Voice', exact: true }).tap();
    const picker = phone.locator('#audio-file-input');
    const location = path.join(fixture.directory, 'corrected.wav');
    const choose = async () => {
      const [chooser] = await Promise.all([phone.waitForEvent('filechooser'), picker.click()]);
      await chooser.setFiles(location);
    };
    await fs.writeFile(location, 'Ordinary text labelled as audio.');
    await choose();
    const message = phone.locator('#audio-import-status');
    await message.filter({ hasText: /corrected\.wav.*choose another/i }).waitFor({ timeout: 4000 });
    assert.equal(await picker.getAttribute('aria-invalid'), 'true');
    assert.equal(await picker.inputValue(), '');
    const retained = await fixture.call('GET', '/api/audio/editor/projects/' + original.id);
    assert.deepEqual(retained.body.project, original);
    await fs.writeFile(location, toneWav());
    await choose();
    await phone.locator('#status').filter({ hasText: /Imported "corrected\.wav"/ }).waitFor();
    assert.equal(await message.textContent(), '');
    assert.equal(await picker.getAttribute('aria-invalid'), null);
    assert.equal(await phone.locator('.track-card').count(), 2);
    const saveOnPhone = phone.getByRole('button', { name: 'Save Revision', exact: true });
    assert.equal(await saveOnPhone.count(), 1, 'the phone exposes its own Save Revision action');
    const saved = await save(phone, saveOnPhone);
    assert.equal(saved.id, original.id);
    assert.equal(saved.stems.length, 2);
    await phone.reload();
    await phone.locator('#status').filter({ hasText: /^Loaded/ }).waitFor();
    assert.equal(await phone.locator('.track-card').count(), 2);
  } finally { await context.close(); }
});

test('desktop skin: one app row, and the transport, macros and track controls are 24px with 12px type', { timeout: 60000 }, async t => {
  const { page } = await open(t);
  await page.locator('#track-list .track-card').first().waitFor();
  const seen = await page.evaluate(() => {
    const drawn = el => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
    const centre = el => { const b = el.getBoundingClientRect(); return Math.round(b.top + b.height / 2); };
    const head = ['select-project-list', 'input-project-title', 'btn-save-project', 'btn-render-mixdown', 'btn-export-wav', 'btn-nav-concierge-toggle'].map(id => centre(document.getElementById(id)));
    const stage = [...document.querySelectorAll('.transport-bar .btn, .macro-strip .btn, .track-head .btn, .track-head input[type="number"]')].filter(drawn);
    const worded = [...document.querySelectorAll('body *')].filter(el => drawn(el) && [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()));
    const small = worded.filter(el => parseFloat(getComputedStyle(el).fontSize) < 12).map(el => `${el.tagName.toLowerCase()}.${el.className} ${getComputedStyle(el).fontSize}`);
    const macroRows = new Set([...document.querySelectorAll('.macro-strip > *')].map(centre)).size;
    return { head: [...new Set(head)], bar: Math.round(document.querySelector('.wb-bar').getBoundingClientRect().height), count: stage.length, macroRows,
      heights: [...new Set(stage.map(el => Math.round(el.getBoundingClientRect().height)))], sizes: [...new Set(stage.map(el => getComputedStyle(el).fontSize))], small: [...new Set(small)] };
  });
  t.diagnostic(JSON.stringify(seen));
  assert.ok(seen.count >= 12, `the transport, the macros and a track's controls are on the page (${seen.count})`);
  assert.equal(seen.head.length, 1, `the session picker, its name, Save Revision, Render Master, Export WAV and Concierge are one row: ${seen.head}`);
  assert.ok(seen.bar <= 40, `the app row is one slim row: ${seen.bar}px`);
  assert.equal(seen.macroRows, 1, 'the label and the six formula macros are one row');
  assert.deepEqual(seen.heights, [24], 'the stage controls are 24px');
  assert.deepEqual(seen.sizes, ['12px'], 'with 12px type');
  assert.deepEqual(seen.small, [], 'no text is under 12px');
});
