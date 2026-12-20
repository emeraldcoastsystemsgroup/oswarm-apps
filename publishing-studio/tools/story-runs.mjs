const MAX_STYLES = 32;
const KEY_SAFE = /[^A-Za-z0-9_-]/g;

export function storyToPlainText(paragraphs) {
  if (!Array.isArray(paragraphs) || !paragraphs.length) return '';
  return paragraphs.map(p => (p.runs ?? []).map(r => r.text ?? '').join('')).join('\n');
}

export function mergeRuns(runs, fallbackChar = 'default') {
  const out = [];
  for (const run of runs ?? []) {
    const text = String(run?.text ?? '');
    const style = run?.style || fallbackChar;
    if (!text) continue;
    const prev = out.at(-1);
    if (prev && prev.style === style) prev.text += text;
    else out.push({ text, style });
  }
  if (!out.length) {
    const style = runs?.[0]?.style || fallbackChar;
    out.push({ text: '', style });
  }
  return out;
}

export function normalizeParagraphs(paragraphs, fallbackPara = 'body', fallbackChar = 'default') {
  if (!Array.isArray(paragraphs) || !paragraphs.length) {
    return [{ style: fallbackPara, runs: [{ text: '', style: fallbackChar }] }];
  }
  return paragraphs.map(p => ({
    style: p?.style || fallbackPara,
    runs: mergeRuns(p?.runs, fallbackChar),
  }));
}

function flattenParagraphs(paragraphs, fallbackPara, fallbackChar) {
  const chars = [];
  const paraStarts = [];
  let offset = 0;
  for (let i = 0; i < paragraphs.length; i++) {
    const p = paragraphs[i];
    const pStyle = p.style || fallbackPara;
    const firstStyle = p.runs?.[0]?.style || fallbackChar;
    paraStarts.push({ index: i, offset, paraStyle: pStyle, firstStyle });
    if (i > 0) {
      chars.push({ ch: '\n', style: firstStyle, paraStyle: pStyle });
      offset += 1;
    }
    for (const run of p.runs ?? []) {
      const rStyle = run.style || fallbackChar;
      for (const ch of String(run.text ?? '')) {
        chars.push({ ch, style: rStyle, paraStyle: pStyle });
        offset += 1;
      }
    }
  }
  return { chars, paraStarts };
}

function rebuildParagraphs(tokens, initialParaStyle, fallbackPara, fallbackChar) {
  const paragraphs = [{ style: initialParaStyle || fallbackPara, runs: [] }];
  for (const tok of tokens) {
    if (tok.ch === '\n') {
      paragraphs.push({ style: tok.paraStyle || paragraphs.at(-1).style || fallbackPara, runs: [] });
    } else {
      paragraphs.at(-1).runs.push({ text: tok.ch, style: tok.style || fallbackChar });
    }
  }
  return normalizeParagraphs(paragraphs, fallbackPara, fallbackChar);
}

/** Preserve all untouched paragraph styles and character runs while splicing text edits. */
export function reconcileStoryText(prevParagraphs, nextText, fallbackPara = 'body', fallbackChar = 'default') {
  const target = String(nextText ?? '');
  if (!Array.isArray(prevParagraphs) || !prevParagraphs.length) {
    return normalizeParagraphs(
      target.split('\n').map(line => ({ style: fallbackPara, runs: [{ text: line, style: fallbackChar }] })),
      fallbackPara,
      fallbackChar,
    );
  }
  const cleanPrev = normalizeParagraphs(prevParagraphs, fallbackPara, fallbackChar);
  const prevText = storyToPlainText(cleanPrev);
  if (prevText === target) return structuredClone(cleanPrev);

  const { chars } = flattenParagraphs(cleanPrev, fallbackPara, fallbackChar);
  let prefix = 0;
  const maxCommon = Math.min(prevText.length, target.length);
  while (prefix < maxCommon && prevText[prefix] === target[prefix]) prefix += 1;
  let suffix = 0;
  while (
    suffix < maxCommon - prefix
    && prevText[prevText.length - 1 - suffix] === target[target.length - 1 - suffix]
  ) {
    suffix += 1;
  }

  const prevBefore = prefix > 0 ? chars[prefix - 1] : null;
  const prevAfter = prefix < chars.length ? chars[prefix] : null;
  const insertStyle = (prevBefore && prevBefore.ch !== '\n' ? prevBefore.style : null)
    ?? (prevAfter && prevAfter.ch !== '\n' ? prevAfter.style : null)
    ?? cleanPrev[0].runs[0].style
    ?? fallbackChar;
  const insertParaStyle = prevBefore?.paraStyle ?? prevAfter?.paraStyle ?? cleanPrev[0].style ?? fallbackPara;

  const inserted = [];
  for (const ch of target.slice(prefix, target.length - suffix)) {
    inserted.push({ ch, style: insertStyle, paraStyle: insertParaStyle });
  }
  const merged = [...chars.slice(0, prefix), ...inserted, ...chars.slice(chars.length - suffix)];
  const firstParaStyle = prefix > 0 ? cleanPrev[0].style : insertParaStyle;
  return rebuildParagraphs(merged, firstParaStyle, fallbackPara, fallbackChar);
}

