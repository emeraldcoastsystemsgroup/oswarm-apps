'use strict';
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

let model, geom, hit, adapter, agent, svg, stateMod, contextMod;

async function loadModules() {
  if (model) return;
  globalThis.document = {
    getElementById: () => ({ textContent: '', hidden: true }),
    querySelector: () => null,
  };
  [model, geom, hit, adapter, agent, svg, stateMod, contextMod] = await Promise.all([
    import('../tools/editor/model.mjs'),
    import('../tools/editor/vector-geometry.mjs'),
    import('../tools/editor/hit-test.mjs'),
    import('../tools/editor/editor-foundation-adapter.mjs'),
    import('../tools/editor/agent-tools.mjs'),
    import('../tools/editor/vector-svg.mjs'),
    import('../tools/editor/editor-state.mjs'),
    import('../tools/editor/editor-context.mjs'),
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
  stateMod.openDocument(model.createProject({ name: 'Ready shapes unit', width: 400, height: 300 }));
});

test('all five ready-made shapes validate cleanly, upgrade to v4, serialize round-trip, and refuse invalid parameters', () => {
  for (const s of ['rounded-rectangle', 'line', 'arrow', 'polygon', 'star']) {
    assert.ok(model.SHAPES.includes(s), `SHAPES includes ${s}`);
  }
  let doc = model.createProject({ width: 400, height: 300 });
  doc = model.applyOperation(doc, { type: 'add', layer: { id: 'rr', type: 'rect', shape: 'rounded-rectangle', radius: 24, x: 10, y: 10, w: 100, h: 60, fill: '#3b82f6' } });
  doc = model.applyOperation(doc, { type: 'add', layer: { id: 'ln', type: 'rect', shape: 'line', x: 10, y: 90, w: 140, h: 24, fill: 'transparent', stroke: '#ef4444', strokeWidth: 4, cap: 'round' } });
  doc = model.applyOperation(doc, { type: 'add', layer: { id: 'ar', type: 'rect', shape: 'arrow', x: 160, y: 10, w: 120, h: 60, fill: '#10b981' } });
  doc = model.applyOperation(doc, { type: 'add', layer: { id: 'pg', type: 'rect', shape: 'polygon', sides: 7, x: 160, y: 90, w: 100, h: 100, fill: '#6366f1' } });
  doc = model.applyOperation(doc, { type: 'add', layer: { id: 'st', type: 'rect', shape: 'star', starPoints: 6, innerRadius: 0.4, x: 280, y: 90, w: 100, h: 100, fill: '#f59e0b' } });
  assert.equal(doc.version, 4);
  assert.deepEqual(model.parseProject(model.serializeProject(doc)), doc);

  assert.throws(() => model.applyOperation(doc, { type: 'update', id: 'pg', patch: { sides: 2 } }), /Polygon sides/);
  assert.throws(() => model.applyOperation(doc, { type: 'update', id: 'pg', patch: { sides: 25 } }), /Polygon sides/);
  assert.throws(() => model.applyOperation(doc, { type: 'update', id: 'pg', patch: { sides: 5.5 } }), /whole number/);
  assert.throws(() => model.applyOperation(doc, { type: 'update', id: 'st', patch: { starPoints: 2 } }), /Star points/);
  assert.throws(() => model.applyOperation(doc, { type: 'update', id: 'st', patch: { starPoints: 4.5 } }), /whole number/);
  assert.throws(() => model.applyOperation(doc, { type: 'update', id: 'st', patch: { innerRadius: 0.05 } }), /Star inner radius/);
  assert.throws(() => model.applyOperation(doc, { type: 'update', id: 'st', patch: { innerRadius: 0.95 } }), /Star inner radius/);
  assert.throws(() => model.applyOperation(doc, { type: 'update', id: 'ar', patch: { shape: 'spiral' } }), /Unsupported shape/);
});

test('shapeVertices and hitTest match exact arrow cutouts, concave star valleys, regular polygons and line segments', () => {
  // Arrow: (0,0)-(100,100) has shaft y in [30..70] on x in [0..60] and head tip at (100, 50).
  const arrowProj = model.applyOperation(model.createProject({ width: 200, height: 200 }), {
    type: 'add', layer: { id: 'ar', type: 'rect', shape: 'arrow', x: 0, y: 0, w: 100, h: 100, fill: '#10b981' },
  });
  assert.equal(geom.shapeVertices(arrowProj.layers[0]).length, 7);
  assert.equal(hit.hitTest(arrowProj, { x: 20, y: 50 })?.id, 'ar', 'inside arrow shaft');
  assert.equal(hit.hitTest(arrowProj, { x: 80, y: 50 })?.id, 'ar', 'inside arrow head');
  assert.equal(hit.hitTest(arrowProj, { x: 20, y: 10 }), null, 'misses upper cutout above arrow shaft');

  // Star: 5-pointed star (0,0)-(100,100), innerRadius 0.35 -> hits center & top apex, misses outer corner (5, 5).
  const starProj = model.applyOperation(model.createProject({ width: 200, height: 200 }), {
    type: 'add', layer: { id: 'st', type: 'rect', shape: 'star', starPoints: 5, innerRadius: 0.35, x: 0, y: 0, w: 100, h: 100, fill: '#f59e0b' },
  });
  const starVerts = geom.shapeVertices(starProj.layers[0]);
  assert.equal(starVerts.length, 10);
  assert.ok(Math.abs(starVerts[0].x - 50) < 1e-6 && Math.abs(starVerts[0].y) < 1e-6, 'top apex at (50, 0)');
  assert.equal(hit.hitTest(starProj, { x: 50, y: 50 })?.id, 'st', 'hits star center');
  assert.equal(hit.hitTest(starProj, { x: 50, y: 10 })?.id, 'st', 'hits top star spike');
  assert.equal(hit.hitTest(starProj, { x: 5, y: 5 }), null, 'misses outside star bounding corner');

  // Polygon: 6-sided hexagon -> hits center, misses extreme corner.
  const polyProj = model.applyOperation(model.createProject({ width: 200, height: 200 }), {
    type: 'add', layer: { id: 'pg', type: 'rect', shape: 'polygon', sides: 6, x: 0, y: 0, w: 100, h: 100, fill: '#6366f1' },
  });
  assert.equal(geom.shapeVertices(polyProj.layers[0]).length, 6);
  assert.equal(hit.hitTest(polyProj, { x: 50, y: 50 })?.id, 'pg');
  assert.equal(hit.hitTest(polyProj, { x: 2, y: 2 }), null);

  // Line: horizontal segment y = 50 across x in [0..100] -> hits centerline, misses y = 10 and y = 90.
  const lineProj = model.applyOperation(model.createProject({ width: 200, height: 200 }), {
    type: 'add', layer: { id: 'ln', type: 'rect', shape: 'line', x: 0, y: 0, w: 100, h: 100, fill: 'transparent', stroke: '#ef4444', strokeWidth: 4 },
  });
  assert.equal(hit.hitTest(lineProj, { x: 50, y: 50 })?.id, 'ln', 'hits line centerline');
  assert.equal(hit.hitTest(lineProj, { x: 50, y: 10 }), null, 'misses well above line');
});

test('Format inspector adapter, read-only context, concierge apply-edits and SVG export support all ready-made shapes', () => {
  const { state } = stateMod;
  state.project = state.history.commit(model.applyOperation(state.project, {
    type: 'add', layer: { id: 'sh', type: 'rect', name: 'Shape', shape: 'polygon', sides: 6, x: 20, y: 20, w: 100, h: 100, fill: '#7c3aed' },
  }));
  state.selected = 'sh';

  const polyProps = adapter.createLayerProperties();
  assert.equal(polyProps.find(f => f.key === 'shape').options.length, 9);
  assert.equal(polyProps.find(f => f.key === 'sides').value, 6);
  adapter.applyLayerProperty('sides', 8, adapterContext());
  assert.equal(state.project.layers[0].sides, 8);
  assert.equal(contextMod.editorSnapshot().fields.sides, 8);

  adapter.applyLayerProperty('shape', 'star', adapterContext());
  const starProps = adapter.createLayerProperties();
  assert.equal(starProps.find(f => f.key === 'starPoints').value, 5);
  assert.equal(starProps.find(f => f.key === 'innerRadius').value, 45);
  adapter.applyLayerProperty('starPoints', 7, adapterContext());
  adapter.applyLayerProperty('innerRadius', 35, adapterContext());
  assert.equal(state.project.layers[0].starPoints, 7);
  assert.equal(state.project.layers[0].innerRadius, 0.35);
  assert.equal(contextMod.editorSnapshot().fields.starPoints, 7);
  assert.equal(contextMod.editorSnapshot().fields.innerRadius, 0.35);

  // Switching to line automatically assigns a visible stroke when strokeWidth was 0.
  adapter.applyLayerProperty('shape', 'line', adapterContext());
  assert.equal(state.project.layers[0].shape, 'line');
  assert.equal(state.project.layers[0].strokeWidth, 4);
  assert.equal(state.history.undo().layers[0].shape, 'star');

  // Concierge applyAgentOperations + SVG export across all five shapes.
  const built = agent.applyAgentOperations(agent.blankProject({ title: 'Shapes SVG', width: 400, height: 300, background: 'white' }), [
    { type: 'add', layer: { id: 'rr', type: 'rect', shape: 'rounded-rectangle', radius: 20, x: 10, y: 10, w: 80, h: 60, fill: 'blue' } },
    { type: 'add', layer: { id: 'ln', type: 'rect', shape: 'line', x: 10, y: 100, w: 100, h: 20, fill: 'transparent', stroke: 'red', strokeWidth: 4 } },
    { type: 'add', layer: { id: 'ar', type: 'rect', shape: 'arrow', x: 120, y: 10, w: 100, h: 60, fill: 'green' } },
    { type: 'add', layer: { id: 'pg', type: 'rect', shape: 'polygon', sides: 6, x: 120, y: 100, w: 80, h: 80, fill: 'purple' } },
    { type: 'add', layer: { id: 'st', type: 'rect', shape: 'star', starPoints: 5, innerRadius: 0.45, x: 240, y: 100, w: 80, h: 80, fill: 'gold' } },
  ]);
  const xml = svg.exportVectorSvg(built);
  assert.match(xml, /<rect[^>]+rx="20"/, 'SVG exports rounded-rectangle rx');
  assert.match(xml, /<line[^>]+fill="none"[^>]+x1="0" y1="10" x2="100" y2="10"\/>/, 'SVG exports horizontal line');
  assert.equal((xml.match(/<polygon /g) || []).length, 3, 'SVG exports arrow, polygon and star polygons');

  const manifestVersion = /^version:\s*([0-9]+\.[0-9]+\.[0-9]+)$/m.exec(fs.readFileSync(path.join(__dirname, '..', 'oshal-app.yaml'), 'utf8'))?.[1];
  assert.equal(agent.editingContract().sourceVersion, manifestVersion);
  assert.match(agent.editingContract().conventions.shapes, /rounded-rectangle.*line.*arrow.*polygon.*star/);
  assert.ok(agent.operationSchema.properties.layer.properties.shape.enum.includes('star'));
});
