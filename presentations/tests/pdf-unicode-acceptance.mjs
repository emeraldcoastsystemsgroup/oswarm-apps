#!/usr/bin/env node
/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Independently decode genuine Office PDF exports and expose silent Unicode substitution as an on-demand acceptance failure.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Require real embedded subsets, independently rendered glyph pixels, all Office kinds, concurrent isolation and explicit missing-glyph refusal.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | Prove source spaces around punctuation stay visually separated and extract with the original words across standard font families.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { initial, paragraph, cellStyle } from '../tools/office/model.mjs';
import { renderOffice } from '../routes/office-editor/formats.mjs';

const CASE_ID = 'presentations:pdf-unicode-export';
const FIXTURES = [
  ['ascii', 'ASCII123', false],
  ['latin', 'Résumé', false],
  ['unicode', '中文🌍', true],
  ['cjk', '中文', true],
  ['emoji', '🌍', true],
  ['greek-cyrillic', 'αЖ✓', true],
  ['escaping', '(a)\\/Font<12>[safe]', false],
  ['question-control', '?', false],
];

function poppler(command, args) {
  const result = spawnSync(command, args, { encoding: 'utf8', timeout: 15000 });
  assert.equal(result.status, 0, 'Independent Poppler is required: ' + (result.error?.message || result.stderr));
  return result.stdout;
}

async function raster(file) {
  const prefix = file + '-render';
  poppler('pdftoppm', ['-singlefile', '-gray', '-scale-to', '600', file, prefix]);
  const bytes = await readFile(prefix + '.pgm');
  const header = /^P5\s+(?:#[^\n]*\s+)*(\d+)\s+(\d+)\s+255\s/.exec(bytes.subarray(0, 200).toString('latin1'));
  assert.ok(header, 'Poppler must produce an actual bounded grayscale raster.');
  const pixels = bytes.subarray(header[0].length);
  assert.equal(pixels.length, Number(header[1]) * Number(header[2]));
  return { width: Number(header[1]), height: Number(header[2]),
    inkPixels: pixels.reduce((sum, value) => sum + (value < 240 ? 1 : 0), 0),
    sha256: createHash('sha256').update(pixels).digest('hex') };
}

function word(text, title = 'Media review') {
  const model = initial('docx', title);
  model.pages[0].blocks = [paragraph(text)];
  return model;
}

async function modelSample(directory, name, model, expected, embedded) {
  const bytes = await renderOffice(model, 'pdf');
  assert.ok(bytes.subarray(0, 8).toString().startsWith('%PDF-'));
  const file = join(directory, name + '.pdf');
  await writeFile(file, bytes);
  const actual = poppler('pdftotext', ['-raw', file, '-']).replace(/\f/g, '').trim();
  const fonts = poppler('pdffonts', [file]);
  await writeFile(join(directory, name + '-fonts.txt'), fonts);
  await writeFile(join(directory, name + '.txt'), actual + '\n');
  const visible = await raster(file), embeddedSubset = /\S+\+\S+\s+CID TrueType\s+Identity-H\s+yes\s+yes\s+yes/.test(fonts);
  const textEqual = typeof expected === 'string' ? actual === expected
    : expected.every(value => actual.replace(/\s/g, '').includes(value.replace(/\s/g, '')));
  return { name, input: expected, actual, textEqual, embeddedSubset, raster: visible,
    equal: textEqual && visible.inkPixels > 0 && (!embedded || embeddedSubset),
    bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
}


async function spacingSample(directory, name, model, text) {
  const sample = await modelSample(directory, name, model, text, false);
  const boxes = poppler('pdftotext', ['-bbox', join(directory, name + '.pdf'), '-']);
  const words = [...boxes.matchAll(/<word xMin="([^"]+)" yMin="[^"]+" xMax="([^"]+)" yMax="[^"]+">([^<]+)<\/word>/g)];
  const close = words.find(word => word[3] === '&lt;12&gt;');
  const following = words.find(word => word[3] === '[safe]');
  const gapPoints = close && following ? Number((Number(following[1]) - Number(close[2])).toFixed(3)) : null;
  return {...sample, gapPoints, equal: sample.equal && gapPoints > 0};
}

