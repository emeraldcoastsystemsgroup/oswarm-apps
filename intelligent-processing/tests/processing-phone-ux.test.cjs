'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '..', 'ui', 'index.html'), 'utf8');

test('phone media query enforces 44px touch targets on filter select, alert inputs and buttons', () => {
  assert.match(html, /@media \(max-width: 640px\) \{\s*select, input:not\(\[type="checkbox"\]\):not\(\[type="radio"\]\), button \{ min-height: 44px;/);
});
