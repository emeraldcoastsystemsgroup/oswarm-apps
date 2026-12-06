/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                  | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1   | maintainer@emeraldcoastsystemsgroup.com | 1.81.3: deterministic pure-Node cover-letter renderers (HTML, RTF, OOXML .docx with fixed zip timestamps, and multi-page PDF-1.4) so cover letters re-stamp to today's submission date in milliseconds with zero LLM calls and leave tailored résumés untouched.
 */
'use strict';

const zlib = require('node:zlib');

const MONTHS_RE = /\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},\s+\d{4}\b/gi;
const FAMILIES = Object.freeze({
  Standard: { font: 'Arial', nameHex: '111111', contactHex: '444444', headingHex: '111111', headlineHex: '333333', ruleRgb: '0.2 0.2 0.2', nameRgb: '0.07 0.07 0.07' },
  Professional: { font: 'Calibri', nameHex: '1B365D', contactHex: '4A5568', headingHex: '1B365D', headlineHex: '2D3748', ruleRgb: '0.106 0.212 0.365', nameRgb: '0.106 0.212 0.365' },
  Leadership: { font: 'Cambria', nameHex: '1B2A4A', contactHex: '4A5568', headingHex: '1B2A4A', headlineHex: '2C4A6E', ruleRgb: '0.106 0.165 0.29', nameRgb: '0.106 0.165 0.29' },
  Technical: { font: 'Calibri', nameHex: '163A4A', contactHex: '3E4C59', headingHex: '163A4A', headlineHex: '1F5E73', ruleRgb: '0.122 0.369 0.451', nameRgb: '0.086 0.227 0.29' },
});
const FAMILY_MAP = new Map([['standard', 'Standard'], ['professional', 'Professional'], ['leadership', 'Leadership'], ['technical', 'Technical']]);

