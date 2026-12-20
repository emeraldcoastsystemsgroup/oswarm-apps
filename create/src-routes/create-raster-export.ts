/**
 * Server-side deterministic raster export (PNG, JPEG, WebP, TIFF) for Create projects.
 *
 * Renders pure vector/shape/text/group projects directly from the shared SVG serializer
 * and composites projects containing owned image layers (crop, flip, polygon mask,
 * opacity) with vector/text overlays using sharp within the same 8192px / 32 MP limits.
 *
 */
import sharp, { type OverlayOptions } from 'sharp';
import { createHash } from 'node:crypto';
import { ProjectError, PROJECT_ASSET_PREFIX, PROJECT_LIMITS, type ProjectDocument } from './create-project-types';
import { projectId } from './create-project-validation';

export type ExportRasterFormat = 'png' | 'jpeg' | 'webp' | 'tiff' | 'pdf' | 'psd';
export interface ExportImageOptions {
  format: ExportRasterFormat;
  quality: number;
  scale?: number;
  width?: number;
  height?: number;
}
export interface RasterExportResult {
  bytes: Buffer;
  width: number;
  height: number;
  format: ExportRasterFormat;
  mimeType: string;
  extension: string;
  sha256: string;
}
export interface PsdLayerInput {
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rgba: Uint8Array;
  opacity?: number;
  visible?: boolean;
  locked?: boolean;
  blendMode?: string;
}
export interface RasterRenderDeps {
  exportSvg: (doc: ProjectDocument) => string;
  readAsset: (assetUuid: string) => Promise<Buffer>;
  applyRetouch?: (data: Uint8Array, width: number, height: number, strokes: unknown[]) => unknown;
  applyTransformWarp?: (data: Uint8Array, width: number, height: number, opts: { perspective?: unknown; warp?: unknown }) => Uint8Array | Uint8ClampedArray;
  buildPdf?: (jpegBytes: Uint8Array, width: number, height: number, title?: string) => Uint8Array;
  buildPsd?: (width: number, height: number, mergedRgba: Uint8Array, layers: PsdLayerInput[]) => Uint8Array;
}

const FORMAT_META: Record<ExportRasterFormat, { mimeType: string; extension: string }> = {
  png: { mimeType: 'image/png', extension: '.png' },
  jpeg: { mimeType: 'image/jpeg', extension: '.jpg' },
  webp: { mimeType: 'image/webp', extension: '.webp' },
  tiff: { mimeType: 'image/tiff', extension: '.tif' },
  pdf: { mimeType: 'application/pdf', extension: '.pdf' },
  psd: { mimeType: 'image/vnd.adobe.photoshop', extension: '.psd' },
};

function parseNum(raw: unknown, fromQuery: boolean, name: string): number | undefined {
  if (raw === undefined || raw === null || (fromQuery && raw === '')) return undefined;
  const val = fromQuery ? Number(String(raw)) : (typeof raw === 'number' ? raw : NaN);
  if (!Number.isFinite(val)) throw new ProjectError(400, 'invalid_export_options', `${name} must be a finite number`);
  return val;
}

/** Validate format, output size, and quality options before any database read. */
export function parseExportImageOptions(raw: Record<string, unknown>, fromQuery = false): ExportImageOptions {
  const fmtRaw = raw.format === undefined || (fromQuery && raw.format === '') ? 'png' : String(raw.format).trim().toLowerCase();
  const format = (fmtRaw === 'jpg' ? 'jpeg' : fmtRaw === 'tif' ? 'tiff' : fmtRaw) as ExportRasterFormat;
  if (!Object.hasOwn(FORMAT_META, format)) {
    throw new ProjectError(400, 'invalid_export_options', 'Format must be png, jpeg, webp, tiff, pdf, or psd');
  }
  const q = parseNum(raw.quality, fromQuery, 'quality') ?? 92;
  if (q < 10 || q > 100) throw new ProjectError(400, 'invalid_export_options', 'Quality must be between 10 and 100');
  const scale = parseNum(raw.scale, fromQuery, 'scale');
  if (scale !== undefined && (scale < 0.25 || scale > 4)) {
    throw new ProjectError(400, 'invalid_export_options', 'Scale must be between 0.25 and 4');
  }
  const width = parseNum(raw.width, fromQuery, 'width');
  const height = parseNum(raw.height, fromQuery, 'height');
  if (width !== undefined && (!Number.isInteger(width) || width < 1 || width > 8192)) {
    throw new ProjectError(400, 'invalid_export_options', 'Width must be an integer between 1 and 8192');
  }
  if (height !== undefined && (!Number.isInteger(height) || height < 1 || height > 8192)) {
    throw new ProjectError(400, 'invalid_export_options', 'Height must be an integer between 1 and 8192');
  }
  return { format, quality: Math.round(q), scale, width, height };
}

