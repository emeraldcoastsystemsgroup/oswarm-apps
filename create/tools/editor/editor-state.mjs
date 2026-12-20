import { createProject, applyOperation, serializeProject, validateProject } from './model.mjs';
import { createHistory } from './history.mjs';

export const $ = id => document.getElementById(id);
export const state = { project: createProject(), history: null, selected: null, selectedIds: [], marquee: null, id: null, revision: 0, documentSession: crypto.randomUUID(),
  saved: '', permissions: {}, loading: true, saving: false, conflict: false, saveFailed: false, draw: false, images: new Map(),
  region: null, regionMode: false, maskBrush: '', retouchTool: '', retouchSource: null, perspectiveMode: false, vectorMode: false, vectorDraft: [], arrangeIds: [], foundation: null, inlineTextId: null,
  rulers: false, smartGuides: true, guides: { x: [], y: [] }, activeGuides: [], draftGuide: null, viewportZoom: null };
state.history = createHistory(state.project);
const listeners = new Set();
export const dirty = () => serializeProject(state.project) !== state.saved || Boolean(state.foundation?.hasPending());
export const canEdit = () => !state.loading && Boolean(state.id ? state.permissions.change : state.permissions.create);
export const notify = () => { for (const listener of listeners) listener(); };
export const subscribe = listener => { listeners.add(listener); return () => listeners.delete(listener); };
export const error = message => { $('editorError').textContent = message || ''; $('editorError').hidden = !message; };
export const status = message => { $('saveStatus').textContent = message; };
const API_MESSAGES = {
  project_revision_conflict: 'A newer revision was saved elsewhere. Reopen the project or save your edits as a copy.',
  project_limit_reached: 'Your account has reached its project limit. Delete an unused project before creating another.',
  project_revision_limit_reached: 'This project has reached its revision limit. Save your edits as a new copy.',
  project_write_queue_full: 'Project storage is busy. Your edits are still here; please try saving again.',
  project_write_queue_timeout: 'Project storage is busy. Your edits are still here; please try saving again.',
  project_asset_limit_reached: 'Your image storage limit has been reached. Clean unused uploads in My projects.',
  create_native_image_limit: 'This installation has a 32 MiB image storage limit. Clean unused uploads in My projects, then try again.',
  project_permission_denied: 'Your current role does not permit this action.',
  project_not_found: 'This project is unavailable to your account.',
  project_image_too_large: 'This image exceeds the 8 MB upload or normalized-image limit.',
  invalid_project_image: 'Choose a supported raster image within the canvas size limits.',
  region_edit_in_progress: 'A region is already being regenerated. Wait for it to finish or cancel it.',
  region_edit_daily_limit: 'You have reached today\u2019s region regeneration limit. Your project is unchanged.',
  region_selection_stale: 'The saved project no longer matches this region. Select the region again.',
  region_edit_stale: 'The image changed after this region was regenerated. Regenerate the region again.',
  region_edit_layer_locked: 'Unlock the image layer to accept this candidate.',
  region_edit_not_ready: 'This candidate is no longer waiting for a decision.',
  region_edit_not_cancellable: 'This request has already finished.',
  region_edit_provider_unavailable: 'Region regeneration is not configured on this server.',
};

/** Resolve the active selection list while remaining compatible with single-layer state.selected writes. */
export function activeSelectionIds() {
  const valid = new Set(state.project.layers.map(layer => layer.id));
  const multi = state.selectedIds.filter(id => valid.has(id));
  if (multi.length > 1 && state.selected && multi.includes(state.selected)) return multi;
  return state.selected && valid.has(state.selected) ? [state.selected] : [];
}

/** Replace the current selection with zero, one, or several layer IDs and keep arrangeIds aligned. */
export function setSelection(ids) {
  const valid = new Set(state.project.layers.map(layer => layer.id));
  const next = Array.from(new Set((ids ?? []).filter(id => valid.has(id))));
  state.selectedIds = next;
  state.selected = next.at(-1) ?? null;
  state.arrangeIds = [...next];
}

/** Toggle one layer ID into or out of the current multi-selection. */
export function toggleSelection(id) {
  const current = activeSelectionIds();
  if (current.includes(id)) setSelection(current.filter(item => item !== id));
  else setSelection([...current, id]);
}

/** Apply only authorized local edits and leave rejected operations untouched. */
export function edit(operation) {
  if (!canEdit()) throw new Error('Your role does not allow changing this project.');
  state.project = state.history.commit(applyOperation(state.project, operation));
  state.saveFailed = false;
  if (!state.project.layers.some(layer => layer.id === state.selected)) state.selected = null;
  state.selectedIds = state.selectedIds.filter(id => state.project.layers.some(layer => layer.id === id));
  error(''); notify();
}

/** Commit one validated multi-layer snapshot as a single undoable history entry. */
export function commitDocument(next) {
  if (!canEdit()) throw new Error('Your role does not allow changing this project.');
  state.project = state.history.commit(validateProject(next));
  state.saveFailed = false;
  if (!state.project.layers.some(layer => layer.id === state.selected)) state.selected = null;
  state.selectedIds = state.selectedIds.filter(id => state.project.layers.some(layer => layer.id === id));
  error(''); notify();
}

/** Preserve a distinct saved baseline and reset undo only when opening a document. */
export function openDocument(project, record = null) {
  const replacement = createHistory(project), document = replacement.current();
  state.foundation?.discardPending();
  state.documentSession = crypto.randomUUID();
  state.history = replacement; state.project = document; state.id = record?.id ?? null;
  state.revision = record?.revision ?? 0; state.saved = record ? serializeProject(state.project) : '';
  state.selected = null; state.selectedIds = []; state.marquee = null; state.conflict = false; state.saveFailed = false; state.draw = false;
  state.region = null; state.regionMode = false; state.maskBrush = ''; state.retouchTool = ''; state.retouchSource = null; state.perspectiveMode = false; state.vectorMode = false; state.vectorDraft = []; state.arrangeIds = []; state.inlineTextId = null;
  state.guides = { x: [], y: [] }; state.activeGuides = []; state.draftGuide = null; state.viewportZoom = null; error(''); notify();
}

/** Keep event-handler failures visible without leaking a rejected promise. */
export function handle(work) {
  return async event => { try { await work(event); } catch (failure) { error(failure.message || 'This action could not finish.'); } };
}

async function responseBody(response) {
  try { return await response.json(); }
  catch {
    const message = response.ok ? 'The server returned an unreadable response. Please try again.'
      : `The server could not complete this request (${response.status}). Please try again.`;
    const failure = new Error(message); failure.status = response.status; throw failure;
  }
}

/** Request JSON without persisting identities or session credentials in the project. */
export async function api(path, options = {}) {
  const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 20000);
  try {
    const response = await fetch('/api/create' + path, { credentials: 'same-origin', ...options, signal: controller.signal });
    if (response.status === 204) return null;
    const body = await responseBody(response);
    if (!response.ok) {
      const failure = new Error(API_MESSAGES[body?.error] || body?.message || body?.error || `Request failed (${response.status}).`);
      failure.status = response.status; failure.code = body?.error; throw failure;
    }
    return body;
  } catch (failure) {
    if (controller.signal.aborted) throw new Error('The server took too long to respond. Please try again.');
    throw failure;
  } finally { clearTimeout(timer); }
}
export const jsonRequest = (method, body) => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
