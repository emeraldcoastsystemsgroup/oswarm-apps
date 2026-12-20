import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { requireRuntime } from '../fixtures/runtime.mjs';
import {
  searchDocumentPages, buildAnnotationsCsv, buildAnnotationsJson,
  annotationsCsvFilename, annotationsJsonFilename,
} from '../../tools/search-and-report.mjs';

const PKG_DIR = resolve(import.meta.dirname, '../..');
const repoRoot = resolve(PKG_DIR, '..');
const platformRoot = process.env.OSHAL_PLATFORM_ROOT || resolve(repoRoot, '../oshal-kernel/platform');
const express = requireRuntime('express');
const { chromium } = requireRuntime('playwright');

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2mQAAAAASUVORK5CYII=',
  'base64',
);

function buildFixtureState() {
  const srcId = randomUUID(), docId = randomUUID();
  const pageIds = Array.from({ length: 3 }, () => randomUUID());
  const makePageMeta = n => Array.from({ length: n }, (_, index) => ({
    index, cropBox: [0, 0, 612, 792], rotation: 0, objects: [], objectCount: 0,
  }));
  const pagesText = [
    { page: 0, text: 'Clause 1 covers delivery terms. Subclause 1.1 sets fees.' },
    { page: 1, text: 'Review clause 2 for warranty coverage.' },
    { page: 2, text: 'Final signature clause concludes this contract.' },
  ];
  const src = { id: srcId, title: 'Primary Contract', bytes: 1024, sha256: 'a'.repeat(64), pages: makePageMeta(3), fields: [] };
  const docModel = {
    pages: pageIds.map((id, index) => ({ id, source: srcId, index, rotation: 0 })),
    annotations: [
      { id: randomUUID(), page: pageIds[0], kind: 'text', color: 'ffcc00', text: '=HYPERLINK("bad")', rect: [20, 40, 180, 90] },
      { id: randomUUID(), page: pageIds[1], kind: 'highlight', color: '2563eb', text: 'Key warranty clause', rect: [25, 100, 220, 120] },
    ],
    fields: {},
  };
  const docObj = { id: docId, title: 'Primary Contract', revision: 1, currentRevision: 1, model: docModel, inspection: { pages: makePageMeta(3), fields: [] } };
  return { docId, src, docObj, pagesText };
}

async function startHarness() {
  const { docId, src, docObj, pagesText } = buildFixtureState();
  const app = express();
  app.use(express.json());
  app.use('/shared/ui', express.static(resolve(platformRoot, 'src/shared/ui')));
  app.use('/cockpit', express.static(resolve(platformRoot, 'src/pages/cockpit')));
  app.get('/ui/kernel/table.js', (_req, res) => res.type('text/javascript').send(''));
  app.get('/api/jarvis/', (_req, res) => res.type('html').send('<!doctype html><html><body></body></html>'));
  app.get('/favicon.ico', (_req, res) => res.sendStatus(204));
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
  app.get('/api/pdf-workbench/documents', (_req, res) => res.json({ documents: [{ id: docId, title: 'Primary Contract', revision: 1, currentRevision: 1, pageCount: 3, updatedAt: '2026-12-19T12:00:00.000Z' }] }));
  app.get('/api/pdf-workbench/sources', (_req, res) => res.json({ sources: [src] }));
  app.get('/api/pdf-workbench/image-assets', (_req, res) => res.json({ assets: [] }));
  app.get('/api/pdf-workbench/documents/:id', (_req, res) => res.json({ document: docObj, history: [{ revision: 1, createdAt: '2026-12-19T12:00:00.000Z' }] }));
  app.get('/api/pdf-workbench/documents/:id/editing-sources', (_req, res) => res.json({ sources: [src], inspection: docObj.inspection }));
  app.get('/api/pdf-workbench/documents/:id/pages/:page/preview', (_req, res) => res.type('image/png').send(TINY_PNG));
  app.get('/api/pdf-workbench/documents/:id/pages/:page/words', (_req, res) => res.json({ words: [] }));
  app.get('/api/pdf-workbench/documents/:id/text', (_req, res) => res.json({ pages: pagesText }));
  app.get('/api/pdf-workbench/documents/:id/search', (req, res) => {
    const found = searchDocumentPages(pagesText, String(req.query.q ?? '').trim(), { caseSensitive: req.query.caseSensitive === '1', wholeWord: req.query.wholeWord === '1', maxMatches: 50 });
    res.json({ ok: true, documentId: docId, revision: 1, ...found });
  });
  app.get('/api/pdf-workbench/documents/:id/annotations.csv', (req, res) => {
    const filter = { kind: typeof req.query.kind === 'string' ? req.query.kind : '' };
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${annotationsCsvFilename(docObj.title)}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(buildAnnotationsCsv(docObj, filter));
  });
  app.get('/api/pdf-workbench/documents/:id/annotations.json', (req, res) => {
    const filter = { kind: typeof req.query.kind === 'string' ? req.query.kind : '' };
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${annotationsJsonFilename(docObj.title)}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(buildAnnotationsJson(docObj, filter));
  });
  const server = http.createServer(app);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return { server, origin: `http://127.0.0.1:${server.address().port}`, docId };
}

