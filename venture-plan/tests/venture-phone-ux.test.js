'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '..', 'tools', 'venture.html'), 'utf8');

test('phone media query enforces 44px touch targets on buttons and form inputs', () => {
  const start = html.indexOf('@media (max-width: 640px)');
  assert.ok(start >= 0, 'phone media query exists in venture.html');
  const block = html.slice(start, start + 1400);
  assert.match(block, /button:not\(\.link\):not\(\.figref\):not\(\.tile\),\s*\.btn\s*\{\s*min-height:\s*44px;/);
  assert.match(block, /input\[type=text\][^{]*\{\s*min-height:\s*44px;/);
});
