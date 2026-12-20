import * as timeline from './timeline-model.mjs';
import { applyMultitrack, migrateMultitrack } from './multitrack-model.mjs';
import { ASPECT_RATIOS, resolveAspectRatio, timelineFrames, validateTimeline } from './timeline-validation.mjs';
import { BASE, call, describe } from './editor-api.mjs';
import { mergeImportedCaptions, parseSrtToCaptions } from './srt-captions.mjs';
import { optionsFromProfile } from './editor-export.mjs';
import {
  EXPORT_FPS_VALUES, EXPORT_RESOLUTIONS, LOOK_CATALOG, SPEED_BOUNDS, SPEED_PRESETS, STABILIZE_MODES,
  clipDurationFrames, formatSpeed, resolveExportSpec,
} from './editor-effects.mjs';
import { STICKER_BY_ID, STICKER_CATALOG, stickerDataUri } from './editor-stickers.mjs';

const VOICES = Object.freeze([
  ['slt', 'Studio Female (SLT)'], ['rms', 'Warm Baritone (RMS)'],
  ['kal16', 'Clear Narrator (KAL16)'], ['awb', 'Scottish Cadence (AWB)'],
]);

function selectedTarget(current, sel) {
  if (!sel) return null;
  if (current.version === 1 && sel.kind === 'segment') {
    const clip = current.segments.find(item => item.id === sel.id);
    return clip ? { version: 1, kind: 'video', clip } : null;
  }
  if (current.version === 2 && sel.kind === 'clip') {
    for (const track of current.tracks ?? []) {
      const clip = track.clips.find(item => item.id === sel.id);
      if (clip) return { version: 2, kind: track.kind, locked: track.locked, clip };
    }
  }
  return null;
}

export function placeAudioClipOnTimeline(current, media, label, startFrame = 0) {
  const base = current.version === 2 ? current : migrateMultitrack(current);
  const existing = Object.entries(base.sources).find(([, s]) => s.asset === media.id);
  const { document: withSource, key } = existing
    ? { document: base, key: existing[0] }
    : timeline.addSource(base, { kind: 'audio', asset: media.id, name: label.slice(0, 120), frames: media.frames });
  const clampedStart = Math.max(0, Math.min(1799, Math.round(startFrame)));
  const out = Math.max(1, Math.min(media.frames, 1800 - clampedStart));
  const freeTrack = withSource.tracks.find(tr => tr.kind === 'audio' && !tr.locked && !tr.clips.some(c => {
    const cEnd = c.start + clipDurationFrames(c.in, c.out, c.speed ?? 100);
    return clampedStart < cEnd && clampedStart + out > c.start;
  }));
  let targetDoc = withSource, trackId = freeTrack?.id;
  if (!trackId) {
    const audioCount = withSource.tracks.filter(tr => tr.kind === 'audio').length;
    if (audioCount < 8) {
      targetDoc = applyMultitrack(withSource, { type: 'addTrack', kind: 'audio', name: `Audio ${audioCount + 1}` });
      trackId = targetDoc.tracks.at(-1).id;
    } else {
      trackId = withSource.tracks.find(tr => tr.kind === 'audio' && !tr.locked)?.id;
    }
  }
  if (!trackId) throw new Error('Unlock an audio track before adding audio.');
  return applyMultitrack(targetDoc, { type: 'addClip', track: trackId, source: key, start: clampedStart, in: 0, out });
}

function applyLookToAllVideo(docState, look) {
  if (docState.version === 1) {
    let next = docState;
    for (const seg of docState.segments) next = timeline.patchSegment(next, seg.id, { look });
    return next;
  }
  let next = docState;
  for (const tr of docState.tracks.filter(t => t.kind === 'video' && !t.locked)) {
    for (const c of tr.clips) next = applyMultitrack(next, { type: 'clip', id: c.id, patch: { look } });
  }
  return next;
}

function openSpeedSheet(env) {
  const { adapter, layers, make, act, patchClip } = env;
  const target = selectedTarget(adapter.doc(), adapter.selection());
  if (!target) return;
  const layer = layers.create('Speed', 'ds-sheet'), wrap = make('div', 'rp-section');
  const readout = make('p', 'video-help', ''), pills = make('div', 'rp-pill-group');
  const sliderField = make('label', 'rp-field', 'Playback speed (%)'), slider = make('input', '');
  slider.type = 'range'; slider.min = String(SPEED_BOUNDS.min); slider.max = String(SPEED_BOUNDS.max); slider.step = '5';
  slider.dataset.speedSlider = '';
  const syncUi = speed => {
    const dur = clipDurationFrames(target.clip.in, target.clip.out, speed);
    slider.value = String(speed);
    readout.textContent = `${formatSpeed(speed)} · ${(dur / 30).toFixed(2)}s on timeline · pitch preserved`;
    for (const btn of pills.querySelectorAll('button')) btn.setAttribute('aria-pressed', String(Number(btn.dataset.speedPreset) === speed));
  };
  for (const preset of SPEED_PRESETS) {
    const btn = make('button', 'rp-pill', formatSpeed(preset));
    btn.type = 'button'; btn.dataset.speedPreset = String(preset);
    btn.onclick = act(() => { if (patchClip({ speed: preset })) syncUi(preset); });
    pills.append(btn);
  }
  slider.onchange = act(() => { const next = Number(slider.value); if (patchClip({ speed: next })) syncUi(next); });
  sliderField.append(slider); wrap.append(readout, pills, sliderField);
  syncUi(target.clip.speed ?? 100); layer.body.append(wrap);
  return layers.open(layer);
}

