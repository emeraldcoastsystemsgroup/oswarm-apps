/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                  | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1   | maintainer@emeraldcoastsystemsgroup.com | 1.82.0: client controller for the History screen (`GET /history`, `POST /history/sweep`), rendering summary statistics, outcome filtering, instant search across company/req/job ID/title, and 1-click 90-day retention cleanup.
 */
(() => {
  'use strict';
  const API = '/api/career-hunter';
  const $ = (id) => document.getElementById(id);
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  let data = { retentionDays: 90, lastPurgedAt: null, stats: { total: 0, submitted: 0, failed: 0, removed: 0, pendingOver90Days: 0 }, items: [] };
  let outcomeFilter = '';
  let queryText = '';

  function fmtDay(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  }

  function renderStats() {
    const s = data.stats || {};
    const box = $('historyStats');
    if (!box) return;
    box.innerHTML = [
      [s.total || 0, 'Total archived'],
      [s.submitted || 0, 'Submitted'],
      [s.failed || 0, 'Failed'],
      [s.removed || 0, 'Removed / 90d expired'],
    ].map(([n, lbl]) => `<div class="ch-stat"><span class="ch-stat-n">${esc(n)}</span><span class="ch-stat-lbl">${esc(lbl)}</span></div>`).join('');
    const btn = $('sweepBtn');
    if (btn && !btn.disabled) {
      btn.textContent = s.pendingOver90Days > 0 ? `Run 90-day cleanup (${s.pendingOver90Days} ready)` : 'Run 90-day cleanup now';
    }
  }

  function filteredItems() {
    const q = queryText.trim().toLowerCase();
    return (data.items || []).filter((item) => {
      if (outcomeFilter && item.outcome !== outcomeFilter) return false;
      if (!q) return true;
      const hay = `${item.postingId} ${item.req || ''} ${item.company || ''} ${item.title || ''} ${item.detail || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }

  function renderList() {
    const host = $('historyHost');
    if (!host) return;
    const rows = filteredItems();
    if (!rows.length) {
      host.innerHTML = `<div class="ck-empty"><h2>${(data.items || []).length ? 'No history records match this filter' : 'No archived jobs yet'}</h2>`
        + `<p>${(data.items || []).length ? 'Clear the search or outcome filter above to see all records.' : 'When you archive a job or a job passes 90 days, its résumé files are deleted and its summary record appears here.'}</p></div>`;
      return;
    }
    const trs = rows.map((r) => `<tr data-history-id="${esc(r.postingId)}">`
      + `<td class="ch-mono">${esc(r.postingId)}</td>`
      + `<td class="ch-mono">${esc(r.req || '—')}</td>`
      + `<td><b>${esc(r.company)}</b></td>`
      + `<td>${esc(r.title)}</td>`
      + `<td><span class="ch-badge" data-outcome="${esc(r.outcome)}">${esc(r.detail || r.outcome)}</span></td>`
      + `<td>${esc(fmtDay(r.eventAt))}</td>`
      + `<td>${esc(fmtDay(r.archivedAt))}</td></tr>`).join('');
    const cards = rows.map((r) => `<li class="ch-card" data-history-id="${esc(r.postingId)}">`
      + `<div class="ch-card-head"><p class="ch-card-co">${esc(r.company)}</p><span class="ch-badge" data-outcome="${esc(r.outcome)}">${esc(r.detail || r.outcome)}</span></div>`
      + `<p class="ch-card-title">${esc(r.title)}</p>`
      + `<p class="ch-card-meta">Job ${esc(r.postingId)} · ${esc(r.req || 'No req')} · ${esc(fmtDay(r.eventAt))} · Archived ${esc(fmtDay(r.archivedAt))}</p></li>`).join('');
    host.innerHTML = `<div class="jt-scroll ch-table-wrap"><table class="ch-table"><thead><tr>`
      + `<th scope="col">Job ID</th><th scope="col">Req #</th><th scope="col">Company</th><th scope="col">Title</th><th scope="col">Outcome</th><th scope="col">Date</th><th scope="col">Archived</th>`
      + `</tr></thead><tbody>${trs}</tbody></table></div><ul class="ch-cards" aria-label="Archived jobs">${cards}</ul>`;
  }

  function say(msg) {
    const el = $('historyMessage');
    if (el) el.textContent = msg;
  }

  async function load() {
    try {
      const r = await fetch(`${API}/history`, { cache: 'no-store' });
      const body = await r.json().catch(() => ({}));
      if (!r.ok) throw Error(body.error || `HTTP ${r.status}`);
      data = body;
      renderStats();
      renderList();
      const last = data.lastPurgedAt ? `Last 90-day cleanup: ${fmtDay(data.lastPurgedAt)}.` : '90-day retention active: jobs older than 90 days are archived automatically.';
      say(last);
    } catch (err) {
      say(`Could not load history: ${err.message}`);
    }
  }

  $('outcomeTabs')?.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-outcome]');
    if (!btn) return;
    outcomeFilter = btn.dataset.outcome || '';
    for (const tab of $('outcomeTabs').querySelectorAll('button[role="tab"]')) {
      tab.setAttribute('aria-selected', String((tab.dataset.outcome || '') === outcomeFilter));
    }
    renderList();
  });

  $('historySearch')?.addEventListener('input', (e) => {
    queryText = e.target.value || '';
    renderList();
  });

  $('sweepBtn')?.addEventListener('click', async () => {
    const btn = $('sweepBtn');
    if (!btn || btn.disabled) return;
    btn.disabled = true;
    say('Running 90-day cleanup…');
    try {
      const r = await fetch(`${API}/history/sweep`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      const out = await r.json().catch(() => ({}));
      if (!r.ok) throw Error(out.error || `HTTP ${r.status}`);
      await load();
      say(out.archived > 0
        ? `Archived ${out.archived} ${out.archived === 1 ? 'job' : 'jobs'} older than 90 days and cleaned up ${out.purgedFiles || 0} artifact sets.`
        : 'All active jobs are within 90 days — nothing needed cleanup.');
    } catch (err) {
      say(`90-day cleanup failed: ${err.message}`);
    } finally {
      btn.disabled = false;
      renderStats();
    }
  });

  void load();
})();
