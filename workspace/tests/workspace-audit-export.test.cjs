/**
 * -----------------------------------------------------------------------------
 * @module workspace-audit-export.test
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');

const ROOT = path.resolve(__dirname, '..');
const STORE = path.resolve(ROOT, '..');
const {
  MAX_CATALOG_ENTRIES,
  CALLER_OVERRIDE_HEADERS,
  hasCallerOverrideHeader,
  assertNoCallerOverride,
  parseWorkspaceFilter,
  inspectCatalogLimits,
  summarizeWorkspace,
  csvCell,
  mdCell,
  workspaceSummaryToCsv,
  workspaceSummaryToJson,
  workspaceSummaryToMarkdown,
} = require(path.join(ROOT, 'lib', 'workspace-audit.js'));

function loadYamlParser() {
  const roots = [
    process.env.STORE_CI_TOOLCHAIN,
    path.resolve(STORE, 'scripts', 'toolchain'),
    process.env.OSHAL_CORE_ROOT,
  ].filter(Boolean);
  for (const base of roots) {
    const pkg = path.resolve(base, 'package.json');
    if (!fs.existsSync(pkg)) continue;
    try { return createRequire(pkg)('js-yaml'); } catch (_) { /* try next */ }
  }
  return require('js-yaml');
}

const yaml = loadYamlParser();

test('caller-identity override headers are refused fail-closed with 403 across all canonical headers', () => {
  assert.equal(hasCallerOverrideHeader({ accept: 'application/json' }), false);
  for (const headerName of CALLER_OVERRIDE_HEADERS) {
    assert.equal(hasCallerOverrideHeader({ [headerName.toUpperCase()]: 'impersonated' }), true, headerName);
    assert.throws(
      () => assertNoCallerOverride({ [headerName]: 'spoofed-subject' }),
      (err) => err && err.status === 403 && err.code === 'caller_override_refused',
    );
    assert.throws(
      () => summarizeWorkspace({ storeDir: STORE, headers: { [headerName.toUpperCase()]: 'spoof' }, loadYaml: yaml.load }),
      (err) => err && err.status === 403 && err.code === 'caller_override_refused',
    );
  }
});

test('parseWorkspaceFilter enforces strict allowlist and rejects array/object query pollution with 400', () => {
  assert.deepEqual(parseWorkspaceFilter({}), { app: '', group: '', section: 'all', q: '' });
  assert.deepEqual(
    parseWorkspaceFilter({ app: 'Switchboard', group: 'My Day', section: 'TOP', q: '  calendar ' }),
    { app: 'switchboard', group: 'My Day', section: 'top', q: 'calendar' },
  );
  assert.throws(() => parseWorkspaceFilter({ owner: 'alice' }), (e) => e.status === 400 && e.code === 'unsupported_param_owner');
  assert.throws(() => parseWorkspaceFilter({ app: ['home', 'social'] }), (e) => e.status === 400 && e.code === 'invalid_app');
  assert.throws(() => parseWorkspaceFilter({ section: 'sidebar' }), (e) => e.status === 400 && e.code === 'invalid_section');
  assert.throws(() => parseWorkspaceFilter({ q: { $ne: '' } }), (e) => e.status === 400 && e.code === 'invalid_q');
  assert.throws(() => parseWorkspaceFilter({ app: '../etc/passwd' }), (e) => e.status === 400 && e.code === 'invalid_app');
  assert.throws(() => parseWorkspaceFilter({ q: 'a'.repeat(81) }), (e) => e.status === 400 && e.code === 'invalid_q');
});

