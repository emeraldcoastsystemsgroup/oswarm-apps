import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { requireRuntime } from '../fixtures/runtime.mjs';

const PKG_DIR = resolve(import.meta.dirname, '../..');
const repoRoot = resolve(PKG_DIR, '..');
const platformRoot = process.env.OSHAL_PLATFORM_ROOT || resolve(repoRoot, '../oshal-kernel/platform');
const express = requireRuntime('express');
const { chromium } = requireRuntime('playwright');

// Valid 1x1 white PNG for fast deterministic page previews
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2mQAAAAASUVORK5CYII=',
  'base64',
);

async function startHarness() {
  const srcAId = randomUUID();
  const srcBId = randomUUID();
  const docId = randomUUID();
  const pageIds = Array.from({ length: 5 }, () => randomUUID());
  const makePageMeta = (n) => Array.from({ length: n }, (_, index) => ({
    index, cropBox: [0, 0, 612, 792], rotation: 0, objects: [], objectCount: 0,
  }));
  const srcA = { id: srcAId, title: 'Primary Contract', bytes: 1024, sha256: 'a'.repeat(64), pages: makePageMeta(5), fields: [] };
  const srcB = { id: srcBId, title: 'Exhibit Appendix', bytes: 1024, sha256: 'b'.repeat(64), pages: makePageMeta(4), fields: [] };
  const docModel = {
    pages: pageIds.map((id, index) => ({ id, source: srcAId, index, rotation: 0 })),
    annotations: [],
    fields: {},
  };
  const inspection = { pages: makePageMeta(5), fields: [] };
  const submittedBatches = [];

  const app = express();
  app.use(express.json());
  app.use('/shared/ui', express.static(resolve(platformRoot, 'src/shared/ui')));
  app.use('/cockpit', express.static(resolve(platformRoot, 'src/pages/cockpit')));
  app.get('/ui/kernel/table.js', (_req, res) => res.type('text/javascript').send(''));
  app.get('/api/pdf-workbench/app', (_req, res) => res.sendFile(resolve(PKG_DIR, 'tools/workbench.html')));
  app.get('/api/pdf-workbench/ui/:file', (req, res) => {
    const file = String(req.params.file);
    res.type(file.endsWith('.css') ? 'text/css' : 'text/javascript').sendFile(resolve(PKG_DIR, 'tools', file));
  });
  app.get('/api/pdf-workbench/permissions', (_req, res) => res.json({
    permissions: { view: true, read: true, create: true, change: true, delete: true, export: true, ocr: true, 'job.read': true, 'job.manage': true },
  }));
  app.get('/api/pdf-workbench/preferences', (_req, res) => res.json({ preferences: { viewMode: 'continuous', nightMode: false } }));
  app.put('/api/pdf-workbench/preferences', (req, res) => res.json({ preferences: req.body }));
  app.get('/api/pdf-workbench/documents', (_req, res) => res.json({
    documents: [{ id: docId, title: 'Primary Contract', revision: 1, currentRevision: 1, pageCount: 5, updatedAt: '2026-12-19T12:00:00.000Z' }],
  }));
  app.get('/api/pdf-workbench/sources', (_req, res) => res.json({ sources: [srcA, srcB] }));
  app.get('/api/pdf-workbench/image-assets', (_req, res) => res.json({ assets: [] }));
  app.get('/api/pdf-workbench/documents/:id', (_req, res) => res.json({
    document: { id: docId, title: 'Primary Contract', revision: 1, currentRevision: 1, model: docModel, inspection },
    history: [{ revision: 1, createdAt: '2026-12-19T12:00:00.000Z' }],
  }));
  app.get('/api/pdf-workbench/documents/:id/editing-sources', (_req, res) => res.json({
    sources: [srcA, srcB],
    inspection,
  }));
  app.get('/api/pdf-workbench/documents/:id/pages/:page/preview', (_req, res) => res.type('image/png').send(TINY_PNG));
  app.get('/api/pdf-workbench/documents/:id/pages/:page/words', (_req, res) => res.json({ words: [] }));
  app.post('/api/pdf-workbench/documents/:id/revisions', (req, res) => {
    submittedBatches.push(req.body);
    res.status(202).json({ job: { id: randomUUID(), state: 'ready', document: docId, revision: 2 } });
  });
  app.get('/api/pdf-workbench/jobs/:id', (req, res) => res.json({
    job: { id: req.params.id, state: 'ready', document: docId, revision: 2 },
  }));
  app.get('/api/jarvis/conversations', (_req, res) => res.json({ conversations: [] }));
  app.get('/api/settings/providers', (_req, res) => res.json({ providers: [] }));
  app.get('/favicon.ico', (_req, res) => res.sendStatus(204));

  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { server, baseUrl: `http://127.0.0.1:${server.address().port}`, docId, srcAId, srcBId, pageIds, submittedBatches };
}

