
const SOURCE_OPTIONS = [
  { value: '', label: 'All sources' },
  { value: 'mimic', label: 'Mimic' },
  { value: 'autonomous', label: 'Autonomous' },
  { value: 'manual', label: 'Manual' },
];

const SORT_OPTIONS = [
  { value: 'pinned_desc', label: 'Pinned first' },
  { value: 'plays_desc', label: 'Most played' },
  { value: 'updated_desc', label: 'Newest first' },
  { value: 'say_asc', label: 'Line A–Z' },
];

const STYLE_ID = 'pumpkinSavedExportStyles';

function ensureStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = [
    '.pk-exp-bar{display:flex;flex-direction:column;gap:8px;margin:10px 0;padding:10px;border:1px solid var(--line);border-radius:10px;background:var(--bg-secondary,rgba(255,255,255,.03));}',
    '.pk-exp-row{display:flex;flex-wrap:wrap;gap:8px;align-items:center;}',
    '.pk-exp-chips{display:flex;flex-wrap:wrap;gap:6px;}',
    '.pk-exp-chip{display:inline-flex;align-items:center;padding:3px 9px;border-radius:999px;border:1px solid var(--line);font-size:12px;color:var(--ink);font-variant-numeric:tabular-nums;}',
    '.pk-exp-summary{font-size:12.5px;color:var(--muted,var(--text-secondary,#94a3b8));}',
    '.pk-exp-input,.pk-exp-select{min-height:38px;padding:6px 10px;border-radius:8px;border:1px solid var(--line);background:var(--bg);color:var(--ink);font:inherit;font-size:13.5px;width:auto;}',
    '.pk-exp-input{flex:1 1 160px;min-width:120px;}',
    '.pk-exp-check{display:inline-flex;align-items:center;gap:6px;font-size:13px;cursor:pointer;min-height:38px;padding:0 4px;margin:0;}',
    '.pk-exp-link,.pk-exp-clear{display:inline-flex;align-items:center;justify-content:center;text-decoration:none;min-height:38px;padding:0 12px;border-radius:8px;border:1px solid var(--line);color:var(--ink);background:transparent;font-size:13px;font-weight:600;cursor:pointer;}',
    '.pk-exp-clear[disabled]{opacity:.45;cursor:default;}',
    '@media (max-width:640px){.pk-exp-input,.pk-exp-select,.pk-exp-check,.pk-exp-link,.pk-exp-clear{min-height:44px;padding:0 12px;}.pk-exp-input,.pk-exp-select{font-size:16px;}.pk-exp-check,.pk-exp-link,.pk-exp-clear{font-size:14px;}}',
  ].join('');
  document.head.append(style);
}

function el(tag, attrs, text) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) node.setAttribute(k, v);
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

/** Build native GET CSV or JSON download URL carrying active filters and sort order. */
export function buildPumpkinExportUrl(source, pinnedOnly, q, sort = 'pinned_desc', format = 'csv') {
  const ext = format === 'json' ? 'json' : 'csv';
  const params = new URLSearchParams();
  if (source) params.set('source', source);
  if (pinnedOnly) params.set('pinned', 'true');
  if (q) params.set('q', q);
  if (sort && sort !== 'pinned_desc') params.set('sort', sort);
  const qs = params.toString();
  return qs ? `/api/pumpkin/responses/export.${ext}?${qs}` : `/api/pumpkin/responses/export.${ext}`;
}

/** Format a compact plain-language summary of filtered saved Pumpkin lines. */
export function formatPumpkinSavedSummary(rows) {
  let pinned = 0;
  let plays = 0;
  for (const r of rows) {
    if (r.pinned) pinned += 1;
    plays += Math.max(0, Math.round(Number(r.playCount) || 0));
  }
  const parts = [`${rows.length} ${rows.length === 1 ? 'line' : 'lines'} shown`];
  if (pinned) parts.push(`${pinned} pinned`);
  if (plays) parts.push(`${plays} ${plays === 1 ? 'play' : 'plays'}`);
  return parts.join(' · ');
}

function sortRows(rows, sort) {
  const copy = rows.slice();
  const byUpdated = (a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || ''))
    || String(a.say || '').localeCompare(String(b.say || ''), undefined, { sensitivity: 'base' });
  if (sort === 'updated_desc') return copy.sort(byUpdated);
  if (sort === 'say_asc') return copy.sort((a, b) => String(a.say || '').localeCompare(String(b.say || ''), undefined, { sensitivity: 'base' }) || byUpdated(a, b));
  if (sort === 'plays_desc') return copy.sort((a, b) => ((Number(b.playCount) || 0) - (Number(a.playCount) || 0)) || byUpdated(a, b));
  return copy.sort((a, b) => ((b.pinned ? 1 : 0) - (a.pinned ? 1 : 0)) || byUpdated(a, b));
}

function renderChips(chipsHost, matched, total) {
  chipsHost.replaceChildren();
  let pinned = 0;
  let plays = 0;
  const sources = new Set();
  for (const r of matched) {
    if (r.pinned) pinned += 1;
    plays += Math.max(0, Math.round(Number(r.playCount) || 0));
    if (r.source) sources.add(String(r.source));
  }
  const labels = [`${matched.length}/${total} lines`, `${pinned} pinned`, `${plays} plays`, `${sources.size} sources`];
  for (const label of labels) chipsHost.append(el('span', { class: 'pk-exp-chip' }, label));
}

