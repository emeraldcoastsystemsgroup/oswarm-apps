import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  FONT_CATALOG,
  MAX_FONT_BYTES,
  normalizeFontFamilyName,
  validateUploadedFontBytes,
  formatCanvasFontFamily,
} from '../tools/editor/font-library.mjs';
import { editingContract } from '../tools/editor/agent-tools.mjs';

const pkgRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = resolve(pkgRoot, '..');
const toolchainRequire = createRequire(resolve(repoRoot, 'scripts/toolchain/package.json'));
const yaml = toolchainRequire('js-yaml');

function minimalHeader(magicBytes, numTables = 1) {
  const buf = Buffer.alloc(12 + numTables * 16);
  Buffer.from(magicBytes).copy(buf, 0);
  buf.writeUInt16BE(numTables, 4);
  return buf;
}

test('FONT_CATALOG exposes 24 curated faces across all five typographic categories', () => {
  assert.equal(FONT_CATALOG.length, 24);
  const categories = new Set(FONT_CATALOG.map(f => f.category));
  for (const cat of ['sans', 'serif', 'display', 'handwriting', 'mono']) {
    assert.ok(categories.has(cat), `category ${cat} is represented`);
  }
  const unique = new Set(FONT_CATALOG.map(f => f.family.toLowerCase()));
  assert.equal(unique.size, FONT_CATALOG.length, 'every built-in family name is unique');
});

test('normalizeFontFamilyName accepts clean names and refuses injection, generic families, and oversized strings', () => {
  assert.equal(normalizeFontFamilyName('  Acme   Display-2  '), 'Acme Display-2');
  assert.equal(normalizeFontFamilyName('Wave27_Block'), 'Wave27_Block');
  for (const bad of ['', '   ', 'sans-serif', 'SERIF', 'monospace', 'Acme;color:red', 'Font"Quote', "Font'Tick", 'Bad(Url)', 'x'.repeat(61)]) {
    assert.throws(() => normalizeFontFamilyName(bad), TypeError, `refuses ${JSON.stringify(bad)}`);
  }
});

test('validateUploadedFontBytes accepts TTF, OTF, WOFF, WOFF2 and refuses fake, corrupt, or oversized files', () => {
  assert.deepEqual(validateUploadedFontBytes(minimalHeader([0x00, 0x01, 0x00, 0x00], 1)), { format: 'ttf', mimeType: 'font/ttf', extension: 'ttf' });
  assert.deepEqual(validateUploadedFontBytes(minimalHeader(Buffer.from('true'), 1)), { format: 'ttf', mimeType: 'font/ttf', extension: 'ttf' });
  assert.deepEqual(validateUploadedFontBytes(minimalHeader(Buffer.from('OTTO'), 1)), { format: 'otf', mimeType: 'font/otf', extension: 'otf' });
  assert.deepEqual(validateUploadedFontBytes(Buffer.concat([Buffer.from('wOFF'), Buffer.alloc(24)])), { format: 'woff', mimeType: 'font/woff', extension: 'woff' });
  assert.deepEqual(validateUploadedFontBytes(Buffer.concat([Buffer.from('wOF2'), Buffer.alloc(24)])), { format: 'woff2', mimeType: 'font/woff2', extension: 'woff2' });

  assert.throws(() => validateUploadedFontBytes(Buffer.from('short')), /too short/);
  assert.throws(() => validateUploadedFontBytes(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')), /TrueType/);
  assert.throws(() => validateUploadedFontBytes(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(32)])), /TrueType/);
  const corruptSfnt = Buffer.alloc(20);
  corruptSfnt.writeUInt32BE(0x00010000, 0);
  corruptSfnt.writeUInt16BE(10, 4); // claims 10 tables = 172 bytes in a 20-byte buffer
  assert.throws(() => validateUploadedFontBytes(corruptSfnt), /corrupt SFNT/);
  assert.throws(() => validateUploadedFontBytes(Buffer.alloc(MAX_FONT_BYTES + 1)), /2 MiB/);
});

