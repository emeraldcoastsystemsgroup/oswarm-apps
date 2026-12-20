import { demand, identifier, objectKeys, LIMITS, validateProject, appearanceV4 } from './model-validation.mjs';
import { parentGroup, throughGroup, groupFrame, worldLayer } from './group-geometry.mjs';
export { LIMITS, IMAGE_FILTERS, COLOR_CONTROLS, BLEND_MODES, SHAPES, validateProject } from './model-validation.mjs';

const look = (label, saturation, grayscale, sepia, blur) => Object.freeze({ label, patch: Object.freeze({ saturation, grayscale, sepia, blur }) });

/** @description Named image filter looks offered by the properties panel; every patch is a valid image-layer update.
 * @returns {object} Immutable look ID to { label, patch } map. */
export const IMAGE_FILTER_LOOKS = Object.freeze({
  none: look('None', 100, 0, 0, 0),
  mono: look('Black and white', 100, 100, 0, 0),
  vintage: look('Vintage', 80, 0, 70, 0),
  vivid: look('Vivid', 170, 0, 0, 0),
  muted: look('Muted', 50, 0, 0, 0),
  soft: look('Soft focus', 100, 0, 0, 2),
});

function newId() { return globalThis.crypto?.randomUUID?.() ?? `layer-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`; }

/** @description Create a bounded empty canvas without persisting identity or ownership.
 * @param {object} options Canvas size, name and background.
 * @returns {object} Normalized v1 project. */
export function createProject(options = {}) {
  objectKeys(options, ['width', 'height', 'name', 'background'], 'New project');
  return validateProject({ version: 1, width: 1200, height: 800, background: 'transparent', ...options, layers: [], images: {} });
}

function layerIndex(project, id) {
  identifier(id); const index = project.layers.findIndex(layer => layer.id === id);
  demand(index >= 0, 'Layer does not exist'); return index;
}

function editable(layer) { demand(!layer.locked, 'Unlock this layer before editing it'); }

function indexIn(value, maximum) { demand(Number.isInteger(value) && value >= 0 && value <= maximum, 'Layer order is out of range'); return value; }

function add(project, operation) {
  objectKeys(operation, ['type', 'layer', 'index', 'images'], 'Add operation');
  demand(operation.layer && typeof operation.layer === 'object', 'Add a layer object');
  const id = operation.layer.id ?? newId(); identifier(id);
  demand(!project.layers.some(layer => layer.id === id), 'Layer IDs must be unique');
  if (operation.images) {
    objectKeys(operation.images, Object.keys(operation.images), 'New image assets');
    for (const [key, value] of Object.entries(operation.images)) {
      identifier(key); demand(!Object.hasOwn(project.images, key), 'Image asset IDs must be unique'); project.images[key] = value;
    }
  }
  project.layers.splice(indexIn(operation.index ?? project.layers.length, project.layers.length), 0, { ...operation.layer, id });
}

function update(project, operation) {
  objectKeys(operation, ['type', 'id', 'patch'], 'Update operation');
  objectKeys(operation.patch, Object.keys(operation.patch ?? {}), 'Layer patch');
  demand(!Object.hasOwn(operation.patch, 'id') && !Object.hasOwn(operation.patch, 'type'), 'Layer ID and type are immutable');
  const index = layerIndex(project, operation.id), layer = project.layers[index];
  const parent = parentGroup(project, layer.id); if (parent) editable(worldLayer(project, parent));
  if (layer.locked) demand(Object.keys(operation.patch).every(key => ['locked', 'visible', 'name'].includes(key)), 'Unlock this layer before editing it');
  project.layers[index] = { ...layer, ...operation.patch };
}

function remove(project, operation) {
  objectKeys(operation, ['type', 'id'], 'Remove operation');
  const index = layerIndex(project, operation.id), layer = project.layers[index]; editable(worldLayer(project, layer));
  const removed = new Set([layer.id]);
  for (let pass = 0; pass < 5; pass++) for (const item of project.layers) {
    if (removed.has(item.id) && item.type === 'group') for (const child of item.children) removed.add(child);
    if (item.type === 'adjustment' && removed.has(item.targetId)) removed.add(item.id);
  }
  project.layers = project.layers.filter(item => !removed.has(item.id));
  for (let pass = 0; pass < 4; pass++) {
    for (const group of project.layers.filter(item => item.type === 'group')) group.children = group.children.filter(id => !removed.has(id));
    for (const group of project.layers.filter(item => item.type === 'group' && !item.children.length)) removed.add(group.id);
    project.layers = project.layers.filter(item => !removed.has(item.id));
  }
}

