import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { apply, initial } from '../routes/model.mjs';
import {
  parsePageRanges,
  reorderPageIds,
  resolveInsertPosition,
  buildRotateOperations,
  buildInsertSourceOperation,
} from '../tools/page-organize.mjs';
import { requireRuntime } from './fixtures/runtime.mjs';

const express = requireRuntime('express');
const { createPdfRoutes } = await import('../routes/application.mjs');
const PKG_DIR = resolve(import.meta.dirname, '..');

test('parsePageRanges, reorderPageIds, resolveInsertPosition, and buildRotateOperations handle valid and invalid inputs', () => {
  assert.equal(parsePageRanges('', 5), undefined);
  assert.equal(parsePageRanges('all', 5), undefined);
  assert.deepEqual(parsePageRanges('2-3', 5), [1, 2]);
  assert.deepEqual(parsePageRanges('1, 3-5, 2', 5), [0, 2, 3, 4, 1]);
  assert.throws(() => parsePageRanges('0', 5), /Invalid page selector/);
  assert.throws(() => parsePageRanges('4-2', 5), /lower to higher/);
  assert.throws(() => parsePageRanges('6', 5), /exceeds/);

  const ids = ['p1', 'p2', 'p3', 'p4', 'p5'];
  // Drag page 5 (index 4) before page 2 (index 1)
  assert.deepEqual(reorderPageIds(ids, 4, 1), ['p1', 'p5', 'p2', 'p3', 'p4']);
  // Drag page 1 (index 0) to end (index 4)
  assert.deepEqual(reorderPageIds(ids, 0, 4), ['p2', 'p3', 'p4', 'p5', 'p1']);
  assert.throws(() => reorderPageIds(ids, 5, 0), /valid source page/);

  assert.equal(resolveInsertPosition('start', 5), 0);
  assert.equal(resolveInsertPosition('end', 5), 5);
  assert.equal(resolveInsertPosition('after:1', 5), 1);
  assert.equal(resolveInsertPosition('before-selected', 5, [2, 3]), 2);
  assert.equal(resolveInsertPosition('after-selected', 5, [1, 2]), 3);
  assert.throws(() => resolveInsertPosition('bogus', 5), /Unsupported insertion position/);

  assert.deepEqual(buildRotateOperations(['p1', 'p2'], 'left'), [
    { op: 'rotate', page: 'p1', degrees: 270 },
    { op: 'rotate', page: 'p2', degrees: 270 },
  ]);
  assert.deepEqual(buildRotateOperations(['p1'], 'right'), [
    { op: 'rotate', page: 'p1', degrees: 90 },
  ]);
  assert.throws(() => buildRotateOperations([], 'left'), /Select a page/);
});

test('CREATE-TOOL-PDF-WORKBENCH-09 acceptance in routes/model.mjs: drag page 5 before page 2, rotate left/right, and insert pages 2-3 of Source B after page 1', () => {
  const mkSource = (count) => ({
    id: randomUUID(),
    pages: Array.from({ length: count }, (_, index) => ({
      index, cropBox: [0, 0, 612, 792], rotation: 0, objects: [],
    })),
    fields: [],
  });
  const srcA = mkSource(5);
  const srcB = mkSource(4);
  const base = initial(srcA);
  const origIds = base.pages.map((p) => p.id);

  // 1. Drag page 5 before page 2
  const reorderedIds = reorderPageIds(origIds, 4, 1);
  // 2. Rotate page 1 left (270) then right (90) -> net 0; rotate page 5 left (270)
  const rotLeftP1 = buildRotateOperations([origIds[0]], 'left');
  const rotRightP1 = buildRotateOperations([origIds[0]], 'right');
  const rotLeftP5 = buildRotateOperations([origIds[4]], 'left');
  // 3. Insert pages 2-3 of Source B after page 1 (position = 1)
  const insertOp = buildInsertSourceOperation({
    sourceId: srcB.id,
    sourcePageCount: srcB.pages.length,
    pageSpec: '2-3',
    position: resolveInsertPosition('after:1', base.pages.length),
    currentPageCount: base.pages.length,
  });

  assert.deepEqual(insertOp, { op: 'merge', source: srcB.id, indices: [1, 2], position: 1 });

  const after = apply(base, [
    { op: 'reorder', pageIds: reorderedIds },
    ...rotLeftP1,
    ...rotRightP1,
    ...rotLeftP5,
    insertOp,
  ], [srcA, srcB]);

  assert.equal(after.pages.length, 7);
  assert.deepEqual(
    after.pages.map((p) => `${p.source === srcA.id ? 'A' : 'B'}${p.index + 1}@${p.rotation}`),
    ['A1@0', 'B2@0', 'B3@0', 'A5@270', 'A2@0', 'A3@0', 'A4@0'],
  );
});

test('GET /ui/page-organize.mjs is served under document.view and refuses unauthorized callers', async () => {
  const denied = new Set();
  const ctx = {
    appPackageDir: PKG_DIR,
    pool: { connect: () => { throw new Error('unexpected SQL'); } },
    intent: () => { throw new Error('unexpected engine'); },
    authorization: {
      currentActor: () => ({ issuer: 'fixture', sub: 'alice', isActive: true }),
      authorize: async ({ permission }) => ({ allowed: !denied.has(permission) }),
      registerResource: () => {},
    },
  };
  const app = express();
  app.use('/api/pdf-workbench', createPdfRoutes(ctx));
  const server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const url = `http://127.0.0.1:${server.address().port}`;
  try {
    const ok = await fetch(`${url}/api/pdf-workbench/ui/page-organize.mjs`);
    assert.equal(ok.status, 200);
    assert.match(ok.headers.get('content-type') || '', /javascript/i);
    assert.match(await ok.text(), /export function reorderPageIds/);

    denied.add('document.view');
    const forbidden = await fetch(`${url}/api/pdf-workbench/ui/page-organize.mjs`);
    assert.equal(forbidden.status, 403);
  } finally {
    await new Promise((r) => server.close(r));
  }
});
