import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, startEditorFixture, inMenu } from './create-editor-fixture.mjs';
import { applyLayerTransformWarp, exportProjectSvgForAgent, transformLayerForAgent } from '../../tools/editor/agent-tools.mjs';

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

async function buildCrimsonCardPng() {
  const w = 200, h = 200, raw = Buffer.alloc(w * h * 4);
  for (let i = 0; i < raw.length; i += 4) {
    raw[i] = 210; raw[i + 1] = 35; raw[i + 2] = 65; raw[i + 3] = 255;
  }
  return sharp(raw, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer();
}

function extendTransformRoutes(pngBytes, assetId) {
  return (app, state) => {
    state.assets.set(assetId, {
      asset: { id: assetId, src: `/api/create/project-assets/${assetId}`, width: 200, height: 200, bytes: pngBytes.length },
      bytes: pngBytes,
    });
    app.get('/favicon.ico', (_req, res) => res.sendStatus(204));
    app.get('/api/create/brand-kit', (_req, res) => res.json({ kit: null, revision: 0, permissions: { read: true, write: false } }));
    app.get('/api/create/region-edit-provider', (_req, res) => res.json({ configured: false }));
    app.get('/api/create/projects/:id/psd-source', (_req, res) => res.json({ hasSource: false }));

    app.post('/api/create/projects/:id/transform-layer', (req, res) => {
      if (!state.permissions.read || !state.permissions.change) return res.status(403).json({ error: 'synthetic_permission_denied' });
      const record = state.projects.get(req.params.id);
      if (!record) return res.status(404).json({ error: 'project_not_found' });
      try {
        const result = transformLayerForAgent(record.document, req.body?.layerId, req.body ?? {});
        const next = { ...record, title: result.document.name, revision: record.revision + 1, updatedAt: new Date().toISOString(), document: result.document };
        state.projects.set(record.id, next);
        state.revisions.get(record.id).push(structuredClone(next));
        state.successfulWrites++;
        res.status(201).json({
          project: structuredClone(next), layerId: result.layerId,
          skewX: result.skewX, skewY: result.skewY, perspective: result.perspective, warp: result.warp,
        });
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
        applyTransformWarp: applyLayerTransformWarp,
      });
      res.type(out.mimeType).send(out.bytes);
    });
  };
}

