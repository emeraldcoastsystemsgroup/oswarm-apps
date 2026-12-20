import { $, state, canEdit, edit, commitDocument, notify, error, handle, activeSelectionIds, setSelection, toggleSelection } from './editor-state.mjs';
import { copySelectedLayers } from './editor-files.mjs';
import {
  addGuidePosition, layersInMarquee, multiMovePatches, multiResizePatches,
  nearestGuide, parentGroup, removeGuidePosition, selectionBounds, snapLayerToGuides, worldLayer,
} from './group-geometry.mjs';
import { applyOperation } from './model.mjs';
import { hitTest } from './renderer.mjs';
import { PERSPECTIVE_CORNERS, isValidConvexQuad, perspectiveQuad } from './transform-warp.mjs';
import { computePinchPanFrame, computeWheelZoomFrame, shouldCancelSinglePointerGesture, twoPointerMetrics } from './touch-viewport.mjs';
import { currentZoomScale, fitCanvas, paint, paintRegionDraft, sampleImageLayer, selectedLayer } from './editor-view.mjs';
import { extractRegionAtPoint } from './background-removal.mjs';
import { canvasToSource, clientToCanvas, targetImageLayer, selectionFromCanvas, selectionFromLayer, selectionFromSourcePoints } from './region-select.mjs';
let gesture = null, inlineOriginal = '', closingInline = false;
const activeTouches = new Map();
let pinch = null, pinchGuard = false;
function capture(el, id) { try { el.setPointerCapture(id); } catch { /* synthetic or ended touch pointer */ } }

function point(event) {
  return clientToCanvas({ x: event.clientX, y: event.clientY }, $('artboard').getBoundingClientRect(), state.project);
}

function snapThreshold() {
  const scale = $('artboard').getBoundingClientRect().width / state.project.width || 1;
  return Math.max(4, Math.min(18, 8 / scale));
}

function updateGuideDraft(at) {
  const axis = gesture.guide.axis, max = axis === 'x' ? state.project.width : state.project.height;
  const raw = Math.round(at[axis]);
  state.draftGuide = { axis, position: raw >= 0 && raw <= max ? raw : null };
  paint();
}

function beginRulerDrag(axis, target) {
  return event => {
    if (event.button !== 0 || gesture) return;
    if (state.inlineTextId) commitInlineText();
    gesture = { pointer: event.pointerId, guide: { axis, original: null } };
    state.draftGuide = { axis, position: null };
    target.setPointerCapture(event.pointerId); event.preventDefault(); paint();
  };
}

function finishGuideDrag(cancelled) {
  const { axis, original } = gesture.guide, draft = state.draftGuide;
  const max = axis === 'x' ? state.project.width : state.project.height;
  state.draftGuide = null;
  if (cancelled) {
    if (original !== null) state.guides[axis] = addGuidePosition(state.guides[axis], original, max);
  } else if (draft?.position !== null && draft?.position !== undefined) {
    state.guides[axis] = addGuidePosition(state.guides[axis], draft.position, max);
  }
  notify();
}

/** Start a region gesture on the one image layer it applies to; an ambiguous target is refused before any drawing. */
function beginRegion(event, at) {
  try {
    const layer = targetImageLayer(state.project, state.selected, at);
    state.selected = layer.id; error('');
    if (!event.shiftKey && $('regionShape').value === 'wand') {
      const asset = state.project.images[layer.assetId];
      const source = canvasToSource(layer, asset, at);
      if (source.x < 0 || source.y < 0 || source.x > asset.width || source.y > asset.height) {
        throw new Error('Tap directly inside the image to select an object.');
      }
      const { data, gw, gh, sourceW, sourceH } = sampleImageLayer(layer);
      const tolerance = Number($('regionTolerance')?.value ?? 32);
      const { points } = extractRegionAtPoint(data, gw, gh, source.x, source.y, { tolerance, targetWidth: sourceW, targetHeight: sourceH });
      state.region = selectionFromSourcePoints(state.project, layer.id, points, { kind: 'wand' });
      $('artboard').focus(); event.preventDefault(); notify(); return;
    }
    notify();
    gesture = { pointer: event.pointerId, region: true, layerId: layer.id, box: event.shiftKey || $('regionShape').value === 'box', ellipse: !event.shiftKey && $('regionShape').value === 'ellipse', points: [at] };
    capture($('artboard'), event.pointerId); $('artboard').focus(); event.preventDefault();
  } catch (failure) { error(failure.message); }
}