function renderCaptionCueList(env, host) {
  const { adapter, make, act } = env, cues = adapter.doc().captions ?? [];
  host.replaceChildren(...cues.map(cue => {
    const li = make('li', 'rp-cue-item'), head = make('div', 'rp-inline');
    const badge = make('span', 'rp-badge', `${(cue.start / 30).toFixed(1)}s–${(cue.end / 30).toFixed(1)}s`);
    const remove = make('button', '', 'Remove'); remove.type = 'button';
    const input = make('input', ''); input.type = 'text'; input.maxLength = 240; input.value = cue.text; input.dataset.captionCueInput = cue.id;
    input.onchange = act(() => {
      const text = input.value.trim(); if (!text) return;
      adapter.apply(cur => cur.version === 2 ? applyMultitrack(cur, { type: 'updateText', track: 'captions', id: cue.id, patch: { text } }) : timeline.setCaptions(cur, (cur.captions ?? []).map(c => c.id === cue.id ? { ...c, text } : c)));
    });
    remove.onclick = act(() => {
      adapter.apply(cur => cur.version === 2 ? applyMultitrack(cur, { type: 'removeText', track: 'captions', id: cue.id }) : timeline.setCaptions(cur, (cur.captions ?? []).filter(c => c.id !== cue.id)));
      renderCaptionCueList(env, host);
    });
    head.append(badge, remove); li.append(head, input); return li;
  }));
}

function buildSrtPasteBox(make, act, onImport, onError) {
  const pasteBox = make('details', 'rp-srt-details');
  pasteBox.dataset.srtPasteBox = '';
  const summary = make('summary', 'rp-srt-summary', 'Paste SRT text');
  const modeField = make('label', 'rp-field', 'Import mode'), modeSel = make('select', '');
  modeSel.dataset.srtMode = '';
  modeSel.append(make('option', '', 'Replace existing captions'), make('option', '', 'Append to existing captions'));
  modeSel.options[0].value = 'replace'; modeSel.options[1].value = 'append';
  modeField.append(modeSel);
  const textField = make('label', 'rp-field', 'SubRip (.srt) captions'), area = make('textarea', '');
  area.rows = 4; area.dataset.srtTextarea = '';
  area.placeholder = '1\n00:00:00,000 --> 00:00:02,000\nYour caption text';
  textField.append(area);
  const importBtn = make('button', '', 'Import SRT'); importBtn.type = 'button'; importBtn.dataset.srtImport = '';
  importBtn.onclick = act(() => { try { onImport(area.value, modeSel.value); } catch (err) { onError(err); } });
  pasteBox.append(summary, modeField, textField, importBtn);
  return { pasteBox, modeSel };
}

function buildSrtControls(env, status, cueList) {
  const { domDoc, adapter, make, act } = env, bar = make('div', 'rp-inline');
  const fileLabel = make('label', 'rp-file-btn', 'Import .srt file'), fileInput = make('input', '');
  fileInput.type = 'file'; fileInput.accept = '.srt,application/x-subrip,text/plain'; fileInput.dataset.srtFile = '';
  fileLabel.append(fileInput);
  const downloadLink = make('a', 'rp-link-btn', 'Download SRT'); downloadLink.dataset.srtDownload = '';
  const syncDownload = () => {
    const count = (adapter.doc().captions ?? []).length, pid = adapter.state.projectId;
    downloadLink.setAttribute('aria-disabled', String(count === 0));
    downloadLink.href = pid && count > 0 ? `${BASE}/projects/${encodeURIComponent(pid)}/captions.srt` : '#';
  };
  const applySrtText = (rawText, mode) => {
    const parsed = parseSrtToCaptions(rawText, { totalFrames: timelineFrames(adapter.doc()) });
    const merged = mergeImportedCaptions(adapter.doc().captions ?? [], parsed.cues, mode);
    adapter.apply(cur => cur.version === 2 ? applyMultitrack(cur, { type: 'setCaptions', cues: merged }) : timeline.setCaptions(cur, merged));
    const notes = [];
    if (parsed.clampedCount > 0) notes.push(`${parsed.clampedCount} trimmed to timeline end`);
    if (parsed.skippedAfterEnd > 0) notes.push(`${parsed.skippedAfterEnd} past timeline end skipped`);
    status.textContent = `Imported ${parsed.cues.length} SRT ${parsed.cues.length === 1 ? 'caption' : 'captions'} (${merged.length} total)` + (notes.length ? ` · ${notes.join(', ')}.` : '.');
    renderCaptionCueList(env, cueList); syncDownload();
  };
  const { pasteBox, modeSel } = buildSrtPasteBox(make, act, applySrtText, err => { status.textContent = describe(err); });
  fileInput.onchange = act(async () => {
    const file = fileInput.files?.[0]; fileInput.value = ''; if (!file) return;
    try { applySrtText(await file.text(), modeSel.value); } catch (err) { status.textContent = describe(err); }
  });
  downloadLink.addEventListener('click', ev => {
    if (!(adapter.doc().captions ?? []).length) {
      ev.preventDefault();
      status.textContent = 'Add or import captions before downloading SRT.';
      return;
    }
    if (!adapter.state.projectId || adapter.dirty()) {
      ev.preventDefault();
      void act(async () => {
        if (!adapter.editable()) { status.textContent = 'Save the project before downloading SRT.'; return; }
        status.textContent = 'Saving project before SRT download…';
        await adapter.save();
        if (!adapter.state.projectId) { status.textContent = 'Save failed; SRT download canceled.'; return; }
        syncDownload();
        domDoc.defaultView?.location.assign(downloadLink.href);
      })();
    }
  });
  bar.append(fileLabel, downloadLink);
  syncDownload();
  return { bar, pasteBox, syncDownload };
}

