'use strict';

(function initFuturesResearchSurface() {
  const byId = id => document.getElementById(id);
  const CLOSED_STATUSES = new Set(['done', 'completed', 'failed', 'cancelled']);
  const WAITING_STATUSES = new Set(['awaiting_approval', 'blocked']);
  const filterState = { q: '', root: '', status: 'all' };
  let lastData = null;

  function normalizeRoot(value) {
    return String(value || '').trim().toUpperCase().replace(/^\/+/, '');
  }

  function contractRoot(symbol) {
    const clean = normalizeRoot(symbol);
    const match = /^([A-Z]{1,4})[FGHJKMNQUVXZ]\d{1,4}$/.exec(clean);
    return match ? match[1] : clean;
  }

  function matchesStatusBucket(status, bucket) {
    const s = String(status || 'queued').trim().toLowerCase();
    if (bucket === 'all') return true;
    if (bucket === 'open') return !CLOSED_STATUSES.has(s);
    if (bucket === 'awaiting_review') return WAITING_STATUSES.has(s);
    if (bucket === 'running') return s === 'queued' || s === 'running';
    if (bucket === 'completed') return s === 'done' || s === 'completed';
    if (bucket === 'failed') return s === 'failed';
    return false;
  }

  function hasActiveFilter() {
    return Boolean(filterState.q || filterState.root || filterState.status !== 'all');
  }

  function syncExportLinks() {
    const base = new URLSearchParams();
    if (filterState.status && filterState.status !== 'all') base.set('status', filterState.status);
    if (filterState.q) base.set('q', filterState.q);
    for (const [id, fmt] of [['frExportCsv', 'csv'], ['frExportJson', 'json']]) {
      const link = byId(id);
      if (!link) continue;
      const params = new URLSearchParams(base);
      params.set('format', fmt);
      link.setAttribute('href', `/api/futures-research/export?${params.toString()}`);
    }
    const clearBtn = byId('frClearFiltersBtn');
    if (clearBtn) clearBtn.hidden = !hasActiveFilter();
  }

  function formatInstant(value) {
    if (!value) return 'Not recorded';
    const ms = typeof value === 'number' ? value : Date.parse(String(value));
    if (!Number.isFinite(ms)) return 'Not recorded';
    return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(ms));
  }

  async function safeJson(url) {
    try {
      const res = await fetch(url, { credentials: 'same-origin', headers: { Accept: 'application/json' } });
      if (!res.ok) return { ok: false, status: res.status, body: null };
      return { ok: true, status: res.status, body: await res.json() };
    } catch {
      return { ok: false, status: 0, body: null };
    }
  }

  function extractFuturesTickets(overviewBody, ticketsBody) {
    const raw = Array.isArray(ticketsBody?.tickets)
      ? ticketsBody.tickets
      : Array.isArray(ticketsBody) ? ticketsBody : (overviewBody?.queue || []);
    return raw.filter(t => t && (t.ticketType === 'futures-research' || t.kind === 'futures-research'));
  }

  function runMatchesFilter(run) {
    const roots = (run.markets || []).map(m => normalizeRoot(m.root)).filter(Boolean);
    if (filterState.root && !roots.includes(filterState.root)) return false;
    if (!filterState.q) return true;
    const proposal = run.review?.result?.nextStudy?.rationale || '';
    const hay = `${run.runId || ''} ${roots.join(' ')} ${run.status || ''} ${proposal}`.toLowerCase();
    return hay.includes(filterState.q.toLowerCase());
  }

  function textNodeEl(tag, text, className) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    el.textContent = text;
    return el;
  }

  function buildSortableTable(headers, rowCellsList) {
    const table = document.createElement('table');
    table.className = 'fr-table';
    table.dataset.sortable = 'true';
    const thead = document.createElement('thead');
    const headTr = document.createElement('tr');
    headers.forEach((label, idx) => {
      const th = document.createElement('th');
      th.setAttribute('aria-sort', 'none');
      const btn = textNodeEl('button', label, 'fr-sort-btn');
      btn.type = 'button';
      btn.dataset.col = String(idx);
      th.appendChild(btn);
      headTr.appendChild(th);
    });
    thead.appendChild(headTr);
    const tbody = document.createElement('tbody');
    for (const cells of rowCellsList) {
      const tr = document.createElement('tr');
      for (const cell of cells) {
        const td = document.createElement('td');
        td.dataset.label = cell.label;
        if (cell.code) td.appendChild(textNodeEl('code', cell.value));
        else td.textContent = cell.value;
        tr.appendChild(td);
      }
      tbody.appendChild(tr);
    }
    table.appendChild(thead);
    table.appendChild(tbody);
    wireSortableTable(table);
    return table;
  }

  function studyRowCells(run) {
    const roots = (run.markets || []).map(m => m.root).filter(Boolean).join(', ') || 'Unspecified';
    const gate = (run.markets || []).map(m => {
      const q = m.quality;
      if (!q) return `${m.root}: unassessed`;
      return `${m.root}: ${q.sampleStatus === 'insufficient' ? 'insufficient OOS sample' : `floor >=${q.minOosTradesPerWindow} trades`}`;
    }).join(' · ') || 'Unassessed';
    const proposal = run.review?.result?.nextStudy?.rationale || 'None staged (explicit adoption required)';
    return [
      { label: 'Run', value: run.runId || 'run', code: true },
      { label: 'Roots', value: roots },
      { label: 'Status', value: run.status || 'recorded' },
      { label: 'Sample gate', value: gate },
      { label: 'Proposal', value: proposal },
    ];
  }

  function renderStudiesSection(futuresRes) {
    const badge = byId('frStudiesStatus');
    const host = byId('frStudiesBody');
    if (!futuresRes.ok || !futuresRes.body) {
      badge.textContent = 'Partner not connected';
      host.className = 'fr-empty';
      host.textContent = 'Intelligent Trades futures ledger is not connected in this session. Open Intelligent Trades when admitted to run walk-forward studies over /MES, /MNQ, /ES, /NQ, /CL, or /GC; queued reviews for your account still appear below.';
      return { connected: false, runs: [], visible: 0, proposals: 0 };
    }
    const allRuns = Array.isArray(futuresRes.body.runs) ? futuresRes.body.runs : [];
    const runs = allRuns.filter(runMatchesFilter);
    const schedule = futuresRes.body.schedule;
    const proposals = allRuns.filter(r => r?.review?.result?.nextStudy).length;
    badge.textContent = hasActiveFilter()
      ? `${runs.length} of ${allRuns.length} shown`
      : (schedule ? `Schedule: ${schedule.status || 'saved'}` : `${allRuns.length} recorded`);
    if (!allRuns.length || !runs.length) {
      host.className = 'fr-empty';
      host.textContent = !allRuns.length
        ? 'No walk-forward futures studies recorded yet. Configure a study in Intelligent Trades to evaluate /MES, /MNQ, /ES, /NQ, /CL, or /GC windows and opt into queued review.'
        : 'No walk-forward studies match the current filter.';
      return { connected: true, runs: allRuns, visible: 0, proposals };
    }
    host.className = 'fr-table-wrap';
    host.replaceChildren(buildSortableTable(['Run', 'Roots', 'Status', 'Sample gate', 'Proposal'], runs.map(studyRowCells)));
    return { connected: true, runs: allRuns, visible: runs.length, proposals };
  }

  function buildReviewItems(runs, tickets) {
    const items = [];
    const seenTicketIds = new Set();
    for (const run of runs) {
      if (!run?.review) continue;
      if (run.review.ticketId) seenTicketIds.add(String(run.review.ticketId));
      const res = run.review.result || {};
      const citations = [
        ...(Array.isArray(res.evidence) ? res.evidence : []),
        ...(Array.isArray(run.review.evidenceCitations) ? run.review.evidenceCitations : []),
        ...(run.review.forwardContext?.fingerprint ? [run.review.forwardContext.fingerprint] : []),
      ];
      items.push({
        id: run.runId || run.review.ticketId || 'review',
        status: run.review.status || 'recorded',
        roots: (run.markets || []).map(m => normalizeRoot(m.root)).filter(Boolean),
        thesis: res.summary || 'Queued for tool-less walk-forward review.',
        risks: Array.isArray(res.limitations) && res.limitations.length ? res.limitations : ['Sample size and source-lag checks pending completion.'],
        confidence: run.review.confidence || 'Sample-gated research posture (not a probability or trade signal)',
        citations: [...new Set(citations)],
        at: run.createdAt,
      });
    }
    for (const ticket of tickets) {
      const id = String(ticket.ticketId || ticket.id || '');
      if (id && seenTicketIds.has(id)) continue;
      items.push({
        id: id || 'ticket',
        status: String(ticket.status || 'queued'),
        roots: [],
        thesis: String(ticket.title || ticket.summary || 'Futures Research workflow ticket'),
        risks: Array.isArray(ticket.risks) && ticket.risks.length ? ticket.risks : ['Awaiting or completed on futures-research-worker; inspect run evidence before adopting any grid change.'],
        confidence: String(ticket.confidence || 'Bounded workflow review (zero order execution)'),
        citations: Array.isArray(ticket.evidenceCitations) ? ticket.evidenceCitations : (id ? [`ticket:${id}`] : []),
        at: ticket.updatedAt || ticket.createdAt,
      });
    }
    return items;
  }

  function reviewMatchesFilter(item) {
    if (!matchesStatusBucket(item.status, filterState.status)) return false;
    const text = `${item.id} ${item.status} ${item.thesis} ${item.risks.join(' ')} ${item.citations.join(' ')}`;
    if (filterState.root) {
      const rootHit = item.roots.includes(filterState.root)
        || new RegExp(`(^|[^A-Z/])${filterState.root}([^A-Z]|$)`).test(text.toUpperCase());
      if (!rootHit) return false;
    }
    if (filterState.q && !text.toLowerCase().includes(filterState.q.toLowerCase())) return false;
    return true;
  }

  function buildReviewCard(item) {
    const card = document.createElement('article');
    card.className = 'fr-review-item';
    const meta = document.createElement('div');
    meta.className = 'fr-review-meta';
    const left = document.createElement('span');
    left.appendChild(textNodeEl('strong', item.id));
    left.appendChild(document.createTextNode(` · ${item.status}`));
    meta.appendChild(left);
    meta.appendChild(textNodeEl('span', formatInstant(item.at)));
    card.appendChild(meta);

    const thesis = document.createElement('p');
    thesis.appendChild(textNodeEl('strong', 'Thesis:'));
    thesis.appendChild(document.createTextNode(` ${item.thesis}`));
    card.appendChild(thesis);

    const risksWrap = document.createElement('div');
    risksWrap.appendChild(textNodeEl('strong', 'Risks & limitations:'));
    const ul = document.createElement('ul');
    for (const r of item.risks) ul.appendChild(textNodeEl('li', r));
    risksWrap.appendChild(ul);
    card.appendChild(risksWrap);

    const conf = document.createElement('p');
    conf.appendChild(textNodeEl('strong', 'Confidence posture:'));
    conf.appendChild(document.createTextNode(` ${item.confidence}`));
    card.appendChild(conf);

    const cites = document.createElement('div');
    cites.className = 'fr-citations';
    cites.setAttribute('aria-label', 'Evidence citations');
    if (item.citations.length) {
      for (const c of item.citations) {
        const span = document.createElement('span');
        span.className = 'fr-citation';
        span.appendChild(textNodeEl('code', c));
        cites.appendChild(span);
      }
    } else {
      cites.appendChild(textNodeEl('span', 'No citation recorded yet', 'fr-citation'));
    }
    card.appendChild(cites);
    return card;
  }

  function renderReviewQueue(runs, tickets) {
    const badge = byId('frQueueStatus');
    const host = byId('frQueueBody');
    const allItems = buildReviewItems(runs, tickets);
    const items = allItems.filter(reviewMatchesFilter);
    badge.textContent = hasActiveFilter()
      ? `${items.length} of ${allItems.length} shown`
      : `${allItems.length} item${allItems.length === 1 ? '' : 's'}`;
    if (!allItems.length || !items.length) {
      host.className = 'fr-empty';
      host.textContent = !allItems.length
        ? 'No Futures Research review items or futures-research workflow tickets are in your queue yet. Completed or sample-gated studies opted into review appear here with thesis, risks, confidence posture, and evidence citations.'
        : 'No review queue items match the current filter.';
      return { total: allItems.length, visible: 0 };
    }
    host.className = 'fr-review-list';
    host.replaceChildren(...items.map(buildReviewCard));
    return { total: allItems.length, visible: items.length };
  }

  function forwardMatchesFilter(row) {
    const root = contractRoot(row.contract);
    if (filterState.root && root !== filterState.root) return false;
    if (!filterState.q) return true;
    const bias = row.snapshot?.observation?.bias || 'abstained';
    const hay = `${row.contract || ''} ${root} ${bias} ${row.status || ''}`.toLowerCase();
    return hay.includes(filterState.q.toLowerCase());
  }

  function forwardRowCells(row) {
    const bias = row.snapshot?.observation?.bias || 'abstained';
    const horizon = row.snapshot?.horizonHours ? `${row.snapshot.horizonHours}h` : 'Unassessed';
    const outcome = row.status === 'graded'
      ? `${Number(row.outcome?.signedTicks || 0).toFixed(2)} ticks (${row.outcome?.correct === null ? 'flat — not a win' : row.outcome?.correct ? 'matched' : 'missed'})`
      : 'Unscored';
    return [
      { label: 'Contract', value: row.contract || 'contract', code: true },
      { label: 'Bias', value: bias },
      { label: 'Status', value: row.status || 'pending' },
      { label: 'Horizon', value: horizon },
      { label: 'Outcome', value: outcome },
      { label: 'Issued', value: formatInstant(row.issuedAt) },
    ];
  }

  function renderForwardSection(predRes) {
    const badge = byId('frForwardStatus');
    const host = byId('frForwardBody');
    if (!predRes.ok || !predRes.body) {
      badge.textContent = 'Partner not connected';
      host.className = 'fr-empty';
      host.textContent = 'Forward-call receipts load from Intelligent Trades when admitted in your session. No forward calls are fabricated or inferred locally.';
      return { connected: false, count: 0, visible: 0 };
    }
    const allRows = Array.isArray(predRes.body.predictions) ? predRes.body.predictions : [];
    const rows = allRows.filter(forwardMatchesFilter);
    badge.textContent = hasActiveFilter()
      ? `${rows.length} of ${allRows.length} shown`
      : `${allRows.length} receipt${allRows.length === 1 ? '' : 's'}`;
    if (!allRows.length || !rows.length) {
      host.className = 'fr-empty';
      host.textContent = !allRows.length
        ? 'No frozen forward calls recorded yet. Forward bias receipts and post-horizon tick grading appear here when forward call tracking is enabled.'
        : 'No forward call receipts match the current filter.';
      return { connected: true, count: allRows.length, visible: 0 };
    }
    host.className = 'fr-table-wrap';
    host.replaceChildren(buildSortableTable(['Contract', 'Bias', 'Status', 'Horizon', 'Outcome', 'Issued'], rows.map(forwardRowCells)));
    return { connected: true, count: allRows.length, visible: rows.length };
  }

  function wireSortableTable(table) {
    if (!table) return;
    table.querySelector('thead')?.addEventListener('click', event => {
      const btn = event.target.closest('.fr-sort-btn');
      if (!btn) return;
      const col = Number(btn.dataset.col || 0);
      const th = btn.closest('th');
      const asc = th.getAttribute('aria-sort') !== 'ascending';
      for (const h of table.querySelectorAll('th')) h.setAttribute('aria-sort', 'none');
      th.setAttribute('aria-sort', asc ? 'ascending' : 'descending');
      const tbody = table.querySelector('tbody');
      const sorted = [...tbody.querySelectorAll('tr')].sort((a, b) => {
        const av = a.children[col]?.textContent.trim() || '';
        const bv = b.children[col]?.textContent.trim() || '';
        return (asc ? 1 : -1) * av.localeCompare(bv, undefined, { numeric: true });
      });
      for (const tr of sorted) tbody.appendChild(tr);
    });
  }

  function appendSummaryChip(host, label, value) {
    const chip = document.createElement('span');
    chip.className = 'fr-summary-chip';
    const text = document.createElement('span');
    text.textContent = `${label}: `;
    const strong = document.createElement('strong');
    strong.textContent = value;
    chip.appendChild(text);
    chip.appendChild(strong);
    host.appendChild(chip);
  }

  function renderSummaryChips(studies, queueInfo, forward) {
    const host = byId('frSummaryChips');
    if (!host) return;
    while (host.firstChild) host.removeChild(host.firstChild);
    const visibleStudies = studies.connected ? `${studies.visible ?? 0}/${studies.runs.length}` : 'Not connected';
    const visibleQueue = `${queueInfo.visible}/${queueInfo.total}`;
    const visibleForward = forward.connected ? `${forward.visible ?? 0}/${forward.count}` : 'Not connected';
    appendSummaryChip(host, 'Studies', visibleStudies);
    appendSummaryChip(host, 'Review queue', visibleQueue);
    appendSummaryChip(host, 'Forward calls', visibleForward);
    if (filterState.root) appendSummaryChip(host, 'Root', `/${filterState.root}`);
    if (filterState.status !== 'all') appendSummaryChip(host, 'Status', filterState.status.replace('_', ' '));
    if (filterState.q) appendSummaryChip(host, 'Search', filterState.q);
  }

  function renderCurrentData() {
    if (!lastData) return;
    const { tickets, futuresRes, predRes } = lastData;
    const studies = renderStudiesSection(futuresRes);
    const queueInfo = renderReviewQueue(studies.runs, tickets);
    const forward = renderForwardSection(predRes);

    byId('frTileQueue').textContent = String(queueInfo.total);
    byId('frTileQueueHint').textContent = `${tickets.length} workflow ticket${tickets.length === 1 ? '' : 's'}`;
    byId('frTileStudies').textContent = studies.connected ? String(studies.runs.length) : 'Not connected';
    byId('frTileStudiesHint').textContent = studies.connected ? 'Walk-forward study runs' : 'Admit Intelligent Trades to load';
    byId('frTileProposals').textContent = studies.connected ? String(studies.proposals) : '—';
    byId('frTileForward').textContent = forward.connected ? String(forward.count) : '—';
    renderSummaryChips(studies, queueInfo, forward);
    syncExportLinks();
  }

  function wireRootChipKeyboard(chipGroup) {
    chipGroup?.addEventListener('keydown', event => {
      const chips = [...chipGroup.querySelectorAll('.fr-chip')];
      const idx = chips.indexOf(event.target.closest('.fr-chip'));
      if (idx < 0 || !chips.length) return;
      let nextIdx = -1;
      if (event.key === 'ArrowRight') nextIdx = (idx + 1) % chips.length;
      else if (event.key === 'ArrowLeft') nextIdx = (idx - 1 + chips.length) % chips.length;
      else if (event.key === 'Home') nextIdx = 0;
      else if (event.key === 'End') nextIdx = chips.length - 1;
      if (nextIdx < 0) return;
      event.preventDefault();
      chips[nextIdx].focus();
    });
  }

  function resetAllFilters(searchInput, statusSelect, chipGroup) {
    filterState.q = '';
    filterState.root = '';
    filterState.status = 'all';
    if (searchInput) searchInput.value = '';
    if (statusSelect) statusSelect.value = 'all';
    if (chipGroup) {
      for (const btn of chipGroup.querySelectorAll('.fr-chip')) {
        btn.setAttribute('aria-pressed', (btn.dataset.root || '') === '' ? 'true' : 'false');
      }
    }
    syncExportLinks();
    renderCurrentData();
  }

  function wireFilterControls() {
    const searchInput = byId('frSearchInput');
    const statusSelect = byId('frStatusFilter');
    const chipGroup = byId('frRootChips');
    const clearBtn = byId('frClearFiltersBtn');

    searchInput?.addEventListener('input', () => {
      filterState.q = searchInput.value.trim();
      syncExportLinks();
      renderCurrentData();
    });
    searchInput?.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || !searchInput.value) return;
      event.preventDefault();
      searchInput.value = '';
      filterState.q = '';
      syncExportLinks();
      renderCurrentData();
    });
    statusSelect?.addEventListener('change', () => {
      filterState.status = statusSelect.value || 'all';
      syncExportLinks();
      renderCurrentData();
    });
    chipGroup?.addEventListener('click', event => {
      const chip = event.target.closest('.fr-chip');
      if (!chip) return;
      filterState.root = normalizeRoot(chip.dataset.root || '');
      for (const btn of chipGroup.querySelectorAll('.fr-chip')) {
        btn.setAttribute('aria-pressed', normalizeRoot(btn.dataset.root || '') === filterState.root ? 'true' : 'false');
      }
      syncExportLinks();
      renderCurrentData();
    });
    wireRootChipKeyboard(chipGroup);
    clearBtn?.addEventListener('click', () => resetAllFilters(searchInput, statusSelect, chipGroup));
    syncExportLinks();
  }

  async function refreshAll() {
    const btn = byId('frRefreshBtn');
    if (btn) btn.disabled = true;
    try {
      const [overviewRes, ticketsRes, futuresRes, predRes] = await Promise.all([
        safeJson('/api/futures-research/overview'),
        safeJson('/api/tickets'),
        safeJson('/api/trading/autopilot/futures'),
        safeJson('/api/trading/autopilot/futures/predictions'),
      ]);
      const tickets = extractFuturesTickets(overviewRes.body, ticketsRes.body);
      lastData = { tickets, futuresRes, predRes };
      renderCurrentData();
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  wireFilterControls();
  byId('frRefreshBtn')?.addEventListener('click', () => { void refreshAll(); });
  void refreshAll();
})();