function ellipsePoints(first, last) {
  const center = { x: (first.x + last.x) / 2, y: (first.y + last.y) / 2 };
  return Array.from({ length: 64 }, (_, index) => ({
    x: center.x + Math.abs(last.x - first.x) / 2 * Math.cos(index * Math.PI / 32),
    y: center.y + Math.abs(last.y - first.y) / 2 * Math.sin(index * Math.PI / 32) }));
}

function moveRegion(at) {
  const last = gesture.points.at(-1);
  if (Math.hypot(at.x - last.x, at.y - last.y) >= 2 && gesture.points.length < 20000) gesture.points.push(at);
  if (gesture.ellipse) { paint(); paintRegionDraft(ellipsePoints(gesture.points[0], at), false); return; }
  paint(); paintRegionDraft(gesture.box ? [gesture.points[0], at] : gesture.points, gesture.box);
}

/** A click (no real drag) selects the whole visible image; otherwise the lasso or box becomes the region. */
function finishRegion() {
  const xs = gesture.points.map(item => item.x), ys = gesture.points.map(item => item.y);
  const dragged = Math.max(...xs) - Math.min(...xs) >= 4 || Math.max(...ys) - Math.min(...ys) >= 4;
  const points = gesture.ellipse ? ellipsePoints(gesture.points[0], gesture.points.at(-1))
    : gesture.box ? [gesture.points[0], gesture.points.at(-1)] : gesture.points;
  state.region = !dragged ? selectionFromLayer(state.project, gesture.layerId)
    : selectionFromCanvas(state.project, gesture.layerId, points, { kind: gesture.box ? 'box' : 'lasso' });
  error(''); notify();
}
function rotate(x, y, radians) { return { x: x * Math.cos(radians) - y * Math.sin(radians), y: x * Math.sin(radians) + y * Math.cos(radians) }; }

const PERSP_BASE = { tl: { x: 0, y: 0 }, tr: { x: 1, y: 0 }, br: { x: 1, y: 1 }, bl: { x: 0, y: 1 } };

function perspectiveCornerAt(layer, at) {
  if (!layer || layer.locked || !layer.visible || layer.type === 'adjustment') return null;
  const quad = perspectiveQuad(layer.perspective), rad = layer.rotation * Math.PI / 180;
  const hitRadius = 18 * state.project.width / ($('artboard').getBoundingClientRect().width || state.project.width);
  for (let i = 0; i < 4; i++) {
    const pt = rotate((quad[i].x - 0.5) * layer.w, (quad[i].y - 0.5) * layer.h, rad);
    if (Math.hypot(at.x - (layer.x + layer.w / 2 + pt.x), at.y - (layer.y + layer.h / 2 + pt.y)) <= hitRadius) return PERSPECTIVE_CORNERS[i];
  }
  return null;
}

function perspectiveDragPatch(layer, corner, at) {
  const local = rotate(at.x - layer.x - layer.w / 2, at.y - layer.y - layer.h / 2, -layer.rotation * Math.PI / 180);
  const base = PERSP_BASE[corner];
  const clamp = v => Math.round(Math.max(-0.45, Math.min(0.45, v)) * 10000) / 10000;
  const cur = layer.perspective ?? {};
  const next = Object.fromEntries(PERSPECTIVE_CORNERS.map(k => [k, { x: cur[k]?.x ?? 0, y: cur[k]?.y ?? 0 }]));
  next[corner] = { x: clamp(local.x / layer.w + 0.5 - base.x), y: clamp(local.y / layer.h + 0.5 - base.y) };
  return isValidConvexQuad(perspectiveQuad(next)) ? { perspective: next } : null;
}