/** Resolve bounded integer output dimensions matching browser resolveExportDimensions. */
export function resolveServerExportDimensions(
  doc: { width: number; height: number },
  opts: ExportImageOptions,
): { width: number; height: number } {
  const baseW = Number(doc.width), baseH = Number(doc.height);
  let width: number, height: number;
  if (opts.width !== undefined || opts.height !== undefined) {
    width = opts.width ?? Math.max(1, Math.min(8192, Math.round((opts.height as number) * baseW / baseH)));
    height = opts.height ?? Math.max(1, Math.min(8192, Math.round((opts.width as number) * baseH / baseW)));
  } else {
    const scale = opts.scale ?? 1;
    width = Math.max(1, Math.round(baseW * scale));
    height = Math.max(1, Math.round(baseH * scale));
  }
  if (width < 1 || width > 8192 || height < 1 || height > 8192 || width * height > PROJECT_LIMITS.pixels) {
    throw new ProjectError(400, 'invalid_export_options', 'Export dimensions exceed the 8192 px / 32 MP limit');
  }
  if (opts.format === 'psd' && (width > 2048 || height > 2048 || width * height > 4194304)) {
    throw new ProjectError(400, 'invalid_export_options', 'PSD export is limited to 2048 px on each side (4 MP)');
  }
  return { width, height };
}

function parseColorRgba(hex: unknown): { r: number; g: number; b: number; alpha: number } {
  const s = String(hex ?? 'transparent').trim().toLowerCase();
  if (s === 'transparent' || !s.startsWith('#')) return { r: 0, g: 0, b: 0, alpha: 0 };
  const body = s.slice(1);
  if (body.length === 3 || body.length === 4) {
    const h = [...body].map(c => c + c).join('');
    return parseColorRgba('#' + h);
  }
  if (body.length !== 6 && body.length !== 8) return { r: 0, g: 0, b: 0, alpha: 0 };
  const r = parseInt(body.slice(0, 2), 16), g = parseInt(body.slice(2, 4), 16), b = parseInt(body.slice(4, 6), 16);
  const alpha = body.length === 8 ? parseInt(body.slice(6, 8), 16) / 255 : 1;
  return { r, g, b, alpha };
}

