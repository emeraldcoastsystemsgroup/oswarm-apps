#!/usr/bin/env node
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadYamlText, resolveToolchain } from './auth-migration-yaml.mjs';
import {
  bindingPermissions,
  bindingsOverlap,
  discoverDynamicRoutes,
  httpPermissions,
  joinMountPath,
  matchesBindingPath,
  normalizeHttpPath,
} from './auth-migration-routes.mjs';

const HTTP_METHOD = /^[A-Z]+$/;
const REVIEWED_READONLY_SQL = new Set(['portrait-studio/migrations/legacy-owner-review.sql']);
const MAX_AUTH_ENTRIES = 256;
const MAX_AUTH_TREE_NODES = 20_000;
const MAX_AUTH_TREE_DEPTH = 32;
const MAX_AUTH_CATALOG_BYTES = 128 * 1024;

/** @description Enforce oshald authorization_parser.rs structural caps across every list, map, and mountPaths declaration. */
export function checkCatalogLimits(app, catalog, manifest, violations) {
  const jsonBytes = Buffer.byteLength(JSON.stringify(catalog ?? null), 'utf8');
  if (jsonBytes > MAX_AUTH_CATALOG_BYTES) {
    violations.push(`${app}: authorization catalog JSON is ${jsonBytes} bytes (exceeds oshald cap of ${MAX_AUTH_CATALOG_BYTES})`);
  }
  const mountPaths = manifest?.authorization?.mountPaths;
  if (Array.isArray(mountPaths) && mountPaths.length > MAX_AUTH_ENTRIES) {
    violations.push(`${app}: authorization.mountPaths has ${mountPaths.length} entries (exceeds oshald cap of ${MAX_AUTH_ENTRIES})`);
  }
  const budget = { nodes: 0, textBytes: 0, reportedNodes: false, reportedBytes: false };
  walkCatalogNode(app, catalog, 'authorization.yaml', 0, budget, violations);
}

/** @description Recursively verify every list, map, string budget, node count, and depth in authorization.yaml stays within oshald bounds. */
function walkCatalogNode(app, value, pathLabel, depth, budget, violations) {
  budget.nodes += 1;
  if ((budget.nodes > MAX_AUTH_TREE_NODES || depth > MAX_AUTH_TREE_DEPTH) && !budget.reportedNodes) {
    budget.reportedNodes = true;
    violations.push(`${app}: authorization catalog at ${pathLabel} exceeds oshald structural limits`);
    return;
  }
  if (typeof value === 'string') {
    budget.textBytes += Buffer.byteLength(value, 'utf8');
    if (budget.textBytes > MAX_AUTH_CATALOG_BYTES && !budget.reportedBytes) {
      budget.reportedBytes = true;
      violations.push(`${app}: expanded authorization catalog text exceeds oshald cap of ${MAX_AUTH_CATALOG_BYTES} bytes`);
    }
    return;
  }
  if (Array.isArray(value)) {
    if (value.length > MAX_AUTH_ENTRIES) {
      violations.push(`${app}: authorization list ${pathLabel} has ${value.length} entries (exceeds oshald cap of ${MAX_AUTH_ENTRIES})`);
    }
    for (let i = 0; i < value.length; i += 1) walkCatalogNode(app, value[i], `${pathLabel}[${i}]`, depth + 1, budget, violations);
    return;
  }
  if (value && typeof value === 'object') {
    const entries = Object.entries(value);
    if (entries.length > MAX_AUTH_ENTRIES) {
      violations.push(`${app}: authorization map ${pathLabel} has ${entries.length} entries (exceeds oshald cap of ${MAX_AUTH_ENTRIES})`);
    }
    for (const [k, v] of entries) {
      budget.textBytes += Buffer.byteLength(k, 'utf8');
      walkCatalogNode(app, v, pathLabel === 'authorization.yaml' ? k : `${pathLabel}.${k}`, depth + 1, budget, violations);
    }
  }
}

/** @description Walk every .sql file under a directory, returning sorted package-relative paths. */
function walkSqlFiles(dir, pkgRoot) {
  if (!existsSync(dir)) return [];
  const found = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...walkSqlFiles(full, pkgRoot));
    else if (entry.isFile() && entry.name.endsWith('.sql')) {
      found.push(relative(pkgRoot, full).replaceAll('\\', '/'));
    }
  }
  return found.sort();
}

