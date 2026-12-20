import { applyOperation, createProject, LAYER_CLIPBOARD_FORMAT, pasteLayerClipboard, RESIZE_FORMAT_PRESETS, resizeProjectDocument, resizeProjectToFormats, validateProject } from './model.mjs';
import { TEMPLATES, createTemplate, createBrandedTemplate } from './templates.mjs';
import { BLEND_MODES, COMMON, FIELDS, SHAPES } from './model-validation.mjs';
import { worldLayer } from './group-geometry.mjs';
import { extractRegionAtPoint, extractSubjectMask } from './background-removal.mjs';
import { applyRetouchStrokes } from './retouch.mjs';
import { applyLayerTransformWarp, WARP_STYLES } from './transform-warp.mjs';
import { buildPdfFromJpeg, buildPsdFromLayers, encodePsdRow } from './export-pdf-psd.mjs';
import { resolveSelection, selectionFromLayer, selectionFromSourcePoints, selectionSummary, validateSelection } from './region-select.mjs';
import { combinePaths } from './vector-geometry.mjs';
import { exportVectorSvg } from './vector-svg.mjs';
export { applyRetouchStrokes, applyLayerTransformWarp, buildPdfFromJpeg, buildPsdFromLayers, encodePsdRow, validateSelection, resolveSelection, selectionSummary };
const forms = {
  add: ['layer', 'index', 'images'], update: ['id', 'patch'], remove: ['id'], reorder: ['id', 'index'],
  duplicate: ['id', 'newId', 'offset'], group: ['ids', 'id'], ungroup: ['id'], arrange: ['ids', 'mode'],
  project: ['patch'], boolean: ['ids', 'mode'], mask: ['id', 'mask'], clearMask: ['id'],
  paste: ['layers', 'images', 'offset'], resize: ['width', 'height', 'name'],
};
const unitNumber = { type: 'number', minimum: 0, maximum: 1 };
// The rules a concierge's drawing breaks most, stated where the kernel checks them before it holds a card.
const layerSchema = { type: 'object', required: ['id', 'type'], properties: {
  id: { type: 'string', minLength: 1, maxLength: 100 },
  type: { type: 'string', enum: ['image', 'text', 'rect', 'ellipse', 'freehand', 'adjustment', 'group', 'path'] },
  blendMode: { type: 'string', enum: [...BLEND_MODES] },
  shape: { type: 'string', enum: [...SHAPES] },
  radius: { type: 'number', minimum: 0, maximum: 4096 },
  sides: { type: 'integer', minimum: 3, maximum: 24 },
  starPoints: { type: 'integer', minimum: 3, maximum: 24 },
  innerRadius: { type: 'number', minimum: 0.1, maximum: 0.9 },
  hue: { type: 'number', minimum: -180, maximum: 180 },
  vibrance: { type: 'number', minimum: -100, maximum: 100 },
  temperature: { type: 'number', minimum: -100, maximum: 100 },
  sharpen: { type: 'number', minimum: 0, maximum: 100 },
  skewX: { type: 'number', minimum: -60, maximum: 60 },
  skewY: { type: 'number', minimum: -60, maximum: 60 },
  perspective: { type: 'object', properties: {
    tl: { type: 'object', properties: { x: { type: 'number', minimum: -0.45, maximum: 0.45 }, y: { type: 'number', minimum: -0.45, maximum: 0.45 } } },
    tr: { type: 'object', properties: { x: { type: 'number', minimum: -0.45, maximum: 0.45 }, y: { type: 'number', minimum: -0.45, maximum: 0.45 } } },
    br: { type: 'object', properties: { x: { type: 'number', minimum: -0.45, maximum: 0.45 }, y: { type: 'number', minimum: -0.45, maximum: 0.45 } } },
    bl: { type: 'object', properties: { x: { type: 'number', minimum: -0.45, maximum: 0.45 }, y: { type: 'number', minimum: -0.45, maximum: 0.45 } } },
  } },
  warp: { type: 'object', properties: { style: { type: 'string', enum: [...WARP_STYLES] }, bend: { type: 'number', minimum: -100, maximum: 100 } } },
  retouch: { type: 'array', maxItems: 64, items: { type: 'object', required: ['kind', 'points'], properties: {
    kind: { type: 'string', enum: ['heal', 'clone'] },
    radius: { type: 'number', minimum: 1, maximum: 128 },
    source: { type: 'object', required: ['x', 'y'], properties: { x: { type: 'number' }, y: { type: 'number' } } },
    points: { type: 'array', minItems: 1, maxItems: 128, items: { type: 'object', required: ['x', 'y'], properties: { x: { type: 'number' }, y: { type: 'number' } } } },
  } } },
  contours: { type: 'array', minItems: 1, maxItems: 128, items: { type: 'object', required: ['nodes'], properties: {
    closed: { type: 'boolean' },
    nodes: { type: 'array', minItems: 2, maxItems: 2000, items: { type: 'object', required: ['x', 'y'], properties: { x: unitNumber, y: unitNumber } } },
  } } },
} };
export const operationSchema = { type: 'object', additionalProperties: false, required: ['type'], properties: {
  type: { type: 'string', enum: Object.keys(forms) }, id: { type: 'string', maxLength: 100 },
  ids: { type: 'array', minItems: 2, maxItems: 200, items: { type: 'string', maxLength: 100 } },
  layer: layerSchema, layers: { type: 'array', minItems: 1, maxItems: 200, items: layerSchema },
  patch: { type: 'object' }, images: { type: 'object' }, mask: { type: 'object' },
  index: { type: 'integer', minimum: 0, maximum: 200 },
  newId: { type: 'string', maxLength: 100 }, offset: { type: 'number', minimum: -32768, maximum: 32768 },
  width: { type: 'integer', minimum: 1, maximum: 8192 }, height: { type: 'integer', minimum: 1, maximum: 8192 },
  name: { type: 'string', minLength: 1, maxLength: 160 },
  mode: { type: 'string', enum: ['left','center','right','top','middle','bottom','distribute-x','distribute-y','union','difference','intersection','xor'] },
} };
// A concierge writes colours the way a person says them. Only these names, and only under a colour field, become hex;
// anything else reaches the validator unchanged, so the stored document format is the editor's own.
const NAMED_COLORS = Object.freeze({ white: '#ffffff', black: '#000000', red: '#ff0000', green: '#008000', blue: '#0000ff', yellow: '#ffff00',
  orange: '#ffa500', purple: '#800080', pink: '#ffc0cb', brown: '#a52a2a', gray: '#808080', grey: '#808080', silver: '#c0c0c0', gold: '#ffd700',
  darkgray: '#a9a9a9', darkgrey: '#a9a9a9', lightgray: '#d3d3d3', lightgrey: '#d3d3d3', darkred: '#8b0000', darkblue: '#00008b', lightblue: '#add8e6', darkgreen: '#006400', orangered: '#ff4500',
  navy: '#000080', teal: '#008080', cyan: '#00ffff', aqua: '#00ffff', magenta: '#ff00ff', fuchsia: '#ff00ff', lime: '#00ff00', maroon: '#800000',
  olive: '#808000', beige: '#f5f5dc', tan: '#d2b48c', indigo: '#4b0082', violet: '#ee82ee', crimson: '#dc143c', coral: '#ff7f50', skyblue: '#87ceeb' });
