/** Full-screen slide presenter mode with keyboard & touch-swipe navigation,
 * live speaker notes, next-slide preview, and elapsed timer (CREATE-TOOL-PRESENTATIONS-10).
 *
 */
import { plain } from './model.mjs';
import { paintRuns, PT } from './richtext.mjs';

const make = (tag, cls, text) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = String(text);
  return node;
};

/** Parse ?present=1&slide=N launch parameters safely without mutating the document. */
export function parsePresentIntent(search) {
  const params = new URLSearchParams(String(search || ''));
  const flag = (params.get('present') || '').toLowerCase();
  const active = flag === '1' || flag === 'true' || flag === 'yes';
  const rawSlide = params.get('slide');
  const parsed = rawSlide && /^[1-9][0-9]*$/.test(rawSlide) ? Number(rawSlide) : null;
  return { active, startSlide: parsed };
}

/** Format elapsed seconds as MM:SS for the presenter clock. */
export function formatElapsed(seconds) {
  const s = Math.max(0, Math.floor(Number(seconds) || 0));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

/** Build a read-only visual slide element matching model geometry and rich text runs. */
function renderReadOnlySlide(model, page) {
  const board = make('div', 'office-presenter-slide');
  board.style.width = `${model.pageWidth * PT}px`;
  board.style.height = `${model.pageHeight * PT}px`;
  board.style.background = page.background ?? '#ffffff';
  board.dataset.slideId = page.id;
  for (const item of page.objects ?? []) {
    const node = make('div', 'office-presenter-object');
    Object.assign(node.style, {
      left: `${item.x * PT}px`, top: `${item.y * PT}px`,
      width: `${item.width * PT}px`, height: `${item.height * PT}px`,
      transform: `rotate(${item.rotation || 0}deg)`,
      background: item.fill || 'transparent',
      border: `${(item.strokeWidth || 0) * PT}px solid ${item.stroke || 'transparent'}`,
      borderRadius: item.type === 'ellipse' ? '50%' : '0',
      opacity: String(item.opacity ?? 1),
    });
    if (item.shadow) {
      const alpha = Math.round((item.shadow.opacity ?? 0.25) * 255).toString(16).padStart(2, '0');
      node.style.boxShadow = `${item.shadow.x * PT}px ${item.shadow.y * PT}px ${item.shadow.blur * PT}px ${item.shadow.color}${alpha}`;
    }
    if (item.type === 'text' && Array.isArray(item.runs)) {
      const textWrap = make('div', 'office-presenter-text');
      paintRuns(textWrap, item.runs);
      node.append(textWrap);
    } else if (item.type === 'image' && item.src) {
      const img = make('img', 'office-presenter-image');
      img.src = item.src;
      img.alt = 'Slide image';
      img.draggable = false;
      node.append(img);
    } else if (item.type === 'table' && Array.isArray(item.rows)) {
      node.append(renderReadOnlyTable(item.rows));
    }
    board.append(node);
  }
  return board;
}

function renderReadOnlyTable(rows) {
  const tbl = make('table', 'office-content-table');
  for (const row of rows) {
    const tr = document.createElement('tr');
    for (const cellRuns of row) {
      const td = document.createElement('td');
      const div = make('div', 'office-presenter-text');
      paintRuns(div, cellRuns);
      td.append(div);
      tr.append(td);
    }
    tbl.append(tr);
  }
  return tbl;
}

function extractSlideTitle(page, index) {
  for (const obj of page.objects ?? []) {
    if (obj.type === 'text' && Array.isArray(obj.runs)) {
      const line = plain(obj.runs).split('\n').map((s) => s.trim()).find(Boolean);
      if (line) return line.slice(0, 90);
    }
  }
  return page.name || `Slide ${index + 1}`;
}

function buildPresenterTopbar(title) {
  const topbar = make('header', 'office-presenter-bar');
  const titleEl = make('span', 'office-presenter-title', title || 'Presentation');
  const counterEl = make('span', 'office-presenter-counter', '');
  counterEl.id = 'presenter-counter';
  counterEl.setAttribute('aria-live', 'polite');
  const timerWrap = make('div', 'office-presenter-timer-wrap');
  const timerEl = make('output', 'office-presenter-timer', '00:00');
  timerEl.id = 'presenter-timer';
  const pauseBtn = make('button', 'office-presenter-btn', 'Pause');
  pauseBtn.type = 'button'; pauseBtn.id = 'presenter-timer-toggle';
  const resetBtn = make('button', 'office-presenter-btn', 'Reset');
  resetBtn.type = 'button'; resetBtn.id = 'presenter-timer-reset';
  timerWrap.append(timerEl, pauseBtn, resetBtn);
  const notesBtn = make('button', 'office-presenter-btn', 'Notes');
  notesBtn.type = 'button'; notesBtn.id = 'presenter-notes-toggle';
  notesBtn.setAttribute('aria-pressed', 'true');
  const exitBtn = make('button', 'office-presenter-btn primary', 'Exit');
  exitBtn.type = 'button'; exitBtn.id = 'presenter-exit';
  topbar.append(titleEl, counterEl, timerWrap, notesBtn, exitBtn);
  return { topbar, counterEl, timerEl, pauseBtn, resetBtn, notesBtn, exitBtn };
}

function buildPresenterChrome(title) {
  const dialog = make('dialog', 'office-presenter');
  dialog.id = 'office-presenter-dialog';
  dialog.setAttribute('aria-label', `Presenter mode: ${title}`);
  const bar = buildPresenterTopbar(title);
  const main = make('div', 'office-presenter-main');
  const stageWrap = make('div', 'office-presenter-stage-wrap');
  const stage = make('div', 'office-presenter-stage');
  stage.id = 'presenter-stage';
  stageWrap.append(stage);
  const notesPane = make('aside', 'office-presenter-notes');
  notesPane.id = 'presenter-notes-pane';
  notesPane.setAttribute('aria-label', 'Speaker notes');
  const notesBody = make('p', 'office-presenter-notes-body', '');
  notesBody.id = 'presenter-notes-body';
  const nextPreview = make('p', 'office-presenter-next-preview', '');
  nextPreview.id = 'presenter-next-preview';
  notesPane.append(make('h3', 'office-presenter-notes-heading', 'Speaker notes'), notesBody, make('h4', 'office-presenter-next-heading', 'Up next'), nextPreview);
  main.append(stageWrap, notesPane);
  const controls = make('footer', 'office-presenter-controls');
  const prevBtn = make('button', 'office-presenter-btn', '← Previous');
  prevBtn.type = 'button'; prevBtn.id = 'presenter-prev';
  const nextBtn = make('button', 'office-presenter-btn primary', 'Next →');
  nextBtn.type = 'button'; nextBtn.id = 'presenter-next';
  controls.append(prevBtn, nextBtn);
  dialog.append(bar.topbar, main, controls);
  return { dialog, ...bar, stageWrap, stage, notesPane, notesBody, nextPreview, prevBtn, nextBtn };
}

function fitPresenterStage(model, stageWrap, stage) {
  const board = stage.firstElementChild;
  if (!board) return;
  const availW = Math.max(120, stageWrap.clientWidth - 24);
  const availH = Math.max(120, stageWrap.clientHeight - 24);
  const nativeW = model.pageWidth * PT;
  const nativeH = model.pageHeight * PT;
  const scale = Math.min(availW / nativeW, availH / nativeH, 1.5);
  stage.style.width = `${Math.round(nativeW * scale)}px`;
  stage.style.height = `${Math.round(nativeH * scale)}px`;
  board.style.transformOrigin = 'top left';
  board.style.transform = `scale(${scale})`;
}

function bindPresenterGestures(ui, handlers) {
  const onKeyDown = (event) => {
    if (['ArrowRight', 'ArrowDown', 'PageDown', ' '].includes(event.key)) { event.preventDefault(); handlers.step(1); }
    else if (['ArrowLeft', 'ArrowUp', 'PageUp'].includes(event.key)) { event.preventDefault(); handlers.step(-1); }
    else if (event.key === 'Home') { event.preventDefault(); handlers.jump(0); }
    else if (event.key === 'End') { event.preventDefault(); handlers.jump(handlers.lastIndex); }
    else if (event.key === 'n' || event.key === 'N') { event.preventDefault(); handlers.toggleNotes(); }
    else if (event.key === 'Escape') { event.preventDefault(); handlers.close(); }
  };
  let swipeStart = null;
  const startSwipe = (x, y) => { swipeStart = { x, y }; };
  const endSwipe = (x, y) => {
    if (!swipeStart) return;
    const dx = x - swipeStart.x, dy = y - swipeStart.y;
    swipeStart = null;
    if (Math.abs(dx) >= 48 && Math.abs(dx) > Math.abs(dy)) handlers.step(dx < 0 ? 1 : -1);
  };
  ui.stageWrap.addEventListener('touchstart', (e) => { if (e.touches.length === 1) startSwipe(e.touches[0].clientX, e.touches[0].clientY); }, { passive: true });
  ui.stageWrap.addEventListener('touchend', (e) => { if (e.changedTouches.length === 1) endSwipe(e.changedTouches[0].clientX, e.changedTouches[0].clientY); }, { passive: true });
  ui.stageWrap.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'mouse') startSwipe(e.clientX, e.clientY); });
  ui.stageWrap.addEventListener('pointerup', (e) => { if (e.pointerType !== 'mouse') endSwipe(e.clientX, e.clientY); });
  ui.dialog.addEventListener('keydown', onKeyDown);
  return () => ui.dialog.removeEventListener('keydown', onKeyDown);
}

