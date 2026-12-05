/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                    | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1   | maintainer@emeraldcoastsystemsgroup.com   | Pin disposable PostgreSQL volume hygiene: mutation-test the static guard, assert the entire store tree passes, and start/stop one real disposable PostgreSQL container through scripts/editor-source-projects/postgres.fixture.mjs asserting zero anonymous volumes attached and zero volumes remaining in `docker volume ls -q` (by exact name, not total).
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkDisposablePgVolumes, checkFileSource } from './check-disposable-pg-volumes.mjs';
import { fixture } from './editor-source-projects/postgres.fixture.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DOCKER = 'docker';

/** @description Run a docker CLI command and return trimmed stdout lines. */
function dockerLines(args) {
  const out = execFileSync(DOCKER, args, { encoding: 'utf8', timeout: 30_000, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  return out ? out.split(/\r?\n/).filter(Boolean) : [];
}

/** @description Resolve the pinned store toolchain directory carrying `pg`. */
function resolveToolchainDir() {
  const candidates = [
    process.env.STORE_CI_TOOLCHAIN,
    process.env.STORE_TOOLCHAIN_YAML,
    path.join(REPO_ROOT, 'scripts', 'toolchain'),
  ].filter(Boolean);
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'node_modules', 'pg', 'package.json'))) return dir;
  }
  throw new Error(`no store toolchain with pg found (checked: ${candidates.join(', ')})`);
}

/** @description Inspect one container and return its volume mount names and tmpfs keys. */
function inspectContainerStorage(name) {
  const raw = execFileSync(DOCKER, ['inspect', name], { encoding: 'utf8', timeout: 30_000 });
  const entry = JSON.parse(raw)[0];
  const volumeMounts = (entry.Mounts ?? [])
    .filter((mount) => mount.Type === 'volume')
    .map((mount) => mount.Name)
    .filter(Boolean);
  const tmpfsTargets = Object.keys(entry.HostConfig?.Tmpfs ?? {});
  return { volumeMounts, tmpfsTargets };
}

/** @description Create a minimal TestContext-compatible lifecycle hook recorder. */
function createLifecycle() {
  const hooks = [];
  return {
    after(fn) { hooks.push(fn); },
    async teardown() {
      for (const fn of [...hooks].reverse()) await fn();
    },
  };
}

test('static guard catches missing --tmpfs and docker rm without -v on synthetic fixtures', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pg-vol-guard-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const cmd = `${'doc'}ker`;
  const runVerb = `${'r'}un`;
  const rmVerb = `${'r'}m`;
  const leakingSh = [
    '#!/usr/bin/env bash',
    `${cmd} ${runVerb} -d --${rmVerb} --name "$db" -e POSTGRES_USER=k -e POSTGRES_PASSWORD=k -e POSTGRES_DB=k postgres:16`,
    `${cmd} ${rmVerb} -f "$db"`,
  ].join('\n');
  const leakingPy = [
    'def start_db(name):',
    `    ${runVerb}('${cmd}', '${runVerb}', '-d', '--${rmVerb}', '--name', name, '-e', 'POSTGRES_PASSWORD=k', 'postgres:16')`,
  ].join('\n');
  const leakingJs = [
    `${cmd}(['${runVerb}', '--detach', '--tmpfs', '/var/lib/postgresql/data:rw,size=256m', '-e', 'POSTGRES_PASSWORD=k', 'postgres:16-alpine']);`,
    `execFileSync('${cmd}', ['${rmVerb}', '-f', NAME]);`,
  ].join('\n');
  const cleanSh = [
    '#!/usr/bin/env bash',
    `${cmd} ${runVerb} -d --${rmVerb} --name "$db" --tmpfs /var/lib/postgresql/data:rw,size=256m -e POSTGRES_PASSWORD=k postgres:16`,
    `${cmd} ${rmVerb} -f -v "$db"`,
  ].join('\n');
  const singletonSh = [
    '#!/usr/bin/env bash',
    `${cmd} create --name store-career-postgres -e POSTGRES_PASSWORD=p pgvector/pgvector:pg16`,
  ].join('\n');
  fs.writeFileSync(path.join(dir, 'leak.sh'), leakingSh);
  fs.writeFileSync(path.join(dir, 'leak.py'), leakingPy);
  fs.writeFileSync(path.join(dir, 'leak.js'), leakingJs);
  fs.writeFileSync(path.join(dir, 'clean.sh'), cleanSh);
  fs.writeFileSync(path.join(dir, 'singleton.sh'), singletonSh);

  const violations = checkDisposablePgVolumes(dir);
  const summary = violations.map((v) => `${v.file}:${v.rule}`).sort();
  assert.deepEqual(summary, [
    'leak.js:rm-without-volumes',
    'leak.py:missing-tmpfs',
    'leak.sh:missing-tmpfs',
    'leak.sh:rm-without-volumes',
  ]);
  assert.deepEqual(checkFileSource('clean.sh', cleanSh), []);
  assert.deepEqual(checkFileSource('singleton.sh', singletonSh), []);
});

