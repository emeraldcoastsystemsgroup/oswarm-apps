import {
  applyCharacterStyleRange,
  applyParagraphStyleRange,
  describeStorySelection,
  reconcileStoryText,
  resolveToggleStyle,
  storyToPlainText,
} from './story-runs.mjs';

const fontStack = font => font === 'Liberation Mono'
  ? "'Liberation Mono',ui-monospace,monospace"
  : font === 'Liberation Sans'
    ? "'Liberation Sans',system-ui,sans-serif"
    : "'Libertinus Serif',Georgia,'Times New Roman',serif";
const rgbCss = color => `rgb(${color.map(v => Math.round(v)).join(' ')})`;

function fillSelect(select, names, chosen) {
  select.replaceChildren(...names.map(name => {
    const opt = document.createElement('option');
    opt.value = name;
    opt.textContent = name;
    return opt;
  }));
  if (names.includes(chosen)) select.value = chosen;
}

function readDomOffsets(surface) {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return null;
  const range = sel.getRangeAt(0);
  if (!surface.contains(range.startContainer) || !surface.contains(range.endContainer)) return null;
  const offsetOf = (targetNode, targetOffset) => {
    let total = 0;
    const blocks = [...surface.querySelectorAll(':scope > p')];
    for (let i = 0; i < blocks.length; i++) {
      if (i > 0) total += 1;
      const block = blocks[i];
      if (block === targetNode) {
        for (let k = 0; k < targetOffset && k < block.childNodes.length; k++) {
          total += (block.childNodes[k].textContent ?? '').length;
        }
        return total;
      }
      const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) {
        if (node === targetNode) return total + targetOffset;
        total += node.nodeValue.length;
      }
      if (block.contains(targetNode)) return total;
    }
    return total;
  };
  const a = offsetOf(range.startContainer, range.startOffset);
  const b = offsetOf(range.endContainer, range.endOffset);
  return a <= b ? { start: a, end: b } : { start: b, end: a };
}

function restoreDomOffsets(surface, start, end) {
  const blocks = [...surface.querySelectorAll(':scope > p')];
  if (!blocks.length) return;
  const locate = target => {
    let cursor = 0;
    for (let i = 0; i < blocks.length; i++) {
      if (i > 0) cursor += 1;
      const block = blocks[i];
      const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
      let node;
      let lastNode = null;
      while ((node = walker.nextNode())) {
        lastNode = node;
        if (target <= cursor + node.nodeValue.length) {
          return { node, offset: Math.max(0, target - cursor) };
        }
        cursor += node.nodeValue.length;
      }
      if (target <= cursor) {
        return lastNode ? { node: lastNode, offset: lastNode.nodeValue.length } : { node: block, offset: 0 };
      }
    }
    const tail = blocks.at(-1);
    return { node: tail, offset: tail.childNodes.length };
  };
  const a = locate(start);
  const b = locate(end);
  const range = document.createRange();
  range.setStart(a.node, a.offset);
  range.setEnd(b.node, b.offset);
  const sel = window.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(range);
}

function extractSurfaceText(surface) {
  const blocks = [...surface.querySelectorAll(':scope > p')];
  if (blocks.length) return blocks.map(p => (p.textContent ?? '').replace(/\r/g, '')).join('\n');
  return (surface.innerText ?? '').replace(/\r/g, '');
}

