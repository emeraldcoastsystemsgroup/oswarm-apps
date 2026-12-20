
const STATUS_OPTIONS = [
  { value: '', label: 'All statuses' },
  { value: 'scored', label: 'Scored' },
  { value: 'trained', label: 'Trained' },
  { value: 'training', label: 'Training' },
  { value: 'queued', label: 'Queued' },
  { value: 'failed', label: 'Failed' },
];

const TOOLBAR_STYLE_ID = 'loraModelsExportStyles';

function ensureStyles() {
  if (document.getElementById(TOOLBAR_STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = TOOLBAR_STYLE_ID;
  style.textContent = [
    '.lora-exp-bar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;margin:8px 0 10px;padding:10px 12px;border:1px solid var(--ds-line,var(--border-color,#2b3446));border-radius:10px;background:var(--ds-surface-2,var(--bg-secondary,rgba(255,255,255,.03)));}',
    '.lora-exp-controls{display:flex;flex-wrap:wrap;gap:8px;align-items:center;}',
    '.lora-exp-summary{font-size:12.5px;color:var(--ds-ink-2,var(--text-secondary,#94a3b8));}',
    '.lora-exp-select{min-height:32px;padding:4px 8px;border-radius:8px;border:1px solid var(--ds-line-control,var(--border-color,#3b465c));background:var(--bg-card,inherit);color:inherit;font:inherit;}',
    '.lora-exp-check{display:inline-flex;align-items:center;gap:6px;font-size:12.5px;cursor:pointer;min-height:32px;padding:0 4px;}',
    '.lora-exp-link{display:inline-flex;align-items:center;justify-content:center;text-decoration:none;min-height:32px;padding:0 10px;border-radius:8px;border:1px solid var(--ds-line-control,var(--border-color,#3b465c));color:inherit;font-size:12.5px;font-weight:600;}',
    '.lora-exp-chips{display:flex;flex-wrap:wrap;gap:6px;width:100%;}',
    '.lora-exp-chip{display:inline-flex;align-items:center;justify-content:center;min-height:32px;padding:0 10px;border-radius:999px;border:1px solid var(--ds-line-control,var(--border-color,#3b465c));background:var(--bg-card,transparent);color:inherit;font:inherit;font-size:12px;font-weight:600;cursor:pointer;}',
    '.lora-exp-chip[aria-pressed="true"]{background:var(--accent-primary,#2563eb);border-color:var(--accent-primary,#2563eb);color:var(--text-on-accent,#fff);}',
    '@media (max-width:768px){.lora-exp-select,.lora-exp-check,.lora-exp-link,.lora-exp-chip{min-height:44px;padding:0 12px;font-size:14px;}}',
  ].join('');
  document.head.append(style);
}

function el(tag, attrs, text) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) node.setAttribute(k, v);
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

/** Build a native GET CSV download URL for the active character and filter controls. */
export function buildExportCsvUrl(subject, status, activeOnly) {
  const params = new URLSearchParams();
  if (subject) params.set('subject', subject);
  if (status) params.set('status', status);
  if (activeOnly) params.set('activeOnly', 'true');
  const qs = params.toString();
  return qs ? `/api/lora/models/export.csv?${qs}` : '/api/lora/models/export.csv';
}

/** Build a native GET JSON download URL for the active character and filter controls. */
export function buildExportJsonUrl(subject, status, activeOnly) {
  const params = new URLSearchParams();
  if (subject) params.set('subject', subject);
  if (status) params.set('status', status);
  if (activeOnly) params.set('activeOnly', 'true');
  const qs = params.toString();
  return qs ? `/api/lora/models/export.json?${qs}` : '/api/lora/models/export.json';
}

/** Format a compact plain-language summary line for the filtered model list. */
export function formatModelsSummaryText(models, activeVersion) {
  const total = models.length;
  const scored = models.filter((m) => Number.isFinite(Number(m.overall)) && m.overall != null);
  const best = scored.reduce((acc, m) => (!acc || Number(m.overall) > Number(acc.overall) ? m : acc), null);
  const parts = [`${total} ${total === 1 ? 'version' : 'versions'}`];
  if (scored.length) parts.push(`${scored.length} scored`);
  if (best) parts.push(`best v${best.version} (${Number(best.overall).toFixed(2)})`);
  if (activeVersion != null) parts.push(`active v${activeVersion}`);
  return parts.join(' · ');
}

function applyCardFilter(cardsHost, models, activeVersion, status, activeOnly) {
  const visible = new Set();
  for (const m of models) {
    const st = String(m.status || '').toLowerCase();
    const isActive = activeVersion != null && Number(m.version) === Number(activeVersion);
    if (status && st !== status) continue;
    if (activeOnly && !isActive) continue;
    if (m.version != null) visible.add(String(m.version));
  }
  const cards = cardsHost ? Array.from(cardsHost.querySelectorAll('.ver')) : [];
  for (const card of cards) {
    card.hidden = !visible.has(String(card.getAttribute('data-version') || ''));
  }
  return models.filter((m) => visible.has(String(m.version)));
}

function renderStatusChips(chipsEl, list, activeStatus, onPick) {
  const counts = new Map();
  for (const m of list) {
    const st = String(m.status || '').trim().toLowerCase();
    if (st) counts.set(st, (counts.get(st) || 0) + 1);
  }
  const items = [{ value: '', label: `All (${list.length})` }];
  for (const opt of STATUS_OPTIONS) {
    if (opt.value && counts.get(opt.value)) {
      items.push({ value: opt.value, label: `${opt.label} (${counts.get(opt.value)})` });
    }
  }
  chipsEl.replaceChildren(...items.map((item) => {
    const btn = el('button', {
      type: 'button',
      class: 'lora-exp-chip',
      'data-lora-status': item.value,
      'aria-pressed': String(activeStatus === item.value),
    }, item.label);
    btn.addEventListener('click', () => onPick(item.value));
    return btn;
  }));
}

/** Mount or refresh the versions filter, summary, status chips, and native CSV/JSON export bar. */
export function mountModelsExportToolbar(host, options) {
  if (!host) return;
  ensureStyles();
  const { subject, models, activeVersion, cardsHost } = options || {};
  const list = Array.isArray(models) ? models : [];
  host.replaceChildren();
  if (!subject || !list.length) return;

  const bar = el('div', { class: 'lora-exp-bar', id: 'loraModelsExportBar', 'data-no-glass': '' });
  const summaryEl = el('div', { class: 'lora-exp-summary', id: 'loraModelsSummary', role: 'status', 'aria-live': 'polite' });
  const chipsEl = el('div', { class: 'lora-exp-chips', id: 'loraModelStatusChips', role: 'group', 'aria-label': 'Filter versions by status' });
  const controls = el('div', { class: 'lora-exp-controls' });

  const statusSel = el('select', { class: 'lora-exp-select', id: 'loraModelStatusFilter', 'aria-label': 'Filter versions by status' });
  for (const opt of STATUS_OPTIONS) statusSel.append(el('option', { value: opt.value }, opt.label));

  const activeLabel = el('label', { class: 'lora-exp-check' });
  const activeBox = el('input', { type: 'checkbox', id: 'loraModelActiveOnly' });
  activeLabel.append(activeBox, el('span', {}, 'Active only'));

  const exportLink = el('a', { class: 'lora-exp-link', id: 'loraExportModelsCsv', href: buildExportCsvUrl(subject, '', false) }, 'Export CSV');
  const exportJsonLink = el('a', { class: 'lora-exp-link', id: 'loraExportModelsJson', href: buildExportJsonUrl(subject, '', false) }, 'Export JSON');
  const exportAllLink = el('a', { class: 'lora-exp-link', id: 'loraExportAllModelsCsv', href: buildExportCsvUrl('', '', false) }, 'All characters CSV');

  function sync() {
    const status = statusSel.value;
    const activeOnly = Boolean(activeBox.checked);
    const shown = applyCardFilter(cardsHost, list, activeVersion, status, activeOnly);
    summaryEl.textContent = formatModelsSummaryText(shown, activeVersion);
    exportLink.setAttribute('href', buildExportCsvUrl(subject, status, activeOnly));
    exportJsonLink.setAttribute('href', buildExportJsonUrl(subject, status, activeOnly));
    renderStatusChips(chipsEl, list, status, (nextStatus) => { statusSel.value = nextStatus; sync(); });
  }

  statusSel.addEventListener('change', sync);
  activeBox.addEventListener('change', sync);
  controls.append(statusSel, activeLabel, exportLink, exportJsonLink, exportAllLink);
  bar.append(summaryEl, controls, chipsEl);
  host.append(bar);
  sync();
}
