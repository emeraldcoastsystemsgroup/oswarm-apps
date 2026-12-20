'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const dsRoot = path.resolve(__dirname, '..');
const repoRoot = path.resolve(dsRoot, '..');
const norm = require(path.join(dsRoot, 'routes', 'cad-program-normalize.js'));
const cadContract = require(path.join(repoRoot, 'cad-studio', 'routes', 'feature-contract.js'));

function loadBrowserOrders() {
  const ctx = { window: {}, document: { hidden: false }, setInterval: () => 0, fetch: async () => ({ ok: true, status: 200, text: async () => '{}' }) };
  vm.runInNewContext(fs.readFileSync(path.join(dsRoot, 'tools', 'design-studio-orders.js'), 'utf8'), ctx);
  return ctx.window.DesignStudioOrders;
}

test('B17: local-model box + square_cut + flat hole normalizes into CAD Studio canonical contract (server & browser parity)', () => {
  const browser = loadBrowserOrders();
  const rawBase = { kind: 'box', width: 60, depth: 40, height: 20 };
  const rawFeatures = [
    { type: 'square_cut', width: 20, depth: 20, height: 10, x: 0, y: 0, z: 15 },
    { type: 'hole', radius: 3, x: 18, y: 0, through: true },
  ];

  const serverPayload = norm.normalizeCadCreatePayload({ base: rawBase, features: rawFeatures });
  const browserBase = JSON.parse(JSON.stringify(browser.normalizeCadBase(rawBase)));
  const browserFeatures = JSON.parse(JSON.stringify(rawFeatures.map((f) => browser.normalizeCadFeature(f))));

  assert.deepEqual(browserBase, serverPayload.base);
  assert.deepEqual(browserFeatures, serverPayload.features);
  assert.deepEqual(serverPayload.base, { kind: 'box', sizeX: 60, sizeY: 40, sizeZ: 20 });
  assert.deepEqual(serverPayload.features, [
    { type: 'box-cut', params: { size: [20, 20, 10], center: [0, 0, 15] } },
    { type: 'hole', params: { diameter: 6, x: 18, y: 0, through: true } },
  ]);

  // Real CAD Studio compiled contract validates both normalized base and feature list cleanly!
  const validBase = cadContract.validateBase(serverPayload.base);
  const validFeatures = cadContract.validateFeatureList(serverPayload.features);
  assert.equal(validBase.kind, 'box');
  assert.equal(validFeatures.length, 2);
  assert.deepEqual(validFeatures.map((f) => f.type), ['box-cut', 'hole']);
});

test('B17: canonical inputs pass through unchanged, cylinder radius doubles, and missing dimensions are never fabricated', () => {
  const canonicalBase = { kind: 'box', sizeX: 80, sizeY: 50, sizeZ: 12 };
  const canonicalFeat = { type: 'fillet', params: { radius: 2, edges: 'top' }, label: 'Top round', enabled: true };
  assert.deepEqual(norm.normalizeCadBase(canonicalBase), canonicalBase);
  assert.deepEqual(norm.normalizeCadFeature(canonicalFeat), canonicalFeat);

  assert.deepEqual(norm.normalizeCadBase({ kind: 'cylinder', radius: 15, height: 25 }), { kind: 'cylinder', diameter: 30, height: 25 });
  assert.deepEqual(norm.normalizeCadBase({ kind: 'box', params: { size: [30, 20, 10] } }), { kind: 'box', sizeX: 30, sizeY: 20, sizeZ: 10 });

  // Missing dimensions stay missing so CAD Studio refuses honestly instead of inventing numbers.
  const incomplete = norm.normalizeCadBase({ kind: 'box', width: 60 });
  assert.equal(incomplete.sizeX, undefined);
  assert.throws(() => cadContract.validateBase(incomplete), /sizeX/);
});

test('B17: cadContractHint carries all 18 CAD Studio feature types and a valid two-feature example', () => {
  const hint = norm.cadContractHint({ error: 'feature.type must be one of ...' });
  assert.deepEqual(hint.featureTypes, [...cadContract.FEATURE_TYPES]);
  assert.doesNotThrow(() => cadContract.validateBase(hint.example.base));
  assert.doesNotThrow(() => cadContract.validateFeatureList(hint.example.features));
  assert.match(hint.rule, /feature\.params/);
});

test('B17: design-partner persona documents exact CAD Studio base fields, feature types, mandatory params rule, and two-feature example', () => {
  const persona = fs.readFileSync(path.join(dsRoot, 'personas', 'design-partner.yaml'), 'utf8');
  assert.match(persona, /sizeX.*sizeY.*sizeZ/);
  assert.match(persona, /params:\s*\{\.\.\.\}/);
  assert.match(persona, /box-cut/);
  assert.match(persona, /"diameter":6|diameter:6/);
});
