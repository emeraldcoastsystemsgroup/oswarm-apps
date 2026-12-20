
const STATUS_OPTIONS = [
  { value: '', label: 'All statuses' },
  { value: 'draft', label: 'Draft' },
  { value: 'ready', label: 'Ready' },
  { value: 'completed', label: 'Completed' },
  { value: 'flown', label: 'Flown' },
  { value: 'aborted', label: 'Aborted' },
  { value: 'failed', label: 'Failed' },
];

const SOURCE_OPTIONS = [
  { value: '', label: 'All sources' },
  { value: 'manual', label: 'Manual' },
  { value: 'concierge', label: 'Operator chat' },
  { value: 'drone-relay', label: 'Drone Relay' },
  { value: 'pattern', label: 'Show pattern' },
  { value: 'show', label: 'Show timeline' },
];

const STYLE_ID = 'droneMissionsExportStyles';

function ensureStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = [
    '.dr-exp-bar{display:flex;flex-direction:column;gap:8px;margin-bottom:10px;padding:10px;border:1px solid var(--dr-border,#2a3548);border-radius:10px;background:var(--dr-panel-2,rgba(255,255,255,.03));}',
    '.dr-exp-row{display:flex;flex-wrap:wrap;gap:6px;align-items:center;}',
    '.dr-exp-summary{font-size:12px;color:var(--dr-muted,#94a3b8);}',
    '.dr-exp-chips{display:flex;flex-wrap:wrap;gap:5px;}',
    '.dr-exp-chip{display:inline-flex;align-items:center;padding:2px 8px;border-radius:6px;font-size:11.5px;font-weight:600;border:1px solid var(--dr-border,#2a3548);background:var(--dr-bg,#0f172a);color:var(--dr-muted,#cbd5e1);}',
    '.dr-exp-input,.dr-exp-select{min-height:36px;padding:6px 8px;border-radius:8px;border:1px solid var(--dr-border,#2a3548);background:var(--dr-bg,#0f172a);color:inherit;font:inherit;font-size:13px;}',
    '.dr-exp-input{flex:1 1 130px;min-width:120px;}',
    '.dr-exp-link,.dr-exp-btn{display:inline-flex;align-items:center;justify-content:center;text-decoration:none;min-height:36px;padding:0 12px;border-radius:8px;border:1px solid var(--dr-border,#2a3548);background:transparent;color:inherit;font:inherit;font-size:12.5px;font-weight:600;cursor:pointer;}',
    '.dr-exp-btn:disabled{opacity:.45;cursor:default;}',
    '.dr-exp-bar :is(input,select,a,button):focus-visible{outline:2px solid var(--dr-accent,#38bdf8);outline-offset:2px;}',
    '.mission-row[hidden]{display:none !important;}',
    '@media (max-width:640px){.dr-exp-input,.dr-exp-select,.dr-exp-link,.dr-exp-btn{min-height:44px;font-size:16px;padding:0 12px;}.dr-exp-select,.dr-exp-link,.dr-exp-btn{font-size:14px;}}',
  ].join('');
  document.head.append(style);
}

function el(tag, attrs, text) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) node.setAttribute(k, v);
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

/** Build native GET CSV or JSON export URL carrying active status, source, and search filters. */
export function buildMissionExportUrl(status, source, q, format = 'csv') {
  const ext = format === 'json' ? 'json' : 'csv';
  const params = new URLSearchParams();
  if (status) params.set('status', status);
  if (source) params.set('source', source);
  if (q) params.set('q', q);
  const qs = params.toString();
  return qs ? `/api/drone/missions/export.${ext}?${qs}` : `/api/drone/missions/export.${ext}`;
}

function renderMissionChips(chipsEl, matched, totalCount) {
  let drafts = 0;
  let fleets = 0;
  let wps = 0;
  for (const m of matched) {
    if (String(m.status || '').toLowerCase() === 'draft') drafts += 1;
    const shape = missionShape(m.plan);
    if (shape.kind === 'fleet' || shape.kind === 'show') fleets += 1;
    wps += shape.count;
  }
  const nodes = [
    el('span', { class: 'dr-exp-chip' }, matched.length === totalCount ? `${totalCount} shown` : `${matched.length} of ${totalCount} shown`),
  ];
  if (drafts) nodes.push(el('span', { class: 'dr-exp-chip' }, `${drafts} draft`));
  if (fleets) nodes.push(el('span', { class: 'dr-exp-chip' }, `${fleets} fleet/show`));
  nodes.push(el('span', { class: 'dr-exp-chip' }, `${wps} ${wps === 1 ? 'waypoint' : 'waypoints'}`));
  chipsEl.replaceChildren(...nodes);
}

function missionShape(plan) {
  if (plan && plan.kind === 'show' && Array.isArray(plan.cues)) {
    return { kind: 'show', count: plan.cues.length };
  }
  if (plan && Array.isArray(plan.assignments)) {
    const count = plan.assignments.reduce((sum, a) => sum + (Array.isArray(a.waypoints) ? a.waypoints.length : 0), 0);
    return { kind: 'fleet', count };
  }
  return { kind: 'single', count: plan && Array.isArray(plan.waypoints) ? plan.waypoints.length : 0 };
}

