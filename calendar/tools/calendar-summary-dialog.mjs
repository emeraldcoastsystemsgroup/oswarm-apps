
function formatHours(minutes) {
  const n = Number(minutes) || 0;
  if (n === 0) return '0 hrs';
  const hrs = Math.round((n / 60) * 10) / 10;
  return `${hrs} hr${hrs === 1 ? '' : 's'}`;
}

function buildFilterBar(el) {
  const form = el('form', null, 'calendar-summary-form');
  const qWrap = el('label', 'Filter events', 'calendar-field');
  const qInput = el('input');
  qInput.type = 'search';
  qInput.id = 'calSummarySearch';
  qInput.name = 'q';
  qInput.maxLength = 120;
  qInput.placeholder = 'Search title, location, notes…';
  qWrap.append(qInput);

  const srcWrap = el('label', 'Calendar source', 'calendar-field');
  const srcSelect = el('select');
  srcSelect.id = 'calSummarySource';
  srcSelect.name = 'source';
  for (const [val, label] of [['all', 'All calendars'], ['oshal', 'Open Swarm'], ['google', 'Google Calendar']]) {
    const opt = el('option', label);
    opt.value = val;
    srcSelect.append(opt);
  }
  srcWrap.append(srcSelect);

  const applyBtn = el('button', 'Apply filter', 'calendar-primary');
  applyBtn.type = 'submit';
  form.append(qWrap, srcWrap, applyBtn);
  return { form, qInput, srcSelect, applyBtn };
}

function buildExportLinks(el, getQuery) {
  const wrap = el('div', null, 'calendar-summary-exports');
  const links = [];
  for (const [ext, label] of [['ics', 'Download .ics'], ['csv', 'Download .csv'], ['json', 'Download .json'], ['md', 'Download .md']]) {
    const a = el('a', label, 'calendar-summary-export');
    a.dataset.calExport = ext;
    links.push({ ext, a });
    wrap.append(a);
  }
  const sync = () => {
    const qs = getQuery();
    for (const { ext, a } of links) a.href = `/api/calendar/events/export.${ext}?${qs}`;
  };
  sync();
  return { wrap, sync };
}

function renderSummaryBody(container, summary, el, onJump) {
  container.replaceChildren();
  const kpis = el('div', null, 'calendar-summary-kpis');
  const cards = [
    ['Events', String(summary.totalEvents)],
    ['Scheduled time', formatHours(summary.totalScheduledMinutes)],
    ['Busiest day', summary.busiestDay ? `${summary.busiestDay.day} (${summary.busiestDay.count})` : 'None'],
    ['Conflicts', String(summary.conflictCount)],
  ];
  for (const [label, value] of cards) {
    const card = el('div', null, 'calendar-summary-kpi');
    card.append(el('span', label, 'calendar-summary-kpi-label'), el('strong', value));
    kpis.append(card);
  }
  container.append(kpis);

  if (Array.isArray(summary.byCalendar) && summary.byCalendar.length) {
    const calList = el('div', null, 'calendar-summary-cals');
    for (const bucket of summary.byCalendar) {
      calList.append(el('span', `${bucket.name}: ${bucket.count} (${formatHours(bucket.scheduledMinutes)})`, 'calendar-summary-chip'));
    }
    container.append(calList);
  }

  const days = Array.isArray(summary.days) ? summary.days : [];
  if (!days.length) {
    container.append(el('p', 'No events match this filter in the selected month.', 'calendar-empty'));
    return;
  }
  const list = el('div', null, 'calendar-summary-days');
  for (const row of days) {
    const item = el('article', null, 'calendar-summary-day');
    const info = el('div', null, 'calendar-free-slot-info');
    const meta = `${row.count} ${row.count === 1 ? 'event' : 'events'}${row.scheduledMinutes ? ' · ' + formatHours(row.scheduledMinutes) : ''}`;
    info.append(el('strong', `${row.day} · ${meta}`), el('span', row.titles.join(', '), 'calendar-event-line'));
    const jump = el('button', 'View day', 'calendar-free-pick');
    jump.type = 'button';
    jump.dataset.jumpDay = row.day;
    jump.addEventListener('click', () => onJump(row.day));
    item.append(info, jump);
    list.append(item);
  }
  container.append(list);
}

