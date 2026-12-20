import { $, state, api, jsonRequest, notify, handle, subscribe, dirty } from './editor-state.mjs';
import { saveProject } from './editor-projects.mjs';
import { serializeProject } from './model.mjs';

const panel = { busy: false, status: '', expandStatus: '', provider: null, providerLoaded: false, providerError: '' };

function refusalText(error) {
  const text = String(error?.message || error);
  if (/image_daily_cap_reached/.test(text)) return 'You have reached today\'s limit for generated images.';
  if (/image_provider_unavailable|region_edit_provider_unavailable/.test(text)) return 'This installation has no image generator available right now.';
  if (/region_edit_cost_cap_exceeded/.test(text)) return 'The image service cost changed or is not permitted. Review the refreshed cost and try again.';
  return text;
}

/** @description Inspect the configured image provider and cost class once without generating.
 * @returns {Promise<void>} Resolves after cost disclosures update. */
export async function loadGenerateProvider() {
  if (!state.permissions?.generate) return;
  panel.providerLoaded = true;
  try { panel.provider = await api('/region-edit-provider'); panel.providerError = ''; }
  catch (failure) { panel.provider = null; panel.providerError = failure.message; }
  notify();
}

function generateCostText() {
  if (!state.permissions?.generate) return 'Your role does not include image generation (project.generate).';
  if (panel.providerError) return panel.providerError;
  if (!panel.provider) return 'Checking the image service…';
  if (!panel.provider.configured) return 'Image generation is not configured on this server.';
  if (panel.provider.costConsentVersion !== 1 || !['free', 'paid'].includes(panel.provider.costClass)) {
    return 'The image service reported an unknown cost class.';
  }
  if (panel.provider.costClass !== 'free') {
    return `Uses ${panel.provider.provider} (charged per image) — text-to-image requires a free provider.`;
  }
  return `Uses ${panel.provider.provider} · no charge per image · up to ${panel.provider.dailyCap} a day.`;
}

function expandCostText() {
  if (!state.permissions?.generate) return 'Your role does not include generative expansion (project.generate).';
  if (panel.providerError) return panel.providerError;
  if (!panel.provider) return 'Checking the image service…';
  if (!panel.provider.configured) return 'Generative expand is not configured on this server.';
  if (panel.provider.costConsentVersion !== 1 || !['free', 'paid'].includes(panel.provider.costClass)) {
    return 'The image service reported an unknown cost class. Generative expand is unavailable.';
  }
  const cost = panel.provider.costClass === 'free' ? 'no charge per image' : 'charged per image to your account';
  return `Uses ${panel.provider.provider} · ${cost} · up to ${panel.provider.dailyCap} a day.`;
}

function readExpandMargins() {
  const n = (id) => Math.max(0, Math.min(2048, Math.trunc(Number($(id)?.value || 0)) || 0));
  return { top: n('expandTop'), right: n('expandRight'), bottom: n('expandBottom'), left: n('expandLeft') };
}

function renderExpandPanel(allowed) {
  const section = $('expandCanvasPanel');
  if (!section) return;
  section.hidden = !allowed;
  const added = readExpandMargins();
  const w = Number(state.project?.width || 0), h = Number(state.project?.height || 0);
  const nw = w + added.left + added.right, nh = h + added.top + added.bottom;
  const totalAdded = added.top + added.right + added.bottom + added.left;
  if ($('expandSummary')) {
    $('expandSummary').textContent = totalAdded > 0
      ? `Canvas ${w} × ${h} → ${nw} × ${nh} px (+${added.top}T, +${added.right}R, +${added.bottom}B, +${added.left}L). Existing layers stay editable.`
      : `Current canvas: ${w} × ${h} px. Enter pixels to extend on any side.`;
  }
  if ($('expandCost')) $('expandCost').textContent = expandCostText();
  if ($('expandStatus')) $('expandStatus').textContent = panel.expandStatus;
  const capped = panel.provider?.configured && panel.provider.costConsentVersion === 1 && ['free', 'paid'].includes(panel.provider.costClass);
  const validSize = totalAdded > 0 && nw <= 8192 && nh <= 8192 && nw * nh <= 33554432;
  if ($('expandSend')) $('expandSend').disabled = panel.busy || state.loading || state.saving || !capped || !validSize;
}

