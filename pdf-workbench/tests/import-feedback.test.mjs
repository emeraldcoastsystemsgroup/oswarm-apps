/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Check corrective feedback for the actual source-validation error and the upload limit.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bytes, LIMITS } from '../routes/model.mjs';
import { pdfErrorMessage } from '../tools/content-model.mjs';

test('an invalid PDF source tells the user to choose a readable file', () => {
  assert.throws(() => bytes(Buffer.from('Synthetic text with a PDF filename.')), error => {
    assert.equal(error.status, 400);
    assert.equal(pdfErrorMessage(error.code), 'Choose a readable PDF within the upload size limit.');
    return true;
  });
});

test('a rejected multipart upload tells the user to choose one PDF within the limit', () => {
  const oversized = Buffer.alloc(LIMITS.bytes + 1);
  oversized.write('%PDF-');
  assert.throws(() => bytes(oversized), { status: 413, code: 'pdf_input_limit_or_format' });
  assert.equal(pdfErrorMessage('pdf_upload_limit'), 'Choose one PDF within the upload size limit.');
});
