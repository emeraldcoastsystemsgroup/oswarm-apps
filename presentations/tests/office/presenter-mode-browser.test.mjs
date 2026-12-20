import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createHash, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { initial, validate, stableJSON as encode } from '../../tools/office/model.mjs';

const PKG_DIR = resolve(import.meta.dirname, '../..');
const repoRoot = resolve(PKG_DIR, '..');
const platformRoot = process.env.OSHAL_PLATFORM_ROOT || resolve(repoRoot, '../oshal-kernel/platform');
const toolchainRequire = createRequire(resolve(repoRoot, 'scripts/toolchain/package.json'));
const express = toolchainRequire('express');
const { chromium } = toolchainRequire('playwright');
const { createOfficeEditorRoutes } = await import('../../routes/office-editor/application.mjs');

const sha = (buf) => createHash('sha256').update(buf).digest('hex');

function textObj(text, y = 60, size = 28) {
  return {
    id: randomUUID(), type: 'text', x: 60, y, width: 600, height: 90, rotation: 0,
    fill: '#ffffff', stroke: '#cbd5e1', strokeWidth: 0, opacity: 1,
    runs: [{ text, style: { fontFamily: 'Arial', fontSize: size, bold: true, italic: false, underline: false, color: '#172033', highlight: 'transparent', align: 'left' } }],
  };
}

function makeThreeSlideDeck() {
  const model = initial('pptx', 'Quarterly Strategy Review');
  model.pages[0].objects = [textObj('Quarterly Strategy Review')];
  model.pages[0].notes = 'Welcome everyone. <img src=x onerror=window.__xss=1> Emphasize Q4 velocity.';
  model.pages.push(
    {
      id: randomUUID(), name: 'Slide 2', background: '#f8fafc',
      notes: 'Walk through the architecture milestones.',
      objects: [textObj('Architecture Milestones')],
    },
    {
      id: randomUUID(), name: 'Slide 3', background: '#ffffff',
      objects: [textObj('Launch Readiness')],
    },
  );
  return validate(model);
}

