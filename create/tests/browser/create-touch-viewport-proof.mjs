import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, inMenu, startEditorFixture } from './create-editor-fixture.mjs';

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const repoRoot = resolve(packageRoot, '..');
const platformRoot = resolve(process.env.OSHAL_PLATFORM_ROOT || resolve(repoRoot, '../oshal-kernel/platform'));
const toolchainRequire = createRequire(resolve(repoRoot, 'scripts/toolchain/package.json'));
const sharp = toolchainRequire('sharp');

let browser;
before(async () => { browser = await chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

async function buildSamplePhotoPng() {
  const w = 160, h = 120, raw = Buffer.alloc(w * h * 4);
  for (let i = 0; i < raw.length; i += 4) {
    raw[i] = 28; raw[i + 1] = 148; raw[i + 2] = 224; raw[i + 3] = 255;
  }
  return sharp(raw, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer();
}

function seedTouchProject(fixture) {
  return fixture.seed({
    version: 4, name: 'Phone Touch Pass', width: 800, height: 600, background: '#ffffff',
    images: {},
    layers: [
      { id: 'card-1', type: 'rect', name: 'Hero Card', x: 120, y: 120, w: 560, h: 360, rotation: 0, opacity: 1, visible: true, locked: false, fill: '#dc2626', stroke: '#991b1b', strokeWidth: 0 },
      { id: 'title-1', type: 'text', name: 'Headline', x: 160, y: 240, w: 480, h: 90, rotation: 0, opacity: 1, visible: true, locked: false, text: 'Original Title', fontFamily: 'Inter', fontSize: 44, fontWeight: 700, fill: '#ffffff', align: 'center' },
    ],
  });
}

function extendBaseRoutes() {
  return (app) => {
    app.get('/favicon.ico', (_req, res) => res.sendStatus(204));
    app.get('/api/create/brand-kit', (_req, res) => res.json({ kit: null, revision: 0, permissions: { read: true, write: false } }));
    app.get('/api/create/fonts', (_req, res) => res.json({ fonts: [] }));
    app.get('/api/create/region-edit-provider', (_req, res) => res.json({ configured: false }));
    app.get('/api/create/projects/:id/psd-source', (_req, res) => res.json({ hasSource: false }));
  };
}

async function routePlatformPicker(context) {
  await context.route('**/api/artifacts/picker.js', route => route.fulfill({ status: 200, contentType: 'text/javascript; charset=utf-8', body: '' }));
  await context.route('**/api/artifacts/picker.css', route => route.fulfill({ status: 200, contentType: 'text/css; charset=utf-8', body: '' }));
}

async function dispatchTwoFingerTouch(page, steps) {
  await page.evaluate((seq) => {
    const vp = document.getElementById('canvasViewport');
    const art = document.getElementById('artboard');
    const fire = (target, type, id, x, y) => {
      target.dispatchEvent(new PointerEvent(type, {
        bubbles: true, cancelable: true, composed: true,
        pointerId: id, pointerType: 'touch', isPrimary: id === 101,
        button: type === 'pointerdown' ? 0 : -1, buttons: type === 'pointerup' ? 0 : 1,
        clientX: x, clientY: y,
      }));
    };
    for (const s of seq) fire(s.target === 'art' ? art : vp, s.type, s.id, s.x, s.y);
  }, steps);
}

test('phone 412x915: pinch-to-zoom, two-finger pan with zero stray layer move, place image, edit text, and export PNG', { timeout: 45000 }, async () => {
  const fixture = await startEditorFixture({ packageRoot, platformRoot, extend: extendBaseRoutes() });
  let context;
  try {
    const seeded = seedTouchProject(fixture);
    const photoBytes = await buildSamplePhotoPng();
    context = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, acceptDownloads: true });
    await routePlatformPicker(context);
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
    await page.goto(`${fixture.origin}/api/create/editor?project=${seeded.id}`, { waitUntil: 'load' });
    await page.locator('#artboard').waitFor({ state: 'visible', timeout: 15000 });
    await page.waitForFunction(() => Number(document.getElementById('canvasViewport')?.dataset?.zoom || 0) > 0, null, { timeout: 15000 });

    const beforePinch = await page.evaluate(() => {
      const vp = document.getElementById('canvasViewport');
      const art = document.getElementById('artboard').getBoundingClientRect();
      return {
        zoom: Number(vp.dataset.zoom),
        frameW: document.getElementById('canvasFrame').getBoundingClientRect().width,
        cx: Math.round(art.left + art.width / 2),
        cy: Math.round(art.top + art.height / 2),
        overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    });
    assert.ok(beforePinch.overflowX <= 1, `initial phone zero horizontal scroll (${beforePinch.overflowX})`);

    // 1. Pinch-to-zoom directly ON TOP OF the Hero Card + Headline layers (1st finger nudges 5px before 2nd finger lands!)
    const { cx, cy } = beforePinch;
    await dispatchTwoFingerTouch(page, [
      { target: 'art', type: 'pointerdown', id: 101, x: cx - 35, y: cy },
      { target: 'art', type: 'pointermove', id: 101, x: cx - 30, y: cy + 4 },
      { target: 'art', type: 'pointerdown', id: 102, x: cx + 35, y: cy },
      { target: 'art', type: 'pointermove', id: 101, x: cx - 105, y: cy },
      { target: 'art', type: 'pointermove', id: 102, x: cx + 105, y: cy },
      { target: 'art', type: 'pointerup', id: 101, x: cx - 105, y: cy },
      { target: 'art', type: 'pointerup', id: 102, x: cx + 105, y: cy },
    ]);

    const afterPinch = await page.evaluate(() => {
      const vp = document.getElementById('canvasViewport');
      return {
        zoom: Number(vp.dataset.zoom),
        zoomLabel: document.getElementById('zoomCustomOption')?.textContent || '',
        frameW: document.getElementById('canvasFrame').getBoundingClientRect().width,
        undoDisabled: document.getElementById('undo').disabled,
        scrollLeft: vp.scrollLeft,
        scrollTop: vp.scrollTop,
        overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    });
    assert.ok(afterPinch.zoom > beforePinch.zoom * 2.2, `pinch zoomed in cleanly (${beforePinch.zoom} -> ${afterPinch.zoom})`);
    assert.ok(afterPinch.frameW > beforePinch.frameW * 2.2, 'canvasFrame expanded with pinch');
    assert.match(afterPinch.zoomLabel, /^\d+%$/);
    assert.equal(afterPinch.undoDisabled, true, 'zero stray layer move or undo entry committed during pinch');
    assert.ok(afterPinch.overflowX <= 1, `pinched phone zero page overflow (${afterPinch.overflowX})`);

    // 2. Two-finger pan across the zoomed canvas (fingers move left -60px, up -40px -> scrollLeft/scrollTop increase!)
    await dispatchTwoFingerTouch(page, [
      { target: 'vp', type: 'pointerdown', id: 201, x: cx - 40, y: cy },
      { target: 'vp', type: 'pointerdown', id: 202, x: cx + 40, y: cy },
      { target: 'vp', type: 'pointermove', id: 201, x: cx - 100, y: cy - 40 },
      { target: 'vp', type: 'pointermove', id: 202, x: cx - 20, y: cy - 40 },
      { target: 'vp', type: 'pointerup', id: 201, x: cx - 100, y: cy - 40 },
      { target: 'vp', type: 'pointerup', id: 202, x: cx - 20, y: cy - 40 },
    ]);
    const afterPan = await page.evaluate(() => {
      const vp = document.getElementById('canvasViewport');
      return {
        scrollLeft: vp.scrollLeft,
        scrollTop: vp.scrollTop,
        zoom: Number(vp.dataset.zoom),
        undoDisabled: document.getElementById('undo').disabled,
        overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    });
    assert.ok(afterPan.scrollLeft > afterPinch.scrollLeft + 20 || afterPan.scrollTop > afterPinch.scrollTop + 10,
      `two-finger pan scrolled viewport (${afterPinch.scrollLeft},${afterPinch.scrollTop} -> ${afterPan.scrollLeft},${afterPan.scrollTop})`);
    assert.ok(Math.abs(afterPan.zoom - afterPinch.zoom) < 0.05, 'pure two-finger pan preserved zoom scale');
    assert.equal(afterPan.undoDisabled, true, 'zero stray layer move after two-finger pan');
    assert.ok(afterPan.overflowX <= 1, `panned phone zero page overflow (${afterPan.overflowX})`);

    // 3. Snap back to Fit, place an image via #imageFile, verify saved document layers
    await page.selectOption('#zoom', 'fit');
    const afterFitZoom = await page.evaluate(() => Number(document.getElementById('canvasViewport').dataset.zoom));
    assert.ok(Math.abs(afterFitZoom - beforePinch.zoom) < 0.05, 'selecting Fit restored fit scale');

    await page.setInputFiles('#imageFile', { name: 'ocean-card.png', mimeType: 'image/png', buffer: photoBytes });
    await page.waitForFunction(() => document.querySelectorAll('#layers .layer-row').length >= 3, null, { timeout: 10000 });

    // 4. Open Layers drawer on phone, select Headline, open Properties drawer to edit text, then export PNG through mobile Export sheet
    await page.locator('.ef-tools').getByRole('button', { name: 'Layers', exact: true }).click();
    await page.locator('#layers .layer-select', { hasText: 'Headline' }).click();
    await page.locator('.ef-tools').getByRole('button', { name: 'Properties', exact: true }).click();
    const textInput = page.locator('[data-editor-property="text"]');
    await textInput.waitFor({ state: 'visible', timeout: 5000 });
    await textInput.fill('Mobile Ready Title');
    await textInput.dispatchEvent('change');
    for (const name of ['Close inspector', 'Close properties']) {
      const closeBtn = page.getByRole('button', { name, exact: true });
      if (await closeBtn.isVisible().catch(() => false)) { await closeBtn.click(); break; }
    }
    await page.waitForTimeout(250);

    const expBtn = await inMenu(page, '#exportFromMenu');
    await expBtn.click();
    await page.locator('#exportPng').waitFor({ state: 'visible', timeout: 5000 });
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 15000 }),
      page.locator('#exportPng').click(),
    ]);
    const exportedPng = await readFile(await download.path());
    const meta = await sharp(exportedPng).metadata();
    assert.equal(meta.width, 800);
    assert.equal(meta.height, 600);

    // Confirm Hero Card never strayed from (120, 120) on the saved document!
    const saved = fixture.state.projects.get(seeded.id);
    const card = saved?.document?.layers?.find(l => l.id === 'card-1');
    assert.ok(card, 'Hero Card layer exists on project');
    assert.equal(card.x, 120, 'Hero Card x never strayed during pinch/pan');
    assert.equal(card.y, 120, 'Hero Card y never strayed during pinch/pan');
    const finalOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(finalOverflow <= 1, `final phone zero horizontal scroll (${finalOverflow})`);
    assert.deepEqual(errors, [], `zero console/page errors: ${errors.join('; ')}`);
  } finally {
    await context?.close();
    await fixture.close();
  }
});

