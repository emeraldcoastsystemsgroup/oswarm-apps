import { demand } from './model-validation.mjs';

/** @description Find the immediate parent group of a layer.
 * @param {object} project Validated document.
 * @param {string} id Layer ID.
 * @returns {object|undefined} Parent group. */
export function parentGroup(project, id) { return project.layers.find(layer => layer.type === 'group' && layer.children.includes(id)); }

/** @description Transform a child's geometry through a parent's uniform scale and rotation.
 * @param {object} layer Child geometry in group-local coordinates.
 * @param {object} group Parent geometry in its own parent coordinates.
 * @returns {object} Child geometry in parent coordinates. */
export function throughGroup(layer, group) {
  const scale = group.w / group.baseWidth, angle = group.rotation * Math.PI / 180;
  const fgx = group.flipX ? -1 : 1, fgy = group.flipY ? -1 : 1;
  const dx = (layer.x + layer.w / 2 - group.baseWidth / 2) * scale * fgx;
  const dy = (layer.y + layer.h / 2 - group.baseHeight / 2) * scale * fgy;
  const w = layer.w * scale, h = layer.h * scale;
  const flipX = fgx * (layer.flipX ? -1 : 1) < 0, flipY = fgy * (layer.flipY ? -1 : 1) < 0;
  const next = { ...layer, x: group.x + group.w / 2 + dx * Math.cos(angle) - dy * Math.sin(angle) - w / 2,
    y: group.y + group.h / 2 + dx * Math.sin(angle) + dy * Math.cos(angle) - h / 2,
    w, h, rotation: group.rotation + fgx * fgy * layer.rotation,
    ...(layer.strokeWidth===undefined?{}:{strokeWidth:layer.strokeWidth*scale}),...(layer.fontSize===undefined?{}:{fontSize:layer.fontSize*scale}),...(layer.letterSpacing===undefined?{}:{letterSpacing:layer.letterSpacing*scale}),...(layer.radius===undefined?{}:{radius:layer.radius*scale}),...(layer.dash===undefined?{}:{dash:layer.dash.map(value=>value*scale)}),...(layer.blur===undefined?{}:{blur:layer.blur*scale}),
    ...(layer.shadow?{shadow:{...layer.shadow,blur:layer.shadow.blur*scale,offsetX:scale*(fgx*layer.shadow.offsetX*Math.cos(angle)-fgy*layer.shadow.offsetY*Math.sin(angle)),offsetY:scale*(fgx*layer.shadow.offsetX*Math.sin(angle)+fgy*layer.shadow.offsetY*Math.cos(angle))}}:{}),
    ...(layer.glow ? { glow: { ...layer.glow, blur: layer.glow.blur * scale } } : {}) };
  if (layer.type !== 'adjustment') {
    if (flipX) next.flipX = true; else delete next.flipX;
    if (flipY) next.flipY = true; else delete next.flipY;
  }
  return next;
}

/** @description Resolve stable child geometry for overlays, hit testing and source-pixel selections.
 * @param {object} project Validated document.
 * @param {object|string} value Layer or ID.
 * @returns {object} World geometry with ancestor visibility and locks. */
export function worldLayer(project, value) {
  let layer = typeof value === 'string' ? project.layers.find(item => item.id === value) : value;
  demand(layer, 'Layer does not exist'); let parent = parentGroup(project, layer.id), depth = 0;
  while (parent) {
    demand(++depth <= 4, 'Groups are nested too deeply');
    layer = { ...throughGroup(layer, parent), visible: layer.visible && parent.visible,
      locked: layer.locked || parent.locked };
    parent = parentGroup(project, parent.id);
  }
  return layer;
}

function curveExtrema(a, b, c, d) {
  const result = [a, d], times = new Set();
  for (const axis of ['x', 'y']) {
    const A = -a[axis] + 3 * b[axis] - 3 * c[axis] + d[axis];
    const B = 2 * (a[axis] - 2 * b[axis] + c[axis]), C = b[axis] - a[axis];
    if (Math.abs(A) < 1e-12) { if (Math.abs(B) > 1e-12) times.add(-C / B); }
    else { const discriminant = B * B - 4 * A * C; if (discriminant >= 0) { const root = Math.sqrt(discriminant); times.add((-B + root) / (2 * A)); times.add((-B - root) / (2 * A)); } }
  }
  for (const t of times) if (t > 0 && t < 1) {
    const u = 1 - t; result.push({ x: u ** 3 * a.x + 3 * u * u * t * b.x + 3 * u * t * t * c.x + t ** 3 * d.x,
      y: u ** 3 * a.y + 3 * u * u * t * b.y + 3 * u * t * t * c.y + t ** 3 * d.y });
  }
  return result;
}

