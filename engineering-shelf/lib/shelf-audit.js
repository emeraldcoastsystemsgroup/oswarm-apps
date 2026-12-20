'use strict';

const fs = require('node:fs');
const path = require('node:path');

const MAX_CATALOG_ENTRIES = 256;
const APP_SLUG_SHAPE = /^[a-z0-9][a-z0-9-]{0,63}$/;
const CATALOG_MODES = new Set(['all', 'catalog', 'catalog-free']);
const FORMULA_PREFIX = /^(?:[\s\u00a0\u200b\ufeff]*[=+\-@]|[\t\r])/;
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;
const CALLER_OVERRIDE_HEADERS = Object.freeze([
  'x-user-id',
  'x-forwarded-user',
  'x-remote-user',
  'x-auth-user',
  'x-oshal-user',
  'x-oshal-user-id',
  'x-oshal-actor',
  'x-oshal-tenant',
  'x-oshal-tenant-id',
  'x-tenant-id',
  'x-actor-id',
  'x-impersonate-user',
  'x-caller-id',
]);
const OVERRIDE_HEADER_SET = new Set(CALLER_OVERRIDE_HEADERS);

/**
 * @description Create a structured validation or refusal error with HTTP status and code.
 * @param {number} status HTTP status code. @param {string} code Stable error code. @param {string} message Human message.
 * @returns {Error} Structured error.
 */
function typedError(status, code, message) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  return err;
}

/**
 * @description Check whether request headers contain any caller-identity or tenant override header.
 * @param {unknown} headers Request headers dictionary.
 * @returns {boolean} True when any disallowed override header is present.
 */
function hasCallerOverrideHeader(headers) {
  if (!headers || typeof headers !== 'object') return false;
  for (const key of Object.keys(headers)) {
    if (OVERRIDE_HEADER_SET.has(key.toLowerCase()) && headers[key] != null) return true;
  }
  return false;
}

/**
 * @description Fail closed with HTTP 403 when any caller-identity or tenant override header is present.
 * @param {unknown} headers Request headers dictionary.
 */
function assertNoCallerOverride(headers) {
  if (hasCallerOverrideHeader(headers)) {
    throw typedError(403, 'caller_override_refused', 'Caller identity override headers are refused.');
  }
}

/**
 * @description Extract a single scalar string query value and reject array/object query pollution.
 * @param {object} raw Query object. @param {string} key Parameter name.
 * @returns {string|undefined} Scalar string or undefined.
 */
function scalarParam(raw, key) {
  const value = raw[key];
  if (value === undefined) return undefined;
  if (typeof value !== 'string') {
    throw typedError(400, 'invalid_filter', `Shelf filter parameter ${key} must be a single string value.`);
  }
  return value;
}

/**
 * @description Strictly parse and validate allowlisted query parameters for engineering-shelf role audits.
 * @param {unknown} query Request query object.
 * @returns {{ app: string, catalog: string, q: string }} Validated filter.
 */
function parseShelfFilter(query) {
  const raw = query && typeof query === 'object' && !Array.isArray(query) ? query : {};
  for (const key of Object.keys(raw)) {
    if (key !== 'app' && key !== 'catalog' && key !== 'q') {
      throw typedError(400, 'invalid_filter', `Unsupported shelf filter parameter: ${key}.`);
    }
  }
  const appRaw = scalarParam(raw, 'app');
  const app = appRaw === undefined || appRaw === '' ? 'all' : appRaw.trim().toLowerCase();
  if (app !== 'all' && !APP_SLUG_SHAPE.test(app)) {
    throw typedError(400, 'invalid_filter', 'App filter must be all or a valid application slug.');
  }
  const catRaw = scalarParam(raw, 'catalog');
  const catalog = catRaw === undefined || catRaw === '' ? 'all' : catRaw.trim().toLowerCase();
  if (!CATALOG_MODES.has(catalog)) {
    throw typedError(400, 'invalid_filter', 'Catalog filter must be one of all, catalog, or catalog-free.');
  }
  const qRaw = scalarParam(raw, 'q');
  const q = qRaw === undefined ? '' : qRaw.replace(CONTROL, '').trim();
  if (q.length > 80) {
    throw typedError(400, 'invalid_filter', 'Search query must be 80 characters or fewer.');
  }
  return { app, catalog, q };
}

