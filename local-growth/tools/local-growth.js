
const BASE = '/api/local-growth';
const $ = (id) => document.getElementById(id);
const fmt = (c) => `$${(Number(c || 0) / 100).toFixed(2)}`;
let stateAds = [];
let stateRoasRows = [];
let stateTargets = [];
let stateCitations = [];

function setStatus(msg) {
  const el = document.getElementById('status-banner');
  if (!el) return;
  el.textContent = msg;
  el.hidden = !msg;
}

async function api(path, opts = {}) {
  const res = await fetch(`${BASE}${path}`, { headers: { 'content-type': 'application/json', ...(opts.headers || {}) }, ...opts });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error || data?.detail || `HTTP ${res.status}`);
  return data;
}

function renderSummary(summary) {
  const strip = $('growth-summary');
  const cards = $('growth-summary-cards');
  const t = summary?.totals;
  const hasAny = t && (t.gbp_locations || t.campaigns_total || t.citations_total || t.outreach_batches);
  if (!strip || !cards || !hasAny) {
    if (strip) strip.hidden = true;
    return;
  }
  const roasText = t.roas_bps != null ? `${(t.roas_bps / 10000).toFixed(2)}x` : 'N/A';
  const metrics = [
    ['GBP Locations', `${t.gbp_verified} verified / ${t.gbp_locations} total`],
    ['Published Phones', `${t.phones_published} / ${t.phones_total}`],
    ['Pending Approvals', String(t.pending_approvals)],
    ['Campaigns', `${t.campaigns_approved} approved / ${t.campaigns_total} total`],
    ['Spend & ROAS', `${fmt(t.spent_cents)} · ${roasText}`],
    ['Citations & Outreach', `${t.citations_ready}/${t.citations_total} · ~${t.outreach_estimated_units} units`],
  ];
  cards.replaceChildren(...metrics.map(([label, val]) => {
    const box = document.createElement('div');
    box.className = 'stat-card';
    box.append(
      Object.assign(document.createElement('span'), { className: 'stat-label', textContent: label }),
      Object.assign(document.createElement('span'), { className: 'stat-value', textContent: val }),
    );
    return box;
  }));
  strip.hidden = false;
}

function syncBusinessFilterOptions(targets, citations) {
  const sel = $('traction-filter-business');
  if (!sel) return;
  const prev = sel.value;
  const slugs = [...new Set([...(targets || []).map((t) => t.business_slug), ...(citations || []).map((c) => c.business_slug)].filter(Boolean))].sort();
  sel.replaceChildren(new Option('All businesses', ''), ...slugs.map((s) => new Option(s, s)));
  if (prev && slugs.includes(prev)) sel.value = prev;
}

async function loadAll() {
  try {
    const [gbp, phones, cfg, ads, roas, cits, out, summary] = await Promise.all([
      api('/gbp'), api('/phones'), api('/sites/config.json'), api('/campaigns'), api('/roas'), api('/citations'), api('/outreach'), api('/summary'),
    ]);
    stateAds = ads.campaigns || [];
    stateRoasRows = roas.rows || [];
    stateTargets = out.targets || [];
    stateCitations = cits.citations || [];
    renderSummary(summary);
    syncBusinessFilterOptions(stateTargets, stateCitations);
    renderGbp(gbp.locations || [], gbp.content || []);
    renderPhones(phones.orders || [], cfg);
    renderAds(stateAds, stateRoasRows);
    renderTraction(stateTargets, stateCitations);
  } catch (err) { setStatus(err.message); }
}

