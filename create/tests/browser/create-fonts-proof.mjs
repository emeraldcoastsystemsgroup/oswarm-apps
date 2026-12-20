import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, startEditorFixture, inMenu } from './create-editor-fixture.mjs';
import { FONT_CATALOG, normalizeFontFamilyName, validateUploadedFontBytes } from '../../tools/editor/font-library.mjs';
import { applyAgentOperations } from '../../tools/editor/agent-tools.mjs';

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const coreRoot = resolve(process.env.OSHAL_CORE_ROOT || resolve(packageRoot, '../../oshal'));
const platformRoot = resolve(process.env.OSHAL_PLATFORM_ROOT || resolve(packageRoot, '../../oshal-kernel/platform'));
const requireCore = createRequire(resolve(coreRoot, 'package.json'));
const sharp = requireCore('sharp');
const multer = requireCore('multer');

let browser;
before(async () => { browser = await chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

function sfntChecksum(buf) {
  let sum = 0;
  for (let i = 0; i < buf.length; i += 4) {
    const v = ((buf[i] ?? 0) << 24) | ((buf[i + 1] ?? 0) << 16) | ((buf[i + 2] ?? 0) << 8) | (buf[i + 3] ?? 0);
    sum = (sum + (v >>> 0)) >>> 0;
  }
  return sum;
}

function buildBlockGlyph() {
  const out = Buffer.alloc(34);
  out.writeInt16BE(1, 0); out.writeInt16BE(50, 2); out.writeInt16BE(20, 4);
  out.writeInt16BE(950, 6); out.writeInt16BE(780, 8); out.writeUInt16BE(3, 10); out.writeUInt16BE(0, 12);
  out[14] = 1; out[15] = 1; out[16] = 1; out[17] = 1;
  out.writeInt16BE(50, 18); out.writeInt16BE(0, 20); out.writeInt16BE(900, 22); out.writeInt16BE(0, 24);
  out.writeInt16BE(20, 26); out.writeInt16BE(760, 28); out.writeInt16BE(0, 30); out.writeInt16BE(-760, 32);
  return out;
}

function buildNameTable(family) {
  const entries = [
    [1, family], [2, 'Regular'], [3, `${family}-Regular`], [4, family], [5, 'Version 1.0'], [6, family.replace(/\s+/g, '')],
  ];
  const encoded = entries.map(([id, str]) => {
    const u16 = Buffer.alloc(str.length * 2);
    for (let i = 0; i < str.length; i++) u16.writeUInt16BE(str.charCodeAt(i), i * 2);
    return { id, buf: u16 };
  });
  const headerSize = 6 + encoded.length * 12;
  const tbl = Buffer.alloc(headerSize + encoded.reduce((a, e) => a + e.buf.length, 0));
  tbl.writeUInt16BE(0, 0); tbl.writeUInt16BE(encoded.length, 2); tbl.writeUInt16BE(headerSize, 4);
  let strOff = 0;
  encoded.forEach((e, idx) => {
    const rec = 6 + idx * 12;
    tbl.writeUInt16BE(3, rec); tbl.writeUInt16BE(1, rec + 2); tbl.writeUInt16BE(0x0409, rec + 4);
    tbl.writeUInt16BE(e.id, rec + 6); tbl.writeUInt16BE(e.buf.length, rec + 8); tbl.writeUInt16BE(strOff, rec + 10);
    e.buf.copy(tbl, headerSize + strOff);
    strOff += e.buf.length;
  });
  return tbl;
}

function buildSfntTables(family) {
  const glyph = buildBlockGlyph(), glyf = Buffer.concat([glyph, glyph]), loca = Buffer.alloc(6);
  loca.writeUInt16BE(0, 0); loca.writeUInt16BE(glyph.length / 2, 2); loca.writeUInt16BE(glyf.length / 2, 4);
  const head = Buffer.alloc(54);
  head.writeUInt32BE(0x00010000, 0); head.writeUInt32BE(0x00010000, 4); head.writeUInt32BE(0x5F0F3CF5, 12);
  head.writeUInt16BE(0x000B, 16); head.writeUInt16BE(1000, 18);
  head.writeInt16BE(50, 36); head.writeInt16BE(20, 38); head.writeInt16BE(950, 40); head.writeInt16BE(780, 42);
  head.writeUInt16BE(8, 46); head.writeInt16BE(2, 48);
  const hhea = Buffer.alloc(36);
  hhea.writeUInt32BE(0x00010000, 0); hhea.writeInt16BE(800, 4); hhea.writeInt16BE(-200, 6);
  hhea.writeUInt16BE(1000, 10); hhea.writeInt16BE(50, 12); hhea.writeInt16BE(50, 14);
  hhea.writeInt16BE(950, 16); hhea.writeInt16BE(1, 18); hhea.writeUInt16BE(2, 34);
  const maxp = Buffer.alloc(32);
  maxp.writeUInt32BE(0x00010000, 0); maxp.writeUInt16BE(2, 4); maxp.writeUInt16BE(4, 6); maxp.writeUInt16BE(1, 8);
  const hmtx = Buffer.alloc(8);
  hmtx.writeUInt16BE(1000, 0); hmtx.writeInt16BE(50, 2); hmtx.writeUInt16BE(1000, 4); hmtx.writeInt16BE(50, 6);
  const os2 = Buffer.alloc(96);
  os2.writeUInt16BE(4, 0); os2.writeUInt16BE(1000, 2); os2.writeUInt16BE(400, 4); os2.writeUInt16BE(5, 6);
  os2.writeUInt16BE(0x0040, 62); os2.writeUInt16BE(0x0041, 64); os2.writeUInt16BE(0x0041, 66);
  os2.writeInt16BE(800, 68); os2.writeInt16BE(-200, 70); os2.writeUInt16BE(800, 74); os2.writeUInt16BE(200, 76);
  os2.writeInt16BE(500, 86); os2.writeInt16BE(700, 88); os2.writeUInt16BE(0x0020, 92);
  const cmap = Buffer.alloc(44);
  cmap.writeUInt16BE(0, 0); cmap.writeUInt16BE(1, 2); cmap.writeUInt16BE(3, 4); cmap.writeUInt16BE(1, 6); cmap.writeUInt32BE(12, 8);
  cmap.writeUInt16BE(4, 12); cmap.writeUInt16BE(32, 14); cmap.writeUInt16BE(4, 18); cmap.writeUInt16BE(4, 20); cmap.writeUInt16BE(1, 22);
  cmap.writeUInt16BE(0x0041, 26); cmap.writeUInt16BE(0xFFFF, 28); cmap.writeUInt16BE(0x0041, 32); cmap.writeUInt16BE(0xFFFF, 34);
  cmap.writeInt16BE(-64, 36); cmap.writeInt16BE(1, 38);
  const post = Buffer.alloc(32); post.writeUInt32BE(0x00030000, 0);
  return [
    ['OS/2', os2], ['cmap', cmap], ['glyf', glyf], ['head', head], ['hhea', hhea],
    ['hmtx', hmtx], ['loca', loca], ['maxp', maxp], ['name', buildNameTable(family)], ['post', post],
  ];
}

function buildMinimalBlockTtf(family) {
  const tables = buildSfntTables(family), n = tables.length, dir = Buffer.alloc(12 + n * 16);
  dir.writeUInt32BE(0x00010000, 0); dir.writeUInt16BE(n, 4);
  dir.writeUInt16BE(128, 6); dir.writeUInt16BE(3, 8); dir.writeUInt16BE(n * 16 - 128, 10);
  let offset = dir.length, headOffset = 0;
  const padded = tables.map(([tag, data], idx) => {
    const pad = (4 - (data.length % 4)) % 4;
    const chunk = pad ? Buffer.concat([data, Buffer.alloc(pad)]) : data;
    const rec = 12 + idx * 16;
    Buffer.from(tag, 'ascii').copy(dir, rec);
    dir.writeUInt32BE(sfntChecksum(chunk), rec + 4);
    dir.writeUInt32BE(offset, rec + 8); dir.writeUInt32BE(data.length, rec + 12);
    if (tag === 'head') headOffset = offset;
    offset += chunk.length;
    return chunk;
  });
  const font = Buffer.concat([dir, ...padded]);
  font.writeUInt32BE((0xB1B0AFBA - sfntChecksum(font)) >>> 0, headOffset + 8);
  return font;
}

function mountFontEndpoints(app, fonts, upload) {
  app.get('/api/create/fonts', (_req, res) => {
    const uploaded = [...fonts.values()].map(({ bytes: _b, ...meta }) => meta);
    res.json({ builtin: FONT_CATALOG, uploaded, count: FONT_CATALOG.length + uploaded.length });
  });
  app.post('/api/create/fonts', upload, (req, res) => {
    try {
      const rights = req.body?.rightsConfirmed === 'true' || req.body?.rightsConfirmed === true;
      if (!rights) return res.status(400).json({ error: 'invalid_font_upload', detail: 'Confirm usage rights first' });
      const family = normalizeFontFamilyName(req.body?.family), bytes = req.file?.buffer, meta = validateUploadedFontBytes(bytes);
      const id = randomUUID();
      const rec = {
        id, family, format: meta.format, mimeType: meta.mimeType, bytes: bytes.length,
        sha256: createHash('sha256').update(bytes).digest('hex'), rightsConfirmed: true,
        url: `/api/create/fonts/${id}/file`, createdAt: new Date().toISOString(),
      };
      fonts.set(id, { ...rec, bytes });
      res.status(201).json({ font: rec });
    } catch (failure) { res.status(400).json({ error: 'invalid_font_upload', detail: failure.message }); }
  });
  app.get('/api/create/fonts/:id/file', (req, res) => {
    const rec = fonts.get(req.params.id);
    if (!rec) return res.status(404).json({ error: 'font_not_found' });
    res.set('X-Content-Type-Options', 'nosniff').type(rec.mimeType).send(rec.bytes);
  });
  app.delete('/api/create/fonts/:id', (req, res) => (fonts.delete(req.params.id) ? res.sendStatus(204) : res.status(404).json({ error: 'font_not_found' })));
}

function extendFontRoutes() {
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 2 * 1024 * 1024, files: 1 } }).single('font');
  return (app, state) => {
    const fonts = new Map();
    app.get('/favicon.ico', (_req, res) => res.sendStatus(204));
    app.get('/api/create/brand-kit', (_req, res) => res.json({ kit: null, revision: 0, permissions: { read: true, write: false } }));
    app.get('/api/create/region-edit-provider', (_req, res) => res.json({ configured: false }));
    app.get('/api/create/projects/:id/psd-source', (_req, res) => res.json({ hasSource: false }));
    mountFontEndpoints(app, fonts, upload);
    app.post('/api/create/projects/:id/operations', (req, res) => {
      const record = state.projects.get(req.params.id);
      if (!record) return res.status(404).json({ error: 'project_not_found' });
      if (record.revision !== req.body.baseRevision) return res.status(409).json({ error: 'project_revision_conflict' });
      const document = applyAgentOperations(record.document, req.body.operations);
      const next = { ...record, title: document.name, revision: record.revision + 1, updatedAt: new Date().toISOString(), document };
      state.projects.set(record.id, next); state.revisions.get(record.id).push(structuredClone(next)); state.successfulWrites++;
      res.status(201).json({ project: structuredClone(next) });
    });
  };
}

