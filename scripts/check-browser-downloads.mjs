#!/usr/bin/env node
/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Detect object URLs wired to package download links and distinguish them from preview-only object URLs.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Keep existing download sites in a shrinking Store baseline and reject unmatched or stale entries.
 */

import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { packageFolders } from './store-ci-scope.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const toolchain = resolve(process.env.STORE_CI_TOOLCHAIN || join(root, 'scripts', 'toolchain'));
const ts = createRequire(join(toolchain, 'package.json'))('typescript');
const browserSource = /\.(?:html?|[cm]?js|jsx|[cm]?ts|tsx)$/i;
const testPath = /(?:^|\/)(?:tests?|__tests__|fixtures|node_modules)(?:\/|$)|\.(?:test|spec)\.[cm]?[jt]sx?$/;
const objectSource = /\b(?:createObjectURL|saveAs)\b|\bblob:/;
const anchorTag = /<a\b\s[^>]*>/gi;
const downloadAttribute = /\sdownload(?:\s|=|>|$)/i;
const objectHref = /\shref\s*=\s*["']?(?:blob:|__download_object_url__)/i;
const allowListPath = 'scripts/browser-download-exceptions.json';
const baselinePath = 'scripts/browser-download-baseline.json';
const guardPath = 'scripts/check-browser-downloads.mjs';
const siteKey = ({ path, code }) => `${path}\0${code}`;
const hasText = value => typeof value === 'string' && value.trim();

function memberName(node) {
  if (!node) return undefined;
  if (ts.isIdentifier(node) || ts.isStringLiteralLike(node)) return node.text;
  if (ts.isPropertyAccessExpression(node)) return node.name.text;
  if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression)) return node.argumentExpression.text;
  return undefined;
}

function expressionParts(node) {
  if (!node) return [];
  if (ts.isParenthesizedExpression(node) || ts.isAwaitExpression(node)
      || ts.isAsExpression(node) || ts.isNonNullExpression(node)) return [node.expression];
  if (ts.isConditionalExpression(node)) return [node.whenTrue, node.whenFalse];
  if (ts.isBinaryExpression(node) && [ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken].includes(node.operatorToken.kind)) {
    return [node.left, node.right];
  }
  return [];
}

function enclosingScope(node) {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (ts.isFunctionLike(parent) || ts.isBlock(parent) || ts.isSourceFile(parent)) return parent;
  }
  return undefined;
}

function lookup(scopes, node, name) {
  for (let scope = enclosingScope(node); scope; scope = enclosingScope(scope)) {
    const found = scopes.get(scope)?.get(name);
    if (found) return found;
  }
  return undefined;
}

function collectBindings(file) {
  const scopes = new Map();
  const writes = [];
  walk(file, node => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) {
      const scope = enclosingScope(node);
      if (!scopes.has(scope)) scopes.set(scope, new Map());
      scopes.get(scope).set(node.name.text, { sources: node.initializer ? [node.initializer] : [], hrefs: [], downloads: [] });
    }
    if (ts.isParameter(node) && ts.isIdentifier(node.name)) {
      if (!scopes.has(node.parent)) scopes.set(node.parent, new Map());
      scopes.get(node.parent).set(node.name.text, { sources: node.initializer ? [node.initializer] : [], hrefs: [], downloads: [] });
    }
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken) writes.push(node);
  });
  for (const { left, right } of writes) {
    if (ts.isIdentifier(left)) lookup(scopes, left, left.text)?.sources.push(right);
  }
  return scopes;
}

function fromObjectUrl(node, scopes, visited = new Set()) {
  if (!node || visited.has(node)) return false;
  visited.add(node);
  if (ts.isStringLiteralLike(node)) return node.text.startsWith('blob:');
  if (ts.isTemplateExpression(node)) return node.head.text.startsWith('blob:');
  if (ts.isCallExpression(node) && memberName(node.expression) === 'createObjectURL') return true;
  const sources = urlSources(node, scopes);
  return sources.some(source => fromObjectUrl(source, scopes, visited));
}

function urlSources(node, scopes) {
  if (ts.isIdentifier(node)) return lookup(scopes, node, node.text)?.sources ?? [];
  if (ts.isElementAccessExpression(node)) return [node.expression];
  if (ts.isCallExpression(node)) {
    if (memberName(node.expression) === 'map') {
      const mapper = node.arguments[0];
      if (mapper && ts.isArrowFunction(mapper) && !ts.isBlock(mapper.body)) return [mapper.body];
    }
    if (/^(?:escape|escapeHtml|esc|String)$/.test(memberName(node.expression) ?? '')) return [node.arguments[0]];
  }
  return expressionParts(node);
}

function fromBlob(node, scopes, visited = new Set()) {
  if (!node || visited.has(node)) return false;
  visited.add(node);
  if (ts.isNewExpression(node) && memberName(node.expression) === 'Blob') return true;
  if (ts.isCallExpression(node) && memberName(node.expression) === 'blob') return true;
  const sources = ts.isIdentifier(node) ? lookup(scopes, node, node.text)?.sources ?? [] : expressionParts(node);
  return sources.some(source => fromBlob(source, scopes, visited));
}

