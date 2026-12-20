'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');
const zlib = require('node:zlib');
const Module = require('node:module');
const { E } = require('./helpers');

const PKG = path.resolve(__dirname, '..');

function loadEmbodiedRoutes() {
  const routerFactory = () => {
    const stack = [];
    const r = {
      stack,
      param: () => r,
      use: (p, sub) => {
        if (typeof p === 'string' && sub?.stack) {
          for (const layer of sub.stack) stack.push({ ...layer, path: p + layer.path });
        } else if (p?.stack) {
          for (const layer of p.stack) stack.push(layer);
        }
        return r;
      },
    };
    for (const m of ['get', 'post', 'put', 'patch', 'delete']) {
      r[m] = (p, ...fns) => { stack.push({ method: m.toUpperCase(), path: p, fns }); return r; };
    }
    return r;
  };
  const origLoad = Module._load;
  Module._load = function patched(request, parent, isMain) {
    if (request === 'express') return { Router: routerFactory };
    if (request === '@/shared/logger') {
      return { createChildLogger: () => ({ debug() {}, info() {}, warn() {}, error() {} }) };
    }
    if (request === '@/shared/security/explicit-write-confirmation') {
      return {
        hasExplicitWriteConfirmation: (b) => b?.confirm === true,
        confirmationRequiredPayload: (action, description) => ({ error: 'confirmation_required', action, description }),
      };
    }
    if (request === '@/shared/artifact-exchange') {
      return { redeemArtifactViaRelay: async () => ({ ok: false, status: 404, error: 'not_found' }) };
    }
    return origLoad.call(this, request, parent, isMain);
  };
  try {
    delete require.cache[require.resolve(path.join(PKG, 'routes/embodied-routes.js'))];
    return require(path.join(PKG, 'routes/embodied-routes.js'));
  } finally {
    Module._load = origLoad;
  }
}

async function invoke(router, method, routePath, { query = {}, body = {}, sub = 'alice' } = {}) {
  const layer = router.stack.find((l) => l.method === method && l.path === routePath);
  assert.ok(layer, `route ${method} ${routePath} registered`);
  const headers = {};
  const res = {
    statusCode: 200, payload: null, raw: null, headersSent: false,
    setHeader(k, v) { headers[k.toLowerCase()] = v; },
    status(c) { this.statusCode = c; return this; },
    json(p) { this.payload = p; this.headersSent = true; return this; },
    send(b) { this.raw = b; this.headersSent = true; return this; },
  };
  const req = { method, path: routePath, params: {}, query, body, oidc: { user: { sub } } };
  for (const fn of layer.fns) await fn(req, res, () => {});
  return { status: res.statusCode, headers, body: res.payload, raw: res.raw };
}

test('B11: encodeRgbPng emits a valid PNG whose inflated scanlines match input RGB bytes exactly', () => {
  const width = 4; const height = 3;
  const rgb = new Uint8Array(width * height * 3);
  for (let i = 0; i < rgb.length; i += 1) rgb[i] = (i * 37) & 0xff;
  const png = E.encodeRgbPng(width, height, rgb);
  assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], 'PNG magic signature');
  assert.equal(png.toString('ascii', 12, 16), 'IHDR');
  assert.equal(png.readUInt32BE(16), width);
  assert.equal(png.readUInt32BE(20), height);
  assert.equal(png[24], 8, '8-bit depth');
  assert.equal(png[25], 2, 'RGB color type');
  // Locate IDAT chunk and verify scanline round-trip
  let off = 8;
  let idat = null;
  let sawIend = false;
  while (off < png.length) {
    const len = png.readUInt32BE(off);
    const type = png.toString('ascii', off + 4, off + 8);
    const data = png.subarray(off + 8, off + 8 + len);
    if (type === 'IDAT') idat = data;
    if (type === 'IEND') sawIend = true;
    off += 12 + len;
  }
  assert.ok(idat && sawIend, 'PNG carries IDAT and IEND');
  const raw = zlib.inflateSync(idat);
  assert.equal(raw.length, height * (width * 3 + 1));
  for (let y = 0; y < height; y += 1) {
    assert.equal(raw[y * (width * 3 + 1)], 0, 'filter byte 0');
    const row = raw.subarray(y * (width * 3 + 1) + 1, (y + 1) * (width * 3 + 1));
    assert.deepEqual([...row], [...rgb.subarray(y * width * 3, (y + 1) * width * 3)]);
  }
});

