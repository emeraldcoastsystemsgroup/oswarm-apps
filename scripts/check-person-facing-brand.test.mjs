/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                    | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1   | maintainer@emeraldcoastsystemsgroup.com   | Unit and negative-control test suite for scripts/check-person-facing-brand.mjs: verifies person-facing "OSHAL" / "Oshal" / "oshal" strings fail while technical identifiers, env vars, filenames, headers, CSS vars, routes, URLs, API enum values and historical Change Log comments pass, and enforces 0 person-facing hits across all store packages.
 * 2   | maintainer@emeraldcoastsystemsgroup.com   | Cover the dedicated path-scoped owner-decision allowlist for Roger's résumé content in career-hunter while asserting non-résumé OSHAL strings in career-hunter still fail.
 * 3   | maintainer@emeraldcoastsystemsgroup.com   | Remove deferred trading-desk exclusion checks now that all 90 store packages (including trading, world, finance, kalshi) are enforced by default (BRAND-4 PR B).
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import * as brandGuard from './check-person-facing-brand.mjs';
import {
  OWNER_DECISION_ALLOWLIST,
  findInLine,
  scanPersonFacingBrand,
  stripComments,
} from './check-person-facing-brand.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Create a disposable repository fixture with one package and custom files. */
function withFixture(files, fn) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'person-brand-'));
  try {
    for (const [rel, content] of Object.entries(files)) {
      const full = path.join(root, rel);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, content);
    }
    return fn(root);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

test('negative controls: person-facing OSHAL / Oshal / oshal strings fail', () => {
  const badLines = [
    '<title>OSHAL Eats</title>',
    '<title>AI Office — OSHAL</title>',
    '<div class="brand">OSHAL Shopping</div>',
    'displayName: Hello OSHAL',
    'Open this page inside oshal and try again.',
    'Choose a photo from OSHAL',
    'You are the helper in OSHAL\'s Cloud app.',
    'Download oshal Node for Windows, macOS or Linux',
    'Install the oshal TV app on your TV',
    'Built by the OSHAL Spotify concierge',
    'My Oshal Workspace',
    'Control Center → Screen Mirroring → OSHAL Mirror',
  ];
  for (const line of badLines) {
    assert.ok(findInLine(line).length >= 1, `expected person-facing hit for: ${line}`);
  }
});

test('positive controls: technical identifiers, env vars, headers, paths, URLs and enum values pass', () => {
  const okLines = [
    'const dataDir = process.env.OSHAL_PACKAGE_DATA_DIR;',
    'name: hello-oshal',
    'path.join(pkgDir, "oshal-app.yaml")',
    'req.headers["x-oshal-tenant-id"]',
    '<div data-oshal-surface="main" class="oshal-card">',
    'var(--oshal-accent-primary)',
    'https://gsquared.oshal.ai/api/hello-oshal/ping',
    'SELECT * FROM oshal_connections WHERE owner_issuer = current_setting(\'oshal.current_issuer\')',
    'const selected = await window.oshalPickArtifact({ accept: ["image/*"] });',
    'const GITHUB_HEADERS = { Accept: "application/vnd.github+json", \'User-Agent\': \'OSHAL\' };',
    'if (ev.source === \'oshal\') return \'Open Swarm\';',
    'brandStyle: { type: string, enum: [my-brand, oshal] }',
    'capabilities: ["markdown", "oshal:chart", "oshal:table"]',
    'WORK_MARK_PREFIX = "OSHALImageAlpha"',
    '\'LocalName\': dbus.String(\'OSHAL-KB\')',
    'Open Settings → Bluetooth → tap OSHAL-KB and press Pair.',
    'Device Manager, Device Connection Manager, Device List, remove oshal, then press Pair.',
  ];
  for (const line of okLines) {
    assert.deepEqual(findInLine(line), [], `expected technical identifier to pass: ${line}`);
  }
  assert.deepEqual(findInLine('Open Settings and remove oshal from your phone.'), ['oshal']);
});

test('owner-decision allowlist preserves Roger\'s résumé content in career-hunter while rejecting non-résumé OSHAL copy', () => {
  assert.ok(
    OWNER_DECISION_ALLOWLIST.every((rule) => rule.reason === "Roger's résumé content: his decision"),
    'every Career résumé exception carries the explicit owner-decision reason',
  );
  const allowedCases = [
    ['career-hunter/engine/jobhunter/gaps.py', '"Reminder: OSHAL ran fully containerized on Gardener — Kubernetes on AWS GovCloud. "'],
    ['career-hunter/engine/jobhunter/gaps.py', '"outcome. (e.g. the OSHAL platform: a custom, fully microservice-based platform you "'],
    ['career-hunter/engine/jobhunter/gaps.py', '"initiative (OSHAL) — what it does, the harnesses/agents, and any speed/cost gains. "'],
    ['career-hunter/engine/jobhunter/gaps.py', '"(Building ECSG and OSHAL counts.) Describe it."'],
    ['career-hunter/engine/jobhunter/cli.py', 's.add_argument("--oshal", action="store_true", help="include the OSHAL / open-source section (opt-in)")'],
    ['career-hunter/engine/jobhunter/dashboard.py', 'msg = f"Generated resume + cover letter{\' (with OSHAL / open-source)\' if include_oshal else \'\'} → {res[\'dir\']}"'],
    ['career-hunter/engine/jobhunter/templates/_job_detail.html', '<span><b>Include OSHAL / open-source work</b> (off by default).</span>'],
    ['career-hunter/oshal-app.yaml', 'OSHAL/open-source variant for input.postingId. When in doubt, use career_draft.'],
    ['career-hunter/routes/career-application-routes.js', 'Awaiting operator approval (standard or OSHAL variant).'],
    ['career-hunter/src-routes/career-application-routes.ts', 'Awaiting operator approval (standard or OSHAL variant).'],
  ];
  for (const [relPath, line] of allowedCases) {
    assert.deepEqual(findInLine(line, relPath), [], `expected résumé content to pass in ${relPath}: ${line}`);
    assert.ok(findInLine(line, 'other-app/tools/index.html').length >= 1, `expected same phrase to fail outside declared path: ${line}`);
  }
  const rejectedCareerCases = [
    ['career-hunter/routes/career-digest.js', 'return `OSHAL Career: ${hits.length} new high-fit matches`;'],
    ['career-hunter/lib/autofill-bookmarklet.js', 'alert("OSHAL offline autofill could not run on this page.");'],
    ['career-hunter/oshal-app.yaml', 'displayName: OSHAL Career'],
    ['career-hunter/engine/jobhunter/cli.py', 'print("OSHAL Career CLI")'],
  ];
  for (const [relPath, line] of rejectedCareerCases) {
    assert.ok(findInLine(line, relPath).length >= 1, `expected non-résumé copy to fail in ${relPath}: ${line}`);
  }
});

