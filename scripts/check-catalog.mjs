#!/usr/bin/env node
/**
 *
 * Usage: node scripts/check-catalog.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readManifestDependencies, sameDependencies } from './manifest-dependencies.mjs';

const REPOSITORY_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const CURRENT_SCHEMA = 'https://github.com/emeraldcoastsystemsgroup/oshal/blob/main/docs/adr/085-remote-app-packages-and-registries.md';

/**
 * Packages temporarily exempt from manifest-to-catalog description parity, each with the reason.
 * Self-expiring: once an exempt package's descriptions agree, the gate fails until it is removed.
 */
export const DESCRIPTION_PARITY_EXEMPT = Object.freeze({
  'intelligent-career': 'The catalog names the two Career packages apart, so this one keeps its own text.',
});

/** Normalize whitespace so folded YAML lines and single-line JSON descriptions compare on text. */
export function normalizeDescription(value) {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
}

/** Decode a single- or double-quoted YAML scalar, or strip an unquoted trailing comment. */
function decodeYamlScalar(raw) {
  const trimmed = raw.trim();
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    try { return JSON.parse(trimmed); } catch { return null; }
  }
  if (trimmed.length >= 2 && trimmed.startsWith("'") && trimmed.endsWith("'")) {
    return trimmed.slice(1, -1).replace(/''/g, "'");
  }
  return trimmed.replace(/\s+#.*$/, '').trim();
}

/** Read a top-level YAML block scalar (`>` / `>-` / `|` / `|-`) starting after its header line. */
function readBlockScalar(lines, startIndex) {
  let indent = null;
  const body = [];
  for (let i = startIndex + 1; i < lines.length; i += 1) {
    const line = lines[i];
    if (/^[ \t]*$/.test(line)) { body.push(''); continue; }
    const lead = line.match(/^[ ]*/)[0].length;
    if (lead === 0) break;
    if (indent === null) indent = lead;
    if (lead < indent) break;
    body.push(line.slice(indent));
  }
  return normalizeDescription(body.join(' '));
}

