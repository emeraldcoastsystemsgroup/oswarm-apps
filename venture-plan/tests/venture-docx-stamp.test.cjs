/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Test actual Word archives across two request clocks and two model versions. */
'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { Document, Packer, Paragraph } = require('docx');
const JSZip = require('jszip');
const { stampVentureDocx } = require('../routes/venture-docx-stamp');

const SNAPSHOT = '2026-11-30T14:00:10.000Z';
const DOCUMENT_XML = 'word/document.xml';
const CORE_XML = 'docProps/core.xml';
const render = (text) => Packer.toBuffer(new Document({
  title: 'Warehouse labels',
  sections: [{ children: [new Paragraph(text)] }],
}));

test('APP-VENTURE-DOCX-STABLE-SHARE-001 keeps unchanged Word bytes across request clocks', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-01T09:19:46Z') });
  const text = 'Batch minimum: 150 labels';
  const first = await render(text);
  t.mock.timers.setTime(Date.parse('2026-12-01T09:45:08Z'));
  const second = await render(text);
  assert.notDeepEqual(first, second, 'the normal renderer changes the bytes with the clock');

  const stamped = await stampVentureDocx(first, SNAPSHOT);
  assert.deepEqual(await stampVentureDocx(second, SNAPSHOT), stamped);
  const originalZip = await JSZip.loadAsync(first);
  const stableZip = await JSZip.loadAsync(stamped);
  assert.deepEqual(Object.keys(stableZip.files).sort(), Object.keys(originalZip.files).sort());
  for (const [name, original] of Object.entries(originalZip.files)) {
    const stable = stableZip.files[name];
    assert.equal(stable.date.toISOString(), SNAPSHOT, name);
    if (!original.dir && name !== CORE_XML) {
      assert.deepEqual(await stable.async('nodebuffer'), await original.async('nodebuffer'), name);
    }
  }
  const metadata = await stableZip.file(CORE_XML).async('string');
  for (const key of ['created', 'modified']) {
    assert.ok(metadata.includes(`<dcterms:${key} xsi:type="dcterms:W3CDTF">${SNAPSHOT}</dcterms:${key}>`));
  }
  assert.match(await stableZip.file(DOCUMENT_XML).async('string'), /Batch minimum: 150 labels/);
});

test('changed plan content changes the digest even when the computation date stays the same', async () => {
  const before = await stampVentureDocx(await render('Batch minimum: 150 labels'), SNAPSHOT);
  const after = await stampVentureDocx(await render('Batch minimum: 200 labels'), SNAPSHOT);
  assert.notDeepEqual(after, before);
  assert.match(await (await JSZip.loadAsync(after)).file(DOCUMENT_XML).async('string'), /Batch minimum: 200 labels/);
});