const COLOR_FIELDS = new Set(['background', 'fill', 'stroke', 'color']);
const REAL_COLOR = /^(?:transparent|#[a-f0-9]{3,4}|#[a-f0-9]{6}|#[a-f0-9]{8})$/i;
/** A new layer as the validator takes it: the fields its type has, and no color it cannot read. An unknown type is still refused. */
function agentLayer(layer) {
  const fields = layer && FIELDS[layer.type];
  if (!fields) return layer;
  const allowed = new Set([...COMMON, ...fields]);
  return Object.fromEntries(Object.entries(layer).filter(([key, value]) => allowed.has(key) && !(COLOR_FIELDS.has(key) && !REAL_COLOR.test(String(value)))));
}
function namedColors(value, field) {
  if (typeof value === 'string') return COLOR_FIELDS.has(field) ? NAMED_COLORS[value.trim().toLowerCase().replace(/[\s-]+/g, '')] ?? value : value;
  if (Array.isArray(value)) return value.map(item => namedColors(item));
  if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, namedColors(item, key)]));
  }
  return value;
}
export function blankProject(input) { return createProject({ name: input.title, width: input.width ?? 1200, height: input.height ?? 800, background: namedColors(input.background, 'background') ?? 'transparent' }); }
export function applyAgentOperations(value, operations) {
  if (!Array.isArray(operations) || operations.length < 1 || operations.length > 16 || JSON.stringify(operations).length > 15000) throw new TypeError('Use 1–16 bounded editing operations');
  let next = validateProject(value, { assetMode: 'reference' }), booleans = 0;
  for (const named of namedColors(operations)) {
    const operation = named?.type === 'add' ? { ...named, layer: agentLayer(named.layer) } : named;
    const allowed = forms[operation?.type];
    if (!allowed || Object.keys(operation).some(key => key !== 'type' && !allowed.includes(key))) throw new TypeError('Unsupported editing fields');
    if (operation.type === 'boolean') {
      if (++booleans > 1 || !Array.isArray(operation.ids) || operation.ids.length !== 2) throw new TypeError('Use one two-path boolean per batch');
      const operands = operation.ids.map(id => next.layers.find(layer => layer.id === id));
      if (operands.some(layer => !layer || layer.type !== 'path') || operands.reduce((sum,layer) => sum + layer.contours.reduce((n,c) => n+c.nodes.length,0),0) > 256) throw new TypeError('Use the editor worker for larger booleans');
      next = applyOperation(next, { type: 'booleanResult', ids: operation.ids, result: combinePaths(next, operation.ids, operation.mode) });
    }
    else if (operation.type === 'mask' || operation.type === 'clearMask') next = applyOperation(next, { type: 'update', id: operation.id, patch: { mask: operation.type === 'mask' ? operation.mask : null } });
    else if (operation.type === 'paste') {
      const layers = Array.isArray(operation.layers) ? operation.layers.map(item => agentLayer(item)) : operation.layers;
      next = pasteLayerClipboard(next, { format: LAYER_CLIPBOARD_FORMAT, layers, images: operation.images ?? {} }, { offset: operation.offset ?? 0 }).project;
    }
    else if (operation.type === 'resize') next = resizeProjectDocument(next, operation.width, operation.height, { name: operation.name, assetMode: 'reference' });
    else next = applyOperation(next, operation);
  }
  return validateProject(next, { assetMode: 'reference' });
}
export function resizeFormatsForAgent(value, formats) {
  if (!Array.isArray(formats) || formats.length < 1 || formats.length > 8) throw new TypeError('Choose 1 to 8 target formats');
  return resizeProjectToFormats(value, formats, { assetMode: 'reference' });
}
export function listTemplatesForAgent() { return TEMPLATES; }
export function templateProjectForAgent(templateId, options = {}) {
  const applyBrand = options.applyBrand !== false;
  const project = applyBrand && options.brandKit ? createBrandedTemplate(templateId, options.brandKit) : createTemplate(templateId);
  if (typeof options.title === 'string' && options.title.trim()) {
    if (options.title.trim().length > 160) throw new TypeError('Project name is too long');
    project.name = options.title.trim();
  }
  return validateProject(project, { assetMode: 'reference' });
}
const OWNED_ASSET_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function placementBox(project, asset, options) {
  const fit = options.fit ?? 'contain';
  if (!['contain', 'cover', 'natural'].includes(fit)) throw new TypeError('Fit mode must be contain, cover, or natural');
  const ratio = asset.height / asset.width;
  let w, h;
  if (options.w !== undefined || options.h !== undefined) {
    if (options.w !== undefined && (!Number.isFinite(options.w) || options.w <= 0 || options.w > 8192)) throw new TypeError('Image width must be between 1 and 8192');
    if (options.h !== undefined && (!Number.isFinite(options.h) || options.h <= 0 || options.h > 8192)) throw new TypeError('Image height must be between 1 and 8192');
    w = options.w !== undefined ? options.w : Math.max(1, Math.min(8192, Math.round(options.h / ratio)));
    h = options.h !== undefined ? options.h : Math.max(1, Math.min(8192, Math.round(options.w * ratio)));
  } else if (fit === 'cover') {
    const scale = Math.max(project.width / asset.width, project.height / asset.height);
    w = Math.max(1, Math.min(8192, Math.round(asset.width * scale)));
    h = Math.max(1, Math.min(8192, Math.round(asset.height * scale)));
  } else if (fit === 'natural') {
    w = Math.min(8192, asset.width); h = Math.min(8192, asset.height);
  } else {
    const scale = Math.min((project.width * 0.8) / asset.width, (project.height * 0.8) / asset.height, 1);
    w = Math.max(1, Math.round(asset.width * scale)); h = Math.max(1, Math.round(asset.height * scale));
  }
  const x = options.x !== undefined ? options.x : Math.round((project.width - w) / 2);
  const y = options.y !== undefined ? options.y : Math.round((project.height - h) / 2);
  if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > 8192 || Math.abs(y) > 8192) throw new TypeError('Image coordinates are out of range');
  return { x, y, w, h };
}
export function placeOwnedImageForAgent(value, asset, options = {}) {
  if (!asset || typeof asset !== 'object') throw new TypeError('An owned uploaded image asset is required');
  const id = typeof asset.id === 'string' ? asset.id.toLowerCase() : '';
  if (!OWNED_ASSET_UUID.test(id) || asset.src !== `/api/create/project-assets/${id}`) throw new TypeError('Only canonical owned uploaded image assets can be placed');
  if (!Number.isSafeInteger(asset.width) || !Number.isSafeInteger(asset.height) || asset.width < 1 || asset.height < 1 || asset.width > 8192 || asset.height > 8192) {
    throw new TypeError('Owned image dimensions are invalid');
  }
  const project = validateProject(value, { assetMode: 'reference' });
  const box = placementBox(project, asset, options);
  const name = options.name === undefined ? 'Uploaded image' : (typeof options.name === 'string' && options.name.trim() && options.name.trim().length <= 120 ? options.name.trim() : (() => { throw new TypeError('Layer name must be 1 to 120 characters'); })());
  const opacity = options.opacity === undefined ? 1 : (Number.isFinite(options.opacity) && options.opacity >= 0 && options.opacity <= 1 ? options.opacity : (() => { throw new TypeError('Opacity must be between 0 and 1'); })());
  const existingKey = options.attribution ? undefined : Object.entries(project.images).find(([, entry]) => entry.src === asset.src)?.[0];
  const assetKey = existingKey ?? (Object.hasOwn(project.images, id) ? `asset-${id}` : id);
  const layerId = crypto.randomUUID();
  const images = existingKey ? undefined : { [assetKey]: { src: asset.src, width: asset.width, height: asset.height, ...(options.attribution ? { attribution: options.attribution } : {}) } };
  const next = applyOperation(project, { type: 'add', layer: { id: layerId, type: 'image', name, assetId: assetKey, ...box, opacity }, ...(images ? { images } : {}) });
  return { document: validateProject(next, { assetMode: 'reference' }), layerId, assetKey };
}
export function copyProjectForAgent(value, options = {}) {
  const project = validateProject(value, { assetMode: 'reference' });
  let title = options.title;
  if (title === undefined) {
    const suffix = ' (copy)';
    title = project.name.length + suffix.length <= 160 ? `${project.name}${suffix}` : `${project.name.slice(0, 160 - suffix.length).trimEnd()}${suffix}`;
  } else if (typeof title !== 'string' || !title.trim() || title.trim().length > 160) {
    throw new TypeError('Project title must be 1 to 160 characters');
  } else {
    title = title.trim();
  }
  return validateProject({ ...structuredClone(project), name: title }, { assetMode: 'reference' });
}
export function importProjectForAgent(rawDocument, options = {}) {
  let parsed = rawDocument;
  if (typeof rawDocument === 'string') {
    if (rawDocument.length > 262144) throw new TypeError('Project document exceeds size limit');
    try { parsed = JSON.parse(rawDocument); } catch { throw new TypeError('Project document must be valid JSON'); }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new TypeError('Project document must be a JSON object');
  const candidate = { ...structuredClone(parsed) };
  if (options.title !== undefined) {
    if (typeof options.title !== 'string' || !options.title.trim() || options.title.trim().length > 160) {
      throw new TypeError('Project title must be 1 to 160 characters');
    }
    candidate.name = options.title.trim();
  }
  return validateProject(candidate, { assetMode: 'reference' });
}
export function exportProjectSvgForAgent(value) {
  const project = validateProject(value, { assetMode: 'reference' });
  return exportVectorSvg(project, { allowServerMetrics: true });
}
export function resolveBackgroundLayer(value, layerId) {
  const project = validateProject(value, { assetMode: 'reference' });
  const images = project.layers.filter(layer => layer.type === 'image');
  let target;
  if (layerId !== undefined) {
    if (typeof layerId !== 'string' || !layerId.trim() || layerId.length > 100) throw new TypeError('Layer id must be 1 to 100 characters');
    target = project.layers.find(layer => layer.id === layerId);
    if (!target) throw new TypeError('Target layer was not found');
    if (target.type !== 'image') throw new TypeError('Background removal requires an image layer');
  } else {
    const unlocked = images.filter(layer => !worldLayer(project, layer).locked);
    if (unlocked.length === 0) throw new TypeError('Add an unlocked image layer before removing its background');
    if (unlocked.length > 1) throw new TypeError('Specify layerId when a project has more than one unlocked image layer');
    target = unlocked[0];
  }
  if (worldLayer(project, target).locked) throw new TypeError('Locked layers cannot be modified');
  const asset = project.images[target.assetId];
  if (!asset) throw new TypeError('Image asset reference was not found');
  return { project, layer: target, asset };
}
export function removeBackgroundForAgent(value, layerId, rgba, width, height, options = {}) {
  const { project, layer, asset } = resolveBackgroundLayer(value, layerId);
  const { mask, backgroundRemovedRatio } = extractSubjectMask(rgba, width, height, {
    tolerance: options.tolerance, feather: options.feather,
    targetWidth: asset.width, targetHeight: asset.height,
  });
  const next = applyOperation(project, { type: 'update', id: layer.id, patch: { mask } });
  return {
    document: validateProject(next, { assetMode: 'reference' }),
    layerId: layer.id,
    backgroundRemovedRatio,
    pointsCount: mask.points.length,
  };
}
function scaleBoxBounds(bounds, asset, normalized) {
  if (!bounds || typeof bounds !== 'object') throw new TypeError('Box and ellipse selections require bounds { x, y, w, h }');
  const sx = normalized ? asset.width : 1, sy = normalized ? asset.height : 1;
  const x = Number(bounds.x) * sx, y = Number(bounds.y) * sy, w = Number(bounds.w) * sx, h = Number(bounds.h) * sy;
  if (![x, y, w, h].every(Number.isFinite) || w <= 0 || h <= 0) throw new TypeError('Selection bounds require finite positive w and h');
  return { x, y, w, h };
}
function geometricPointsForMode(mode, asset, options) {
  const normalized = Boolean(options.normalized);
  if (mode === 'box') {
    const b = scaleBoxBounds(options.bounds, asset, normalized);
    return { kind: 'box', points: [{ x: b.x, y: b.y }, { x: b.x + b.w, y: b.y }, { x: b.x + b.w, y: b.y + b.h }, { x: b.x, y: b.y + b.h }] };
  }
  if (mode === 'ellipse') {
    const b = scaleBoxBounds(options.bounds, asset, normalized);
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2, rx = b.w / 2, ry = b.h / 2;
    return { kind: 'lasso', points: Array.from({ length: 64 }, (_, i) => ({ x: cx + rx * Math.cos(i * Math.PI / 32), y: cy + ry * Math.sin(i * Math.PI / 32) })) };
  }
  if (!Array.isArray(options.points) || options.points.length < 3 || options.points.length > 256) {
    throw new TypeError('Lasso selection requires 3 to 256 points');
  }
  const sx = normalized ? asset.width : 1, sy = normalized ? asset.height : 1;
  return {
    kind: 'lasso',
    points: options.points.map(pt => {
      if (!pt || typeof pt !== 'object' || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) throw new TypeError('Lasso points require numeric x and y');
      return { x: pt.x * sx, y: pt.y * sy };
    }),
  };
}
export function selectRegionForAgent(value, layerId, rgba, width, height, options = {}) {
  const { project, layer, asset } = resolveBackgroundLayer(value, layerId);
  const mode = options.mode ?? 'subject';
  if (!['subject', 'point', 'box', 'ellipse', 'lasso', 'whole'].includes(mode)) {
    throw new TypeError('Selection mode must be subject, point, box, ellipse, lasso, or whole');
  }
  if (mode === 'whole') {
    const selection = selectionFromLayer(project, layer.id);
    const summary = selectionSummary(selection);
    const areaRatio = Math.round((summary.area / Math.max(1, asset.width * asset.height)) * 10000) / 10000;
    return { selection, summary, layerId: layer.id, mode, areaRatio };
  }
  if (mode === 'box' || mode === 'ellipse' || mode === 'lasso') {
    const { kind, points } = geometricPointsForMode(mode, asset, options);
    const selection = selectionFromSourcePoints(project, layer.id, points, { kind, feather: 0 });
    const summary = selectionSummary(selection);
    const areaRatio = Math.round((summary.area / Math.max(1, asset.width * asset.height)) * 10000) / 10000;
    return { selection, summary, layerId: layer.id, mode, areaRatio };
  }
  let points, areaRatio;
  if (mode === 'point') {
    if (!Number.isFinite(options.x) || !Number.isFinite(options.y)) throw new TypeError('Point selection requires numeric x and y coordinates');
    const sx = options.normalized ? options.x * asset.width : options.x;
    const sy = options.normalized ? options.y * asset.height : options.y;
    const out = extractRegionAtPoint(rgba, width, height, sx, sy, { tolerance: options.tolerance, targetWidth: asset.width, targetHeight: asset.height });
    points = out.points; areaRatio = out.areaRatio;
  } else {
    const out = extractSubjectMask(rgba, width, height, { tolerance: options.tolerance, feather: 0, targetWidth: asset.width, targetHeight: asset.height });
    points = out.mask.points; areaRatio = Math.round((1 - out.backgroundRemovedRatio) * 10000) / 10000;
  }
  const selection = selectionFromSourcePoints(project, layer.id, points, { kind: 'wand', feather: 0 });
  return { selection, summary: selectionSummary(selection), layerId: layer.id, mode, areaRatio };
}
export function maskRegionForAgent(value, layerId, selection, options = {}) {
  const project = validateProject(value, { assetMode: 'reference' });
  const resolved = resolveSelection(project, selection);
  const target = project.layers.find(item => item.id === resolved.layer.id);
  if (layerId !== undefined && layerId !== target.id) throw new TypeError('Selection belongs to a different image layer');
  if (worldLayer(project, target).locked) throw new TypeError('Locked layers cannot be modified');
  const action = options.action ?? 'replace';
  if (!['replace', 'add', 'subtract', 'intersect'].includes(action)) throw new TypeError('Mask action must be replace, add, subtract, or intersect');
  const feather = options.feather === undefined ? (action === 'replace' ? 0 : (target.mask?.feather ?? 0)) : options.feather;
  const inverted = options.inverted === undefined ? (action === 'replace' ? false : Boolean(target.mask?.inverted)) : Boolean(options.inverted);
  let mask;
  if (action === 'replace') {
    mask = { points: resolved.selection.points, enabled: true, inverted, feather };
  } else {
    if (!target.mask) throw new TypeError('Add a mask first before combining with add, subtract, or intersect');
    mask = {
      ...target.mask, enabled: true, inverted, feather,
      operations: [...(target.mask.operations ?? []), { kind: 'polygon', mode: action, points: resolved.selection.points }],
    };
  }
  const next = applyOperation(project, { type: 'update', id: target.id, patch: { mask } });
  return {
    document: validateProject(next, { assetMode: 'reference' }),
    layerId: target.id, action, pointsCount: resolved.selection.points.length, feather, inverted,
  };
}
function scaleRetouchPoint(pt, asset, normalized, label) {
  if (!pt || typeof pt !== 'object' || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) throw new TypeError(`${label} requires numeric x and y coordinates`);
  return { x: normalized ? pt.x * asset.width : pt.x, y: normalized ? pt.y * asset.height : pt.y };
}
export function retouchImageForAgent(value, layerId, options = {}) {
  const { project, layer, asset } = resolveBackgroundLayer(value, layerId);
  const action = options.action ?? 'heal';
  if (!['heal', 'clone', 'clear'].includes(action)) throw new TypeError('Retouch action must be heal, clone, or clear');
  if (action === 'clear') {
    const next = applyOperation(project, { type: 'update', id: layer.id, patch: { retouch: null } });
    return { document: validateProject(next, { assetMode: 'reference' }), layerId: layer.id, action, strokeCount: 0 };
  }
  const normalized = Boolean(options.normalized);
  if (!Array.isArray(options.points) || options.points.length < 1 || options.points.length > 128) throw new TypeError('Retouch requires 1 to 128 stroke points');
  const points = options.points.map(pt => scaleRetouchPoint(pt, asset, normalized, 'Retouch point'));
  const radius = options.radius ?? 18;
  const stroke = action === 'clone'
    ? { kind: 'clone', radius, source: scaleRetouchPoint(options.source, asset, normalized, 'Clone source'), points }
    : { kind: 'heal', radius, points };
  const retouch = [...(layer.retouch ?? []), stroke];
  const next = applyOperation(project, { type: 'update', id: layer.id, patch: { retouch } });
  const validated = validateProject(next, { assetMode: 'reference' });
  const updated = validated.layers.find(item => item.id === layer.id);
  return { document: validated, layerId: layer.id, action, strokeCount: updated?.retouch?.length ?? 0 };
}
export function transformLayerForAgent(value, layerId, options = {}) {
  const project = validateProject(value, { assetMode: 'reference' });
  const nonAdj = project.layers.filter(layer => layer.type !== 'adjustment');
  let target;
  if (layerId !== undefined) {
    if (typeof layerId !== 'string' || !layerId.trim() || layerId.length > 100) throw new TypeError('Layer id must be 1 to 100 characters');
    target = project.layers.find(layer => layer.id === layerId);
    if (!target) throw new TypeError('Target layer was not found');
    if (target.type === 'adjustment') throw new TypeError('Adjustment layers cannot be skewed, perspective-distorted, or warped');
  } else {
    const unlocked = nonAdj.filter(layer => !worldLayer(project, layer).locked);
    if (unlocked.length === 0) throw new TypeError('Add an unlocked paint or group layer before transforming it');
    if (unlocked.length > 1) throw new TypeError('Specify layerId when a project has more than one unlocked paint layer');
    target = unlocked[0];
  }
  if (worldLayer(project, target).locked) throw new TypeError('Locked layers cannot be modified');
  const patch = options.reset ? { skewX: 0, skewY: 0, perspective: null, warp: null } : {};
  if (!options.reset) {
    if (options.skewX !== undefined) patch.skewX = options.skewX;
    if (options.skewY !== undefined) patch.skewY = options.skewY;
    if (options.perspective !== undefined) patch.perspective = options.perspective;
    if (options.warp !== undefined) patch.warp = options.warp;
    if (!Object.keys(patch).length) throw new TypeError('Specify skewX, skewY, perspective, warp, or reset');
  }
  const next = applyOperation(project, { type: 'update', id: target.id, patch });
  const validated = validateProject(next, { assetMode: 'reference' });
  const updated = validated.layers.find(item => item.id === target.id);
  return {
    document: validated, layerId: target.id,
    skewX: updated?.skewX ?? 0, skewY: updated?.skewY ?? 0,
    perspective: updated?.perspective ?? null, warp: updated?.warp ?? null,
  };
}
export function editingContract() {
  return { editor: 'create', version: 1, sourceVersion: '1.20.36', maxOperations: 16, maxInputBytes: 16384,
    operations: forms, operationSchema, resizePresets: RESIZE_FORMAT_PRESETS, templates: TEMPLATES,
    conventions: { drawing: 'Compose a requested picture yourself from rect, ellipse, text and path layers; no asset is needed. A rect, ellipse or text layer has id, type, x, y, w, h in canvas pixels. A path layer also has contours; each contour has at least 2 nodes, each node x and y between 0 and 1 of the layer box. Layer type is exactly one of image, text, rect, ellipse, freehand, adjustment, group, path.',
      canvas: 'Width and height are 1..8192 pixels (at most 33554432 pixels total), matching the editor.',
      coordinates: 'Canvas pixels; children use parent-local coordinates; path node x/y normalized 0..1, in/out offsets relative to node.',
      flip: 'Every paint layer and group accepts optional boolean flipX (horizontal mirror) and flipY (vertical mirror) in add or update patch. Set flipX/flipY to false to flip back; false values are omitted from normalized JSON. Adjustment layers cannot be flipped.',
      blendEffects: 'Every paint layer and group accepts optional blendMode (normal|multiply|screen|overlay|darken|lighten|color-dodge|color-burn|hard-light|soft-light|difference|exclusion; normal omitted from JSON), shadow (null or {color six-digit hex, opacity 0..1, blur 0..64, offsetX/offsetY -512..512}), and glow (null or {color six-digit hex, opacity 0..1, blur 0..64}) via add or update patches. Adjustment layers cannot use blend modes, shadows or glow. Clear group blendMode, shadow and glow before ungrouping.',
      textStyling: 'Text layers accept align (left|center|right) and optional italic (boolean), underline (boolean), lineHeight (0.8..3, default 1.2), letterSpacing (-10..100 px, default 0), outline stroke (six-digit hex or null to clear) and strokeWidth (0..32 px, default 0), plus shadow and glow (from blendEffects). Defaults are omitted from normalized JSON.',
      fonts: 'Use create-list-fonts (GET /api/create/fonts, read-only) to list the 24 curated built-in font families and any custom TTF/OTF/WOFF/WOFF2 fonts the person uploaded, then set any built-in or uploaded font family by exact name via create-apply-edits add/update fontFamily.',
      revisions: 'Use create-list-revisions to inspect saved revisions newest first and create-restore-revision (held for approval) to restore an earlier revision or undo the latest edit as a new immutable revision.',
      brand: 'Use create-read-brand-kit to inspect the personal brand kit, create-update-brand-kit (held) to update it with the same limits, and create-apply-brand (held) to apply kit colors, fonts and logo to a project in one revision.',
      opacity: '0..1', masks: 'Original image source pixels; polygon points or additive/subtractive brush operations; feather 0..64.',
      colorControls: 'Both image layers and adjustment layers accept optional hue (-180..180 degrees), vibrance (-100..100), temperature (-100..100, positive warm / negative cool) and sharpen (0..100) via add or update patches. Neutral 0 values are omitted from normalized JSON.',
      adjustments: 'Add a layer type adjustment with scope stack or layer/targetId. exposure -8..8, black < white 0..255, gamma .1..10, saturation 0..300, hue -180..180, vibrance -100..100, temperature -100..100, sharpen 0..100, curve ordered {x,y} 0..1.',
      appearance: 'Version 4 shape primitives (rect/ellipse layer types) accept shape rectangle|rounded-rectangle|ellipse|triangle|diamond|line|arrow|polygon|star, radius 0..4096, sides 3..24 (polygon), starPoints 3..24 and innerRadius 0.1..0.9 (star). Outlines on primitives/freehand/path accept dash (up to 16 lengths .1..512), cap butt|round|square, join miter|round|bevel. Every paint layer/group supports shadow null or {color six-digit hex, opacity 0..1, blur 0..64, offsetX/offsetY -512..512}; parent-coordinate pixels, source alpha preserved. Shadows have an aggregate bounded scratch pixel budget. Group shadows must be removed before ungrouping; transformed child paint scales with the group.',
      shapes: 'Ready-made shapes use type rect with shape set to rounded-rectangle (radius 0..4096), line (stroked segment with stroke/strokeWidth), arrow, polygon (sides 3..24, default 6), or star (starPoints 3..24 default 5, innerRadius 0.1..0.9 default 0.45). All remain editable after save across Canvas2D, PNG/JPEG and SVG export.',
      vectors: 'Add/update path contours [{closed,nodes:[{x,y,in:{x,y},out:{x,y}}]}], fill, stroke, strokeWidth, dash, cap, join, gradient {from,to,stops:[{offset,color}]}, clip polygon.',
      assets: 'Only original-owner canonical uploaded image references. No URL fetching, filesystem paths, code, provider calls or inline data.',
      saves: 'Read project id/revision first. One batch = one immutable revision; invalid batch saves nothing. A stale revision is a conflict. The editor automatically saves its current draft before the concierge reads it and refreshes the same project on return. A concurrent browser draft is preserved with a conflict message.',
      locks: 'Locked layers/ancestors are refused. Explicit unlocking is an edit, never silently unlock.',
      duplicate: 'Duplicate supports nested groups. Supply newId for the copied root; descendants receive deterministic newId-prefix:base36-index IDs (prefix at most96 characters), in existing layer order. Read the returned document for IDs. Child coordinates, masks, isolated opacity and owned image references stay unchanged; clipped targets inside the copy are remapped. Only the copied root receives offset. Locked descendants, ID collisions or existing resource ceilings refuse the whole operation.',
      copyPaste: 'Copy/paste between projects uses operation type paste with { layers, images, offset? } carrying the copied layer subtree (including masks, effects and group children) and canonical owned /api/create/project-assets/<uuid> image references; fresh IDs are generated and owned image references are reused without re-uploading.',
      resizeFormats: 'Use create-resize-formats (held for approval) with { id, formats: [{ preset?: square|story|banner|portrait|landscape, width?, height?, label?, name? }] } (1..8 formats) to create independent resized project copies in one action with proportional reflow and guaranteed text containment inside canvas bounds; use apply-edits operation resize { width, height, name? } to reflow one project in place.',
      templates: 'Use create-list-templates to inspect the eight built-in editable templates (square-announcement, story-promo, presentation-title, video-thumbnail, event-flyer, quote-card, product-card, profile-banner) and create-from-template (held for approval) with { id, title?, applyBrand? } to start an owned project with the exact same layers as the on-screen template, dressed in the person\'s personal brand kit when one exists.',
      ownedImages: 'Use create-list-images (GET /api/create/project-assets, newest first) to inspect the person\'s own uploaded images and create-place-image (POST /api/create/projects/{input.id}/place-image, held for approval) with { id, assetId, baseRevision?, name?, fit?: contain|cover|natural, x?, y?, w?, h?, opacity? } to place an owned uploaded image onto an open or saved project canvas as a new immutable revision.',
      stockImages: 'Use create-search-stock (GET /api/create/stock, read-only) with optional query, category (landscapes|backgrounds|business|abstract|textures|icons), and limit to search Create\'s curated CC0 1.0 Public Domain stock catalog, and create-place-stock (POST /api/create/projects/{input.id}/place-stock, held for approval) with { id, stockId, baseRevision?, name?, fit?: contain|cover|natural, x?, y?, w?, h?, opacity? } to render and store the licensed stock image as an owned project asset and place it as an editable image layer with persisted attribution ({ source, catalogId, title, author, license, licenseCode, licenseUrl }).',
      visualInspect: 'Use create-inspect-visual (POST /api/create/projects/{input.id}/visual-inspect, held for explicit user consent) with { id, consent: true, question?, baseRevision?, maxDimension?: 64..512, includeImage? } when asked visual questions like "is the headline readable over the photo?" or "how does the contrast look?". Returns WCAG 2.1 pixel-measured contrast over the actual rendered backdrop beneath each visible text layer, dominant colors, layout clipping checks, a plain-language answer, and a bounded owner-only PNG render snapshot (<= 512 px) without altering the project.',
      fileTools: 'Use create-save-copy (POST /api/create/projects/{input.id}/copy, held for approval) to save an independent copy of an owned project with optional title, create-delete-project (DELETE /api/create/projects/{input.id}, held for approval, requiring exact baseRevision) only when explicitly asked to delete an owned project and its revisions, create-import-project (POST /api/create/projects/import, held for approval) to import a validated Create editable JSON project referencing only canonical owned assets, and create-export-svg (GET /api/create/projects/{input.id}/export-svg, read-only) to export standalone SVG markup for vector/shape/text/group projects (refusing raster/adjustment layers honestly).',
      removeBackground: 'Use create-remove-background (POST /api/create/projects/{input.id}/remove-background, held for approval) with { id, layerId?, baseRevision?, tolerance?: 1..100, feather?: 0..16 } to isolate the foreground subject of an owned image layer using a non-destructive polygon mask (keeping the original uploaded image intact as a new immutable revision that can be undone or cleared with clearMask).',
      autoSelect: 'Use create-select-region (POST /api/create/projects/{input.id}/select-region, read-only) with { id, layerId?, mode?: subject|point|box|ellipse|lasso|whole, bounds?, points?, x?, y?, normalized?, tolerance?: 1..100 } to compute an automatic or manual geometric source-pixel region outline matching on-screen Lasso, Rectangle, Ellipse, Tap select, Select subject, and Whole image. Use create-read-region (GET /api/create/projects/{input.id}/active-region, read-only) to read the exact region outline the person just drew on screen, and create-mask-region (POST /api/create/projects/{input.id}/mask-region, held for approval, with useActiveRegion: true or explicit mode/bounds/points plus action replace|add|subtract|intersect, feather 0..64, inverted) to turn that region into a non-destructive mask matching on-screen Mask from selected region.',
      regionEdit: 'For generative region edits ("replace this cup with a plant", "fill the selected area"), always inspect the image service first via read-only create-region-edit-provider (GET /api/create/region-edit-provider) to confirm configured: true, costConsentVersion: 1, and exact costClass (free or paid), read the active region via create-read-region (or compute one via create-select-region) and current sourceRevision via create-read-project, then hold create-propose-region-edit (POST /api/create/projects/{input.id}/region-edits) stating the provider and cost class clearly and passing matching maxCostClass (free|paid) with useActiveRegion: true or explicit selection. Poll read-only create-read-region-edit (GET /api/create/projects/{input.id}/region-edits/{input.edit}) to inspect status and before/after assets; nothing changes in the project until the person explicitly approves create-accept-region-edit (POST /api/create/projects/{input.id}/region-edits/{input.edit}/accept with baseRevision) or discards via create-reject-region-edit / create-cancel-region-edit.',
      expandCanvas: 'For generative canvas expansion ("extend the canvas 100px on the right with matching sky", "outpaint the borders"), always call read-only create-region-edit-provider first to confirm configured: true, costConsentVersion: 1, and exact costClass (free or paid), state the provider and cost class clearly in the approval card, and hold create-expand-canvas (POST /api/create/projects/{input.id}/expand-canvas) with { id, baseRevision?, top?, right?, bottom?, left?, prompt?, maxCostClass }. Existing root layers shift cleanly by (+left, +top) over the new AI-filled backdrop layer as a single undoable revision (restorable with create-restore-revision).',
      retouch: 'Use create-retouch-image (POST /api/create/projects/{input.id}/retouch, held for approval) with { id, layerId?, baseRevision?, action: heal|clone|clear, radius?: 1..128, points?: [{x,y}], source?: {x,y}, normalized?: boolean } to apply deterministic non-destructive Spot Heal or Clone Stamp strokes (or clear them) in source-image pixel space with zero external image provider required, keeping original uploaded assets intact and matching on-screen Retouch strokes across browser and server PNG/JPEG/WebP/TIFF exports.',
      transformWarp: 'Every paint layer and group accepts non-destructive skewX/skewY (-60..60 degrees), 4-corner perspective offsets ({tl,tr,br,bl} each {x,y} in -0.45..0.45 forming a convex quad), and warp ({style: arc|flag|bulge|wave, bend: -100..100}) via create-apply-edits update/add or via approval-held create-transform-layer (POST /api/create/projects/{input.id}/transform-layer, supporting reset: true). Original uploaded assets and layer content stay intact and render identically across Canvas2D and server PNG/JPEG/WebP/TIFF exports.',
      booleans: 'One boolean per batch; at most256 total operand nodes. Larger paths use the browser worker. Two visible unlocked root paths, closed unclipped contours. 0.1 pixel flattening; originals hidden and retained. Mixed-winding nonzero contours refused.',
      exports: 'create-export-document returns editable JSON, create-export-svg returns standalone SVG for vector/shape/text/group projects (refusing raster/adjustment layers), and create-export-image (POST /api/create/projects/{input.id}/export-image, read-only) renders a finished PNG, JPEG, WebP, TIFF, PDF (1.4) or layered Photoshop PSD (8-bit RGB rasterized layers up to 2048 px / 4 MP) at requested scale (0.25..4) or width/height (1..8192, max 32 MP) and JPEG/WebP/PDF quality (10..100, default 92), returning exact dimensions, byte size, SHA-256 and authenticated downloadPath. SVG import remains an editor control.', },
    examples: [
      { type: 'add', layer: { id: 'heading', type: 'text', text: 'Hello', x: 40, y: 40, w: 300, h: 80 } },
      { type: 'update', id: 'heading', patch: { text: 'Updated heading', opacity: .8 } },
      { type: 'add', layer: { id: 'exposure', type: 'adjustment', scope: 'stack', exposure: .5 } },
      { type: 'mask', id: 'photo-layer', mask: { points: [{x:0,y:0},{x:100,y:0},{x:100,y:100}], feather: 4 } },
      { type: 'group', ids: ['heading', 'photo-layer'], id: 'composition' },
      { type: 'boolean', ids: ['path-a','path-b'], mode: 'union' },
      { type: 'add', layer: { id: 'hull', type: 'rect', name: 'Hull', x: 340, y: 200, w: 120, h: 400, fill: '#e63946', stroke: '#1b2a4a', strokeWidth: 6 } },
      { type: 'add', layer: { id: 'window', type: 'ellipse', name: 'Window', x: 370, y: 280, w: 60, h: 60, fill: '#87ceeb', stroke: '#1b2a4a', strokeWidth: 4 } },
      { type: 'add', layer: { id: 'flame', type: 'path', name: 'Flame', x: 350, y: 600, w: 100, h: 140, fill: '#ff8c00', contours: [{ closed: true, nodes: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0.5, y: 1 }] }] } },
      { type: 'update', id: 'photo-layer', patch: { flipX: true, flipY: false } },
      { type: 'update', id: 'heading', patch: { italic: true, underline: true, lineHeight: 1.5, letterSpacing: 2, stroke: '#111827', strokeWidth: 2 } },
      { type: 'update', id: 'hull', patch: { blendMode: 'multiply', glow: { color: '#38bdf8', opacity: 0.75, blur: 16 } } },
      { type: 'update', id: 'exposure', patch: { hue: 30, vibrance: 40, temperature: 25, sharpen: 35 } },
      { type: 'add', layer: { id: 'badge-star', type: 'rect', name: 'Star', shape: 'star', starPoints: 5, innerRadius: 0.45, x: 100, y: 100, w: 120, h: 120, fill: '#f59e0b' } },
    ], psd: { profileVersion:1, inspectTool:'create-inspect-psd', importTool:'create-import-psd', sourceTool:'create-psd-source',
      maxBytes:4194304, dimensions:2048, pixelLayers:32, groupDepth:4,
      supported:'RGB8 PSDv1 raw/RLE pixel layers, normal isolated groups, opacity and placement. Preserve immutable original; inspect losses and explicit mode before held import.',
      unsupported:'Other blends/pass-through, masks, text/effects/smart objects/adjustments refuse editable conversion. Flattened opaque merged cache only by explicit choice; no PSD export/full fidelity.', },
    unsupported: ['Motion/compositing','RAW development','Page publishing','Audio workstation','PDF workbench','PSD export/full fidelity'] };
}
