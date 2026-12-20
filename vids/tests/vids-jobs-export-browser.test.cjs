'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

function loadPlaywright() {
  const roots = [
    process.env.STORE_CI_TOOLCHAIN,
    process.env.OSHAL_CORE_ROOT && path.join(process.env.OSHAL_CORE_ROOT, 'node_modules'),
    path.resolve(__dirname, '../../scripts/toolchain/node_modules'),
  ].filter(Boolean);
  for (const root of roots) {
    const candidate = path.join(root, 'playwright');
    if (fs.existsSync(candidate)) return require(candidate);
  }
  return require('playwright');
}

const { chromium } = loadPlaywright();
const PKG = path.resolve(__dirname, '..');
const exportMod = require(path.join(PKG, 'routes', 'vids-jobs-export.js'));
const ORIGIN = 'http://127.0.0.1:42422';

function loadStudioHtml() {
  const source = fs.readFileSync(path.join(PKG, 'routes', 'vids-routes.js'), 'utf8').match(/`(<!doctype html>[\s\S]*?<\/html>)`/i)[1];
  return new Function(`return \`${source}\`;`)();
}

const JOBS = [
  {
    job_id: '11111111-1111-4111-8111-111111111111',
    status: 'done',
    idea: '=Sunset harbor, "4K"',
    orientation: 'Landscape',
    insert_mode: 'Insert',
    client_id: 'w-1',
    created_at: '2026-12-19T12:00:00.000Z',
  },
  {
    job_id: '22222222-2222-4222-8222-222222222222',
    status: 'failed',
    idea: 'Portrait launch intro',
    orientation: 'Portrait',
    insert_mode: 'brand',
    client_id: 'w-2',
    created_at: '2026-12-19T11:00:00.000Z',
  },
  {
    job_id: '33333333-3333-4333-8333-333333333333',
    status: 'queued',
    idea: 'Square teaser clip',
    orientation: 'Square',
    insert_mode: 'story',
    client_id: 'w-1',
    created_at: '2026-12-19T10:00:00.000Z',
  },
];