/**
 * @description Count entries of an array or plain map section inside an authorization catalog.
 * @param {unknown} value Catalog list or map.
 * @returns {number} Entry count.
 */
function sectionCount(value) {
  if (Array.isArray(value)) return value.length;
  if (value && typeof value === 'object') return Object.keys(value).length;
  return 0;
}

/**
 * @description Inspect every catalog list/map against oshald's hard 256-entry parser cap.
 * @param {object|null|undefined} catalog Parsed authorization.yaml object.
 * @returns {{ ok: boolean, maxEntries: number, counts: object, violations: Array<object> }} Limit inspection report.
 */
function inspectCatalogLimits(catalog) {
  const bindings = catalog && typeof catalog.bindings === 'object' && catalog.bindings ? catalog.bindings : {};
  const counts = {
    'bindings.http': sectionCount(bindings.http),
    'bindings.tools': sectionCount(bindings.tools),
    'bindings.bots': sectionCount(bindings.bots),
    'bindings.artifactActions': sectionCount(bindings.artifactActions),
    roles: sectionCount(catalog?.roles),
    permissions: sectionCount(catalog?.permissions),
    resources: sectionCount(catalog?.resources),
    mountPaths: sectionCount(catalog?.mountPaths),
  };
  const violations = Object.entries(counts)
    .filter(([, count]) => count > MAX_CATALOG_ENTRIES)
    .map(([section, count]) => ({ section, count, maxEntries: MAX_CATALOG_ENTRIES }));
  return { ok: violations.length === 0, maxEntries: MAX_CATALOG_ENTRIES, counts, violations };
}

/**
 * @description Read a file only when its resolved real path stays strictly beneath rootDir.
 * @param {string} rootDir Containment root. @param {string[]} segments Relative path segments.
 * @returns {string} File UTF-8 contents.
 */
function readContainedFile(rootDir, ...segments) {
  const realRoot = fs.realpathSync(rootDir);
  const candidate = path.join(realRoot, ...segments);
  const realTarget = fs.realpathSync(candidate);
  const rel = path.relative(realRoot, realTarget);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
    throw typedError(400, 'path_escape_refused', 'Requested manifest path escapes store containment root.');
  }
  return fs.readFileSync(realTarget, 'utf8');
}

/**
 * @description Load engineering-shelf and its template member manifests and catalogs from a store directory.
 * @param {string} storeDir Path to the applications store root. @param {Function} loadYaml YAML parser function.
 * @returns {{ shelfManifest: object, shelfCatalog: object, memberPackages: object }} Loaded package metadata.
 */
function loadShelfData(storeDir, loadYaml) {
  if (typeof loadYaml !== 'function') {
    throw typedError(500, 'yaml_loader_missing', 'A YAML loader function is required to read store manifests.');
  }
  const shelfManifest = loadYaml(readContainedFile(storeDir, 'engineering-shelf', 'oshal-app.yaml'));
  const shelfCatalog = loadYaml(readContainedFile(storeDir, 'engineering-shelf', shelfManifest.authorization.catalog));
  const template = shelfManifest.authorization.roleTemplates[0];
  const memberPackages = {};
  for (const { app } of template.members) {
    if (app === 'engineering-shelf') {
      memberPackages[app] = { manifest: shelfManifest, catalog: shelfCatalog };
      continue;
    }
    const manifest = loadYaml(readContainedFile(storeDir, app, 'oshal-app.yaml'));
    const catalogPath = manifest.authorization && manifest.authorization.catalog;
    const catalog = catalogPath ? loadYaml(readContainedFile(storeDir, app, catalogPath)) : null;
    memberPackages[app] = { manifest, catalog };
  }
  return { shelfManifest, shelfCatalog, memberPackages };
}

