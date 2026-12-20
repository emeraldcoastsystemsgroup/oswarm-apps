'use strict';

const VALID_ACTIONS = new Set(['go-on', 'approve-again', 'open', 'none']);

const CSV_HEADERS = [
  'posting_id', 'req', 'company', 'title', 'site', 'host',
  'ended_at', 'from', 'action', 'captcha_blocked', 'pinned',
  'what', 'next', 'url',
];

function safeHttpUrl(raw) {
  if (typeof raw !== 'string' || !/\S/.test(raw)) return '';
  try {
    const u = new URL(raw.trim());
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : '';
  } catch { return ''; }
}

/** @description Parse and validate Failed export query filters. @returns {{format:string,q:string,action:string,captcha:string,error?:string}} */
function parseExportFilters(query) {
  const rawFormat = String(query?.format ?? 'csv').trim().toLowerCase() || 'csv';
  if (rawFormat !== 'csv' && rawFormat !== 'json') {
    return { format: 'csv', q: '', action: '', captcha: '', error: 'Choose csv or json format.' };
  }
  const rawAction = String(query?.action || '').trim().toLowerCase();
  const rawCaptcha = String(query?.captcha ?? '').trim().toLowerCase();
  const captcha = (rawCaptcha === '1' || rawCaptcha === 'true') ? '1'
    : (rawCaptcha === '0' || rawCaptcha === 'false') ? '0' : '';
  return {
    format: rawFormat,
    q: String(query?.q || '').trim().slice(0, 120),
    action: VALID_ACTIONS.has(rawAction) ? rawAction : '',
    captcha,
  };
}

/** @description Project one Failed item onto a credential-free, internal-ID-free export row. @returns {object} */
function sanitizeItem(item) {
  const one = item || {};
  return {
    postingId: Number(one.postingId),
    req: String(one.req || ''),
    company: String(one.company || ''),
    title: String(one.title || ''),
    site: String(one.site || ''),
    host: String(one.host || ''),
    endedAt: one.endedAt || null,
    from: String(one.from || ''),
    action: String(one.action || ''),
    captchaBlocked: Boolean(one.captchaBlocked),
    pinned: Boolean(one.pinned),
    what: String(one.what || ''),
    next: String(one.next || ''),
    url: safeHttpUrl(one.url),
  };
}

/** @description Filter sanitized Failed items by search query, next-step action, and CAPTCHA state. @returns {Array<object>} */
function filterItems(items, filters = {}) {
  const q = String(filters.q || '').trim().toLowerCase();
  const action = String(filters.action || '').trim().toLowerCase();
  const captcha = String(filters.captcha || '').trim();
  const out = [];
  for (const raw of Array.isArray(items) ? items : []) {
    const row = sanitizeItem(raw);
    if (action && row.action !== action) continue;
    if (captcha === '1' && !row.captchaBlocked) continue;
    if (captcha === '0' && row.captchaBlocked) continue;
    if (q) {
      const hay = [row.title, row.company, row.site, row.host, row.req, row.what, row.next, row.from]
        .filter(Boolean).join(' ').toLowerCase();
      if (!hay.includes(q)) continue;
    }
    out.push(row);
  }
  return out;
}

/** @description Format one RFC-4180 CSV cell with spreadsheet formula-injection neutralization. @returns {string} */
function csvCell(value) {
  const raw = value == null ? '' : String(value);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** @description Render filtered Failed rows as formula-safe RFC-4180 CSV. @returns {string} */
function toCsv(rows) {
  const lines = [CSV_HEADERS.join(',')];
  for (const r of rows || []) {
    lines.push([
      r.postingId, r.req, r.company, r.title, r.site, r.host,
      r.endedAt || '', r.from, r.action, r.captchaBlocked ? 'true' : 'false',
      r.pinned ? 'true' : 'false', r.what, r.next, r.url,
    ].map(csvCell).join(','));
  }
  return lines.join('\r\n');
}

/** @description Build credential-free JSON export payload for Failed applications. @returns {object} */
function toJsonReport(data, rows, filters, nowMs = Date.now()) {
  const total = Array.isArray(data?.items) ? data.items.length : 0;
  return {
    exportedAt: new Date(nowMs).toISOString(),
    total,
    filteredCount: rows.length,
    filters: { q: filters.q || '', action: filters.action || '', captcha: filters.captcha || '' },
    unread: Array.isArray(data?.unread) ? data.unread : [],
    items: rows,
  };
}

/** @description Safe attachment filename for the export format and UTC date. @returns {string} */
function exportFilename(format, nowMs = Date.now()) {
  const date = new Date(nowMs).toISOString().slice(0, 10);
  return `career-failed-applications-${date}.${format === 'json' ? 'json' : 'csv'}`;
}

module.exports = {
  CSV_HEADERS,
  VALID_ACTIONS,
  csvCell,
  exportFilename,
  filterItems,
  parseExportFilters,
  sanitizeItem,
  toCsv,
  toJsonReport,
};