/** Format a compact plain-language summary of filtered saved missions. */
export function formatMissionsSummary(missions) {
  let drafts = 0;
  let fleets = 0;
  let wps = 0;
  for (const m of missions) {
    if (String(m.status || '').toLowerCase() === 'draft') drafts += 1;
    const shape = missionShape(m.plan);
    if (shape.kind === 'fleet' || shape.kind === 'show') fleets += 1;
    wps += shape.count;
  }
  const parts = [`${missions.length} ${missions.length === 1 ? 'mission' : 'missions'}`];
  if (drafts) parts.push(`${drafts} draft`);
  if (fleets) parts.push(`${fleets} fleet/show`);
  parts.push(`${wps} ${wps === 1 ? 'waypoint' : 'waypoints'}`);
  return parts.join(' · ');
}

function applyFilter(listHost, missions, status, source, q) {
  const needle = String(q || '').trim().toLowerCase();
  const visibleIds = new Set();
  const matched = missions.filter((m) => {
    const st = String(m.status || '').toLowerCase();
    const src = String(m.source || '').toLowerCase();
    if (status && st !== status) return false;
    if (source && src !== source) return false;
    if (needle) {
      const hay = `${m.name || ''} ${m.mission_id || ''} ${st} ${src} ${missionShape(m.plan).kind}`.toLowerCase();
      if (!hay.includes(needle)) return false;
    }
    visibleIds.add(String(m.mission_id || ''));
    return true;
  });
  for (const row of listHost ? Array.from(listHost.querySelectorAll('.mission-row')) : []) {
    row.hidden = !visibleIds.has(String(row.getAttribute('data-mission-id') || ''));
  }
  return matched;
}

function createMissionControls() {
  const searchIn = el('input', { type: 'search', class: 'dr-exp-input', id: 'droneMissionSearch', placeholder: 'Filter missions…', maxlength: '120', 'aria-label': 'Filter saved missions' });
  const statusSel = el('select', { class: 'dr-exp-select', id: 'droneMissionStatusFilter', 'aria-label': 'Filter missions by status' });
  for (const o of STATUS_OPTIONS) statusSel.append(el('option', { value: o.value }, o.label));
  const sourceSel = el('select', { class: 'dr-exp-select', id: 'droneMissionSourceFilter', 'aria-label': 'Filter missions by source' });
  for (const o of SOURCE_OPTIONS) sourceSel.append(el('option', { value: o.value }, o.label));
  const clearBtn = el('button', { type: 'button', class: 'dr-exp-btn', id: 'droneMissionClearBtn', disabled: 'true' }, 'Clear');
  const exportCsvLink = el('a', { class: 'dr-exp-link', id: 'droneExportMissionsCsv', href: buildMissionExportUrl('', '', '', 'csv') }, 'Export CSV');
  const exportJsonLink = el('a', { class: 'dr-exp-link', id: 'droneExportMissionsJson', href: buildMissionExportUrl('', '', '', 'json') }, 'Export JSON');
  return { searchIn, statusSel, sourceSel, clearBtn, exportCsvLink, exportJsonLink };
}

/** Mount or refresh the saved missions filter, search, and native CSV/JSON export toolbar. */
export function mountMissionsExportToolbar(host, options) {
  if (!host) return;
  ensureStyles();
  const { missions, listHost } = options || {};
  const items = Array.isArray(missions) ? missions : [];
  host.replaceChildren();
  if (!items.length) return;

  const bar = el('div', { class: 'dr-exp-bar', id: 'droneMissionsExportBar' });
  const summaryEl = el('div', { class: 'dr-exp-summary', id: 'droneMissionsSummary', role: 'status', 'aria-live': 'polite' });
  const chipsEl = el('div', { class: 'dr-exp-chips', id: 'droneMissionsSummaryChips' });
  const ctl = createMissionControls();

  const sync = () => {
    const status = ctl.statusSel.value;
    const source = ctl.sourceSel.value;
    const q = ctl.searchIn.value.trim();
    const matched = applyFilter(listHost, items, status, source, q);
    summaryEl.textContent = formatMissionsSummary(matched);
    renderMissionChips(chipsEl, matched, items.length);
    ctl.clearBtn.disabled = !(status || source || q);
    ctl.exportCsvLink.setAttribute('href', buildMissionExportUrl(status, source, q, 'csv'));
    ctl.exportJsonLink.setAttribute('href', buildMissionExportUrl(status, source, q, 'json'));
  };
  const resetAll = () => { ctl.searchIn.value = ''; ctl.statusSel.value = ''; ctl.sourceSel.value = ''; sync(); };

  ctl.searchIn.addEventListener('input', sync);
  ctl.searchIn.addEventListener('keydown', (e) => { if (e.key === 'Escape' && (ctl.searchIn.value || ctl.statusSel.value || ctl.sourceSel.value)) { e.preventDefault(); resetAll(); } });
  ctl.statusSel.addEventListener('change', sync);
  ctl.sourceSel.addEventListener('change', sync);
  ctl.clearBtn.addEventListener('click', resetAll);

  const row1 = el('div', { class: 'dr-exp-row' }); row1.append(ctl.searchIn, ctl.clearBtn);
  const row2 = el('div', { class: 'dr-exp-row' }); row2.append(ctl.statusSel, ctl.sourceSel);
  const row3 = el('div', { class: 'dr-exp-row' }); row3.append(ctl.exportCsvLink, ctl.exportJsonLink);
  bar.append(summaryEl, chipsEl, row1, row2, row3);
  host.append(bar);
  sync();
}
