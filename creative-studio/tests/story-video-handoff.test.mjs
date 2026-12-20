import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fixture, dependencies } from './fixtures/editor-source-postgres.fixture.mjs';
import { buildVideoPackageSpec, buildVideoTimelineDocument, fitSceneDurations, VIDEO_FPS } from '../routes/story-video-handoff.mjs';
import { validateTimeline } from '../../video/tools/editor/timeline-validation.mjs';

const pkgRoot = fileURLToPath(new URL('../', import.meta.url));
const reqDeps = dependencies();
const { createSourceProjectRoutes } = await import('../routes/source-projects.mjs');
const { chromium } = reqDeps('playwright');
const express = reqDeps('express');

function actors() {
  return {
    alice: { issuer: 'https://crs-video.fixture', sub: 'alice', principalId: 'p-alice', tenantIds: ['t-alice'], isActive: true },
    bob: { issuer: 'https://crs-video.fixture', sub: 'bob', principalId: 'p-bob', tenantIds: ['t-bob'], isActive: true },
  };
}

function mountMockVideoApi(app, recorded) {
  app.get('/api/video/editor/capabilities', (_q, res) => res.json({
    profile: { id: 'hd720p30', width: 1280, height: 720, fps: 30 },
    aspectRatios: ['16:9', '9:16', '1:1'],
    mediaTransport: { chunkBytes: 65536 },
  }));
  const chunks = new Map();
  app.post('/api/video/editor/media', express.json({ limit: '512kb' }), (req, res) => {
    const body = req.body || {};
    if (body.op === 'begin') {
      const id = randomUUID();
      chunks.set(id, { total: body.bytes, parts: [] });
      res.status(201).json({ id, chunkBytes: 65536 });
      return;
    }
    if (body.op === 'chunk') {
      const entry = chunks.get(body.id);
      entry.parts.push(Buffer.from(body.data, 'base64'));
      res.json({ ok: true });
      return;
    }
    if (body.op === 'finish') {
      const entry = chunks.get(body.id);
      const buf = Buffer.concat(entry.parts);
      recorded.uploadedBytes.push(buf);
      const media = { id: randomUUID(), name: 'story.mp4', frames: 360, width: 1280, height: 720, audio: true };
      recorded.media.push(media);
      res.status(201).json({ media });
      return;
    }
    res.status(400).json({ error: 'unexpected_media_op' });
  });
  app.post('/api/video/editor/projects', express.json({ limit: '512kb' }), (req, res) => {
    const validated = validateTimeline(req.body.document);
    const project = { id: randomUUID(), title: req.body.title, revision: 1, document: validated };
    recorded.projects.push(project);
    res.status(201).json({ project });
  });
}

async function startServer(t, pool) {
  await pool.query(await readFile(resolve(pkgRoot, 'migrations/007-creative-studio-rp-enhancements.sql'), 'utf8'));
  await pool.query(await readFile(resolve(pkgRoot, 'migrations/008-creative-studio-story-runs.sql'), 'utf8'));
  const dataDir = await mkdtemp(join(tmpdir(), 'crs-vid-handoff-'));
  const prevDir = process.env.OSHAL_PACKAGE_DATA_DIR;
  process.env.OSHAL_PACKAGE_DATA_DIR = dataDir;
  t.after(async () => {
    if (prevDir === undefined) delete process.env.OSHAL_PACKAGE_DATA_DIR;
    else process.env.OSHAL_PACKAGE_DATA_DIR = prevDir;
    await rm(dataDir, { recursive: true, force: true });
  });
  const people = actors();
  let current = people.alice;
  const recorded = { uploadedBytes: [], media: [], projects: [] };
  const ctx = {
    appPackageDir: pkgRoot, pool,
    vidsWorkerRegistry: { listClients: () => [], enqueueTask: async () => ({ taskId: randomUUID() }) },
    intent: async () => ({ app: 'creative-studio', principal: { id: current.principalId, issuer: current.issuer, subject: current.sub, tenant: current.tenantIds[0], state: 'active' } }),
    authorization: { registerResource() {}, currentActor: () => current, authorize: async () => ({ allowed: true }) },
  };
  const app = express();
  app.use((reqObj, _res, next) => { current = reqObj.headers['x-test-actor'] === 'bob' ? people.bob : people.alice; next(); });
  app.use('/api/creative-studio', createSourceProjectRoutes(ctx));
  app.get('/api/creative-studio/review', (_q, res) => res.sendFile(resolve(pkgRoot, 'tools/review.html')));
  app.get('/api/creative-studio/home-summary', (_q, res) => res.json({ metrics: [], items: [] }));
  app.get('/api/swarm/apps/home-plan', (_q, res) => res.json({ apps: [] }));
  mountMockVideoApi(app, recorded);
  const platform = process.env.OSHAL_KERNEL_PLATFORM || resolve(pkgRoot, '../../oshal-kernel/platform');
  if (existsSync(resolve(platform, 'src/shared/ui'))) {
    app.use('/shared/ui', express.static(resolve(platform, 'src/shared/ui')));
    app.use('/cockpit', express.static(resolve(platform, 'src/pages/cockpit')));
  }
  const server = app.listen(0, '127.0.0.1');
  await new Promise((done) => server.once('listening', done));
  t.after(() => new Promise((done) => { server.closeAllConnections(); server.close(done); }));
  return { origin: `http://127.0.0.1:${server.address().port}`, recorded, dataDir };
}

