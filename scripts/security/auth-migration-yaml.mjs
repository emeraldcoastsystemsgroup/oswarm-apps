import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';

const toolchainCache = new Map();

/** @description Resolve optional pinned store toolchain modules (js-yaml and express) without hardcoding host paths. */
export function resolveToolchain(repoRoot) {
  const candidates = [process.env.STORE_CI_TOOLCHAIN, join(resolve(repoRoot), 'scripts', 'toolchain')].filter(Boolean);
  for (const rawDir of candidates) {
    const dir = resolve(rawDir);
    if (toolchainCache.has(dir)) {
      const cached = toolchainCache.get(dir);
      if (cached) return cached;
      continue;
    }
    const pkgFile = join(dir, 'package.json');
    if (!existsSync(pkgFile) || !existsSync(join(dir, 'node_modules'))) {
      toolchainCache.set(dir, null);
      continue;
    }
    try {
      const req = createRequire(pkgFile);
      const loaded = { dir, yaml: req('js-yaml'), express: req('express') };
      toolchainCache.set(dir, loaded);
      return loaded;
    } catch {
      toolchainCache.set(dir, null);
    }
  }
  return null;
}

/** @description Strip trailing inline YAML comment outside single/double quotes. */
function stripComment(line) {
  let quote = null;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (quote === '"' && ch === '\\') { i += 1; continue; }
    if (quote && ch === quote) {
      if (quote === "'" && line[i + 1] === "'") { i += 1; continue; }
      quote = null;
      continue;
    }
    if (!quote && (ch === "'" || ch === '"')) { quote = ch; continue; }
    if (!quote && ch === '#' && (i === 0 || /\s/.test(line[i - 1]))) return line.slice(0, i).trimEnd();
  }
  return line.trimEnd();
}

/** @description Split a flow collection body on top-level commas respecting nested braces, brackets, and quotes. */
function splitFlowItems(body) {
  const items = [];
  let start = 0;
  let depth = 0;
  let quote = null;
  for (let i = 0; i < body.length; i += 1) {
    const ch = body[i];
    if (quote === '"' && ch === '\\') { i += 1; continue; }
    if (quote && ch === quote) {
      if (quote === "'" && body[i + 1] === "'") { i += 1; continue; }
      quote = null;
      continue;
    }
    if (!quote && (ch === "'" || ch === '"')) { quote = ch; continue; }
    if (!quote && (ch === '[' || ch === '{')) depth += 1;
    else if (!quote && (ch === ']' || ch === '}')) depth -= 1;
    else if (!quote && depth === 0 && ch === ',') {
      items.push(body.slice(start, i).trim());
      start = i + 1;
    }
  }
  const tail = body.slice(start).trim();
  if (tail) items.push(tail);
  return items;
}

/** @description Find the first unquoted colon that separates a mapping key and value. */
function findMappingColon(text) {
  let quote = null;
  let depth = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quote === '"' && ch === '\\') { i += 1; continue; }
    if (quote && ch === quote) {
      if (quote === "'" && text[i + 1] === "'") { i += 1; continue; }
      quote = null;
      continue;
    }
    if (!quote && (ch === "'" || ch === '"')) { quote = ch; continue; }
    if (!quote && (ch === '[' || ch === '{')) depth += 1;
    else if (!quote && (ch === ']' || ch === '}')) depth -= 1;
    else if (!quote && depth === 0 && ch === ':' && (i + 1 === text.length || /\s/.test(text[i + 1]))) return i;
  }
  return -1;
}

/** @description Unquote or coerce a YAML scalar, flow list, or flow mapping. */
function parseScalarOrFlow(raw, anchors) {
  const s = raw.trim();
  if (s.startsWith('*') && anchors?.has(s.slice(1))) return anchors.get(s.slice(1));
  if (s === '' || s === 'null' || s === '~') return null;
  if (s === 'true') return true;
  if (s === 'false') return false;
  if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(s)) return Number(s);
  if (s.startsWith("'") && s.endsWith("'") && s.length >= 2) return s.slice(1, -1).replaceAll("''", "'");
  if (s.startsWith('"') && s.endsWith('"') && s.length >= 2) {
    try { return JSON.parse(s); } catch { return s.slice(1, -1); }
  }
  if (s.startsWith('[') && s.endsWith(']')) {
    const inner = s.slice(1, -1).trim();
    return inner ? splitFlowItems(inner).map((item) => parseScalarOrFlow(item, anchors)) : [];
  }
  if (s.startsWith('{') && s.endsWith('}')) {
    const obj = {};
    const inner = s.slice(1, -1).trim();
    if (!inner) return obj;
    for (const part of splitFlowItems(inner)) {
      const idx = findMappingColon(part);
      if (idx === -1) continue;
      const key = String(parseScalarOrFlow(part.slice(0, idx), anchors));
      obj[key] = parseScalarOrFlow(part.slice(idx + 1), anchors);
    }
    return obj;
  }
  return s;
}

