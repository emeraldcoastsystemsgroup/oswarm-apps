
const BASE = '/api/advocate';
let currentCharterId = null;
let currentGates = [];
let currentWorkspaceItems = [];
const $ = (id) => document.getElementById(id);
const fmt = (c) => `$${(Number(c || 0) / 100).toFixed(2)}`;

function setStatus(msg) {
  const el = $('status-banner');
  if (!el) return;
  el.textContent = msg;
  el.hidden = !msg;
}

async function api(path, opts = {}) {
  const res = await fetch(`${BASE}${path}`, { headers: { 'content-type': 'application/json', ...(opts.headers || {}) }, ...opts });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || data?.detail || `HTTP ${res.status}`);
  return data;
}

function updateCharterSelector(charters) {
  const sel = $('charter-select');
  const exportLink = $('btn-export-csv');
  if (!charters.length) {
    if (sel) { sel.hidden = true; sel.replaceChildren(); }
    if (exportLink) exportLink.hidden = true;
    currentCharterId = null;
    return;
  }
  if (!currentCharterId || !charters.some((c) => c.id === currentCharterId)) currentCharterId = charters[0].id;
  if (sel) {
    sel.replaceChildren(...charters.map((c) => new Option(c.title, c.id)));
    sel.value = currentCharterId;
    sel.hidden = false;
  }
  if (exportLink) {
    exportLink.href = `${BASE}/charters/${encodeURIComponent(currentCharterId)}/export.csv`;
    exportLink.hidden = false;
  }
}

function syncWorkspaceSelectors(gates) {
  currentGates = gates || [];
  const gateSel = $('ws-gate');
  if (gateSel) {
    const prev = gateSel.value;
    gateSel.replaceChildren(new Option('(No gate)', ''), ...currentGates.map((g) => new Option(`${g.code}: ${g.name} (${g.status})`, g.id)));
    const active = currentGates.find((g) => g.status !== 'approved');
    if (prev && currentGates.some((g) => g.id === prev)) gateSel.value = prev;
    else if (active) gateSel.value = active.id;
  }
  const datalist = $('ws-criteria-list');
  if (datalist) {
    const criteria = currentGates.flatMap((g) => g.exit_criteria || []);
    datalist.replaceChildren(...[...new Set(criteria)].map((c) => Object.assign(document.createElement('option'), { value: c })));
  }
}

function renderPortfolioSummary(summary) {
  const strip = $('portfolio-summary');
  const cards = $('portfolio-summary-cards');
  const totals = summary?.totals;
  if (!strip || !cards || !totals || !totals.charters) {
    if (strip) strip.hidden = true;
    return;
  }
  const metrics = [
    ['Charters', `${totals.active_charters} active / ${totals.charters} total`],
    ['Gates Approved', `${totals.gates_approved} / ${totals.gates_total}`],
    ['Pending Briefs', `${totals.briefs_pending} (${fmt(totals.pending_one_time_cents)} + ${fmt(totals.pending_monthly_cents)}/mo)`],
    ['Open Workspace', `${totals.workspace_open} open / ${totals.workspace_total} total`],
    ['Autonomous Spend', '$0.00 hard cap'],
  ];
  cards.replaceChildren(...metrics.map(([label, val]) => {
    const box = document.createElement('div');
    box.className = 'stat-card';
    const lbl = Object.assign(document.createElement('span'), { className: 'stat-label', textContent: label });
    const num = Object.assign(document.createElement('span'), { className: 'stat-value', textContent: val });
    box.append(lbl, num);
    return box;
  }));
  strip.hidden = false;
}

function getWorkspaceFilters() {
  return {
    q: ($('ws-filter-q')?.value || '').trim(),
    kind: $('ws-filter-kind')?.value || '',
    status: $('ws-filter-status')?.value || '',
  };
}

function syncWorkspaceExportLinks() {
  const csvLink = $('btn-export-ws-csv');
  const jsonLink = $('btn-export-ws-json');
  const mdLink = $('btn-export-ws-md');
  if (!currentCharterId) return;
  const f = getWorkspaceFilters();
  const buildHref = (format) => {
    const params = new URLSearchParams({ format });
    if (f.kind) params.set('kind', f.kind);
    if (f.status) params.set('status', f.status);
    if (f.q) params.set('q', f.q);
    return `${BASE}/charters/${encodeURIComponent(currentCharterId)}/exports/workspace?${params.toString()}`;
  };
  if (csvLink) csvLink.href = buildHref('csv');
  if (jsonLink) jsonLink.href = buildHref('json');
  if (mdLink) mdLink.href = buildHref('md');
}