function seedTextProject(fixture) {
  return fixture.seed({
    version: 4, name: 'Font Upload Proof', width: 320, height: 220, background: '#ffffff',
    images: {},
    layers: [
      { id: 'headline', type: 'text', name: 'Headline', text: 'AAA', x: 20, y: 20, w: 280, h: 80, fontFamily: 'sans-serif', fontSize: 64, fontWeight: 400, fill: '#111827', align: 'left' },
      { id: 'subline', type: 'text', name: 'Subline', text: 'AAA', x: 20, y: 120, w: 280, h: 80, fontFamily: 'sans-serif', fontSize: 64, fontWeight: 400, fill: '#111827', align: 'left' },
    ],
  });
}

async function routeHelpers(context, fixture) {
  const pickerJs = await readFile(resolve(platformRoot, 'src/pages/cockpit/js/components/artifact-picker.js'), 'utf8').catch(() => '');
  const pickerCss = await readFile(resolve(platformRoot, 'src/pages/cockpit/js/components/artifact-picker.css'), 'utf8').catch(() => '');
  await context.route('**/api/artifacts/picker.js', r => r.fulfill({ status: 200, contentType: 'text/javascript; charset=utf-8', body: pickerJs }));
  await context.route('**/api/artifacts/picker.css', r => r.fulfill({ status: 200, contentType: 'text/css; charset=utf-8', body: pickerCss }));
  await context.route('**/api/create/permissions', r => r.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ permissions: fixture.state.permissions, activeRegion: false, fonts: true }),
  }));
}

