import { $, state, canEdit, dirty, edit, notify, error, activeSelectionIds, setSelection, toggleSelection } from './editor-state.mjs';
import { autosaveReady, hasContent } from './editor-projects.mjs';
import { hasLayerClipboard } from './editor-files.mjs';
import { parentGroup, rulerTickStep, selectionBounds, worldLayer } from './group-geometry.mjs';
import { renderProject, loadProjectImages } from './renderer.mjs';
import { hasPerspective, hasWarp, perspectiveQuad } from './transform-warp.mjs';
import { formatAttributionSummary } from './stock-catalog.mjs';
import { clampZoomScale, computeFitScale, formatZoomPercent } from './touch-viewport.mjs';
import { resolveSelection, selectionSummary } from './region-select.mjs';
let imageSignature = '', loadingImages = 0, imageAbort;
export const selectedLayer = () => state.project.layers.find(layer => layer.id === state.selected);

/** Sample an unlocked image layer's loaded bitmap onto a <=512px RGBA buffer for deterministic segmentation. */
export function sampleImageLayer(layer) {
  const bitmap = state.images.get(layer.assetId);
  if (!bitmap) throw new Error('Wait for the image to finish loading first.');
  const entry = state.project.images[layer.assetId];
  const sourceW = entry?.width || bitmap.naturalWidth || bitmap.width;
  const sourceH = entry?.height || bitmap.naturalHeight || bitmap.height;
  const longest = Math.max(sourceW, sourceH), scale = longest > 512 ? 512 / longest : 1;
  const gw = Math.max(2, Math.round(sourceW * scale)), gh = Math.max(2, Math.round(sourceH * scale));
  const scratch = document.createElement('canvas'); scratch.width = gw; scratch.height = gh;
  const ctx = scratch.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0, gw, gh);
  return { data: ctx.getImageData(0, 0, gw, gh).data, gw, gh, sourceW, sourceH };
}

/** Resolve the active CSS pixel scale for the canvas artboard without mutating project coordinates. */
export function currentZoomScale() {
  const viewport = $('canvasViewport'), { width, height } = state.project;
  if (typeof state.viewportZoom === 'number' && Number.isFinite(state.viewportZoom)) return clampZoomScale(state.viewportZoom);
  const zoomEl = $('zoom');
  if (!zoomEl || zoomEl.value === 'fit' || zoomEl.value === 'custom') {
    return computeFitScale(viewport?.clientWidth || width, viewport?.clientHeight || height, width, height, state.rulers);
  }
  return clampZoomScale(Number(zoomEl.value) || 1);
}

function syncZoomSelect(scale) {
  const zoomEl = $('zoom');
  if (!zoomEl) return;
  let custom = $('zoomCustomOption');
  if (typeof state.viewportZoom === 'number' && Number.isFinite(state.viewportZoom)) {
    if (!custom) {
      custom = document.createElement('option');
      custom.id = 'zoomCustomOption';
      custom.value = 'custom';
      zoomEl.append(custom);
    }
    custom.hidden = false;
    custom.textContent = formatZoomPercent(scale);
    zoomEl.value = 'custom';
  } else if (custom) {
    custom.hidden = true;
    if (zoomEl.value === 'custom') zoomEl.value = 'fit';
  }
}

/** Fit the display without reducing export resolution or changing project coordinates. */
export function fitCanvas() {
  const viewport = $('canvasViewport'), { width, height } = state.project;
  const scale = currentZoomScale();
  $('canvasFrame').style.width = `${width * scale}px`; $('canvasFrame').style.height = `${height * scale}px`;
  if (viewport) viewport.dataset.zoom = String(Math.round(scale * 1000) / 1000);
  syncZoomSelect(scale);
  renderRulers(scale);
  syncInlineTextEditor();
}

