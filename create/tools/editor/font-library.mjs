
export const MAX_FONT_BYTES = 2 * 1024 * 1024; // 2 MiB
export const MAX_UPLOADED_FONTS = 64;
export const GENERIC_FONT_FAMILIES = Object.freeze(['sans-serif', 'serif', 'monospace']);

/** Curated cross-platform font catalog grouped by typographic category. */
export const FONT_CATALOG = Object.freeze([
  { family: 'Inter', category: 'sans', fallback: 'sans-serif' },
  { family: 'Helvetica Neue', category: 'sans', fallback: 'sans-serif' },
  { family: 'Arial', category: 'sans', fallback: 'sans-serif' },
  { family: 'Verdana', category: 'sans', fallback: 'sans-serif' },
  { family: 'Trebuchet MS', category: 'sans', fallback: 'sans-serif' },
  { family: 'Calibri', category: 'sans', fallback: 'sans-serif' },
  { family: 'Aptos', category: 'sans', fallback: 'sans-serif' },
  { family: 'Segoe UI', category: 'sans', fallback: 'sans-serif' },
  { family: 'Franklin Gothic Medium', category: 'sans', fallback: 'sans-serif' },
  { family: 'Gill Sans', category: 'sans', fallback: 'sans-serif' },
  { family: 'Georgia', category: 'serif', fallback: 'serif' },
  { family: 'Garamond', category: 'serif', fallback: 'serif' },
  { family: 'Palatino Linotype', category: 'serif', fallback: 'serif' },
  { family: 'Cambria', category: 'serif', fallback: 'serif' },
  { family: 'Times New Roman', category: 'serif', fallback: 'serif' },
  { family: 'Baskerville', category: 'serif', fallback: 'serif' },
  { family: 'Didot', category: 'serif', fallback: 'serif' },
  { family: 'Impact', category: 'display', fallback: 'sans-serif' },
  { family: 'Copperplate', category: 'display', fallback: 'serif' },
  { family: 'Rockwell', category: 'display', fallback: 'serif' },
  { family: 'Brush Script MT', category: 'handwriting', fallback: 'cursive' },
  { family: 'Comic Sans MS', category: 'handwriting', fallback: 'cursive' },
  { family: 'Consolas', category: 'mono', fallback: 'monospace' },
  { family: 'Courier New', category: 'mono', fallback: 'monospace' },
]);

const SAFE_FAMILY_RE = /^[A-Za-z0-9][A-Za-z0-9 _-]{0,59}$/;

/** Normalize and validate an uploaded font family name (prevents CSS/Canvas injection). */
export function normalizeFontFamilyName(raw) {
  const cleaned = String(raw ?? '').replace(/\s+/g, ' ').trim();
  if (!cleaned || cleaned.length > 60 || !SAFE_FAMILY_RE.test(cleaned)) {
    throw new TypeError('Font family name must be 1 to 60 letters, digits, spaces, hyphens, or underscores');
  }
  if (GENERIC_FONT_FAMILIES.includes(cleaned.toLowerCase())) {
    throw new TypeError('Choose a distinct custom font family name rather than a generic CSS family');
  }
  return cleaned;
}

/** Validate raw uploaded font binary magic bytes and SFNT table header bounds (TTF, OTF, WOFF, WOFF2). */
export function validateUploadedFontBytes(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input || 0);
  if (bytes.byteLength < 16) throw new TypeError('Font file is empty or too short to be a valid font');
  if (bytes.byteLength > MAX_FONT_BYTES) throw new TypeError('Font file exceeds the 2 MiB size limit');
  const b0 = bytes[0], b1 = bytes[1], b2 = bytes[2], b3 = bytes[3];
  const tag = String.fromCharCode(b0, b1, b2, b3);
  if (tag === 'wOF2') return { format: 'woff2', mimeType: 'font/woff2', extension: 'woff2' };
  if (tag === 'wOFF') return { format: 'woff', mimeType: 'font/woff', extension: 'woff' };
  const isTtf = (b0 === 0x00 && b1 === 0x01 && b2 === 0x00 && b3 === 0x00) || tag === 'true';
  const isOtf = tag === 'OTTO';
  if (!isTtf && !isOtf) throw new TypeError('Only TrueType (.ttf), OpenType (.otf), WOFF (.woff), and WOFF2 (.woff2) font files are supported');
  const numTables = (bytes[4] << 8) | bytes[5];
  if (numTables < 1 || numTables > 128 || 12 + numTables * 16 > bytes.byteLength) {
    throw new TypeError('Font file has a corrupt SFNT table directory');
  }
  return isOtf
    ? { format: 'otf', mimeType: 'font/otf', extension: 'otf' }
    : { format: 'ttf', mimeType: 'font/ttf', extension: 'ttf' };
}

/** Quote custom/multi-word font names safely for Canvas2D ctx.font without double-quoting generic families. */
export function formatCanvasFontFamily(family) {
  const raw = String(family || 'sans-serif').trim();
  if (!raw || GENERIC_FONT_FAMILIES.includes(raw.toLowerCase())) return raw || 'sans-serif';
  if (raw.includes(',') || raw.includes('"') || raw.includes("'")) return raw;
  return `"${raw}"`;
}

/** Browser-side cache of registered FontFace entries by font id + family. */
const loadedFaceKeys = new Set();

/** Register one uploaded owner font with document.fonts and await its glyph load. */
export async function registerUploadedFontFace(font) {
  if (typeof FontFace !== 'function' || typeof document === 'undefined' || !document.fonts) return false;
  if (!font?.id || !font?.family || !font?.url) return false;
  const key = `${font.id}:${font.family}`;
  if (loadedFaceKeys.has(key)) return true;
  const face = new FontFace(font.family, `url("${font.url}")`);
  const loaded = await face.load();
  document.fonts.add(loaded);
  loadedFaceKeys.add(key);
  return true;
}

/** Register every uploaded font in parallel; failures on one font never block others. */
export async function registerUploadedFonts(fonts) {
  const results = await Promise.allSettled((fonts || []).map(f => registerUploadedFontFace(f)));
  return results.filter(r => r.status === 'fulfilled' && r.value).length;
}