const text = (v) => String(v ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
const htmlEsc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const xmlEsc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function normalizeFamily(raw) {
  return typeof raw === 'string' ? (FAMILY_MAP.get(raw.trim().toLowerCase()) || 'Professional') : 'Professional';
}

function cleanCandidateName(raw) {
  const cleaned = text(raw).replace(/(?:,\s*(?:mba|ph\.?\s?d\.?|m\.?\s?s\.?|b\.?\s?s\.?|cpa|pmp|cissp|pe))+$/i, '').trim();
  return cleaned || 'Candidate';
}

function contactHeaderLines(contact = {}) {
  const held = contact?.application_contact && typeof contact.application_contact === 'object' ? contact.application_contact : {};
  const cityState = [text(held.city), text(held.state_abbrev || held.state)].filter(Boolean).join(', ');
  const loc = text(contact.location) || cityState;
  const line1 = [loc, text(contact.phone), text(contact.email)].filter(Boolean).join('  |  ');
  const line2 = [text(contact.linkedin), text(contact.citizenship), text(contact.clearance)].filter(Boolean).join('  |  ');
  return [line1, line2].filter(Boolean);
}

function normalizeCoverInput({ contact = {}, cover = {}, company = '', title = '', todayWords = '', family = 'Professional' } = {}) {
  const fam = normalizeFamily(family);
  const name = cleanCandidateName(contact?.name);
  const headerLines = contactHeaderLines(contact);
  const greeting = text(cover?.greeting) || 'Dear Hiring Manager,';
  const paragraphs = (Array.isArray(cover?.paragraphs) ? cover.paragraphs : []).map(text).filter(Boolean);
  const closing = text(cover?.closing) || 'Sincerely,';
  return { fam, style: FAMILIES[fam], name, headerLines, company: text(company), title: text(title), todayWords: text(todayWords), greeting, paragraphs, closing };
}

/** Replace any earlier cover-letter header date in existing CoverLetter.html, or return null when none matched. */
function restampCoverHtml(existingHtml, todayWords) {
  if (typeof existingHtml !== 'string' || !existingHtml.trim() || !todayWords) return null;
  const standaloneDateP = /<p(\s[^>]*)?>\s*(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},\s+\d{4}\s*<\/p>/gi;
  const metaRe = /(<div\s+class=["']meta["'][^>]*>)([\s\S]*?)(<div\s+class=["']to["'])/i;
  if (metaRe.test(existingHtml)) {
    return existingHtml
      .replace(metaRe, (_m, open, _inner, close) => `${open}\n    ${htmlEsc(todayWords)}\n    ${close}`)
      .replace(standaloneDateP, (_m, attrs = '') => `<p${attrs || ''}>${htmlEsc(todayWords)}</p>`);
  }
  let replaced = false;
  const next = existingHtml.replace(MONTHS_RE, (match) => {
    if (replaced) return match;
    replaced = true;
    return htmlEsc(todayWords);
  }).replace(standaloneDateP, (_m, attrs = '') => `<p${attrs || ''}>${htmlEsc(todayWords)}</p>`);
  return replaced ? next : null;
}

/** Render executive CoverLetter.html matching engine/jobhunter/templates/cover.html. */
function renderCoverHtml(input) {
  const c = normalizeCoverInput(input);
  const contactDivs = c.headerLines.map((ln) => `<div>${htmlEsc(ln)}</div>`).join('\n    ');
  const bodyParas = c.paragraphs.map((p) => `<p>${htmlEsc(p)}</p>`).join('\n  ');
  return `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><title>Cover Letter ${htmlEsc(c.name)}</title>\n`
    + `<style>\n  @page { size: Letter; margin: 0.5in; }\n`
    + `  body { font-family:"Calibri","Segoe UI","Arial",sans-serif; color:#1a1a1a; font-size:10.8pt; line-height:1.45; margin:0; }\n`
    + `  .name { font-size:20pt; font-weight:700; color:#1F3A5F; letter-spacing:.3px; }\n`
    + `  .contact { font-size:9.3pt; color:#444; margin-top:4px; padding-bottom:10px; border-bottom:1px solid #1F3A5F; }\n`
    + `  .meta { margin:14px 0 12px; color:#33414f; font-size:10.5pt; }\n`
    + `  .meta .to { margin-top:12px; line-height:1.4; }\n  .meta .to b { color:#1F3A5F; }\n`
    + `  p { margin:0 0 11px; }\n  .sign { margin-top:20px; }\n  .sign .nm { font-weight:700; color:#1F3A5F; margin-top:2px; }\n`
    + `</style></head>\n<body>\n  <div class="name">${htmlEsc(c.name)}</div>\n`
    + `  <div class="contact">\n    ${contactDivs}\n  </div>\n\n`
    + `  <div class="meta">\n    ${htmlEsc(c.todayWords)}\n`
    + `    <div class="to"><b>${htmlEsc(c.company)}</b>${c.title ? `<br>Re: ${htmlEsc(c.title)}` : ''}</div>\n  </div>\n\n`
    + `  <p>${htmlEsc(c.greeting)}</p>\n  ${bodyParas}\n\n`
    + `  <div class="sign">\n    <div>${htmlEsc(c.closing)}</div>\n    <div class="nm">${htmlEsc(c.name)}</div>\n  </div>\n</body></html>\n`;
}

function rtfEscape(value) {
  const clean = text(value);
  let out = '';
  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i], code = clean.charCodeAt(i);
    if (ch === '\\' || ch === '{' || ch === '}') out += '\\' + ch;
    else if (code < 128) out += ch;
    else out += `\\u${code >= 32768 ? code - 65536 : code}?`;
  }
  return out;
}

/** Render deterministic CoverLetter.rtf starting with {\rtf1. */
function renderCoverRtf(input) {
  const c = normalizeCoverInput(input);
  const lines = [
    `{\\rtf1\\ansi\\ansicpg1252\\deff0{\\fonttbl{\\f0\\fswiss ${c.style.font};}}\\viewkind4\\uc1\\pard\\f0\\fs22`,
    `\\pard\\sa80{\\b\\fs36 ${rtfEscape(c.name)}}\\par`,
    ...c.headerLines.map((ln) => `\\pard\\sa40\\fs19 ${rtfEscape(ln)}\\par`),
    `\\pard\\sb160\\sa120 ${rtfEscape(c.todayWords)}\\par`,
  ];
  if (c.company) lines.push(`\\pard\\sa30{\\b ${rtfEscape(c.company)}}\\par`);
  if (c.title) lines.push(`\\pard\\sa160 Re: ${rtfEscape(c.title)}\\par`);
  lines.push(`\\pard\\sa140 ${rtfEscape(c.greeting)}\\par`);
  for (const para of c.paragraphs) lines.push(`\\pard\\sa140 ${rtfEscape(para)}\\par`);
  lines.push(`\\pard\\sb120\\sa40 ${rtfEscape(c.closing)}\\par`, `\\pard\\sa40{\\b ${rtfEscape(c.name)}}\\par`, '}');
  return Buffer.from(lines.join('\n') + '\n', 'ascii');
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Build a deterministic ZIP archive using fixed 1980-01-01 DOS timestamps so identical content produces identical SHA-256 digests. */
function buildDeterministicZip(entries) {
  const locals = [], centrals = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const nameBuf = Buffer.from(name, 'utf8'), raw = Buffer.isBuffer(data) ? data : Buffer.from(data, 'utf8');
    const comp = zlib.deflateRawSync(raw, { level: 6 }), sum = crc32(raw);
    const lhdr = Buffer.alloc(30);
    lhdr.writeUInt32LE(0x04034b50, 0); lhdr.writeUInt16LE(20, 4); lhdr.writeUInt16LE(0, 6); lhdr.writeUInt16LE(8, 8);
    lhdr.writeUInt16LE(0, 10); lhdr.writeUInt16LE(0x0021, 12); lhdr.writeUInt32LE(sum, 14);
    lhdr.writeUInt32LE(comp.length, 18); lhdr.writeUInt32LE(raw.length, 22); lhdr.writeUInt16LE(nameBuf.length, 26); lhdr.writeUInt16LE(0, 28);
    locals.push(lhdr, nameBuf, comp);
    const chdr = Buffer.alloc(46);
    chdr.writeUInt32LE(0x02014b50, 0); chdr.writeUInt16LE(20, 4); chdr.writeUInt16LE(20, 6); chdr.writeUInt16LE(0, 8); chdr.writeUInt16LE(8, 10);
    chdr.writeUInt16LE(0, 12); chdr.writeUInt16LE(0x0021, 14); chdr.writeUInt32LE(sum, 16);
    chdr.writeUInt32LE(comp.length, 20); chdr.writeUInt32LE(raw.length, 24); chdr.writeUInt16LE(nameBuf.length, 28);
    chdr.writeUInt32LE(offset, 42);
    centrals.push(chdr, nameBuf);
    offset += lhdr.length + nameBuf.length + comp.length;
  }
  const cdir = Buffer.concat(centrals), eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(entries.length, 8); eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdir.length, 12); eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cdir, eocd]);
}