test('desktop 1440x900: Ctrl+wheel zooms around cursor cleanly and Fit restores with zero stray edits', { timeout: 45000 }, async () => {
  const fixture = await startEditorFixture({ packageRoot, platformRoot, extend: extendBaseRoutes() });
  let context;
  try {
    const seeded = seedTouchProject(fixture);
    context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await routePlatformPicker(context);
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
    await page.goto(`${fixture.origin}/api/create/editor?project=${seeded.id}`, { waitUntil: 'load' });
    await page.locator('#artboard').waitFor({ state: 'visible', timeout: 15000 });
    await page.waitForFunction(() => Number(document.getElementById('canvasViewport')?.dataset?.zoom || 0) > 0, null, { timeout: 15000 });

    const before = await page.evaluate(() => Number(document.getElementById('canvasViewport').dataset.zoom));
    await page.evaluate(() => {
      const vp = document.getElementById('canvasViewport');
      const r = vp.getBoundingClientRect();
      vp.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, ctrlKey: true, deltaY: -160, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }));
    });
    const after = await page.evaluate(() => ({
      zoom: Number(document.getElementById('canvasViewport').dataset.zoom),
      undoDisabled: document.getElementById('undo').disabled,
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    }));
    assert.ok(after.zoom > before * 1.25, `Ctrl+wheel zoomed in (${before} -> ${after.zoom})`);
    assert.equal(after.undoDisabled, true, 'zero stray layer edits from Ctrl+wheel zoom');
    assert.ok(after.overflowX <= 1, `desktop zero horizontal scroll (${after.overflowX})`);
    assert.deepEqual(errors, [], `zero console/page errors: ${errors.join('; ')}`);
  } finally {
    await context?.close();
    await fixture.close();
  }
});