function renderGbp(locations, content) {
  const el = document.getElementById('gbp-list');
  if (!locations.length) { el.textContent = 'Click "Seed Sample Traction Pack" to create both Google Business Profile locations, Q&A sets and weekly Local Posts.'; return; }
  el.replaceChildren(...locations.map((l) => {
    const card = document.createElement('article');
    card.className = 'card';
    const tag = document.createElement('span');
    tag.className = 'pill';
    tag.textContent = `GBP · ${l.verification_status}`;
    const h = document.createElement('h3');
    h.textContent = `${l.title} (${l.primary_category_gcid})`;
    const meta = document.createElement('p');
    meta.className = 'hint';
    meta.textContent = `Published phone: ${l.phone_e164 || 'Awaiting local Twilio number'} · Service areas: ${(l.service_areas || []).join(', ')}`;
    const pre = document.createElement('pre');
    pre.className = 'code-box';
    pre.textContent = JSON.stringify(l.payload, null, 2);
    const cnt = content.filter((c) => c.business_slug === l.business_slug);
    const foot = document.createElement('p');
    foot.className = 'hint';
    foot.textContent = `Queued GBP content: ${cnt.filter((c) => c.content_kind === 'qanda').length} Q&As, ${cnt.filter((c) => c.content_kind === 'post').length} weekly posts.`;
    const flyer = document.createElement('a');
    flyer.className = 'btn btn-secondary';
    flyer.href = `${BASE}/collateral/${encodeURIComponent(l.business_slug)}/flyer.html`;
    flyer.target = '_blank';
    flyer.rel = 'noopener';
    flyer.textContent = 'Open Printable Local Flyer';
    card.append(tag, h, meta, pre, foot, flyer);
    return card;
  }));
}

function renderPhones(orders, cfg) {
  const el = document.getElementById('phone-orders');
  el.replaceChildren(...orders.map((o) => {
    const card = document.createElement('article');
    card.className = 'card';
    const h = document.createElement('h3');
    h.textContent = `${o.business_slug} — Area code ${o.area_code} (${o.status})`;
    const p = document.createElement('p');
    p.className = 'hint';
    p.textContent = `Assigned: ${o.assigned_phone_e164 || 'Not published yet'} · Est. ${fmt(o.monthly_cents)}/mo`;
    const row = document.createElement('div');
    row.className = 'inline-row';
    const inp = document.createElement('input');
    inp.type = 'tel';
    inp.placeholder = '+15550100199';
    inp.value = o.assigned_phone_e164 || '';
    inp.setAttribute('aria-label', `Published phone for ${o.business_slug}`);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn';
    btn.textContent = 'Publish to Site & GBP';
    btn.addEventListener('click', async () => {
      try {
        await api(`/phones/${encodeURIComponent(o.business_slug)}/publish`, { method: 'POST', body: JSON.stringify({ confirm: true, phone_e164: inp.value.trim() }) });
        setStatus(`Published ${inp.value.trim()} to ${o.business_slug} website config, GBP and Service Ops.`);
        await loadAll();
      } catch (e) { setStatus(e.message); }
    });
    row.append(inp, btn);
    card.append(h, p, row);
    return card;
  }));
  document.getElementById('site-config-pre').textContent = JSON.stringify(cfg, null, 2);
}

function syncAdsExportLinks(filters) {
  const mk = (format) => {
    const params = new URLSearchParams({ format });
    if (filters.channel) params.set('channel', filters.channel);
    if (filters.status) params.set('status', filters.status);
    if (filters.q) params.set('q', filters.q);
    return `${BASE}/exports/campaigns?${params.toString()}`;
  };
  const csv = $('btn-ads-export-csv');
  const json = $('btn-ads-export-json');
  const md = $('btn-ads-export-md');
  if (csv) csv.href = mk('csv');
  if (json) json.href = mk('json');
  if (md) md.href = mk('md');
}

function renderAdsChannelChips(campaigns, activeChannel) {
  const host = $('ads-channel-chips');
  if (!host) return;
  const defs = [['', 'All'], ['google_lsa', 'Google LSA'], ['google_search', 'Google Search'], ['meta_local', 'Meta Local'], ['crew_recruiting', 'Crew Recruiting']];
  host.replaceChildren(...defs.map(([val, label]) => {
    const count = val ? (campaigns || []).filter((c) => c.channel === val).length : (campaigns || []).length;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'chip';
    btn.dataset.channel = val;
    btn.setAttribute('aria-pressed', activeChannel === val ? 'true' : 'false');
    btn.textContent = `${label} (${count})`;
    btn.addEventListener('click', () => {
      if ($('ads-filter-channel')) $('ads-filter-channel').value = val;
      renderAds(stateAds, stateRoasRows);
    });
    return btn;
  }));
}

function clearAdsFilters() {
  if ($('ads-filter-q')) $('ads-filter-q').value = '';
  if ($('ads-filter-channel')) $('ads-filter-channel').value = '';
  if ($('ads-filter-status')) $('ads-filter-status').value = '';
  renderAds(stateAds, stateRoasRows);
  $('ads-filter-q')?.focus();
}

