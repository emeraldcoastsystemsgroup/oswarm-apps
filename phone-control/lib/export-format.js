/**
 * -----------------------------------------------------------------------------
 * @module export-format
 */

'use strict';

const FORMULA_LEAD = /^[\s]*[=+\-@\t\r]/;
const PLATFORMS = new Set(['', 'android', 'ios']);
const FORMS = new Set(['', 'phone', 'tv']);
const OUTCOMES = new Set(['', 'ok', 'failed']);

/** Escape one CSV cell per RFC 4180 and neutralize spreadsheet formula triggers. */
function csvCell(value) {
  let text = value === null || value === undefined ? '' : String(value);
  if (FORMULA_LEAD.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

/** Validate query keys against an explicit allowlist and reject arrays. */
function checkAllowedKeys(query, allowed) {
  const src = query && typeof query === 'object' ? query : {};
  for (const key of Object.keys(src)) {
    if (!allowed.has(key)) return { ok: false, error: 'invalid_export_query', message: `Unsupported query parameter: ${key}` };
    if (Array.isArray(src[key])) return { ok: false, error: 'invalid_export_query', message: `Query ${key} must be a single value.` };
  }
  return { ok: true, src };
}

/** Parse and validate query parameters for GET /exports/devices.{csv,json}. */
function parseDevicesExportQuery(query) {
  const checked = checkAllowedKeys(query, new Set(['platform', 'form', 'q']));
  if (!checked.ok) return checked;
  const platform = String(checked.src.platform || '').trim().toLowerCase();
  const form = String(checked.src.form || '').trim().toLowerCase();
  const q = String(checked.src.q || '').trim();
  if (!PLATFORMS.has(platform)) return { ok: false, error: 'invalid_export_query', message: 'platform must be android or ios.' };
  if (!FORMS.has(form)) return { ok: false, error: 'invalid_export_query', message: 'form must be phone or tv.' };
  if (q.length > 120) return { ok: false, error: 'invalid_export_query', message: 'Filter q must be 120 characters or fewer.' };
  return { ok: true, platform, form, q };
}

/** Parse and validate query parameters for GET /exports/history.{csv,json}. */
function parseHistoryExportQuery(query) {
  const checked = checkAllowedKeys(query, new Set(['deviceId', 'action', 'outcome', 'limit']));
  if (!checked.ok) return checked;
  const deviceId = String(checked.src.deviceId || '').trim();
  const action = String(checked.src.action || '').trim().toLowerCase();
  const outcome = String(checked.src.outcome || '').trim().toLowerCase();
  const rawLimit = checked.src.limit;
  let limit = 200;
  if (rawLimit !== undefined && rawLimit !== '') {
    const parsed = Number(rawLimit);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 500) {
      return { ok: false, error: 'invalid_export_query', message: 'limit must be an integer between 1 and 500.' };
    }
    limit = parsed;
  }
  if (deviceId.length > 96) return { ok: false, error: 'invalid_export_query', message: 'deviceId is too long.' };
  if (action.length > 64) return { ok: false, error: 'invalid_export_query', message: 'action filter is too long.' };
  if (!OUTCOMES.has(outcome)) return { ok: false, error: 'invalid_export_query', message: 'outcome must be ok or failed.' };
  return { ok: true, deviceId, action, outcome, limit };
}

/** Filter saved devices by validated platform, form, and keyword. */
function filterDevices(devices, filter) {
  const needle = String(filter?.q || '').trim().toLowerCase();
  return (devices || []).filter((d) => {
    if (filter?.platform && d.platform !== filter.platform) return false;
    if (filter?.form && (d.form || 'phone') !== filter.form) return false;
    if (!needle) return true;
    const hay = [d.name, d.platform, d.form || 'phone', d.address, d.computerNodeId].join(' ').toLowerCase();
    return hay.includes(needle);
  });
}

/** Filter command history rows by validated action substring and outcome. */
function filterHistory(events, filter) {
  const actionNeedle = String(filter?.action || '').trim().toLowerCase();
  const outcome = String(filter?.outcome || '').trim().toLowerCase();
  return (events || []).filter((e) => {
    if (actionNeedle && !String(e.action || '').toLowerCase().includes(actionNeedle)) return false;
    if (outcome === 'ok' && !e.ok) return false;
    if (outcome === 'failed' && e.ok) return false;
    return true;
  });
}

/** Format saved devices as formula-safe RFC 4180 CSV with zero owner identifiers. */
function devicesToCsv(devices) {
  const lines = ['Device ID,Name,Platform,Form,Address,Computer ID,Control Enabled,Updated At'];
  for (const d of devices || []) {
    lines.push([
      csvCell(d.id || ''),
      csvCell(d.name || ''),
      csvCell(d.platform || ''),
      csvCell(d.form || 'phone'),
      csvCell(d.address || ''),
      csvCell(d.computerNodeId || ''),
      d.controlEnabled ? 'true' : 'false',
      csvCell(d.updatedAt || d.createdAt || '')
    ].join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}

/** Build allowlisted owner-secret-free JSON export of saved devices and computer bridge report summaries. */
function buildDevicesJsonExport(devices, reports, filter, exportedAt) {
  const safeDevices = (devices || []).map((d) => ({
    id: d.id,
    name: d.name,
    platform: d.platform,
    form: d.form || 'phone',
    address: d.address,
    computerNodeId: d.computerNodeId,
    controlEnabled: Boolean(d.controlEnabled),
    createdAt: d.createdAt || null,
    updatedAt: d.updatedAt || null
  }));
  const safeReports = (reports || []).map((r) => ({
    computerNodeId: r.computerNodeId,
    reportedAt: r.reportedAt || null,
    bridgeVersion: r.report?.version || null
  }));
  return {
    exportedAt: exportedAt || new Date().toISOString(),
    filter: {
      platform: filter?.platform || null,
      form: filter?.form || null,
      q: filter?.q || null
    },
    summary: {
      deviceCount: safeDevices.length,
      controlEnabledCount: safeDevices.filter((d) => d.controlEnabled).length,
      computerReportCount: safeReports.length
    },
    devices: safeDevices,
    computerReports: safeReports
  };
}

/** Format command history as formula-safe RFC 4180 CSV with zero owner identifiers. */
function historyToCsv(events) {
  const lines = ['Timestamp,Event ID,Device ID,Computer ID,Action,Outcome,Exit Code,Summary,Error'];
  for (const e of events || []) {
    const code = Number.isInteger(e.exitCode) ? String(e.exitCode) : '';
    lines.push([
      csvCell(e.createdAt || ''),
      csvCell(e.id || ''),
      csvCell(e.phoneId || ''),
      csvCell(e.computerNodeId || ''),
      csvCell(e.action || ''),
      e.ok ? 'ok' : 'failed',
      code,
      csvCell(e.summary || ''),
      csvCell(e.error || '')
    ].join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}

/** Build allowlisted owner-secret-free JSON export of command history. */
function buildHistoryJsonExport(events, filter, exportedAt) {
  const safeEvents = (events || []).map((e) => ({
    id: e.id,
    phoneId: e.phoneId || null,
    computerNodeId: e.computerNodeId,
    action: e.action,
    summary: e.summary,
    ok: Boolean(e.ok),
    exitCode: Number.isInteger(e.exitCode) ? e.exitCode : null,
    error: e.error || null,
    createdAt: e.createdAt || null
  }));
  const okCount = safeEvents.filter((e) => e.ok).length;
  return {
    exportedAt: exportedAt || new Date().toISOString(),
    filter: {
      deviceId: filter?.deviceId || null,
      action: filter?.action || null,
      outcome: filter?.outcome || null,
      limit: filter?.limit || 200
    },
    summary: {
      total: safeEvents.length,
      ok: okCount,
      failed: safeEvents.length - okCount
    },
    events: safeEvents
  };
}

/** Build owner-secret-free fleet summary combining saved devices, computer bridge reports, and command history. */
function buildFleetSummary(allDevices, matchedDevices, reports, events, filter, generatedAt) {
  const safeAll = Array.isArray(allDevices) ? allDevices : [];
  const safeMatched = Array.isArray(matchedDevices) ? matchedDevices : [];
  const safeReports = Array.isArray(reports) ? reports : [];
  const safeEvents = Array.isArray(events) ? events : [];
  const byPlatform = { android: 0, ios: 0 };
  const byForm = { phone: 0, tv: 0 };
  let controlEnabled = 0;
  for (const d of safeMatched) {
    if (d.controlEnabled) controlEnabled += 1;
    if (d.platform === 'android') byPlatform.android += 1;
    else if (d.platform === 'ios') byPlatform.ios += 1;
    if ((d.form || 'phone') === 'tv') byForm.tv += 1;
    else byForm.phone += 1;
  }
  const okCount = safeEvents.filter((e) => Boolean(e.ok)).length;
  const latestReportedAt = safeReports.map((r) => r.reportedAt).filter(Boolean).sort().pop() || null;
  const latestEventAt = safeEvents.map((e) => e.createdAt).filter(Boolean).sort().pop() || null;
  return {
    schema: 'oshal.phone-control.summary.v1',
    generatedAt: generatedAt || new Date().toISOString(),
    filter: {
      platform: filter?.platform || null,
      form: filter?.form || null,
      q: filter?.q || null
    },
    devices: {
      total: safeAll.length,
      matched: safeMatched.length,
      controlEnabled,
      controlDisabled: safeMatched.length - controlEnabled,
      byPlatform,
      byForm
    },
    computerReports: { total: safeReports.length, latestReportedAt },
    history: {
      total: safeEvents.length,
      ok: okCount,
      failed: safeEvents.length - okCount,
      latestEventAt
    }
  };
}

module.exports = {
  csvCell,
  parseDevicesExportQuery,
  parseHistoryExportQuery,
  filterDevices,
  filterHistory,
  devicesToCsv,
  buildDevicesJsonExport,
  historyToCsv,
  buildHistoryJsonExport,
  buildFleetSummary
};
