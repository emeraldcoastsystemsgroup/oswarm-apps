
export const BLEND_MODES = Object.freeze([
  ['Normal', 'Normal'], ['Dissolve', 'Dissolve'], ['DancingDissolve', 'Dancing Dissolve'],
  ['Darken', 'Darken'], ['Multiply', 'Multiply'], ['ColorBurn', 'Color Burn'],
  ['ClassicColorBurn', 'Classic Color Burn'], ['LinearBurn', 'Linear Burn'], ['DarkerColor', 'Darker Color'],
  ['Add', 'Add'], ['Lighten', 'Lighten'], ['Screen', 'Screen'],
  ['ColorDodge', 'Color Dodge'], ['ClassicColorDodge', 'Classic Color Dodge'], ['LinearDodge', 'Linear Dodge'],
  ['LighterColor', 'Lighter Color'], ['Overlay', 'Overlay'], ['SoftLight', 'Soft Light'],
  ['HardLight', 'Hard Light'], ['LinearLight', 'Linear Light'], ['VividLight', 'Vivid Light'],
  ['PinLight', 'Pin Light'], ['HardMix', 'Hard Mix'], ['Difference', 'Difference'],
  ['ClassicDifference', 'Classic Difference'], ['Exclusion', 'Exclusion'], ['Subtract', 'Subtract'],
  ['Divide', 'Divide'], ['Hue', 'Hue'], ['Saturation', 'Saturation'],
  ['Color', 'Color'], ['Luminosity', 'Luminosity'], ['StencilAlpha', 'Stencil Alpha'],
  ['StencilLuma', 'Stencil Luma'], ['SilhouetteAlpha', 'Silhouette Alpha'], ['SilhouetteLuma', 'Silhouette Luma'],
  ['AlphaAdd', 'Alpha Add'], ['LuminescentPremul', 'Luminescent Premul'],
].map(([value, label]) => Object.freeze({ value, label })));

export const TRACK_MATTE_KINDS = Object.freeze([
  Object.freeze({ value: 'alpha', doc: 'Alpha', label: 'Alpha matte' }),
  Object.freeze({ value: 'alphaInverted', doc: 'AlphaInverted', label: 'Alpha inverted' }),
  Object.freeze({ value: 'luma', doc: 'Luma', label: 'Luma matte' }),
  Object.freeze({ value: 'lumaInverted', doc: 'LumaInverted', label: 'Luma inverted' }),
]);

export const TEXT_PRESETS = Object.freeze([
  Object.freeze({ value: 'typewriter', label: 'Typewriter' }),
  Object.freeze({ value: 'fadeUpCharacters', label: 'Fade up characters' }),
  Object.freeze({ value: 'bounceInWords', label: 'Bounce in words' }),
  Object.freeze({ value: 'trackingIn', label: 'Tracking in' }),
  Object.freeze({ value: 'scramble', label: 'Scramble' }),
  Object.freeze({ value: 'blurIn', label: 'Blur in' }),
  Object.freeze({ value: 'jitter', label: 'Jitter' }),
  Object.freeze({ value: 'dropInLines', label: 'Drop in lines' }),
]);

export const LAYER_STYLES = Object.freeze([
  Object.freeze({ value: 'dropShadow', label: 'Drop Shadow' }),
  Object.freeze({ value: 'innerShadow', label: 'Inner Shadow' }),
  Object.freeze({ value: 'outerGlow', label: 'Outer Glow' }),
  Object.freeze({ value: 'innerGlow', label: 'Inner Glow' }),
  Object.freeze({ value: 'bevelEmboss', label: 'Bevel & Emboss' }),
  Object.freeze({ value: 'satin', label: 'Satin' }),
  Object.freeze({ value: 'colorOverlay', label: 'Color Overlay' }),
  Object.freeze({ value: 'gradientOverlay', label: 'Gradient Overlay' }),
  Object.freeze({ value: 'stroke', label: 'Stroke' }),
]);

const MATTE_DOC_TO_PARAM = Object.freeze(Object.fromEntries(TRACK_MATTE_KINDS.map(item => [item.doc, item.value])));
const VALID_BLEND = new Set(BLEND_MODES.map(item => item.value));
const VALID_MATTE = new Set(TRACK_MATTE_KINDS.map(item => item.value));
const VALID_PRESET = new Set(TEXT_PRESETS.map(item => item.value));
const VALID_STYLE = new Set(LAYER_STYLES.map(item => item.value));

export function matteDocToParam(docKind) {
  return MATTE_DOC_TO_PARAM[docKind] ?? 'alpha';
}

export function activeLayerStyles(selectedLayer) {
  const group = selectedLayer?.props?.children?.find(child => child.match === 'layerStyles');
  return (group?.children ?? []).filter(child => child.match !== 'blendingOptions');
}