function buildPolygonMaskSvg(width: number, height: number, mask: Record<string, unknown>): Buffer {
  const points = (Array.isArray(mask.points) ? mask.points : [])
    .map((p: Record<string, unknown>) => `${Number(p.x)},${Number(p.y)}`).join(' ');
  const feather = Math.max(0, Math.min(64, Number(mask.feather ?? 0)));
  const filterDef = feather > 0 ? `<defs><filter id="f"><feGaussianBlur stdDeviation="${(feather / 2).toFixed(2)}"/></filter></defs>` : '';
  const filterAttr = feather > 0 ? ' filter="url(#f)"' : '';
  const body = mask.inverted
    ? `<path d="M0 0H${width}V${height}H0Z M${points.replace(/ /g, ' L')}Z" fill="#ffffff" fill-rule="evenodd"${filterAttr}/>`
    : `<polygon points="${points}" fill="#ffffff"${filterAttr}/>`;
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${filterDef}${body}</svg>`, 'utf8');
}

async function applyLayerWarpBuffer(
  buf: Buffer,
  layer: Record<string, unknown>,
  applyTransformWarp?: RasterRenderDeps['applyTransformWarp'],
): Promise<Buffer> {
  if (!applyTransformWarp || (!layer.perspective && !layer.warp)) return buf;
  const { data, info } = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const warped = applyTransformWarp(new Uint8Array(data), info.width, info.height, { perspective: layer.perspective, warp: layer.warp });
  return sharp(Buffer.from(warped), { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer();
}

async function applyLayerRetouch(
  raw: Buffer,
  strokes: unknown[],
  applyRetouch: (data: Uint8Array, width: number, height: number, strokes: unknown[]) => unknown,
): Promise<sharp.Sharp> {
  const decoded = await sharp(raw, { limitInputPixels: PROJECT_LIMITS.pixels }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const pixels = new Uint8Array(decoded.data);
  applyRetouch(pixels, decoded.info.width, decoded.info.height, strokes);
  return sharp(Buffer.from(pixels), { raw: { width: decoded.info.width, height: decoded.info.height, channels: 4 } }).ensureAlpha();
}

async function renderImageOverlay(
  layer: Record<string, unknown>,
  doc: ProjectDocument,
  deps: RasterRenderDeps,
): Promise<OverlayOptions | null> {
  const images = (doc.images ?? {}) as Record<string, { src: string; width: number; height: number }>;
  const asset = images[String(layer.assetId ?? '')];
  if (!asset || !asset.src.startsWith(PROJECT_ASSET_PREFIX)) return null;
  const raw = await deps.readAsset(projectId(asset.src.slice(PROJECT_ASSET_PREFIX.length)));
  const meta = await sharp(raw, { limitInputPixels: PROJECT_LIMITS.pixels }).metadata();
  const srcW = meta.width ?? asset.width, srcH = meta.height ?? asset.height;
  const retouch = Array.isArray(layer.retouch) && layer.retouch.length ? layer.retouch : null;
  let pipe = retouch && deps.applyRetouch
    ? await applyLayerRetouch(raw, retouch, deps.applyRetouch)
    : sharp(raw, { limitInputPixels: PROJECT_LIMITS.pixels }).ensureAlpha();
  const mask = layer.mask as Record<string, unknown> | null | undefined;
  if (mask && mask.enabled !== false && Array.isArray(mask.points) && mask.points.length >= 3) {
    const masked = await pipe.composite([{ input: buildPolygonMaskSvg(srcW, srcH, mask), blend: 'dest-in' }]).png().toBuffer();
    pipe = sharp(masked, { limitInputPixels: PROJECT_LIMITS.pixels }).ensureAlpha();
  }
  const crop = layer.crop as { x: number; y: number; w: number; h: number } | undefined;
  if (crop && (crop.x > 0 || crop.y > 0 || crop.w < 1 || crop.h < 1)) {
    const left = Math.max(0, Math.min(srcW - 1, Math.round(crop.x * srcW)));
    const top = Math.max(0, Math.min(srcH - 1, Math.round(crop.y * srcH)));
    const cw = Math.max(1, Math.min(srcW - left, Math.round(crop.w * srcW)));
    const ch = Math.max(1, Math.min(srcH - top, Math.round(crop.h * srcH)));
    pipe = pipe.extract({ left, top, width: cw, height: ch });
  }
  if (layer.flipX) pipe = pipe.flop();
  if (layer.flipY) pipe = pipe.flip();
  const targetW = Math.max(1, Math.round(Number(layer.w))), targetH = Math.max(1, Math.round(Number(layer.h)));
  pipe = pipe.resize(targetW, targetH, { fit: 'fill' });
  const opacity = Number(layer.opacity ?? 1);
  let buf = await applyLayerWarpBuffer(await pipe.png().toBuffer(), layer, deps.applyTransformWarp);
  if (opacity < 0.999) {
    const { data, info } = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    for (let i = 3; i < data.length; i += 4) data[i] = Math.round(data[i] * opacity);
    buf = await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer();
  }
  const lx = Math.round(Number(layer.x)), ly = Math.round(Number(layer.y));
  const x0 = Math.max(0, lx), y0 = Math.max(0, ly);
  const x1 = Math.min(Number(doc.width), lx + targetW), y1 = Math.min(Number(doc.height), ly + targetH);
  if (x1 <= x0 || y1 <= y0) return null;
  if (x0 !== lx || y0 !== ly || x1 - x0 !== targetW || y1 - y0 !== targetH) {
    buf = await sharp(buf).extract({ left: x0 - lx, top: y0 - ly, width: x1 - x0, height: y1 - y0 }).png().toBuffer();
  }
  return { input: buf, left: x0, top: y0 };
}

function cropRgbaBounds(rgba: Uint8Array, width: number, height: number): { x: number; y: number; width: number; height: number; rgba: Uint8Array } {
  let minX = width, minY = height, maxX = -1, maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (rgba[(y * width + x) * 4 + 3] > 0) {
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX) return { x: 0, y: 0, width: 1, height: 1, rgba: new Uint8Array(4) };
  const bw = maxX - minX + 1, bh = maxY - minY + 1, out = new Uint8Array(bw * bh * 4);
  for (let y = 0; y < bh; y++) {
    const start = ((minY + y) * width + minX) * 4;
    out.set(rgba.subarray(start, start + bw * 4), y * bw * 4);
  }
  return { x: minX, y: minY, width: bw, height: bh, rgba: out };
}

async function renderSingleLayerForPsd(
  layer: Record<string, unknown>,
  doc: ProjectDocument,
  allLayers: Array<Record<string, unknown>>,
  out: { width: number; height: number },
  deps: RasterRenderDeps,
): Promise<PsdLayerInput> {
  const nativeW = Number(doc.width), nativeH = Number(doc.height);
  const cleanRoot: Record<string, unknown> = { ...layer, opacity: 1, visible: true, blendMode: 'normal' };
  const base = sharp({ create: { width: nativeW, height: nativeH, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } });
  let composed: sharp.Sharp = base;
  if (layer.type === 'image') {
    const ov = await renderImageOverlay(cleanRoot, doc, deps);
    if (ov) composed = sharp(await base.composite([ov]).png().toBuffer());
  } else {
    const sub = layer.type === 'group' && Array.isArray(layer.children)
      ? [cleanRoot, ...allLayers.filter(item => (layer.children as string[]).includes(String(item.id)))] : [cleanRoot];
    if (!sub.some(item => item.type === 'image' || item.type === 'adjustment')) {
      const svg = deps.exportSvg({ ...doc, background: 'transparent', layers: sub } as ProjectDocument);
      composed = sharp(Buffer.from(svg, 'utf8'), { limitInputPixels: PROJECT_LIMITS.pixels }).ensureAlpha();
    }
  }
  if (out.width !== nativeW || out.height !== nativeH) composed = composed.resize(out.width, out.height, { fit: 'fill' });
  const raw = await composed.ensureAlpha().raw().toBuffer();
  const box = cropRgbaBounds(new Uint8Array(raw), out.width, out.height);
  return {
    name: String(layer.name ?? layer.type ?? 'Layer'), ...box,
    opacity: Number(layer.opacity ?? 1), visible: layer.visible !== false,
    locked: Boolean(layer.locked), blendMode: String(layer.blendMode ?? 'normal'),
  };
}

async function encodeRaster(
  instance: sharp.Sharp,
  opts: ExportImageOptions,
  doc: ProjectDocument,
  out: { width: number; height: number },
  deps: RasterRenderDeps,
): Promise<Buffer> {
  if (opts.format === 'jpeg') return instance.flatten({ background: '#ffffff' }).jpeg({ quality: opts.quality }).toBuffer();
  if (opts.format === 'webp') return instance.webp({ quality: opts.quality }).toBuffer();
  if (opts.format === 'tiff') return instance.tiff({ quality: opts.quality }).toBuffer();
  if (opts.format === 'pdf') {
    if (!deps.buildPdf) throw new ProjectError(500, 'export_failed', 'PDF builder unavailable');
    const jpeg = await instance.flatten({ background: '#ffffff' }).jpeg({ quality: opts.quality }).toBuffer();
    return Buffer.from(deps.buildPdf(new Uint8Array(jpeg), out.width, out.height, String(doc.name ?? 'Create Export')));
  }
  if (opts.format === 'psd') {
    if (!deps.buildPsd) throw new ProjectError(500, 'export_failed', 'PSD builder unavailable');
    const mergedRaw = await instance.ensureAlpha().raw().toBuffer();
    const layers = (Array.isArray(doc.layers) ? doc.layers : []) as Array<Record<string, unknown>>;
    const childIds = new Set<string>();
    for (const l of layers) if (l.type === 'group' && Array.isArray(l.children)) for (const id of l.children) childIds.add(String(id));
    const psdLayers: PsdLayerInput[] = [];
    for (const layer of layers) {
      if (childIds.has(String(layer.id)) || layer.type === 'adjustment') continue;
      psdLayers.push(await renderSingleLayerForPsd(layer, doc, layers, out, deps));
    }
    try { return Buffer.from(deps.buildPsd(out.width, out.height, new Uint8Array(mergedRaw), psdLayers)); }
    catch (error) { throw new ProjectError(400, 'invalid_export_options', error instanceof Error ? error.message : 'PSD export failed'); }
  }
  return instance.png().toBuffer();
}

/** Render a validated Create project document to actual PNG, JPEG, WebP, TIFF, PDF or PSD bytes. */
export async function renderProjectRaster(
  doc: ProjectDocument,
  opts: ExportImageOptions,
  deps: RasterRenderDeps,
): Promise<RasterExportResult> {
  const nativeW = Number(doc.width), nativeH = Number(doc.height);
  const out = resolveServerExportDimensions({ width: nativeW, height: nativeH }, opts);
  const layers = (Array.isArray(doc.layers) ? doc.layers : []) as Array<Record<string, unknown>>;
  const needsComposite = layers.some(l => l.visible !== false && (l.type === 'image' || l.type === 'adjustment' || Boolean(l.perspective) || Boolean(l.warp)));
  let composed: sharp.Sharp;
  if (!needsComposite) {
    composed = sharp(Buffer.from(deps.exportSvg(doc), 'utf8'), { limitInputPixels: PROJECT_LIMITS.pixels }).ensureAlpha();
  } else {
    const childIds = new Set<string>();
    for (const l of layers) if (l.type === 'group' && Array.isArray(l.children)) for (const id of l.children) childIds.add(String(id));
    const overlays: OverlayOptions[] = [];
    for (const layer of layers) {
      if (childIds.has(String(layer.id)) || layer.visible === false || Number(layer.opacity ?? 1) <= 0) continue;
      if (layer.type === 'adjustment') continue;
      if (layer.type === 'image') {
        const ov = await renderImageOverlay(layer, doc, deps);
        if (ov) overlays.push(ov);
        continue;
      }
      const subLayers = layer.type === 'group' && Array.isArray(layer.children)
        ? [layer, ...layers.filter(item => (layer.children as string[]).includes(String(item.id)))] : [layer];
      if (subLayers.some(item => item.type === 'image' || item.type === 'adjustment')) continue;
      if ((layer.perspective || layer.warp) && deps.applyTransformWarp) {
        const lw = Math.max(2, Math.round(Number(layer.w))), lh = Math.max(2, Math.round(Number(layer.h)));
        const localLayer = { ...layer, x: 0, y: 0, rotation: 0, perspective: undefined, warp: undefined };
        const localSvg = deps.exportSvg({ ...doc, width: lw, height: lh, background: 'transparent', layers: [localLayer] } as ProjectDocument);
        const warped = await applyLayerWarpBuffer(await sharp(Buffer.from(localSvg, 'utf8')).ensureAlpha().png().toBuffer(), layer, deps.applyTransformWarp);
        const lx = Math.round(Number(layer.x)), ly = Math.round(Number(layer.y));
        const x0 = Math.max(0, lx), y0 = Math.max(0, ly), x1 = Math.min(nativeW, lx + lw), y1 = Math.min(nativeH, ly + lh);
        if (x1 > x0 && y1 > y0) {
          const cropped = (x0 !== lx || y0 !== ly || x1 - x0 !== lw || y1 - y0 !== lh)
            ? await sharp(warped).extract({ left: x0 - lx, top: y0 - ly, width: x1 - x0, height: y1 - y0 }).png().toBuffer() : warped;
          overlays.push({ input: cropped, left: x0, top: y0 });
        }
        continue;
      }
      const svg = deps.exportSvg({ ...doc, background: 'transparent', layers: subLayers } as ProjectDocument);
      overlays.push({ input: Buffer.from(svg, 'utf8'), left: 0, top: 0 });
    }
    const base = sharp({ create: { width: nativeW, height: nativeH, channels: 4, background: parseColorRgba(doc.background) } });
    composed = overlays.length ? sharp(await base.composite(overlays).png().toBuffer()) : base;
  }
  if (out.width !== nativeW || out.height !== nativeH) composed = composed.resize(out.width, out.height, { fit: 'fill' });
  const bytes = await encodeRaster(composed, opts, doc, out, deps);
  const meta = FORMAT_META[opts.format];
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  return { bytes, width: out.width, height: out.height, format: opts.format, mimeType: meta.mimeType, extension: meta.extension, sha256 };
}
