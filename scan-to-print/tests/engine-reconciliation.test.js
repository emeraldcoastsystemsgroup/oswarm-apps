/**
 *
 * Dependency-free `node --test` suite (the store-CI contract: plain node, no install).
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const e = require(path.resolve(__dirname, '..', 'routes', 'engine', 'index.js'));

function rect(w, h, uMm, vMm, ppm) {
  return e.maskFromPredicate(w, h, (x, y) => Math.abs(x - w / 2) < (uMm * ppm) / 2 && Math.abs(y - h / 2) < (vMm * ppm) / 2);
}

function boxSilhouettes(ppm = 2) {
  return [
    { view: 'front', mask: rect(200, 200, 60, 30, ppm) },
    { view: 'top', mask: rect(200, 200, 60, 40, ppm) },
    { view: 'right', mask: rect(200, 200, 40, 30, ppm) },
  ];
}

test('B3 / CAD-07: consistent 60x40x30 views reconcile within voxel tolerance with requiresReview false', () => {
  for (const smoothIterations of [0, 2]) {
    const res = e.reconstructFromSilhouettes(
      boxSilhouettes(),
      [{ axis: 'x', mm: 60 }, { axis: 'y', mm: 40 }, { axis: 'z', mm: 30 }],
      { resolution: 96, smoothIterations, partName: 'Consistent block', generatedAt: '2026-12-19T00:00:00.000Z' },
    );
    const rec = res.report.reconciliation;
    assert.ok(rec, 'report carries reconciliation');
    assert.equal(rec.requiresReview, false, `smoothIterations=${smoothIterations}: ${rec.summary}`);
    assert.equal(rec.manufacturingAccuracyClaimed, false);
    assert.deepEqual(rec.requestedMm, { x: 60, y: 40, z: 30 });
    assert.deepEqual(rec.conflictingViews, []);
    for (const axis of rec.axes) assert.equal(axis.mismatch, false, `${axis.axis}: delta=${axis.deltaMm}`);
    const artifacts = e.exportArtifacts(res, 'STP-OK');
    const parsed = e.fromStl(artifacts.stl);
    const stlBounds = e.meshBounds(parsed);
    assert.ok(Math.abs((stlBounds.max.x - stlBounds.min.x) - rec.actualMeshMm.x) <= 0.01);
    assert.ok(!artifacts.svg.includes('REVIEW REQUIRED'));
    assert.ok(artifacts.svg.includes('Actual mesh:'));
  }
});

test('B3 / CAD-07: contradictory 60x40x30 views with entered 80x40x30 dimensions expose ~70mm actual mesh, retain warnings and require review', () => {
  const res = e.reconstructFromSilhouettes(
    boxSilhouettes(),
    [{ axis: 'x', mm: 80 }, { axis: 'y', mm: 40 }, { axis: 'z', mm: 30 }],
    { resolution: 96, smoothIterations: 0, partName: 'Contradictory block', generatedAt: '2026-12-19T00:00:00.000Z' },
  );
  const rec = res.report.reconciliation;
  assert.equal(rec.requiresReview, true);
  assert.equal(rec.manufacturingAccuracyClaimed, false);
  assert.deepEqual(rec.requestedMm, { x: 80, y: 40, z: 30 });
  assert.deepEqual(rec.nominalMm, { x: 80, y: 40, z: 30 });
  assert.ok(rec.actualMeshMm.x >= 68 && rec.actualMeshMm.x <= 72, `expected ~70mm X mesh, got ${rec.actualMeshMm.x}`);
  assert.ok(Math.abs(rec.actualMeshMm.y - 40) <= 2 * res.report.voxelMm);
  assert.ok(Math.abs(rec.actualMeshMm.z - 30) <= 2 * res.report.voxelMm);

  const xRow = rec.axes.find((a) => a.axis === 'x');
  assert.equal(xRow.mismatch, true);
  assert.ok(xRow.deltaMm <= -8, `expected ~-10mm X delta, got ${xRow.deltaMm}`);
  assert.ok(xRow.deltaPct >= 10, `expected >=10% X discrepancy, got ${xRow.deltaPct}`);
  assert.deepEqual([...rec.conflictingViews].sort(), ['front', 'top']);
  assert.ok(res.report.warnings.some((w) => /front/i.test(w) && /%/.test(w)), 'retains front proportion warning');
  assert.ok(res.report.warnings.some((w) => /top/i.test(w) && /%/.test(w)), 'retains top proportion warning');
  assert.match(rec.summary, /Review required/);
  assert.match(rec.summary, /Not a manufacturing accuracy claim/i);

  const artifacts = e.exportArtifacts(res, 'STP-CONFLICT');
  const parsed = e.fromStl(artifacts.stl);
  const stlBounds = e.meshBounds(parsed);
  assert.ok(Math.abs((stlBounds.max.x - stlBounds.min.x) - rec.actualMeshMm.x) <= 0.01, 'STL X extent matches reconciliation.actualMeshMm.x');
  assert.ok(artifacts.svg.includes('REVIEW REQUIRED — REQUESTED VS ACTUAL MESH MISMATCH (NOT A MANUFACTURING ACCURACY CLAIM)'));
  assert.match(artifacts.svg, /mesh \(req 80\.0\)/, 'SVG X dimension distinguishes actual mesh from requested 80.0');
  assert.match(artifacts.svg, /Actual mesh: X /, 'SVG notes state actual mesh bounds');
  assert.match(artifacts.svg, /REVIEW REQUIRED \(not a manufacturing accuracy claim\)/);
});

test('B3 / CAD-07: point-cloud lane populates reconciliation without claiming manufacturing accuracy', () => {
  const pts = [];
  for (let a = 0; a <= 40; a += 2) for (let b = 0; b <= 30; b += 2) pts.push([a - 20, b - 15, 0], [a - 20, b - 15, 20]);
  for (let a = 0; a <= 40; a += 2) for (let c = 0; c <= 20; c += 2) pts.push([a - 20, -15, c], [a - 20, 15, c]);
  for (let b = 0; b <= 30; b += 2) for (let c = 0; c <= 20; c += 2) pts.push([-20, b - 15, c], [20, b - 15, c]);
  const ply = `ply\nformat ascii 1.0\nelement vertex ${pts.length}\nproperty float x\nproperty float y\nproperty float z\nend_header\n${pts.map((p) => p.join(' ')).join('\n')}\n`;
  const cloud = e.parsePly(new TextEncoder().encode(ply), { unitScale: 1, up: 'z' });
  const vox = e.voxelizePointCloud(cloud, { voxelMm: 2 });
  e.fillSolidFromSurface(vox.grid, 1);
  const res = e.finishFromGrid(vox.grid, vox.sizeMm, {
    lane: 'pointcloud', viewsUsed: [], sources: { x: 'known', y: 'known', z: 'known' }, warnings: [], method: 'Point cloud',
  }, { smoothIterations: 0 });
  assert.deepEqual(res.report.reconciliation.requestedMm, { x: null, y: null, z: null });
  assert.equal(res.report.reconciliation.manufacturingAccuracyClaimed, false);
  assert.equal(res.report.reconciliation.requiresReview, false);
  assert.ok(res.report.reconciliation.actualMeshMm.x > 35);
});

test('B3 / CAD-07: surface renders reconciliation table and holds Send to printer until review is acknowledged', () => {
  const html = fs.readFileSync(path.join(__dirname, '../tools/scan-to-print.html'), 'utf8');
  const js = fs.readFileSync(path.join(__dirname, '../tools/scan-to-print.js'), 'utf8');
  assert.match(html, /id="print-review-note"/);
  assert.match(html, /id="export-review-note"/);
  assert.match(html, /\.reconcile-table/);

  const seam = "document.addEventListener('DOMContentLoaded', boot);";
  const byId = new Map();
  function makeNode(tag) {
    const n = {
      tag: tag || 'div', hidden: true, disabled: false, checked: false, value: '', textContent: '', className: '',
      children: [], attrs: {}, listeners: {}, style: {}, dataset: {},
      classList: { add() {}, remove() {}, toggle() {} },
      setAttribute(k, v) { this.attrs[k] = v; if (k === 'id') byId.set(v, this); },
      removeAttribute(k) { delete this.attrs[k]; },
      addEventListener(k, fn) { this.listeners[k] = fn; },
      appendChild(c) { this.children.push(c); return c; },
      replaceChildren(...cs) { this.children = cs; },
    };
    return n;
  }
  const get = (id) => { if (!byId.has(id)) byId.set(id, makeNode('div')); return byId.get(id); };
  const ctx = vm.createContext({
    document: { getElementById: get, createElement: makeNode, createTextNode: (t) => ({ textContent: t }), querySelectorAll: () => [] },
    window: { location: { assign() {} }, addEventListener() {} }, location: { search: '' }, URLSearchParams,
    sessionStorage: { setItem() {}, getItem: () => null, removeItem() {} },
    setTimeout: () => 1, clearTimeout() {},
    fetch: async () => ({ ok: true, status: 200, text: async () => '{}' }),
  });
  vm.runInContext(js.replace(seam, 'globalThis.surface = { state, renderReport, renderPrint, reviewBlocked, syncReviewGate };'), ctx);

  const built = e.reconstructFromSilhouettes(
    boxSilhouettes(),
    [{ axis: 'x', mm: 80 }, { axis: 'y', mm: 40 }, { axis: 'z', mm: 30 }],
    { resolution: 48, smoothIterations: 0 },
  );
  ctx.surface.state.job = { job_id: 'j1', title: 'Conflict', state: 'reconstructed', source_kind: 'photos', updated_at: '2026-12-19T00:00:00Z', report: built.report };
  ctx.surface.state.detail = { job: ctx.surface.state.job, images: [], artifacts: { stl: true, svg: true } };
  ctx.surface.renderReport(built.report, { stl: true, svg: true });
  assert.equal(ctx.surface.reviewBlocked(), true);
  assert.equal(get('send').disabled, true, 'Send to printer disabled before review acknowledgement');
  assert.equal(get('print-review-note').hidden, false);
  const ack = byId.get('reconciliation-ack');
  assert.ok(ack, 'reconciliation-ack checkbox rendered');
  ack.checked = true;
  ack.listeners.change();
  assert.equal(ctx.surface.reviewBlocked(), false);
  assert.equal(get('send').disabled, false, 'Send to printer enabled after review acknowledgement');
  assert.equal(get('print-review-note').hidden, true);
});
