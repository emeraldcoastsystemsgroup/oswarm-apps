import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { initial, validate, stableJSON as encode } from '../../tools/office/model.mjs';
import { applyOperations } from '../../tools/office/operations.mjs';

const PKG_DIR = resolve(import.meta.dirname, '../..');
const repoRoot = resolve(PKG_DIR, '..');
const platformRoot = process.env.OSHAL_PLATFORM_ROOT || resolve(repoRoot, '../oshal-kernel/platform');
const toolchainRequire = createRequire(resolve(repoRoot, 'scripts/toolchain/package.json'));
const express = toolchainRequire('express');
const { chromium } = toolchainRequire('playwright');
const { createOfficeEditorRoutes } = await import('../../routes/office-editor/application.mjs');

const sha = buf => createHash('sha256').update(buf).digest('hex');

function makeWorkbook() {
  let model = initial('xlsx', 'Q4 Sales Forecast');
  const s1 = model.sheets[0].id;
  model = applyOperations(model, [
    {
      op: 'paste-range', sheet: s1, from: 'A1',
      rows: [
        ['Region', 'Revenue', 'Label'],
        ['North', 150, '  alpha  '],
        ['North', 350, '+cmd|calc'],
        ['South', 200, 'beta, inc'],
      ],
    },
    { op: 'cell', sheet: s1, from: 'B5', value: '=SUMIF(A2:A4,"North",B2:B4)' },
    { op: 'cell', sheet: s1, from: 'B6', value: '=IFERROR(1/0,"No error")' },
    { op: 'cell', sheet: s1, from: 'C5', value: '=CONCAT(UPPER(TRIM(C2)),"-",COUNTIF(B2:B4,">=200"))' },
    { op: 'add-sheet', name: 'KPIs' },
  ]);
  const s2 = model.sheets[1].id;
  model = applyOperations(model, [
    { op: 'paste-range', sheet: s2, from: 'A1', rows: [['KPI', 'Value'], ['North Total', "='Sheet1'!B5"], ['Median', "=MEDIAN('Sheet1'!B2:B4)"]] },
  ]);
  return validate(model);
}

function buildPool(docId, model) {
  const encoded = encode(model), digest = sha(Buffer.from(encoded));
  return {
    async connect() {
      return {
        async query(rawSql, params = []) {
          const sql = String(rawSql).replace(/\s+/g, ' ').trim();
          if (/^(BEGIN|COMMIT|ROLLBACK|SET LOCAL|SELECT set_config)/i.test(sql)) return { rows: [] };
          if (/FROM office_editor_documents WHERE owner_key=\$1 ORDER BY/.test(sql)) {
            return { rows: [{ id: docId, title: model.title, kind: 'xlsx', current_revision: 1, updated_at: '2026-12-19T12:00:00.000Z' }] };
          }
          if (/FROM office_editor_documents WHERE owner_key=\$1 AND id=\$2/.test(sql)) {
            if (params[1] !== docId) return { rows: [] };
            return { rows: [{ id: docId, title: model.title, kind: 'xlsx', current_revision: 1, updated_at: '2026-12-19T12:00:00.000Z', original_id: null, original_name: null, original_sha256: null }] };
          }
          if (/FROM office_editor_revisions WHERE owner_key=\$1 AND document_id=\$2 AND revision=\$3/.test(sql)) {
            if (params[1] !== docId) return { rows: [] };
            return { rows: [{ revision: 1, model: encoded, sha256: digest, created_at: '2026-12-19T12:00:00.000Z' }] };
          }
          if (/SELECT revision,sha256,created_at FROM office_editor_revisions/.test(sql)) {
            if (params[1] !== docId) return { rows: [] };
            return { rows: [{ revision: 1, sha256: digest, created_at: '2026-12-19T12:00:00.000Z' }] };
          }
          return { rows: [] };
        },
        release() {},
      };
    },
  };
}