function buildAutoCaptionsNode(env) {
  const { adapter, make, act } = env, box = make('section', 'rp-section'), top = make('div', 'rp-inline');
  const title = make('h3', 'ds-layer-title', 'Auto captions & SRT');
  const runBtn = make('button', '', 'Auto captions'); runBtn.type = 'button'; runBtn.dataset.autoCaptionsRun = '';
  const status = make('p', 'video-help', 'Transcribe speech from clips or import and download SubRip (.srt) captions.');
  status.dataset.autoCaptionsStatus = '';
  const cueList = make('ul', 'rp-cue-list'); cueList.dataset.autoCaptionsList = '';
  const srt = buildSrtControls(env, status, cueList);
  runBtn.onclick = act(async () => {
    const document = adapter.doc(), before = JSON.stringify(document);
    runBtn.disabled = true; status.textContent = 'Analyzing clip speech…';
    try {
      const res = await call('/auto-captions', { method: 'POST', body: { document } });
      if (JSON.stringify(adapter.doc()) !== before) {
        status.textContent = 'The timeline changed. Run Auto captions again to use the current clips.'; return;
      }
      const merged = (res.cues ?? []).slice(0, 50);
      if (!merged.length) {
        status.textContent = res.hasAudio === false ? 'Add a clip with audio before generating captions.' : 'No voiced speech detected in timeline audio.';
        renderCaptionCueList(env, cueList); srt.syncDownload(); return;
      }
      adapter.apply(cur => cur.version === 2 ? applyMultitrack(cur, { type: 'setCaptions', cues: merged }) : timeline.setCaptions(cur, merged));
      status.textContent = `Added ${merged.length} caption ${merged.length === 1 ? 'cue' : 'cues'}.` +
        (res.partial ? ' Speech recognition was unavailable for some clips.' : '');
      renderCaptionCueList(env, cueList); srt.syncDownload();
    } catch (err) { status.textContent = describe(err); } finally { runBtn.disabled = false; }
  });
  top.append(title); box.append(top, runBtn, srt.bar, srt.pasteBox, status, cueList);
  renderCaptionCueList(env, cueList);
  return box;
}

function renderPlacedStickers(env, host) {
  const { adapter, make, act } = env, list = adapter.doc().stickers ?? [], total = Math.max(1, timelineFrames(adapter.doc()));
  host.replaceChildren(...list.map(st => {
    const meta = STICKER_BY_ID.get(st.stickerId), li = make('li', 'rp-cue-item'), top = make('div', 'rp-inline');
    top.append(make('span', '', `${meta?.glyph ?? '★'} ${meta?.label ?? st.stickerId} (${st.start}–${st.end}f)`), make('span', 'rp-badge', meta?.license ?? 'CC0-1.0'));
    const controls = make('div', 'rp-inline');
    const mkNum = (lbl, val, min, max, key) => {
      const l = make('label', 'small', lbl), inp = make('input', '');
      inp.type = 'number'; inp.min = String(min); inp.max = String(max); inp.value = String(val); inp.style.width = '72px';
      inp.onchange = act(() => {
        const patch = { [key]: Number(inp.value) };
        adapter.apply(cur => cur.version === 2 ? applyMultitrack(cur, { type: 'updateSticker', id: st.id, patch }) : timeline.updateSticker(cur, st.id, patch));
        renderPlacedStickers(env, host);
      });
      l.append(inp); return l;
    };
    const motionBtn = make('button', '', st.keys?.length ? 'Static pose' : 'Slide motion'); motionBtn.type = 'button';
    motionBtn.onclick = act(() => {
      const dur = st.end - st.start;
      const keys = st.keys?.length ? undefined : [{ frame: 0, x: Math.max(10, st.x - 15), y: st.y, scale: st.scale }, { frame: dur, x: Math.min(90, st.x + 15), y: st.y, scale: st.scale }];
      adapter.apply(cur => cur.version === 2 ? applyMultitrack(cur, { type: 'updateSticker', id: st.id, patch: { keys } }) : timeline.updateSticker(cur, st.id, { keys }));
      renderPlacedStickers(env, host);
    });
    const del = make('button', '', 'Remove'); del.type = 'button';
    del.onclick = act(() => {
      adapter.apply(cur => cur.version === 2 ? applyMultitrack(cur, { type: 'removeSticker', id: st.id }) : timeline.removeSticker(cur, st.id));
      renderPlacedStickers(env, host);
    });
    controls.append(mkNum('X%', st.x, 0, 100, 'x'), mkNum('Y%', st.y, 0, 100, 'y'), mkNum('Scale%', st.scale, 25, 300, 'scale'), mkNum('End', st.end, st.start + 1, total, 'end'), motionBtn, del);
    li.append(top, controls); return li;
  }));
}

