import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  applyCharacterStyleRange,
  applyParagraphStyleRange,
  describeStorySelection,
  reconcileStoryText,
  resolveToggleStyle,
  storyToPlainText,
} from '../tools/story-runs.mjs';
import { fixture } from './fixtures/fixture.mjs';
import { requireRuntime } from './fixtures/runtime.mjs';
import { mountSharedEditor } from './fixtures/shared-ui.mjs';
import { createPublication, openStudio, choose, done } from './fixtures/publishing-ui.mjs';

const { chromium } = requireRuntime('playwright');

function sampleParagraphs() {
  return [
    { style: 'heading', runs: [{ text: 'Quarterly ', style: 'default' }, { text: 'Highlights', style: 'header' }] },
    { style: 'body', runs: [{ text: 'Read ', style: 'default' }, { text: 'important', style: 'bold' }, { text: ' notes here.', style: 'default' }] },
  ];
}

test('story-runs preserves mixed runs and paragraph styles across no-op Apply text, edits, and selection styling', () => {
  const original = sampleParagraphs();
  const plain = storyToPlainText(original);
  assert.equal(plain, 'Quarterly Highlights\nRead important notes here.');

  // Clicking Apply text with unchanged plain text keeps every paragraph style and run intact
  assert.deepEqual(reconcileStoryText(original, plain, 'body', 'default'), original);

  // Appending text at the end of paragraph 2 keeps heading + bold runs untouched
  const edited = reconcileStoryText(original, plain + ' Today.', 'body', 'default');
  assert.equal(edited[0].style, 'heading');
  assert.deepEqual(edited[0].runs, original[0].runs);
  assert.equal(edited[1].style, 'body');
  assert.deepEqual(edited[1].runs, [
    { text: 'Read ', style: 'default' },
    { text: 'important', style: 'bold' },
    { text: ' notes here. Today.', style: 'default' },
  ]);

  // Applying a character style to one word leaves every other run intact
  const notesAt = plain.indexOf('notes');
  const styled = applyCharacterStyleRange(original, notesAt, notesAt + 5, 'italic');
  assert.deepEqual(styled[0], original[0]);
  assert.deepEqual(styled[1].runs, [
    { text: 'Read ', style: 'default' },
    { text: 'important', style: 'bold' },
    { text: ' ', style: 'default' },
    { text: 'notes', style: 'italic' },
    { text: ' here.', style: 'default' },
  ]);

  // Applying a paragraph style affects only the paragraph at the caret, keeping all runs intact
  const paraUpdated = applyParagraphStyleRange(styled, 2, 2, 'callout');
  assert.equal(paraUpdated[0].style, 'callout');
  assert.deepEqual(paraUpdated[0].runs, styled[0].runs);
  assert.equal(paraUpdated[1].style, 'body');
  assert.deepEqual(paraUpdated[1].runs, styled[1].runs);

  // resolveToggleStyle creates bold/italic variants and reuses matching styles
  const styles = {
    default: { font: 'Libertinus Serif', size: 12, weight: 400, style: 'normal', color: [0, 0, 0] },
  };
  const bold = resolveToggleStyle(styles, 'default', 'bold');
  assert.equal(bold.styleName, 'default_bold');
  assert.equal(bold.createOp.values.weight, 700);
  styles[bold.styleName] = bold.createOp.values;
  const reused = resolveToggleStyle(styles, 'default', 'bold');
  assert.equal(reused.styleName, 'default_bold');
  assert.equal(reused.createOp, null);
  const unbold = resolveToggleStyle(styles, 'default_bold', 'bold');
  assert.equal(unbold.styleName, 'default');
  assert.equal(unbold.createOp, null);

  const info = describeStorySelection({ characterStyles: styles, paragraphStyles: { heading: {}, body: {} } }, { paragraphs: styled }, notesAt, notesAt + 5);
  assert.equal(info.paraStart, 1);
  assert.equal(info.paraStyle, 'body');
  assert.equal(info.selectedText, 'notes');
});