function drawRulerAxis(canvas, axis, length, scale, ink) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2), bar = 24;
  const cssW = axis === 'x' ? Math.max(1, length * scale) : bar;
  const cssH = axis === 'y' ? Math.max(1, length * scale) : bar;
  canvas.style.width = `${cssW}px`; canvas.style.height = `${cssH}px`;
  canvas.width = Math.max(1, Math.round(cssW * dpr)); canvas.height = Math.max(1, Math.round(cssH * dpr));
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, cssW, cssH);
  ctx.strokeStyle = ink; ctx.fillStyle = ink; ctx.lineWidth = 1; ctx.font = '9px system-ui,sans-serif';
  const { major, minor } = rulerTickStep(scale);
  for (let pos = 0; pos <= length + 1e-6; pos += minor) {
    const px = Math.round(pos * scale) + 0.5, isMajor = Math.abs(pos % major) < 1e-4 || Math.abs(major - (pos % major)) < 1e-4;
    const tick = isMajor ? 10 : 5;
    ctx.beginPath();
    if (axis === 'x') { ctx.moveTo(px, bar); ctx.lineTo(px, bar - tick); }
    else { ctx.moveTo(bar, px); ctx.lineTo(bar - tick, px); }
    ctx.stroke();
    if (!isMajor) continue;
    const label = String(Math.round(pos));
    if (axis === 'x') ctx.fillText(label, px + 2, 10);
    else { ctx.save(); ctx.translate(10, px + 2); ctx.rotate(-Math.PI / 2); ctx.fillText(label, -ctx.measureText(label).width, 0); ctx.restore(); }
  }
}

/** Paint pixel-calibrated horizontal and vertical rulers synced to the current canvas zoom. */
export function renderRulers(scale = $('artboard').getBoundingClientRect().width / state.project.width || 1) {
  const stage = $('rulerStage'), corner = $('rulerCorner'), rx = $('rulerX'), ry = $('rulerY');
  if (!stage || !rx || !ry) return;
  stage.classList.toggle('has-rulers', state.rulers);
  if (corner) corner.hidden = !state.rulers;
  rx.hidden = !state.rulers; ry.hidden = !state.rulers;
  if (!state.rulers) return;
  const ink = getComputedStyle(document.documentElement).getPropertyValue('--text-secondary').trim() || '#64748b';
  drawRulerAxis(rx, 'x', state.project.width, scale, ink);
  drawRulerAxis(ry, 'y', state.project.height, scale, ink);
}

function paintGuides(ctx, project, scale) {
  const showUser = state.rulers || state.guides.x.length > 0 || state.guides.y.length > 0;
  ctx.save();
  if (showUser) {
    ctx.strokeStyle = '#06b6d4'; ctx.lineWidth = 1.5 / scale; ctx.setLineDash([6 / scale, 4 / scale]);
    for (const x of state.guides.x) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, project.height); ctx.stroke(); }
    for (const y of state.guides.y) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(project.width, y); ctx.stroke(); }
  }
  if (state.draftGuide && state.draftGuide.position !== null) {
    const { axis, position } = state.draftGuide;
    ctx.strokeStyle = '#0891b2'; ctx.lineWidth = 2 / scale; ctx.setLineDash([4 / scale, 3 / scale]);
    ctx.beginPath();
    if (axis === 'x') { ctx.moveTo(position, 0); ctx.lineTo(position, project.height); }
    else { ctx.moveTo(0, position); ctx.lineTo(project.width, position); }
    ctx.stroke();
  }
  ctx.setLineDash([]); ctx.lineWidth = 1.75 / scale;
  for (const guide of state.activeGuides) {
    ctx.strokeStyle = guide.kind === 'user' ? '#06b6d4' : '#ec4899';
    ctx.beginPath();
    if (guide.axis === 'x') { ctx.moveTo(guide.position, guide.from); ctx.lineTo(guide.position, guide.to); }
    else { ctx.moveTo(guide.from, guide.position); ctx.lineTo(guide.to, guide.position); }
    ctx.stroke();
  }
  ctx.restore();
}

function outline(ctx, points, closed) {
  const scale = $('artboard').getBoundingClientRect().width / state.project.width || 1;
  ctx.save(); ctx.beginPath(); points.forEach((point, index) => index ? ctx.lineTo(point.x, point.y) : ctx.moveTo(point.x, point.y));
  if (closed) { ctx.closePath(); ctx.fillStyle = 'rgba(124,58,237,0.18)'; ctx.fill('nonzero'); }
  ctx.setLineDash([6 / scale, 4 / scale]); ctx.lineWidth = 2 / scale; ctx.strokeStyle = '#6d28d9'; ctx.stroke(); ctx.restore();
}

/** @description Outline a region the person is still drawing on the overlay canvas only: the lasso path, or the dragged box.
 * @param {{x:number,y:number}[]} points Lasso points, or the two opposite box corners.
 * @param {boolean} box True when the gesture is a box.
 * @returns {void} */
