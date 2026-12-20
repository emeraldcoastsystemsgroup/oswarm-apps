import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const store = path.resolve(root, '..');
const toolchain = path.resolve(process.env.STORE_CI_TOOLCHAIN || path.join(store, 'scripts', 'toolchain'));
const need = createRequire(path.join(toolchain, 'package.json'));
const yaml = need('js-yaml');
const audit = need(path.join(root, 'lib', 'shelf-audit.js'));

test('assertNoCallerOverride refuses every caller/tenant override header (case-insensitive) with strict 403', () => {
  audit.assertNoCallerOverride({});
  audit.assertNoCallerOverride({ accept: 'application/json', 'x-request-id': 'req-1' });
  for (const header of ['x-user-id', 'X-Forwarded-User', 'X-OSHAL-TENANT-ID', 'x-impersonate-user', 'x-actor-id']) {
    assert.throws(
      () => audit.assertNoCallerOverride({ [header]: 'spoofed' }),
      (err) => err.status === 403 && err.code === 'caller_override_refused',
      `expected 403 for ${header}`,
    );
  }
});

test('parseShelfFilter enforces strict allowlist and rejects array/object query pollution', () => {
  assert.deepEqual(audit.parseShelfFilter({}), { app: 'all', catalog: 'all', q: '' });
  assert.deepEqual(audit.parseShelfFilter({ app: 'SCAN-TO-PRINT', catalog: 'CATALOG', q: '  maker ' }), {
    app: 'scan-to-print',
    catalog: 'catalog',
    q: 'maker',
  });
  for (const bad of [
    { owner: 'alice' },
    { app: ['design-studio', 'cad-studio'] },
    { q: { nested: 'x' } },
    { app: 'bad/slug!' },
    { catalog: 'unknown' },
    { q: 'a'.repeat(81) },
  ]) {
    assert.throws(
      () => audit.parseShelfFilter(bad),
      (err) => err.status === 400 && err.code === 'invalid_filter',
      `expected 400 for ${JSON.stringify(bad)}`,
    );
  }
});

test('inspectCatalogLimits enforces oshald 256-entry cap across all 8 authorization catalog sections', () => {
  const ok = audit.inspectCatalogLimits({
    bindings: { http: new Array(256).fill({ method: 'GET', path: '/' }) },
    roles: { engineer: {} },
    permissions: { 'app.open': {} },
    resources: { shelf: {} },
  });
  assert.equal(ok.ok, true);
  assert.equal(ok.counts['bindings.http'], 256);
  assert.deepEqual(ok.violations, []);

  const tooManyHttp = audit.inspectCatalogLimits({
    bindings: { http: new Array(257).fill({ method: 'GET', path: '/' }) },
  });
  assert.equal(tooManyHttp.ok, false);
  assert.deepEqual(tooManyHttp.violations, [{ section: 'bindings.http', count: 257, maxEntries: 256 }]);

  const tooManyRoles = {};
  for (let i = 0; i < 257; i += 1) tooManyRoles[`r${i}`] = {};
  const roleViolation = audit.inspectCatalogLimits({ roles: tooManyRoles });
  assert.equal(roleViolation.ok, false);
  assert.deepEqual(roleViolation.violations, [{ section: 'roles', count: 257, maxEntries: 256 }]);
});

test('csvCell and mdCell neutralize leading-whitespace/NUL/NBSP/ZWSP/BOM formulas and Markdown table delimiters', () => {
  assert.equal(audit.csvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.equal(audit.csvCell('   =CMD'), "'   =CMD");
  assert.equal(audit.csvCell('\n+1+1'), "' +1+1");
  assert.equal(audit.csvCell('\u0000  -2'), "'  -2");
  assert.equal(audit.csvCell('\u00a0@evil'), "'\u00a0@evil");
  assert.equal(audit.csvCell('\u200b=1'), "'\u200b=1");
  assert.equal(audit.csvCell('\ufeff+2'), `'\ufeff+2`);
  assert.equal(audit.csvCell('\t=1'), "'\t=1");
  assert.equal(audit.mdCell('app|name`<x>`'), 'app\\|name\\`&lt;x&gt;\\`');
});

test('summarizeShelf produces deterministic role-closure audit and credential-free JSON/CSV/Markdown exports', () => {
  const full = audit.summarizeShelf({ storeDir: store, loadYaml: yaml.load });
  assert.equal(full.schema, 'engineering-shelf-audit.v1');
  assert.equal(full.package, 'engineering-shelf');
  assert.equal(full.totals.members, 6);
  assert.equal(full.totals.matchingMembers, 6);
  assert.equal(full.totals.withCatalog, 2);
  assert.equal(full.totals.catalogFree, 4);
  assert.equal(full.totals.allRolesValid, true);
  assert.equal(full.totals.allWithinCatalogCaps, true);

  const catalogOnly = audit.summarizeShelf({ storeDir: store, filter: { catalog: 'catalog' }, loadYaml: yaml.load });
  assert.deepEqual(catalogOnly.members.map((m) => m.app).sort(), ['engineering-shelf', 'scan-to-print']);

  const scanOnly = audit.summarizeShelf({ storeDir: store, filter: { app: 'scan-to-print', q: 'maker' }, loadYaml: yaml.load });
  assert.equal(scanOnly.members.length, 1);
  assert.equal(scanOnly.members[0].mappedRole, 'maker');

  const csv = audit.shelfSummaryToCsv(full.members);
  assert.ok(csv.endsWith('\r\n'));
  assert.ok(csv.includes("'@app-admin"), 'leading @ role in CSV must be formula-neutralized');
  assert.ok(csv.includes('scan-to-print'));

  const json = audit.shelfSummaryToJson(full);
  assert.ok(json.endsWith('\n'));
  assert.equal(JSON.parse(json).totals.allWithinCatalogCaps, true);

  const md = audit.shelfSummaryToMarkdown(full);
  assert.ok(md.endsWith('\n'));
  assert.ok(md.includes('# Engineering Shelf Role-Closure Audit'));
  assert.ok(md.includes('| scan-to-print |'));
  assert.doesNotMatch(json + csv + md, /authorization:|bearer |api[_-]?key|secret/i);
});
