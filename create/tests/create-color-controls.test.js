'use strict';
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

let model, renderer, agent, stateMod, contextMod;
const TINY_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO7+8K8AAAAASUVORK5CYII=';

async function loadModules() {
  if (model) return;
  globalThis.document = {
    getElementById: () => ({ textContent: '', hidden: true }),
    querySelector: () => null,
  };
  [model, renderer, agent, stateMod, contextMod] = await Promise.all([
    import('../tools/editor/model.mjs'),
    import('../tools/editor/renderer.mjs'),
    import('../tools/editor/agent-tools.mjs'),
    import('../tools/editor/editor-state.mjs'),
    import('../tools/editor/editor-context.mjs'),
  ]);
}

function projectWithPhotoAndAdjustment() {
  let doc = model.createProject({ name: 'Color controls', width: 320, height: 240 });
  doc = model.applyOperation(doc, {
    type: 'add',
    images: { photo: { src: TINY_PNG, width: 100, height: 100 } },
    layer: { id: 'photo-layer', type: 'image', name: 'Photo', assetId: 'photo', x: 0, y: 0, w: 320, h: 240 },
  });
  doc = model.applyOperation(doc, {
    type: 'add',
    layer: { id: 'grade', type: 'adjustment', name: 'Grade', scope: 'stack' },
  });
  return doc;
}

beforeEach(async () => {
  await loadModules();
  stateMod.state.foundation = null;
  stateMod.state.loading = false;
  stateMod.state.permissions = { view: true, read: true, create: true, change: true };
  stateMod.openDocument(projectWithPhotoAndAdjustment());
});

test('COLOR_CONTROLS validate on both image and adjustment layers, omit neutral 0 defaults, and refuse invalid inputs or wrong layer types', () => {
  assert.deepEqual(Object.keys(model.COLOR_CONTROLS), ['hue', 'vibrance', 'temperature', 'sharpen']);
  const base = projectWithPhotoAndAdjustment();
  const baseJson = model.serializeProject(base);

  // Neutral 0 values omit cleanly and keep canonical JSON identical.
  const neutralImg = model.applyOperation(base, {
    type: 'update', id: 'photo-layer', patch: { hue: 0, vibrance: 0, temperature: 0, sharpen: 0 },
  });
  const neutralAdj = model.applyOperation(neutralImg, {
    type: 'update', id: 'grade', patch: { hue: 0, vibrance: 0, temperature: 0, sharpen: 0 },
  });
  assert.equal(model.serializeProject(neutralAdj), baseJson);

  // Non-zero values persist across serialize/parse on both image and adjustment layers.
  let edited = model.applyOperation(base, {
    type: 'update', id: 'photo-layer', patch: { hue: 120, vibrance: 50, temperature: -40, sharpen: 75 },
  });
  edited = model.applyOperation(edited, {
    type: 'update', id: 'grade', patch: { hue: -90, vibrance: -30, temperature: 65, sharpen: 40 },
  });
  const reloaded = model.parseProject(model.serializeProject(edited));
  assert.deepEqual(reloaded, edited);
  assert.equal(reloaded.layers[0].hue, 120);
  assert.equal(reloaded.layers[0].vibrance, 50);
  assert.equal(reloaded.layers[0].temperature, -40);
  assert.equal(reloaded.layers[0].sharpen, 75);
  assert.equal(reloaded.layers[1].hue, -90);
  assert.equal(reloaded.layers[1].vibrance, -30);
  assert.equal(reloaded.layers[1].temperature, 65);
  assert.equal(reloaded.layers[1].sharpen, 40);

  // Resetting a single control back to 0 drops only that field.
  const resetHue = model.applyOperation(edited, { type: 'update', id: 'photo-layer', patch: { hue: 0 } });
  assert.equal('hue' in resetHue.layers[0], false);
  assert.equal(resetHue.layers[0].vibrance, 50);

  // Bounds and type checks on both image and adjustment layers.
  for (const [name, bounds] of Object.entries(model.COLOR_CONTROLS)) {
    for (const bad of [bounds.min - 1, bounds.max + 1, NaN, Infinity, '10', null, true]) {
      assert.throws(() => model.applyOperation(base, { type: 'update', id: 'photo-layer', patch: { [name]: bad } }), new RegExp(`Image ${name}`));
      assert.throws(() => model.applyOperation(base, { type: 'update', id: 'grade', patch: { [name]: bad } }), new RegExp(`Adjustment ${name}`));
    }
  }

  // Non-image, non-adjustment layers refuse color controls.
  const withRect = model.applyOperation(base, {
    type: 'add', layer: { id: 'box', type: 'rect', x: 10, y: 10, w: 40, h: 40, fill: '#ff0000' },
  });
  for (const name of Object.keys(model.COLOR_CONTROLS)) {
    assert.throws(() => model.applyOperation(withRect, { type: 'update', id: 'box', patch: { [name]: 10 } }), /unsupported fields/);
  }
});