function renderWorkspaceKindChips(items) {
  const host = $('ws-kind-chips');
  if (!host) return;
  const activeKind = $('ws-filter-kind')?.value || '';
  const defs = [['', 'All'], ['evidence', 'Evidence'], ['task', 'Task'], ['blocker', 'Blocker'], ['note', 'Note']];
  host.replaceChildren(...defs.map(([val, label]) => {
    const count = val ? (items || []).filter((i) => i.kind === val).length : (items || []).length;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'chip';
    btn.dataset.kind = val;
    btn.setAttribute('aria-pressed', activeKind === val ? 'true' : 'false');
    btn.textContent = `${label} (${count})`;
    btn.addEventListener('click', () => {
      if ($('ws-filter-kind')) $('ws-filter-kind').value = val;
      renderWorkspace(currentWorkspaceItems);
    });
    return btn;
  }));
}

function clearWorkspaceFilters() {
  if ($('ws-filter-q')) $('ws-filter-q').value = '';
  if ($('ws-filter-kind')) $('ws-filter-kind').value = '';
  if ($('ws-filter-status')) $('ws-filter-status').value = '';
  renderWorkspace(currentWorkspaceItems);
  $('ws-filter-q')?.focus();
}

function filterCurrentWorkspace(items) {
  const f = getWorkspaceFilters();
  const q = f.q.toLowerCase();
  return (items || []).filter((i) => {
    if (f.kind && i.kind !== f.kind) return false;
    if (f.status && i.status !== f.status) return false;
    if (!q) return true;
    return `${i.kind || ''} ${i.title || ''} ${i.criterion || ''} ${i.detail || ''} ${i.status || ''}`.toLowerCase().includes(q);
  });
}

async function loadAll() {
  try {
    const [list, summary] = await Promise.all([api('/charters'), api('/summary')]);
    const charters = list.charters || [];
    updateCharterSelector(charters);
    renderPortfolioSummary(summary);
    if (!charters.length) {
      $('charter-head').textContent = 'No charter yet. Click "New Charter" or "Seed Sample Charter" to begin.';
      return;
    }
    const [state, rep] = await Promise.all([
      api(`/charters/${encodeURIComponent(currentCharterId)}`),
      api(`/charters/${encodeURIComponent(currentCharterId)}/reports`),
    ]);
    syncWorkspaceSelectors(state.gates || []);
    currentWorkspaceItems = state.items || [];
    renderHead(state.charter);
    renderBriefs(state.briefs || []);
    renderGates(state.gates || [], currentWorkspaceItems);
    renderWorkspace(currentWorkspaceItems);
    renderRequests(state.requests || []);
    renderReports(rep.reports || [], state.recentCycles || []);
  } catch (err) { setStatus(err.message); }
}

function renderHead(c) {
  const el = $('charter-head');
  const h = document.createElement('h2');
  h.style.margin = '0 0 0.3rem';
  h.textContent = c.title;
  const p = document.createElement('p');
  p.style.margin = '0';
  p.textContent = `${c.goal_statement} (Budget stage: ${c.budget_stage} · Autonomous spend cap: $0.00)`;
  el.replaceChildren(h, p);
}

