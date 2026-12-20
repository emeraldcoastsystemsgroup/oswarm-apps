import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const PKG_DIR = resolve(import.meta.dirname, '../..');
const repoRoot = resolve(PKG_DIR, '..');
const platformRoot = process.env.OSHAL_PLATFORM_ROOT || resolve(repoRoot, '../oshal-kernel/platform');
const toolchainRequire = createRequire(resolve(repoRoot, 'scripts/toolchain/package.json'));
const express = toolchainRequire('express');
const { chromium } = toolchainRequire('playwright');
const { createOfficeEditorRoutes } = await import('../../routes/office-editor/application.mjs');

function buildInMemoryPool() {
  const docs = new Map(), revs = new Map(), originals = new Map(), parts = new Map(), requests = new Map();
  return {
    async connect() {
      return {
        async query(rawSql, params = []) {
          const sql = String(rawSql).replace(/\s+/g, ' ').trim();
          if (/^(BEGIN|COMMIT|ROLLBACK|SET LOCAL|SELECT set_config)/i.test(sql)) return { rows: [] };
          if (/SELECT sha256 FROM office_editor_revisions WHERE owner_key=\$1 AND sha256=\$2/.test(sql)) return { rows: [] };
          if (/SELECT \* FROM office_editor_requests WHERE owner_key=\$1 AND request_key=\$2/.test(sql)) {
            const hit = requests.get(params[1]); return { rows: hit ? [hit] : [] };
          }
          if (/SELECT count\(\*\)::int AS n FROM office_editor_requests/.test(sql)) return { rows: [{ n: requests.size }] };
          if (/INSERT INTO office_editor_requests/.test(sql)) {
            requests.set(params[1], { fingerprint: params[2], document_id: params[3], revision: params[4], tombstone: false });
            return { rows: [] };
          }
          if (/SELECT count\(\*\)::int AS n FROM office_editor_documents/.test(sql)) return { rows: [{ n: docs.size }] };
          if (/SELECT COALESCE\(sum\(bytes\),0\)::text AS bytes FROM office_editor_(revisions|originals)/i.test(sql)) return { rows: [{ bytes: '0' }] };
          if (/INSERT INTO office_editor_originals/.test(sql)) {
            originals.set(params[1], { id: params[1], name: params[2], sha256: params[3], bytes: params[4], findings: JSON.parse(params[5]) });
            parts.set(params[1], []);
            return { rows: [] };
          }
          if (/INSERT INTO office_editor_original_parts/.test(sql)) {
            parts.get(params[1]).push({ offset_bytes: params[2], data_base64: params[3], sha256: params[4] });
            return { rows: [] };
          }
          if (/INSERT INTO office_editor_documents/.test(sql)) {
            docs.set(params[1], { id: params[1], title: params[2], kind: params[3], current_revision: 1, updated_at: '2026-12-19T12:00:00.000Z', original_id: params[4] ?? null, original_name: params[5] ?? null, original_sha256: params[6] ?? null });
            return { rows: [] };
          }
          if (/UPDATE office_editor_documents SET title=\$3,current_revision=\$4/.test(sql)) {
            const d = docs.get(params[1]);
            if (d && d.current_revision === params[4]) { d.title = params[2]; d.current_revision = params[3]; return { rows: [{ id: d.id }] }; }
            return { rows: [] };
          }
          if (/INSERT INTO office_editor_revisions/.test(sql)) {
            revs.set(`${params[1]}:${params[2]}`, { revision: params[2], model: params[3], sha256: params[4], created_at: '2026-12-19T12:00:00.000Z' });
            return { rows: [] };
          }
          if (/FROM office_editor_documents WHERE owner_key=\$1 ORDER BY/.test(sql)) {
            return { rows: [...docs.values()] };
          }
          if (/FROM office_editor_documents WHERE owner_key=\$1 AND id=\$2/.test(sql)) {
            const d = docs.get(params[1]); return { rows: d ? [d] : [] };
          }
          if (/FROM office_editor_revisions WHERE owner_key=\$1 AND document_id=\$2 AND revision=\$3/.test(sql)) {
            const r = revs.get(`${params[1]}:${params[2]}`); return { rows: r ? [r] : [] };
          }
          if (/SELECT revision,sha256,created_at FROM office_editor_revisions/.test(sql)) {
            const list = [...revs.entries()].filter(([k]) => k.startsWith(`${params[1]}:`)).map(([, v]) => v);
            return { rows: list };
          }
          return { rows: [] };
        },
        release() {},
      };
    },
  };
}

async function startHarness() {
  const app = express();
  const authorization = {
    registerResource() {},
    currentActor: () => ({ isActive: true, issuer: 'https://auth.example', sub: 'alice', principalId: 'p1', tenantIds: ['t1'] }),
    authorize: async () => ({ allowed: true }),
  };
  app.use('/api/presentations/editor', createOfficeEditorRoutes({ pool: buildInMemoryPool(), authorization, appPackageDir: PKG_DIR }));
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
  return { server, origin: `http://127.0.0.1:${server.address().port}` };
}