function reorder(project, operation) {
  objectKeys(operation, ['type', 'id', 'index'], 'Reorder operation');
  const index = layerIndex(project, operation.id), target = indexIn(operation.index, project.layers.length - 1);
  editable(worldLayer(project, project.layers[index]));
  const parent = parentGroup(project, operation.id);
  if (parent) {
    const sibling = project.layers[target]; demand(parent.children.includes(sibling.id), 'Reorder within the group or ungroup first');
    const previous = parent.children.indexOf(operation.id), destination = parent.children.indexOf(sibling.id);
    parent.children.splice(previous, 1); parent.children.splice(destination, 0, operation.id);
  }
  const [layer] = project.layers.splice(index, 1); project.layers.splice(target, 0, layer);
}

function duplicate(project, operation) {
  objectKeys(operation, ['type', 'id', 'newId', 'offset'], 'Duplicate operation');
  const index = layerIndex(project, operation.id), layer = project.layers[index]; editable(worldLayer(project, layer));
  const id = identifier(operation.newId ?? newId()), offset = operation.offset ?? 20;
  demand(typeof offset === 'number' && Number.isFinite(offset) && Math.abs(offset) <= 32768, 'Duplicate offset is out of range');
  demand(!project.layers.some(item => item.id === id), 'Layer IDs must be unique');
  if (layer.type === 'group') {
    const members = new Set([layer.id]);
    const include = group => {
      for (const childId of group.children) {
        members.add(childId);
        const child = project.layers[layerIndex(project, childId)];
        if (child.type === 'group') include(child);
      }
    };
    include(layer);
    const sources = project.layers.filter(item => members.has(item.id));
    demand(project.layers.length + sources.length <= LIMITS.layers, 'Too many layers');
    const ids = new Map([[layer.id, id]]), taken = new Set(project.layers.map(item => item.id));
    taken.add(id);
    let serial = 0;
    for (const source of sources) {
      editable(worldLayer(project, source));
      if (source.id === layer.id) continue;
      const childId = identifier(`${id.slice(0, 96)}:${(++serial).toString(36)}`);
      demand(!taken.has(childId), 'Layer IDs must be unique');
      taken.add(childId); ids.set(source.id, childId);
    }
    const copies = sources.map(source => {
      const copy = structuredClone(source); copy.id = ids.get(source.id);
      if (copy.type === 'group') copy.children = copy.children.map(child => ids.get(child));
      if (copy.type === 'adjustment' && copy.scope === 'layer') copy.targetId = ids.get(copy.targetId);
      if (copy.sourceIds) copy.sourceIds = copy.sourceIds.map(sourceId => ids.get(sourceId) ?? sourceId);
      if (source.id === layer.id) {
        copy.name = `${layer.name.slice(0, 114)} copy`; copy.x += offset; copy.y += offset;
      }
      return copy;
    });
    const parent = parentGroup(project, layer.id);
    if (parent) parent.children.splice(parent.children.indexOf(layer.id) + 1, 0, id);
    project.layers.splice(index + 1, 0, ...copies);
    return;
  }
  const parent = parentGroup(project, layer.id); if (parent) parent.children.splice(parent.children.indexOf(layer.id) + 1, 0, id);
  project.layers.splice(index + 1, 0, { ...layer, id, name: `${layer.name.slice(0, 114)} copy`, x: layer.x + offset, y: layer.y + offset });
}