function onHandle(layer, at) {
  if (!layer || layer.locked || !layer.visible) return false;
  const corner = rotate(layer.w / 2, layer.h / 2, layer.rotation * Math.PI / 180);
  const size = 14 * state.project.width / $('artboard').getBoundingClientRect().width;
  return Math.hypot(at.x - layer.x - layer.w / 2 - corner.x, at.y - layer.y - layer.h / 2 - corner.y) <= size;
}

function onMultiHandle(bounds, at) {
  if (!bounds) return false;
  const size = 14 * state.project.width / $('artboard').getBoundingClientRect().width;
  return Math.hypot(at.x - (bounds.x + bounds.w), at.y - (bounds.y + bounds.h)) <= size;
}

function normalizedMarquee(a, b) {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) };
}

function applyPatches(project, patches) {
  let doc = project;
  for (const item of patches) doc = applyOperation(doc, { type: 'update', id: item.id, patch: item.patch });
  return doc;
}

function brushPoint(at) {
  const asset = gesture.original.images[gesture.layer.assetId], source = canvasToSource(gesture.layer, asset, at);
  return { x: Math.max(0, Math.min(asset.width, source.x)), y: Math.max(0, Math.min(asset.height, source.y)) };
}

function brushPatch() {
  const asset = gesture.original.images[gesture.layer.assetId];
  const mask = gesture.layer.mask ?? { enabled: true, inverted: false, feather: 0,
    points: [{ x: 0, y: 0 }, { x: asset.width, y: 0 }, { x: asset.width, y: asset.height }, { x: 0, y: asset.height }] };
  const mode = mask.inverted ? (gesture.brush === 'add' ? 'subtract' : 'add') : gesture.brush;
  return { mask: { ...mask, enabled: true, operations: [...(mask.operations ?? []),
    { kind: 'brush', mode, points: gesture.points, size: gesture.size, opacity: gesture.opacity }] } };
}

function beginBrush(event, at) {
  const selected = selectedLayer(), layer = selected ? worldLayer(state.project, selected) : null;
  if (!layer || layer.type !== 'image' || layer.locked || !layer.visible) { error('Select an unlocked, visible image to paint its mask.'); return; }
  gesture = { pointer: event.pointerId, original: state.project, layer, brush: state.maskBrush,
    size: Number($('maskBrushSize').value), opacity: Number($('maskBrushOpacity').value), points: [] };
  gesture.points.push(brushPoint(at));
  try { applyOperation(gesture.original, { type: 'update', id: layer.id, patch: brushPatch() }); }
  catch (failure) { gesture = null; error(failure.message); return; }
  capture($('artboard'), event.pointerId); $('artboard').focus(); event.preventDefault();
}

function retouchPatch() {
  const stroke = gesture.retouch === 'clone'
    ? { kind: 'clone', radius: gesture.radius, source: gesture.source, points: gesture.points }
    : { kind: 'heal', radius: gesture.radius, points: gesture.points };
  return { retouch: [...(gesture.layer.retouch ?? []), stroke] };
}