async function assertNoOverflow(page, label) {
  const box = await page.evaluate(() => ({ scrollW: document.documentElement.scrollWidth, innerW: window.innerWidth }));
  assert.ok(box.scrollW <= box.innerW + 2, `${label}: horizontal overflow scrollW=${box.scrollW} > innerW=${box.innerW}`);
}

const SAMPLE_CSV = [
  'Team,Revenue,Zip,Note',
  'Alpha,120,02138,"Safe, item"',
  'Beta,280,10001,=HYPERLINK("http://evil")',
  'Gamma,200,94105,Core',
].join('\r\n') + '\r\n';

async function exerciseViewport(browser, origin, opts, label) {
  const ctx = await browser.newContext({ ...opts, acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
  try {
    await page.goto(`${origin}/api/presentations/editor/app?kind=xlsx`, { waitUntil: 'networkidle' });
    await page.locator('[data-cell="A1"]').waitFor({ timeout: 8000 });
    await page.locator('#office-file').setInputFiles({
      name: 'Q4_Sales.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(SAMPLE_CSV, 'utf8'),
    });
    await page.locator('#import-review[open]').waitFor({ timeout: 8000 });
    assert.match(await page.locator('#import-summary').textContent(), /Q4_Sales\.csv · XLSX · original SHA256/);
    assert.match(await page.locator('#import-findings').textContent(), /starting with "="/);
    assert.equal(await page.locator('#confirm-import').isDisabled(), true);

    const confirmBox = await page.locator('#confirm-import').boundingBox();
    assert.ok(confirmBox && confirmBox.height >= 44, `${label}: #confirm-import >= 44px (got ${confirmBox?.height})`);
    await page.locator('#accept-conversion').check();
    assert.equal(await page.locator('#confirm-import').isDisabled(), false);
    await page.locator('#confirm-import').click();
    await page.locator('#import-review').waitFor({ state: 'hidden', timeout: 8000 });

    assert.equal(await page.locator('#document-name-text').textContent(), 'Q4 Sales');
    assert.equal(await page.locator('[data-cell="C2"]').textContent(), '02138');
    assert.equal(await page.locator('[data-cell="D3"]').textContent(), '\'=HYPERLINK("http://evil")');
    await assertNoOverflow(page, `${label} after CSV import`);

    for (const [cell, formula] of [
      ['B5', '=VLOOKUP("Beta",A2:B4,2,FALSE)'],
      ['B6', '=SUMIFS(B2:B4,A2:A4,"<>Gamma",B2:B4,">=120")'],
      ['C5', '=TEXTJOIN(" | ",TRUE,A2:A4)'],
    ]) {
      await page.locator(`[data-cell="${cell}"]`).click();
      await page.locator('#cell-value').fill(formula);
      await page.locator('#apply-cell').click();
    }
    assert.equal(await page.locator('[data-cell="B5"]').textContent(), '280');
    assert.equal(await page.locator('[data-cell="B6"]').textContent(), '400');
    assert.equal(await page.locator('[data-cell="C5"]').textContent(), 'Alpha | Beta | Gamma');

    await page.locator('#save-document').click();
    await page.locator('#save-state').filter({ hasText: 'Saved · revision 2' }).waitFor({ timeout: 8000 });

    if (opts.viewport.width < 800) {
      await page.locator('#document-name').click();
      await page.getByRole('menuitem', { name: 'Export…', exact: true }).click();
    } else {
      await page.locator('#office-export').click();
    }
    const dlBtn = page.locator('.office-export-row').filter({ hasText: 'CSV (.csv)' }).getByRole('button', { name: 'Download CSV (.csv)', exact: true });
    await dlBtn.waitFor();
    const [download] = await Promise.all([page.waitForEvent('download'), dlBtn.click()]);
    const downloadedCsv = await readFile(await download.path(), 'utf8');
    assert.match(downloadedCsv, /,280,Alpha \| Beta \| Gamma/);
    assert.match(downloadedCsv, /,400,/);
    await assertNoOverflow(page, `${label} after export`);
    assert.deepEqual(errors, [], `${label} errors: ${errors.join('; ')}`);
  } finally {
    await ctx.close();
  }
}

test('AI Office 2.20.28 CSV workbook import, VLOOKUP/SUMIFS/TEXTJOIN formulas, and CSV export pass Chromium E2E at 1440x900 and 412x915', async () => {
  const { server, origin } = await startHarness();
  const browser = await chromium.launch({ headless: true });
  try {
    await exerciseViewport(browser, origin, { viewport: { width: 1440, height: 900 } }, 'desktop 1440x900');
    await exerciseViewport(browser, origin, { viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true }, 'phone 412x915');
  } finally {
    await browser.close();
    server.closeAllConnections();
    server.close();
  }
});
