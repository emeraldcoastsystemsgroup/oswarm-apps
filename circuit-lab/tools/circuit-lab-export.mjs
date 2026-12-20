
const STYLE_ID = 'clDesignExportStyles';

function ensureStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = [
    '#design-list .design-item[hidden] { display: none !important; }',
    '.cl-export-bar { display: flex; flex-direction: column; gap: 6px; margin-bottom: 10px; padding: 8px; border: 1px solid var(--border, #263148); border-radius: 8px; background: var(--surface, rgba(255,255,255,0.03)); }',
    '.cl-export-summary { font-size: 12px; color: var(--muted, #94a3b8); margin: 0; line-height: 1.35; }',
    '.cl-export-control { width: 100%; min-height: 34px; padding: 6px 8px; border-radius: 6px; border: 1px solid var(--border, #263148); background: var(--bg, #0d1117); color: var(--ink, #e6edf3); font: inherit; font-size: 13px; box-sizing: border-box; }',
    '.cl-export-actions { display: flex; flex-wrap: wrap; gap: 6px; }',
    '.cl-export-link { flex: 1 1 110px; display: inline-flex; align-items: center; justify-content: center; min-height: 34px; padding: 5px 8px; border-radius: 6px; border: 1px solid var(--border, #263148); color: var(--ink, #e6edf3); text-decoration: none; font-size: 12px; font-weight: 500; box-sizing: border-box; text-align: center; }',
    '.cl-export-link[hidden] { display: none !important; }',
    '.cl-export-link:hover { border-color: var(--accent, #38bdf8); }',
    '@media (max-width: 760px) { .cl-export-control, .cl-export-link { min-height: 44px; font-size: 16px; } .cl-export-link { flex: 1 1 100%; } }',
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
  const select = makeEl('select', { id, class: 'cl-export-control', 'aria-label': label });
  for (const [val, text] of pairs) select.appendChild(makeEl('option', { value: val }, text));
  return select;
}

function buildDesignsExportHref(kind, stateFilter, query, sortKey) {
  const params = new URLSearchParams();
  if (stateFilter && stateFilter !== 'all') params.set('state', stateFilter);
  if (query) params.set('q', query);
  if (sortKey && sortKey !== 'updated_desc') params.set('sort', sortKey);
  const qs = params.toString();
  const base = `/api/circuit-lab/designs/export.${kind}`;
  return qs ? `${base}?${qs}` : base;
}

function compareButtons(a, b, sortKey) {
  const updatedDesc = () =>
    (b.getAttribute('data-design-updated') || '').localeCompare(a.getAttribute('data-design-updated') || '')
    || (a.getAttribute('data-design-title') || '').localeCompare(b.getAttribute('data-design-title') || '')
    || (a.getAttribute('data-design-id') || '').localeCompare(b.getAttribute('data-design-id') || '');
  if (sortKey === 'updated_asc') return -updatedDesc();
  if (sortKey === 'title_asc') {
    return (a.getAttribute('data-design-title') || '').localeCompare(b.getAttribute('data-design-title') || '', undefined, { sensitivity: 'base' })
      || updatedDesc();
  }
  if (sortKey === 'parts_desc') {
    return ((Number(b.getAttribute('data-design-parts')) || 0) - (Number(a.getAttribute('data-design-parts')) || 0)) || updatedDesc();
  }
  if (sortKey === 'runs_desc') {
    return ((Number(b.getAttribute('data-design-runs')) || 0) - (Number(a.getAttribute('data-design-runs')) || 0)) || updatedDesc();
  }
  return updatedDesc();
}

function formatSummary(visible, designs) {
  const counts = { ran: 0, draft: 0, failed: 0 };
  for (const d of designs) {
    const s = String(d.state || 'draft').toLowerCase();
    if (s in counts) counts[s] += 1;
  }
  const head = visible === designs.length
    ? `${designs.length} ${designs.length === 1 ? 'circuit' : 'circuits'}`
    : `Showing ${visible} of ${designs.length} circuits`;
  const parts = [head];
  if (counts.ran) parts.push(`${counts.ran} ran`);
  if (counts.draft) parts.push(`${counts.draft} draft`);
  if (counts.failed) parts.push(`${counts.failed} failed`);
  return parts.join(' · ');
}

