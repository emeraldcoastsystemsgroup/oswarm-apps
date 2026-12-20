
const STYLE_ID = 'oceanRunsExportStyles';

function ensureStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = [
    '#runs tbody tr[hidden] { display: none !important; }',
    '.ocean-runs-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin: 10px 0 8px; padding: 10px 12px; border: 1px solid var(--line, #2a3444); border-radius: 10px; background: var(--panel, rgba(255,255,255,0.02)); }',
    '.ocean-runs-summary { width: 100%; font-size: 0.85rem; color: var(--muted, #94a3b8); margin: 0 0 2px; }',
    '.ocean-runs-control { min-height: 36px; padding: 6px 10px; border-radius: 8px; border: 1px solid var(--ctl-line, var(--line, #2a3444)); background: var(--bg, #0b1220); color: var(--text, var(--ink, #e8eefc)); font: inherit; font-size: 0.9rem; box-sizing: border-box; }',
    '.ocean-runs-search { flex: 1 1 180px; min-width: 140px; }',
    '.ocean-runs-link { display: inline-flex; align-items: center; justify-content: center; min-height: 36px; padding: 6px 12px; border-radius: 8px; border: 1px solid var(--ctl-line, var(--line, #2a3444)); color: var(--text, var(--ink, #e8eefc)); text-decoration: none; font-size: 0.88rem; font-weight: 500; box-sizing: border-box; white-space: nowrap; }',
    '.ocean-runs-link:hover { border-color: var(--accent, #38bdf8); }',
    '.ocean-runs-chips { display: flex; flex-wrap: wrap; gap: 6px; width: 100%; }',
    '.ocean-runs-chip { display: inline-flex; align-items: center; justify-content: center; min-height: 36px; padding: 4px 12px; border-radius: 999px; border: 1px solid var(--ctl-line, var(--line, #2a3444)); background: var(--bg, #0b1220); color: var(--text, var(--ink, #e8eefc)); font: inherit; font-size: 0.85rem; font-weight: 600; cursor: pointer; }',
    '.ocean-runs-chip[aria-pressed="true"] { background: var(--accent, #7c7cff); border-color: var(--accent, #7c7cff); color: var(--on-accent, #ffffff); }',
    '@media (max-width: 720px) { .ocean-runs-control, .ocean-runs-link, .ocean-runs-chip { min-height: 44px; font-size: 16px; } .ocean-runs-search, .ocean-runs-select, .ocean-runs-link { flex: 1 1 100%; width: 100%; } }',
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

function buildMediumSelect() {
  const select = makeEl('select', {
    id: 'oceanRunsMediumFilter',
    class: 'ocean-runs-control ocean-runs-select',
    'aria-label': 'Filter runs by medium',
  });
  const options = [
    ['all', 'All media'],
    ['seawater', 'Seawater'],
    ['air', 'Air'],
    ['vacuum', 'Vacuum'],
  ];
  for (const [val, label] of options) {
    select.appendChild(makeEl('option', { value: val }, label));
  }
  return select;
}

function buildRunsExportHref(vehicleId, medium, query, ext) {
  const base = `/api/ocean-lab/vehicles/${encodeURIComponent(vehicleId || '')}/runs/export.${ext}`;
  const params = new URLSearchParams();
  if (medium && medium !== 'all') params.set('medium', medium);
  if (query) params.set('q', query);
  const qs = params.toString();
  return qs ? `${base}?${qs}` : base;
}

function renderMediumChips(state) {
  const counts = { seawater: 0, air: 0, vacuum: 0 };
  for (const run of state.runs) {
    const m = String(run.mediumId || '').toLowerCase();
    if (m in counts) counts[m] += 1;
  }
  const active = state.medium.value || 'all';
  const items = [{ value: 'all', label: `All (${state.runs.length})` }];
  for (const [val, label] of [['seawater', 'Seawater'], ['air', 'Air'], ['vacuum', 'Vacuum']]) {
    if (counts[val]) items.push({ value: val, label: `${label} (${counts[val]})` });
  }
  state.chips.replaceChildren(...items.map((item) => {
    const btn = makeEl('button', {
      type: 'button',
      class: 'ocean-runs-chip',
      'data-run-medium': item.value,
      'aria-pressed': String(active === item.value),
    }, item.label);
    btn.addEventListener('click', () => { state.medium.value = item.value; applyRunFilter(state); });
    return btn;
  }));
}

function formatSummaryLine(visible, total, withheldCount, runs) {
  const byMedium = { seawater: 0, air: 0, vacuum: 0 };
  for (const run of runs) {
    const m = String(run.mediumId || '').toLowerCase();
    if (m in byMedium) byMedium[m] += 1;
  }
  const parts = [
    visible === total
      ? `${total} displayable ${total === 1 ? 'run' : 'runs'}`
      : `Showing ${visible} of ${total} displayable runs`,
  ];
  if (byMedium.seawater) parts.push(`${byMedium.seawater} seawater`);
  if (byMedium.air) parts.push(`${byMedium.air} air`);
  if (byMedium.vacuum) parts.push(`${byMedium.vacuum} vacuum`);
  if (withheldCount > 0) parts.push(`${withheldCount} withheld`);
  return parts.join(' · ');
}

function applyRunFilter(state) {
  const tbody = document.querySelector('#runs tbody');
  const query = (state.search.value || '').trim().toLowerCase();
  const medium = state.medium.value || 'all';
  const rows = tbody ? Array.from(tbody.querySelectorAll('tr[data-run]')) : [];
  let visible = 0;
  for (const tr of rows) {
    const rowMedium = (tr.getAttribute('data-medium') || '').toLowerCase();
    const rowSearch = (tr.getAttribute('data-run-search') || tr.textContent || '').toLowerCase();
    const matchMedium = medium === 'all' || rowMedium === medium;
    const matchQuery = !query || rowSearch.includes(query);
    const keep = matchMedium && matchQuery;
    tr.hidden = !keep;
    if (keep) visible += 1;
  }
  state.summary.textContent = formatSummaryLine(visible, state.runs.length, state.withheldCount, state.runs);
  const rawQuery = (state.search.value || '').trim();
  state.runsLink.setAttribute('href', buildRunsExportHref(state.vehicleId, medium, rawQuery, 'csv'));
  state.runsJsonLink.setAttribute('href', buildRunsExportHref(state.vehicleId, medium, rawQuery, 'json'));
  renderMediumChips(state);
}

/** @description Mount or refresh the Explorer Runs filter, summary, medium chips, and native CSV/JSON export toolbar. */
export function mountExplorerPortfolioExport(mountNode, payload) {
  if (!mountNode) return;
  ensureStyles();
  let state = mountNode._oceanRunsExportState;
  if (!state) {
    const bar = makeEl('div', { id: 'oceanRunsExportBar', class: 'ocean-runs-bar' });
    const summary = makeEl('div', { id: 'oceanRunsSummary', class: 'ocean-runs-summary', role: 'status' }, '');
    const chips = makeEl('div', { id: 'oceanRunsMediumChips', class: 'ocean-runs-chips', role: 'group', 'aria-label': 'Filter runs by medium' });
    const search = makeEl('input', {
      id: 'oceanRunsSearch',
      type: 'search',
      class: 'ocean-runs-control ocean-runs-search',
      placeholder: 'Filter runs by medium, plant, engine…',
      'aria-label': 'Filter runs',
    });
    const medium = buildMediumSelect();
    const runsLink = makeEl('a', { id: 'oceanExportRunsCsv', class: 'ocean-runs-link', href: '/api/ocean-lab/vehicles/export.csv', download: 'ocean-lab-runs.csv' }, 'Export runs CSV');
    const runsJsonLink = makeEl('a', { id: 'oceanExportRunsJson', class: 'ocean-runs-link', href: '/api/ocean-lab/vehicles/export.json', download: 'ocean-lab-runs.json' }, 'Export runs JSON');
    const portfolioLink = makeEl('a', { id: 'oceanExportVehiclesCsv', class: 'ocean-runs-link', href: '/api/ocean-lab/vehicles/export.csv', download: 'ocean-lab-vehicles.csv' }, 'Export portfolio CSV');
    const portfolioJsonLink = makeEl('a', { id: 'oceanExportVehiclesJson', class: 'ocean-runs-link', href: '/api/ocean-lab/vehicles/export.json', download: 'ocean-lab-vehicles.json' }, 'Export portfolio JSON');
    bar.append(summary, chips, search, medium, runsLink, runsJsonLink, portfolioLink, portfolioJsonLink);
    mountNode.replaceChildren(bar);
    state = { bar, summary, chips, search, medium, runsLink, runsJsonLink, portfolioLink, portfolioJsonLink, vehicleId: '', runs: [], withheldCount: 0 };
    search.addEventListener('input', () => applyRunFilter(state));
    medium.addEventListener('change', () => applyRunFilter(state));
    mountNode._oceanRunsExportState = state;
  }
  state.vehicleId = payload && payload.vehicleId ? String(payload.vehicleId) : '';
  state.runs = Array.isArray(payload && payload.runs) ? payload.runs : [];
  state.withheldCount = Number(payload && payload.withheldCount) || 0;
  applyRunFilter(state);
}
