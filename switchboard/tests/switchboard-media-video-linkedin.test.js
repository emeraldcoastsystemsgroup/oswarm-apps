'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const test = require('node:test');

const PKG = path.resolve(__dirname, '..');
const handlers = new Map();
const fakeRouter = () => {
  const router = {
    get(p, ...h) { handlers.set(`GET ${p}`, h[h.length - 1]); return router; },
    post(p, ...h) { handlers.set(`POST ${p}`, h[h.length - 1]); return router; },
    put() { return router; }, patch() { return router; }, delete() { return router; }, use() { return router; },
  };
  return router;
};
const STUBS = {
  express: { Router: fakeRouter },
  '@/shared/logger': { createChildLogger: () => ({ error() {}, info() {}, warn() {}, debug() {} }) },
  '@/features/agent-management': { BotNodeClient: class {}, createRegistryEndpointResolver: () => ({}) },
  '@/app/routes/connectors-routes': { getValidAccessToken: async () => 'broker-token' },
  '@/app/routes/inline-bot-execution': { executeBotOrInline: async () => ({ response: 'draft' }) },
  '@/features/video-generation': { resolveStoryboardImageProvider: async () => ({}), recordStoryboardImageCost: async () => {} },
  '@/shared/security/explicit-write-confirmation': {
    hasExplicitWriteConfirmation: (b) => Boolean(b && b.confirm === true),
    confirmationRequiredPayload: (guard, action) => ({ error: 'confirmation_required', guard, message: `${action} requires confirm` }),
  },
};
const original = Module._load;
Module._load = function (request, ...rest) {
  if (Object.prototype.hasOwnProperty.call(STUBS, request)) return STUBS[request];
  if (request.startsWith('@/')) throw new Error(`unexpected framework import ${request}`);
  return original.call(this, request, ...rest);
};
const { createComposeRoutes } = require('../routes/switchboard-compose-routes.js');
const { MAX_VIDEO_BYTES, readMediaRef } = require('../routes/switchboard-media.js');
test.after(() => { Module._load = original; });

const pool = {
  query: async (sql) => (/oshal_connections/i.test(sql) ? { rows: [{ account_id: 'member-42' }], rowCount: 1 } : { rows: [], rowCount: 0 }),
};
createComposeRoutes({ appPackageDir: PKG, pool });
const publish = handlers.get('POST /publish');

function mp4(size) {
  const bytes = Buffer.alloc(size, 0x22);
  Buffer.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32]).copy(bytes);
  return `data:video/mp4;base64,${bytes.toString('base64')}`;
}
function png(size) {
  const bytes = Buffer.alloc(size, 0x11);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bytes);
  return `data:image/png;base64,${bytes.toString('base64')}`;
}
const jsonRes = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

async function callPublish(body, fetchImpl, kernel = false) {
  const saved = globalThis.fetch;
  if (kernel) process.env.OSHAL_EGRESS = 'kernel'; else delete process.env.OSHAL_EGRESS;
  globalThis.fetch = fetchImpl;
  const res = { statusCode: 200, status(n) { this.statusCode = n; return this; }, json(b) { this.body = b; return this; } };
  try { await publish({ oidc: { user: { sub: 'alice' } }, body }, res); } finally { globalThis.fetch = saved; delete process.env.OSHAL_EGRESS; }
  return { status: res.statusCode, body: res.body };
}

test('X uploads short MP4 video via tweet_video chunked v2 upload (< 1 MiB per body) with STATUS poll', async () => {
  const calls = [];
  let polls = 0;
  const fetchX = async (url, init = {}) => {
    const u = new URL(String(url));
    calls.push({ host: u.host, path: u.pathname, query: u.search, method: init.method || 'GET', body: init.body });
    if (u.pathname === '/2/media/upload/initialize') return jsonRes({ data: { id: '2880000000000000009' } });
    if (/\/append$/.test(u.pathname)) return jsonRes({ data: { expires_at: 1 } });
    if (/\/finalize$/.test(u.pathname)) return jsonRes({ data: { id: '2880000000000000009', processing_info: { state: 'pending', check_after_secs: 1 } } });
    if (u.pathname === '/2/media/upload' && u.searchParams.get('command') === 'STATUS') {
      polls += 1;
      return jsonRes({ data: { id: '2880000000000000009', processing_info: { state: polls >= 1 ? 'succeeded' : 'in_progress', check_after_secs: 1 } } });
    }
    if (u.pathname === '/2/tweets') return jsonRes({ data: { id: '2990000000000000005' } }, 201);
    return jsonRes({ error: 'unexpected' }, 404);
  };
  const realTimeout = global.setTimeout;
  global.setTimeout = (fn) => realTimeout(fn, 0);
  try {
    const r = await callPublish({ platform: 'x', text: 'Demo clip', mediaRef: mp4(1_100_000), confirm: true }, fetchX, true);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual([r.body.ok, r.body.tweetId, r.body.mediaId], [true, '2990000000000000005', '2880000000000000009']);
  } finally { global.setTimeout = realTimeout; }

  const initBody = JSON.parse(calls[0].body);
  assert.deepEqual(initBody, { media_type: 'video/mp4', total_bytes: 1_100_000, media_category: 'tweet_video' });
  const appends = calls.filter((c) => c.path.endsWith('/append'));
  assert.equal(appends.length, 3);
  for (const c of calls) assert.ok(!c.body || Buffer.byteLength(c.body) < 1024 * 1024, 'all chunks under 1 MiB egress cap');
  assert.equal(calls.filter((c) => c.query.includes('command=STATUS')).length, 1);
  assert.deepEqual(JSON.parse(calls.at(-1).body), { text: 'Demo clip', media: { media_ids: ['2880000000000000009'] } });

  const over = readMediaRef(mp4(MAX_VIDEO_BYTES + 1));
  assert.equal(over.ok, false);
  assert.equal(over.error, 'media_too_large');
});

