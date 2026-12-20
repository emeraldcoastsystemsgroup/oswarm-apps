import {readVideoArtifact} from './artifact-import.mjs';
import {bindVideoFoundation} from './editor-foundation-adapter.mjs';
import { motionSourceUrl } from './motion-source.mjs';
import { createMultitrackEditor } from './multitrack-editor.mjs';
import { applyMultitrack } from './multitrack-model.mjs';
import * as model from './timeline-model.mjs';
import { resolveAspectRatio, timelineFrames } from './timeline-validation.mjs';
import { createTimelineHistory } from './timeline-history.mjs';
import { call, describe, upload, configureMediaTransport } from './editor-api.mjs';
import { remainingFrames, renderBed, renderInspector, renderSources, renderTitles, renderTrack } from './timeline-view.mjs';
import { createPlayer } from './editor-player.mjs';
import { createExporter } from './editor-export.mjs';

const incomingVideoRefs=new URLSearchParams(location.search).getAll('artifact');
const $ = id => document.getElementById(id);
const state = { history: null, projectId: null, revision: null, savedText: '', selected: null, permissions: {}, busy: false, draftEpoch: 0, deleteConfirmed: false };
const wideScreen = () => !matchMedia('(max-width:800px)').matches;
let player, exporter, multitrack, foundation;
let textSelection = null, editingTitleId = null;
function selection(){return textSelection&&doc()[textSelection.kind]?.some(item=>item.id===textSelection.id)?textSelection:doc().version===2?(multitrack?.selected()?{kind:'clip',id:multitrack.selected().clip.id}:null):(state.selected?{kind:'segment',id:state.selected}:null);}
function selectText(kind,id){textSelection={kind,id};state.selected=null;player?.seek(doc()[kind].find(item=>item.id===id)?.start??0);}
let motionJobs = [], motionPending = null, uploadedMediaItems = [];
let pendingSave = null;
function renderMotion(current,canEdit) {
  const replace = $('motionReplace'), selected = replace.value;
  replace.replaceChildren(new Option('Add as a new source',''),...Object.entries(current.sources).filter(([,source]) => source.motion).map(([key,source]) => new Option(`Refresh ${source.name} · source revision ${source.motion.revision}`,key)));
  replace.value = selected; replace.disabled = !canEdit || state.busy;
  $('importMotion').disabled = !canEdit || !state.permissions.change || !state.permissions.read || state.busy || !$('motionRender').value;
  $('motionSources').replaceChildren(...Object.values(current.sources).filter(source => source.motion).map(source => {
    const item = document.createElement('li'), link = document.createElement('a');
    link.textContent = `Edit ${source.name} in Motion · source revision ${source.motion.revision}`;link.href=motionSourceUrl(source.motion);link.target='_blank';link.rel='noopener';item.append(link);return item;
  }));
}

const doc = () => state.history.current();
const dirty = () => JSON.stringify(doc()) !== state.savedText;
const editable = () => !!(state.projectId ? state.permissions.change : state.permissions.create);
const draftKey = () => `video-editor-draft:${state.projectId ?? 'new'}`;

function setStatus(text) { $('status').textContent = text; }
function showError(text) { $('error').textContent = text; $('error').hidden = false; }
function hideError() {
  $('error').hidden = true;
  $('conflictActions').hidden = true;
  $('mediaUploadError').hidden = true;
}

/** The draft is a per-browser convenience: storage may be unavailable, and the in-memory draft stays authoritative. */
function persistDraft() {
  try {
    if (dirty()) localStorage.setItem(draftKey(), JSON.stringify({ baseRevision: state.revision, document: doc() }));
    else localStorage.removeItem(draftKey());
  } catch { /* storage unavailable: the in-memory draft is unaffected */ }
}
function readDraft() {
  try { const raw = localStorage.getItem(draftKey()); return raw ? JSON.parse(raw) : null; } catch { return null; }
}

