'use strict';
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

let model, adapter, agent, svg, stateMod, contextMod, groupGeom;

async function loadModules() {
  if (model) return;
  globalThis.document = {
    getElementById: () => ({ textContent: '', hidden: true }),
    querySelector: () => null,
  };
  [model, adapter, agent, svg, stateMod, contextMod, groupGeom] = await Promise.all([
    import('../tools/editor/model.mjs'),
    import('../tools/editor/editor-foundation-adapter.mjs'),
    import('../tools/editor/agent-tools.mjs'),
    import('../tools/editor/vector-svg.mjs'),
    import('../tools/editor/editor-state.mjs'),
    import('../tools/editor/editor-context.mjs'),
    import('../tools/editor/group-geometry.mjs'),
  ]);
}

function adapterContext() {
  const { state } = stateMod;
  return {
    documentId: state.id ?? `draft:${state.documentSession}`,
    revision: state.revision,
    selection: { kind: 'shape', ids: [state.selected] },
  };
}

beforeEach(async () => {
  await loadModules();
  stateMod.state.foundation = null;
  stateMod.state.loading = false;
  stateMod.state.permissions = { view: true, read: true, create: true, change: true };
  stateMod.openDocument(model.createProject({ name: 'Blend unit', width: 400, height: 300 }));
});

test('all 12 blend modes and outer glow validate cleanly, omit canonical defaults and upgrade to v4', () => {
  assert.equal(model.BLEND_MODES.length, 12);
  let doc = model.applyOperation(model.createProject({ width: 300, height: 200 }), {
    type: 'add',
    layer: { id: 'card', type: 'rect', x: 20, y: 20, w: 100, h: 80, fill: '#80c0ff', blendMode: 'normal' },
  });
  assert.equal(doc.version, 1, 'canonical normal blendMode keeps v1');
  assert.equal('blendMode' in doc.layers[0], false, 'normal blendMode is omitted from JSON');
  for (const mode of model.BLEND_MODES.slice(1)) {
    const updated = model.applyOperation(doc, { type: 'update', id: 'card', patch: { blendMode: mode } });
    assert.equal(updated.version, 4);
    assert.equal(updated.layers[0].blendMode, mode);
    assert.deepEqual(model.parseProject(model.serializeProject(updated)), updated);
  }
  const glowed = model.applyOperation(doc, {
    type: 'update', id: 'card', patch: { blendMode: 'multiply', glow: { color: '#38BDF8', opacity: 0.75, blur: 16 } },
  });
  assert.equal(glowed.version, 4);
  assert.deepEqual(glowed.layers[0].glow, { color: '#38bdf8', opacity: 0.75, blur: 16 });
  assert.throws(() => model.validateProject({ ...glowed, version: 3 }), /version 4/);
  const cleared = model.applyOperation(glowed, { type: 'update', id: 'card', patch: { blendMode: 'normal', glow: null } });
  assert.equal('blendMode' in cleared.layers[0], false);
  assert.equal('glow' in cleared.layers[0], false);
});

