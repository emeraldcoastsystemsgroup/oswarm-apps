/**
 * -----------------------------------------------------------------------------
 * @module motion-studio/routes/catalog-export
 */
import { MotionError } from './project-store.mjs';

export const MOTION_CATALOG_CSV_FILENAME = 'motion-studio-compositions.csv';
export const MOTION_CATALOG_JSON_FILENAME = 'motion-studio-compositions.json';
export const MOTION_CATALOG_MD_FILENAME = 'motion-studio-compositions.md';

export const CALLER_OVERRIDE_HEADERS = Object.freeze([
  'x-oshal-owner',
  'x-owner',
  'x-user-sub',
  'x-caller-sub',
  'x-actor-sub',
  'x-forwarded-user',
  'x-impersonate-user',
]);

const VALID_SORTS = new Set(['updated_desc', 'title', 'revision_desc']);
const ALLOWED_KEYS = new Set(['q', 'minRevision', 'sort']);
const FORMULA_LEAD = /^[=+\-@\t\r]/;

function clipText(value, cap = 200) {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, cap);
}

function isoInstant(value) {
  if (value == null || value === '') return null;
  const d = value instanceof Date ? value : new Date(String(value));
  return Number.isFinite(d.getTime()) ? d.toISOString() : null;
}

export function hasOverrideHeader(headers) {
  if (!headers || typeof headers !== 'object') return false;
  for (const key of Object.keys(headers)) {
    if (CALLER_OVERRIDE_HEADERS.includes(key.toLowerCase())) {
      const val = headers[key];
      if (val !== undefined && String(val).trim() !== '') return true;
    }
  }
  return false;
}

