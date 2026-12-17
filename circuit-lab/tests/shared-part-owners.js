'use strict';
const fs = require('node:fs');
const path = require('node:path');

/**
 * @description The rows a catalog file DECLARES, before any owner is resolved.
 * @param {string} file Path to catalog/drivers.json.
 * @returns {object[]} The raw declared rows.
 */
function declaredDrivers(file) {
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!Array.isArray(raw.drivers)) throw new Error(`${file} declares no drivers list`);
  return raw.drivers;
}

/**
 * @description The shared rows in a catalog file whose owner package is NOT installed beside it —
 * exactly the rows the loader will withhold, worked out from the declaration and the filesystem
 * rather than from the loader's own answer, so a suite comparing the two is comparing two things.
 * @param {string} file Path to catalog/drivers.json.
 * @param {string} [packagesRoot] Where packages sit side by side; defaults to the package's parent.
 * @returns {Array<{ id: string, type: string, owner: string, file: string }>} The withheld rows.
 */
function missingSharedOwners(file, packagesRoot) {
  const root = packagesRoot ?? path.resolve(path.dirname(file), '..', '..');
  return declaredDrivers(file)
    .filter((row) => row && typeof row === 'object' && row.sharedPart && typeof row.sharedPart === 'object')
    .filter((row) => !fs.existsSync(path.join(root, String(row.sharedPart.owner), ...String(row.sharedPart.file).split('/'))))
    .map((row) => ({ id: row.id, type: row.type, owner: row.sharedPart.owner, file: row.sharedPart.file }));
}

module.exports = { declaredDrivers, missingSharedOwners };