function applyRowFilter(listHost, rows, source, pinnedOnly, q, sort) {
  const needle = String(q || '').trim().toLowerCase();
  const matched = sortRows(rows.filter((r) => {
    const src = String(r.source || '').toLowerCase();
    if (source && src !== source) return false;
    if (pinnedOnly && !r.pinned) return false;
    if (needle && !`${r.say || ''} ${src} ${r.expression || ''}`.toLowerCase().includes(needle)) return false;
    return true;
  }), sort);
  const visibleIds = new Set(matched.map((r) => String(r.id || '')));
  if (listHost) {
    const byId = new Map();
    for (const node of Array.from(listHost.querySelectorAll('.savedRow'))) {
      const id = String(node.getAttribute('data-response-id') || '');
      byId.set(id, node);
      node.hidden = !visibleIds.has(id);
    }
    for (const r of matched) {
      const node = byId.get(String(r.id || ''));
      if (node) listHost.appendChild(node);
    }
  }
  return matched;
}

function buildSelect(id, label, options) {
  const sel = el('select', { class: 'pk-exp-select', id, 'aria-label': label });
  for (const o of options) sel.append(el('option', { value: o.value }, o.label));
  return sel;
}

/** Mount or refresh the Saved lines filter, sort, summary chips, and native CSV/JSON export toolbar. */
export function mountSavedExportToolbar(host, options) {
  if (!host) return;
  ensureStyles();
  const { rows, listHost, guest } = options || {};
  const list = Array.isArray(rows) ? rows : [];
  host.replaceChildren();
  if (!list.length) return;

  const bar = el('div', { class: 'pk-exp-bar', id: 'pumpkinSavedExportBar' });
  const chipsEl = el('div', { class: 'pk-exp-chips', id: 'pumpkinSavedChips', 'aria-label': 'Saved lines metrics' });
  const summaryEl = el('div', { class: 'pk-exp-summary', id: 'pumpkinSavedSummary', role: 'status', 'aria-live': 'polite' });
  const row1 = el('div', { class: 'pk-exp-row' });
  const row2 = el('div', { class: 'pk-exp-row' });

  const searchIn = el('input', { type: 'search', class: 'pk-exp-input', id: 'pumpkinSavedSearch', placeholder: 'Filter saved lines…', maxlength: '120', 'aria-label': 'Filter saved lines' });
  const sourceSel = buildSelect('pumpkinSavedSourceFilter', 'Filter saved lines by source', SOURCE_OPTIONS);
  const sortSel = buildSelect('pumpkinSavedSort', 'Sort saved lines', SORT_OPTIONS);
  const pinBox = el('input', { type: 'checkbox', id: 'pumpkinSavedPinnedOnly' });
  const pinLabel = el('label', { class: 'pk-exp-check' });
  pinLabel.append(pinBox, el('span', {}, 'Pinned only'));
  const clearBtn = el('button', { type: 'button', class: 'pk-exp-clear', id: 'pumpkinSavedClear' }, 'Clear');
  const csvLink = guest ? null : el('a', { class: 'pk-exp-link', id: 'pumpkinExportSavedCsv', href: buildPumpkinExportUrl('', false, '', 'pinned_desc', 'csv') }, 'Export CSV');
  const jsonLink = guest ? null : el('a', { class: 'pk-exp-link', id: 'pumpkinExportSavedJson', href: buildPumpkinExportUrl('', false, '', 'pinned_desc', 'json') }, 'Export JSON');

  function sync() {
    const source = sourceSel.value, pinnedOnly = Boolean(pinBox.checked), q = searchIn.value.trim(), sort = sortSel.value || 'pinned_desc';
    const matched = applyRowFilter(listHost, list, source, pinnedOnly, q, sort);
    renderChips(chipsEl, matched, list.length);
    summaryEl.textContent = formatPumpkinSavedSummary(matched);
    clearBtn.disabled = !(source || pinnedOnly || q || sort !== 'pinned_desc');
    if (csvLink) csvLink.setAttribute('href', buildPumpkinExportUrl(source, pinnedOnly, q, sort, 'csv'));
    if (jsonLink) jsonLink.setAttribute('href', buildPumpkinExportUrl(source, pinnedOnly, q, sort, 'json'));
  }

  searchIn.addEventListener('input', sync);
  searchIn.addEventListener('keydown', (e) => { if (e.key === 'Escape' && searchIn.value) { searchIn.value = ''; sync(); } });
  sourceSel.addEventListener('change', sync);
  sortSel.addEventListener('change', sync);
  pinBox.addEventListener('change', sync);
  clearBtn.addEventListener('click', () => { searchIn.value = ''; sourceSel.value = ''; sortSel.value = 'pinned_desc'; pinBox.checked = false; sync(); });

  row1.append(searchIn);
  if (csvLink) row1.append(csvLink);
  if (jsonLink) row1.append(jsonLink);
  row2.append(sourceSel, sortSel, pinLabel, clearBtn);
  bar.append(chipsEl, summaryEl, row1, row2);
  host.append(bar);
  sync();
}