function render() {
  const current = doc(), canEdit = editable(), advanced = current.version === 2;
  $('track').hidden = advanced; $('titleTrack').hidden = advanced; $('timelineHeading').textContent = advanced ? 'Playhead' : 'Timeline';
  $('segmentControls').closest('section').hidden = advanced;
  renderSources($('sources'), current, canEdit);
  if (state.selected && !current.segments.some(segment => segment.id === state.selected)) state.selected = null;
  renderTrack($('track'), current, state.selected);
  if (editingTitleId && !current.titles.some(item => item.id === editingTitleId)) resetTitleForm();
  renderTitles($('titleTrack'), $('titles'), current, canEdit);
  renderInspector({ none: $('noSelection'), controls: $('segmentControls'), trimIn: $('trimIn'), trimOut: $('trimOut'), volume: $('segmentVolume'),
    volumeValue: $('segmentVolumeValue'), buttons: [$('split'), $('duplicateSegment'), $('moveLeft'), $('moveRight'), $('removeSegment')] }, current, state.selected, canEdit);
  renderBed($('bedSource'), $('bedVolume'), $('bedVolumeValue'), current, canEdit);
  const projectName = $('projectName');
  if (document.activeElement !== projectName || !canEdit) projectName.value = current.name;
  projectName.disabled = !canEdit;
  const aspectSelect = $('projectAspectRatio');
  if (aspectSelect) { aspectSelect.value = resolveAspectRatio(current); aspectSelect.disabled = !canEdit; }
  const canUpload = !!(state.permissions.create || state.permissions.change) && canEdit;
  $('addClip').disabled = !canUpload; $('addBed').disabled = !canUpload;
  $('undo').disabled = !state.history.canUndo(); $('redo').disabled = !state.history.canRedo();
  $('saveProject').disabled = state.busy || !canEdit || (!!state.projectId && !dirty());
  $('saveAsNew').disabled = state.busy || !state.permissions.create;
  $('deleteProject').disabled = state.busy || !state.projectId || !state.permissions.delete;
  $('deleteProject').title = state.permissions.delete ? '' : 'Your access does not include deleting projects.';
  $('addTitle').disabled = !canEdit || !(current.version === 2 ? current.tracks.some(t => t.clips.length) : current.segments.length);
  $('dirtyFlag').hidden = !dirty();
  renderMotion(current,canEdit); renderUploadedMedia(canEdit); multitrack?.render(); player.refresh(); exporter.refresh(); foundation?.refresh();
}

function renderUploadedMedia(canEdit) {
  const list = $('uploadedMedia'), status = $('uploadedMediaStatus'), refreshBtn = $('refreshUploadedMedia');
  if (!list) return;
  if (refreshBtn) refreshBtn.disabled = state.busy || !state.permissions.read;
  if (!uploadedMediaItems.length) {
    list.replaceChildren();
    if (status && !status.textContent) status.textContent = state.permissions.read ? 'No uploaded clips yet.' : '';
    return;
  }
  if (status) status.textContent = `${uploadedMediaItems.length} owned ${uploadedMediaItems.length === 1 ? 'upload' : 'uploads'} ready to add.`;
  list.replaceChildren(...uploadedMediaItems.map(item => {
    const li = document.createElement('li');
    const name = document.createElement('span'); name.className = 'source-name'; name.textContent = item.title;
    const detail = document.createElement('span'); detail.className = 'muted small';
    detail.textContent = `${item.kind === 'video' ? `${item.width}×${item.height}` : 'WAV'} · ${(item.durationMs / 1000).toFixed(1)}s`;
    const addBtn = document.createElement('button'); addBtn.type = 'button'; addBtn.textContent = 'Add to timeline';
    addBtn.disabled = !canEdit || state.busy; addBtn.dataset.useUploadedMedia = item.id;
    li.append(name, detail, addBtn);
    return li;
  }));
}

async function loadUploadedMedia() {
  if (!state.permissions.read) return;
  try {
    const { media } = await call('/media');
    uploadedMediaItems = Array.isArray(media) ? media : [];
    renderUploadedMedia(editable());
  } catch {
    if ($('uploadedMediaStatus')) $('uploadedMediaStatus').textContent = 'Uploaded library is unavailable right now.';
  }
}

function placeUploadedMedia(id) {
  const item = uploadedMediaItems.find(entry => entry.id === id);
  if (!item) return;
  const changed = apply(current => {
    const existing = Object.entries(current.sources).find(([, src]) => src.asset === item.id);
    const added = existing ? { document: current, key: existing[0] } : model.addSource(current, item.sourceMetadata);
    if (added.document.version === 2) return multitrack.appendSource(added.document, added.key);
    if (item.kind === 'audio' && !added.document.audioBed) return model.setAudioBed(added.document, added.key, 40);
    return item.kind === 'video' && remainingFrames(added.document) > 0 ? model.appendSegment(added.document, added.key) : added.document;
  });
  if (changed) setStatus(`${item.title} added to timeline.`);
}

function commit(next) {
  try { state.history.commit(next); } catch (error) { showError(error.message); return false; }
  hideError(); persistDraft(); render(); return true;
}
function apply(change) {
  try { return commit(change(doc())); } catch (error) { showError(error.message); return false; }
}

