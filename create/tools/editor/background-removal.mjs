
function colorDistSq(r1, g1, b1, r2, g2, b2) {
  const dr = r1 - r2, dg = g1 - g2, db = b1 - b2;
  return dr * dr + dg * dg + db * db;
}

function downsampleRgba(rgba, width, height, maxDim = 512) {
  const longest = Math.max(width, height);
  if (longest <= maxDim) return { data: rgba, gw: width, gh: height };
  const scale = maxDim / longest;
  const gw = Math.max(1, Math.round(width * scale));
  const gh = Math.max(1, Math.round(height * scale));
  const out = new Uint8ClampedArray(gw * gh * 4);
  for (let y = 0; y < gh; y++) {
    const sy = Math.min(height - 1, Math.floor((y + 0.5) * height / gh));
    for (let x = 0; x < gw; x++) {
      const sx = Math.min(width - 1, Math.floor((x + 0.5) * width / gw));
      const si = (sy * width + sx) * 4, di = (y * gw + x) * 4;
      out[di] = rgba[si]; out[di + 1] = rgba[si + 1]; out[di + 2] = rgba[si + 2]; out[di + 3] = rgba[si + 3];
    }
  }
  return { data: out, gw, gh };
}

function sampleBorderMedian(data, gw, gh) {
  const rs = [], gs = [], bs = [];
  const push = (x, y) => {
    const i = (y * gw + x) * 4;
    if (data[i + 3] <= 20) return;
    rs.push(data[i]); gs.push(data[i + 1]); bs.push(data[i + 2]);
  };
  for (let x = 0; x < gw; x++) { push(x, 0); if (gh > 1) push(x, gh - 1); }
  for (let y = 1; y < gh - 1; y++) { push(0, y); if (gw > 1) push(gw - 1, y); }
  if (!rs.length) return [255, 255, 255];
  const mid = arr => { arr.sort((a, b) => a - b); return arr[arr.length >> 1]; };
  return [mid(rs), mid(gs), mid(bs)];
}

function floodBackground(data, gw, gh, bg, tolerance) {
  const total = gw * gh, visited = new Uint8Array(total), queue = new Int32Array(total);
  const thr = tolerance * 2.55, thrSq = thr * thr;
  const stepThr = thr * 0.75 + 12, stepSq = stepThr * stepThr;
  let head = 0, tail = 0;
  const seed = (x, y) => {
    const idx = y * gw + x;
    if (visited[idx]) return;
    const i = idx * 4;
    if (data[i + 3] <= 20 || colorDistSq(data[i], data[i + 1], data[i + 2], bg[0], bg[1], bg[2]) <= thrSq) {
      visited[idx] = 1; queue[tail++] = idx;
    }
  };
  for (let x = 0; x < gw; x++) { seed(x, 0); if (gh > 1) seed(x, gh - 1); }
  for (let y = 1; y < gh - 1; y++) { seed(0, y); if (gw > 1) seed(gw - 1, y); }
  const dirs = [-1, 1, -gw, gw];
  while (head < tail) {
    const u = queue[head++], ux = u % gw, uy = (u - ux) / gw, ui = u * 4;
    for (let d = 0; d < 4; d++) {
      if ((d === 0 && ux === 0) || (d === 1 && ux === gw - 1) || (d === 2 && uy === 0) || (d === 3 && uy === gh - 1)) continue;
      const v = u + dirs[d];
      if (visited[v]) continue;
      const vi = v * 4;
      const match = data[vi + 3] <= 20 || (
        colorDistSq(data[vi], data[vi + 1], data[vi + 2], bg[0], bg[1], bg[2]) <= thrSq
        && colorDistSq(data[vi], data[vi + 1], data[vi + 2], data[ui], data[ui + 1], data[ui + 2]) <= stepSq
      );
      if (match) { visited[v] = 1; queue[tail++] = v; }
    }
  }
  return { bgMask: visited, bgCount: tail };
}

