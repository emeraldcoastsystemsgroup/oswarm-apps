import { $, state, canEdit, dirty, api, jsonRequest, notify, handle, subscribe } from './editor-state.mjs';
import { saveProject } from './editor-projects.mjs';

const panel = { busy: false, status: '', result: null };

function renderSwatches(colors) {
  const wrap = document.createElement('div');
  wrap.className = 'visual-swatches';
  for (const c of colors || []) {
    const chip = document.createElement('span');
    chip.className = 'visual-swatch';
    const dot = document.createElement('span');
    dot.className = 'visual-swatch-dot';
    dot.style.backgroundColor = c.hex;
    const label = document.createElement('span');
    label.textContent = `${c.hex} (${c.sharePct}%)`;
    chip.append(dot, label);
    wrap.append(chip);
  }
  return wrap;
}

function renderTextRow(item) {
  const row = document.createElement('div');
  row.className = 'visual-text-row';
  row.dataset.readable = String(Boolean(item.readable));
  const top = document.createElement('div');
  top.className = 'visual-text-head';
  const title = document.createElement('strong');
  title.textContent = `${item.name}: "${item.text.slice(0, 48)}"`;
  const badge = document.createElement('span');
  badge.className = 'layer-license-pill';
  badge.textContent = item.readable ? `AA Pass · ${item.contrastRatio}:1` : `Low contrast · ${item.contrastRatio}:1`;
  top.append(title, badge);
  const detail = document.createElement('p');
  detail.className = 'hint';
  detail.textContent = `${item.foregroundHex} on ${item.backdropHex} (worst ${item.worstDecileContrast}:1, needs ${item.requiredAA}:1). ${item.advice}`;
  row.append(top, detail);
  return row;
}

function renderResults() {
  const out = $('visualInspectResults');
  if (!out) return;
  out.replaceChildren();
  const r = panel.result;
  if (!r) { out.hidden = true; return; }
  out.hidden = false;

  const verdict = document.createElement('p');
  verdict.id = 'visualInspectAnswer';
  verdict.className = 'visual-verdict';
  verdict.dataset.readable = String(r.headlineReadable);
  verdict.textContent = r.answer;
  out.append(verdict);

  if (r.renderSnapshot?.dataUrl) {
    const img = document.createElement('img');
    img.id = 'visualInspectThumb';
    img.className = 'visual-thumb';
    img.src = r.renderSnapshot.dataUrl;
    img.alt = `Bounded ${r.renderedDimensions.width} by ${r.renderedDimensions.height} visual inspection render`;
    out.append(img);
  }

  if (Array.isArray(r.textReadability) && r.textReadability.length) {
    const list = document.createElement('div');
    list.className = 'visual-text-list';
    for (const item of r.textReadability) list.append(renderTextRow(item));
    out.append(list);
  }

  if (r.composition?.dominantColors?.length) {
    out.append(renderSwatches(r.composition.dominantColors));
  }
}

function render() {
  const allowed = Boolean(state.permissions?.read);
  const section = $('visualInspectPanel');
  if (section) section.hidden = !allowed;
  const consented = Boolean($('visualInspectConsent')?.checked);
  if ($('runVisualInspect')) $('runVisualInspect').disabled = panel.busy || state.loading || state.saving || !allowed || !consented;
  if ($('visualInspectStatus')) $('visualInspectStatus').textContent = panel.status;
  renderResults();
}

async function runInspect() {
  if (!$('visualInspectConsent')?.checked) throw new Error('Tick consent first to allow rendering this project for visual inspection.');
  panel.busy = true;
  panel.status = 'Rendering bounded preview and checking readability…';
  notify();
  try {
    if ((!state.id || dirty()) && canEdit()) await saveProject();
    if (!state.id) throw new Error('Save the project before running visual inspection.');
    const question = $('visualInspectQuestion')?.value?.trim() || 'Is the headline readable over the photo?';
    panel.result = await api(
      `/projects/${state.id}/visual-inspect`,
      jsonRequest('POST', { consent: true, question, maxDimension: 512, includeImage: true }),
    );
    panel.status = `Inspected ${panel.result.renderedDimensions.width} × ${panel.result.renderedDimensions.height} px render (revision ${panel.result.revision}).`;
  } catch (failure) {
    panel.status = failure.message;
  } finally {
    panel.busy = false;
    notify();
  }
}

/** @description Wire the consent-gated visual inspection panel inside Format -> More tools.
 * @returns {void} */
export function bindVisualInspectPanel() {
  if ($('runVisualInspect')) $('runVisualInspect').onclick = handle(runInspect);
  if ($('visualInspectConsent')) $('visualInspectConsent').onchange = () => notify();
  subscribe(render);
  render();
}