test('analytic pixel proof: hue rotation maps pure primaries accurately and leaves neutral gray and alpha untouched', () => {
  const redToGreen = new Uint8ClampedArray([255, 0, 0, 255, 128, 128, 128, 255, 255, 0, 0, 0]);
  renderer.applyColorControls(redToGreen, 3, 1, { hue: 120 });
  assert.deepEqual([...redToGreen.slice(0, 4)], [0, 255, 0, 255], 'red +120deg -> exact green');
  assert.deepEqual([...redToGreen.slice(4, 8)], [128, 128, 128, 255], 'gray stays exact gray');
  assert.deepEqual([...redToGreen.slice(8, 12)], [255, 0, 0, 0], 'transparent pixel untouched');

  const redToBlue = new Uint8ClampedArray([255, 0, 0, 255]);
  renderer.applyColorControls(redToBlue, 1, 1, { hue: -120 });
  assert.deepEqual([...redToBlue], [0, 0, 255, 255], 'red -120deg -> exact blue');

  const redToCyan = new Uint8ClampedArray([255, 0, 0, 255]);
  renderer.applyColorControls(redToCyan, 1, 1, { hue: 180 });
  assert.deepEqual([...redToCyan], [0, 255, 255, 255], 'red +180deg -> exact cyan');
});

test('analytic pixel proof: temperature shifts gray warmly (+100) and coolly (-100) with exact RGB deltas', () => {
  const warm = new Uint8ClampedArray([128, 128, 128, 255]);
  renderer.applyColorControls(warm, 1, 1, { temperature: 100 });
  assert.deepEqual([...warm], [178, 138, 78, 255]);
  assert.ok(warm[0] > warm[1] && warm[1] > warm[2], 'positive temperature warms neutral gray');

  const cool = new Uint8ClampedArray([128, 128, 128, 255]);
  renderer.applyColorControls(cool, 1, 1, { temperature: -100 });
  assert.deepEqual([...cool], [78, 118, 178, 255]);
  assert.ok(cool[2] > cool[1] && cool[1] > cool[0], 'negative temperature cools neutral gray');
});

test('analytic pixel proof: vibrance boosts muted chroma strongly while protecting saturated colors and preserving gray', () => {
  // Pixel 0: muted red (chroma 40); Pixel 1: saturated red (chroma 200); Pixel 2: neutral gray (chroma 0).
  const buf = new Uint8ClampedArray([160, 120, 120, 255, 240, 40, 40, 255, 128, 128, 128, 255]);
  renderer.applyColorControls(buf, 3, 1, { vibrance: 100 });
  const mutedChroma = buf[0] - buf[1];
  const satChroma = buf[4] - buf[5];
  assert.ok(mutedChroma > 65, `muted chroma should jump substantially from 40 (got ${mutedChroma})`);
  assert.ok(mutedChroma / 40 > (satChroma / 200) * 1.4, 'vibrance boosts muted tones proportionally more than saturated tones');
  assert.deepEqual([...buf.slice(8, 12)], [128, 128, 128, 255], 'pure gray stays untouched');

  // Negative vibrance desaturates monotonically without inverting channel ordering.
  const neg = new Uint8ClampedArray([160, 120, 120, 255]);
  renderer.applyColorControls(neg, 1, 1, { vibrance: -100 });
  assert.ok(neg[0] >= neg[1] && neg[0] - neg[1] < 10, `negative vibrance reduces muted chroma cleanly: [${neg.join(',')}]`);
});

