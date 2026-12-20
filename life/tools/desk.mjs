
const state = { apps: [], categories: [], category: '', readiness: 'all', q: '' };
const READINESS_BUCKETS = [
  ['ready', 'Works right away'],
  ['partial', 'Concierge works right away'],
  ['connection-needed', 'Needs a connection first'],
  ['harness-needed', 'Needs multi-harness bots'],
];
const $ = (id) => document.getElementById(id);

function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

function matches(app) {
  if (state.category && app.category.toLowerCase() !== state.category.toLowerCase()) return false;
  if (state.readiness !== 'all' && app.readiness !== state.readiness) return false;
  if (!state.q) return true;
  const hay = [app.label, app.slug, app.category, app.readinessLabel, app.summary].join(' ').toLowerCase();
  return hay.includes(state.q.toLowerCase());
}

function updateExportHref() {
  const qs = new URLSearchParams();
  if (state.category) qs.set('category', state.category);
  if (state.readiness !== 'all') qs.set('readiness', state.readiness);
  if (state.q) qs.set('q', state.q);
  const tail = qs.toString() ? `?${qs.toString()}` : '';
  const csvLink = $('lifeExportCsv');
  if (csvLink) csvLink.href = `/api/life/desk/directory.csv${tail}`;
  const jsonLink = $('lifeExportJson');
  if (jsonLink) jsonLink.href = `/api/life/desk/directory.json${tail}`;
  const mdLink = $('lifeExportMd');
  if (mdLink) mdLink.href = `/api/life/desk/directory.md${tail}`;
}

function renderSummaryStrip() {
  const host = $('lifeSummaryStrip');
  if (!host) return;
  const scoped = state.apps.filter((app) => {
    if (state.category && app.category.toLowerCase() !== state.category.toLowerCase()) return false;
    if (!state.q) return true;
    const hay = [app.label, app.slug, app.category, app.readinessLabel, app.summary].join(' ').toLowerCase();
    return hay.includes(state.q.toLowerCase());
  });
  host.replaceChildren(...READINESS_BUCKETS.map(([key, label]) => {
    const count = scoped.filter((app) => app.readiness === key).length;
    const btn = el('button', 'life-stat');
    btn.type = 'button';
    btn.dataset.lifeReadiness = key;
    btn.setAttribute('aria-pressed', String(state.readiness === key));
    btn.append(el('span', 'life-stat-count', String(count)), el('span', 'life-stat-label', label));
    btn.addEventListener('click', () => {
      state.readiness = state.readiness === key ? 'all' : key;
      const sel = $('lifeReadiness');
      if (sel) sel.value = state.readiness;
      render();
    });
    return btn;
  }));
}

function renderChips() {
  const host = $('lifeCategoryChips');
  if (!host) return;
  const list = ['', ...state.categories];
  host.replaceChildren(...list.map((cat) => {
    const count = cat ? state.apps.filter((a) => a.category === cat).length : state.apps.length;
    const btn = el('button', 'life-chip', cat ? `${cat} (${count})` : `All (${count})`);
    btn.type = 'button';
    btn.dataset.lifeCategory = cat;
    btn.setAttribute('aria-pressed', String(state.category === cat));
    btn.addEventListener('click', () => { state.category = cat; render(); });
    return btn;
  }));
}

function renderCard(app) {
  const card = el('article', 'life-card');
  card.dataset.lifeSlug = app.slug;
  const top = el('div', 'life-card-top');
  top.append(el('span', 'life-card-cat', app.category));
  const badgeCls = app.readiness === 'ready' ? 'life-badge ready' : app.readiness === 'partial' ? 'life-badge partial' : 'life-badge';
  top.append(el('span', badgeCls, app.readinessLabel));
  const foot = el('div', 'life-card-foot');
  const open = el('a', 'life-btn primary', `Open ${app.label}`);
  open.href = app.openPath;
  open.target = '_top';
  foot.append(open);
  card.append(top, el('h3', '', app.label), el('p', '', app.summary), foot);
  return card;
}

function render() {
  renderSummaryStrip();
  renderChips();
  updateExportHref();
  const visible = state.apps.filter(matches);
  const filtered = Boolean(state.category || state.readiness !== 'all' || state.q);
  $('lifeClearBtn').hidden = !filtered;
  $('lifeStatus').textContent = filtered
    ? (visible.length ? `Showing ${visible.length} of ${state.apps.length} Life apps.` : 'No Life apps match those filters.')
    : `${state.apps.length} everyday apps gathered in Life.`;
  const grid = $('lifeGrid');
  if (!visible.length) {
    grid.replaceChildren(el('p', 'life-empty', 'No Life apps match your current filter. Press Clear to view all apps.'));
    return;
  }
  grid.replaceChildren(...visible.map(renderCard));
}

async function boot() {
  try {
    const r = await fetch('/api/life/desk/apps', { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || `Life directory could not be read (HTTP ${r.status}).`);
    state.apps = Array.isArray(data.apps) ? data.apps : [];
    state.categories = Array.isArray(data.categories) ? data.categories : [];
    render();
  } catch (err) {
    $('lifeStatus').textContent = err.message || 'Life directory could not be read right now.';
    $('lifeGrid').replaceChildren();
  }
}

function resetFilters(focusSearch) {
  state.category = ''; state.readiness = 'all'; state.q = '';
  $('lifeSearch').value = ''; $('lifeReadiness').value = 'all';
  render();
  if (focusSearch) $('lifeSearch').focus();
}

function wireRovingGroup(container, selector) {
  container?.addEventListener('keydown', (e) => {
    const items = [...container.querySelectorAll(selector)];
    const idx = items.indexOf(e.target.closest(selector));
    if (idx < 0 || !items.length) return;
    let next = -1;
    if (e.key === 'ArrowRight') next = (idx + 1) % items.length;
    else if (e.key === 'ArrowLeft') next = (idx - 1 + items.length) % items.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = items.length - 1;
    if (next < 0) return;
    e.preventDefault();
    items[next].focus();
  });
}

$('lifeSearch').addEventListener('input', (e) => { state.q = e.target.value.trim(); render(); });
$('lifeSearch').addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (!state.q && !state.category && state.readiness === 'all') return;
  e.preventDefault();
  resetFilters(false);
});
$('lifeReadiness').addEventListener('change', (e) => { state.readiness = e.target.value || 'all'; render(); });
$('lifeClearBtn').addEventListener('click', () => resetFilters(true));
wireRovingGroup($('lifeCategoryChips'), '.life-chip');
wireRovingGroup($('lifeSummaryStrip'), '.life-stat');
boot();