let browser;
before(async () => { browser = await chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

for (const [label, viewport, isMobile] of [
  ['desktop 1440x900', { width: 1440, height: 900 }, false],
  ['phone 412x915', { width: 412, height: 915 }, true],
]) {
  test(`${label}: Vids Saved jobs filter bar narrows rows, syncs CSV link, downloads formula-safe CSV, and meets >= 44px`, async () => {
    const html = loadStudioHtml();
    const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
    });

    await context.route(`${ORIGIN}/**`, (route) => {
      const u = new URL(route.request().url());
      if (u.pathname === '/api/vids/app') {
        return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html });
      }
      if (u.pathname === '/api/vids/jobs') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ workers: [{ clientId: 'w-1', name: 'Fixture worker', status: 'online' }], jobs: JOBS }),
        });
      }
      if (u.pathname.endsWith('/artifact')) {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ artifact: null, attach: { available: false, detail: 'fixture' } }) });
      }
      if (u.pathname === '/api/vids/jobs/export.csv' || u.pathname === '/api/vids/jobs/export.json') {
        const parsed = exportMod.parseJobFilters({
          status: u.searchParams.get('status') || 'all',
          orientation: u.searchParams.get('orientation') || 'all',
          sort: u.searchParams.get('sort') || 'newest',
          q: u.searchParams.get('q') || '',
        });
        const filters = parsed.ok ? parsed.filters : { status: 'all', orientation: 'all', sort: 'newest', q: '' };
        const rows = exportMod.filterVidsJobs(JOBS, filters);
        const isJson = u.pathname.endsWith('.json');
        return route.fulfill({
          status: 200,
          headers: {
            'content-type': isJson ? 'application/json; charset=utf-8' : 'text/csv; charset=utf-8',
            'content-disposition': isJson ? 'attachment; filename="vids-jobs.json"' : 'attachment; filename="vids-jobs.csv"',
            'cache-control': 'private, no-store',
            'x-content-type-options': 'nosniff',
          },
          body: isJson ? JSON.stringify(exportMod.buildVidsJobsExportJson(JOBS, rows, filters)) : exportMod.vidsJobsToCsv(rows),
        });
      }
      if (u.pathname === '/shared/ui/js/editor-foundation.js') {
        return route.fulfill({
          status: 200,
          contentType: 'application/javascript',
          body: 'export function createEditorFoundation(){return{refresh(){},hasPending(){return false;},flushPending(){return Promise.resolve();},discardPending(){},destroy(){}};}',
        });
      }
      if (u.pathname === '/api/vids/source-project-editor.mjs') {
        return route.fulfill({
          status: 200,
          contentType: 'application/javascript',
          body: 'export function createVidsSourceEditor(){return{getState(){return{};},getSelection(){return{};},getProperties(){return[];},applyProperty(){},prepareGeneration:async()=>({prompt:"",orientation:"Landscape",insertMode:"Insert"}),actions:{},destroy(){}};}',
        });
      }
      if (u.pathname.endsWith('.css')) return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
      if (/\.(m?js)$/.test(u.pathname)) {
        const body = u.pathname.includes('app-handoff')
          ? 'export function receiveHandoff(){}'
          : u.pathname.includes('app-workflows')
            ? 'export function mountConnectedActions(){return Promise.resolve();}'
            : '';
        return route.fulfill({ status: 200, contentType: 'application/javascript', body });
      }
      return route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
    });

    try {
      await page.goto(`${ORIGIN}/api/vids/app`, { waitUntil: 'load' });
      await page.waitForSelector('#rows tr[data-job-status]');

      const initial = await page.evaluate(() => ({
        visibleRows: [...document.querySelectorAll('#rows tr[data-job-status]')].filter((r) => !r.hidden).length,
        countText: document.getElementById('vidsJobCount')?.textContent.trim(),
        breakdownText: document.getElementById('vidsJobBreakdown')?.textContent.trim(),
        csvHref: document.getElementById('vidsExportCsv')?.getAttribute('href'),
        jsonHref: document.getElementById('vidsExportJson')?.getAttribute('href'),
        skipHref: document.querySelector('a.vids-skip-link')?.getAttribute('href'),
        scopedHeaders: document.querySelectorAll('thead th[scope="col"]').length,
        overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
        controls: [...document.querySelectorAll('#vidsJobTools select, #vidsJobTools input, #vidsJobTools a')].map((el) => ({
          id: el.id,
          h: Math.round(el.getBoundingClientRect().height),
        })),
      }));
      assert.equal(initial.visibleRows, 3);
      assert.equal(initial.countText, '3 jobs');
      assert.equal(initial.breakdownText, '1 done · 1 queued · 1 failed');
      assert.equal(initial.csvHref, '/api/vids/jobs/export.csv');
      assert.equal(initial.jsonHref, '/api/vids/jobs/export.json');
      assert.equal(initial.skipHref, '#prompt');
      assert.equal(initial.scopedHeaders, 6);
      assert.equal(initial.overflowX, false, `zero horizontal overflow at ${label}`);
      for (const ctrl of initial.controls) {
        assert.ok(ctrl.h >= 44, `${label}: ${ctrl.id} height >= 44px (got ${ctrl.h}px)`);
      }

      // Sort oldest first and verify deterministic row order.
      await page.selectOption('#vidsJobSort', 'oldest');
      const sortedIds = await page.evaluate(() => [...document.querySelectorAll('#rows tr[data-job-status] button[data-select-job]')].map((b) => b.dataset.selectJob));
      assert.deepEqual(sortedIds, [
        '33333333-3333-4333-8333-333333333333',
        '22222222-2222-4222-8222-222222222222',
        '11111111-1111-4111-8111-111111111111',
      ]);

      // Filter by status=done, orientation=Landscape, sort=oldest & search=sunset.
      await page.selectOption('#vidsJobStatusFilter', 'done');
      await page.selectOption('#vidsJobOrientationFilter', 'Landscape');
      await page.fill('#vidsJobSearch', 'sunset');
      const filtered = await page.evaluate(() => ({
        visibleRows: [...document.querySelectorAll('#rows tr[data-job-status]')].filter((r) => !r.hidden).length,
        countText: document.getElementById('vidsJobCount')?.textContent.trim(),
        breakdownText: document.getElementById('vidsJobBreakdown')?.textContent.trim(),
        csvHref: document.getElementById('vidsExportCsv')?.getAttribute('href'),
        jsonHref: document.getElementById('vidsExportJson')?.getAttribute('href'),
      }));
      assert.equal(filtered.visibleRows, 1);
      assert.equal(filtered.countText, 'Showing 1 of 3 jobs');
      assert.equal(filtered.breakdownText, '1 done');
      assert.equal(filtered.csvHref, '/api/vids/jobs/export.csv?status=done&orientation=Landscape&q=sunset&sort=oldest');
      assert.equal(filtered.jsonHref, '/api/vids/jobs/export.json?status=done&orientation=Landscape&q=sunset&sort=oldest');

      // Direct CSV and JSON links serve formula-safe / allowlisted attachment downloads.
      const csvCheck = await page.evaluate(async (href) => {
        const res = await fetch(href);
        return { status: res.status, disp: res.headers.get('content-disposition'), cc: res.headers.get('cache-control'), body: await res.text() };
      }, filtered.csvHref);
      assert.equal(csvCheck.status, 200);
      assert.match(csvCheck.disp, /attachment; filename="vids-jobs\.csv"/);
      assert.equal(csvCheck.cc, 'private, no-store');
      assert.ok(csvCheck.body.includes('"\'=Sunset harbor, ""4K"""'));

      const jsonCheck = await page.evaluate(async (href) => {
        const res = await fetch(href);
        return { status: res.status, disp: res.headers.get('content-disposition'), cc: res.headers.get('cache-control'), body: await res.json() };
      }, filtered.jsonHref);
      assert.equal(jsonCheck.status, 200);
      assert.match(jsonCheck.disp, /attachment; filename="vids-jobs\.json"/);
      assert.equal(jsonCheck.cc, 'private, no-store');
      assert.equal(jsonCheck.body.summary.matched, 1);
      assert.equal(jsonCheck.body.jobs[0].jobId, '11111111-1111-4111-8111-111111111111');

      assert.deepEqual(errors, [], `zero console/page errors: ${errors.join('; ')}`);
    } finally {
      await context.close();
    }
  });
}