/** Open full-screen presenter mode for the active presentation without mutating the document. */
export function openPresenter({ model, currentPageId = null, startSlide = null, requestFullscreen = false } = {}) {
  if (!model || model.kind !== 'pptx' || !Array.isArray(model.pages) || !model.pages.length) {
    throw new Error('Presenter mode is available for PowerPoint presentations only.');
  }
  document.getElementById('office-presenter-dialog')?.remove();
  const pages = model.pages;
  let index = Number.isInteger(startSlide) && startSlide >= 1 && startSlide <= pages.length
    ? startSlide - 1 : Math.max(0, pages.findIndex((p) => p.id === currentPageId));
  const ui = buildPresenterChrome(model.title);
  let notesOpen = window.innerWidth > 800, elapsed = 0, paused = false;

  const paint = () => {
    const slide = pages[index], notesText = String(slide.notes || '').trim();
    ui.counterEl.textContent = `Slide ${index + 1} of ${pages.length}`;
    ui.prevBtn.disabled = index <= 0; ui.nextBtn.disabled = index >= pages.length - 1;
    ui.stage.replaceChildren(renderReadOnlySlide(model, slide));
    ui.notesBody.textContent = notesText || 'No speaker notes on this slide.';
    ui.notesBody.classList.toggle('empty', !notesText);
    ui.nextPreview.textContent = index + 1 < pages.length ? `${index + 2}. ${extractSlideTitle(pages[index + 1], index + 1)}` : 'End of presentation';
    ui.notesPane.hidden = !notesOpen; ui.notesBtn.setAttribute('aria-pressed', String(notesOpen));
    requestAnimationFrame(() => fitPresenterStage(model, ui.stageWrap, ui.stage));
  };
  const step = (d) => { const n = Math.max(0, Math.min(pages.length - 1, index + d)); if (n !== index) { index = n; paint(); } };
  const tick = window.setInterval(() => { if (!paused) { elapsed += 1; ui.timerEl.textContent = formatElapsed(elapsed); } }, 1000);
  const onResize = () => fitPresenterStage(model, ui.stageWrap, ui.stage);
  const close = () => {
    window.clearInterval(tick); window.removeEventListener('resize', onResize); unbindKeys();
    if (document.fullscreenElement === ui.dialog) document.exitFullscreen?.().catch(() => {});
    if (ui.dialog.open) ui.dialog.close();
    ui.dialog.remove();
  };
  const unbindKeys = bindPresenterGestures(ui, { step, jump: (i) => { index = i; paint(); }, lastIndex: pages.length - 1, toggleNotes: () => { notesOpen = !notesOpen; paint(); }, close });
  ui.prevBtn.onclick = () => step(-1); ui.nextBtn.onclick = () => step(1);
  ui.notesBtn.onclick = () => { notesOpen = !notesOpen; paint(); };
  ui.pauseBtn.onclick = () => { paused = !paused; ui.pauseBtn.textContent = paused ? 'Resume' : 'Pause'; };
  ui.resetBtn.onclick = () => { elapsed = 0; ui.timerEl.textContent = '00:00'; };
  ui.exitBtn.onclick = close;
  ui.dialog.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
  window.addEventListener('resize', onResize);
  document.body.append(ui.dialog);
  ui.dialog.showModal();
  if (requestFullscreen && typeof ui.dialog.requestFullscreen === 'function') ui.dialog.requestFullscreen().catch(() => {});
  paint();
  return { close, getIndex: () => index };
}
