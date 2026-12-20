(function () {
  'use strict';
  const BASE = '/api/animatronics';
  const TALK_CHANNEL = 'oshal-animatronics-talk';
  const TALK_DEFAULT_HZ = 10;
  const $ = (id) => document.getElementById(id);
  const Protocol = window.AnimatronicsProtocol, Serial = window.AnimatronicsSerial, View = window.AnimatronicsView;
  const state = { caps: null, catalog: [], controllers: [], rigs: [], rig: null, runs: [], power: null, report: null, frames: null, timeIndex: 0, angles: {}, playTimer: null, pollTimer: null, jogTimer: null, lastSeen: '', link: null, scenarioId: null, tracker: null, channelState: null, rigFilterQ: '' };

  async function api(path, opts) {
    const init = Object.assign({ credentials: 'same-origin', headers: {} }, opts || {});
    if (init.json !== undefined) { init.body = JSON.stringify(init.json); init.headers['Content-Type'] = 'application/json'; delete init.json; }
    const res = await fetch(BASE + path, init);
    const text = await res.text();
    let body = null;
    try { body = text ? JSON.parse(text) : null; } catch (_) { body = { raw: text }; }
    if (!res.ok) { const err = new Error((body && (body.message || (body.report && body.report.verdict && body.report.verdict.summary) || body.error)) || ('HTTP ' + res.status)); err.status = res.status; err.body = body; throw err; }
    return body;
  }
  function el(tag, attrs, children) {
    const node = document.createElement(tag);
    Object.entries(attrs || {}).forEach(([k, v]) => { if (k === 'class') node.className = v; else if (k === 'text') node.textContent = v; else if (k.startsWith('on')) node.addEventListener(k.slice(2), v); else node.setAttribute(k, v); });
    (children || []).forEach((c) => node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c));
    return node;
  }
  function toast(message, kind) {
    const t = $('toast');
    t.textContent = message; t.className = 'toast ' + (kind || 'info'); t.hidden = false;
    clearTimeout(toast.timer); toast.timer = setTimeout(() => { t.hidden = true; }, 6000);
  }
  const fmt = (v, d) => (Number.isFinite(Number(v)) ? Number(v).toFixed(d === undefined ? 1 : d) : '—');
  const axesOf = () => (state.rig ? state.rig.axes : []);
  const channelOfAxis = (axis) => { const [mech, role] = axis.split('.'); const m = state.rig.rig.mechanisms.find((x) => x.id === mech); const id = m && m.axes[role]; return state.rig.rig.channels.find((c) => c.id === id); };

  // ── Capabilities, catalog, templates ────────────────────────────────────────
  async function loadCaps() {
    state.caps = await api('/capabilities');
    const cat = await api('/catalog/servos'); state.catalog = cat.servos; state.controllers = cat.controllers;
    const sel = $('template-select'); sel.replaceChildren();
    state.caps.templates.forEach((t) => sel.appendChild(el('option', { value: t.id, text: t.title + ' (' + t.channels + ' servos)', title: t.description })));
    const boards = $('controller-board'); boards.replaceChildren();
    Object.entries(state.caps.contract.controllerBoards).forEach(([id, b]) => boards.appendChild(el('option', { value: id, text: id + ' — ' + b.channels + ' outputs', title: b.label })));
  }

  // ── Rigs ─────────────────────────────────────────────────────────────────────
  async function loadRigs(selectId) {
    state.rigs = (await api('/rigs')).rigs;
    renderRigs();
    const want = selectId || (state.rig && state.rig.rig_id) || (state.rigs[0] && state.rigs[0].rig_id);
    if (want && state.rigs.some((r) => r.rig_id === want)) await selectRig(want); else { state.rig = null; renderEditor(); }
  }
  function syncRigExportLinks() {
    const parts = [];
    const q = (state.rigFilterQ || '').trim();
    const board = (state.rigFilterBoard || '').trim();
    const sort = (state.rigFilterSort || 'updated_desc').trim();
    if (board) parts.push('board=' + encodeURIComponent(board));
    if (sort && sort !== 'updated_desc') parts.push('sort=' + encodeURIComponent(sort));
    if (q) parts.push('q=' + encodeURIComponent(q));
    const qs = parts.length ? '&' + parts.join('&') : '';
    const csv = $('export-rigs-csv'), js = $('export-rigs-json');
    if (csv) csv.setAttribute('href', BASE + '/rigs/export?format=csv' + qs);
    if (js) js.setAttribute('href', BASE + '/rigs/export?format=json' + qs);
  }
  function sortRigList(rows, sort) {
    const copy = rows.slice();
    const byUpdatedDesc = (a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')) || String(a.title || '').localeCompare(String(b.title || ''));
    if (sort === 'updated_asc') return copy.sort((a, b) => -byUpdatedDesc(a, b));
    if (sort === 'title_asc') return copy.sort((a, b) => String(a.title || '').localeCompare(String(b.title || ''), undefined, { sensitivity: 'base' }) || byUpdatedDesc(a, b));
    if (sort === 'channels_desc') return copy.sort((a, b) => ((b.rig?.channels?.length || 0) - (a.rig?.channels?.length || 0)) || byUpdatedDesc(a, b));
    if (sort === 'runs_desc') return copy.sort((a, b) => ((Number(b.run_count) || 0) - (Number(a.run_count) || 0)) || byUpdatedDesc(a, b));
    return copy.sort(byUpdatedDesc);
  }
  function renderRigSummaryChips(shown) {
    const host = $('rig-summary-chips');
    if (!host) return;
    host.replaceChildren();
    let armed = 0, channels = 0, runs = 0;
    for (const r of shown) {
      if (r.armed) armed += 1;
      channels += Array.isArray(r.rig && r.rig.channels) ? r.rig.channels.length : 0;
      runs += Number(r.run_count) || 0;
    }
    for (const text of [`${shown.length} rigs`, `${armed} armed`, `${channels} ch`, `${runs} runs`]) {
      host.appendChild(el('span', { class: 'rig-summary-chip', text }));
    }
  }
  function renderRigs() {
    syncRigExportLinks();
    const box = $('rigs'); box.replaceChildren();
    const needle = (state.rigFilterQ || '').trim().toLowerCase();
    const board = (state.rigFilterBoard || '').trim().toLowerCase();
    const filtered = state.rigs.filter((r) => {
      const rBoard = String(r.rig && r.rig.controller && r.rig.controller.board || '').toLowerCase();
      if (board && rBoard !== board) return false;
      if (!needle) return true;
      return String(r.title || '').toLowerCase().includes(needle) || rBoard.includes(needle);
    });
    const shown = sortRigList(filtered, state.rigFilterSort || 'updated_desc');
    renderRigSummaryChips(shown);
    shown.forEach((r) => box.appendChild(el('button', { class: 'rig-item' + (state.rig && state.rig.rig_id === r.rig_id ? ' active' : ''), 'data-rig-title': r.title || '', onclick: () => selectRig(r.rig_id) }, [el('span', { class: 'rig-title', text: r.title }), el('span', { class: 'badge ' + (r.armed ? 'danger' : ''), text: r.armed ? 'armed' : r.rig.channels.length + ' ch' })])));
  }
  async function selectRig(id) {
    const res = await api('/rigs/' + id);
    if (!state.rig || state.rig.rig_id !== id) { stopAnimation(); state.frames = null; state.report = null; state.channelState = null; }
    adopt(res);
    state.scenarioId = Object.keys(state.rig.scenarios)[0] || null;
    if (state.rig.rig.controller.board === 'serial-bus') await loadBusState();
    renderRigs(); renderEditor();
  }
  function adopt(res) {
    // The rig list draws from state.rigs: keep its entry in step with the rig just read or saved, or a
    // rename (PATCH) leaves the old title in the list until reload.
    const i = (state.rigs || []).findIndex((r) => r.rig_id === res.rig.rig_id);
    if (i >= 0) state.rigs[i] = Object.assign({}, state.rigs[i], res.rig);
    state.rig = res.rig; state.runs = res.runs || state.runs; state.power = res.power || state.power; state.lastSeen = res.rig.updated_at;
    if (!state.frames) state.angles = Object.assign({}, res.rig.current_pose);
    if (res.rig.last_report && !state.report) state.report = res.rig.last_report;
  }

  function renderEditor() {
    const has = Boolean(state.rig);
    $('empty').hidden = has; $('editor').hidden = !has;
    renderRail();
    if (!has) return;
    renderRigForm(); renderJog(); renderPoses(); renderScenarios(); renderReport(); renderRuns(); renderBudget(); renderBusTelemetry(); view();
  }

  // ── Rig form: title, supply, controller, channels ───────────────────────────
  function renderRigForm() {
    const r = state.rig;
    $('rig-title').value = r.title;
    $('supply-source').value = r.rig.supply.source; $('supply-volts').value = r.rig.supply.volts; $('supply-amps').value = r.rig.supply.amps;
    $('controller-board').value = r.rig.controller.board; $('controller-transport').value = r.rig.controller.transport; $('controller-baud').value = r.rig.controller.baud;
    if ($('controller-endpoint')) {
      $('controller-endpoint').value = r.rig.controller.endpoint || '';
      $('controller-endpoint').hidden = r.rig.controller.transport !== 'wifi-tcp';
    }
    $('axes-label').textContent = 'axes: ' + r.axes.join(', ');
    const body = $('channels').querySelector('tbody'); body.replaceChildren();
    r.rig.channels.forEach((c) => {
      const num = (key, step) => el('input', { type: 'number', step: step || 1, value: c[key], 'data-key': key });
      const loadNum = (key, step) => el('input', { type: 'number', min: 0, step: step || 0.1, value: c.load && c.load[key] !== undefined ? c.load[key] : '', placeholder: '—', 'data-load': key, 'aria-label': c.id + ' ' + key });
      const model = el('select', { 'data-key': 'model' });
      state.catalog.forEach((s) => model.appendChild(el('option', { value: s.id, text: s.name.split(' (')[0] })));
      model.value = c.model;
      const row = el('tr', { 'data-id': c.id }, [el('td', { text: c.id }), el('td', { text: String(c.channel) }), el('td', {}, [model]), el('td', {}, [num('centerUs')]), el('td', {}, [num('usPerDeg', 0.01)]), el('td', {}, [el('input', Object.assign({ type: 'checkbox', 'data-key': 'reversed' }, c.reversed ? { checked: '' } : {}))]), el('td', {}, [num('minDeg')]), el('td', {}, [num('maxDeg')]), el('td', {}, [num('neutralDeg')]), el('td', {}, [num('minUs')]), el('td', {}, [num('maxUs')]), el('td', {}, [num('maxDegPerS')]), el('td', {}, [loadNum('gravityKgCm', 0.1)]), el('td', {}, [loadNum('inertiaKgCm2', 1)])]);
      model.addEventListener('change', () => { const s = state.catalog.find((x) => x.id === model.value); if (!s) return; const set = (k, v) => { row.querySelector('[data-key=' + k + ']').value = v; }; set('usPerDeg', Math.round(((s.pulseMaxUs - s.pulseMinUs) / s.travelDeg) * 100) / 100); set('minUs', s.pulseMinUs); set('maxUs', s.pulseMaxUs); set('maxDegPerS', Math.round(60 / s.secondsPer60)); set('centerUs', Math.round((s.pulseMinUs + s.pulseMaxUs) / 2)); });
      body.appendChild(row);
    });
  }
  function gatherRig() {
    const r = state.rig.rig;
    const channels = Array.from($('channels').querySelectorAll('tbody tr')).map((row) => {
      const prev = r.channels.find((x) => x.id === row.getAttribute('data-id'));
      const c = Object.assign({}, prev);
      row.querySelectorAll('[data-key]').forEach((input) => { const k = input.getAttribute('data-key'); c[k] = k === 'reversed' ? input.checked : (k === 'model' ? input.value : Number(input.value)); });
      const gravIn = row.querySelector('[data-load=gravityKgCm]');
      const inerIn = row.querySelector('[data-load=inertiaKgCm2]');
      const gVal = gravIn && gravIn.value.trim() !== '' ? Number(gravIn.value) : 0;
      const iVal = inerIn && inerIn.value.trim() !== '' ? Number(inerIn.value) : 0;
      if (gVal > 0 || iVal > 0) c.load = { gravityKgCm: gVal, inertiaKgCm2: iVal, gravityPeakDeg: prev && prev.load ? prev.load.gravityPeakDeg : 0, deadbandDeg: prev && prev.load ? prev.load.deadbandDeg : 0.5 };
      else delete c.load;
      return c;
    });
    const transport = $('controller-transport').value;
    const ep = $('controller-endpoint') ? $('controller-endpoint').value.trim() : '';
    const controller = Object.assign({ board: $('controller-board').value, transport, baud: Number($('controller-baud').value) }, transport === 'wifi-tcp' && ep ? { endpoint: ep } : {});
    return { channels, mechanisms: r.mechanisms, supply: { source: $('supply-source').value, volts: Number($('supply-volts').value), amps: Number($('supply-amps').value) }, controller };
  }
  async function saveRig() {
    try {
      const res = await api('/rigs/' + state.rig.rig_id, { method: 'PATCH', json: { rig: gatherRig() } });
      stopAnimation(); state.frames = null; state.report = null; state.channelState = null;
      adopt(res); state.angles = Object.assign({}, res.rig.current_pose);
      toast(res.disarmed ? 'Calibration saved — the rig is disarmed; arm it again to move the prop' : 'Calibration saved', 'ok');
      renderRigs(); renderEditor();
    } catch (e) { toast('Refused: ' + e.message + (e.body && e.body.field ? ' [' + e.body.field + ']' : ''), 'error'); }
  }

  // ── Jog ───────────────────────────────────────────────────────────────────────
  function renderJog() {
    const box = $('jog'); box.replaceChildren();
    axesOf().forEach((axis) => {
      const ch = channelOfAxis(axis); if (!ch) return;
      const value = Number.isFinite(state.angles[axis]) ? state.angles[axis] : ch.neutralDeg;
      const range = el('input', { type: 'range', min: ch.minDeg, max: ch.maxDeg, step: 0.5, value, 'data-axis': axis });
      const num = el('span', { class: 'small', text: fmt(value) + '°' });
      range.addEventListener('input', () => { state.angles[axis] = Number(range.value); num.textContent = fmt(range.value) + '°'; stopAnimation(); state.frames = null; view(); scheduleJog(axis, Number(range.value)); });
      box.appendChild(el('div', { class: 'jog-row' }, [el('span', { class: 'small', text: axis + ' (' + ch.minDeg + '…' + ch.maxDeg + '°)' }), range, num]));
    });
    $('jog-hint').textContent = state.rig.armed && linkUp() ? 'armed — sliders move the prop' : 'sliders move the drawing; arm with the controller connected to move the prop';
  }
  function scheduleJog(axis, value) {
    if (!state.rig.armed || !linkUp()) return;
    clearTimeout(state.jogTimer);
    state.jogTimer = setTimeout(async () => {
      try { const res = await api('/rigs/' + state.rig.rig_id + '/jog', { method: 'POST', json: { axes: { [axis]: value } } }); stopAnimation(); adoptDrive(res, false); await state.link.stream(res.lines, res.frames.frameMs); await refreshRuns(); }
      catch (e) { toast('Jog refused: ' + e.message, 'error'); }
    }, 120);
  }
  function showNameDialog(title, save) {
    const dialog = $('name-dialog'), form = $('name-form'), input = $('behavior-name');
    const feedback = $('name-error'), submit = $('name-submit'), cancel = $('name-cancel');
    $('name-heading').textContent = title;
    form.reset(); feedback.textContent = ''; input.removeAttribute('aria-invalid');
    cancel.onclick = () => dialog.close();
    dialog.oncancel = event => { if (submit.disabled) event.preventDefault(); };
    form.onsubmit = async event => {
      event.preventDefault();
      if (submit.disabled) return;
      const name = input.value.trim();
      if (!/^[A-Z][A-Z0-9_]{0,39}$/.test(name)) {
        feedback.textContent = 'Enter a valid name using 1–40 characters.';
        input.setAttribute('aria-invalid', 'true'); input.focus(); return;
      }
      input.removeAttribute('aria-invalid'); feedback.textContent = '';
      submit.disabled = cancel.disabled = true;
      try { await save(name); dialog.close(); }
      catch (e) { feedback.textContent = 'Could not save: ' + e.message; }
      finally { submit.disabled = cancel.disabled = false; }
    };
    dialog.showModal();
  }

  async function capturePose(name) {
    const axes = {};
    axesOf().forEach(axis => {
      const channel = channelOfAxis(axis);
      axes[axis] = Number.isFinite(state.angles[axis]) ? state.angles[axis] : channel.neutralDeg;
    });
    adopt(await api('/rigs/' + state.rig.rig_id + '/poses/' + encodeURIComponent(name), { method: 'PUT', json: { axes } }));
    toast('Pose ' + name + ' saved', 'ok'); renderPoses();
  }

  // ── Poses ─────────────────────────────────────────────────────────────────────
  function renderPoses() {
    const box = $('poses'); box.replaceChildren();
    const names = Object.keys(state.rig.poses);
    if (!names.length) box.appendChild(el('span', { class: 'muted small', text: 'No poses yet — jog the sliders and capture one.' }));
    // UX audit 2026-11-06: view and ▶ are 44×44 targets; delete moved into the pose's ⋯ menu.
    names.forEach((name, i) => {
      const menuId = 'pose-menu-' + i;
      const menu = el('div', { id: menuId, class: 'menu', popover: '', role: 'menu' }, [
        el('button', { class: 'danger', role: 'menuitem', text: 'Delete pose…', onclick: () => { if (menu.hidePopover) menu.hidePopover(); deletePose(name); } }),
      ]);
      box.appendChild(el('span', { class: 'chip' }, [
        el('span', { text: name, title: JSON.stringify(state.rig.poses[name]) }),
        el('button', { class: 'pose-act', text: 'view', title: 'rehearse a 400 ms move to this pose', 'aria-label': 'View ' + name, onclick: () => rehearse({ pose: name, ms: 400 }) }),
        el('button', { class: 'pose-act', text: '▶', title: 'play on the prop (armed only)', 'aria-label': 'Play ' + name + ' on the prop', onclick: () => play({ pose: name, ms: 400 }) }),
        el('button', { class: 'pose-act', text: '⋯', 'aria-label': 'Actions for ' + name, 'aria-haspopup': 'menu', popovertarget: menuId }),
        menu,
      ]));
    });
  }
  async function deletePose(name) {
    if (!confirm('Delete pose ' + name + '?')) return;
    try { adopt(await api('/rigs/' + state.rig.rig_id + '/poses/' + name, { method: 'DELETE' })); renderPoses(); }
    catch (e) { toast(e.status === 409 ? 'In use: ' + e.message : 'Refused: ' + e.message, 'error'); }
  }

  // ── Scenarios ─────────────────────────────────────────────────────────────────
  function renderScenarios() {
    const sel = $('scenario-select'); sel.replaceChildren();
    const names = Object.keys(state.rig.scenarios);
    names.forEach((n) => sel.appendChild(el('option', { value: n, text: n })));
    if (!names.includes(state.scenarioId)) state.scenarioId = names[0] || null;
    sel.value = state.scenarioId || '';
    $('scenario-json').value = state.scenarioId ? JSON.stringify(state.rig.scenarios[state.scenarioId], null, 2) : '';
    setScenarioError('');
    $('play').disabled = !(state.rig.armed && linkUp()) || !state.scenarioId;
    $('rehearse').disabled = !state.scenarioId;
  }
  function setScenarioError(msg) {
    const errEl = $('scenario-error');
    if (errEl) errEl.textContent = msg || '';
    const area = $('scenario-json');
    if (area) { if (msg) area.setAttribute('aria-invalid', 'true'); else area.removeAttribute('aria-invalid'); }
  }
  async function saveScenario() {
    if (!state.scenarioId) return;
    let parsed;
    try { parsed = JSON.parse($('scenario-json').value); }
    catch (e) { const msg = 'Not valid JSON: ' + e.message; setScenarioError(msg); toast(msg, 'error'); return; }
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.steps)) {
      const msg = 'Scenario must be a JSON object with a steps array.';
      setScenarioError(msg); toast(msg, 'error'); return;
    }
    try { adopt(await api('/rigs/' + state.rig.rig_id + '/scenarios/' + state.scenarioId, { method: 'PUT', json: parsed })); setScenarioError(''); toast('Scenario ' + state.scenarioId + ' saved', 'ok'); renderScenarios(); }
    catch (e) { const msg = 'Refused: ' + e.message + (e.body && e.body.field ? ' [' + e.body.field + ']' : ''); setScenarioError(msg); toast(msg, 'error'); }
  }
  async function newScenario(name) {
    if (Object.hasOwn(state.rig.scenarios, name)) throw new Error('A scenario already has that name.');
    const pose = Object.keys(state.rig.poses)[0];
    const steps = pose ? [{ kind: 'move', pose, ms: 500, ease: 'in-out' }, { kind: 'hold', ms: 300 }] : [{ kind: 'hold', ms: 300 }];
    adopt(await api('/rigs/' + state.rig.rig_id + '/scenarios/' + encodeURIComponent(name), { method: 'PUT', json: { steps, description: 'new scenario' } }));
    state.scenarioId = name; renderScenarios();
  }
  async function deleteScenario() {
    if (!state.scenarioId || !confirm('Delete scenario ' + state.scenarioId + '?')) return;
    try { adopt(await api('/rigs/' + state.rig.rig_id + '/scenarios/' + state.scenarioId, { method: 'DELETE' })); state.scenarioId = null; renderScenarios(); }
    catch (e) { toast(e.status === 409 ? 'In use: ' + e.message : 'Refused: ' + e.message, 'error'); }
  }

  // ── TALK amplitude envelope (WebAudio + Pumpkin speak browser hand-off) ─────
  function computeAudioEnvelope(samples, sampleRate, hz) {
    const rateHz = Math.min(50, Math.max(1, Math.round(hz || TALK_DEFAULT_HZ)));
    if (!samples || !samples.length || !Number.isFinite(sampleRate) || sampleRate <= 0) return [0];
    const hop = Math.max(1, Math.round(sampleRate / rateHz));
    const rms = []; let peak = 0;
    for (let s = 0; s < samples.length && rms.length < 2999; s += hop) {
      const end = Math.min(samples.length, s + hop); let sumSq = 0;
      for (let i = s; i < end; i += 1) { const v = Number(samples[i]) || 0; sumSq += v * v; }
      const level = Math.sqrt(sumSq / Math.max(1, end - s));
      rms.push(level); if (level > peak) peak = level;
    }
    const out = peak <= 1e-6 ? rms.map(() => 0) : rms.map((v) => Math.round(Math.min(1, v / peak) * 1000) / 1000);
    if (!out.length || out[out.length - 1] !== 0) out.push(0);
    return out;
  }
  function speechEnvelopeForText(text, hz) {
    const clean = typeof text === 'string' ? text.trim() : '';
    if (!clean) return [0];
    const rateHz = Math.min(50, Math.max(1, Math.round(hz || TALK_DEFAULT_HZ)));
    const perChar = Math.max(1, Math.round(rateHz / 10));
    const out = [];
    for (const ch of clean.slice(0, 400)) {
      const level = /[aeiouy]/i.test(ch) ? 0.92 : /[a-z0-9]/i.test(ch) ? 0.42 : /[,;:.!?]/.test(ch) ? 0 : 0.1;
      for (let k = 0; k < perChar && out.length < 2999; k += 1) out.push(level);
    }
    out.push(0);
    return out;
  }
  async function decodeAudioFileToEnvelope(file, hz) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (typeof AudioCtx !== 'function') throw new Error('WebAudio is unavailable in this browser');
    const bytes = await file.arrayBuffer();
    const ctx = new AudioCtx();
    try {
      const decoded = await ctx.decodeAudioData(bytes.slice(0));
      const rateHz = Math.min(50, Math.max(1, Math.round(hz || TALK_DEFAULT_HZ)));
      const pcm = decoded.getChannelData(0);
      return { envelopeHz: rateHz, envelope: computeAudioEnvelope(pcm, decoded.sampleRate, rateHz) };
    } finally {
      try { await ctx.close(); } catch (_) {}
    }
  }
  async function applyTalkEnvelope(spec) {
    if (!state.rig) { toast('Select or create a rig with a jaw first', 'error'); return; }
    const hz = Math.min(50, Math.max(1, Math.round(Number(spec.envelopeHz) || TALK_DEFAULT_HZ)));
    const raw = Array.isArray(spec.envelope) && spec.envelope.length ? spec.envelope : [0];
    const envelope = raw.slice(0, 3000).map((n) => Math.round(Math.min(1, Math.max(0, Number(n) || 0)) * 1000) / 1000);
    const step = Object.assign({ kind: 'talk', envelopeHz: hz, envelope }, spec.axis ? { axis: String(spec.axis) } : {});
    const label = spec.label || 'Amplitude envelope TALK';
    $('scenario-json').value = JSON.stringify({ description: label, steps: [step] }, null, 2);
    const status = $('talk-envelope-status');
    if (status) status.textContent = label + ' · ' + envelope.length + ' samples @ ' + hz + ' Hz (' + Math.round((envelope.length / hz) * 1000) + ' ms)';
    if (spec.autoPlay && state.rig.armed && linkUp()) await play({ steps: [step] });
    else await rehearse({ steps: [step] });
  }
  async function handleAudioFileChange(e) {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      const extracted = await decodeAudioFileToEnvelope(file, TALK_DEFAULT_HZ);
      await applyTalkEnvelope({ envelopeHz: extracted.envelopeHz, envelope: extracted.envelope, label: 'Audio: ' + file.name, autoPlay: false });
    } catch (err) {
      const status = $('talk-envelope-status');
      if (status) status.textContent = 'Audio envelope failed: ' + err.message;
      toast('Audio envelope failed: ' + err.message, 'error');
    }
  }
  async function handlePumpkinSpeak(payload) {
    if (!payload || typeof payload !== 'object') return;
    const hz = Math.min(50, Math.max(1, Math.round(Number(payload.envelopeHz) || TALK_DEFAULT_HZ)));
    const envelope = Array.isArray(payload.envelope) && payload.envelope.length
      ? payload.envelope
      : speechEnvelopeForText(String(payload.text || ''), hz);
    const snippet = payload.text ? String(payload.text).trim().slice(0, 60) : '';
    const label = snippet ? 'Pumpkin speak: ' + snippet : 'Pumpkin speak hand-off';
    await applyTalkEnvelope({ envelopeHz: hz, envelope, axis: payload.axis, label, autoPlay: payload.play !== false });
  }
  function wireSpeakHandoff() {
    if (typeof window.BroadcastChannel === 'function') {
      const channel = new window.BroadcastChannel(TALK_CHANNEL);
      channel.addEventListener('message', (ev) => { if (ev.data && ev.data.type === 'oshal:pumpkin-speak') void handlePumpkinSpeak(ev.data); });
    }
    window.addEventListener('message', (ev) => {
      if (ev.origin !== window.location.origin || !ev.data || ev.data.type !== 'oshal:pumpkin-speak') return;
      void handlePumpkinSpeak(ev.data);
    });
    import('/cockpit/js/app-handoff.js')
      .then((m) => { if (m && typeof m.receiveHandoff === 'function') m.receiveHandoff({ app: 'animatronics', action: 'talk-from-speak', contextType: 'pumpkin-speak', version: 1, fields: ['text', 'envelopeHz', 'envelope', 'play'] }, (ctx) => { void handlePumpkinSpeak(ctx); }); })
      .catch(() => {});
  }

  // ── Rehearse / play / look-at ────────────────────────────────────────────────
  function adoptFrames(res) {
    state.report = res.report; state.frames = res.frames; state.timeIndex = 0;
    $('timeline').max = String(res.frames.actual.length - 1); $('timeline').value = '0'; $('replay').disabled = false;
    renderReport();
  }
  function adoptDrive(res, animate) { if (res.rig) { state.rig = res.rig; state.lastSeen = res.rig.updated_at; } adoptFrames(res); if (animate) animateFrames(); renderRuns(); }
  async function rehearse(body) {
    try { const res = await api('/rigs/' + state.rig.rig_id + '/rehearse', { method: 'POST', json: body }); adoptFrames(res); animateFrames(); await refreshRuns(); toast(res.report.verdict.summary, res.report.verdict.ok ? 'ok' : 'error'); }
    catch (e) { toast('Rehearsal refused: ' + e.message + (e.body && e.body.field ? ' [' + e.body.field + ']' : ''), 'error'); }
  }
  async function play(body) {
    if (!state.rig.armed) { toast('Arm the rig first (controller connected)', 'error'); return; }
    if (!linkUp()) { toast('The controller is not connected — reconnect, then arm again', 'error'); return; }
    try {
      const res = await api('/rigs/' + state.rig.rig_id + '/play', { method: 'POST', json: body });
      stopAnimation();
      adoptDrive(res, false);
      await streamWithView(res.lines, res.frames);
      await refreshRuns();
      toast(res.report.verdict.summary, 'ok');
    } catch (e) { toast('Play refused: ' + e.message, 'error'); if (e.body && e.body.report) { state.report = e.body.report; renderReport(); } }
  }
  async function lookAt(azDeg, elDeg) {
    const live = state.rig.armed && linkUp();
    try {
      const res = await api('/rigs/' + state.rig.rig_id + '/look-at', { method: 'POST', json: live ? { azDeg, elDeg } : { azDeg, elDeg, rehearse: true } });
      $('look-readout').textContent = 'az ' + fmt(azDeg) + '°, el ' + fmt(elDeg) + '° → ' + Object.entries(res.lookAt.pose).map(([k, v]) => k + ' ' + fmt(v) + '°').join(', ') + (res.lookAt.reachable ? '' : ' — residual az ' + fmt(res.lookAt.residualDeg.az) + '°, el ' + fmt(res.lookAt.residualDeg.el) + '°') + (live ? '' : ' (rehearsed; arm to move)');
      const mark = $('lookpad') && $('lookpad').querySelector('.mark');
      if (mark) { mark.style.left = Math.max(0, Math.min(100, (azDeg / 120 + 0.5) * 100)) + '%'; mark.style.top = Math.max(0, Math.min(100, (0.5 - elDeg / 60) * 100)) + '%'; }
      if (live) { stopAnimation(); adoptDrive(res, false); await streamWithView(res.lines, res.frames); } else { adoptFrames(res); animateFrames(); }
      await refreshRuns();
    } catch (e) { toast('Look-at refused: ' + e.message, 'error'); }
  }
  function stopCameraTracking() {
    if (state.tracker) { state.tracker.stop(); state.tracker = null; }
    if ($('track-toggle')) $('track-toggle').textContent = 'Start camera track';
    if ($('track-preview')) $('track-preview').hidden = true;
  }
  async function toggleCameraTracking() {
    if (state.tracker && state.tracker.isActive()) { stopCameraTracking(); return; }
    if (!state.rig) { toast('Select or create a rig first', 'error'); return; }
    const Tracker = window.AnimatronicsTracker;
    if (!Tracker || typeof Tracker.createCameraTracker !== 'function') { toast('Camera tracker script unavailable', 'error'); return; }
    const deadbandDeg = Number($('track-deadband') ? $('track-deadband').value : 3);
    const hz = Number($('track-hz') ? $('track-hz').value : 4);
    const mirror = $('track-mirror') ? Boolean($('track-mirror').checked) : true;
    const preview = $('track-preview');
    const status = $('track-status');
    state.tracker = Tracker.createCameraTracker({
      canvasEl: preview, deadbandDeg, hz, mirror,
      onStatus: (s) => { if (status) status.textContent = s.message || ''; },
      onBearing: async (b) => { if (state.rig) await lookAt(b.azDeg, b.elDeg); },
    });
    try {
      if (preview) preview.hidden = false;
      await state.tracker.start();
      if ($('track-toggle')) $('track-toggle').textContent = 'Stop camera track';
    } catch (e) {
      stopCameraTracking();
      if (status) status.textContent = 'Camera track unavailable: ' + e.message;
      toast('Camera track failed: ' + e.message, 'error');
    }
  }
  async function streamWithView(lines, frames) {
    $('stream-state').textContent = 'streaming'; $('stream-state').className = 'badge accent';
    const result = await state.link.stream(lines, frames.frameMs, { onProgress: (i) => showFrame(i) });
    $('stream-state').textContent = result.aborted ? 'stopped' : 'idle'; $('stream-state').className = 'badge' + (result.aborted ? ' danger' : '');
  }

  // ── The view and its timeline ───────────────────────────────────────────────
  function view() { if (state.rig) View.render($('view'), state.rig.rig, state.angles); }
  function showFrame(i) {
    if (!state.frames) return;
    const row = state.frames.actual[Math.min(i, state.frames.actual.length - 1)];
    Object.entries(state.frames.axisIndex).forEach(([axis, idx]) => { state.angles[axis] = row[idx]; });
    state.timeIndex = i; $('timeline').value = String(i); $('time-label').textContent = (i * state.frames.frameMs) + ' ms / ' + ((state.frames.actual.length - 1) * state.frames.frameMs) + ' ms';
    view();
    $('jog').querySelectorAll('input[type=range]').forEach((r) => { const a = r.getAttribute('data-axis'); if (Number.isFinite(state.angles[a])) r.value = state.angles[a]; });
  }
  function animateFrames() {
    clearTimeout(state.playTimer);
    const frames = state.frames;
    if (!frames) return;
    let i = 0;
    // The animation belongs to the frames it started with: an arm, a rig change or a new rehearsal
    // replaces state.frames, and a stale timer must stop rather than read the new (or null) set.
    const step = () => { if (state.frames !== frames) return; showFrame(i); i += 1; if (i < frames.actual.length) state.playTimer = setTimeout(step, frames.frameMs); };
    step();
  }
  function stopAnimation() { clearTimeout(state.playTimer); state.playTimer = null; }

  // ── Report, timeline warnings, runs, budget ─────────────────────────────────
  function renderTimelineWarnings(r) {
    const box = $('timeline-warnings');
    if (!box) return;
    const frames = r && Array.isArray(r.warningFrames) ? r.warningFrames : [];
    const total = Math.max(1, (r && Number(r.frames)) || (state.frames && state.frames.actual.length) || 1);
    if (!frames.length) { box.replaceChildren(); box.hidden = true; return; }
    const hasStall = (r.channels || []).some((c) => c.stalled);
    const track = el('div', { class: 'warn-track', 'aria-label': 'Dynamics warning frames' });
    const step = Math.max(1, Math.ceil(frames.length / 80));
    for (let k = 0; k < frames.length; k += step) {
      const f = frames[k];
      const pct = Math.min(99, Math.max(0, (f / Math.max(1, total - 1)) * 100));
      track.appendChild(el('button', { type: 'button', class: 'warn-tick' + (hasStall ? ' stall' : ''), style: 'left:' + pct.toFixed(1) + '%', title: 'Frame ' + f, 'aria-label': 'Jump to warning frame ' + f, onclick: () => { stopAnimation(); showFrame(f); } }));
    }
    const label = el('div', { class: 'row small' }, [
      el('span', { class: 'badge ' + (hasStall ? 'danger' : 'warn'), text: hasStall ? 'STALL WARNING' : 'LAG WARNING' }),
      el('span', { class: 'muted', text: frames.length + ' of ' + total + ' frames torque- or speed-limited' }),
    ]);
    box.replaceChildren(track, label);
    box.hidden = false;
  }
  function renderReport() {
    const r = state.report; const v = $('verdict'); const body = $('report-channels').querySelector('tbody'); body.replaceChildren();
    renderTimelineWarnings(r);
    const comp = $('electrical-companion');
    if (!r) { v.textContent = 'No rehearsal yet.'; v.className = 'verdict muted'; $('power').textContent = ''; if (comp) comp.textContent = ''; return; }
    v.className = 'verdict ' + (r.verdict.ok ? 'ok' : 'bad');
    v.replaceChildren(el('div', { text: r.verdict.summary }), ...(r.verdict.reasons || []).map((x) => el('div', { class: 'small', text: '• ' + x })));
    (r.channels || []).forEach((c) => {
      const stateBadge = c.stalled ? el('span', { class: 'badge danger', text: 'STALL' }) : (c.maxLagDeg > 5 ? el('span', { class: 'badge warn', text: 'lag' }) : el('span', { class: 'badge ok', text: 'ok' }));
      const cells = [c.id, String(c.demandDegPerS), String(c.maxDegPerS), fmt(c.maxLagDeg, 2), String(c.saturatedFrames), c.settled ? 'yes (' + c.settleMs + ' ms)' : 'no', String(c.travelDeg), c.peakTorqueKgCm ? fmt(c.peakTorqueKgCm, 2) : '—', c.stallKgCm ? fmt(c.stallKgCm, 1) : '—'].map((t) => el('td', { text: t }));
      cells.push(el('td', {}, [stateBadge]));
      body.appendChild(el('tr', {}, cells));
    });
    const p = r.power;
    $('power').replaceChildren(el('div', {}, [el('b', { text: 'Supply ' }), document.createTextNode(p.supply.volts + ' V / ' + p.supply.amps + ' A (' + p.supply.source + ') — idle ' + p.idleA + ' A, peak ' + p.peakMovingA + ' A at frame ' + p.peakMovingFrame + ' (' + (p.peakMovingChannels || []).join(', ') + '), all stalled ' + p.stallA + ' A, headroom ' + Math.round(p.headroom * 100) + ' % — '), el('span', { class: 'badge ' + (p.verdict === 'ok' ? 'ok' : p.verdict === 'warn' ? 'warn' : 'danger'), text: p.verdict })]), ...(p.notes || []).map((n) => el('div', { class: 'muted', text: n })));
    if (comp) comp.textContent = r.electricalCompanion ? ('Electrical companion: ' + r.electricalCompanion.package + ' / ' + r.electricalCompanion.part + ' — ' + r.electricalCompanion.note) : '';
  }
  async function refreshRuns() { if (!state.rig) return; state.runs = (await api('/rigs/' + state.rig.rig_id + '/runs')).runs; renderRuns(); }
  function renderRuns() {
    const csv = $('export-runs-csv'), js = $('export-runs-json');
    if (csv && js) {
      const hasRig = Boolean(state.rig && state.rig.rig_id);
      csv.hidden = !hasRig; js.hidden = !hasRig;
      if (hasRig) {
        const base = BASE + '/rigs/' + encodeURIComponent(state.rig.rig_id) + '/runs/export';
        csv.setAttribute('href', base + '?format=csv');
        js.setAttribute('href', base + '?format=json');
      }
    }
    const ul = $('runs'); ul.replaceChildren();
    (state.runs || []).slice(0, 30).forEach((r) => ul.appendChild(el('li', {}, [el('span', { class: 'muted', text: '#' + r.run }), el('span', { class: 'badge ' + (r.kind === 'play' || r.kind === 'look-at' || r.kind === 'jog' ? 'accent' : r.kind === 'arm' ? 'danger' : ''), text: r.kind }), el('span', { text: (r.scenario || '') + (r.frames ? ' · ' + r.frames + ' frames' : '') }), el('span', { class: 'muted', text: r.verdict || '' }), el('span', { class: 'muted', text: new Date(r.created_at).toLocaleTimeString() })])));
    if (!(state.runs || []).length) ul.appendChild(el('li', { class: 'muted', text: 'Nothing logged yet.' }));
  }
  function renderBudget() {
    const p = state.power; const box = $('budget');
    if (!p) { box.textContent = '—'; return; }
    box.replaceChildren(...[['supply', p.supply.volts + ' V / ' + p.supply.amps + ' A ' + p.supply.source], ['idle', p.idleA + ' A'], ['all moving', p.peakMovingA + ' A'], ['all stalled', p.stallA + ' A'], ['verdict', p.verdict]].flatMap(([k, v]) => [el('b', { text: k }), el('span', { text: v })]), ...(p.reasons || []).concat(p.notes || []).flatMap((n) => [el('b', { text: '' }), el('span', { class: 'small', text: n })]));
  }

  // ── Serial-bus `channel-state` telemetry ────────────────────────────────────
  const isSerialBus = () => Boolean(state.rig && state.rig.rig && state.rig.rig.controller && state.rig.rig.controller.board === 'serial-bus');
  async function loadBusState() {
    if (!isSerialBus()) { state.channelState = null; return; }
    try { const res = await api('/rigs/' + state.rig.rig_id + '/channel-state'); state.channelState = res.channelState || null; }
    catch (_) { state.channelState = null; }
  }
  async function recordBusState(readings) {
    if (!isSerialBus() || !Array.isArray(readings) || !readings.length) return;
    try {
      const res = await api('/rigs/' + state.rig.rig_id + '/channel-state', { method: 'POST', json: { readings } });
      state.channelState = res.channelState || null;
      renderBusTelemetry();
    } catch (e) { toast('Bus telemetry ignored: ' + e.message, 'error'); }
  }
  async function pollBusState() {
    if (!isSerialBus() || !linkUp()) return;
    try {
      const ids = state.rig.rig.channels.map((c) => c.channel);
      await state.link.send(Protocol.encodeReadState(ids));
    } catch (e) { toast('Bus poll failed: ' + e.message, 'error'); }
  }
  function renderBusTelemetry() {
    const wrap = $('bus-telemetry-wrap');
    if (!wrap) return;
    const show = isSerialBus();
    wrap.hidden = !show;
    const pollBtn = $('poll-bus');
    if (pollBtn) pollBtn.disabled = !(show && linkUp());
    if (!show) return;
    const status = $('bus-telemetry-status');
    const body = $('bus-telemetry') && $('bus-telemetry').querySelector('tbody');
    if (!body) return;
    body.replaceChildren();
    const cs = state.channelState;
    if (!cs || !Array.isArray(cs.channels) || !cs.channels.length) {
      if (status) status.textContent = 'No bus readback yet — connect controller and press Poll bus state.';
      return;
    }
    if (status) status.textContent = 'channel-state · ' + cs.channels.length + ' bus servo' + (cs.channels.length === 1 ? '' : 's') + ' · ' + new Date(cs.observedAt).toLocaleTimeString();
    cs.channels.forEach((c) => {
      const badge = c.warn ? el('span', { class: 'badge danger', text: c.warn }) : el('span', { class: 'badge ok', text: 'ok' });
      const cells = [String(c.busId), c.axis || c.id, String(c.pos), fmt(c.angleDeg, 1), fmt(c.loadPct, 1), fmt(c.tempC, 1)].map((t) => el('td', { text: t }));
      cells.push(el('td', {}, [badge]));
      body.appendChild(el('tr', {}, cells));
    });
  }

  // ── Controller link and the authority rail ──────────────────────────────────
  const isWifiTransport = () => Boolean(state.rig && state.rig.rig && state.rig.rig.controller && state.rig.rig.controller.transport === 'wifi-tcp');
  const linkUp = () => Boolean(state.link && state.link.isConnected());
  function renderRail() {
    const up = linkUp(); const armed = Boolean(state.rig && state.rig.armed);
    const wifi = isWifiTransport();
    $('armed-pill').textContent = armed ? 'ARMED' : 'disarmed'; $('armed-pill').className = 'badge ' + (armed ? 'danger' : '');
    const st = state.link ? state.link.state : 'disconnected';
    const helloTransport = state.link && state.link.hello && state.link.hello.transport ? ' · ' + state.link.hello.transport : '';
    $('link-pill').textContent = 'controller: ' + (up ? st + (state.link.hello ? ' · ' + state.link.hello.board + '/' + state.link.hello.channels + helloTransport : '') : 'not connected');
    $('link-pill').className = 'badge ' + (st === 'estopped' ? 'danger' : up ? 'ok' : '');
    $('connect').textContent = wifi ? 'Connect (Wi-Fi)' : 'Connect (Web Serial)';
    $('connect').disabled = up; $('disconnect').disabled = !up; $('estop').disabled = !up; $('release').disabled = !(up && st === 'estopped');
    $('arm').disabled = !(up && state.rig && !armed); $('disarm').disabled = !(state.rig && armed);
    if ($('poll-bus')) $('poll-bus').disabled = !(up && isSerialBus());
    $('serial-support').textContent = wifi
      ? (Serial.wifiSupported() ? 'Wi-Fi transport — Connect opens the ws:// or wss:// endpoint of the ESP32 sketch and verifies HELLO transport=wifi-tcp.' : 'WebSocket is unavailable in this browser.')
      : (Serial.supported() ? 'Web Serial available — Connect asks the browser for the USB port of the ESP32 / Arduino.' : 'Web Serial needs a Chromium desktop browser (Chrome, Edge) on HTTPS or localhost; the drawing and the rehearsal still work here.');
    const info = $('link-info'); info.replaceChildren();
    if (state.link) [['state', st], ['transport', (state.link.hello && state.link.hello.transport) || state.link.transport || 'web-serial'], ['hello', state.link.hello ? state.link.hello.name + '/' + state.link.hello.version + ' ' + state.link.hello.board + ' ' + state.link.hello.channels + ' ch' + (state.link.hello.transport ? ' (' + state.link.hello.transport + ')' : '') : '—'], ['sent / ok / err', state.link.counters.sent + ' / ' + state.link.counters.ok + ' / ' + state.link.counters.err], ['last error', state.link.lastError || '—']].forEach(([k, v]) => { info.appendChild(el('b', { text: k })); info.appendChild(el('span', { text: v })); });
    if (state.rig) { $('play').disabled = !(armed && up) || !state.scenarioId; $('jog-hint').textContent = armed && up ? 'armed — sliders move the prop' : 'sliders move the drawing; arm with the controller connected to move the prop'; }
  }
  function ensureLink() {
    const wifi = isWifiTransport();
    const ep = wifi ? ((state.rig.rig.controller.endpoint || ($('controller-endpoint') && $('controller-endpoint').value) || '').trim()) : '';
    const wantTransport = wifi ? 'wifi-tcp' : 'web-serial';
    if (state.link && (state.link.transport || 'web-serial') === wantTransport && (!wifi || state.link.endpoint === ep)) return state.link;
    const callbacks = {
      protocol: Protocol,
      onMessage: (msg) => { renderRail(); if (msg && msg.kind === 'channel-state') void recordBusState(msg.readings); },
      onState: (s) => { renderRail(); if (s === 'disconnected' && state.rig && state.rig.armed) disarm('controller link lost'); },
    };
    state.link = wifi
      ? Serial.createWifiLink(Object.assign({ endpoint: ep, WebSocket: window.WebSocket }, callbacks))
      : Serial.createControllerLink(Object.assign({ serial: navigator.serial }, callbacks));
    return state.link;
  }
  async function connect() { try { await ensureLink().connect(); toast('Controller connected — arm the rig to bring it up', 'ok'); } catch (e) { toast(e.message, 'error'); } renderRail(); }
  async function disconnect() { if (state.rig && state.rig.armed) await disarm('disconnect'); if (state.link) await state.link.disconnect(); renderRail(); }
  async function arm() {
    if (!linkUp()) { toast('Connect the controller first', 'error'); return; }
    if (!confirm('Arm "' + state.rig.title + '"?\n\nThe controller receives hello, every channel\'s pulse clamps and the neutral frame, and Play / look-at / jog will move the prop. Keep hands clear of the mechanism.')) return;
    try {
      const res = await api('/rigs/' + state.rig.rig_id + '/arm', { method: 'POST', json: { confirm: true } });
      await state.link.sendLines(res.lines);
      stopAnimation(); state.rig = res.rig; state.frames = null; state.angles = Object.assign({}, res.rig.current_pose);
      toast('Armed — ' + res.lines.length + ' bring-up lines sent', 'ok');
      await refreshRuns(); renderRigs(); renderEditor();
    } catch (e) { toast('Arm refused: ' + e.message + (e.body && e.body.power && e.body.power.reasons ? ' — ' + e.body.power.reasons[0] : ''), 'error'); }
  }
  async function estop() {
    try { if (linkUp()) await state.link.estop(Protocol.encodeEstop()); } catch (e) { toast('E-STOP line failed: ' + e.message, 'error'); }
    await disarm('e-stop'); toast('E-STOP — outputs off, rig disarmed', 'error');
  }
  async function disarm(reason) {
    if (!state.rig) return;
    try { const res = await api('/rigs/' + state.rig.rig_id + '/disarm', { method: 'POST', json: { reason: reason || 'operator' } }); state.rig = res.rig; if (reason === 'operator' && linkUp()) await state.link.estop(res.lines[0]); }
    catch (e) { toast('Disarm failed: ' + e.message, 'error'); }
    await refreshRuns(); renderRigs(); renderEditor();
  }
  async function release() { try { await state.link.release(Protocol.encodeRelease()); toast('Controller released — arm the rig again to move it', 'ok'); } catch (e) { toast(e.message, 'error'); } renderRail(); }

  // ── Poll for the director's edits ───────────────────────────────────────────
  function startPoll() {
    clearInterval(state.pollTimer);
    state.pollTimer = setInterval(async () => {
      if (!state.rig || (state.link && state.link.state === 'streaming')) return;
      try { const res = await api('/rigs/' + state.rig.rig_id); if (res.rig.updated_at !== state.lastSeen) { adopt(res); renderRigs(); renderEditor(); } }
      catch (e) { if (e.status === 404) await loadRigs(); }
    }, 5000);
  }

  // ── Wire-up ──────────────────────────────────────────────────────────────────
  function wire() {
    if ($('rig-filter-q')) $('rig-filter-q').addEventListener('input', (e) => { state.rigFilterQ = e.target.value; renderRigs(); });
    if ($('rig-filter-board')) $('rig-filter-board').addEventListener('change', (e) => { state.rigFilterBoard = e.target.value; renderRigs(); });
    if ($('rig-filter-sort')) $('rig-filter-sort').addEventListener('change', (e) => { state.rigFilterSort = e.target.value; renderRigs(); });
    $('new-rig').addEventListener('click', async () => { try { const res = await api('/rigs', { method: 'POST', json: { template: $('template-select').value } }); stopAnimation(); state.frames = null; state.report = null; await loadRigs(res.rig.rig_id); toast('Rig created from ' + $('template-select').value, 'ok'); } catch (e) { toast(e.message, 'error'); } });
    $('save-title').addEventListener('click', async () => { try { adopt(await api('/rigs/' + state.rig.rig_id, { method: 'PATCH', json: { title: $('rig-title').value } })); renderRigs(); } catch (e) { toast(e.message, 'error'); } });
    // Delete rig sits in the rig's ⋯ menu, apart from Rename, and confirms in the page (DS-44), not in a native dialog.
    $('delete-rig').addEventListener('click', () => { const m = $('rig-menu'); if (m && m.hidePopover) m.hidePopover(); $('delete-confirm-text').textContent = 'Delete rig "' + state.rig.title + '" and its log?'; $('delete-confirm').hidden = false; $('delete-no').focus(); });
    $('delete-no').addEventListener('click', () => { $('delete-confirm').hidden = true; });
    $('delete-yes').addEventListener('click', async () => { $('delete-confirm').hidden = true; try { await api('/rigs/' + state.rig.rig_id, { method: 'DELETE' }); stopAnimation(); state.rig = null; state.frames = null; state.report = null; await loadRigs(); } catch (e) { toast(e.message, 'error'); } });
    $('save-rig').addEventListener('click', saveRig);
    $('controller-transport').addEventListener('change', () => { if ($('controller-endpoint')) $('controller-endpoint').hidden = $('controller-transport').value !== 'wifi-tcp'; });
    $('capture-pose').addEventListener('click', () => showNameDialog('Capture a pose', capturePose));
    $('jog-neutral').addEventListener('click', () => { axesOf().forEach((a) => { const ch = channelOfAxis(a); state.angles[a] = ch.neutralDeg; }); stopAnimation(); state.frames = null; renderJog(); view(); if (state.rig.armed && linkUp()) rehearseOrPlayNeutral(); });
    $('scenario-select').addEventListener('change', (e) => { state.scenarioId = e.target.value; renderScenarios(); });
    $('new-scenario').addEventListener('click', () => showNameDialog('New scenario', newScenario));
    $('delete-scenario').addEventListener('click', deleteScenario);
    $('save-scenario').addEventListener('click', saveScenario);
    $('talk-from-audio').addEventListener('click', () => $('talk-audio-file').click());
    $('talk-audio-file').addEventListener('change', handleAudioFileChange);
    $('rehearse').addEventListener('click', () => rehearse({ scenario: state.scenarioId }));
    $('play').addEventListener('click', () => play({ scenario: state.scenarioId }));
    $('replay').addEventListener('click', animateFrames);
    $('timeline').addEventListener('input', (e) => { clearTimeout(state.playTimer); showFrame(Number(e.target.value)); });
    $('lookpad').addEventListener('click', (e) => {
      const r = e.currentTarget.getBoundingClientRect();
      const fx = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
      const fy = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
      state.lastLook = { az: Math.round((fx - 0.5) * 120 * 10) / 10, el: Math.round((0.5 - fy) * 60 * 10) / 10 };
      e.currentTarget.querySelector('.mark').style.left = (fx * 100) + '%';
      e.currentTarget.querySelector('.mark').style.top = (fy * 100) + '%';
      lookAt(state.lastLook.az, state.lastLook.el);
    });
    $('lookpad').addEventListener('keydown', (e) => {
      const cur = state.lastLook || { az: 0, el: 0 };
      const delta = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, 5], ArrowDown: [0, -5] }[e.key];
      if (!delta && e.key !== 'Home') return;
      e.preventDefault();
      state.lastLook = e.key === 'Home' ? { az: 0, el: 0 } : { az: Math.max(-60, Math.min(60, cur.az + delta[0])), el: Math.max(-30, Math.min(30, cur.el + delta[1])) };
      lookAt(state.lastLook.az, state.lastLook.el);
    });
    $('scenario-json').addEventListener('input', () => setScenarioError(''));
    if ($('track-toggle')) $('track-toggle').addEventListener('click', toggleCameraTracking);
    $('connect').addEventListener('click', connect);
    $('disconnect').addEventListener('click', disconnect);
    $('arm').addEventListener('click', arm);
    $('disarm').addEventListener('click', () => disarm('operator'));
    if ($('poll-bus')) $('poll-bus').addEventListener('click', pollBusState);
    $('estop').addEventListener('click', estop);
    $('release').addEventListener('click', release);
    window.addEventListener('beforeunload', () => { stopCameraTracking(); if (linkUp() && state.rig && state.rig.armed) { navigator.sendBeacon && navigator.sendBeacon(BASE + '/rigs/' + state.rig.rig_id + '/disarm', new Blob([JSON.stringify({ reason: 'page closed' })], { type: 'application/json' })); } });
  }
  async function rehearseOrPlayNeutral() { const axes = {}; axesOf().forEach((a) => { axes[a] = channelOfAxis(a).neutralDeg; }); await play({ axes, ms: 600 }); }

  /**
   * @description Start the full page: the contract, catalog and rig reads, the wire-up (controller link, authority
   * rail, the disarm beacon on unload) and the poll that adopts the director's edits.
   * @returns {Promise<void>} Settles once the first rig is shown (or the failure is toasted).
   */
  async function main() {
    try { await loadCaps(); wire(); renderRail(); await loadRigs(); wireSpeakHandoff(); startPoll(); }
    catch (e) { toast('The app could not load: ' + e.message, 'error'); }
  }
  // The full page only: under an audience view the shared kit paints instead (see the page's head block), so no read,
  // no wire-up, no controller link and no poll starts here. A page without the kit runs the full page.
  if (!window.AppView || !AppView.active()) main();
})();