async function exportPngDarkRatio(page, isPhone, box) {
  if (isPhone) {
    const expBtn = await inMenu(page, '#exportFromMenu');
    await expBtn.click();
    await page.locator('#exportPng').waitFor({ state: 'visible' });
  } else {
    await page.locator('#exportMenu > summary').click();
  }
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#exportPng').click()]);
  const bytes = await readFile(await download.path());
  const { data, info } = await sharp(bytes).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let dark = 0, total = 0;
  for (let y = box.y; y < box.y + box.h; y++) {
    for (let x = box.x; x < box.x + box.w; x++) {
      const o = (y * info.width + x) * 4;
      if (data[o] < 80 && data[o + 1] < 80 && data[o + 2] < 80) dark++;
      total++;
    }
  }
  return dark / Math.max(1, total);
}

async function closeInspectorIfPhone(page, isPhone) {
  if (!isPhone) return;
  for (const name of ['Close inspector', 'Close properties']) {
    const btn = page.getByRole('button', { name, exact: true });
    if (await btn.isVisible().catch(() => false)) { await btn.click(); break; }
  }
}

async function uploadAndApplyOnScreen(page, label, isPhone, baselineTopRatio) {
  // Select Headline layer by tapping directly on it on the canvas (works identically on desktop & phone)
  const ab = await page.locator('#artboard').boundingBox();
  await page.mouse.click(ab.x + (80 / 320) * ab.width, ab.y + (55 / 220) * ab.height);

  if (isPhone) await page.locator('.ef-tools').getByRole('button', { name: 'Properties', exact: true }).click();
  await page.locator('#manageFonts').waitFor({ state: 'visible' });
  await page.locator('#manageFonts').click();
  await page.locator('#fontsDialog').waitFor({ state: 'visible' });
  await page.fill('#fontUploadName', 'Wave27Block');
  await page.setInputFiles('#fontUploadFile', { name: 'wave27-block.ttf', mimeType: 'font/ttf', buffer: buildMinimalBlockTtf('Wave27Block') });
  await page.check('#fontUploadRights');
  await page.locator('#uploadFontBtn').click();
  await page.locator('#uploadedFontsList').filter({ hasText: 'Wave27Block' }).waitFor();
  await page.locator('#closeFontsDialog').click();

  assert.equal(await page.evaluate(() => document.fonts.check('64px "Wave27Block"')), true, `${label}: uploaded TrueType FontFace loaded`);
  const fontSelect = page.getByLabel('Font', { exact: true });
  await fontSelect.waitFor({ state: 'visible' });
  const options = await fontSelect.locator('option').allTextContents();
  assert.ok(options.some(o => o.includes('Wave27Block · uploaded')), `${label}: uploaded font shown in picker`);
  await fontSelect.selectOption('Wave27Block');
  await page.waitForFunction(() => /Saved · revision [2-9]/.test(document.getElementById('saveStatus')?.textContent || ''));
  await closeInspectorIfPhone(page, isPhone);

  const customTopRatio = await exportPngDarkRatio(page, isPhone, { x: 20, y: 20, w: 190, h: 64 });
  assert.ok(customTopRatio > 0.65, `${label}: uploaded block font visibly renders in PNG (${customTopRatio.toFixed(3)} vs baseline ${baselineTopRatio.toFixed(3)})`);
}

