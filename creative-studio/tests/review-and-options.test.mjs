import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fixture, dependencies } from './fixtures/editor-source-postgres.fixture.mjs';

const pkgRoot = fileURLToPath(new URL('../', import.meta.url));
const reqDeps = dependencies();
const { createSourceProjectRoutes } = await import('../routes/source-projects.mjs');
const yaml = reqDeps('js-yaml');
const manifest = yaml.load(await readFile(resolve(pkgRoot, 'oshal-app.yaml'), 'utf8'));

function actors() {
  return {
    alice: { issuer: 'https://crs-review.fixture', sub: 'alice', principalId: 'p-alice', tenantIds: ['t-alice'], isActive: true },
    bob: { issuer: 'https://crs-review.fixture', sub: 'bob', principalId: 'p-bob', tenantIds: ['t-bob'], isActive: true },
  };
}

async function startServer(t, pool, { platform = null } = {}) {
  const express = reqDeps('express');
  await pool.query(await readFile(resolve(pkgRoot, 'migrations/007-creative-studio-rp-enhancements.sql'), 'utf8'));
  await pool.query(await readFile(resolve(pkgRoot, 'migrations/008-creative-studio-story-runs.sql'), 'utf8'));
  const dataDir = await mkdtemp(join(tmpdir(), 'crs-review-data-'));
  const prevDir = process.env.OSHAL_PACKAGE_DATA_DIR;
  process.env.OSHAL_PACKAGE_DATA_DIR = dataDir;
  t.after(async () => {
    if (prevDir === undefined) delete process.env.OSHAL_PACKAGE_DATA_DIR;
    else process.env.OSHAL_PACKAGE_DATA_DIR = prevDir;
    await rm(dataDir, { recursive: true, force: true });
  });
  const people = actors();
  let current = people.alice;
  let workerOnline = true;
  const enqueued = [];
  const ctx = {
    appPackageDir: pkgRoot,
    pool,
    vidsWorkerRegistry: {
      listClients: () => (workerOnline ? [{ clientId: 'vids-worker-1', status: 'online', healthy: true, capabilities: ['content.next', 'content.produce'] }] : []),
      enqueueTask: async (clientId, task) => { enqueued.push({ clientId, task }); return { taskId: task.taskId }; },
    },
    intent: async () => ({ app: 'creative-studio', principal: { id: current.principalId, issuer: current.issuer, subject: current.sub, tenant: current.tenantIds[0], state: 'active' } }),
    authorization: {
      registerResource() {},
      currentActor: () => current,
      authorize: async () => ({ allowed: true }),
    },
  };
  const app = express();
  app.use((reqObj, _res, next) => {
    current = reqObj.headers['x-test-actor'] === 'bob' ? people.bob : people.alice;
    next();
  });
  app.use('/api/creative-studio', createSourceProjectRoutes(ctx));
  app.get('/api/creative-studio/review', (_q, res) => res.sendFile(resolve(pkgRoot, 'tools/review.html')));
  app.get('/api/creative-studio/home-summary', (_q, res) => res.json({ metrics: [], items: [] }));
  app.get('/api/swarm/apps/home-plan', (_q, res) => res.json({ apps: [] }));
  if (platform) {
    app.use('/shared/ui', express.static(resolve(platform, 'src/shared/ui')));
    app.use('/cockpit', express.static(resolve(platform, 'src/pages/cockpit')));
  }
  const server = app.listen(0, '127.0.0.1');
  await new Promise(done => server.once('listening', done));
  t.after(() => new Promise(done => { server.closeAllConnections(); server.close(done); }));
  return { origin: `http://127.0.0.1:${server.address().port}`, setWorkerOnline: v => { workerOnline = v; }, enqueued, dataDir };
}

