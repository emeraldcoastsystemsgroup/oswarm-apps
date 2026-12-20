'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const Module = require('node:module');

const PKG_ROOT = path.resolve(__dirname, '..');
const SRT_URL = pathToFileURL(path.join(PKG_ROOT, 'tools/editor/srt-captions.mjs')).href;
const VAL_URL = pathToFileURL(path.join(PKG_ROOT, 'tools/editor/timeline-validation.mjs')).href;
const origLoad = Module._load;
Module._load = function (req, ...rest) {
  if (req === '@/shared/logger') return { createChildLogger: () => ({ error() {}, warn() {}, info() {}, debug() {} }) };
  if (req === 'express') return { json: () => function jsonParser(_req, _res, next) { next(); } };
  return origLoad.call(this, req, ...rest);
};
const { registerSrtRoutes } = require('../routes/video-editor-srt.js');
const { EditorError } = require('../routes/video-editor-types.js');

const PROJECT_ID = '11111111-1111-4111-8111-111111111111';
const ASSET_ID = 'aaaaaaaa-0000-4000-8000-000000000001';

function buildV2Doc(name = 'Launch Teaser', captions = []) {
  return {
    version: 2, name, profile: 'hd720p30', aspectRatio: '16:9',
    sources: { v1: { kind: 'video', asset: ASSET_ID, name: 'Intro.mp4', frames: 180, width: 1280, height: 720, audio: true } },
    segments: [], titles: [], audioBed: null,
    tracks: [{ id: 'video1', kind: 'video', name: 'Video 1', muted: false, locked: false, clips: [{ id: 'c1', source: 'v1', start: 0, in: 0, out: 180, volume: 100 }] }],
    captions,
  };
}

function createFakeRouter() {
  const routes = [];
  const rt = { _routes: routes };
  for (const m of ['get', 'head', 'post']) {
    rt[m] = (p, ...fns) => routes.push({ method: m.toUpperCase(), path: p, fns });
  }
  return rt;
}

function createMockEnv(state) {
  const authorization = {
    currentActor() { return state.actor; },
    async authorize({ permission }) { return { allowed: !state.denied.has(permission) }; },
  };
  const store = {
    async get(owner, id) {
      const row = state.projects.get(id);
      if (!row || row.ownerSub !== owner.sub) throw new EditorError(404, 'video_edit_project_not_found');
      return { id, title: row.title, revision: row.revision, document: structuredClone(row.document) };
    },
    async save(owner, id, expectedRev, input, recheck) {
      await recheck();
      const row = state.projects.get(id);
      if (!row || row.ownerSub !== owner.sub) throw new EditorError(404, 'video_edit_project_not_found');
      if (row.revision !== expectedRev) throw new EditorError(409, 'video_edit_revision_conflict');
      row.revision += 1;
      row.title = input.title;
      row.document = structuredClone(input.document);
      return { id, title: row.title, revision: row.revision, document: structuredClone(row.document) };
    },
  };
  return {
    ctx: { pool: { connect() {} }, authorization, appPackageDir: PKG_ROOT },
    store,
    validator: import(VAL_URL).then(m => m.validateTimeline),
  };
}

async function runRoute(router, method, routePath, req) {
  const entry = router._routes.find(r => r.method === method && r.path === routePath);
  assert.ok(entry, `${method} ${routePath} is registered`);
  let statusCode = 200, body = null;
  const headers = {};
  const fullReq = { method, query: {}, params: {}, body: {}, header: () => undefined, ...req };
  const res = {
    headersSent: false,
    set(k, v) { if (typeof k === 'string') headers[k.toLowerCase()] = String(v); else Object.entries(k).forEach(([a, b]) => { headers[a.toLowerCase()] = String(b); }); return this; },
    setHeader(k, v) { headers[k.toLowerCase()] = String(v); },
    status(s) { statusCode = s; return this; },
    json(v) { body = v; this.headersSent = true; return this; },
    send(v) { body = v; this.headersSent = true; return this; },
    end() { this.headersSent = true; return this; },
  };
  for (const fn of entry.fns) {
    if (res.headersSent) break;
    if (fn.length >= 3) {
      await new Promise(resolve => {
        let settled = false;
        const done = () => { if (!settled) { settled = true; resolve(); } };
        const origJson = res.json.bind(res);
        res.json = v => { origJson(v); done(); return res; };
        if (fn.name === 'jsonParser') { done(); return; }
        fn(fullReq, res, done);
      });
    } else {
      await fn(fullReq, res);
      await new Promise(r => setTimeout(r, 5));
    }
  }
  return { statusCode, body, headers };
}