function curveBounds(layer) {
  const angle = layer.rotation * Math.PI / 180, fx = layer.flipX ? -1 : 1, fy = layer.flipY ? -1 : 1;
  const mapped = (x, y) => {
    const dx = (x * layer.w - layer.w / 2) * fx, dy = (y * layer.h - layer.h / 2) * fy;
    return { x: layer.x + layer.w / 2 + dx * Math.cos(angle) - dy * Math.sin(angle),
      y: layer.y + layer.h / 2 + dx * Math.sin(angle) + dy * Math.cos(angle) };
  };
  return layer.contours.flatMap(contour => contour.nodes.flatMap((a, index) => {
    if (!contour.closed && index === contour.nodes.length - 1) return [];
    const d = contour.nodes[(index + 1) % contour.nodes.length];
    return curveExtrema(mapped(a.x, a.y), mapped(a.x + a.out.x, a.y + a.out.y), mapped(d.x + d.in.x, d.y + d.in.y), mapped(d.x, d.y));
  }));
}

/** @description Bound rotated paint geometry plus its stroke for a new group frame.
 * @param {object[]} layers Sibling paint layers.
 * @returns {object} Integer group frame preserving their positions. */
export function groupFrame(layers) {
  const corners = layers.filter(layer => layer.type !== 'adjustment').flatMap(layer => {
    const effectBounds = points => {
      let next = !layer.shadow ? points : points.flatMap(point => [point,
        { x: point.x + layer.shadow.offsetX - 3 * layer.shadow.blur, y: point.y + layer.shadow.offsetY - 3 * layer.shadow.blur },
        { x: point.x + layer.shadow.offsetX + 3 * layer.shadow.blur, y: point.y + layer.shadow.offsetY + 3 * layer.shadow.blur }]);
      if (layer.glow) {
        const g = 3 * layer.glow.blur;
        next = next.flatMap(point => [point, { x: point.x - g, y: point.y - g }, { x: point.x + g, y: point.y + g }]);
      }
      return next;
    };
    if (layer.type === 'path') {
      const padding = (layer.strokeWidth ?? 0) * (layer.join === 'miter' ? 5 : .5);
      return effectBounds(curveBounds(layer).flatMap(point => [{ x: point.x - padding, y: point.y - padding }, { x: point.x + padding, y: point.y + padding }]));
    }
    const angle = layer.rotation * Math.PI / 180, padding = (layer.strokeWidth ?? 0) / 2 + (layer.blur ?? 0) * 3;
    return effectBounds([[-padding, -padding], [layer.w + padding, -padding], [layer.w + padding, layer.h + padding], [-padding, layer.h + padding]].map(([x, y]) => ({
      x: layer.x + layer.w / 2 + (x - layer.w / 2) * Math.cos(angle) - (y - layer.h / 2) * Math.sin(angle),
      y: layer.y + layer.h / 2 + (x - layer.w / 2) * Math.sin(angle) + (y - layer.h / 2) * Math.cos(angle) })));
  });
  const bounds = corners.reduce((box, point) => ({ left: Math.min(box.left, point.x), top: Math.min(box.top, point.y), right: Math.max(box.right, point.x), bottom: Math.max(box.bottom, point.y) }), { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity });
  const x = Math.floor(bounds.left), y = Math.floor(bounds.top);
  return { x, y, w: Math.max(1, Math.ceil(bounds.right) - x), h: Math.max(1, Math.ceil(bounds.bottom) - y) };
}

const RULER_STEPS = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000];
const MAX_GUIDES_PER_AXIS = 64;

/** @description Pick readable canvas-pixel major and minor ruler tick steps for the display scale.
 * @param {number} scale CSS pixels per canvas pixel.
 * @returns {{ major: number, minor: number }} Major and minor tick intervals in canvas pixels. */
export function rulerTickStep(scale) {
  const safe = Number.isFinite(scale) && scale > 0 ? scale : 1;
  const major = RULER_STEPS.find(step => step >= 64 / safe) ?? 2000;
  return { major, minor: major >= 10 ? major / 5 : Math.max(1, major / 2) };
}

/** @description Insert a bounded, rounded, deduplicated guide coordinate on one canvas axis.
 * @param {number[]} list Existing guide coordinates.
 * @param {number} position Proposed canvas coordinate.
 * @param {number} max Canvas extent along this axis.
 * @returns {number[]} Sorted deduplicated coordinates. */
export function addGuidePosition(list, position, max) {
  if (!Number.isFinite(position) || !Number.isFinite(max) || max <= 0) return [...(list ?? [])];
  const rounded = Math.round(position);
  if (rounded < 0 || rounded > max) return [...(list ?? [])];
  const unique = Array.from(new Set([...(list ?? []).filter(Number.isFinite), rounded])).sort((a, b) => a - b);
  return unique.length > MAX_GUIDES_PER_AXIS ? unique.slice(0, MAX_GUIDES_PER_AXIS) : unique;
}

