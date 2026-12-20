(function () {
  'use strict';
  const BASE = '/api/drone-relay';
  const $ = (id) => document.getElementById(id);
  const state = { caps: null, plans: [], plan: null, run: null, frame: 0, timer: null, failures: [], legs: [], fleetDraft: null, feasibleFilter: 'all' };

  async function api(path, opts) {
    const init = Object.assign({ credentials: 'same-origin', headers: {} }, opts || {});
    if (init.json !== undefined) { init.body = JSON.stringify(init.json); init.headers['Content-Type'] = 'application/json'; delete init.json; }
    const res = await fetch(BASE + path, init);
    const text = await res.text();
    let body = null;
    try { body = text ? JSON.parse(text) : null; } catch (_) { body = { raw: text }; }
    if (!res.ok) { const err = new Error((body && (body.message || body.error)) || ('HTTP ' + res.status)); err.status = res.status; err.body = body; throw err; }
    return body;
  }
  function el(tag, attrs, children) {
    const node = document.createElement(tag);
    Object.entries(attrs || {}).forEach(([k, v]) => { if (k === 'class') node.className = v; else if (k === 'text') node.textContent = v; else if (k.startsWith('on')) node.addEventListener(k.slice(2), v); else node.setAttribute(k, v); });
    (children || []).forEach((c) => node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c));
    return node;
  }
  /** Advisories in words, not the spec's field names (UX audit 2026-11-06). Pure. */
  function words(text) {
    return String(text).replace(/\bpathLossExponent (\d+(?:\.\d+)?)/g, 'a path-loss exponent of $1').replace(/\bheartbeatS\b/g, 'the heartbeat interval')
      .replace(/\brequiredMarginDb\b/g, 'the design margin').replace(/\bdegradedMarginDb\b/g, 'the degraded margin').replace(/\benduranceS\b/g, 'the endurance')
      .replace(/\breserveS\b/g, 'the reserve').replace(/\bfleetSize\b/g, 'the fleet size').replace(/\btipDataKbps\b/g, 'the tip data rate');
  }
  /** The corridor drawing is cropped to what it holds, so the card is only as tall as its track. */
  function fitMap(svg) {
    try { const b = svg.getBBox(); if (!b || !b.height) return; const top = Math.max(0, Math.floor(b.y - 16)), h = Math.min(300 - top, Math.ceil(b.height + 32)); svg.setAttribute('viewBox', '0 ' + top + ' 1000 ' + Math.max(80, h)); } catch (_) { /* not rendered yet */ }
  }
  function svgEl(tag, attrs) {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    Object.entries(attrs || {}).forEach(([k, v]) => { if (k === 'text') node.textContent = v; else node.setAttribute(k, v); });
    return node;
  }
  function toast(message, kind) {
    const t = $('toast');
    t.textContent = message; t.className = 'toast ' + (kind || 'info'); t.hidden = false;
    clearTimeout(toast.timer); toast.timer = setTimeout(() => { t.hidden = true; }, 5000);
  }
  const fmt = (v, d) => (Number.isFinite(Number(v)) ? Number(v).toFixed(d === undefined ? 1 : d) : '—');
  const fail = (err) => toast(err.body && err.body.field ? `${err.body.field}: ${err.message}` : err.message, 'error');

  // ── Form ────────────────────────────────────────────────────────────────────
  function renderLegs() {
    const box = $('f-legs'); if (!box) return;
    box.replaceChildren();
    state.legs.forEach((leg, i) => {
      const mkNum = (label, key, step, min, max) => el('div', { class: 'field' }, [label, el('input', {
        type: 'number', value: String(leg[key]), step: String(step), ...(min !== undefined ? { min: String(min) } : {}), ...(max !== undefined ? { max: String(max) } : {}),
        'data-leg-idx': String(i), 'data-leg-key': key,
        oninput: (ev) => { state.legs[i][key] = Number(ev.target.value); },
      })]);
      box.appendChild(el('div', { class: 'row' }, [
        mkNum(`L${i + 1} X (m)`, 'x', 50),
        mkNum(`L${i + 1} Y (m)`, 'y', 50),
        mkNum(`L${i + 1} n`, 'exponent', 0.1, 1.8, 4),
        el('button', { type: 'button', class: 'link danger', text: 'remove', onclick: () => { state.legs.splice(i, 1); renderLegs(); } }),
      ]));
    });
  }
  function addLegRow() {
    const prev = state.legs.length ? state.legs[state.legs.length - 1] : { x: 0, y: 0, exponent: Number($('f-exponent').value) || 2.2 };
    state.legs.push({ x: prev.x + 500, y: prev.y, exponent: prev.exponent });
    renderLegs();
  }
  function applyCorridorPayload(rawCorridor, rawLegExponents, rawTitle) {
    if (!rawCorridor || String(rawCorridor).length > 2000) return false;
    try {
      const pts = typeof rawCorridor === 'string' ? JSON.parse(rawCorridor) : rawCorridor;
      if (!Array.isArray(pts) || pts.length < 2) return false;
      const exps = rawLegExponents ? (typeof rawLegExponents === 'string' ? JSON.parse(rawLegExponents) : rawLegExponents) : [];
      const defExp = Number($('f-exponent').value) || 2.2;
      state.legs = pts.slice(1).map((p, i) => ({
        x: Array.isArray(p) ? Number(p[0]) : Number(p.x),
        y: Array.isArray(p) ? Number(p[1]) : Number(p.y),
        exponent: Array.isArray(exps) && Number.isFinite(Number(exps[i])) ? Number(exps[i]) : defExp,
      })).filter((l) => Number.isFinite(l.x) && Number.isFinite(l.y));
      if (!state.legs.length) return false;
      if (rawTitle) $('f-title').value = String(rawTitle).slice(0, 120);
      $('corridor-legs-box').open = true;
      renderLegs();
      return true;
    } catch (_) { return false; }
  }
  function applyCorridorQuery() {
    if (typeof window === 'undefined' || !window.location || !window.location.search) return false;
    const q = new URLSearchParams(window.location.search);
    return applyCorridorPayload(q.get('corridor'), q.get('legExponents'), q.get('title'));
  }
  function onCorridorHandoff(event) {
    if (typeof window === 'undefined' || window.parent === window || event.source !== window.parent || event.origin !== window.location.origin) return;
    const m = event.data;
    if (!m || m.type !== 'oshal:app-context' || m.targetApp !== 'drone-relay' || m.action !== 'plan-corridor' ||
        m.contextType !== 'relay-corridor' || m.version !== 1 || !Number.isFinite(m.expiresAt) ||
        m.expiresAt < Date.now() || m.expiresAt > Date.now() + 120000 || !m.context) return;
    if (applyCorridorPayload(m.context.corridor, m.context.legExponents, m.context.title)) {
      previewPlan().catch(fail);
      toast('Loaded corridor from ' + String(m.sourceApp || 'Drone Ops').slice(0, 48) + '.', 'ok');
    }
  }
  function specFromForm() {
    const length = Number($('f-length').value) || 1000;
    const hasLegs = state.legs.length > 0;
    const path = hasLegs ? [{ x: 0, y: 0, z: 0 }].concat(state.legs.map((l) => ({ x: Number(l.x) || 0, y: Number(l.y) || 0, z: 0 }))) : [{ x: 0, y: 0, z: 0 }, { x: length, y: 0, z: 0 }];
    const radiosEl = $('f-radios');
    const radiosPerRelay = radiosEl && Number(radiosEl.value) === 2 ? 2 : 1;
    return {
      title: $('f-title').value, transport: $('f-transport').value, path,
      ...(hasLegs ? { legExponents: state.legs.map((l) => Number(l.exponent)) } : {}),
      ...(radiosPerRelay === 2 ? { radiosPerRelay: 2 } : {}),
      spacingFactor: Number($('f-spacing').value), requiredMarginDb: Number($('f-margin').value), degradedMarginDb: Number($('f-degraded').value),
      fleetSize: Number($('f-fleet').value), tipDataKbps: Number($('f-kbps').value), enduranceS: Number($('f-endurance').value), reserveS: Number($('f-reserve').value),
      pathLossExponent: Number($('f-exponent').value), gapPolicy: $('f-policy').value,
      posture: $('f-posture').value, perchDrawFraction: Number($('f-perch').value), controlChannel: $('f-control').value, heartbeatS: Number($('f-heartbeat').value),
      courierMB: Number($('f-courier').value), courierTransport: $('f-courier-transport').value,
    };
  }
  function fillForm(spec) {
    if (!spec) return;
    $('f-title').value = spec.title || '';
    $('f-transport').value = spec.transport;
    if ($('f-radios')) $('f-radios').value = String(spec.radiosPerRelay === 2 ? 2 : 1);
    const last = spec.path[spec.path.length - 1];
    $('f-length').value = Math.round(Math.hypot(last.x, last.y));
    state.legs = Array.isArray(spec.legExponents) && spec.path.length > 1
      ? spec.path.slice(1).map((p, i) => ({ x: p.x, y: p.y, exponent: spec.legExponents[i] ?? spec.pathLossExponent }))
      : [];
    renderLegs();
    $('f-spacing').value = spec.spacingFactor; $('f-margin').value = spec.requiredMarginDb; $('f-degraded').value = spec.degradedMarginDb;
    $('f-fleet').value = spec.fleetSize; $('f-kbps').value = spec.tipDataKbps; $('f-endurance').value = spec.enduranceS; $('f-reserve').value = spec.reserveS;
    $('f-exponent').value = spec.pathLossExponent; $('f-policy').value = spec.gapPolicy;
    $('f-posture').value = spec.posture; $('f-perch').value = spec.perchDrawFraction; $('f-control').value = spec.controlChannel; $('f-heartbeat').value = spec.heartbeatS;
    $('f-courier').value = spec.courierMB; $('f-courier-transport').value = spec.courierTransport;
  }

  // ── Plans ───────────────────────────────────────────────────────────────────
  function planShape(p) {
    if (p && p.plan && p.plan.lattice) return 'lattice';
    if (p && p.plan && p.plan.tree) return 'tree';
    return 'corridor';
  }
  function syncPlanExportLinks() {
    const topo = ($('plans-topology-filter').value || 'all').trim();
    const feas = state.feasibleFilter || 'all';
    const q = ($('plans-search').value || '').trim();
    const parts = [];
    if (topo && topo !== 'all') parts.push('topology=' + encodeURIComponent(topo));
    if (feas && feas !== 'all') parts.push('feasible=' + encodeURIComponent(feas));
    if (q) parts.push('q=' + encodeURIComponent(q));
    const qs = parts.length ? '?' + parts.join('&') : '';
    $('plans-export-csv').href = BASE + '/plans/export.csv' + qs;
    $('plans-export-json').href = BASE + '/plans/export.json' + qs;
    if ($('plans-export-md')) $('plans-export-md').href = BASE + '/plans/export.md' + qs;
    return { topo, feas, q };
  }
  function renderFeasibilityChips(feasibleCount) {
    const host = $('plans-feasibility-chips');
    if (!host) return;
    if (!state.plans.length) { host.hidden = true; host.replaceChildren(); return; }
    host.hidden = false;
    const infeasibleCount = state.plans.length - feasibleCount;
    const items = [
      { value: 'all', label: `All (${state.plans.length})` },
      { value: 'yes', label: `Feasible (${feasibleCount})` },
      { value: 'no', label: `Infeasible (${infeasibleCount})` },
    ];
    host.replaceChildren(...items.map((item) => el('button', {
      type: 'button',
      class: 'plans-chip',
      'data-plan-feasible': item.value,
      'aria-pressed': String(state.feasibleFilter === item.value),
      text: item.label,
      onclick: () => { state.feasibleFilter = item.value; renderPlanList(); },
    })));
  }
  function renderPlanList() {
    const { topo, feas, q } = syncPlanExportLinks();
    const needle = q.toLowerCase();
    const visible = state.plans.filter((p) => {
      const shape = planShape(p);
      if (topo !== 'all' && shape !== topo) return false;
      const isFeas = Boolean(p && p.plan && p.plan.feasible);
      if (feas === 'yes' && !isFeas) return false;
      if (feas === 'no' && isFeas) return false;
      if (!needle) return true;
      const verdict = p.last_metrics && p.last_metrics.verdict ? p.last_metrics.verdict : '';
      const transport = p.spec && p.spec.transport ? p.spec.transport : '';
      return `${p.plan_id || ''} ${p.title || ''} ${shape} ${transport} ${verdict}`.toLowerCase().includes(needle);
    });
    const feasible = state.plans.filter((p) => p && p.plan && p.plan.feasible).length;
    renderFeasibilityChips(feasible);
    $('plans-filter-summary').textContent = state.plans.length
      ? `${visible.length}/${state.plans.length} shown · ${feasible} feasible`
      : '0 saved';
    const list = $('plan-list');
    list.replaceChildren();
    if (!visible.length) {
      list.appendChild(el('p', { class: 'muted small', text: state.plans.length ? 'No chains match filter.' : 'No chains yet.' }));
      return;
    }
    visible.forEach((p) => {
      const verdict = p.last_metrics ? p.last_metrics.verdict : (p.plan.feasible ? 'sized' : 'infeasible');
      const tone = !p.plan.feasible || verdict === 'lost' ? 'bad' : verdict === 'held' || verdict === 'restored' ? 'ok' : verdict === 'degraded' ? 'warn' : '';
      const open = state.plan && state.plan.plan_id === p.plan_id;
      const item = el('button', { class: 'plan-item' + (open ? ' active' : ''), onclick: () => openPlan(p.plan_id) }, [
        el('span', { class: 'plan-title', text: p.title }), el('span', { class: 'badge ' + tone, text: verdict }),
      ]);
      // The open chain's row carries its menu (Delete), never a small loose button.
      const row = el('div', { class: 'plan-row' }, [item]);
      if (open) row.appendChild(el('button', { class: 'ghost plan-more', type: 'button', 'aria-label': 'More for ' + p.title, title: 'More', onclick: askDelete, text: '⋯' }));
      list.appendChild(row);
    });
  }
  async function loadPlans() {
    state.plans = (await api('/plans')).plans;
    renderPlanList();
  }
  async function openPlan(planId) {
    const { plan } = await api('/plans/' + planId);
    state.plan = plan; state.run = plan.last_sim || null; state.failures = [];
    fillForm(plan.spec);
    $('form-title').textContent = 'Edit chain'; $('save-plan').textContent = 'Update'; $('delete-confirm').hidden = true;
    renderPlan(plan.spec, plan.plan, plan.roster);
    renderRun();
    await loadPlans();
  }
  function newPlan() {
    state.plan = null; state.run = null; state.failures = [];
    $('form-title').textContent = 'New chain'; $('save-plan').textContent = 'Save'; $('delete-confirm').hidden = true;
    $('plan-panel').hidden = true; $('empty-panel').hidden = false;
    loadPlans();
  }
  async function savePlan() {
    try {
      const spec = specFromForm();
      if (state.plan) { const { plan } = await api('/plans/' + state.plan.plan_id, { method: 'PATCH', json: spec }); state.plan = plan; state.run = null; toast('Chain updated; the last run was cleared.', 'ok'); }
      else { const { plan } = await api('/plans', { method: 'POST', json: spec }); state.plan = plan; state.run = null; toast('Chain saved.', 'ok'); $('form-title').textContent = 'Edit chain'; $('save-plan').textContent = 'Update'; }
      renderPlan(state.plan.spec, state.plan.plan, state.plan.roster); renderRun(); await loadPlans();
    } catch (err) { fail(err); }
  }
  async function previewPlan() {
    try { const { spec, sized } = await api('/plan-preview', { method: 'POST', json: specFromForm() }); state.run = null; renderPlan(spec, sized, null, true); renderRun(); } catch (err) { fail(err); }
  }
  /** Delete asks in the page (UX audit 2026-11-06: no native dialog); the row menu opens this confirm. */
  function askDelete() {
    if (!state.plan) return;
    $('delete-confirm-text').textContent = 'Delete "' + state.plan.title + '"? Its saved runs go with it.';
    $('delete-confirm').hidden = false; $('delete-plan').focus();
  }
  async function deletePlan() {
    if (!state.plan) return;
    $('delete-confirm').hidden = true;
    try { await api('/plans/' + state.plan.plan_id, { method: 'DELETE' }); newPlan(); } catch (err) { fail(err); }
  }

  // ── Plan rendering ──────────────────────────────────────────────────────────
  function renderPlan(spec, plan, roster, preview) {
    $('empty-panel').hidden = true; $('plan-panel').hidden = false;
    $('plan-heading').textContent = (preview ? 'Preview — ' : '') + (spec.title || 'Chain');
    const facts = $('plan-facts'); facts.replaceChildren();
    const add = (k, v) => { facts.appendChild(el('dt', { text: k })); facts.appendChild(el('dd', { text: v })); };
    add('Transport', plan.transport.name);
    add('Ranges', `design ${plan.designRangeM} m · degraded ${plan.degradedRangeM} m · edge ${plan.hardRangeM} m`);
    add('Corridor', `${fmt(plan.pathLengthM, 0)} m in ${plan.hops} hops of ${fmt(plan.hopM, 0)} m`);
    if (plan.legs && plan.legs.length) add('Legs', plan.legs.map((l) => `L${l.index} ${fmt(l.lengthM, 0)} m @ n=${fmt(l.pathLossExponent, 1)} (${l.designRangeM} m)`).join(' · '));
    add('Relays', `${plan.relaysNeeded} needed · ${Math.max(0, plan.sparesAvailable)} spare${plan.sparesAvailable === 1 ? '' : 's'}`);
    add('Margin at the hop', `${fmt(plan.perHopMarginDb)} dB (design ${spec.requiredMarginDb} dB)`);
    add('Throughput', plan.dualRadio
      ? `${fmt(plan.endToEndKbps)} kbps end to end (2 radios/relay, modeled ${plan.dualRadio.gainRatio}× single-radio ${fmt(plan.dualRadio.singleRadioKbps)} kbps; unmeasured) for ${spec.tipDataKbps} kbps · ${plan.endToEndLatencyMs} ms`
      : `${fmt(plan.endToEndKbps)} kbps end to end for ${spec.tipDataKbps} kbps · ${plan.endToEndLatencyMs} ms`);
    add('On station', `${plan.onStationS} s for the farthest relay (endurance ${spec.enduranceS} s)`);
    add('Rotation', `about ${plan.sustainFleet} relays hold every slot continuously; the fleet has ${spec.fleetSize}`);
    add('Gap policy', spec.gapPolicy);
    add('Posture', spec.posture === 'perch' ? `perch (${fmt(spec.perchDrawFraction * 100)} % of hover draw) · antenna ≥ ${fmt(plan.perchAntennaHeightM)} m at every perch` : 'hover');
    add('Control plane', plan.control ? `${plan.control.transport} direct: ${plan.control.reachesTipDirect ? 'reaches the tip' : `reaches ${plan.control.directRangeM} m only`} · ${fmt(plan.control.dutyPct)} % of the air for ${plan.control.nodesOnAir} nodes every ${spec.heartbeatS} s` : 'in band (through the chain)');
    if (plan.lattice) add('Lattice', `${fmt(plan.lattice.areaM2, 0)} m² on a ${fmt(plan.lattice.spacingM, 0)} m grid · ${plan.lattice.slots} slots${plan.lattice.feederSlots ? ` (${plan.lattice.feederSlots} feeders)` : ''} · every point within ${fmt(plan.lattice.coverM, 0)} m of a slot · ${plan.lattice.maxDepth} hops deep · a ${fmt(plan.lattice.surveyM, 0)} m sweep`);
    if (plan.tree) add('Tree', `trunk ${fmt(plan.tree.forkS, 0)} m to the fork in ${plan.tree.trunkHops} hops · ` + plan.tree.branches.map((b) => `branch ${b.index}: ${fmt(b.lengthM, 0)} m in ${b.hops} hops`).join(' · '));
    add('Courier', plan.courier ? `${plan.courier.payloadMB} MB per trip over ${plan.courier.transport}: ${plan.courier.tripS} s a trip ≈ ${fmt(plan.courier.equivalentKbps)} kbps${plan.courier.feasible ? '' : ' · NOT feasible on this battery'}` : 'none');
    const notes = $('plan-notes'); notes.replaceChildren();
    notes.appendChild(el('li', { class: plan.feasible ? '' : 'bad', text: plan.feasible ? 'Feasible.' : 'Not feasible.' }));
    plan.reasons.forEach((r) => notes.appendChild(el('li', { class: 'bad', text: words(r) })));
    plan.warnings.forEach((w) => notes.appendChild(el('li', { class: 'warn', text: words(w) })));
    $('open-design').disabled = !!preview; $('trace-cmd').disabled = !!preview; $('draft-drone-ops').disabled = !!preview || !plan.feasible; $('run-sim').disabled = !!preview || !plan.feasible;
    state.fleetDraft = null; $('fleet-draft-panel').hidden = true; $('fd-send').disabled = true; $('fd-handoff-status').replaceChildren();
    $('run-why').textContent = preview ? 'Save the chain to run a scenario.' : !plan.feasible ? 'Needs a feasible chain: add relays or endurance.' : '';
    const drones = $('s-drone'); drones.replaceChildren();
    (roster || []).filter((id) => !/^tip\d*$/.test(id)).forEach((id) => drones.appendChild(el('option', { value: id, text: id })));
    renderFailures();
    state.viewPlan = plan; state.viewSpec = spec;
    drawMap(null);
    $('c-distance').value = Math.round(plan.hopM); compareTransports();
  }
  function renderFailures() {
    const list = $('s-events'); list.replaceChildren();
    state.failures.forEach((f, i) => list.appendChild(el('li', {}, [`${f.drone} fails at ${f.atS} s `, el('button', { class: 'link danger', text: 'remove', onclick: () => { state.failures.splice(i, 1); renderFailures(); } })])));
  }

  // ── Map ─────────────────────────────────────────────────────────────────────
  /** Lane 0 is the corridor (a tree's trunk); lane i is the trunk continued along branch i. */
  function laneList(spec) {
    return [spec.path].concat((spec.branches || []).map((b) => spec.path.concat(b)));
  }
  function projector(spec) {
    const pts = spec.area ? [{ x: 0, y: 0 }].concat(spec.area) : [].concat(...laneList(spec)); const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const spanX = Math.max(1, maxX - minX), spanY = Math.max(1, maxY - minY);
    const scale = Math.min(920 / spanX, 220 / spanY, 920);
    return (p) => ({ x: 40 + (p.x - minX) * scale, y: 260 - (p.y - minY) * scale - (spanY < 1 ? 110 : 0) });
  }
  function pointAt(pts, s) {
    if (s <= 0) return pts[0];
    let remaining = s;
    for (let i = 1; i < pts.length; i += 1) {
      const a = pts[i - 1], b = pts[i], leg = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
      if (remaining <= leg) { const f = leg ? remaining / leg : 0; return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, z: 0 }; }
      remaining -= leg;
    }
    return pts[pts.length - 1];
  }
  function drawMap(frame) {
    const spec = state.viewSpec, plan = state.viewPlan; if (!spec || !plan) return;
    const svg = $('map'); svg.replaceChildren(); svg.setAttribute('viewBox', '0 0 1000 300');
    queueMicrotask(() => fitMap(svg)); // after every path below, the plan's slots alone or a run frame
    const proj = projector(spec);
    const lanes = spec.area ? [spec.area.concat([spec.area[0]])] : laneList(spec);
    lanes.forEach((lane) => {
      const corridor = lane.map((p, i) => `${i ? 'L' : 'M'}${proj(p).x.toFixed(1)},${proj(p).y.toFixed(1)}`).join(' ');
      svg.appendChild(svgEl('path', { d: corridor, fill: 'none', stroke: 'var(--dr-line)', 'stroke-width': 2, 'stroke-dasharray': '6 4' }));
    });
    const base = proj(spec.path[0]);
    svg.appendChild(svgEl('rect', { x: base.x - 7, y: base.y - 7, width: 14, height: 14, fill: 'var(--dr-text)' }));
    svg.appendChild(svgEl('text', { x: base.x, y: base.y + 24, 'text-anchor': 'middle', fill: 'var(--dr-muted)', 'font-size': 11, text: 'base' }));
    const tips = plan.tree ? plan.tree.branches.map((b) => b.tip) : [plan.tip];
    plan.slots.concat(tips).forEach((slot) => {
      const p = proj(slot.pt);
      svg.appendChild(svgEl('circle', { cx: p.x, cy: p.y, r: 7, fill: 'none', stroke: 'var(--dr-muted)', 'stroke-dasharray': '3 2' }));
      svg.appendChild(svgEl('text', { x: p.x, y: p.y - 12, 'text-anchor': 'middle', fill: 'var(--dr-muted)', 'font-size': 10, text: `${Math.round(slot.s)} m` }));
    });
    if (!frame) return;
    const pos = {}; frame.drones.forEach((d) => { pos[d.id] = proj(d.x !== undefined ? d : pointAt(lanes[d.lane || 0], d.s)); });
    frame.hops.forEach((h) => {
      const a = h.from === 'base' ? base : pos[h.from], b = pos[h.to]; if (!a || !b) return;
      const colour = !h.ok ? 'var(--dr-danger)' : h.marginDb < spec.requiredMarginDb ? 'var(--dr-warn)' : 'var(--dr-ok)';
      svg.appendChild(svgEl('line', { x1: a.x, y1: a.y, x2: b.x, y2: b.y, stroke: colour, 'stroke-width': 2 }));
      svg.appendChild(svgEl('text', { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 - 6, 'text-anchor': 'middle', fill: colour, 'font-size': 10, text: `${Math.round(h.distanceM)} m · ${fmt(h.marginDb, 0)} dB` }));
    });
    frame.drones.forEach((d) => {
      if (d.state === 'base' || d.state === 'landed') return;
      const p = pos[d.id];
      const colour = d.state === 'failed' || d.state === 'returning' ? 'var(--dr-muted)' : d.reachable ? 'var(--dr-accent)' : 'var(--dr-danger)';
      const yOff = d.state === 'returning' ? -14 : 0;
      svg.appendChild(svgEl('circle', { cx: p.x, cy: p.y + yOff, r: d.role === 'tip' ? 8 : 6, fill: d.state === 'failed' ? 'none' : colour, stroke: colour, 'stroke-width': 2 }));
      svg.appendChild(svgEl('text', { x: p.x, y: p.y + yOff + 22, 'text-anchor': 'middle', fill: colour, 'font-size': 11, text: d.id }));
    });
  }

  // ── Runs ────────────────────────────────────────────────────────────────────
  function lossModelFromForm() {
    if (!$('s-loss-enabled').checked) return undefined;
    return {
      kind: 'logistic',
      widthDb: Number($('s-loss-width').value),
      midpointDb: Number($('s-loss-midpoint').value),
      seed: Math.round(Number($('s-loss-seed').value)),
    };
  }
  async function runSim() {
    if (!state.plan) return;
    const lossModel = lossModelFromForm();
    const scenario = { durationS: Number($('s-duration').value), startDeployed: $('s-deployed').checked, events: state.failures.map((f) => ({ atS: f.atS, kind: 'fail', drone: f.drone })), ...(lossModel ? { lossModel } : {}) };
    $('run-note').textContent = 'running…';
    try { const { run } = await api('/plans/' + state.plan.plan_id + '/simulate', { method: 'POST', json: scenario }); state.run = run; renderRun(); toast(`Run finished: ${run.metrics.verdict}.`, run.metrics.verdict === 'lost' ? 'error' : 'ok'); await loadPlans(); }
    catch (err) { fail(err); }
    $('run-note').textContent = '';
  }
  function renderRun() {
    stopPlay();
    const run = state.run;
    $('result-panel').hidden = !run; $('scrub').max = run ? run.frames.length - 1 : 0; $('scrub').value = 0; state.frame = 0;
    if (!run) { $('frame-note').textContent = 'slots of the plan — run a scenario to see the drones'; $('clock').textContent = ''; drawMap(null); return; }
    const m = run.metrics;
    $('verdict').textContent = m.verdict;
    const dl = $('metrics'); dl.replaceChildren();
    const add = (k, v) => { dl.appendChild(el('dt', { text: k })); dl.appendChild(el('dd', { text: v })); };
    add('Tip reachable', `${fmt(m.tipReachableS, 0)} s of ${fmt(m.durationS, 0)} s`);
    add('Outage', `${fmt(m.tipOutageS)} s in ${m.outages.length} outage${m.outages.length === 1 ? '' : 's'}`);
    add('Gap detected at', m.gapDetectedAtS.map((t) => fmt(t, 0) + ' s').join(', ') || '—');
    add('Reconnected at', m.reconnectedAtS.map((t) => fmt(t, 0) + ' s').join(', ') || '—');
    add('Restored at', m.restoredAtS.map((t) => fmt(t, 0) + ' s').join(', ') || '—');
    add('Worst hop margin', m.minHopMarginDb === null ? '—' : `${fmt(m.minHopMarginDb)} dB`);
    add('Spares · swaps · forced', `${m.sparesLaunched} · ${m.swaps} · ${m.forcedReturns}`);
    if (m.branches) add('Every tip', m.branches.map((b) => `${b.tip}: out ${fmt(b.outageS)} s${b.reconnectedAtS.length ? ', back at ' + b.reconnectedAtS.map((t) => fmt(t, 0) + ' s').join(', ') : ''}`).join(' · '));
    if (m.loss) add('Frame loss', `logistic (${fmt(m.loss.model.widthDb)} dB width · ${fmt(m.loss.model.midpointDb)} dB mid · seed ${m.loss.model.seed}): ${m.loss.framesAttempted - m.loss.framesDropped}/${m.loss.framesAttempted} delivered (${fmt(m.loss.deliveryRate * 100)} %) · ${m.loss.stalenessBeforeFailure} stale before failure`);
    add('Store and forward', `longest outage ${fmt(m.longestOutageS)} s → ${fmt(m.tipBufferKB)} KB buffered, drained ${m.drainS === null ? 'never (no spare capacity)' : 'in ' + fmt(m.drainS) + ' s'}`);
    const events = $('events'); events.replaceChildren();
    run.events.forEach((ev) => events.appendChild(el('div', { text: `${fmt(ev.atS, 1)} s  ${ev.kind}  ${ev.text}` })));
    showFrame(0);
  }
  function showFrame(i) {
    const run = state.run; if (!run) return;
    state.frame = Math.max(0, Math.min(run.frames.length - 1, i));
    const f = run.frames[state.frame];
    $('scrub').value = state.frame;
    $('clock').textContent = `t = ${fmt(f.atS, 0)} s · ` + (f.tipTargets ? `tip targets ${f.tipTargets.map((t) => fmt(t, 0)).join(' / ')} m` : `tip target ${fmt(f.tipTargetS, 0)} m`);
    $('frame-note').textContent = 'run frame';
    drawMap(f);
  }
  function stopPlay() { if (state.timer) { clearInterval(state.timer); state.timer = null; } $('play').textContent = 'Play'; }
  function togglePlay() {
    if (state.timer) { stopPlay(); return; }
    if (!state.run) return;
    $('play').textContent = 'Pause';
    state.timer = setInterval(() => { if (state.frame >= state.run.frames.length - 1) { stopPlay(); return; } showFrame(state.frame + 1); }, 80);
  }

  // ── Fleet-mission draft for Drone Ops (B6, draft only — never executes) ─────
  function parseDroneMap(text) {
    const raw = String(text || '').trim();
    if (!raw) return undefined;
    const out = {};
    raw.split(',').forEach((pair) => {
      const idx = pair.indexOf('=');
      if (idx > 0) { const k = pair.slice(0, idx).trim(), v = pair.slice(idx + 1).trim(); if (k && v) out[k] = v; }
    });
    return Object.keys(out).length ? out : undefined;
  }
  function compactFleetDraft(draft) {
    const full = JSON.stringify(draft);
    if (full.length <= 2000) return full;
    const slim = {
      name: String(draft.name || '').slice(0, 60),
      assignments: draft.assignments.map((a) => ({
        droneId: a.droneId,
        plan: { name: a.droneId, waypoints: a.plan.waypoints, speedMps: a.plan.speedMps, rtlAfterMission: a.plan.rtlAfterMission },
      })),
    };
    return JSON.stringify(slim);
  }
  function renderFleetDraftStatus(message, includeLink) {
    const box = $('fd-handoff-status');
    box.replaceChildren();
    box.appendChild(el('span', { text: message }));
    if (includeLink) {
      box.appendChild(document.createTextNode(' '));
      box.appendChild(el('a', { class: 'btn-link', href: '/cockpit/?app=drone', target: '_top', text: 'Open Drone Ops in cockpit' }));
    }
  }
  async function buildFleetDraft() {
    if (!state.plan) return;
    const lat = Number($('fd-lat').value), lon = Number($('fd-lon').value);
    const drones = parseDroneMap($('fd-drones').value);
    try {
      const out = await api('/plans/' + state.plan.plan_id + '/fleet-mission', {
        method: 'POST', json: { home: { lat, lon }, ...(drones ? { drones } : {}) },
      });
      state.fleetDraft = out;
      $('fd-summary').textContent = `${out.draft.name} · ${out.draft.assignments.length} assignments · common hold ${out.formationHoldS} s · draft only (executes: false)`;
      const body = $('fd-body'); body.replaceChildren();
      out.draft.assignments.forEach((a) => {
        const wp = a.plan.waypoints[0];
        body.appendChild(el('tr', { class: 'ok' }, [
          el('td', { text: a.droneId }),
          el('td', { class: 'num', text: fmt(wp.lat, 5) }),
          el('td', { class: 'num', text: fmt(wp.lon, 5) }),
          el('td', { class: 'num', text: fmt(wp.alt, 1) }),
          el('td', { class: 'num', text: wp.holdSeconds !== undefined ? String(wp.holdSeconds) : '0' }),
        ]));
      });
      $('fd-table').hidden = false;
      const notes = $('fd-notes'); notes.replaceChildren();
      (out.notes || []).forEach((n) => notes.appendChild(el('li', { text: n })));
      $('fd-send').disabled = false;
      $('fd-handoff-status').replaceChildren();
    } catch (err) {
      state.fleetDraft = null; $('fd-send').disabled = true; $('fd-table').hidden = true;
      fail(err);
    }
  }
  function sendFleetDraftToDroneOps() {
    if (!state.fleetDraft) return;
    const draftJson = compactFleetDraft(state.fleetDraft.draft);
    if (draftJson.length > 2000) { toast('Formation draft exceeds the 2000-byte cockpit handoff cap.', 'error'); return; }
    const title = String(state.fleetDraft.draft.name || 'Relay formation').slice(0, 120);
    if (typeof window !== 'undefined' && window.parent && window.parent !== window) {
      const requestId = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : ('fd-' + Date.now());
      const finish = (err) => {
        clearTimeout(timer);
        window.removeEventListener('message', onReply);
        if (err) renderFleetDraftStatus('Could not open Drone Ops: ' + err, true);
        else renderFleetDraftStatus('Draft handed to Drone Ops for review (does not fly until approved there).', false);
      };
      const onReply = (ev) => {
        if (ev.source !== window.parent || ev.origin !== window.location.origin) return;
        const m = ev.data;
        if (!m || m.type !== 'oshal:app-context-result' || m.requestId !== requestId) return;
        finish(m.ok ? '' : String(m.error || 'Drone Ops is unavailable.'));
      };
      const timer = setTimeout(() => finish('The cockpit did not answer in time.'), 12000);
      window.addEventListener('message', onReply);
      renderFleetDraftStatus('Sending formation draft to Drone Ops…', false);
      window.parent.postMessage({ type: 'oshal:request-app-context', requestId, app: 'drone-relay', offer: 'send-fleet-draft', context: { title, draft: draftJson } }, window.location.origin);
      return;
    }
    renderFleetDraftStatus('Draft ready (' + state.fleetDraft.draft.assignments.length + ' drones). Open inside the cockpit to transfer directly into Drone Ops.', true);
  }

  // ── Trace and compare ───────────────────────────────────────────────────────
  async function traceCommand() {
    if (!state.plan) return;
    try {
      const dst = (state.plan.roster || []).find((id) => /^tip\d*$/.test(id)) || 'tip';
      const out = await api('/plans/' + state.plan.plan_id + '/trace', { method: 'POST', json: { dst, kind: 'command' } });
      const body = $('trace-body'); body.replaceChildren();
      out.trace.forEach((t) => body.appendChild(el('tr', { class: t.action === 'drop' ? 'bad' : 'ok' }, [el('td', { text: t.node }), el('td', { class: 'num', text: String(t.hop) }), el('td', { class: 'num', text: String(t.ttl) }), el('td', { text: t.action + (t.to ? ' → ' + t.to : '') + (t.reason ? ' (' + t.reason + ')' : '') })])));
      $('trace-note').textContent = `route ${out.envelope.route.join(' → ')} · reply ${out.replyRoute.join(' → ')} · MAC ${out.verifiedAtDestination ? 'verified at the destination' : 'NOT verified'} · ${out.keyNote}`;
      $('trace-panel').hidden = false;
    } catch (err) { fail(err); }
  }
  async function compareTransports() {
    try {
      const spec = state.viewSpec || specFromForm();
      const out = await api(`/transports?distanceM=${encodeURIComponent($('c-distance').value)}&requiredMarginDb=${encodeURIComponent(spec.requiredMarginDb)}&exponent=${encodeURIComponent(spec.pathLossExponent)}`);
      const body = $('compare-body'); body.replaceChildren();
      out.budgets.forEach((b) => {
        const t = (state.caps.transports || []).find((x) => x.id === b.transport) || { name: b.transport, throughputKbps: '', multiHop: '', module: '' };
        body.appendChild(el('tr', { class: b.ok ? 'ok' : 'bad' }, [el('td', { text: t.name }), el('td', { class: 'num', text: `${b.designRangeM} m` }), el('td', { class: 'num', text: `${fmt(b.marginDb)} dB` }), el('td', { class: 'num', text: String(t.throughputKbps) }), el('td', { text: t.multiHop }), el('td', { text: t.module })]));
      });
    } catch (err) { fail(err); }
  }

  async function compareProbe() {
    try {
      const spec = state.viewSpec || specFromForm();
      const lossPct = Number($('p-loss').value);
      const out = await api('/probe-compare', {
        method: 'POST',
        json: {
          transport: spec.transport || $('f-transport').value,
          distanceM: Number($('p-distance').value),
          measuredRssiDbm: Number($('p-rssi').value),
          requiredMarginDb: spec.requiredMarginDb,
          pathLossExponent: spec.pathLossExponent,
          lossRate: Number.isFinite(lossPct) ? Math.max(0, Math.min(1, lossPct / 100)) : undefined,
        },
      });
      const c = out.comparison;
      const dl = $('probe-result'); dl.replaceChildren(); dl.hidden = false;
      const add = (k, v) => { dl.appendChild(el('dt', { text: k })); dl.appendChild(el('dd', { text: v })); };
      add('Verdict', `${c.verdict} (${c.meetsRequiredMargin ? 'meets' : 'below'} ${c.requiredMarginDb} dB margin)`);
      add('Measured vs model RSSI', `${c.measuredRssiDbm} dBm vs ${c.expectedRssiDbm} dBm (${c.rssiDeltaDb >= 0 ? '+' : ''}${c.rssiDeltaDb} dB)`);
      add('Effective margin', `${c.effectiveMarginDb} dB (model ${c.expectedMarginDb} dB)`);
      add('Implied path-loss exponent', c.fittedExponent === null ? '— (distance ≤ 1 m)' : `${c.fittedExponent} (model ${c.pathLossExponent})`);
      $('probe-note').textContent = c.note;
    } catch (err) { fail(err); }
  }

  // ── Boot ────────────────────────────────────────────────────────────────────
  async function boot() {
    state.caps = await api('/capabilities');
    const lt = state.caps.linkTransport;
    if (lt && $('probe-adapter-note')) {
      $('probe-adapter-note').textContent = `${(lt.adapters || []).join(', ')} · ${lt.espNowMaxPayloadBytes} B frame (${lt.maxFragmentDataBytes} B data × max ${lt.maxFragments} frags)`;
    }
    const sel = $('f-transport'); sel.replaceChildren();
    state.caps.transports.forEach((t) => sel.appendChild(el('option', { value: t.id, text: t.name })));
    const control = $('f-control'); control.replaceChildren();
    (state.caps.controlChannels || ['in-band']).forEach((id) => control.appendChild(el('option', { value: id, text: id === 'in-band' ? 'in band (through the chain)' : id })));
    const courier = $('f-courier-transport'); courier.replaceChildren();
    state.caps.transports.forEach((t) => courier.appendChild(el('option', { value: t.id, text: t.id })));
    $('new-plan').addEventListener('click', newPlan);
    $('f-leg-add').addEventListener('click', addLegRow);
    $('f-leg-clear').addEventListener('click', () => { state.legs = []; renderLegs(); });
    $('save-plan').addEventListener('click', savePlan);
    $('preview-plan').addEventListener('click', previewPlan);
    $('delete-plan').addEventListener('click', deletePlan);
    $('delete-cancel').addEventListener('click', () => { $('delete-confirm').hidden = true; });
    const showView = (v) => { const sim = v === 'sim'; $('tab-plan').setAttribute('aria-selected', String(!sim)); $('tab-sim').setAttribute('aria-selected', String(sim)); document.querySelectorAll('#plan-panel [data-view]').forEach((n) => { n.classList.toggle('view-off', n.dataset.view !== (sim ? 'sim' : 'plan')); }); if (sim) { if (state.run) showFrame(state.frame || 0); else drawMap(null); } };
    $('tab-plan').addEventListener('click', () => showView('plan')); $('tab-sim').addEventListener('click', () => showView('sim')); showView('plan');
    $('run-sim').addEventListener('click', runSim);
    $('s-loss-enabled').addEventListener('change', () => { $('s-loss-fields').hidden = !$('s-loss-enabled').checked; });
    $('s-add').addEventListener('click', () => { const drone = $('s-drone').value; if (!drone) return; state.failures.push({ drone, atS: Number($('s-at').value) || 0 }); renderFailures(); });
    $('scrub').addEventListener('input', (e) => { stopPlay(); showFrame(Number(e.target.value)); });
    $('play').addEventListener('click', togglePlay);
    $('open-design').addEventListener('click', () => { if (state.plan) window.open(state.plan.designUrl, '_blank'); });
    $('trace-cmd').addEventListener('click', traceCommand);
    $('draft-drone-ops').addEventListener('click', () => { $('fleet-draft-panel').hidden = false; if (!state.fleetDraft) buildFleetDraft(); });
    $('fd-build').addEventListener('click', buildFleetDraft);
    $('fd-send').addEventListener('click', sendFleetDraftToDroneOps);
    $('fd-close').addEventListener('click', () => { $('fleet-draft-panel').hidden = true; });
    $('compare').addEventListener('click', compareTransports);
    if ($('probe-compare')) $('probe-compare').addEventListener('click', compareProbe);
    $('plans-topology-filter').addEventListener('change', renderPlanList);
    $('plans-search').addEventListener('input', renderPlanList);
    syncPlanExportLinks();
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') window.addEventListener('message', onCorridorHandoff);
    await loadPlans();
    if (applyCorridorQuery()) await previewPlan();
    else if (state.plans.length) await openPlan(state.plans[0].plan_id);
  }
  // The full page only: under ?audience=company the shared kit paints the company view instead (see the page's head
  // script), so boot — the one start path, which reads the catalog and the chains and binds every control — never runs.
  if (!window.AppView || !AppView.active()) boot().catch(fail);
})();