function buildAdRow(c, r) {
  const tr = document.createElement('tr');
  const roasLabel = r.roas_bps != null ? `${(r.roas_bps / 10000).toFixed(2)}x` : '-';
  const cells = [c.channel, c.name, `${fmt(c.daily_cap_cents)} / ${fmt(c.monthly_cap_cents)}`, c.status, fmt(c.spent_cents), String(c.leads_count), roasLabel];
  for (const text of cells) {
    const td = document.createElement('td');
    td.textContent = text;
    tr.append(td);
  }
  const actTd = document.createElement('td');
  if (c.status === 'pending_approval') {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn';
    btn.textContent = 'Approve Budget';
    btn.addEventListener('click', async () => {
      try {
        await api(`/approvals/${encodeURIComponent(`ad:${c.id}`)}/decide`, { method: 'POST', body: JSON.stringify({ confirm: true, decision: 'approve' }) });
        setStatus(`Approved budget for ${c.name}.`);
        await loadAll();
      } catch (e) { setStatus(e.message); }
    });
    actTd.append(btn);
  } else {
    actTd.textContent = r.recommendation || c.status;
  }
  tr.append(actTd);
  return tr;
}

function renderAds(campaigns, roasRows) {
  const filters = {
    q: ($('ads-filter-q')?.value || '').trim(),
    channel: $('ads-filter-channel')?.value || '',
    status: $('ads-filter-status')?.value || '',
  };
  renderAdsChannelChips(campaigns, filters.channel);
  syncAdsExportLinks(filters);
  const qLower = filters.q.toLowerCase();
  const visible = (campaigns || []).filter((c) => {
    if (filters.channel && c.channel !== filters.channel) return false;
    if (filters.status && c.status !== filters.status) return false;
    if (!qLower) return true;
    return `${c.business_slug || ''} ${c.channel || ''} ${c.name || ''} ${c.utm_campaign || ''} ${c.status || ''}`.toLowerCase().includes(qLower);
  });
  const countEl = $('ads-filter-count');
  if (countEl) countEl.textContent = `Showing ${visible.length} of ${(campaigns || []).length} campaigns`;
  const hasFilter = Boolean(filters.q || filters.channel || filters.status);
  const emptyBar = $('ads-empty-bar');
  if (emptyBar) emptyBar.hidden = !(hasFilter && visible.length === 0);
  const byId = new Map(roasRows.map((r) => [r.id, r]));
  const tbody = document.getElementById('ads-body');
  tbody.replaceChildren(...visible.map((c) => buildAdRow(c, byId.get(c.id) || {})));
}

function syncTractionExportLinks(filters) {
  const mk = (resource, format) => {
    const params = new URLSearchParams({ format });
    if (filters.business) params.set('business', filters.business);
    if (filters.q) params.set('q', filters.q);
    return `${BASE}/exports/${resource}?${params.toString()}`;
  };
  const citCsv = $('btn-export-citations-csv');
  const citMd = $('btn-export-citations-md');
  const outCsv = $('btn-export-outreach-csv');
  const outJson = $('btn-export-outreach-json');
  const outMd = $('btn-export-outreach-md');
  if (citCsv) citCsv.href = mk('citations', 'csv');
  if (citMd) citMd.href = mk('citations', 'md');
  if (outCsv) outCsv.href = mk('outreach', 'csv');
  if (outJson) outJson.href = mk('outreach', 'json');
  if (outMd) outMd.href = mk('outreach', 'md');
}

function renderTractionBusinessChips(targets, citations, activeBiz) {
  const host = $('traction-business-chips');
  if (!host) return;
  const slugs = [...new Set([...(targets || []).map((t) => t.business_slug), ...(citations || []).map((c) => c.business_slug)].filter(Boolean))].sort();
  const defs = [['', 'All businesses'], ...slugs.map((s) => [s, s])];
  host.replaceChildren(...defs.map(([val, label]) => {
    const count = val
      ? (targets || []).filter((t) => t.business_slug === val).length + (citations || []).filter((c) => c.business_slug === val).length
      : (targets || []).length + (citations || []).length;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'chip';
    btn.dataset.business = val;
    btn.setAttribute('aria-pressed', activeBiz === val ? 'true' : 'false');
    btn.textContent = `${label} (${count})`;
    btn.addEventListener('click', () => {
      if ($('traction-filter-business')) $('traction-filter-business').value = val;
      renderTraction(stateTargets, stateCitations);
    });
    return btn;
  }));
}