/**
 * @description Build one normalized member row for the Engineer role-closure audit.
 * @param {{ app: string, role: string }} member Role template member entry.
 * @param {{ manifest: object, catalog: object|null }} pkg Loaded package manifest and optional catalog.
 * @returns {object} Normalized member audit row.
 */
function buildMemberRow(member, pkg) {
  const manifest = pkg?.manifest || {};
  const catalog = pkg?.catalog || null;
  const limits = inspectCatalogLimits(catalog);
  const routes = Array.isArray(manifest.routes) ? manifest.routes : [];
  const smokeRoute = routes.find((r) => typeof r.mountPath === 'string' && r.mountPath.endsWith('/_smoke'));
  const roleValid = catalog ? Boolean(catalog.roles && catalog.roles[member.role]) : member.role === '@app-admin';
  return {
    app: member.app,
    displayName: String(manifest.displayName || member.app),
    version: String(manifest.version || ''),
    status: String(manifest.status || ''),
    suite: String(manifest.suite || ''),
    mappedRole: member.role,
    roleValid,
    hasCatalog: Boolean(catalog),
    httpBindingCount: limits.counts['bindings.http'],
    maxBindingsCap: MAX_CATALOG_ENTRIES,
    withinCatalogCaps: limits.ok,
    catalogViolations: limits.violations,
    routeCount: routes.length,
    readinessMount: smokeRoute ? smokeRoute.mountPath : '',
  };
}

/**
 * @description Build a deterministic, credential-free Engineer role-closure audit summary.
 * @param {{ shelfManifest: object, memberPackages: object }} data Loaded shelf and member package metadata.
 * @param {{ app?: string, catalog?: string, q?: string }} [rawFilter] Optional validated filter.
 * @returns {object} Audit summary object.
 */
function buildShelfSummary(data, rawFilter = {}) {
  const filter = {
    app: rawFilter.app || 'all',
    catalog: rawFilter.catalog || 'all',
    q: rawFilter.q || '',
  };
  const template = data.shelfManifest.authorization.roleTemplates[0];
  const allMembers = template.members.map((m) => buildMemberRow(m, data.memberPackages[m.app]));
  const needle = filter.q.toLowerCase();
  const matching = allMembers.filter((row) => {
    if (filter.app !== 'all' && row.app !== filter.app) return false;
    if (filter.catalog === 'catalog' && !row.hasCatalog) return false;
    if (filter.catalog === 'catalog-free' && row.hasCatalog) return false;
    if (!needle) return true;
    return [row.app, row.displayName, row.mappedRole, row.suite, row.readinessMount].join(' ').toLowerCase().includes(needle);
  });
  return {
    schema: 'engineering-shelf-audit.v1',
    package: data.shelfManifest.name,
    version: data.shelfManifest.version,
    roleTemplate: { id: template.id, version: template.version, label: template.label },
    filter,
    totals: {
      members: allMembers.length,
      matchingMembers: matching.length,
      withCatalog: allMembers.filter((m) => m.hasCatalog).length,
      catalogFree: allMembers.filter((m) => !m.hasCatalog).length,
      allRolesValid: allMembers.every((m) => m.roleValid),
      allWithinCatalogCaps: allMembers.every((m) => m.withinCatalogCaps),
      maxCatalogEntries: MAX_CATALOG_ENTRIES,
    },
    members: matching,
  };
}

/**
 * @description Load and summarize engineering-shelf role closure from a store checkout.
 * @param {{ storeDir: string, filter?: object, loadYaml: Function }} options Audit options.
 * @returns {object} Filtered role-closure summary.
 */
function summarizeShelf({ storeDir, filter, loadYaml }) {
  const validated = parseShelfFilter(filter || {});
  const data = loadShelfData(storeDir, loadYaml);
  return buildShelfSummary(data, validated);
}

/**
 * @description Escape and formula-neutralize a single RFC 4180 CSV cell, including leading-whitespace,
 *   newline-flattened, NBSP/ZWSP/BOM, and NUL-prefixed spreadsheet formulas.
 * @param {unknown} value Cell value.
 * @returns {string} Escaped CSV cell text.
 */