function applyDesignFilter(ctx) {
  const list = document.getElementById('design-list');
  const rawQuery = (ctx.search.value || '').trim();
  const query = rawQuery.toLowerCase();
  const stateVal = ctx.stateSelect.value || 'all';
  const sortVal = ctx.sortSelect.value || 'updated_desc';
  const buttons = list ? Array.from(list.querySelectorAll('.design-item')) : [];
  buttons.sort((a, b) => compareButtons(a, b, sortVal));
  let visible = 0;
  for (const btn of buttons) {
    if (list) list.appendChild(btn);
    const rowState = (btn.getAttribute('data-design-state') || '').toLowerCase();
    const rowSearch = (btn.getAttribute('data-design-search') || btn.textContent || '').toLowerCase();
    const keep = (stateVal === 'all' || rowState === stateVal) && (!query || rowSearch.includes(query));
    btn.hidden = !keep;
    if (keep) visible += 1;
  }
  ctx.summary.textContent = formatSummary(visible, ctx.designs);
  ctx.designsLink.setAttribute('href', buildDesignsExportHref('csv', stateVal, rawQuery, sortVal));
  ctx.designsJsonLink.setAttribute('href', buildDesignsExportHref('json', stateVal, rawQuery, sortVal));
  if (ctx.activeDesignId) {
    const encoded = encodeURIComponent(ctx.activeDesignId);
    ctx.partsLink.hidden = false;
    ctx.partsLink.setAttribute('href', `/api/circuit-lab/designs/${encoded}/parts/export.csv`);
    ctx.designJsonLink.hidden = false;
    ctx.designJsonLink.setAttribute('href', `/api/circuit-lab/designs/${encoded}/export.json`);
  } else {
    ctx.partsLink.hidden = true;
    ctx.designJsonLink.hidden = true;
  }
}

function createExportToolbar() {
  const bar = makeEl('div', { id: 'clDesignExportBar', class: 'cl-export-bar' });
  const summary = makeEl('div', { id: 'clDesignSummary', class: 'cl-export-summary', role: 'status' }, '');
  const search = makeEl('input', {
    id: 'clDesignSearch', type: 'search', class: 'cl-export-control',
    placeholder: 'Search circuits…', 'aria-label': 'Filter circuits',
  });
  const stateSelect = buildSelect('clDesignStateFilter', 'Filter circuits by state', [
    ['all', 'All states'], ['ran', 'Ran'], ['draft', 'Draft'], ['failed', 'Failed'],
  ]);
  const sortSelect = buildSelect('clDesignSort', 'Sort circuits', [
    ['updated_desc', 'Newest updated'], ['updated_asc', 'Oldest updated'],
    ['title_asc', 'Title A\u2013Z'], ['parts_desc', 'Most parts'], ['runs_desc', 'Most runs'],
  ]);
  const actions = makeEl('div', { class: 'cl-export-actions' });
  const designsLink = makeEl('a', {
    id: 'clExportDesignsCsv', class: 'cl-export-link',
    href: '/api/circuit-lab/designs/export.csv', download: 'circuit-lab-designs.csv',
  }, 'Export designs CSV');
  const designsJsonLink = makeEl('a', {
    id: 'clExportDesignsJson', class: 'cl-export-link',
    href: '/api/circuit-lab/designs/export.json', download: 'circuit-lab-designs.json',
  }, 'Export designs JSON');
  const partsLink = makeEl('a', {
    id: 'clExportActivePartsCsv', class: 'cl-export-link',
    href: '#', download: 'circuit-lab-parts.csv', hidden: '',
  }, 'Export active parts CSV');
  const designJsonLink = makeEl('a', {
    id: 'clExportActiveDesignJson', class: 'cl-export-link',
    href: '#', download: 'circuit-lab-design.json', hidden: '',
  }, 'Export circuit JSON');
  actions.append(designsLink, designsJsonLink, partsLink, designJsonLink);
  bar.append(summary, search, stateSelect, sortSelect, actions);
  return { bar, summary, search, stateSelect, sortSelect, designsLink, designsJsonLink, partsLink, designJsonLink, designs: [], activeDesignId: '' };
}

/** @description Mount or refresh the Circuit Lab design filter, sort, summary, and native CSV/JSON export toolbar. */
export function mountCircuitDesignExport(mountNode, payload) {
  if (!mountNode) return;
  ensureStyles();
  let ctx = mountNode._clDesignExportState;
  if (!ctx) {
    ctx = createExportToolbar();
    mountNode.replaceChildren(ctx.bar);
    ctx.search.addEventListener('input', () => applyDesignFilter(ctx));
    ctx.stateSelect.addEventListener('change', () => applyDesignFilter(ctx));
    ctx.sortSelect.addEventListener('change', () => applyDesignFilter(ctx));
    mountNode._clDesignExportState = ctx;
  }
  ctx.designs = Array.isArray(payload && payload.designs) ? payload.designs : [];
  ctx.activeDesignId = payload && payload.activeDesignId ? String(payload.activeDesignId) : '';
  applyDesignFilter(ctx);
}
