/**
 * -----------------------------------------------------------------------------
 * @module motion-studio/tools/catalog-tools
 */

const state = { q: '', sort: 'updated_desc', projects: [] };

export function buildMotionCatalogExportHref(ext, filters = state) {
  const qs = new URLSearchParams();
  if (filters.q && filters.q.trim()) qs.set('q', filters.q.trim());
  if (filters.sort && filters.sort !== 'updated_desc') qs.set('sort', filters.sort);
  const text = qs.toString();
  return `/api/motion-studio/catalog/export.${ext || 'csv'}${text ? `?${text}` : ''}`;
}

export function filterClientProjects(projects, filters = state) {
  const needle = String(filters.q || '').trim().toLowerCase();
  const list = (Array.isArray(projects) ? projects : []).filter((p) => {
    if (!needle) return true;
    return `${p?.title || ''} ${p?.id || ''}`.toLowerCase().includes(needle);
  });
  const copy = [...list];
  if (filters.sort === 'title') {
    copy.sort((a, b) => String(a?.title || '').localeCompare(String(b?.title || '')));
  } else if (filters.sort === 'revision_desc') {
    copy.sort((a, b) => (Number(b?.revision) || 0) - (Number(a?.revision) || 0) || String(a?.title || '').localeCompare(String(b?.title || '')));
  } else {
    copy.sort((a, b) => String(b?.updatedAt || '').localeCompare(String(a?.updatedAt || '')));
  }
  return copy;
}

function renderCatalogSortChips() {
  const host = document.getElementById('catalogSortChips');
  if (!host) return;
  const sortEl = document.getElementById('catalogSort');
  const defs = [['updated_desc', 'Recent'], ['title', 'A–Z'], ['revision_desc', 'Most revisions']];
  host.replaceChildren();
  for (const [val, label] of defs) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'motion-catalog-chip';
    btn.dataset.sort = val;
    btn.setAttribute('aria-pressed', state.sort === val ? 'true' : 'false');
    btn.textContent = label;
    btn.addEventListener('click', () => {
      state.sort = val;
      if (sortEl) sortEl.value = val;
      renderCatalogState();
    });
    host.appendChild(btn);
  }
}

function renderCatalogState() {
  const summary = document.getElementById('catalogSummary');
  const csv = document.getElementById('exportCatalogCsv');
  const json = document.getElementById('exportCatalogJson');
  const md = document.getElementById('exportCatalogMd');
  const select = document.getElementById('projects');
  if (csv) csv.href = buildMotionCatalogExportHref('csv', state);
  if (json) json.href = buildMotionCatalogExportHref('json', state);
  if (md) md.href = buildMotionCatalogExportHref('md', state);
  renderCatalogSortChips();

  const visible = filterClientProjects(state.projects, state);
  const totalRevs = visible.reduce((acc, p) => acc + Math.max(0, Number(p?.revision) || 0), 0);
  if (summary) {
    const total = state.projects.length;
    const lead = visible.length === total
      ? `${total} ${total === 1 ? 'composition' : 'compositions'}`
      : `Showing ${visible.length} of ${total} compositions`;
    summary.textContent = `${lead} · ${totalRevs} total ${totalRevs === 1 ? 'revision' : 'revisions'}`;
  }
  if (select && (state.q.trim() || state.sort !== 'updated_desc')) {
    const current = select.value;
    select.replaceChildren(new Option('Open a composition', ''), ...visible.map((p) => new Option(p.title, p.id)));
    if (visible.some((p) => p.id === current)) select.value = current;
  }
}

export function bindMotionCatalogTools() {
  const panel = document.getElementById('catalogPanel');
  const search = document.getElementById('catalogSearch');
  const sort = document.getElementById('catalogSort');
  if (!panel || panel.dataset.wired === '1') return;
  panel.dataset.wired = '1';
  if (search) search.addEventListener('input', () => { state.q = search.value; renderCatalogState(); });
  if (sort) sort.addEventListener('change', () => { state.sort = sort.value; renderCatalogState(); });
  renderCatalogState();
}

export function syncMotionCatalogTools(projects) {
  state.projects = Array.isArray(projects) ? projects : [];
  bindMotionCatalogTools();
  renderCatalogState();
}
