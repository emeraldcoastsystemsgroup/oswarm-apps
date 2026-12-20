import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire, default as Module } from 'node:module';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { validate, KIND } from '../routes/source-model.mjs';
import { digest, encoded, ownerKey } from '../routes/vendor/source-project-store.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const platform = process.env.OSHAL_PLATFORM_ROOT || resolve(root, '../../oshal-kernel/platform');
const toolchain = process.env.STORE_CI_TOOLCHAIN || resolve(root, '../scripts/toolchain');
process.env.NODE_PATH = [resolve(toolchain, 'node_modules'), process.env.NODE_PATH].filter(Boolean).join(':');
Module._initPaths();
const need = createRequire(resolve(toolchain, 'package.json'));
const express = need('express');
const { chromium } = need('playwright');
const { createSourceProjectRoutes } = await import('../routes/source-projects.mjs');

const ACTOR = { issuer: 'https://auth.example.invalid', sub: 'editor-1', principalId: 'p-1', tenantIds: ['t-1'], isActive: true };
const ID_1 = '11111111-1111-4111-8111-111111111111';
const ID_2 = '22222222-2222-4222-8222-222222222222';
const SC_1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const SC_2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

function seedRecords() {
  const owner = ownerKey({ issuer: ACTOR.issuer, sub: ACTOR.sub, principalId: ACTOR.principalId, tenant: ACTOR.tenantIds[0] });
  const build = (id, rawModel, updatedAt) => {
    const model = validate({ version: 1, kind: KIND, sourceUrl: '', mode: 'episode', ...rawModel });
    return {
      owner,
      project: { id, owner_key: owner, title: model.title, current_revision: 1, updated_at: updatedAt },
      revision: { project_id: id, revision: 1, owner_key: owner, model: encoded(model), sha256: digest(encoded(model)) },
    };
  };
  return [
    build(ID_1, { title: '=Solar Lantern', notes: 'Vertical teaser', aspectRatio: '9:16', scenes: [{ id: SC_1, title: 'Hook', text: 'Bright dawn', duration: 6 }] }, '2026-12-19T12:00:00Z'),
    build(ID_2, { title: 'Harbor Fable', notes: 'Widescreen classic', aspectRatio: '16:9', scenes: [{ id: SC_2, title: 'Harbor', text: 'Calm tide', duration: 8 }] }, '2026-12-19T11:00:00Z'),
  ];
}

function makePool(records) {
  return {
    async connect() {
      return {
        async query(sql, params = []) {
          const text = String(sql).trim();
          if (/^(BEGIN|COMMIT|ROLLBACK|SET LOCAL|SELECT set_config)/i.test(text)) return { rows: [] };
          if (/FROM story_source_projects WHERE owner_key=\$1 ORDER BY/i.test(text)) return { rows: records.filter(r => r.owner === params[0]).map(r => r.project) };
          if (/FROM story_source_projects WHERE owner_key=\$1 AND id=\$2/i.test(text)) {
            const m = records.find(r => r.owner === params[0] && r.project.id === params[1]);
            return { rows: m ? [m.project] : [] };
          }
          if (/FROM story_source_revisions WHERE owner_key=\$1 AND project_id=\$2 AND revision=\$3/i.test(text)) {
            const m = records.find(r => r.owner === params[0] && r.project.id === params[1] && r.revision.revision === Number(params[2]));
            return { rows: m ? [m.revision] : [] };
          }
          return { rows: [] };
        },
        release() {},
      };
    },
  };
}

let browser;
before(async () => { browser = await chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

async function startFixture(t) {
  const ctx = {
    appPackageDir: root,
    pool: makePool(seedRecords()),
    intent: async () => ({ app: 'creative-studio', principal: { id: ACTOR.principalId, issuer: ACTOR.issuer, subject: ACTOR.sub, tenant: ACTOR.tenantIds[0], state: 'active' } }),
    authorization: { registerResource() {}, currentActor: () => ACTOR, authorize: async () => ({ allowed: true }) },
  };
  const app = express();
  app.use(express.json());
  app.use('/api/creative-studio', createSourceProjectRoutes(ctx));
  app.get('/api/creative-studio/review', (_q, res) => res.sendFile(resolve(root, 'tools/review.html')));
  app.get('/api/creative-studio/home-summary', (_q, res) => res.json({ metrics: [], items: [] }));
  app.get('/api/vids/jobs', (_q, res) => res.json({ workers: [], jobs: [] }));
  app.get('/api/swarm/apps/home-plan', (_q, res) => res.json({ apps: [] }));
  app.get('/api/swarm/apps/creative-studio/integrations', (_q, res) => res.json({ source: null }));
  app.use('/shared/ui', express.static(resolve(platform, 'src/shared/ui')));
  app.use('/cockpit', express.static(resolve(platform, 'src/pages/cockpit')));
  app.get('/ui/kernel/table.js', (_q, res) => res.type('text/javascript').send(''));
  app.get('/api/jarvis/', (_q, res) => res.type('html').send('<!doctype html><title>Partner</title>'));
  app.get('/favicon.ico', (_q, res) => res.status(204).end());
  const server = app.listen(0, '127.0.0.1');
  await new Promise(done => server.once('listening', done));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise(done => server.close(done));
  });
  return `http://127.0.0.1:${server.address().port}`;
}

