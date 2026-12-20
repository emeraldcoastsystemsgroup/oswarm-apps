
const BASE = '/api/service-ops';
const $ = (id) => document.getElementById(id);
const fmt = (cents) => `$${(Number(cents || 0) / 100).toFixed(2)}`;
let stateLeads = [];
let stateQuotes = [];
let stateUnpaid = [];
let stateContractors = [];
let lastDialogTrigger = null;

function setStatus(msg) {
  const el = $('status-banner');
  if (!el) return;
  el.textContent = msg;
  el.hidden = !msg;
}

function row(cells) {
  const tr = document.createElement('tr');
  for (const text of cells) {
    const td = document.createElement('td');
    td.textContent = String(text ?? '');
    tr.append(td);
  }
  return tr;
}

function emptyRow(colspan, msg, onClear) {
  const tr = document.createElement('tr');
  const td = document.createElement('td');
  td.colSpan = colspan;
  if (typeof onClear === 'function') {
    const wrap = document.createElement('div');
    wrap.className = 'empty-cell';
    const text = document.createElement('span');
    text.textContent = msg;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-secondary';
    btn.textContent = 'Clear filters';
    btn.addEventListener('click', onClear);
    wrap.append(text, btn);
    td.append(wrap);
  } else {
    td.textContent = msg;
  }
  tr.append(td);
  return tr;
}

async function api(path, opts = {}) {
  const res = await fetch(`${BASE}${path}`, {
    headers: { 'content-type': 'application/json', ...(opts.headers || {}) },
    ...opts,
  });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { data = text; }
  if (!res.ok) throw new Error(data?.error || data?.detail || `HTTP ${res.status}`);
  return data;
}

function syncExportLinks(prefix, resource, paramsObj) {
  const build = (format) => {
    const p = new URLSearchParams({ format });
    for (const [k, v] of Object.entries(paramsObj)) if (v) p.set(k, v);
    return `${BASE}/exports/${resource}?${p.toString()}`;
  };
  for (const fmtKind of ['csv', 'json', 'md']) {
    const el = $(`${prefix}-${fmtKind}`);
    if (el) el.href = build(fmtKind);
  }
}

function toggleClearBtn(id, active) {
  const btn = $(id);
  if (btn) btn.hidden = !active;
}

async function refreshAll() {
  try {
    const [today, leads, quotes, unpaid, biz, roster, summary] = await Promise.all([
      api('/today'), api('/leads'), api('/quotes'), api('/unpaid'), api('/businesses'), api('/contractors'), api('/summary'),
    ]);
    stateLeads = leads.leads || [];
    stateQuotes = quotes.quotes || [];
    stateUnpaid = unpaid.unpaid || [];
    stateContractors = roster.contractors || [];
    renderToday(today, summary);
    renderLeads(stateLeads);
    renderQuotes(stateQuotes);
    renderUnpaid(stateUnpaid);
    renderContractors(stateContractors);
    await renderPhones(biz.businesses || []);
  } catch (err) {
    setStatus(`Could not load Service Ops: ${err.message}`);
  }
}

function renderToday(data, summary) {
  const kpis = $('today-kpis');
  const t = summary?.totals || {};
  const cards = [
    ['Visits today', String(t.visits_today ?? (data.visits || []).length)],
    ['Open leads', `${t.leads_open ?? (data.open_leads || []).length} (${t.leads_urgent || 0} urgent)`],
    ['Unpaid balance', `${t.unpaid_count ?? (data.unpaid_invoices || []).length} · ${fmt(t.unpaid_balance_cents || 0)}`],
    ['Quotes', `${t.quotes_accepted || 0} accepted / ${t.quotes_total || 0}`],
    ['1099 Contractors', `${t.contractors_compliant || 0} ready / ${t.contractors_total || 0}`],
  ];
  kpis.replaceChildren(...cards.map(([lbl, val]) => {
    const d = document.createElement('div');
    d.className = 'kpi';
    d.append(
      Object.assign(document.createElement('div'), { className: 'val', textContent: val }),
      Object.assign(document.createElement('div'), { className: 'lbl', textContent: lbl }),
    );
    return d;
  }));
  const visits = data.visits || [];
  $('today-visits-body').replaceChildren(...(visits.length
    ? visits.map((v) => row([v.start_time, v.business_name, v.property_label || v.address_text || 'Scheduled visit', v.status]))
    : [emptyRow(4, 'No visits scheduled for today yet.')]));
}

function clearLeadsFilters() {
  if ($('leads-filter-q')) $('leads-filter-q').value = '';
  if ($('leads-filter-status')) $('leads-filter-status').value = '';
  if ($('leads-filter-urgency')) $('leads-filter-urgency').value = '';
  renderLeads(stateLeads);
  $('leads-filter-q')?.focus();
}

