/**
 * -----------------------------------------------------------------------------
 * @module workspace-audit
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const MAX_CATALOG_ENTRIES = 256;
const FORBIDDEN_GROUP_KEYS = Object.freeze(['bots', 'routes', 'tools', 'migrations', 'uses', 'ui', 'workflow']);
const ALLOWED_FILTER_KEYS = new Set(['app', 'group', 'section', 'q']);
const ALLOWED_SECTIONS = new Set(['all', 'top', 'bottom']);
const CALLER_OVERRIDE_HEADERS = Object.freeze([
  'x-caller-id',
  'x-tenant-id',
  'x-oshal-user',
  'x-oshal-subject',
  'x-user-id',
  'x-forwarded-user',
  'x-remote-user',
  'x-impersonate-user',
  'x-act-as',
]);
const CONTROL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const FORMULA_LEAD_RE = /^[\u0000-\u0020\u00A0\u1680\u2000-\u200D\u2028\u2029\u202F\u205F\u3000\uFEFF]*[=+\-@\t\r\n]/;

function makeHttpError(status, code, message) {
  const err = new Error(message || code);
  err.status = status;
  err.code = code;
  return err;
}

function hasCallerOverrideHeader(headers) {
  if (!headers || typeof headers !== 'object') return false;
  for (const [key, raw] of Object.entries(headers)) {
    if (!CALLER_OVERRIDE_HEADERS.includes(String(key).toLowerCase())) continue;
    const value = Array.isArray(raw) ? raw.join(',') : String(raw ?? '');
    if (value.trim().length > 0) return true;
  }
  return false;
}

function assertNoCallerOverride(headers) {
  if (hasCallerOverrideHeader(headers)) {
    throw makeHttpError(403, 'caller_override_refused', 'Caller identity override headers are refused.');
  }
}

function requireScalarString(raw, field, maxLen) {
  if (raw === undefined || raw === null || raw === '') return '';
  if (typeof raw !== 'string') {
    throw makeHttpError(400, `invalid_${field}`, `Query parameter "${field}" must be a single string.`);
  }
  const trimmed = raw.trim();
  if (trimmed.length > maxLen) {
    throw makeHttpError(400, `invalid_${field}`, `Query parameter "${field}" exceeds ${maxLen} characters.`);
  }
  return trimmed;
}

function parseWorkspaceFilter(query) {
  if (query !== undefined && (typeof query !== 'object' || query === null || Array.isArray(query))) {
    throw makeHttpError(400, 'invalid_filter', 'Filter query must be an object.');
  }
  const src = query || {};
  for (const key of Object.keys(src)) {
    if (!ALLOWED_FILTER_KEYS.has(key)) {
      throw makeHttpError(400, `unsupported_param_${key}`, `Unsupported query parameter "${key}".`);
    }
  }
  const app = requireScalarString(src.app, 'app', 64).toLowerCase();
  if (app && !/^[a-z0-9-]+$/.test(app)) {
    throw makeHttpError(400, 'invalid_app', 'Query parameter "app" must be a valid package slug.');
  }
  const group = requireScalarString(src.group, 'group', 64);
  const sectionRaw = requireScalarString(src.section, 'section', 16).toLowerCase() || 'all';
  if (!ALLOWED_SECTIONS.has(sectionRaw)) {
    throw makeHttpError(400, 'invalid_section', 'Query parameter "section" must be all, top, or bottom.');
  }
  const q = requireScalarString(src.q, 'q', 80);
  return { app, group, section: sectionRaw, q };
}

function countEntries(value) {
  if (Array.isArray(value)) return value.length;
  if (value && typeof value === 'object') return Object.keys(value).length;
  return 0;
}

function inspectCatalogLimits(catalog, cap = MAX_CATALOG_ENTRIES) {
  if (!catalog || typeof catalog !== 'object') {
    return { present: false, counts: {}, maxCount: 0, violations: [], withinCap: true };
  }
  const bindings = (catalog.bindings && typeof catalog.bindings === 'object') ? catalog.bindings : {};
  const counts = {
    roles: countEntries(catalog.roles),
    permissions: countEntries(catalog.permissions),
    resources: countEntries(catalog.resources),
    mountPaths: countEntries(catalog.mountPaths),
    'bindings.http': countEntries(bindings.http),
    'bindings.tools': countEntries(bindings.tools),
    'bindings.bots': countEntries(bindings.bots),
    'bindings.artifactActions': countEntries(bindings.artifactActions),
  };
  const violations = [];
  let maxCount = 0;
  for (const [section, count] of Object.entries(counts)) {
    if (count > maxCount) maxCount = count;
    if (count > cap) violations.push({ section, count, cap });
  }
  return { present: true, counts, maxCount, violations, withinCap: violations.length === 0 };
}

function resolveContainedFile(rootReal, ...segments) {
  const target = path.resolve(rootReal, ...segments);
  const rel = path.relative(rootReal, target);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
    throw makeHttpError(400, 'invalid_path', 'Resolved package path escapes store root.');
  }
  const resolved = fs.realpathSync(target);
  const resolvedRel = path.relative(rootReal, resolved);
  if (!resolvedRel || resolvedRel.startsWith('..') || path.isAbsolute(resolvedRel)) {
    throw makeHttpError(400, 'invalid_path', 'Symlink target escapes store root.');
  }
  return resolved;
}

function loadWorkspaceData(storeDir, loadYaml) {
  const rootReal = fs.realpathSync(storeDir);
  const groupPath = resolveContainedFile(rootReal, 'workspace', 'oshal-app.yaml');
  const group = loadYaml(fs.readFileSync(groupPath, 'utf8'));
  const requiredApps = Array.isArray(group?.dependencies?.required?.apps) ? group.dependencies.required.apps : [];
  const members = new Map();
  const catalogs = new Map();
  for (const appName of requiredApps) {
    if (typeof appName !== 'string' || !/^[a-z0-9-]+$/.test(appName)) {
      throw makeHttpError(400, 'invalid_member_slug', `Invalid member slug: ${String(appName)}`);
    }
    const manifestPath = resolveContainedFile(rootReal, appName, 'oshal-app.yaml');
    members.set(appName, loadYaml(fs.readFileSync(manifestPath, 'utf8')));
    const authCandidate = path.resolve(rootReal, appName, 'authorization.yaml');
    if (fs.existsSync(authCandidate)) {
      const authPath = resolveContainedFile(rootReal, appName, 'authorization.yaml');
      catalogs.set(appName, loadYaml(fs.readFileSync(authPath, 'utf8')));
    } else {
      catalogs.set(appName, null);
    }
  }
  return { group, requiredApps, members, catalogs };
}

function resolveTiles(group, members, issues) {
  const toolbar = Array.isArray(group?.toolbar) ? group.toolbar : [];
  return toolbar.map((item) => {
    const member = members.get(item.app);
    const statics = Array.isArray(member?.ui?.static) ? member.ui.static : [];
    const surface = statics.find((s) => s && s.toolName === item.surface) || null;
    if (!surface) issues.push(`missing_surface:${item.app}/${item.surface}`);
    return {
      app: String(item.app || ''),
      surface: String(item.surface || ''),
      group: String(item.group || ''),
      section: item.section === 'bottom' ? 'bottom' : 'top',
      label: surface ? String(surface.label || '') : '',
      iframeUrl: surface ? String(surface.iframeUrl || '') : '',
    };
  });
}

function resolveSetupSteps(group, members, issues) {
  const setup = Array.isArray(group?.setup) ? group.setup : [];
  return setup.map((step) => {
    const member = members.get(step.app);
    const probes = Array.isArray(member?.readiness) ? member.readiness : [];
    const statics = Array.isArray(member?.ui?.static) ? member.ui.static : [];
    const hasProbe = probes.some((p) => p && p.name === step.readiness);
    const hasFix = statics.some((s) => s && s.toolName === step.fix);
    if (!hasProbe) issues.push(`missing_readiness:${step.app}/${step.readiness}`);
    if (!hasFix) issues.push(`missing_fix:${step.app}/${step.fix}`);
    return {
      app: String(step.app || ''),
      readiness: String(step.readiness || ''),
      fix: String(step.fix || ''),
      label: String(step.label || ''),
      valid: hasProbe && hasFix,
    };
  });
}

function filterItems(tiles, setupSteps, filter) {
  const needle = filter.q.toLowerCase();
  const groupNeedle = filter.group.toLowerCase();
  const matchedTiles = tiles.filter((tile) => {
    if (filter.app && tile.app !== filter.app) return false;
    if (filter.section !== 'all' && tile.section !== filter.section) return false;
    if (groupNeedle && tile.group.toLowerCase() !== groupNeedle) return false;
    if (!needle) return true;
    const hay = `${tile.app} ${tile.surface} ${tile.group} ${tile.label}`.toLowerCase();
    return hay.includes(needle);
  });
  const matchedSetup = setupSteps.filter((step) => {
    if (filter.app && step.app !== filter.app) return false;
    if (!needle) return true;
    const hay = `${step.app} ${step.readiness} ${step.fix} ${step.label}`.toLowerCase();
    return hay.includes(needle);
  });
  return { matchedTiles, matchedSetup };
}

function auditRequiredMembers(data, issues) {
  return data.requiredApps.map((appName) => {
    const manifest = data.members.get(appName) || {};
    const catalog = inspectCatalogLimits(data.catalogs.get(appName));
    for (const v of catalog.violations) {
      issues.push(`catalog_cap_exceeded:${appName}:${v.section}:${v.count}/${v.cap}`);
    }
    return {
      app: appName,
      version: String(manifest.version || ''),
      surfaceCount: Array.isArray(manifest?.ui?.static) ? manifest.ui.static.length : 0,
      readinessCount: Array.isArray(manifest?.readiness) ? manifest.readiness.length : 0,
      catalog,
    };
  });
}

function buildWorkspaceSummary(data, filter) {
  const issues = [];
  const forbiddenPresent = FORBIDDEN_GROUP_KEYS.filter((k) => Object.hasOwn(data.group || {}, k));
  for (const key of forbiddenPresent) issues.push(`forbidden_group_key:${key}`);
  const memberAudit = auditRequiredMembers(data, issues);
  const allTiles = resolveTiles(data.group, data.members, issues);
  const allSetup = resolveSetupSteps(data.group, data.members, issues);
  const { matchedTiles, matchedSetup } = filterItems(allTiles, allSetup, filter);
  const connectors = Array.isArray(data.group?.dependencies?.optional?.connectors)
    ? data.group.dependencies.optional.connectors
    : [];
  const catalogCapViolations = memberAudit.reduce((sum, m) => sum + m.catalog.violations.length, 0);
  return {
    schema: 'oshal.workspace.audit.v1',
    group: {
      name: String(data.group?.name || ''),
      kind: String(data.group?.kind || ''),
      version: String(data.group?.version || ''),
      chatBot: String(data.group?.chatBot || ''),
      theme: String(data.group?.theme || ''),
      defaultView: String(data.group?.ribbon?.defaultView || ''),
      codeFree: forbiddenPresent.length === 0,
      requiredMembers: [...data.requiredApps],
    },
    filter,
    totals: {
      requiredMemberCount: data.requiredApps.length,
      catalogedMemberCount: memberAudit.filter((m) => m.catalog.present).length,
      catalogCapViolations,
      totalTiles: allTiles.length,
      matchedTiles: matchedTiles.length,
      totalSetupSteps: allSetup.length,
      matchedSetupSteps: matchedSetup.length,
      connectorCount: connectors.length,
    },
    members: memberAudit,
    tiles: matchedTiles,
    setupSteps: matchedSetup,
    issues,
  };
}

function summarizeWorkspace({ storeDir, query = {}, headers = {}, loadYaml }) {
  assertNoCallerOverride(headers);
  const filter = parseWorkspaceFilter(query);
  const data = loadWorkspaceData(storeDir, loadYaml);
  return buildWorkspaceSummary(data, filter);
}

function csvCell(value) {
  const raw = String(value ?? '').replace(CONTROL_RE, '').replace(/\r\n|\r|\n/g, ' ');
  const safe = FORMULA_LEAD_RE.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

function mdCell(value) {
  return String(value ?? '')
    .replace(CONTROL_RE, '')
    .replace(/\r\n|\r|\n/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\|/g, '\\|')
    .replace(/`/g, '\\`')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .trim();
}

function workspaceSummaryToCsv(summary) {
  const header = ['row_type', 'app', 'surface_or_probe', 'group_or_fix', 'section', 'label', 'detail'].join(',');
  const lines = [];
  for (const tile of summary.tiles || []) {
    lines.push([
      csvCell('tile'),
      csvCell(tile.app),
      csvCell(tile.surface),
      csvCell(tile.group),
      csvCell(tile.section),
      csvCell(tile.label),
      csvCell(tile.iframeUrl),
    ].join(','));
  }
  for (const step of summary.setupSteps || []) {
    lines.push([
      csvCell('setup'),
      csvCell(step.app),
      csvCell(step.readiness),
      csvCell(step.fix),
      csvCell('setup'),
      csvCell(step.label),
      csvCell(step.valid ? 'valid' : 'invalid'),
    ].join(','));
  }
  return `${[header, ...lines].join('\r\n')}\r\n`;
}

function workspaceSummaryToJson(summary) {
  return `${JSON.stringify(summary, null, 2)}\n`;
}

function workspaceSummaryToMarkdown(summary) {
  const g = summary.group || {};
  const t = summary.totals || {};
  const lines = [
    `# Home Workspace Audit (${mdCell(g.version || '')})`,
    '',
    `- Kind: ${mdCell(g.kind)} (code-free: ${g.codeFree ? 'yes' : 'no'}, chatBot: ${mdCell(g.chatBot)}, defaultView: ${mdCell(g.defaultView)})`,
    `- Members: ${t.requiredMemberCount || 0} required (${t.catalogedMemberCount || 0} cataloged, ${t.catalogCapViolations || 0} catalog cap violations)`,
    `- Matched: ${t.matchedTiles || 0}/${t.totalTiles || 0} toolbar tiles, ${t.matchedSetupSteps || 0}/${t.totalSetupSteps || 0} setup steps`,
    '',
    '## Member Authorization Catalogs',
    '',
    '| Member | Version | Catalog | Max Section | Within 256 Cap |',
    '|---|---|---|---|---|',
  ];
  for (const m of summary.members || []) {
    lines.push(`| ${mdCell(m.app)} | ${mdCell(m.version)} | ${m.catalog.present ? 'yes' : 'no'} | ${m.catalog.maxCount} | ${m.catalog.withinCap ? 'yes' : 'no'} |`);
  }
  lines.push('', '## Toolbar Tiles', '', '| App | Surface | Group | Section | Label |', '|---|---|---|---|---|');
  for (const tile of summary.tiles || []) {
    lines.push(`| ${mdCell(tile.app)} | ${mdCell(tile.surface)} | ${mdCell(tile.group || '-')} | ${mdCell(tile.section)} | ${mdCell(tile.label)} |`);
  }
  return `${lines.join('\n')}\n`;
}

module.exports = {
  MAX_CATALOG_ENTRIES,
  FORBIDDEN_GROUP_KEYS,
  CALLER_OVERRIDE_HEADERS,
  hasCallerOverrideHeader,
  assertNoCallerOverride,
  parseWorkspaceFilter,
  inspectCatalogLimits,
  loadWorkspaceData,
  buildWorkspaceSummary,
  summarizeWorkspace,
  csvCell,
  mdCell,
  workspaceSummaryToCsv,
  workspaceSummaryToJson,
  workspaceSummaryToMarkdown,
};
