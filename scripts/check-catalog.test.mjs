/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * DATE/TIME           | AUTHOR                                     | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 2026-08-06 00:10:00 | maintainer@emeraldcoastsystemsgroup.com   | Mutation-proof the catalog gate against version/source drift, missing and phantom entries, duplicate ids, and the retired schema URL using isolated temporary stores; prove every package job waits for both store contract gates.
 * 2026-09-16 00:00:00 | maintainer@emeraldcoastsystemsgroup.com   | Require the catalog-parity job to run the dependency-mirror mutation suite too, so the guard that keeps marketplace.json's dependency block generated cannot be dropped from CI without this suite going red.
 * 2026-09-16 12:00:00 | maintainer@emeraldcoastsystemsgroup.com   | The fixture carries the audit binding a real entry has, plus mutation cases for a drifted and a missing record — the exact shape that let calendar 1.1.0 ship against a 1.0.0 stamp and made every install of it fail closed while this gate stayed green.
 * 2026-11-28 03:32:00 | maintainer@emeraldcoastsystemsgroup.com   | Add mutation tests for manifest-to-catalog description parity (AGY-14): drifted catalog or manifest descriptions across plain, folded, literal, and quoted YAML scalars, missing descriptions, scoped/self-expiring exemptions, and full-store parity against js-yaml.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  catalogProblems, CURRENT_SCHEMA, DESCRIPTION_PARITY_EXEMPT, readManifestDescription,
} from './check-catalog.mjs';

const AUDIT_SHA = 'a'.repeat(40);

const SOURCE = {
  type: 'git-subdir',
  url: 'https://github.com/emeraldcoastsystemsgroup/oswarm-apps',
  path: 'example',
  ref: 'main',
};

function createFixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oshal-catalog-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'example'));
  fs.writeFileSync(path.join(root, 'example', 'oshal-app.yaml'), [
    'name: example',
    'suite: ai-engineering # reviewed shelf',
    'displayName: Example App',
    'description: Example application for catalog parity checks.',
    'version: 1.2.3',
    'source:',
    '  type: git-subdir',
    '  url: https://github.com/emeraldcoastsystemsgroup/oswarm-apps',
    '  path: example',
    '  ref: main',
    '',
  ].join('\n'));
  fs.writeFileSync(path.join(root, 'README.md'), '# Fixture store\n');
  // A real catalog entry carries an audit binding, and the installer refuses a package whose
  // record does not describe the catalog's version — so the fixture carries one too.
  fs.mkdirSync(path.join(root, 'audits'));
  fs.writeFileSync(path.join(root, 'audits', 'example.json'), `${JSON.stringify({
    profileVersion: 1, app: 'example', version: '1.2.3', sourceSha: AUDIT_SHA,
    status: 'pending', auditedAt: null, evidence: [],
  }, null, 2)}
`);
  const marketplace = {
    $schema: CURRENT_SCHEMA,
    apps: [{
      name: 'example',
      suite: 'ai-engineering',
      displayName: 'Example App',
      description: 'Example application for catalog parity checks.',
      version: '1.2.3',
      source: { ...SOURCE },
      audit: { record: 'audits/example.json', sourceSha: AUDIT_SHA },
    }],
  };
  const writeMarketplace = () => fs.writeFileSync(
    path.join(root, 'marketplace.json'),
    `${JSON.stringify(marketplace, null, 2)}\n`,
  );
  writeMarketplace();
  return { root, marketplace, writeMarketplace };
}

const checkFixture = (root) => catalogProblems(root, { checkGeneratedReadme: false });

test('a complete one-package catalog satisfies every mirrored field', (t) => {
  const { root } = createFixture(t);
  assert.deepEqual(checkFixture(root), []);
});