test('CREATE-TOOL-PDF-WORKBENCH-09 desktop 1440x900: drag page 5 before page 2, rotate left & right, insert pages 2-3 of Source B after page 1', async () => {
  const { server, baseUrl, docId, srcBId, pageIds, submittedBatches } = await startHarness();
  const browser = await chromium.launch({ headless: true });
  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    try {
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));

      await page.goto(`${baseUrl}/api/pdf-workbench/app?document=${docId}`, { waitUntil: 'networkidle' });
      await page.waitForFunction(() => document.querySelectorAll('#pages > .page').length === 5);

      // Open Pages sheet
      await page.getByRole('button', { name: /Pages/ }).click();
      const sheet = page.locator('dialog.ds-layer[open][data-pdf-sheet="pages"]');
      await sheet.waitFor({ state: 'visible' });
      assert.equal(await sheet.locator('.pdf-page-tile').count(), 5);

      // 1. Drag page 5 (index 4) before page 2 (index 1)
      const tile5 = sheet.locator('.pdf-page-tile').nth(4);
      const tile2 = sheet.locator('.pdf-page-tile').nth(1);
      await tile5.dragTo(tile2);
      await page.waitForFunction((expected) => {
        const ids = [...document.querySelectorAll('dialog[data-pdf-sheet="pages"] .pdf-page-tile')].map((n) => n.dataset.pageId);
        return JSON.stringify(ids) === JSON.stringify(expected);
      }, [pageIds[0], pageIds[4], pageIds[1], pageIds[2], pageIds[3]]);

      // 2. Select page 1 in sheet, click Rotate left (270°), then Rotate right (90°)
      const refreshed = page.locator('dialog.ds-layer[open][data-pdf-sheet="pages"]');
      await refreshed.locator('.pdf-page-tile').nth(0).locator('input[type="checkbox"]').check();
      await refreshed.locator('#rotate-left').click();
      await refreshed.locator('#rotate').click();

      // 3. Choose Exhibit Appendix (Source B), enter "2-3", pick "After page 1", click Insert pages
      await refreshed.locator('#sources').selectOption(srcBId);
      await refreshed.locator('#merge-pages').fill('2-3');
      await refreshed.locator('#merge-position').selectOption('after:1');
      await refreshed.locator('#merge').click();
      await page.waitForFunction(() => (document.getElementById('status')?.textContent || '').includes('Queued insert of pages 2, 3 at position 2'));

      // Close sheet and press Save to inspect the exact submitted operations array
      await refreshed.getByRole('button', { name: 'Done' }).click();
      await sheet.waitFor({ state: 'detached' });
      await page.locator('#save').click();
      await page.waitForFunction(() => (document.getElementById('status')?.textContent || '').length > 0);
      await new Promise((r) => setTimeout(r, 150));

      assert.equal(submittedBatches.length, 1);
      const ops = submittedBatches[0].operations;
      assert.deepEqual(ops[0], { op: 'reorder', pageIds: [pageIds[0], pageIds[4], pageIds[1], pageIds[2], pageIds[3]] });
      assert.deepEqual(ops[1], { op: 'rotate', page: pageIds[0], degrees: 270 });
      assert.deepEqual(ops[2], { op: 'rotate', page: pageIds[0], degrees: 90 });
      assert.deepEqual(ops[3], { op: 'merge', source: srcBId, indices: [1, 2], position: 1 });

      const ov = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
      assert.ok(ov.sw <= ov.iw + 2, `desktop overflow ${ov.sw} > ${ov.iw}`);
      assert.deepEqual(errors, []);
    } finally {
      await ctx.close();
    }
  } finally {
    await browser.close();
    await new Promise((r) => server.close(r));
  }
});

test('CREATE-TOOL-PDF-WORKBENCH-09 phone 412x915 touch: Move-to reorder, Rotate left, selective positional insert, >=44px targets, zero overflow', async () => {
  const { server, baseUrl, docId, srcBId, pageIds } = await startHarness();
  const browser = await chromium.launch({ headless: true });
  try {
    const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });
    try {
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));

      await page.goto(`${baseUrl}/api/pdf-workbench/app?document=${docId}`, { waitUntil: 'networkidle' });
      await page.waitForFunction(() => document.querySelectorAll('#pages > .page').length === 5);

      await page.getByRole('button', { name: /Pages/ }).tap();
      const sheet = page.locator('dialog.ds-layer[open][data-pdf-sheet="pages"]');
      await sheet.waitFor({ state: 'visible' });

      // Move page 5 to position 2 via touch-friendly Move-to selector
      await sheet.locator('.pdf-page-tile').nth(4).locator('.pdf-page-move-to').selectOption('1');
      await page.waitForFunction((expected) => {
        const ids = [...document.querySelectorAll('dialog[data-pdf-sheet="pages"] .pdf-page-tile')].map((n) => n.dataset.pageId);
        return JSON.stringify(ids) === JSON.stringify(expected);
      }, [pageIds[0], pageIds[4], pageIds[1], pageIds[2], pageIds[3]]);

      const refreshed = page.locator('dialog.ds-layer[open][data-pdf-sheet="pages"]');
      // Verify >= 44px touch targets on key phone controls
      for (const sel of ['#rotate-left', '#rotate', '#merge-pages', '#merge-position', '#merge', '.pdf-page-move-to']) {
        const box = await refreshed.locator(sel).first().boundingBox();
        assert.ok(box && box.height >= 43.5, `phone ${sel} height=${box?.height} must be >= 44px`);
      }

      // Select page 1, rotate left, insert pages 2-3 of Source B after page 1
      await refreshed.locator('.pdf-page-tile').nth(0).locator('input[type="checkbox"]').check();
      await refreshed.locator('#rotate-left').tap();
      await refreshed.locator('#sources').selectOption(srcBId);
      await refreshed.locator('#merge-pages').fill('2-3');
      await refreshed.locator('#merge-position').selectOption('after:1');
      await refreshed.locator('#merge').tap();
      await page.waitForFunction(() => (document.getElementById('status')?.textContent || '').includes('Queued insert of pages 2, 3 at position 2'));

      const ov = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
      assert.ok(ov.sw <= ov.iw + 2, `phone overflow ${ov.sw} > ${ov.iw}`);
      assert.deepEqual(errors, []);
    } finally {
      await ctx.close();
    }
  } finally {
    await browser.close();
    await new Promise((r) => server.close(r));
  }
});