function buildBriefCard(b) {
  const card = document.createElement('article');
  card.className = 'brief-card';
  const tag = document.createElement('span');
  tag.className = 'pill';
  tag.textContent = `${b.kind.toUpperCase()} · ${b.status}`;
  const h = document.createElement('h3');
  h.textContent = b.title;
  const cost = document.createElement('p');
  cost.textContent = `Est. cost: ${fmt(b.one_time_cents)} one-time · ${fmt(b.monthly_cents)}/mo`;
  const rec = document.createElement('p');
  rec.textContent = b.recommendation;
  card.append(tag, h, cost, rec);
  if (b.decision_note) {
    const dn = document.createElement('p');
    dn.className = 'subtitle';
    dn.textContent = `Owner note: ${b.decision_note}`;
    card.append(dn);
  }
  if (b.status === 'pending') {
    const row = document.createElement('div');
    row.className = 'actions';
    const noteInput = Object.assign(document.createElement('input'), { type: 'text', className: 'note-input', placeholder: 'Owner decision note (optional)', maxLength: 500 });
    noteInput.setAttribute('aria-label', `Decision note for ${b.title}`);
    row.append(noteInput);
    for (const [act, lbl] of [['approve', 'Approve'], ['defer', 'Defer'], ['decline', 'Decline']]) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = act === 'approve' ? 'btn' : 'btn btn-secondary';
      btn.textContent = lbl;
      btn.addEventListener('click', async () => {
        try {
          await api(`/approvals/${encodeURIComponent(b.id)}/decide`, { method: 'POST', body: JSON.stringify({ confirm: true, decision: act, note: noteInput.value.trim() }) });
          setStatus(`Brief "${b.title}" marked ${act}.`);
          await loadAll();
        } catch (err) { setStatus(err.message); }
      });
      row.append(btn);
    }
    card.append(row);
  }
  return card;
}

function renderBriefs(briefs) {
  const el = $('briefs-list');
  if (!briefs.length) { el.textContent = 'No spend or decision briefs yet.'; return; }
  el.replaceChildren(...briefs.map(buildBriefCard));
}

function buildGateCard(g, items) {
  const evidenced = new Set(items.filter((i) => i.kind === 'evidence' && i.gate_id === g.id && i.criterion).map((i) => i.criterion));
  const card = document.createElement('article');
  card.className = 'gate-card';
  const h = document.createElement('h3');
  h.textContent = `${g.code}: ${g.name} (${g.status})`;
  const ul = document.createElement('ul');
  for (const c of g.exit_criteria || []) {
    const li = document.createElement('li');
    const pill = document.createElement('span');
    pill.className = `pill ${evidenced.has(c) ? 'pill-met' : 'pill-open'}`;
    pill.textContent = evidenced.has(c) ? 'MET' : 'OPEN';
    li.append(pill, document.createTextNode(c));
    ul.append(li);
  }
  card.append(h, ul);
  if (g.owner_note) {
    const note = document.createElement('p');
    note.className = 'subtitle';
    note.textContent = `Owner note: ${g.owner_note}`;
    card.append(note);
  }
  if (g.status !== 'approved' && g.status !== 'locked') {
    const row = document.createElement('div');
    row.className = 'actions';
    const noteInput = Object.assign(document.createElement('input'), { type: 'text', className: 'note-input', placeholder: 'Owner gate note (optional)', maxLength: 500 });
    noteInput.setAttribute('aria-label', `Gate note for ${g.code}`);
    row.append(noteInput);
    for (const [act, lbl] of [['approve', 'Approve Gate'], ['changes_requested', 'Request Changes']]) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = act === 'approve' ? 'btn' : 'btn btn-secondary';
      btn.dataset.gateCode = g.code;
      btn.dataset.decision = act;
      btn.textContent = lbl;
      btn.addEventListener('click', async () => {
        try {
          await api(`/gates/${encodeURIComponent(g.id)}/decide`, { method: 'POST', body: JSON.stringify({ confirm: true, decision: act, note: noteInput.value.trim() }) });
          setStatus(`Gate ${g.code} updated to ${act === 'approve' ? 'approved' : 'changes_requested'}.`);
          await loadAll();
        } catch (err) { setStatus(err.message); }
      });
      row.append(btn);
    }
    card.append(row);
  }
  return card;
}

function renderGates(gates, items) {
  $('gates-list').replaceChildren(...gates.map((g) => buildGateCard(g, items)));
}

