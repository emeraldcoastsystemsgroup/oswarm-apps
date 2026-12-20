import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { initial, validate, stableJSON as encode } from '../../tools/office/model.mjs';
import { parsePresentIntent, formatElapsed } from '../../tools/office/present-ui.mjs';

const PKG_DIR = resolve(import.meta.dirname, '../..');
const repoRoot = resolve(PKG_DIR, '..');
const toolchainRequire = createRequire(resolve(repoRoot, 'scripts/toolchain/package.json'));
const express = toolchainRequire('express');
const yaml = toolchainRequire('js-yaml');
const { createOfficeEditorRoutes } = await import('../../routes/office-editor/application.mjs');

const sha = (buf) => createHash('sha256').update(buf).digest('hex');

function makeDeckModel(title = 'Q4 Launch Deck') {
  const model = initial('pptx', title);
  const p1 = model.pages[0];
  p1.notes = 'Open with customer velocity and thank the team.';
  const p2 = {
    id: randomUUID(), name: 'Slide 2', background: '#ffffff',
    notes: 'Highlight regional metrics on the right.',
    objects: [{
      id: randomUUID(), type: 'text', x: 60, y: 60, width: 600, height: 100, rotation: 0,
      fill: '#ffffff', stroke: '#cbd5e1', strokeWidth: 0, opacity: 1,
      runs: [{ text: 'Architecture Overview', style: { fontFamily: 'Arial', fontSize: 28, bold: true, italic: false, underline: false, color: '#172033', highlight: 'transparent', align: 'left' } }],
    }],
  };
  const p3 = { id: randomUUID(), name: 'Slide 3', background: '#ffffff', objects: [] };
  model.pages.push(p2, p3);
  return validate(model);
}

function buildInMemoryPool(docs) {
  return {
    async connect() {
      return {
        async query(rawSql, params = []) {
          const sql = String(rawSql).replace(/\s+/g, ' ').trim();
          if (/^(BEGIN|COMMIT|ROLLBACK|SET LOCAL|SELECT set_config)/i.test(sql)) return { rows: [] };
          if (/FROM office_editor_documents WHERE owner_key=\$1 AND id=\$2/.test(sql)) {
            const d = docs.get(params[1]);
            if (!d) return { rows: [] };
            return {
              rows: [{
                id: d.id, title: d.model.title, kind: d.model.kind,
                current_revision: 1, updated_at: '2026-12-19T12:00:00.000Z',
                original_id: null, original_name: null, original_sha256: null,
              }],
            };
          }
          if (/FROM office_editor_revisions WHERE owner_key=\$1 AND document_id=\$2 AND revision=\$3/.test(sql)) {
            const d = docs.get(params[1]);
            if (!d || Number(params[2]) !== 1) return { rows: [] };
            const encoded = encode(d.model);
            return { rows: [{ revision: 1, model: encoded, sha256: sha(Buffer.from(encoded)), created_at: '2026-12-19T12:00:00.000Z' }] };
          }
          if (/SELECT revision,sha256,created_at FROM office_editor_revisions/.test(sql)) {
            const d = docs.get(params[1]);
            if (!d) return { rows: [] };
            const encoded = encode(d.model);
            return { rows: [{ revision: 1, sha256: sha(Buffer.from(encoded)), created_at: '2026-12-19T12:00:00.000Z' }] };
          }
          return { rows: [] };
        },
        release() {},
      };
    },
  };
}

test('manifest, authorization.yaml, and deck-builder persona wire office-present-deck consistently', () => {
  const manifest = yaml.load(fs.readFileSync(resolve(PKG_DIR, 'oshal-app.yaml'), 'utf8'));
  const auth = yaml.load(fs.readFileSync(resolve(PKG_DIR, 'authorization.yaml'), 'utf8'));
  const persona = fs.readFileSync(resolve(PKG_DIR, 'personas/deck-builder.yaml'), 'utf8');

  const tool = manifest.tools.find((t) => t.name === 'office-present-deck');
  assert.ok(tool, 'office-present-deck declared in oshal-app.yaml');
  assert.equal(tool.executor.apiEndpoint, 'GET /api/presentations/editor/documents/{input.id}/present?slide={input.slide}');
  assert.equal(tool.defaultAuthMode, 'auto');
  assert.equal(tool.requiresApproval, false);

  const httpBinding = auth.bindings.http.find((b) => b.method === 'GET' && b.path === '/api/presentations/editor/documents/:id/present');
  assert.ok(httpBinding, 'GET /api/presentations/editor/documents/:id/present bound in authorization.yaml');
  assert.deepEqual(httpBinding.allOf, ['document.view', 'document.read']);

  const toolBinding = auth.bindings.tools.find((b) => b.id === 'office-present-deck');
  assert.ok(toolBinding, 'office-present-deck tool bound in authorization.yaml');
  assert.deepEqual(toolBinding.allOf, ['document.view', 'document.read']);

  assert.match(persona, /office-present-deck/);
  assert.match(persona, /presentUrl/);
});

