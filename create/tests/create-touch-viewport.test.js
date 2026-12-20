'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const PKG = path.resolve(__dirname, '..');

async function loadTouchViewport() {
  return import(pathToFileURL(path.join(PKG, 'tools/editor/touch-viewport.mjs')).href);
}

test('clampZoomScale, computeFitScale, twoPointerMetrics, and formatZoomPercent behave deterministically', async () => {
  const tv = await loadTouchViewport();
  assert.equal(tv.clampZoomScale(0.01), tv.MIN_TOUCH_ZOOM);
  assert.equal(tv.clampZoomScale(25), tv.MAX_TOUCH_ZOOM);
  assert.equal(tv.clampZoomScale(NaN), 1);
  assert.equal(tv.clampZoomScale(1.5), 1.5);

  const fit = tv.computeFitScale(412, 500, 1200, 800, false);
  assert.ok(Math.abs(fit - (412 - 60) / 1200) < 1e-6);
  const fitRulers = tv.computeFitScale(412, 500, 1200, 800, true);
  assert.ok(fitRulers < fit);

  const m = tv.twoPointerMetrics({ x: 100, y: 200 }, { x: 200, y: 200 });
  assert.equal(m.centerX, 150);
  assert.equal(m.centerY, 200);
  assert.equal(m.distance, 100);
  assert.equal(tv.formatZoomPercent(1.454), '145%');
  assert.equal(tv.shouldCancelSinglePointerGesture(1), false);
  assert.equal(tv.shouldCancelSinglePointerGesture(2), true);
});

test('computePinchPanFrame zooms around the pinch midpoint and pans without drift', async () => {
  const tv = await loadTouchViewport();
  const start = {
    scale: 1, scrollLeft: 100, scrollTop: 50,
    viewportLeft: 0, viewportTop: 0, centerX: 200, centerY: 150, distance: 100,
  };
  // 2x pinch-out keeping midpoint stationary: anchor (300, 200) -> scaled (600, 400) -> scroll (400, 250)
  const zoomed = tv.computePinchPanFrame(start, { centerX: 200, centerY: 150, distance: 200 });
  assert.equal(zoomed.scale, 2);
  assert.equal(zoomed.scrollLeft, 400);
  assert.equal(zoomed.scrollTop, 250);

  // Pure two-finger pan (same distance 100, fingers move right +40 and down +30 -> scroll decreases by 40 and 30)
  const panned = tv.computePinchPanFrame(start, { centerX: 240, centerY: 180, distance: 100 });
  assert.equal(panned.scale, 1);
  assert.equal(panned.scrollLeft, 60);
  assert.equal(panned.scrollTop, 20);

  // Wheel zoom-in increases scale and adjusts scroll around cursor
  const wheeled = tv.computeWheelZoomFrame({
    scale: 1, scrollLeft: 100, scrollTop: 100, viewportLeft: 0, viewportTop: 0,
  }, 200, 200, -120);
  assert.ok(wheeled.scale > 1.25 && wheeled.scale < 1.45);
  assert.ok(wheeled.scrollLeft > 100);
  assert.ok(wheeled.scrollTop > 100);
});

test('touch-viewport.mjs is served by create-routes.ts/.js, renderer-fixture.mjs, and styled for touch-action:none', () => {
  for (const rel of ['src-routes/create-routes.ts', 'routes/create-routes.js', 'tests/editor/renderer-fixture.mjs']) {
    const src = fs.readFileSync(path.join(PKG, rel), 'utf8');
    assert.match(src, /touch-viewport\.mjs/, `${rel} must include touch-viewport.mjs`);
  }
  const css = fs.readFileSync(path.join(PKG, 'tools/editor/editor.css'), 'utf8');
  assert.match(css, /\.canvas-viewport\{[^}]*touch-action:none/, 'canvas-viewport sets touch-action:none');
  assert.match(css, /\.canvas-viewport\{[^}]*overscroll-behavior:contain/, 'canvas-viewport contains overscroll');
});
