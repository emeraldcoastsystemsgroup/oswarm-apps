import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseGlb, decodeGltfScene } from '../tools/gltf-viewer.mjs';
import { packGlb, buildColoredCubeGlb } from './gltf-cube.fixture.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));

test('decodeGltfScene parses a multi-material binary GLB cube with node transforms', () => {
  const glb = buildColoredCubeGlb({ translation: [2, 3, -1], scale: [0.5, 0.5, 0.5] });
  const parsed = parseGlb(glb);
  assert.equal(parsed.json.asset.version, '2.0');
  const scene = decodeGltfScene(glb);
  assert.equal(scene.triangleCount, 12);
  assert.equal(scene.materialCount, 3);
  assert.equal(scene.primitives.length, 3);
  assert.deepEqual(scene.primitives.map((p) => p.material.name), ['Crimson', 'Emerald', 'Cobalt']);
  assert.ok(scene.primitives[0].material.baseColor[0] > 0.9 && scene.primitives[0].material.baseColor[1] < 0.1);
  assert.ok(Math.abs(scene.center[0] - 2) < 1e-5 && Math.abs(scene.center[1] - 3) < 1e-5 && Math.abs(scene.center[2] + 1) < 1e-5);
  assert.ok(Math.abs(scene.bounds.max[0] - 2.5) < 1e-5 && Math.abs(scene.bounds.min[0] - 1.5) < 1e-5);
});

test('decodeGltfScene parses embedded JSON glTF, computes flat normals, and normalizes BYTE vertex colors', () => {
  const pos = Buffer.from(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]).buffer);
  const col = Buffer.from(new Uint8Array([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255]));
  const bin = Buffer.concat([pos, col]);
  const gltf = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, COLOR_0: 1 } }] }],
    buffers: [{ byteLength: bin.length, uri: 'data:application/octet-stream;base64,' + bin.toString('base64') }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: pos.length },
      { buffer: 0, byteOffset: pos.length, byteLength: col.length },
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' },
      { bufferView: 1, componentType: 5121, count: 3, type: 'VEC4', normalized: true },
    ],
  };
  const scene = decodeGltfScene(Buffer.from(JSON.stringify(gltf), 'utf8'));
  assert.equal(scene.triangleCount, 1);
  assert.ok(Math.abs(scene.primitives[0].normals[2] - 1) < 1e-5, 'computed unit +Z flat normal');
  assert.equal(scene.primitives[0].colors[0], 1);
  assert.equal(scene.primitives[0].colors[5], 1);
  assert.equal(scene.primitives[0].colors[10], 1);
});

test('decodeGltfScene refuses corrupt magic, wrong version, external URIs, and non-finite positions', () => {
  assert.throws(() => decodeGltfScene(Buffer.from('glTF-fake')), /GLB|glTF/i);
  assert.throws(() => decodeGltfScene(Buffer.from('short')), /too short/i);
  const badVer = packGlb({ asset: { version: '1.0' } }, Buffer.alloc(0));
  assert.throws(() => decodeGltfScene(badVer), /Unsupported glTF/i);
  const extUri = Buffer.from(JSON.stringify({
    asset: { version: '2.0' },
    buffers: [{ uri: 'https://example.com/mesh.bin', byteLength: 12 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    nodes: [{ mesh: 0 }],
    scenes: [{ nodes: [0] }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 12 }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 1, type: 'VEC3' }],
  }));
  assert.throws(() => decodeGltfScene(extUri), /External glTF buffer URIs are not supported/i);
  const nanPos = Buffer.from(new Float32Array([0, NaN, 0, 1, 0, 0, 0, 1, 0]).buffer);
  const nanGlb = packGlb({
    asset: { version: '2.0' },
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    buffers: [{ byteLength: nanPos.length }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: nanPos.length }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }],
  }, nanPos);
  assert.throws(() => decodeGltfScene(nanGlb), /not finite/i);
});

test('gltf-viewer.mjs is strictly self-contained with zero third-party CDN references', () => {
  const src = fs.readFileSync(path.join(HERE, '..', 'tools', 'gltf-viewer.mjs'), 'utf8');
  assert.doesNotMatch(src, /https?:\/\//i, 'viewer must not reference external URLs or CDNs');
  assert.doesNotMatch(src, /unpkg|jsdelivr|cdnjs|skypack|esm\.sh/i, 'viewer must not reference any CDN');
});