function openStickersSheet(env) {
  const { domDoc, adapter, layers, make, act } = env, layer = layers.create('Stickers', 'ds-sheet'), grid = make('div', 'rp-grid');
  const status = make('p', 'video-help', 'Built-in Open Swarm Original SVG stickers (CC0-1.0). Tap to add onto the timeline.');
  const placed = make('ul', 'rp-cue-list'); placed.dataset.placedStickers = '';
  for (const item of STICKER_CATALOG) {
    const card = make('button', 'rp-sticker-card'), img = domDoc.createElement('img');
    card.type = 'button'; card.dataset.stickerPick = item.id;
    img.src = stickerDataUri(item.id); img.alt = '';
    card.append(img, make('span', '', item.label), make('span', 'rp-badge', item.license));
    card.onclick = act(() => {
      const total = timelineFrames(adapter.doc());
      if (total <= 0) { status.textContent = 'Add a clip to the timeline before placing stickers.'; return; }
      const start = Math.min(adapter.frame(), total - 1), end = Math.min(total, Math.max(start + 1, start + 90));
      const entry = { stickerId: item.id, start, end, x: 50, y: 25, scale: 100 };
      if (adapter.apply(cur => cur.version === 2 ? applyMultitrack(cur, { type: 'addSticker', entry }) : timeline.addSticker(cur, entry))) {
        status.textContent = `Placed ${item.label}.`; renderPlacedStickers(env, placed);
      }
    });
    grid.append(card);
  }
  renderPlacedStickers(env, placed);
  layer.body.append(status, grid, placed);
  return layers.open(layer);
}

function openLooksSheet(env, mode = 'clip') {
  const { adapter, layers, make, act, patchClip } = env;
  const target = mode === 'clip' ? selectedTarget(adapter.doc(), adapter.selection()) : null;
  const initial = target?.clip?.look ?? (adapter.doc().segments?.[0]?.look ?? adapter.doc().tracks?.find(t => t.kind === 'video')?.clips?.[0]?.look);
  let chosenId = initial?.id ?? 'none', strength = initial?.strength ?? 80;
  const layer = layers.create(mode === 'clip' ? 'Effects' : 'Filters', 'ds-sheet');
  const grid = make('div', 'rp-grid'), status = make('p', 'video-help', 'Named color grade previewed live and baked into FFmpeg export.');
  const sliderField = make('label', 'rp-field', `Filter strength (${strength}%)`), slider = make('input', '');
  slider.type = 'range'; slider.min = '0'; slider.max = '100'; slider.step = '5'; slider.value = String(strength); slider.dataset.lookStrength = '';
  const commitLook = () => {
    const look = chosenId === 'none' || strength === 0 ? undefined : { id: chosenId, strength };
    if (mode === 'clip') { patchClip({ look }); return; }
    const cur = adapter.doc(), hasVideo = cur.version === 2 ? cur.tracks.some(t => t.kind === 'video' && t.clips.length) : cur.segments.length > 0;
    if (!hasVideo) { status.textContent = 'Add a video clip first to apply a color filter.'; return; }
    adapter.apply(docState => applyLookToAllVideo(docState, look));
  };
  const syncCards = () => {
    sliderField.firstChild.textContent = `Filter strength (${strength}%)`;
    for (const btn of grid.querySelectorAll('button')) btn.setAttribute('aria-pressed', String(btn.dataset.lookPick === chosenId));
  };
  for (const item of LOOK_CATALOG) {
    const card = make('button', 'rp-look-card'), swatch = make('span', 'rp-swatch');
    card.type = 'button'; card.dataset.lookPick = item.id; swatch.style.backgroundColor = item.swatch;
    card.append(swatch, make('span', '', item.label));
    card.onclick = act(() => { chosenId = item.id; if (chosenId !== 'none' && strength === 0) { strength = 80; slider.value = '80'; } syncCards(); commitLook(); });
    grid.append(card);
  }
  slider.onchange = act(() => { strength = Number(slider.value); syncCards(); commitLook(); });
  sliderField.append(slider); syncCards(); layer.body.append(status, grid, sliderField);
  return layers.open(layer);
}

function openChromaKeySheet(env) {
  const { adapter, layers, make, act, patchClip } = env;
  const target = selectedTarget(adapter.doc(), adapter.selection());
  if (!target || target.kind !== 'video') return;
  const ck = target.clip.chromaKey ?? { enabled: false, color: '#00b140', similarity: 35, blend: 15 };
  const layer = layers.create('Chroma key', 'ds-sheet'), wrap = make('div', 'rp-section');
  const toggleRow = make('label', 'rp-inline', ''), toggle = make('input', '');
  toggle.type = 'checkbox'; toggle.checked = Boolean(ck.enabled); toggle.dataset.chromakeyEnabled = '';
  toggleRow.append(toggle, make('span', '', 'Enable chroma key transparency'));
  const colorRow = make('label', 'rp-field', 'Key color'), color = make('input', '');
  color.type = 'color'; color.value = ck.color; color.dataset.chromakeyColor = '';
  const presets = make('div', 'rp-pill-group');
  const simRow = make('label', 'rp-field', 'Similarity (%)'), sim = make('input', '');
  sim.type = 'range'; sim.min = '1'; sim.max = '100'; sim.value = String(ck.similarity); sim.dataset.chromakeySimilarity = '';
  const blendRow = make('label', 'rp-field', 'Edge blend (%)'), blend = make('input', '');
  blend.type = 'range'; blend.min = '0'; blend.max = '100'; blend.value = String(ck.blend); blend.dataset.chromakeyBlend = '';
  const save = () => patchClip({ chromaKey: toggle.checked ? { enabled: true, color: color.value, similarity: Number(sim.value), blend: Number(blend.value) } : undefined });
  for (const [label, hex] of [['Green screen', '#00b140'], ['Blue screen', '#0047bb'], ['Cyan plate', '#00bcd4']]) {
    const p = make('button', 'rp-pill', label); p.type = 'button';
    p.onclick = act(() => { color.value = hex; toggle.checked = true; save(); });
    presets.append(p);
  }
  for (const el of [toggle, color, sim, blend]) el.onchange = act(save);
  colorRow.append(color); simRow.append(sim); blendRow.append(blend);
  wrap.append(toggleRow, presets, colorRow, simRow, blendRow); layer.body.append(wrap);
  return layers.open(layer);
}

