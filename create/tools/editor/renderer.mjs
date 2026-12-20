import { demand, number, validateProject, IMAGE_FILTERS, LIMITS } from './model-validation.mjs';
import { traceVector, traceShape } from './vector-geometry.mjs';
import { parentGroup } from './group-geometry.mjs';
import { loadProjectImages } from './image-assets.mjs';
import { applyRetouchStrokes } from './retouch.mjs';
import { applyLayerTransformWarp, hasPerspective, hasWarp } from './transform-warp.mjs';
import { buildPdfFromJpeg, buildPsdFromLayers, PSD_EXPORT_MAX_DIM, PSD_EXPORT_MAX_PIXELS } from './export-pdf-psd.mjs';
import { formatCanvasFontFamily } from './font-library.mjs';
export { hitTest, worldToLayer } from './hit-test.mjs';
export { loadProjectImages, makePortableProject } from './image-assets.mjs';

function shape(ctx, layer) {
  ctx.beginPath();
  traceShape(ctx,layer);
  ctx.setLineDash(layer.dash??[]);ctx.lineCap=layer.cap??'butt';ctx.lineJoin=layer.join??'miter';
  if (layer.shape !== 'line') { ctx.fillStyle = layer.fill; ctx.fill(); }
  if (layer.strokeWidth > 0) { ctx.strokeStyle = layer.stroke; ctx.lineWidth = layer.strokeWidth; ctx.stroke(); }
}

function vectorLayer(ctx, layer) {
  if (layer.clip) {
    ctx.beginPath(); layer.clip.forEach((point, index) => index ? ctx.lineTo(point.x * layer.w, point.y * layer.h) : ctx.moveTo(point.x * layer.w, point.y * layer.h));
    ctx.closePath(); ctx.clip('nonzero');
  }
  ctx.beginPath(); traceVector(ctx, layer);
  ctx.fillStyle = layer.fill;
  if (layer.gradient) {
    const { from, to, stops } = layer.gradient, gradient = ctx.createLinearGradient(from.x * layer.w, from.y * layer.h, to.x * layer.w, to.y * layer.h);
    for (const stop of stops) gradient.addColorStop(stop.offset, stop.color); ctx.fillStyle = gradient;
  }
  ctx.fill(layer.fillRule); ctx.strokeStyle = layer.stroke; ctx.lineWidth = layer.strokeWidth;
  ctx.lineCap = layer.cap; ctx.lineJoin = layer.join; ctx.setLineDash(layer.dash);
  if (layer.strokeWidth > 0) ctx.stroke();
}

function measureTextWidth(ctx, text, spacing) {
  if (!spacing) return ctx.measureText(text).width;
  const chars = [...text];
  if (!chars.length) return 0;
  let total = 0;
  for (let index = 0; index < chars.length; index++) total += ctx.measureText(chars[index]).width + (index < chars.length - 1 ? spacing : 0);
  return Math.max(0, total);
}

function wordsToLines(ctx, text, width, spacing = 0) {
  const lines = [];
  for (const paragraph of text.split('\n')) {
    let line = '';
    for (const word of paragraph.split(/\s+/)) {
      const candidate = line ? `${line} ${word}` : word;
      if (line && measureTextWidth(ctx, candidate, spacing) > width) { lines.push(line); line = word; }
      else line = candidate;
    }
    lines.push(line);
  }
  return lines;
}

function drawSpacedLine(ctx, line, y, width, align, spacing, hasStroke) {
  const measured = measureTextWidth(ctx, line, spacing);
  const scale = measured > width && measured > 0 ? width / measured : 1, drawWidth = measured * scale;
  const start = align === 'center' ? (width - drawWidth) / 2 : align === 'right' ? width - drawWidth : 0;
  const chars = [...line];
  ctx.save();
  try {
    ctx.translate(start, y);
    if (scale < 1) ctx.scale(scale, 1);
    ctx.textAlign = 'left';
    for (const pass of hasStroke ? ['stroke', 'fill'] : ['fill']) {
      let cursor = 0;
      for (const char of chars) {
        if (pass === 'stroke') ctx.strokeText(char, cursor, 0); else ctx.fillText(char, cursor, 0);
        cursor += ctx.measureText(char).width + spacing;
      }
    }
  } finally { ctx.restore(); }
  return { start, drawWidth };
}