export function scrubMotionText(value) {
  return String(value ?? '')
    .replace(/\bBearer\s+[A-Za-z0-9._~+/-]{8,}=*/gi, 'Bearer [redacted]')
    .replace(
      /\b(access_token|refresh_token|oauth_token|api_key|client_secret|session_secret|token|authorization)\s*([:=])\s*([^\s,;'"&]+)/gi,
      '$1$2[redacted]',
    );
}

export function parseCatalogFilters(query) {
  const src = query && typeof query === 'object' ? query : {};
  for (const key of Object.keys(src)) {
    if (!ALLOWED_KEYS.has(key) || Array.isArray(src[key])) {
      throw new MotionError(400, 'motion_invalid_catalog_filter');
    }
  }
  const q = clipText(src.q ?? '', 120);
  let minRevision = 1;
  if (src.minRevision != null && String(src.minRevision).trim() !== '') {
    const n = Number(String(src.minRevision).trim());
    if (!Number.isInteger(n) || n < 1 || n > 10000) {
      throw new MotionError(400, 'motion_invalid_catalog_filter');
    }
    minRevision = n;
  }
  const sort = String(src.sort ?? 'updated_desc').trim().toLowerCase() || 'updated_desc';
  if (!VALID_SORTS.has(sort)) {
    throw new MotionError(400, 'motion_invalid_catalog_filter');
  }
  return { q, minRevision, sort };
}

export function filterAndSortProjects(projects, filters) {
  const needle = (filters.q || '').toLowerCase();
  const minRev = filters.minRevision || 1;
  const list = (Array.isArray(projects) ? projects : []).filter((p) => {
    const rev = Number(p?.revision) || 0;
    if (rev < minRev) return false;
    if (!needle) return true;
    const hay = `${p?.title || ''} ${p?.id || ''}`.toLowerCase();
    return hay.includes(needle);
  });
  const copy = [...list];
  if (filters.sort === 'title') {
    copy.sort((a, b) => clipText(a?.title).localeCompare(clipText(b?.title)) || String(a?.id || '').localeCompare(String(b?.id || '')));
  } else if (filters.sort === 'revision_desc') {
    copy.sort((a, b) => (Number(b?.revision) || 0) - (Number(a?.revision) || 0) || clipText(a?.title).localeCompare(clipText(b?.title)));
  } else {
    copy.sort((a, b) => String(isoInstant(b?.updatedAt) || '').localeCompare(String(isoInstant(a?.updatedAt) || '')) || clipText(a?.title).localeCompare(clipText(b?.title)));
  }
  return copy;
}

export function summarizeProjects(projects) {
  const list = Array.isArray(projects) ? projects : [];
  let totalRevisions = 0;
  let highestRevision = 0;
  let latestUpdatedAt = null;
  for (const p of list) {
    const rev = Math.max(0, Math.round(Number(p?.revision) || 0));
    totalRevisions += rev;
    if (rev > highestRevision) highestRevision = rev;
    const at = isoInstant(p?.updatedAt);
    if (at && (!latestUpdatedAt || at > latestUpdatedAt)) latestUpdatedAt = at;
  }
  return { totalCount: list.length, totalRevisions, highestRevision, latestUpdatedAt };
}

export function csvCell(value) {
  const raw = String(value ?? '');
  const trimmed = raw.replace(/^ +/, '');
  const safe = FORMULA_LEAD.test(raw) || FORMULA_LEAD.test(trimmed) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function sanitizeProjectForExport(project) {
  return {
    id: clipText(project?.id, 64),
    title: clipText(scrubMotionText(project?.title), 160),
    revision: Math.max(0, Math.round(Number(project?.revision) || 0)),
    updatedAt: isoInstant(project?.updatedAt),
  };
}

export function projectsToCsv(projects) {
  const header = ['id', 'title', 'revision', 'updated_at'].join(',');
  const lines = (Array.isArray(projects) ? projects : []).map((p) => {
    const clean = sanitizeProjectForExport(p);
    return [csvCell(clean.id), csvCell(clean.title), csvCell(clean.revision), csvCell(clean.updatedAt ?? '')].join(',');
  });
  return [header, ...lines].join('\r\n') + '\r\n';
}

export function projectsToJsonExport(allProjects, filteredProjects, filters, exportedAt = new Date().toISOString()) {
  return {
    exportedAt,
    filters,
    summary: summarizeProjects(allProjects),
    filteredSummary: summarizeProjects(filteredProjects),
    projects: (Array.isArray(filteredProjects) ? filteredProjects : []).map(sanitizeProjectForExport),
  };
}

export function projectsToMarkdown(allProjects, filteredProjects, filters, exportedAt = new Date().toISOString()) {
  const summary = summarizeProjects(allProjects);
  const items = (Array.isArray(filteredProjects) ? filteredProjects : []).map(sanitizeProjectForExport);
  const lines = [
    '# Motion Studio Compositions Brief',
    '',
    `- Exported: ${exportedAt}`,
    `- Filter: query=${filters.q || 'none'}, minRevision=${filters.minRevision}, sort=${filters.sort}`,
    `- Total compositions: ${summary.totalCount} (${summary.totalRevisions} total revisions, highest r${summary.highestRevision})`,
    `- Matching compositions: ${items.length}`,
    '',
  ];
  if (!items.length) {
    lines.push('_No saved compositions match the active filter._', '');
    return lines.join('\n');
  }
  items.forEach((p, idx) => {
    lines.push(`## ${idx + 1}. ${p.title || 'Untitled composition'}`);
    lines.push(`- ID: \`${p.id}\` · Revision: r${p.revision} · Updated: ${p.updatedAt || '—'}`, '');
  });
  return lines.join('\n');
}

function setPrivateHeaders(res) {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
}

function parseCatalogRequest(req) {
  if (hasOverrideHeader(req.headers)) {
    throw new MotionError(400, 'motion_caller_override_refused');
  }
  return parseCatalogFilters(req.query);
}

function sendAttachment(res, contentType, filename, body) {
  setPrivateHeaders(res);
  res.setHeader('Content-Type', contentType);
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.status(200).send(body);
}

export function mountMotionCatalogRoutes(router, run) {
  router.get('/catalog/summary', run('read', async (req, store) => {
    const filters = parseCatalogRequest(req);
    const all = await store.list();
    const projects = filterAndSortProjects(all, filters);
    return {
      send: (res) => {
        setPrivateHeaders(res);
        res.json({
          filters,
          summary: summarizeProjects(all),
          filteredSummary: summarizeProjects(projects),
          projects: projects.map(sanitizeProjectForExport),
        });
      },
    };
  }));

  router.get('/catalog/export.csv', run('read', async (req, store) => {
    const filters = parseCatalogRequest(req);
    const body = projectsToCsv(filterAndSortProjects(await store.list(), filters));
    return { send: (res) => sendAttachment(res, 'text/csv; charset=utf-8', MOTION_CATALOG_CSV_FILENAME, body) };
  }));

  router.get('/catalog/export.json', run('read', async (req, store) => {
    const filters = parseCatalogRequest(req);
    const all = await store.list();
    const body = JSON.stringify(projectsToJsonExport(all, filterAndSortProjects(all, filters), filters), null, 2) + '\n';
    return { send: (res) => sendAttachment(res, 'application/json; charset=utf-8', MOTION_CATALOG_JSON_FILENAME, body) };
  }));

  router.get('/catalog/export.md', run('read', async (req, store) => {
    const filters = parseCatalogRequest(req);
    const all = await store.list();
    const body = projectsToMarkdown(all, filterAndSortProjects(all, filters), filters);
    return { send: (res) => sendAttachment(res, 'text/markdown; charset=utf-8', MOTION_CATALOG_MD_FILENAME, body) };
  }));
}