function probeClip(filePath) {
  return JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', filePath], { encoding: 'utf8' }));
}

test('buildVideoPackageSpec and buildVideoTimelineDocument produce valid Video Studio timelines with separate scene clips and editable captions', () => {
  const job = { id: randomUUID(), title: 'Sunlit Fable', script: 'First beat. Second beat. Third beat. Fourth beat.', scene_count: 4, shape: '16:9' };
  const model = {
    title: 'Sunlit Fable', aspectRatio: '16:9',
    productionOptions: { voice: 'storyteller-bright', captions: 'bold-highlight', music: 'whimsical-piano', language: 'en' },
    scenes: [
      { id: randomUUID(), title: 'Opening meadow', text: 'A tortoise steps up to the ribbon.', duration: 10 },
      { id: randomUUID(), title: 'Sprint ahead', text: 'The hare dashes past the pine trees.', duration: 12 },
      { id: randomUUID(), title: 'Steady pace', text: 'Step by step the tortoise keeps moving.', duration: 10 },
      { id: randomUUID(), title: 'Finish line', text: 'Slow and steady crosses the line first.', duration: 10 },
    ],
  };
  assert.ok(fitSceneDurations(model.scenes).reduce((a, b) => a + b, 0) <= 30, 'scaled durations fit 30s single-clip bound');
  const spec = buildVideoPackageSpec(job, model);
  assert.equal(spec.fps, VIDEO_FPS);
  assert.equal(spec.sceneClips.length, 4);
  assert.equal(spec.captionsEnabled, true);
  assert.equal(spec.captionCues.length, 4);
  assert.equal(spec.captionCues[0].color, '#fde047');

  const payload = buildVideoTimelineDocument({
    title: spec.title, aspectRatio: spec.aspectRatio,
    media: { id: randomUUID(), name: spec.fileName, frames: spec.totalFrames, width: spec.width, height: spec.height, audio: true },
    sceneClips: spec.sceneClips, captionCues: spec.captionCues,
  });
  const validated = validateTimeline(payload.document);
  assert.equal(validated.segments.length, 4, 'each scene is its own timeline clip segment');
  assert.equal(validated.captions.length, 4, 'each scene carries an editable caption cue');
  assert.equal(validated.segments[1].in, validated.segments[0].out);

  // When captions === 'off', editable captions are omitted cleanly
  const noCapSpec = buildVideoPackageSpec(job, { ...model, productionOptions: { ...model.productionOptions, captions: 'off' } });
  assert.equal(noCapSpec.captionsEnabled, false);
  assert.deepEqual(noCapSpec.captionCues, []);
  const noCapDoc = validateTimeline(buildVideoTimelineDocument({
    title: noCapSpec.title, aspectRatio: noCapSpec.aspectRatio,
    media: { id: randomUUID(), name: noCapSpec.fileName, frames: noCapSpec.totalFrames, width: noCapSpec.width, height: noCapSpec.height, audio: true },
    sceneClips: noCapSpec.sceneClips, captionCues: noCapSpec.captionCues,
  }).document);
  assert.equal(noCapDoc.captions, undefined);
});

