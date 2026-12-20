
const REGIME_OPTIONS = [
  { value: '', label: 'All orbits' },
  { value: 'leo', label: 'LEO' },
  { value: 'meo', label: 'MEO' },
  { value: 'geo', label: 'GEO' },
  { value: 'heo', label: 'HEO' },
];

const STYLE_ID = 'satCatalogExportStyles';

function ensureStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = [
    '.sat-exp-bar{display:flex;flex-direction:column;gap:8px;margin-bottom:8px;padding:8px;border:1px solid var(--border,rgba(255,255,255,.12));border-radius:8px;background:var(--panel-2,rgba(255,255,255,.03));}',
    '.sat-exp-row{display:flex;flex-wrap:wrap;gap:6px;align-items:center;}',
    '.sat-exp-summary{font-size:12px;color:var(--muted,#94a3b8);}',
    '.sat-exp-chips{display:flex;flex-wrap:wrap;gap:5px;}',
    '.sat-exp-chip{display:inline-flex;align-items:center;padding:2px 8px;border-radius:6px;font-size:11.5px;font-weight:600;border:1px solid var(--border,rgba(255,255,255,.14));background:var(--bg,#0b1220);color:var(--muted,#cbd5e1);}',
    '.sat-exp-input,.sat-exp-select{min-height:36px;padding:5px 8px;border-radius:6px;border:1px solid var(--border,rgba(255,255,255,.16));background:var(--bg,#0b1220);color:inherit;font:inherit;font-size:13px;}',
    '.sat-exp-input{flex:1 1 120px;min-width:110px;}',
    '.sat-exp-check{display:inline-flex;align-items:center;gap:6px;font-size:12.5px;cursor:pointer;min-height:36px;padding:0 4px;}',
    '.sat-exp-link,.sat-exp-btn{display:inline-flex;align-items:center;justify-content:center;text-decoration:none;min-height:36px;padding:0 10px;border-radius:6px;border:1px solid var(--border,rgba(255,255,255,.16));background:transparent;color:inherit;font:inherit;font-size:12.5px;font-weight:600;cursor:pointer;}',
    '.sat-exp-btn:disabled{opacity:.45;cursor:default;}',
    '.sat-exp-bar :is(input,select,a,button):focus-visible{outline:2px solid var(--accent,#60a5fa);outline-offset:2px;}',
    '.sat-row[hidden]{display:none !important;}',
    '@media (max-width:640px){.sat-exp-input,.sat-exp-select,.sat-exp-check,.sat-exp-link,.sat-exp-btn{min-height:44px;font-size:16px;padding:0 10px;}.sat-exp-select,.sat-exp-check,.sat-exp-link,.sat-exp-btn{font-size:14px;}}',
  ].join('');
  document.head.append(style);
}

function el(tag, attrs, text) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) node.setAttribute(k, v);
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function classifyRegime(entry) {
  const line2 = typeof entry.line2 === 'string'
    ? entry.line2.trim()
    : (typeof entry.tle === 'string' ? (entry.tle.split(/\r?\n/).map((l) => l.trim()).find((l) => l.startsWith('2 ')) || '') : '');
  if (line2.length < 63) return 'unknown';
  const mm = Number(line2.slice(52, 63).trim());
  if (!Number.isFinite(mm) || mm <= 0) return 'unknown';
  if (mm >= 11.25) return 'leo';
  if (mm >= 0.9 && mm <= 1.1) return 'geo';
  if (mm >= 1.5) return 'meo';
  return 'heo';
}

/** Build native GET CSV or JSON download URL for the active catalog filter controls. */
export function buildCatalogExportUrl(regime, linkedOnly, q, format = 'csv') {
  const ext = format === 'json' ? 'json' : 'csv';
  const params = new URLSearchParams();
  if (regime) params.set('regime', regime);
  if (linkedOnly) params.set('linked', 'true');
  if (q) params.set('q', q);
  const qs = params.toString();
  return qs ? `/api/sat/catalog/export.${ext}?${qs}` : `/api/sat/catalog/export.${ext}`;
}

function renderSummaryChips(chipsEl, matched, totalCount, fleetIds) {
  const counts = { leo: 0, meo: 0, geo: 0, heo: 0 };
  let linkedCount = 0;
  for (const c of matched) {
    if (fleetIds.has(String(c.satId || ''))) linkedCount += 1;
    const reg = classifyRegime(c);
    if (reg in counts) counts[reg] += 1;
  }
  const nodes = [
    el('span', { class: 'sat-exp-chip' }, matched.length === totalCount ? `${totalCount} shown` : `${matched.length} of ${totalCount} shown`),
    el('span', { class: 'sat-exp-chip' }, `${linkedCount} linked`),
  ];
  for (const [key, label] of [['leo', 'LEO'], ['meo', 'MEO'], ['geo', 'GEO'], ['heo', 'HEO']]) {
    if (counts[key] > 0) nodes.push(el('span', { class: 'sat-exp-chip' }, `${label} ${counts[key]}`));
  }
  chipsEl.replaceChildren(...nodes);
  return linkedCount;
}

