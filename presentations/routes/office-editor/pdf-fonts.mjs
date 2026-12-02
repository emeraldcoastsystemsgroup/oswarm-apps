/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Embed covering TrueType subsets and exact Unicode maps per PDF render instead of substituting question marks.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Measure the same standard PDF glyphs the content stream draws.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { deflateSync } from 'node:zlib';
import { fail } from '../../tools/office/model.mjs';
import { standardPdfAdvance } from './pdf-standard-widths.mjs';

const require = createRequire(import.meta.url), context = new AsyncLocalStorage();
const FILES = ['DejaVuSans.ttf', 'DroidSansFallbackFull.ttf', 'NotoEmoji-Regular.ttf'];
const graphemes = new Intl.Segmenter('und', { granularity: 'grapheme' });
const EXTRA = new Map([
 [0x20ac,0x80],[0x201a,0x82],[0x0192,0x83],[0x201e,0x84],[0x2026,0x85],[0x2020,0x86],[0x2021,0x87],
 [0x02c6,0x88],[0x2030,0x89],[0x0160,0x8a],[0x2039,0x8b],[0x0152,0x8c],[0x017d,0x8e],[0x2018,0x91],
 [0x2019,0x92],[0x201c,0x93],[0x201d,0x94],[0x2022,0x95],[0x2013,0x96],[0x2014,0x97],[0x02dc,0x98],
 [0x2122,0x99],[0x0161,0x9a],[0x203a,0x9b],[0x0153,0x9c],[0x017e,0x9e],[0x0178,0x9f],
]);
let coveringFonts;

function ansiByte(character) {
 const code = character.codePointAt(0);
 if (/^[\t\r\n]$/.test(character)) return 32;
 return EXTRA.get(code) ?? (code >= 0x20 && code <= 0x7e || code >= 0xa0 && code <= 0xff ? code : null);
}

function ansiString(text) {
 let output = '(';
 for (const character of text) {
  const byte = ansiByte(character);
  if (byte === null) throw new Error('Non-WinAnsi text requires an embedded PDF font');
  if ([0x28, 0x29, 0x5c].includes(byte)) output += '\\' + String.fromCharCode(byte);
  else output += byte < 0x20 || byte > 0x7e ? '\\' + byte.toString(8).padStart(3, '0') : String.fromCharCode(byte);
 }
 return output + ')';
}

function utf16Hex(text) { return Buffer.from(text, 'utf16le').swap16().toString('hex').toUpperCase(); }

async function loadFonts() {
 const fontkit = require('../../vendor/pdf-fonts/fontkit.cjs');
 return Promise.all(FILES.map(async (file, index) => ({ key: 'UF' + (index + 1),
  font: fontkit.create(await readFile(new URL('../../fonts/pdf/' + file, import.meta.url))) })));
}

function spans(text) {
 const output = [], fonts = context.getStore().fonts;
 for (const { segment } of graphemes.segment(String(text))) {
  const points = [...segment].map(character => character.codePointAt(0));
  const entry = [...segment].every(character => ansiByte(character) !== null) ? null
   : fonts.find(value => points.every(point => value.font.hasGlyphForCodePoint(point)));
  if (entry === undefined) fail('office_pdf_character_unavailable',
   'PDF export has no covering font for ' + points.map(point => 'U+' + point.toString(16).toUpperCase()).join(' ') + '.');
  if (output.length && output.at(-1).entry === entry) output.at(-1).text += segment;
  else output.push({ entry, text: segment });
 }
 return output;
}

function slotFor(entry) {
 const slots = context.getStore().slots;
 if (!slots.has(entry.key)) slots.set(entry.key, { ...entry, subset: entry.font.createSubset(), codes: new Map() });
 return slots.get(entry.key);
}

function encodedGlyph(slot, glyph) {
 const unicode = String.fromCodePoint(...glyph.codePoints), key = glyph.id + ':' + utf16Hex(unicode);
 if (!slot.codes.has(key)) {
  if (slot.codes.size >= 65534) fail('office_export_limit', 'This PDF uses too many distinct glyphs.');
  slot.codes.set(key, { cid: slot.codes.size + 1, gid: slot.subset.includeGlyph(glyph),
   unicode, width: glyph.advanceWidth * 1000 / slot.font.unitsPerEm });
 }
 return slot.codes.get(key).cid.toString(16).padStart(4, '0');
}

function embeddedText(entry, text, size) {
 const slot = slotFor(entry), run = entry.font.layout(text), scale = 1000 / entry.font.unitsPerEm;
 return run.glyphs.map((glyph, index) => {
  const position = run.positions[index], before = -position.xOffset * scale;
  const after = (glyph.advanceWidth + position.xOffset - position.xAdvance) * scale;
  const rise = position.yOffset * size / entry.font.unitsPerEm;
  return `${rise.toFixed(4)} Ts [${before.toFixed(4)} <${encodedGlyph(slot, glyph)}> ${after.toFixed(4)}] TJ`;
 }).join('\n') + '\n0 Ts';
}

function streamObject(add, data, fields = '') {
 const compressed = deflateSync(data);
 return add(Buffer.concat([Buffer.from(`<< ${fields} /Filter /FlateDecode /Length ${compressed.length} >>\nstream\n`),
  compressed, Buffer.from('\nendstream')]));
}

