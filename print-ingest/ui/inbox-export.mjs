
const SOURCE_OPTIONS = [
  { value: '', label: 'All sources' },
  { value: 'printer', label: 'Printer' },
  { value: 'artifact', label: 'Send to' },
  { value: 'direct', label: 'Direct' },
];

const STYLE_ID = 'printInboxExportStyles';

function ensureStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = [
    '[hidden]{display:none !important;}',
    '.pi-exp-bar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;margin:0 0 12px;padding:10px 12px;border:1px solid var(--rule);border-radius:8px;background:var(--card);}',
    '.pi-exp-controls{display:flex;flex-wrap:wrap;gap:8px;align-items:center;flex:1 1 260px;}',
    '.pi-exp-summary{font-size:12.5px;color:var(--ink-2);}',
    '.pi-exp-chips{display:flex;flex-wrap:wrap;gap:6px;flex:1 1 100%;}',
    '.pi-exp-chip{display:inline-flex;align-items:center;gap:4px;padding:3px 9px;border-radius:999px;border:1px solid var(--rule);background:var(--bg);color:var(--ink-2);font-size:12px;font-weight:600;}',
    '.pi-exp-chip strong{color:var(--ink);}',
    '.pi-exp-input,.pi-exp-select{min-height:38px;padding:6px 10px;border-radius:6px;border:1px solid var(--rule);background:var(--bg);color:var(--ink);font:inherit;font-size:13.5px;}',
    '.pi-exp-input{flex:1 1 160px;min-width:130px;}',
    '.pi-exp-link,.pi-exp-btn{display:inline-flex;align-items:center;justify-content:center;text-decoration:none;min-height:38px;padding:0 12px;border-radius:6px;border:1px solid var(--rule);background:var(--bg-tertiary,var(--bg));color:var(--ink);font-size:13.5px;font-weight:600;cursor:pointer;}',
    '.pi-exp-input:focus-visible,.pi-exp-select:focus-visible,.pi-exp-link:focus-visible,.pi-exp-btn:focus-visible{outline:2px solid var(--accent);outline-offset:2px;}',
    '@media (max-width:640px){.pi-exp-input,.pi-exp-select,.pi-exp-link,.pi-exp-btn{min-height:44px;font-size:16px;padding:0 12px;}.pi-exp-select,.pi-exp-link,.pi-exp-btn{font-size:14px;}}',
  ].join('');
  document.head.append(style);
}

function el(tag, attrs, text) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) node.setAttribute(k, v);
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function docSource(doc) {
  const sc = doc && doc.sidecar && typeof doc.sidecar === 'object' ? doc.sidecar : {};
  if (sc.source === 'printer') return 'printer';
  if (sc.source === 'artifact' || sc.artifactRef) return 'artifact';
  return 'direct';
}

/** Build native GET CSV or JSON download URL preserving the active tab state, source filter, and keyword query. */
export function buildPrintExportUrl(kind, state, source, q) {
  const params = new URLSearchParams();
  if (state) params.set('state', state);
  if (source) params.set('source', source);
  if (q) params.set('q', q);
  const qs = params.toString();
  const base = `/api/print-ingest/documents/export.${kind === 'json' ? 'json' : 'csv'}`;
  return qs ? `${base}?${qs}` : base;
}

/** Build native GET CSV download URL preserving the active tab state, source filter, and keyword query. */
export function buildPrintExportCsvUrl(state, source, q) {
  return buildPrintExportUrl('csv', state, source, q);
}

/** Format a compact plain-language summary of filtered Print Inbox documents. */
export function formatPrintSummary(documents) {
  let awaiting = 0;
  let filed = 0;
  let printer = 0;
  for (const doc of documents) {
    if (doc.state === 'awaiting_approval') awaiting += 1;
    if (doc.state === 'ingested') filed += 1;
    if (docSource(doc) === 'printer') printer += 1;
  }
  const parts = [`${documents.length} ${documents.length === 1 ? 'document' : 'documents'}`];
  if (awaiting) parts.push(`${awaiting} awaiting`);
  if (filed) parts.push(`${filed} filed`);
  if (printer) parts.push(`${printer} from printer`);
  return parts.join(' · ');
}