/** @description Verify whether an undeclared SQL file under migrations/ matches an explicitly reviewed non-forward class. */
function isReviewedNonForwardSql(app, relSql, pkgDir) {
  const full = join(pkgDir, relSql);
  if (relSql === 'migrations/uninstall.sql') {
    return /\bDROP\s+TABLE\b/i.test(readFileSync(full, 'utf8'));
  }
  if (/^migrations\/sqlite\/[^/]+\.sql$/.test(relSql)) return true;
  if (REVIEWED_READONLY_SQL.has(`${app}/${relSql}`)) {
    return /\bREAD\s+ONLY\b/i.test(readFileSync(full, 'utf8'));
  }
  return false;
}

/** @description Validate manifest migrations: and nativeMigrations: parity against files on disk. */
export function checkPackageMigrations(app, pkgDir, manifest) {
  const violations = [];
  const diskSql = walkSqlFiles(join(pkgDir, 'migrations'), pkgDir);
  const rawMigrations = manifest?.migrations === undefined ? [] : manifest.migrations;
  if (!Array.isArray(rawMigrations)) {
    return { hasMigrations: diskSql.length > 0, violations: [`${app}: migrations must be a list`] };
  }
  const declared = new Set();
  for (const entry of rawMigrations) {
    const id = typeof entry === 'string' ? entry : (typeof entry?.id === 'string' ? entry.id : '');
    if (!id || isAbsolute(id) || id.includes('..')) {
      violations.push(`${app}: malformed migration entry ${JSON.stringify(entry)}`);
      continue;
    }
    if (declared.has(id)) violations.push(`${app}: duplicate declared migration ${id}`);
    declared.add(id);
    const target = join(pkgDir, id);
    if (!existsSync(target) || !statSync(target).isFile()) {
      violations.push(`${app}: declared migration missing on disk: ${id}`);
    }
  }
  for (const sqlFile of diskSql) {
    if (!declared.has(sqlFile) && !isReviewedNonForwardSql(app, sqlFile, pkgDir)) {
      violations.push(`${app}: undeclared forward migration on disk: ${sqlFile}`);
    }
  }
  validateNativeSkips(app, manifest?.nativeMigrations, declared, violations);
  return { hasMigrations: diskSql.length > 0 || rawMigrations.length > 0, violations };
}

/** @description Validate nativeMigrations skip entries reference declared migrations with explicit reasons. */
function validateNativeSkips(app, rawNative, declared, violations) {
  if (rawNative === undefined) return;
  if (!Array.isArray(rawNative)) {
    violations.push(`${app}: nativeMigrations must be a list`);
    return;
  }
  for (const entry of rawNative) {
    if (!entry || typeof entry !== 'object' || typeof entry.id !== 'string') {
      violations.push(`${app}: malformed nativeMigrations entry ${JSON.stringify(entry)}`);
      continue;
    }
    if (!declared.has(entry.id)) violations.push(`${app}: nativeMigrations references undeclared migration ${entry.id}`);
    if (entry.native !== 'skip') violations.push(`${app}: nativeMigrations ${entry.id} must declare native: skip`);
    if (typeof entry.reason !== 'string' || !entry.reason.trim()) {
      violations.push(`${app}: nativeMigrations ${entry.id} must include a non-empty reason`);
    }
  }
}

/** @description Validate catalog internal structure: unique IDs, valid HTTP syntax, no overlap, declared permissions/roles. */
function checkCatalogStructure(app, manifest, catalog, violations) {
  const permNames = new Set(Object.keys(catalog?.permissions || {}));
  const roleNames = new Set(Object.keys(catalog?.roles || {}));
  const httpBindings = Array.isArray(catalog?.bindings?.http) ? catalog.bindings.http : [];
  for (const [kind, list] of Object.entries(catalog?.bindings || {})) {
    if (!Array.isArray(list)) continue;
    const seenIds = new Set();
    for (const binding of list) {
      if (!binding?.id || seenIds.has(binding.id)) violations.push(`${app}: duplicate or missing bindings.${kind} id ${binding?.id}`);
      seenIds.add(binding?.id);
      const perms = bindingPermissions(binding);
      if (perms.length === 0) violations.push(`${app}: bindings.${kind}.${binding?.id} has empty allOf`);
      for (const perm of perms) {
        if (!permNames.has(perm)) violations.push(`${app}: bindings.${kind}.${binding?.id} references unknown permission ${perm}`);
      }
      if (kind === 'http') validateHttpBindingSyntax(app, binding, violations);
    }
  }
  for (let i = 0; i < httpBindings.length; i += 1) {
    for (let j = i + 1; j < httpBindings.length; j += 1) {
      if (bindingsOverlap(httpBindings[i], httpBindings[j])) {
        violations.push(`${app}: overlapping HTTP bindings ${httpBindings[i].id} and ${httpBindings[j].id}`);
      }
    }
  }
  checkRolesAndTemplates(app, manifest, catalog, permNames, roleNames, violations);
}