function bindSummaryLifecycle(dialog, closeBtn, layer) {
  let closed = false;
  const history = layer({ isOpen: () => dialog.open, close: () => finish(true) });
  function finish(fromBack = false) {
    if (closed) return Promise.resolve();
    closed = true;
    if (dialog.open) dialog.close();
    const gone = fromBack ? Promise.resolve() : history.closed();
    dialog.remove();
    return gone;
  }
  closeBtn.onclick = () => finish(false);
  dialog.addEventListener('cancel', (e) => { e.preventDefault(); finish(false); });
  dialog.addEventListener('click', (e) => { if (e.target === dialog) finish(false); });
  return { finish, opened: () => history.opened() };
}

function buildSummaryShell(doc, ctx) {
  const el = ctx.element;
  const dialog = el('dialog', null, 'calendar-sheet calendar-summary-dialog');
  dialog.setAttribute('data-no-glass', '');
  dialog.setAttribute('data-ds-sheet', '');
  const head = el('div', null, 'calendar-sheet-head');
  const title = el('h2', `Month summary (${ctx.window.from} to ${ctx.window.to})`);
  title.id = 'calendar-summary-title-' + Math.random().toString(36).slice(2);
  dialog.setAttribute('aria-labelledby', title.id);
  const closeBtn = el('button', 'Close', 'calendar-tertiary');
  closeBtn.type = 'button';
  head.append(title, closeBtn);
  const status = el('p', '', 'calendar-status');
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  const body = el('div', null, 'calendar-summary-body');
  return { dialog, head, closeBtn, status, body };
}

/**
 * @description Open the Month summary & export modal dialog, querying GET /api/calendar/events/summary and offering filtered native attachment downloads.
 */
export function openSummaryDialog(doc, ctx) {
  const el = ctx.element;
  const { dialog, head, closeBtn, status, body } = buildSummaryShell(doc, ctx);
  const { form, qInput, srcSelect, applyBtn } = buildFilterBar(el);
  const queryString = () => {
    const qs = new URLSearchParams({ from: ctx.window.from, to: ctx.window.to, tz: ctx.zone });
    if (qInput.value.trim()) qs.set('q', qInput.value.trim());
    if (srcSelect.value && srcSelect.value !== 'all') qs.set('source', srcSelect.value);
    return qs.toString();
  };
  const exportsBar = buildExportLinks(el, queryString);
  dialog.append(el('span', null, 'calendar-handle'), head, form, exportsBar.wrap, status, body);
  doc.body.append(dialog);
  const lifecycle = bindSummaryLifecycle(dialog, closeBtn, ctx.layer);
  async function refreshSummary() {
    exportsBar.sync();
    applyBtn.disabled = true;
    status.textContent = 'Calculating month summary…';
    try {
      const res = await ctx.request('/events/summary?' + queryString());
      const s = res.summary || { totalEvents: 0, totalScheduledMinutes: 0, conflictCount: 0, byCalendar: [], days: [] };
      const base = `${s.totalEvents} matching ${s.totalEvents === 1 ? 'event' : 'events'} across ${s.daysWithEvents || 0} ${(s.daysWithEvents || 0) === 1 ? 'day' : 'days'}.`;
      status.textContent = res.partial && res.warnings?.length ? `${base} ${res.warnings.join(' ')}` : base;
      renderSummaryBody(body, s, el, (day) => { lifecycle.finish(false).then(() => ctx.onSelectDay(day)); });
    } catch (err) {
      status.textContent = err.message || 'Month summary could not be read right now.';
      body.replaceChildren();
    } finally { applyBtn.disabled = false; }
  }
  form.addEventListener('submit', (e) => { e.preventDefault(); refreshSummary(); });
  srcSelect.addEventListener('change', () => refreshSummary());
  dialog.showModal();
  lifecycle.opened();
  qInput.focus({ preventScroll: true });
  refreshSummary();
}