function foregroundComponents(bgMask, gw, gh) {
  const total = gw * gh, seen = new Uint8Array(total), queue = new Int32Array(total);
  const comps = [];
  for (let start = 0; start < total; start++) {
    if (bgMask[start] || seen[start]) continue;
    let head = 0, tail = 0;
    seen[start] = 1; queue[tail++] = start;
    while (head < tail) {
      const u = queue[head++], ux = u % gw, uy = (u - ux) / gw;
      if (ux > 0 && !bgMask[u - 1] && !seen[u - 1]) { seen[u - 1] = 1; queue[tail++] = u - 1; }
      if (ux + 1 < gw && !bgMask[u + 1] && !seen[u + 1]) { seen[u + 1] = 1; queue[tail++] = u + 1; }
      if (uy > 0 && !bgMask[u - gw] && !seen[u - gw]) { seen[u - gw] = 1; queue[tail++] = u - gw; }
      if (uy + 1 < gh && !bgMask[u + gw] && !seen[u + gw]) { seen[u + gw] = 1; queue[tail++] = u + gw; }
    }
    if (tail >= 4) comps.push(queue.slice(0, tail));
  }
  if (!comps.length) return [];
  comps.sort((a, b) => b.length - a.length);
  const minKeep = Math.max(16, Math.floor(comps[0].length * 0.01));
  return comps.filter((c, i) => i === 0 || c.length >= minKeep).slice(0, 16).map(cells => {
    const fg = new Uint8Array(total);
    for (let i = 0; i < cells.length; i++) fg[cells[i]] = 1;
    return { fg, count: cells.length };
  });
}

function traceOuterContour(fg, gw, gh) {
  const stride = gw + 1;
  const hasFg = (x, y) => x >= 0 && y >= 0 && x < gw && y < gh && fg[y * gw + x] === 1;
  // Build outgoing directed boundary edges keyed by corner vertex (y * stride + x).
  const edges = new Map();
  const addEdge = (x1, y1, x2, y2, dir) => {
    const k = y1 * stride + x1;
    let list = edges.get(k);
    if (!list) { list = []; edges.set(k, list); }
    list.push({ x: x2, y: y2, dir, used: false });
  };
  let startX = -1, startY = -1;
  for (let y = 0; y < gh; y++) {
    for (let x = 0; x < gw; x++) {
      if (!hasFg(x, y)) continue;
      if (startX === -1) { startX = x; startY = y; }
      if (!hasFg(x, y - 1)) addEdge(x, y, x + 1, y, 0);
      if (!hasFg(x + 1, y)) addEdge(x + 1, y, x + 1, y + 1, 1);
      if (!hasFg(x, y + 1)) addEdge(x + 1, y + 1, x, y + 1, 2);
      if (!hasFg(x - 1, y)) addEdge(x, y + 1, x, y, 3);
    }
  }
  const loop = [{ x: startX, y: startY }];
  let cx = startX, cy = startY, prevDir = 0;
  const maxSteps = gw * gh * 4 + 16;
  for (let step = 0; step < maxSteps; step++) {
    const list = edges.get(cy * stride + cx);
    if (!list) break;
    // Prefer rightmost turn ((prevDir + 1) % 4) to keep outer boundary simple at corner pinches.
    const order = [(prevDir + 1) & 3, prevDir, (prevDir + 3) & 3, (prevDir + 2) & 3];
    let picked = null;
    for (const d of order) {
      picked = list.find(e => !e.used && e.dir === d);
      if (picked) break;
    }
    if (!picked) break;
    picked.used = true; cx = picked.x; cy = picked.y; prevDir = picked.dir;
    if (cx === startX && cy === startY) break;
    loop.push({ x: cx, y: cy });
  }
  return loop;
}

function removeCollinear(points) {
  if (points.length <= 3) return points;
  const out = [];
  const n = points.length;
  for (let i = 0; i < n; i++) {
    const a = points[(i + n - 1) % n], b = points[i], c = points[(i + 1) % n];
    if ((b.x - a.x) * (c.y - b.y) !== (b.y - a.y) * (c.x - b.x)) out.push(b);
  }
  return out.length >= 3 ? out : points.slice(0, 3);
}

function perpDistSq(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  if (dx === 0 && dy === 0) return (p.x - a.x) ** 2 + (p.y - a.y) ** 2;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)));
  return (p.x - (a.x + t * dx)) ** 2 + (p.y - (a.y + t * dy)) ** 2;
}

function rdp(points, epsSq) {
  if (points.length <= 2) return points;
  let maxD = -1, idx = 0;
  const last = points.length - 1;
  for (let i = 1; i < last; i++) {
    const d = perpDistSq(points[i], points[0], points[last]);
    if (d > maxD) { maxD = d; idx = i; }
  }
  if (maxD <= epsSq) return [points[0], points[last]];
  const left = rdp(points.slice(0, idx + 1), epsSq);
  const right = rdp(points.slice(idx), epsSq);
  return left.slice(0, -1).concat(right);
}