function openRemoveBgSheet(env) {
  const { adapter, layers, make, act, patchClip } = env;
  const target = selectedTarget(adapter.doc(), adapter.selection());
  if (!target || target.kind !== 'video') return;
  const cur = target.clip.removeBg ?? { enabled: false, strength: 60 };
  const layer = layers.create('Remove background', 'ds-sheet'), wrap = make('div', 'rp-section');
  const help = make('p', 'video-help', 'Isolates foreground subject from border backdrop into RGBA alpha while keeping the original source clip intact.');
  const toggleRow = make('label', 'rp-inline', ''), toggle = make('input', '');
  toggle.type = 'checkbox'; toggle.checked = Boolean(cur.enabled); toggle.dataset.removebgEnabled = '';
  toggleRow.append(toggle, make('span', '', 'Remove clip background'));
  const strengthRow = make('label', 'rp-field', 'Foreground matte strength (%)'), strength = make('input', '');
  strength.type = 'range'; strength.min = '1'; strength.max = '100'; strength.value = String(cur.strength); strength.dataset.removebgStrength = '';
  const save = () => patchClip({ removeBg: toggle.checked ? { enabled: true, strength: Number(strength.value) } : undefined });
  toggle.onchange = act(save); strength.onchange = act(save);
  strengthRow.append(strength); wrap.append(help, toggleRow, strengthRow); layer.body.append(wrap);
  return layers.open(layer);
}

function openStabilizeSheet(env) {
  const { adapter, layers, make, act, patchClip } = env;
  const target = selectedTarget(adapter.doc(), adapter.selection());
  if (!target || target.kind !== 'video') return;
  const layer = layers.create('Stabilize', 'ds-sheet'), wrap = make('div', 'rp-section');
  const help = make('p', 'video-help', 'Smooths handheld camera motion in preview and FFmpeg deshake export.');
  const group = make('div', 'rp-pill-group');
  const sync = mode => { for (const b of group.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.stabilizeMode === mode)); };
  for (const spec of Object.values(STABILIZE_MODES)) {
    const cropPct = Math.round((spec.zoom - 1) * 100);
    const btn = make('button', 'rp-pill', cropPct ? `${spec.label} (${cropPct}% margin)` : spec.label);
    btn.type = 'button'; btn.dataset.stabilizeMode = spec.id;
    btn.onclick = act(() => { if (patchClip({ stabilize: spec.id === 'off' ? undefined : spec.id })) sync(spec.id); });
    group.append(btn);
  }
  sync(target.clip.stabilize ?? 'off'); wrap.append(help, group); layer.body.append(wrap);
  return layers.open(layer);
}

function openVoiceSheet(env) {
  const { adapter, layers, make, act, setStatus } = env, layer = layers.create('Voice narration', 'ds-sheet'), wrap = make('div', 'rp-section');
  const textField = make('label', 'rp-field', 'Narration script'), text = make('textarea', '');
  text.rows = 3; text.maxLength = 400; text.placeholder = 'Write narration to synthesize onto an audio track…'; text.dataset.voiceText = '';
  const voiceField = make('label', 'rp-field', 'Voice'), voice = make('select', ''); voice.dataset.voiceSelect = '';
  for (const [id, label] of VOICES) voice.append(new Option(label, id));
  const placeField = make('label', 'rp-field', 'Placement'), place = make('select', '');
  place.append(new Option('At playhead', 'playhead'), new Option('Start of timeline', 'start'));
  const submit = make('button', '', 'Synthesize voice clip'); submit.type = 'button'; submit.dataset.voiceSubmit = '';
  const status = make('p', 'video-help', 'Synthesizes a 48 kHz WAV voice clip onto a timeline audio track.'); status.dataset.voiceStatus = '';
  submit.onclick = act(async () => {
    const script = text.value.trim();
    if (!script) { status.textContent = 'Enter narration text first.'; return; }
    submit.disabled = true; status.textContent = 'Synthesizing voice clip…';
    try {
      const startFrame = place.value === 'playhead' ? adapter.frame() : 0;
      const res = await call('/voice', { method: 'POST', body: { text: script, voice: voice.value } });
      const ok = adapter.apply(cur => placeAudioClipOnTimeline(cur, res.media, `Voice: ${script.slice(0, 36)}`, startFrame));
      status.textContent = ok ? 'Voice clip added to audio track.' : 'Could not place voice clip on timeline.';
      if (ok) setStatus?.('Voice narration added.');
    } catch (err) { status.textContent = describe(err); } finally { submit.disabled = false; }
  });
  textField.append(text); voiceField.append(voice); placeField.append(place);
  wrap.append(textField, voiceField, placeField, submit, status); layer.body.append(wrap);
  return layers.open(layer);
}