async function assertNoOverflow(page, label) {
  const box = await page.evaluate(() => ({ scrollW: document.documentElement.scrollWidth, innerW: window.innerWidth }));
  assert.ok(box.scrollW <= box.innerW + 2, `${label}: horizontal overflow scrollW=${box.scrollW} > innerW=${box.innerW}`);
}

async function exerciseSearchSheet(page, isPhone, label) {
  if (isPhone) {
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Search…', exact: true }).click();
  } else {
    await page.locator('button.pdf-search').click();
  }
  const sheet = page.locator('dialog.ds-layer[open]');
  await sheet.waitFor();
  assert.equal(await sheet.locator('#search-nav').isVisible(), false, `${label}: #search-nav hidden initially`);
  assert.equal(await sheet.locator('#search-match-list').isVisible(), false, `${label}: #search-match-list hidden initially`);
  await sheet.locator('#search').fill('clause');
  await sheet.locator('#search-button').click();
  await sheet.locator('#search-count').filter({ hasText: 'Match 1 of 4 across 3 page(s)' }).waitFor();
  assert.equal(await sheet.locator('#search-match-list button').count(), 4);
  await sheet.locator('#search-next').click();
  await sheet.locator('#search-count').filter({ hasText: 'Match 2 of 4 across 3 page(s)' }).waitFor();
  await sheet.locator('#search-next').click();
  await sheet.locator('#search-count').filter({ hasText: 'Match 3 of 4 across 3 page(s)' }).waitFor();
  await sheet.locator('#search-prev').click();
  await sheet.locator('#search-count').filter({ hasText: 'Match 2 of 4 across 3 page(s)' }).waitFor();
  await sheet.locator('#search-case').check();
  await sheet.locator('#search-word').check();
  await sheet.locator('#search').fill('Clause');
  await sheet.locator('#search-button').click();
  await sheet.locator('#search-count').filter({ hasText: 'Match 1 of 1 across 1 page(s)' }).waitFor();
  await page.goBack();
  await sheet.waitFor({ state: 'detached' });
}