function renderLeads(leads) {
  const q = ($('leads-filter-q')?.value || '').trim();
  const status = $('leads-filter-status')?.value || '';
  const urgency = $('leads-filter-urgency')?.value || '';
  const filtered = Boolean(q || status || urgency);
  toggleClearBtn('btn-clear-leads', filtered);
  syncExportLinks('btn-export-leads', 'leads', { q, status, urgency });
  const qLower = q.toLowerCase();
  const visible = (leads || []).filter((l) => {
    if (status && l.status !== status) return false;
    if (urgency && l.urgency !== urgency) return false;
    if (!qLower) return true;
    return `${l.business_name || ''} ${l.source || ''} ${l.full_name || ''} ${l.caller_phone || ''} ${l.summary || ''}`.toLowerCase().includes(qLower);
  });
  const count = $('leads-filter-count');
  if (count) count.textContent = `Showing ${visible.length} of ${(leads || []).length} leads`;
  $('leads-body').replaceChildren(...(visible.length
    ? visible.map((l) => row([l.business_name, l.source, l.full_name || l.caller_phone || 'Caller', l.summary, l.urgency, l.status]))
    : [emptyRow(6, filtered ? 'No leads match these filters.' : 'No leads yet.', filtered ? clearLeadsFilters : null)]));
}

function clearQuotesFilters() {
  if ($('quotes-filter-q')) $('quotes-filter-q').value = '';
  if ($('quotes-filter-status')) $('quotes-filter-status').value = '';
  renderQuotes(stateQuotes);
  $('quotes-filter-q')?.focus();
}

function renderQuotes(quotes) {
  const q = ($('quotes-filter-q')?.value || '').trim();
  const status = $('quotes-filter-status')?.value || '';
  const filtered = Boolean(q || status);
  toggleClearBtn('btn-clear-quotes', filtered);
  syncExportLinks('btn-export-quotes', 'quotes', { q, status });
  const qLower = q.toLowerCase();
  const visible = (quotes || []).filter((item) => {
    if (status && item.status !== status) return false;
    if (!qLower) return true;
    return `${item.quote_number || ''} ${item.business_slug || ''} ${item.full_name || ''} ${item.title || ''}`.toLowerCase().includes(qLower);
  });
  const count = $('quotes-filter-count');
  if (count) count.textContent = `Showing ${visible.length} of ${(quotes || []).length} quotes`;
  $('quotes-body').replaceChildren(...(visible.length
    ? visible.map((item) => row([item.quote_number, item.business_slug, item.full_name, item.title, fmt(item.total_cents), item.status]))
    : [emptyRow(6, filtered ? 'No quotes match these filters.' : 'No quotes yet.', filtered ? clearQuotesFilters : null)]));
}

function clearUnpaidFilters() {
  if ($('unpaid-filter-q')) $('unpaid-filter-q').value = '';
  if ($('unpaid-filter-status')) $('unpaid-filter-status').value = '';
  renderUnpaid(stateUnpaid);
  $('unpaid-filter-q')?.focus();
}

function renderUnpaid(unpaid) {
  const q = ($('unpaid-filter-q')?.value || '').trim();
  const status = $('unpaid-filter-status')?.value || '';
  const filtered = Boolean(q || status);
  toggleClearBtn('btn-clear-unpaid', filtered);
  syncExportLinks('btn-export-unpaid', 'unpaid', { q, status });
  const qLower = q.toLowerCase();
  const visible = (unpaid || []).filter((i) => {
    if (status && i.status !== status) return false;
    if (!qLower) return true;
    return `${i.invoice_number || ''} ${i.business_name || ''} ${i.full_name || ''} ${i.due_date || ''}`.toLowerCase().includes(qLower);
  });
  const count = $('unpaid-filter-count');
  if (count) count.textContent = `Showing ${visible.length} of ${(unpaid || []).length} unpaid invoices`;
  $('unpaid-body').replaceChildren(...(visible.length
    ? visible.map((i) => row([i.invoice_number, i.business_name, i.full_name, i.due_date, fmt(i.balance_cents), i.status]))
    : [emptyRow(6, filtered ? 'No unpaid invoices match these filters.' : 'No unpaid invoices.', filtered ? clearUnpaidFilters : null)]));
}

function clearContractorsFilters() {
  if ($('contractors-filter-q')) $('contractors-filter-q').value = '';
  renderContractors(stateContractors);
  $('contractors-filter-q')?.focus();
}

function renderContractors(roster) {
  const q = ($('contractors-filter-q')?.value || '').trim();
  const filtered = Boolean(q);
  toggleClearBtn('btn-clear-contractors', filtered);
  syncExportLinks('btn-export-contractors', 'contractors', { q });
  const qLower = q.toLowerCase();
  const visible = (roster || []).filter((c) => {
    if (!qLower) return true;
    return `${c.display_name || ''} ${c.trade || ''} ${(c.zones || []).join(' ')} ${c.status || ''}`.toLowerCase().includes(qLower);
  });
  const count = $('contractors-filter-count');
  if (count) count.textContent = `Showing ${visible.length} of ${(roster || []).length} contractors`;
  $('contractors-body').replaceChildren(...(visible.length
    ? visible.map((c) => row([
      c.display_name, c.trade, `${c.w9_on_file ? 'W-9' : 'No W-9'} · COI ${c.coi_expires_on || 'none'}`,
      fmt(c.ytd_paid_cents), Number(c.ytd_paid_cents || 0) >= 200000 ? 'Required' : 'Under $2,000', c.status,
    ]))
    : [emptyRow(6, filtered ? 'No contractors match this filter.' : 'No contractors on roster yet.', filtered ? clearContractorsFilters : null)]));
}

