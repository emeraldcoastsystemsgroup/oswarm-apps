'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const { describeContract, validateFeature } = require('../routes/feature-contract.js');

const GL_JS = fs.readFileSync(path.join(__dirname, '../tools/cad-studio-gl.js'), 'utf8');
const VIEWPORT_TOOLS_JS = fs.readFileSync(path.join(__dirname, '../tools/cad-viewport-tools.js'), 'utf8');

function loadToolsVm() {
  const ctx = {
    window: { location: { search: '', origin: 'https://oshal.example' } },
    document: { querySelector: () => null, getElementById: () => null },
    TextEncoder,
    TextDecoder,
  };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(GL_JS, ctx);
  vm.runInContext(VIEWPORT_TOOLS_JS, ctx);
  return { gl: ctx.window.CadStudioGl, tools: ctx.window.CadViewportTools };
}

function makeBinaryBoxStl(sx = 60, sy = 40, sz = 30) {
  const hx = sx / 2, hy = sy / 2;
  const v = [
    [-hx, -hy, 0], [hx, -hy, 0], [hx, hy, 0], [-hx, hy, 0],
    [-hx, -hy, sz], [hx, -hy, sz], [hx, hy, sz], [-hx, hy, sz],
  ];
  const tris = [
    [0, 2, 1], [0, 3, 2],
    [4, 5, 6], [4, 6, 7],
    [0, 1, 5], [0, 5, 4],
    [1, 2, 6], [1, 6, 5],
    [2, 3, 7], [2, 7, 6],
    [3, 0, 4], [3, 4, 7],
  ];
  const buf = Buffer.alloc(84 + tris.length * 50);
  buf.writeUInt32LE(tris.length, 80);
  tris.forEach((f, idx) => {
    const a = v[f[0]], b = v[f[1]], c = v[f[2]];
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    const vals = [nx / len, ny / len, nz / len, ...a, ...b, ...c];
    vals.forEach((n, k) => buf.writeFloatLE(n, 84 + idx * 50 + k * 4));
  });
  return buf;
}

