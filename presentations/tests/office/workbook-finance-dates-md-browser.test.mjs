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
          if (/SELECT sha256 FROM office_editor_revisions/.test(sql)) return { rows: [] };
          if (/SELECT \* FROM office_editor_requests/.test(sql)) return { rows: requests.get(params[1]) ? [requests.get(params[1])] : [] };
          if (/SELECT count\(\*\)::int AS n FROM office_editor_requests/.test(sql)) return { rows: [{ n: requests.size }] };
          if (/INSERT INTO office_editor_requests/.test(sql)) { requests.set(params[1], { fingerprint: params[2], document_id: params[3], revision: params[4], tombstone: false }); return { rows: [] }; }
          if (/SELECT count\(\*\)::int AS n FROM office_editor_documents/.test(sql)) return { rows: [{ n: docs.size }] };
          if (/SELECT COALESCE\(sum\(bytes\),0\)::text AS bytes/.test(sql)) return { rows: [{ bytes: '0' }] };
          if (/INSERT INTO office_editor_originals/.test(sql)) { originals.set(params[1], { id: params[1], name: params[2], sha256: params[3], bytes: params[4], findings: JSON.parse(params[5]) }); parts.set(params[1], []); return { rows: [] }; }
          if (/INSERT INTO office_editor_original_parts/.test(sql)) { parts.get(params[1]).push({ offset_bytes: params[2], data_base64: params[3], sha256: params[4] }); return { rows: [] }; }
          if (/INSERT INTO office_editor_documents/.test(sql)) { docs.set(params[1], { id: params[1], title: params[2], kind: params[3], current_revision: 1, updated_at: '2026-12-19T12:00:00.000Z', original_id: params[4] ?? null, original_name: params[5] ?? null, original_sha256: params[6] ?? null }); return { rows: [] }; }
          if (/UPDATE office_editor_documents SET title=\$3,current_revision=\$4/.test(sql)) {
            const d = docs.get(params[1]);
            if (d && d.current_revision === params[4]) { d.title = params[2]; d.current_revision = params[3]; return { rows: [{ id: d.id }] }; }
            return { rows: [] };
          }
          if (/INSERT INTO office_editor_revisions/.test(sql)) { revs.set(`${params[1]}:${params[2]}`, { revision: params[2], model: params[3], sha256: params[4], created_at: '2026-12-19T12:00:00.000Z' }); return { rows: [] }; }
          if (/FROM office_editor_documents WHERE owner_key=\$1 ORDER BY/.test(sql)) return { rows: [...docs.values()] };
          if (/FROM office_editor_documents WHERE owner_key=\$1 AND id=\$2/.test(sql)) return { rows: docs.get(params[1]) ? [docs.get(params[1])] : [] };
          if (/FROM office_editor_revisions WHERE owner_key=\$1 AND document_id=\$2 AND revision=\$3/.test(sql)) return { rows: revs.get(`${params[1]}:${params[2]}`) ? [revs.get(`${params[1]}:${params[2]}`)] : [] };
          if (/SELECT revision,sha256,created_at FROM office_editor_revisions/.test(sql)) return { rows: [...revs.entries()].filter(([k]) => k.startsWith(`${params[1]}:`)).map(([, v]) => v) };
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

const SAMPLE_MD = [
  '# Executive Strategy Memo',
  '',
  '## Priorities',
  '- Launch **Markdown** round-trip',
  '- Ship *52 Excel functions*',
  '',
  '| Quarter | Target |',
  '| --- | --- |',
  '| Q1 | 99.9% |',
].join('\n');

async function verifyMarkdownFlow(page, origin, isMobile, label) {
  await page.goto(`${origin}/api/presentations/editor/app?kind=docx`, { waitUntil: 'networkidle' });
  await page.locator('#document-canvas').waitFor({ timeout: 8000 });
  await page.locator('#office-file').setInputFiles({ name: 'Strategy.md', mimeType: 'text/markdown', buffer: Buffer.from(SAMPLE_MD, 'utf8') });
  await page.locator('#import-review[open]').waitFor({ timeout: 8000 });
  assert.match(await page.locator('#import-summary').textContent(), /Strategy\.md · DOCX · original SHA256/);
  const confirmBox = await page.locator('#confirm-import').boundingBox();
  assert.ok(confirmBox && confirmBox.height >= 44, `${label}: #confirm-import >= 44px`);
  await page.locator('#accept-conversion').check();
  await page.locator('#confirm-import').click();
  await page.locator('#import-review').waitFor({ state: 'hidden', timeout: 8000 });
  assert.equal(await page.locator('#document-name-text').textContent(), 'Executive Strategy Memo');
  await assertNoOverflow(page, `${label} after Markdown import`);

  if (isMobile) {
    await page.locator('#document-name').click();
    await page.getByRole('menuitem', { name: 'Export…', exact: true }).click();
  } else {
    await page.locator('#office-export').click();
  }
  const mdBtn = page.locator('.office-export-row').filter({ hasText: 'Markdown (.md)' }).getByRole('button', { name: 'Download Markdown (.md)', exact: true });
  await mdBtn.waitFor();
  const [dl] = await Promise.all([page.waitForEvent('download'), mdBtn.click()]);
  const body = await readFile(await dl.path(), 'utf8');
  assert.match(body, /# \*\*Executive Strategy Memo\*\*/);
  assert.match(body, /\| \*\*Quarter\*\* \| \*\*Target\*\* \|/);
}

async function verifyExcelFormulasFlow(page, origin, label) {
  await page.goto(`${origin}/api/presentations/editor/app?kind=xlsx`, { waitUntil: 'networkidle' });
  await page.locator('[data-cell="A1"]').waitFor({ timeout: 8000 });
  for (const [cell, value] of [
    ['A1', 'Starter'], ['B1', '19'],
    ['A2', 'Pro'], ['B2', '49'],
    ['C1', '=XLOOKUP("Pro",A1:A2,B1:B2,"None")'],
    ['C2', '=ROUND(PMT(0.06/12,360,-300000),2)'],
    ['C3', '=EOMONTH("2026-01-31",1)'],
  ]) {
    await page.locator(`[data-cell="${cell}"]`).click();
    await page.locator('#cell-value').fill(value);
    await page.locator('#apply-cell').click();
  }
  assert.equal(await page.locator('[data-cell="C1"]').textContent(), '49');
  assert.equal(await page.locator('[data-cell="C2"]').textContent(), '1798.65');
  assert.equal(await page.locator('[data-cell="C3"]').textContent(), '46081');
  await assertNoOverflow(page, `${label} after Excel formulas`);
}

test('Markdown import/export and live XLOOKUP/PMT/EOMONTH pass Chromium E2E at 1440x900 and 412x915 touch', async () => {
  const { server, origin } = await startHarness();
  const browser = await chromium.launch({ headless: true });
  try {
    for (const [label, opts, isMobile] of [
      ['desktop 1440x900', { viewport: { width: 1440, height: 900 } }, false],
      ['phone 412x915 touch', { viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true }, true],
    ]) {
      const ctx = await browser.newContext({ ...opts, acceptDownloads: true });
      const page = await ctx.newPage();
      const errors = [];
      page.on('console', m => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
      page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
      try {
        await verifyMarkdownFlow(page, origin, isMobile, label);
        await verifyExcelFormulasFlow(page, origin, label);
        assert.deepEqual(errors, [], `${label} errors: ${errors.join('; ')}`);
      } finally {
        await ctx.close();
      }
    }
  } finally {
    await browser.close();
    await new Promise(r => server.close(r));
  }
});