function renderWorkspace(items) {
  renderWorkspaceKindChips(items);
  const filtered = filterCurrentWorkspace(items);
  syncWorkspaceExportLinks();
  const countEl = $('ws-filter-count');
  if (countEl) countEl.textContent = `Showing ${filtered.length} of ${(items || []).length} workspace items`;
  const f = getWorkspaceFilters();
  const hasFilter = Boolean(f.q || f.kind || f.status);
  const emptyBar = $('ws-empty-bar');
  if (emptyBar) emptyBar.hidden = !(hasFilter && filtered.length === 0);
  const tbody = $('workspace-body');
  tbody.replaceChildren(...filtered.map((i) => {
    const tr = document.createElement('tr');
    for (const val of [i.kind, i.title, i.criterion || '-', i.status]) {
      const td = document.createElement('td');
      td.textContent = val;
      tr.append(td);
    }
    const actTd = document.createElement('td');
    const next = i.status === 'done' ? 'open' : 'done';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-secondary';
    btn.textContent = next === 'done' ? 'Mark Done' : 'Reopen';
    btn.addEventListener('click', async () => {
      try {
        await api(`/charters/${encodeURIComponent(currentCharterId)}/workspace/${encodeURIComponent(i.id)}/status`, { method: 'POST', body: JSON.stringify({ confirm: true, status: next }) });
        setStatus(`Workspace item "${i.title}" marked ${next}.`);
        await loadAll();
      } catch (err) { setStatus(err.message); }
    });
    actTd.append(btn);
    tr.append(actTd);
    return tr;
  }));
}

function renderRequests(requests) {
  const ul = $('requests-list');
  if (!ul) return;
  if (!requests.length) { ul.replaceChildren(Object.assign(document.createElement('li'), { textContent: 'No Swarm requests logged yet.' })); return; }
  ul.replaceChildren(...requests.map((r) => Object.assign(document.createElement('li'), { textContent: `[${r.request_kind}/${r.priority}/${r.status}] ${r.title} — ${r.detail}` })));
}

function renderReports(reports, cycles) {
  const el = $('reports-list');
  const nodes = reports.map((r) => Object.assign(document.createElement('pre'), { className: 'report-md', textContent: r.summary_md }));
  const ch = document.createElement('h3');
  ch.textContent = `Recent Wake Cycles (${cycles.length})`;
  const ul = document.createElement('ul');
  for (const cy of cycles) ul.append(Object.assign(document.createElement('li'), { textContent: `[${cy.decision_kind}/${cy.outcome}] ${cy.summary} (next wake: ${cy.next_wake_minutes}m)` }));
  nodes.push(ch, ul);
  el.replaceChildren(...nodes);
}

function parseGateLines(raw) {
  return String(raw || '').split('\n').map((l) => l.trim()).filter(Boolean).map((line, idx) => {
    const [name, ...rest] = line.split('|').map((s) => s.trim());
    const criteria = rest.filter(Boolean);
    return { code: `G${idx}`, name, exit_criteria: criteria.length ? criteria : [`${name} verified`] };
  });
}

async function submitNewCharter(event) {
  event.preventDefault();
  try {
    const gates = parseGateLines($('nc-gates').value);
    const out = await api('/charters', { method: 'POST', body: JSON.stringify({
      confirm: $('nc-confirm').checked, title: $('nc-title').value.trim(), goal_statement: $('nc-goal').value.trim(),
      ...(gates.length ? { gates } : {}),
    }) });
    currentCharterId = out.charter_id;
    $('new-charter-form').reset();
    $('new-charter-panel').hidden = true;
    setStatus(`Created charter "${out.slug}" (${out.gates_created} gates, $0 autonomous spend).`);
    await loadAll();
  } catch (err) { setStatus(err.message); }
}

async function submitBrief(event) {
  event.preventDefault();
  if (!currentCharterId) return;
  try {
    await api(`/charters/${encodeURIComponent(currentCharterId)}/briefs`, { method: 'POST', body: JSON.stringify({
      confirm: $('bf-confirm').checked, kind: $('bf-kind').value, title: $('bf-title').value.trim(),
      one_time_cents: Math.round((Number($('bf-onetime').value) || 0) * 100),
      monthly_cents: Math.round((Number($('bf-monthly').value) || 0) * 100),
      recommendation: $('bf-rec').value.trim(),
    }) });
    $('brief-form').reset();
    $('brief-form').hidden = true;
    setStatus('Pending owner brief queued.');
    await loadAll();
  } catch (err) { setStatus(err.message); }
}

async function submitWorkspaceItem(event) {
  event.preventDefault();
  if (!currentCharterId) return;
  try {
    await api(`/charters/${encodeURIComponent(currentCharterId)}/workspace`, { method: 'POST', body: JSON.stringify({
      confirm: $('ws-confirm').checked, kind: $('ws-kind').value, gate_id: $('ws-gate').value || null,
      criterion: $('ws-criterion').value.trim() || null, title: $('ws-title').value.trim(), detail: $('ws-detail').value.trim() || null,
    }) });
    $('workspace-form').reset();
    setStatus('Workspace item added.');
    await loadAll();
  } catch (err) { setStatus(err.message); }
}