function textLayer(ctx, layer) {
  ctx.beginPath(); ctx.rect(0, 0, layer.w, layer.h); ctx.clip();
  ctx.font = `${layer.italic ? 'italic ' : ''}${layer.fontWeight} ${layer.fontSize}px ${formatCanvasFontFamily(layer.fontFamily)}`;
  ctx.textBaseline = 'top'; ctx.textAlign = layer.align; ctx.fillStyle = layer.fill;
  const spacing = layer.letterSpacing ?? 0, lineStep = layer.fontSize * (layer.lineHeight ?? 1.2);
  const hasStroke = Boolean(layer.stroke && layer.strokeWidth > 0);
  if (hasStroke) { ctx.strokeStyle = layer.stroke; ctx.lineWidth = layer.strokeWidth; ctx.lineJoin = 'round'; ctx.miterLimit = 2; }
  const x = layer.align === 'center' ? layer.w / 2 : layer.align === 'right' ? layer.w : 0;
  wordsToLines(ctx, layer.text, layer.w, spacing).forEach((line, index) => {
    const y = index * lineStep;
    if (y >= layer.h) return;
    let start = 0, drawWidth = 0;
    if (spacing) ({ start, drawWidth } = drawSpacedLine(ctx, line, y, layer.w, layer.align, spacing, hasStroke));
    else {
      if (hasStroke) ctx.strokeText(line, x, y, layer.w);
      ctx.fillText(line, x, y, layer.w);
      drawWidth = Math.min(layer.w, ctx.measureText(line).width);
      start = layer.align === 'center' ? (layer.w - drawWidth) / 2 : layer.align === 'right' ? layer.w - drawWidth : 0;
    }
    if (layer.underline && line.length && drawWidth > 0) {
      const uy = y + layer.fontSize * 0.98, thickness = Math.max(1, layer.fontSize * 0.07);
      if (hasStroke) ctx.strokeRect(start, uy, drawWidth, thickness);
      ctx.fillRect(start, uy, drawWidth, thickness);
    }
  });
}

function freehand(ctx, layer) {
  ctx.strokeStyle = layer.stroke; ctx.fillStyle = layer.stroke; ctx.lineWidth = layer.strokeWidth; ctx.lineCap = layer.cap??'round'; ctx.lineJoin = layer.join??'round';ctx.setLineDash(layer.dash??[]);
  ctx.beginPath(); const first = layer.points[0]; ctx.moveTo(first.x * layer.w, first.y * layer.h);
  for (const point of layer.points.slice(1)) ctx.lineTo(point.x * layer.w, point.y * layer.h);
  if (layer.points.length > 1) ctx.stroke();
  else { ctx.arc(first.x * layer.w, first.y * layer.h, layer.strokeWidth / 2, 0, Math.PI * 2); ctx.fill(); }
}

const CSS_FILTER = { saturation: 'saturate', grayscale: 'grayscale', sepia: 'sepia', blur: 'blur' };

/** @description Build the one Canvas2D filter string for an image layer; neutral filters are left out.
 * @param {object} layer Normalized image layer.
 * @returns {string} CSS filter list in the fixed IMAGE_FILTERS order after brightness and contrast. */
export function imageFilter(layer) {
  const parts = [`brightness(${layer.brightness}%)`, `contrast(${layer.contrast}%)`];
  for (const [name, bounds] of Object.entries(IMAGE_FILTERS)) {
    const value = layer[name] ?? bounds.neutral;
    if (value !== bounds.neutral) parts.push(`${CSS_FILTER[name]}(${value}${bounds.unit})`);
  }
  return parts.join(' ');
}

function scratch(width, height) {
  const canvas = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(width, height) : globalThis.document?.createElement('canvas');
  demand(canvas, 'Image masking requires a native canvas'); canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext('2d'); demand(ctx, 'Image masking requires Canvas2D'); return { canvas, ctx };
}

function maskPath(ctx, points) {
  ctx.beginPath(); points.forEach((point, index) => index ? ctx.lineTo(point.x, point.y) : ctx.moveTo(point.x, point.y));
  ctx.closePath(); ctx.fill('nonzero');
}

function editCoverage(coverage, operation) {
  const { ctx, canvas } = coverage;
  ctx.save(); ctx.globalAlpha = operation.opacity; ctx.fillStyle = ctx.strokeStyle = '#ffffff';
  try {
    if (operation.mode === 'intersect') {
      const cut = scratch(canvas.width, canvas.height); cut.ctx.fillStyle = '#ffffff'; maskPath(cut.ctx, operation.points);
      ctx.globalCompositeOperation = 'destination-in'; ctx.drawImage(cut.canvas, 0, 0); return;
    }
    ctx.globalCompositeOperation = operation.mode === 'subtract' ? 'destination-out' : 'source-over';
    if (operation.kind === 'polygon') { maskPath(ctx, operation.points); return; }
    ctx.lineWidth = operation.size; ctx.lineCap = ctx.lineJoin = 'round'; ctx.beginPath();
    const first = operation.points[0]; ctx.moveTo(first.x, first.y);
    for (const point of operation.points.slice(1)) ctx.lineTo(point.x, point.y);
    if (operation.points.length > 1) ctx.stroke();
    else { ctx.arc(first.x, first.y, operation.size / 2, 0, Math.PI * 2); ctx.fill(); }
  } finally { ctx.restore(); }
}

