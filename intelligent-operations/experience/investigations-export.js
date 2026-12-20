'use strict';
{
  const root = typeof window !== 'undefined' ? window : globalThis;
  const STYLE_ID = 'opsInvExportStyles';

  function ensureStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = [
      '.ops-inv-export-bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; margin: 8px 0 10px; padding: 10px 12px; border: 1px solid var(--border, var(--border-color, #2a3644)); border-radius: 10px; background: var(--surface, var(--bg-card, rgba(255,255,255,0.03))); }',
      '.ops-inv-export-summary { font-size: 12.5px; color: var(--muted, var(--text-secondary, #94a3b8)); margin: 0; }',
      '.ops-inv-export-actions { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }',
      '.ops-inv-export-link, .ops-inv-clear-btn { display: inline-flex; align-items: center; justify-content: center; min-height: 44px; padding: 6px 12px; border-radius: 8px; border: 1px solid var(--border, var(--border-color, #2a3644)); background: transparent; color: inherit; text-decoration: none; font-size: 13px; font-weight: 500; box-sizing: border-box; white-space: nowrap; cursor: pointer; }',
      '.ops-inv-export-link:hover, .ops-inv-clear-btn:hover { border-color: var(--accent, var(--accent-primary, #4da3ff)); }',
      '.ops-inv-export-link:focus-visible, .ops-inv-clear-btn:focus-visible { outline: 2px solid var(--accent, var(--accent-primary, #4da3ff)); outline-offset: 2px; }',
      '.ops-inv-empty-filter { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin: 0 0 10px; padding: 10px 12px; border: 1px dashed var(--border, var(--border-color, #2a3644)); border-radius: 10px; font-size: 13px; color: var(--muted, var(--text-secondary, #94a3b8)); }',
      '.ops-inv-empty-filter[hidden], .ops-inv-clear-btn[hidden] { display: none !important; }',
      '@media (max-width: 640px) { .ops-inv-export-actions { width: 100%; } .ops-inv-export-link, .ops-inv-clear-btn { min-height: 44px; font-size: 16px; width: 100%; flex: 1 1 100%; } }',
      '@media (prefers-reduced-motion: reduce) { .ops-inv-export-link, .ops-inv-clear-btn { transition: none !important; } }',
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

  function buildExportHref(ext, state, severity, query) {
    const params = new URLSearchParams();
    if (state) params.set('state', state);
    if (severity) params.set('severity', severity);
    if (query) params.set('q', query);
    const qs = params.toString();
    return qs ? `/api/intelligent-operations/investigations/export.${ext}?${qs}` : `/api/intelligent-operations/investigations/export.${ext}`;
  }

  function describeScope(state, severity, query) {
    const bits = [];
    if (state) bits.push('state: ' + state.replace(/_/g, ' '));
    if (severity) bits.push('severity: ' + severity);
    if (query) bits.push('search: "' + query.slice(0, 40) + '"');
    return bits.length
      ? 'Export filtered investigations (' + bits.join(' · ') + ')'
      : 'Export all saved investigations (CSV, JSON, or Markdown)';
  }

  function syncEmptyNotice(ctx, active) {
    const list = document.getElementById('rca-list');
    const hasRows = Boolean(list && list.querySelector('.rca-catalogue-row'));
    const hasEmptyText = Boolean(list && /No incident records match/.test(list.textContent || ''));
    ctx.emptyFilter.hidden = !(active && !hasRows && hasEmptyText);
  }

  function syncBar(ctx) {
    const state = ctx.stateEl ? String(ctx.stateEl.value || '').trim() : '';
    const severity = ctx.severityEl ? String(ctx.severityEl.value || '').trim() : '';
    const query = ctx.searchEl ? String(ctx.searchEl.value || '').trim() : '';
    const active = Boolean(state || severity || query);
    ctx.summary.textContent = describeScope(state, severity, query);
    ctx.csvLink.setAttribute('href', buildExportHref('csv', state, severity, query));
    ctx.jsonLink.setAttribute('href', buildExportHref('json', state, severity, query));
    ctx.mdLink.setAttribute('href', buildExportHref('md', state, severity, query));
    ctx.clearBtn.hidden = !active;
    syncEmptyNotice(ctx, active);
  }

  function clearFilters(ctx) {
    if (ctx.stateEl && ctx.stateEl.value !== '') {
      ctx.stateEl.value = '';
      ctx.stateEl.dispatchEvent(new Event('change'));
    }
    if (ctx.severityEl && ctx.severityEl.value !== '') {
      ctx.severityEl.value = '';
      ctx.severityEl.dispatchEvent(new Event('change'));
    }
    if (ctx.searchEl && ctx.searchEl.value !== '') {
      ctx.searchEl.value = '';
      ctx.searchEl.dispatchEvent(new Event('input'));
    }
    syncBar(ctx);
    if (ctx.searchEl && typeof ctx.searchEl.focus === 'function') ctx.searchEl.focus();
  }

  function handleEscape(ctx, ev) {
    if (ev.key !== 'Escape') return;
    const detail = document.getElementById('rca-detail');
    if (detail && detail.classList.contains('open')) {
      const done = detail.querySelector('.rca-done');
      if (done) {
        ev.preventDefault();
        done.click();
        const target = document.querySelector('#rca-list .rca-catalogue-row[aria-pressed="true"]')
          || document.querySelector('#rca-list .rca-catalogue-row')
          || ctx.searchEl;
        if (target && typeof target.focus === 'function') target.focus();
      }
      return;
    }
    if (ctx.searchEl && document.activeElement === ctx.searchEl && ctx.searchEl.value) {
      ev.preventDefault();
      ctx.searchEl.value = '';
      ctx.searchEl.dispatchEvent(new Event('input'));
      ctx.searchEl.focus();
    }
  }

  function buildBarElements() {
    const bar = makeEl('div', { id: 'opsInvExportBar', class: 'ops-inv-export-bar' });
    const summary = makeEl('p', { id: 'opsInvExportSummary', class: 'ops-inv-export-summary', role: 'status' }, '');
    const actions = makeEl('div', { class: 'ops-inv-export-actions' });
    const clearBtn = makeEl('button', { id: 'opsClearInvFilters', type: 'button', class: 'ops-inv-clear-btn', hidden: '' }, 'Clear filters');
    const csvLink = makeEl('a', {
      id: 'opsExportInvCsv', class: 'ops-inv-export-link',
      href: '/api/intelligent-operations/investigations/export.csv', download: 'intelligent-operations-investigations.csv',
    }, 'Export investigations CSV');
    const jsonLink = makeEl('a', {
      id: 'opsExportInvJson', class: 'ops-inv-export-link',
      href: '/api/intelligent-operations/investigations/export.json', download: 'intelligent-operations-investigations.json',
    }, 'Export investigations JSON');
    const mdLink = makeEl('a', {
      id: 'opsExportInvMd', class: 'ops-inv-export-link',
      href: '/api/intelligent-operations/investigations/export.md', download: 'intelligent-operations-investigations.md',
    }, 'Export investigations MD');
    actions.append(clearBtn, csvLink, jsonLink, mdLink);
    bar.append(summary, actions);
    const emptyFilter = makeEl('div', { id: 'opsInvEmptyFilter', class: 'ops-inv-empty-filter', hidden: '' });
    const emptyText = makeEl('span', {}, 'No investigations match the current filters.');
    const emptyClear = makeEl('button', { id: 'opsClearInvEmpty', type: 'button', class: 'ops-inv-clear-btn' }, 'Clear filters');
    emptyFilter.append(emptyText, emptyClear);
    return { bar, summary, clearBtn, csvLink, jsonLink, mdLink, emptyFilter, emptyClear };
  }

  function mount() {
    const mountNode = document.getElementById('rca-export-mount');
    if (!mountNode || typeof document.createElement !== 'function') return null;
    ensureStyles();
    if (mountNode._opsInvExportState) {
      syncBar(mountNode._opsInvExportState);
      return mountNode._opsInvExportState;
    }
    const ui = buildBarElements();
    mountNode.replaceChildren(ui.bar, ui.emptyFilter);
    const ctx = {
      ...ui,
      searchEl: document.getElementById('rca-search'),
      stateEl: document.getElementById('rca-state'),
      severityEl: document.getElementById('rca-severity'),
    };
    const update = () => syncBar(ctx);
    if (ctx.searchEl) ctx.searchEl.addEventListener('input', update);
    if (ctx.stateEl) ctx.stateEl.addEventListener('change', update);
    if (ctx.severityEl) ctx.severityEl.addEventListener('change', update);
    ui.clearBtn.addEventListener('click', () => clearFilters(ctx));
    ui.emptyClear.addEventListener('click', () => clearFilters(ctx));
    document.addEventListener('keydown', (ev) => handleEscape(ctx, ev));
    const list = document.getElementById('rca-list');
    if (list && typeof MutationObserver === 'function') {
      new MutationObserver(() => syncBar(ctx)).observe(list, { childList: true, subtree: true });
    }
    mountNode._opsInvExportState = ctx;
    syncBar(ctx);
    return ctx;
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
    else mount();
  }

  root.OperationsInvestigationsExport = { mount, buildExportHref };
}
