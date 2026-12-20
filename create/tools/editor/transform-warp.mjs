/**
 * Deterministic non-destructive layer Skew, Perspective (4-corner homography),
 * and Warp (arc, flag, bulge, wave) over RGBA pixel buffers.
 *
 * Zero external dependencies so browser Canvas2D preview/export and server
 * sharp raster export render identical transformed pixels while keeping
 * original uploaded image assets and layer geometry untouched.
 *
 */

export const WARP_STYLES = Object.freeze(['arc', 'flag', 'bulge', 'wave']);
export const PERSPECTIVE_CORNERS = Object.freeze(['tl', 'tr', 'br', 'bl']);
const ZERO = Object.freeze({ x: 0, y: 0 });
const UNIT_SRC = Object.freeze([
  Object.freeze({ x: 0, y: 0 }),
  Object.freeze({ x: 1, y: 0 }),
  Object.freeze({ x: 1, y: 1 }),
  Object.freeze({ x: 0, y: 1 }),
]);

/** Return normalized 4-corner destination coordinates [tl, tr, br, bl] for a perspective offset record. */
export function perspectiveQuad(perspective) {
  const p = perspective ?? {};
  const tl = p.tl ?? ZERO, tr = p.tr ?? ZERO, br = p.br ?? ZERO, bl = p.bl ?? ZERO;
  return [
    { x: tl.x, y: tl.y },
    { x: 1 + tr.x, y: tr.y },
    { x: 1 + br.x, y: 1 + br.y },
    { x: bl.x, y: 1 + bl.y },
  ];
}

/** True when any perspective corner offset is non-zero. */
export function hasPerspective(perspective) {
  if (!perspective) return false;
  return PERSPECTIVE_CORNERS.some(k => Math.abs(perspective[k]?.x ?? 0) > 1e-6 || Math.abs(perspective[k]?.y ?? 0) > 1e-6);
}

/** True when a warp style and non-zero bend are set. */
export function hasWarp(warp) {
  return Boolean(warp && WARP_STYLES.includes(warp.style) && Math.abs(warp.bend ?? 0) > 1e-6);
}

/** Verify that a 4-vertex quad [tl, tr, br, bl] is strictly convex with positive clockwise screen area. */
export function isValidConvexQuad(pts) {
  if (!Array.isArray(pts) || pts.length !== 4) return false;
  let area2 = 0;
  for (let i = 0; i < 4; i++) {
    const a = pts[i], b = pts[(i + 1) % 4], c = pts[(i + 2) % 4];
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (!(cross > 0.01)) return false;
    area2 += a.x * b.y - b.x * a.y;
  }
  return area2 > 0.04;
}

/** Solve an 8x8 linear system Ax = b via partial-pivoting Gaussian elimination. */
function solve8x8(a, b) {
  const n = 8;
  const m = a.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(m[r][col]) > Math.abs(m[pivot][col])) pivot = r;
    if (Math.abs(m[pivot][col]) < 1e-12) return null;
    if (pivot !== col) { const tmp = m[col]; m[col] = m[pivot]; m[pivot] = tmp; }
    const diag = m[col][col];
    for (let c = col; c <= n; c++) m[col][c] /= diag;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = m[r][col];
      for (let c = col; c <= n; c++) m[r][c] -= factor * m[col][c];
    }
  }
  return m.map(row => row[n]);
}

/** Compute exact projective homography coefficients mapping destination (u,v) -> source unit square (s,t). */
export function solveHomographyInverse(dstPts) {
  const a = [], b = [];
  for (let i = 0; i < 4; i++) {
    const u = dstPts[i].x, v = dstPts[i].y, s = UNIT_SRC[i].x, t = UNIT_SRC[i].y;
    a.push([u, v, 1, 0, 0, 0, -s * u, -s * v]); b.push(s);
    a.push([0, 0, 0, u, v, 1, -t * u, -t * v]); b.push(t);
  }
  return solve8x8(a, b);
}

