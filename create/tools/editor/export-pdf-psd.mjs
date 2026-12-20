/**
 * Zero-dependency binary PDF 1.4 and layered Photoshop PSD v1 (8BPS) encoders
 * shared across browser Canvas2D export and server sharp raster export.
 *
 * PSD files emitted by buildPsdFromLayers use PackBits RLE (compression = 1),
 * 8-bit RGB merged composite, per-layer RGBA channels, and UTF-16BE `luni`
 * names so Create's own psd-reader.mjs round-trips them cleanly with exact
 * layer names, bounds, opacity, visibility, lock state, and pixels.
 *
 */

export const PSD_EXPORT_MAX_DIM = 2048;
export const PSD_EXPORT_MAX_PIXELS = 4194304;
export const PSD_EXPORT_MAX_BYTES = 4194304;
export const PSD_EXPORT_MAX_LAYERS = 32;

export const PSD_BLEND_KEYS = Object.freeze({
  normal: 'norm', multiply: 'mul ', screen: 'scrn', overlay: 'over',
  darken: 'dark', lighten: 'lite', 'color-dodge': 'div ', 'color-burn': 'idiv',
  'hard-light': 'hLit', 'soft-light': 'sLit', difference: 'diff', exclusion: 'smud',
});

const encoder = new TextEncoder();
const ascii = str => encoder.encode(str);

function concatBytes(parts) {
  let total = 0;
  for (const p of parts) total += p.length;
  const out = new Uint8Array(total);
  let pos = 0;
  for (const p of parts) { out.set(p, pos); pos += p.length; }
  return out;
}

function pdfString(text) {
  const clean = String(text || 'Create Export').replace(/[^\x20-\x7e]/g, '?').slice(0, 120);
  return '(' + clean.replace(/([\\()])/g, '\\$1') + ')';
}

/** @description Wrap JPEG image bytes inside a valid single-page PDF 1.4 document sized to width x height points.
 * @param {Uint8Array} jpegBytes Valid baseline JPEG bytes (FF D8 ...).
 * @param {number} width Positive integer image width in pixels/points.
 * @param {number} height Positive integer image height in pixels/points.
 * @param {string} [title] Optional PDF document title metadata.
 * @returns {Uint8Array} Standards-compliant PDF 1.4 bytes. */
export function buildPdfFromJpeg(jpegBytes, width, height, title = 'Create Export') {
  if (!(jpegBytes instanceof Uint8Array) || jpegBytes.length < 4 || jpegBytes[0] !== 0xff || jpegBytes[1] !== 0xd8) {
    throw new TypeError('PDF export requires valid JPEG image bytes');
  }
  const w = Math.max(1, Math.round(Number(width))), h = Math.max(1, Math.round(Number(height)));
  const content = ascii(`q\n${w} 0 0 ${h} 0 0 cm\n/Im0 Do\nQ\n`);
  const objects = [
    ascii('<< /Type /Catalog /Pages 2 0 R >>'),
    ascii('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'),
    ascii(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`),
    concatBytes([
      ascii(`<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`),
      jpegBytes, ascii('\nendstream'),
    ]),
    concatBytes([ascii(`<< /Length ${content.length} >>\nstream\n`), content, ascii('endstream')]),
    ascii(`<< /Title ${pdfString(title)} /Creator (Open Swarm Create) /Producer (Open Swarm Create PDF 1.4) >>`),
  ];
  const chunks = [new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a])];
  let offset = chunks[0].length;
  const offsets = [0];
  for (let i = 0; i < objects.length; i++) {
    offsets.push(offset);
    const head = ascii(`${i + 1} 0 obj\n`), tail = ascii('\nendobj\n');
    chunks.push(head, objects[i], tail);
    offset += head.length + objects[i].length + tail.length;
  }
  const xrefStart = offset;
  let xref = `xref\n0 ${offsets.length}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i++) xref += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
  chunks.push(ascii(`${xref}trailer\n<< /Size ${offsets.length} /Root 1 0 R /Info 6 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`));
  return concatBytes(chunks);
}

/** @description PackBits RLE encode one scanline row (exact inverse of psd-reader.mjs decodePsdRow).
 * @param {Uint8Array} row Uncompressed channel row bytes.
 * @returns {Uint8Array} PackBits-compressed row bytes. */
export function encodePsdRow(row) {
  const out = [];
  let i = 0;
  while (i < row.length) {
    let run = 1;
    while (i + run < row.length && run < 128 && row[i + run] === row[i]) run++;
    if (run >= 3) {
      out.push(257 - run, row[i]);
      i += run;
      continue;
    }
    const start = i;
    while (i < row.length && i - start < 128) {
      if (i + 2 < row.length && row[i] === row[i + 1] && row[i] === row[i + 2]) break;
      i++;
    }
    out.push(i - start - 1);
    for (let k = start; k < i; k++) out.push(row[k]);
  }
  return Uint8Array.from(out);
}

function u16be(v) { const b = new Uint8Array(2); new DataView(b.buffer).setUint16(0, v); return b; }
function i16be(v) { const b = new Uint8Array(2); new DataView(b.buffer).setInt16(0, v); return b; }
function u32be(v) { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, v); return b; }
function i32be(v) { const b = new Uint8Array(4); new DataView(b.buffer).setInt32(0, v); return b; }

