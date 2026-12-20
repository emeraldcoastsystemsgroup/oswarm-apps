'use strict';

const VALID_STATUS = new Set(['applied', 'interview', 'offer', 'rejected']);
const VALID_CONFIRM = new Set(['confirmed', 'missing', 'waiting']);

const CSV_HEADERS = [
  'posting_id', 'company', 'title', 'status', 'source', 'site',
  'submitted_at', 'confirm_state', 'confirmed_at', 'confirm_delay_min',
  'outcome_kind', 'outcome_stage', 'outcome_at', 'response_days',
  'closed_at', 'closed_reason', 'messages',
];

/** @description Parse and validate export query filters. @param {Record<string,unknown>} query @returns {{format:string,q:string,status:string,confirm:string,error?:string}} */
function parseExportFilters(query) {
  const rawFormat = String(query?.format ?? 'csv').trim().toLowerCase() || 'csv';
  if (rawFormat !== 'csv' && rawFormat !== 'json') {
    return { format: 'csv', q: '', status: '', confirm: '', error: 'Choose csv or json format.' };
  }
  const rawStatus = String(query?.status || '').trim().toLowerCase();
  const rawConfirm = String(query?.confirm || '').trim().toLowerCase();
  const q = String(query?.q || '').trim().slice(0, 120);
  return {
    format: rawFormat,
    q,
    status: VALID_STATUS.has(rawStatus) ? rawStatus : '',
    confirm: VALID_CONFIRM.has(rawConfirm) ? rawConfirm : '',
  };
}

/** @description Project one lifecycle entry onto a credential-free, internal-ID-free export row. @returns {object} */
function sanitizeRow(id, entry) {
  const app = entry || {};
  return {
    postingId: Number(id),
    company: String(app.company || ''),
    title: String(app.title || ''),
    status: String(app.status || ''),
    source: String(app.source || ''),
    site: String(app.site || ''),
    submittedAt: app.submittedAt || null,
    confirmState: String(app.confirmState || ''),
    confirmedAt: app.confirmation?.at || null,
    confirmDelayMin: Number.isFinite(app.confirmation?.delayMin) ? app.confirmation.delayMin : null,
    outcomeKind: app.outcome?.kind || null,
    outcomeStage: app.outcome?.stage || null,
    outcomeAt: app.outcome?.at || null,
    responseDays: Number.isFinite(app.responseDays) ? app.responseDays : null,
    closedAt: app.closed?.at || null,
    closedReason: app.closed?.reason || null,
    messages: Number.isFinite(app.messages) ? app.messages : 0,
  };
}

/** @description Filter and sort the caller's lifecycle application entries (newest submission first). @returns {Array<object>} */
function listFilteredApplications(viewData, filters = {}) {
  const map = viewData && viewData.applications && typeof viewData.applications === 'object'
    ? viewData.applications : {};
  const q = String(filters.q || '').trim().toLowerCase();
  const status = String(filters.status || '').trim().toLowerCase();
  const confirm = String(filters.confirm || '').trim().toLowerCase();
  const rows = [];
  for (const [id, entry] of Object.entries(map)) {
    const row = sanitizeRow(id, entry);
    if (status && row.status !== status) continue;
    if (confirm && row.confirmState !== confirm) continue;
    if (q) {
      const hay = [
        row.title, row.company, row.site, row.status, row.confirmState,
        row.outcomeKind, row.closedReason, entry?.confirmation?.subject, entry?.outcome?.subject,
      ].filter(Boolean).join(' ').toLowerCase();
      if (!hay.includes(q)) continue;
    }
    rows.push(row);
  }
  return rows.sort((a, b) => String(b.submittedAt || '').localeCompare(String(a.submittedAt || ''))
    || b.postingId - a.postingId);
}

/** @description Format one RFC-4180 CSV cell with spreadsheet formula-injection neutralization. @returns {string} */
function csvCell(value) {
  const raw = value == null ? '' : String(value);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** @description Render filtered lifecycle rows as formula-safe RFC-4180 CSV. @returns {string} */
function toCsv(rows) {
  const lines = [CSV_HEADERS.join(',')];
  for (const r of rows || []) {
    lines.push([
      r.postingId, r.company, r.title, r.status, r.source, r.site,
      r.submittedAt || '', r.confirmState, r.confirmedAt || '',
      r.confirmDelayMin == null ? '' : r.confirmDelayMin,
      r.outcomeKind || '', r.outcomeStage || '', r.outcomeAt || '',
      r.responseDays == null ? '' : r.responseDays,
      r.closedAt || '', r.closedReason || '', r.messages,
    ].map(csvCell).join(','));
  }
  return lines.join('\r\n');
}

/** @description Build credential-free JSON export payload for Application tracking. @returns {object} */
function toJsonReport(viewData, rows, filters, nowMs = Date.now()) {
  const total = viewData?.applications ? Object.keys(viewData.applications).length : 0;
  return {
    exportedAt: new Date(nowMs).toISOString(),
    total,
    filteredCount: rows.length,
    filters: { q: filters.q || '', status: filters.status || '', confirm: filters.confirm || '' },
    metrics: viewData?.metrics || null,
    applications: rows,
  };
}

/** @description Safe attachment filename for the export format and UTC date. @returns {string} */
function exportFilename(format, nowMs = Date.now()) {
  const date = new Date(nowMs).toISOString().slice(0, 10);
  return `career-applications-${date}.${format === 'json' ? 'json' : 'csv'}`;
}

module.exports = {
  CSV_HEADERS,
  csvCell,
  exportFilename,
  listFilteredApplications,
  parseExportFilters,
  sanitizeRow,
  toCsv,
  toJsonReport,
};