test('SRT parser/formatter round-trips timestamps, strips inline tags, clamps/skips timeline tails, and sanitizes filenames', async () => {
  const srt = await import(SRT_URL);
  assert.equal(srt.parseTimestampToFrames('00:00:01,500'), 45);
  assert.equal(srt.parseTimestampToFrames('00:00:02.000'), 60);
  assert.equal(srt.formatFramesToTimestamp(45), '00:00:01,500');
  assert.equal(srt.formatFramesToTimestamp(90), '00:00:03,000');

  const sample = '\uFEFF1\r\n00:00:00,000 --> 00:00:02,000\r\n<i>Hello</i>\r\n<b>world</b>\r\n\r\n'
    + '2\r\n00:00:02,500 --> 00:00:08,000\r\n{\\an8}Tail cue clamped\r\n\r\n'
    + '3\r\n00:00:09,000 --> 00:00:11,000\r\nPast timeline end\r\n';
  const parsed = srt.parseSrtToCaptions(sample, { totalFrames: 180 });
  assert.equal(parsed.cues.length, 2);
  assert.equal(parsed.clampedCount, 1);
  assert.equal(parsed.skippedAfterEnd, 1);
  assert.deepEqual(parsed.cues[0], { id: 'srt-1', text: 'Hello world', start: 0, end: 60, position: 'bottom', size: 'small' });
  assert.deepEqual(parsed.cues[1], { id: 'srt-2', text: 'Tail cue clamped', start: 75, end: 180, position: 'bottom', size: 'small' });

  const formatted = srt.formatCaptionsAsSrt(parsed.cues);
  const reparsed = srt.parseSrtToCaptions(formatted, { totalFrames: 180 });
  assert.deepEqual(reparsed.cues, parsed.cues);

  const appended = srt.mergeImportedCaptions(parsed.cues, [{ id: 'srt-1', text: 'Extra line', start: 60, end: 75, position: 'bottom', size: 'small' }], 'append');
  assert.equal(appended.length, 3);
  assert.equal(new Set(appended.map(c => c.id)).size, 3, 'append generates unique cue ids');

  assert.equal(srt.srtFilename('Launch Teaser: 2026!'), 'launch-teaser-2026-captions.srt');
  assert.equal(srt.srtFilename('../../etc/passwd'), 'etc-passwd-captions.srt');
  assert.equal(srt.srtFilename('   '), 'video-captions.srt');
});

test('SRT parser rejects malformed timestamps, empty timelines, oversized payloads, and >50 cues', async () => {
  const srt = await import(SRT_URL);
  assert.throws(() => srt.parseSrtToCaptions('', { totalFrames: 90 }), /empty/i);
  assert.throws(() => srt.parseSrtToCaptions('1\n00:00:00,000 --> 00:00:01,000\nHi', { totalFrames: 0 }), /Add a clip/);
  assert.throws(() => srt.parseSrtToCaptions('1\n00:00:02,000 --> 00:00:01,000\nReversed', { totalFrames: 90 }), /after start/);
  assert.throws(() => srt.parseSrtToCaptions('1\nnot-a-timestamp\nText', { totalFrames: 90 }), /invalid SRT/i);
  assert.throws(() => srt.parseSrtToCaptions('a'.repeat(srt.SRT_MAX_BYTES + 1), { totalFrames: 90 }), /limit/i);
  const tooMany = Array.from({ length: 51 }, (_, i) => `${i + 1}\n${srt.formatFramesToTimestamp(i)} --> ${srt.formatFramesToTimestamp(i + 1)}\nCue ${i + 1}`).join('\n\n');
  assert.throws(() => srt.parseSrtToCaptions(tooMany, { totalFrames: 1800 }), /at most 50/);
});

