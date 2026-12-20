/**
 * -----------------------------------------------------------------------------
 * @module portrait-gallery-tools
 */
(function () {
  'use strict';

  const uiState = {
    q: '',
    mode: '',
    status: '',
    sort: 'newest',
    api: '/api/portrait-studio',
    rows: [],
    grid: null,
  };

  /** Build native CSV/JSON gallery export href matching active filters. */
  function buildExportHref(kind) {
    const params = new URLSearchParams();
    if (uiState.mode) params.set('mode', uiState.mode);
    if (uiState.status) params.set('status', uiState.status);
    if (uiState.sort && uiState.sort !== 'newest') params.set('sort', uiState.sort);
    if (uiState.q.trim()) params.set('q', uiState.q.trim());
    const qs = params.toString();
    return `${uiState.api}/gallery/export.${kind}${qs ? `?${qs}` : ''}`;
  }

  /** Build the native export links group. */
  function buildExportLinks() {
    const actions = document.createElement('div');
    actions.className = 'gal-export-actions';
    const csv = document.createElement('a');
    csv.id = 'galleryExportCsv';
    csv.className = 'gal-tool-btn';
    csv.textContent = 'Export CSV';
    const json = document.createElement('a');
    json.id = 'galleryExportJson';
    json.className = 'gal-tool-btn';
    json.textContent = 'Export JSON';
    actions.append(csv, json);
    return actions;
  }

  /** Build a labeled filter select with option pairs. */
  function buildSelect(id, ariaLabel, pairs, onChange) {
    const sel = document.createElement('select');
    sel.id = id;
    sel.setAttribute('aria-label', ariaLabel);
    for (const [val, label] of pairs) {
      const opt = document.createElement('option');
      opt.value = val;
      opt.textContent = label;
      sel.appendChild(opt);
    }
    sel.onchange = () => onChange(sel.value);
    return sel;
  }

  /** Build the gallery filter and export bar once inside #gallery above #galleryGrid. */
  function ensureToolbar() {
    const gallery = document.getElementById('gallery');
    const grid = document.getElementById('galleryGrid');
    if (!gallery || !grid) return null;
    let wrap = document.getElementById('galleryToolsWrap');
    if (wrap) return wrap;
    wrap = document.createElement('div');
    wrap.id = 'galleryToolsWrap';
    wrap.className = 'gal-tools';
    const bar = document.createElement('div');
    bar.id = 'galleryToolsBar';
    bar.className = 'gal-tools-row';

    const search = document.createElement('input');
    search.id = 'gallerySearch';
    search.type = 'search';
    search.placeholder = 'Filter by title, style, or model…';
    search.setAttribute('aria-label', 'Filter your portraits');
    search.oninput = () => { uiState.q = search.value; applyFilters(); };
    search.onkeydown = (e) => { if (e.key === 'Escape' && search.value) { search.value = ''; uiState.q = ''; applyFilters(); } };

    const modeSel = buildSelect('galleryModeFilter', 'Filter portraits by mode',
      [['', 'All modes'], ['professional', 'Professional'], ['character', 'Character'], ['group', 'Group']],
      (v) => { uiState.mode = v; applyFilters(); });
    const statusSel = buildSelect('galleryStatusFilter', 'Filter portraits by status',
      [['', 'All statuses'], ['done', 'Ready'], ['failed', 'Failed']],
      (v) => { uiState.status = v; applyFilters(); });
    const sortSel = buildSelect('gallerySort', 'Sort portraits',
      [['newest', 'Newest first'], ['oldest', 'Oldest first'], ['title', 'Title A–Z'], ['cost_desc', 'Highest cost']],
      (v) => { uiState.sort = v; applyFilters(); });

    const clearBtn = document.createElement('button');
    clearBtn.id = 'galleryClearFilter';
    clearBtn.type = 'button';
    clearBtn.className = 'gal-tool-btn';
    clearBtn.textContent = 'Clear';
    clearBtn.hidden = true;
    clearBtn.onclick = () => {
      uiState.q = ''; uiState.mode = ''; uiState.status = ''; uiState.sort = 'newest';
      search.value = ''; modeSel.value = ''; statusSel.value = ''; sortSel.value = 'newest';
      applyFilters();
    };

    bar.append(search, modeSel, statusSel, sortSel, clearBtn, buildExportLinks());
    const chips = document.createElement('div');
    chips.id = 'gallerySummaryChips';
    chips.className = 'gal-chips';
    chips.setAttribute('aria-label', 'Portrait gallery metrics');
    const summary = document.createElement('p');
    summary.id = 'gallerySummary';
    summary.className = 'gal-summary';
    summary.setAttribute('role', 'status');
    summary.setAttribute('aria-live', 'polite');
    const noMatch = document.createElement('div');
    noMatch.id = 'galleryNoMatch';
    noMatch.className = 'empty';
    noMatch.hidden = true;
    noMatch.textContent = 'No portraits match this filter.';
    wrap.append(bar, chips, summary, noMatch);
    gallery.insertBefore(wrap, grid);
    return wrap;
  }

  function renderGalleryChips(visible, total, doneCount, failedCount, modeCount) {
    const chips = document.getElementById('gallerySummaryChips');
    if (!chips) return;
    chips.textContent = '';
    for (const text of [`${visible}/${total} shown`, `${doneCount} ready`, `${failedCount} failed`, `${modeCount} modes`]) {
      const chip = document.createElement('span');
      chip.className = 'gal-chip';
      chip.textContent = text;
      chips.appendChild(chip);
    }
  }

  /** Apply active search, mode, and status filters to rendered #galleryGrid items and export links. */
  function applyFilters() {
    const wrap = ensureToolbar();
    if (!wrap) return;
    const total = uiState.rows.length;
    wrap.hidden = total === 0;
    const csv = document.getElementById('galleryExportCsv');
    const json = document.getElementById('galleryExportJson');
    if (csv) csv.href = buildExportHref('csv');
    if (json) json.href = buildExportHref('json');
    const clearBtn = document.getElementById('galleryClearFilter');
    const hasFilter = Boolean(uiState.q.trim() || uiState.mode || uiState.status || uiState.sort !== 'newest');
    if (clearBtn) clearBtn.hidden = !hasFilter;
    if (!total || !uiState.grid) return;

    const q = uiState.q.trim().toLowerCase();
    const cards = Array.prototype.slice.call(uiState.grid.querySelectorAll('.g-item'));
    cards.sort((a, b) => {
      if (uiState.sort === 'oldest') return String(a.dataset.portraitCreated || '').localeCompare(String(b.dataset.portraitCreated || ''));
      if (uiState.sort === 'title') return String(a.dataset.portraitTitle || '').localeCompare(String(b.dataset.portraitTitle || ''));
      if (uiState.sort === 'cost_desc') {
        const ac = a.dataset.portraitCost ? Number(a.dataset.portraitCost) : -1;
        const bc = b.dataset.portraitCost ? Number(b.dataset.portraitCost) : -1;
        return (Number.isFinite(bc) ? bc : -1) - (Number.isFinite(ac) ? ac : -1);
      }
      return String(b.dataset.portraitCreated || '').localeCompare(String(a.dataset.portraitCreated || ''));
    });
    for (const card of cards) uiState.grid.appendChild(card);
    let visible = 0;
    let doneCount = 0;
    let failedCount = 0;
    const activeModes = new Set();
    for (const card of cards) {
      const m = String(card.dataset.portraitMode || '').toLowerCase();
      const s = String(card.dataset.portraitStatus || '').toLowerCase();
      const hay = String(card.dataset.portraitSearch || '').toLowerCase();
      const match = (!uiState.mode || m === uiState.mode)
        && (!uiState.status || s === uiState.status)
        && (!q || hay.includes(q));
      card.hidden = !match;
      if (match) {
        visible += 1;
        if (m) activeModes.add(m);
        if (s === 'done') doneCount += 1;
        else if (s === 'failed') failedCount += 1;
      }
    }
    renderGalleryChips(visible, total, doneCount, failedCount, activeModes.size);
    const summary = document.getElementById('gallerySummary');
    if (summary) {
      const head = visible === total ? `${total} ${total === 1 ? 'portrait' : 'portraits'}` : `Showing ${visible} of ${total} portraits`;
      const parts = [head];
      if (doneCount) parts.push(`${doneCount} ready`);
      if (failedCount) parts.push(`${failedCount} failed`);
      summary.textContent = parts.join(' · ');
    }
    const noMatch = document.getElementById('galleryNoMatch');
    if (noMatch) noMatch.hidden = visible > 0;
  }

  /** Synchronize gallery tools after refreshGallery renders #galleryGrid. */
  function sync(opts) {
    uiState.api = (opts && opts.api) || '/api/portrait-studio';
    uiState.rows = Array.isArray(opts && opts.rows) ? opts.rows : [];
    uiState.grid = (opts && opts.grid) || document.getElementById('galleryGrid');
    applyFilters();
  }

  window.PortraitGalleryTools = { sync };
})();
