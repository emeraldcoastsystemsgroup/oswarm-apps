
const STYLE_ID = 'cadModelExportStyles';

function ensureStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = [
    '#model-list .model-item[hidden] { display: none !important; }',
    '.cad-export-bar { display: flex; flex-direction: column; gap: 6px; margin-bottom: 10px; padding: 8px; border: 1px solid var(--border, #263148); border-radius: 8px; background: var(--surface, rgba(255,255,255,0.03)); }',
    '.cad-export-summary { font-size: 12px; color: var(--muted, #94a3b8); margin: 0; line-height: 1.35; }',
    '.cad-export-control { width: 100%; min-height: 34px; padding: 6px 8px; border-radius: 6px; border: 1px solid var(--border, #263148); background: var(--bg, #0d1117); color: var(--ink, #e6edf3); font: inherit; font-size: 13px; box-sizing: border-box; }',
    '.cad-export-actions { display: flex; flex-wrap: wrap; gap: 6px; }',
    '.cad-export-link { flex: 1 1 110px; display: inline-flex; align-items: center; justify-content: center; min-height: 34px; padding: 5px 8px; border-radius: 6px; border: 1px solid var(--border, #263148); color: var(--ink, #e6edf3); text-decoration: none; font-size: 12px; font-weight: 500; box-sizing: border-box; text-align: center; }',
    '.cad-export-link[hidden] { display: none !important; }',
    '.cad-export-link:hover { border-color: var(--accent, #38bdf8); }',
    '@media (max-width: 800px) { .cad-export-control, .cad-export-link { min-height: 44px; font-size: 16px; } .cad-export-link { flex: 1 1 100%; } }',
  ].join('\n');
  document.head.appendChild(style);
}

function makeEl(tag, attrs, text) {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v !== undefined && v !== null) el.setAttribute(k, String(v));
    }
  }
  if (text !== undefined) el.textContent = text;
  return el;
}

function buildSelect(id, label, pairs) {
  const select = makeEl('select', { id, class: 'cad-export-control', 'aria-label': label });
  for (const [val, text] of pairs) select.appendChild(makeEl('option', { value: val }, text));
  return select;
}

function buildModelsExportHref(kind, stateFilter, query, sortKey) {
  const params = new URLSearchParams();
  if (stateFilter && stateFilter !== 'all') params.set('state', stateFilter);
  if (query) params.set('q', query);
  if (sortKey && sortKey !== 'updated_desc') params.set('sort', sortKey);
  const qs = params.toString();
  const base = `/api/cad-studio/models/export.${kind}`;
  return qs ? `${base}?${qs}` : base;
}

function compareButtons(a, b, sortKey) {
  const updatedDesc = () =>
    (b.getAttribute('data-model-updated') || '').localeCompare(a.getAttribute('data-model-updated') || '')
    || (a.getAttribute('data-model-title') || '').localeCompare(b.getAttribute('data-model-title') || '')
    || (a.getAttribute('data-model-id') || '').localeCompare(b.getAttribute('data-model-id') || '');
  if (sortKey === 'updated_asc') return -updatedDesc();
  if (sortKey === 'title_asc') {
    return (a.getAttribute('data-model-title') || '').localeCompare(b.getAttribute('data-model-title') || '', undefined, { sensitivity: 'base' })
      || updatedDesc();
  }
  if (sortKey === 'features_desc') {
    return ((Number(b.getAttribute('data-model-features')) || 0) - (Number(a.getAttribute('data-model-features')) || 0)) || updatedDesc();
  }
  if (sortKey === 'revisions_desc') {
    return ((Number(b.getAttribute('data-model-revisions')) || 0) - (Number(a.getAttribute('data-model-revisions')) || 0)) || updatedDesc();
  }
  if (sortKey === 'volume_desc') {
    return ((Number(b.getAttribute('data-model-volume')) || -1) - (Number(a.getAttribute('data-model-volume')) || -1)) || updatedDesc();
  }
  return updatedDesc();
}

function formatSummary(visible, models) {
  const counts = { built: 0, draft: 0, failed: 0 };
  for (const m of models) {
    const s = String(m.state || 'draft').toLowerCase();
    if (s in counts) counts[s] += 1;
  }
  const head = visible === models.length
    ? `${models.length} ${models.length === 1 ? 'part' : 'parts'}`
    : `Showing ${visible} of ${models.length} parts`;
  const parts = [head];
  if (counts.built) parts.push(`${counts.built} built`);
  if (counts.draft) parts.push(`${counts.draft} draft`);
  if (counts.failed) parts.push(`${counts.failed} failed`);
  return parts.join(' · ');
}