test('parsePresentIntent and formatElapsed handle valid and invalid inputs deterministically', () => {
  assert.deepEqual(parsePresentIntent('?document=abc&present=1&slide=3'), { active: true, startSlide: 3 });
  assert.deepEqual(parsePresentIntent('?present=true'), { active: true, startSlide: null });
  assert.deepEqual(parsePresentIntent('?present=0&slide=2'), { active: false, startSlide: 2 });
  assert.deepEqual(parsePresentIntent('?present=1&slide=0'), { active: true, startSlide: null });
  assert.deepEqual(parsePresentIntent('?present=1&slide=abc'), { active: true, startSlide: null });
  assert.equal(formatElapsed(0), '00:00');
  assert.equal(formatElapsed(65), '01:05');
  assert.equal(formatElapsed(3661), '61:01');
});

test('GET /documents/:id/present returns presentUrl + speaker notes flags, refuses non-decks/invalid slides/denied actors, and serves present-ui.mjs', async () => {
  const deckId = randomUUID();
  const docId = randomUUID();
  const docs = new Map([
    [deckId, { id: deckId, model: makeDeckModel('Q4 Launch Deck') }],
    [docId, { id: docId, model: validate(initial('docx', 'Quarterly Memo')) }],
  ]);
  const denied = new Set();
  const ctx = {
    appPackageDir: PKG_DIR,
    pool: buildInMemoryPool(docs),
    authorization: {
      registerResource() {},
      currentActor: () => ({ issuer: 'test', sub: 'alice', principalId: 'p-alice', tenantIds: ['t-1'], isActive: true }),
      authorize: async ({ permission }) => ({ allowed: !denied.has(permission) }),
    },
  };
  const app = express();
  app.use('/api/presentations/editor', createOfficeEditorRoutes(ctx));
  const server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    // Asset served cleanly
    const assetRes = await fetch(`${base}/api/presentations/editor/assets/present-ui.mjs`);
    assert.equal(assetRes.status, 200);
    assert.match(assetRes.headers.get('content-type') || '', /javascript/i);

    // Valid deck present link
    const okRes = await fetch(`${base}/api/presentations/editor/documents/${deckId}/present?slide=2`);
    assert.equal(okRes.status, 200);
    const body = await okRes.json();
    assert.equal(body.status, 'ready');
    assert.equal(body.slideCount, 3);
    assert.equal(body.startSlide, 2);
    assert.equal(body.presentUrl, `/api/presentations/editor/app?document=${deckId}&present=1&slide=2`);
    assert.deepEqual(body.slides.map((s) => ({ index: s.index, hasNotes: s.hasNotes })), [
      { index: 1, hasNotes: true },
      { index: 2, hasNotes: true },
      { index: 3, hasNotes: false },
    ]);

    // Refuses non-deck Word document
    const docxRes = await fetch(`${base}/api/presentations/editor/documents/${docId}/present`);
    assert.equal(docxRes.status, 400);
    assert.equal((await docxRes.json()).error, 'office_present_requires_deck');

    // Refuses out-of-range and malformed slide query
    assert.equal((await fetch(`${base}/api/presentations/editor/documents/${deckId}/present?slide=0`)).status, 400);
    assert.equal((await fetch(`${base}/api/presentations/editor/documents/${deckId}/present?slide=99`)).status, 400);
    assert.equal((await fetch(`${base}/api/presentations/editor/documents/${deckId}/present?slide=two`)).status, 400);

    // Refuses missing document.read permission
    denied.add('document.read');
    assert.equal((await fetch(`${base}/api/presentations/editor/documents/${deckId}/present`)).status, 403);
  } finally {
    await new Promise((r) => server.close(r));
  }
});
