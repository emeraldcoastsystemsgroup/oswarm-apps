'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const pkgRoot = path.resolve(__dirname, '..');
const assetId = '00000000-0000-4000-8000-000000000088';
const assetSrc = `/api/create/project-assets/${assetId}`;

function buildTwoObjectScene(w = 240, h = 240) {
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      let r = 236, g = 238, b = 242;
      const inCircle = (x - 65) ** 2 + (y - 120) ** 2 <= 36 ** 2;
      const inSquare = x >= 145 && x <= 205 && y >= 85 && y <= 155;
      if (inCircle) { r = 215; g = 38; b = 56; }
      else if (inSquare) { r = 30; g = 88; b = 210; }
      rgba[i] = r; rgba[i + 1] = g; rgba[i + 2] = b; rgba[i + 3] = 255;
    }
  }
  return rgba;
}

function pointInPolygon(px, py, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i].x, yi = pts[i].y, xj = pts[j].x, yj = pts[j].y;
    if (((yi > py) !== (yj > py)) && (px < ((xj - xi) * (py - yi)) / (yj - yi) + xi)) inside = !inside;
  }
  return inside;
}

function sceneProject(overrides = {}) {
  return {
    version: 1, name: 'Two Objects', width: 240, height: 240, background: 'transparent',
    images: { scene: { src: assetSrc, width: 240, height: 240 } },
    layers: [{ id: 'obj-img', type: 'image', name: 'Objects', assetId: 'scene', x: 0, y: 0, w: 240, h: 240, ...overrides }],
  };
}

test('extractRegionAtPoint isolates ONLY the tapped object and scales cleanly to target dimensions', async () => {
  const { extractRegionAtPoint } = await import(pathToFileURL(path.join(pkgRoot, 'tools/editor/background-removal.mjs')).href);
  const rgba = buildTwoObjectScene(240, 240);

  const circle = extractRegionAtPoint(rgba, 240, 240, 65, 120, { tolerance: 32 });
  assert.ok(circle.points.length >= 12 && circle.points.length <= 400);
  assert.equal(pointInPolygon(65, 120, circle.points), true, 'tapped crimson circle included');
  assert.equal(pointInPolygon(175, 120, circle.points), false, 'untapped blue square excluded');
  assert.equal(pointInPolygon(15, 15, circle.points), false, 'wall backdrop excluded');

  const square = extractRegionAtPoint(rgba, 240, 240, 350, 240, { tolerance: 32, targetWidth: 480, targetHeight: 480 });
  assert.equal(pointInPolygon(350, 240, square.points), true, 'scaled tapped square included');
  assert.equal(pointInPolygon(130, 240, square.points), false, 'scaled circle excluded');

  assert.throws(() => extractRegionAtPoint(rgba, 240, 240, -1, 120), /inside the image bounds/);
  assert.throws(() => extractRegionAtPoint(rgba, 240, 240, 65, 120, { tolerance: 0 }), /Tolerance/);
});

test('selectionFromSourcePoints clips wand selection to visibleSourceRect and validates', async () => {
  const { extractRegionAtPoint } = await import(pathToFileURL(path.join(pkgRoot, 'tools/editor/background-removal.mjs')).href);
  const { selectionFromSourcePoints, resolveSelection } = await import(pathToFileURL(path.join(pkgRoot, 'tools/editor/region-select.mjs')).href);
  const rgba = buildTwoObjectScene(240, 240);
  const { points } = extractRegionAtPoint(rgba, 240, 240, 175, 120, { tolerance: 32 });
  const cropped = sceneProject({ crop: { x: 0.5, y: 0, w: 0.5, h: 1 } });
  const sel = selectionFromSourcePoints(cropped, 'obj-img', points, { kind: 'wand' });
  assert.equal(sel.kind, 'wand');
  assert.ok(sel.points.every(p => p.x >= 120 && p.x <= 240));
  const resolved = resolveSelection(cropped, sel);
  assert.equal(resolved.layer.id, 'obj-img');
});

test('selectRegionForAgent supports point (source & normalized) and subject modes and enforces locks', async () => {
  const { selectRegionForAgent, applyAgentOperations, editingContract } = await import(pathToFileURL(path.join(pkgRoot, 'tools/editor/agent-tools.mjs')).href);
  const rgba = buildTwoObjectScene(240, 240);
  const doc = sceneProject();

  const pt = selectRegionForAgent(doc, undefined, rgba, 240, 240, { mode: 'point', x: 175, y: 120, tolerance: 32 });
  assert.equal(pt.layerId, 'obj-img');
  assert.equal(pt.selection.kind, 'wand');
  assert.ok(pt.summary.x >= 140 && pt.summary.width >= 55 && pt.summary.width <= 70);

  const norm = selectRegionForAgent(doc, 'obj-img', rgba, 240, 240, { mode: 'point', x: 65 / 240, y: 0.5, normalized: true, tolerance: 32 });
  assert.equal(pointInPolygon(65, 120, norm.selection.points), true);
  assert.equal(pointInPolygon(175, 120, norm.selection.points), false);

  const subj = selectRegionForAgent(doc, undefined, rgba, 240, 240, { mode: 'subject', tolerance: 32 });
  assert.equal(subj.mode, 'subject');
  assert.equal(subj.selection.kind, 'wand');

  // Output points feed directly into applyAgentOperations mask cleanly
  const masked = applyAgentOperations(doc, [{ type: 'mask', id: pt.layerId, mask: { points: pt.selection.points, feather: 0 } }]);
  assert.ok(masked.layers[0].mask.enabled && masked.layers[0].mask.points.length >= 4);

  assert.throws(() => selectRegionForAgent(sceneProject({ locked: true }), 'obj-img', rgba, 240, 240, { mode: 'subject' }), /Locked/);
  assert.match(editingContract().sourceVersion, /^1\.20\./);
  assert.match(editingContract().conventions.autoSelect, /create-select-region/);
});

test('CREATE-TOOL-CREATE-12 manifest, authorization, persona, and editor UI are wired together', () => {
  const manifest = fs.readFileSync(path.join(pkgRoot, 'oshal-app.yaml'), 'utf8');
  const auth = fs.readFileSync(path.join(pkgRoot, 'authorization.yaml'), 'utf8');
  const persona = fs.readFileSync(path.join(pkgRoot, 'personas/create-editor.yaml'), 'utf8');
  const html = fs.readFileSync(path.join(pkgRoot, 'tools/create-editor.html'), 'utf8');

  assert.match(manifest, /version:\s*1\.20\./);
  assert.match(manifest, /name:\s*create-select-region/);
  assert.match(manifest, /POST \/api\/create\/projects\/\{input\.id\}\/select-region/);
  assert.match(auth, /id:\s*select-region,\s*method:\s*POST,\s*path:\s*'\/projects\/:id\/select-region'/);
  assert.match(auth, /id:\s*create-select-region,\s*allOf:\s*\[project\.view,\s*project\.read\]/);
  assert.match(persona, /create-select-region:\s*auto/);
  assert.match(html, /value="wand">Tap select</);
  assert.match(html, /id="regionTolerance"/);
  assert.match(html, /id="selectSubject"/);
});