function cleanName(name, kind) {
  const text = String(name || '').replace(/[\u0000-\u001f\u007f-\u009f‪-‮⁦-⁩]/g, '').trim().slice(0, 120);
  return text || (kind === 'video' ? 'Clip' : 'Music');
}
function sourceOf(media, name) {
  return media.kind === 'video'
    ? { kind: 'video', asset: media.id, name, frames: media.frames, width: media.width, height: media.height, audio: media.hasAudio }
    : { kind: 'audio', asset: media.id, name, frames: media.frames };
}

async function uploadFile(kind, input) {
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  try {
    await uploadMediaFile(kind, file);
  } catch (error) {
    if (input.closest('dialog[open]')) {
      const feedback = $('mediaUploadError');
      feedback.hidden = false;
      feedback.textContent = describe(error);
    }
  }
}
async function uploadMediaFile(kind,file,expectedHash) {
  const epoch=state.draftEpoch;
  hideError(); setStatus(`Uploading ${cleanName(file.name, kind)}…`);
  try {
    const media = await upload(kind, file);
    if(state.draftEpoch!==epoch)throw new Error('The open video changed. Its timeline was kept; choose the clip again.');
    if(expectedHash&&media.sha256!==expectedHash)throw new Error('The imported video bytes do not match the protected artifact.');
    const changed = apply(current => {
      const added = model.addSource(current, sourceOf(media, cleanName(file.name, kind)));
      if (added.document.version === 2) return multitrack.appendSource(added.document, added.key);
      if (kind === 'audio' && !added.document.audioBed) return model.setAudioBed(added.document, added.key, 40);
      return kind === 'video' && remainingFrames(added.document) > 0 ? model.appendSegment(added.document, added.key) : added.document;
    });
    if (!changed) throw new Error('The uploaded media could not be added to this timeline. Correct the timeline and try again.');
    setStatus(`${cleanName(file.name, kind)} added.`);
    void loadUploadedMedia();
  } catch (error) { showError(describe(error)); setStatus('Upload failed. Your edits are still here.');throw error; }
}

async function loadProjects() {
  if (!state.permissions.read) return;
  try {
    const { projects } = await call('/projects');
    const select = $('projectList');
    select.replaceChildren(new Option('Open a saved project…', ''), ...projects.map(project => new Option(`${project.title} · revision ${project.revision}`, project.id)));
    select.value = state.projectId ?? ''; select.disabled = !projects.length;
  } catch (error) { showError(describe(error)); }
}

function adopt(project) {
  state.draftEpoch += 1;
  state.projectId = project.id; state.revision = project.revision; state.selected = null;
  state.history.reset(project.document); state.savedText = JSON.stringify(doc());
  $('projectName').value = doc().name;
  try { history.replaceState(null, '', `?project=${project.id}`); } catch { /* embedded without history access */ }
}

async function open(id) {
  hideError(); setStatus('Opening…');
  try {
    adopt((await call(`/projects/${encodeURIComponent(id)}`)).project);
    const draft = readDraft();
    if (draft && draft.baseRevision === state.revision && commit(draft.document)) setStatus('Restored your unsaved edits.');
    else setStatus(`Saved · revision ${state.revision}`);
  } catch (error) { showError(describe(error)); setStatus('That project could not be opened.'); }
  render(); await loadProjects();
}

function save(asNew = false) {
  pendingSave ??= saveNow(asNew).finally(() => { pendingSave = null; });
  return pendingSave;
}

async function saveNow(asNew = false) {
  await foundation?.flushPending();
  if (state.busy || (asNew ? !state.permissions.create : !editable())) return;
  if (editable() && !commitProjectName()) return;
  hideError(); state.busy = true; setStatus('Saving…'); render();
  const current = doc(), body = { title: current.name, document: current }, previousKey = draftKey();
  const sourceProject = state.projectId, sourceEpoch = state.draftEpoch;
  try {
    const { project } = asNew || !state.projectId
      ? await call('/projects', { method: 'POST', body })
      : await call(`/projects/${state.projectId}/revisions`, { method: 'POST', body: { baseRevision: state.revision, ...body } });
    if (state.projectId !== sourceProject || state.draftEpoch !== sourceEpoch) return;
    try { localStorage.removeItem(previousKey); } catch { /* storage unavailable */ }
    state.projectId = project.id; state.revision = project.revision; state.savedText = JSON.stringify(current);
    try { localStorage.removeItem(draftKey()); history.replaceState(null, '', `?project=${project.id}`); } catch { /* storage or history unavailable */ }
    setStatus(`Saved · revision ${project.revision}`);
    loadProjects();
  } catch (error) {
    showError(describe(error)); setStatus('Not saved. Your edits are still here.');
    $('conflictActions').hidden = error.code !== 'video_edit_revision_conflict';
  } finally { state.busy = false; render(); }
}