function clearTractionFilters() {
  if ($('traction-filter-q')) $('traction-filter-q').value = '';
  if ($('traction-filter-business')) $('traction-filter-business').value = '';
  renderTraction(stateTargets, stateCitations);
  $('traction-filter-q')?.focus();
}

function renderTraction(targets, citations) {
  const filters = {
    q: ($('traction-filter-q')?.value || '').trim(),
    business: $('traction-filter-business')?.value || '',
  };
  renderTractionBusinessChips(targets, citations, filters.business);
  syncTractionExportLinks(filters);
  const qLower = filters.q.toLowerCase();
  const visTargets = (targets || []).filter((t) => {
    if (filters.business && t.business_slug !== filters.business) return false;
    if (!qLower) return true;
    return `${t.business_slug || ''} ${t.segment || ''} ${t.org_name || ''} ${t.draft_subject || ''}`.toLowerCase().includes(qLower);
  });
  const visCitations = (citations || []).filter((c) => {
    if (filters.business && c.business_slug !== filters.business) return false;
    if (!qLower) return true;
    return `${c.business_slug || ''} ${c.directory || ''} ${c.status || ''} ${c.notes || ''}`.toLowerCase().includes(qLower);
  });
  const countEl = $('traction-filter-count');
  if (countEl) countEl.textContent = `Showing ${visTargets.length}/${(targets || []).length} outreach batches · ${visCitations.length}/${(citations || []).length} citations`;
  const hasFilter = Boolean(filters.q || filters.business);
  const emptyBar = $('traction-empty-bar');
  if (emptyBar) emptyBar.hidden = !(hasFilter && visTargets.length === 0 && visCitations.length === 0);
  const outEl = document.getElementById('outreach-list');
  outEl.replaceChildren(...visTargets.map((t) => {
    const card = document.createElement('article');
    card.className = 'card';
    const h = document.createElement('h3');
    h.textContent = `${t.org_name} (${t.segment}, ~${t.estimated_units} units)`;
    const sub = document.createElement('p');
    sub.textContent = `Subject: ${t.draft_subject}`;
    const body = document.createElement('p');
    body.className = 'hint';
    body.textContent = t.draft_message;
    card.append(h, sub, body);
    return card;
  }));
  const tbody = document.getElementById('citations-body');
  tbody.replaceChildren(...visCitations.map((c) => {
    const tr = document.createElement('tr');
    for (const v of [c.business_slug, c.directory, c.status, c.notes]) {
      const td = document.createElement('td');
      td.textContent = String(v ?? '');
      tr.append(td);
    }
    return tr;
  }));
}

document.querySelectorAll('[role="tab"]').forEach((tab) => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('[role="tab"]').forEach((t) => {
      const on = t === tab;
      t.setAttribute('aria-selected', on ? 'true' : 'false');
      const p = document.getElementById(t.dataset.panel);
      if (p) p.hidden = !on;
    });
  });
});

document.getElementById('btn-seed')?.addEventListener('click', async () => {
  try { await api('/seed-sample', { method: 'POST', body: JSON.stringify({ confirm: true }) }); setStatus('Seeded Sample Local Traction Pack.'); await loadAll(); } catch (e) { setStatus(e.message); }
});
document.getElementById('btn-refresh')?.addEventListener('click', () => loadAll());
$('ads-filter-q')?.addEventListener('input', () => renderAds(stateAds, stateRoasRows));
$('ads-filter-channel')?.addEventListener('change', () => renderAds(stateAds, stateRoasRows));
$('ads-filter-status')?.addEventListener('change', () => renderAds(stateAds, stateRoasRows));
$('btn-ads-clear-filters')?.addEventListener('click', clearAdsFilters);
$('traction-filter-q')?.addEventListener('input', () => renderTraction(stateTargets, stateCitations));
$('traction-filter-business')?.addEventListener('change', () => renderTraction(stateTargets, stateCitations));
$('btn-traction-clear-filters')?.addEventListener('click', clearTractionFilters);

loadAll();