async function openSoundLibrarySheet(env) {
  const { domDoc, adapter, layers, make, act } = env, layer = layers.create('Sound effects & music', 'ds-sheet'), wrap = make('div', 'rp-section');
  const tabs = make('div', 'rp-pill-group'), list = make('ul', 'rp-sound-list'), previewAudio = domDoc.createElement('audio');
  const status = make('p', 'video-help', 'Loading CC0-1.0 procedural music beds and sound effects…');
  let catalog = [], filter = 'all';
  const renderItems = () => {
    for (const b of tabs.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.soundTab === filter));
    list.replaceChildren(...catalog.filter(item => filter === 'all' || item.category === filter).map(item => {
      const li = make('li', 'rp-sound-item'), head = make('div', 'rp-inline'), btns = make('div', 'rp-inline');
      head.append(make('strong', '', `${item.title} · ${item.durationSeconds ?? item.seconds}s`), make('span', 'rp-badge', `${item.license} · ${item.attribution}`));
      const listen = make('button', '', 'Preview'); listen.type = 'button';
      listen.onclick = () => { previewAudio.src = `${BASE}/sound-library/${encodeURIComponent(item.id)}/preview`; previewAudio.play().catch(() => {}); };
      const add = make('button', '', 'Add to timeline'); add.type = 'button'; add.dataset.soundImport = item.id;
      add.onclick = act(async () => {
        add.disabled = true; status.textContent = `Adding ${item.title}…`;
        try {
          const res = await call(`/sound-library/${encodeURIComponent(item.id)}/import`, { method: 'POST', body: {} });
          const ok = adapter.apply(cur => placeAudioClipOnTimeline(cur, res.media, item.title, item.category === 'sfx' ? adapter.frame() : 0));
          status.textContent = ok ? `Added ${item.title} (${item.license}) to audio track.` : 'Timeline audio tracks are full.';
        } catch (err) { status.textContent = describe(err); } finally { add.disabled = false; }
      });
      btns.append(listen, add); li.append(head, btns); return li;
    }));
  };
  for (const [id, label] of [['all', 'All'], ['music', 'Music beds'], ['sfx', 'Sound effects']]) {
    const b = make('button', 'rp-pill', label); b.type = 'button'; b.dataset.soundTab = id;
    b.onclick = () => { filter = id; renderItems(); }; tabs.append(b);
  }
  wrap.append(status, tabs, list); layer.body.append(wrap);
  const opened = layers.open(layer);
  call('/sound-library').then(res => { catalog = res.items ?? []; status.textContent = 'CC0-1.0 licensed procedural audio. Preview or add to an audio track.'; renderItems(); }).catch(err => { status.textContent = describe(err); });
  return opened;
}

function buildAudioActionsNode(env) {
  const { layers, make, act } = env, box = make('div', 'ds-menu-list');
  const voiceBtn = make('button', 'ds-menu-row', 'Voice'); voiceBtn.type = 'button'; voiceBtn.dataset.audioVoice = '';
  const sfxBtn = make('button', 'ds-menu-row', 'Sound effects'); sfxBtn.type = 'button'; sfxBtn.dataset.audioSfx = '';
  voiceBtn.onclick = act(async () => { const top = layers.top(); if (top) await layers.close(top); await openVoiceSheet(env); });
  sfxBtn.onclick = act(async () => { const top = layers.top(); if (top) await layers.close(top); await openSoundLibrarySheet(env); });
  box.append(voiceBtn, sfxBtn);
  return box;
}

const ASPECT_OPTIONS = Object.freeze([
  ['16:9', '16:9 Landscape'],
  ['9:16', '9:16 Vertical'],
  ['1:1', '1:1 Square'],
]);

function openNewProjectSheet(env) {
  const { adapter, layers, make, act } = env, layer = layers.create('New project', 'ds-sheet'), wrap = make('div', 'rp-section');
  const titleField = make('label', 'rp-field', 'Project name'), titleInput = make('input', '');
  titleInput.type = 'text'; titleInput.maxLength = 160; titleInput.value = 'Untitled video'; titleInput.dataset.newProjectTitle = '';
  const ratioHeading = make('p', 'video-help', 'Aspect ratio'), ratioGroup = make('div', 'rp-pill-group');
  let chosen = resolveAspectRatio(adapter.doc());
  const sync = () => { for (const b of ratioGroup.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.newAspectRatio === chosen)); };
  for (const [value, label] of ASPECT_OPTIONS) {
    const b = make('button', 'rp-pill', label); b.type = 'button'; b.dataset.newAspectRatio = value;
    b.onclick = () => { chosen = value; sync(); };
    ratioGroup.append(b);
  }
  const createBtn = make('button', 'primary', 'Create project'); createBtn.type = 'button'; createBtn.dataset.newProjectCreate = '';
  createBtn.onclick = act(async () => {
    await layers.close(layer.dialog);
    adapter.startNew({ title: titleInput.value.trim() || 'Untitled video', aspectRatio: chosen });
  });
  sync(); titleField.append(titleInput); wrap.append(titleField, ratioHeading, ratioGroup, createBtn); layer.body.append(wrap);
  return layers.open(layer);
}

function openAspectRatioSheet(env) {
  const { adapter, layers, make, act } = env, layer = layers.create('Aspect ratio', 'ds-sheet'), wrap = make('div', 'rp-section');
  const help = make('p', 'video-help', 'Choose the canvas shape for preview and MP4 export.');
  const group = make('div', 'rp-pill-group');
  const sync = ratio => { for (const b of group.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.aspectRatioPick === ratio)); };
  for (const [value, label] of ASPECT_OPTIONS) {
    if (!ASPECT_RATIOS.includes(value)) continue;
    const b = make('button', 'rp-pill', label); b.type = 'button'; b.dataset.aspectRatioPick = value;
    b.onclick = act(() => { if (adapter.apply(cur => timeline.setAspectRatio(cur, value))) sync(value); });
    group.append(b);
  }
  sync(resolveAspectRatio(adapter.doc())); wrap.append(help, group); layer.body.append(wrap);
  return layers.open(layer);
}