function render() {
  const allowed = Boolean(state.permissions?.generate && state.permissions?.change);
  if (allowed && !panel.providerLoaded) void loadGenerateProvider();
  const section = $('generateImagePanel');
  if (section) section.hidden = !allowed;
  if ($('generateCost')) $('generateCost').textContent = generateCostText();
  const canGen = !panel.provider || (panel.provider.configured && panel.provider.costConsentVersion === 1 && panel.provider.costClass === 'free');
  if ($('generateSend')) $('generateSend').disabled = panel.busy || !canGen;
  if ($('generateStatus')) $('generateStatus').textContent = panel.status;
  renderExpandPanel(allowed);
}

async function send() {
  const prompt = $('generatePrompt').value.trim();
  if (!prompt) throw new Error('Say what the image should show.');
  panel.busy = true; panel.status = 'Generating. This can take up to a minute.'; notify();
  try {
    if (!state.id || dirty()) await saveProject();
    const { project } = await api('/generated-images', jsonRequest('POST', { id: state.id, prompt }));
    state.project = state.history.commit(project.document); state.revision = project.revision;
    state.saved = serializeProject(project.document); state.conflict = false; state.saveFailed = false;
    panel.status = `Added as a new layer. Saved as revision ${project.revision}.`; $('generatePrompt').value = '';
  } catch (error) { panel.status = refusalText(error); } finally { panel.busy = false; notify(); }
}

async function sendExpand() {
  const added = readExpandMargins();
  if (added.top + added.right + added.bottom + added.left <= 0) throw new Error('Enter at least one positive expand margin.');
  const maxCostClass = panel.provider?.costClass;
  if (!panel.provider?.configured || panel.provider.costConsentVersion !== 1 || !['free', 'paid'].includes(maxCostClass)) {
    throw new Error(expandCostText());
  }
  const prompt = $('expandPrompt')?.value.trim() || '';
  panel.busy = true; panel.expandStatus = 'Expanding canvas with AI fill…'; notify();
  try {
    if (!state.id || dirty()) await saveProject();
    const body = { baseRevision: state.revision, ...added, maxCostClass, ...(prompt ? { prompt } : {}) };
    const { project, expanded } = await api(`/projects/${state.id}/expand-canvas`, jsonRequest('POST', body));
    state.project = state.history.commit(project.document); state.revision = project.revision;
    state.saved = serializeProject(project.document); state.conflict = false; state.saveFailed = false;
    for (const id of ['expandTop', 'expandRight', 'expandBottom', 'expandLeft']) { if ($(id)) $(id).value = '0'; }
    if ($('expandPrompt')) $('expandPrompt').value = '';
    panel.expandStatus = `Expanded to ${expanded.width} × ${expanded.height}. Saved as revision ${project.revision}. Undo restores the previous canvas.`;
  } catch (error) {
    panel.expandStatus = refusalText(error);
    if (/region_edit_cost_cap_exceeded/.test(String(error?.message || error))) void loadGenerateProvider();
  } finally { panel.busy = false; notify(); }
}

/**
 * @description Wire Generate an image and Expand canvas (AI fill) panels for authorized users.
 * @returns {void}
 */
export function bindGenerateImagePanel() {
  if ($('generateSend')) $('generateSend').onclick = handle(send);
  if ($('expandSend')) $('expandSend').onclick = handle(sendExpand);
  for (const id of ['expandTop', 'expandRight', 'expandBottom', 'expandLeft']) {
    if ($(id)) $(id).addEventListener('input', () => notify());
  }
  subscribe(render); render();
}