function csvCell(value) {
  if (value === null || value === undefined) return '';
  let text = String(value).replace(CONTROL, '').replace(/\r\n|\r|\n/g, ' ');
  if (FORMULA_PREFIX.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/**
 * @description Escape a Markdown table cell against pipes, backticks, angle brackets, and control chars.
 * @param {unknown} value Cell value.
 * @returns {string} Escaped single-line Markdown cell text.
 */
function mdCell(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(CONTROL, '')
    .replace(/\r\n|\r|\n/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\|/g, '\\|')
    .replace(/`/g, '\\`')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .trim();
}

/**
 * @description Serialize filtered shelf audit rows as formula-safe RFC 4180 CSV.
 * @param {Array<object>} members Filtered member audit rows.
 * @returns {string} CRLF-delimited CSV with header row.
 */
function shelfSummaryToCsv(members) {
  const headers = [
    'App',
    'Display Name',
    'Version',
    'Status',
    'Mapped Role',
    'Has Catalog',
    'HTTP Bindings',
    'Within 256 Cap',
    'Routes',
    'Readiness Mount',
  ];
  const rows = (members || []).map((m) => [
    m.app,
    m.displayName,
    m.version,
    m.status,
    m.mappedRole,
    m.hasCatalog ? 'yes' : 'no',
    m.httpBindingCount,
    m.withinCatalogCaps ? 'yes' : 'no',
    m.routeCount,
    m.readinessMount,
  ]);
  return [headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

/**
 * @description Serialize a shelf audit summary as deterministic credential-free JSON.
 * @param {object} summary Output from buildShelfSummary or summarizeShelf.
 * @returns {string} Pretty-printed JSON ending in a newline.
 */
function shelfSummaryToJson(summary) {
  return `${JSON.stringify(summary, null, 2)}\n`;
}

/**
 * @description Serialize a shelf audit summary as an injection-safe Markdown role-closure report.
 * @param {object} summary Output from buildShelfSummary or summarizeShelf.
 * @returns {string} Markdown report ending in a newline.
 */
function shelfSummaryToMarkdown(summary) {
  const totals = summary?.totals || {};
  const filter = summary?.filter || { app: 'all', catalog: 'all', q: '' };
  const lines = [
    '# Engineering Shelf Role-Closure Audit',
    '',
    `- Package: ${mdCell(summary?.package || 'engineering-shelf')} ${mdCell(summary?.version || '')}`,
    `- Filter: app=${mdCell(filter.app)}, catalog=${mdCell(filter.catalog)}, q=${mdCell(filter.q || '(none)')}`,
    `- Totals: ${Number(totals.matchingMembers || 0)} of ${Number(totals.members || 0)} members matching; allRolesValid=${Boolean(totals.allRolesValid)}; allWithinCatalogCaps=${Boolean(totals.allWithinCatalogCaps)} (cap ${MAX_CATALOG_ENTRIES})`,
    '',
    '| App | Version | Mapped Role | Catalog | HTTP Bindings | Within Cap | Readiness Mount |',
    '|---|---|---|---|---:|---|---|',
  ];
  const members = Array.isArray(summary?.members) ? summary.members : [];
  if (members.length === 0) {
    lines.push('| (none) | - | - | - | 0 | - | - |');
  } else {
    for (const m of members) {
      lines.push(
        `| ${mdCell(m.app)} | ${mdCell(m.version)} | ${mdCell(m.mappedRole)} | ${m.hasCatalog ? 'yes' : 'no'} | ${Number(m.httpBindingCount || 0)} | ${m.withinCatalogCaps ? 'yes' : 'no'} | ${mdCell(m.readinessMount)} |`,
      );
    }
  }
  return `${lines.join('\n')}\n`;
}

module.exports = {
  MAX_CATALOG_ENTRIES,
  CALLER_OVERRIDE_HEADERS,
  hasCallerOverrideHeader,
  assertNoCallerOverride,
  parseShelfFilter,
  inspectCatalogLimits,
  loadShelfData,
  buildShelfSummary,
  summarizeShelf,
  csvCell,
  mdCell,
  shelfSummaryToCsv,
  shelfSummaryToJson,
  shelfSummaryToMarkdown,
};
