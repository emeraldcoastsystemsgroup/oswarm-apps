'use strict';

const VALID_POST_STATUSES = Object.freeze(['draft', 'scheduled', 'sending', 'sent', 'partial', 'failed']);
const VALID_CHANNELS = Object.freeze(['x', 'linkedin', 'facebook', 'slack', 'mastodon']);
const QUEUE_STATUSES = Object.freeze(new Set(['scheduled', 'sending', 'failed', 'partial']));
const FORMULA_PREFIX_RE = /^[\s\u0000]*[=+\-@\t\r]/;
const EXCERPT_MAX = 400;

/**
 * @description Escape one CSV cell per RFC-4180 and neutralize spreadsheet formula triggers.
 * @param {unknown} value - Raw cell value.
 * @returns {string} Safe RFC-4180 CSV field.
 */
function textCsvCell(value) {
  const raw = value == null ? '' : String(value);
  const safe = FORMULA_PREFIX_RE.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/**
 * @description Validate an optional post status filter (`queue` alias or one of the 6 post statuses).
 * @param {unknown} raw - Query param value.
 * @returns {{ ok: true, value: string } | { ok: false, error: string }} Validation result.
 */
function parseStatusFilter(raw) {
  const value = String(raw == null ? '' : raw).trim().toLowerCase();
  if (!value) return { ok: true, value: '' };
  if (value === 'queue' || VALID_POST_STATUSES.includes(value)) return { ok: true, value };
  return { ok: false, error: 'unsupported status filter' };
}

/**
 * @description Validate query parameters for Social desk summary and CSV/JSON export routes against a strict allowlist.
 * @param {unknown} query - Raw Express req.query object.
 * @param {{ allowFormat?: boolean, allowStatus?: boolean, allowChannel?: boolean }} [opts] - Allowed filter keys.
 * @returns {{ ok: true, format: string, status: string, channel: string, q: string } | { ok: false, code: string, message: string }} Result.
 */
function validateSocialExportQuery(query, opts = {}) {
  const src = query && typeof query === 'object' ? query : {};
  const allowed = new Set(['q']);
  if (opts.allowFormat) allowed.add('format');
  if (opts.allowStatus) allowed.add('status');
  if (opts.allowChannel) allowed.add('channel');
  for (const key of Object.keys(src)) {
    if (!allowed.has(key)) return { ok: false, code: 'unsupported_query_param', message: `Unsupported query parameter: ${key}` };
    if (Array.isArray(src[key])) return { ok: false, code: 'invalid_query_value', message: `Query parameter ${key} must be a single value.` };
  }
  const format = opts.allowFormat ? (String(src.format ?? 'csv').trim().toLowerCase() || 'csv') : 'json';
  if (opts.allowFormat && format !== 'csv' && format !== 'json') {
    return { ok: false, code: 'bad_format', message: 'Use format=csv or format=json.' };
  }
  let status = '';
  if (opts.allowStatus) {
    const parsedStatus = parseStatusFilter(src.status);
    if (!parsedStatus.ok) return { ok: false, code: 'bad_status', message: parsedStatus.error };
    status = parsedStatus.value;
  }
  const channel = opts.allowChannel ? String(src.channel ?? '').trim().toLowerCase() : '';
  if (channel && !VALID_CHANNELS.includes(channel)) {
    return { ok: false, code: 'bad_channel', message: 'Unsupported channel filter.' };
  }
  const q = String(src.q ?? '').trim();
  if (q.length > 120) return { ok: false, code: 'bad_query', message: 'Filter q must be 120 characters or fewer.' };
  return { ok: true, format, status, channel, q };
}

/**
 * @description Filter caller-owned Social desk posts by status, channel, and search query.
 * @param {object[]} posts - Caller's posts.
 * @param {{ status?: string, channel?: string, q?: string }} [filters] - Optional filters.
 * @returns {object[]} Matching posts.
 */
function filterSocialPosts(posts, filters = {}) {
  const list = Array.isArray(posts) ? posts : [];
  const status = String(filters.status || '').trim().toLowerCase();
  const channel = String(filters.channel || '').trim().toLowerCase();
  const needle = String(filters.q || '').trim().toLowerCase();
  return list.filter((p) => {
    if (status === 'queue' && !QUEUE_STATUSES.has(String(p?.status || ''))) return false;
    if (status && status !== 'queue' && String(p?.status || '') !== status) return false;
    const chs = Array.isArray(p?.channels) ? p.channels.map((c) => String(c).toLowerCase()) : [];
    if (channel && !chs.includes(channel)) return false;
    if (!needle) return true;
    const variants = p?.variants && typeof p.variants === 'object' ? Object.values(p.variants).join(' ') : '';
    const hay = `${p?.text || ''} ${variants} ${chs.join(' ')} ${p?.eventId || ''}`.toLowerCase();
    return hay.includes(needle);
  });
}

/**
 * @description Filter caller-owned Go Live events by optional case-insensitive search query.
 * @param {object[]} events - Caller's Go Live events.
 * @param {string} [q] - Optional search text.
 * @returns {object[]} Matching events.
 */
function filterSocialEvents(events, q = '') {
  const list = Array.isArray(events) ? events : [];
  const needle = String(q || '').trim().toLowerCase();
  if (!needle) return list;
  return list.filter((ev) => {
    const dests = Array.isArray(ev?.destinations) ? ev.destinations.join(' ') : '';
    const hay = `${ev?.title || ''} ${ev?.description || ''} ${dests} ${ev?.watchUrl || ''}`.toLowerCase();
    return hay.includes(needle);
  });
}

/**
 * @description Compute caller-scoped Social desk pipeline summary metrics across posts and Go Live events.
 * @param {object[]} posts - Caller's posts.
 * @param {object[]} events - Caller's events.
 * @param {number} [nowMs] - Reference clock.
 * @returns {object} Aggregate counts by status, channel, upcoming schedule, and Go Live destinations.
 */
function summarizeSocialDesk(posts, events, nowMs = Date.now()) {
  const countsByStatus = Object.fromEntries(VALID_POST_STATUSES.map((s) => [s, 0]));
  const channelCounts = {};
  const destinationCounts = {};
  let upcomingScheduled = 0;
  let upcomingEvents = 0;

  for (const post of Array.isArray(posts) ? posts : []) {
    const st = String(post?.status || '');
    if (Object.prototype.hasOwnProperty.call(countsByStatus, st)) countsByStatus[st] += 1;
    if (st === 'scheduled' && post?.scheduledAt && Date.parse(post.scheduledAt) > nowMs) upcomingScheduled += 1;
    for (const c of Array.isArray(post?.channels) ? post.channels : []) {
      const k = String(c || '').trim().toLowerCase();
      if (k) channelCounts[k] = (channelCounts[k] || 0) + 1;
    }
  }
  for (const ev of Array.isArray(events) ? events : []) {
    if (ev?.startAt && Date.parse(ev.startAt) > nowMs) upcomingEvents += 1;
    for (const d of Array.isArray(ev?.destinations) ? ev.destinations : []) {
      const k = String(d || '').trim().toLowerCase();
      if (k) destinationCounts[k] = (destinationCounts[k] || 0) + 1;
    }
  }
  return {
    totalPosts: Array.isArray(posts) ? posts.length : 0,
    countsByStatus,
    channelCounts,
    upcomingScheduled,
    totalEvents: Array.isArray(events) ? events.length : 0,
    upcomingEvents,
    destinationCounts,
  };
}

/**
 * @description Serialize Social desk posts as formula-safe RFC-4180 CSV with no credentials.
 * @param {object[]} posts - Filtered caller posts.
 * @returns {string} UTF-8 CSV text.
 */
function socialPostsToCsv(posts) {
  const header = ['post_id', 'status', 'channels', 'scheduled_at', 'sent_at', 'event_id', 'media_url', 'outcome_summary', 'text_excerpt'];
  const lines = [header.join(',')];
  for (const post of Array.isArray(posts) ? posts : []) {
    const chs = Array.isArray(post?.channels) ? post.channels.join(';') : '';
    const outcomes = post?.outcomes && typeof post.outcomes === 'object'
      ? Object.entries(post.outcomes).map(([k, v]) => `${k}:${v && v.ok ? 'ok' : (v?.error || 'failed')}`).join(';')
      : '';
    const excerpt = String(post?.text || '').replace(/\s+/g, ' ').trim().slice(0, EXCERPT_MAX);
    lines.push([
      textCsvCell(post?.id),
      textCsvCell(post?.status),
      textCsvCell(chs),
      textCsvCell(post?.scheduledAt || ''),
      textCsvCell(post?.sentAt || ''),
      textCsvCell(post?.eventId || ''),
      textCsvCell(post?.mediaUrl || ''),
      textCsvCell(outcomes),
      textCsvCell(excerpt),
    ].join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}

/**
 * @description Serialize Go Live events as formula-safe RFC-4180 CSV with no credentials.
 * @param {object[]} events - Filtered caller events with optional attached posts.
 * @returns {string} UTF-8 CSV text.
 */
function socialEventsToCsv(events) {
  const header = ['event_id', 'status', 'title', 'start_at', 'destinations', 'watch_url', 'announcement_count', 'description_excerpt'];
  const lines = [header.join(',')];
  for (const ev of Array.isArray(events) ? events : []) {
    const dests = Array.isArray(ev?.destinations) ? ev.destinations.join(';') : '';
    const count = Array.isArray(ev?.posts) ? ev.posts.length : 0;
    const excerpt = String(ev?.description || '').replace(/\s+/g, ' ').trim().slice(0, EXCERPT_MAX);
    lines.push([
      textCsvCell(ev?.id),
      textCsvCell(ev?.status || 'planned'),
      textCsvCell(ev?.title || ''),
      textCsvCell(ev?.startAt || ''),
      textCsvCell(dests),
      textCsvCell(ev?.watchUrl || ''),
      textCsvCell(count),
      textCsvCell(excerpt),
    ].join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}

function projectPost(post) {
  return {
    id: post?.id ?? null,
    status: post?.status ?? null,
    text: post?.text ?? '',
    variants: post?.variants && typeof post.variants === 'object' ? post.variants : {},
    channels: Array.isArray(post?.channels) ? [...post.channels] : [],
    mediaUrl: post?.mediaUrl || '',
    eventId: post?.eventId || '',
    scheduledAt: post?.scheduledAt || null,
    sentAt: post?.sentAt || null,
    outcomes: post?.outcomes && typeof post.outcomes === 'object' ? post.outcomes : {},
    createdAt: post?.createdAt || null,
    updatedAt: post?.updatedAt || null,
  };
}

/** Build a schema-versioned, owner-secret-free JSON export of Social desk posts. */
function buildSocialPostsJsonExport(posts, filters = {}, generatedAt) {
  const safePosts = (Array.isArray(posts) ? posts : []).map(projectPost);
  return {
    schema: 'oshal.email-social.posts.v1',
    generatedAt: generatedAt || new Date().toISOString(),
    exported: safePosts.length,
    filters: {
      status: filters.status || null,
      channel: filters.channel || null,
      q: filters.q || null,
    },
    posts: safePosts,
  };
}

/** Build a schema-versioned, owner-secret-free JSON export of Go Live events. */
function buildSocialEventsJsonExport(events, filters = {}, generatedAt) {
  const safeEvents = (Array.isArray(events) ? events : []).map((ev) => ({
    id: ev?.id ?? null,
    status: ev?.status || 'planned',
    title: ev?.title || '',
    description: ev?.description || '',
    startAt: ev?.startAt || null,
    destinations: Array.isArray(ev?.destinations) ? [...ev.destinations] : [],
    watchUrl: ev?.watchUrl || '',
    createdAt: ev?.createdAt || null,
    posts: Array.isArray(ev?.posts) ? ev.posts.map(projectPost) : [],
  }));
  return {
    schema: 'oshal.email-social.events.v1',
    generatedAt: generatedAt || new Date().toISOString(),
    exported: safeEvents.length,
    filters: { q: filters.q || null },
    events: safeEvents,
  };
}

module.exports = {
  VALID_POST_STATUSES,
  VALID_CHANNELS,
  textCsvCell,
  parseStatusFilter,
  validateSocialExportQuery,
  filterSocialPosts,
  filterSocialEvents,
  summarizeSocialDesk,
  socialPostsToCsv,
  socialEventsToCsv,
  buildSocialPostsJsonExport,
  buildSocialEventsJsonExport,
};