function group(project, operation) {
  objectKeys(operation, ['type', 'ids', 'id'], 'Group operation');
  demand(Array.isArray(operation.ids) && operation.ids.length >= 2, 'Choose at least two sibling layers');
  const ids = operation.ids.map(identifier), selected = ids.map(id => project.layers[layerIndex(project, id)]);
  for (const layer of selected) editable(worldLayer(project, layer));
  const parent = parentGroup(project, ids[0]);
  demand(selected.every(layer => parentGroup(project, layer.id)?.id === parent?.id), 'Group layers from the same parent');
  const siblings = parent ? parent.children : project.layers.filter(layer => !parentGroup(project, layer.id)).map(layer => layer.id);
  const positions = ids.map(id => siblings.indexOf(id)), first = Math.min(...positions), last = Math.max(...positions);
  const children = siblings.slice(first, last + 1), members = children.map(id => project.layers[layerIndex(project, id)]);
  for (const layer of members) editable(worldLayer(project, layer));
  const id = identifier(operation.id ?? newId()); demand(!project.layers.some(layer => layer.id === id), 'Layer IDs must be unique');
  const frame = groupFrame(members);
  for (const layer of members) { layer.x -= frame.x; layer.y -= frame.y; }
  const next = { id, type: 'group', name: 'Group', ...frame, baseWidth: frame.w, baseHeight: frame.h, children };
  const index = Math.max(...children.map(child => layerIndex(project, child)));
  project.layers.splice(index + 1, 0, next);
  if (parent) parent.children.splice(first, last - first + 1, id);
}

function ungroup(project, operation) {
  objectKeys(operation, ['type', 'id'], 'Ungroup operation');
  const index = layerIndex(project, operation.id), group = project.layers[index];
  demand(group.type === 'group', 'Select a group'); editable(worldLayer(project, group));
  demand(!group.shadow, 'Remove the group shadow before ungrouping to preserve isolated appearance');
  demand(!group.glow, 'Remove the group glow before ungrouping to preserve isolated appearance');
  demand(!group.blendMode, 'Set group blend mode to normal before ungrouping to preserve isolated blending');
  demand(group.opacity === 1, 'Set group opacity to 1 before ungrouping to preserve isolated blending');
  const parent = parentGroup(project, group.id);
  for (const id of group.children) {
    const childIndex = layerIndex(project, id), layer = project.layers[childIndex]; editable(layer);
    project.layers[childIndex] = { ...throughGroup(layer, group), visible: layer.visible && group.visible };
  }
  if (parent) parent.children.splice(parent.children.indexOf(group.id), 1, ...group.children);
  project.layers.splice(layerIndex(project, group.id), 1);
}

function arrange(project, operation) {
  objectKeys(operation, ['type', 'ids', 'mode'], 'Arrange operation');
  demand(Array.isArray(operation.ids) && operation.ids.length >= 2 && new Set(operation.ids).size === operation.ids.length, 'Choose at least two different layers');
  const layers = operation.ids.map(id => project.layers[layerIndex(project, id)]);
  demand(layers.every(layer => layer.type !== 'adjustment' && !parentGroup(project, layer.id)), 'Arrange root paint layers or ungroup first');
  for (const layer of layers) editable(layer);
  const modes = ['left', 'center', 'right', 'top', 'middle', 'bottom', 'distribute-x', 'distribute-y'];
  demand(modes.includes(operation.mode), 'Unsupported arrangement');
  const bounds = layers.map(layer => ({ layer, frame: groupFrame([layer]) })), total = groupFrame(layers);
  const axis = ['left', 'center', 'right', 'distribute-x'].includes(operation.mode) ? 'x' : 'y', dimension = axis === 'x' ? 'w' : 'h';
  if (operation.mode.startsWith('distribute')) {
    demand(layers.length >= 3, 'Distribution needs at least three layers');
    bounds.sort((a, b) => a.frame[axis] + a.frame[dimension] / 2 - b.frame[axis] - b.frame[dimension] / 2);
    const first = bounds[0].frame[axis] + bounds[0].frame[dimension] / 2, last = bounds.at(-1).frame[axis] + bounds.at(-1).frame[dimension] / 2;
    bounds.forEach((item, index) => { item.layer[axis] += first + (last - first) * index / (bounds.length - 1) - item.frame[axis] - item.frame[dimension] / 2; }); return;
  }
  const factor = ['center', 'middle'].includes(operation.mode) ? .5 : ['right', 'bottom'].includes(operation.mode) ? 1 : 0;
  for (const item of bounds) item.layer[axis] += total[axis] + total[dimension] * factor - item.frame[axis] - item.frame[dimension] * factor;
}