/** @description Consume an indented literal or folded YAML block scalar starting at line cursor. */
function readBlockScalar(rawLines, startIndex, parentIndent, indicator) {
  const lines = [];
  let blockIndent = null;
  let index = startIndex;
  while (index < rawLines.length) {
    const raw = rawLines[index];
    if (raw.trim() === '') { lines.push(''); index += 1; continue; }
    const indent = raw.match(/^ */)[0].length;
    if (indent <= parentIndent) break;
    if (blockIndent === null) blockIndent = indent;
    lines.push(raw.slice(Math.min(blockIndent, indent)));
    index += 1;
  }
  while (lines.length && lines[lines.length - 1] === '') lines.pop();
  const joined = indicator.startsWith('>') ? lines.join(' ').replace(/\s+/g, ' ').trim() : lines.join('\n');
  return { value: joined, next: index };
}

/** @description Consume a multi-line plain scalar or multi-line flow collection across continued indented lines. */
function collectContinuation(rawLines, startIndex, parentIndent, firstChunk) {
  let combined = firstChunk;
  let index = startIndex;
  const isFlow = firstChunk.startsWith('[') || firstChunk.startsWith('{');
  const balanced = (text) => {
    let depth = 0;
    let quote = null;
    for (let i = 0; i < text.length; i += 1) {
      const ch = text[i];
      if (quote === '"' && ch === '\\') { i += 1; continue; }
      if (quote && ch === quote) { quote = null; continue; }
      if (!quote && (ch === "'" || ch === '"')) { quote = ch; continue; }
      if (!quote && (ch === '[' || ch === '{')) depth += 1;
      else if (!quote && (ch === ']' || ch === '}')) depth -= 1;
    }
    return depth <= 0 && !quote;
  };
  while (index < rawLines.length) {
    if (isFlow && balanced(combined)) break;
    const stripped = stripComment(rawLines[index]);
    if (!stripped.trim()) { index += 1; continue; }
    const indent = stripped.match(/^ */)[0].length;
    if (indent <= parentIndent) break;
    if (!isFlow && (stripped.trim().startsWith('- ') || findMappingColon(stripped.trim()) !== -1)) break;
    combined = `${combined} ${stripped.trim()}`;
    index += 1;
  }
  return { text: combined, next: index };
}

/** @description Skip blank and comment-only lines from cursor. */
function nextNonEmpty(rawLines, startIndex) {
  let index = startIndex;
  while (index < rawLines.length) {
    const cleaned = stripComment(rawLines[index]);
    if (cleaned.trim() !== '') return { index, indent: cleaned.match(/^ */)[0].length, text: cleaned.trim() };
    index += 1;
  }
  return null;
}

/** @description Parse a YAML value starting at the current block indentation. */
function parseBlockNode(rawLines, startIndex, minIndent, anchors) {
  const peek = nextNonEmpty(rawLines, startIndex);
  if (!peek || peek.indent < minIndent) return { value: null, next: startIndex };
  if (peek.text === '-' || peek.text.startsWith('- ')) {
    return parseSequence(rawLines, peek.index, peek.indent, anchors);
  }
  if (findMappingColon(peek.text) !== -1) {
    return parseMapping(rawLines, peek.index, peek.indent, {}, anchors);
  }
  return { value: parseScalarOrFlow(peek.text, anchors), next: peek.index + 1 };
}

/** @description Parse one inline sequence entry (`- key: val` followed by indented sibling keys). */
function parseInlineSequenceMapping(rawLines, lineIndex, itemIndent, rest, anchors) {
  const entryIndent = itemIndent + 2;
  const colon = findMappingColon(rest);
  const key = String(parseScalarOrFlow(rest.slice(0, colon), anchors));
  const valPart = rest.slice(colon + 1).trim();
  const obj = {};
  const resolved = resolveMappingValue(rawLines, lineIndex + 1, entryIndent, valPart, anchors);
  obj[key] = resolved.value;
  const more = parseMapping(rawLines, resolved.next, entryIndent, obj, anchors);
  return { value: more.value, next: more.next };
}