async function exerciseViewport(browser, origin, docId, opts, label) {
  const ctx = await browser.newContext({ ...opts, acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
  try {
    await page.goto(`${origin}/api/pdf-workbench/app?document=${docId}`, { waitUntil: 'networkidle' });
    await page.locator('.page').first().waitFor();
    const skipLink = page.locator('a.skip-link');
    await skipLink.focus();
    const skipBox = await skipLink.boundingBox();
    assert.ok(skipBox && skipBox.height >= 44 && skipBox.y >= 0, `${label}: .skip-link visible & >=44px on focus`);
    await assertNoOverflow(page, `${label} initial`);
    await exerciseSearchSheet(page, opts.viewport.width < 800, label);
    await page.getByRole('button', { name: /Annotate/ }).click();
    await page.getByRole('button', { name: /List/ }).click();
    const annSheet = page.locator('dialog.ds-layer[open][data-pdf-sheet="annotations"]');
    await annSheet.waitFor();
    assert.match(await annSheet.locator('.pdf-ann-summary-meta').textContent(), /Showing 2 of 2 annotation\(s\) across 2 page\(s\)/);
    assert.equal(await annSheet.locator('.pdf-ann-row').count(), 2);

    // Filter via >=44px Highlight chip and verify filtered count + live JSON download.
    const hlChip = annSheet.locator('[data-ann-kind-chip="highlight"]');
    const chipBox = await hlChip.boundingBox();
    const minChipH = opts.viewport.width < 800 ? 44 : 24;
    assert.ok(chipBox && chipBox.height >= minChipH, `${label}: Highlight filter chip >= ${minChipH}px (got ${chipBox?.height})`);
    await hlChip.click();
    assert.equal(await hlChip.getAttribute('aria-pressed'), 'true');
    assert.equal(await annSheet.locator('.pdf-ann-row').count(), 1);
    const jsonLink = annSheet.locator('[data-export-annotations-json]');
    const jsonBox = await jsonLink.boundingBox();
    assert.ok(jsonBox && jsonBox.height >= 44, `${label}: Export annotations JSON height >= 44px (got ${jsonBox?.height})`);
    const [jsonDownload] = await Promise.all([page.waitForEvent('download'), jsonLink.click()]);
    assert.equal(jsonDownload.suggestedFilename(), 'primary-contract-annotations.json');
    const jsonPayload = JSON.parse(await readFile(await jsonDownload.path(), 'utf8'));
    assert.equal(jsonPayload.filteredCount, 1);
    assert.equal(jsonPayload.annotations[0].kind, 'highlight');

    // Reset to All, test live text search filter, then clear and download full formula-safe CSV.
    await annSheet.locator('[data-ann-kind-chip="all"]').click();
    await annSheet.locator('#ann-filter-q').fill('warranty');
    assert.equal(await annSheet.locator('.pdf-ann-row').count(), 1);
    await annSheet.locator('#ann-filter-q').fill('');
    assert.equal(await annSheet.locator('.pdf-ann-row').count(), 2);

    const dlLink = annSheet.locator('[data-export-annotations-csv]');
    await dlLink.waitFor();
    const dlBox = await dlLink.boundingBox();
    assert.ok(dlBox && dlBox.height >= 44, `${label}: Export annotations CSV height >= 44px (got ${dlBox?.height})`);
    const [download] = await Promise.all([page.waitForEvent('download'), dlLink.click()]);
    assert.equal(download.suggestedFilename(), 'primary-contract-annotations.csv');
    const csvText = await readFile(await download.path(), 'utf8');
    assert.match(csvText, /"'=HYPERLINK\(""bad""\)"/);
    assert.match(csvText, /Key warranty clause/);
    await assertNoOverflow(page, `${label} after download`);
    assert.deepEqual(errors, [], `${label} errors: ${errors.join('; ')}`);
  } finally {
    await ctx.close();
  }
}

test('PDF Workbench 0.4.12 skip-link, Search stepping, Annotations filter chips, and native CSV + JSON downloads pass Chromium E2E at 1440x900 and 412x915', async () => {
  const { server, origin, docId } = await startHarness();
  const browser = await chromium.launch({ headless: true });
  try {
    await exerciseViewport(browser, origin, docId, { viewport: { width: 1440, height: 900 } }, 'desktop 1440x900');
    await exerciseViewport(browser, origin, docId, { viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true }, 'phone 412x915');
  } finally {
    await browser.close();
    server.closeAllConnections();
    server.close();
  }
});