/** Read and whitespace-normalize a manifest's top-level `description` scalar without dependencies. */
export function readManifestDescription(text) {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((line) => /^description:[ \t]*(.*)$/.test(line));
  if (start === -1) return null;
  const rest = lines[start].replace(/^description:[ \t]*/, '');
  if (/^[>|][+-]?\d?(?:[ \t]+#.*)?$/.test(rest.trim())) {
    const value = readBlockScalar(lines, start);
    return value || null;
  }
  const parts = [rest.trim()];
  for (let i = start + 1; i < lines.length; i += 1) {
    const line = lines[i];
    if (!/^[ \t]+\S/.test(line)) break;
    parts.push(line.trim());
  }
  const decoded = decodeYamlScalar(parts.filter(Boolean).join(' '));
  const value = normalizeDescription(decoded);
  return value || null;
}

/** Verify a package's manifest description matches its marketplace.json description. */
function descriptionParityProblems(directory, packageName, manifestText, entry, exempt) {
  const manifestDesc = readManifestDescription(manifestText);
  if (!manifestDesc) return [`${directory}/oshal-app.yaml has no top-level description`];
  const catalogDesc = normalizeDescription(entry.description);
  if (!catalogDesc) return [`${directory}: marketplace.json entry has no description`];
  const isExempt = Object.hasOwn(exempt, packageName);
  if (manifestDesc === catalogDesc) {
    return isExempt
      ? [`${directory}: listed in DESCRIPTION_PARITY_EXEMPT but manifest and catalog descriptions now agree; remove the exemption`]
      : [];
  }
  if (isExempt) return [];
  return [
    `${directory}: catalog description differs from ${directory}/oshal-app.yaml description `
    + `(catalog=${JSON.stringify(catalogDesc)}, manifest=${JSON.stringify(manifestDesc)})`,
  ];
}

/** Read a top-level one-line YAML scalar without adding a YAML runtime dependency to CI. */
function scalar(text, key) {
  const match = new RegExp(`^${key}:[ \\t]*(.+)$`, 'm').exec(text);
  if (!match) return null;
  return match[1].replace(/\s+#.*$/, '').trim().replace(/^["']|["']$/g, '');
}

/** Read a one-line scalar from the manifest's two-space-indented mapping block. */
function mappingScalar(text, mapping, key) {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((line) => new RegExp(`^${mapping}:[ \\t]*(?:#.*)?$`).test(line));
  if (start === -1) return null;
  for (let index = start + 1; index < lines.length; index += 1) {
    const line = lines[index];
    if (/^[A-Za-z][A-Za-z0-9_-]*:/.test(line)) break;
    const match = new RegExp(`^  ${key}:[ \\t]*(.+)$`).exec(line);
    if (match) return match[1].replace(/\s+#.*$/, '').trim().replace(/^["']|["']$/g, '');
  }
  return null;
}

/** Return every catalog/manifest/generated-document drift without mutating the repository. */
export function catalogProblems(
  repositoryRoot = REPOSITORY_ROOT,
  { checkGeneratedReadme = true, descriptionExempt = DESCRIPTION_PARITY_EXEMPT } = {},
) {
  const problems = [];
  const marketplacePath = path.join(repositoryRoot, 'marketplace.json');
  const marketplace = JSON.parse(fs.readFileSync(marketplacePath, 'utf8'));
  if (marketplace.$schema !== CURRENT_SCHEMA) {
    problems.push(`marketplace.json $schema must be ${CURRENT_SCHEMA}`);
  }
  if (!Array.isArray(marketplace.apps)) {
    return [...problems, 'marketplace.json apps must be an array'];
  }

  const duplicateNames = marketplace.apps
    .map((app) => app?.name)
    .filter((name, index, names) => typeof name === 'string' && names.indexOf(name) !== index);
  if (duplicateNames.length) problems.push(`marketplace.json repeats app name(s): ${[...new Set(duplicateNames)].join(', ')}`);

  const remaining = new Map(marketplace.apps.map((app) => [app?.name, app]));
  const packageDirs = fs.readdirSync(repositoryRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.') && entry.name !== 'node_modules')
    .filter((entry) => fs.existsSync(path.join(repositoryRoot, entry.name, 'oshal-app.yaml')))
    .map((entry) => entry.name)
    .sort();

  for (const directory of packageDirs) {
    const manifestText = fs.readFileSync(path.join(repositoryRoot, directory, 'oshal-app.yaml'), 'utf8');
    const packageName = scalar(manifestText, 'name');
    if (!packageName) {
      problems.push(`${directory}/oshal-app.yaml has no top-level name`);
      continue;
    }
    const entry = remaining.get(packageName);
    if (!entry) {
      problems.push(`${directory} (${packageName}) has no marketplace.json entry`);
      continue;
    }
    remaining.delete(packageName);

    for (const key of ['version', 'suite', 'displayName']) {
      const manifestValue = scalar(manifestText, key);
      if (!manifestValue) problems.push(`${directory}/oshal-app.yaml has no top-level ${key}`);
      else if (String(entry[key]) !== manifestValue) {
        problems.push(`${directory}: catalog ${key}=${JSON.stringify(entry[key])}, manifest ${key}=${JSON.stringify(manifestValue)}`);
      }
    }

    problems.push(...descriptionParityProblems(directory, packageName, manifestText, entry, descriptionExempt));

    const mirrored = readManifestDependencies(manifestText, `${directory}/oshal-app.yaml`);
    if (mirrored.problems.length) problems.push(...mirrored.problems);
    else if (!sameDependencies(entry.dependencies ?? null, mirrored.dependencies)) {
      problems.push(
        `${directory}: catalog dependencies=${JSON.stringify(entry.dependencies ?? null)}, `
        + `manifest dependencies=${JSON.stringify(mirrored.dependencies)} `
        + '(run node scripts/gen-catalog-dependencies.mjs)',
      );
    }

    for (const key of ['type', 'url', 'path', 'ref']) {
      const manifestValue = mappingScalar(manifestText, 'source', key);
      if (!manifestValue) problems.push(`${directory}/oshal-app.yaml source has no ${key}`);
      else if (String(entry.source?.[key]) !== manifestValue) {
        problems.push(`${directory}: catalog source.${key}=${JSON.stringify(entry.source?.[key])}, manifest source.${key}=${JSON.stringify(manifestValue)}`);
      }
    }

    // The audit binding the installer enforces structurally: a record that does not describe
    // the catalog's version is refused in BOTH modes, so drift here breaks every install.
    const recordPath = `audits/${packageName}.json`;
    if (entry.audit?.record !== recordPath) {
      problems.push(`${directory}: catalog audit.record=${JSON.stringify(entry.audit?.record)}, expected ${JSON.stringify(recordPath)}`);
    } else if (!fs.existsSync(path.join(repositoryRoot, recordPath))) {
      problems.push(`${directory}: ${recordPath} is missing`);
    } else {
      let record = null;
      try { record = JSON.parse(fs.readFileSync(path.join(repositoryRoot, recordPath), 'utf8')); }
      catch (error) { problems.push(`${recordPath} is not readable JSON: ${error.message}`); }
      if (record) {
        if (record.app !== packageName) problems.push(`${recordPath}: app=${JSON.stringify(record.app)}, expected ${JSON.stringify(packageName)}`);
        if (String(record.version) !== String(entry.version)) {
          problems.push(`${recordPath}: version=${JSON.stringify(record.version)}, catalog version=${JSON.stringify(entry.version)}`
            + ' (the installer refuses this package in every mode until they agree)');
        }
        if (String(record.sourceSha) !== String(entry.audit?.sourceSha)) {
          problems.push(`${recordPath}: sourceSha=${JSON.stringify(record.sourceSha)}, catalog audit.sourceSha=${JSON.stringify(entry.audit?.sourceSha)}`);
        }
      }
    }
  }

  for (const [name, entry] of remaining) {
    if (entry) problems.push(`marketplace.json lists ${JSON.stringify(name)} without a package manifest`);
  }

  for (const relativePath of ['marketplace.json', 'README.md']) {
    const text = fs.readFileSync(path.join(repositoryRoot, relativePath), 'utf8');
    text.split(/\r?\n/).forEach((line, index) => {
      if (line.includes('/open-shal/') || line.includes('/open-shal.git')) {
        problems.push(`${relativePath}:${index + 1} references the retired open-shal archive`);
      }
    });
  }

  if (checkGeneratedReadme) {
    try {
      execFileSync(
        process.execPath,
        [path.join(repositoryRoot, 'scripts', 'gen-readme-apps-table.mjs'), '--check'],
        { cwd: repositoryRoot, stdio: 'pipe' },
      );
    } catch {
      problems.push('README.md generated apps table is stale; run node scripts/gen-readme-apps-table.mjs');
    }
  }

  return problems;
}

export function main(repositoryRoot = REPOSITORY_ROOT) {
  const problems = catalogProblems(repositoryRoot);
  if (problems.length) {
    console.error(`Catalog integrity failed with ${problems.length} problem(s):`);
    for (const problem of problems) console.error(`  - ${problem}`);
    process.exitCode = 1;
    return;
  }
  const packageCount = fs.readdirSync(repositoryRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && fs.existsSync(path.join(repositoryRoot, entry.name, 'oshal-app.yaml')))
    .length;
  console.log(`Catalog integrity passed: ${packageCount} package manifests, catalog entries, and generated README rows agree`);
}

if (path.resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) main();