test('compiled SRT routes enforce own permissions, GET/HEAD attachment headers, import revisions, and 400/404/409/413 guards', async () => {
  const state = {
    actor: { isActive: true, issuer: 'https://auth.example', sub: 'alice' },
    denied: new Set(),
    projects: new Map([[PROJECT_ID, { ownerSub: 'alice', title: 'Launch Teaser', revision: 1, document: buildV2Doc() }]]),
  };
  const router = createFakeRouter();
  registerSrtRoutes(router, createMockEnv(state));

  // POST import-srt saves revision 2 with validated cues.
  const srtBody = '1\n00:00:00,000 --> 00:00:02,000\nOpening line\n\n2\n00:00:02,500 --> 00:00:05,000\nSecond line\n';
  const imported = await runRoute(router, 'POST', '/editor/projects/:id/captions/import-srt', {
    params: { id: PROJECT_ID }, body: { id: PROJECT_ID, baseRevision: 1, srt: srtBody, mode: 'replace' },
  });
  assert.equal(imported.statusCode, 201);
  assert.equal(imported.body.project.revision, 2);
  assert.equal(imported.body.importedCount, 2);
  assert.equal(imported.body.totalCues, 2);

  // Stale baseRevision -> 409 conflict; unknown field -> 400; oversized SRT -> 413.
  const stale = await runRoute(router, 'POST', '/editor/projects/:id/captions/import-srt', {
    params: { id: PROJECT_ID }, body: { baseRevision: 1, srt: srtBody },
  });
  assert.equal(stale.statusCode, 409);
  const badField = await runRoute(router, 'POST', '/editor/projects/:id/captions/import-srt', {
    params: { id: PROJECT_ID }, body: { baseRevision: 2, srt: srtBody, owner: 'bob' },
  });
  assert.equal(badField.statusCode, 400);
  const tooBig = await runRoute(router, 'POST', '/editor/projects/:id/captions/import-srt', {
    params: { id: PROJECT_ID }, body: { baseRevision: 2, srt: 'x'.repeat(65537) },
  });
  assert.equal(tooBig.statusCode, 413);

  // GET JSON captions & GET/HEAD native .srt attachment headers.
  const jsonRes = await runRoute(router, 'GET', '/editor/projects/:id/captions', { params: { id: PROJECT_ID } });
  assert.equal(jsonRes.statusCode, 200);
  assert.equal(jsonRes.body.cueCount, 2);
  assert.equal(jsonRes.body.filename, 'launch-teaser-captions.srt');
  assert.match(jsonRes.body.srt, /00:00:00,000 --> 00:00:02,000\nOpening line/);

  const dlRes = await runRoute(router, 'GET', '/editor/projects/:id/captions.srt', { params: { id: PROJECT_ID } });
  assert.equal(dlRes.statusCode, 200);
  assert.equal(dlRes.headers['content-type'], 'application/x-subrip; charset=utf-8');
  assert.equal(dlRes.headers['content-disposition'], 'attachment; filename="launch-teaser-captions.srt"');
  assert.equal(dlRes.headers['cache-control'], 'private, no-store');
  assert.equal(dlRes.headers['x-content-type-options'], 'nosniff');
  assert.equal(Number(dlRes.headers['content-length']), Buffer.byteLength(dlRes.body, 'utf8'));

  const headRes = await runRoute(router, 'HEAD', '/editor/projects/:id/captions.srt', { params: { id: PROJECT_ID } });
  assert.equal(headRes.statusCode, 200);
  assert.equal(headRes.body, null);
  assert.equal(headRes.headers['content-length'], dlRes.headers['content-length']);

  // Cross-owner refusal -> 404; missing editor.read -> 403; unauthenticated -> 401.
  state.actor = { isActive: true, issuer: 'https://auth.example', sub: 'bob' };
  assert.equal((await runRoute(router, 'GET', '/editor/projects/:id/captions.srt', { params: { id: PROJECT_ID } })).statusCode, 404);
  state.actor = { isActive: true, issuer: 'https://auth.example', sub: 'alice' };
  state.denied.add('editor.read');
  assert.equal((await runRoute(router, 'GET', '/editor/projects/:id/captions.srt', { params: { id: PROJECT_ID } })).statusCode, 403);
  state.actor = null;
  assert.equal((await runRoute(router, 'GET', '/editor/projects/:id/captions.srt', { params: { id: PROJECT_ID } })).statusCode, 401);
});
