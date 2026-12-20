import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { plantWatering } from './plant-watering.fixture.mjs';
import { renderHeldPackage, verifyHeldPackage } from './render.mjs';

const root = mkdtempSync(path.join(os.tmpdir(), 'private-date-log-fixture-'));
after(() => rmSync(root, { recursive: true, force: true }));
const output = path.join(root, 'held');
const receipt = renderHeldPackage(plantWatering, output);

test('the same closed spec renders identical held bytes and verifies every file', () => {
  const again = renderHeldPackage({ ...plantWatering }, path.join(root, 'again'));
  assert.deepEqual(receipt, again);
  assert.equal(receipt.state, 'held');
  assert.equal(verifyHeldPackage(output).digest, receipt.digest);
  const manifest = readFileSync(path.join(output, 'oshal-app.yaml'), 'utf8');
  assert.match(manifest, /uses: \[app-dependencies, test-catalog, application-authorization, store.read, store.write\]/);
  assert.match(manifest, /scope: person/);
  assert.match(manifest, /auth: oidc/);
  assert.doesNotMatch(manifest, /requiresAuth: false|publish|install|connector\.read/);
  assert.equal(readdirSync(root).includes('installed'), false);
});

test('unreviewed spec fields, code, names and intervals fail before output creation', () => {
  for (const change of [
    { command: 'anything' }, { owner: 'someone' }, { source: 'anything' },
    { template: 'custom' }, { packageName: '../other' }, { packageName: 'kernel' },
    { displayName: '<script>' }, { defaultIntervalDays: 0 }, { defaultIntervalDays: 366 },
  ]) {
    const target = path.join(root, `refused-${readdirSync(root).length}`);
    assert.throws(() => renderHeldPackage({ ...plantWatering, ...change }, target));
    assert.equal(readdirSync(root).includes(path.basename(target)), false);
  }
  assert.throws(() => renderHeldPackage(plantWatering, output), /exists/);
});

test('a modified package or an extra file no longer matches its held identity', () => {
  const target = path.join(root, 'tampered');
  renderHeldPackage(plantWatering, target);
  writeFileSync(path.join(target, 'config.mjs'), 'export default {};\n');
  assert.throws(() => verifyHeldPackage(target), /match/);
  const extra = path.join(root, 'extra');
  renderHeldPackage(plantWatering, extra);
  writeFileSync(path.join(extra, 'extra.mjs'), 'export {};\n');
  assert.throws(() => verifyHeldPackage(extra), /match/);
  const forged = path.join(root, 'forged-approval');
  const claimed = renderHeldPackage(plantWatering, forged);
  writeFileSync(path.join(forged, 'held-proposal.json'), JSON.stringify({ ...claimed, state: 'approved' }));
  assert.throws(() => verifyHeldPackage(forged), /match/);
});

// Run the package's own shipped cases against its generated modules, without a provider or install.
await import(pathToFileURL(path.join(output, 'tests/journey.test.mjs')).href);
