'use strict';
{
  const root = typeof window !== 'undefined' ? window : globalThis;
  const STYLE_ID = 'ipQueueExportStyles';

  function ensureStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = [
      '#rows tbody tr[hidden] { display: none !important; }',
      '.ip-export-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin: 10px 0; padding: 10px 12px; border: 1px solid var(--border-color, #2a3644); border-radius: 10px; background: var(--bg-card, #151b23); }',
      '.ip-export-summary { width: 100%; font-size: 12.5px; color: var(--text-secondary, #8fa1b3); margin: 0; }',
      '.ip-export-search { flex: 1 1 200px; min-width: 150px; min-height: 44px; padding: 7px 10px; border-radius: 8px; border: 1px solid var(--border-color, #2a3644); background: var(--bg-primary, #0f141a); color: inherit; font: inherit; box-sizing: border-box; }',
      '.ip-export-link, .ip-clear-btn { display: inline-flex; align-items: center; justify-content: center; min-height: 44px; padding: 7px 12px; border-radius: 8px; border: 1px solid var(--border-color, #2a3644); background: transparent; color: inherit; text-decoration: none; font-size: 13px; font-weight: 500; box-sizing: border-box; white-space: nowrap; cursor: pointer; }',
      '.ip-export-link:hover, .ip-clear-btn:hover { border-color: var(--accent-primary, #4da3ff); }',
      '.ip-export-link:focus-visible, .ip-clear-btn:focus-visible, .ip-export-search:focus-visible { outline: 2px solid var(--accent-primary, #4da3ff); outline-offset: 2px; }',
      '.ip-filtered-empty { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin: 8px 0 0; padding: 12px; border: 1px dashed var(--border-color, #2a3644); border-radius: 10px; color: var(--text-secondary, #8fa1b3); }',
      '.ip-filtered-empty[hidden], .ip-clear-btn[hidden] { display: none !important; }',
      '@media (max-width: 640px) { .ip-export-search, .ip-export-link, .ip-clear-btn { min-height: 44px; font-size: 16px; width: 100%; flex: 1 1 100%; } }',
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

  function exportHref(ext, filter, query) {
    const params = new URLSearchParams();
    if (filter && filter !== 'all') params.set('filter', filter);
    if (query) params.set('q', query);
    const qs = params.toString();
    return qs ? `/api/intelligent-processing/queue/export.${ext}?${qs}` : `/api/intelligent-processing/queue/export.${ext}`;
  }

  function clearFilters(ctx) {
    ctx.search.value = '';
    const filterSel = document.getElementById('filter');
    if (filterSel && filterSel.value !== 'open') {
      filterSel.value = 'open';
      filterSel.dispatchEvent(new Event('change'));
    } else {
      applyFilter(ctx);
    }
    if (typeof ctx.search.focus === 'function') ctx.search.focus();
  }

  function applyFilter(ctx) {
    const query = (ctx.search.value || '').trim();
    const needle = query.toLowerCase();
    const tbody = document.querySelector('#rows tbody');
    const trs = tbody ? Array.from(tbody.querySelectorAll('tr')) : [];
    let visible = 0;
    for (const tr of trs) {
      const keep = !needle || (tr.textContent || '').toLowerCase().includes(needle);
      tr.hidden = !keep;
      if (keep) visible += 1;
    }
    const totalAlerts = ctx.alerts.length;
    const attention = ctx.alerts.filter((a) => a.status === 'awaiting_approval' || a.status === 'blocked' || a.status === 'failed').length;
    const head = visible === totalAlerts
      ? `${totalAlerts} grouped ${totalAlerts === 1 ? 'alert' : 'alerts'}`
      : `Showing ${visible} of ${totalAlerts} grouped alerts`;
    ctx.summary.textContent = `${head} · ${ctx.ticketCount} total ${ctx.ticketCount === 1 ? 'ticket' : 'tickets'} · ${attention} needing attention`;
    ctx.csvLink.setAttribute('href', exportHref('csv', ctx.filter, query));
    ctx.jsonLink.setAttribute('href', exportHref('json', ctx.filter, query));
    ctx.mdLink.setAttribute('href', exportHref('md', ctx.filter, query));
    const active = Boolean(query || (ctx.filter && ctx.filter !== 'open'));
    ctx.clearBtn.hidden = !active;
    ctx.emptyBox.hidden = !(totalAlerts > 0 && visible === 0);
  }

  function buildExportControls() {
    const bar = makeEl('div', { id: 'ipQueueExportBar', class: 'ip-export-bar' });
    const summary = makeEl('div', { id: 'ipQueueSummary', class: 'ip-export-summary', role: 'status' }, '');
    const search = makeEl('input', {
      id: 'ipQueueSearch',
      type: 'search',
      class: 'ip-export-search',
      placeholder: 'Filter alerts by title or status…',
      'aria-label': 'Filter alerts',
    });
    const clearBtn = makeEl('button', { id: 'ipClearFilters', type: 'button', class: 'ip-clear-btn', hidden: '' }, 'Clear filters');
    const csvLink = makeEl('a', {
      id: 'ipExportCsv', class: 'ip-export-link',
      href: '/api/intelligent-processing/queue/export.csv', download: 'intelligent-processing-queue.csv',
    }, 'Export queue CSV');
    const jsonLink = makeEl('a', {
      id: 'ipExportJson', class: 'ip-export-link',
      href: '/api/intelligent-processing/queue/export.json', download: 'intelligent-processing-queue.json',
    }, 'Export queue JSON');
    const mdLink = makeEl('a', {
      id: 'ipExportMd', class: 'ip-export-link',
      href: '/api/intelligent-processing/queue/export.md', download: 'intelligent-processing-queue.md',
    }, 'Export queue MD');
    const emptyBox = makeEl('div', { id: 'ipFilteredEmpty', class: 'ip-filtered-empty', hidden: '' });
    const emptyText = makeEl('span', {}, 'No alerts match your current search filter.');
    const emptyClear = makeEl('button', { id: 'ipClearEmpty', type: 'button', class: 'ip-clear-btn' }, 'Clear filters');
    emptyBox.append(emptyText, emptyClear);
    bar.append(summary, search, clearBtn, csvLink, jsonLink, mdLink);
    return { bar, summary, search, clearBtn, csvLink, jsonLink, mdLink, emptyBox, emptyClear };
  }

  function sync(mountNode, payload) {
    if (!mountNode || typeof document.createElement !== 'function') return;
    ensureStyles();
    let ctx = mountNode._ipQueueExportState;
    if (!ctx) {
      const ui = buildExportControls();
      mountNode.replaceChildren(ui.bar, ui.emptyBox);
      ctx = { ...ui, alerts: [], ticketCount: 0, filter: 'open' };
      ui.search.addEventListener('input', () => applyFilter(ctx));
      ui.search.addEventListener('keydown', (ev) => {
        if (ev.key === 'Escape' && ui.search.value) {
          ev.preventDefault();
          ui.search.value = '';
          applyFilter(ctx);
          if (typeof ui.search.focus === 'function') ui.search.focus();
        }
      });
      ui.clearBtn.addEventListener('click', () => clearFilters(ctx));
      ui.emptyClear.addEventListener('click', () => clearFilters(ctx));
      mountNode._ipQueueExportState = ctx;
    }
    ctx.alerts = Array.isArray(payload && payload.alerts) ? payload.alerts : [];
    ctx.ticketCount = Number(payload && payload.ticketCount) || 0;
    ctx.filter = String((payload && payload.filter) || 'open');
    applyFilter(ctx);
  }

  root.IntelligentProcessingExport = { sync, exportHref };
}
