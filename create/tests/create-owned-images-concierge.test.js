import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createProject } from '../tools/editor/model.mjs';
import { editingContract, placeOwnedImageForAgent } from '../tools/editor/agent-tools.mjs';

const pkgDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ASSET_A = {
  id: '11111111-1111-4111-8111-111111111111',
  src: '/api/create/project-assets/11111111-1111-4111-8111-111111111111',
  width: 2400,
  height: 1200,
};
const ASSET_SMALL = {
  id: '22222222-2222-4222-8222-222222222222',
  src: '/api/create/project-assets/22222222-2222-4222-8222-222222222222',
  width: 320,
  height: 200,
};

test('placeOwnedImageForAgent scales large images into 80% contain box centered and keeps small images natural', () => {
  const base = createProject({ name: 'Photo Proof', width: 1000, height: 800, background: '#ffffff' });
  const large = placeOwnedImageForAgent(base, ASSET_A, { name: 'Hero shot' });
  assert.equal(large.document.layers.length, 1);
  const layer = large.document.layers[0];
  assert.equal(layer.id, large.layerId);
  assert.equal(layer.type, 'image');
  assert.equal(layer.name, 'Hero shot');
  assert.equal(layer.w, 800);
  assert.equal(layer.h, 400);
  assert.equal(layer.x, 100);
  assert.equal(layer.y, 200);
  assert.equal(large.document.images[large.assetKey].src, ASSET_A.src);

  const small = placeOwnedImageForAgent(base, ASSET_SMALL);
  const sLayer = small.document.layers[0];
  assert.equal(sLayer.w, 320);
  assert.equal(sLayer.h, 200);
  assert.equal(sLayer.x, 340);
  assert.equal(sLayer.y, 300);
});

test('placeOwnedImageForAgent supports cover, natural, explicit dimensions, opacity, and reuses existing image keys', () => {
  const base = createProject({ name: 'Reuse Proof', width: 1000, height: 1000, background: '#ffffff' });
  const covered = placeOwnedImageForAgent(base, ASSET_A, { fit: 'cover', opacity: 0.75 });
  const cLayer = covered.document.layers[0];
  assert.equal(cLayer.w, 2000);
  assert.equal(cLayer.h, 1000);
  assert.equal(cLayer.x, -500);
  assert.equal(cLayer.y, 0);
  assert.equal(cLayer.opacity, 0.75);

  const second = placeOwnedImageForAgent(covered.document, ASSET_A, { w: 400, x: 50, y: 60, name: 'Inset' });
  assert.equal(second.document.layers.length, 2);
  assert.equal(Object.keys(second.document.images).length, 1, 'reuses canonical owned image entry');
  assert.equal(second.assetKey, covered.assetKey);
  assert.equal(second.document.layers[1].w, 400);
  assert.equal(second.document.layers[1].h, 200);
  assert.equal(second.document.layers[1].x, 50);
  assert.equal(second.document.layers[1].y, 60);

  const natural = placeOwnedImageForAgent(base, ASSET_A, { fit: 'natural' });
  assert.equal(natural.document.layers[0].w, 2400);
  assert.equal(natural.document.layers[0].h, 1200);
});

test('placeOwnedImageForAgent refuses remote URLs, inline data URIs, bad fit modes, and out-of-range bounds', () => {
  const base = createProject({ name: 'Guards', width: 800, height: 600 });
  assert.throws(() => placeOwnedImageForAgent(base, { ...ASSET_A, src: 'https://example.com/a.png' }), /canonical owned/);
  assert.throws(() => placeOwnedImageForAgent(base, { ...ASSET_A, src: 'data:image/png;base64,AA==' }), /canonical owned/);
  assert.throws(() => placeOwnedImageForAgent(base, { ...ASSET_A, id: 'not-a-uuid' }), /canonical owned/);
  assert.throws(() => placeOwnedImageForAgent(base, { ...ASSET_A, width: 0 }), /dimensions are invalid/);
  assert.throws(() => placeOwnedImageForAgent(base, ASSET_A, { fit: 'stretch' }), /contain, cover, or natural/);
  assert.throws(() => placeOwnedImageForAgent(base, ASSET_A, { opacity: 1.5 }), /Opacity/);
  assert.throws(() => placeOwnedImageForAgent(base, ASSET_A, { w: 9999 }), /between 1 and 8192/);
});

test('editingContract, manifest, persona and authorization.yaml wire create-list-images and create-place-image cleanly', () => {
  const manifest = readFileSync(resolve(pkgDir, 'oshal-app.yaml'), 'utf8');
  const manifestVersion = manifest.match(/^version:\s*([^\s#]+)/m)?.[1];
  const contract = editingContract();
  assert.equal(contract.sourceVersion, manifestVersion);
  assert.match(contract.conventions.ownedImages, /create-list-images.*create-place-image/);

  const persona = readFileSync(resolve(pkgDir, 'personas/create-editor.yaml'), 'utf8');
  const auth = readFileSync(resolve(pkgDir, 'authorization.yaml'), 'utf8');
  assert.match(manifest, /name: create-list-images/);
  assert.match(manifest, /apiEndpoint: GET \/api\/create\/project-assets/);
  assert.match(manifest, /name: create-place-image/);
  assert.match(manifest, /apiEndpoint: POST \/api\/create\/projects\/\{input\.id\}\/place-image/);
  assert.match(persona, /create-list-images: auto/);
  assert.match(persona, /create-place-image: ask/);
  assert.match(auth, /id: list-images, method: GET, path: \/project-assets/);
  assert.match(auth, /id: place-image, method: POST, path: '\/projects\/:id\/place-image'/);
  assert.match(auth, /id: create-list-images/);
  assert.match(auth, /id: create-place-image/);
});