function wPara(txt, { font, szHalf, color, bold = false, before = 0, after = 120, borderBottom = null } = {}) {
  const bTag = bold ? '<w:b/><w:bCs/>' : '';
  const pBdr = borderBottom ? `<w:pBdr><w:bottom w:val="single" w:sz="12" w:space="6" w:color="${borderBottom}"/></w:pBdr>` : '';
  return `<w:p><w:pPr>${pBdr}<w:spacing w:before="${before}" w:after="${after}" w:line="268" w:lineRule="auto"/></w:pPr>`
    + `<w:r><w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:cs="${font}" w:eastAsia="${font}"/>${bTag}`
    + `<w:color w:val="${color}"/><w:sz w:val="${szHalf}"/><w:szCs w:val="${szHalf}"/></w:rPr>`
    + `<w:t xml:space="preserve">${xmlEsc(txt)}</w:t></w:r></w:p>`;
}

/** Render deterministic executive OOXML CoverLetter.docx without external Python or LibreOffice dependencies. */
function renderCoverDocx(input) {
  const c = normalizeCoverInput(input), f = c.style.font;
  const paras = [wPara(c.name, { font: f, szHalf: 42, color: c.style.nameHex, bold: true, after: 60 })];
  c.headerLines.forEach((ln, idx) => {
    const last = idx === c.headerLines.length - 1;
    paras.push(wPara(ln, { font: f, szHalf: 19, color: c.style.contactHex, after: last ? 140 : 40, borderBottom: last ? c.style.headingHex : null }));
  });
  if (c.todayWords) paras.push(wPara(c.todayWords, { font: f, szHalf: 21, color: c.style.contactHex, before: 160, after: 120 }));
  if (c.company) paras.push(wPara(c.company, { font: f, szHalf: 21, color: c.style.headingHex, bold: true, after: 30 }));
  if (c.title) paras.push(wPara(`Re: ${c.title}`, { font: f, szHalf: 21, color: c.style.headlineHex, after: 180 }));
  paras.push(wPara(c.greeting, { font: f, szHalf: 21, color: '1A1A1A', after: 160 }));
  for (const p of c.paragraphs) paras.push(wPara(p, { font: f, szHalf: 21, color: '1A1A1A', after: 160 }));
  paras.push(wPara(c.closing, { font: f, szHalf: 21, color: '1A1A1A', before: 120, after: 40 }));
  paras.push(wPara(c.name, { font: f, szHalf: 21, color: c.style.headingHex, bold: true, after: 0 }));

  const docXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
    + `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paras.join('')}`
    + `<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1037" w:right="1123" w:bottom="1037" w:left="1123"/></w:sectPr></w:body></w:document>`;
  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
    + `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">`
    + `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>`
    + `<Default Extension="xml" ContentType="application/xml"/>`
    + `<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>`
    + `<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`;
  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
    + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`
    + `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>`
    + `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`;
  const coreXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
    + `<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/">`
    + `<dc:title>${xmlEsc(c.name)} Cover Letter</dc:title><dc:creator>${xmlEsc(c.name)}</dc:creator>`
    + `<dc:subject>${xmlEsc(`${c.title} at ${c.company}`.trim())}</dc:subject></cp:coreProperties>`;
  return buildDeterministicZip([
    { name: '[Content_Types].xml', data: contentTypes },
    { name: '_rels/.rels', data: rels },
    { name: 'docProps/core.xml', data: coreXml },
    { name: 'word/document.xml', data: docXml },
  ]);
}

