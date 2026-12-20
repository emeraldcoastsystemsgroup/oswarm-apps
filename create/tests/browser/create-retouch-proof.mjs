import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, startEditorFixture, inMenu } from './create-editor-fixture.mjs';
import { applyRetouchStrokes, exportProjectSvgForAgent, retouchImageForAgent } from '../../tools/editor/agent-tools.mjs';

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const repoRoot = resolve(packageRoot, '..');
const platformRoot = resolve(process.env.OSHAL_PLATFORM_ROOT || resolve(repoRoot, '../oshal-kernel/platform'));
const toolchainRequire = createRequire(resolve(repoRoot, 'scripts/toolchain/package.json'));
const sharp = toolchainRequire('sharp');
const Module = createRequire(import.meta.url)('node:module');
const origLoad = Module._load;
Module._load = function (req, ...rest) {
  if (req === 'sharp') return sharp;
  return origLoad.call(this, req, ...rest);
};
const { parseExportImageOptions, renderProjectRaster } = createRequire(import.meta.url)('../../routes/create-raster-export.js');

let browser;
before(async () => { browser = await chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

async function buildPhotoPng() {
  const w = 240, h = 240, raw = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      let r = 110, g = 180, b = 235;
      if ((x - 80) ** 2 + (y - 80) ** 2 <= 10 ** 2) { r = 225; g = 30; b = 45; }
      else if (x >= 160 && x <= 200 && y >= 60 && y <= 100) { r = 34; g = 175; b = 78; }
      raw[i] = r; raw[i + 1] = g; raw[i + 2] = b; raw[i + 3] = 255;
    }
  }
  return sharp(raw, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer();
}

function extendRetouchRoutes(pngBytes, assetId) {
  return (app, state) => {
    state.assets.set(assetId, {
      asset: { id: assetId, src: `/api/create/project-assets/${assetId}`, width: 240, height: 240, bytes: pngBytes.length },
      bytes: pngBytes,
    });
    app.get('/favicon.ico', (_req, res) => res.sendStatus(204));
    app.get('/api/create/brand-kit', (_req, res) => res.json({ kit: null, revision: 0, permissions: { read: true, write: false } }));
    app.get('/api/create/region-edit-provider', (_req, res) => res.json({ configured: false }));
    app.get('/api/create/projects/:id/psd-source', (_req, res) => res.json({ hasSource: false }));

    app.post('/api/create/projects/:id/retouch', (req, res) => {
      if (!state.permissions.read || !state.permissions.change) return res.status(403).json({ error: 'synthetic_permission_denied' });
      const record = state.projects.get(req.params.id);
      if (!record) return res.status(404).json({ error: 'project_not_found' });
      try {
        const result = retouchImageForAgent(record.document, req.body?.layerId, req.body ?? {});
        const next = { ...record, title: result.document.name, revision: record.revision + 1, updatedAt: new Date().toISOString(), document: result.document };
        state.projects.set(record.id, next);
        state.revisions.get(record.id).push(structuredClone(next));
        state.successfulWrites++;
        res.status(201).json({ project: structuredClone(next), layerId: result.layerId, action: result.action, strokeCount: result.strokeCount });
      } catch (failure) {
        res.status(400).json({ error: 'invalid_project_document', detail: failure.message });
      }
    });

    app.get('/api/create/projects/:id/export-image', async (req, res) => {
      if (!state.permissions.read || !state.permissions.export) return res.status(403).json({ error: 'synthetic_permission_denied' });
      const record = state.projects.get(req.params.id);
      if (!record) return res.status(404).json({ error: 'project_not_found' });
      const opts = parseExportImageOptions(req.query ?? {}, true);
      const out = await renderProjectRaster(record.document, opts, {
        exportSvg: doc => exportProjectSvgForAgent(doc),
        readAsset: async (id) => state.assets.get(id).bytes,
        applyRetouch: applyRetouchStrokes,
      });
      res.type(out.mimeType).send(out.bytes);
    });
  };
}

function seedPhotoProject(fixture, assetId) {
  return fixture.seed({
    version: 4, name: 'Retouch Studio', width: 240, height: 240, background: 'transparent',
    images: { photo: { src: `/api/create/project-assets/${assetId}`, width: 240, height: 240 } },
    layers: [{ id: 'photo-layer', type: 'image', name: 'Photo', assetId: 'photo', x: 0, y: 0, w: 240, h: 240 }],
  });
}

async function routePlatformPicker(context) {
  const pickerJs = await readFile(resolve(platformRoot, 'src/pages/cockpit/js/components/artifact-picker.js'), 'utf8').catch(() => '');
  const pickerCss = await readFile(resolve(platformRoot, 'src/pages/cockpit/js/components/artifact-picker.css'), 'utf8').catch(() => '');
  await context.route('**/api/artifacts/picker.js', route => route.fulfill({ status: 200, contentType: 'text/javascript; charset=utf-8', body: pickerJs }));
  await context.route('**/api/artifacts/picker.css', route => route.fulfill({ status: 200, contentType: 'text/css; charset=utf-8', body: pickerCss }));
}

async function decodePng(bytes) {
  const { data, info } = await sharp(bytes).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return {
    at: (x, y) => { const o = (y * info.width + x) * 4; return [data[o], data[o + 1], data[o + 2], data[o + 3]]; },
  };
}

async function exportPng(page, isPhone) {
  if (isPhone) {
    const expBtn = await inMenu(page, '#exportFromMenu');
    await expBtn.click();
    await page.locator('#exportPng').waitFor({ state: 'visible' });
  } else {
    await page.locator('#exportMenu > summary').click();
  }
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#exportPng').click()]);
  return decodePng(await readFile(await download.path()));
}

async function waitSavedAfter(page, previousRevision) {
  await page.waitForFunction(prev => {
    const m = /Saved · revision (\d+)/.exec(document.getElementById('saveStatus')?.textContent || '');
    return m && Number(m[1]) > prev;
  }, previousRevision, { timeout: 10000 });
}

async function openProperties(page, isPhone) {
  if (isPhone) await page.locator('.ef-tools').getByRole('button', { name: 'Properties', exact: true }).click();
  await page.locator('#retouchTool').waitFor({ state: 'visible' });
}

async function closeProperties(page, isPhone) {
  if (!isPhone) return;
  await page.getByRole('button', { name: 'Close inspector', exact: true }).click();
}

async function canvasPoint(page, sx, sy) {
  const box = await page.locator('#artboard').boundingBox();
  return { x: box.x + (sx / 240) * box.width, y: box.y + (sy / 240) * box.height };
}

async function runRetouchProof(t, device, label, isPhone) {
  const assetId = isPhone ? '00000000-0000-4000-8000-000000000142' : '00000000-0000-4000-8000-000000000143';
  const pngBytes = await buildPhotoPng();
  const fixture = await startEditorFixture({ extend: extendRetouchRoutes(pngBytes, assetId) });
  const record = seedPhotoProject(fixture, assetId);
  const context = await browser.newContext({ ...device, acceptDownloads: true });
  t.after(async () => { await context.close(); await fixture.close(); });
  await routePlatformPicker(context);
  await context.addInitScript(() => {
    localStorage.setItem('cockpit-theme', 'light-blue');
    localStorage.setItem('cockpit-application-colors', 'false');
  });

  const page = await context.newPage(), errors = [];
  page.setDefaultTimeout(7000);
  page.on('console', msg => { if (msg.type() === 'error') errors.push(`console: ${msg.text()}`); });
  page.on('pageerror', err => errors.push(`pageerror: ${err.message}`));

  await page.goto(`${fixture.origin}/api/create/editor?project=${record.id}`);
  await page.locator('.ef-shell').waitFor();
  await page.locator('#saveStatus').filter({ hasText: 'Saved · revision 1' }).waitFor();
  await page.waitForFunction(() => {
    const px = document.getElementById('artboard')?.getContext('2d')?.getImageData(80, 80, 1, 1)?.data;
    return px && px[0] > 200 && px[1] < 60;
  });

  // Select the image layer on canvas first.
  const center = await canvasPoint(page, 120, 120);
  await page.mouse.click(center.x, center.y);

  // 1. On-screen Spot Heal over red blemish at (80, 80) -> exported PNG is sky-blue!
  await openProperties(page, isPhone);
  await page.locator('#retouchTool').selectOption('heal');
  await page.locator('#retouchRadius').fill('20');
  await closeProperties(page, isPhone);

  const blemish = await canvasPoint(page, 80, 80);
  await page.mouse.click(blemish.x, blemish.y);
  await waitSavedAfter(page, 1);

  const healedPng = await exportPng(page, isPhone);
  const [hr, hg, hb] = healedPng.at(80, 80);
  assert.ok(Math.abs(hr - 110) <= 6 && Math.abs(hg - 180) <= 6 && Math.abs(hb - 235) <= 6, `${label}: Spot Heal blended red blemish into sky-blue, got [${hr},${hg},${hb}]`);

  // 2. Undo restores the red blemish!
  const revAfterHeal = fixture.state.projects.get(record.id).revision;
  await page.locator('#undo').click();
  await waitSavedAfter(page, revAfterHeal);
  const undonePng = await exportPng(page, isPhone);
  assert.ok(undonePng.at(80, 80)[0] > 200 && undonePng.at(80, 80)[1] < 60, `${label}: Undo restored original red blemish`);

  // 3. On-screen Clone Stamp from green patch (180, 80) onto (80, 165)!
  await openProperties(page, isPhone);
  await page.locator('#retouchTool').selectOption('clone');
  await page.locator('#retouchRadius').fill('18');
  await page.locator('#retouchSourceX').fill('180');
  await page.locator('#retouchSourceX').dispatchEvent('change');
  await page.locator('#retouchSourceY').fill('80');
  await page.locator('#retouchSourceY').dispatchEvent('change');
  await closeProperties(page, isPhone);

  const revBeforeClone = fixture.state.projects.get(record.id).revision;
  const target = await canvasPoint(page, 80, 165);
  await page.mouse.click(target.x, target.y);
  await waitSavedAfter(page, revBeforeClone);

  const clonedPng = await exportPng(page, isPhone);
  const [cr, cg, cb] = clonedPng.at(80, 165);
  assert.ok(cr < 60 && cg > 155 && cb < 105, `${label}: Clone Stamp copied green patch to (80, 165), got [${cr},${cg},${cb}]`);

  // 4. Concierge POST /projects/:id/retouch heals red blemish at (80, 80) -> reload -> browser & server PNG match!
  const retRes = await fetch(`${fixture.origin}/api/create/projects/${record.id}/retouch`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: record.id, action: 'heal', radius: 20, points: [{ x: 80, y: 80 }] }),
  });
  assert.equal(retRes.status, 201);
  const retBody = await retRes.json();
  assert.equal(retBody.strokeCount, 2);

  await page.reload();
  await page.locator('.ef-shell').waitFor();
  await page.waitForFunction(() => {
    const px = document.getElementById('artboard')?.getContext('2d')?.getImageData(80, 80, 1, 1)?.data;
    return px && Math.abs(px[0] - 110) <= 8 && Math.abs(px[2] - 235) <= 8;
  });

  const browserFinal = await exportPng(page, isPhone);
  const srvRes = await fetch(`${fixture.origin}/api/create/projects/${record.id}/export-image?format=png`);
  assert.equal(srvRes.status, 200);
  const serverFinal = await decodePng(Buffer.from(await srvRes.arrayBuffer()));

  for (const [px, py] of [[80, 80], [80, 165], [180, 80]]) {
    const bPx = browserFinal.at(px, py), sPx = serverFinal.at(px, py);
    assert.ok(Math.abs(bPx[0] - sPx[0]) <= 3 && Math.abs(bPx[1] - sPx[1]) <= 3 && Math.abs(bPx[2] - sPx[2]) <= 3,
      `${label}: browser ${bPx} matches server ${sPx} at (${px},${py})`);
  }

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 0, `${label}: zero horizontal overflow (got ${overflow}px)`);
  assert.deepEqual(errors, [], `${label} errors: ${errors.join('; ')}`);
}

test('CREATE-TOOL-CREATE-14 Spot Heal, Clone Stamp, Undo and concierge retouch pass Chromium E2E at 1440x900 desktop', async t => {
  await runRetouchProof(t, { viewport: { width: 1440, height: 900 } }, 'desktop 1440x900', false);
});

test('CREATE-TOOL-CREATE-14 Spot Heal, Clone Stamp, Undo and concierge retouch pass Chromium E2E at 412x915 phone', async t => {
  await runRetouchProof(t, { viewport: { width: 412, height: 915 } }, 'phone 412x915', true);
});