test('concierge replace-story round-trips mixed runs and renders embedded bold + italic fonts in the native PDF', { timeout: 180000 }, async t => {
  const f = await fixture({ http: true });
  t.after(() => f.close());
  const call = (path, { method = 'GET', body } = {}) => fetch(f.url + '/api/publishing-studio' + path, {
    method,
    headers: { 'x-test-owner': 'alice', ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

  const created = await (await call('/documents', { method: 'POST', body: { title: 'Mixed Runs Concierge', pageCount: 1, requestKey: randomUUID() } })).json();
  const docId = created.document.id;
  const contract = await (await call('/editing-contract')).json();
  const ops = [
    { op: 'set-paragraph-style', name: 'heading', values: { leading: 4, spaceAfter: 10, indent: 0, align: 'center' } },
    { op: 'set-character-style', name: 'default_bold', values: { font: 'Libertinus Serif', size: 12, weight: 700, style: 'normal', color: [0, 0, 0] } },
    { op: 'set-character-style', name: 'default_italic', values: { font: 'Libertinus Serif', size: 12, weight: 400, style: 'italic', color: [0, 0, 0] } },
    {
      op: 'replace-story',
      story: 'story',
      paragraphs: [
        { style: 'heading', runs: [{ text: 'Spring Edition', style: 'header' }] },
        { style: 'body', runs: [{ text: 'Select ', style: 'default' }, { text: 'bold', style: 'default_bold' }, { text: ' and ', style: 'default' }, { text: 'italic', style: 'default_italic' }, { text: ' words.', style: 'default' }] },
      ],
    },
  ];
  const editRes = await call(`/documents/${docId}/edits`, {
    method: 'POST',
    body: { baseRevision: 1, requestKey: contract.requestKey, operationsJson: JSON.stringify(ops) },
  });
  assert.equal(editRes.status, 200);
  const saved = (await (await call(`/documents/${docId}`)).json()).document;
  assert.deepEqual(saved.model.stories[0].paragraphs, ops[3].paragraphs);

  // Render real PDF and verify embedded bold + italic fonts and extracted text
  const renderRes = await call(`/documents/${docId}/render`, { method: 'POST', body: { revision: 2, requestKey: randomUUID() } });
  assert.equal(renderRes.status, 202);
  const { job } = await renderRes.json();
  for (let i = 0; i < 600; i++) {
    const status = (await (await call('/jobs/' + job.id)).json()).job;
    if (status.state === 'ready') break;
    assert.notEqual(status.state, 'failed', JSON.stringify(status));
    await new Promise(r => setTimeout(r, 100));
  }
  const pdfRes = await call(`/documents/${docId}/revisions/2/content?format=pdf`);
  assert.equal(pdfRes.status, 200);
  const pdfBytes = Buffer.from(await pdfRes.arrayBuffer());
  const scratch = mkdtempSync(join(tmpdir(), 'pub-runs-pdf-'));
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  const pdfPath = join(scratch, 'mixed.pdf');
  writeFileSync(pdfPath, pdfBytes);

  const fonts = spawnSync('/usr/bin/pdffonts', [pdfPath], { encoding: 'utf8', timeout: 10000 });
  assert.equal(fonts.status, 0, fonts.stderr);
  assert.match(fonts.stdout, /LibertinusSerif-Regular/);
  assert.match(fonts.stdout, /LibertinusSerif-Bold/);
  assert.match(fonts.stdout, /LibertinusSerif-Italic/);
  const extracted = spawnSync('/usr/bin/pdftotext', [pdfPath, '-'], { encoding: 'utf8', timeout: 10000 });
  assert.equal(extracted.status, 0, extracted.stderr);
  assert.match(extracted.stdout, /Spring Edition/);
  assert.match(extracted.stdout, /Select bold and italic words\./);
});

test('Chromium 1440x900 and 412x915: inline in-frame bold/italic/paragraph styling keeps all other runs on Apply text and embeds bold/italic in PDF', { timeout: 240000 }, async t => {
  const f = await fixture({ http: true, extend: mountSharedEditor });
  t.after(() => f.close());
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());

  const created = await createPublication(f, { title: 'Inline Mixed Story', pageCount: 1 });
  const docId = created.id;
  await f.context('alice').store.save(docId, {
    baseRevision: 1,
    requestKey: randomUUID(),
    operations: [
      { op: 'set-paragraph-style', name: 'heading', values: { leading: 4, spaceAfter: 8, indent: 0, align: 'center' } },
      {
        op: 'replace-story',
        story: 'story',
        paragraphs: [
          { style: 'body', runs: [{ text: 'Headline Banner', style: 'default' }] },
          { style: 'body', runs: [{ text: 'One bold word and one italic word.', style: 'default' }] },
        ],
      },
    ],
  });

  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const errors = [], dialogs = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', d => { dialogs.push(d.message()); void d.dismiss(); });

  await openStudio(page, f.url, docId, 2);
  await choose(page, 'frame1');

  // 1. Enter inline editing inside the frame on the page canvas
  await page.locator('#edit-in-frame').click();
  await page.locator('.pub-inline-surface').waitFor({ state: 'visible' });

  // Select "bold" inside paragraph 2 of .pub-inline-surface and press Bold
  await page.evaluate(() => {
    const p = document.querySelectorAll('.pub-inline-surface > p')[1];
    const textNode = p.firstChild.firstChild;
    const idx = textNode.nodeValue.indexOf('bold');
    const range = document.createRange();
    range.setStart(textNode, idx);
    range.setEnd(textNode, idx + 4);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    p.closest('.pub-inline-surface').dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  });
  await page.locator('.pub-inline-bar .pub-inline-bold').click();

  // Select "italic" inside paragraph 2 and press Italic
  await page.evaluate(() => {
    const p = document.querySelectorAll('.pub-inline-surface > p')[1];
    const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const idx = node.nodeValue.indexOf('italic');
      if (idx >= 0) {
        const range = document.createRange();
        range.setStart(node, idx);
        range.setEnd(node, idx + 6);
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
        p.closest('.pub-inline-surface').dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
        break;
      }
    }
  });
  await page.locator('.pub-inline-bar .pub-inline-italic').click();

  // Put caret on paragraph 1 and apply "heading" paragraph style only to paragraph 1
  await page.evaluate(() => {
    const p = document.querySelectorAll('.pub-inline-surface > p')[0];
    const textNode = p.firstChild.firstChild;
    const range = document.createRange();
    range.setStart(textNode, 2);
    range.setEnd(textNode, 2);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    p.closest('.pub-inline-surface').dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  });
  await page.locator('.pub-inline-bar .pub-inline-para').selectOption('heading');
  await page.locator('.pub-inline-bar .pub-inline-done').click();
  await page.locator('.pub-inline-surface').waitFor({ state: 'detached' });

  // 2. Click #replace-story (Apply text) AND append a word via #story-text — verify runs are NOT discarded
  await page.evaluate(() => { document.getElementById('replace-story').click(); });
  await page.locator('#story-text').evaluate(el => {
    el.value = el.value + ' Done.';
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });

  // 3. Save and verify exact multi-paragraph, multi-run model in SQL
  await page.locator('#save').click();
  await page.waitForFunction(() => document.querySelector('#revision').textContent === 'Revision 3');
  const saved = (await f.context('alice').store.get(docId)).document;
  const paras = saved.model.stories[0].paragraphs;
  assert.equal(paras.length, 2);
  assert.equal(paras[0].style, 'heading', 'paragraph 1 uses heading style');
  assert.equal(paras[1].style, 'body', 'paragraph 2 keeps body style');
  assert.deepEqual(paras[1].runs.map(r => [r.text, r.style]), [
    ['One ', 'default'],
    ['bold', 'default_bold'],
    [' word and one ', 'default'],
    ['italic', 'default_italic'],
    [' word. Done.', 'default'],
  ]);

  // 4. Download PDF and verify Bold + Italic embedded fonts and exact text
  const dlPromise = page.waitForEvent('download', { timeout: 120000 });
  await page.locator('#export-pdf').click();
  const dl = await dlPromise;
  const pdfPath = await dl.path();
  const fonts = spawnSync('/usr/bin/pdffonts', [pdfPath], { encoding: 'utf8', timeout: 10000 });
  assert.equal(fonts.status, 0, fonts.stderr);
  assert.match(fonts.stdout, /LibertinusSerif-Regular/);
  assert.match(fonts.stdout, /LibertinusSerif-Bold/);
  assert.match(fonts.stdout, /LibertinusSerif-Italic/);
  const textOut = spawnSync('/usr/bin/pdftotext', [pdfPath, '-'], { encoding: 'utf8', timeout: 10000 });
  assert.equal(textOut.status, 0, textOut.stderr);
  assert.match(textOut.stdout, /Headline Banner/);
  assert.match(textOut.stdout, /One bold word and one italic word\. Done\./);

  // 5. Phone 412x915 touch viewport: verify >= 44px targets, zero overflow, and per-selection bold in Text sheet
  const phoneCtx = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2.625 });
  t.after(() => phoneCtx.close());
  const phone = await phoneCtx.newPage();
  phone.on('pageerror', e => errors.push('phone: ' + e.message));
  await openStudio(phone, f.url, docId, 3);
  assert.equal(await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true, 'no horizontal overflow at 412x915');
  await phone.locator('#spread .selection-box[data-item="frame1"]').tap();
  await phone.locator('.pub-toolrow').getByRole('button', { name: 'Text', exact: true }).tap();
  const phoneBold = phone.locator('dialog[open] #story-sel-bold');
  const phoneItalic = phone.locator('dialog[open] #story-sel-italic');
  await phoneBold.waitFor({ state: 'visible' });
  const boldBox = await phoneBold.boundingBox();
  const italicBox = await phoneItalic.boundingBox();
  assert.ok(boldBox.height >= 44 && boldBox.width >= 44, `phone bold button >= 44px (got ${boldBox.width}x${boldBox.height})`);
  assert.ok(italicBox.height >= 44 && italicBox.width >= 44, `phone italic button >= 44px (got ${italicBox.width}x${italicBox.height})`);

  // Select "Headline" in #story-text on phone and tap Bold -> keeps paragraph 2's bold & italic runs intact
  await phone.locator('dialog[open] #story-text').evaluate(el => {
    el.focus();
    el.setSelectionRange(0, 8);
    el.dispatchEvent(new Event('select', { bubbles: true }));
  });
  await phoneBold.tap();
  await phone.locator('dialog[open] #story-selection-info').filter({ hasText: /default_bold/ }).waitFor();
  assert.equal(await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true, 'no horizontal overflow with Text sheet open at 412x915');
  await done(phone);

  assert.deepEqual(errors, []);
  assert.deepEqual(dialogs, []);
});