// Reuse only the latest retouched source for each decoded image; changing strokes never accumulates buffers.
const retouchCache = new WeakMap();
function retouchedSource(image, asset, strokes) {
  const signature = JSON.stringify(strokes), cached = retouchCache.get(image);
  if (cached?.signature === signature) return cached.canvas;
  const output = scratch(asset.width, asset.height);
  output.ctx.drawImage(image, 0, 0, asset.width, asset.height);
  const pixels = output.ctx.getImageData(0, 0, asset.width, asset.height);
  applyRetouchStrokes(pixels.data, asset.width, asset.height, strokes);
  output.ctx.putImageData(pixels, 0, 0);
  retouchCache.set(image, { signature, canvas: output.canvas });
  return output.canvas;
}

// Reuse only the latest mask for each decoded source; changing masks never accumulates buffers.
const maskCache = new WeakMap();
function maskedSource(image, asset, mask) {
  const signature = JSON.stringify(mask), cached = maskCache.get(image);
  if (cached?.signature === signature) return cached.canvas;
  const coverage = scratch(asset.width, asset.height), output = scratch(asset.width, asset.height);
  const ctx = coverage.ctx; ctx.fillStyle = '#ffffff'; ctx.beginPath();
  mask.points.forEach((point, index) => index ? ctx.lineTo(point.x, point.y) : ctx.moveTo(point.x, point.y));
  ctx.closePath(); ctx.fill('nonzero');
  for (const operation of mask.operations ?? []) editCoverage(coverage, operation);
  output.ctx.drawImage(image, 0, 0);
  output.ctx.globalCompositeOperation = mask.inverted ? 'destination-out' : 'destination-in';
  output.ctx.filter = mask.feather ? `blur(${mask.feather}px)` : 'none';
  output.ctx.drawImage(coverage.canvas, 0, 0);
  maskCache.set(image, { signature, canvas: output.canvas }); return output.canvas;
}

const hasColorControls = layer => Boolean(layer.hue || layer.vibrance || layer.temperature || layer.sharpen);
const clampByte = value => value <= 0 ? 0 : value >= 255 ? 255 : Math.round(value);

function hueChannel(p, q, t) {
  const n = t < 0 ? t + 1 : t > 1 ? t - 1 : t;
  if (n < 1 / 6) return p + (q - p) * 6 * n;
  if (n < 0.5) return q;
  if (n < 2 / 3) return p + (q - p) * (2 / 3 - n) * 6;
  return p;
}

function rotateHueRgb(r, g, b, degrees) {
  const rn = r / 255, gn = g / 255, bn = b / 255;
  const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn), delta = max - min;
  if (delta === 0) return [r, g, b];
  const l = (max + min) / 2, s = l > 0.5 ? delta / (2 - max - min) : delta / (max + min);
  const h = max === rn ? ((gn - bn) / delta + (gn < bn ? 6 : 0)) / 6
    : max === gn ? ((bn - rn) / delta + 2) / 6 : ((rn - gn) / delta + 4) / 6;
  const shifted = ((h + degrees / 360) % 1 + 1) % 1;
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  return [clampByte(hueChannel(p, q, shifted + 1 / 3) * 255), clampByte(hueChannel(p, q, shifted) * 255), clampByte(hueChannel(p, q, shifted - 1 / 3) * 255)];
}

function applySharpenPixels(data, width, height, sharpen) {
  const source = new Uint8ClampedArray(data), amount = (sharpen / 100) * 2;
  for (let y = 0; y < height; y++) {
    const up = Math.max(0, y - 1) * width, down = Math.min(height - 1, y + 1) * width, row = y * width;
    for (let x = 0; x < width; x++) {
      const idx = (row + x) * 4;
      if (!source[idx + 3]) continue;
      const nIdx = (up + x) * 4, sIdx = (down + x) * 4;
      const wIdx = (row + Math.max(0, x - 1)) * 4, eIdx = (row + Math.min(width - 1, x + 1)) * 4;
      for (let c = 0; c < 3; c++) {
        const center = source[idx + c];
        const avg = ((source[nIdx + 3] ? source[nIdx + c] : center) + (source[sIdx + 3] ? source[sIdx + c] : center)
          + (source[wIdx + 3] ? source[wIdx + c] : center) + (source[eIdx + 3] ? source[eIdx + c] : center)) * 0.25;
        data[idx + c] = clampByte(center + amount * (center - avg));
      }
    }
  }
}

