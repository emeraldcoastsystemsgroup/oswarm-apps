/**
 * Deterministic non-destructive image retouching (Spot Heal & Clone Stamp).
 *
 * Operates in original source-image pixel space over RGBA pixel buffers with zero
 * external dependencies so browser Canvas2D preview/export and server raster export
 * render identical retouched pixels while keeping the uploaded source untouched.
 *
 */

function distToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-9) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function distToPolyline(px, py, points) {
  if (points.length === 1) return Math.hypot(px - points[0].x, py - points[0].y);
  let best = Infinity;
  for (let i = 0; i < points.length - 1; i++) {
    const d = distToSegment(px, py, points[i].x, points[i].y, points[i + 1].x, points[i + 1].y);
    if (d < best) best = d;
  }
  return best;
}

function strokeBounds(points, radius, width, height, pad) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const pt of points) {
    if (pt.x < minX) minX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y > maxY) maxY = pt.y;
  }
  const margin = Math.ceil(radius) + pad;
  return {
    x0: Math.max(0, Math.floor(minX) - margin),
    y0: Math.max(0, Math.floor(minY) - margin),
    x1: Math.min(width - 1, Math.ceil(maxX) + margin),
    y1: Math.min(height - 1, Math.ceil(maxY) + margin),
  };
}

function relaxHarmonic(mask, rBuf, gBuf, bBuf, aBuf, bw, bh, iterations = 24) {
  for (let iter = 0; iter < iterations; iter++) {
    for (let ly = 1; ly < bh - 1; ly++) {
      const row = ly * bw;
      for (let lx = 1; lx < bw - 1; lx++) {
        const li = row + lx;
        if (!mask[li]) continue;
        rBuf[li] = (rBuf[li - 1] + rBuf[li + 1] + rBuf[li - bw] + rBuf[li + bw]) * 0.25;
        gBuf[li] = (gBuf[li - 1] + gBuf[li + 1] + gBuf[li - bw] + gBuf[li + bw]) * 0.25;
        bBuf[li] = (bBuf[li - 1] + bBuf[li + 1] + bBuf[li - bw] + bBuf[li + bw]) * 0.25;
        aBuf[li] = (aBuf[li - 1] + aBuf[li + 1] + aBuf[li - bw] + aBuf[li + bw]) * 0.25;
      }
    }
  }
}

function applySpotHeal(data, width, height, stroke) {
  const radius = Math.max(1, stroke.radius), points = stroke.points;
  const ringPad = Math.max(4, Math.ceil(radius * 0.35));
  const { x0, y0, x1, y1 } = strokeBounds(points, radius, width, height, ringPad);
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
  if (bw <= 0 || bh <= 0) return;
  const mask = new Uint8Array(bw * bh), weight = new Float32Array(bw * bh);
  let sumR = 0, sumG = 0, sumB = 0, sumA = 0, ringCount = 0;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const d = distToPolyline(x + 0.5, y + 0.5, points), li = (y - y0) * bw + (x - x0);
      if (d <= radius) {
        mask[li] = 1;
        weight[li] = d <= radius * 0.8 ? 1 : Math.max(0, (radius - d) / (radius * 0.2));
      } else if (d <= radius + ringPad) {
        const gi = (y * width + x) * 4;
        if (data[gi + 3] > 0) { sumR += data[gi]; sumG += data[gi + 1]; sumB += data[gi + 2]; sumA += data[gi + 3]; ringCount++; }
      }
    }
  }
  if (!ringCount) return;
  const rBuf = new Float32Array(bw * bh), gBuf = new Float32Array(bw * bh), bBuf = new Float32Array(bw * bh), aBuf = new Float32Array(bw * bh);
  const avgR = sumR / ringCount, avgG = sumG / ringCount, avgB = sumB / ringCount, avgA = sumA / ringCount;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const li = (y - y0) * bw + (x - x0), gi = (y * width + x) * 4;
      if (mask[li]) { rBuf[li] = avgR; gBuf[li] = avgG; bBuf[li] = avgB; aBuf[li] = avgA; }
      else { rBuf[li] = data[gi]; gBuf[li] = data[gi + 1]; bBuf[li] = data[gi + 2]; aBuf[li] = data[gi + 3]; }
    }
  }
  relaxHarmonic(mask, rBuf, gBuf, bBuf, aBuf, bw, bh, 24);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const li = (y - y0) * bw + (x - x0);
      if (!mask[li]) continue;
      const gi = (y * width + x) * 4, w = weight[li], inv = 1 - w;
      data[gi] = Math.round(data[gi] * inv + rBuf[li] * w);
      data[gi + 1] = Math.round(data[gi + 1] * inv + gBuf[li] * w);
      data[gi + 2] = Math.round(data[gi + 2] * inv + bBuf[li] * w);
      data[gi + 3] = Math.round(data[gi + 3] * inv + aBuf[li] * w);
    }
  }
}

function applyCloneStamp(data, width, height, stroke) {
  const radius = Math.max(1, stroke.radius), points = stroke.points;
  const anchor = points[0], dx = stroke.source.x - anchor.x, dy = stroke.source.y - anchor.y;
  const { x0, y0, x1, y1 } = strokeBounds(points, radius, width, height, 1);
  const snapshot = new Uint8ClampedArray(data);
  const inner = radius * 0.7, feather = Math.max(1e-6, radius - inner);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const d = distToPolyline(x + 0.5, y + 0.5, points);
      if (d > radius) continue;
      const sx = Math.round(x + dx), sy = Math.round(y + dy);
      if (sx < 0 || sx >= width || sy < 0 || sy >= height) continue;
      const w = d <= inner ? 1 : Math.max(0, 1 - (d - inner) / feather), inv = 1 - w;
      const gi = (y * width + x) * 4, si = (sy * width + sx) * 4;
      data[gi] = Math.round(data[gi] * inv + snapshot[si] * w);
      data[gi + 1] = Math.round(data[gi + 1] * inv + snapshot[si + 1] * w);
      data[gi + 2] = Math.round(data[gi + 2] * inv + snapshot[si + 2] * w);
      data[gi + 3] = Math.round(data[gi + 3] * inv + snapshot[si + 3] * w);
    }
  }
}

/** @description Apply an ordered list of non-destructive spot-heal and clone-stamp strokes in-place on RGBA bytes.
 * @param {Uint8ClampedArray|Uint8Array} data Source-space RGBA pixel buffer (mutated in place).
 * @param {number} width Source image width in pixels.
 * @param {number} height Source image height in pixels.
 * @param {Array<object>} strokes Validated retouch stroke array.
 * @returns {Uint8ClampedArray|Uint8Array} The mutated RGBA buffer. */
export function applyRetouchStrokes(data, width, height, strokes) {
  if (!Array.isArray(strokes) || !strokes.length) return data;
  for (const stroke of strokes) {
    if (!stroke || !Array.isArray(stroke.points) || !stroke.points.length) continue;
    if (stroke.kind === 'heal') applySpotHeal(data, width, height, stroke);
    else if (stroke.kind === 'clone' && stroke.source) applyCloneStamp(data, width, height, stroke);
  }
  return data;
}