function paragraphSpans(paragraphs) {
  const spans = [];
  let cursor = 0;
  for (let i = 0; i < paragraphs.length; i++) {
    const len = (paragraphs[i].runs ?? []).reduce((sum, r) => sum + String(r.text ?? '').length, 0);
    spans.push({ index: i, start: cursor, end: cursor + len, style: paragraphs[i].style });
    cursor += len + 1;
  }
  return spans;
}

export function clampSelection(paragraphs, rawStart, rawEnd) {
  const total = storyToPlainText(paragraphs).length;
  const a = Number.isFinite(rawStart) ? Math.max(0, Math.min(total, Math.floor(rawStart))) : 0;
  const b = Number.isFinite(rawEnd) ? Math.max(0, Math.min(total, Math.floor(rawEnd))) : a;
  return a <= b ? { start: a, end: b } : { start: b, end: a };
}

/** Apply a character style to only [start, end), keeping every other run and paragraph untouched. */
export function applyCharacterStyleRange(paragraphs, rawStart, rawEnd, charStyle, fallbackPara = 'body', fallbackChar = 'default') {
  const clean = normalizeParagraphs(paragraphs, fallbackPara, fallbackChar);
  const { start, end } = clampSelection(clean, rawStart, rawEnd);
  if (end <= start) return null;

  let cursor = 0;
  const next = clean.map(p => {
    const nextRuns = [];
    for (const run of p.runs) {
      const txt = run.text;
      const runStart = cursor;
      const runEnd = cursor + txt.length;
      cursor = runEnd;
      if (runEnd <= start || runStart >= end) {
        nextRuns.push({ text: txt, style: run.style });
        continue;
      }
      const cutA = Math.max(start, runStart) - runStart;
      const cutB = Math.min(end, runEnd) - runStart;
      if (cutA > 0) nextRuns.push({ text: txt.slice(0, cutA), style: run.style });
      if (cutB > cutA) nextRuns.push({ text: txt.slice(cutA, cutB), style: charStyle });
      if (cutB < txt.length) nextRuns.push({ text: txt.slice(cutB), style: run.style });
    }
    cursor += 1;
    return { style: p.style, runs: mergeRuns(nextRuns, fallbackChar) };
  });
  return next;
}

/** Apply a paragraph style only to paragraph(s) intersecting [start, end], preserving every run. */
export function applyParagraphStyleRange(paragraphs, rawStart, rawEnd, paraStyle, fallbackPara = 'body', fallbackChar = 'default') {
  const clean = normalizeParagraphs(paragraphs, fallbackPara, fallbackChar);
  const { start, end } = clampSelection(clean, rawStart, rawEnd);
  const spans = paragraphSpans(clean);
  return clean.map((p, index) => {
    const span = spans[index];
    const touched = end === start
      ? start >= span.start && start <= span.end
      : span.end > start && span.start < end;
    return { style: touched ? paraStyle : p.style, runs: structuredClone(p.runs) };
  });
}

function sameCharValues(a, b) {
  return a && b
    && a.font === b.font
    && a.size === b.size
    && a.weight === b.weight
    && a.style === b.style
    && Array.isArray(a.color) && Array.isArray(b.color)
    && a.color.length === 3 && a.color.every((v, i) => v === b.color[i]);
}