function renderSurfaceContent(surface, model, story) {
  const nodes = story.paragraphs.map((paragraph, index) => {
    const p = document.createElement('p');
    const ps = model.paragraphStyles[paragraph.style] ?? { leading: 3, spaceAfter: 6, indent: 0, align: 'left' };
    let line = 0;
    p.dataset.paraIndex = String(index);
    p.dataset.paraStyle = paragraph.style;
    p.style.cssText = `margin:0 0 ${ps.spaceAfter}px;text-indent:${ps.indent}px;text-align:${ps.align};white-space:pre-wrap;overflow-wrap:anywhere`;
    for (const run of paragraph.runs) {
      const styleName = run.style ?? 'default';
      const cs = model.characterStyles[styleName] ?? model.characterStyles.default;
      const span = document.createElement('span');
      span.dataset.runStyle = styleName;
      span.textContent = run.text;
      span.style.cssText = `font-family:${fontStack(cs.font)};font-size:${cs.size}px;font-weight:${cs.weight};font-style:${cs.style};color:${rgbCss(cs.color)}`;
      line = Math.max(line, cs.size + ps.leading);
      p.append(span);
    }
    p.style.lineHeight = `${line}px`;
    if (!paragraph.runs.some(r => r.text)) p.append(document.createElement('br'));
    return p;
  });
  surface.replaceChildren(...nodes);
}