function booleanResult(project, operation) {
  objectKeys(operation, ['type', 'ids', 'result'], 'Boolean result');
  demand(Array.isArray(operation.ids) && operation.ids.length === 2 && new Set(operation.ids).size === 2, 'Choose two different paths');
  for (const id of operation.ids) {
    const layer = project.layers[layerIndex(project, id)]; editable(worldLayer(project, layer));
    demand(layer.type === 'path' && !parentGroup(project, id), 'Combine root paths or ungroup them first');
    layer.visible = false;
  }
  demand(operation.result?.type === 'path', 'Boolean result must be an editable path');
  add(project, { type: 'add', layer: { ...operation.result, sourceIds: operation.ids } });
}

function changeProject(project, operation) {
  objectKeys(operation, ['type', 'patch'], 'Canvas operation');
  objectKeys(operation.patch, ['name', 'width', 'height', 'background'], 'Canvas patch'); Object.assign(project, operation.patch);
}

/** @description Apply one deliberate edit to a new snapshot; rejected edits never mutate the input.
 * @param {object} project Existing v1 document.
 * @param {object} operation Add, update, remove, reorder, duplicate or project edit.
 * @returns {object} Normalized edited project. */
export function applyOperation(project, operation) {
  const next = validateProject(project), handlers = { add, update, remove, reorder, duplicate, group, ungroup, booleanResult, arrange, project: changeProject };
  demand(operation && Object.hasOwn(handlers, operation.type), 'Unsupported project operation');
  handlers[operation.type](next, operation);
  if (next.layers.some(layer => layer.mask != null)) next.version = Math.max(next.version, 2);
  if (next.layers.some(layer => layer.mask?.operations?.length || ['adjustment', 'group', 'path'].includes(layer.type))) next.version = Math.max(next.version, 3);
  if (next.layers.some(appearanceV4)) next.version = 4;
  return validateProject(next);
}

/** @description Save layered JSON with its asset mapping; reference mode is suitable for API persistence.
 * @param {object} project Editable project.
 * @param {object} options Validation options; assetMode reference forbids embedded data.
 * @returns {string} Normalized portable JSON, never a flattened image. */
export function serializeProject(project, options = {}) { return JSON.stringify(validateProject(project, options)); }

/** @description Reject oversized or unsupported files before admitting a portable project.
 * @param {string} source JSON project contents.
 * @param {object} options Validation options.
 * @returns {object} Normalized independent project. */
export function parseProject(source, options = {}) {
  const maximum = options.assetMode === 'reference' ? LIMITS.referenceBytes : LIMITS.portableBytes;
  demand(typeof source === 'string' && new TextEncoder().encode(source).length <= maximum, 'Project file is too large');
  return validateProject(JSON.parse(source), options);
}

export const LAYER_CLIPBOARD_FORMAT = 'oshal-create-layers/v1';

function collectClipboardSubtree(project, rootIds) {
  const chosen = new Set(rootIds);
  const topRoots = rootIds.filter(id => {
    let parent = parentGroup(project, id);
    while (parent) { if (chosen.has(parent.id)) return false; parent = parentGroup(project, parent.id); }
    return true;
  });
  const included = new Set();
  const visit = id => {
    if (included.has(id)) return;
    included.add(id);
    const layer = project.layers.find(item => item.id === id);
    if (layer?.type === 'group') for (const childId of layer.children) visit(childId);
  };
  for (const id of topRoots) visit(id);
  const layers = project.layers.filter(layer => included.has(layer.id)).map(layer => structuredClone(layer));
  return { roots: topRoots, layers };
}

/** @description Export one or more layers (including nested group descendants, masks and owned image refs) for cross-project paste.
 * @param {object} project Source project.
 * @param {string[]} ids Selected layer IDs to copy.
 * @returns {{ format: string, sourceProjectName: string, roots: string[], layers: object[], images: Record<string, object> }} Clipboard payload. */
