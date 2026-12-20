'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const pkgRoot = path.resolve(__dirname, '..');
const assetId = '00000000-0000-4000-8000-000000000055';
const assetSrc = `/api/create/project-assets/${assetId}`;

function buildPortraitRgba(w = 240, h = 240) {
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const wall = Math.min(255, Math.round(236 + ((x / w) - 0.5) * 14 + ((y / h) - 0.5) * 8));
      let r = wall, g = wall, b = wall - 4;
      const head = ((x - 120) ** 2) / (34 ** 2) + ((y - 78) ** 2) / (40 ** 2) <= 1;
      const neck = Math.abs(x - 120) <= 16 && y >= 106 && y <= 134;
      const shoulders = ((x - 120) ** 2) / (76 ** 2) + ((y - 210) ** 2) / (86 ** 2) <= 1 && y >= 115;
      const shirt = Math.abs(x - 120) < 16 && y >= 134 && y <= 166;
      if (shoulders) { r = 34; g = 60; b = 128; }
      if (shirt) { r = 242; g = 242; b = 238; }
      if (neck || head) { r = 205; g = 148; b = 112; }
      rgba[i] = r; rgba[i + 1] = g; rgba[i + 2] = b; rgba[i + 3] = 255;
    }
  }
  return rgba;
}

function pointInPolygon(px, py, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i].x, yi = pts[i].y, xj = pts[j].x, yj = pts[j].y;
    const hit = ((yi > py) !== (yj > py)) && (px < ((xj - xi) * (py - yi)) / (yj - yi) + xi);
    if (hit) inside = !inside;
  }
  return inside;
}

function portraitProject(extraLayers = [], locked = false) {
  return {
    version: 1, name: 'Portrait Cutout', width: 240, height: 240, background: 'transparent',
    images: { portrait: { src: assetSrc, width: 240, height: 240 } },
    layers: [
      { id: 'img-1', type: 'image', name: 'Portrait', assetId: 'portrait', x: 0, y: 0, w: 240, h: 240, locked },
      ...extraLayers,
    ],
  };
}

test('extractSubjectMask isolates portrait from shaded wall and keeps enclosed light shirt inside mask', async () => {
  const { extractSubjectMask } = await import(pathToFileURL(path.join(pkgRoot, 'tools/editor/background-removal.mjs')).href);
  const rgba = buildPortraitRgba(240, 240);
  const { mask, backgroundRemovedRatio } = extractSubjectMask(rgba, 240, 240, { tolerance: 32, feather: 1 });
  assert.equal(mask.enabled, true);
  assert.equal(mask.inverted, false);
  assert.equal(mask.feather, 1);
  assert.ok(mask.points.length >= 20 && mask.points.length <= 400, `bounded polygon points (${mask.points.length})`);
  assert.ok(backgroundRemovedRatio > 0.5 && backgroundRemovedRatio < 0.85, `removed ratio ${backgroundRemovedRatio}`);

  // Wall corners are strictly outside the polygon mask
  assert.equal(pointInPolygon(15, 15, mask.points), false, 'top-left wall excluded');
  assert.equal(pointInPolygon(225, 15, mask.points), false, 'top-right wall excluded');
  assert.equal(pointInPolygon(20, 140, mask.points), false, 'mid-left wall excluded');
  assert.equal(pointInPolygon(220, 140, mask.points), false, 'mid-right wall excluded');

  // Head, navy shoulders, AND interior light shirt matching wall luminance stay strictly inside mask
  assert.equal(pointInPolygon(120, 75, mask.points), true, 'head preserved');
  assert.equal(pointInPolygon(120, 185, mask.points), true, 'shoulders preserved');
  assert.equal(pointInPolygon(120, 150, mask.points), true, 'enclosed white shirt preserved');
});

test('extractSubjectMask keeps multiple disconnected foreground subjects via additive mask operations', async () => {
  const { extractSubjectMask } = await import(pathToFileURL(path.join(pkgRoot, 'tools/editor/background-removal.mjs')).href);
  const w = 160, h = 120, rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const leftObj = x >= 20 && x <= 55 && y >= 30 && y <= 90;
      const rightObj = x >= 100 && x <= 140 && y >= 25 && y <= 95;
      if (leftObj) { rgba[i] = 220; rgba[i + 1] = 40; rgba[i + 2] = 60; }
      else if (rightObj) { rgba[i] = 30; rgba[i + 1] = 90; rgba[i + 2] = 200; }
      else { rgba[i] = 245; rgba[i + 1] = 245; rgba[i + 2] = 245; }
      rgba[i + 3] = 255;
    }
  }
  const { mask } = extractSubjectMask(rgba, w, h, { tolerance: 28, feather: 0 });
  assert.ok(Array.isArray(mask.operations) && mask.operations.length === 1 && mask.operations[0].mode === 'add');
  const inAny = (px, py) => pointInPolygon(px, py, mask.points) || mask.operations.some(op => pointInPolygon(px, py, op.points));
  assert.equal(inAny(38, 60), true, 'left subject preserved');
  assert.equal(inAny(120, 60), true, 'right subject preserved');
  assert.equal(inAny(78, 60), false, 'wall gap between subjects removed');
});