/** Delete the open saved project and its exports after the person confirms; their unsaved draft of it goes too. */
async function deleteProject() {
  if (state.busy || !state.projectId || !state.permissions.delete) return;
  const name = doc().name;
  // The person confirms in the page (the Project menu's sheet); a press that did not come through it opens that sheet.
  if (!state.deleteConfirmed) { foundation?.confirmDelete?.(); return; }
  state.deleteConfirmed = false;
  hideError(); state.busy = true; setStatus('Deleting…'); render();
  const key = draftKey();
  try {
    await call(`/projects/${encodeURIComponent(state.projectId)}`, { method: 'DELETE', body: { baseRevision: state.revision } });
    try { localStorage.removeItem(key); } catch { /* storage unavailable */ }
    state.busy = false; startNew(); setStatus(`Deleted ${name}.`);
  } catch (error) { showError(describe(error)); setStatus('Not deleted.'); }
  finally { state.busy = false; render(); await loadProjects(); }
}

function startNew(options) {
  const explicit = Boolean(options && typeof options === 'object' && ('aspectRatio' in options || 'title' in options));
  const title = explicit && typeof options.title === 'string' && options.title.trim() ? options.title.trim() : 'Untitled video';
  const createOpts = explicit && options.aspectRatio ? { aspectRatio: options.aspectRatio } : {};
  state.draftEpoch += 1;
  hideError(); state.projectId = null; state.revision = null; state.selected = null;
  state.history.reset(model.createTimeline(title, createOpts)); state.savedText = JSON.stringify(doc());
  try { history.replaceState(null, '', location.pathname); } catch { /* embedded without history access */ }
  if (explicit) {
    try { localStorage.removeItem(draftKey()); } catch { /* storage unavailable */ }
    setStatus(`New ${resolveAspectRatio(doc())} project.`);
  } else {
    const draft = readDraft();
    if (draft && draft.baseRevision === null && commit(draft.document)) setStatus('Restored your unsaved edits.');
    else setStatus('New project.');
  }
  $('projectName').value = doc().name;
  render();
}

function selectedIndex() { return doc().segments.findIndex(segment => segment.id === state.selected); }
function split() {
  const located = model.locateFrame(doc(), player.frame());
  if (!located || player.frame() === located.segment.start) { showError('Move the playhead inside a segment to split it.'); return; }
  apply(current => { const result = model.splitSegment(current, located.segment.id, player.frame()); state.selected = result.right; return result.document; });
}
function move(delta) {
  const index = selectedIndex();
  if (index < 0) return;
  const to = index + delta;
  if (to < 0 || to >= doc().segments.length) return;
  apply(current => model.moveSegment(current, state.selected, to));
}
function adoptRestored(result) {
  const project = result.project;
  state.draftEpoch += 1;
  state.projectId = project.id; state.revision = project.revision; state.selected = null;
  state.history.commit(project.document); state.savedText = JSON.stringify(doc());
  try { localStorage.removeItem(draftKey()); history.replaceState(null, '', `?project=${project.id}`); } catch { /* unavailable */ }
  hideError(); render();
  setStatus(`Restored revision ${result.restoredFromRevision} as revision ${project.revision}.`);
  void loadProjects();
}

function removeSelected() { if (selectedIndex() >= 0) apply(current => model.removeSegment(current, state.selected)); }
function duplicateSelected() {
  if (selectedIndex() < 0) return;
  apply(current => { const result = model.duplicateSegment(current, state.selected); state.selected = result.id; return result.document; });
}
function undo() { if (state.history.canUndo()) { state.history.undo(); persistDraft(); render(); } }
function redo() { if (state.history.canRedo()) { state.history.redo(); persistDraft(); render(); } }

function syncTitleBgVisibility() {
  const hasBox = $('titleBgMode')?.value === 'color';
  if ($('titleBgColorWrap')) $('titleBgColorWrap').hidden = !hasBox;
}