export function exportLayerClipboard(project, ids) {
  const doc = validateProject(project, { assetMode: 'reference' });
  const validIds = Array.from(new Set((ids ?? []).filter(id => doc.layers.some(layer => layer.id === id))));
  demand(validIds.length > 0, 'Select at least one layer to copy');
  const { roots, layers } = collectClipboardSubtree(doc, validIds);
  const images = {};
  for (const layer of layers) {
    if (layer.type === 'image' && Object.hasOwn(doc.images, layer.assetId)) images[layer.assetId] = structuredClone(doc.images[layer.assetId]);
  }
  return { format: LAYER_CLIPBOARD_FORMAT, sourceProjectName: doc.name, roots, layers, images };
}

function mergeClipboardImages(targetImages, clipImages, idFactory) {
  const assetMap = new Map();
  for (const [assetId, meta] of Object.entries(clipImages ?? {})) {
    const existing = Object.hasOwn(targetImages, assetId) ? targetImages[assetId] : null;
    if (!existing) { targetImages[assetId] = structuredClone(meta); assetMap.set(assetId, assetId); continue; }
    if (existing.src === meta.src && existing.width === meta.width && existing.height === meta.height) { assetMap.set(assetId, assetId); continue; }
    const fresh = identifier(idFactory());
    targetImages[fresh] = structuredClone(meta);
    assetMap.set(assetId, fresh);
  }
  return assetMap;
}

/** @description Paste copied layers into a target project with fresh IDs, preserved masks/effects/groups and shared owned image references.
 * @param {object} targetProject Destination project.
 * @param {object} payload Clipboard payload produced by exportLayerClipboard.
 * @param {{ offset?: number, idFactory?: () => string }} [options] Optional root coordinate offset and ID factory.
 * @returns {{ project: object, pastedRootIds: string[], pastedIds: string[] }} Updated validated project and new IDs. */
export function pasteLayerClipboard(targetProject, payload, options = {}) {
  demand(payload && typeof payload === 'object' && payload.format === LAYER_CLIPBOARD_FORMAT, 'Clipboard does not contain Create layers');
  demand(Array.isArray(payload.layers) && payload.layers.length > 0 && payload.layers.length <= LIMITS.layers, 'Clipboard layer count is out of range');
  const next = validateProject(targetProject, { assetMode: 'reference' });
  const offset = Number(options.offset ?? 0), idFactory = options.idFactory ?? newId;
  demand(Number.isFinite(offset) && Math.abs(offset) <= 32768, 'Paste offset is out of range');
  const assetMap = mergeClipboardImages(next.images, payload.images, idFactory);
  const idMap = new Map();
  for (const src of payload.layers) {
    let fresh = identifier(idFactory());
    while (next.layers.some(l => l.id === fresh) || [...idMap.values()].includes(fresh)) fresh = identifier(idFactory());
    idMap.set(src.id, fresh);
  }
  const childIds = new Set(payload.layers.filter(l => l.type === 'group').flatMap(g => g.children ?? []));
  const pastedRootIds = [];
  for (const raw of payload.layers) {
    const copy = structuredClone(raw);
    copy.id = idMap.get(raw.id);
    const isRoot = !childIds.has(raw.id);
    if (copy.type === 'image' && assetMap.has(copy.assetId)) copy.assetId = assetMap.get(copy.assetId);
    if (copy.type === 'group') copy.children = copy.children.map(cid => idMap.get(cid));
    if (copy.type === 'adjustment' && copy.scope === 'layer') {
      if (idMap.has(copy.targetId)) copy.targetId = idMap.get(copy.targetId);
      else { copy.scope = 'stack'; delete copy.targetId; }
    }
    if (isRoot && copy.type !== 'adjustment' && offset) { copy.x += offset; copy.y += offset; }
    next.layers.push(copy);
    if (isRoot) pastedRootIds.push(copy.id);
  }
  if (next.layers.some(layer => layer.mask != null)) next.version = Math.max(next.version, 2);
  if (next.layers.some(layer => layer.mask?.operations?.length || ['adjustment', 'group', 'path'].includes(layer.type))) next.version = Math.max(next.version, 3);
  if (next.layers.some(appearanceV4)) next.version = Math.max(next.version, 4);
  return { project: validateProject(next, { assetMode: 'reference' }), pastedRootIds, pastedIds: [...idMap.values()] };
}