test('invalid blend modes, invalid glow bounds, adjustment effects, pixel budget and group ungroup refuse', () => {
  const base = model.applyOperation(model.createProject({ width: 300, height: 200 }), {
    type: 'add', layer: { id: 'a', type: 'rect', x: 10, y: 10, w: 60, h: 60, fill: '#ff0000' },
  });
  assert.throws(() => model.applyOperation(base, { type: 'update', id: 'a', patch: { blendMode: 'plus-lighter' } }), /Unsupported blend mode/);
  assert.throws(() => model.applyOperation(base, { type: 'update', id: 'a', patch: { glow: { color: 'blue', opacity: 0.5, blur: 8 } } }), /six-digit hex/);
  assert.throws(() => model.applyOperation(base, { type: 'update', id: 'a', patch: { glow: { color: '#00ff00', opacity: 1.5, blur: 8 } } }), /out of range/);
  assert.throws(() => model.applyOperation(base, { type: 'update', id: 'a', patch: { glow: { color: '#00ff00', opacity: 0.5, blur: 65 } } }), /out of range/);
  assert.throws(() => model.applyOperation(base, { type: 'update', id: 'a', patch: { glow: { color: '#00ff00', opacity: 0.5, blur: 8, offsetX: 4 } } }), /unsupported fields/);

  const withAdj = model.applyOperation(base, { type: 'add', layer: { id: 'adj', type: 'adjustment', scope: 'stack', exposure: 0.5 } });
  assert.throws(() => model.applyOperation(withAdj, { type: 'update', id: 'adj', patch: { blendMode: 'multiply' } }), /Adjustment layers cannot use blend modes/);
  assert.throws(() => model.applyOperation(withAdj, { type: 'update', id: 'adj', patch: { glow: { color: '#ffffff', opacity: 0.5, blur: 8 } } }), /Adjustment layers cannot have glow/);

  let grouped = model.applyOperation(base, { type: 'add', layer: { id: 'b', type: 'rect', x: 80, y: 10, w: 40, h: 40, fill: '#0000ff' } });
  grouped = model.applyOperation(grouped, { type: 'group', id: 'grp', ids: ['a', 'b'] });
  const grpBlend = model.applyOperation(grouped, { type: 'update', id: 'grp', patch: { blendMode: 'screen' } });
  assert.throws(() => model.applyOperation(grpBlend, { type: 'ungroup', id: 'grp' }), /blend mode to normal/);
  const grpGlow = model.applyOperation(grouped, { type: 'update', id: 'grp', patch: { glow: { color: '#38bdf8', opacity: 0.8, blur: 10 } } });
  assert.throws(() => model.applyOperation(grpGlow, { type: 'ungroup', id: 'grp' }), /Remove the group glow/);

  let many = model.createProject({ width: 100, height: 100 });
  for (let i = 0; i < 16; i++) {
    many = model.applyOperation(many, { type: 'add', layer: { id: `g${i}`, type: 'rect', x: 0, y: 0, w: 10, h: 10, glow: { color: '#ffffff', opacity: 0.5, blur: 2 } } });
  }
  assert.throws(() => model.applyOperation(many, { type: 'add', layer: { id: 'g16', type: 'rect', x: 0, y: 0, w: 10, h: 10, glow: { color: '#ffffff', opacity: 0.5, blur: 2 } } }), /pixel budget/);
});

test('group transforms scale outer glow blur and expand groupFrame bounds', () => {
  let doc = model.createProject({ width: 400, height: 400 });
  doc = model.applyOperation(doc, { type: 'add', layer: { id: 'one', type: 'rect', x: 50, y: 50, w: 40, h: 40, glow: { color: '#38bdf8', opacity: 0.8, blur: 10 } } });
  doc = model.applyOperation(doc, { type: 'add', layer: { id: 'two', type: 'rect', x: 110, y: 50, w: 40, h: 40 } });
  const frame = groupGeom.groupFrame(doc.layers);
  assert.equal(frame.x, 20, 'groupFrame expands left by 3 * glow.blur');
  assert.equal(frame.y, 20, 'groupFrame expands top by 3 * glow.blur');
  doc = model.applyOperation(doc, { type: 'group', id: 'g', ids: ['one', 'two'] });
  const grp = doc.layers.find(item => item.id === 'g');
  doc = model.applyOperation(doc, { type: 'update', id: 'g', patch: { w: grp.w * 2, h: grp.h * 2 } });
  doc = model.applyOperation(doc, { type: 'ungroup', id: 'g' });
  assert.equal(doc.layers.find(item => item.id === 'one').glow.blur, 20);
});

