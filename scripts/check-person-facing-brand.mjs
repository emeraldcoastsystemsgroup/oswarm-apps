#!/usr/bin/env node
/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                    | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1   | maintainer@emeraldcoastsystemsgroup.com   | Add deterministic store-wide person-facing brand guard and counter (BRAND-4). Uses a string-aware comment stripper (so MIME globs like 'image/*' never open block comments) and scans every store package's manifest, personas, UI/tools/experience/prototype surfaces, compiled and TypeScript routes, libs, bridges, engines, and marketplace.json displayName/description while preserving technical identifiers, paired peripheral/protocol identifiers (OSHAL-KB, Samsung TV Device List "remove oshal"), filenames, env vars, headers, CSS custom properties, routes, SQL identifiers, URLs, API enum values and historical Change Log entries. Defers trading-desk packages (trading, world, finance, kalshi) by default until PR B with --include-deferred and --packages flags.
 * 2   | maintainer@emeraldcoastsystemsgroup.com   | Add a dedicated path-scoped owner-decision allowlist (separate from technical identifiers) for Roger's résumé content in career-hunter/engine and career-hunter variant selectors ("Roger's résumé content: his decision").
 * 3   | maintainer@emeraldcoastsystemsgroup.com   | Remove DEFERRED_TRADING_DESK_PACKAGES now that trading, world, finance, and kalshi are cleaned (BRAND-4 PR B); the default scan enforces zero person-facing OSHAL strings across all store packages.
 *
 * Usage:
 *   node scripts/check-person-facing-brand.mjs [--json] [--packages pkg1,pkg2] [--exclude pkg1,pkg2] [repositoryRoot]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const SCANNED_SUBDIRS = Object.freeze([
  'personas', 'tools', 'ui', 'experience', 'prototype', 'routes', 'src-routes', 'lib', 'bridge', 'engine',
]);

const SCANNED_EXTS = new Set([
  '.html', '.htm', '.js', '.mjs', '.cjs', '.ts', '.css', '.yaml', '.yml', '.py', '.svg',
]);

const SKIP_DIRS = new Set([
  'node_modules', '.git', 'vendor', '__pycache__', 'tests', 'dist', 'build', '.venv', 'container',
]);

const SKIP_BASENAMES = new Set([
  'compose.yaml', 'compose.yml', 'docker-compose.yaml', 'docker-compose.yml', 'build-futures-engine.mjs',
]);

const DIGEST_PINNED_ENGINES = new Set([
  'pdf-workbench/engine', 'publishing-studio/engine', 'motion-studio/engine',
]);