function renderRevisionsList(env, list, status, revisions) {
  const { adapter, make, act } = env, currentRev = adapter.state.revision, canEdit = adapter.editable();
  if (!revisions.length) { list.replaceChildren(); status.textContent = 'No saved revisions yet.'; return; }
  status.textContent = 'Restoring an earlier version saves a new revision and keeps all prior history.';
  list.replaceChildren(...revisions.map(entry => {
    const li = make('li', 'rp-rev-item'), head = make('div', 'rp-inline');
    const isCurrent = entry.revision === currentRev;
    head.append(make('strong', '', `Revision ${entry.revision}${isCurrent ? ' (Current)' : ''}`), make('span', 'rp-badge', new Date(entry.createdAt).toLocaleString()));
    const detail = make('p', 'muted small', entry.summary ? `${entry.title} · ${entry.summary}` : entry.title);
    const restoreBtn = make('button', '', isCurrent ? 'Current version' : 'Restore');
    restoreBtn.type = 'button'; restoreBtn.disabled = isCurrent || !canEdit || adapter.state.busy;
    restoreBtn.dataset.restoreRevision = String(entry.revision);
    restoreBtn.setAttribute('aria-label', `Restore revision ${entry.revision}`);
    restoreBtn.onclick = act(async () => {
      restoreBtn.disabled = true; status.textContent = `Restoring revision ${entry.revision}…`;
      try {
        const res = await call(`/projects/${encodeURIComponent(adapter.state.projectId)}/revisions/restore`, {
          method: 'POST', body: { revision: entry.revision, baseRevision: adapter.state.revision },
        });
        adapter.adoptRestored?.(res);
        const refreshed = await call(`/projects/${encodeURIComponent(adapter.state.projectId)}/revisions`);
        renderRevisionsList(env, list, status, refreshed.revisions ?? []);
        status.textContent = `Restored revision ${res.restoredFromRevision} as revision ${res.project.revision}.`;
      } catch (err) { status.textContent = describe(err); restoreBtn.disabled = false; }
    });
    li.append(head, detail, restoreBtn);
    return li;
  }));
}

function openRevisionsSheet(env) {
  const { adapter, layers, make } = env, layer = layers.create('Version history', 'ds-sheet'), wrap = make('div', 'rp-section');
  const status = make('p', 'video-help', adapter.state.projectId ? 'Loading saved revisions…' : 'Save this project first to view version history.');
  status.dataset.revisionsStatus = '';
  const list = make('ul', 'rp-rev-list'); list.dataset.revisionsList = '';
  wrap.append(status, list); layer.body.append(wrap);
  const opened = layers.open(layer);
  if (adapter.state.projectId) {
    call(`/projects/${encodeURIComponent(adapter.state.projectId)}/revisions`)
      .then(res => renderRevisionsList(env, list, status, res.revisions ?? []))
      .catch(err => { status.textContent = describe(err); });
  }
  return opened;
}

function buildExportProfileNode(env, exportMp4Button) {
  const { adapter, exporter, make, act } = env, rows = make('div', 'video-export-rows'), resGroup = make('div', 'rp-pill-group'), fpsGroup = make('div', 'rp-pill-group');
  const estimate = make('p', 'video-help', ''), working = make('div', 'video-export-row');
  working.dataset.exportSummaryRow = '';
  const summaryLabel = make('span', 'video-export-name', '');
  let chosen = optionsFromProfile(adapter.doc().profile);
  exporter.setOptions(chosen);
  const updateSummary = () => {
    const aspectRatio = resolveAspectRatio(adapter.doc());
    const spec = resolveExportSpec({ variant: 'export', resolution: chosen.resolution, fps: chosen.fps, aspectRatio, timelineFrames30: Math.max(30, timelineFrames(adapter.doc())) });
    summaryLabel.textContent = `${EXPORT_RESOLUTIONS[chosen.resolution].label} · ${aspectRatio} (${spec.width}×${spec.height}) · ${spec.fps} fps`;
    estimate.textContent = `Estimated output: ~${(spec.estimatedBytes / 1048576).toFixed(1)} MB · ~${spec.estimatedSeconds}s render`;
    for (const b of resGroup.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.exportRes === chosen.resolution));
    for (const b of fpsGroup.querySelectorAll('button')) b.setAttribute('aria-pressed', String(Number(b.dataset.exportFps) === chosen.fps));
  };
  const choose = async patch => {
    chosen = { ...chosen, ...patch }; exporter.setOptions(chosen);
    const aspectRatio = resolveAspectRatio(adapter.doc());
    const spec = resolveExportSpec({ variant: 'export', resolution: chosen.resolution, fps: chosen.fps, aspectRatio, timelineFrames30: Math.max(30, timelineFrames(adapter.doc())) });
    updateSummary();
    if (adapter.editable() && adapter.doc().profile !== spec.profile) { adapter.apply(cur => validateTimeline({ ...cur, profile: spec.profile })); await adapter.save(); }
  };
  for (const res of Object.values(EXPORT_RESOLUTIONS)) {
    const b = make('button', 'rp-pill', res.label); b.type = 'button'; b.dataset.exportRes = res.id;
    b.onclick = act(() => choose({ resolution: res.id })); resGroup.append(b);
  }
  for (const fps of EXPORT_FPS_VALUES) {
    const b = make('button', 'rp-pill', `${fps} fps`); b.type = 'button'; b.dataset.exportFps = String(fps);
    b.onclick = act(() => choose({ fps })); fpsGroup.append(b);
  }
  updateSummary();
  working.append(summaryLabel, exportMp4Button); rows.append(resGroup, fpsGroup, estimate, working);
  return rows;
}