async function startHarness() {
  const docId = randomUUID(), model = makeWorkbook();
  const app = express();
  const authorization = {
    registerResource() {},
    currentActor: () => ({ isActive: true, issuer: 'https://auth.example', sub: 'alice', principalId: 'p1', tenantIds: ['t1'] }),
    authorize: async () => ({ allowed: true }),
  };
  app.use('/api/presentations/editor', createOfficeEditorRoutes({ pool: buildPool(docId, model), authorization, appPackageDir: PKG_DIR }));
  app.use('/shared/ui', express.static(resolve(platformRoot, 'src/shared/ui')));
  app.use('/cockpit/css', express.static(resolve(platformRoot, 'src/pages/cockpit/css')));
  app.use('/cockpit/js', express.static(resolve(platformRoot, 'src/pages/cockpit/js')));
  app.get('/api/jarvis/', (_req, res) => res.type('html').send('<!doctype html><html><body></body></html>'));
  app.get('/api/jarvis/conversations', (_req, res) => res.json({ conversations: [] }));
  app.get('/api/settings/providers', (_req, res) => res.json({ providers: [] }));
  app.get('/api/trial/status', (_req, res) => res.json({ active: false }));
  app.get('/favicon.ico', (_req, res) => res.sendStatus(204));
  const server = http.createServer(app);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return { server, origin: `http://127.0.0.1:${server.address().port}`, docId };
}

async function assertNoOverflow(page, label) {
  const box = await page.evaluate(() => ({ scrollW: document.documentElement.scrollWidth, innerW: window.innerWidth }));
  assert.ok(box.scrollW <= box.innerW + 2, `${label}: horizontal overflow scrollW=${box.scrollW} > innerW=${box.innerW}`);
}

async function exerciseViewport(browser, origin, docId, opts, label) {
  const ctx = await browser.newContext({ ...opts, acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
  try {
    await page.goto(`${origin}/api/presentations/editor/app?document=${docId}`, { waitUntil: 'networkidle' });
    await page.locator('[data-cell="B5"]').waitFor({ timeout: 8000 }).catch(err => {
      throw new Error(`${label}: B5 missing (errors=${JSON.stringify(errors)}, url=${page.url()}, body=${err.message})`);
    });
    assert.equal(await page.locator('[data-cell="B5"]').textContent(), '500');
    assert.equal(await page.locator('[data-cell="B6"]').textContent(), 'No error');
    assert.equal(await page.locator('[data-cell="C5"]').textContent(), 'ALPHA-2');
    await assertNoOverflow(page, `${label} Sheet1`);

    // Open Export sheet: CSV (.csv) is present (and Rich text (.rtf) is absent on xlsx).
    if (opts.viewport.width < 800) {
      await page.locator('#document-name').click();
      await page.getByRole('menuitem', { name: 'Export…', exact: true }).click();
    } else {
      await page.locator('#office-export').click();
    }
    const csvRow = page.locator('.office-export-row').filter({ hasText: 'CSV (.csv)' });
    await csvRow.waitFor();
    assert.equal(await page.locator('.office-export-row').filter({ hasText: 'Rich text (.rtf)' }).count(), 0);
    const dlBtn = csvRow.getByRole('button', { name: 'Download CSV (.csv)', exact: true });
    const btnBox = await dlBtn.boundingBox();
    assert.ok(btnBox && btnBox.height >= 44, `${label}: Download CSV button >= 44px (got ${btnBox?.height})`);

    const [download] = await Promise.all([page.waitForEvent('download'), dlBtn.click()]);
    assert.match(download.suggestedFilename(), /\.csv$/i);
    const text = await readFile(await download.path(), 'utf8');
    assert.match(text, /North,350,'\+cmd\|calc/);
    assert.match(text, /,500,ALPHA-2/);
    assert.match(text, /,No error,/);
    await assertNoOverflow(page, `${label} after download`);
    assert.deepEqual(errors, [], `${label} errors: ${errors.join('; ')}`);
  } finally {
    await ctx.close();
  }
}

test('AI Office 2.20.27 Excel 30-function live grid and formula-safe CSV export pass Chromium E2E at 1440x900 and 412x915', async () => {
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
