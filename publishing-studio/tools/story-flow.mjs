
function frameById(model) {
  const map = new Map();
  for (const page of model?.pages || []) {
    for (const frame of page.frames || []) map.set(frame.id, frame);
  }
  return map;
}

/** @description Return a story's linked frames in exact chain order with cycle protection. */
export function orderedStoryFrames(model, story) {
  if (!model || !story?.firstFrame) return [];
  const byId = frameById(model);
  const out = [];
  const seen = new Set();
  let cur = story.firstFrame;
  while (cur && !seen.has(cur)) {
    const f = byId.get(cur);
    if (!f) break;
    seen.add(cur);
    out.push(f);
    cur = f.nextFrame;
  }
  return out;
}

function charWidthFactor(cs) {
  const base = cs?.font === 'Liberation Mono' ? 0.62 : cs?.font === 'Liberation Sans' ? 0.54 : 0.52;
  return cs?.weight >= 700 ? base * 1.06 : base;
}

function paragraphMetrics(model, para) {
  const ps = model.paragraphStyles?.[para.style] ?? { leading: 3, spaceAfter: 6, indent: 0, align: 'left' };
  let maxLine = 12;
  let maxCharWidth = 6;
  for (const run of para.runs || []) {
    const cs = model.characterStyles?.[run.style ?? 'default'] ?? model.characterStyles?.default ?? { font: 'Libertinus Serif', size: 12, weight: 400 };
    maxLine = Math.max(maxLine, Number(cs.size || 12) + Number(ps.leading || 0));
    maxCharWidth = Math.max(maxCharWidth, Number(cs.size || 12) * charWidthFactor(cs));
  }
  return { lineHeight: Math.max(8, maxLine), spaceAfter: Math.max(0, Number(ps.spaceAfter || 0)), indent: Math.max(0, Number(ps.indent || 0)), charWidth: Math.max(3, maxCharWidth) };
}

function wrapRunsIntoLines(runs, charsPerLine, firstLineChars) {
  const lines = [];
  let curRuns = [];
  let curLen = 0;
  let limit = Math.max(1, firstLineChars);
  const pushLine = () => {
    lines.push(curRuns.length ? curRuns : [{ text: '', style: runs[0]?.style }]);
    curRuns = [];
    curLen = 0;
    limit = Math.max(1, charsPerLine);
  };
  for (const run of runs || []) {
    const parts = String(run.text ?? '').split(/(\s+)/);
    for (const part of parts) {
      if (!part) continue;
      if (part.includes('\n')) {
        const segs = part.split('\n');
        for (let i = 0; i < segs.length; i++) {
          if (segs[i]) { curRuns.push({ ...run, text: segs[i] }); curLen += segs[i].length; }
          if (i < segs.length - 1) pushLine();
        }
        continue;
      }
      if (curLen > 0 && curLen + part.length > limit && !/^\s+$/.test(part)) pushLine();
      let rem = part;
      while (rem.length > limit - curLen && curLen === 0 && rem.length > limit) {
        curRuns.push({ ...run, text: rem.slice(0, limit) });
        rem = rem.slice(limit);
        pushLine();
      }
      if (rem) { curRuns.push({ ...run, text: rem }); curLen += rem.length; }
    }
  }
  if (curRuns.length || !lines.length) lines.push(curRuns.length ? curRuns : [{ text: '', style: runs[0]?.style }]);
  return lines;
}

function mergeRunList(lines) {
  const merged = [];
  for (const line of lines) {
    for (const run of line) {
      const prev = merged.at(-1);
      if (prev && (prev.style ?? 'default') === (run.style ?? 'default')) prev.text += run.text;
      else merged.push({ text: run.text, ...(run.style ? { style: run.style } : {}) });
    }
  }
  return merged.length ? merged : [{ text: '' }];
}

function buildParagraphEntries(model, story, refFrame) {
  return story.paragraphs.map((para) => {
    const m = paragraphMetrics(model, para);
    const charsPerLine = Math.max(1, Math.floor(Math.max(12, refFrame.width) / m.charWidth));
    const firstChars = Math.max(1, Math.floor(Math.max(12, refFrame.width - m.indent) / m.charWidth));
    const lines = wrapRunsIntoLines(para.runs, charsPerLine, firstChars);
    return { style: para.style, lines, lineHeight: m.lineHeight, spaceAfter: m.spaceAfter };
  });
}

function advanceEntryLines(chain, frames, entry, cursor) {
  let lineIdx = 0;
  while (lineIdx < entry.lines.length) {
    if (cursor.frameIdx >= chain.length) {
      cursor.overflowChars += entry.lines.slice(lineIdx).flat().reduce((n, r) => n + r.text.length, 0);
      break;
    }
    const frame = chain[cursor.frameIdx];
    const fit = Math.floor(Math.max(0, frame.height - cursor.usedY) / entry.lineHeight);
    if (fit <= 0) {
      if (cursor.usedY === 0) {
        frames.get(frame.id).paragraphs.push({ style: entry.style, runs: mergeRunList([entry.lines[lineIdx]]) });
        lineIdx += 1;
      }
      cursor.frameIdx += 1;
      cursor.usedY = 0;
      continue;
    }
    const slice = entry.lines.slice(lineIdx, lineIdx + fit);
    frames.get(frame.id).paragraphs.push({ style: entry.style, runs: mergeRunList(slice) });
    lineIdx += slice.length;
    cursor.usedY += slice.length * entry.lineHeight;
    if (lineIdx < entry.lines.length) { cursor.frameIdx += 1; cursor.usedY = 0; }
    else cursor.usedY += entry.spaceAfter;
  }
}

/** @description Flow a story's paragraphs across its linked frames and report any pre-render overset. */
export function flowStoryAcrossFrames(model, story) {
  const chain = orderedStoryFrames(model, story);
  const frames = new Map(chain.map(f => [f.id, { paragraphs: [], truncated: false }]));
  if (!chain.length || !story?.paragraphs?.length) {
    return { frames, overflowing: false, overflowChars: 0, lastFrameId: chain.at(-1)?.id ?? null };
  }
  const cursor = { frameIdx: 0, usedY: 0, overflowChars: 0 };
  for (const entry of buildParagraphEntries(model, story, chain[0])) advanceEntryLines(chain, frames, entry, cursor);
  const lastFrameId = chain.at(-1)?.id ?? null;
  if (cursor.overflowChars > 0 && lastFrameId) frames.get(lastFrameId).truncated = true;
  return { frames, overflowing: cursor.overflowChars > 0, overflowChars: cursor.overflowChars, lastFrameId };
}