async function renderPhones(businesses) {
  const container = $('phone-cards');
  if (!businesses.length) {
    const p = document.createElement('p');
    p.textContent = 'Click "Seed Sample Businesses" to create Harborview Handyman and Harborview Cleaning.';
    container.replaceChildren(p);
    return;
  }
  const nodes = [];
  for (const b of businesses) {
    const xmlRes = await fetch(`${BASE}/businesses/${encodeURIComponent(b.slug)}/twiml`);
    const xml = xmlRes.ok ? await xmlRes.text() : '';
    const card = document.createElement('article');
    card.className = 'phone-card';
    card.append(
      Object.assign(document.createElement('h3'), { textContent: `${b.display_name} (${b.trade_pack})` }),
      Object.assign(document.createElement('p'), { className: 'hint', textContent: `Business number: ${b.phone_number || 'Pending local Twilio number'} · Ring forward: ${b.owner_forward_phone || 'Voicemail direct'}` }),
      Object.assign(document.createElement('pre'), { textContent: xml }),
    );
    nodes.push(card);
  }
  container.replaceChildren(...nodes);
}

function wireTabs() {
  const tabs = [...document.querySelectorAll('[role="tab"]')];
  const select = (chosen, moveFocus = false) => {
    for (const tab of tabs) {
      const on = tab === chosen;
      tab.setAttribute('aria-selected', on ? 'true' : 'false');
      tab.tabIndex = on ? 0 : -1;
      const panel = $(tab.dataset.panel);
      if (panel) panel.hidden = !on;
    }
    if (moveFocus) chosen.focus();
  };
  tabs.forEach((tab, idx) => {
    tab.addEventListener('click', () => select(tab));
    tab.addEventListener('keydown', (ev) => {
      if (ev.key === 'ArrowRight') { ev.preventDefault(); select(tabs[(idx + 1) % tabs.length], true); }
      else if (ev.key === 'ArrowLeft') { ev.preventDefault(); select(tabs[(idx - 1 + tabs.length) % tabs.length], true); }
      else if (ev.key === 'Home') { ev.preventDefault(); select(tabs[0], true); }
      else if (ev.key === 'End') { ev.preventDefault(); select(tabs[tabs.length - 1], true); }
    });
  });
}

function wireFilters() {
  $('leads-filter-q')?.addEventListener('input', () => renderLeads(stateLeads));
  $('leads-filter-status')?.addEventListener('change', () => renderLeads(stateLeads));
  $('leads-filter-urgency')?.addEventListener('change', () => renderLeads(stateLeads));
  $('btn-clear-leads')?.addEventListener('click', clearLeadsFilters);
  $('quotes-filter-q')?.addEventListener('input', () => renderQuotes(stateQuotes));
  $('quotes-filter-status')?.addEventListener('change', () => renderQuotes(stateQuotes));
  $('btn-clear-quotes')?.addEventListener('click', clearQuotesFilters);
  $('unpaid-filter-q')?.addEventListener('input', () => renderUnpaid(stateUnpaid));
  $('unpaid-filter-status')?.addEventListener('change', () => renderUnpaid(stateUnpaid));
  $('btn-clear-unpaid')?.addEventListener('click', clearUnpaidFilters);
  $('contractors-filter-q')?.addEventListener('input', () => renderContractors(stateContractors));
  $('btn-clear-contractors')?.addEventListener('click', clearContractorsFilters);
}

function wireActions() {
  $('btn-refresh')?.addEventListener('click', () => refreshAll());
  $('btn-seed')?.addEventListener('click', async () => {
    try {
      await api('/businesses/seed', { method: 'POST', body: JSON.stringify({ confirm: true }) });
      setStatus('Seeded Harborview Handyman and Harborview Cleaning.');
      await refreshAll();
    } catch (err) { setStatus(err.message); }
  });
  const dlg = $('vm-dialog');
  $('btn-open-vm')?.addEventListener('click', () => {
    lastDialogTrigger = $('btn-open-vm');
    dlg?.showModal();
  });
  $('vm-cancel')?.addEventListener('click', () => dlg?.close());
  dlg?.addEventListener('close', () => {
    if (lastDialogTrigger && typeof lastDialogTrigger.focus === 'function') lastDialogTrigger.focus();
  });
  $('vm-form')?.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const fd = new FormData(ev.currentTarget);
    try {
      const out = await api('/voicemails/ingest', {
        method: 'POST',
        body: JSON.stringify({ confirm: true, business: fd.get('business'), caller_phone: fd.get('caller_phone'), transcript: fd.get('transcript') }),
      });
      dlg?.close();
      setStatus(`Voicemail logged — Alert: ${out.alert?.title || 'owner notified'}`);
      await refreshAll();
    } catch (err) { setStatus(err.message); }
  });
}

wireTabs();
wireFilters();
wireActions();
refreshAll();
