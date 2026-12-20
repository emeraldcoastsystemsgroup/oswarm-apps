import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import Module, { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { apply, buildDocumentsJsonExport, CONTRACT, digest, documentsToCsv, filterAndSortDocuments, initial, parseCatalogQuery, summarizeDocuments, validate } from '../routes/model.mjs';
import { flowStoryAcrossFrames, orderedStoryFrames } from '../tools/story-flow.mjs';

const PKG = dirname(fileURLToPath(new URL('../package.json', import.meta.url)));
const rawTc = process.env.STORE_CI_TOOLCHAIN || resolve(PKG, '../scripts/toolchain/node_modules');
const tcNodeMods = existsSync(join(rawTc, 'node_modules', 'express')) ? join(rawTc, 'node_modules') : rawTc;
const tcPkg = existsSync(join(rawTc, 'package.json')) ? join(rawTc, 'package.json') : join(tcNodeMods, '../package.json');
process.env.NODE_PATH = [tcNodeMods, process.env.NODE_PATH].filter(Boolean).join(':');
Module._initPaths();
const req = createRequire(tcPkg);
const express = req('express');
const { chromium } = req('playwright');
const { editingContract } = await import('../routes/application.mjs');

function makeTestDoc(title, pages = 2) {
  const model = initial(title, pages);
  return { id: '11111111-1111-4111-8111-111111111111', title, revision: 1, currentRevision: 1, sha256: digest(Buffer.from(JSON.stringify(model))), model, updatedAt: '2026-12-19T18:00:00.000Z' };
}

function makeServer(t) {
  let doc = makeTestDoc('Flow & Ops Proof', 2);
  const savedBatches = [];
  const app = express();
  app.use(express.json({ limit: '600kb' }));
  app.get('/api/publishing-studio/app', (_q, r) => r.type('html').sendFile(join(PKG, 'tools/workbench.html')));
  app.get('/api/publishing-studio/ui/:file', (q, r) => {
    const f = q.params.file;
    r.type(f.endsWith('.css') ? 'text/css' : 'text/javascript').sendFile(join(PKG, 'tools', f));
  });
  app.get('/api/publishing-studio/permissions', (_q, r) => r.json({ permissions: { view: true, read: true, create: true, change: true, delete: true, render: true, export: true, 'asset.read': true, 'asset.import': true, 'asset.delete': true }, createProbe: false }));
  app.get('/api/publishing-studio/editing-contract', (_q, r) => r.json(editingContract()));
  const catalogDocs = [
    { id: doc.id, title: '=CMD Spring, Brochure', revision: 4, updatedAt: '2026-12-19T18:00:00.000Z' },
    { id: '22222222-2222-4222-8222-222222222222', title: '+Annual Field Guide', revision: 2, updatedAt: '2026-12-18T12:00:00.000Z' },
    { id: '33333333-3333-4333-8333-333333333333', title: 'Alpha Poster', revision: 1, updatedAt: '2026-12-17T09:00:00.000Z' },
  ];
  app.get('/api/publishing-studio/documents', (_q, r) => r.json({ documents: catalogDocs }));
  const sendCatalog = (kind, forceHead) => (q, r) => {
    const filter = parseCatalogQuery(q.query);
    const filtered = filterAndSortDocuments(catalogDocs, filter);
    const isHead = forceHead || q.method === 'HEAD';
    const body = kind === 'summary' ? JSON.stringify({ app: 'publishing-studio', filter, summary: summarizeDocuments(catalogDocs, filtered), documents: filtered })
      : kind === 'csv' ? documentsToCsv(filtered) : `${JSON.stringify(buildDocumentsJsonExport(catalogDocs, filtered, filter), null, 2)}\n`;
    r.setHeader('Cache-Control', 'private, no-store');
    r.setHeader('X-Content-Type-Options', 'nosniff');
    if (kind !== 'summary') r.setHeader('Content-Disposition', `attachment; filename="publishing-documents.${kind}"`);
    r.setHeader('Content-Type', kind === 'csv' ? 'text/csv; charset=utf-8' : 'application/json; charset=utf-8');
    r.setHeader('Content-Length', String(Buffer.byteLength(body, 'utf8')));
    if (isHead) return r.status(200).end();
    return r.status(200).send(body);
  };
  for (const [p, k] of [['/api/publishing-studio/catalog/summary', 'summary'], ['/api/publishing-studio/catalog/export.csv', 'csv'], ['/api/publishing-studio/catalog/export.json', 'json']]) {
    app.get(p, sendCatalog(k, false));
    app.head(p, sendCatalog(k, true));
  }
  app.get('/api/publishing-studio/assets', (_q, r) => r.json({ assets: [] }));
  app.get('/api/publishing-studio/documents/:id', (_q, r) => r.json({ document: doc, history: [{ revision: doc.revision }], rendered: false, videoRendered: false }));
  app.get('/api/publishing-studio/documents/:id/comments', (_q, r) => r.json({ comments: [] }));
  app.get('/api/publishing-studio/documents/:id/social-posts', (_q, r) => r.json({ posts: [] }));
  app.post('/api/publishing-studio/documents/:id/revisions', (q, r) => {
    savedBatches.push(q.body.operations);
    const nextModel = apply(doc.model, q.body.operations);
    doc = { ...doc, revision: doc.revision + 1, currentRevision: doc.revision + 1, model: nextModel, sha256: digest(Buffer.from(JSON.stringify(nextModel))) };
    r.json({ document: doc });
  });
  const platform = process.env.OSHAL_KERNEL_PLATFORM || process.env.OSHAL_PLATFORM_ROOT;
  if (platform && existsSync(join(platform, 'src/shared/ui/js/editor-foundation.js'))) {
    app.use('/shared/ui', express.static(join(platform, 'src/shared/ui')));
    app.use('/cockpit/css/themes', express.static(join(platform, 'src/pages/cockpit/css/themes')));
  } else {
    app.get('/shared/ui/css/:f', (_q, r) => r.type('text/css').send('html,body{max-width:100vw;overflow-x:hidden}'));
    app.get('/shared/ui/js/surface-theme.js', (_q, r) => r.type('text/javascript').send(''));
    app.get('/shared/ui/js/:f', (_q, r) => r.type('text/javascript').send('export function createEditorFoundation(){return{refresh(){},flushPending(){},discardPending(){},hasPending(){return false;},destroy(){}};}export function createEditorAssistant(){return{element:document.createElement("div"),refresh(){},destroy(){}};}export function registerDocumentSession(){}'));
  }
  const server = app.listen(0, '127.0.0.1');
  return new Promise((done) => server.once('listening', () => {
    t.after(() => new Promise((end) => { server.closeAllConnections?.(); server.close(end); }));
    done({ base: `http://127.0.0.1:${server.address().port}`, savedBatches, getDoc: () => doc });
  }));
}

async function verifyViewport(browser, srv, width, height, mobile) {
  const ctx = await browser.newContext({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

  const id = srv.getDoc().id;
  await page.goto(`${srv.base}/api/publishing-studio/app?document=${id}`, { waitUntil: 'networkidle' });
  await page.locator('#spread .page-board').first().waitFor({ state: 'visible', timeout: 10000 });

  await page.locator('[data-item="frame1"]').first().click();
  // Type long multi-paragraph text that flows across frame1 -> frame2 AND overflows frame2 before Render
  const longText = Array.from({ length: 42 }, (_, i) => `Paragraph ${i + 1}: linked story text flows live across frames before any PDF render runs.`).join('\n');
  await page.evaluate((txt) => {
    const ta = document.getElementById('story-text');
    ta.value = txt;
    ta.dispatchEvent(new Event('input', { bubbles: true }));
  }, longText);

  // Page 2 linked frame draws live continuation text AND shows overset badge + warning notice
  const page2Text = await page.evaluate(() => document.querySelector('[data-text-for="frame2"]')?.textContent || '');
  assert.ok(page2Text.length > 40, `frame2 renders live flowed continuation text at ${width}px`);
  assert.equal(await page.locator('[data-item="frame2"][data-story-overflow="true"]').count(), 1, 'frame2 flagged overflowing');
  assert.equal(await page.locator('.pub-overset-badge[data-overset-for="frame2"]').count(), 1, 'overset + badge rendered');
  assert.equal(await page.locator('#story-overflow-note').evaluate((n) => n.hidden), false, '#story-overflow-note unhidden before Render');
  if (!mobile) assert.equal(await page.locator('#story-overflow-note').isVisible(), true, '#story-overflow-note visible on desktop inspector');
  assert.match((await page.locator('#story-overflow-note').textContent()) || '', /overflows its last linked frame/i);

  // Shortening text clears overset cleanly
  await page.evaluate(() => {
    const ta = document.getElementById('story-text');
    ta.value = 'Short story fits on page one.';
    ta.dispatchEvent(new Event('input', { bubbles: true }));
  });
  assert.equal(await page.locator('.pub-overset-badge').count(), 0, 'overset badge clears when text fits');
  assert.equal(await page.locator('#story-overflow-note').evaluate((n) => n.hidden), true, 'overflow notice hides when text fits');

  // Add page emits compact add-page operation (NOT full replace-layout) and saves cleanly
  const beforeCount = srv.savedBatches.length;
  await page.evaluate(() => document.getElementById('add-page').click());
  await page.evaluate(() => document.getElementById('save').click());
  await page.waitForFunction(() => document.getElementById('save-state')?.textContent === 'Saved', { timeout: 5000 });
  const lastOps = srv.savedBatches.at(-1) || [];
  assert.ok(lastOps.some((o) => o.op === 'add-page'), `workbench emits compact add-page op: ${JSON.stringify(lastOps)}`);
  assert.equal(lastOps.some((o) => o.op === 'replace-layout'), false, 'never falls back to full replace-layout on Add page');

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(overflow <= 1, `zero horizontal overflow at ${width}px (delta=${overflow})`);
  assert.deepEqual(errors, [], `zero console/page errors at ${width}px: ${errors.join('; ')}`);
  await ctx.close();
}

test('add-page, remove-page, add-object, and remove-object enforce closed schema bounds and stay compact under 16 KiB', () => {
  const base = initial('Compact Ops Brochure', 2);
  const c = editingContract();
  assert.deepEqual(Object.keys(c.operationSchemas), CONTRACT.operations);
  for (const op of ['add-page', 'remove-page', 'add-object', 'remove-object']) {
    assert.ok(CONTRACT.operations.includes(op), `CONTRACT.operations includes ${op}`);
    assert.ok(Object.hasOwn(c.operationSchemas, op), `operationSchemas includes ${op}`);
  }

  const addPageOp = { op: 'add-page', page: 'page3', copyFromPage: 'page2' };
  assert.ok(Buffer.byteLength(JSON.stringify([addPageOp])) < 120, 'add-page payload stays tiny');
  const m1 = apply(base, [addPageOp]);
  assert.deepEqual(m1.pages.map((p) => p.id), ['page1', 'page2', 'page3']);

  const asset = { id: 'photo1', sha256: 'a'.repeat(64), bytes: 1024, mime: 'image/png' };
  const m2 = apply(m1, [
    { op: 'add-object', page: 'page3', object: { id: 'box1', kind: 'rect', x: 36, y: 72, width: 120, height: 60, color: [10, 40, 120] } },
    { op: 'add-object', page: 'page3', object: { id: 'img1', kind: 'image', x: 180, y: 72, width: 120, height: 80, assetId: 'photo1' }, asset },
  ]);
  assert.deepEqual(m2.pages[2].objects.map((o) => o.id), ['box1', 'img1']);
  assert.equal(m2.assets.length, 1);

  assert.throws(() => apply(m2, [{ op: 'add-object', page: 'page3', object: { id: 'img2', kind: 'image', x: 36, y: 180, width: 80, height: 60, assetId: 'photo1' }, asset: { ...asset, sha256: 'b'.repeat(64) } }]), { code: 'publishing_asset_changed' });

  const m3 = apply(m2, [{ op: 'remove-object', page: 'page3', object: 'box1' }, { op: 'remove-page', page: 'page3' }]);
  assert.deepEqual(m3.pages.map((p) => p.id), ['page1', 'page2']);
  assert.deepEqual(validate(m3), m3);

  // Removing a page that holds a linked frame relinks the remaining story frames cleanly
  const m4 = apply(m3, [{ op: 'remove-page', page: 'page2' }]);
  assert.deepEqual(m4.pages.map((p) => p.id), ['page1']);
  assert.equal(m4.pages[0].frames[0].nextFrame, null);
  assert.throws(() => apply(m4, [{ op: 'remove-page', page: 'page1' }]), { code: 'publishing_model_invalid' });
  assert.throws(() => apply(m4, [{ op: 'remove-object', page: 'page1', object: 'nope' }]), { code: 'publishing_object_missing' });
  assert.throws(() => apply(initial('Full', 8), [{ op: 'add-page' }]), { code: 'publishing_capacity' });
});

test('story-flow distributes linked story paragraphs across frames and detects pre-render overset accurately', () => {
  const m = initial('Two Frame Flow', 2);
  assert.deepEqual(orderedStoryFrames(m, m.stories[0]).map((f) => f.id), ['frame1', 'frame2']);
  const fit = flowStoryAcrossFrames(m, m.stories[0]);
  assert.equal(fit.overflowing, false);
  assert.equal(fit.overflowChars, 0);
  assert.equal(fit.frames.get('frame1').paragraphs.length, 1);
  assert.equal(fit.frames.get('frame2').paragraphs.length, 0);

  const big = structuredClone(m);
  big.stories[0].paragraphs = Array.from({ length: 45 }, (_, i) => ({
    style: 'body',
    runs: [{ style: 'default', text: `Section ${i + 1}: flowing linked paragraphs across two frames before rendering.` }],
  }));
  const spilled = flowStoryAcrossFrames(big, big.stories[0]);
  assert.ok(spilled.frames.get('frame1').paragraphs.length > 0);
  assert.ok(spilled.frames.get('frame2').paragraphs.length > 0, 'overflow continues live into frame2');
  assert.equal(spilled.overflowing, true);
  assert.ok(spilled.overflowChars > 0);
  assert.equal(spilled.lastFrameId, 'frame2');
  assert.equal(spilled.frames.get('frame2').truncated, true);
});

test('desktop 1440x900 & phone 412x915: live linked-frame flow, pre-render overset indicator, and compact add-page op', async (t) => {
  const srv = await makeServer(t);
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  for (const [w, h, mobile] of [[1440, 900, false], [412, 915, true]]) {
    await verifyViewport(browser, srv, w, h, mobile);
  }
});

async function verifyCatalogViewport(browser, srv, width, height, mobile) {
  const ctx = await browser.newContext({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

  await page.goto(`${srv.base}/api/publishing-studio/app`, { waitUntil: 'networkidle' });
  await page.locator('#pub-catalog-bar:not([hidden])').waitFor({ state: 'visible', timeout: 10000 });
  await page.waitForFunction(() => document.querySelectorAll('#documents .pub-card').length === 3);

  const chipTexts = await page.locator('#pub-catalog-chips .pub-catalog-chip').allInnerTexts();
  assert.equal(chipTexts.length, 4);
  assert.equal(chipTexts[0], '3/3 publications');
  assert.equal(chipTexts[1], '7 revisions');
  assert.equal(chipTexts[2], '2 multi-rev');

  assert.equal(await page.locator('#publications button.primary').count(), 1, '#new-publication stays sole primary button');
  assert.equal(await page.locator('#publications button.primary').first().getAttribute('id'), 'new-publication');

  await page.selectOption('#pub-catalog-sort', 'title_asc');
  const firstAlpha = await page.locator('#documents .pub-card-title').first().innerText();
  assert.equal(firstAlpha, '+Annual Field Guide');

  await page.fill('#pub-catalog-search', 'Brochure');
  assert.equal(await page.locator('#documents .pub-card').count(), 1);
  const csvHref = await page.getAttribute('#pub-export-csv', 'href');
  const jsonHref = await page.getAttribute('#pub-export-json', 'href');
  assert.equal(csvHref, '/api/publishing-studio/catalog/export.csv?q=Brochure&sort=title_asc');
  assert.equal(jsonHref, '/api/publishing-studio/catalog/export.json?q=Brochure&sort=title_asc');

  const [csvResp, jsonResp, headCsv] = await Promise.all([
    ctx.request.get(`${srv.base}${csvHref}`),
    ctx.request.get(`${srv.base}${jsonHref}`),
    ctx.request.head(`${srv.base}${csvHref}`),
  ]);
  assert.equal(csvResp.status(), 200);
  assert.equal(csvResp.headers()['content-disposition'], 'attachment; filename="publishing-documents.csv"');
  assert.match(await csvResp.text(), /"'=CMD Spring, Brochure",4/);
  assert.equal(jsonResp.status(), 200);
  assert.equal(JSON.parse(await jsonResp.text()).summary.matched, 1);
  assert.equal(headCsv.status(), 200);
  assert.equal(headCsv.headers()['cache-control'], 'private, no-store');

  await page.locator('#pub-catalog-search').focus();
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#pub-catalog-search').inputValue(), '', 'Escape clears #pub-catalog-search');
  assert.equal(await page.locator('#documents .pub-card').count(), 3);

  await page.click('#pub-catalog-clear');
  assert.equal(await page.locator('#pub-catalog-sort').inputValue(), 'updated_desc');

  const metrics = await page.evaluate(() => {
    const skip = document.querySelector('.pub-skip-link');
    const main = document.getElementById('pub-main');
    const overflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
    const sels = ['#pub-catalog-search', '#pub-catalog-sort', '#pub-catalog-clear', '#pub-export-csv', '#pub-export-json'];
    const boxes = sels.map((sel) => {
      const el = document.querySelector(sel);
      const r = el.getBoundingClientRect();
      return { sel, width: Math.round(r.width), height: Math.round(r.height), fontSize: parseFloat(getComputedStyle(el).fontSize || '0') };
    });
    return { skipHref: skip?.getAttribute('href'), hasMain: Boolean(main), overflow, boxes };
  });
  assert.equal(metrics.skipHref, '#pub-main');
  assert.equal(metrics.hasMain, true);
  assert.ok(metrics.overflow <= 1, `catalog overflow ${metrics.overflow}px at ${width}px`);
  if (mobile) {
    for (const b of metrics.boxes) {
      assert.ok(b.height >= 44, `phone ${b.sel} height ${b.height}px < 44px`);
      assert.ok(b.width >= 44, `phone ${b.sel} width ${b.width}px < 44px`);
      if (['#pub-catalog-search', '#pub-catalog-sort'].includes(b.sel)) {
        assert.ok(b.fontSize >= 16, `phone ${b.sel} fontSize ${b.fontSize}px < 16px`);
      }
    }
  }
  assert.deepEqual(errors, [], `catalog zero browser errors at ${width}px: ${errors.join('; ')}`);
  await ctx.close();
}

test('desktop 1440x900 & phone 412x915: publications catalog filter, sort, Escape/Clear, native GET/HEAD exports, and a11y', async (t) => {
  const srv = await makeServer(t);
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  for (const [w, h, mobile] of [[1440, 900, false], [412, 915, true]]) {
    await verifyCatalogViewport(browser, srv, w, h, mobile);
  }
});
