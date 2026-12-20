/**
 * -----------------------------------------------------------------------------
 * @module leaderboard-export
 */

'use strict';

const FORMULA_LEAD = /^[=+\-@\t\r]/;
const ALLOWED_KEYS = new Set(['showId', 'q']);
const OVERRIDE_HEADERS = [
  'x-oshal-owner', 'x-owner', 'x-user-sub', 'x-caller-sub',
  'x-actor-sub', 'x-forwarded-user', 'x-impersonate-user',
];

/** @description Return true when request headers attempt to override the authenticated caller. */
function hasOverrideHeader(headers) {
  const map = headers || {};
  return OVERRIDE_HEADERS.some((name) => {
    const val = map[name];
    return val !== undefined && String(val).trim() !== '';
  });
}

/** @description Scrub accidental bearer/token strings from exported contestant labels. */
function scrubLeaderboardText(value) {
  return String(value === null || value === undefined ? '' : value)
    .replace(/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [redacted]')
    .replace(/\b(?:token|api_key|secret)\s*[:=]\s*[^\s,;]+/gi, '[redacted-secret]');
}

/** @description Escape one CSV cell per RFC 4180 and neutralize spreadsheet formula triggers. */
function csvCell(value) {
  let text = value === null || value === undefined ? '' : String(value);
  if (FORMULA_LEAD.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

/** @description Validate query parameters for GET /leaderboard/export.{csv,json}. */
function parseLeaderboardExportQuery(searchParams) {
  const entries = searchParams && typeof searchParams.entries === 'function'
    ? [...searchParams.entries()]
    : Object.entries(searchParams || {});
  const seen = new Map();
  for (const [key, rawValue] of entries) {
    if (!ALLOWED_KEYS.has(key)) {
      return { ok: false, error: `Unsupported query parameter: ${key}` };
    }
    if (seen.has(key) || Array.isArray(rawValue)) {
      return { ok: false, error: `Query ${key} must be a single value.` };
    }
    seen.set(key, String(rawValue || '').trim());
  }
  const showId = (seen.get('showId') || '').toLowerCase();
  const q = seen.get('q') || '';
  if (showId && !/^[a-z0-9-]{1,40}$/.test(showId)) {
    return { ok: false, error: 'Invalid showId filter.' };
  }
  if (q.length > 120) {
    return { ok: false, error: 'Filter q must be 120 characters or fewer.' };
  }
  return { ok: true, showId, q };
}

/** @description Filter caller-scoped leaderboard snapshots by showId and contestant/team keyword. */
function filterLeaderboardEntries(entries, filter) {
  const showNeedle = String(filter && filter.showId || '').trim().toLowerCase();
  const qNeedle = String(filter && filter.q || '').trim().toLowerCase();
  return (entries || []).filter((e) => {
    if (showNeedle && String(e.showId || '').toLowerCase() !== showNeedle) return false;
    if (!qNeedle) return true;
    const hay = [e.name, e.team ? `team ${e.team}` : '', e.showId].join(' ').toLowerCase();
    return hay.includes(qNeedle);
  });
}

/** @description Format leaderboard rows as formula-safe RFC 4180 CSV with clean numeric Rank and Score columns. */
function leaderboardToCsv(entries, titleById) {
  const lines = ['Rank,Contestant,Team,Show,Score,Ended At'];
  const titles = titleById || {};
  (entries || []).forEach((e, idx) => {
    const score = Number.isFinite(Number(e.score)) ? String(Math.round(Number(e.score))) : '0';
    lines.push([
      String(idx + 1),
      csvCell(scrubLeaderboardText(e.name || 'Contestant')),
      csvCell(e.team ? `Team ${e.team}` : ''),
      csvCell(titles[e.showId] || e.showId || ''),
      score,
      csvCell(e.endedAt || ''),
    ].join(','));
  });
  return `${lines.join('\r\n')}\r\n`;
}

/** @description Build an allowlisted, owner-secret-free JSON Hall of Fame snapshot export. */
function buildLeaderboardJsonExport(entries, titleById, filter, exportedAt) {
  const titles = titleById || {};
  const safe = (entries || []).map((e, idx) => ({
    rank: idx + 1,
    name: scrubLeaderboardText(e.name || 'Contestant'),
    team: e.team ? String(e.team) : null,
    showId: String(e.showId || ''),
    showTitle: String(titles[e.showId] || e.showId || ''),
    score: Number.isFinite(Number(e.score)) ? Number(e.score) : 0,
    endedAt: e.endedAt ? String(e.endedAt) : null,
  }));
  const shows = [...new Set(safe.map((e) => e.showId).filter(Boolean))];
  const topScore = safe.length ? Math.max(...safe.map((e) => e.score)) : null;
  return {
    exportedAt: exportedAt || new Date().toISOString(),
    filter: {
      showId: (filter && filter.showId) || null,
      q: (filter && filter.q) || null,
    },
    summary: {
      totalEntries: safe.length,
      showsCount: shows.length,
      topScore,
    },
    entries: safe,
  };
}

/** @description Summarize caller-scoped Hall of Fame totals, averages, top contestant, and per-show breakdown. */
function summarizeLeaderboard(allEntries, filteredEntries, titleById, filter) {
  const titles = titleById || {};
  const all = Array.isArray(allEntries) ? allEntries : [];
  const shown = Array.isArray(filteredEntries) ? filteredEntries : [];
  const byShowMap = new Map();
  let scoreSum = 0;
  let top = null;
  for (const e of shown) {
    const score = Number.isFinite(Number(e.score)) ? Number(e.score) : 0;
    scoreSum += score;
    if (!top || score > top.score) {
      top = { name: scrubLeaderboardText(e.name || 'Contestant'), showId: String(e.showId || ''), score };
    }
    const sid = String(e.showId || 'unknown');
    const bucket = byShowMap.get(sid) || { showId: sid, showTitle: String(titles[sid] || sid), count: 0, topScore: score, sum: 0 };
    bucket.count += 1;
    bucket.sum += score;
    if (score > bucket.topScore) bucket.topScore = score;
    byShowMap.set(sid, bucket);
  }
  const byShow = [...byShowMap.values()].map((b) => ({
    showId: b.showId,
    showTitle: b.showTitle,
    count: b.count,
    topScore: b.topScore,
    averageScore: Math.round(b.sum / b.count),
  }));
  return {
    filter: { showId: (filter && filter.showId) || null, q: (filter && filter.q) || null },
    totalEntries: all.length,
    matchedEntries: shown.length,
    showsCount: byShow.length,
    topScore: top ? top.score : null,
    averageScore: shown.length ? Math.round(scoreSum / shown.length) : null,
    topContestant: top,
    byShow,
  };
}

module.exports = {
  csvCell,
  hasOverrideHeader,
  scrubLeaderboardText,
  parseLeaderboardExportQuery,
  filterLeaderboardEntries,
  leaderboardToCsv,
  buildLeaderboardJsonExport,
  summarizeLeaderboard,
};
