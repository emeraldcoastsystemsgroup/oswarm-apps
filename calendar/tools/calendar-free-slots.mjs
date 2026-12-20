
function formatWallInZone(ms, zone) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(new Date(ms));
  const field = (t) => parts.find((p) => p.type === t)?.value || '00';
  const hour = field('hour') === '24' ? '00' : field('hour');
  return `${field('year')}-${field('month')}-${field('day')}T${hour}:${field('minute')}`;
}

function addDays(ymd, days) {
  return new Date(Date.parse(`${ymd}T00:00:00.000Z`) + days * 86400000).toISOString().slice(0, 10);
}

function slotLabel(slot, zone) {
  const dayDate = new Date(`${slot.day}T12:00:00Z`);
  const dayWords = dayDate.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
  const clock = (iso) => new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', timeZone: zone });
  return `${dayWords} · ${clock(slot.start)} – ${clock(slot.end)}`;
}

function buildControls(el, defaultFrom, defaultTo) {
  const form = el('form', null, 'calendar-free-form');
  const fields = {};
  const addInput = (name, label, type, value) => {
    const wrap = el('label', label, 'calendar-field' + (type === 'checkbox' ? ' calendar-check' : ''));
    const input = el('input');
    input.name = name; input.type = type;
    if (type === 'checkbox') input.checked = Boolean(value);
    else input.value = String(value);
    wrap.append(input); form.append(wrap); fields[name] = input;
  };
  addInput('from', 'From', 'date', defaultFrom);
  addInput('to', 'To', 'date', defaultTo);
  addInput('dayStart', 'Day starts', 'time', '09:00');
  addInput('dayEnd', 'Day ends', 'time', '17:00');
  const durWrap = el('label', 'Minimum length', 'calendar-field');
  const durSel = el('select'); durSel.name = 'durationMin';
  for (const mins of [30, 45, 60, 90, 120]) {
    const opt = el('option', `${mins} min`); opt.value = String(mins);
    if (mins === 60) opt.selected = true;
    durSel.append(opt);
  }
  durWrap.append(durSel); form.append(durWrap); fields.durationMin = durSel;
  addInput('includeWeekends', 'Include weekends', 'checkbox', true);
  addInput('blockAllDay', 'Treat all-day events as busy', 'checkbox', false);
  const submit = el('button', 'Find open slots', 'calendar-primary');
  submit.type = 'submit';
  form.append(submit);
  return { form, fields, submit };
}

function renderSlotList(list, slots, durationMin, zone, el, onPick) {
  list.replaceChildren();
  if (!slots.length) {
    list.append(el('p', 'No open time matches those working hours. Try a shorter length or wider range.', 'calendar-empty'));
    return;
  }
  for (const slot of slots) {
    const row = el('article', null, 'calendar-free-slot');
    const info = el('div', null, 'calendar-free-slot-info');
    info.append(el('strong', slotLabel(slot, zone)));
    const meta = [`${slot.durationMinutes} min open`];
    if (Array.isArray(slot.allDayEvents) && slot.allDayEvents.length) meta.push(`All-day: ${slot.allDayEvents.join(', ')}`);
    info.append(el('span', meta.join(' · '), 'calendar-event-line'));
    const pick = el('button', 'Schedule here', 'calendar-free-pick');
    pick.type = 'button';
    pick.addEventListener('click', () => {
      const startMs = Date.parse(slot.start), endMs = Date.parse(slot.end);
      const chosenEndMs = Math.min(endMs, startMs + durationMin * 60000);
      onPick({ startLocal: slot.startLocal, endLocal: formatWallInZone(chosenEndMs, zone) });
    });
    row.append(info, pick);
    list.append(row);
  }
}

/**
 * @description Open the Find open time modal dialog, query GET /api/calendar/events/free-slots, and let the person pre-fill New event from any slot.
 */
export function openFreeSlotsDialog(doc, ctx) {
  const el = ctx.element;
  const dialog = el('dialog', null, 'calendar-sheet calendar-free-dialog');
  dialog.setAttribute('data-no-glass', ''); dialog.setAttribute('data-ds-sheet', '');
  const head = el('div', null, 'calendar-sheet-head');
  const title = el('h2', 'Find open time');
  title.id = 'calendar-free-title-' + Math.random().toString(36).slice(2);
  dialog.setAttribute('aria-labelledby', title.id);
  const closeBtn = el('button', 'Close', 'calendar-tertiary'); closeBtn.type = 'button';
  head.append(title, closeBtn);
  const { form, fields, submit } = buildControls(el, ctx.selected, addDays(ctx.selected, 6));
  const status = el('p', '', 'calendar-status'); status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
  const results = el('div', null, 'calendar-free-results');
  dialog.append(el('span', null, 'calendar-handle'), head, form, status, results);
  doc.body.append(dialog);

  let closed = false;
  const history = ctx.layer({ isOpen: () => dialog.open, close: () => finish(true) });
  function finish(fromBack = false) {
    if (closed) return;
    closed = true;
    if (dialog.open) dialog.close();
    const gone = fromBack ? Promise.resolve() : history.closed();
    dialog.remove();
    return gone;
  }
  closeBtn.onclick = () => finish(false);
  dialog.addEventListener('cancel', (e) => { e.preventDefault(); finish(false); });
  dialog.addEventListener('click', (e) => { if (e.target === dialog) finish(false); });

  async function runSearch() {
    submit.disabled = true;
    status.textContent = 'Checking open time…';
    const durationMin = Number(fields.durationMin.value) || 60;
    const qs = new URLSearchParams({
      from: fields.from.value,
      to: fields.to.value,
      tz: ctx.zone,
      durationMin: String(durationMin),
      dayStart: fields.dayStart.value || '09:00',
      dayEnd: fields.dayEnd.value || '17:00',
      includeWeekends: String(fields.includeWeekends.checked),
      blockAllDay: String(fields.blockAllDay.checked),
    });
    try {
      const res = await ctx.request('/events/free-slots?' + qs.toString());
      const slots = Array.isArray(res.slots) ? res.slots : [];
      const note = res.truncated ? `Showing the first ${slots.length} open windows.` : `${slots.length} open ${slots.length === 1 ? 'window' : 'windows'} found.`;
      status.textContent = res.partial && res.warnings?.length ? `${note} ${res.warnings.join(' ')}` : note;
      renderSlotList(results, slots, durationMin, ctx.zone, el, (picked) => {
        finish(false).then(() => ctx.onSchedule(picked));
      });
    } catch (err) {
      status.textContent = err.message || 'Open time could not be checked right now.';
      results.replaceChildren();
    } finally {
      submit.disabled = false;
    }
  }

  form.addEventListener('submit', (e) => { e.preventDefault(); runSearch(); });
  dialog.showModal();
  history.opened();
  fields.durationMin.focus({ preventScroll: true });
  runSearch();
}
