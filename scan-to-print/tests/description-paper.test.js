'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const PKG = path.resolve(__dirname, '..');
const yaml = require(require.resolve('js-yaml', { paths: [path.resolve(PKG, '../scripts/toolchain')] }));
/** The Jarvis catalog's short description form (oshal-kernel crates/api/src/jarvis_context.rs SHORT_BLURB_CHARS). */
const SHORT_BLURB_CHARS = 80;

test('the catalog short form says Scan to Print is for 3D printers only and cannot print paper documents', () => {
  const manifest = yaml.load(fs.readFileSync(path.join(PKG, 'oshal-app.yaml'), 'utf8'));
  const flat = manifest.description.replace(/\s+/g, ' ').trim();
  const short = flat.slice(0, SHORT_BLURB_CHARS);
  assert.match(short, /^Scans and 3D-prints objects\. 3D printers only; it cannot print paper documents\./, 'what it does first, then the limit');
  const catalog = JSON.parse(fs.readFileSync(path.join(PKG, '..', 'marketplace.json'), 'utf8'));
  assert.equal(catalog.apps.find((a) => a.name === 'scan-to-print').description, flat, 'the store catalog carries the same description');
});