function applyModelFilter(ctx) {
  const list = document.getElementById('model-list');
  const rawQuery = (ctx.search.value || '').trim();
  const query = rawQuery.toLowerCase();
  const stateVal = ctx.stateSelect.value || 'all';
  const sortVal = ctx.sortSelect.value || 'updated_desc';
  const buttons = list ? Array.from(list.querySelectorAll('.model-item')) : [];
  buttons.sort((a, b) => compareButtons(a, b, sortVal));
  let visible = 0;
  for (const btn of buttons) {
    if (list) list.appendChild(btn);
    const rowState = (btn.getAttribute('data-model-state') || '').toLowerCase();
    const rowSearch = (btn.getAttribute('data-model-search') || btn.textContent || '').toLowerCase();
    const keep = (stateVal === 'all' || rowState === stateVal) && (!query || rowSearch.includes(query));
    btn.hidden = !keep;
    if (keep) visible += 1;
  }
  ctx.summary.textContent = formatSummary(visible, ctx.models);
  ctx.modelsLink.setAttribute('href', buildModelsExportHref('csv', stateVal, rawQuery, sortVal));
  ctx.modelsJsonLink.setAttribute('href', buildModelsExportHref('json', stateVal, rawQuery, sortVal));
  if (ctx.activeModelId) {
    const encoded = encodeURIComponent(ctx.activeModelId);
    ctx.featuresLink.hidden = false;
    ctx.featuresLink.setAttribute('href', `/api/cad-studio/models/${encoded}/features/export.csv`);
    ctx.modelJsonLink.hidden = false;
    ctx.modelJsonLink.setAttribute('href', `/api/cad-studio/models/${encoded}/export.json`);
  } else {
    ctx.featuresLink.hidden = true;
    ctx.modelJsonLink.hidden = true;
  }
}

function createExportToolbar() {
  const bar = makeEl('div', { id: 'cadModelExportBar', class: 'cad-export-bar' });
  const summary = makeEl('div', { id: 'cadModelSummary', class: 'cad-export-summary', role: 'status' }, '');
  const search = makeEl('input', {
    id: 'cadModelSearch', type: 'search', class: 'cad-export-control',
    placeholder: 'Search parts…', 'aria-label': 'Filter parts',
  });
  const stateSelect = buildSelect('cadModelStateFilter', 'Filter parts by state', [
    ['all', 'All states'], ['built', 'Built'], ['draft', 'Draft'], ['failed', 'Failed'],
  ]);
  const sortSelect = buildSelect('cadModelSort', 'Sort parts', [
    ['updated_desc', 'Newest updated'], ['updated_asc', 'Oldest updated'],
    ['title_asc', 'Title A\u2013Z'], ['features_desc', 'Most features'],
    ['revisions_desc', 'Most revisions'], ['volume_desc', 'Largest volume'],
  ]);
  const actions = makeEl('div', { class: 'cad-export-actions' });
  const modelsLink = makeEl('a', {
    id: 'cadExportModelsCsv', class: 'cad-export-link',
    href: '/api/cad-studio/models/export.csv', download: 'cad-studio-models.csv',
  }, 'Export parts CSV');
  const modelsJsonLink = makeEl('a', {
    id: 'cadExportModelsJson', class: 'cad-export-link',
    href: '/api/cad-studio/models/export.json', download: 'cad-studio-models.json',
  }, 'Export parts JSON');
  const featuresLink = makeEl('a', {
    id: 'cadExportActiveFeaturesCsv', class: 'cad-export-link',
    href: '#', download: 'cad-studio-features.csv', hidden: '',
  }, 'Export active features CSV');
  const modelJsonLink = makeEl('a', {
    id: 'cadExportActiveModelJson', class: 'cad-export-link',
    href: '#', download: 'cad-studio-model.json', hidden: '',
  }, 'Export part JSON');
  actions.append(modelsLink, modelsJsonLink, featuresLink, modelJsonLink);
  bar.append(summary, search, stateSelect, sortSelect, actions);
  return { bar, summary, search, stateSelect, sortSelect, modelsLink, modelsJsonLink, featuresLink, modelJsonLink, models: [], activeModelId: '' };
}

/** @description Mount or refresh the CAD Studio parts filter, sort, summary, and native CSV/JSON export toolbar. */
export function mountCadModelExport(mountNode, payload) {
  if (!mountNode) return;
  ensureStyles();
  let ctx = mountNode._cadModelExportState;
  if (!ctx) {
    ctx = createExportToolbar();
    mountNode.replaceChildren(ctx.bar);
    ctx.search.addEventListener('input', () => applyModelFilter(ctx));
    ctx.stateSelect.addEventListener('change', () => applyModelFilter(ctx));
    ctx.sortSelect.addEventListener('change', () => applyModelFilter(ctx));
    mountNode._cadModelExportState = ctx;
  }
  ctx.models = Array.isArray(payload && payload.models) ? payload.models : [];
  ctx.activeModelId = payload && payload.activeModelId ? String(payload.activeModelId) : '';
  applyModelFilter(ctx);
}