export function createInlineStoryController(api) {
  const $ = id => document.getElementById(id);
  const { state } = api;

  function activeStory() {
    if (!state.model) return null;
    const sel = api.selected();
    const id = sel?.storyId || $('story')?.value;
    return state.model.stories.find(s => s.id === id) ?? null;
  }

  function currentSelection(story) {
    if (!story) return { start: 0, end: 0 };
    const surface = document.querySelector('.pub-inline-surface');
    if (state.inlineFrameId && surface) {
      const dom = readDomOffsets(surface);
      if (dom) {
        state.storySel = { storyId: story.id, start: dom.start, end: dom.end };
        return dom;
      }
    }
    const area = $('story-text');
    if (area && document.activeElement === area) {
      const start = area.selectionStart ?? 0;
      const end = area.selectionEnd ?? start;
      state.storySel = { storyId: story.id, start, end };
      return { start, end };
    }
    if (state.storySel?.storyId === story.id) {
      return { start: state.storySel.start, end: state.storySel.end };
    }
    return { start: 0, end: 0 };
  }

  function rememberSelection(story, start, end) {
    if (!story) return;
    state.storySel = { storyId: story.id, start, end };
  }

  function restoreFocusAndSelection(start, end) {
    const surface = document.querySelector('.pub-inline-surface');
    if (state.inlineFrameId && surface) {
      surface.focus({ preventScroll: true });
      restoreDomOffsets(surface, start, end);
      return;
    }
    const area = $('story-text');
    if (area && area.offsetParent !== null) {
      area.focus({ preventScroll: true });
      area.setSelectionRange(start, end);
    }
  }

  function syncSelectionUi() {
    const story = activeStory();
    const infoNode = $('story-selection-info');
    const boldBtn = $('story-sel-bold');
    const italicBtn = $('story-sel-italic');
    const editBtn = $('edit-in-frame');
    if (!story || !state.model) {
      if (infoNode) infoNode.textContent = '';
      if (boldBtn) boldBtn.setAttribute('aria-pressed', 'false');
      if (italicBtn) italicBtn.setAttribute('aria-pressed', 'false');
      if (editBtn) editBtn.setAttribute('aria-pressed', 'false');
      return;
    }
    const sel = currentSelection(story);
    const info = describeStorySelection(state.model, story, sel.start, sel.end);
    if (boldBtn) boldBtn.setAttribute('aria-pressed', String(info.isBold));
    if (italicBtn) italicBtn.setAttribute('aria-pressed', String(info.isItalic));
    if (editBtn) {
      const active = Boolean(state.inlineFrameId && api.selected()?.id === state.inlineFrameId);
      editBtn.setAttribute('aria-pressed', String(active));
      editBtn.textContent = active ? 'Done in frame' : 'Edit in frame';
    }
    if ($('story-paragraph-style') && Object.hasOwn(state.model.paragraphStyles, info.paraStyle)) {
      $('story-paragraph-style').value = info.paraStyle;
    }
    if ($('story-character-style') && Object.hasOwn(state.model.characterStyles, info.charStyle)) {
      $('story-character-style').value = info.charStyle;
    }
    if (infoNode) {
      const selSummary = info.hasSelection
        ? `Selection: "${info.selectedText.slice(0, 28)}" (${info.charStyle})`
        : `Caret style: ${info.charStyle} · ${info.runCount} ${info.runCount === 1 ? 'run' : 'runs'}`;
      infoNode.textContent = `Paragraph ${info.paraStart + 1} of ${info.paraCount} (${info.paraStyle}) · ${selSummary}`;
    }
    const bar = document.querySelector('.pub-inline-bar');
    if (bar) {
      bar.querySelector('.pub-inline-bold')?.setAttribute('aria-pressed', String(info.isBold));
      bar.querySelector('.pub-inline-italic')?.setAttribute('aria-pressed', String(info.isItalic));
      const cSel = bar.querySelector('.pub-inline-char');
      const pSel = bar.querySelector('.pub-inline-para');
      if (cSel) fillSelect(cSel, Object.keys(state.model.characterStyles), info.charStyle);
      if (pSel) fillSelect(pSel, Object.keys(state.model.paragraphStyles), info.paraStyle);
    }
  }

  function applyCharStyleToSelection(styleName) {
    api.editable();
    const story = activeStory();
    if (!story) throw new Error('Select a text frame first.');
    const sel = currentSelection(story);
    const total = storyToPlainText(story.paragraphs).length;
    const isSingleRun = story.paragraphs.length === 1 && story.paragraphs[0].runs.length === 1;
    const start = sel.end > sel.start ? sel.start : (isSingleRun ? 0 : sel.start);
    const end = sel.end > sel.start ? sel.end : (isSingleRun ? total : sel.end);
    if (end <= start) {
      if (isSingleRun) {
        const paragraphs = structuredClone(story.paragraphs);
        paragraphs[0].runs[0].style = styleName;
        api.edit({ op: 'replace-story', story: story.id, paragraphs }, api.fields.story);
        syncSelectionUi();
        return;
      }
      throw new Error('Select a word or range of text first to apply a character style without replacing other runs.');
    }
    const paragraphs = applyCharacterStyleRange(
      story.paragraphs,
      start,
      end,
      styleName,
      $('story-paragraph-style')?.value || 'body',
      styleName,
    );
    rememberSelection(story, start, end);
    api.edit({ op: 'replace-story', story: story.id, paragraphs }, api.fields.story);
    restoreFocusAndSelection(start, end);
    syncSelectionUi();
  }

  function toggleSelectionVariant(prop) {
    api.editable();
    const story = activeStory();
    if (!story) throw new Error('Select a text frame first.');
    const sel = currentSelection(story);
    if (sel.end <= sel.start) {
      throw new Error(`Select a word or range of text first to apply ${prop}.`);
    }
    const info = describeStorySelection(state.model, story, sel.start, sel.end);
    const { styleName, createOp } = resolveToggleStyle(state.model.characterStyles, info.charStyle, prop);
    if (createOp) api.edit(createOp);
    const updatedStory = state.model.stories.find(s => s.id === story.id);
    const paragraphs = applyCharacterStyleRange(
      updatedStory.paragraphs,
      sel.start,
      sel.end,
      styleName,
      info.paraStyle,
      styleName,
    );
    rememberSelection(updatedStory, sel.start, sel.end);
    api.edit({ op: 'replace-story', story: updatedStory.id, paragraphs }, api.fields.story);
    restoreFocusAndSelection(sel.start, sel.end);
    syncSelectionUi();
    api.status(`Applied ${prop} (${styleName}) to selection.`);
  }

  function applyParagraphStyle(paraStyle) {
    api.editable();
    const story = activeStory();
    if (!story) throw new Error('Select a text frame first.');
    const sel = currentSelection(story);
    const paragraphs = applyParagraphStyleRange(
      story.paragraphs,
      sel.start,
      sel.end,
      paraStyle,
      paraStyle,
      $('story-character-style')?.value || 'default',
    );
    rememberSelection(story, sel.start, sel.end);
    api.edit({ op: 'replace-story', story: story.id, paragraphs }, api.fields.story);
    restoreFocusAndSelection(sel.start, sel.end);
    syncSelectionUi();
    api.status(`Applied paragraph style "${paraStyle}" to selected paragraph.`);
  }

  function toggleInlineFrameEdit(force) {
    const item = api.selected();
    const want = force === undefined ? !state.inlineFrameId : Boolean(force);
    if (!want) {
      if (!state.inlineFrameId) return;
      state.inlineFrameId = null;
      api.paint();
      return;
    }
    api.editable();
    if (!item?.storyId) throw new Error('Select a text frame to edit inside the frame.');
    state.inlineFrameId = item.id;
    api.paint();
    queueMicrotask(() => {
      const surface = document.querySelector('.pub-inline-surface');
      if (surface) {
        surface.focus({ preventScroll: true });
        const sel = state.storySel?.storyId === item.storyId ? state.storySel : { start: 0, end: 0 };
        restoreDomOffsets(surface, sel.start, sel.end);
      }
      syncSelectionUi();
    });
  }

  function buildInlineBar(model, story) {
    const sel = currentSelection(story);
    const info = describeStorySelection(model, story, sel.start, sel.end);
    const bar = document.createElement('div');
    bar.className = 'pub-inline-bar';
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', 'Inline text formatting');
    const keepSelection = e => { if (e.target.tagName !== 'SELECT') e.preventDefault(); };
    bar.addEventListener('mousedown', keepSelection);

    const makeToggle = (cls, label, glyph, prop, pressed) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `pub-toggle ${cls}`;
      btn.setAttribute('aria-label', label);
      btn.setAttribute('aria-pressed', String(pressed));
      const tag = document.createElement(prop === 'bold' ? 'b' : 'i');
      tag.textContent = glyph;
      btn.append(tag);
      btn.onclick = api.action(() => toggleSelectionVariant(prop));
      return btn;
    };

    const charSel = document.createElement('select');
    charSel.className = 'pub-inline-char';
    charSel.setAttribute('aria-label', 'Selection character style');
    fillSelect(charSel, Object.keys(model.characterStyles), info.charStyle);
    charSel.onchange = api.action(() => applyCharStyleToSelection(charSel.value));

    const paraSel = document.createElement('select');
    paraSel.className = 'pub-inline-para';
    paraSel.setAttribute('aria-label', 'Paragraph style');
    fillSelect(paraSel, Object.keys(model.paragraphStyles), info.paraStyle);
    paraSel.onchange = api.action(() => applyParagraphStyle(paraSel.value));

    const doneBtn = document.createElement('button');
    doneBtn.type = 'button';
    doneBtn.className = 'pub-secondary pub-inline-done';
    doneBtn.textContent = 'Done';
    doneBtn.onclick = api.action(() => toggleInlineFrameEdit(false));

    bar.append(
      makeToggle('pub-inline-bold', 'Bold selection', 'B', 'bold', info.isBold),
      makeToggle('pub-inline-italic', 'Italic selection', 'I', 'italic', info.isItalic),
      charSel,
      paraSel,
      doneBtn,
    );
    return bar;
  }

  function bindSurfaceEvents(surface, story) {
    surface.addEventListener('input', api.action(() => {
      const domSel = readDomOffsets(surface);
      const nextText = extractSurfaceText(surface);
      const live = state.model.stories.find(s => s.id === story.id);
      const paragraphs = reconcileStoryText(
        live?.paragraphs,
        nextText,
        $('story-paragraph-style')?.value || 'body',
        $('story-character-style')?.value || 'default',
      );
      if (domSel) rememberSelection(live, domSel.start, domSel.end);
      api.syncStoryDraftFromInline(story.id, paragraphs, nextText);
      syncSelectionUi();
    }));
    const track = () => {
      const domSel = readDomOffsets(surface);
      if (domSel) rememberSelection(story, domSel.start, domSel.end);
      syncSelectionUi();
    };
    for (const ev of ['keyup', 'mouseup', 'pointerup']) surface.addEventListener(ev, track);
    surface.addEventListener('keydown', e => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        api.action(() => toggleSelectionVariant('bold'))();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'i') {
        e.preventDefault();
        api.action(() => toggleSelectionVariant('italic'))();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        api.action(() => toggleInlineFrameEdit(false))();
      }
    });
  }

  function createFrameOverlay(model, p, item) {
    if (!state.inlineFrameId || state.inlineFrameId !== item.id || !item.storyId) return null;
    const story = model.stories.find(s => s.id === item.storyId);
    if (!story) return null;
    const pad = p.bleed + 12, W = p.width + 2 * pad, H = p.height + 2 * pad;
    const overlay = document.createElement('div');
    overlay.className = 'page-overlay pub-inline-layer';
    overlay.style.aspectRatio = `${W} / ${H}`;
    const box = document.createElement('div');
    box.className = 'pub-frame-editor';
    box.style.left = `${(item.x + pad) / W * 100}%`;
    box.style.top = `${(item.y + pad) / H * 100}%`;
    box.style.width = `${item.width / W * 100}%`;
    box.style.height = `${item.height / H * 100}%`;
    box.dataset.place = item.y + pad < 72 ? 'below' : 'above';
    const surface = document.createElement('div');
    surface.className = 'pub-inline-surface';
    surface.contentEditable = 'true';
    surface.setAttribute('role', 'textbox');
    surface.setAttribute('aria-multiline', 'true');
    surface.setAttribute('aria-label', 'Edit text inside frame');
    surface.spellcheck = false;
    renderSurfaceContent(surface, model, story);
    bindSurfaceEvents(surface, story);
    box.append(buildInlineBar(model, story), surface);
    overlay.append(box);
    return overlay;
  }

  function wireControls() {
    const area = $('story-text');
    const keepSel = e => e.preventDefault();
    const trackArea = () => {
      const story = activeStory();
      if (!story || !area) return;
      rememberSelection(story, area.selectionStart ?? 0, area.selectionEnd ?? 0);
      syncSelectionUi();
    };
    if (area) {
      for (const ev of ['select', 'keyup', 'mouseup', 'pointerup', 'click']) {
        area.addEventListener(ev, trackArea);
      }
      area.addEventListener('keydown', e => {
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') {
          e.preventDefault();
          api.action(() => toggleSelectionVariant('bold'))();
        } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'i') {
          e.preventDefault();
          api.action(() => toggleSelectionVariant('italic'))();
        }
      });
    }
    for (const [id, prop] of [['story-sel-bold', 'bold'], ['story-sel-italic', 'italic']]) {
      const btn = $(id);
      if (!btn) continue;
      btn.addEventListener('mousedown', keepSel);
      btn.addEventListener('click', api.action(() => toggleSelectionVariant(prop)));
    }
    $('edit-in-frame')?.addEventListener('click', api.action(() => toggleInlineFrameEdit()));
    document.addEventListener('selectionchange', () => {
      const story = activeStory();
      if (!story) return;
      if (state.inlineFrameId) {
        const surface = document.querySelector('.pub-inline-surface');
        const domSel = surface ? readDomOffsets(surface) : null;
        if (domSel) {
          rememberSelection(story, domSel.start, domSel.end);
          syncSelectionUi();
        }
        return;
      }
      if (area && document.activeElement === area) {
        rememberSelection(story, area.selectionStart ?? 0, area.selectionEnd ?? 0);
        syncSelectionUi();
      }
    });
  }

  wireControls();
  return {
    createFrameOverlay,
    syncSelectionUi,
    applyCharStyleToSelection,
    applyParagraphStyle,
    toggleSelectionVariant,
    toggleInlineFrameEdit,
    hasActiveSelection: () => {
      const story = activeStory();
      if (!story) return false;
      const sel = currentSelection(story);
      return sel.end > sel.start;
    },
  };
}