function seedCardProject(fixture, assetId) {
  return fixture.seed({
    version: 4, name: 'Transform Warp Studio', width: 240, height: 240, background: 'transparent',
    images: { card: { src: `/api/create/project-assets/${assetId}`, width: 200, height: 200 } },
    layers: [{ id: 'card-layer', type: 'image', name: 'Card', assetId: 'card', x: 20, y: 20, w: 200, h: 200 }],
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

async function openTransformPanel(page, isPhone) {
  if (isPhone) await page.locator('.ef-tools').getByRole('button', { name: 'Properties', exact: true }).click();
  const details = page.locator('#transformControls');
  await details.waitFor({ state: 'visible' });
  const isOpen = await details.evaluate(el => el.open);
  if (!isOpen) await details.locator('summary').click();
  await page.locator('#perspectiveMode').waitFor({ state: 'visible' });
}

async function closeProperties(page, isPhone) {
  if (!isPhone) return;
  await page.getByRole('button', { name: 'Close inspector', exact: true }).click();
}

async function canvasPoint(page, sx, sy) {
  const box = await page.locator('#artboard').boundingBox();
  return { x: box.x + (sx / 240) * box.width, y: box.y + (sy / 240) * box.height };
}

async function runTransformWarpProof(t, device, label, isPhone) {
  const assetId = isPhone ? '00000000-0000-4000-8000-000000000252' : '00000000-0000-4000-8000-000000000253';
  const pngBytes = await buildCrimsonCardPng();
  const fixture = await startEditorFixture({ extend: extendTransformRoutes(pngBytes, assetId) });
  const record = seedCardProject(fixture, assetId);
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
    const px = document.getElementById('artboard')?.getContext('2d')?.getImageData(26, 26, 1, 1)?.data;
    return px && px[0] > 190 && px[3] === 255;
  });

  // Select the image layer on canvas first.
  const center = await canvasPoint(page, 120, 120);
  await page.mouse.click(center.x, center.y);

  // 1. Enable Perspective corners and drag the top-left corner handle inward on #artboard!
  await openTransformPanel(page, isPhone);
  await page.locator('#perspectiveMode').click();
  await closeProperties(page, isPhone);

  const tlStart = await canvasPoint(page, 20, 20);
  const tlEnd = await canvasPoint(page, 70, 20);
  await page.mouse.move(tlStart.x, tlStart.y);
  await page.mouse.down();
  await page.mouse.move(tlEnd.x, tlEnd.y, { steps: 6 });
  await page.mouse.up();
  await waitSavedAfter(page, 1);

  const perspPng = await exportPng(page, isPhone);
  assert.equal(perspPng.at(26, 26)[3], 0, `${label}: dragged TL perspective handle turned (26,26) transparent`);
  assert.ok(perspPng.at(120, 120)[0] > 190 && perspPng.at(120, 120)[3] === 255, `${label}: center stayed crimson opaque`);
  assert.ok(perspPng.at(30, 210)[0] > 190 && perspPng.at(30, 210)[3] === 255, `${label}: bottom-left stayed crimson opaque`);

  // 2. Undo restores the square top-left corner in one step!
  const revAfterDrag = fixture.state.projects.get(record.id).revision;
  await page.locator('#undo').click();
  await waitSavedAfter(page, revAfterDrag);
  const undonePng = await exportPng(page, isPhone);
  assert.ok(undonePng.at(26, 26)[0] > 190 && undonePng.at(26, 26)[3] === 255, `${label}: Undo restored crimson corner (26,26)`);

  // 3. Apply Skew X (25 deg) + Arc Warp (bend 90) on screen!
  const revBeforeWarp = fixture.state.projects.get(record.id).revision;
  await openTransformPanel(page, isPhone);
  if ((await page.locator('#perspectiveMode').getAttribute('aria-pressed')) === 'true') {
    await page.locator('#perspectiveMode').click();
  }
  await page.locator('#skewX').fill('25');
  await page.locator('#skewX').dispatchEvent('change');
  await waitSavedAfter(page, revBeforeWarp);

  const revAfterSkew = fixture.state.projects.get(record.id).revision;
  await page.locator('#warpStyle').selectOption('arc');
  await waitSavedAfter(page, revAfterSkew);

  const revAfterStyle = fixture.state.projects.get(record.id).revision;
  await page.locator('#warpBend').fill('90');
  await page.locator('#warpBend').dispatchEvent('change');
  await waitSavedAfter(page, revAfterStyle);
  await closeProperties(page, isPhone);

  const warpedPng = await exportPng(page, isPhone);
  assert.equal(warpedPng.at(120, 214)[3], 0, `${label}: Arc Warp lifted bottom-center (120,214) transparent`);
  assert.ok(warpedPng.at(120, 100)[0] > 190 && warpedPng.at(120, 100)[3] === 255, `${label}: Arc Warp kept arched center opaque`);

  // 4. Concierge POST /projects/:id/transform-layer -> reload -> browser & server PNG pixels match!
  const txRes = await fetch(`${fixture.origin}/api/create/projects/${record.id}/transform-layer`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      id: record.id,
      skewX: 0, skewY: 0,
      perspective: { tl: { x: 0.25, y: 0 }, tr: { x: -0.25, y: 0 }, br: { x: 0, y: 0 }, bl: { x: 0, y: 0 } },
      warp: { style: 'arc', bend: 80 },
    }),
  });
  assert.equal(txRes.status, 201);

  await page.reload();
  await page.locator('.ef-shell').waitFor();
  await page.waitForFunction(() => {
    const ctx = document.getElementById('artboard')?.getContext('2d');
    if (!ctx) return false;
    const corner = ctx.getImageData(26, 26, 1, 1).data;
    const mid = ctx.getImageData(120, 100, 1, 1).data;
    return corner[3] === 0 && mid[0] > 190 && mid[3] === 255;
  });

  const browserFinal = await exportPng(page, isPhone);
  const srvRes = await fetch(`${fixture.origin}/api/create/projects/${record.id}/export-image?format=png`);
  assert.equal(srvRes.status, 200);
  const serverFinal = await decodePng(Buffer.from(await srvRes.arrayBuffer()));

  for (const [px, py] of [[26, 26], [120, 100], [120, 214], [30, 210]]) {
    const bPx = browserFinal.at(px, py), sPx = serverFinal.at(px, py);
    assert.ok(Math.abs(bPx[0] - sPx[0]) <= 3 && Math.abs(bPx[1] - sPx[1]) <= 3 && Math.abs(bPx[2] - sPx[2]) <= 3 && Math.abs(bPx[3] - sPx[3]) <= 3,
      `${label}: browser ${bPx} matches server ${sPx} at (${px},${py})`);
  }

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 0, `${label}: zero horizontal overflow (got ${overflow}px)`);
  assert.deepEqual(errors, [], `${label} errors: ${errors.join('; ')}`);
}

test('CREATE-TOOL-CREATE-25 perspective corner drag, Skew, Arc Warp, Undo and concierge transform-layer pass Chromium E2E at 1440x900 desktop', async t => {
  await runTransformWarpProof(t, { viewport: { width: 1440, height: 900 } }, 'desktop 1440x900', false);
});

test('CREATE-TOOL-CREATE-25 perspective corner drag, Skew, Arc Warp, Undo and concierge transform-layer pass Chromium E2E at 412x915 phone', async t => {
  await runTransformWarpProof(t, { viewport: { width: 412, height: 915 } }, 'phone 412x915', true);
});