function buildInMemoryPool(deckId, model) {
  const encoded = encode(model);
  const digest = sha(Buffer.from(encoded));
  return {
    async connect() {
      return {
        async query(rawSql, params = []) {
          const sql = String(rawSql).replace(/\s+/g, ' ').trim();
          if (/^(BEGIN|COMMIT|ROLLBACK|SET LOCAL|SELECT set_config)/i.test(sql)) return { rows: [] };
          if (/FROM office_editor_documents WHERE owner_key=\$1 ORDER BY/.test(sql)) {
            return { rows: [{ id: deckId, title: model.title, kind: 'pptx', current_revision: 1, updated_at: '2026-12-19T12:00:00.000Z' }] };
          }
          if (/FROM office_editor_documents WHERE owner_key=\$1 AND id=\$2/.test(sql)) {
            if (params[1] !== deckId) return { rows: [] };
            return { rows: [{ id: deckId, title: model.title, kind: 'pptx', current_revision: 1, updated_at: '2026-12-19T12:00:00.000Z', original_id: null, original_name: null, original_sha256: null }] };
          }
          if (/FROM office_editor_revisions WHERE owner_key=\$1 AND document_id=\$2 AND revision=\$3/.test(sql)) {
            if (params[1] !== deckId) return { rows: [] };
            return { rows: [{ revision: 1, model: encoded, sha256: digest, created_at: '2026-12-19T12:00:00.000Z' }] };
          }
          if (/SELECT revision,sha256,created_at FROM office_editor_revisions/.test(sql)) {
            if (params[1] !== deckId) return { rows: [] };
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
  const deckId = randomUUID();
  const model = makeThreeSlideDeck();
  const ctx = {
    appPackageDir: PKG_DIR,
    pool: buildInMemoryPool(deckId, model),
    authorization: {
      registerResource() {},
      currentActor: () => ({ issuer: 'test', sub: 'alice', principalId: 'p-alice', tenantIds: ['t-1'], isActive: true }),
      authorize: async () => ({ allowed: true }),
    },
  };
  const app = express();
  app.use('/api/presentations/editor', createOfficeEditorRoutes(ctx));
  app.use('/shared/ui', express.static(resolve(platformRoot, 'src/shared/ui')));
  app.use('/cockpit/css', express.static(resolve(platformRoot, 'src/pages/cockpit/css')));
  app.use('/cockpit/js', express.static(resolve(platformRoot, 'src/pages/cockpit/js')));
  app.get('/api/jarvis/conversations', (_req, res) => res.json({ conversations: [] }));
  app.get('/api/settings/providers', (_req, res) => res.json({ providers: [] }));
  app.get('/favicon.ico', (_req, res) => res.sendStatus(204));
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { server, baseUrl: `http://127.0.0.1:${server.address().port}`, deckId };
}

test('CREATE-TOOL-PRESENTATIONS-10 desktop 1440x900: Present button, keyboard nav, speaker notes, zero dirty state, and ?present=1&slide=2 deep link', async () => {
  const { server, baseUrl, deckId } = await startHarness();
  const browser = await chromium.launch({ headless: true });
  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    try {
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));

      // 1. Open saved deck and click Present
      await page.goto(`${baseUrl}/api/presentations/editor/app?document=${deckId}`, { waitUntil: 'networkidle' });
      await page.locator('html[data-office-ready="true"]').waitFor();
      await page.locator('#office-present').waitFor({ state: 'visible' });
      await page.locator('#office-present').click();

      const dlg = page.locator('#office-presenter-dialog[open]');
      await dlg.waitFor({ state: 'visible' });
      assert.equal(await page.locator('#presenter-counter').textContent(), 'Slide 1 of 3');
      assert.match(await page.locator('#presenter-stage').textContent(), /Quarterly Strategy Review/);
      assert.match(await page.locator('#presenter-notes-body').textContent(), /Emphasize Q4 velocity/);
      assert.match(await page.locator('#presenter-next-preview').textContent(), /2\. Architecture Milestones/);

      // 2. Keyboard navigation: ArrowRight -> Slide 2, End -> Slide 3, Home -> Slide 1, N -> toggle notes
      await page.keyboard.press('ArrowRight');
      assert.equal(await page.locator('#presenter-counter').textContent(), 'Slide 2 of 3');
      assert.match(await page.locator('#presenter-notes-body').textContent(), /architecture milestones/);
      assert.match(await page.locator('#presenter-next-preview').textContent(), /3\. Launch Readiness/);

      await page.keyboard.press('End');
      assert.equal(await page.locator('#presenter-counter').textContent(), 'Slide 3 of 3');
      assert.match(await page.locator('#presenter-notes-body').textContent(), /No speaker notes/);
      assert.equal(await page.locator('#presenter-next-preview').textContent(), 'End of presentation');

      await page.keyboard.press('Home');
      assert.equal(await page.locator('#presenter-counter').textContent(), 'Slide 1 of 3');

      await page.keyboard.press('n');
      assert.equal(await page.locator('#presenter-notes-pane').isHidden(), true);
      await page.keyboard.press('n');
      assert.equal(await page.locator('#presenter-notes-pane').isVisible(), true);

      // Zero XSS and zero overflow
      assert.equal(await page.evaluate(() => window.__xss || null), null);
      const ov = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
      assert.ok(ov.sw <= ov.iw + 2, `desktop overflow ${ov.sw} > ${ov.iw}`);

      // Exit via Escape leaves document clean (unmutated)
      await page.keyboard.press('Escape');
      await dlg.waitFor({ state: 'detached' });
      assert.doesNotMatch(await page.locator('#save-state').textContent(), /Unsaved/);

      // 3. Concierge presentUrl (?present=1&slide=2) auto-launches directly on Slide 2
      const presApi = await fetch(`${baseUrl}/api/presentations/editor/documents/${deckId}/present?slide=2`);
      const { presentUrl } = await presApi.json();
      await page.goto(`${baseUrl}${presentUrl}`, { waitUntil: 'networkidle' });
      await page.locator('#office-presenter-dialog[open]').waitFor({ state: 'visible' });
      assert.equal(await page.locator('#presenter-counter').textContent(), 'Slide 2 of 3');
      assert.deepEqual(errors, []);
    } finally {
      await ctx.close();
    }
  } finally {
    await browser.close();
    await new Promise((r) => server.close(r));
  }
});

test('CREATE-TOOL-PRESENTATIONS-10 phone 412x915: touch swipe, Notes drawer toggle, >=44px tap targets, zero overflow', async () => {
  const { server, baseUrl, deckId } = await startHarness();
  const browser = await chromium.launch({ headless: true });
  try {
    const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });
    try {
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));

      await page.goto(`${baseUrl}/api/presentations/editor/app?document=${deckId}&present=1&slide=1`, { waitUntil: 'networkidle' });
      const dlg = page.locator('#office-presenter-dialog[open]');
      await dlg.waitFor({ state: 'visible' });
      assert.equal(await page.locator('#presenter-counter').textContent(), 'Slide 1 of 3');
      // On phone notes start collapsed to give maximum space to slide
      assert.equal(await page.locator('#presenter-notes-pane').isHidden(), true);

      // Horizontal touch swipe left -> advances to Slide 2
      await page.evaluate(() => {
        const el = document.querySelector('.office-presenter-stage-wrap');
        el.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'touch', clientX: 340, clientY: 400, bubbles: true }));
        el.dispatchEvent(new PointerEvent('pointerup', { pointerType: 'touch', clientX: 120, clientY: 405, bubbles: true }));
      });
      assert.equal(await page.locator('#presenter-counter').textContent(), 'Slide 2 of 3');

      // Horizontal touch swipe right -> returns to Slide 1
      await page.evaluate(() => {
        const el = document.querySelector('.office-presenter-stage-wrap');
        el.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'touch', clientX: 100, clientY: 400, bubbles: true }));
        el.dispatchEvent(new PointerEvent('pointerup', { pointerType: 'touch', clientX: 320, clientY: 402, bubbles: true }));
      });
      assert.equal(await page.locator('#presenter-counter').textContent(), 'Slide 1 of 3');

      // Tap Notes toggle -> shows speaker notes cleanly on phone
      await page.locator('#presenter-notes-toggle').tap();
      await page.locator('#presenter-notes-pane').waitFor({ state: 'visible' });
      assert.match(await page.locator('#presenter-notes-body').textContent(), /Emphasize Q4 velocity/);

      // >= 44px tap targets on all presenter controls
      for (const sel of ['#presenter-prev', '#presenter-next', '#presenter-notes-toggle', '#presenter-exit']) {
        const box = await page.locator(sel).boundingBox();
        assert.ok(box && box.height >= 43.5 && box.width >= 43.5, `phone ${sel} box=${JSON.stringify(box)}`);
      }

      // Zero XSS and zero horizontal overflow
      assert.equal(await page.evaluate(() => window.__xss || null), null);
      const ov = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
      assert.ok(ov.sw <= ov.iw + 2, `phone overflow ${ov.sw} > ${ov.iw}`);

      await page.locator('#presenter-exit').tap();
      await dlg.waitFor({ state: 'detached' });
      assert.deepEqual(errors, []);
    } finally {
      await ctx.close();
    }
  } finally {
    await browser.close();
    await new Promise((r) => server.close(r));
  }
});