/** @description Check method/path canonicalization for one bindings.http entry. */
function validateHttpBindingSyntax(app, binding, violations) {
  if (!HTTP_METHOD.test(String(binding.method || ''))) {
    violations.push(`${app}: bindings.http.${binding.id} has invalid method ${binding.method}`);
  }
  if (typeof binding.path !== 'string' || !binding.path.startsWith('/') || (binding.path.length > 1 && binding.path.endsWith('/'))) {
    violations.push(`${app}: bindings.http.${binding.id} has non-canonical path ${binding.path}`);
  }
}

/** @description Verify role grants reference declared permissions and roleTemplates reference declared roles. */
function checkRolesAndTemplates(app, manifest, catalog, permNames, roleNames, violations) {
  for (const [roleName, role] of Object.entries(catalog?.roles || {})) {
    for (const grant of role?.grants || []) {
      if (!permNames.has(grant?.permission)) {
        violations.push(`${app}: role ${roleName} references unknown permission ${grant?.permission}`);
      }
    }
  }
  for (const tpl of manifest?.authorization?.roleTemplates || []) {
    for (const member of tpl?.members || []) {
      if (member?.app === app && !roleNames.has(member?.role)) {
        violations.push(`${app}: roleTemplate ${tpl.id} references unknown role ${member?.role}`);
      }
    }
  }
}

/** @description Collect owned manifest HTTP paths (smoke, summary, readiness, ui, experience, artifacts, staticFiles). */
function collectManifestHttpTargets(manifest, mountPaths) {
  const owns = (raw) => {
    const p = normalizeHttpPath(raw);
    return mountPaths.some((m) => { const mn = normalizeHttpPath(m); return p === mn || p.startsWith(`${mn}/`); });
  };
  const targets = [];
  const pushIfOwned = (where, method, raw, requireOwned = true) => {
    if (typeof raw === 'string' && raw.startsWith('/') && (!requireOwned || owns(raw))) {
      targets.push({ where, method: String(method || 'GET').toUpperCase(), path: normalizeHttpPath(raw) });
    }
  };
  pushIfOwned('summary.path', 'GET', manifest?.summary?.path, false);
  for (const rd of Array.isArray(manifest?.readiness) ? manifest.readiness : []) {
    pushIfOwned(`readiness[${rd?.name}]`, 'GET', rd?.path, false);
  }
  const uiList = [
    ...(Array.isArray(manifest?.ui?.static) ? manifest.ui.static : []),
    ...(Array.isArray(manifest?.ui?.dynamic) ? manifest.ui.dynamic : []),
  ];
  for (const ui of uiList) pushIfOwned(`ui[${ui?.toolName || ui?.id || '?'}]`, 'GET', ui?.route || ui?.iframeUrl, true);
  pushIfOwned('experience.entry', 'GET', manifest?.experience?.entry, true);
  const smokes = Array.isArray(manifest?.smoke) ? manifest.smoke : (manifest?.smoke ? [manifest.smoke] : []);
  for (const sm of smokes) pushIfOwned(`smoke[${sm?.name || 'default'}]`, sm?.method || 'GET', sm?.path, false);
  for (const acc of manifest?.artifacts?.accepts || []) {
    pushIfOwned(`artifacts.accepts[${acc?.id}]`, acc?.mode || 'POST', acc?.endpoint, true);
  }
  for (const prov of manifest?.artifacts?.provides || []) pushIfOwned('artifacts.provides', 'GET', prov?.list, true);
  for (const sf of Array.isArray(manifest?.staticFiles) ? manifest.staticFiles : []) {
    pushIfOwned('staticFiles', 'GET', typeof sf === 'string' ? sf : (sf?.route || sf?.path || sf?.url), false);
  }
  return targets;
}

/** @description Parse a route-backed tool's method and normalized target path if it points at an HTTP route. */
function extractToolRouteTarget(tool) {
  const endpoint = tool?.executor?.apiEndpoint || tool?.apiEndpoint;
  if (typeof endpoint === 'string') {
    const match = /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+(\/\S+)$/.exec(endpoint.trim());
    if (match) return { method: match[1], path: match[2].replace(/\{[^}]+\}/g, ':param') };
  }
  if (typeof tool?.executor?.route === 'string') {
    return {
      method: String(tool.executor.method || 'POST').toUpperCase(),
      path: tool.executor.route.replace(/\{[^}]+\}/g, ':param'),
    };
  }
  return null;
}