/** @description Standard output format presets for one-action multi-format resizing. */
export const RESIZE_FORMAT_PRESETS = Object.freeze([
  Object.freeze({ id: 'square', label: 'Square', width: 1080, height: 1080 }),
  Object.freeze({ id: 'story', label: 'Story', width: 1080, height: 1920 }),
  Object.freeze({ id: 'banner', label: 'Banner', width: 1920, height: 1080 }),
  Object.freeze({ id: 'portrait', label: 'Portrait', width: 1080, height: 1350 }),
  Object.freeze({ id: 'landscape', label: 'Landscape', width: 1200, height: 628 }),
]);
const PRESETS_BY_ID = new Map(RESIZE_FORMAT_PRESETS.map(p => [p.id, p]));
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function scaleLayerEffects(copy, u) {
  if (copy.shadow) {
    copy.shadow = {
      ...copy.shadow,
      blur: clamp(Math.round(copy.shadow.blur * u), 0, 64),
      offsetX: clamp(Math.round(copy.shadow.offsetX * u), -512, 512),
      offsetY: clamp(Math.round(copy.shadow.offsetY * u), -512, 512),
    };
  }
  if (copy.glow) copy.glow = { ...copy.glow, blur: clamp(Math.round(copy.glow.blur * u), 0, 64) };
  if (copy.radius !== undefined) copy.radius = clamp(Math.round(copy.radius * u), 0, 4096);
  if (copy.strokeWidth > 0) {
    const maxW = copy.type === 'text' ? 32 : 512;
    const minW = copy.type === 'freehand' ? 0.1 : 1;
    copy.strokeWidth = clamp(Math.round(copy.strokeWidth * u * 10) / 10, minW, maxW);
  }
}

function resizeTextLayer(copy, sx, sy, u, width, height) {
  const lines = Math.max(1, String(copy.text ?? '').split('\n').length);
  const lineHeight = copy.lineHeight ?? 1.2;
  let fontSize = clamp(Math.round((copy.fontSize ?? 32) * u), 8, 1024);
  if (lines * fontSize * lineHeight > height) fontSize = Math.max(1, Math.floor(height / (lines * lineHeight)));
  const neededH = Math.ceil(lines * fontSize * lineHeight);
  const nw = Math.min(width, Math.max(Math.min(width, 24), Math.round(copy.w * sx)));
  const nh = Math.min(height, Math.max(Math.round(copy.h * sy), Math.min(height, neededH)));
  const cx = (copy.x + copy.w / 2) * sx, cy = (copy.y + copy.h / 2) * sy;
  copy.fontSize = fontSize;
  copy.w = nw; copy.h = nh;
  copy.x = Math.round(clamp(cx - nw / 2, 0, Math.max(0, width - nw)));
  copy.y = Math.round(clamp(cy - nh / 2, 0, Math.max(0, height - nh)));
}

function resizeRootLayer(layer, src, width, height, sx, sy, u) {
  const copy = structuredClone(layer);
  if (copy.type === 'adjustment') return copy;
  scaleLayerEffects(copy, u);
  if (copy.type === 'text') { resizeTextLayer(copy, sx, sy, u, width, height); return copy; }
  const cx = (layer.x + layer.w / 2) * sx, cy = (layer.y + layer.h / 2) * sy;
  if (copy.type === 'group') {
    const k = Math.max(1 / Math.min(layer.baseWidth, layer.baseHeight), (layer.w / layer.baseWidth) * u);
    copy.w = layer.baseWidth * k; copy.h = layer.baseHeight * k;
    copy.x = copy.w <= width ? Math.round(clamp(cx - copy.w / 2, 0, width - copy.w)) : Math.round(cx - copy.w / 2);
    copy.y = copy.h <= height ? Math.round(clamp(cy - copy.h / 2, 0, height - copy.h)) : Math.round(cy - copy.h / 2);
    return copy;
  }
  const fullBleed = layer.w >= src.width * 0.88 && layer.h >= src.height * 0.88;
  const edgeBand = layer.type === 'rect' && layer.w >= src.width * 0.9 && layer.x <= src.width * 0.05;
  const hRule = layer.type === 'rect' && layer.h <= 24 && layer.w > layer.h * 3;
  const vBar = layer.type === 'rect' && layer.w <= 24 && layer.h > layer.w * 3;
  const nw = fullBleed || edgeBand || hRule ? Math.max(1, Math.round(layer.w * sx)) : Math.max(1, Math.round(layer.w * u));
  const nh = fullBleed || edgeBand || vBar ? Math.max(1, Math.round(layer.h * sy)) : Math.max(1, Math.round(layer.h * u));
  copy.w = Math.min(32768, edgeBand ? width : nw); copy.h = Math.min(32768, nh);
  copy.x = edgeBand ? 0 : copy.w <= width ? Math.round(clamp(cx - copy.w / 2, 0, width - copy.w)) : Math.round(cx - copy.w / 2);
  copy.y = copy.h <= height ? Math.round(clamp(cy - copy.h / 2, 0, height - copy.h)) : Math.round(cy - copy.h / 2);
  return copy;
}