async function standardSpacingSamples(directory) {
  const text = '(a) \\ /Font <12> [safe]';
  const samples = [];
  for (const [name, fontFamily] of [['sans', 'Arial'], ['serif', 'Times New Roman'], ['mono', 'Courier New']]) {
    const model = word(text);
    model.pages[0].blocks = [paragraph(text, {fontFamily, fontSize:18})];
    samples.push(await spacingSample(directory, 'standard-spacing-' + name, model, text));
  }

  const mixed = word('');
  const normal = paragraph('<12> ', {fontSize:18});
  const bold = paragraph('[safe]', {fontSize:18, bold:true});
  normal.runs.push(...bold.runs);
  mixed.pages[0].blocks = [normal];
  samples.push(await spacingSample(directory, 'standard-spacing-mixed', mixed, '<12> [safe]'));
  return samples;
}

async function officeKinds(directory) {
  const document = word('中文🌍', 'Unicode title 中文🌍');
  document.header = 'Header中'; document.footer = 'Footer🌍';
  const slide = initial('pptx', 'Unicode slide');
  slide.pages[0].objects[0].runs[0].text = '中文🌍';
  const sheet = initial('xlsx', 'Unicode workbook');
  sheet.sheets[0].name = '工作表'; sheet.sheets[0].cells.A1 = { value: '中文🌍', style: cellStyle() };
  const boundary = 'A'.repeat(31) + '🌍';
  sheet.sheets[0].cells.A2 = { value: boundary, style: cellStyle() };
  const samples = [];
  samples.push(await modelSample(directory, 'word-frames', document, ['Header中', '中文🌍', 'Footer🌍'], true));
  assert.match(poppler('pdfinfo', [join(directory, 'word-frames.pdf')]), /Unicode title 中文🌍/u);
  samples.push(await modelSample(directory, 'slides', slide, '中文🌍', true));
  samples.push(await modelSample(directory, 'workbook', sheet, ['工作表', '中文🌍', boundary], true));
  return samples;
}

/**
 * @description Render real Office fixtures and independently decode text, fonts and glyph pixels, including isolation and refusal controls.
 * @param {object} options Optional output root; supplied roots retain only a new unique evidence directory.
 * @returns {Promise<object>} Honest pass/fail result, fixture measurements and cleanup disposition.
 */
export async function runPdfUnicodeAcceptance({ output } = {}) {
  if (output) await mkdir(resolve(output), { recursive: true, mode: 0o700 });
  const directory = await mkdtemp(join(output ? resolve(output) : tmpdir(), 'office-pdf-unicode-'));
  try {
    const samples = [];
    for (const [name, text, embedded] of FIXTURES) samples.push(await modelSample(directory, name, word(text), text, embedded));
    assert.equal(samples[0].equal, true, 'The real ASCII PDF control must round-trip before Unicode is assessed.');
    const question = samples.find(value => value.name === 'question-control');
    for (const name of ['cjk', 'emoji']) {
      const sample = samples.find(value => value.name === name);
      sample.equal &&= sample.raster.sha256 !== question.raster.sha256;
    }
    samples.push(...await standardSpacingSamples(directory));
    samples.push(...await officeKinds(directory));
    samples.push(...await Promise.all([
      modelSample(directory, 'concurrent-cjk', word('中文中'), '中文中', true),
      modelSample(directory, 'concurrent-cjk-reversed', word('文中文'), '文中文', true),
      modelSample(directory, 'concurrent-emoji', word('🌍🌍'), '🌍🌍', true),
    ]));
    await assert.rejects(renderOffice(word(String.fromCodePoint(0x10ffff)), 'pdf'),
      error => error.code === 'office_pdf_character_unavailable', 'Unknown glyphs must refuse rather than silently substitute.');
    const result = { case: CASE_ID, state: samples.every(value => value.equal) ? 'pass' : 'fail',
      boundary: 'Actual Word/PowerPoint/Excel PDF serializer; independent Poppler text, embedded-font and pixel evidence. No native account, database or provider.',
      missingGlyphRefusal: 'pass', samples, retained: Boolean(output), ...(output ? { output: directory } : {}) };
    await writeFile(join(directory, 'result.json'), JSON.stringify(result, null, 2) + '\n');
    return result;
  } finally {
    if (!output) await rm(directory, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  assert.ok(process.argv.includes('--execute'), 'Explicit --execute required for this on-demand acceptance case.');
  const result = await runPdfUnicodeAcceptance({ output: process.env.OSHAL_OFFICE_PDF_ACCEPTANCE_OUTPUT });
  process.stdout.write('RESULT ' + JSON.stringify(result) + '\n');
  process.exitCode = result.state === 'pass' ? 0 : 1;
}