function encodePlaneRle(plane, width, height) {
  const rows = [];
  const counts = new Uint8Array(height * 2);
  const view = new DataView(counts.buffer);
  for (let y = 0; y < height; y++) {
    const encoded = encodePsdRow(plane.subarray(y * width, (y + 1) * width));
    view.setUint16(y * 2, encoded.length);
    rows.push(encoded);
  }
  return { counts, data: concatBytes(rows) };
}

function extractChannels(rgba, count) {
  const r = new Uint8Array(count), g = new Uint8Array(count), b = new Uint8Array(count), a = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    const o = i * 4;
    r[i] = rgba[o]; g[i] = rgba[o + 1]; b[i] = rgba[o + 2]; a[i] = rgba[o + 3];
  }
  return [a, r, g, b];
}

function encodeLayerExtra(rawName) {
  const safeName = String(rawName || 'Layer').replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 120) || 'Layer';
  const asciiBytes = Uint8Array.from([...safeName.slice(0, 63)].map(ch => { const c = ch.charCodeAt(0); return c >= 32 && c < 127 ? c : 63; }));
  const padLen = (4 - ((asciiBytes.length + 1) % 4)) % 4;
  const pascal = concatBytes([Uint8Array.of(asciiBytes.length), asciiBytes, new Uint8Array(padLen)]);
  const luniData = new Uint8Array(4 + safeName.length * 2);
  const view = new DataView(luniData.buffer);
  view.setUint32(0, safeName.length);
  for (let i = 0; i < safeName.length; i++) view.setUint16(4 + i * 2, safeName.charCodeAt(i));
  const luni = concatBytes([ascii('8BIMluni'), u32be(luniData.length), luniData]);
  const extra = concatBytes([u32be(0), u32be(0), pascal, luni]);
  return concatBytes([u32be(extra.length), extra]);
}

function encodeLayerRecordAndData(layer) {
  const w = Math.max(1, Math.round(layer.width)), h = Math.max(1, Math.round(layer.height));
  const left = Math.round(layer.x ?? 0), top = Math.round(layer.y ?? 0);
  const [a, r, g, b] = extractChannels(layer.rgba, w * h);
  const ids = [-1, 0, 1, 2], planes = [a, r, g, b];
  const chanHeaders = [], chanPayloads = [];
  for (let i = 0; i < 4; i++) {
    const rle = encodePlaneRle(planes[i], w, h);
    const payload = concatBytes([u16be(1), rle.counts, rle.data]);
    chanHeaders.push(i16be(ids[i]), u32be(payload.length));
    chanPayloads.push(payload);
  }
  const blendKey = PSD_BLEND_KEYS[layer.blendMode] ?? 'norm';
  const opacity = Math.max(0, Math.min(255, Math.round(Number(layer.opacity ?? 1) * 255)));
  const flags = (layer.locked ? 1 : 0) | (layer.visible === false ? 2 : 0);
  const record = concatBytes([
    i32be(top), i32be(left), i32be(top + h), i32be(left + w),
    u16be(4), ...chanHeaders,
    ascii('8BIM' + blendKey), Uint8Array.of(opacity, 0, flags, 0),
    encodeLayerExtra(layer.name),
  ]);
  return { record, data: concatBytes(chanPayloads) };
}