function resetTitleForm() {
  editingTitleId = null;
  if ($('titleEditBanner')) { $('titleEditBanner').hidden = true; $('titleEditBanner').textContent = ''; }
  if ($('cancelTitleEdit')) $('cancelTitleEdit').hidden = true;
  if ($('addTitle')) $('addTitle').textContent = 'Add title at playhead';
  if ($('titleText')) $('titleText').value = '';
  if ($('titleSeconds')) $('titleSeconds').value = '2';
  if ($('titlePosition')) $('titlePosition').value = 'bottom';
  if ($('titleSize')) $('titleSize').value = 'medium';
  if ($('titleFont')) $('titleFont').value = 'sans';
  if ($('titleColor')) $('titleColor').value = '#ffffff';
  if ($('titleBgMode')) $('titleBgMode').value = 'none';
  if ($('titleBgColor')) $('titleBgColor').value = '#000000';
  syncTitleBgVisibility();
}

function beginEditTitle(id) {
  const title = doc().titles.find(item => item.id === id);
  if (!title || !editable()) return;
  editingTitleId = title.id;
  $('titleText').value = title.text;
  $('titleSeconds').value = String(Number(((title.end - title.start) / 30).toFixed(2)));
  $('titlePosition').value = title.position;
  $('titleSize').value = title.size;
  $('titleFont').value = title.font ?? 'sans';
  $('titleColor').value = title.color ?? '#ffffff';
  const hasBg = Boolean(title.background && title.background !== 'none');
  $('titleBgMode').value = hasBg ? 'color' : 'none';
  $('titleBgColor').value = hasBg ? title.background : '#000000';
  syncTitleBgVisibility();
  $('titleEditBanner').textContent = `Editing “${title.text}” in place`;
  $('titleEditBanner').hidden = false;
  $('cancelTitleEdit').hidden = false;
  $('addTitle').textContent = 'Save title changes';
  $('titleText').focus();
}

function readTitleStyleFields() {
  const font = $('titleFont')?.value || 'sans';
  const color = $('titleColor')?.value || '#ffffff';
  const background = $('titleBgMode')?.value === 'color' ? ($('titleBgColor')?.value || '#000000') : 'none';
  return { font, color, background };
}

function addTitle(event) {
  event.preventDefault();
  const total = timelineFrames(doc()), durationFrames = Math.max(1, Math.round(Number($('titleSeconds').value) * 30));
  const style = readTitleStyleFields();
  if (editingTitleId) {
    const existing = doc().titles.find(item => item.id === editingTitleId);
    if (!existing) { resetTitleForm(); return; }
    const patch = { text: $('titleText').value, end: Math.min(total, existing.start + durationFrames),
      position: $('titlePosition').value, size: $('titleSize').value, ...style };
    const id = editingTitleId;
    if (apply(current => current.version === 2 ? applyMultitrack(current, { type: 'updateText', track: 'titles', id, patch }) : model.updateTitle(current, id, patch))) {
      resetTitleForm();
      setStatus('Title updated.');
    }
    return;
  }
  const start = player.frame(), end = Math.min(total, start + durationFrames);
  const entry = { text: $('titleText').value, start, end, position: $('titlePosition').value, size: $('titleSize').value, ...style };
  if (apply(current => current.version === 2 ? applyMultitrack(current, { type: 'text', track: 'titles', entry }) : model.addTitle(current, entry).document)) {
    resetTitleForm();
  }
}

function onKey(event) {
  const key = event.key.toLowerCase(), modifier = event.ctrlKey || event.metaKey;
  if (modifier && key === 's') { event.preventDefault(); save(); return; }
  if (modifier && (key === 'y' || (key === 'z' && event.shiftKey))) { event.preventDefault(); redo(); return; }
  if (modifier && key === 'z') { event.preventDefault(); undo(); return; }
  if (modifier || event.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName)) return;
  if (doc().version === 2 && editable() && ['s', 'delete', 'backspace'].includes(key)) { event.preventDefault(); if (key === 's') { $('multiSplitFrame').value = player.frame(); $('multiSplit').click(); } else $('multiRemove').click(); return; }
  const actions = { ' ': () => player.toggle(), arrowleft: () => player.step(event.shiftKey ? -30 : -1), arrowright: () => player.step(event.shiftKey ? 30 : 1),
    s: () => editable() && split(), delete: () => editable() && removeSelected(), backspace: () => editable() && removeSelected(),
    '[': () => editable() && move(-1), ']': () => editable() && move(1) };
  if (!actions[key]) return;
  event.preventDefault(); actions[key]();
}