/** @description Verify manifest tools, bots, and manifest HTTP targets are unambiguously bound in authorization.yaml. */
function checkManifestBindings(app, manifest, catalog, mountPaths, violations) {
  for (const target of collectManifestHttpTargets(manifest, mountPaths)) {
    const res = httpPermissions(catalog, mountPaths, target.method, target.path);
    if (res.status !== 'ok') {
      violations.push(`${app}: unbound ${target.where} (${target.method} ${target.path}) [${res.status}]`);
    }
  }
  const toolBindings = new Map(
    (Array.isArray(catalog?.bindings?.tools) ? catalog.bindings.tools : []).map((b) => [b.id, bindingPermissions(b)]),
  );
  for (const tool of Array.isArray(manifest?.tools) ? manifest.tools : []) {
    if (!tool?.name) continue;
    if (!toolBindings.has(tool.name)) {
      violations.push(`${app}: manifest tool ${tool.name} is unbound in authorization.yaml`);
      continue;
    }
    const routeTarget = extractToolRouteTarget(tool);
    if (!routeTarget) continue;
    const httpRes = httpPermissions(catalog, mountPaths, routeTarget.method, routeTarget.path);
    if (httpRes.status !== 'ok') {
      violations.push(`${app}: route-backed tool ${tool.name} targets unbound route ${routeTarget.method} ${routeTarget.path}`);
      continue;
    }
    const expected = [...toolBindings.get(tool.name)].sort().join(',');
    const actual = [...httpRes.allOf].sort().join(',');
    if (expected !== actual) {
      violations.push(`${app}: tool ${tool.name} permissions [${expected}] do not match route ${routeTarget.method} ${routeTarget.path} [${actual}]`);
    }
  }
  const botBindings = new Set((Array.isArray(catalog?.bindings?.bots) ? catalog.bindings.bots : []).map((b) => b.id));
  for (const bot of Array.isArray(manifest?.bots) ? manifest.bots : []) {
    const keys = [bot?.name, bot?.agentId].filter(Boolean);
    if (keys.length > 0 && !keys.some((key) => botBindings.has(key))) {
      violations.push(`${app}: manifest bot ${keys.join('/')} is unbound in authorization.yaml`);
    }
  }
  return toolBindings;
}

/** @description Check all dynamically mounted routes and runtime-registered package tools against authorization.yaml. */
async function checkDynamicAppRoutes(app, pkgDir, manifest, catalog, mountPaths, toolBindings, toolchain, violations) {
  const anonRoutes = [];
  for (const route of manifest?.routes || []) {
    for (const anon of route?.anonymousRoutes || []) {
      anonRoutes.push({ method: String(anon.method || 'GET').toUpperCase(), path: joinMountPath(route.mountPath, anon.path) });
    }
  }
  const registeredTools = new Set();
  const sharedTools = { register(name) { if (typeof name === 'string') registeredTools.add(name); } };
  const seen = new Map();
  for (const routeDecl of manifest?.routes || []) {
    const res = await discoverDynamicRoutes(app, pkgDir, routeDecl, toolchain, sharedTools);
    if (!res.ok) {
      violations.push(`${app}: route module ${routeDecl.module} (${routeDecl.factory || 'default'}) failed to load: ${res.error}`);
      continue;
    }
    for (const item of res.routes) {
      const methods = item.method === 'ALL' ? ['GET', 'POST'] : [item.method];
      for (const method of methods) {
        seen.set(`${method} ${normalizeHttpPath(item.path)}`, { method, path: normalizeHttpPath(item.path), module: routeDecl.module });
      }
    }
  }
  for (const entry of seen.values()) {
    const isAnon = anonRoutes.some((anon) =>
      anon.method === entry.method && matchesBindingPath(anon.path, entry.path.replace(/:([A-Za-z_][A-Za-z0-9_]*)/g, 'paramVal')));
    if (isAnon) continue;
    const res = httpPermissions(catalog, mountPaths, entry.method, entry.path);
    if (res.status !== 'ok') {
      violations.push(`${app}: mounted route ${entry.method} ${entry.path} (${entry.module}) is ${res.status} in authorization.yaml`);
    }
  }
  for (const toolName of registeredTools) {
    if (!toolBindings.has(toolName)) {
      violations.push(`${app}: runtime-registered tool ${toolName} is unbound in authorization.yaml`);
    }
  }
  return seen.size;
}

