import { state, subscribe, dirty } from './editor-state.mjs';
import { resolveSelection, selectionSummary } from './region-select.mjs';

const clipped = (value, limit) => typeof value === 'string' ? value.slice(0, limit) : '';
let bound = null;
let pending = null;

/** A region is described by its size and target only; a stale one says why instead of how it looked. */
function regionFields() {
  if (!state.region) return {};
  const summary = selectionSummary(state.region), fields = { regionKind: summary.kind, regionLayerId: clipped(summary.layerId, 100),
    regionX: summary.x, regionY: summary.y, regionWidth: summary.width, regionHeight: summary.height, regionArea: summary.area, regionPoints: summary.points };
  try { resolveSelection(state.project, state.region); return { ...fields, regionState: 'ready' }; }
  catch (failure) { return { ...fields, regionState: 'stale', regionIssue: clipped(failure.message, 160) }; }
}

function textContextFields(layer) {
  return {
    text: clipped(layer.text, 1000),
    align: layer.align ?? 'left',
    ...(layer.italic ? { italic: true } : {}),
    ...(layer.underline ? { underline: true } : {}),
    ...(layer.lineHeight !== undefined ? { lineHeight: layer.lineHeight } : {}),
    ...(layer.letterSpacing !== undefined ? { letterSpacing: layer.letterSpacing } : {}),
    ...(layer.stroke && layer.strokeWidth > 0 ? { stroke: layer.stroke, strokeWidth: layer.strokeWidth } : {}),
  };
}

function paintContextFields(layer) {
  return {
    flipX: Boolean(layer.flipX), flipY: Boolean(layer.flipY),
    ...(layer.blendMode ? { blendMode: layer.blendMode } : {}),
    ...(layer.shadow ? { shadow: { ...layer.shadow } } : {}),
    ...(layer.glow ? { glow: { ...layer.glow } } : {}),
  };
}

function colorContextFields(layer) {
  return {
    ...(layer.hue !== undefined ? { hue: layer.hue } : {}),
    ...(layer.vibrance !== undefined ? { vibrance: layer.vibrance } : {}),
    ...(layer.temperature !== undefined ? { temperature: layer.temperature } : {}),
    ...(layer.sharpen !== undefined ? { sharpen: layer.sharpen } : {}),
  };
}

function shapeContextFields(layer) {
  return {
    ...(layer.shape ? { shape: layer.shape } : {}),
    ...(layer.radius !== undefined ? { radius: layer.radius } : {}),
    ...(layer.sides !== undefined ? { sides: layer.sides } : {}),
    ...(layer.starPoints !== undefined ? { starPoints: layer.starPoints } : {}),
    ...(layer.innerRadius !== undefined ? { innerRadius: layer.innerRadius } : {}),
  };
}

/** Context describes the visible selection, never image bytes, asset URLs or the whole document. */
export function editorSnapshot(reason) {
  const base = { surface: 'create-editor', can: [], customOps: [], fields: { readOnly: true, available: false } };
  if (reason) return { ...base, digest: `Image editor context unavailable: ${reason}.` };
  if (state.loading || !state.permissions.view || !(state.id ? state.permissions.read : state.permissions.create)) return editorSnapshot('not readable');
  if (document.querySelector('dialog[open]')) return editorSnapshot('dialog open');
  const project = state.project;
  const selected = project.layers.find(layer => layer.id === state.selected && layer.visible);
  const fields = { readOnly: true, available: true, revision: state.revision, canvasWidth: project.width,
    canvasHeight: project.height, layerCount: project.layers.length, saved: Boolean(state.id), draft: dirty(), ...regionFields() };
  if (selected) Object.assign(fields, { layerId: clipped(selected.id, 100), layerType: selected.type,
    layerName: clipped(selected.name, 120), locked: selected.locked,
    x: selected.x, y: selected.y, width: selected.w, height: selected.h,
    ...(selected.type !== 'adjustment' ? paintContextFields(selected) : {}),
    ...(['image', 'adjustment'].includes(selected.type) ? colorContextFields(selected) : {}),
    ...(['rect', 'ellipse'].includes(selected.type) ? shapeContextFields(selected) : {}),
    ...(selected.type === 'text' ? textContextFields(selected) : {}) });
  const region = !fields.regionKind ? '' : fields.regionState === 'ready'
    ? ` Region selected (${fields.regionKind}, ${fields.regionWidth} × ${fields.regionHeight} source pixels).` : ' The selected region must be reselected.';
  return { ...base, title: clipped(project.name, 160), ...(state.id ? { recordId: clipped(state.id, 120) } : {}),
    digest: (selected ? `Selected ${selected.type} layer.` : 'Image editor open. No visible layer selected.') + region
      + ' The concierge edits this saved project through its project tools; bridge messages only describe the screen.', fields };
}

/** Request refresh is the only accepted inbound action; generic field/custom mutation handlers are not attached. */
function refreshRequest(event, publish) {
  const data = event.data;
  if (event.source !== window.parent || event.origin !== location.origin) return;
  if (data?.channel !== 'oshal-surface-bridge' || data.v !== 1 || data.app !== 'create') return;
  if (data.op === 'custom' && data.name === 'request_context') publish(true);
}

/** Use the shared emitter without copying its protocol implementation or enabling mutation listeners. */
async function connect() {
  const { createSurfaceBridgeClient } = await import('/shared/ui/js/surface-bridge-client.js');
  const bridge = createSurfaceBridgeClient({ app: 'create' });
  let previous = '', epoch = 0, stopped = false;
  const publish = (force = false, reason) => {
    if (stopped) return;
    const value = editorSnapshot(reason), signature = JSON.stringify(value);
    if (!force && signature === previous) return;
    previous = signature; value.fields.contextEpoch = ++epoch; bridge.emitContext(value);
  };
  const unsubscribe = subscribe(() => publish());
  const messages = event => refreshRequest(event, publish);
  const observer = new MutationObserver(() => publish());
  observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['open'] });
  const dispose = event => {
    if (stopped) return;
    publish(true, 'closed'); stopped = true; unsubscribe(); observer.disconnect();
    window.removeEventListener('message', messages); window.removeEventListener('pagehide', dispose); bound = null;
    if (event?.persisted) window.addEventListener('pageshow', () => {
      void bindEditorContext().catch(() => console.warn('[Create] Shared screen context is unavailable.'));
    }, { once: true });
  };
  window.addEventListener('message', messages); window.addEventListener('pagehide', dispose);
  bound = dispose; publish(true); return dispose;
}

/** Deduplicate startup/restore requests, including callers awaiting the same shared-module import. */
export function bindEditorContext() {
  if (bound) return Promise.resolve(bound);
  if (window.parent === window) return Promise.resolve(() => {});
  pending ??= connect().finally(() => { pending = null; });
  return pending;
}
