'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '..', 'tools', 'sat-ops.html'), 'utf8');

test('the diagnostic brief panel lives in the right pane, in theme colours, never floating', () => {
  const css = /\.handoff-dock\{([^}]*)\}/.exec(html)[1];
  assert.match(css, /position:static/);
  assert.doesNotMatch(css, /position:fixed/);
  assert.doesNotMatch(html, /background:#142034/);
  assert.match(css, /background:var\(--panel\);color:var\(--text\)/);
  assert.match(html, /var r = document\.getElementById\('right'\), d = document\.getElementById\('evidenceReview'\); if \(r && d\) r\.appendChild\(d\);/);
});

test('the globe and catalog controls are 44px on touch and phone widths', () => {
  assert.match(html, /@media \(pointer: coarse\), \(max-width: 760px\) \{\s*#btnAutoRot, #btnFrame, #catAdd, \.sat-row \.remove \{ min-height: 44px; min-width: 44px;/);
});

test('named once: no visible "Sat Ops — Fleet Plane" title, the SIM FLEET badge stays', () => {
  assert.doesNotMatch(html, /<h1>🛰 Sat Ops — Fleet Plane<\/h1>/);
  assert.match(html, /<h1 class="sr-only">Sat Ops<\/h1>/);
  assert.match(html, /<span class="sim-badge">SIM FLEET/);
});

test('header Help and 3D viewport buttons meet 44x44px touch targets on narrow viewports', () => {
  assert.match(html, /header #btnHelp \{ min-height: 44px; min-width: 44px;/);
  assert.match(html, /#view3dCtl button \{ min-height: 44px; min-width: 44px;/);
});