function toPdfWinAnsi(str) {
  const norm = String(str ?? '')
    .replace(/[\u2018\u2019\u02bc]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/\u2013/g, '-')
    .replace(/\u2014/g, '--')
    .replace(/\u2026/g, '...')
    .replace(/\u2022/g, '*');
  let out = '';
  for (let i = 0; i < norm.length; i += 1) {
    const code = norm.charCodeAt(i);
    const ch = code >= 32 && code <= 255 ? String.fromCharCode(code) : '?';
    if (ch === '\\' || ch === '(' || ch === ')') out += '\\' + ch;
    else out += ch;
  }
  return out;
}

function wrapPdfLines(rawText, fontSize, maxWidthPt) {
  const words = text(rawText).split(' ').filter(Boolean);
  if (!words.length) return [''];
  const avgChar = fontSize * 0.51, maxChars = Math.max(24, Math.floor(maxWidthPt / avgChar));
  const lines = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (next.length <= maxChars || !cur) cur = next;
    else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  return lines;
}

function layoutCoverPdfPages(c) {
  const left = 54, maxW = 504, topY = 734, bottomY = 56;
  const pages = [[]];
  let y = topY;
  const pushOp = (op, drop) => {
    if (y - drop < bottomY) { pages.push([]); y = topY; }
    pages[pages.length - 1].push(op(y));
    y -= drop;
  };
  const drawText = (str, font, size, rgb, gapAfter) => {
    for (const ln of wrapPdfLines(str, size, maxW)) {
      pushOp((yy) => `BT /${font} ${size} Tf ${rgb} rg ${left} ${yy.toFixed(1)} Td (${toPdfWinAnsi(ln)}) Tj ET`, size * 1.38);
    }
    y -= gapAfter;
  };
  drawText(c.name, 'F2', 19, c.style.nameRgb, 2);
  for (const ln of c.headerLines) drawText(ln, 'F1', 9.3, '0.27 0.27 0.27', 1);
  pushOp((yy) => `${c.style.ruleRgb} RG 0.8 w ${left} ${(yy + 4).toFixed(1)} m ${left + maxW} ${(yy + 4).toFixed(1)} l S`, 14);
  if (c.todayWords) drawText(c.todayWords, 'F1', 10.5, '0.2 0.25 0.31', 8);
  if (c.company) drawText(c.company, 'F2', 10.8, c.style.nameRgb, 1);
  if (c.title) drawText(`Re: ${c.title}`, 'F1', 10.5, '0.2 0.25 0.31', 10);
  drawText(c.greeting, 'F1', 10.8, '0.1 0.1 0.1', 8);
  for (const para of c.paragraphs) drawText(para, 'F1', 10.8, '0.1 0.1 0.1', 8);
  y -= 6;
  drawText(c.closing, 'F1', 10.8, '0.1 0.1 0.1', 2);
  drawText(c.name, 'F2', 10.8, c.style.nameRgb, 0);
  return pages.map((ops) => ops.join('\n'));
}

/** Render deterministic PDF-1.4 CoverLetter.pdf with zero random IDs or clock stamps. */
function renderCoverPdf(input) {
  const c = normalizeCoverInput(input), streams = layoutCoverPdfPages(c);
  const pageIds = streams.map((_, idx) => 5 + idx * 2);
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
  ];
  streams.forEach((content, idx) => {
    const contentId = 6 + idx * 2, streamBuf = Buffer.from(content, 'latin1');
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentId} 0 R >>`);
    objs.push({ streamBuf });
  });
  const chunks = [Buffer.from('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n', 'latin1')], offsets = [0];
  let cursor = chunks[0].length;
  const append = (buf) => { chunks.push(buf); cursor += buf.length; };
  objs.forEach((obj, i) => {
    offsets.push(cursor);
    append(Buffer.from(`${i + 1} 0 obj\n`, 'ascii'));
    if (typeof obj === 'string') append(Buffer.from(`${obj}\nendobj\n`, 'latin1'));
    else {
      append(Buffer.from(`<< /Length ${obj.streamBuf.length} >>\nstream\n`, 'ascii'));
      append(obj.streamBuf);
      append(Buffer.from('\nendstream\nendobj\n', 'ascii'));
    }
  });
  const xrefStart = cursor;
  const xrefLines = [`xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`];
  for (let i = 1; i <= objs.length; i += 1) xrefLines.push(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  xrefLines.push(`trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`);
  append(Buffer.from(xrefLines.join(''), 'ascii'));
  return Buffer.concat(chunks);
}

module.exports = {
  normalizeFamily,
  cleanCandidateName,
  restampCoverHtml,
  renderCoverHtml,
  renderCoverRtf,
  renderCoverDocx,
  renderCoverPdf,
};