function beginRetouch(event, at) {
  const selected = selectedLayer(), layer = selected ? worldLayer(state.project, selected) : null;
  if (!layer || layer.type !== 'image' || layer.locked || !layer.visible) { error('Select an unlocked, visible image to retouch.'); return; }
  const asset = state.project.images[layer.assetId], sourcePt = canvasToSource(layer, asset, at);
  const clamped = { x: Math.max(0, Math.min(asset.width, sourcePt.x)), y: Math.max(0, Math.min(asset.height, sourcePt.y)) };
  if (state.retouchTool === 'clone' && event.altKey) {
    state.retouchSource = clamped;
    if ($('retouchSourceX')) $('retouchSourceX').value = String(Math.round(clamped.x));
    if ($('retouchSourceY')) $('retouchSourceY').value = String(Math.round(clamped.y));
    error(''); event.preventDefault(); notify(); return;
  }
  const radius = Math.max(1, Math.min(128, Number($('retouchRadius')?.value ?? 18) || 18));
  const rawSrc = state.retouchSource ?? { x: Number($('retouchSourceX')?.value ?? 0) || 0, y: Number($('retouchSourceY')?.value ?? 0) || 0 };
  const source = { x: Math.max(0, Math.min(asset.width, rawSrc.x)), y: Math.max(0, Math.min(asset.height, rawSrc.y)) };
  gesture = { pointer: event.pointerId, original: state.project, layer, retouch: state.retouchTool, radius, source, points: [clamped] };
  try { paint(applyOperation(gesture.original, { type: 'update', id: layer.id, patch: retouchPatch() })); }
  catch (failure) { gesture = null; error(failure.message); return; }
  capture($('artboard'), event.pointerId); $('artboard').focus(); event.preventDefault();
}

function openInlineText(layer) {
  const input = $('inlineTextEditor');
  if (!input) return;
  state.selected = layer.id; state.inlineTextId = layer.id;
  inlineOriginal = layer.text; closingInline = false;
  input.value = layer.text; input.hidden = false;
  notify();
  input.focus();
  input.setSelectionRange(input.value.length, input.value.length);
}

function commitInlineText() {
  if (closingInline || !state.inlineTextId) return;
  const input = $('inlineTextEditor');
  const id = state.inlineTextId, original = inlineOriginal, nextText = input ? input.value : original;
  closingInline = true; state.inlineTextId = null;
  if (input) input.hidden = true;
  try {
    const layer = state.project.layers.find(item => item.id === id);
    if (canEdit() && layer?.type === 'text' && !worldLayer(state.project, layer).locked && nextText !== original) {
      edit({ type: 'update', id, patch: { text: nextText } });
    } else notify();
  } catch (failure) { error(failure.message); notify(); }
  finally { closingInline = false; }
}

function cancelInlineText() {
  if (closingInline || !state.inlineTextId) return;
  const input = $('inlineTextEditor');
  closingInline = true; state.inlineTextId = null;
  try {
    if (input) { input.value = inlineOriginal; input.hidden = true; }
    notify();
    $('artboard').focus();
  } finally { closingInline = false; }
}

function doubleClick(event) {
  if (!canEdit() || state.draw || state.regionMode || state.maskBrush || state.retouchTool || state.vectorMode) return;
  const top = hitTest(state.project, point(event), { tolerance: 5, includeLocked: true });
  if (!top || top.type !== 'text' || worldLayer(state.project, top).locked) return;
  event.preventDefault();
  openInlineText(top);
}

function beginEmptyCanvas(event, at) {
  const hitGuide = nearestGuide(state.guides, at, snapThreshold());
  if (hitGuide) {
    state.guides[hitGuide.axis] = removeGuidePosition(state.guides[hitGuide.axis], hitGuide.position);
    state.draftGuide = { axis: hitGuide.axis, position: hitGuide.position };
    gesture = { pointer: event.pointerId, guide: { axis: hitGuide.axis, original: hitGuide.position } };
    capture($('artboard'), event.pointerId); event.preventDefault(); notify(); return;
  }
  if (!event.shiftKey) setSelection([]);
  state.marquee = normalizedMarquee(at, at);
  gesture = { pointer: event.pointerId, marquee: { start: at, additive: event.shiftKey } };
  capture($('artboard'), event.pointerId); $('artboard').focus(); event.preventDefault(); notify();
}