/** @description Resize a project to new canvas dimensions, reflowing root layers proportionally and keeping all text inside canvas bounds.
 * @param {object} project Source editable project.
 * @param {number} targetWidth Destination width in pixels (1..8192).
 * @param {number} targetHeight Destination height in pixels (1..8192).
 * @param {{ name?: string, label?: string, assetMode?: string }} [options] Optional title/label and validation asset mode.
 * @returns {object} Normalized independent resized project. */
export function resizeProjectDocument(project, targetWidth, targetHeight, options = {}) {
  const assetMode = options.assetMode ?? 'reference';
  const src = validateProject(project, { assetMode });
  const width = Math.round(Number(targetWidth)), height = Math.round(Number(targetHeight));
  demand(Number.isInteger(width) && width >= 1 && width <= LIMITS.dimension, 'Target width is out of range');
  demand(Number.isInteger(height) && height >= 1 && height <= LIMITS.dimension, 'Target height is out of range');
  demand(width * height <= LIMITS.pixels, 'Target canvas dimensions are too large');
  const sx = width / src.width, sy = height / src.height, u = Math.min(sx, sy);
  const childIds = new Set(src.layers.filter(l => l.type === 'group').flatMap(g => g.children ?? []));
  const layers = src.layers.map(layer => (childIds.has(layer.id) ? structuredClone(layer) : resizeRootLayer(layer, src, width, height, sx, sy, u)));
  const rawName = typeof options.name === 'string' && options.name.trim()
    ? options.name.trim()
    : typeof options.label === 'string' && options.label.trim()
      ? `${src.name.slice(0, 128)} — ${options.label.trim()}`
      : src.name;
  const next = { ...src, name: rawName.slice(0, 160), width, height, images: structuredClone(src.images), layers };
  return validateProject(next, { assetMode });
}

/** @description Create resized project copies for 1..12 chosen format presets or explicit dimensions.
 * @param {object} project Source project.
 * @param {Array<{ preset?: string, label?: string, name?: string, width?: number, height?: number }>} formats Chosen target formats.
 * @param {{ assetMode?: string }} [options] Optional asset mode.
 * @returns {object[]} Array of validated resized project documents. */
export function resizeProjectToFormats(project, formats, options = {}) {
  demand(Array.isArray(formats) && formats.length >= 1 && formats.length <= 12, 'Choose 1 to 12 target formats');
  return formats.map(spec => {
    demand(spec && typeof spec === 'object' && !Array.isArray(spec), 'Each format must be an object');
    const preset = typeof spec.preset === 'string' ? PRESETS_BY_ID.get(spec.preset.trim().toLowerCase()) : null;
    if (spec.preset !== undefined) demand(Boolean(preset), `Unknown resize format preset: ${spec.preset}`);
    const width = spec.width ?? preset?.width, height = spec.height ?? preset?.height;
    const label = (typeof spec.label === 'string' && spec.label.trim()) ? spec.label.trim() : (preset ? `${preset.label} ${width}×${height}` : `${width}×${height}`);
    return resizeProjectDocument(project, width, height, { ...options, name: spec.name, label });
  });
}