/** @description Apply deterministic temperature, hue, vibrance and sharpen transforms in-place on RGBA bytes.
 * @param {Uint8ClampedArray} data RGBA pixel buffer (mutated in place).
 * @param {number} width Buffer width in pixels.
 * @param {number} height Buffer height in pixels.
 * @param {{hue?:number,vibrance?:number,temperature?:number,sharpen?:number}} controls Color control values.
 * @returns {Uint8ClampedArray} The same mutated pixel buffer. */
export function applyColorControls(data, width, height, controls) {
  const hue = controls.hue ?? 0, vibrance = controls.vibrance ?? 0;
  const temperature = controls.temperature ?? 0, sharpen = controls.sharpen ?? 0;
  if (temperature || hue || vibrance) {
    const temp = temperature / 100, vib = vibrance / 100;
    for (let index = 0; index < data.length; index += 4) {
      if (!data[index + 3]) continue;
      let r = data[index], g = data[index + 1], b = data[index + 2];
      if (temp) { r = clampByte(r + temp * 50); g = clampByte(g + temp * 10); b = clampByte(b - temp * 50); }
      if (hue) [r, g, b] = rotateHueRgb(r, g, b, hue);
      if (vib) {
        const chroma = (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
        const factor = vib >= 0 ? 1 + vib * (1 - chroma) : Math.max(0, 1 + vib * (1 - chroma * 0.5));
        const gray = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        r = clampByte(gray + (r - gray) * factor); g = clampByte(gray + (g - gray) * factor); b = clampByte(gray + (b - gray) * factor);
      }
      data[index] = r; data[index + 1] = g; data[index + 2] = b;
    }
  }
  if (sharpen > 0) applySharpenPixels(data, width, height, sharpen);
  return data;
}

function imageLayer(ctx, layer, project, images) {
  const image = images instanceof Map ? images.get(layer.assetId) : images?.[layer.assetId];
  demand(image, `Image asset ${layer.assetId} is not loaded`);
  const asset = project.images[layer.assetId], crop = layer.crop;
  const base = layer.retouch?.length ? retouchedSource(image, asset, layer.retouch) : image;
  const source = layer.mask?.enabled ? maskedSource(base, asset, layer.mask) : base;
  if (!hasColorControls(layer)) {
    ctx.filter = imageFilter(layer);
    ctx.drawImage(source, crop.x * asset.width, crop.y * asset.height, crop.w * asset.width, crop.h * asset.height, 0, 0, layer.w, layer.h);
    return;
  }
  const rawW = Math.max(1, Math.round(layer.w)), rawH = Math.max(1, Math.round(layer.h));
  const scale = rawW * rawH > 4194304 ? Math.sqrt(4194304 / (rawW * rawH)) : 1;
  const sw = Math.max(1, Math.floor(rawW * scale)), sh = Math.max(1, Math.floor(rawH * scale));
  const stage = scratch(sw, sh);
  stage.ctx.filter = imageFilter(layer);
  stage.ctx.drawImage(source, crop.x * asset.width, crop.y * asset.height, crop.w * asset.width, crop.h * asset.height, 0, 0, sw, sh);
  const pixels = stage.ctx.getImageData(0, 0, sw, sh);
  applyColorControls(pixels.data, sw, sh, layer);
  stage.ctx.putImageData(pixels, 0, 0);
  ctx.filter = 'none';
  ctx.drawImage(stage.canvas, 0, 0, layer.w, layer.h);
}

function curveValue(curve, input) {
  const upper = curve.findIndex(point => point.x >= input);
  if (upper <= 0) return curve[0].y;
  const left = curve[upper - 1], right = curve[upper];
  return left.y + (right.y - left.y) * (input - left.x) / (right.x - left.x);
}

function adjustPixels(ctx, layer) {
  const width = ctx.canvas.width, height = ctx.canvas.height;
  const pixels = ctx.getImageData(0, 0, width, height), data = pixels.data;
  const lut = Array.from({ length: 256 }, (_, value) => {
    const exposed = value * 2 ** layer.exposure;
    const level = Math.max(0, Math.min(1, (exposed - layer.black) / (layer.white - layer.black)));
    return curveValue(layer.curve, level ** (1 / layer.gamma)) * 255;
  });
  const saturation = layer.saturation / 100, amount = layer.opacity, extended = hasColorControls(layer);
  const work = extended ? new Uint8ClampedArray(data) : null;
  for (let index = 0; index < data.length; index += 4) {
    if (!data[index + 3]) continue;
    const red = lut[data[index]], green = lut[data[index + 1]], blue = lut[data[index + 2]];
    const gray = .2126 * red + .7152 * green + .0722 * blue;
    const r = Math.max(0, Math.min(255, gray + (red - gray) * saturation));
    const g = Math.max(0, Math.min(255, gray + (green - gray) * saturation));
    const b = Math.max(0, Math.min(255, gray + (blue - gray) * saturation));
    if (work) { work[index] = r; work[index + 1] = g; work[index + 2] = b; }
    else { data[index] = data[index] * (1 - amount) + r * amount; data[index + 1] = data[index + 1] * (1 - amount) + g * amount; data[index + 2] = data[index + 2] * (1 - amount) + b * amount; }
  }
  if (work) {
    applyColorControls(work, width, height, layer);
    for (let index = 0; index < data.length; index += 4) {
      if (!data[index + 3]) continue;
      data[index] = data[index] * (1 - amount) + work[index] * amount;
      data[index + 1] = data[index + 1] * (1 - amount) + work[index + 1] * amount;
      data[index + 2] = data[index + 2] * (1 - amount) + work[index + 2] * amount;
    }
  }
  ctx.putImageData(pixels, 0, 0);
}

function hexRgba(hex, opacity) {
  return `rgba(${parseInt(hex.slice(1, 3), 16)},${parseInt(hex.slice(3, 5), 16)},${parseInt(hex.slice(5, 7), 16)},${opacity})`;
}

function paintDropShadowHalo(ctx, base, padding, shadow) {
  const tint = scratch(base.width, base.height);
  tint.ctx.drawImage(base, 0, 0);
  tint.ctx.globalCompositeOperation = 'source-in';
  tint.ctx.fillStyle = shadow.color;
  tint.ctx.fillRect(0, 0, base.width, base.height);
  ctx.save();
  try {
    ctx.globalAlpha = shadow.opacity;
    ctx.filter = shadow.blur > 0 ? `blur(${shadow.blur / 2}px)` : 'none';
    ctx.drawImage(tint.canvas, shadow.offsetX - padding, shadow.offsetY - padding);
  } finally { ctx.restore(); }
}

function drawLayerWithEffects(ctx, layer, project, images) {
  const shadow = layer.shadow, glow = layer.glow;
  const shadowPad = shadow ? Math.ceil(Math.max(Math.abs(shadow.offsetX), Math.abs(shadow.offsetY)) + 3 * shadow.blur + 2) : 0;
  const glowPad = glow ? Math.ceil(3 * glow.blur + 2) : 0;
  const padding = Math.max(shadowPad, glowPad);
  const isolated = scratch(ctx.canvas.width + 2 * padding, ctx.canvas.height + 2 * padding);
  isolated.ctx.translate(padding, padding);
  drawLayer(isolated.ctx, { ...layer, shadow: null, glow: null, blendMode: undefined }, project, images);
  if (shadow && glow) paintDropShadowHalo(ctx, isolated.canvas, padding, shadow);
  const active = glow ?? shadow;
  ctx.save();
  try {
    ctx.shadowColor = hexRgba(active.color, active.opacity);
    ctx.shadowBlur = active.blur;
    ctx.shadowOffsetX = glow ? 0 : shadow.offsetX;
    ctx.shadowOffsetY = glow ? 0 : shadow.offsetY;
    ctx.drawImage(isolated.canvas, -padding, -padding);
  } finally { ctx.restore(); }
}

function paintStack(ctx, project, images, parent = null) {
  const clips = project.layers.filter(layer => layer.type === 'adjustment' && layer.scope === 'layer' && layer.visible && layer.opacity > 0);
  const layers = parent ? parent.children.map(id => project.layers.find(layer => layer.id === id)) : project.layers.filter(layer => !parentGroup(project, layer.id));
  for (const layer of layers) {
    if (!layer.visible || layer.opacity <= 0) continue;
    if (layer.type === 'adjustment') { if (layer.scope === 'stack') adjustPixels(ctx, layer); continue; }
    const adjustments = clips.filter(item => item.targetId === layer.id);
    if (!adjustments.length) { drawLayer(ctx, layer, project, images); continue; }
    const isolated = scratch(ctx.canvas.width, ctx.canvas.height);
    drawLayer(isolated.ctx, { ...layer, blendMode: undefined }, project, images);
    for (const adjustment of adjustments) adjustPixels(isolated.ctx, adjustment);
    ctx.save();
    try {
      if (layer.blendMode) ctx.globalCompositeOperation = layer.blendMode;
      ctx.drawImage(isolated.canvas, 0, 0);
    } finally { ctx.restore(); }
  }
}

function paintLocalLayerContent(ctx, layer, project, images) {
  if (layer.type === 'group') {
    const isolated = scratch(layer.baseWidth, layer.baseHeight); paintStack(isolated.ctx, project, images, layer);
    ctx.drawImage(isolated.canvas, 0, 0, layer.w, layer.h);
  } else if (layer.type === 'path') vectorLayer(ctx, layer);
  else if (layer.type === 'image') imageLayer(ctx, layer, project, images);
  else if (layer.type === 'text') textLayer(ctx, layer);
  else if (layer.type === 'freehand') freehand(ctx, layer);
  else shape(ctx, layer);
}

function drawWarpedLocalContent(ctx, layer, project, images) {
  const rawW = Math.max(2, Math.round(layer.w)), rawH = Math.max(2, Math.round(layer.h));
  const scale = rawW * rawH > 4194304 ? Math.sqrt(4194304 / (rawW * rawH)) : 1;
  const sw = Math.max(2, Math.floor(rawW * scale)), sh = Math.max(2, Math.floor(rawH * scale));
  const stage = scratch(sw, sh);
  stage.ctx.scale(sw / layer.w, sh / layer.h);
  paintLocalLayerContent(stage.ctx, layer, project, images);
  const pixels = stage.ctx.getImageData(0, 0, sw, sh);
  const warped = applyLayerTransformWarp(pixels.data, sw, sh, { perspective: layer.perspective, warp: layer.warp });
  pixels.data.set(warped);
  stage.ctx.setTransform(1, 0, 0, 1, 0, 0);
  stage.ctx.putImageData(pixels, 0, 0);
  ctx.drawImage(stage.canvas, 0, 0, layer.w, layer.h);
}

function drawLayer(ctx, layer, project, images) {
  if (layer.blendMode) {
    const isolated = scratch(ctx.canvas.width, ctx.canvas.height);
    drawLayer(isolated.ctx, { ...layer, blendMode: undefined }, project, images);
    ctx.save();
    try {
      ctx.globalCompositeOperation = layer.blendMode;
      ctx.drawImage(isolated.canvas, 0, 0);
    } finally { ctx.restore(); }
    return;
  }
  if (layer.shadow || layer.glow) { drawLayerWithEffects(ctx, layer, project, images); return; }
  ctx.save();
  try {
    ctx.globalAlpha = layer.opacity; ctx.translate(layer.x + layer.w / 2, layer.y + layer.h / 2);
    ctx.rotate(layer.rotation * Math.PI / 180);
    if (layer.flipX || layer.flipY) ctx.scale(layer.flipX ? -1 : 1, layer.flipY ? -1 : 1);
    if (layer.skewX) ctx.transform(1, 0, Math.tan(layer.skewX * Math.PI / 180), 1, 0, 0);
    if (layer.skewY) ctx.transform(1, Math.tan(layer.skewY * Math.PI / 180), 0, 1, 0, 0);
    ctx.translate(-layer.w / 2, -layer.h / 2);
    if (hasPerspective(layer.perspective) || hasWarp(layer.warp)) drawWarpedLocalContent(ctx, layer, project, images);
    else paintLocalLayerContent(ctx, layer, project, images);
  } finally { ctx.restore(); }
}

/** @description Paint exactly the project composition; selection controls are deliberately outside exported pixels.
 * @param {CanvasRenderingContext2D} ctx Native 2D context.
 * @param {object} project Layered document.
 * @param {{images?:Map|object}} options Preloaded image sources keyed by asset ID.
 * @returns {HTMLCanvasElement|OffscreenCanvas} The rendered native canvas. */
export function renderProject(ctx, project, options = {}) {
  const normalized = validateProject(project); demand(ctx?.canvas && typeof ctx.drawImage === 'function', 'A Canvas2D context is required');
  if (ctx.canvas.width !== normalized.width) ctx.canvas.width = normalized.width;
  if (ctx.canvas.height !== normalized.height) ctx.canvas.height = normalized.height;
  ctx.save();
  try {
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.filter = 'none';ctx.shadowColor='transparent';ctx.shadowBlur=0;ctx.shadowOffsetX=0;ctx.shadowOffsetY=0;
    ctx.clearRect(0, 0, normalized.width, normalized.height);
    ctx.fillStyle = normalized.background; ctx.fillRect(0, 0, normalized.width, normalized.height);
    paintStack(ctx, normalized, options.images);
  } finally { ctx.restore(); }
  return ctx.canvas;
}

function canvasFor(width, height, factory) {
  const canvas = factory ? factory(width, height) : globalThis.document?.createElement('canvas');
  demand(canvas, 'Native canvas export is unavailable'); canvas.width = width; canvas.height = height; return canvas;
}

function toBlob(canvas, type, quality) {
  if (typeof canvas.convertToBlob === 'function') return canvas.convertToBlob({ type, quality });
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Image export failed')), type, quality));
}

/** @description Resolve bounded integer export dimensions from scale or explicit width/height while preserving aspect ratio.
 * @param {{width:number,height:number}} project Validated project with native canvas size.
 * @param {{scale?:number,width?:number,height?:number}} [options] Output size overrides.
 * @returns {{width:number,height:number}} Clamped positive integer output dimensions within project limits. */
export function resolveExportDimensions(project, options = {}) {
  const baseW = project.width, baseH = project.height;
  let width, height;
  if (options.width !== undefined || options.height !== undefined) {
    if (options.width !== undefined) {
      demand(Number.isSafeInteger(options.width) && options.width >= 1 && options.width <= LIMITS.dimension, 'Export width must be an integer between 1 and 8192');
    }
    if (options.height !== undefined) {
      demand(Number.isSafeInteger(options.height) && options.height >= 1 && options.height <= LIMITS.dimension, 'Export height must be an integer between 1 and 8192');
    }
    width = options.width ?? Math.max(1, Math.min(LIMITS.dimension, Math.round(options.height * baseW / baseH)));
    height = options.height ?? Math.max(1, Math.min(LIMITS.dimension, Math.round(options.width * baseH / baseW)));
  } else {
    const scale = number(options.scale ?? 1, 0.25, 4, 'Export scale');
    width = Math.max(1, Math.round(baseW * scale));
    height = Math.max(1, Math.round(baseH * scale));
  }
  demand(width >= 1 && width <= LIMITS.dimension && height >= 1 && height <= LIMITS.dimension, 'Export dimensions must be between 1 and 8192 pixels');
  demand(width * height <= LIMITS.pixels, 'Export dimensions exceed the 32 MP pixel limit');
  return { width, height };
}

/** @description Export actual PNG/JPEG/WebP bytes from the same renderer at the requested output size and quality without modifying editable layers.
 * @param {object} project Layered project.
 * @param {{type?:string,quality?:number,scale?:number,width?:number,height?:number,images?:Map,signal?:AbortSignal,canvasFactory?:Function}} options Export settings; JPEG composites transparent areas onto white.
 * @returns {Promise<Blob>} Encoded raster file. */
export async function exportProjectImage(project, options = {}) {
  const normalized = validateProject(project), type = options.type ?? 'image/png';
  demand(['image/png', 'image/jpeg', 'image/webp'].includes(type), 'Choose PNG, JPEG or WebP export');
  const quality = number(options.quality ?? 0.92, 0.1, 1, 'Image quality');
  const out = resolveExportDimensions(normalized, options);
  options.signal?.throwIfAborted();
  const images = options.images ?? await loadProjectImages(normalized, { signal: options.signal });
  const canvas = canvasFor(normalized.width, normalized.height, options.canvasFactory), ctx = canvas.getContext('2d');
  demand(ctx, 'Native Canvas2D is unavailable'); renderProject(ctx, normalized, { images });
  let target = canvas, targetCtx = ctx;
  if (out.width !== normalized.width || out.height !== normalized.height) {
    target = canvasFor(out.width, out.height, options.canvasFactory);
    targetCtx = target.getContext('2d'); demand(targetCtx, 'Native Canvas2D is unavailable');
    targetCtx.imageSmoothingEnabled = true; targetCtx.imageSmoothingQuality = 'high';
    targetCtx.drawImage(canvas, 0, 0, out.width, out.height);
  }
  if (type === 'image/jpeg') {
    targetCtx.save(); targetCtx.globalCompositeOperation = 'destination-over';
    targetCtx.fillStyle = '#ffffff'; targetCtx.fillRect(0, 0, target.width, target.height); targetCtx.restore();
  }
  options.signal?.throwIfAborted(); const blob = await toBlob(target, type, quality);
  demand(blob.type === type && blob.size > 0, 'The browser could not encode this format'); return blob;
}

/** @description Export a single-page PDF 1.4 document sized to the requested output dimensions and JPEG quality.
 * @param {object} project Layered project.
 * @param {{quality?:number,scale?:number,width?:number,height?:number,images?:Map,signal?:AbortSignal,canvasFactory?:Function}} options Export settings.
 * @returns {Promise<Blob>} Valid PDF 1.4 blob. */
export async function exportProjectPdf(project, options = {}) {
  const normalized = validateProject(project);
  const out = resolveExportDimensions(normalized, options);
  const jpegBlob = await exportProjectImage(normalized, { ...options, type: 'image/jpeg' });
  const jpegBytes = new Uint8Array(await jpegBlob.arrayBuffer());
  const pdfBytes = buildPdfFromJpeg(jpegBytes, out.width, out.height, normalized.name);
  return new Blob([pdfBytes], { type: 'application/pdf' });
}

function cropRgbaBounds(rgba, width, height) {
  let minX = width, minY = height, maxX = -1, maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (rgba[(y * width + x) * 4 + 3] > 0) {
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX) return { x: 0, y: 0, width: 1, height: 1, rgba: new Uint8ClampedArray(4) };
  const bw = maxX - minX + 1, bh = maxY - minY + 1, out = new Uint8ClampedArray(bw * bh * 4);
  for (let y = 0; y < bh; y++) {
    const srcStart = ((minY + y) * width + minX) * 4;
    out.set(rgba.subarray(srcStart, srcStart + bw * 4), y * bw * 4);
  }
  return { x: minX, y: minY, width: bw, height: bh, rgba: out };
}

function rasterizeCanvasRgba(doc, out, images, factory) {
  const canvas = canvasFor(doc.width, doc.height, factory), ctx = canvas.getContext('2d');
  demand(ctx, 'Native Canvas2D is unavailable'); renderProject(ctx, doc, { images });
  let target = canvas, targetCtx = ctx;
  if (out.width !== doc.width || out.height !== doc.height) {
    target = canvasFor(out.width, out.height, factory);
    targetCtx = target.getContext('2d'); demand(targetCtx, 'Native Canvas2D is unavailable');
    targetCtx.imageSmoothingEnabled = true; targetCtx.imageSmoothingQuality = 'high';
    targetCtx.drawImage(canvas, 0, 0, out.width, out.height);
  }
  return targetCtx.getImageData(0, 0, out.width, out.height).data;
}

/** @description Export a layered 8-bit RGB Photoshop PSD v1 file readable by psd-reader.mjs and Adobe Photoshop.
 * @param {object} project Layered project.
 * @param {{scale?:number,width?:number,height?:number,images?:Map,signal?:AbortSignal,canvasFactory?:Function}} options Export settings (max 2048 px / 4 MP).
 * @returns {Promise<Blob>} Valid PSD v1 blob. */
export async function exportProjectPsd(project, options = {}) {
  const normalized = validateProject(project);
  const out = resolveExportDimensions(normalized, options);
  demand(out.width <= PSD_EXPORT_MAX_DIM && out.height <= PSD_EXPORT_MAX_DIM && out.width * out.height <= PSD_EXPORT_MAX_PIXELS,
    'PSD export is limited to 2048 px on each side (4 MP). Reduce the export size and try again.');
  options.signal?.throwIfAborted();
  const images = options.images ?? await loadProjectImages(normalized, { signal: options.signal });
  const mergedRgba = rasterizeCanvasRgba(normalized, out, images, options.canvasFactory);
  const childIds = new Set();
  for (const l of normalized.layers) if (l.type === 'group') for (const cid of l.children) childIds.add(cid);
  const psdLayers = [];
  for (const layer of normalized.layers) {
    if (childIds.has(layer.id) || layer.type === 'adjustment') continue;
    const sub = layer.type === 'group'
      ? [layer, ...normalized.layers.filter(item => layer.children.includes(item.id))]
      : [layer];
    const cleanRoot = { ...layer, opacity: 1, visible: true, blendMode: 'normal' };
    const singleDoc = { ...normalized, background: 'transparent', layers: [cleanRoot, ...sub.slice(1)] };
    const rgba = rasterizeCanvasRgba(singleDoc, out, images, options.canvasFactory);
    const box = cropRgbaBounds(rgba, out.width, out.height);
    psdLayers.push({
      name: layer.name, ...box, opacity: layer.opacity,
      visible: layer.visible, locked: layer.locked, blendMode: layer.blendMode ?? 'normal',
    });
  }
  options.signal?.throwIfAborted();
  const psdBytes = buildPsdFromLayers(out.width, out.height, mergedRgba, psdLayers);
  return new Blob([psdBytes], { type: 'image/vnd.adobe.photoshop' });
}