function begin(event) {
  if (state.inlineTextId) commitInlineText();
  if (pinch || pinchGuard || activeTouches.size >= 2) return;
  if (event.button !== 0 || gesture || !canEdit()) return;
  if (state.maskBrush) { beginBrush(event, point(event)); return; }
  if (state.retouchTool) { beginRetouch(event, point(event)); return; }
  if (state.regionMode) { beginRegion(event, point(event)); return; }
  const at = point(event), ids = activeSelectionIds(), selected = selectedLayer();
  if (!state.draw && state.perspectiveMode && ids.length <= 1 && selected && !parentGroup(state.project, selected.id)) {
    const corner = perspectiveCornerAt(selected, at);
    if (corner) {
      gesture = { pointer: event.pointerId, at, layer: selected, perspCorner: corner, original: state.project, patch: null };
      capture($('artboard'), event.pointerId); $('artboard').focus(); event.preventDefault(); return;
    }
  }
  if (!state.draw && ids.length > 1) {
    const bounds = selectionBounds(state.project, ids);
    if (onMultiHandle(bounds, at) && multiMovePatches(state.project, ids, 0, 0).length) {
      gesture = { pointer: event.pointerId, at, multiResize: true, ids, bounds, original: state.project, nextDoc: null };
      capture($('artboard'), event.pointerId); $('artboard').focus(); event.preventDefault(); return;
    }
  }
  const resize = ids.length <= 1 && !parentGroup(state.project, selected?.id) && onHandle(selected, at);
  const layer = resize ? selected : hitTest(state.project, at, { tolerance: 5 });
  if (!state.draw && !layer) { beginEmptyCanvas(event, at); return; }
  if (!state.draw && layer && event.shiftKey) { toggleSelection(layer.id); $('artboard').focus(); event.preventDefault(); notify(); return; }
  if (!state.draw && layer && !resize && ids.length > 1 && ids.includes(layer.id)) {
    const bounds = selectionBounds(state.project, ids);
    gesture = { pointer: event.pointerId, at, multiMove: true, ids, bounds, original: state.project, nextDoc: null };
    capture($('artboard'), event.pointerId); $('artboard').focus(); event.preventDefault(); return;
  }
  setSelection(state.draw || !layer ? [] : [layer.id]); notify();
  if (!state.draw && !layer) return;
  gesture = { pointer: event.pointerId, at, layer, resize, original: state.project, points: [at], patch: null };
  capture($('artboard'), event.pointerId); $('artboard').focus(); event.preventDefault();
}

function resizePatch(layer, dx, dy) {
  const angle = layer.rotation * Math.PI / 180, local = rotate(dx, dy, -angle);
  const w = Math.min(32768, Math.max(1, layer.w + local.x)), h = layer.type === 'group' ? w * layer.baseHeight / layer.baseWidth : Math.min(32768, Math.max(1, layer.h + local.y));
  const delta = rotate((w - layer.w) / 2, (h - layer.h) / 2, angle);
  return { w, h, x: layer.x + delta.x - (w - layer.w) / 2, y: layer.y + delta.y - (h - layer.h) / 2 };
}

function strokeLayer() {
  const { width, height } = gesture.original;
  return { id: 'drawing-preview', type: 'freehand', name: 'Drawing', x: 0, y: 0, w: width, h: height,
    stroke: '#7c3aed', strokeWidth: 5, points: gesture.points.map(at => ({ x: Math.min(1, Math.max(0, at.x / width)), y: Math.min(1, Math.max(0, at.y / height)) })) };
}

function moveMulti(at) {
  const dx = at.x - gesture.at.x, dy = at.y - gesture.at.y;
  state.activeGuides = [];
  if (gesture.multiResize) {
    const nextW = Math.max(10, gesture.bounds.w + dx), nextH = Math.max(10, gesture.bounds.h + dy);
    const patches = multiResizePatches(gesture.original, gesture.ids, gesture.bounds, nextW, nextH);
    gesture.nextDoc = patches.length ? applyPatches(gesture.original, patches) : null;
    if (gesture.nextDoc) paint(gesture.nextDoc);
    return;
  }
  let mx = dx, my = dy;
  if ($('snapGrid').checked) {
    const step = Number($('snapSpacing').value);
    if (Number.isFinite(step) && step >= 1 && step <= 100) {
      mx = Math.round((gesture.bounds.x + dx) / step) * step - gesture.bounds.x;
      my = Math.round((gesture.bounds.y + dy) / step) * step - gesture.bounds.y;
    }
  }
  const snapped = snapLayerToGuides(gesture.original, gesture.ids,
    { x: gesture.bounds.x + mx, y: gesture.bounds.y + my, w: gesture.bounds.w, h: gesture.bounds.h },
    { guides: state.guides, smartGuides: state.smartGuides, threshold: snapThreshold() });
  mx = snapped.x - gesture.bounds.x; my = snapped.y - gesture.bounds.y;
  state.activeGuides = snapped.activeGuides;
  const patches = multiMovePatches(gesture.original, gesture.ids, mx, my);
  gesture.nextDoc = patches.length ? applyPatches(gesture.original, patches) : null;
  if (gesture.nextDoc) paint(gesture.nextDoc);
}