test('LinkedIn registers digitalmedia IMAGE and VIDEO assets, PUTs raw bytes, and publishes UGC media post', async () => {
  for (const [kind, mediaRef, expectedRecipe, expectedCat, expectedMime] of [
    ['image', png(4096), 'urn:li:digitalmediaRecipe:feedshare-image', 'IMAGE', 'image/png'],
    ['video', mp4(8192), 'urn:li:digitalmediaRecipe:feedshare-video', 'VIDEO', 'video/mp4'],
  ]) {
    const calls = [];
    const fetchLi = async (url, init = {}) => {
      const u = new URL(String(url));
      calls.push({ host: u.host, path: u.pathname, query: u.search, method: init.method, headers: init.headers || {}, body: init.body });
      if (u.pathname === '/v2/assets' && u.searchParams.get('action') === 'registerUpload') {
        return jsonRes({
          value: {
            asset: `urn:li:digitalmediaAsset:C5522AQ${kind}`,
            uploadMechanism: {
              'com.linkedin.digitalmedia.uploading.MediaUploadHttpRequest': {
                uploadUrl: `https://api.linkedin.com/mediaUpload/C5522AQ${kind}/uploaded`,
              },
            },
          },
        });
      }
      if (u.pathname.startsWith('/mediaUpload/')) return new Response('', { status: 201 });
      if (u.pathname === '/v2/ugcPosts') return new Response('{}', { status: 201, headers: { 'x-restli-id': `urn:li:share:${kind}1` } });
      return jsonRes({ error: 'not_found' }, 404);
    };
    const r = await callPublish({ platform: 'linkedin', text: `Shipping ${kind}`, mediaRef, confirm: true }, fetchLi, false);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(r.body, { ok: true, target: 'linkedin', postId: `urn:li:share:${kind}1`, assetUrn: `urn:li:digitalmediaAsset:C5522AQ${kind}`, mediaCategory: expectedCat });
    assert.equal(calls.length, 3);
    const regReq = JSON.parse(calls[0].body);
    assert.deepEqual(regReq.registerUploadRequest.recipes, [expectedRecipe]);
    assert.equal(regReq.registerUploadRequest.owner, 'urn:li:person:member-42');
    assert.equal(calls[1].method, 'PUT');
    assert.equal(calls[1].headers['Content-Type'], expectedMime);
    assert.ok(calls[1].body instanceof ArrayBuffer && calls[1].body.byteLength > 0);
    const ugcBody = JSON.parse(calls[2].body);
    assert.equal(ugcBody.specificContent['com.linkedin.ugc.ShareContent'].shareMediaCategory, expectedCat);
    assert.deepEqual(ugcBody.specificContent['com.linkedin.ugc.ShareContent'].media, [{ status: 'READY', media: `urn:li:digitalmediaAsset:C5522AQ${kind}` }]);
  }
});

test('LinkedIn 403/502 asset registration refusals post nothing, and kernel egress still returns explicit 501', async () => {
  const calls = [];
  const refuse403 = async (url, init = {}) => {
    calls.push(String(url));
    return jsonRes({ message: 'Not enough permissions' }, 403);
  };
  const r403 = await callPublish({ platform: 'linkedin', text: 'Should not post', mediaRef: png(1024), confirm: true }, refuse403, false);
  assert.equal(r403.status, 403);
  assert.equal(r403.body.error, 'linkedin_media_not_allowed');
  assert.match(r403.body.message, /Nothing was posted/);
  assert.equal(calls.some((u) => u.includes('/ugcPosts')), false);

  const kernelCalls = [];
  const rKernel = await callPublish({ platform: 'linkedin', text: 'Kernel check', mediaRef: png(1024), confirm: true }, async (u) => { kernelCalls.push(u); return jsonRes({}); }, true);
  assert.equal(rKernel.status, 501);
  assert.equal(kernelCalls.length, 0);
});

test('switchboard/oshal-app.yaml declares ADR-139 artifacts.accepts for images and short MP4 videos', () => {
  const yaml = fs.readFileSync(path.join(PKG, 'oshal-app.yaml'), 'utf8');
  assert.match(yaml, /artifacts:\s*\n\s+accepts:/);
  for (const mime of ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'video/mp4']) {
    assert.ok(yaml.includes(mime), `manifest accepts ${mime}`);
  }
});