async function verifyConciergeApplyByName(page, fixture, record, label, isPhone) {
  const listRes = await fetch(`${fixture.origin}/api/create/fonts`);
  assert.equal(listRes.status, 200);
  const listBody = await listRes.json();
  assert.equal(listBody.builtin.length, 24);
  assert.ok(listBody.uploaded.some(f => f.family === 'Wave27Block'), `${label}: concierge create-list-fonts lists Wave27Block`);

  const latest = fixture.state.projects.get(record.id);
  const opRes = await fetch(`${fixture.origin}/api/create/projects/${record.id}/operations`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ baseRevision: latest.revision, operations: [{ type: 'update', id: 'subline', patch: { fontFamily: 'Wave27Block' } }] }),
  });
  assert.equal(opRes.status, 201);
  await page.reload();
  await page.locator('.ef-shell').waitFor();
  await page.waitForFunction(() => document.fonts.check('64px "Wave27Block"'));
  const conciergeSubRatio = await exportPngDarkRatio(page, isPhone, { x: 20, y: 120, w: 190, h: 64 });
  assert.ok(conciergeSubRatio > 0.65, `${label}: concierge-applied uploaded font renders in PNG (${conciergeSubRatio.toFixed(3)})`);
}

async function runFontUploadProof(t, device, label, isPhone) {
  const fixture = await startEditorFixture({ extend: extendFontRoutes() });
  const record = seedTextProject(fixture);
  const context = await browser.newContext({ ...device, acceptDownloads: true });
  t.after(async () => { await context.close(); await fixture.close(); });
  await routeHelpers(context, fixture);
  await context.addInitScript(() => {
    localStorage.setItem('cockpit-theme', 'light-blue');
    localStorage.setItem('cockpit-application-colors', 'false');
  });

  const page = await context.newPage(), errors = [];
  page.setDefaultTimeout(8000);
  page.on('console', m => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));

  await page.goto(`${fixture.origin}/api/create/editor?project=${record.id}`);
  await page.locator('.ef-shell').waitFor();
  await page.locator('#saveStatus').filter({ hasText: 'Saved · revision 1' }).waitFor();

  const baselineTopRatio = await exportPngDarkRatio(page, isPhone, { x: 20, y: 20, w: 190, h: 64 });
  assert.ok(baselineTopRatio > 0.03 && baselineTopRatio < 0.45, `${label}: baseline sans-serif dark ratio sparse (${baselineTopRatio.toFixed(3)})`);

  await uploadAndApplyOnScreen(page, label, isPhone, baselineTopRatio);
  await verifyConciergeApplyByName(page, fixture, record, label, isPhone);

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 0, `${label}: zero horizontal overflow (got ${overflow}px)`);
  assert.deepEqual(errors, [], `${label} errors: ${errors.join('; ')}`);
}

test('CREATE-TOOL-CREATE-19 custom TrueType font upload, PNG render, and concierge parity pass Chromium E2E at 1440x900 desktop', async t => {
  await runFontUploadProof(t, { viewport: { width: 1440, height: 900 } }, 'desktop 1440x900', false);
});

test('CREATE-TOOL-CREATE-19 custom TrueType font upload, PNG render, and concierge parity pass Chromium E2E at 412x915 phone', async t => {
  await runFontUploadProof(t, { viewport: { width: 412, height: 915 } }, 'phone 412x915', true);
});