test('extractSubjectMask scales polygon coordinates to targetWidth/targetHeight and refuses flat solid images', async () => {
  const { extractSubjectMask } = await import(pathToFileURL(path.join(pkgRoot, 'tools/editor/background-removal.mjs')).href);
  const rgba = buildPortraitRgba(240, 240);
  const scaled = extractSubjectMask(rgba, 240, 240, { tolerance: 32, feather: 2, targetWidth: 960, targetHeight: 960 });
  assert.equal(pointInPolygon(480, 300, scaled.mask.points), true, 'scaled head inside');
  assert.equal(pointInPolygon(40, 40, scaled.mask.points), false, 'scaled wall outside');

  const solid = new Uint8ClampedArray(64 * 64 * 4);
  for (let i = 0; i < solid.length; i += 4) { solid[i] = 200; solid[i + 1] = 200; solid[i + 2] = 200; solid[i + 3] = 255; }
  assert.throws(() => extractSubjectMask(solid, 64, 64), /No distinct foreground subject/);
  assert.throws(() => extractSubjectMask(rgba, 240, 240, { tolerance: 0 }), /Tolerance/);
  assert.throws(() => extractSubjectMask(rgba, 240, 240, { feather: 20 }), /Feather/);
});

test('removeBackgroundForAgent auto-selects sole unlocked image, preserves asset, and enforces locks/ambiguity', async () => {
  const { removeBackgroundForAgent, editingContract } = await import(pathToFileURL(path.join(pkgRoot, 'tools/editor/agent-tools.mjs')).href);
  const rgba = buildPortraitRgba(240, 240);

  // Auto-select sole unlocked image when layerId omitted
  const res = removeBackgroundForAgent(portraitProject(), undefined, rgba, 240, 240, { tolerance: 32, feather: 1 });
  assert.equal(res.layerId, 'img-1');
  assert.equal(res.document.images.portrait.src, assetSrc, 'original asset preserved untouched');
  const masked = res.document.layers.find(l => l.id === 'img-1');
  assert.ok(masked.mask && masked.mask.enabled && !masked.mask.inverted && masked.mask.points.length >= 20);
  assert.equal(res.pointsCount, masked.mask.points.length);

  // Locked image refused
  assert.throws(() => removeBackgroundForAgent(portraitProject([], true), 'img-1', rgba, 240, 240), /Locked/);

  // Locked ancestor group refused
  const grouped = {
    ...portraitProject([
      { id: 'grp-1', type: 'group', name: 'Locked Group', x: 0, y: 0, w: 240, h: 240, baseWidth: 240, baseHeight: 240, locked: true, children: ['img-1'] },
    ]),
    version: 3,
  };
  assert.throws(() => removeBackgroundForAgent(grouped, 'img-1', rgba, 240, 240), /Locked/);

  // Ambiguous multi-image requires explicit layerId
  const twoImages = portraitProject([
    { id: 'img-2', type: 'image', name: 'Second', assetId: 'portrait', x: 0, y: 0, w: 240, h: 240 },
  ]);
  assert.throws(() => removeBackgroundForAgent(twoImages, undefined, rgba, 240, 240), /Specify layerId/);
  const explicit = removeBackgroundForAgent(twoImages, 'img-2', rgba, 240, 240);
  assert.equal(explicit.layerId, 'img-2');

  // Non-image layer refused
  const withRect = portraitProject([{ id: 'box-1', type: 'rect', name: 'Box', x: 10, y: 10, w: 50, h: 50, fill: '#ff0000' }]);
  assert.throws(() => removeBackgroundForAgent(withRect, 'box-1', rgba, 240, 240), /image layer/);

  // Contract advertises removeBackground
  const contract = editingContract();
  assert.match(contract.sourceVersion, /^1\.20\./);
  assert.match(contract.conventions.removeBackground, /create-remove-background/);
});

test('CREATE-TOOL-CREATE-05 manifest, authorization, persona, and route allowlist are wired together', () => {
  const manifest = fs.readFileSync(path.join(pkgRoot, 'oshal-app.yaml'), 'utf8');
  const auth = fs.readFileSync(path.join(pkgRoot, 'authorization.yaml'), 'utf8');
  const persona = fs.readFileSync(path.join(pkgRoot, 'personas/create-editor.yaml'), 'utf8');
  const staticRoutes = fs.readFileSync(path.join(pkgRoot, 'routes/create-routes.js'), 'utf8');
  const html = fs.readFileSync(path.join(pkgRoot, 'tools/create-editor.html'), 'utf8');

  assert.match(manifest, /version:\s*1\.20\./);
  assert.match(manifest, /name:\s*create-remove-background/);
  assert.match(manifest, /POST \/api\/create\/projects\/\{input\.id\}\/remove-background/);
  assert.match(auth, /id:\s*remove-background,\s*method:\s*POST,\s*path:\s*'\/projects\/:id\/remove-background'/);
  assert.match(auth, /id:\s*create-remove-background,\s*allOf:\s*\[project\.view,\s*project\.read,\s*project\.change\]/);
  assert.match(persona, /create-remove-background:\s*ask/);
  assert.match(staticRoutes, /'background-removal\.mjs'/);
  assert.match(html, /id="removeBackground"/);
  assert.match(html, /id="bgTolerance"/);
});