export function paintRegionDraft(points, box) {
  const ctx = $('selection').getContext('2d');
  outline(ctx, box ? [points[0], { x: points[1].x, y: points[0].y }, points[1], { x: points[0].x, y: points[1].y }] : points, box);
}

function paintRegion(ctx, project) {
  if (!state.region) return;
  try { outline(ctx, resolveSelection(project, state.region).canvasPoints, true); } catch { /* A stale region is reported in words by render(); it is not drawn. */ }
}

/** Keep the in-place text editor aligned with the active unlocked text layer across zoom and viewport resizes. */
export function syncInlineTextEditor() {
  const input = $('inlineTextEditor');
  if (!input) return;
  const raw = state.inlineTextId ? state.project.layers.find(layer => layer.id === state.inlineTextId) : null;
  const layer = raw ? worldLayer(state.project, raw) : null;
  if (!layer || layer.type !== 'text' || !layer.visible || layer.locked || !canEdit()) {
    state.inlineTextId = null; input.hidden = true; return;
  }
  const scale = $('artboard').getBoundingClientRect().width / state.project.width || 1;
  Object.assign(input.style, {
    left: `${layer.x * scale}px`, top: `${layer.y * scale}px`,
    width: `${Math.max(24, layer.w * scale)}px`, height: `${Math.max(24, layer.h * scale)}px`,
    transform: layer.rotation ? `rotate(${layer.rotation}deg)` : '',
    fontFamily: layer.fontFamily, fontSize: `${layer.fontSize * scale}px`,
    fontWeight: String(layer.fontWeight), fontStyle: layer.italic ? 'italic' : 'normal',
    textDecoration: layer.underline ? 'underline' : 'none',
    lineHeight: String(layer.lineHeight ?? 1.2), letterSpacing: `${(layer.letterSpacing ?? 0) * scale}px`,
    textAlign: layer.align, color: layer.fill === 'transparent' ? 'var(--text-primary)' : layer.fill,
    opacity: String(layer.opacity),
  });
  input.hidden = false;
}

function paintSelectionOverlay(ctx, project, scale) {
  const size = 8 / scale;
  if (state.marquee) {
    const m = state.marquee;
    ctx.save(); ctx.fillStyle = 'rgba(124,58,237,0.12)'; ctx.strokeStyle = '#6d28d9';
    ctx.lineWidth = 1.5 / scale; ctx.setLineDash([5 / scale, 3 / scale]);
    ctx.fillRect(m.x, m.y, m.w, m.h); ctx.strokeRect(m.x, m.y, m.w, m.h); ctx.restore();
  }
  const ids = activeSelectionIds();
  if (ids.length > 1) {
    ctx.save(); ctx.strokeStyle = 'rgba(109,40,217,0.65)'; ctx.lineWidth = 1.25 / scale;
    for (const id of ids) {
      const raw = project.layers.find(item => item.id === id), l = raw ? worldLayer(project, raw) : null;
      if (!l?.visible || l.type === 'adjustment') continue;
      ctx.save(); ctx.translate(l.x + l.w / 2, l.y + l.h / 2); ctx.rotate(l.rotation * Math.PI / 180);
      ctx.strokeRect(-l.w / 2, -l.h / 2, l.w, l.h); ctx.restore();
    }
    const box = selectionBounds(project, ids);
    if (box) {
      ctx.strokeStyle = '#6d28d9'; ctx.fillStyle = '#ffffff'; ctx.lineWidth = 2 / scale; ctx.setLineDash([6 / scale, 4 / scale]);
      ctx.strokeRect(box.x, box.y, box.w, box.h); ctx.setLineDash([]);
      const movable = ids.some(id => { const raw = project.layers.find(item => item.id === id); return raw && !raw.locked && raw.type !== 'adjustment' && !parentGroup(project, raw.id); });
      if (movable && canEdit()) {
        ctx.fillRect(box.x + box.w - size / 2, box.y + box.h - size / 2, size, size);
        ctx.strokeRect(box.x + box.w - size / 2, box.y + box.h - size / 2, size, size);
      }
    }
    ctx.restore(); return;
  }
  const selected = project.layers.find(item => item.id === state.selected);
  const layer = selected ? worldLayer(project, selected) : null;
  if (!layer?.visible || layer.type === 'adjustment') return;
  ctx.save(); ctx.translate(layer.x + layer.w / 2, layer.y + layer.h / 2); ctx.rotate(layer.rotation * Math.PI / 180);
  ctx.strokeStyle = '#6d28d9'; ctx.fillStyle = '#ffffff'; ctx.lineWidth = 2 / scale;
  ctx.strokeRect(-layer.w / 2, -layer.h / 2, layer.w, layer.h);
  if (state.perspectiveMode && !layer.locked && canEdit()) {
    const quad = perspectiveQuad(layer.perspective).map(pt => ({ x: (pt.x - 0.5) * layer.w, y: (pt.y - 0.5) * layer.h }));
    ctx.strokeStyle = '#0891b2'; ctx.setLineDash([4 / scale, 3 / scale]);
    ctx.beginPath(); quad.forEach((pt, i) => i ? ctx.lineTo(pt.x, pt.y) : ctx.moveTo(pt.x, pt.y)); ctx.closePath(); ctx.stroke();
    ctx.setLineDash([]); ctx.fillStyle = '#ffffff';
    for (const pt of quad) { ctx.fillRect(pt.x - size / 2, pt.y - size / 2, size, size); ctx.strokeRect(pt.x - size / 2, pt.y - size / 2, size, size); }
  } else if (!layer.locked && canEdit()) { ctx.fillRect(layer.w / 2 - size / 2, layer.h / 2 - size / 2, size, size); ctx.strokeRect(layer.w / 2 - size / 2, layer.h / 2 - size / 2, size, size); }
  ctx.restore();
}