export function collectMarkers(currentComp, selectedLayer, ticksPerSecond) {
  const scale = Number(ticksPerSecond) || 254016000000;
  const rows = [];
  for (const item of currentComp?.markers ?? []) {
    rows.push({ scope: 'comp', label: 'Comp', seconds: Number(item.time) / scale, comment: item.comment || '(unlabelled)' });
  }
  for (const item of selectedLayer?.markers ?? []) {
    rows.push({ scope: 'layer', label: selectedLayer.name, seconds: Number(item.time) / scale, comment: item.comment || '(unlabelled)' });
  }
  return rows.sort((a, b) => a.seconds - b.seconds);
}

export function buildBlendModeCommand(layerId, mode) {
  if (!VALID_BLEND.has(mode)) throw new Error('Choose a supported blend mode.');
  return { command: 'layer.setBlendMode', params: { layers: [layerId], mode } };
}

export function buildTrackMatteCommand(layerId, matteLayerId, kind = 'alpha') {
  if (matteLayerId === null || matteLayerId === '') {
    return { command: 'layer.setTrackMatte', params: { layer: layerId, matte: null } };
  }
  if (!VALID_MATTE.has(kind)) throw new Error('Choose a supported track matte kind.');
  return { command: 'layer.setTrackMatte', params: { layer: layerId, matte: matteLayerId, kind } };
}

export function buildTextPresetCommand(layerId, preset) {
  if (!VALID_PRESET.has(preset)) throw new Error('Choose a supported text animation preset.');
  return { command: 'layer.applyTextPreset', params: { layer: layerId, preset } };
}

export function buildMarkerCommand({ scope, layerId, time, comment }) {
  const safeTime = Number.isFinite(time) && time >= 0 ? time : 0;
  const trimmed = String(comment ?? '').trim();
  const params = { time: safeTime, ...(trimmed ? { comment: trimmed } : {}) };
  if (scope === 'layer') {
    if (layerId === null || layerId === undefined) throw new Error('Select a layer to add a layer marker.');
    return { command: 'layer.addMarker', params: { layers: [layerId], ...params } };
  }
  return { command: 'comp.addMarker', params };
}

export function buildLayerStyleAddCommand(layerId, style) {
  if (!VALID_STYLE.has(style)) throw new Error('Choose a supported layer style.');
  return { command: 'layer.style.add', params: { layers: [layerId], style } };
}

export function buildNullLayerCommand(name) {
  const trimmed = String(name ?? '').trim();
  return { command: 'layer.newNull', params: trimmed ? { name: trimmed } : {} };
}

function populateSelect(select, options) {
  if (!select) return;
  select.replaceChildren(...options.map(item => new Option(item.label, item.value)));
}

function renderStylesList($, selectedLayer, edit, apply, guard) {
  const list = $('layerStyleList');
  if (!list) return;
  const styles = activeLayerStyles(selectedLayer);
  if (!styles.length) {
    const empty = document.createElement('li');
    empty.className = 'motion-muted';
    empty.textContent = selectedLayer ? 'No layer styles applied.' : 'Select a layer to add styles.';
    list.replaceChildren(empty);
    return;
  }
  list.replaceChildren(...styles.map(item => {
    const li = document.createElement('li');
    li.className = 'motion-style-row';
    const label = document.createElement('label');
    label.className = 'check';
    const toggle = document.createElement('input');
    toggle.type = 'checkbox';
    toggle.checked = item.enabled !== false;
    toggle.disabled = !edit;
    toggle.dataset.toggleStyle = item.match;
    toggle.onchange = guard(() => apply([{ command: 'layer.style.toggle', params: { layer: selectedLayer.id, style: item.match, value: toggle.checked } }]));
    label.append(toggle, document.createTextNode(item.name));
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = 'Remove';
    remove.disabled = !edit;
    remove.dataset.removeStyle = item.match;
    remove.setAttribute('aria-label', `Remove ${item.name}`);
    remove.onclick = guard(() => apply([{ command: 'layer.style.remove', params: { layer: selectedLayer.id, style: item.match } }]));
    li.append(label, remove);
    return li;
  }));
}

function renderMarkersList($, currentComp, selectedLayer, ticks, seekToSeconds) {
  const list = $('markerList');
  if (!list) return;
  const rows = collectMarkers(currentComp, selectedLayer, ticks);
  if (!rows.length) {
    const empty = document.createElement('li');
    empty.className = 'motion-muted';
    empty.textContent = 'No markers yet.';
    list.replaceChildren(empty);
    return;
  }
  list.replaceChildren(...rows.map((row, idx) => {
    const li = document.createElement('li');
    li.className = 'motion-marker-row';
    li.dataset.markerScope = row.scope;
    const text = document.createElement('span');
    text.textContent = `${row.label} · ${row.seconds.toFixed(2)} s · ${row.comment}`;
    const jump = document.createElement('button');
    jump.type = 'button';
    jump.textContent = 'Jump';
    jump.dataset.jumpMarker = String(idx);
    jump.setAttribute('aria-label', `Jump to ${row.label} marker at ${row.seconds.toFixed(2)} s`);
    jump.onclick = () => void seekToSeconds(row.seconds);
    li.append(text, jump);
    return li;
  }));
}