test('formatCanvasFontFamily quotes custom and multi-word names while keeping generic keywords unquoted', () => {
  assert.equal(formatCanvasFontFamily('sans-serif'), 'sans-serif');
  assert.equal(formatCanvasFontFamily('serif'), 'serif');
  assert.equal(formatCanvasFontFamily('monospace'), 'monospace');
  assert.equal(formatCanvasFontFamily('Wave27Block'), '"Wave27Block"');
  assert.equal(formatCanvasFontFamily('Helvetica Neue'), '"Helvetica Neue"');
  assert.equal(formatCanvasFontFamily('"Georgia", serif'), '"Georgia", serif');
});

test('migrations, manifest, authorization, persona, contract, and allowlist stay aligned for 1.20.31 CREATE-TOOL-CREATE-19', () => {
  const manifest = yaml.load(readFileSync(resolve(pkgRoot, 'oshal-app.yaml'), 'utf8'));
  const auth = yaml.load(readFileSync(resolve(pkgRoot, 'authorization.yaml'), 'utf8'));
  const persona = yaml.load(readFileSync(resolve(pkgRoot, 'personas/create-editor.yaml'), 'utf8'));
  const pgMig = readFileSync(resolve(pkgRoot, 'migrations/007-create-fonts.sql'), 'utf8');
  const nativeMig = readFileSync(resolve(pkgRoot, 'migrations/native/004-create-fonts.sql'), 'utf8');
  const routesJs = readFileSync(resolve(pkgRoot, 'routes/create-routes.js'), 'utf8');
  const html = readFileSync(resolve(pkgRoot, 'tools/create-editor.html'), 'utf8');

  assert.match(String(manifest.version), /^1\.20\.(?:3[1-9]|[4-9]\d|\d{3,})$/);
  assert.ok(manifest.migrations.includes('migrations/007-create-fonts.sql'));
  assert.ok(manifest.migrations.includes('migrations/native/004-create-fonts.sql'));
  assert.ok(manifest.nativeMigrations.some(m => m.id === 'migrations/007-create-fonts.sql' && m.native === 'skip'));

  for (const tbl of ['create_fonts', 'create_font_parts']) {
    assert.match(pgMig, new RegExp(`ALTER TABLE ${tbl} ENABLE ROW LEVEL SECURITY`));
    assert.match(pgMig, new RegExp(`ALTER TABLE ${tbl} FORCE ROW LEVEL SECURITY`));
    assert.match(nativeMig, new RegExp(`CREATE TABLE IF NOT EXISTS ${tbl}`));
  }
  assert.doesNotMatch(pgMig, /DEFAULT\s+'(FL|US|USD|America\/|UTC)'/i);

  const listTool = manifest.tools.find(t => t.name === 'create-list-fonts');
  assert.ok(listTool, 'create-list-fonts declared in oshal-app.yaml');
  assert.equal(listTool.defaultAuthMode, 'auto');
  assert.equal(listTool.requiresApproval, false);
  assert.equal(listTool.executor.apiEndpoint, 'GET /api/create/fonts');

  assert.equal(persona.authorizations['create-list-fonts'], 'auto');
  assert.match(persona.perspective, /create-list-fonts/);

  for (const [method, path] of [
    ['GET', '/fonts'],
    ['POST', '/fonts'],
    ['GET', '/fonts/:id/file'],
    ['DELETE', '/fonts/:id'],
  ]) {
    assert.ok(auth.bindings.http.some(b => b.method === method && b.path === path), `${method} ${path} bound`);
  }
  assert.ok(auth.bindings.tools.some(b => b.id === 'create-list-fonts'));

  const contract = editingContract();
  assert.equal(contract.sourceVersion, manifest.version);
  assert.match(contract.conventions.fonts, /create-list-fonts/);
  assert.match(routesJs, /'font-library\.mjs'/);
  assert.match(html, /id="manageFonts"/);
  assert.match(html, /id="fontsDialog"/);
  assert.match(html, /id="fontUploadRights"/);
});