/** Paint only from validated state; selection handles never enter exported image pixels. */
export function paint(project = state.project) {
  const canvas = $('artboard'), overlay = $('selection');
  if (canvas.width !== project.width || canvas.height !== project.height) {
    canvas.width = overlay.width = project.width; canvas.height = overlay.height = project.height;
  }
  let layers = project.layers.filter(layer => layer.type !== 'image' || state.images.has(layer.assetId));
  if (project === state.project && state.inlineTextId) layers = layers.filter(layer => layer.id !== state.inlineTextId);
  for (let pass = 0; pass < 6; pass++) {
    const present = new Set(layers.map(layer => layer.id));
    layers = layers.filter(layer => layer.type !== 'adjustment' || layer.scope !== 'layer' || present.has(layer.targetId));
    const ready = new Set(layers.map(layer => layer.id));
    layers = layers.map(layer => layer.type === 'group' ? { ...layer, children: layer.children.filter(id => ready.has(id)) } : layer)
      .filter(layer => layer.type !== 'group' || layer.children.length);
  }
  const preview = { ...project, layers };
  renderProject(canvas.getContext('2d'), preview, { images: state.images });
  const ctx = overlay.getContext('2d'); ctx.clearRect(0, 0, overlay.width, overlay.height);
  const scale = canvas.getBoundingClientRect().width / project.width || 1;
  paintGuides(ctx, project, scale); paintRegion(ctx, project);
  syncInlineTextEditor();
  paintSelectionOverlay(ctx, project, scale);
}

/** Cancel stale asset loads when a different project is opened. */
function refreshImages() {
  const signature = JSON.stringify(state.project.images);
  if (signature === imageSignature) return;
  imageSignature = signature; const generation = ++loadingImages;
  imageAbort?.abort(); imageAbort = new AbortController();
  loadProjectImages(state.project, { signal: imageAbort.signal }).then(images => {
    if (generation === loadingImages) { state.images = images; paint(); renderMask(selectedLayer()); renderRetouch(selectedLayer()); renderRegion(); }
  }).catch(failure => { if (generation === loadingImages) error(failure.message); });
}

function button(label, title, run, disabled = false) {
  const node = document.createElement('button'); node.type = 'button'; node.textContent = label;
  node.title = title; node.setAttribute('aria-label', title); node.disabled = disabled;
  node.onclick = event => { try { run(event); } catch (failure) { error(failure.message); } }; return node;
}

