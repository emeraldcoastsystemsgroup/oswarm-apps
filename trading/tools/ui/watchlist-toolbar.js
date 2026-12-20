'use strict';

(function initWatchlistToolbar(globalScope) {
  /** Detect restricted audience modes (e.g. ?audience=family or ?audience=guest) where owner export links stay hidden. */
  function isAudienceRestricted(searchStr) {
    const raw = typeof searchStr === 'string'
      ? searchStr
      : (typeof window !== 'undefined' && window.location ? window.location.search : '');
    const params = new URLSearchParams(raw);
    const audience = String(params.get('audience') || '').trim().toLowerCase();
    return audience === 'family' || audience === 'guest';
  }

  /** Build the native GET attachment download URL for CSV or JSON watchlist export. */
  function buildExportUrl(format, state) {
    const params = new URLSearchParams();
    params.set('format', format === 'json' ? 'json' : 'csv');
    if (state && state.q) params.set('q', String(state.q).trim());
    if (state && state.hasNote && state.hasNote !== 'all') params.set('hasNote', state.hasNote);
    if (state && state.sort && state.sort !== 'added_desc') params.set('sort', state.sort);
    return '/api/trading/watchlist/export?' + params.toString();
  }

  /** Filter and sort watchlist item metadata cleanly without mutating input rows. */
  function filterItems(items, state) {
    const q = String((state && state.q) || '').trim().toLowerCase();
    const hasNote = (state && state.hasNote) || 'all';
    const sort = (state && state.sort) || 'added_desc';
    const matched = (Array.isArray(items) ? items : []).filter((item) => {
      const has = Boolean(item && item.note && String(item.note).trim());
      if (hasNote === 'with' && !has) return false;
      if (hasNote === 'without' && has) return false;
      if (!q) return true;
      return String(item.symbol || '').toLowerCase().includes(q) || String(item.note || '').toLowerCase().includes(q);
    });
    return matched.slice().sort((a, b) => {
      const sa = String(a.symbol || ''), sb = String(b.symbol || '');
      const ta = a.addedAt ? Date.parse(a.addedAt) : 0, tb = b.addedAt ? Date.parse(b.addedAt) : 0;
      if (sort === 'symbol_asc') return sa.localeCompare(sb);
      if (sort === 'symbol_desc') return sb.localeCompare(sa);
      if (sort === 'added_asc') return (ta - tb) || sa.localeCompare(sb);
      return (tb - ta) || sa.localeCompare(sb);
    });
  }

  /** Summarize total, matched, and annotated watchlist counts in plain text. */
  function formatSummary(totalCount, matchedCount, withNotesCount) {
    const noun = totalCount === 1 ? 'symbol' : 'symbols';
    const notes = withNotesCount + ' with ' + (withNotesCount === 1 ? 'note' : 'notes');
    if (matchedCount === totalCount) return totalCount + ' ' + noun + ' · ' + notes;
    return matchedCount + ' of ' + totalCount + ' ' + noun + ' shown · ' + notes;
  }

  /** Create a DOM node with attributes and optional textContent using safe DOM APIs. */
  function domEl(doc, tag, attrs, text) {
    const node = doc.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) node.setAttribute(k, v);
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  /** Build a <select> element from [value, label] option pairs. */
  function buildSelect(doc, cls, ariaLabel, options) {
    const sel = domEl(doc, 'select', { class: cls, 'aria-label': ariaLabel });
    for (const [val, label] of options) {
      sel.append(domEl(doc, 'option', { value: val }, label));
    }
    return sel;
  }

  /** Build the DOM-only toolbar elements and return references to interactive controls. */
  function createToolbarElements(doc, restricted) {
    const bar = domEl(doc, 'div', { class: 'wl-toolbar', 'data-wl-toolbar': '1', role: 'region', 'aria-label': 'Watchlist filter and export' });
    const summary = domEl(doc, 'p', { class: 'sub wl-summary', role: 'status', 'aria-live': 'polite' }, '');
    const search = domEl(doc, 'input', { type: 'search', class: 'wl-filter-q', maxlength: '64', placeholder: 'Filter symbols or notes', 'aria-label': 'Filter watchlist symbols and notes' });
    const noteSel = buildSelect(doc, 'wl-filter-note', 'Filter watchlist by notes', [['all', 'All items'], ['with', 'With notes'], ['without', 'Without notes']]);
    const sortSel = buildSelect(doc, 'wl-filter-sort', 'Sort watchlist', [['added_desc', 'Newest first'], ['added_asc', 'Oldest first'], ['symbol_asc', 'Symbol A–Z'], ['symbol_desc', 'Symbol Z–A']]);
    bar.append(summary, search, noteSel, sortSel);
    let csvLink = null, jsonLink = null;
    if (!restricted) {
      csvLink = domEl(doc, 'a', { class: 'btn ghost sm wl-export-csv', href: buildExportUrl('csv', {}), download: 'intelligent-trades-watchlist.csv' }, 'Export CSV');
      jsonLink = domEl(doc, 'a', { class: 'btn ghost sm wl-export-json', href: buildExportUrl('json', {}), download: 'intelligent-trades-watchlist.json' }, 'Export JSON');
      bar.append(csvLink, jsonLink);
    }
    return { bar, summary, search, noteSel, sortSel, csvLink, jsonLink };
  }

  /** Apply current filter/sort state to the rendered table rows and empty-filter fallback. */
  function syncTableRows(host, items, state, controls) {
    const matched = filterItems(items, state);
    const withNotes = items.filter((it) => Boolean(it && it.note && String(it.note).trim())).length;
    controls.summary.textContent = formatSummary(items.length, matched.length, withNotes);
    if (controls.csvLink) controls.csvLink.setAttribute('href', buildExportUrl('csv', state));
    if (controls.jsonLink) controls.jsonLink.setAttribute('href', buildExportUrl('json', state));

    const tbody = host.querySelector('.wl-table tbody');
    if (!tbody) return;
    const rowsBySym = new Map();
    for (const tr of Array.from(tbody.querySelectorAll('tr'))) {
      const key = String((tr.querySelector('[data-sym]') && tr.querySelector('[data-sym]').getAttribute('data-sym')) || '').toUpperCase();
      if (key) rowsBySym.set(key, tr);
    }
    const order = new Map(matched.map((it, idx) => [String(it.symbol || '').toUpperCase(), idx]));
    for (const [sym, tr] of rowsBySym.entries()) tr.hidden = !order.has(sym);
    for (const item of matched) {
      const tr = rowsBySym.get(String(item.symbol || '').toUpperCase());
      if (tr) tbody.append(tr);
    }
    syncEmptyNotice(host, matched.length === 0 && items.length > 0, controls, state, items);
  }

  /** Show or remove a DOM-only empty-filter notice with a Reset filter button. */
  function syncEmptyNotice(host, isEmpty, controls, state, items) {
    const existing = host.querySelector('.wl-filter-empty');
    if (!isEmpty) { if (existing) existing.remove(); return; }
    if (existing) return;
    const doc = host.ownerDocument;
    const box = domEl(doc, 'div', { class: 'wl-filter-empty', style: 'display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-top:8px' });
    box.append(domEl(doc, 'span', { class: 'foot', style: 'margin:0' }, 'No watchlist symbols match the active filter.'));
    const resetBtn = domEl(doc, 'button', { type: 'button', class: 'btn ghost sm wl-filter-reset' }, 'Reset filter');
    resetBtn.addEventListener('click', () => {
      state.q = ''; state.hasNote = 'all'; state.sort = 'added_desc';
      controls.search.value = ''; controls.noteSel.value = 'all'; controls.sortSel.value = 'added_desc';
      syncTableRows(host, items, state, controls);
    });
    box.append(resetBtn);
    const body = host.querySelector('.wl-body');
    if (body) body.append(box);
  }

  /** Mount the DOM-only filter/summary/export toolbar into a painted watchlist host. */
  function mount(host, items, options) {
    if (!host || !host.ownerDocument) return;
    const list = Array.isArray(items) ? items : [];
    const old = host.querySelector('[data-wl-toolbar="1"]');
    if (old) old.remove();
    if (!list.length) return;
    const opts = options || {};
    const restricted = opts.audienceRestricted === true || isAudienceRestricted(opts.search);
    const controls = createToolbarElements(host.ownerDocument, restricted);
    const state = { q: '', hasNote: 'all', sort: 'added_desc' };
    const refresh = () => {
      state.q = controls.search.value.trim();
      state.hasNote = controls.noteSel.value;
      state.sort = controls.sortSel.value;
      syncTableRows(host, list, state, controls);
    };
    controls.search.addEventListener('input', refresh);
    controls.noteSel.addEventListener('change', refresh);
    controls.sortSel.addEventListener('change', refresh);
    const body = host.querySelector('.wl-body');
    if (body && body.parentNode === host) host.insertBefore(controls.bar, body);
    else host.append(controls.bar);
    syncTableRows(host, list, state, controls);
  }

  const api = { isAudienceRestricted, buildExportUrl, filterItems, formatSummary, mount };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (globalScope) globalScope.WatchlistToolbar = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
