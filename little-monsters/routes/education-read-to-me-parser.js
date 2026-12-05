"use strict";
/**
 * PDF, OCR, and worksheet segmentation helpers for Read to Me.
 *
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                     | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1   | maintainer@emeraldcoastsystemsgroup.com    | Extract page-numbered PDF/OCR text, strip repeating headers/footers, label sections/questions, and bound spoken chunks for TTS.
 */
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.MAX_HARD_CHUNK_CHARS = exports.MAX_CHUNK_CHARS = exports.MAX_PDF_PAGES = void 0;
exports.renderPdfPagePreviews = renderPdfPagePreviews;
exports.stripRepeatingHeadersAndFooters = stripRepeatingHeadersAndFooters;
exports.extractPdfPages = extractPdfPages;
exports.detectSectionLabel = detectSectionLabel;
exports.splitIntoSentences = splitIntoSentences;
exports.toSpokenText = toSpokenText;
exports.segmentPagesToTranscript = segmentPagesToTranscript;
exports.parseTextToPages = parseTextToPages;
const node_child_process_1 = require("node:child_process");
const node_crypto_1 = require("node:crypto");
const fs = __importStar(require("node:fs"));
const os = __importStar(require("node:os"));
const path = __importStar(require("node:path"));
const node_util_1 = require("node:util");
const logger_1 = require("@/shared/logger");
const execFileAsync = (0, node_util_1.promisify)(node_child_process_1.execFile);
const logger = (0, logger_1.createChildLogger)({ module: 'education-read-to-me-parser' });
exports.MAX_PDF_PAGES = 24;
exports.MAX_CHUNK_CHARS = 750;
exports.MAX_HARD_CHUNK_CHARS = 950;
const OCR_MIN_TEXT_CHARS = 24;
const QUESTION_HEADING_RE = /^\s*(?:Question\s*#?\d+\b|Q\.?\s*#?\d+\b|Problem\s*#?\d+\b|Part\s+[A-Z0-9]+\b|Section\s+[A-Z0-9]+\b|§\s*\d+|Directions\b|Passage\b|\d{1,3}[.)]\s+(?=[A-Z"(]))/i;
const SHORT_Q_RE = /^\s*(?:Question|Q\.?|Problem)\s*#?(\d{1,3})\b/i;
const NUM_Q_RE = /^\s*(\d{1,3})[.)]\s+(?=[A-Z"(])/;
const SECTION_PREFIX_RE = /^\s*(?:(Part\s+[A-Z0-9]+)|(Section\s+[A-Z0-9]+)|§\s*(\d+)|(Directions)|(Passage))/i;
/** Render text content from one PDF.js page preserving line breaks across Y shifts. */
async function renderPdfJsPage(pageData) {
    const content = await pageData.getTextContent({ normalizeWhitespace: true });
    const lines = [];
    let current = '';
    let lastY = null;
    for (const item of content?.items || []) {
        const str = String(item?.str || '').replace(/[\r\n]+/g, ' ').trim();
        if (!str)
            continue;
        const y = Array.isArray(item?.transform) ? Number(item.transform[5]) : null;
        if (lastY !== null && y !== null && Math.abs(y - lastY) > 3 && current) {
            lines.push(current.trim());
            current = str;
        }
        else {
            current = current ? `${current} ${str}` : str;
        }
        if (y !== null)
            lastY = y;
    }
    if (current)
        lines.push(current.trim());
    return lines.join('\n');
}
/** Parse embedded PDF text page-by-page using pdf-parse. */
async function parsePdfTextPages(buffer) {
    try {
        const pdfParse = require('pdf-parse');
        const collected = [];
        await pdfParse(buffer, {
            max: exports.MAX_PDF_PAGES,
            pagerender: async (pageData) => {
                const text = await renderPdfJsPage(pageData);
                collected.push(text);
                return `${text}\f`;
            },
        });
        return collected.map((text, idx) => ({ page: idx + 1, text }));
    }
    catch {
        return parsePdfWithPdftotext(buffer);
    }
}
/** Fallback PDF page extractor via Poppler `pdftotext` preserving form-feed page splits. */
async function parsePdfWithPdftotext(buffer) {
    const tmpPdf = path.join(os.tmpdir(), `lm-rtm-txt-${(0, node_crypto_1.randomUUID)()}.pdf`);
    try {
        fs.writeFileSync(tmpPdf, buffer, { flag: 'wx' });
        const out = await execFileAsync('pdftotext', ['-l', String(exports.MAX_PDF_PAGES), tmpPdf, '-'], {
            timeout: 15_000,
            maxBuffer: 8 * 1024 * 1024,
        });
        const raw = String(out.stdout || '');
        const pages = raw.split('\f').map((t) => t.trim());
        if (pages.length > 1 && pages[pages.length - 1] === '')
            pages.pop();
        return pages.filter(Boolean).map((text, idx) => ({ page: idx + 1, text }));
    }
    catch {
        return [];
    }
    finally {
        try {
            if (fs.existsSync(tmpPdf))
                fs.unlinkSync(tmpPdf);
        }
        catch { /* ignore temp cleanup */ }
    }
}
/** Run tesseract OCR over one rendered page PNG. */
async function runTesseractPage(imagePath) {
    const result = await execFileAsync('tesseract', [imagePath, 'stdout', '-l', 'eng'], {
        timeout: 15_000,
        maxBuffer: 8 * 1024 * 1024,
    });
    return String(result.stdout || '').trim();
}
/** Rasterize PDF pages via pdftoppm and OCR scanned pages when embedded text is sparse. */
async function ocrPdfPages(buffer, maxPages = 12) {
    const base = path.join(os.tmpdir(), `lm-rtm-ocr-${(0, node_crypto_1.randomUUID)()}`);
    const pdfPath = `${base}.pdf`;
    const pngs = [];
    try {
        fs.writeFileSync(pdfPath, buffer, { flag: 'wx' });
        await execFileAsync('pdftoppm', ['-png', '-r', '150', '-l', String(maxPages), pdfPath, base], {
            timeout: 25_000,
            maxBuffer: 2 * 1024 * 1024,
        });
        const prefix = path.basename(base);
        const dir = path.dirname(base);
        pngs.push(...fs.readdirSync(dir).filter((f) => f.startsWith(prefix) && f.endsWith('.png')).sort().map((f) => path.join(dir, f)));
        const pages = [];
        for (let i = 0; i < pngs.length; i += 1) {
            pages.push({ page: i + 1, text: await runTesseractPage(pngs[i]) });
        }
        return pages;
    }
    catch (err) {
        logger.warn({ err }, 'Scanned PDF OCR failed during Read to Me extraction');
        return [];
    }
    finally {
        for (const file of [pdfPath, ...pngs]) {
            try {
                if (fs.existsSync(file))
                    fs.unlinkSync(file);
            }
            catch { /* ignore temp cleanup */ }
        }
    }
}
/** Render PDF pages as PNG preview files inside a target pages directory. */
async function renderPdfPagePreviews(buffer, pagesDir, maxPages = exports.MAX_PDF_PAGES) {
    fs.mkdirSync(pagesDir, { recursive: true });
    const base = path.join(os.tmpdir(), `lm-rtm-prev-${(0, node_crypto_1.randomUUID)()}`);
    const pdfPath = `${base}.pdf`;
    const produced = [];
    try {
        fs.writeFileSync(pdfPath, buffer, { flag: 'wx' });
        await execFileAsync('pdftoppm', ['-png', '-r', '110', '-l', String(maxPages), pdfPath, base], {
            timeout: 25_000,
            maxBuffer: 2 * 1024 * 1024,
        });
        const prefix = path.basename(base);
        const dir = path.dirname(base);
        produced.push(...fs.readdirSync(dir).filter((f) => f.startsWith(prefix) && f.endsWith('.png')).sort().map((f) => path.join(dir, f)));
        const pageNums = [];
        for (let i = 0; i < produced.length; i += 1) {
            const dest = path.join(pagesDir, `page-${i + 1}.png`);
            fs.copyFileSync(produced[i], dest);
            pageNums.push(i + 1);
        }
        return pageNums;
    }
    catch (err) {
        logger.warn({ err }, 'PDF preview rasterization unavailable; continuing text-only view');
        return [];
    }
    finally {
        for (const file of [pdfPath, ...produced]) {
            try {
                if (fs.existsSync(file))
                    fs.unlinkSync(file);
            }
            catch { /* ignore temp cleanup */ }
        }
    }
}
/** Normalize a line shape for repeating header/footer detection across pages. */
function normalizeMarginShape(line) {
    return line.replace(/\d+/g, '#').replace(/\s+/g, ' ').trim().toLowerCase();
}
/** Strip repeating page headers/footers while preserving question and section headings. */
function stripRepeatingHeadersAndFooters(pages) {
    if (pages.length < 2)
        return pages;
    const counts = new Map();
    const pageLines = pages.map((p) => String(p.text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean));
    for (const lines of pageLines) {
        const edge = new Set();
        for (const line of [...lines.slice(0, 2), ...lines.slice(-2)]) {
            if (line.length <= 120 && !QUESTION_HEADING_RE.test(line))
                edge.add(normalizeMarginShape(line));
        }
        for (const key of edge)
            counts.set(key, (counts.get(key) || 0) + 1);
    }
    const threshold = Math.max(2, Math.ceil(pages.length * 0.6));
    const noise = new Set([...counts.entries()].filter(([, n]) => n >= threshold).map(([k]) => k));
    if (noise.size === 0)
        return pages;
    return pages.map((p, idx) => {
        const lines = pageLines[idx];
        const filtered = lines.filter((line, pos) => {
            const atEdge = pos < 2 || pos >= lines.length - 2;
            return !(atEdge && noise.has(normalizeMarginShape(line)));
        });
        return { page: p.page, text: filtered.join('\n') };
    });
}
/** Extract pages from a PDF buffer using pdf-parse with automatic OCR fallback for scans. */
async function extractPdfPages(buffer) {
    let pages = [];
    try {
        pages = await parsePdfTextPages(buffer);
    }
    catch (err) {
        logger.warn({ err }, 'Embedded PDF parse failed; falling back to OCR');
    }
    const charTotal = pages.reduce((sum, p) => sum + p.text.replace(/\s+/g, '').length, 0);
    if (charTotal >= OCR_MIN_TEXT_CHARS) {
        const cleaned = stripRepeatingHeadersAndFooters(pages);
        return { pages: cleaned, pageCount: cleaned.length || 1, usedOcr: false };
    }
    const ocrPages = await ocrPdfPages(buffer);
    const cleaned = stripRepeatingHeadersAndFooters(ocrPages.length ? ocrPages : [{ page: 1, text: '' }]);
    return { pages: cleaned, pageCount: cleaned.length || 1, usedOcr: ocrPages.length > 0 };
}
/** Derive a concise rail badge when a line opens a new question or worksheet section. */
function detectSectionLabel(line) {
    const qMatch = SHORT_Q_RE.exec(line) || NUM_Q_RE.exec(line);
    if (qMatch)
        return `Q${qMatch[1]}`;
    const sMatch = SECTION_PREFIX_RE.exec(line);
    if (sMatch) {
        if (sMatch[3])
            return `§${sMatch[3]}`;
        return (sMatch[1] || sMatch[2] || sMatch[4] || sMatch[5] || '').trim();
    }
    return null;
}
/** Split one long string cleanly on sentence boundaries within TTS chunk limits. */
function splitIntoSentences(text, maxChars = exports.MAX_CHUNK_CHARS) {
    const compact = String(text || '').replace(/\s+/g, ' ').trim();
    if (!compact)
        return [];
    const pieces = compact.split(/(?<=[.!?])\s+(?=[A-Z0-9"'(§])/);
    const chunks = [];
    let current = '';
    for (const part of pieces) {
        if (part.length > exports.MAX_HARD_CHUNK_CHARS) {
            if (current) {
                chunks.push(current);
                current = '';
            }
            for (const wordsChunk of hardWrapWords(part, maxChars))
                chunks.push(wordsChunk);
            continue;
        }
        const candidate = current ? `${current} ${part}` : part;
        if (candidate.length <= maxChars) {
            current = candidate;
            continue;
        }
        if (current)
            chunks.push(current);
        current = part;
    }
    if (current)
        chunks.push(current);
    return chunks;
}
/** Wrap unbroken text at word boundaries strictly below maxChars. */
function hardWrapWords(text, maxChars) {
    const out = [];
    let cur = '';
    for (const word of text.split(/\s+/)) {
        if (!word)
            continue;
        if (word.length > exports.MAX_HARD_CHUNK_CHARS) {
            if (cur) {
                out.push(cur);
                cur = '';
            }
            for (let i = 0; i < word.length; i += maxChars)
                out.push(word.slice(i, i + maxChars));
            continue;
        }
        const next = cur ? `${cur} ${word}` : word;
        if (next.length <= maxChars)
            cur = next;
        else {
            out.push(cur);
            cur = word;
        }
    }
    if (cur)
        out.push(cur);
    return out;
}
/** Format worksheet abbreviations so neural TTS reads naturally while display stays verbatim. */
function toSpokenText(raw) {
    return String(raw || '')
        .replace(/\bQ\.?\s*#?(\d{1,3})[.:)]?/gi, 'Question $1.')
        .replace(/§\s*(\d+)/g, 'Section $1')
        .replace(/\s+/g, ' ')
        .trim();
}
/** Build ordered page-and-section-tagged reading segments from extracted pages. */
function segmentPagesToTranscript(pages, maxChars = exports.MAX_CHUNK_CHARS) {
    const segments = [];
    let currentSection = '';
    for (const p of pages) {
        const pageNum = Math.max(1, Math.trunc(Number(p.page) || 1));
        if (!currentSection)
            currentSection = `p.${pageNum}`;
        let buffer = '';
        const flush = () => {
            for (const chunk of splitIntoSentences(buffer, maxChars)) {
                segments.push({
                    index: segments.length,
                    page: pageNum,
                    sectionLabel: currentSection,
                    text: chunk,
                    spokenText: toSpokenText(chunk),
                });
            }
            buffer = '';
        };
        for (const rawLine of String(p.text || '').split(/\r?\n/)) {
            const line = rawLine.trim();
            if (!line) {
                flush();
                continue;
            }
            const label = detectSectionLabel(line);
            if (label) {
                flush();
                currentSection = label;
            }
            buffer = buffer ? `${buffer} ${line}` : line;
        }
        flush();
    }
    return segments;
}
/** Split plain text or markdown (camera transcript or coach explanation) into numbered pages/segments. */
function parseTextToPages(rawText) {
    const text = String(rawText || '').trim();
    if (!text)
        return [];
    const explicitPages = text.split(/\f|^---\s*Page\s+\d+\s*---$/im).map((t) => t.trim()).filter(Boolean);
    const blocks = explicitPages.length > 0 ? explicitPages : [text];
    return blocks.slice(0, exports.MAX_PDF_PAGES).map((body, idx) => ({ page: idx + 1, text: body }));
}