function buildMvp(yaw, pitch, center, radius, dist, aspect) {
  const persp = (fov, asp, near, far) => {
    const f = 1 / Math.tan(fov / 2), nf = 1 / (near - far);
    return new Float32Array([f / asp, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0]);
  };
  const tr = (x, y, z) => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]);
  const rx = (a) => new Float32Array([1, 0, 0, 0, 0, Math.cos(a), Math.sin(a), 0, 0, -Math.sin(a), Math.cos(a), 0, 0, 0, 0, 1]);
  const rz = (a) => new Float32Array([Math.cos(a), Math.sin(a), 0, 0, -Math.sin(a), Math.cos(a), 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  const mul = (a, b) => {
    const out = new Float32Array(16);
    for (let c = 0; c < 4; c += 1) for (let r = 0; r < 4; r += 1) {
      let s = 0;
      for (let k = 0; k < 4; k += 1) s += a[k * 4 + r] * b[c * 4 + k];
      out[c * 4 + r] = s;
    }
    return out;
  };
  const mv = mul(tr(0, 0, -radius * dist), mul(rx(pitch), mul(rz(yaw), tr(-center[0], -center[1], -center[2]))));
  return mul(persp(0.8, aspect, radius * 0.05, radius * 40), mv);
}

const plain = (v) => JSON.parse(JSON.stringify(v));

test('B2: normalToAxisAndFace maps all six outward face normals cleanly', () => {
  const { gl } = loadToolsVm();
  assert.deepEqual(plain(gl.normalToAxisAndFace([0, 0, 1])), { axis: 'z', face: 'top' });
  assert.deepEqual(plain(gl.normalToAxisAndFace([0, 0, -1])), { axis: 'z', face: 'bottom' });
  assert.deepEqual(plain(gl.normalToAxisAndFace([1, 0, 0])), { axis: 'x', face: 'right' });
  assert.deepEqual(plain(gl.normalToAxisAndFace([-1, 0, 0])), { axis: 'x', face: 'left' });
  assert.deepEqual(plain(gl.normalToAxisAndFace([0, 1, 0])), { axis: 'y', face: 'back' });
  assert.deepEqual(plain(gl.normalToAxisAndFace([0, -1, 0])), { axis: 'y', face: 'front' });
  assert.deepEqual(plain(gl.normalToAxisAndFace([0.2, -0.95, 0.24])), { axis: 'y', face: 'front' });
});

test('B2: raycastPositions recovers exact off-center surface hits on top and right faces without corner snapping', () => {
  const { gl } = loadToolsVm();
  const mesh = gl.parseStl(makeBinaryBoxStl(60, 40, 30));
  const center = [0, 0, 15], radius = Math.hypot(60, 40, 30) / 2;
  const w = 600, h = 400;

  const topMvp = buildMvp(0, 0, center, radius, 3, w / h);
  const targetTop = [12.5, -7.25, 30];
  const screenTop = gl.projectPt(topMvp, targetTop, w, h);
  const topPick = gl.formatPickResult(gl.raycastPositions(mesh.positions, topMvp, screenTop.x, screenTop.y, w, h, 0));
  assert.ok(topPick, 'top face click hits the mesh');
  assert.equal(topPick.axis, 'z');
  assert.equal(topPick.face, 'top');
  assert.ok(Math.hypot(topPick.point[0] - targetTop[0], topPick.point[1] - targetTop[1], topPick.point[2] - targetTop[2]) < 1e-3);

  const rightMvp = buildMvp(-Math.PI / 2, -Math.PI / 2, center, radius, 3, w / h);
  const targetRight = [30, 8.4, 21.6];
  const screenRight = gl.projectPt(rightMvp, targetRight, w, h);
  const rightPick = gl.formatPickResult(gl.raycastPositions(mesh.positions, rightMvp, screenRight.x, screenRight.y, w, h, 0));
  assert.ok(rightPick, 'right face click hits the mesh');
  assert.equal(rightPick.axis, 'x');
  assert.equal(rightPick.face, 'right');
  assert.ok(Math.hypot(rightPick.point[0] - targetRight[0], rightPick.point[1] - targetRight[1], rightPick.point[2] - targetRight[2]) < 1e-3);
});

test('B2: mapPickToFeatureParams pre-fills valid contract parameters for hole, boss, box-cut, cut-plane, and text', () => {
  const { tools } = loadToolsVm();
  const features = describeContract().features;

  const topPick = { point: [12.346, -7.254, 30], normal: [0, 0, 1], axis: 'z', face: 'top' };
  const holeMap = tools.mapPickToFeatureParams(topPick, 'hole', features.hole);
  assert.deepEqual(plain(holeMap.fields), { axis: 'z', x: '12.35', y: '-7.25', z: '30' });
  const validatedHole = validateFeature({
    type: 'hole',
    params: { diameter: 6, axis: holeMap.fields.axis, x: Number(holeMap.fields.x), y: Number(holeMap.fields.y), z: Number(holeMap.fields.z) },
  });
  assert.equal(validatedHole.params.axis, 'z');
  assert.ok(Math.hypot(validatedHole.params.x - topPick.point[0], validatedHole.params.y - topPick.point[1]) <= 0.01);

  const rightPick = { point: [30, 8.4, 21.6], normal: [1, 0, 0], axis: 'x', face: 'right' };
  const bossMap = tools.mapPickToFeatureParams(rightPick, 'boss', features.boss);
  assert.deepEqual(plain(bossMap.fields), { axis: 'x', x: '30', y: '8.4', z: '21.6', from: '30' });

  const cutMap = tools.mapPickToFeatureParams(rightPick, 'box-cut', features['box-cut']);
  assert.deepEqual(plain(cutMap.fields), { center: '[30,8.4,21.6]' });

  const planeMap = tools.mapPickToFeatureParams(rightPick, 'cut-plane', features['cut-plane']);
  assert.deepEqual(plain(planeMap.fields), { axis: 'x', at: '30' });

  const textMap = tools.mapPickToFeatureParams(rightPick, 'text', features.text);
  assert.deepEqual(plain(textMap.fields), { face: 'right' });
});