function applyRowFilter(listHost, catalog, fleetIds, regime, linkedOnly, q) {
  const needle = String(q || '').trim().toLowerCase();
  const visible = new Set();
  const matched = catalog.filter((c) => {
    const id = String(c.satId || '');
    const reg = classifyRegime(c);
    const linked = fleetIds.has(id);
    if (regime && reg !== regime) return false;
    if (linkedOnly && !linked) return false;
    if (needle && !`${id} ${c.name || ''} ${c.satnum || ''} ${reg}`.toLowerCase().includes(needle)) return false;
    visible.add(id);
    return true;
  });
  for (const row of listHost ? Array.from(listHost.querySelectorAll('.sat-row')) : []) {
    row.hidden = !visible.has(String(row.getAttribute('data-sat-id') || ''));
  }
  return matched;
}

function createCatalogControls() {
  const searchIn = el('input', { type: 'search', class: 'sat-exp-input', id: 'satCatalogSearch', placeholder: 'Filter satellites…', maxlength: '120', 'aria-label': 'Filter orbit catalog' });
  const regimeSel = el('select', { class: 'sat-exp-select', id: 'satCatalogRegimeFilter', 'aria-label': 'Filter by orbit regime' });
  for (const o of REGIME_OPTIONS) regimeSel.append(el('option', { value: o.value }, o.label));
  const linkLabel = el('label', { class: 'sat-exp-check' });
  const linkBox = el('input', { type: 'checkbox', id: 'satCatalogLinkedOnly' });
  linkLabel.append(linkBox, el('span', {}, 'Fleet-linked'));
  const clearBtn = el('button', { type: 'button', class: 'sat-exp-btn', id: 'satCatalogClearBtn', disabled: 'true' }, 'Clear');
  const exportCsvLink = el('a', { class: 'sat-exp-link', id: 'satExportCatalogCsv', href: buildCatalogExportUrl('', false, '', 'csv') }, 'Export CSV');
  const exportJsonLink = el('a', { class: 'sat-exp-link', id: 'satExportCatalogJson', href: buildCatalogExportUrl('', false, '', 'json') }, 'Export JSON');
  return { searchIn, regimeSel, linkLabel, linkBox, clearBtn, exportCsvLink, exportJsonLink };
}

/** Mount or refresh the Orbit catalog filter, summary readout, and native CSV/JSON export bar. */
export function mountCatalogExportToolbar(host, options) {
  if (!host) return;
  ensureStyles();
  const { catalog, fleet, listHost } = options || {};
  const list = Array.isArray(catalog) ? catalog : [];
  const fleetIds = new Set((Array.isArray(fleet) ? fleet : []).map((f) => String(f.satId || '')));
  host.replaceChildren();
  if (!list.length) return;

  const bar = el('div', { class: 'sat-exp-bar', id: 'satCatalogExportBar' });
  const summaryEl = el('div', { class: 'sat-exp-summary', id: 'satCatalogSummary', role: 'status', 'aria-live': 'polite' });
  const chipsEl = el('div', { class: 'sat-exp-chips', id: 'satCatalogSummaryChips' });
  const ctl = createCatalogControls();

  const sync = () => {
    const regime = ctl.regimeSel.value;
    const linkedOnly = Boolean(ctl.linkBox.checked);
    const q = ctl.searchIn.value.trim();
    const matched = applyRowFilter(listHost, list, fleetIds, regime, linkedOnly, q);
    const linkedCount = renderSummaryChips(chipsEl, matched, list.length, fleetIds);
    summaryEl.textContent = `${matched.length} ${matched.length === 1 ? 'satellite' : 'satellites'} · ${linkedCount} fleet-linked`;
    ctl.clearBtn.disabled = !(regime || linkedOnly || q);
    ctl.exportCsvLink.setAttribute('href', buildCatalogExportUrl(regime, linkedOnly, q, 'csv'));
    ctl.exportJsonLink.setAttribute('href', buildCatalogExportUrl(regime, linkedOnly, q, 'json'));
  };
  const resetAll = () => { ctl.searchIn.value = ''; ctl.regimeSel.value = ''; ctl.linkBox.checked = false; sync(); };

  ctl.searchIn.addEventListener('input', sync);
  ctl.searchIn.addEventListener('keydown', (e) => { if (e.key === 'Escape' && (ctl.searchIn.value || ctl.regimeSel.value || ctl.linkBox.checked)) { e.preventDefault(); resetAll(); } });
  ctl.regimeSel.addEventListener('change', sync);
  ctl.linkBox.addEventListener('change', sync);
  ctl.clearBtn.addEventListener('click', resetAll);

  const row1 = el('div', { class: 'sat-exp-row' }); row1.append(ctl.searchIn, ctl.clearBtn);
  const row2 = el('div', { class: 'sat-exp-row' }); row2.append(ctl.regimeSel, ctl.linkLabel);
  const row3 = el('div', { class: 'sat-exp-row' }); row3.append(ctl.exportCsvLink, ctl.exportJsonLink);
  bar.append(summaryEl, chipsEl, row1, row2, row3);
  host.append(bar);
  sync();
}