function simplifyClosed(points, maxPoints = 400) {
  let reduced = removeCollinear(points);
  let eps = 0.75;
  while (reduced.length > maxPoints && eps <= 32) {
    const mid = reduced.length >> 1;
    const a = rdp(reduced.slice(0, mid + 1), eps * eps);
    const b = rdp(reduced.slice(mid).concat(reduced[0]), eps * eps);
    const merged = a.slice(0, -1).concat(b.slice(0, -1));
    if (merged.length < 3) break;
    reduced = merged;
    eps *= 1.5;
  }
  return reduced.slice(0, maxPoints);
}

function scalePoints(points, gw, gh, targetW, targetH) {
  const sx = targetW / gw, sy = targetH / gh;
  return points.map(p => ({
    x: Math.max(0, Math.min(targetW, Math.round(p.x * sx * 2) / 2)),
    y: Math.max(0, Math.min(targetH, Math.round(p.y * sy * 2) / 2)),
  }));
}

/**
 * @description Segment a foreground subject from a plain or lightly shaded border background and emit a non-destructive Create polygon mask.
 * @param {Uint8Array|Uint8ClampedArray} rgba Raw RGBA pixel buffer (length === width * height * 4).
 * @param {number} width Pixel buffer width.
 * @param {number} height Pixel buffer height.
 * @param {{ tolerance?: number, feather?: number, targetWidth?: number, targetHeight?: number }} [options] Segmentation tolerance (1..100, default 32), mask feather (0..16, default 1), and optional full source dimensions.
 * @returns {{ mask: { points: Array<{x:number,y:number}>, operations?: Array<{kind:'polygon',mode:'add',points:Array<{x:number,y:number}>}>, enabled: true, inverted: false, feather: number }, backgroundRemovedRatio: number }}
 */
export function extractSubjectMask(rgba, width, height, options = {}) {
  if (!rgba || rgba.length !== width * height * 4) throw new TypeError('RGBA pixel buffer dimensions do not match');
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 2 || height < 2 || width > 8192 || height > 8192) {
    throw new TypeError('Image dimensions must be between 2 and 8192 pixels');
  }
  const targetW = options.targetWidth === undefined ? width : Number(options.targetWidth);
  const targetH = options.targetHeight === undefined ? height : Number(options.targetHeight);
  if (!Number.isSafeInteger(targetW) || !Number.isSafeInteger(targetH) || targetW < 2 || targetH < 2 || targetW > 8192 || targetH > 8192) {
    throw new TypeError('Target dimensions must be between 2 and 8192 pixels');
  }
  const tolerance = options.tolerance === undefined ? 32 : Number(options.tolerance);
  const feather = options.feather === undefined ? 1 : Number(options.feather);
  if (!Number.isFinite(tolerance) || tolerance < 1 || tolerance > 100) throw new TypeError('Tolerance must be between 1 and 100');
  if (!Number.isFinite(feather) || feather < 0 || feather > 16) throw new TypeError('Feather must be between 0 and 16');
  const { data, gw, gh } = downsampleRgba(rgba, width, height);
  const bg = sampleBorderMedian(data, gw, gh);
  const { bgMask, bgCount } = floodBackground(data, gw, gh, bg, tolerance);
  if (bgCount === 0) throw new TypeError('Could not separate a distinct background from this image. Try raising tolerance.');
  const components = foregroundComponents(bgMask, gw, gh);
  if (!components.length) throw new TypeError('No distinct foreground subject remained after background removal. Try lowering tolerance.');
  const polygons = components.map(c => simplifyClosed(traceOuterContour(c.fg, gw, gh), 400)).filter(p => p.length >= 3);
  if (!polygons.length) throw new TypeError('Could not construct a valid subject mask.');
  const primary = scalePoints(polygons[0], gw, gh, targetW, targetH);
  const operations = polygons.slice(1).map(poly => ({ kind: 'polygon', mode: 'add', points: scalePoints(poly, gw, gh, targetW, targetH) }));
  return {
    mask: { points: primary, ...(operations.length ? { operations } : {}), enabled: true, inverted: false, feather },
    backgroundRemovedRatio: Math.round((bgCount / (gw * gh)) * 10000) / 10000,
  };
}