/** Show the topmost layer first, with independent visibility and lock controls. */
function renderLayers() {
  const list = $('layers'); list.replaceChildren(); $('layerCount').textContent = state.project.layers.length;
  const selectedIds = activeSelectionIds(), selectedSet = new Set(selectedIds);
  for (const layer of [...state.project.layers].reverse()) {
    const isSelected = selectedSet.has(layer.id);
    const row = document.createElement('div'); row.className = 'layer-row' + (isSelected ? ' selected' : '');
    row.setAttribute('role', 'listitem'); row.dataset.layerId = layer.id;
    const select = button(layer.name, `Select ${layer.name}`, event => {
      if (event?.shiftKey) toggleSelection(layer.id); else setSelection([layer.id]);
      notify();
    });
    select.className = 'layer-select'; if (parentGroup(state.project, layer.id)) select.textContent = '↳ ' + layer.name; select.setAttribute('aria-pressed', String(isSelected)); row.append(select);
    const attr = layer.type === 'image' ? state.project.images?.[layer.assetId]?.attribution : null;
    if (attr) {
      const pill = document.createElement('span');
      pill.className = 'layer-license-pill';
      pill.textContent = attr.licenseCode || 'Licensed';
      pill.title = formatAttributionSummary(attr);
      row.append(pill);
    }
    const check = document.createElement('input'); check.type = 'checkbox'; check.checked = state.arrangeIds.includes(layer.id) || (selectedIds.length > 1 && isSelected);
    check.setAttribute('aria-label', `Arrange ${layer.name}`);
    check.onchange = () => {
      const next = check.checked ? [...new Set([...state.arrangeIds, layer.id])] : state.arrangeIds.filter(id => id !== layer.id);
      if (next.length >= 2) setSelection(next);
      else { state.arrangeIds = next; if (next.length === 1) setSelection(next); }
      notify();
    };
    row.append(check);
    row.append(button(layer.visible ? '◉' : '○', `${layer.visible ? 'Hide' : 'Show'} ${layer.name}`, () => edit({ type: 'update', id: layer.id, patch: { visible: !layer.visible } }), !canEdit()));
    row.append(button(layer.locked ? '◆' : '◇', `${layer.locked ? 'Unlock' : 'Lock'} ${layer.name}`, () => edit({ type: 'update', id: layer.id, patch: { locked: !layer.locked } }), !canEdit())); list.append(row);
  }
  if (!list.children.length) { const hint = document.createElement('p'); hint.className = 'hint'; hint.textContent = 'Your layers will appear here.'; list.append(hint); }
}

function value(id, next) { if (document.activeElement !== $(id)) $(id).value = next; }

function renderMask(layer) {
  const mask = layer?.mask, editable = canEdit() && layer?.type === 'image' && !layer.locked;
  let regionReady = false;
  try { regionReady = resolveSelection(state.project, state.region).layer.id === layer?.id; } catch { /* No ready region. */ }
  if ($('removeBackground')) $('removeBackground').disabled = !editable || !state.images.has(layer?.assetId);
  if ($('bgTolerance')) $('bgTolerance').disabled = !editable;
  $('maskFromRegion').disabled = !editable || !regionReady;
  $('combineMaskRegion').disabled = !editable || !regionReady || !mask;
  $('maskBrush').disabled = !editable; value('maskBrush', state.maskBrush || '');
  for (const id of ['invertMask', 'toggleMask', 'removeMask', 'maskFeather']) $(id).disabled = !editable || !mask;
  $('toggleMask').textContent = mask?.enabled ? 'Disable mask' : 'Enable mask';
  $('invertMask').setAttribute('aria-pressed', String(Boolean(mask?.inverted)));
  value('maskFeather', mask?.feather ?? 0);
  $('maskStatus').textContent = mask ? `${mask.enabled ? 'Enabled' : 'Disabled'} · ${mask.inverted ? 'outside' : 'inside'} region · ${mask.feather} source px feather · ${mask.operations?.length ?? 0} edits` : 'No mask. Select a region, then keep it with a mask.';
}