function unicodeMap(codes) {
 const chunks = [];
 for (let index = 0; index < codes.length; index += 100) {
  const group = codes.slice(index, index + 100);
  chunks.push(`${group.length} beginbfchar`, ...group.map(value =>
   `<${value.cid.toString(16).padStart(4, '0')}> <${utf16Hex(value.unicode)}>`), 'endbfchar');
 }
 return Buffer.from(['/CIDInit /ProcSet findresource begin', '12 dict begin', 'begincmap',
  '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def',
  '/CMapName /OfficeUnicode def', '/CMapType 2 def', '1 begincodespacerange', '<0000> <FFFF>',
  'endcodespacerange', ...chunks, 'endcmap', 'CMapName currentdict /CMap defineresource pop', 'end', 'end'].join('\n'));
}

function encodeSubset(subset) {
 return new Promise((resolve, reject) => {
  const chunks = [];
  subset.encodeStream().on('data', chunk => chunks.push(Buffer.from(chunk)))
   .on('end', () => resolve(Buffer.concat(chunks))).on('error', reject);
 });
}

async function embeddedFont(add, slot, index) {
 const font = slot.font, codes = [...slot.codes.values()], scale = 1000 / font.unitsPerEm;
 const bytes = await encodeSubset(slot.subset), file = streamObject(add, bytes, `/Length1 ${bytes.length}`);
 const name = 'OSHAL' + String.fromCharCode(65 + index) + '+' + font.postscriptName.replace(/[^a-z0-9_-]/gi, '');
 const box = ['minX','minY','maxX','maxY'].map(key => Math.round(font.bbox[key] * scale)).join(' ');
 const descriptor = add(`<< /Type /FontDescriptor /FontName /${name} /Flags 4 /FontBBox [${box}] /ItalicAngle ${font.italicAngle || 0} /Ascent ${Math.round(font.ascent * scale)} /Descent ${Math.round(font.descent * scale)} /CapHeight ${Math.round((font.capHeight || font.ascent) * scale)} /StemV 80 /FontFile2 ${file} 0 R >>`);
 const mapping = Buffer.alloc((codes.length + 1) * 2);
 for (const code of codes) mapping.writeUInt16BE(code.gid, code.cid * 2);
 const glyphMap = streamObject(add, mapping), toUnicode = streamObject(add, unicodeMap(codes));
 const descendant = add(`<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${name} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${descriptor} 0 R /CIDToGIDMap ${glyphMap} 0 R /DW 1000 /W [1 [${codes.map(code => code.width.toFixed(4)).join(' ')}]] >>`);
 return [slot.key, add(`<< /Type /Font /Subtype /Type0 /BaseFont /${name} /Encoding /Identity-H /DescendantFonts [${descendant} 0 R] /ToUnicode ${toUnicode} 0 R >>`)];
}

/** @description Isolate each export's subsets across concurrent renders and load only fixed package fonts.
 * @param {object} model Validated Office model. @param {Function} render Actual renderer.
 * @returns {Promise<Buffer>} The renderer's actual PDF bytes. */
export async function withPdfFonts(model, render) {
 const needsFonts = [...JSON.stringify(model)].some(character => ansiByte(character) === null);
 const fonts = needsFonts ? await (coveringFonts ??= loadFonts()) : [];
 return context.run({ fonts, slots: new Map() }, render);
}

/** @description Measure standard or fallback glyph advances from the face used to draw the text.
 * @param {string} text Visible text. @param {object} style Run style. @param {string} face The selected standard face.
 * @returns {number} Width in PDF points. */
export function pdfTextWidth(text, style, face) {
 let width = 0;
 for (const span of spans(text)) {
  if (!span.entry) for (const character of span.text) width += standardPdfAdvance(face, ansiByte(character)) / 1000;
  else width += span.entry.font.layout(span.text).positions.reduce((sum, position) => sum + position.xAdvance, 0) / span.entry.font.unitsPerEm;
 }
 return width * (style.fontSize ?? 12);
}

/** @description Draw real standard or embedded glyphs with their shaping offsets and selectable Unicode.
 * @param {string} text Visible text. @param {string} key Standard face. @param {number} size Point size.
 * @returns {string} Trusted PDF text operators; user text is always encoded. */
export function pdfTextOps(text, key, size) {
 return spans(text).map(span => span.entry
  ? `/${span.entry.key} ${size.toFixed(2)} Tf ${embeddedText(span.entry, span.text, size)}`
  : `/${key} ${size.toFixed(2)} Tf ${ansiString(span.text)} Tj`).join('\n');
}

/** @description Embed only glyphs used by this export, with independent CID and Unicode mappings.
 * @param {Function} add PDF object writer. @returns {Promise<Array>} Font resource entries. */
export async function pdfFontObjects(add) {
 const output = [];
 for (const slot of context.getStore().slots.values()) output.push(await embeddedFont(add, slot, output.length));
 return output;
}

/** @description Preserve Unicode PDF metadata without assigning it a visible font.
 * @param {string} text Metadata value. @returns {string} UTF-16BE PDF hex string. */
export function pdfInfoString(text) { return '<FEFF' + utf16Hex(String(text)) + '>'; }