function bindingFor(scopes, node) {
  if (!node || !ts.isIdentifier(node)) return undefined;
  const binding = lookup(scopes, node, node.text);
  if (!binding) return undefined;
  const alias = binding.sources.length === 1 && binding.sources[0];
  return alias && ts.isIdentifier(alias) && alias.text !== node.text ? (lookup(scopes, alias, alias.text) ?? binding) : binding;
}

function anchorProperty(node) {
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
    const { left, right } = node;
    if (ts.isPropertyAccessExpression(left) || ts.isElementAccessExpression(left)) {
      const property = memberName(left);
      if (property === 'href' || property === 'download') return [left.expression, property, right];
    }
  }
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)
      || memberName(node.expression) !== 'setAttribute') return [];
  const [name, value] = node.arguments;
  if (name && ts.isStringLiteralLike(name) && (name.text === 'href' || name.text === 'download')) {
    return [node.expression.expression, name.text, value];
  }
  return [];
}

function walk(node, visit) {
  visit(node);
  ts.forEachChild(node, child => walk(child, visit));
}

function markupText(node, scopes) {
  if (ts.isStringLiteralLike(node)) return node.text;
  if (ts.isTemplateExpression(node)) {
    return node.head.text + node.templateSpans.map(part => markupText(part.expression, scopes) + part.literal.text).join('');
  }
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    return markupText(node.left, scopes) + markupText(node.right, scopes);
  }
  return fromObjectUrl(node, scopes) ? '__download_object_url__' : '__expression__';
}

function containsObjectDownloadLink(markup) {
  return [...markup.matchAll(anchorTag)].some(([anchor]) => downloadAttribute.test(anchor) && objectHref.test(anchor));
}

function markupDownload(node, file, scopes) {
  const candidate = ts.isTemplateExpression(node)
    || (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken);
  if (!candidate || !node.getText(file).includes('<a ')) return false;
  const parent = node.parent;
  if (ts.isBinaryExpression(parent) && parent.operatorToken.kind === ts.SyntaxKind.PlusToken) return false;
  return containsObjectDownloadLink(markupText(node, scopes));
}

function downloadOccurrences(file) {
  const scopes = collectBindings(file);
  const matches = [];
  walk(file, node => {
    const [target, property, value] = anchorProperty(node);
    const binding = bindingFor(scopes, target);
    if (binding && property === 'href') binding.hrefs.push(value);
    if (binding && property === 'download') binding.downloads.push(node);
    if (ts.isCallExpression(node) && memberName(node.expression) === 'saveAs'
        && (fromBlob(node.arguments[0], scopes) || fromObjectUrl(node.arguments[0], scopes))) matches.push(node);
    if (markupDownload(node, file, scopes)) matches.push(node);
    if (!ts.isObjectLiteralExpression(node)) return;
    const href = node.properties.find(field => memberName(field.name) === 'href');
    const download = node.properties.find(field => memberName(field.name) === 'download');
    const destination = href && (ts.isShorthandPropertyAssignment(href) ? href.name : href.initializer);
    if (download && destination && fromObjectUrl(destination, scopes)) matches.push(download);
  });
  for (const bindings of scopes.values()) {
    for (const { hrefs, downloads } of bindings.values()) {
      if (hrefs.some(href => fromObjectUrl(href, scopes))) matches.push(...downloads);
    }
  }
  return matches.sort((left, right) => left.pos - right.pos);
}

function literalDownloadSites(path, source) {
  const markup = source.replace(/<!--[\s\S]*?-->|<script\b[^>]*>[\s\S]*?<\/script\s*>/gi,
    excluded => excluded.replace(/[^\n]/g, ' '));
  return [...markup.matchAll(anchorTag)].filter(([anchor]) => downloadAttribute.test(anchor) && objectHref.test(anchor))
    .map(match => ({ path, line: markup.slice(0, match.index).split('\n').length, code: match[0].replace(/\s+/g, ' ') }));
}

function inlineScripts(source) {
  const scripts = [];
  for (const match of source.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
    const type = /\btype\s*=\s*["']?([^\s"'>]+)/i.exec(match[1])?.[1];
    if (type && !/^(?:module|(?:application|text)\/(?:java|ecma)script)$/i.test(type)) continue;
    const before = source.slice(0, match.index + match[0].indexOf('>') + 1);
    scripts.push({ code: match[2], offset: before.split('\n').length - 1 });
  }
  return scripts;
}

export function browserDownloadSites(path, source) {
  if (!objectSource.test(source)) return [];
  if (/\.html?$/i.test(path)) return htmlDownloadSites(path, source);
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true);
  const sites = scriptDownloadSites(path, file);
  walk(file, node => {
    if (!ts.isNoSubstitutionTemplateLiteral(node) && !ts.isTemplateExpression(node)) return;
    const text = node.getText(file);
    if (!/^`\s*(?:<!doctype html\b|<html\b)/i.test(text)) return;
    const offset = file.getLineAndCharacterOfPosition(node.getStart(file)).line;
    const html = text.slice(1, -1).replace(/\\([\\`$])/g, '$1');
    sites.push(...htmlDownloadSites(path, html, offset));
  });
  return sites.sort((a, b) => a.line - b.line);
}

