'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const test = require('node:test');

const PKG = path.resolve(__dirname, '..');
const VID = '00000000-0000-4000-8000-00000000a160';
const PKG_VERSION = fs.readFileSync(path.join(PKG, 'oshal-app.yaml'), 'utf8').match(/^version:\s*([0-9]+\.[0-9]+\.[0-9]+)/m)[1];

function withLoggerStub(fn) {
  const orig = Module._load;
  Module._load = function patched(req, parent, isMain) {
    if (req === '@/shared/logger') return { createChildLogger: () => ({ info() {}, warn() {}, error() {}, debug() {} }) };
    if (req === 'express') {
      return {
        Router() {
          const routes = new Map();
          const add = (m) => (p, h) => routes.set(`${m} ${p}`, h);
          return { routes, get: add('GET'), post: add('POST'), patch: add('PATCH'), delete: add('DELETE'), use() {} };
        },
      };
    }
    return orig.apply(this, arguments);
  };
  try { return fn(); } finally { Module._load = orig; }
}

const { loadReferenceDesign, floaterSeed, firstEvaluation } = withLoggerStub(() => require(path.join(PKG, 'routes/floater-record.js')));
const {
  PORTABLE_OBJECT_SCHEMA, PORTABLE_OBJECT_KEYS, CAD_STUDIO_WORLD_FRAME,
  floaterPartsModel, parseBoughtParts, buildPrintedParts,
} = withLoggerStub(() => require(path.join(PKG, 'routes/floater-parts.js')));
const { createAeroVehicleRoutes } = withLoggerStub(() => require(path.join(PKG, 'routes/vehicle-routes.js')));

async function invoke(router, key, { sub = 'owner-a', params = {}, body = {} } = {}) {
  const handler = router.routes.get(key);
  assert.ok(handler, `missing route ${key}`);
  return await new Promise((resolve) => {
    const headers = {};
    const res = {
      statusCode: 200,
      setHeader(k, v) { headers[String(k).toLowerCase()] = v; return this; },
      status(c) { this.statusCode = c; return this; },
      json(payload) { resolve({ status: this.statusCode, headers, body: payload }); },
      send(payload) { resolve({ status: this.statusCode, headers, body: payload }); },
    };
    handler({ oidc: sub ? { user: { sub } } : undefined, params, body, query: {}, headers: {} }, res);
  });
}

function makeVehicleRouter(seed, eval1) {
  const row = { vehicle_id: VID, owner_sub: 'owner-a', kind: seed.kind, name: seed.name, design_vector: seed.designVector, provenance: seed.provenance, created_at: new Date(), updated_at: new Date() };
  const evalRow = { evaluation_id: 'e-1', vehicle_id: VID, owner_sub: 'owner-a', sequence: 1, medium_id: eval1.mediumId, vector_fingerprint: eval1.vectorFingerprint, engine_fingerprints: eval1.engineFingerprints, result: eval1.result, created_at: new Date() };
  const pool = {
    query: async (sql, params = []) => {
      const s = String(sql);
      const hasOwner = params.includes('owner-a') && params.includes(VID);
      if (/FROM aero_lab_vehicle\b/i.test(s) && !/evaluation/i.test(s)) return { rows: hasOwner ? [row] : [] };
      if (/FROM aero_lab_vehicle_evaluation\b/i.test(s)) return { rows: hasOwner ? [evalRow] : [] };
      return { rows: [] };
    },
  };
  return createAeroVehicleRoutes({ pool, appPackageDir: PKG });
}

test('parseBoughtParts reads BOM_v2.csv accurately and separates baseline vs optional alternatives', () => {
  const csv = fs.readFileSync(path.join(PKG, 'reference-design/BOM_v2.csv'), 'utf8');
  const rows = parseBoughtParts(csv);
  const baseline = rows.filter((r) => !r.alternative);
  const alternatives = rows.filter((r) => r.alternative);
  assert.equal(baseline.length, 13);
  assert.equal(alternatives.length, 4);
  const heliumTotal = Math.round(baseline.reduce((s, r) => s + r.totalPriceUsd, 0) * 100) / 100;
  const coreTotal = Math.round(baseline.filter((r) => !/^HELIUM/i.test(r.item)).reduce((s, r) => s + r.totalPriceUsd, 0) * 100) / 100;
  assert.equal(coreTotal, 518.11, 'core parts sum matches BOM_v2.csv TOTAL row');
  assert.equal(heliumTotal, 738.11, 'Pack A + party helium sum matches BOM_v2.csv TOTAL row');
  assert.ok(baseline.every((r) => r.source.length > 0 && r.honestyNote.length > 0));
});