/** Technical identifier and protocol forms that MUST keep `oshal` and are never product copy. */
export const TECHNICAL_IDENTIFIERS = Object.freeze([
  // BlueZ BLE HID peripheral LocalName already paired on iPhones and Fire TVs (phone-control/bridge/oshal_phone_ble.py).
  /\bOSHAL-KB\b/g,
  // Samsung TV Device List entry matching WebSocket handshake CLIENT_NAME = 'oshal' (phone-control/bridge/oshal_phone_lan.py).
  /Device List,\s*remove oshal,\s*then press Pair/g,
  /https?:\/\/[^\s"'<>`)]+/gi,
  /\boshal:\/\/[^\s"'<>`)]+/gi,
  /\b[a-z0-9.-]*oshal\.ai\b/gi,
  /\burn:oshal:[a-z0-9_.:-]+\b/gi,
  /\$?\bOSHAL_[A-Z0-9_]+\b/g,
  /\bCH_OSHAL\b/g,
  /~?\/[A-Za-z0-9_./:~-]*oshal[A-Za-z0-9_./:-]*/gi,
  /(['"`])oshal\/[^'"`]*\1/g,
  /\b[A-Za-z0-9_.-]*oshal[A-Za-z0-9_.-]*\.(?:yaml|yml|json|js|ts|mjs|cjs|html|htm|css|sh|py|db|sqlite|png|svg|apk|tar|gz|zip|local|md)\b/gi,
  /\b(?:x|data|aria)-oshal-[a-z0-9-]+\b/gi,
  /--oshal-[a-z0-9-]+\b/gi,
  /--oshal\b/g,
  /\b[a-z0-9]+(?:-[a-z0-9]+)*-oshal(?:-[a-z0-9]+)*\b/g,
  /\boshal-(?:[a-z0-9-]+|\$\{)/g,
  /\b[A-Za-z0-9_]*oshal_[A-Za-z0-9_]+\b/gi,
  /\b[A-Za-z0-9_]+_oshal\b/gi,
  /\boshal:\s*\[\s*'com\.oshal\.remote'\s*\]/g,
  /\bcom\.oshal\.[a-z0-9_.]+\b/gi,
  /\boshal\.[a-z0-9_.]+\b/g,
  /\.\??oshal\??\./g,
  /\boshal:[a-z0-9_:-]+\b/g,
  /'User-Agent':\s*'OSHAL'/g,
  /deck\.defineLayout\(\{name:'OSHAL'|deck\.layout='OSHAL'/g,
  /'OSHAL'\s*\+\s*String\.fromCharCode/g,
  /%"receiverName":"OSHAL-Mirror"%/g,
  /`oshal\$\{/g,
  /\butm_source=oshal\b/g,
  /\b(?:value|id|class|name)=["'][^"']*oshal[^"']*["']/gi,
  /\|oshal\|/g,
  /\(daily-trade-recap\|oshal\)-/g,
  /(?<![A-Za-z0-9])['"]oshal['"](?![A-Za-z0-9])/g,
  /\b(?:const|let|var)\s+oshal\s*=/g,
  /\boshal\s*:\s*(?:\[|\{|boolean|j\.oshal|includeOshal|action\.oshal|false|true|!!)/g,
  /,\s*oshal\s*\}/g,
  /\?\.oshal\b|\.\boshal\b/g,
  /\benum:\s*\[[^\]]*\boshal\b[^\]]*\]/g,
  /\brequired:\s*\[[^\]]*\boshal\b[^\]]*\]/g,
  /\bmy-brand or oshal\b/g,
  /\bmy-brand uses [^;]+;\s*oshal uses\b/g,
  /\byoutube,\s*oshal\b/g,
  /\boshal[A-Z][A-Za-z0-9_]*\b/g,
  /\b[a-z][A-Za-z0-9]*Oshal[A-Za-z0-9]*\b/g,
  /\bOSHAL[A-Z][a-z]+[A-Za-z0-9]*\b/g,
  /STEP_FILE_NAME_PINNED\s*=[^\n]*/g,
  /'Open CASCADE STEP processor','oshal cad-studio','Unknown'\);"/g,
  /Written by OSHAL Scene Studio/g,
]);

/**
 * Owner-decision content exceptions, kept strictly separate from technical identifiers.
 * Each rule is scoped to its exact repository-relative file paths and exact phrases.
 */
export const OWNER_DECISION_ALLOWLIST = Object.freeze([
  Object.freeze({
    // Roger's résumé content: his decision
    reason: "Roger's résumé content: his decision",
    files: new Set([
      'career-hunter/engine/jobhunter/gaps.py',
      'career-hunter/engine/jobhunter/cli.py',
      'career-hunter/engine/jobhunter/dashboard.py',
      'career-hunter/engine/jobhunter/templates/_job_detail.html',
    ]),
    patterns: Object.freeze([
      /Reminder:\s*OSHAL ran fully containerized on Gardener/g,
      /\(e\.g\.\s*the OSHAL platform:/g,
      /initiative \(OSHAL\)/g,
      /\(Building ECSG and OSHAL counts\.\)/g,
      /\bOSHAL\s*\/\s*open-source\b/g,
    ]),
  }),
  Object.freeze({
    // Roger's résumé content: his decision
    reason: "Roger's résumé content: his decision",
    files: new Set([
      'career-hunter/oshal-app.yaml',
      'career-hunter/routes/career-application-routes.js',
      'career-hunter/src-routes/career-application-routes.ts',
    ]),
    patterns: Object.freeze([
      /\bstandard or OSHAL variant\b/g,
      /\bOSHAL\/open-source variant\b/g,
    ]),
  }),
]);

/** Replace non-newline characters with spaces so line numbers stay exact. */
function blankText(text) {
  return text.replace(/[^\n]/g, ' ');
}

/** String-aware JS/TS comment stripper so MIME globs like 'image/*' never open block comments. */
function stripJsComments(source) {
  let out = '';
  let i = 0;
  const n = source.length;
  while (i < n) {
    const ch = source[i];
    const next = source[i + 1];
    if (ch === '\'' || ch === '"' || ch === '`') {
      const start = i;
      i += 1;
      while (i < n && source[i] !== ch) {
        if (ch !== '`' && source[i] === '\n') break;
        if (source[i] === '\\') i += 1;
        i += 1;
      }
      if (i < n && source[i] === ch) i += 1;
      out += source.slice(start, i);
    } else if (ch === '/' && next === '*') {
      const end = source.indexOf('*/', i + 2);
      const stop = end < 0 ? n : end + 2;
      out += blankText(source.slice(i, stop));
      i = stop;
    } else if (ch === '/' && next === '/') {
      const end = source.indexOf('\n', i + 2);
      const stop = end < 0 ? n : end;
      out += blankText(source.slice(i, stop));
      i = stop;
    } else {
      out += ch;
      i += 1;
    }
  }
  return out;
}

/** String-aware Python comment and standalone docstring stripper preserving line numbers. */
function stripPythonComments(source) {
  let out = '';
  let i = 0;
  const n = source.length;
  while (i < n) {
    const tri = source.slice(i, i + 3);
    if (tri === '"""' || tri === '\'\'\'') {
      const end = source.indexOf(tri, i + 3);
      const stop = end < 0 ? n : end + 3;
      const before = out.slice(out.lastIndexOf('\n') + 1).trim();
      out += before === '' ? blankText(source.slice(i, stop)) : source.slice(i, stop);
      i = stop;
    } else if (source[i] === '\'' || source[i] === '"') {
      const quote = source[i];
      const start = i;
      i += 1;
      while (i < n && source[i] !== quote && source[i] !== '\n') {
        if (source[i] === '\\') i += 1;
        i += 1;
      }
      if (i < n && source[i] === quote) i += 1;
      out += source.slice(start, i);
    } else if (source[i] === '#') {
      const end = source.indexOf('\n', i + 1);
      const stop = end < 0 ? n : end;
      out += blankText(source.slice(i, stop));
      i = stop;
    } else {
      out += source[i];
      i += 1;
    }
  }
  return out;
}

/** Strip comments from HTML/SVG, YAML, Python, CSS, or JS/TS while preserving 1-based line numbers. */
export function stripComments(source, ext) {
  if (ext === '.html' || ext === '.htm' || ext === '.svg') {
    let out = source.replace(/<!--[\s\S]*?-->/g, blankText);
    out = out.replace(/(<script\b[^>]*>)([\s\S]*?)(<\/script>)/gi, (_, a, body, b) => a + stripJsComments(body) + b);
    return out.replace(/(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi, (_, a, body, b) => a + body.replace(/\/\*[\s\S]*?\*\//g, blankText) + b);
  }
  if (ext === '.yaml' || ext === '.yml') return source.replace(/^[ \t]*#[^\n]*/gm, blankText);
  if (ext === '.py') return stripPythonComments(source);
  if (ext === '.css') return source.replace(/\/\*[\s\S]*?\*\//g, blankText);
  return stripJsComments(source)
    .replace(/<!--[\s\S]*?-->/g, blankText)
    .replace(/(<script\b[^>]*>)([\s\S]*?)(<\/script>)/gi, (_, a, body, b) => a + stripJsComments(body) + b);
}

/** Remove technical identifiers and path-scoped owner-decision exceptions before scanning one line. */
export function stripTechnicalIdentifiers(line, relPath = '') {
  let cleaned = String(line || '');
  for (const pattern of TECHNICAL_IDENTIFIERS) cleaned = cleaned.replace(pattern, ' ');
  if (relPath) {
    for (const rule of OWNER_DECISION_ALLOWLIST) {
      if (!rule.files.has(relPath)) continue;
      for (const pattern of rule.patterns) cleaned = cleaned.replace(pattern, ' ');
    }
  }
  return cleaned;
}

/** Find every person-facing "oshal" match on one line (any letter case). */
export function findInLine(line, relPath = '') {
  const cleaned = stripTechnicalIdentifiers(line, relPath);
  return [...cleaned.matchAll(/\boshal\b/gi)].map((m) => m[0]);
}

/** Enumerate scannable non-test files inside one package directory. */
function listPackageFiles(root, pkg) {
  const out = [];
  const manifest = path.join(root, pkg, 'oshal-app.yaml');
  if (fs.existsSync(manifest)) out.push(manifest);
  const walk = (dir) => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (SKIP_DIRS.has(entry.name) || SKIP_BASENAMES.has(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (SCANNED_EXTS.has(path.extname(entry.name).toLowerCase()) && !/\.(?:test|spec)\.[^.]+$/i.test(entry.name)) {
        out.push(full);
      }
    }
  };
  for (const sub of SCANNED_SUBDIRS) walk(path.join(root, pkg, sub));
  return out.sort();
}

/** Scan marketplace.json displayName and description fields for the selected package set. */
function scanMarketplace(root, selectedPackages, findings) {
  const mpPath = path.join(root, 'marketplace.json');
  if (!fs.existsSync(mpPath)) return;
  const mp = JSON.parse(fs.readFileSync(mpPath, 'utf8'));
  for (const app of mp.apps || []) {
    if (!selectedPackages.has(app.name)) continue;
    for (const field of ['displayName', 'description']) {
      if (typeof app[field] !== 'string') continue;
      const matches = findInLine(app[field]);
      if (!matches.length) continue;
      findings.push({
        pkg: app.name || 'marketplace',
        file: `marketplace.json:${app.name}.${field}`,
        line: 0,
        matches,
        digestPinnedEngine: false,
        text: app[field].trim().slice(0, 180),
      });
    }
  }
}

/** Resolve which package directories to scan based on options. */
function selectPackages(root, options = {}) {
  const all = fs.readdirSync(root, { withFileTypes: true })
    .filter((e) => e.isDirectory() && !e.name.startsWith('.') && fs.existsSync(path.join(root, e.name, 'oshal-app.yaml')))
    .map((e) => e.name)
    .sort();
  const explicit = options.packages ? new Set(options.packages) : null;
  const excluded = new Set(options.excludePackages || []);
  return all.filter((p) => (!explicit || explicit.has(p)) && !excluded.has(p));
}

/**
 * @description Scan all store packages and marketplace.json for person-facing OSHAL strings.
 * @param {string} [root] - Repository root directory.
 * @param {{ excludePackages?: Iterable<string>, packages?: Iterable<string> }} [options]
 * @returns {{ packagesScanned: number, packagesWithHits: string[], totalHits: number, totalLines: number, findings: Array<object> }}
 */
export function scanPersonFacingBrand(root = ROOT, options = {}) {
  const packages = selectPackages(root, options);
  const findings = [];
  for (const pkg of packages) {
    for (const file of listPackageFiles(root, pkg)) {
      const rel = path.relative(root, file).split(path.sep).join('/');
      const pinned = [...DIGEST_PINNED_ENGINES].some((prefix) => rel.startsWith(`${prefix}/`));
      const raw = fs.readFileSync(file, 'utf8');
      const rawLines = raw.split('\n');
      const lines = stripComments(raw, path.extname(file).toLowerCase()).split('\n');
      for (let i = 0; i < lines.length; i += 1) {
        if (!/oshal/i.test(lines[i])) continue;
        const matches = findInLine(lines[i], rel);
        if (!matches.length) continue;
        findings.push({ pkg, file: rel, line: i + 1, matches, digestPinnedEngine: pinned, text: (rawLines[i] || '').trim().slice(0, 180) });
      }
    }
  }
  scanMarketplace(root, new Set(packages), findings);
  const packagesWithHits = [...new Set(findings.map((f) => f.pkg))].sort();
  const totalHits = findings.reduce((sum, f) => sum + f.matches.length, 0);
  return { packagesScanned: packages.length, packagesWithHits, totalHits, totalLines: findings.length, findings };
}

/** Parse CLI flags (--json, --packages a,b, --exclude a,b, positional root). */
function parseArgs(argv) {
  let json = false;
  let root = ROOT;
  const excludePackages = [];
  let packages = null;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--json') json = true;
    else if (arg === '--packages' && argv[i + 1]) {
      packages = [...(packages || []), ...argv[++i].split(',').map((s) => s.trim()).filter(Boolean)];
    } else if (arg === '--exclude' && argv[i + 1]) {
      excludePackages.push(...argv[++i].split(',').map((s) => s.trim()).filter(Boolean));
    } else if (!arg.startsWith('-')) root = path.resolve(arg);
  }
  return { json, packages, root, excludePackages };
}

/** Print concise human-readable report. */
function printReport(result) {
  console.log(
    `Person-facing brand scan: ${result.totalHits} hit(s) (${result.totalLines} line(s)) across ${result.packagesWithHits.length} of ${result.packagesScanned} package(s).`,
  );
  for (const f of result.findings) {
    const loc = f.line ? `${f.file}:${f.line}` : f.file;
    const tag = f.digestPinnedEngine ? ' [digest-pinned-engine]' : '';
    console.error(`  ${loc}${tag}: ${f.text}`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { json, packages, root, excludePackages } = parseArgs(process.argv.slice(2));
  const result = scanPersonFacingBrand(root, { packages, excludePackages });
  if (json) console.log(JSON.stringify(result, null, 2));
  else printReport(result);
  if (result.totalHits > 0) process.exit(1);
}