function move(event) {
  if (pinch || pinchGuard || activeTouches.size >= 2) return;
  if (!gesture || event.pointerId !== gesture.pointer) return;
  const at = point(event);
  try {
    if (gesture.guide) { updateGuideDraft(at); return; }
    if (gesture.marquee) { state.marquee = normalizedMarquee(gesture.marquee.start, at); paint(); return; }
    if (gesture.multiMove || gesture.multiResize) { moveMulti(at); return; }
    if (gesture.brush) {
      if (gesture.points.length < 2000) gesture.points.push(brushPoint(at));
      gesture.patch = brushPatch(); paint(applyOperation(gesture.original, { type: 'update', id: gesture.layer.id, patch: gesture.patch })); return;
    }
    if (gesture.retouch) {
      const next = brushPoint(at), last = gesture.points.at(-1);
      if (gesture.points.length < 128 && Math.hypot(next.x - last.x, next.y - last.y) >= 2) gesture.points.push(next);
      gesture.patch = retouchPatch(); paint(applyOperation(gesture.original, { type: 'update', id: gesture.layer.id, patch: gesture.patch })); return;
    }
    if (gesture.perspCorner) {
      const patch = perspectiveDragPatch(gesture.layer, gesture.perspCorner, at);
      if (patch) { gesture.patch = patch; paint(applyOperation(gesture.original, { type: 'update', id: gesture.layer.id, patch })); }
      return;
    }
    if (gesture.region) { moveRegion(at); return; }
    if (state.draw) {
      if (gesture.points.length < 10000) gesture.points.push(at);
      paint(applyOperation(gesture.original, { type: 'add', layer: strokeLayer() })); return;
    }
    const { layer } = gesture, dx = at.x - gesture.at.x, dy = at.y - gesture.at.y;
    gesture.patch = gesture.resize ? resizePatch(layer, dx, dy) : { x: layer.x + dx, y: layer.y + dy };
    state.activeGuides = [];
    if (!gesture.resize) {
      if ($('snapGrid').checked) {
        const step = Number($('snapSpacing').value); if (Number.isFinite(step) && step >= 1 && step <= 100) { gesture.patch.x = Math.round(gesture.patch.x / step) * step; gesture.patch.y = Math.round(gesture.patch.y / step) * step; }
      }
      const snapped = snapLayerToGuides(gesture.original, layer.id, { x: gesture.patch.x, y: gesture.patch.y, w: layer.w, h: layer.h },
        { guides: state.guides, smartGuides: state.smartGuides, threshold: snapThreshold() });
      gesture.patch.x = snapped.x; gesture.patch.y = snapped.y; state.activeGuides = snapped.activeGuides;
    }
    paint(applyOperation(gesture.original, { type: 'update', id: layer.id, patch: gesture.patch }));
  } catch (failure) { error(failure.message); }
}