/** @description Run complete migration-manifest and authorization-binding parity checks across a store checkout. */
export async function checkStoreParity(repoRoot, { forceBuiltin = false, requireDynamic = false, toolchainOverride = null } = {}) {
  const root = resolve(repoRoot);
  const toolchain = toolchainOverride || (forceBuiltin ? null : resolveToolchain(root));
  if (requireDynamic && !toolchain) {
    throw new Error('STORE_CI_TOOLCHAIN (express + js-yaml) is required when --require-dynamic is set');
  }
  const apps = readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(root, entry.name, 'oshal-app.yaml')))
    .map((entry) => entry.name)
    .sort();
  const summary = {
    packages: apps.length,
    migratedPackages: 0,
    authorizedPackages: 0,
    dynamicRoutesChecked: 0,
    mode: toolchain ? 'dynamic' : 'manifest-only',
    violations: [],
  };
  for (const app of apps) {
    await auditOnePackage(root, app, toolchain, forceBuiltin, summary);
  }
  return summary;
}

/** @description Audit one package's migrations and authorization catalog into the shared summary. */
async function auditOnePackage(root, app, toolchain, forceBuiltin, summary) {
  const pkgDir = join(root, app);
  const manifestPath = join(pkgDir, 'oshal-app.yaml');
  let manifest;
  try {
    manifest = loadYamlText(readFileSync(manifestPath, 'utf8'), `${app}/oshal-app.yaml`, root, { forceBuiltin });
  } catch (error) {
    summary.violations.push(`${app}: failed to parse oshal-app.yaml: ${error.message}`);
    return;
  }
  const migResult = checkPackageMigrations(app, pkgDir, manifest);
  if (migResult.hasMigrations) summary.migratedPackages += 1;
  summary.violations.push(...migResult.violations);
  const authOnDisk = existsSync(join(pkgDir, 'authorization.yaml'));
  if (authOnDisk && !manifest?.authorization) {
    summary.violations.push(`${app}: authorization.yaml exists on disk but manifest.authorization is absent`);
    return;
  }
  if (!manifest?.authorization) return;
  summary.authorizedPackages += 1;
  const catalogRel = manifest.authorization.catalog || 'authorization.yaml';
  const catalogPath = join(pkgDir, catalogRel);
  if (!existsSync(catalogPath) || !statSync(catalogPath).isFile()) {
    summary.violations.push(`${app}: declared authorization catalog missing on disk: ${catalogRel}`);
    return;
  }
  let catalog;
  try {
    catalog = loadYamlText(readFileSync(catalogPath, 'utf8'), `${app}/${catalogRel}`, root, { forceBuiltin });
  } catch (error) {
    summary.violations.push(`${app}: failed to parse ${catalogRel}: ${error.message}`);
    return;
  }
  const mountPaths = [...new Set((manifest.routes || []).map((r) => r?.mountPath).filter(Boolean))];
  checkCatalogLimits(app, catalog, manifest, summary.violations);
  checkCatalogStructure(app, manifest, catalog, summary.violations);
  const toolBindings = checkManifestBindings(app, manifest, catalog, mountPaths, summary.violations);
  if (toolchain) {
    summary.dynamicRoutesChecked += await checkDynamicAppRoutes(
      app, pkgDir, manifest, catalog, mountPaths, toolBindings, toolchain, summary.violations,
    );
  }
}

/** @description Parse CLI arguments for standalone execution. */
function parseArgs(argv) {
  let root = resolve(fileURLToPath(import.meta.url), '..', '..', '..');
  let requireDynamic = false;
  let forceBuiltin = false;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--root' && argv[i + 1]) { root = resolve(argv[i + 1]); i += 1; }
    else if (argv[i] === '--require-dynamic') requireDynamic = true;
    else if (argv[i] === '--builtin-yaml') forceBuiltin = true;
    else throw new Error(`Unknown argument: ${argv[i]}`);
  }
  return { root, requireDynamic, forceBuiltin };
}

/** @description CLI entrypoint for store CI and security workflows. */
export async function main(argv = process.argv.slice(2)) {
  const { root, requireDynamic, forceBuiltin } = parseArgs(argv);
  const result = await checkStoreParity(root, { requireDynamic, forceBuiltin });
  if (result.violations.length > 0) {
    for (const violation of result.violations) console.error(`FAIL: ${violation}`);
    throw new Error(`Auth & migration parity failed with ${result.violations.length} violation(s)`);
  }
  console.log(
    `Auth & migration parity passed: ${result.packages} packages, ${result.migratedPackages} migrated, `
    + `${result.authorizedPackages} authorized catalogs, ${result.dynamicRoutesChecked} dynamic routes checked (${result.mode})`,
  );
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