function variantStyleName(baseName, values, existing) {
  const stem = String(baseName || 'default')
    .replace(/(?:_bold_italic|_bold|_italic|_regular)$/i, '')
    .replace(KEY_SAFE, '_')
    .replace(/^[^A-Za-z]+/, '') || 'text';
  const tag = values.weight === 700 && values.style === 'italic' ? '_bold_italic'
    : values.weight === 700 ? '_bold'
    : values.style === 'italic' ? '_italic'
    : '_regular';
  const baseKey = (stem + tag).slice(0, 64);
  if (!Object.hasOwn(existing, baseKey)) return baseKey;
  for (let n = 2; n < 100; n++) {
    const candidate = `${baseKey.slice(0, 60)}_${n}`;
    if (!Object.hasOwn(existing, candidate)) return candidate;
  }
  throw new Error('Could not derive a free character style name.');
}

/** Resolve or allocate a character style that toggles bold or italic relative to baseStyleName. */
export function resolveToggleStyle(characterStyles, baseStyleName, toggle) {
  const base = characterStyles?.[baseStyleName] ?? characterStyles?.default;
  if (!base) throw new Error('Character styles are missing.');
  const target = {
    font: base.font,
    size: base.size,
    weight: toggle === 'bold' ? (base.weight === 700 ? 400 : 700) : base.weight,
    style: toggle === 'italic' ? (base.style === 'italic' ? 'normal' : 'italic') : base.style,
    color: [...base.color],
  };
  for (const [name, values] of Object.entries(characterStyles)) {
    if (sameCharValues(values, target)) return { styleName: name, createOp: null };
  }
  if (Object.keys(characterStyles).length >= MAX_STYLES) {
    throw new Error('This publication already has the maximum 32 character styles.');
  }
  const styleName = variantStyleName(baseStyleName, target, characterStyles);
  return { styleName, createOp: { op: 'set-character-style', name: styleName, values: target } };
}

function activeRunStyleAt(paragraphs, spans, start, end, fallbackChar) {
  const probe = end > start ? start : Math.max(0, start - 1);
  let cursor = 0;
  for (let i = 0; i < paragraphs.length; i++) {
    const p = paragraphs[i];
    for (const run of p.runs) {
      const len = run.text.length;
      if (probe >= cursor && (probe < cursor + len || (len === 0 && probe === cursor))) {
        return run.style || fallbackChar;
      }
      cursor += len;
    }
    if (probe === cursor) return p.runs.at(-1)?.style || fallbackChar;
    cursor += 1;
  }
  return paragraphs[0]?.runs?.[0]?.style || fallbackChar;
}

/** Describe paragraph & character style state at a selection/caret range. */
export function describeStorySelection(model, story, rawStart, rawEnd) {
  const fallbackPara = Object.keys(model?.paragraphStyles ?? {})[0] ?? 'body';
  const fallbackChar = Object.keys(model?.characterStyles ?? {})[0] ?? 'default';
  const paragraphs = normalizeParagraphs(story?.paragraphs, fallbackPara, fallbackChar);
  const plain = storyToPlainText(paragraphs);
  const { start, end } = clampSelection(paragraphs, rawStart, rawEnd);
  const spans = paragraphSpans(paragraphs);
  let paraStart = 0;
  let paraEnd = 0;
  for (const span of spans) {
    if (start >= span.start && start <= span.end) paraStart = span.index;
    if (end >= span.start && end <= span.end) paraEnd = span.index;
  }
  const paraStyle = paragraphs[paraStart]?.style ?? fallbackPara;
  const charStyle = activeRunStyleAt(paragraphs, spans, start, end, fallbackChar);
  const cs = model?.characterStyles?.[charStyle] ?? model?.characterStyles?.default;
  const runCount = paragraphs.reduce((sum, p) => sum + p.runs.length, 0);
  return {
    start,
    end,
    hasSelection: end > start,
    selectedText: plain.slice(start, end),
    paraStart,
    paraEnd,
    paraCount: paragraphs.length,
    paraStyle,
    charStyle,
    isBold: cs?.weight === 700,
    isItalic: cs?.style === 'italic',
    runCount,
  };
}