test('every disposable PostgreSQL script in the store mounts tmpfs and removes volumes', () => {
  const violations = checkDisposablePgVolumes(REPO_ROOT);
  const formatted = violations.map((v) => `${v.file}:${v.line} [${v.rule}] ${v.detail}`).join('\n');
  assert.equal(violations.length, 0, `disposable PostgreSQL volume-leak hazards found:\n${formatted}`);
});

test('real disposable PostgreSQL helper starts and ends with zero Docker volumes remaining', async () => {
  const previousToolchain = process.env.STORE_CI_TOOLCHAIN;
  process.env.STORE_CI_TOOLCHAIN = resolveToolchainDir();
  const volumesBefore = new Set(dockerLines(['volume', 'ls', '-q']));
  const containersBefore = new Set(dockerLines(['ps', '-a', '--filter', 'label=oshal.editor-source-fixture', '--format', '{{.Names}}']));
  const lifecycle = createLifecycle();
  let startedContainer = '';
  let attachedVolumes = [];
  let tmpfsTargets = [];
  try {
    const { admin, pool } = await fixture(lifecycle, 'vol_guard');
    const containersDuring = dockerLines(['ps', '-a', '--filter', 'label=oshal.editor-source-fixture', '--format', '{{.Names}}']);
    const created = containersDuring.filter((name) => !containersBefore.has(name));
    assert.equal(created.length, 1, `expected exactly 1 fixture container, found ${JSON.stringify(created)}`);
    startedContainer = created[0];
    ({ volumeMounts: attachedVolumes, tmpfsTargets } = inspectContainerStorage(startedContainer));
    assert.ok(tmpfsTargets.includes('/var/lib/postgresql/data'), `expected tmpfs on /var/lib/postgresql/data, got ${JSON.stringify(tmpfsTargets)}`);
    assert.deepEqual(attachedVolumes, [], `disposable PG container created anonymous volume(s): ${JSON.stringify(attachedVolumes)}`);
    assert.equal((await admin.query('SELECT 1 AS ok')).rows[0].ok, 1);
    assert.equal((await pool.query('SELECT 1 AS ok')).rows[0].ok, 1);
  } finally {
    await lifecycle.teardown();
    if (previousToolchain === undefined) delete process.env.STORE_CI_TOOLCHAIN;
    else process.env.STORE_CI_TOOLCHAIN = previousToolchain;
  }
  const stillRunning = dockerLines(['ps', '-a', '--filter', `name=^/${startedContainer}$`, '--format', '{{.Names}}']);
  assert.deepEqual(stillRunning, [], `fixture container still present after teardown: ${startedContainer}`);
  const volumesAfter = new Set(dockerLines(['volume', 'ls', '-q']));
  const remainingAttached = attachedVolumes.filter((vol) => volumesAfter.has(vol));
  const addedByName = [...volumesAfter].filter((vol) => !volumesBefore.has(vol));
  assert.deepEqual(remainingAttached, [], `volume(s) attached to ${startedContainer} remained after teardown`);
  assert.deepEqual(addedByName, [], `new Docker volume(s) appeared after disposable PG lifecycle: ${JSON.stringify(addedByName)}`);
});