function finish(event, cancelled = false) {
  if (!gesture || event.pointerId !== gesture.pointer) return;
  try {
    if (gesture.guide) { finishGuideDrag(cancelled); return; }
    if (gesture.marquee) {
      const box = state.marquee; state.marquee = null;
      if (!cancelled && box && (box.w >= 4 || box.h >= 4)) {
        const hits = layersInMarquee(state.project, box);
        setSelection(gesture.marquee.additive ? [...activeSelectionIds(), ...hits] : hits);
      }
      notify(); return;
    }
    if (gesture.multiMove || gesture.multiResize) { if (!cancelled && gesture.nextDoc) commitDocument(gesture.nextDoc); return; }
    if (gesture.brush) { if (!cancelled) edit({ type: 'update', id: gesture.layer.id, patch: brushPatch() }); }
    else if (gesture.retouch) { if (!cancelled) edit({ type: 'update', id: gesture.layer.id, patch: retouchPatch() }); }
    else if (gesture.region) { if (!cancelled) finishRegion(); }
    else if (!cancelled && state.draw) edit({ type: 'add', layer: { ...strokeLayer(), id: crypto.randomUUID() } });
    else if (!cancelled && gesture.patch) edit({ type: 'update', id: gesture.layer.id, patch: gesture.patch });
  } catch (failure) { error(failure.message); }
  finally { gesture = null; state.activeGuides = []; state.draftGuide = null; state.marquee = null; paint(); }
}

function keyboardMulti(event, key, ids) {
  if (['delete', 'backspace'].includes(key)) {
    event.preventDefault();
    let doc = state.project;
    for (const id of ids) { const l = doc.layers.find(x => x.id === id); if (l && !l.locked) doc = applyOperation(doc, { type: 'remove', id }); }
    if (doc !== state.project) { setSelection([]); commitDocument(doc); }
    return;
  }
  const delta = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }[key];
  if (!delta) return;
  event.preventDefault();
  const step = event.shiftKey ? 10 : 1, patches = multiMovePatches(state.project, ids, delta[0] * step, delta[1] * step);
  if (patches.length) commitDocument(applyPatches(state.project, patches));
}

function keyboard(event) {
  if (event.target.closest('input,textarea,select,[contenteditable]') || document.querySelector('dialog[open]')) return;
  const key = event.key.toLowerCase(), modifier = event.ctrlKey || event.metaKey;
  if (modifier && key === 'c' && !window.getSelection?.()?.toString() && activeSelectionIds().length) {
    event.preventDefault(); copySelectedLayers(); return;
  }
  if (!canEdit()) return;
  if (key === 'escape' && (state.region || state.regionMode || state.maskBrush || state.retouchTool || state.perspectiveMode)) { event.preventDefault(); state.region = null; state.regionMode = false; state.maskBrush = ''; state.retouchTool = ''; state.perspectiveMode = false; notify(); return; }
  if (modifier && ['z', 'y', 's'].includes(key)) {
    event.preventDefault(); if (key === 's') { $('saveProject').click(); return; }
    state.project = key === 'y' || event.shiftKey ? state.history.redo() : state.history.undo(); notify(); return;
  }
  const ids = activeSelectionIds();
  if (ids.length > 1) { keyboardMulti(event, key, ids); return; }
  const layer = selectedLayer(); if (!layer || layer.locked) return;
  if (['delete', 'backspace'].includes(key)) { event.preventDefault(); edit({ type: 'remove', id: layer.id }); }
  const delta = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }[key];
  if (delta && layer.type !== 'adjustment') { event.preventDefault(); const step = event.shiftKey ? 10 : 1; edit({ type: 'update', id: layer.id, patch: { x: layer.x + delta[0] * step, y: layer.y + delta[1] * step } }); }
}

function cancelActiveCanvasGesture() {
  if (!gesture) return;
  const pointerId = gesture.pointer;
  finish({ pointerId }, true);
}

function activeTouchPair() {
  const iter = activeTouches.values();
  const a = iter.next().value, b = iter.next().value;
  return a && b ? [a, b] : null;
}

