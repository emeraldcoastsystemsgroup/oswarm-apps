'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const PAGE = fs.readFileSync(path.join(__dirname, '..', 'tools', 'drone-ops.html'), 'utf8');
/** The page without its comments: what a person can see or the script can show. */
const VISIBLE = PAGE.replace(/<!--[\s\S]*?-->/g, '');

test('the Fleet hint names no retired npm script or swarm secret', () => {
  assert.doesNotMatch(VISIBLE, /npm run/);
  assert.doesNotMatch(VISIBLE, /drone:node/);
  assert.doesNotMatch(VISIBLE, /swarm secret/i);
});

test('with no drone the canvas says once that a drone node or flight simulator must be registered with this installation', () => {
  // UX audit 2026-11-06: the one empty state lives on the canvas; the Fleet card no longer repeats it.
  assert.match(VISIBLE, /<strong>No drone connected<\/strong><p id="canvasEmptyText">Flight and planning start when a drone node or flight simulator is registered with this installation\.<\/p>/);
  assert.doesNotMatch(VISIBLE, /none can be added here/);
});