function applyCardFilter(listHost, documents, source, q) {
  const needle = String(q || '').trim().toLowerCase();
  const visibleIds = new Set();
  const matched = documents.filter((doc) => {
    const src = docSource(doc);
    if (source && src !== source) return false;
    if (needle) {
      const sc = doc.sidecar || {};
      const hay = `${doc.title || ''} ${doc.intakeId || ''} ${src} ${sc.printerName || ''} ${sc.originatingComputer || ''}`.toLowerCase();
      if (!hay.includes(needle)) return false;
    }
    visibleIds.add(String(doc.intakeId || ''));
    return true;
  });
  for (const card of listHost ? Array.from(listHost.querySelectorAll('.doc')) : []) {
    card.hidden = !visibleIds.has(String(card.getAttribute('data-id') || ''));
  }
  return matched;
}

function renderSummaryChips(host, matched, total) {
  host.replaceChildren();
  let awaiting = 0, filed = 0, printer = 0;
  for (const doc of matched) {
    if (doc.state === 'awaiting_approval') awaiting += 1;
    if (doc.state === 'ingested') filed += 1;
    if (docSource(doc) === 'printer') printer += 1;
  }
  const entries = [
    ['Showing', `${matched.length}/${total}`],
    ['Awaiting', String(awaiting)],
    ['Filed', String(filed)],
    ['From printer', String(printer)],
  ];
  for (const [label, value] of entries) {
    const chip = el('span', { class: 'pi-exp-chip' });
    chip.append(el('span', {}, `${label}: `), el('strong', {}, value));
    host.append(chip);
  }
}

function createToolbarControls(state) {
  const searchIn = el('input', { type: 'search', class: 'pi-exp-input', id: 'printInboxSearch', placeholder: 'Filter documents…', maxlength: '120', 'aria-label': 'Filter inbox documents' });
  const sourceSel = el('select', { class: 'pi-exp-select', id: 'printInboxSourceFilter', 'aria-label': 'Filter documents by source' });
  for (const o of SOURCE_OPTIONS) sourceSel.append(el('option', { value: o.value }, o.label));
  const clearBtn = el('button', { type: 'button', class: 'pi-exp-btn', id: 'printClearFiltersBtn', hidden: '' }, 'Clear filters');
  const exportCsv = el('a', { class: 'pi-exp-link', id: 'printExportCsvLink', href: buildPrintExportUrl('csv', state, '', '') }, 'Export CSV');
  const exportJson = el('a', { class: 'pi-exp-link', id: 'printExportJsonLink', href: buildPrintExportUrl('json', state, '', '') }, 'Export JSON');
  return { searchIn, sourceSel, clearBtn, exportCsv, exportJson };
}

/** Mount or refresh the Print Inbox search, source filter, summary chips, and native CSV/JSON export toolbar. */
export function mountInboxExportToolbar(host, options) {
  if (!host) return;
  ensureStyles();
  const { state, documents, listHost } = options || {};
  const docs = Array.isArray(documents) ? documents : [];
  host.replaceChildren();
  if (!docs.length) return;

  const bar = el('div', { class: 'pi-exp-bar', id: 'printInboxExportBar' });
  const summaryEl = el('div', { class: 'pi-exp-summary', id: 'printInboxSummary', role: 'status', 'aria-live': 'polite' });
  const chipsEl = el('div', { class: 'pi-exp-chips', id: 'printSummaryChips', 'aria-label': 'Inbox summary counts' });
  const controls = el('div', { class: 'pi-exp-controls' });
  const { searchIn, sourceSel, clearBtn, exportCsv, exportJson } = createToolbarControls(state);

  function sync() {
    const source = sourceSel.value;
    const q = searchIn.value.trim();
    const matched = applyCardFilter(listHost, docs, source, q);
    summaryEl.textContent = formatPrintSummary(matched);
    renderSummaryChips(chipsEl, matched, docs.length);
    clearBtn.hidden = !(source || q);
    exportCsv.setAttribute('href', buildPrintExportUrl('csv', state, source, q));
    exportJson.setAttribute('href', buildPrintExportUrl('json', state, source, q));
  }

  function reset() {
    searchIn.value = '';
    sourceSel.value = '';
    sync();
  }

  searchIn.addEventListener('input', sync);
  searchIn.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || (!searchIn.value && !sourceSel.value)) return;
    e.preventDefault();
    reset();
  });
  sourceSel.addEventListener('change', sync);
  clearBtn.addEventListener('click', reset);
  controls.append(searchIn, sourceSel, clearBtn, exportCsv, exportJson);
  bar.append(summaryEl, controls, chipsEl);
  host.append(bar);
  sync();
}
