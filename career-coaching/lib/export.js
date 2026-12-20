'use strict';

const CLIENT_STAGES = Object.freeze(['all', 'interviewing', 'offer', 'has-steps', 'expiring-soon']);
const SHARE_STATES = Object.freeze(['all', 'active', 'ended']);
const EXPIRING_SOON_MS = 48 * 60 * 60 * 1000;
const FORMULA_PREFIX = /^[=+\-@\t\r]/;
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

/**
 * @description Refuse an invalid export filter with HTTP 400.
 * @param {string} message - Plain words explaining what was refused.
 * @returns {never} Always throws.
 */
function badFilter(message) {
  const err = new Error(message);
  err.status = 400;
  err.code = 'invalid_export_filter';
  return err;
}

/**
 * @description Encode a single RFC 4180 CSV cell with spreadsheet formula neutralization. Pure.
 * @param {unknown} value - Scalar value.
 * @returns {string} Escaped CSV cell.
 */
function csvCell(value) {
  if (value === null || value === undefined) return '';
  let text = String(value).replace(CONTROL, '').replace(/\r\n|\r|\n/g, ' ');
  if (FORMULA_PREFIX.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/**
 * @description Encode rows into CRLF-delimited RFC 4180 CSV text. Pure.
 * @param {string[]} headers - Column headers.
 * @param {unknown[][]} rows - Row tuples.
 * @returns {string} CSV document.
 */
function encodeCsv(headers, rows) {
  return [headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

/**
 * @description Validate optional coach export filters (?stage, ?q). Rejects unknown keys/values. Pure.
 * @param {object} query - req.query object.
 * @returns {{stage: string, q: string}} Normalized filter.
 */
function parseClientFilter(query) {
  const raw = query && typeof query === 'object' ? query : {};
  for (const key of Object.keys(raw)) {
    if (key !== 'stage' && key !== 'q') throw badFilter(`Unsupported export filter parameter: ${key}.`);
  }
  const stage = raw.stage === undefined || raw.stage === '' ? 'all' : String(raw.stage).trim().toLowerCase();
  if (!CLIENT_STAGES.includes(stage)) throw badFilter('Filter stage must be all, interviewing, offer, has-steps, or expiring-soon.');
  const qRaw = raw.q === undefined ? '' : String(raw.q).replace(CONTROL, '').trim();
  if (qRaw.length > 80) throw badFilter('Search query must be 80 characters or fewer.');
  return {stage, q: qRaw};
}

/**
 * @description Filter coach summary-v1 client snapshots by triage stage and keyword. Pure.
 * @param {object[]} clients - Authorized summary-v1 client views.
 * @param {{stage: string, q: string}} filter - Parsed filter.
 * @param {number} now - Current epoch ms.
 * @returns {object[]} Matching clients.
 */
function filterClients(clients, filter, now) {
  const stage = (filter && filter.stage) || 'all';
  const needle = String((filter && filter.q) || '').trim().toLowerCase();
  return (Array.isArray(clients) ? clients : []).filter((client) => {
    const pipeline = client && client.pipeline ? client.pipeline : {};
    const apps = Array.isArray(client && client.applications) ? client.applications : [];
    const steps = Array.isArray(client && client.nextSteps) ? client.nextSteps : [];
    if (stage === 'interviewing') {
      const hasCount = Number.isSafeInteger(pipeline.interviewing) && pipeline.interviewing > 0;
      const hasApp = apps.some((a) => a && a.stage === 'Interviewing');
      if (!hasCount && !hasApp) return false;
    } else if (stage === 'offer') {
      const hasCount = Number.isSafeInteger(pipeline.offer) && pipeline.offer > 0;
      const hasApp = apps.some((a) => a && a.stage === 'Offer');
      if (!hasCount && !hasApp) return false;
    } else if (stage === 'has-steps') {
      if (!steps.length) return false;
    } else if (stage === 'expiring-soon') {
      const exp = Date.parse(client && client.expiresAt);
      if (!Number.isFinite(exp) || exp - now > EXPIRING_SOON_MS) return false;
    }
    if (!needle) return true;
    const haystack = [
      client.alias || '',
      ...apps.flatMap((a) => [a.employer || '', a.title || '', a.stage || '']),
      ...steps.map((s) => s.text || ''),
    ].join(' ').toLowerCase();
    return haystack.includes(needle);
  });
}

const countCell = (value) => (Number.isSafeInteger(value) ? String(value) : '');

/**
 * @description Serialize authorized summary-v1 coach client views to RFC 4180 CSV. Never emits linkId or account IDs. Pure.
 * @param {object[]} clients - Filtered summary-v1 views.
 * @returns {string} Formula-safe CSV text.
 */
function clientsToCsv(clients) {
  const headers = [
    'Alias', 'Label', 'Source As Of', 'Published At', 'Expires At',
    'Saved', 'Getting Ready', 'Applied', 'Interviewing', 'Offer', 'Closed',
    'Applied Past 7 Days', 'Applications Count', 'Next Steps Count', 'Next Steps Summary',
  ];
  const rows = (Array.isArray(clients) ? clients : []).map((client) => {
    const p = client && client.pipeline ? client.pipeline : {};
    const act = client && client.activity ? client.activity : {};
    const apps = Array.isArray(client && client.applications) ? client.applications : null;
    const steps = Array.isArray(client && client.nextSteps) ? client.nextSteps : null;
    const stepSummary = steps ? steps.map((s) => (s.due ? `${s.text} (due ${s.due})` : s.text)).join('; ') : '';
    return [
      client.alias || '',
      client.label || '',
      client.sourceAsOf || '',
      client.publishedAt || '',
      client.expiresAt || '',
      countCell(p.saved),
      countCell(p.gettingReady),
      countCell(p.applied),
      countCell(p.interviewing),
      countCell(p.offer),
      countCell(p.closed),
      countCell(act.applied),
      apps ? String(apps.length) : '',
      steps ? String(steps.length) : '',
      stepSummary,
    ];
  });
  return encodeCsv(headers, rows);
}

/**
 * @description Validate optional seeker share-log export filter (?state=all|active|ended). Pure.
 * @param {object} query - req.query object.
 * @returns {{state: string}} Normalized filter.
 */
function parseShareFilter(query) {
  const raw = query && typeof query === 'object' ? query : {};
  for (const key of Object.keys(raw)) {
    if (key !== 'state') throw badFilter(`Unsupported export filter parameter: ${key}.`);
  }
  const state = raw.state === undefined || raw.state === '' ? 'all' : String(raw.state).trim().toLowerCase();
  if (!SHARE_STATES.includes(state)) throw badFilter('Filter state must be all, active, or ended.');
  return {state};
}

/**
 * @description Filter a seeker's own consent share rows by active or ended state. Pure.
 * @param {object[]} shares - seekerView rows.
 * @param {{state: string}} filter - Parsed filter.
 * @returns {object[]} Matching shares.
 */
function filterShares(shares, filter) {
  const state = (filter && filter.state) || 'all';
  return (Array.isArray(shares) ? shares : []).filter((share) => {
    if (state === 'active') return share && share.state === 'shared';
    if (state === 'ended') return share && share.state !== 'shared';
    return true;
  });
}

/**
 * @description Serialize a seeker's own consent audit log to formula-safe RFC 4180 CSV. Pure.
 * @param {object[]} shares - Filtered seekerView rows.
 * @returns {string} Formula-safe CSV text.
 */
function sharesToCsv(shares) {
  const headers = ['Coach Name', 'Coach Email', 'Shared As', 'State', 'Field Groups', 'Shared At', 'Expires At', 'Ended At'];
  const rows = (Array.isArray(shares) ? shares : []).map((share) => [
    share.coachName || '',
    share.coachEmail || '',
    share.alias || '',
    share.state || '',
    Array.isArray(share.fieldGroups) ? share.fieldGroups.join('; ') : '',
    share.sharedAt || '',
    share.expiresAt || '',
    share.endedAt || '',
  ]);
  return encodeCsv(headers, rows);
}

module.exports = {
  CLIENT_STAGES,
  SHARE_STATES,
  EXPIRING_SOON_MS,
  csvCell,
  parseClientFilter,
  filterClients,
  clientsToCsv,
  parseShareFilter,
  filterShares,
  sharesToCsv,
};
