#!/usr/bin/env node
/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                    | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1   | maintainer@emeraldcoastsystemsgroup.com   | Guard disposable PostgreSQL Docker runs against anonymous volume leaks: every postgres `docker run` must mount `--tmpfs` on `/var/lib/postgresql/data`, and every `docker rm` in a file that runs a disposable PostgreSQL container must pass `-v` or `--volumes`.
 *
 * Usage: node scripts/check-disposable-pg-volumes.mjs [root]
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPOSITORY_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE_EXTENSIONS = new Set(['.sh', '.py', '.js', '.mjs', '.cjs', '.ts']);
const SKIP_DIRS = new Set(['.git', 'node_modules', '__pycache__', '.venv', 'dist']);
const PG_DATA_DIR = '/var/lib/postgresql/data';

/** @description Recursively collect source scripts under a root directory. */
function collectSourceFiles(root, dir = root, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) collectSourceFiles(root, full, out);
    else if (entry.isFile() && SOURCE_EXTENSIONS.has(path.extname(entry.name))) {
      out.push({ full, rel: path.relative(root, full).split(path.sep).join('/') });
    }
  }
  return out.sort((a, b) => a.rel.localeCompare(b.rel));
}

/** @description Return code lines with 1-based line numbers, omitting full-line comments. */
function numberedCodeLines(source, ext) {
  const isHash = ext === '.sh' || ext === '.py';
  const lines = source.split(/\r?\n/);
  const result = [];
  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trimStart();
    if (!trimmed) continue;
    if (isHash && trimmed.startsWith('#')) continue;
    if (!isHash && (trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*'))) continue;
    result.push({ line: i + 1, text: lines[i] });
  }
  return result;
}

/** @description Join backslash-continued shell lines into logical commands. */
function shellCommands(codeLines) {
  const commands = [];
  for (let i = 0; i < codeLines.length; i += 1) {
    const startLine = codeLines[i].line;
    let combined = codeLines[i].text;
    while (/\\\s*$/.test(combined) && i + 1 < codeLines.length) {
      i += 1;
      combined = `${combined.replace(/\\\s*$/, ' ')} ${codeLines[i].text.trim()}`;
    }
    commands.push({ line: startLine, text: combined });
  }
  return commands;
}

/** @description Join multiline call expressions in JS/TS/Python starting at matching lines. */
function callBlocks(codeLines, startPattern) {
  const blocks = [];
  for (let i = 0; i < codeLines.length; i += 1) {
    if (!startPattern.test(codeLines[i].text)) continue;
    const startLine = codeLines[i].line;
    let combined = codeLines[i].text;
    let depth = (combined.match(/[(\[]/g) ?? []).length - (combined.match(/[)\]]/g) ?? []).length;
    while (depth > 0 && i + 1 < codeLines.length) {
      i += 1;
      combined = `${combined} ${codeLines[i].text.trim()}`;
      depth += (codeLines[i].text.match(/[(\[]/g) ?? []).length - (codeLines[i].text.match(/[)\]]/g) ?? []).length;
    }
    blocks.push({ line: startLine, text: combined });
  }
  return blocks;
}

/** @description True when a `docker run` snippet launches a PostgreSQL container. */
function isPostgresRun(text) {
  return /\bpostgres:\d|\bpgvector\/pgvector\b|\bPOSTGRES_(?:PASSWORD|DB|USER)=/.test(text);
}

/** @description True when a `docker run` snippet mounts tmpfs on PostgreSQL's data directory. */
function hasPostgresTmpfs(text) {
  return /--tmpfs(?:=|\s+|['"]\s*,\s*['"])\/var\/lib\/postgresql\/data(?::|\b|['"])/.test(text);
}

/** @description True when a `docker rm` snippet passes `-v`, `--volumes`, or combined `-fv`/`-vf`. */
function hasRmVolumesFlag(text) {
  return /(?:^|[\s,'"])(?:--volumes|-[A-Za-z]*v[A-Za-z]*)(?:$|[\s,'"])/.test(text);
}

/** @description Extract `docker rm` segments from one shell line. */
function shellRmSegments(text) {
  const segments = [];
  for (const match of text.matchAll(/\bdocker\s+rm\b[^;|&>\n]*/g)) {
    segments.push(match[0]);
  }
  return segments;
}

/** @description Inspect one source file for disposable PostgreSQL volume-leak hazards. */
export function checkFileSource(relPath, source) {
  const ext = path.extname(relPath);
  const lines = numberedCodeLines(source, ext);
  const violations = [];
  const runs = ext === '.sh'
    ? shellCommands(lines).filter((c) => /\bdocker\s+run\b/.test(c.text))
    : callBlocks(lines, /\b(?:docker|execFileSync|spawnSync|run)\s*\([^)]*['"]run['"]/);
  const pgRuns = runs.filter((c) => isPostgresRun(c.text));
  if (pgRuns.length === 0) return violations;
  for (const cmd of pgRuns) {
    if (!hasPostgresTmpfs(cmd.text)) {
      violations.push({
        file: relPath,
        line: cmd.line,
        rule: 'missing-tmpfs',
        detail: `disposable postgres docker run must mount --tmpfs on ${PG_DATA_DIR} so no anonymous volume is created`,
      });
    }
  }
  const rms = ext === '.sh'
    ? shellCommands(lines).flatMap((c) => shellRmSegments(c.text).map((text) => ({ line: c.line, text })))
    : callBlocks(lines, /\b(?:docker|execFileSync|spawnSync|run)\s*\([^)]*['"]rm['"]/);
  for (const cmd of rms) {
    if (!hasRmVolumesFlag(cmd.text)) {
      violations.push({
        file: relPath,
        line: cmd.line,
        rule: 'rm-without-volumes',
        detail: 'docker rm in a disposable PostgreSQL script must pass -v or --volumes',
      });
    }
  }
  return violations;
}

/** @description Scan every script under a repository root for disposable PG volume leaks. */
export function checkDisposablePgVolumes(repositoryRoot = REPOSITORY_ROOT) {
  const resolved = path.resolve(repositoryRoot);
  const violations = [];
  for (const { full, rel } of collectSourceFiles(resolved)) {
    const source = fs.readFileSync(full, 'utf8');
    violations.push(...checkFileSource(rel, source));
  }
  return violations;
}

/** @description CLI entrypoint: exits non-zero if any violation is found. */
export function main(repositoryRoot = process.argv[2] || REPOSITORY_ROOT) {
  const violations = checkDisposablePgVolumes(repositoryRoot);
  if (violations.length) {
    for (const v of violations) {
      console.error(`${v.file}:${v.line} [${v.rule}] ${v.detail}`);
    }
    process.exitCode = 1;
    return;
  }
  console.log('disposable-pg-volumes: 0 violations');
}

if (path.resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  main();
}