function floodFromSeed(data, gw, gh, sx, sy, tolerance) {
  const total = gw * gh, visited = new Uint8Array(total), queue = new Int32Array(total);
  const start = sy * gw + sx, si = start * 4;
  const sr = data[si], sg = data[si + 1], sb = data[si + 2], sa = data[si + 3];
  const transparentSeed = sa <= 20;
  const thr = tolerance * 2.55, thrSq = thr * thr;
  const stepThr = thr * 0.75 + 12, stepSq = stepThr * stepThr;
  let head = 0, tail = 0;
  visited[start] = 1; queue[tail++] = start;
  const dirs = [-1, 1, -gw, gw];
  while (head < tail) {
    const u = queue[head++], ux = u % gw, uy = (u - ux) / gw, ui = u * 4;
    for (let d = 0; d < 4; d++) {
      if ((d === 0 && ux === 0) || (d === 1 && ux === gw - 1) || (d === 2 && uy === 0) || (d === 3 && uy === gh - 1)) continue;
      const v = u + dirs[d];
      if (visited[v]) continue;
      const vi = v * 4;
      const match = transparentSeed
        ? data[vi + 3] <= 20
        : (data[vi + 3] > 20
          && colorDistSq(data[vi], data[vi + 1], data[vi + 2], sr, sg, sb) <= thrSq
          && colorDistSq(data[vi], data[vi + 1], data[vi + 2], data[ui], data[ui + 1], data[ui + 2]) <= stepSq);
      if (match) { visited[v] = 1; queue[tail++] = v; }
    }
  }
  return { mask: visited, count: tail };
}

/**
 * @description Automatic Tap Select / Magic Wand segmentation from a tapped source-pixel point.
 * @param {Uint8Array|Uint8ClampedArray} rgba Raw RGBA pixel buffer (length === width * height * 4).
 * @param {number} width Pixel buffer width.
 * @param {number} height Pixel buffer height.
 * @param {number} sourceX Tapped X coordinate in targetWidth source pixels.
 * @param {number} sourceY Tapped Y coordinate in targetHeight source pixels.
 * @param {{ tolerance?: number, targetWidth?: number, targetHeight?: number }} [options]
 * @returns {{ points: Array<{x:number,y:number}>, areaRatio: number }}
 */
export function extractRegionAtPoint(rgba, width, height, sourceX, sourceY, options = {}) {
  if (!rgba || rgba.length !== width * height * 4) throw new TypeError('RGBA pixel buffer dimensions do not match');
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 2 || height < 2 || width > 8192 || height > 8192) {
    throw new TypeError('Image dimensions must be between 2 and 8192 pixels');
  }
  const targetW = options.targetWidth === undefined ? width : Number(options.targetWidth);
  const targetH = options.targetHeight === undefined ? height : Number(options.targetHeight);
  if (!Number.isSafeInteger(targetW) || !Number.isSafeInteger(targetH) || targetW < 2 || targetH < 2 || targetW > 8192 || targetH > 8192) {
    throw new TypeError('Target dimensions must be between 2 and 8192 pixels');
  }
  if (!Number.isFinite(sourceX) || !Number.isFinite(sourceY) || sourceX < 0 || sourceY < 0 || sourceX > targetW || sourceY > targetH) {
    throw new TypeError('Tap point must be inside the image bounds');
  }
  const tolerance = options.tolerance === undefined ? 32 : Number(options.tolerance);
  if (!Number.isFinite(tolerance) || tolerance < 1 || tolerance > 100) throw new TypeError('Tolerance must be between 1 and 100');
  const { data, gw, gh } = downsampleRgba(rgba, width, height);
  const sx = Math.max(0, Math.min(gw - 1, Math.floor((sourceX / targetW) * gw)));
  const sy = Math.max(0, Math.min(gh - 1, Math.floor((sourceY / targetH) * gh)));
  const { mask, count } = floodFromSeed(data, gw, gh, sx, sy, tolerance);
  if (count < 4) throw new TypeError('Selected area is too small; try raising tolerance or tapping inside the subject.');
  const simplified = simplifyClosed(traceOuterContour(mask, gw, gh), 400);
  if (simplified.length < 3) throw new TypeError('Could not construct a valid region outline.');
  return {
    points: scalePoints(simplified, gw, gh, targetW, targetH),
    areaRatio: Math.round((count / (gw * gh)) * 10000) / 10000,
  };
}