async function verifyFiltersAndDownloads(page) {
  await page.locator('[data-source-ratio-chip="9:16"]').click();
  assert.equal(await page.locator('.source-library-row').count(), 1);
  assert.match(await page.locator('#sourceLibraryMeta').textContent(), /1 of 2 brief\(s\) · 1 scene\(s\) · 6s/);
  const [csvDl] = await Promise.all([page.waitForEvent('download'), page.locator('[data-source-export="csv"]').click()]);
  assert.equal(csvDl.suggestedFilename(), 'creative-studio-projects.csv');
  const csvBody = await readFile(await csvDl.path(), 'utf8');
  assert.ok(csvBody.includes("'=Solar Lantern"), 'filtered CSV download neutralizes leading formula');
  assert.equal(csvBody.includes('Harbor Fable'), false, '9:16 filter carried into CSV export URL');
  await page.locator('#sourceFilterClearBtn').click();
  assert.equal(await page.locator('.source-library-row').count(), 2);
  await page.locator('#sourceFilterInput').fill('Harbor');
  assert.equal(await page.locator('.source-library-row').count(), 1);
  await page.locator('#sourceFilterInput').press('Escape');
  assert.equal(await page.locator('.source-library-row').count(), 2);
  const [jsonDl] = await Promise.all([page.waitForEvent('download'), page.locator('[data-source-export="json"]').click()]);
  assert.equal(jsonDl.suggestedFilename(), 'creative-studio-projects.json');
  assert.equal(JSON.parse(await readFile(await jsonDl.path(), 'utf8')).totalProjects, 2);
  const [mdDl] = await Promise.all([page.waitForEvent('download'), page.locator('[data-source-export="md"]').click()]);
  assert.equal(mdDl.suggestedFilename(), 'creative-studio-projects.md');
  const mdBody = await readFile(await mdDl.path(), 'utf8');
  assert.ok(mdBody.includes('# Creative Studio Storyboard Summary') && mdBody.includes('Harbor Fable'));
}

for (const [label, viewport, isMobile] of [
  ['desktop 1440x900', { width: 1440, height: 900 }, false],
  ['phone 412x915 touch', { width: 412, height: 915 }, true],
]) {
  test(`${label}: skip-link, summary chips, filter/Clear/Escape, and native JSON/CSV/Markdown downloads`, async t => {
    const origin = await startFixture(t);
    const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile, acceptDownloads: true });
    t.after(() => context.close());
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
    await page.goto(`${origin}/api/creative-studio/review`, { waitUntil: 'networkidle' });
    await page.locator('.ef-shell').waitFor();
    await page.locator('a.skip-link').focus();
    const skipBox = await page.locator('a.skip-link').boundingBox();
    assert.ok(skipBox && skipBox.y >= 0 && skipBox.height >= 44, `skip-link visible >=44px (${JSON.stringify(skipBox)})`);
    await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'briefPanel');
    if (isMobile) await page.locator('.ef-panes').getByRole('button', { name: 'Saved', exact: true }).click();
    await page.locator('#sourceLibraryToolbar').waitFor({ state: 'visible' });
    assert.match(await page.locator('#sourceLibraryMeta').textContent(), /2 of 2 brief\(s\) · 2 scene\(s\) · 14s/);
    assert.equal(await page.locator('.source-library-row').count(), 2);
    const minChipH = isMobile ? 44 : 24;
    const chipBox = await page.locator('[data-source-ratio-chip="9:16"]').boundingBox();
    assert.ok(chipBox && chipBox.height >= minChipH, `chip height >= ${minChipH}px (got ${chipBox?.height})`);
    await verifyFiltersAndDownloads(page);
    const overflowX = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
    assert.equal(overflowX, false, `zero horizontal overflow at ${label}`);
    assert.deepEqual(errors, [], `zero console/page errors: ${errors.join('; ')}`);
  });
}