/** @description Parse a YAML block sequence at the given indentation. */
function parseSequence(rawLines, startIndex, seqIndent, anchors) {
  const items = [];
  let cursor = startIndex;
  while (cursor < rawLines.length) {
    const peek = nextNonEmpty(rawLines, cursor);
    if (!peek || peek.indent < seqIndent) break;
    if (peek.indent > seqIndent || !(peek.text === '-' || peek.text.startsWith('- '))) break;
    const rawRest = peek.text === '-' ? '' : peek.text.slice(2).trim();
    const anchorMatch = /^&([A-Za-z0-9_-]+)(?:\s+(.*))?$/.exec(rawRest);
    const anchorName = anchorMatch ? anchorMatch[1] : null;
    const rest = anchorMatch ? (anchorMatch[2] || '').trim() : rawRest;
    let parsed;
    if (!rest) parsed = parseBlockNode(rawLines, peek.index + 1, seqIndent + 1, anchors);
    else if (/^[>|][+-]?$/.test(rest)) parsed = readBlockScalar(rawLines, peek.index + 1, seqIndent, rest);
    else if (!rest.startsWith('{') && !rest.startsWith('[') && findMappingColon(rest) !== -1) {
      parsed = parseInlineSequenceMapping(rawLines, peek.index, seqIndent, rest, anchors);
    } else {
      const cont = collectContinuation(rawLines, peek.index + 1, seqIndent, rest);
      parsed = { value: parseScalarOrFlow(cont.text, anchors), next: cont.next };
    }
    if (anchorName) anchors.set(anchorName, parsed.value);
    items.push(parsed.value);
    cursor = parsed.next;
  }
  return { value: items, next: cursor };
}

/** @description Resolve the value side of a `key: valPart` entry inside a mapping. */
function resolveMappingValue(rawLines, nextIndex, mapIndent, valPart, anchors) {
  const anchorMatch = /^&([A-Za-z0-9_-]+)(?:\s+(.*))?$/.exec(valPart);
  const anchorName = anchorMatch ? anchorMatch[1] : null;
  const effective = anchorMatch ? (anchorMatch[2] || '').trim() : valPart;
  let parsed;
  if (/^[>|][+-]?$/.test(effective)) parsed = readBlockScalar(rawLines, nextIndex, mapIndent, effective);
  else if (effective === '') {
    const child = nextNonEmpty(rawLines, nextIndex);
    if (child && (child.indent > mapIndent || (child.indent === mapIndent && (child.text === '-' || child.text.startsWith('- '))))) {
      parsed = parseBlockNode(rawLines, child.index, child.indent, anchors);
    } else {
      parsed = { value: null, next: nextIndex };
    }
  } else {
    const cont = collectContinuation(rawLines, nextIndex, mapIndent, effective);
    parsed = { value: parseScalarOrFlow(cont.text, anchors), next: cont.next };
  }
  if (anchorName) anchors.set(anchorName, parsed.value);
  return parsed;
}

/** @description Parse a YAML block mapping at the given indentation. */
function parseMapping(rawLines, startIndex, mapIndent, target = {}, anchors = new Map()) {
  let cursor = startIndex;
  while (cursor < rawLines.length) {
    const peek = nextNonEmpty(rawLines, cursor);
    if (!peek || peek.indent !== mapIndent) break;
    if (peek.text === '-' || peek.text.startsWith('- ')) break;
    const colon = findMappingColon(peek.text);
    if (colon === -1) break;
    const key = String(parseScalarOrFlow(peek.text.slice(0, colon), anchors));
    const valPart = peek.text.slice(colon + 1).trim();
    const resolved = resolveMappingValue(rawLines, peek.index + 1, mapIndent, valPart, anchors);
    target[key] = resolved.value;
    cursor = resolved.next;
  }
  return { value: target, next: cursor };
}

/** @description Parse YAML using the built-in zero-dependency subset parser. */
export function parseYamlSubset(text, label = 'yaml') {
  if (typeof text !== 'string') throw new Error(`${label}: expected YAML string`);
  const rawLines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  const { value } = parseBlockNode(rawLines, 0, 0, new Map());
  return value;
}

/** @description Load YAML with pinned js-yaml when available, falling back to the built-in subset parser. */
export function loadYamlText(text, label, repoRoot, { forceBuiltin = false } = {}) {
  if (!forceBuiltin && repoRoot) {
    const toolchain = resolveToolchain(repoRoot);
    if (toolchain?.yaml) return toolchain.yaml.load(text, { schema: toolchain.yaml.JSON_SCHEMA });
  }
  return parseYamlSubset(text, label);
}