/** Inverse-map normalized (u,v) under an arc, flag, bulge, or wave warp back to source (s,t). */
export function warpInverseSample(u, v, warp) {
  const b = (warp.bend ?? 0) / 100;
  if (!b) return [u, v];
  if (warp.style === 'arc') {
    const scale = 1 - 0.28 * Math.abs(b);
    const shift = 0.14 * b * (1 - 8 * (u - 0.5) * (u - 0.5));
    return [u, (v - 0.5) / scale + 0.5 + shift];
  }
  if (warp.style === 'flag') {
    const scale = 1 - 0.28 * Math.abs(b);
    return [u, (v - 0.5) / scale + 0.5 + 0.14 * b * Math.sin(u * Math.PI * 2)];
  }
  if (warp.style === 'bulge') {
    const dx = (u - 0.5) * 2, dy = (v - 0.5) * 2, r2 = dx * dx + dy * dy;
    const factor = 1 / (1 + 0.45 * b * Math.max(0, 1 - r2));
    return [0.5 + (u - 0.5) * factor, 0.5 + (v - 0.5) * factor];
  }
  if (warp.style === 'wave') {
    const scale = 1 - 0.24 * Math.abs(b);
    return [
      (u - 0.5) / scale + 0.5 + 0.12 * b * Math.sin(v * Math.PI * 2),
      (v - 0.5) / scale + 0.5 + 0.12 * b * Math.sin(u * Math.PI * 2),
    ];
  }
  return [u, v];
}

function sampleBilinear(src, width, height, sx, sy, out, idx) {
  if (sx < 0 || sy < 0 || sx > width - 1 || sy > height - 1) return;
  const x0 = Math.floor(sx), y0 = Math.floor(sy);
  const x1 = Math.min(width - 1, x0 + 1), y1 = Math.min(height - 1, y0 + 1);
  const fx = sx - x0, fy = sy - y0;
  const w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy), w01 = (1 - fx) * fy, w11 = fx * fy;
  const i00 = (y0 * width + x0) * 4, i10 = (y0 * width + x1) * 4;
  const i01 = (y1 * width + x0) * 4, i11 = (y1 * width + x1) * 4;
  for (let c = 0; c < 4; c++) {
    out[idx + c] = Math.round(src[i00 + c] * w00 + src[i10 + c] * w10 + src[i01 + c] * w01 + src[i11 + c] * w11);
  }
}

/** @description Apply perspective 4-corner homography and/or arc/flag/bulge/wave warp to an RGBA pixel buffer.
 * @param {Uint8ClampedArray|Uint8Array} data Input RGBA pixels (not mutated).
 * @param {number} width Buffer width in pixels.
 * @param {number} height Buffer height in pixels.
 * @param {{perspective?:object|null,warp?:object|null}} options Active perspective and/or warp config.
 * @returns {Uint8ClampedArray} Transformed RGBA pixel buffer of identical dimensions. */
export function applyLayerTransformWarp(data, width, height, options = {}) {
  const usePersp = hasPerspective(options.perspective), useWarp = hasWarp(options.warp);
  if (!usePersp && !useWarp) return new Uint8ClampedArray(data);
  const h = usePersp ? solveHomographyInverse(perspectiveQuad(options.perspective)) : null;
  const out = new Uint8ClampedArray(width * height * 4);
  const invW = width > 1 ? 1 / (width - 1) : 1, invH = height > 1 ? 1 / (height - 1) : 1;
  for (let y = 0; y < height; y++) {
    const v = y * invH;
    for (let x = 0; x < width; x++) {
      let s = x * invW, t = v;
      if (h) {
        const denom = h[6] * s + h[7] * t + 1;
        if (Math.abs(denom) < 1e-9) continue;
        const ns = (h[0] * s + h[1] * t + h[2]) / denom;
        const nt = (h[3] * s + h[4] * t + h[5]) / denom;
        s = ns; t = nt;
      }
      if (useWarp) [s, t] = warpInverseSample(s, t, options.warp);
      if (s < 0 || s > 1 || t < 0 || t > 1) continue;
      sampleBilinear(data, width, height, s * (width - 1), t * (height - 1), out, (y * width + x) * 4);
    }
  }
  return out;
}