test('trading-desk packages (trading, world, finance, kalshi) are scanned by default with no deferred list', () => {
  assert.equal('DEFERRED_TRADING_DESK_PACKAGES' in brandGuard, false, 'DEFERRED_TRADING_DESK_PACKAGES is removed');
  withFixture({
    'sample/oshal-app.yaml': 'name: sample\ndisplayName: Sample\n',
    'trading/oshal-app.yaml': 'name: trading\ndisplayName: OSHAL Trading\n',
    'world/oshal-app.yaml': 'name: world\ndisplayName: OSHAL World\n',
    'finance/oshal-app.yaml': 'name: finance\ndisplayName: OSHAL Finance\n',
    'kalshi/oshal-app.yaml': 'name: kalshi\ndisplayName: OSHAL Kalshi\n',
  }, (root) => {
    const all = scanPersonFacingBrand(root);
    assert.equal(all.packagesScanned, 5);
    assert.equal(all.totalHits, 4);
    assert.deepEqual(all.packagesWithHits, ['finance', 'kalshi', 'trading', 'world']);

    const only = scanPersonFacingBrand(root, { packages: ['trading'] });
    assert.equal(only.packagesScanned, 1);
    assert.equal(only.totalHits, 1);
    assert.deepEqual(only.packagesWithHits, ['trading']);
  });
});

test('historical Change Log comments and code comments are ignored while live copy fails', () => {
  const html = [
    '<!-- CHANGE LOG: 1 | maintainer@emeraldcoastsystemsgroup.com | Renamed OSHAL Eats to Eats -->',
    '<html><head><title>Eats</title></head><body><h1>OSHAL Eats</h1></body></html>',
  ].join('\n');
  const js = [
    '/* CHANGE LOG: 1 | maintainer@emeraldcoastsystemsgroup.com | OSHAL legacy note */',
    '// Internal note about OSHAL',
    'const label = "Open Swarm";',
  ].join('\n');
  assert.equal(stripComments(html, '.html').split('\n')[0].trim(), '');
  assert.deepEqual(findInLine(stripComments(html, '.html').split('\n')[1]), ['OSHAL']);
  for (const line of stripComments(js, '.js').split('\n')) {
    assert.deepEqual(findInLine(line), []);
  }
});

test('fixture scan fails closed on person-facing copy and passes on clean packages', () => {
  const dirty = withFixture({
    'sample/oshal-app.yaml': 'name: sample\ndisplayName: OSHAL Sample\n',
    'sample/tools/index.html': '<title>OSHAL Sample</title><div class="oshal-shell">OK</div>\n',
    'sample/routes/app.js': 'const dir = process.env.OSHAL_PACKAGE_DATA_DIR;\n',
  }, (root) => scanPersonFacingBrand(root));
  assert.equal(dirty.totalHits, 2);
  assert.deepEqual(dirty.packagesWithHits, ['sample']);

  const clean = withFixture({
    'sample/oshal-app.yaml': '# CHANGE LOG: OSHAL -> Open Swarm\nname: sample\ndisplayName: Sample\n',
    'sample/tools/index.html': '<title>Sample · Open Swarm</title><div data-oshal-app="sample">OK</div>\n',
    'sample/routes/app.js': 'const dir = process.env.OSHAL_PACKAGE_DATA_DIR;\n',
  }, (root) => scanPersonFacingBrand(root));
  assert.equal(clean.totalHits, 0);
  assert.deepEqual(clean.packagesWithHits, []);
});

test('every store package has zero person-facing OSHAL strings', () => {
  const totalManifests = fs.readdirSync(REPO, { withFileTypes: true })
    .filter((e) => e.isDirectory() && !e.name.startsWith('.') && fs.existsSync(path.join(REPO, e.name, 'oshal-app.yaml')))
    .length;
  const result = scanPersonFacingBrand(REPO);
  assert.equal(result.packagesScanned, totalManifests, 'every store package with oshal-app.yaml is scanned');
  assert.equal(
    result.totalHits,
    0,
    `Found ${result.totalHits} person-facing OSHAL hit(s) in ${result.packagesWithHits.join(', ')}:\n`
    + result.findings.slice(0, 30).map((f) => `  ${f.file}:${f.line}: ${f.text}`).join('\n'),
  );
});
