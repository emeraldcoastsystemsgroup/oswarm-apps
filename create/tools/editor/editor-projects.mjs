import { $, state, dirty, canEdit, api, edit, jsonRequest, openDocument, notify, error, handle } from './editor-state.mjs';
import { createProject, LIMITS, resizeProjectToFormats, serializeProject } from './model.mjs';
let saveTimer;

/** Save a captured snapshot; edits made during the request retain their unsaved baseline. */
export async function saveProject(copy = false) {
  clearTimeout(saveTimer);
  await state.foundation?.flushPending();
  if (state.saving || state.loading) throw new Error('Wait for the current action to finish.');
  if (copy ? !state.permissions.create : !canEdit()) throw new Error('Your role does not allow saving this project.');
  if (state.conflict && !copy) throw new Error('Reopen the project or save a copy to resolve the revision conflict.');
  if (!copy && state.id && !dirty()) return;
  const document = JSON.parse(serializeProject(state.project, { assetMode: 'reference' }));
  const path = state.id && !copy ? `/projects/${state.id}/revisions` : '/projects';
  const body = { title: document.name, document, ...(state.id && !copy ? { baseRevision: state.revision } : {}) };
  state.saving = true; notify();
  try {
    const { project } = await api(path, jsonRequest('POST', body));
    state.id = project.id; state.revision = project.revision; state.saved = serializeProject(document); state.conflict = false; state.saveFailed = false; error('');
  } catch (failure) { state.saveFailed = true; if (failure.code === 'project_revision_conflict') state.conflict = true; throw failure; }
  finally { state.saving = false; notify(); }
}

/** @description Whether the open image holds anything worth keeping: a layer, or any edit since it opened.
 * @returns {boolean} True once there is something to save. */
export const hasContent = () => state.project.layers.length > 0 || state.history.canUndo();

/** @description Automatic saving runs while the person keeps it on, nothing blocks it and their role may write this image.
 * A new image is first saved once it has content, through the same create route the explicit Save used.
 * @returns {boolean} True when a pending change will be saved without a press. */
export function autosaveReady() {
  if (!$('autosave').checked || state.loading || state.saving || state.conflict || state.saveFailed || !dirty()) return false;
  return state.id ? canEdit() : Boolean(state.permissions.create) && canEdit() && hasContent();
}

/** Save after a pause; Save a copy and conflict resolution stay explicit. */
export function queueAutosave() {
  clearTimeout(saveTimer);
  if (!autosaveReady()) return;
  saveTimer = setTimeout(() => saveProject().catch(failure => error(failure.message)), 1500);
}

export function mayReplace() {
  if (state.saving || state.loading) throw new Error('Wait for the current action to finish.');
  return !dirty() || (!state.id && !state.project.layers.length) || window.confirm('Discard the unsaved changes in this canvas?');
}

function action(label, callback, disabled = false) {
  const node = document.createElement('button'); node.type = 'button'; node.textContent = label;
  node.disabled = disabled; node.onclick = handle(callback); return node;
}

async function openSaved(id) {
  if (!mayReplace()) return;
  state.loading = true; notify();
  try {
    const { project } = await api(`/projects/${id}`); openDocument(project.document, project);
    if ($('projectDialog')?.open) $('projectDialog').close();
    if ($('resizeFormatsDialog')?.open) $('resizeFormatsDialog').close();
  }
  finally { state.loading = false; notify(); }
}

async function revisions(row, record) {
  if (row.querySelector('.revision-row')) return;
  const { revisions: entries } = await api(`/projects/${record.id}/revisions`);
  const wrap = document.createElement('div'), select = document.createElement('select'); wrap.className = 'revision-row';
  select.setAttribute('aria-label', `Revision of ${record.title}`);
  for (const entry of entries) { const option = document.createElement('option'); option.value = entry.revision; option.textContent = `Revision ${entry.revision} · ${new Date(entry.createdAt).toLocaleString()}`; select.append(option); }
  wrap.append(select, action('Restore', async () => {
    if (!mayReplace()) return;
    state.loading = true; notify();
    try {
      const [{ project }, snapshot] = await Promise.all([api(`/projects/${record.id}`), api(`/projects/${record.id}/revisions/${select.value}`)]);
      openDocument(project.document, project); state.project = state.history.commit(snapshot.document ?? snapshot.project?.document);
      $('projectDialog').close();
    } finally { state.loading = false; notify(); }
  }, !state.permissions.change)); row.append(wrap);
}