test('version and source path drift are both release-blocking', (t) => {
  const { root, marketplace, writeMarketplace } = createFixture(t);
  marketplace.apps[0].version = '9.9.9';
  marketplace.apps[0].source.path = 'wrong-folder';
  writeMarketplace();
  const problems = checkFixture(root).join('\n');
  assert.match(problems, /catalog version="9\.9\.9", manifest version="1\.2\.3"/);
  assert.match(problems, /catalog source\.path="wrong-folder", manifest source\.path="example"/);
});

test('missing, phantom, and duplicate catalog identities fail closed', (t) => {
  const { root, marketplace, writeMarketplace } = createFixture(t);
  marketplace.apps = [
    { ...marketplace.apps[0], name: 'phantom', source: { ...SOURCE, path: 'phantom' } },
    { ...marketplace.apps[0], name: 'phantom', source: { ...SOURCE, path: 'phantom' } },
  ];
  writeMarketplace();
  const problems = checkFixture(root).join('\n');
  assert.match(problems, /repeats app name\(s\): phantom/);
  assert.match(problems, /example \(example\) has no marketplace\.json entry/);
  assert.match(problems, /lists "phantom" without a package manifest/);
});

test('the retired marketplace schema URL is rejected explicitly', (t) => {
  const { root, marketplace, writeMarketplace } = createFixture(t);
  marketplace.$schema = CURRENT_SCHEMA.replace('/oshal/', '/open-shal/');
  writeMarketplace();
  const problems = checkFixture(root).join('\n');
  assert.match(problems, /marketplace\.json \$schema must be/);
  assert.match(problems, /references the retired open-shal archive/);
});

test('every package job waits for non-empty discovery and catalog parity', () => {
  const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const workflow = fs.readFileSync(path.join(repositoryRoot, '.github', 'workflows', 'store-ci.yml'), 'utf8');
  const lines = workflow.split(/\r?\n/);
  const packageJobs = [
    'little-monsters', 'game-show', 'dnd', 'video', 'kalshi', 'bake-off', 'world',
    'switchboard', 'presentations', 'spaces', 'payroll', 'career-hunter', 'rides',
    'pumpkin', 'venture-plan',
  ];
  const jobBlock = (job) => {
    const start = lines.findIndex((line) => line === `  ${job}:`);
    assert.notEqual(start, -1, `store-ci lost the ${job} job`);
    let end = start + 1;
    while (end < lines.length && !/^  [a-z0-9-]+:\s*$/.test(lines[end])) end += 1;
    return lines.slice(start, end).join('\n');
  };
  assert.match(jobBlock('test-discovery'), /node scripts\/security\/check-store-test-discovery\.mjs/);
  assert.match(jobBlock('catalog-parity'), /node scripts\/check-catalog\.mjs/);
  assert.match(jobBlock('catalog-parity'), /node --test scripts\/check-catalog\.test\.mjs/);
  assert.match(jobBlock('catalog-parity'), /node --test scripts\/gen-catalog-dependencies\.test\.mjs/);
  for (const job of packageJobs) {
    assert.match(
      jobBlock(job),
      /^    needs: \[test-discovery, catalog-parity\]$/m,
      `${job} can start before the store contract gates`,
    );
  }
});

test('an audit record whose version drifts from the catalog fails the gate', (t) => {
  const { root } = createFixture(t);
  const recordPath = path.join(root, 'audits', 'example.json');
  const record = JSON.parse(fs.readFileSync(recordPath, 'utf8'));
  record.version = '1.0.0';                    // the package shipped 1.2.3; the stamp never moved
  fs.writeFileSync(recordPath, `${JSON.stringify(record, null, 2)}
`);
  const problems = checkFixture(root);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /version="1\.0\.0", catalog version="1\.2\.3"/);
});

test('a missing audit record fails the gate', (t) => {
  const { root } = createFixture(t);
  fs.rmSync(path.join(root, 'audits', 'example.json'));
  assert.deepEqual(checkFixture(root), ['example: audits/example.json is missing']);
});

test('catalog description drift from manifest fails closed', (t) => {
  const { root, marketplace, writeMarketplace } = createFixture(t);
  marketplace.apps[0].description = 'Stale catalog summary that drifted from the manifest.';
  writeMarketplace();
  const problems = checkFixture(root);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /^example: catalog description differs from example\/oshal-app\.yaml description/);
});