test('inspectCatalogLimits detects oshald 256-entry cap violations across all eight catalog sections', () => {
  assert.deepEqual(inspectCatalogLimits(null), {
    present: false,
    counts: {},
    maxCount: 0,
    violations: [],
    withinCap: true,
  });
  const okCatalog = {
    roles: Array.from({ length: 4 }, (_, i) => ({ id: `r${i}` })),
    permissions: Array.from({ length: 12 }, (_, i) => ({ id: `p${i}` })),
    bindings: { http: Array.from({ length: MAX_CATALOG_ENTRIES }, (_, i) => ({ method: 'GET', path: `/p${i}` })) },
  };
  const okAudit = inspectCatalogLimits(okCatalog);
  assert.equal(okAudit.present, true);
  assert.equal(okAudit.withinCap, true);
  assert.equal(okAudit.maxCount, MAX_CATALOG_ENTRIES);
  assert.deepEqual(okAudit.violations, []);

  const overCatalog = {
    roles: [],
    bindings: { http: Array.from({ length: MAX_CATALOG_ENTRIES + 1 }, (_, i) => ({ method: 'GET', path: `/p${i}` })) },
  };
  const overAudit = inspectCatalogLimits(overCatalog);
  assert.equal(overAudit.withinCap, false);
  assert.deepEqual(overAudit.violations, [{ section: 'bindings.http', count: 257, cap: 256 }]);
});

test('summarizeWorkspace verifies live six-member composition, zero catalog-cap violations, and filtering', () => {
  const full = summarizeWorkspace({ storeDir: STORE, query: {}, loadYaml: yaml.load });
  assert.equal(full.schema, 'oshal.workspace.audit.v1');
  assert.equal(full.group.name, 'workspace');
  assert.equal(full.group.kind, 'group');
  assert.equal(full.group.codeFree, true);
  assert.equal(full.group.chatBot, 'home-bot');
  assert.equal(full.group.defaultView, 'home-dashboard');
  assert.equal(full.totals.requiredMemberCount, 6);
  assert.equal(full.totals.catalogCapViolations, 0);
  assert.equal(full.totals.totalSetupSteps, 4);
  assert.deepEqual(full.issues, []);
  assert.ok(full.members.every((m) => m.catalog.withinCap), 'every required member authorization catalog stays <= 256');

  const myDay = summarizeWorkspace({ storeDir: STORE, query: { group: 'My Day', section: 'top' }, loadYaml: yaml.load });
  assert.deepEqual(
    myDay.tiles.map((t) => t.surface),
    ['switchboard-today', 'switchboard-inbox', 'switchboard-calendar'],
  );

  const career = summarizeWorkspace({ storeDir: STORE, query: { app: 'career-hunter', q: 'stories' }, loadYaml: yaml.load });
  assert.equal(career.setupSteps.length, 1);
  assert.equal(career.setupSteps[0].readiness, 'stories');
  assert.equal(career.setupSteps[0].valid, true);
});

test('CSV, JSON, and Markdown exporters neutralize formulas/delimiters and remain credential-free', () => {
  assert.equal(csvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.equal(csvCell('  +cmd'), "'  +cmd");
  assert.equal(csvCell('\u0000=EVIL()'), "'=EVIL()");
  assert.equal(csvCell('\u00A0-10'), "'\u00A0-10");
  assert.equal(csvCell('\u200B@RISK'), "'\u200B@RISK");
  assert.equal(csvCell('\uFEFF=1+1'), "'\uFEFF=1+1");
  assert.equal(mdCell('A | B `c`\n<script>'), 'A \\| B \\`c\\` &lt;script&gt;');

  const summary = summarizeWorkspace({ storeDir: STORE, query: { group: 'My Day' }, loadYaml: yaml.load });
  const csv = workspaceSummaryToCsv(summary);
  const json = workspaceSummaryToJson(summary);
  const md = workspaceSummaryToMarkdown(summary);

  assert.match(csv, /^row_type,app,surface_or_probe,group_or_fix,section,label,detail\r\n/);
  assert.match(csv, /tile,switchboard,switchboard-calendar,My Day,top,/);
  assert.equal(JSON.parse(json).schema, 'oshal.workspace.audit.v1');
  assert.match(md, /^# Home Workspace Audit \(/);
  assert.match(md, /## Member Authorization Catalogs/);
  assert.match(md, /\| switchboard \| switchboard-calendar \| My Day \| top \|/);
  for (const out of [csv, json, md]) {
    assert.doesNotMatch(out, /token|secret|password|bearer|authorization:/i);
  }
});