function renderRetouch(layer) {
  if (!$('retouchTool')) return;
  const editable = canEdit() && layer?.type === 'image' && !layer.locked && state.images.has(layer?.assetId);
  const strokes = layer?.retouch ?? [];
  $('retouchTool').disabled = !editable;
  $('retouchRadius').disabled = !editable;
  value('retouchTool', state.retouchTool || '');
  const cloneMode = state.retouchTool === 'clone';
  if ($('retouchCloneWrap')) $('retouchCloneWrap').hidden = !cloneMode;
  if ($('retouchSourceX')) { $('retouchSourceX').disabled = !editable; if (state.retouchSource) value('retouchSourceX', Math.round(state.retouchSource.x)); }
  if ($('retouchSourceY')) { $('retouchSourceY').disabled = !editable; if (state.retouchSource) value('retouchSourceY', Math.round(state.retouchSource.y)); }
  if ($('clearRetouch')) $('clearRetouch').disabled = !editable || !strokes.length;
  const heals = strokes.filter(s => s.kind === 'heal').length, clones = strokes.filter(s => s.kind === 'clone').length;
  $('retouchStatus').textContent = strokes.length
    ? `${strokes.length} retouch ${strokes.length === 1 ? 'stroke' : 'strokes'} (${heals} heal, ${clones} clone). Undo or Clear retouch restores the original.`
    : cloneMode ? 'Clone stamp ready. Alt-click the image (or enter Source X/Y) to sample, then brush to stamp.'
      : state.retouchTool === 'heal' ? 'Spot heal ready. Brush over a blemish or small object on the image.' : 'No retouch strokes yet.';
}

function renderAdjustment(layer) {
  $('adjustmentProperties').hidden = layer?.type !== 'adjustment';
  if (layer?.type !== 'adjustment') return;
  value('adjustmentScope', layer.scope);
  const parent = parentGroup(state.project, layer.id);
  const siblings = parent ? parent.children.map(id => state.project.layers.find(item => item.id === id)) : state.project.layers.filter(item => !parentGroup(state.project, item.id));
  const lower = siblings.slice(0, siblings.findIndex(item => item.id === layer.id)).filter(item => item.type !== 'adjustment');
  const target = $('adjustmentTarget'); target.replaceChildren(...lower.map(item => new Option(item.name, item.id)));
  target.value = layer.targetId ?? lower.at(-1)?.id ?? ''; target.disabled = !canEdit() || layer.locked;
  value('adjustmentCurve', layer.curve.map(point => `${point.x}:${point.y}`).join(', '));
}

function renderTransformControls(layer) {
  const wrap = $('transformControls');
  if (!wrap) return;
  const usable = Boolean(layer && layer.type !== 'adjustment');
  wrap.hidden = !usable;
  const editable = Boolean(usable && canEdit() && !layer.locked);
  const p = layer?.perspective ?? {}, w = layer?.warp ?? null;
  const corners = [['perspTlX', p.tl?.x], ['perspTlY', p.tl?.y], ['perspTrX', p.tr?.x], ['perspTrY', p.tr?.y], ['perspBrX', p.br?.x], ['perspBrY', p.br?.y], ['perspBlX', p.bl?.x], ['perspBlY', p.bl?.y]];
  for (const id of ['skewX', 'skewY', 'perspectiveMode', 'warpStyle', 'warpBend', ...corners.map(c => c[0])]) if ($(id)) $(id).disabled = !editable;
  if ($('perspectiveMode')) $('perspectiveMode').setAttribute('aria-pressed', String(Boolean(editable && state.perspectiveMode)));
  value('skewX', layer?.skewX ?? 0); value('skewY', layer?.skewY ?? 0);
  for (const [id, v] of corners) if ($(id)) value(id, Math.round((v ?? 0) * 100));
  if ($('warpStyle')) value('warpStyle', w?.style ?? '');
  if ($('warpBend')) value('warpBend', w?.bend ?? 0);
  const hasAny = Boolean(layer?.skewX || layer?.skewY || hasPerspective(layer?.perspective) || hasWarp(layer?.warp));
  if ($('resetTransform')) $('resetTransform').disabled = !editable || !hasAny;
}

function renderImageAttribution(layer) {
  const box = $('imageAttribution');
  if (!box) return;
  const attr = layer?.type === 'image' ? state.project.images?.[layer.assetId]?.attribution : null;
  box.hidden = !attr;
  if (!attr) return;
  if ($('imageAttributionTitle')) $('imageAttributionTitle').textContent = attr.title;
  if ($('imageAttributionAuthor')) $('imageAttributionAuthor').textContent = `By ${attr.author}`;
  if ($('imageAttributionLicense')) $('imageAttributionLicense').textContent = attr.license;
  const link = $('imageAttributionLink');
  if (link) {
    if (attr.licenseUrl) { link.href = attr.licenseUrl; link.hidden = false; }
    else { link.removeAttribute('href'); link.hidden = true; }
  }
}