/** @description Remove a guide coordinate from one axis list.
 * @param {number[]} list Existing guide coordinates.
 * @param {number} position Guide coordinate to remove.
 * @returns {number[]} Updated guide list. */
export function removeGuidePosition(list, position) {
  return (list ?? []).filter(value => value !== position);
}

/** @description Find the closest user guide under a canvas point within the hit threshold.
 * @param {{ x: number[], y: number[] }} guides User guides.
 * @param {{ x: number, y: number }} at Canvas coordinate.
 * @param {number} threshold Max distance in canvas pixels.
 * @returns {{ axis: 'x'|'y', position: number }|null} Closest guide or null. */
export function nearestGuide(guides, at, threshold = 6) {
  let best = null, distance = threshold + 1e-6;
  for (const axis of ['x', 'y']) {
    for (const pos of guides?.[axis] ?? []) {
      const delta = Math.abs(at[axis] - pos);
      if (delta < distance) { distance = delta; best = { axis, position: pos }; }
    }
  }
  return best;
}

function guideSnapTargets(project, excludeIds, guides, smartGuides) {
  const x = (guides?.x ?? []).filter(Number.isFinite).map(pos => ({ pos, kind: 'user', span: [0, project.height] }));
  const y = (guides?.y ?? []).filter(Number.isFinite).map(pos => ({ pos, kind: 'user', span: [0, project.width] }));
  if (!smartGuides) return { x, y };
  for (const pos of [0, project.width / 2, project.width]) x.push({ pos, kind: 'smart', span: [0, project.height] });
  for (const pos of [0, project.height / 2, project.height]) y.push({ pos, kind: 'smart', span: [0, project.width] });
  for (const other of project.layers) {
    if (excludeIds.has(other.id) || other.visible === false || other.type === 'adjustment' || parentGroup(project, other.id)) continue;
    for (const pos of [other.x, other.x + other.w / 2, other.x + other.w]) x.push({ pos, kind: 'smart', span: [other.y, other.y + other.h] });
    for (const pos of [other.y, other.y + other.h / 2, other.y + other.h]) y.push({ pos, kind: 'smart', span: [other.x, other.x + other.w] });
  }
  return { x, y };
}

function bestAxisSnap(edges, targets, threshold) {
  let best = null, bestDistance = threshold + 1e-6;
  for (const edge of edges) {
    for (const target of targets) {
      const distance = Math.abs(target.pos - edge);
      const closer = distance < bestDistance - 1e-6;
      const preferUser = Math.abs(distance - bestDistance) <= 1e-6 && target.kind === 'user' && best?.kind !== 'user';
      if (distance <= threshold + 1e-6 && (closer || preferUser)) {
        bestDistance = distance;
        best = { delta: target.pos - edge, position: target.pos, kind: target.kind, span: target.span };
      }
    }
  }
  return best;
}

/** @description Snap a moving root layer (or multi-layer bounding box) to user guides, canvas edges/centers and visible sibling layers.
 * @param {object} project Current validated project.
 * @param {string|string[]} layerId Moving layer ID or array of moving layer IDs.
 * @param {{ x: number, y: number, w: number, h: number }} candidate Unsnapped bounding box.
 * @param {{ guides?: { x?: number[], y?: number[] }, smartGuides?: boolean, threshold?: number }} [options] Snap options.
 * @returns {{ x: number, y: number, activeGuides: Array<{ axis: 'x'|'y', position: number, kind: 'user'|'smart', from: number, to: number }> }} Snapped coordinates and visible alignment lines. */
export function snapLayerToGuides(project, layerId, candidate, options = {}) {
  const { guides = { x: [], y: [] }, smartGuides = true, threshold = 6 } = options;
  const excludeIds = new Set(Array.isArray(layerId) ? layerId : [layerId]);
  if (excludeIds.size === 1 && parentGroup(project, [...excludeIds][0])) {
    return { x: candidate.x, y: candidate.y, activeGuides: [] };
  }
  if (!smartGuides && !(guides?.x?.length || guides?.y?.length)) {
    return { x: candidate.x, y: candidate.y, activeGuides: [] };
  }
  const targets = guideSnapTargets(project, excludeIds, guides, smartGuides);
  const snapX = bestAxisSnap([candidate.x, candidate.x + candidate.w / 2, candidate.x + candidate.w], targets.x, threshold);
  const snapY = bestAxisSnap([candidate.y, candidate.y + candidate.h / 2, candidate.y + candidate.h], targets.y, threshold);
  const x = snapX ? candidate.x + snapX.delta : candidate.x;
  const y = snapY ? candidate.y + snapY.delta : candidate.y;
  const activeGuides = [];
  if (snapX) activeGuides.push({ axis: 'x', position: snapX.position, kind: snapX.kind,
    from: snapX.kind === 'user' ? 0 : Math.min(y, snapX.span[0]), to: snapX.kind === 'user' ? project.height : Math.max(y + candidate.h, snapX.span[1]) });
  if (snapY) activeGuides.push({ axis: 'y', position: snapY.position, kind: snapY.kind,
    from: snapY.kind === 'user' ? 0 : Math.min(x, snapY.span[0]), to: snapY.kind === 'user' ? project.width : Math.max(x + candidate.w, snapY.span[1]) });
  return { x, y, activeGuides };
}