test('B11: visibleEntitiesInPicture projects ONLY believed WorldModel entities (zero hidden-scene leakage)', () => {
  const sim = new E.WorldSim();
  const picBefore = sim.picture('drone');
  // Unexplored map: WorldModel has 0 discovered surfaces/objects even though the hidden kitchen scene is populated.
  const visBefore = E.visibleEntitiesInPicture(sim.world, picBefore.camera, picBefore.width, picBefore.height);
  assert.deepEqual(visBefore, [], 'unexplored room exposes zero hidden-scene entities');

  // Seed one surface and one mug directly in front of the drone camera via external sweep.
  const rows = [];
  for (let x = 1.6; x <= 2.3; x += 0.04) {
    for (let y = 1.6; y <= 2.2; y += 0.04) {
      const mug = Math.hypot(x - 1.95, y - 1.9) <= 0.075;
      rows.push(`${x.toFixed(4)} ${y.toFixed(4)} ${(mug ? 0.90 : 0.80).toFixed(4)} 0 0 1`);
    }
  }
  const ply = ['ply', 'format ascii 1.0', `element vertex ${rows.length}`, 'property float x', 'property float y', 'property float z', 'property float nx', 'property float ny', 'property float nz', 'end_header', ...rows].join('\n');
  sim.ingestExternalSweep(E.parsePlyPointCloud(ply, sim.world.map.bounds), 'b11 test seed');
  assert.ok(sim.world.surfaces.length >= 1 && sim.world.objects.length >= 1);

  const camLooking = { position: [1.95, 1.15, 1.25], yaw: Math.PI / 2, pitch: -0.45 };
  const visAfter = E.visibleEntitiesInPicture(sim.world, camLooking, 160, 120);
  assert.ok(visAfter.some((e) => e.kind === 'surface'), 'discovered surface projects into camera view');
  assert.ok(visAfter.some((e) => e.kind === 'object'), 'discovered object projects into camera view');
  for (const e of visAfter) {
    assert.equal(e.labelGuess, false);
    assert.ok(e.distM > 0 && e.bboxPx.length === 4);
  }
});

test('B11 routes: GET /picture emits PNG JSON + binary ?format=png and POST /world/label marks guesses vs human confirmation', async () => {
  const { createEmbodiedRoutes } = loadEmbodiedRoutes();
  const pool = { async query() { return { rows: [] }; } };
  const router = createEmbodiedRoutes({ pool, appPackageDir: PKG });

  // Seed one discovered surface & object via POST /scan { mode: 'ply' }
  const rows = [];
  for (let x = 1.62; x <= 2.38; x += 0.04) {
    for (let y = 1.62; y <= 2.18; y += 0.04) {
      const mug = Math.hypot(x - 2.0, y - 1.9) <= 0.075;
      rows.push(`${x.toFixed(4)} ${y.toFixed(4)} ${(mug ? 0.90 : 0.80).toFixed(4)} 0 0 1`);
    }
  }
  const ply = ['ply', 'format ascii 1.0', `element vertex ${rows.length}`, 'property float x', 'property float y', 'property float z', 'property float nx', 'property float ny', 'property float nz', 'end_header', ...rows].join('\n');
  const seeded = await invoke(router, 'POST', '/scan', { body: { mode: 'ply', ply }, sub: 'b11-user' });
  assert.equal(seeded.status, 200);
  const objId = seeded.body.world.objects[0].id;

  // Concierge labels entity as a picture guess -> explicitly marked labelGuess: true
  const guessed = await invoke(router, 'POST', '/world/label', {
    body: { id: objId, label: 'coffee mug', guess: true, source: 'picture-guess', confidence: 'high' },
    sub: 'b11-user',
  });
  assert.equal(guessed.status, 200);
  assert.deepEqual(guessed.body, {
    ok: true, id: objId, label: 'coffee mug', labelGuess: true, labelSource: 'picture-guess', labelConfidence: 'high',
  });

  // Refuses dishonest metadata (guess=false paired with picture-guess)
  const dishonest = await invoke(router, 'POST', '/world/label', {
    body: { id: objId, label: 'coffee mug', guess: false, source: 'picture-guess' },
    sub: 'b11-user',
  });
  assert.equal(dishonest.status, 400);
  assert.equal(dishonest.body.error, 'invalid_label_metadata');

  // GET /picture returns both JSON PNG fields and raw ?format=png binary
  const picJson = await invoke(router, 'GET', '/picture', { query: { sensor: 'drone' }, sub: 'b11-user' });
  assert.equal(picJson.status, 200);
  assert.equal(picJson.body.mimeType, 'image/png');
  assert.ok(picJson.body.imageDataUrl.startsWith('data:image/png;base64,'));
  const decoded = Buffer.from(picJson.body.imageBase64, 'base64');
  assert.deepEqual([...decoded.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.ok(Array.isArray(picJson.body.visibleEntities));

  const picBin = await invoke(router, 'GET', '/picture', { query: { sensor: 'wrist', format: 'png' }, sub: 'b11-user' });
  assert.equal(picBin.status, 200);
  assert.equal(picBin.headers['content-type'], 'image/png');
  assert.ok(Buffer.isBuffer(picBin.raw));
  assert.deepEqual([...picBin.raw.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);

  // Human confirmation flips labelGuess -> false and clears confidence
  const confirmed = await invoke(router, 'POST', '/world/label', {
    body: { id: objId, label: 'coffee mug', guess: false, source: 'human' },
    sub: 'b11-user',
  });
  assert.equal(confirmed.status, 200);
  assert.deepEqual(confirmed.body, {
    ok: true, id: objId, label: 'coffee mug', labelGuess: false, labelSource: 'human', labelConfidence: null,
  });

  // Clearing label resets all guess metadata
  const cleared = await invoke(router, 'POST', '/world/label', {
    body: { id: objId, label: '' },
    sub: 'b11-user',
  });
  assert.equal(cleared.status, 200);
  assert.deepEqual(cleared.body, {
    ok: true, id: objId, label: null, labelGuess: false, labelSource: null, labelConfidence: null,
  });
});