function extractMergedRgb(rgba, count) {
  const r = new Uint8Array(count), g = new Uint8Array(count), b = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    const o = i * 4, a = rgba[o + 3] / 255, inv = 1 - a;
    r[i] = Math.round(rgba[o] * a + 255 * inv);
    g[i] = Math.round(rgba[o + 1] * a + 255 * inv);
    b[i] = Math.round(rgba[o + 2] * a + 255 * inv);
  }
  return [r, g, b];
}

/** @description Encode an 8-bit RGB layered Adobe Photoshop PSD v1 (8BPS) binary buffer.
 * @param {number} width Canvas width (1..2048).
 * @param {number} height Canvas height (1..2048, width*height <= 4 MP).
 * @param {Uint8Array|Uint8ClampedArray} mergedRgba Merged canvas RGBA buffer (length = width*height*4).
 * @param {Array<{name:string,x:number,y:number,width:number,height:number,rgba:Uint8Array|Uint8ClampedArray,opacity?:number,visible?:boolean,locked?:boolean,blendMode?:string}>} layers Layers in Create bottom-to-top order.
 * @returns {Uint8Array} Valid Photoshop PSD v1 bytes readable by psd-reader.mjs and Photoshop. */
export function buildPsdFromLayers(width, height, mergedRgba, layers = []) {
  const w = Math.round(Number(width)), h = Math.round(Number(height));
  if (!Number.isSafeInteger(w) || !Number.isSafeInteger(h) || w < 1 || h < 1 || w > PSD_EXPORT_MAX_DIM || h > PSD_EXPORT_MAX_DIM || w * h > PSD_EXPORT_MAX_PIXELS) {
    throw new TypeError('PSD export is limited to 2048 px on each side (4 MP). Reduce the export size and try again.');
  }
  if (!mergedRgba || mergedRgba.length !== w * h * 4) throw new TypeError('PSD export requires a matching RGBA composite buffer');
  const sourceLayers = layers.length ? layers : [{ name: 'Background', x: 0, y: 0, width: w, height: h, rgba: mergedRgba, opacity: 1, visible: true, locked: false, blendMode: 'normal' }];
  if (sourceLayers.length > PSD_EXPORT_MAX_LAYERS) {
    throw new TypeError(`PSD export supports up to ${PSD_EXPORT_MAX_LAYERS} pixel layers`);
  }
  // Create layers are bottom-to-top; psd-reader.mjs reverses file records back into bottom-to-top order.
  const ordered = [...sourceLayers].reverse();
  const encoded = ordered.map(encodeLayerRecordAndData);
  const rawLayerInfo = concatBytes([i16be(ordered.length), ...encoded.map(e => e.record), ...encoded.map(e => e.data)]);
  const layerInfo = rawLayerInfo.length % 2 === 0 ? rawLayerInfo : concatBytes([rawLayerInfo, Uint8Array.of(0)]);
  const layerAndMask = concatBytes([u32be(layerInfo.length), layerInfo, u32be(0)]);
  const [mr, mg, mb] = extractMergedRgb(mergedRgba, w * h);
  const mergedRles = [mr, mg, mb].map(p => encodePlaneRle(p, w, h));
  const imageData = concatBytes([u16be(1), ...mergedRles.map(r => r.counts), ...mergedRles.map(r => r.data)]);
  const header = concatBytes([ascii('8BPS'), u16be(1), new Uint8Array(6), u16be(3), u32be(h), u32be(w), u16be(8), u16be(3)]);
  const psd = concatBytes([header, u32be(0), u32be(0), u32be(layerAndMask.length), layerAndMask, imageData]);
  if (psd.length > PSD_EXPORT_MAX_BYTES) {
    throw new TypeError('PSD export exceeds the 4 MiB file size limit. Reduce the export size and try again.');
  }
  return psd;
}