test('Format inspector adapter edits blendMode, shadow and outer glow with undo/redo and lock checks', () => {
  const { state } = stateMod;
  state.project = state.history.commit(model.applyOperation(state.project, {
    type: 'add', layer: { id: 'panel', type: 'rect', name: 'Panel', x: 30, y: 30, w: 120, h: 80, fill: '#80c0ff' },
  }));
  state.selected = 'panel';

  const initialProps = adapter.createLayerProperties();
  assert.equal(initialProps.find(f => f.key === 'blendMode').value, 'normal');
  assert.equal(initialProps.find(f => f.key === 'glowEnabled').value, false);

  adapter.applyLayerProperty('blendMode', 'multiply', adapterContext());
  adapter.applyLayerProperty('glowEnabled', true, adapterContext());
  adapter.applyLayerProperty('glowColor', '#22d3ee', adapterContext());
  adapter.applyLayerProperty('glowOpacity', 80, adapterContext());
  adapter.applyLayerProperty('glowBlur', 20, adapterContext());

  const edited = state.project.layers[0];
  assert.equal(edited.blendMode, 'multiply');
  assert.deepEqual(edited.glow, { color: '#22d3ee', opacity: 0.8, blur: 20 });

  const snap = contextMod.editorSnapshot();
  assert.equal(snap.fields.blendMode, 'multiply');
  assert.deepEqual(snap.fields.glow, { color: '#22d3ee', opacity: 0.8, blur: 20 });

  adapter.applyLayerProperty('glowEnabled', false, adapterContext());
  adapter.applyLayerProperty('blendMode', 'normal', adapterContext());
  assert.equal(state.project.layers[0].glow, undefined);
  assert.equal(state.project.layers[0].blendMode, undefined);
  assert.equal(state.history.undo().layers[0].blendMode, 'multiply');

  state.project = model.applyOperation(state.project, { type: 'update', id: 'panel', patch: { locked: true } });
  assert.throws(() => adapter.applyLayerProperty('blendMode', 'screen', adapterContext()), /cannot be changed/);
});

test('concierge applyAgentOperations and SVG export support blendMode, shadow and outer glow', () => {
  const base = agent.applyAgentOperations(agent.blankProject({ title: 'Effects', width: 320, height: 200, background: '#ff8040' }), [
    { type: 'add', layer: { id: 'box', type: 'rect', x: 40, y: 40, w: 120, h: 100, fill: '#80c0ff' } },
  ]);
  const styled = agent.applyAgentOperations(base, [
    { type: 'update', id: 'box', patch: { blendMode: 'multiply', shadow: { color: 'black', opacity: 0.5, blur: 8, offsetX: 6, offsetY: 6 }, glow: { color: 'cyan', opacity: 0.75, blur: 12 } } },
  ]);
  assert.equal(styled.version, 4);
  assert.equal(styled.layers[0].blendMode, 'multiply');
  assert.deepEqual(styled.layers[0].glow, { color: '#00ffff', opacity: 0.75, blur: 12 });
  assert.deepEqual(styled.layers[0].shadow, { color: '#000000', opacity: 0.5, blur: 8, offsetX: 6, offsetY: 6 });

  const xml = svg.exportVectorSvg(styled);
  assert.match(xml, /style="mix-blend-mode:multiply"/);
  assert.match(xml, /<feDropShadow dx="6" dy="6" stdDeviation="4" flood-color="#000000" flood-opacity="0.5"\/>/);
  assert.match(xml, /<feDropShadow dx="0" dy="0" stdDeviation="6" flood-color="#00ffff" flood-opacity="0.75"\/>/);

  const cleared = agent.applyAgentOperations(styled, [
    { type: 'update', id: 'box', patch: { blendMode: 'normal', shadow: null, glow: null } },
  ]);
  assert.equal('blendMode' in cleared.layers[0], false);
  assert.equal('shadow' in cleared.layers[0], false);
  assert.equal('glow' in cleared.layers[0], false);
  const manifestVersion = /^version:\s*([0-9]+\.[0-9]+\.[0-9]+)$/m.exec(fs.readFileSync(path.join(__dirname, '..', 'oshal-app.yaml'), 'utf8'))?.[1];
  assert.equal(agent.editingContract().sourceVersion, manifestVersion);
  assert.ok(agent.operationSchema.properties.layer.properties.blendMode.enum.includes('multiply'));
});
