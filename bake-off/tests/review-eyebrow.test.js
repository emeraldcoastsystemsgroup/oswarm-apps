'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const PKG = path.resolve(__dirname, '..');
const ROOM_FOR_SUITE = { 'ai-engineering': 'Engineering' };

test('the Review eyebrow names the room of the manifest suite', () => {
  const suite = (fs.readFileSync(path.join(PKG, 'oshal-app.yaml'), 'utf8').match(/^suite:\s*([a-z-]+)/m) || [])[1];
  const room = ROOM_FOR_SUITE[suite];
  assert.ok(room, `no room label known for suite ${suite}`);
  const html = fs.readFileSync(path.join(PKG, 'tools', 'review.html'), 'utf8');
  const eyebrows = [...html.matchAll(/<div class="eyebrow">([^<]*)<\/div>/g)].map((m) => m[1]);
  assert.deepEqual(eyebrows, [room]);
  assert.match(html, new RegExp(`var KICKER = '${room} · AI Bake-Off'`));
  assert.doesNotMatch(html, /Learning and recreation/);
});