/** @description Bind dedicated labelled controls for blend mode, track matte, text presets, markers and layer styles. */
export function setupNamedLayerControls({ $, state, comp, layer, apply, guard, seekToSeconds, parseNative }) {
  const settings = $('layerSettings')?.elements;
  populateSelect(settings?.blendMode, BLEND_MODES);
  populateSelect(settings?.matteKind, TRACK_MATTE_KINDS);
  populateSelect($('textPresetKind'), TEXT_PRESETS);
  populateSelect($('layerStyleKind'), LAYER_STYLES);

  settings?.matteLayer?.addEventListener('change', () => {
    if (settings.matteKind) settings.matteKind.disabled = !settings.matteLayer.value;
  });

  if ($('textPresetForm')) {
    $('textPresetForm').onsubmit = guard(async () => {
      const selected = layer();
      if (!selected) return;
      await apply([buildTextPresetCommand(selected.id, $('textPresetKind').value)]);
    });
  }
  if ($('addLayerStyle')) {
    $('addLayerStyle').onsubmit = guard(async () => {
      const selected = layer();
      if (!selected) return;
      await apply([buildLayerStyleAddCommand(selected.id, $('layerStyleKind').value)]);
    });
  }
  if ($('clearLayerStyles')) {
    $('clearLayerStyles').onclick = guard(async () => {
      const selected = layer();
      if (!selected) return;
      await apply([{ command: 'layer.style.removeAll', params: { layers: [selected.id] } }]);
    });
  }
  if ($('addMarker')) {
    $('addMarker').onsubmit = guard(async () => {
      const form = $('addMarker').elements;
      const scope = form.scope.value;
      const cmd = buildMarkerCommand({ scope, layerId: layer()?.id, time: state.time, comment: form.comment.value });
      await apply([cmd]);
      form.comment.value = '';
    });
  }
  if ($('clearLayerMarkers')) {
    $('clearLayerMarkers').onclick = guard(async () => {
      const selected = layer();
      if (!selected) return;
      await apply([{ command: 'layer.deleteAllMarkers', params: { layers: [selected.id] } }]);
    });
  }

  function appendLayerSettingsCommands(commands, selected, form) {
    if (form.blendMode && form.blendMode.value !== (selected.blend_mode ?? 'Normal')) {
      commands.push(buildBlendModeCommand(selected.id, form.blendMode.value));
    }
    if (form.matteLayer) {
      const nextMatte = form.matteLayer.value === '' ? null : parseNative(form.matteLayer.value);
      const nextKind = form.matteKind?.value || 'alpha';
      const curMatte = selected.track_matte?.layer ?? null;
      const curKind = selected.track_matte ? matteDocToParam(selected.track_matte.kind) : 'alpha';
      if (nextMatte !== curMatte || (nextMatte !== null && nextKind !== curKind)) {
        commands.push(buildTrackMatteCommand(selected.id, nextMatte, nextKind));
      }
    }
  }

  function paint(edit) {
    const selected = layer(), layers = comp()?.layers ?? [];
    if (settings?.blendMode) settings.blendMode.value = selected?.blend_mode ?? 'Normal';
    if (settings?.matteLayer) {
      settings.matteLayer.replaceChildren(new Option('None', ''), ...layers.filter(item => item.id !== selected?.id).map(item => new Option(item.name, String(item.id))));
      settings.matteLayer.value = selected?.track_matte?.layer != null ? String(selected.track_matte.layer) : '';
      if (settings.matteKind) {
        settings.matteKind.value = selected?.track_matte ? matteDocToParam(selected.track_matte.kind) : 'alpha';
        settings.matteKind.disabled = !edit || !selected || !settings.matteLayer.value;
      }
    }
    renderStylesList($, selected, edit, apply, guard);
    renderMarkersList($, comp(), selected, state.ticks, seekToSeconds);
  }

  function syncControls(edit) {
    const selected = layer(), isText = selected?.source?.type === 'Text';
    if ($('textPresetForm')) {
      for (const field of $('textPresetForm').elements) field.disabled = !edit || !isText;
    }
    if ($('addLayerStyle')) {
      for (const field of $('addLayerStyle').elements) field.disabled = !edit || !selected;
    }
    if ($('layerStyleList')) {
      for (const control of $('layerStyleList').querySelectorAll('input, button')) control.disabled = !edit || !selected;
    }
    if ($('clearLayerStyles')) $('clearLayerStyles').disabled = !edit || !activeLayerStyles(selected).length;
    if ($('addMarker')) {
      const scopeSelect = $('addMarker').elements.scope;
      const layerOption = [...scopeSelect.options].find(opt => opt.value === 'layer');
      if (layerOption) layerOption.disabled = !selected;
      if (!selected && scopeSelect.value === 'layer') scopeSelect.value = 'comp';
      for (const field of $('addMarker').elements) field.disabled = !edit;
    }
    if ($('clearLayerMarkers')) $('clearLayerMarkers').disabled = !edit || !(selected?.markers?.length);
    if (settings?.matteKind) settings.matteKind.disabled = !edit || !selected || !settings?.matteLayer?.value;
  }

  return { appendLayerSettingsCommands, paint, syncControls };
}