async function assertVideoPackageRouteAndProbe(srv) {
  const api = async (path, { method = 'GET', body, actor = 'alice' } = {}) => {
    const res = await fetch(`${srv.origin}/api/creative-studio${path}`, {
      method,
      headers: { 'x-test-actor': actor, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    return { status: res.status, headers: res.headers, body: await res.json().catch(() => ({})) };
  };
  const created = await api('/stories/produce', {
    method: 'POST',
    body: {
      title: 'Editable Owl Story',
      script: 'An owl listens in the oak tree. The moon rises over the brook. Friends gather by the lantern. Everyone smiles at dawn.',
      sceneCount: 4, shape: '16:9', voice: 'narrator-warm', captions: 'top-banner', music: 'cozy-lullaby', language: 'en',
    },
  });
  assert.equal(created.status, 201);
  const jobId = created.body.job.id;
  assert.equal((await api(`/stories/jobs/${jobId}/video-package`, { method: 'POST', body: {}, actor: 'bob' })).status, 404);
  const pkg = await api(`/stories/jobs/${jobId}/video-package`, { method: 'POST', body: {} });
  assert.equal(pkg.status, 201);
  assert.deepEqual([pkg.body.fps, pkg.body.sceneClips.length, pkg.body.captionCues.length], [30, 4, 4]);
  assert.equal((await fetch(`${srv.origin}/api/creative-studio/stories/jobs/${jobId}/video-package/clip.mp4`, { headers: { 'x-test-actor': 'bob' } })).status, 404);

  const clipRes = await fetch(`${srv.origin}${pkg.body.mediaUrl}`, { headers: { 'x-test-actor': 'alice' } });
  assert.equal(clipRes.status, 200);
  assert.equal(clipRes.headers.get('cache-control'), 'private, no-store');
  assert.equal(clipRes.headers.get('x-content-type-options'), 'nosniff');
  assert.match(clipRes.headers.get('content-disposition') || '', /attachment; filename="editable-owl-story-16x9\.mp4"/);
  const probePath = join(srv.dataDir, 'probe.mp4');
  await writeFile(probePath, Buffer.from(await clipRes.arrayBuffer()));
  const probed = probeClip(probePath);
  const vStream = probed.streams.find((s) => s.codec_type === 'video');
  assert.equal(vStream.codec_name, 'h264');
  assert.equal(vStream.r_frame_rate, '30/1');
  assert.ok(probed.streams.some((s) => s.codec_type === 'audio' && s.codec_name === 'aac'), 'music bed muxed as AAC');
  return jobId;
}

async function verifyVideoHandoffViewport(browser, srv, jobId, width, height, mobile) {
  const ctx = await browser.newContext({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${srv.origin}/api/creative-studio/review`, { waitUntil: 'networkidle' });
  const navBtn = page.getByRole('button', { name: 'Saved' });
  if (mobile && await navBtn.isVisible()) await navBtn.click();
  const editBtn = page.locator(`button[data-edit-video-job-id="${jobId}"]`);
  await editBtn.waitFor({ state: 'visible', timeout: 15000 });
  if (mobile) {
    const btnBox = await editBtn.boundingBox();
    assert.ok(btnBox && btnBox.height >= 44, `Edit in Video Studio >= 44px on phone (${btnBox?.height})`);
  }
  const beforeProjects = srv.recorded.projects.length;
  await editBtn.click();
  await page.waitForFunction(() => Boolean(document.getElementById('storyProductionStatus')?.dataset.videoProjectId), { timeout: 30000 });
  if (mobile && await navBtn.isVisible()) await navBtn.click();
  assert.equal(srv.recorded.projects.length, beforeProjects + 1);
  const createdProj = srv.recorded.projects.at(-1);
  assert.equal(createdProj.document.segments.length, 4, '4 separate scene clip segments in Video Studio');
  assert.equal(createdProj.document.captions.length, 4, '4 editable caption cues in Video Studio');
  assert.equal(createdProj.document.captions[0].position, 'top');
  const link = page.locator('#storyProductionStatus a.story-video-link');
  assert.equal(await link.getAttribute('target'), '_top');
  assert.equal(await link.getAttribute('href'), `/cockpit/?app=video&project=${createdProj.id}`);
  if (mobile) {
    const box = await link.boundingBox();
    assert.ok(box && box.height >= 44, `open link >= 44px on phone (${box?.height})`);
  }
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(overflow <= 1, `zero horizontal overflow at ${width}px (delta=${overflow})`);
  assert.deepEqual(errors, [], `zero pageerrors at ${width}px: ${errors.join('; ')}`);
  await ctx.close();
}

test('CREATE-TOOL-CREATIVE-STUDIO-07: PostgreSQL RLS, 30 fps FFmpeg/ffprobe clip, and Chromium 1440x900 + 412x915 Edit in Video Studio E2E', { timeout: 180000 }, async (t) => {
  const db = await fixture(t, 'story_source');
  const srv = await startServer(t, db.pool);
  const jobId = await assertVideoPackageRouteAndProbe(srv);
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  for (const [width, height, mobile] of [[1440, 900, false], [412, 915, true]]) {
    await verifyVideoHandoffViewport(browser, srv, jobId, width, height, mobile);
  }
});