function wireTimeline() {
  $('track').addEventListener('click', event => {
    const id = event.target.closest('[data-segment]')?.dataset.segment;
    if (!id) return;
    textSelection=null;state.selected = id; render();if (wideScreen()) foundation?.showPanel('properties');
    player.seek(model.timelineLayout(doc()).find(row => row.id === id).start);
  });
  $('sources').addEventListener('click', event => {
    const remove = event.target.closest('[data-remove-source]')?.dataset.removeSource, append = event.target.closest('[data-append-source]')?.dataset.appendSource;
    if (remove) apply(current => model.removeSource(current, remove));
    if (append) apply(current => current.version === 2 ? multitrack.appendSource(current, append) : model.appendSegment(current, append));
  });
  $('titles').addEventListener('click', event => {
    const editId = event.target.closest('[data-edit-title]')?.dataset.editTitle;
    if (editId) { beginEditTitle(editId); return; }
    const id = event.target.closest('[data-remove-title]')?.dataset.removeTitle;
    if (id) {
      if (editingTitleId === id) resetTitleForm();
      apply(current => current.version === 2 ? applyMultitrack(current, { type: 'removeText', track: 'titles', id }) : model.removeTitle(current, id));
    }
  });
  $('playhead').addEventListener('input', () => player.seek(Number($('playhead').value)));
  $('play').addEventListener('click', () => player.toggle());
  $('stepBack').addEventListener('click', () => player.step(-1));
  $('stepForward').addEventListener('click', () => player.step(1));
}

function commitProjectName() {
  const field = $('projectName');
  if (field.value === doc().name || !editable()) return true;
  const renamed = apply(current => model.renameTimeline(current, field.value));
  field.value = doc().name;
  return renamed;
}

function wireInspector() {
  const trim = () => apply(current => model.trimSegment(current, state.selected, { in: Number($('trimIn').value), out: Number($('trimOut').value) }));
  $('trimIn').addEventListener('change', trim); $('trimOut').addEventListener('change', trim);
  $('segmentVolume').addEventListener('input', () => { $('segmentVolumeValue').value = `${$('segmentVolume').value}%`; });
  $('segmentVolume').addEventListener('change', () => apply(current => model.setSegmentVolume(current, state.selected, Number($('segmentVolume').value))));
  $('split').addEventListener('click', split);
  $('duplicateSegment')?.addEventListener('click', duplicateSelected);
  $('moveLeft').addEventListener('click', () => move(-1)); $('moveRight').addEventListener('click', () => move(1));
  $('removeSegment').addEventListener('click', removeSelected);
  $('uploadedMedia')?.addEventListener('click', event => {
    const id = event.target.closest('[data-use-uploaded-media]')?.dataset.useUploadedMedia;
    if (id) placeUploadedMedia(id);
  });
  $('refreshUploadedMedia')?.addEventListener('click', () => { void loadUploadedMedia(); });
  $('titleForm').addEventListener('submit', addTitle);
  $('titleBgMode')?.addEventListener('change', syncTitleBgVisibility);
  $('cancelTitleEdit')?.addEventListener('click', resetTitleForm);
  $('bedSource').addEventListener('change', () => apply(current => model.setAudioBed(current, $('bedSource').value || null, Number($('bedVolume').value))));
  $('bedVolume').addEventListener('input', () => { $('bedVolumeValue').value = `${$('bedVolume').value}%`; });
  $('bedVolume').addEventListener('change', () => apply(current => model.setAudioBed(current, current.audioBed.source, Number($('bedVolume').value))));
  const projectName = $('projectName');
  projectName.addEventListener('change', commitProjectName);
  projectName.addEventListener('keydown', event => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    commitProjectName();
  });
  $('projectAspectRatio')?.addEventListener('change', () => {
    const ratio = $('projectAspectRatio').value;
    if (!apply(current => model.setAspectRatio(current, ratio))) $('projectAspectRatio').value = resolveAspectRatio(doc());
  });
}