function renderProperties() {
  renderMask(selectedLayer()); renderRetouch(selectedLayer()); renderAdjustment(selectedLayer()); renderImageAttribution(selectedLayer());
  const rawLayer = selectedLayer(), layer = rawLayer ? { ...rawLayer, locked: worldLayer(state.project, rawLayer).locked } : null; $('propertyFields').hidden = !layer;
  renderTransformControls(layer);
  $('properties').disabled = !canEdit() || !layer || layer.locked;
  $('properties').hidden = !['image', 'path', 'adjustment'].includes(layer?.type);
  for (const control of document.querySelectorAll('[data-selected]')) control.disabled = !canEdit() || !layer || layer.locked;
  $('ungroupLayer').disabled = !canEdit() || layer?.type !== 'group' || layer.locked;
  $('duplicateLayer').disabled = !canEdit() || !layer || layer.locked;
  if ($('copyLayer')) $('copyLayer').disabled = !activeSelectionIds().length;
  if ($('pasteLayer')) $('pasteLayer').disabled = !canEdit() || !hasLayerClipboard();
  const flippable = Boolean(canEdit() && layer && !layer.locked && layer.type !== 'adjustment');
  $('flipHorizontal').disabled = !flippable; $('flipVertical').disabled = !flippable;
  $('flipHorizontal').setAttribute('aria-pressed', String(Boolean(layer?.flipX)));
  $('flipVertical').setAttribute('aria-pressed', String(Boolean(layer?.flipY)));
  const alignGroup = $('textAlignControls');
  if (alignGroup) {
    const isText = layer?.type === 'text', editableText = Boolean(canEdit() && isText && !layer.locked), currentAlign = layer?.align ?? 'left';
    alignGroup.hidden = !isText;
    for (const [id, align] of [['textAlignLeft', 'left'], ['textAlignCenter', 'center'], ['textAlignRight', 'right']]) {
      const btn = $(id); if (!btn) continue;
      btn.disabled = !editableText; btn.setAttribute('aria-pressed', String(isText && currentAlign === align));
    }
  }
  if (!layer) return;
  for (const control of document.querySelectorAll('#properties [data-property]')) {
    const neutral = control.dataset.neutral === undefined ? undefined : Number(control.dataset.neutral);
    const next = layer[control.dataset.property] ?? neutral;
    if (next !== undefined && document.activeElement !== control) control.value = control.type === 'color' && !/^#[a-f0-9]{6}$/i.test(next) ? '#000000' : next;
  }
  for (const readout of document.querySelectorAll('#properties [data-property-readout]')) {
    const next = layer[readout.dataset.propertyReadout] ?? 0;
    readout.textContent = `${next}${readout.dataset.unit ?? ''}`;
  }
  $('imageProperties').hidden = layer.type !== 'image';
  if (layer.type === 'image') for (const [key, next] of Object.entries(layer.crop)) value(`crop${key.toUpperCase()}`, Math.round(next * 10000) / 100);
}

/** @description The save caption: a short visible word, with the revision or the reason kept for screen readers and hover.
 * @returns {[string, string]} The visible word and its detail. */
export function saveCaption() {
  if (state.loading) return ['Loading…', ''];
  if (state.saving) return ['Saving…', ''];
  if (state.conflict) return ['Not saved', ' · save conflict · automatic saving paused'];
  if (state.saveFailed) return ['Not saved', ' · save failed · retry Save'];
  if (!dirty()) return ['Saved', ` · revision ${state.revision}`];
  if (!state.id && !hasContent()) return ['Not saved yet', ''];
  return autosaveReady() ? ['Saving…', ''] : ['Not saved', ' · unsaved changes'];
}

function renderSave(editable, busy) {
  const [word, detail] = saveCaption(), caption = $('saveStatus');
  if (caption.textContent !== word + detail) { const shown = document.createElement('span'), more = document.createElement('span'); shown.textContent = word; more.className = 'sr-only'; more.textContent = detail; caption.replaceChildren(shown, more); }
  caption.title = word + detail; caption.dataset.state = word === 'Saved' ? 'saved' : word === 'Not saved' ? 'unsaved' : 'pending';
  const manual = editable && !state.conflict && (state.id || hasContent()) && (!$('autosave').checked || state.saveFailed);
  $('saveProject').hidden = !manual || !dirty(); $('saveProject').disabled = busy || !editable || state.conflict || !dirty();
  $('documentTitle').textContent = state.project.name || 'Untitled image';
  $('deleteProject').disabled = busy || !state.id || !state.permissions.delete;
}