test('manifest description drift fails closed across folded, literal, and double-quoted YAML scalars', (t) => {
  const cases = [
    ['folded', 'description: >-\n  Example application for\n  catalog parity checks.', 'description: >-\n  Example application with\n  drifted manifest text.'],
    ['literal', 'description: |-\n  Example application for\n  catalog parity checks.', 'description: |-\n  Example application with\n  drifted literal text.'],
    ['double-quoted', 'description: "Example application for catalog parity checks."', 'description: "Drifted \\"quoted\\" manifest text."'],
  ];
  for (const [label, matchingBlock, driftedBlock] of cases) {
    const { root } = createFixture(t);
    const manifestPath = path.join(root, 'example', 'oshal-app.yaml');
    const base = fs.readFileSync(manifestPath, 'utf8');
    fs.writeFileSync(manifestPath, base.replace(/^description:.*$/m, matchingBlock));
    assert.deepEqual(checkFixture(root), [], `${label} scalar matching normalized text should pass`);
    fs.writeFileSync(manifestPath, base.replace(/^description:.*$/m, driftedBlock));
    const problems = checkFixture(root);
    assert.equal(problems.length, 1, `${label} scalar drift must fail`);
    assert.match(problems[0], /catalog description differs from example\/oshal-app\.yaml description/);
  }
});

test('missing manifest or catalog description fails closed', (t) => {
  const { root, marketplace, writeMarketplace } = createFixture(t);
  delete marketplace.apps[0].description;
  writeMarketplace();
  assert.deepEqual(checkFixture(root), ['example: marketplace.json entry has no description']);

  marketplace.apps[0].description = 'Example application for catalog parity checks.';
  writeMarketplace();
  const manifestPath = path.join(root, 'example', 'oshal-app.yaml');
  fs.writeFileSync(manifestPath, fs.readFileSync(manifestPath, 'utf8').replace(/^description:.*\n/m, ''));
  assert.deepEqual(checkFixture(root), ['example/oshal-app.yaml has no top-level description']);
});

test('description parity exemptions apply only to the named package and fail once resolved', (t) => {
  const { root, marketplace, writeMarketplace } = createFixture(t);
  const exempt = { example: 'Temporary exemption for test.' };
  const resolvedProblems = catalogProblems(root, { checkGeneratedReadme: false, descriptionExempt: exempt });
  assert.equal(resolvedProblems.length, 1);
  assert.match(resolvedProblems[0], /listed in DESCRIPTION_PARITY_EXEMPT but manifest and catalog descriptions now agree/);

  marketplace.apps[0].description = 'Differing description while exempt.';
  writeMarketplace();
  assert.deepEqual(catalogProblems(root, { checkGeneratedReadme: false, descriptionExempt: exempt }), []);
  assert.equal(
    catalogProblems(root, { checkGeneratedReadme: false, descriptionExempt: { other: 'Unrelated.' } }).length,
    1,
    'an unrelated exemption must never hide drift on another package',
  );
});

test('readManifestDescription parses every manifest in the store and live store passes description parity', () => {
  const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  assert.deepEqual(catalogProblems(repositoryRoot), []);
  const marketplace = JSON.parse(fs.readFileSync(path.join(repositoryRoot, 'marketplace.json'), 'utf8'));
  for (const app of marketplace.apps) {
    const manifestText = fs.readFileSync(path.join(repositoryRoot, app.source.path, 'oshal-app.yaml'), 'utf8');
    const parsed = readManifestDescription(manifestText);
    assert.ok(parsed && parsed.length > 0, `${app.name} manifest description must parse non-empty`);
    if (!Object.hasOwn(DESCRIPTION_PARITY_EXEMPT, app.name)) {
      assert.equal(parsed, app.description.replace(/\s+/g, ' ').trim(), `${app.name} description parity`);
    }
  }
});