async function readyMotionJobs() {
  $('motionImportStatus').textContent='Finding your ready Motion renders…';
  try {
    const response = await fetch('/api/motion-studio/render-jobs',{credentials:'same-origin',cache:'no-store'});
    if (!response.ok) throw new Error('Motion access or service unavailable');
    const value=await response.json(); if (!Array.isArray(value.jobs)) throw new Error('Motion service unavailable');
    motionJobs=value.jobs.filter(job => job.state==='ready' && job.format==='mp4');
    $('motionRender').replaceChildren(new Option('Choose a ready composition…',''),...motionJobs.map(job => new Option(`${job.title || 'Composition'} · composition ${job.compId} · source revision ${job.revision} · ${(job.frames*job.frameRate.den/job.frameRate.num).toFixed(1)}s`,job.id)));
    $('motionImportStatus').textContent=motionJobs.length ? 'Choose a render to add, or refresh a linked source.' : 'No ready MP4 renders. Render a composition in Motion first.';
  } catch {$('motionImportStatus').textContent='Motion renders could not be read. Open Motion and check your access.';}
  render();
}
async function importMotion(event) {
  event.preventDefault();if(state.busy || !editable() || !state.permissions.change || !state.permissions.read)return;
  const job=motionJobs.find(item => item.id===$('motionRender').value),key=$('motionReplace').value;
  if(!job)return;
  const draftEpoch=state.draftEpoch,signature=JSON.stringify([job.id,key]);
  if(motionPending?.signature!==signature)motionPending={signature,key:crypto.randomUUID()};
  const pending=motionPending;state.busy=true;hideError();setStatus('Linking Motion render…');render();
  try {
    const response=await fetch('/api/artifacts/handles',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({mode:'motion-render',source:`/api/motion-studio/render-jobs/${job.id}`,type:'video/mp4',name:`Motion composition ${job.compId}`})});
    if(!response.ok)throw new Error('Motion exchange unavailable');
    const handle=await response.json(),result=await call('/motion-media',{method:'POST',body:{ref:handle.ref,name:`Motion ${job.compId}`,requestKey:pending.key}});
    if(state.draftEpoch!==draftEpoch){setStatus('Motion render imported to your media. The newly opened draft was kept; choose the render again to link it here.');return;}
    const okay=apply(current => {if(key)return model.replaceMotionSource(current,key,result.sourceMetadata);
      const added=model.addSource(current,result.sourceMetadata);return added.document.version===2 ? multitrack.appendSource(added.document,added.key) : model.appendSegment(added.document,added.key);});
    if(okay){motionPending=null;setStatus('Motion source linked in your draft. Save to keep this Video revision.');}
    else setStatus('The verified render is in your media; the draft was kept. Choose compatible source timing or free a source slot.');
  }catch(error){showError(describe(error));setStatus('Motion link was not confirmed. Your draft is still here; retrying uses the same import key.');}
  finally{state.busy=false;render();}
}

function wireProject() {
  $('refreshMotionJobs').addEventListener('click',readyMotionJobs);
  $('motionRender').addEventListener('change',render);
  $('motionImportForm').addEventListener('submit',importMotion);
  $('addClip').addEventListener('change', event => { void uploadFile('video', event.target); });
  $('addBed').addEventListener('change', event => { void uploadFile('audio', event.target); });
  $('undo').addEventListener('click', undo); $('redo').addEventListener('click', redo);
  $('saveProject').addEventListener('click', () => save());
  $('saveAsNew').addEventListener('click', () => save(true));
  $('deleteProject').addEventListener('click', deleteProject);
  $('reloadSaved').addEventListener('click', () => { try { localStorage.removeItem(draftKey()); } catch { /* unavailable */ } open(state.projectId); });
  $('newProject').addEventListener('click', () => startNew());
  $('projectList').addEventListener('change', () => { if ($('projectList').value) open($('projectList').value); });
  document.addEventListener('keydown', onKey);
}