async function submitRequest(event) {
  event.preventDefault();
  if (!currentCharterId) return;
  try {
    await api(`/charters/${encodeURIComponent(currentCharterId)}/requests`, { method: 'POST', body: JSON.stringify({
      confirm: $('rq-confirm').checked, request_kind: $('rq-kind').value, priority: $('rq-priority').value,
      title: $('rq-title').value.trim(), detail: $('rq-detail').value.trim(),
    }) });
    $('request-form').reset();
    setStatus('Swarm request logged.');
    await loadAll();
  } catch (err) { setStatus(err.message); }
}

document.querySelectorAll('[role="tab"]').forEach((tab) => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('[role="tab"]').forEach((t) => {
      const on = t === tab;
      t.setAttribute('aria-selected', on ? 'true' : 'false');
      const p = $(t.dataset.panel);
      if (p) p.hidden = !on;
    });
  });
});

function toggleDrawer(panelId, focusId, triggerId) {
  const panel = $(panelId);
  if (!panel) return;
  const opening = panel.hidden;
  panel.hidden = !opening;
  if (opening) $(focusId)?.focus();
  else $(triggerId)?.focus();
}

function handleEscapeKey(event) {
  if (event.key !== 'Escape') return;
  if ($('new-charter-panel') && !$('new-charter-panel').hidden) {
    $('new-charter-panel').hidden = true;
    $('btn-new-charter')?.focus();
  } else if ($('brief-form') && !$('brief-form').hidden) {
    $('brief-form').hidden = true;
    $('btn-toggle-brief-form')?.focus();
  }
}

$('charter-select')?.addEventListener('change', () => { currentCharterId = $('charter-select').value; void loadAll(); });
$('ws-filter-q')?.addEventListener('input', () => renderWorkspace(currentWorkspaceItems));
$('ws-filter-kind')?.addEventListener('change', () => renderWorkspace(currentWorkspaceItems));
$('ws-filter-status')?.addEventListener('change', () => renderWorkspace(currentWorkspaceItems));
$('btn-ws-clear-filters')?.addEventListener('click', clearWorkspaceFilters);
$('btn-new-charter')?.addEventListener('click', () => toggleDrawer('new-charter-panel', 'nc-title', 'btn-new-charter'));
$('nc-cancel')?.addEventListener('click', () => { $('new-charter-panel').hidden = true; $('btn-new-charter')?.focus(); });
$('btn-toggle-brief-form')?.addEventListener('click', () => toggleDrawer('brief-form', 'bf-title', 'btn-toggle-brief-form'));
document.addEventListener('keydown', handleEscapeKey);
$('new-charter-form')?.addEventListener('submit', submitNewCharter);
$('brief-form')?.addEventListener('submit', submitBrief);
$('workspace-form')?.addEventListener('submit', submitWorkspaceItem);
$('request-form')?.addEventListener('submit', submitRequest);
$('btn-seed')?.addEventListener('click', async () => {
  try { await api('/charters/seed-sample', { method: 'POST', body: JSON.stringify({ confirm: true }) }); setStatus('Sample launch charter ready.'); await loadAll(); } catch (e) { setStatus(e.message); }
});
$('btn-cycle')?.addEventListener('click', async () => {
  if (!currentCharterId) return;
  try { const out = await api(`/charters/${encodeURIComponent(currentCharterId)}/cycle`, { method: 'POST', body: JSON.stringify({ confirm: true }) }); setStatus(`Wake cycle: ${out.decision?.kind} — ${out.decision?.reason}`); await loadAll(); } catch (e) { setStatus(e.message); }
});
$('btn-report')?.addEventListener('click', async () => {
  if (!currentCharterId) return;
  try { await api(`/charters/${encodeURIComponent(currentCharterId)}/reports`, { method: 'POST', body: JSON.stringify({ confirm: true }) }); setStatus('Executive report generated.'); await loadAll(); } catch (e) { setStatus(e.message); }
});

loadAll();