function viewportPointerDown(event) {
  if (event.pointerType !== 'touch' && activeTouches.size === 0) return;
  if (event.pointerType !== 'touch') return;
  activeTouches.set(event.pointerId, { x: event.clientX, y: event.clientY });
  if (!shouldCancelSinglePointerGesture(activeTouches.size)) return;
  cancelActiveCanvasGesture();
  pinchGuard = true;
  const pair = activeTouchPair(), viewport = $('canvasViewport');
  if (!pair || !viewport) return;
  const metrics = twoPointerMetrics(pair[0], pair[1]), rect = viewport.getBoundingClientRect();
  pinch = {
    scale: currentZoomScale(), scrollLeft: viewport.scrollLeft, scrollTop: viewport.scrollTop,
    viewportLeft: rect.left, viewportTop: rect.top, ...metrics,
  };
  event.preventDefault();
}

function viewportPointerMove(event) {
  if (!activeTouches.has(event.pointerId)) return;
  activeTouches.set(event.pointerId, { x: event.clientX, y: event.clientY });
  if (!pinch || activeTouches.size < 2) return;
  const pair = activeTouchPair(), viewport = $('canvasViewport');
  if (!pair || !viewport) return;
  event.preventDefault();
  const next = computePinchPanFrame(pinch, twoPointerMetrics(pair[0], pair[1]));
  state.viewportZoom = next.scale;
  fitCanvas();
  paint();
  viewport.scrollLeft = next.scrollLeft;
  viewport.scrollTop = next.scrollTop;
}

function viewportPointerEnd(event) {
  if (!activeTouches.has(event.pointerId)) return;
  activeTouches.delete(event.pointerId);
  if (activeTouches.size < 2) pinch = null;
  if (activeTouches.size === 0) pinchGuard = false;
}

function viewportWheel(event) {
  if (!event.ctrlKey && !event.metaKey) return;
  const viewport = $('canvasViewport');
  if (!viewport) return;
  event.preventDefault();
  const rect = viewport.getBoundingClientRect();
  const next = computeWheelZoomFrame({
    scale: currentZoomScale(), scrollLeft: viewport.scrollLeft, scrollTop: viewport.scrollTop,
    viewportLeft: rect.left, viewportTop: rect.top,
  }, event.clientX, event.clientY, event.deltaY);
  state.viewportZoom = next.scale;
  fitCanvas();
  paint();
  viewport.scrollLeft = next.scrollLeft;
  viewport.scrollTop = next.scrollTop;
}

export function bindInteractions() {
  const viewport = $('canvasViewport');
  if (viewport) {
    viewport.addEventListener('pointerdown', viewportPointerDown, { capture: true });
    viewport.addEventListener('pointermove', viewportPointerMove, { capture: true });
    viewport.addEventListener('pointerup', viewportPointerEnd, { capture: true });
    viewport.addEventListener('pointercancel', viewportPointerEnd, { capture: true });
    viewport.addEventListener('wheel', viewportWheel, { passive: false });
  }
  $('artboard').addEventListener('pointerdown', begin); $('artboard').addEventListener('pointermove', move);
  $('artboard').addEventListener('pointerup', event => finish(event));
  $('artboard').addEventListener('pointercancel', event => finish(event, true));
  $('artboard').addEventListener('lostpointercapture', event => finish(event, true));
  $('artboard').addEventListener('dblclick', doubleClick);
  for (const [id, axis] of [['rulerX', 'y'], ['rulerY', 'x']]) {
    const ruler = $(id);
    if (!ruler) continue;
    ruler.addEventListener('pointerdown', beginRulerDrag(axis, ruler));
    ruler.addEventListener('pointermove', move);
    ruler.addEventListener('pointerup', event => finish(event));
    ruler.addEventListener('pointercancel', event => finish(event, true));
    ruler.addEventListener('lostpointercapture', event => finish(event, true));
  }
  const inline = $('inlineTextEditor');
  if (inline) {
    inline.addEventListener('blur', () => commitInlineText());
    inline.addEventListener('keydown', event => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); cancelInlineText(); }
      else if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); commitInlineText(); $('artboard').focus(); }
    });
  }
  document.addEventListener('keydown', handle(keyboard));
}