function scriptDownloadSites(path, file, offset = 0) {
  return downloadOccurrences(file).map(node => {
    const line = file.getLineAndCharacterOfPosition(node.getStart(file)).line + offset + 1;
    return { path, line, code: node.getText(file).replace(/\s+/g, ' ').trim() };
  });
}

function htmlDownloadSites(path, source, fileOffset = 0) {
  const scripts = inlineScripts(source).flatMap(({ code, offset }) => scriptDownloadSites(path,
    ts.createSourceFile(`${path}.js`, code, ts.ScriptTarget.Latest, true), fileOffset + offset));
  const markup = literalDownloadSites(path, source).map(site => ({ ...site, line: site.line + fileOffset }));
  return [...scripts, ...markup].sort((a, b) => a.line - b.line);
}

export function scanBrowserDownloadSites(repository = root) {
  const packages = new Set(packageFolders(repository));
  const paths = git(repository, 'ls-files', '-z', '--cached', '--others', '--exclude-standard').split('\0');
  return [...new Set(paths)].filter(path => packages.has(path.split('/')[0]) && browserSource.test(path) && !testPath.test(path))
    .filter(path => existsSync(join(repository, path)))
    .flatMap(path => browserDownloadSites(path, readFileSync(join(repository, path), 'utf8')));
}

export function browserDownloadProblems(sites, exceptions, baseline = []) {
  const allowed = new Set();
  const problems = [];
  const counts = new Map();
  for (const site of sites) {
    const key = siteKey(site);
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  for (const [label, entries] of [['exception', exceptions], ['baseline entry', baseline]]) {
    if (!Array.isArray(entries)) {
      problems.push(`Browser download ${label} list must be an array.`);
      continue;
    }
    for (const entry of entries) {
      const fields = label === 'exception' ? ['path', 'code', 'reason', 'evidence'] : ['path', 'code'];
      if (!fields.every(field => hasText(entry?.[field]))) {
        problems.push(`Each browser download ${label} requires an exact path and expression${label === 'exception' ? ', reason and evidence' : ''}.`);
        continue;
      }
      const { path, code } = entry;
      const key = siteKey(entry);
      if (allowed.has(key)) problems.push(`${path}: duplicate browser download ${label} for ${code}`);
      if (counts.get(key) !== 1) problems.push(`${path}: ambiguous or stale browser download ${label} for ${code}`);
      allowed.add(key);
    }
  }
  for (const site of sites) {
    if (!allowed.has(siteKey(site))) {
      problems.push(`${site.path}:${site.line}: browser download uses an object URL: ${site.code}`);
    }
  }
  return problems;
}

function git(repository, ...args) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));
  return execFileSync('git', args, { cwd: repository, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

export function baselineGrowthProblems(repository, baseline, exceptions) {
  let main;
  try {
    main = git(repository, 'rev-parse', '--verify', 'origin/main^{commit}').trim();
  } catch {
    return ['Fetch origin main before checking the browser download baseline.'];
  }
  const mainFiles = new Set(git(repository, 'ls-tree', '-r', '--name-only', main, '--',
    guardPath, baselinePath, allowListPath).trim().split('\n'));
  if (!mainFiles.has(baselinePath)) {
    return mainFiles.has(guardPath)
      ? ['The browser download baseline is missing from origin/main.']
      : []; // The first landing establishes the baseline for subsequent pushes.
  }
  const problems = [];
  for (const [file, current] of [[baselinePath, baseline], [allowListPath, exceptions]]) {
    if (!Array.isArray(current)) continue;
    const previous = JSON.parse(git(repository, 'show', `${main}:${file}`));
    const previousKeys = new Set(previous.map(siteKey));
    for (const entry of current) {
      if (hasText(entry?.path) && hasText(entry?.code) && !previousKeys.has(siteKey(entry))) {
        problems.push(`${file}: cannot add a browser download allowance for ${entry.path}: ${entry.code}`);
      }
    }
  }
  return problems;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const sites = scanBrowserDownloadSites();
  if (process.argv.includes('--inventory')) {
    console.log(JSON.stringify(sites, null, 2));
  } else {
    const exceptions = JSON.parse(readFileSync(join(root, allowListPath), 'utf8'));
    const baseline = JSON.parse(readFileSync(join(root, baselinePath), 'utf8'));
    const problems = [...browserDownloadProblems(sites, exceptions, baseline), ...baselineGrowthProblems(root, baseline, exceptions)];
    for (const problem of problems) console.error(problem);
    if (problems.length) process.exitCode = 1;
    else console.log('Browser download check passed.');
  }
}