async function apiJson(origin, path, { method = 'GET', body, actor = 'alice' } = {}) {
  const res = await fetch(`${origin}/api/creative-studio${path}`, {
    method,
    headers: { 'x-test-actor': actor, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

function probeAll(filePath) {
  const out = execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', filePath], { encoding: 'utf8' });
  return JSON.parse(out);
}

test('manifest declares reviewBeforeRender, voice, captions, music, language and creative_approve_story tool', () => {
  const byName = new Map(manifest.tools.map(tool => [tool.name, tool]));
  for (const name of ['creative_produce_next', 'creative_produce']) {
    const props = byName.get(name)?.inputSchema?.properties || {};
    for (const field of ['voice', 'captions', 'music', 'language', 'reviewBeforeRender']) {
      assert.ok(Object.hasOwn(props, field), `${name} declares ${field}`);
    }
  }
  const approve = byName.get('creative_approve_story');
  assert.ok(approve);
  assert.equal(approve.executor.apiEndpoint, 'POST /api/creative-studio/stories/jobs/{input.id}/approve');
  assert.equal(approve.defaultAuthMode, 'ask');
  assert.equal(approve.requiresApproval, true);
  assert.deepEqual(approve.inputSchema.required, ['id']);
});

test('CREATE-TOOL-CREATIVE-STUDIO-06 & -08: stage for review without spending quota, edit scenes & options, approve to dispatch, and enforce RLS', async t => {
  const db = await fixture(t, 'story_source');
  const srv = await startServer(t, db.pool);

  // Invalid production option values refuse cleanly with 400
  for (const [field, bad, code] of [
    ['voice', 'robot-9000', 'invalid_story_voice'],
    ['captions', 'flashing', 'invalid_story_captions'],
    ['music', 'heavy-metal', 'invalid_story_music'],
    ['language', 'xx', 'invalid_story_language'],
  ]) {
    const res = await apiJson(srv.origin, '/stories/produce', {
      method: 'POST',
      body: { title: 'Check', script: 'Hello world.', [field]: bad },
    });
    assert.equal(res.status, 400);
    assert.equal(res.body.error, code);
  }

  // Stage with reviewBeforeRender: true while worker is ONLINE -> ZERO worker dispatch!
  const staged = await apiJson(srv.origin, '/stories/produce', {
    method: 'POST',
    body: {
      title: 'Lantern Cove',
      script: 'Evening bells rang across the cove. Three little boats sailed past the pier. Fireflies lit the wooden dock.',
      sceneCount: 3,
      shape: '9:16',
      voice: 'storyteller-bright',
      captions: 'bold-highlight',
      music: 'whimsical-piano',
      language: 'es',
      reviewBeforeRender: true,
    },
  });
  assert.equal(staged.status, 201);
  assert.equal(staged.body.status, 'draft_recorded');
  assert.equal(staged.body.reviewRequired, true);
  assert.equal(staged.body.dispatched, false);
  assert.equal(srv.enqueued.length, 0, 'reviewBeforeRender never dispatches to worker');
  assert.equal(staged.body.scenes.length, 3);
  assert.deepEqual(staged.body.productionOptions, {
    voice: 'storyteller-bright',
    captions: 'bold-highlight',
    music: 'whimsical-piano',
    language: 'es',
  });

  // Bob cannot approve Alice's staged job
  const bobApprove = await apiJson(srv.origin, `/stories/jobs/${staged.body.job.id}/approve`, { method: 'POST', body: {}, actor: 'bob' });
  assert.equal(bobApprove.status, 404);

  // Alice edits scene 1 and approves -> updates source project revision 2 and dispatches to worker with edited scenes & options
  const editedScenes = staged.body.scenes.map((scene, idx) =>
    idx === 0 ? { ...scene, text: 'Golden lanterns shimmered over the quiet cove.', duration: 7 } : scene,
  );
  const approved = await apiJson(srv.origin, `/stories/jobs/${staged.body.job.id}/approve`, {
    method: 'POST',
    body: { scenes: editedScenes, voice: 'calm-classic', music: 'cozy-lullaby' },
  });
  assert.equal(approved.status, 200);
  assert.equal(approved.body.status, 'queued');
  assert.equal(approved.body.dispatched, true);
  assert.equal(srv.enqueued.length, 1);
  const dispatchedArgs = srv.enqueued[0].task.input.arguments;
  assert.equal(dispatchedArgs.voice, 'calm-classic');
  assert.equal(dispatchedArgs.captions, 'bold-highlight');
  assert.equal(dispatchedArgs.music, 'cozy-lullaby');
  assert.equal(dispatchedArgs.language, 'es');
  assert.equal(dispatchedArgs.scenes[0].text, 'Golden lanterns shimmered over the quiet cove.');
  assert.equal(approved.body.project.revision, 2);

  // Second approve refuses with 409
  const dup = await apiJson(srv.origin, `/stories/jobs/${staged.body.job.id}/approve`, { method: 'POST', body: {} });
  assert.equal(dup.status, 409);
  assert.equal(dup.body.error, 'story_job_already_dispatched');

  // Offline worker: stage via /stories/next with reviewBeforeRender: true, then approve -> awaiting_worker honestly
  srv.setWorkerOnline(false);
  const nextStaged = await apiJson(srv.origin, '/stories/next', {
    method: 'POST',
    body: { reviewBeforeRender: true, voice: 'playful-kid', captions: 'top-banner', music: 'none', language: 'fr' },
  });
  assert.equal(nextStaged.status, 201);
  assert.equal(nextStaged.body.status, 'draft_recorded');
  const offlineApprove = await apiJson(srv.origin, `/stories/jobs/${nextStaged.body.job.id}/approve`, { method: 'POST', body: {} });
  assert.equal(offlineApprove.status, 200);
  assert.equal(offlineApprove.body.status, 'awaiting_worker');
  assert.equal(offlineApprove.body.dispatched, false);
});

test('CREATE-TOOL-CREATIVE-STUDIO-08: rendered FFmpeg MP4 builds reflect captions, music audio bed, and language metadata', async t => {
  const db = await fixture(t, 'story_source');
  const srv = await startServer(t, db.pool);

  const makeAndRender = async (name, productionOptions) => {
    const created = await apiJson(srv.origin, '/source-projects', {
      method: 'POST',
      body: {
        requestKey: randomUUID(),
        model: {
          version: 1, kind: 'story', title: name, notes: 'Short test narration.', sourceUrl: '', mode: 'episode',
          aspectRatio: '16:9',
          productionOptions,
          scenes: [{ id: randomUUID(), title: 'Opening', text: 'Sunlight spilled across the harbor.', duration: 2 }],
        },
      },
    });
    assert.equal(created.status, 201);
    const built = await apiJson(srv.origin, `/source-projects/${created.body.project.id}/builds`, { method: 'POST', body: {} });
    assert.equal(built.status, 201);
    const res = await fetch(`${srv.origin}${built.body.build.downloadUrl}`, { headers: { 'x-test-actor': 'alice' } });
    assert.equal(res.status, 200);
    const outPath = join(srv.dataDir, `${name}.mp4`);
    await writeFile(outPath, Buffer.from(await res.arrayBuffer()));
    return { outPath, probe: probeAll(outPath) };
  };

  const withMusic = await makeAndRender('with-music', {
    voice: 'storyteller-bright', captions: 'bold-highlight', music: 'whimsical-piano', language: 'es',
  });
  const noMusic = await makeAndRender('no-music', {
    voice: 'calm-classic', captions: 'off', music: 'none', language: 'fr',
  });

  // Build A has video + AAC music stream with Spanish tag & comment metadata
  assert.equal(withMusic.probe.streams.length, 2, 'video + audio stream when music is selected');
  const videoA = withMusic.probe.streams.find(s => s.codec_type === 'video');
  const audioA = withMusic.probe.streams.find(s => s.codec_type === 'audio');
  assert.equal(videoA.codec_name, 'h264');
  assert.equal(videoA.tags.language, 'spa');
  assert.equal(audioA.codec_name, 'aac');
  assert.equal(audioA.tags.language, 'spa');
  assert.equal(audioA.tags.handler_name, 'music:whimsical-piano');
  assert.equal(withMusic.probe.format.tags.comment, 'voice=storyteller-bright;captions=bold-highlight;music=whimsical-piano;language=es');

  // Build B has video only (no audio stream) with French tag & captions off
  assert.equal(noMusic.probe.streams.length, 1, 'video only when music is none');
  assert.equal(noMusic.probe.streams[0].tags.language, 'fra');
  assert.equal(noMusic.probe.format.tags.comment, 'voice=calm-classic;captions=off;music=none;language=fr');

  // Visual proof: bold-highlight caption bar produces distinct lower-frame bytes compared to captions off
  const frameA = join(srv.dataDir, 'frameA.png');
  const frameB = join(srv.dataDir, 'frameB.png');
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', withMusic.outPath, '-frames:v', '1', frameA]);
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', noMusic.outPath, '-frames:v', '1', frameB]);
  const bytesA = await readFile(frameA);
  const bytesB = await readFile(frameB);
  assert.equal(bytesA.equals(bytesB), false, 'caption & localized label render distinct video frames');
});

test('Chromium 1440x900 and 412x915 touch: choose voice/captions/music/language, stage & edit scenes before rendering, approve & verify >= 44px phone targets', async t => {
  const platform = process.env.OSHAL_PLATFORM_ROOT;
  assert.ok(platform, 'OSHAL_PLATFORM_ROOT required for Chromium proof');
  const db = await fixture(t, 'story_source');
  const srv = await startServer(t, db.pool, { platform });
  const { chromium } = reqDeps('playwright');
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());

  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  t.after(() => context.close());
  const page = await context.newPage();
  const errors = [], dialogs = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', d => { dialogs.push(d.message()); d.dismiss(); });

  await page.goto(`${srv.origin}/api/creative-studio/review`);
  await page.locator('#customStoryVoice').waitFor();

  // Fill custom story form with explicit voice, captions, music, language and click Review scenes before rendering
  await page.locator('#customStoryTitle').fill('Harbor Firefly');
  await page.locator('#customStoryScript').fill('Dusk settled over the quiet bay. A golden firefly guided the little sailboat home. Everyone cheered from the lantern pier.');
  await page.locator('#customStoryScenes').fill('3');
  await page.locator('#customStoryShape').selectOption('9:16');
  await page.locator('#customStoryVoice').selectOption('storyteller-bright');
  await page.locator('#customStoryCaptions').selectOption('bold-highlight');
  await page.locator('#customStoryMusic').selectOption('whimsical-piano');
  await page.locator('#customStoryLanguage').selectOption('es');

  await page.locator('#reviewStoryDraftBtn').click();
  await page.locator('#storyReviewPanel').waitFor({ state: 'visible' });
  assert.equal(srv.enqueued.length, 0, 'staging for review spends zero render quota even when worker is online');
  assert.equal(await page.locator('#storyReviewScenes .story-review-scene').count(), 3);

  // Edit Scene 1 narration and save edits without rendering
  await page.locator('#storyReviewScenes .story-review-text').first().fill('Bright fireflies danced above the silver water.');
  await page.locator('#saveReviewScenesBtn').click();
  await page.locator('#storyProductionStatus').filter({ hasText: /Saved scene edits.*Not rendered yet/i }).waitFor();
  assert.equal(srv.enqueued.length, 0, 'saving reviewed scene edits still spends zero render quota');

  // Approve & start render -> dispatches edited scene + production options to worker
  await page.locator('#approveRenderStoryBtn').click();
  await page.locator('#storyReviewPanel').waitFor({ state: 'hidden' });
  await page.locator('#storyJobsRecords').filter({ hasText: /Harbor Firefly.*storyteller-bright.*bold-highlight.*whimsical-piano.*es/ }).waitFor();
  assert.equal(srv.enqueued.length, 1);
  assert.equal(srv.enqueued[0].task.input.arguments.scenes[0].text, 'Bright fireflies danced above the silver water.');
  assert.equal(srv.enqueued[0].task.input.arguments.language, 'es');

  // Verify phone 412x915 touch viewport: >= 44px targets and zero horizontal overflow with review panel open
  const phoneCtx = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2.625 });
  t.after(() => phoneCtx.close());
  const phone = await phoneCtx.newPage();
  phone.on('pageerror', e => errors.push('phone: ' + e.message));
  await phone.goto(`${srv.origin}/api/creative-studio/review`);
  await phone.locator('#customStoryVoice').waitFor();

  for (const id of ['customStoryVoice', 'customStoryCaptions', 'customStoryMusic', 'customStoryLanguage', 'reviewStoryDraftBtn']) {
    const box = await phone.locator('#' + id).boundingBox();
    assert.ok(box && box.height >= 44, `phone #${id} >= 44px tall (got ${box?.height})`);
  }
  assert.equal(await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true, 'zero horizontal overflow at 412x915');

  // Tap Review scenes on a library card on phone and verify zero overflow with review panel visible
  await phone.locator('[data-review-story="fox-and-grapes"]').tap();
  await phone.locator('#storyReviewPanel').waitFor({ state: 'visible' });
  assert.equal(await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true, 'zero horizontal overflow at 412x915 with review panel open');

  assert.deepEqual(dialogs, []);
  assert.deepEqual(errors, []);
});
