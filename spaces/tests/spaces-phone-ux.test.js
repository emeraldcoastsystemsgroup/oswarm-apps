'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '..', 'tools', 'spaces.html'), 'utf8');

test('phone media query enforces 44px touch targets on scan inputs and action buttons', () => {
  const start = html.indexOf('@media (max-width: 720px)');
  assert.ok(start >= 0, 'phone media query exists in spaces.html');
  const block = html.slice(start, start + 900);
  assert.match(block, /input\[type=text\], input\[type=file\], select \{ min-height: 44px;/);
  assert.match(block, /button, button\.ghost \{ min-height: 44px;/);
});