function projectRow(record) {
  const row = document.createElement('article'); row.className = 'project-row'; row.dataset.projectId = record.id;
  const name = document.createElement('strong'), meta = document.createElement('small'), buttons = document.createElement('div');
  name.textContent = record.title; meta.textContent = `Revision ${record.revision} · ${new Date(record.updatedAt).toLocaleString()}`;
  buttons.className = 'project-buttons'; buttons.append(action('Open', () => openSaved(record.id)), action('Revisions', () => revisions(row, record)));
  buttons.append(action('Delete project', async () => { if (await deleteRecord(record)) await showProjects(); }, !state.permissions.delete)); row.append(name, meta, buttons); return row;
}

/** Delete one saved image and its revisions after confirmation; the open canvas resets when it was that image. */
async function deleteRecord(record) {
  if (state.saving || state.loading) throw new Error('Wait for the current action to finish.');
  if (!window.confirm(`Delete “${record.title}” and its saved revisions?`)) return false;
  await api(`/projects/${record.id}`, jsonRequest('DELETE', { baseRevision: record.revision }));
  if (state.id === record.id) openDocument(createProject());
  return true;
}


/** The project list is always read afresh in the signed-in account. */
export async function showProjects() {
  $('cleanupUploads').disabled = !state.permissions.delete;
  $('projectList').textContent = 'Loading your projects…';
  if (!$('projectDialog').open) $('projectDialog').showModal();
  try {
    const { projects } = await api('/projects'); $('projectList').replaceChildren(...projects.map(projectRow));
    if (!projects.length) $('projectList').textContent = 'No image projects yet. Save your first canvas to keep it here.';
  } catch (failure) { $('projectList').textContent = failure.message; }
}

function selectedResizeFormats() {
  const formats = [];
  for (const input of document.querySelectorAll('#resizeFormatsDialog [data-resize-preset]')) {
    if (input.checked) formats.push({ preset: input.dataset.resizePreset });
  }
  if ($('resizeCustomToggle')?.checked) {
    formats.push({
      width: Number($('resizeCustomWidth').value),
      height: Number($('resizeCustomHeight').value),
      label: ($('resizeCustomLabel').value || '').trim() || 'Custom',
    });
  }
  return formats;
}

function renderResizedResults(created) {
  const rows = created.map(({ project, width, height }) => {
    const row = document.createElement('article'); row.className = 'project-row'; row.dataset.resizedProjectId = project.id;
    const name = document.createElement('strong'), meta = document.createElement('small'), buttons = document.createElement('div');
    name.textContent = project.title; meta.textContent = `${width} × ${height} · Revision ${project.revision}`;
    buttons.className = 'project-buttons'; buttons.append(action('Open', () => openSaved(project.id)));
    row.append(name, meta, buttons); return row;
  });
  $('resizeFormatsResults').replaceChildren(...rows);
}

/** Create independent resized project copies for every chosen format in one action. */
async function createResizedCopies() {
  await state.foundation?.flushPending();
  if (state.saving || state.loading) throw new Error('Wait for the current action to finish.');
  if (!state.permissions.create) throw new Error('Your role does not allow creating resized project copies.');
  const formats = selectedResizeFormats();
  if (!formats.length) { $('resizeFormatsStatus').textContent = 'Choose at least one format to create.'; return; }
  const snapshot = JSON.parse(serializeProject(state.project, { assetMode: 'reference' }));
  const copies = resizeProjectToFormats(snapshot, formats, { assetMode: 'reference' });
  state.saving = true; $('confirmResizeFormats').disabled = true;
  $('resizeFormatsStatus').textContent = `Creating ${copies.length} resized ${copies.length === 1 ? 'copy' : 'copies'}…`;
  notify();
  try {
    const created = [];
    for (const doc of copies) {
      const { project } = await api('/projects', jsonRequest('POST', { title: doc.name, document: doc }));
      created.push({ project, width: doc.width, height: doc.height });
    }
    renderResizedResults(created);
    $('resizeFormatsStatus').textContent = `Created ${created.length} resized ${created.length === 1 ? 'project' : 'projects'}.`;
    error('');
  } finally { state.saving = false; $('confirmResizeFormats').disabled = false; notify(); }
}

/** Open the multi-format resize dialog for the active canvas. */
export function showResizeFormats() {
  const dialog = $('resizeFormatsDialog'); if (!dialog) return;
  $('resizeFormatsStatus').textContent = '';
  $('resizeFormatsResults').replaceChildren();
  $('documentMenu').open = false;
  if (!dialog.open) dialog.showModal();
}

