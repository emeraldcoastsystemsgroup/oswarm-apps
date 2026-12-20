/**
 * -----------------------------------------------------------------------------
 * @module camera-ops-tools
 */
(function () {
  'use strict';

  const uiState = {
    capQ: '',
    capKind: '',
    auditOutcome: '',
    auditQ: '',
    lastCamId: '',
    lastCaptures: [],
    lastOpts: null,
    auditEntries: [],
    auditLoaded: false,
  };

  /** Build a native attachment URL for captures CSV/JSON matching current filters. */
  function buildCapturesExportHref(kind, cameraId) {
    const params = new URLSearchParams();
    if (cameraId) params.set('cameraId', cameraId);
    if (uiState.capKind) params.set('kind', uiState.capKind);
    if (uiState.capQ.trim()) params.set('q', uiState.capQ.trim());
    const qs = params.toString();
    return `/api/camera/captures/export.${kind}${qs ? `?${qs}` : ''}`;
  }

  /** Build a native attachment URL for operator command audit CSV/JSON matching current filters. */
  function buildAuditExportHref(ext, cameraId) {
    const params = new URLSearchParams();
    if (cameraId) params.set('cameraId', cameraId);
    if (uiState.auditOutcome) params.set('outcome', uiState.auditOutcome);
    if (uiState.auditQ.trim()) params.set('q', uiState.auditQ.trim());
    const qs = params.toString();
    return `/api/camera/audit/export.${ext}${qs ? `?${qs}` : ''}`;
  }

  /** Filter captures client-side by kind and case-insensitive substring query. */
  function filterCaptures(list) {
    const kind = uiState.capKind.trim().toLowerCase();
    const q = uiState.capQ.trim().toLowerCase();
    return (list || []).filter((c) => {
      const ck = String(c.kind || 'photo').trim().toLowerCase();
      if (kind && ck !== kind) return false;
      if (!q) return true;
      return [c.path, ck].map((v) => String(v || '').toLowerCase()).join(' ').includes(q);
    });
  }

  /** Create the Captures filter/export toolbar once above #capList. */
  function ensureCapturesTools() {
    const list = document.getElementById('capList');
    if (!list || !list.parentElement) return null;
    let bar = document.getElementById('capTools');
    if (bar) return bar;
    bar = document.createElement('div');
    bar.id = 'capTools';
    bar.className = 'ops-tools';

    const row = document.createElement('div');
    row.className = 'ops-tool-row';
    const search = document.createElement('input');
    search.id = 'capFilter';
    search.type = 'search';
    search.placeholder = 'Filter captures by file name…';
    search.setAttribute('aria-label', 'Filter captures');
    search.oninput = () => { uiState.capQ = search.value; rerenderCaptures(); };

    const kindSel = document.createElement('select');
    kindSel.id = 'capKindFilter';
    kindSel.setAttribute('aria-label', 'Filter captures by kind');
    for (const [val, label] of [['', 'All kinds'], ['photo', 'Photos'], ['video', 'Videos'], ['timelapse', 'Timelapses']]) {
      const opt = document.createElement('option');
      opt.value = val; opt.textContent = label; kindSel.appendChild(opt);
    }
    kindSel.onchange = () => { uiState.capKind = kindSel.value; rerenderCaptures(); };

    const csv = document.createElement('a');
    csv.id = 'capExportCsv'; csv.className = 'btn'; csv.textContent = 'Export CSV';
    const json = document.createElement('a');
    json.id = 'capExportJson'; json.className = 'btn'; json.textContent = 'Export JSON';
    row.append(search, kindSel, csv, json);

    const summary = document.createElement('p');
    summary.id = 'capSummary';
    summary.className = 'muted ops-summary';
    summary.setAttribute('role', 'status');
    bar.append(row, summary);
    list.parentElement.insertBefore(bar, list);
    return bar;
  }

  /** Create the Command history panel once inside #screenCameras right column. */
  function ensureAuditPanel() {
    const eventsEl = document.getElementById('events');
    if (!eventsEl || !eventsEl.parentElement || !eventsEl.parentElement.parentElement) return null;
    let panel = document.getElementById('auditPanel');
    if (panel) return panel;
    panel = document.createElement('div');
    panel.id = 'auditPanel';
    panel.className = 'panel-box';

    const h2 = document.createElement('h2');
    h2.textContent = 'Command history';
    const row = document.createElement('div');
    row.className = 'ops-tool-row';

    const search = document.createElement('input');
    search.id = 'auditFilter';
    search.type = 'search';
    search.placeholder = 'Filter commands by op or camera…';
    search.setAttribute('aria-label', 'Filter command history');
    search.oninput = () => { uiState.auditQ = search.value; renderAuditList(); syncAuditLinks(); };

    const outcomeSel = document.createElement('select');
    outcomeSel.id = 'auditOutcomeFilter';
    outcomeSel.setAttribute('aria-label', 'Filter command history by outcome');
    for (const [val, label] of [['', 'All outcomes'], ['ok', 'Accepted'], ['rejected', 'Refused']]) {
      const opt = document.createElement('option');
      opt.value = val; opt.textContent = label; outcomeSel.appendChild(opt);
    }
    outcomeSel.onchange = () => { uiState.auditOutcome = outcomeSel.value; renderAuditList(); syncAuditLinks(); };

    const csv = document.createElement('a');
    csv.id = 'auditExportCsv'; csv.className = 'btn'; csv.textContent = 'Export audit CSV';
    const json = document.createElement('a');
    json.id = 'auditExportJson'; json.className = 'btn'; json.textContent = 'Export audit JSON';
    row.append(search, outcomeSel, csv, json);

    const summary = document.createElement('p');
    summary.id = 'auditSummary'; summary.className = 'muted ops-summary'; summary.setAttribute('role', 'status');
    const list = document.createElement('div');
    list.id = 'auditList'; list.className = 'events';

    panel.append(h2, row, summary, list);
    eventsEl.parentElement.parentElement.appendChild(panel);
    return panel;
  }

  /** Update native download links for captures exports. */
  function syncCapturesLinks() {
    const csv = document.getElementById('capExportCsv');
    const json = document.getElementById('capExportJson');
    if (csv) csv.href = buildCapturesExportHref('csv', uiState.lastCamId);
    if (json) json.href = buildCapturesExportHref('json', uiState.lastCamId);
  }

  /** Update native download links for command audit CSV and JSON exports. */
  function syncAuditLinks() {
    const csv = document.getElementById('auditExportCsv');
    const json = document.getElementById('auditExportJson');
    if (csv) csv.href = buildAuditExportHref('csv', uiState.lastCamId);
    if (json) json.href = buildAuditExportHref('json', uiState.lastCamId);
  }

  /** Re-render filtered captures via the caller's safe DOM item builder. */
  function rerenderCaptures() {
    if (uiState.lastOpts) renderCaptures(uiState.lastOpts);
  }

  /** Render captures filter bar, honest summary, and filtered capture cards. */
  function renderCaptures(opts) {
    uiState.lastOpts = opts;
    uiState.lastCamId = opts.cameraId || '';
    uiState.lastCaptures = Array.isArray(opts.captures) ? opts.captures : [];
    const box = document.getElementById('capList');
    if (!box) return;
    ensureCapturesTools();
    syncCapturesLinks();
    const visible = filterCaptures(uiState.lastCaptures);
    const summary = document.getElementById('capSummary');
    if (summary) {
      summary.textContent = !uiState.lastCaptures.length
        ? ''
        : visible.length === uiState.lastCaptures.length
          ? `${uiState.lastCaptures.length} ${uiState.lastCaptures.length === 1 ? 'capture' : 'captures'} reported`
          : `Showing ${visible.length} of ${uiState.lastCaptures.length} captures`;
    }
    if (!uiState.lastCaptures.length) {
      const empty = document.createElement('div');
      empty.className = 'muted'; empty.textContent = 'No captures yet.';
      box.replaceChildren(empty);
      return;
    }
    if (!visible.length) {
      const empty = document.createElement('div');
      empty.className = 'muted'; empty.textContent = 'No captures match this filter.';
      box.replaceChildren(empty);
      return;
    }
    box.replaceChildren(...visible.map((c) => opts.buildItem(c)));
  }

  /** Render an honest Fleet Health summary strip above #fleetList without innerHTML. */
  function renderFleetHealth(fleet) {
    const list = document.getElementById('fleetList');
    if (!list || !list.parentElement) return;
    let strip = document.getElementById('fleetHealthStrip');
    const items = Array.isArray(fleet) ? fleet : [];
    if (!items.length) { if (strip) strip.hidden = true; return; }
    if (!strip) {
      strip = document.createElement('div');
      strip.id = 'fleetHealthStrip';
      strip.className = 'fleet-health';
      strip.setAttribute('role', 'status');
      list.parentElement.insertBefore(strip, list);
    }
    strip.hidden = false;
    const online = items.filter((f) => f && f.online).length;
    const rec = items.filter((f) => f && f.online && f.telemetry && f.telemetry.recording === true).length;
    const batts = items
      .filter((f) => f && f.online && f.telemetry && f.telemetry.batteryPct !== null && f.telemetry.batteryPct !== undefined && Number.isFinite(Number(f.telemetry.batteryPct)))
      .map((f) => Math.round(Number(f.telemetry.batteryPct)));
    const chips = [
      { label: `Online ${online}/${items.length}`, cls: online > 0 ? 'fleet-stat ok' : 'fleet-stat' },
    ];
    if (rec > 0) chips.push({ label: `Recording ${rec}`, cls: 'fleet-stat rec' });
    if (batts.length > 0) chips.push({ label: `Min battery ${Math.min(...batts)}%`, cls: 'fleet-stat' });
    strip.replaceChildren(...chips.map((c) => {
      const span = document.createElement('span');
      span.className = c.cls; span.textContent = c.label;
      return span;
    }));
  }

  /** Render the filtered operator command history entries without innerHTML. */
  function renderAuditList() {
    const list = document.getElementById('auditList');
    const summary = document.getElementById('auditSummary');
    if (!list) return;
    const q = uiState.auditQ.trim().toLowerCase();
    const rows = uiState.auditEntries.filter((e) => {
      if (uiState.auditOutcome && e.outcome !== uiState.auditOutcome) return false;
      if (!q) return true;
      return [e.cameraId, e.op, e.outcome].map((v) => String(v || '').toLowerCase()).join(' ').includes(q);
    });
    if (summary) {
      const ok = rows.filter((e) => e.outcome === 'ok').length;
      const rej = rows.filter((e) => e.outcome === 'rejected').length;
      summary.textContent = rows.length ? `${rows.length} commands (${ok} accepted, ${rej} refused)` : '';
    }
    if (!rows.length) {
      const empty = document.createElement('div');
      empty.className = 'muted';
      empty.textContent = uiState.auditLoaded ? 'No recorded commands match this filter.' : 'Command history unavailable.';
      list.replaceChildren(empty);
      return;
    }
    const nodes = rows.map((entry) => {
      const div = document.createElement('div');
      div.className = 'ev ' + (entry.outcome === 'rejected' ? 'warn' : 'info');
      const when = entry.createdAt ? new Date(entry.createdAt).toLocaleTimeString() : '';
      const status = entry.outcome === 'rejected' ? 'refused' : 'accepted';
      div.textContent = `${when ? `${when} — ` : ''}${entry.cameraId || 'camera'} · ${entry.op || 'command'} (${status})`;
      return div;
    });
    list.replaceChildren(...nodes);
  }

  /** Fetch the signed-in operator's command audit log for the selected camera (Cameras screen only). */
  async function refreshAudit(cameraId) {
    uiState.lastCamId = cameraId || '';
    ensureAuditPanel();
    syncAuditLinks();
    try {
      const qs = cameraId ? `?cameraId=${encodeURIComponent(cameraId)}&limit=50` : '?limit=50';
      const res = await fetch(`/api/camera/audit${qs}`, { credentials: 'same-origin', cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      uiState.auditEntries = Array.isArray(data.entries) ? data.entries : [];
      uiState.auditLoaded = true;
      renderAuditList();
    } catch {
      /* transient — keep prior entries */
    }
  }

  window.CameraOpsTools = { renderCaptures, refreshAudit, renderFleetHealth };
})();