/** Preserve focused text fields while refreshing admission, selection and save state. */
export function render() {
  const editable = canEdit(), busy = state.loading || state.saving;
  for (const control of document.querySelectorAll('[data-edit]')) control.disabled = !editable;
  $('addPrimary').disabled = !editable;
  $('importVectorSvg').disabled = busy || !state.permissions.create;
  $('importProject').disabled = busy || !state.permissions.create;
  $('newProject').disabled = busy || !state.permissions.create; $('openProjects').disabled = busy || !state.permissions.read;
  if ($('myUploadedImages')) $('myUploadedImages').disabled = busy || !editable || !state.permissions.read;
  if ($('browseStockMenu')) $('browseStockMenu').disabled = busy || !editable || !state.permissions.read;
  $('saveCopy').disabled = busy || !state.permissions.create;
  if ($('resizeFormats')) $('resizeFormats').disabled = busy || !state.permissions.create;
  $('projectName').disabled = !editable;
  const exportable = !busy && state.permissions.export && state.permissions.read && (state.id || editable);
  for (const id of ['exportPng', 'exportJpeg', 'exportWebp', 'exportPdf', 'exportPsd', 'exportJson', 'exportSvg', 'exportFromMenu']) if ($(id)) $(id).disabled = !exportable;
  $('exportMenu').classList.toggle('finishing', Boolean(exportable && state.project.layers.length));
  $('undo').disabled = !editable || !state.history.canUndo(); $('redo').disabled = !editable || !state.history.canRedo();
  $('drawMode').setAttribute('aria-pressed', String(state.draw)); value('projectName', state.project.name);
  if ($('toggleRulers')) $('toggleRulers').setAttribute('aria-pressed', String(state.rulers));
  if ($('smartGuides')) $('smartGuides').checked = state.smartGuides;
  if ($('clearGuides')) $('clearGuides').disabled = !(state.guides.x.length || state.guides.y.length);
  $('canvasDimensions').textContent = `${state.project.width} × ${state.project.height}`;
  const multiCount = activeSelectionIds().length;
  $('selectionHint').textContent = state.draw ? 'Draw on the canvas. Select Draw again to move layers.'
    : state.perspectiveMode ? 'Perspective handles: drag any cyan corner handle to tilt in perspective. Esc exits.'
      : state.retouchTool === 'heal' ? 'Spot heal: brush over a blemish or small object to blend it away. Esc exits.'
      : state.retouchTool === 'clone' ? 'Clone stamp: Alt-click (or enter Source X/Y) to sample, then brush to stamp. Esc exits.'
        : multiCount > 1 ? `${multiCount} layers selected. Drag to move together, drag the corner to resize, or press Arrow keys.`
          : 'Drag to move. Shift-click or drag empty space to select several layers. Arrow keys nudge.';
  renderSave(editable, busy);
  renderRegion(); renderLayers(); renderProperties(); fitCanvas(); paint(); refreshImages();
}

/** Region controls and a plain-words status: ready with its size, or why it must be selected again. */
function renderRegion() {
  const editable = canEdit(), selected = selectedLayer();
  $('regionMode').disabled = !editable; $('regionMode').setAttribute('aria-pressed', String(state.regionMode));
  $('selectWholeImage').disabled = !editable || selected?.type !== 'image'; $('clearRegion').disabled = !state.region;
  if ($('selectSubject')) $('selectSubject').disabled = !editable || selected?.type !== 'image' || !state.images.has(selected?.assetId);
  if ($('regionToleranceWrap')) $('regionToleranceWrap').hidden = $('regionShape')?.value !== 'wand';
  $('regionOptions').hidden = !state.regionMode && !state.region;
  if (!state.region) {
    const wand = $('regionShape')?.value === 'wand';
    $('regionStatus').textContent = state.regionMode
      ? (wand ? 'Tap select: click or tap an object on an image to outline it, or choose Select subject.' : 'Region mode: drag a lasso, Shift-drag a box, or click an image for all of it.')
      : '';
    return;
  }
  try {
    const { layer } = resolveSelection(state.project, state.region), summary = selectionSummary(state.region);
    $('regionStatus').textContent = `Region: ${summary.width} × ${summary.height} source pixels of ${layer.name}. Esc clears it.`;
  } catch (failure) { $('regionStatus').textContent = `Region needs reselecting: ${failure.message}`; }
}
