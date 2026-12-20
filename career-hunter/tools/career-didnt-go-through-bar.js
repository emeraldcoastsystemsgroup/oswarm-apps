(function (root) {
  'use strict';

  const API = '/api/career-hunter';
  const ACTIONS = [
    ['', 'All next steps'],
    ['go-on', 'Go on'],
    ['approve-again', 'Approve again'],
    ['open', 'Open the job'],
    ['none', 'Closed or none'],
  ];

  function ensureStyles() {
    if (typeof document === 'undefined' || document.getElementById('dgBarStyle')) return;
    const style = document.createElement('style');
    style.id = 'dgBarStyle';
    style.textContent = '.dg-toolbar{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:0 0 12px;padding:12px 14px;border:1px solid var(--ds-edge,var(--line));border-radius:12px;background:var(--ds-surface,var(--panel))}'
      + '.dg-toolbar input[type="search"]{flex:1 1 200px;min-width:0;min-height:44px;padding:8px 12px;border:1px solid var(--ds-line-control,var(--line));border-radius:10px;background:var(--ds-surface-2,transparent);color:inherit;font:inherit}'
      + '.dg-toolbar select{min-height:44px;max-width:100%;padding:6px 10px;border:1px solid var(--ds-line-control,var(--line));border-radius:10px;background:var(--ds-surface-2,transparent);color:inherit;font:inherit}'
      + '.dg-toolbar .btn,.dg-toolbar a.btn{display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:8px 12px;border-radius:10px;text-decoration:none;white-space:nowrap}'
      + '.dg-toolbar .dg-cap-btn[aria-pressed="true"]{border-color:var(--ds-warn-ink,var(--status-warning,#d97706));background:color-mix(in srgb,var(--ds-warn-ink,var(--status-warning,#d97706)) 16%,var(--ds-surface,var(--panel)));color:var(--ds-warn-ink,var(--status-warning,#d97706));font-weight:700}'
      + '@media(max-width:600px){.dg-toolbar{padding:10px}.dg-toolbar input[type="search"],.dg-toolbar select{width:100%;font-size:16px}}';
    (document.head || document.documentElement).append(style);
  }

  function makeEl(tag, attrs, text) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) node.setAttribute(k, v);
    if (text != null) node.textContent = text;
    return node;
  }

  function buildExportUrl(format, state) {
    const qs = new URLSearchParams({ format: format === 'json' ? 'json' : 'csv' });
    if (state.q) qs.set('q', state.q);
    if (state.action) qs.set('action', state.action);
    if (state.captcha) qs.set('captcha', '1');
    return `${API}/didnt-go-through/export?${qs.toString()}`;
  }

  function matches(item, state, isCaptcha) {
    if (state.action && String(item?.action || '') !== state.action) return false;
    if (state.captcha && !isCaptcha(item)) return false;
    if (!state.q) return true;
    const hay = [item?.title, item?.company, item?.site, item?.host, item?.req, item?.what, item?.next, item?.from]
      .filter(Boolean).join(' ').toLowerCase();
    return hay.includes(state.q.toLowerCase());
  }

  function isFiltered(state) {
    return Boolean(state.q || state.action || state.captcha);
  }

  function create(onChange) {
    ensureStyles();
    const state = { q: '', action: '', captcha: false };
    const bar = makeEl('section', { class: 'dg-toolbar', id: 'dgToolbar', 'aria-label': 'Filter and export failed applications' });
    const search = makeEl('input', { type: 'search', id: 'dgFilterQ', placeholder: 'Filter by role, company, site, or reason…', 'aria-label': 'Filter failed applications' });
    const select = makeEl('select', { id: 'dgFilterAction', 'aria-label': 'Filter by next step' });
    for (const [val, label] of ACTIONS) select.append(makeEl('option', { value: val }, label));
    const capBtn = makeEl('button', { type: 'button', class: 'btn dg-cap-btn', id: 'dgFilterCaptcha', 'aria-pressed': 'false' }, 'Blocked by CAPTCHA (0)');
    const clearBtn = makeEl('button', { type: 'button', class: 'btn', id: 'dgFilterClear' }, 'Clear');
    const csvLink = makeEl('a', { class: 'btn', id: 'dgExportCsv', href: buildExportUrl('csv', state) }, 'Download CSV');
    const jsonLink = makeEl('a', { class: 'btn', id: 'dgExportJson', href: buildExportUrl('json', state) }, 'Download JSON');
    bar.append(search, select, capBtn, clearBtn, csvLink, jsonLink);

    function syncLinks() {
      csvLink.setAttribute('href', buildExportUrl('csv', state));
      jsonLink.setAttribute('href', buildExportUrl('json', state));
    }
    search.addEventListener('input', () => { state.q = search.value.trim(); syncLinks(); onChange(); });
    select.addEventListener('change', () => { state.action = select.value; syncLinks(); onChange(); });
    capBtn.addEventListener('click', () => {
      state.captcha = !state.captcha;
      capBtn.setAttribute('aria-pressed', state.captcha ? 'true' : 'false');
      syncLinks();
      onChange();
    });
    clearBtn.addEventListener('click', () => {
      state.q = ''; state.action = ''; state.captcha = false;
      search.value = ''; select.value = ''; capBtn.setAttribute('aria-pressed', 'false');
      syncLinks(); onChange();
    });
    return {
      el: bar,
      state,
      isFiltered: () => isFiltered(state),
      updateCounts(items, isCaptcha) {
        const capCount = (items || []).filter((it) => !it.sessionArchived && !it.sessionSubmitted && isCaptcha(it)).length;
        capBtn.textContent = `Blocked by CAPTCHA (${capCount})`;
        syncLinks();
      },
    };
  }

  root.CareerDidntGoThroughBar = { create, matches, buildExportUrl, isFiltered };
})(typeof window !== 'undefined' ? window : globalThis);