/** @description Find all visible, unlocked, non-adjustment root layers intersecting a canvas marquee box.
 * @param {object} project Validated project.
 * @param {{ x: number, y: number, w: number, h: number }} box Normalized canvas rectangle.
 * @returns {string[]} Matching layer IDs in stack order. */
export function layersInMarquee(project, box) {
  const x1 = box.x, y1 = box.y, x2 = box.x + Math.max(0, box.w), y2 = box.y + Math.max(0, box.h);
  return project.layers.filter(layer =>
    layer.visible !== false && !layer.locked && layer.type !== 'adjustment' && !parentGroup(project, layer.id)
    && layer.x + layer.w >= x1 && layer.x <= x2 && layer.y + layer.h >= y1 && layer.y <= y2,
  ).map(layer => layer.id);
}

/** @description Compute the combined axis-aligned world bounding box across selected non-adjustment visible layers.
 * @param {object} project Validated project.
 * @param {string[]} ids Selected layer IDs.
 * @returns {{ x: number, y: number, w: number, h: number, ids: string[] }|null} Combined bounds or null. */
export function selectionBounds(project, ids) {
  const matched = [];
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const id of ids ?? []) {
    const raw = project.layers.find(item => item.id === id);
    if (!raw || raw.type === 'adjustment') continue;
    const layer = worldLayer(project, raw);
    if (!layer.visible) continue;
    matched.push(raw.id);
    minX = Math.min(minX, layer.x); minY = Math.min(minY, layer.y);
    maxX = Math.max(maxX, layer.x + layer.w); maxY = Math.max(maxY, layer.y + layer.h);
  }
  if (!matched.length) return null;
  return { x: minX, y: minY, w: Math.max(1, maxX - minX), h: Math.max(1, maxY - minY), ids: matched };
}

/** @description Build bounded translate patches for every unlocked root non-adjustment layer in a multi-selection.
 * @param {object} project Validated project.
 * @param {string[]} ids Selected layer IDs.
 * @param {number} dx Horizontal delta in canvas pixels.
 * @param {number} dy Vertical delta in canvas pixels.
 * @returns {Array<{ id: string, patch: { x: number, y: number } }>} Layer update patches. */
export function multiMovePatches(project, ids, dx, dy) {
  const patches = [];
  for (const id of new Set(ids ?? [])) {
    const layer = project.layers.find(item => item.id === id);
    if (!layer || layer.locked || layer.type === 'adjustment' || parentGroup(project, layer.id)) continue;
    patches.push({ id: layer.id, patch: { x: layer.x + dx, y: layer.y + dy } });
  }
  return patches;
}

/** @description Build bounded resize patches scaling every unlocked root non-adjustment layer in a multi-selection around the combined top-left anchor.
 * @param {object} project Validated project.
 * @param {string[]} ids Selected layer IDs.
 * @param {{ x: number, y: number, w: number, h: number }} bounds Original combined bounding box.
 * @param {number} nextW Target combined width in canvas pixels.
 * @param {number} nextH Target combined height in canvas pixels.
 * @returns {Array<{ id: string, patch: { x: number, y: number, w: number, h: number } }>} Layer update patches. */
export function multiResizePatches(project, ids, bounds, nextW, nextH) {
  const sx = Math.max(0.05, nextW / Math.max(1, bounds.w));
  const sy = Math.max(0.05, nextH / Math.max(1, bounds.h));
  const patches = [];
  for (const id of new Set(ids ?? [])) {
    const layer = project.layers.find(item => item.id === id);
    if (!layer || layer.locked || layer.type === 'adjustment' || parentGroup(project, layer.id)) continue;
    const x = bounds.x + (layer.x - bounds.x) * sx;
    const y = bounds.y + (layer.y - bounds.y) * sy;
    const w = Math.min(32768, Math.max(1, layer.w * sx));
    const h = layer.type === 'group' ? w * layer.baseHeight / layer.baseWidth : Math.min(32768, Math.max(1, layer.h * sy));
    patches.push({ id: layer.id, patch: { x, y, w, h } });
  }
  return patches;
}