test('floaterPartsModel derives CAD Studio printed parts and matches committed floater-portable-objects.json fixture', () => {
  const ref = loadReferenceDesign(PKG);
  const seed = floaterSeed(ref);
  const model = floaterPartsModel(PKG, seed.designVector, PKG_VERSION, ref);
  assert.equal(model.schema, PORTABLE_OBJECT_SCHEMA);
  assert.equal(model.printed.length, 4);
  for (const p of model.printed) {
    assert.deepEqual(Object.keys(p.portableObject), [...PORTABLE_OBJECT_KEYS]);
    assert.equal(p.portableObject.attachmentFrame.convention, CAD_STUDIO_WORLD_FRAME);
    const b = p.geometry.program.base;
    if (b.kind === 'box') {
      assert.ok(Number.isFinite(b.sizeX) && Number.isFinite(b.sizeY) && Number.isFinite(b.sizeZ));
    } else {
      assert.equal(b.kind, 'cylinder');
      assert.ok(Number.isFinite(b.diameter) && Number.isFinite(b.height));
    }
    assert.ok(p.geometry.program.features.length >= 1);
    for (const f of p.geometry.program.features) {
      assert.ok(typeof f.id === 'string' && typeof f.type === 'string' && f.params && typeof f.params === 'object');
    }
  }
  const wider = buildPrintedParts({ planform: { span_m: 3.2, chord_m: 0.30 } }, 'a'.repeat(64), PKG_VERSION);
  const rib = wider.find((p) => p.id === 'wing-rib-jig');
  assert.equal(rib.geometry.program.base.sizeX, 300, 'wing rib geometry scales with designVector.planform.chord_m');

  const committed = JSON.parse(fs.readFileSync(path.join(PKG, 'tests/fixtures/floater-portable-objects.json'), 'utf8'));
  assert.deepEqual(committed.objects, model.printed.map((p) => p.portableObject), 'committed D8 fixture must stay byte-identical to live generator');
});

test('GET /:id/parts and GET /:id/parts/:partId enforce auth/ownership, return D8 portable objects, and keep red budget blocking parts-complete', async () => {
  const ref = loadReferenceDesign(PKG);
  const seed = floaterSeed(ref);
  const eval1 = firstEvaluation(ref, seed, { packageVersion: PKG_VERSION, engineBuildHash: 'b'.repeat(64) });
  const router = makeVehicleRouter(seed, eval1);

  assert.equal((await invoke(router, 'GET /:id/parts', { sub: null, params: { id: VID } })).status, 401);
  assert.equal((await invoke(router, 'GET /:id/parts', { sub: 'other-user', params: { id: VID } })).status, 404);

  const list = await invoke(router, 'GET /:id/parts', { params: { id: VID } });
  assert.equal(list.status, 200);
  assert.equal(list.body.printed.length, 4);
  assert.equal(list.body.bought.length, 17);
  assert.equal(list.body.totals.boughtHeliumBuildUsd, 738.11);
  assert.equal(list.body.stage.stage, 'sized', 'parts model alone never hides the red +274.3 g mass budget');
  assert.match(list.body.stage.blockedBy.join(' '), /\+274\.3 g/);

  const printedPart = await invoke(router, 'GET /:id/parts/:partId', { params: { id: VID, partId: 'pod-shell' } });
  assert.equal(printedPart.status, 200);
  assert.equal(printedPart.body.part.portableObject.schema, PORTABLE_OBJECT_SCHEMA);
  assert.equal(printedPart.body.cadStudio.base.kind, 'box');
  assert.equal(printedPart.body.cadStudio.base.sizeX, 180);
  assert.equal(printedPart.body.cadStudio.features[0].type, 'shell');
  assert.equal(printedPart.body.cadStudio.features[0].params.openFace, 'top');

  const boughtPart = await invoke(router, 'GET /:id/parts/:partId', { params: { id: VID, partId: 'propeller' } });
  assert.equal(boughtPart.status, 200);
  assert.equal(boughtPart.body.part.make, 'bought');
  assert.equal(boughtPart.body.cadStudio, null);

  const missing = await invoke(router, 'GET /:id/parts/:partId', { params: { id: VID, partId: 'no-such-part' } });
  assert.equal(missing.status, 404);
  assert.equal(missing.body.error, 'unknown_part');
});

test('GET /:id/design.md enforces auth/ownership and generates live ADR-160 S3 Markdown with red budget and BOM totals', async () => {
  const ref = loadReferenceDesign(PKG);
  const seed = floaterSeed(ref);
  const eval1 = firstEvaluation(ref, seed, { packageVersion: PKG_VERSION, engineBuildHash: 'b'.repeat(64) });
  const router = makeVehicleRouter(seed, eval1);

  assert.equal((await invoke(router, 'GET /:id/design.md', { sub: null, params: { id: VID } })).status, 401);
  assert.equal((await invoke(router, 'GET /:id/design.md', { sub: 'other-user', params: { id: VID } })).status, 404);

  const md = await invoke(router, 'GET /:id/design.md', { params: { id: VID } });
  assert.equal(md.status, 200);
  assert.match(String(md.headers['content-type']), /^text\/markdown/i);
  assert.match(md.body, /# .* — design/);
  assert.match(md.body, /\*\*Stage: sized\.\*\*/);
  assert.match(md.body, /does not mean the machine is safe to build, fly or wet/i);
  assert.match(md.body, /box 180 x 74 x 54 mm; shell, hole/);
  assert.match(md.body, /\$518\.11 core \/ \$738\.11/);
  assert.match(md.body, /RED/);
  assert.match(md.body, /Attachment points/);
  assert.match(md.body, /Open limits/);
});