async function init() {
  state.history = createTimelineHistory(model.createTimeline('Untitled video'));
  state.savedText = JSON.stringify(doc());
  multitrack = createMultitrackEditor({ doc, apply, editable, frame: () => player?.frame() ?? 0, error: showError, onSelect:()=>{textSelection=null;foundation?.refresh();if(wideScreen())foundation?.showPanel('properties');},selectText });
  player = createPlayer({ viewer: $('viewer'), underlay: $('underlayViewer'), canvas: $('compositeCanvas'), stickers: $('stickerLayer'),
    captions: $('captionOverlay'), screen: $('previewScreen'), bed: $('bedAudio'), overlay: $('titleOverlay'), noPicture: $('noPicture'),
    playhead: $('playhead'), clock: $('clock'), play: $('play') }, doc, () => undefined);
  exporter = createExporter({ exportButton: $('exportMp4'), previewButton: $('renderPreview'), cancel: $('cancelExport'), progress: $('exportProgress'),
    status: $('exportStatus'), hint: $('exportHint'), download: $('downloadExport'), watch: $('watchExport') },
  () => ({ projectId: state.projectId, revision: state.revision, dirty: dirty(), canExport: !!state.permissions.export, profile: doc().profile }));
  wireTimeline(); wireInspector(); wireProject();
  try { foundation=await bindVideoFoundation({state,doc,dirty,editable,selection,selectText,frame:()=>player.frame(),apply,save,undo,redo,startNew,exporter,setStatus,
    loadUploadedMedia,adoptRestored,
    permissions:()=>state.permissions,clearSelection:()=>{textSelection=null;state.selected=null;multitrack?.deselect();render();},confirmNext:()=>{state.deleteConfirmed=true;}});foundation.refresh(); } catch(failure){showError('The common editor could not start: '+failure.message);}
  try {
    const current = await call('/permissions');
    state.permissions = current.permissions;
    const originalWebm = current.originalWebm === true;
    configureMediaTransport(current.nativeMedia, originalWebm);
    if (originalWebm) {
      $('addClip').accept = 'video/mp4,video/webm,.webm';
      $('clipFileLabel').textContent = 'Add a clip (MP4 or WebM)';
    }
  }
  catch (error) {
    showError(describe(error)); setStatus('The video editor is not available to you.'); render();
    document.documentElement.dataset.editorReady = 'true'; return;
  }
  $('newProject').disabled = !state.permissions.create;
  const id = new URLSearchParams(location.search).get('project');
  if (id && state.permissions.read) await open(id);
  else { startNew(); await loadProjects(); setStatus(state.permissions.create ? 'Ready.' : 'Your access does not include creating projects.'); }
  void loadUploadedMedia();
  try { await bindDocumentHandoff(); }
  catch (failure) { showError(`The concierge cannot synchronize this document: ${failure.message}`); }
  try{await acceptVideoArtifact();}catch(failure){showError('The clip could not be imported: '+failure.message);}
  document.documentElement.dataset.editorReady = 'true';
}

async function bindDocumentHandoff() {
  const { registerDocumentSession } = await import('/shared/ui/js/document-handoff.js');
  registerDocumentSession({ app: 'video', prepare: async () => {
    document.activeElement?.blur?.();await foundation?.flushPending();
    const epoch = state.draftEpoch;
    const current = () => { if(state.draftEpoch !== epoch) throw new Error('The open project changed during the handoff. Ask again from the document you want to edit.'); };
    if (!state.permissions.read) throw new Error('Your access does not allow the concierge to read this project.');
    if (pendingSave) await pendingSave;
    current();
    if (state.busy) throw new Error('Wait for the current project operation to finish.');
    for (let attempt = 0; attempt < 3 && (!state.projectId || dirty()); attempt++) { await save(); current(); }
    if (!state.projectId || dirty()) throw new Error($('error').textContent || 'The current video draft could not be saved.');
    return { app: 'video', screen: 'surface', surface: 'video-editor', recordId: state.projectId, title: doc().name,
      fields: { revision: state.revision, draft: false, selection:selection(), ...(selection()?.id ? { clipId: selection().id } : {}) } };
  }, refresh: async expected => {
    const id = state.projectId, revision = state.revision;
    if (!id || (expected?.recordId && expected.recordId !== id) || !state.permissions.read) return;
    try {
      if (pendingSave) await pendingSave;
      if (state.busy || state.projectId !== id || state.revision !== revision) return;
      const { project } = await call(`/projects/${encodeURIComponent(id)}`);
      if (state.busy || state.projectId !== id || state.revision !== revision || project.revision <= revision) return;
      document.activeElement?.blur?.();
      if (dirty()) throw new Error('The concierge saved an update while you were editing. Your video draft is still here. Save a copy or reopen the saved project to choose which to keep.');
      state.history.commit(project.document); state.revision = project.revision;
      state.savedText = JSON.stringify(doc()); state.draftEpoch++;
      hideError(); persistDraft(); render(); setStatus(`Saved · revision ${state.revision}`);
    } catch (failure) { showError(failure.message); throw failure; }
  } });
}


const receivedVideoArtifacts=new Set();
async function acceptVideoArtifact(){const refs=incomingVideoRefs;if(!refs.length)return;if(new Set(refs).size!==1)throw new Error('Choose one video artifact at a time.');const ref=refs[0];if(receivedVideoArtifacts.has(ref))return;if(!editable())throw new Error('Your access does not allow importing a video clip.');const epoch=state.draftEpoch;setStatus('Reading protected video artifact…');const source=await readVideoArtifact(ref);if(state.draftEpoch!==epoch)throw new Error('The open video changed. Choose the clip again.');await uploadMediaFile('video',source.file,source.sha256);receivedVideoArtifacts.add(ref);const url=new URL(location.href);url.searchParams.delete('artifact');history.replaceState(null,'',url);setStatus('Imported verified clip. Trim, title or arrange it, then save the editable timeline.');}

init();