function placeOwnedAssetOnCanvas(asset) {
  if (!canEdit()) throw new Error('Your role does not allow adding images.');
  if (state.project.layers.length >= LIMITS.layers) throw new Error('This project has reached its layer limit.');
  const existingKey = Object.entries(state.project.images).find(([, img]) => img.src === asset.src)?.[0];
  if (!existingKey && Object.keys(state.project.images).length >= LIMITS.images) throw new Error('This project has reached its image limit.');
  const assetKey = existingKey ?? (Object.hasOwn(state.project.images, asset.id) ? `asset-${asset.id}` : asset.id);
  const scale = Math.min((state.project.width * 0.8) / asset.width, (state.project.height * 0.8) / asset.height, 1);
  const w = Math.max(1, Math.round(asset.width * scale)), h = Math.max(1, Math.round(asset.height * scale));
  const x = Math.round((state.project.width - w) / 2), y = Math.round((state.project.height - h) / 2);
  const layer = { id: crypto.randomUUID(), type: 'image', name: 'Uploaded image', assetId: assetKey, x, y, w, h };
  const images = existingKey ? undefined : { [assetKey]: { src: asset.src, width: asset.width, height: asset.height } };
  edit({ type: 'add', layer, ...(images ? { images } : {}) });
  state.selected = layer.id; notify();
  if ($('myImagesDialog')?.open) $('myImagesDialog').close();
}

function uploadedImageCard(asset) {
  const card = document.createElement('article'); card.className = 'uploaded-image-card'; card.dataset.assetId = asset.id;
  const img = document.createElement('img'); img.src = asset.src; img.alt = `Uploaded image ${asset.width} by ${asset.height}`; img.loading = 'lazy';
  const meta = document.createElement('small');
  const when = asset.createdAt ? ` · ${new Date(asset.createdAt).toLocaleString()}` : '';
  meta.textContent = `${asset.width} × ${asset.height}${when}`;
  const place = action('Place on canvas', () => placeOwnedAssetOnCanvas(asset), !canEdit());
  card.append(img, meta, place);
  return card;
}

/** Load and display the signed-in person's own uploaded images newest first. */
export async function showMyImages() {
  const dialog = $('myImagesDialog'); if (!dialog) return;
  $('documentMenu').open = false;
  $('myImagesStatus').textContent = 'Loading your uploaded images…';
  $('myImagesGrid').replaceChildren();
  if (!dialog.open) dialog.showModal();
  try {
    const { assets } = await api('/project-assets');
    $('myImagesGrid').replaceChildren(...assets.map(uploadedImageCard));
    $('myImagesStatus').textContent = assets.length
      ? `${assets.length} uploaded ${assets.length === 1 ? 'image' : 'images'} ready to place.`
      : 'No uploaded images yet. Upload a PNG, JPEG or WebP image to keep it here.';
  } catch (failure) { $('myImagesStatus').textContent = failure.message; }
}

export function bindProjects() {
  $('cleanupUploads').onclick = handle(async () => {
    if (!window.confirm('Remove your unattached image uploads older than 24 hours? Saved project revisions keep their images.')) return;
    const { deleted } = await api('/project-assets/cleanup', jsonRequest('POST', {}));
    $('cleanupResult').textContent = `Removed ${deleted.length} unused uploads.`;
  });
  $('saveProject').onclick = handle(() => saveProject()); $('saveCopy').onclick = handle(() => saveProject(true));
  if ($('myUploadedImages')) $('myUploadedImages').onclick = handle(showMyImages);
  if ($('closeMyImages')) $('closeMyImages').onclick = () => $('myImagesDialog').close();
  if ($('resizeFormats')) $('resizeFormats').onclick = handle(showResizeFormats);
  if ($('closeResizeFormats')) $('closeResizeFormats').onclick = () => $('resizeFormatsDialog').close();
  if ($('confirmResizeFormats')) $('confirmResizeFormats').onclick = handle(createResizedCopies);
  $('openProjects').onclick = handle(showProjects); $('closeProjects').onclick = () => $('projectDialog').close();
  $('newProject').onclick = handle(() => { if (state.permissions.create && mayReplace()) openDocument(createProject()); });
  $('autosave').onchange = () => notify();
  $('deleteProject').onclick = handle(async () => {
    if (state.id) await deleteRecord({ id: state.id, title: state.project.name, revision: state.revision });
  });
  window.addEventListener('beforeunload', event => { if (dirty() && state.project.layers.length) { event.preventDefault(); event.returnValue = ''; } });
  window.addEventListener('pagehide', () => clearTimeout(saveTimer));
}
