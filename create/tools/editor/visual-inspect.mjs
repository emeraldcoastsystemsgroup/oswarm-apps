
const clampByte = (v) => Math.max(0, Math.min(255, Math.round(v)));
const toHexByte = (v) => clampByte(v).toString(16).padStart(2, '0');
export const rgbToHex = (r, g, b) => `#${toHexByte(r)}${toHexByte(g)}${toHexByte(b)}`;

/** @description Parse a hex color string (#rgb, #rgba, #rrggbb, #rrggbbaa) to RGBA components.
 * @param {string} raw Hex color or 'transparent'.
 * @returns {{ r: number, g: number, b: number, a: number }} Parsed color. */
export function parseHexRgb(raw) {
  if (!raw || raw === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
  const s = String(raw).trim().replace(/^#/, '');
  if (s.length === 3 || s.length === 4) {
    const [r, g, b, a] = [...s].map((c) => parseInt(c + c, 16));
    return { r, g, b, a: s.length === 4 ? a / 255 : 1 };
  }
  if (s.length === 6 || s.length === 8) {
    return {
      r: parseInt(s.slice(0, 2), 16),
      g: parseInt(s.slice(2, 4), 16),
      b: parseInt(s.slice(4, 6), 16),
      a: s.length === 8 ? parseInt(s.slice(6, 8), 16) / 255 : 1,
    };
  }
  return { r: 17, g: 24, b: 39, a: 1 };
}

/** @description W3C WCAG 2.1 relative luminance for 8-bit sRGB channels.
 * @param {number} r Red 0..255.
 * @param {number} g Green 0..255.
 * @param {number} b Blue 0..255.
 * @returns {number} Relative luminance in 0..1. */
export function relativeLuminance(r, g, b) {
  const lin = (c) => {
    const s = Math.max(0, Math.min(255, c)) / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** @description W3C WCAG 2.1 contrast ratio between two relative luminances (1..21).
 * @param {number} lumA Luminance A (0..1).
 * @param {number} lumB Luminance B (0..1).
 * @returns {number} Contrast ratio >= 1. */
export function contrastRatio(lumA, lumB) {
  const hi = Math.max(lumA, lumB), lo = Math.min(lumA, lumB);
  return (hi + 0.05) / (lo + 0.05);
}

function compositeOverWhite(r, g, b, alphaByte) {
  const a = alphaByte / 255;
  return { r: r * a + 255 * (1 - a), g: g * a + 255 * (1 - a), b: b * a + 255 * (1 - a) };
}

function blendForeground(fg, bg, opacity) {
  const a = Math.max(0, Math.min(1, fg.a * opacity));
  return { r: fg.r * a + bg.r * (1 - a), g: fg.g * a + bg.g * (1 - a), b: fg.b * a + bg.b * (1 - a) };
}

/** @description Sample actual rendered backdrop pixels under a bounding box and measure WCAG contrast.
 * @param {Uint8Array|Uint8ClampedArray} rgba Rendered backdrop RGBA buffer.
 * @param {number} width Buffer width.
 * @param {number} height Buffer height.
 * @param {{ x: number, y: number, w: number, h: number }} rect Box in rendered pixels.
 * @param {{ r: number, g: number, b: number, a: number }} fgRgb Foreground text color.
 * @param {number} opacity Layer opacity 0..1.
 * @returns {{ backdropHex: string, meanContrast: number, worstDecileContrast: number, luminanceStdDev: number, sampleCount: number }} */
export function measureRegionContrast(rgba, width, height, rect, fgRgb, opacity = 1) {
  const x0 = Math.max(0, Math.min(width - 1, Math.floor(rect.x)));
  const y0 = Math.max(0, Math.min(height - 1, Math.floor(rect.y)));
  const x1 = Math.max(x0 + 1, Math.min(width, Math.ceil(rect.x + rect.w)));
  const y1 = Math.max(y0 + 1, Math.min(height, Math.ceil(rect.y + rect.h)));
  const stepX = Math.max(1, Math.floor((x1 - x0) / 48));
  const stepY = Math.max(1, Math.floor((y1 - y0) / 48));
  let sumR = 0, sumG = 0, sumB = 0, sumLum = 0, sumLumSq = 0;
  const contrasts = [];
  for (let y = y0; y < y1; y += stepY) {
    for (let x = x0; x < x1; x += stepX) {
      const i = (y * width + x) * 4;
      const bg = compositeOverWhite(rgba[i], rgba[i + 1], rgba[i + 2], rgba[i + 3]);
      const effFg = blendForeground(fgRgb, bg, opacity);
      const bgLum = relativeLuminance(bg.r, bg.g, bg.b);
      const fgLum = relativeLuminance(effFg.r, effFg.g, effFg.b);
      sumR += bg.r; sumG += bg.g; sumB += bg.b;
      sumLum += bgLum; sumLumSq += bgLum * bgLum;
      contrasts.push(contrastRatio(fgLum, bgLum));
    }
  }
  const n = Math.max(1, contrasts.length);
  contrasts.sort((a, b) => a - b);
  const avgR = sumR / n, avgG = sumG / n, avgB = sumB / n;
  const meanLum = sumLum / n;
  const variance = Math.max(0, sumLumSq / n - meanLum * meanLum);
  const avgFg = blendForeground(fgRgb, { r: avgR, g: avgG, b: avgB }, opacity);
  const meanContrast = contrastRatio(relativeLuminance(avgFg.r, avgFg.g, avgFg.b), relativeLuminance(avgR, avgG, avgB));
  const p10 = contrasts[Math.floor((n - 1) * 0.1)] ?? meanContrast;
  return {
    backdropHex: rgbToHex(avgR, avgG, avgB),
    meanContrast: Math.round(meanContrast * 100) / 100,
    worstDecileContrast: Math.round(p10 * 100) / 100,
    luminanceStdDev: Math.round(Math.sqrt(variance) * 1000) / 1000,
    sampleCount: n,
  };
}

function protectiveEffectContrast(layer, fgRgb) {
  const fgLum = relativeLuminance(fgRgb.r, fgRgb.g, fgRgb.b);
  let haloContrast = 1;
  if (layer.stroke && Number(layer.strokeWidth) >= 1.5) {
    const s = parseHexRgb(layer.stroke);
    haloContrast = Math.max(haloContrast, contrastRatio(fgLum, relativeLuminance(s.r, s.g, s.b)));
  }
  if (layer.shadow && Number(layer.shadow.opacity) >= 0.45) {
    const sh = parseHexRgb(layer.shadow.color);
    const shC = contrastRatio(fgLum, relativeLuminance(sh.r, sh.g, sh.b));
    haloContrast = Math.max(haloContrast, 1 + (shC - 1) * Math.min(1, Number(layer.shadow.opacity)));
  }
  return Math.round(haloContrast * 100) / 100;
}

/** @description Evaluate one text layer's real pixel legibility over its rendered backdrop.
 * @param {object} layer Text layer in canvas coordinates.
 * @param {object} doc Project document.
 * @param {Uint8Array|Uint8ClampedArray} backdropRgba Rendered layers beneath this text layer.
 * @param {number} renderW Rendered width.
 * @param {number} renderH Rendered height.
 * @returns {object} Measured WCAG contrast and readability assessment. */
export function evaluateTextReadability(layer, doc, backdropRgba, renderW, renderH) {
  const sx = renderW / Math.max(1, Number(doc.width));
  const sy = renderH / Math.max(1, Number(doc.height));
  const fgRgb = parseHexRgb(layer.fill ?? '#111827');
  const opacity = Number(layer.opacity ?? 1);
  const rect = { x: Number(layer.x) * sx, y: Number(layer.y) * sy, w: Math.max(1, Number(layer.w) * sx), h: Math.max(1, Number(layer.h) * sy) };
  const measured = measureRegionContrast(backdropRgba, renderW, renderH, rect, fgRgb, opacity);
  const fontSize = Number(layer.fontSize ?? 32), fontWeight = Number(layer.fontWeight ?? 400);
  const isLarge = fontSize >= 24 || (fontSize >= 19 && fontWeight >= 700);
  const requiredAA = isLarge ? 3.0 : 4.5;
  const requiredAAA = isLarge ? 4.5 : 7.0;
  const haloContrast = protectiveEffectContrast(layer, fgRgb);
  const hasStrokeOrShadow = haloContrast >= requiredAA;
  const effectiveContrast = hasStrokeOrShadow
    ? Math.max(measured.worstDecileContrast, Math.min(haloContrast, measured.meanContrast + 2.5))
    : measured.worstDecileContrast;
  const wcagAA = effectiveContrast >= requiredAA && measured.meanContrast >= (hasStrokeOrShadow ? 1.5 : requiredAA);
  const wcagAAA = effectiveContrast >= requiredAAA && measured.meanContrast >= requiredAAA;
  const clippedOutsideCanvas = Number(layer.x) < -2 || Number(layer.y) < -2
    || Number(layer.x) + Number(layer.w) > Number(doc.width) + 2
    || Number(layer.y) + Number(layer.h) > Number(doc.height) + 2;
  const readable = wcagAA && !clippedOutsideCanvas && opacity >= 0.35;
  const advice = buildTextAdvice({ readable, clippedOutsideCanvas, opacity, measured, requiredAA });
  return {
    layerId: String(layer.id), name: String(layer.name ?? 'Text'),
    text: String(layer.text ?? '').slice(0, 160), fontSize, fontWeight, isLargeText: isLarge,
    foregroundHex: rgbToHex(fgRgb.r, fgRgb.g, fgRgb.b), backdropHex: measured.backdropHex,
    contrastRatio: measured.meanContrast, worstDecileContrast: measured.worstDecileContrast,
    backdropBusyness: measured.luminanceStdDev, requiredAA, requiredAAA,
    wcagAA, wcagAAA, hasStrokeOrShadow, clippedOutsideCanvas, readable, advice,
  };
}

function buildTextAdvice({ readable, clippedOutsideCanvas, opacity, measured, requiredAA }) {
  if (clippedOutsideCanvas) return 'Text bounding box extends outside the canvas — move or shrink it inside canvas bounds.';
  if (opacity < 0.35) return 'Text opacity is very low — raise opacity for clear reading.';
  if (!readable) {
    return `Contrast ${measured.meanContrast}:1 (worst area ${measured.worstDecileContrast}:1) is below WCAG AA ${requiredAA}:1 — use a higher-contrast text colour, add a dark/light scrim behind it, or apply a contrasting outline/shadow.`;
  }
  if (measured.luminanceStdDev > 0.25) return 'Passes WCAG AA, though the photo behind it is busy — a subtle scrim or shadow will improve clarity further.';
  return `Readable — passes WCAG AA (${measured.meanContrast}:1 >= ${requiredAA}:1).`;
}

/** @description Compute dominant color palette, average luminance, transparency, and edge density from rendered pixels.
 * @param {Uint8Array|Uint8ClampedArray} rgba Full composite RGBA buffer.
 * @param {number} width Rendered width.
 * @param {number} height Rendered height.
 * @returns {{ dominantColors: Array<{ hex: string, sharePct: number }>, averageLuminance: number, transparentRatio: number, edgeDensity: number }} */
export function analyzeVisualComposition(rgba, width, height) {
  const buckets = new Map();
  const step = Math.max(1, Math.floor(Math.sqrt((width * height) / 16000)));
  let total = 0, transparent = 0, sumLum = 0, edges = 0;
  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      const i = (y * width + x) * 4;
      total++;
      if (rgba[i + 3] < 24) { transparent++; continue; }
      const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
      const lum = relativeLuminance(r, g, b);
      sumLum += lum;
      const key = `${(r >> 4) << 4},${(g >> 4) << 4},${(b >> 4) << 4}`;
      buckets.set(key, (buckets.get(key) || 0) + 1);
      if (x + step < width && y + step < height) {
        const right = (y * width + (x + step)) * 4;
        const down = ((y + step) * width + x) * 4;
        const dr = Math.abs(r - rgba[right]) + Math.abs(g - rgba[right + 1]) + Math.abs(b - rgba[right + 2]);
        const dd = Math.abs(r - rgba[down]) + Math.abs(g - rgba[down + 1]) + Math.abs(b - rgba[down + 2]);
        if (dr > 72 || dd > 72) edges++;
      }
    }
  }
  const opaque = Math.max(1, total - transparent);
  const dominantColors = [...buckets.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([key, count]) => {
      const [r, g, b] = key.split(',').map(Number);
      return { hex: rgbToHex(r + 8, g + 8, b + 8), sharePct: Math.round((count / opaque) * 1000) / 10 };
    });
  return {
    dominantColors,
    averageLuminance: Math.round((sumLum / opaque) * 1000) / 1000,
    transparentRatio: Math.round((transparent / Math.max(1, total)) * 1000) / 1000,
    edgeDensity: Math.round((edges / opaque) * 1000) / 1000,
  };
}

/** @description Pick the primary headline text layer and synthesize a grounded visual inspection answer.
 * @param {{ textReadability: object[], composition: object, question?: string }} input Measured findings.
 * @returns {{ headlineLayerId: string|null, headlineReadable: boolean|null, overallReadable: boolean, issues: string[], answer: string }} */
export function summarizeVisualInspection({ textReadability, composition, question = '' }) {
  const sorted = [...textReadability].sort((a, b) => {
    const aHead = /head|title/i.test(a.name) ? 1 : 0;
    const bHead = /head|title/i.test(b.name) ? 1 : 0;
    return (b.fontSize - a.fontSize) || (bHead - aHead);
  });
  const headline = sorted[0] ?? null;
  const issues = textReadability.filter((t) => !t.readable).map((t) => `${t.name} ("${t.text.slice(0, 40)}"): ${t.advice}`);
  const overallReadable = textReadability.every((t) => t.readable);
  const headlineReadable = headline ? headline.readable : null;
  let answer;
  if (!headline) {
    const topHex = composition.dominantColors[0]?.hex || 'transparent';
    answer = `No visible text layers are present on the canvas. Dominant rendered colour is ${topHex} (average luminance ${composition.averageLuminance}).`;
  } else if (headline.readable) {
    const others = issues.length ? ` However, ${issues.length} smaller text ${issues.length === 1 ? 'layer needs' : 'layers need'} stronger contrast.` : '';
    answer = `Yes — the headline "${headline.text}" is readable over the backdrop (contrast ${headline.contrastRatio}:1, worst area ${headline.worstDecileContrast}:1; passes WCAG AA ${headline.requiredAA}:1).${others}`;
  } else {
    answer = `No — the headline "${headline.text}" is not readable over the backdrop (contrast ${headline.contrastRatio}:1, worst area ${headline.worstDecileContrast}:1; fails WCAG AA ${headline.requiredAA}:1). ${headline.advice}`;
  }
  if (question && /color|colour|palette/i.test(question) && composition.dominantColors.length) {
    const swatchList = composition.dominantColors.slice(0, 3).map((c) => `${c.hex} (${c.sharePct}%)`).join(', ');
    answer += ` Dominant colours: ${swatchList}.`;
  }
  return { headlineLayerId: headline?.layerId ?? null, headlineReadable, overallReadable, issues, answer };
}