test('analytic pixel proof: sharpen boosts step-edge contrast while keeping flat regions and transparent edges clean', () => {
  // 6x3 image: x = 0..2 is [100,100,100,255], x = 3..5 is [160,160,160,255].
  const w = 6, h = 3;
  const buf = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4, v = x < 3 ? 100 : 160;
      buf[idx] = buf[idx + 1] = buf[idx + 2] = v; buf[idx + 3] = 255;
    }
  }
  renderer.applyColorControls(buf, w, h, { sharpen: 100 });
  const px = (x, y) => buf[(y * w + x) * 4];
  assert.equal(px(0, 1), 100, 'flat dark interior remains exact 100');
  assert.equal(px(5, 1), 160, 'flat bright interior remains exact 160');
  assert.equal(px(2, 1), 70, 'dark edge pixel darkens by 30 (exact 70)');
  assert.equal(px(3, 1), 190, 'bright edge pixel brightens by 30 (exact 190)');

  // Opaque solid pixel next to transparent pixels does not halo dark.
  const island = new Uint8ClampedArray([0, 0, 0, 0, 200, 200, 200, 255, 0, 0, 0, 0]);
  renderer.applyColorControls(island, 3, 1, { sharpen: 100 });
  assert.deepEqual([...island.slice(4, 8)], [200, 200, 200, 255], 'transparent neighbors do not cause dark halo');
});

test('concierge applyAgentOperations and read-only editorSnapshot support color controls on image and adjustment layers', () => {
  const refUrl = '/api/create/project-assets/00000000-0000-4000-8000-000000000010';
  let doc = agent.applyAgentOperations(agent.blankProject({ title: 'Agent color', width: 320, height: 240 }), [
    { type: 'add', images: { img1: { src: refUrl, width: 100, height: 100 } }, layer: { id: 'photo', type: 'image', assetId: 'img1', x: 0, y: 0, w: 320, h: 240, hue: 45, vibrance: 30 } },
    { type: 'add', layer: { id: 'adj1', type: 'adjustment', scope: 'stack', temperature: -25, sharpen: 60 } },
  ]);
  assert.equal(doc.layers[0].hue, 45);
  assert.equal(doc.layers[0].vibrance, 30);
  assert.equal(doc.layers[1].temperature, -25);
  assert.equal(doc.layers[1].sharpen, 60);

  doc = agent.applyAgentOperations(doc, [
    { type: 'update', id: 'photo', patch: { temperature: 50, sharpen: 20, hue: 0 } },
    { type: 'update', id: 'adj1', patch: { hue: -60, vibrance: 80 } },
  ]);
  assert.equal('hue' in doc.layers[0], false);
  assert.equal(doc.layers[0].temperature, 50);
  assert.equal(doc.layers[0].sharpen, 20);
  assert.equal(doc.layers[1].hue, -60);
  assert.equal(doc.layers[1].vibrance, 80);

  const contract = agent.editingContract();
  const manifestVersion = /^version:\s*([0-9]+\.[0-9]+\.[0-9]+)$/m.exec(fs.readFileSync(path.join(__dirname, '..', 'oshal-app.yaml'), 'utf8'))?.[1];
  assert.equal(contract.sourceVersion, manifestVersion);
  assert.match(contract.conventions.colorControls, /hue.*vibrance.*temperature.*sharpen/);
  assert.equal(agent.operationSchema.properties.layer.properties.hue.minimum, -180);
  assert.equal(agent.operationSchema.properties.layer.properties.sharpen.maximum, 100);

  // Read-only editorSnapshot exposes non-zero color controls on both image and adjustment layers.
  stateMod.state.project = doc;
  stateMod.state.selected = 'photo';
  const imgSnap = contextMod.editorSnapshot();
  assert.equal(imgSnap.fields.temperature, 50);
  assert.equal(imgSnap.fields.sharpen, 20);
  assert.equal(imgSnap.fields.vibrance, 30);
  assert.equal('hue' in imgSnap.fields, false);

  stateMod.state.selected = 'adj1';
  const adjSnap = contextMod.editorSnapshot();
  assert.equal(adjSnap.fields.hue, -60);
  assert.equal(adjSnap.fields.vibrance, 80);
  assert.equal(adjSnap.fields.temperature, -25);
  assert.equal(adjSnap.fields.sharpen, 60);
});