function catalogExportHref(ext, q, sort) {
  const qs = new URLSearchParams();
  if (q && q.trim()) qs.set('q', q.trim());
  if (sort && sort !== 'updated_desc') qs.set('sort', sort);
  const text = qs.toString();
  return `${BASE}/catalog/export.${ext}${text ? `?${text}` : ''}`;
}

function parseProjectOption(option, index) {
  const label = String(option.textContent || '').trim();
  const revMatch = /·\s*revision\s+(\d+)\s*$/i.exec(label);
  const revision = revMatch ? Number(revMatch[1]) : 1;
  const title = revMatch ? label.slice(0, revMatch.index).trim() : label;
  return { id: option.value, label, title, revision, index };
}

function buildProjectCatalogNode(env, select, onPick) {
  const { make, act } = env;
  const items = [...select.options].filter(o => o.value).map(parseProjectOption);
  let q = '';
  let sort = 'updated_desc';
  const wrap = make('div', 'rp-catalog-tools');
  const searchField = make('label', 'rp-field', 'Filter projects');
  const search = make('input', '');
  search.type = 'search'; search.id = 'videoCatalogSearch'; search.maxLength = 120; search.placeholder = 'Title or ID';
  searchField.append(search);
  const chips = make('div', 'rp-catalog-chips');
  chips.id = 'videoCatalogSortChips'; chips.setAttribute('role', 'group'); chips.setAttribute('aria-label', 'Sort saved projects');
  const summary = make('p', 'video-help', ''); summary.id = 'videoCatalogSummary'; summary.setAttribute('role', 'status');
  const exportsRow = make('div', 'rp-catalog-exports');
  const jsonLink = make('a', 'rp-link-btn', 'Export JSON'); jsonLink.id = 'exportVideoCatalogJson';
  const mdLink = make('a', 'rp-link-btn', 'Brief (.md)'); mdLink.id = 'exportVideoCatalogMd';
  exportsRow.append(jsonLink, mdLink);
  const list = make('div', 'ds-menu-list'); list.id = 'videoCatalogList';

  const render = () => {
    const needle = q.trim().toLowerCase();
    const visible = items.filter(it => !needle || `${it.title} ${it.id}`.toLowerCase().includes(needle));
    if (sort === 'title') visible.sort((a, b) => a.title.localeCompare(b.title));
    else if (sort === 'revision_desc') visible.sort((a, b) => b.revision - a.revision || a.index - b.index);
    else visible.sort((a, b) => a.index - b.index);
    const totalRevs = visible.reduce((acc, it) => acc + it.revision, 0);
    summary.textContent = `${visible.length === items.length ? `${items.length}` : `${visible.length} of ${items.length}`} ${items.length === 1 ? 'project' : 'projects'} · ${totalRevs} total ${totalRevs === 1 ? 'revision' : 'revisions'}`;
    jsonLink.href = catalogExportHref('json', q, sort);
    mdLink.href = catalogExportHref('md', q, sort);
    for (const b of chips.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.sort === sort));
    list.replaceChildren(...visible.map(it => {
      const entry = make('button', 'ds-menu-row', it.label); entry.type = 'button';
      entry.onclick = act(() => onPick(it.id)); return entry;
    }));
  };
  for (const [val, lbl] of [['updated_desc', 'Recent'], ['title', 'A–Z'], ['revision_desc', 'Most revisions']]) {
    const b = make('button', 'rp-catalog-chip', lbl); b.type = 'button'; b.dataset.sort = val;
    b.onclick = act(() => { sort = val; render(); }); chips.append(b);
  }
  search.addEventListener('input', () => { q = search.value; render(); });
  render();
  wrap.append(searchField, chips, summary, exportsRow, list);
  return wrap;
}

export function createRpSheets({ doc: domDoc, adapter, exporter, layers, make, act, setStatus }) {
  const patchClip = patch => adapter.apply(current => {
    const sel = adapter.selection();
    if (!sel) throw new Error('Select a clip on the timeline first.');
    return current.version === 2 ? applyMultitrack(current, { type: 'clip', id: sel.id, patch }) : timeline.patchSegment(current, sel.id, patch);
  });
  const env = { domDoc, adapter, exporter, layers, make, act, setStatus, patchClip };
  return {
    openNewProjectSheet: () => openNewProjectSheet(env),
    openAspectRatioSheet: () => openAspectRatioSheet(env),
    openRevisionsSheet: () => openRevisionsSheet(env),
    openSpeedSheet: () => openSpeedSheet(env),
    buildAutoCaptionsNode: () => buildAutoCaptionsNode(env),
    openStickersSheet: () => openStickersSheet(env),
    openLooksSheet: mode => openLooksSheet(env, mode),
    openChromaKeySheet: () => openChromaKeySheet(env),
    openRemoveBgSheet: () => openRemoveBgSheet(env),
    openStabilizeSheet: () => openStabilizeSheet(env),
    openVoiceSheet: () => openVoiceSheet(env),
    openSoundLibrarySheet: () => openSoundLibrarySheet(env),
    buildAudioActionsNode: () => buildAudioActionsNode(env),
    buildExportProfileNode: btn => buildExportProfileNode(env, btn),
    buildProjectCatalogNode: (select, onPick) => buildProjectCatalogNode(env, select, onPick),
  };
}
