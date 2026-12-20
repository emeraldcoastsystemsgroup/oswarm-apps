window.DesignStudioScreens = (function screens() {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const el = (tag, attrs, text) => { const n = document.createElement(tag); if (attrs) for (const [k, v] of Object.entries(attrs)) { if (v === undefined || v === null || v === false) continue; if (k === 'class') n.className = v; else if (k === 'dataset') Object.assign(n.dataset, v); else n.setAttribute(k, v === true ? '' : String(v)); } if (text !== undefined) n.textContent = text; return n; };
  const when = (iso) => { const d = new Date(iso); return Number.isFinite(d.getTime()) ? d.toLocaleString() : String(iso); };
  const TITLES = { brief: 'Brief', design: 'Design', mechanical: 'Mechanical spec', electrical: 'Electrical and power', sensors: 'Sensors', controller: 'Controller', simulate: 'Simulate and train', fabricate: 'Fabricate', build: 'Build and test' };

  function productState(project) {
    const total = Array.isArray(project.phases) ? project.phases.length : 0;
    const closed = Number(project.closedPhases) || 0;
    if (total > 0 && closed >= total) return 'complete';
    return closed > 0 ? 'in_progress' : 'open';
  }
  function buildProductsExportUrl(format, filters) {
    const params = new URLSearchParams();
    params.set('format', format);
    if (filters.state) params.set('state', filters.state);
    if (filters.phase) params.set('phase', filters.phase);
    if (filters.q) params.set('q', filters.q);
    return `/api/design-studio/projects-export?${params.toString()}`;
  }
  function createProductsToolbar(ordered, cards) {
    const bar = el('div', { class: 'products-toolbar poster wide', id: 'products-toolbar' });
    const summaryEl = el('p', { class: 'products-summary', id: 'products-summary', role: 'status', 'aria-live': 'polite' });
    const controls = el('div', { class: 'products-controls' });
    const searchIn = el('input', { type: 'search', id: 'products-search', placeholder: 'Filter products…', maxlength: '120', 'aria-label': 'Filter products' });
    const stateSel = el('select', { id: 'products-state-filter', 'aria-label': 'Filter products by progress' });
    for (const [v, l] of [['', 'All states'], ['open', 'Open'], ['in_progress', 'In progress'], ['complete', 'Complete']]) stateSel.append(el('option', { value: v }, l));
    const phaseSel = el('select', { id: 'products-phase-filter', 'aria-label': 'Filter products by phase' });
    phaseSel.append(el('option', { value: '' }, 'All phases'));
    for (const [k, l] of Object.entries(TITLES)) phaseSel.append(el('option', { value: k }, l));
    const csvLink = el('a', { class: 'btn', id: 'products-export-csv', href: buildProductsExportUrl('csv', {}) }, 'Export CSV');
    const jsonLink = el('a', { class: 'btn', id: 'products-export-json', href: buildProductsExportUrl('json', {}) }, 'Export JSON');
    controls.append(searchIn, stateSel, phaseSel, csvLink, jsonLink);
    const emptyFiltered = el('p', { class: 'empty wide', id: 'products-no-match', hidden: true }, 'No products match these filters.');
    bar.append(summaryEl, controls);
    const sync = () => {
      const filters = { state: stateSel.value, phase: phaseSel.value, q: searchIn.value.trim() };
      const needle = filters.q.toLowerCase();
      let shown = 0, completeCount = 0, inProgressCount = 0, openCount = 0;
      ordered.forEach((p, idx) => {
        const st = productState(p);
        const phaseText = p.phases.map((x) => `${x.kind} ${x.engine}`).join(' ');
        const hay = `${p.name || ''} ${p.brief?.what || ''} ${phaseText} ${st}`.toLowerCase();
        const ok = (!filters.state || st === filters.state) && (!filters.phase || p.phases.some((x) => x.kind === filters.phase)) && (!needle || hay.includes(needle));
        cards[idx].hidden = !ok;
        if (ok) { shown += 1; if (st === 'complete') completeCount += 1; else if (st === 'in_progress') inProgressCount += 1; else openCount += 1; }
      });
      summaryEl.textContent = `${shown} of ${ordered.length} ${ordered.length === 1 ? 'product' : 'products'} · ${completeCount} complete · ${inProgressCount} in progress · ${openCount} open`;
      emptyFiltered.hidden = shown > 0;
      csvLink.setAttribute('href', buildProductsExportUrl('csv', filters));
      jsonLink.setAttribute('href', buildProductsExportUrl('json', filters));
    };
    searchIn.addEventListener('input', sync);
    stateSel.addEventListener('change', sync);
    phaseSel.addEventListener('change', sync);
    sync();
    return { bar, emptyFiltered };
  }
  // ── Products: posters, the whole poster opens the product ──
  function renderProducts(host, projects) {
    host.textContent = '';
    if (!projects.length) { host.append(el('p', { class: 'empty wide', id: 'products-empty' }, 'No products yet. Press New product: the walkthrough writes the brief and proposes the phase chain; the design partner on the rail works through it with you.')); return; }
    const ordered = projects.slice().sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')));
    const cards = ordered.map((p, i) => {
      const a = el('a', { class: 'poster', href: `#/product/${encodeURIComponent(p.id)}`, dataset: { product: p.id, state: productState(p) } });
      a.append(el('p', { class: 'step' }, `${i + 1} · product`), el('h2', null, p.name));
      const fig = el('p', { class: 'figure' }); fig.append(el('span', null, `${p.closedPhases}/${p.phases.length}`), el('small', null, 'phases closed'));
      a.append(fig, el('p', { class: 'stage' }, `${p.brief && p.brief.what ? p.brief.what : 'no brief'} · ${p.phases.map((x) => x.kind).join(' → ')}`), el('p', { class: 'closed' }, `changed ${when(p.updated_at)}`));
      return a;
    });
    const { bar, emptyFiltered } = createProductsToolbar(ordered, cards);
    host.append(bar, ...cards, emptyFiltered);
  }

  // ── New product: the proposal list and the brief the form says ──
  function renderProposal(list, proposal, keep) {
    list.textContent = '';
    for (const ph of proposal.phases) {
      const li = el('li', { dataset: { kind: ph.kind } });
      const cb = el('input', { type: 'checkbox', id: `phase-${ph.kind}`, checked: keep ? keep.has(ph.kind) : true, disabled: ph.kind === 'brief' || ph.kind === 'build' || undefined });
      const label = el('label', { for: `phase-${ph.kind}` });
      label.append(el('b', null, TITLES[ph.kind] || ph.kind), el('span', { class: 'engine' }, ph.engine), el('span', { class: 'why' }, ph.why || ''));
      li.append(cb, label); list.append(li);
    }
    for (const line of proposal.unsolved || []) list.append(el('li', { class: 'unsolved' }, line));
  }
  function collectBrief() {
    const num = (id) => { const v = $(id).value.trim(); return v === '' ? undefined : Number(v); };
    const targets = { massG: num('new-mass'), sizeMm: $('new-size').value.trim() || undefined, costUsd: num('new-cost'), runtimeMin: num('new-runtime') };
    const thermalEl = $('new-thermal-solve');
    const noteEl = $('new-thermal-note');
    const thermalNote = noteEl ? noteEl.value.trim() : '';
    const thermalSolve = thermalEl && thermalEl.checked ? { mode: 'pi-bay', ...(thermalNote ? { note: thermalNote } : {}) } : undefined;
    return { name: $('new-name').value.trim(), brief: { what: $('new-what').value.trim(), requirements: $('new-requirements').value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean), targets, ...(thermalSolve ? { thermalSolve } : {}) } };
  }
  function collectProposal(list, proposal) {
    const kept = new Set([...list.querySelectorAll('li[data-kind] input:checked')].map((cb) => cb.closest('li').dataset.kind));
    return proposal.phases.filter((p) => kept.has(p.kind)).map((p) => ({ kind: p.kind, engine: p.engine, why: p.why }));
  }
  function fillBrief(project) {
    $('new-name').value = project.name; $('new-what').value = project.brief.what || ''; $('new-requirements').value = (project.brief.requirements || []).join('\n');
    const t = project.brief.targets || {};
    $('new-mass').value = t.massG === undefined ? '' : t.massG; $('new-size').value = t.sizeMm || ''; $('new-cost').value = t.costUsd === undefined ? '' : t.costUsd; $('new-runtime').value = t.runtimeMin === undefined ? '' : t.runtimeMin;
    const thermal = project.brief.thermalSolve && project.brief.thermalSolve.mode === 'pi-bay';
    if ($('new-thermal-solve')) $('new-thermal-solve').checked = !!thermal;
    if ($('new-thermal-note')) { $('new-thermal-note').hidden = !thermal; $('new-thermal-note').value = thermal && project.brief.thermalSolve.note ? project.brief.thermalSolve.note : ''; }
  }

  // ── Product: one poster per phase, one button each ──
  function actionButton(entry, view, closure, onAction) {
    const act = view.action || { label: 'Close the phase', close: true };
    const closeable = view.met && !(closure && !closure.stale) && entry.kind !== 'build';
    if (entry.kind === 'brief' && closure && !closure.stale) return Object.assign(el('button', { type: 'button', class: 'btn btn-primary', id: `act-${entry.kind}` }, 'Edit the brief'), { onclick: () => onAction(entry, view, { edit: true }) });
    if (closeable && !act.brief) return Object.assign(el('button', { type: 'button', class: 'btn btn-primary', id: `act-${entry.kind}` }, act.byHand ? act.label : 'Close the phase'), { onclick: () => onAction(entry, view, act.byHand ? act : { close: true }) });
    if (act.href && !act.top) return el('a', { class: 'btn btn-primary', id: `act-${entry.kind}`, href: act.href, target: '_blank', rel: 'noopener' }, act.label);
    const b = el('button', { type: 'button', class: 'btn btn-primary', id: `act-${entry.kind}`, disabled: act.disabled || undefined }, act.label);
    b.onclick = () => onAction(entry, view, act);
    return b;
  }
  /** The files of a made set, as links the person downloads. */
  function filesList(entry, files) {
    const d = el('details', { class: 'files', id: `${entry.kind}-files` });
    d.append(el('summary', null, `${files.length} file${files.length === 1 ? '' : 's'}`));
    const ul = el('ul');
    for (const f of files) { const li = el('li'); li.append(el('a', { href: f.href, target: '_blank', rel: 'noopener', dataset: { kind: f.kind } }, f.file)); ul.append(li); }
    d.append(ul);
    return d;
  }
  /** The design's stated print settings (orientation, layer height, supports) from the finished manifest. */
  function sheetPreview(entry, parts) {
    const d = el('details', { class: 'files print-sheet-preview', id: `${entry.kind}-sheet-preview` });
    d.append(el('summary', null, `Print settings (${parts.length} part${parts.length === 1 ? '' : 's'})`));
    const wrap = el('div', { class: 'sheet-table-wrap' });
    const tbl = el('table', { class: 'sheet-table' });
    const thead = el('thead'); const htr = el('tr');
    for (const h of ['file', 'qty', 'material', 'orientation', 'layer', 'supports']) htr.append(el('th', null, h));
    thead.append(htr);
    const tbody = el('tbody');
    for (const r of parts) {
      const tr = el('tr');
      const sup = r.supports === null || r.supports === undefined ? 'not stated' : r.supports ? 'yes' : 'no';
      const cells = [r.file, String(r.qty), r.material || 'not stated', r.orientation || 'not stated', r.layerHeightMm === null || r.layerHeightMm === undefined ? 'not stated' : `${r.layerHeightMm} mm`, sup];
      for (const c of cells) tr.append(el('td', null, c));
      tbody.append(tr);
    }
    tbl.append(thead, tbody); wrap.append(tbl); d.append(wrap);
    return d;
  }
  function isReasonedClosure(closure, entry) {
    if (!closure) return false;
    if (closure.reasonedOnly === true) return true;
    if (closure.measuredByEngine === false && closure.unmeasuredNotice) return true;
    return !!(entry && entry.engine === 'reasoned' && entry.kind !== 'brief' && entry.kind !== 'build');
  }
  function closureLine(closure, entry) {
    if (!closure) return el('p', { class: 'closed' }, 'open');
    const reasoned = isReasonedClosure(closure, entry);
    const label = reasoned
      ? (closure.stale ? 'stale · closed (reasoned only — no engine measured this phase)' : 'closed (reasoned only — no engine measured this phase)')
      : (closure.stale ? 'stale · closed' : 'closed');
    return el('p', { class: `closed${reasoned ? ' unmeasured' : ''}${closure.stale ? ' stale' : ''}`, dataset: reasoned ? { reasonedOnly: '1', measuredByEngine: '0' } : undefined }, `${label} ${when(closure.closed_at)} by ${closure.closed_by} at ${closure.revision}${closure.stale ? ' · the evidence or brief changed. Review it again' : ''}`);
  }
  function renderStepper(rows) {
    const nav = $('phase-stepper');
    if (!nav) return;
    nav.textContent = '';
    const next = rows.find(({ entry, closure }) => !(closure && !closure.stale) && entry.kind !== 'build') || rows[rows.length - 1];
    rows.forEach(({ entry, closure }, i) => {
      const state = closure && !closure.stale ? 'closed' : closure && closure.stale ? 'stale' : next && next.entry.kind === entry.kind ? 'active' : 'open';
      const reasoned = state === 'closed' && isReasonedClosure(closure, entry);
      const mark = reasoned ? '~ ' : state === 'closed' ? '✓ ' : state === 'stale' ? '! ' : '';
      const b = el('button', { type: 'button', class: 'phase-step-pill', title: reasoned ? 'Closed (reasoned only — no engine measured this phase)' : undefined, dataset: { state, phase: entry.kind, ...(reasoned ? { reasonedOnly: '1' } : {}) } }, `${mark}${i + 1} · ${TITLES[entry.kind] || entry.kind}`);
      b.onclick = () => { const p = $(`poster-${entry.kind}`); if (p && p.scrollIntoView) p.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
      nav.append(b);
    });
  }
  function renderProduct(host, project, rows, onAction) {
    host.textContent = '';
    renderStepper(rows);
    rows.forEach(({ entry, view, closure }, i) => {
      const reasoned = isReasonedClosure(closure, entry) || !!view.reasonedOnly;
      const poster = el('article', { class: `poster${entry.kind === 'build' ? ' wide' : ''}`, id: `poster-${entry.kind}`, dataset: { stage: view.stage || '', engine: entry.engine, closed: closure && !closure.stale ? '1' : '0', reasonedOnly: reasoned ? '1' : '0', exampleSolve: view.exampleSolve ? '1' : '0' } });
      poster.append(el('p', { class: 'step' }, `${i + 1} · ${TITLES[entry.kind] || entry.kind} · ${entry.engine}`), el('h2', null, TITLES[entry.kind] || entry.kind));
      const fig = el('p', { class: 'figure' }); fig.append(el('span', { id: `${entry.kind}-figure` }, view.figure ? view.figure[0] : '—'), el('small', { id: `${entry.kind}-sub` }, view.figure ? view.figure[1] : ''));
      poster.append(fig, el('p', { class: `stage ${view.tone || ''}`, id: `${entry.kind}-stage`, role: 'status' }, view.line || ''));
      if (view.unmeasuredBanner) poster.append(el('p', { class: 'unmeasured-banner', id: `${entry.kind}-unmeasured-banner`, dataset: { reasonedOnly: '1' } }, view.unmeasuredBanner));
      if (view.thermalNote) poster.append(el('p', { class: 'thermal-note', id: `${entry.kind}-thermal-note`, dataset: { thermalStatus: view.thermalStatus || 'reasoned-unmeasured' } }, view.thermalNote));
      if (view.fitNote) poster.append(el('p', { class: `fit-note ${view.fitTone || ''}`, id: `${entry.kind}-fit-note` }, view.fitNote));
      if (view.strengthNote) poster.append(el('p', { class: 'strength-note', id: `${entry.kind}-strength-note`, dataset: { strengthStatus: view.strengthStatus || 'unmeasured' } }, view.strengthNote));
      poster.append(closureLine(closure, entry));
      const act = el('div', { class: 'act' }); act.append(actionButton(entry, view, closure, onAction));
      if (view.secondary) { const b = el('button', { type: 'button', class: 'btn', id: `act2-${entry.kind}` }, view.secondary.label); b.onclick = () => onAction(entry, view, view.secondary); act.append(b); }
      if (Array.isArray(view.files) && view.files.length) poster.append(filesList(entry, view.files));
      if (Array.isArray(view.sheetParts) && view.sheetParts.length) poster.append(sheetPreview(entry, view.sheetParts));
      poster.append(act);
      host.append(poster);
    });
    onePrimary(host, rows);
  }
  /** One primary on a product page (UX audit 2026-11-06): the next open phase's action; every other phase's button, and
   *  a closing by hand, reads as secondary. */
  function onePrimary(host, rows) {
    const next = rows.find(({ entry, closure }) => !(closure && !closure.stale) && entry.kind !== 'build') || rows[rows.length - 1];
    host.querySelectorAll('.poster .act .btn-primary').forEach((b) => {
      const byHand = b.textContent === 'Mark done by hand';
      if (!next || b.id !== `act-${next.entry.kind}` || byHand) b.classList.remove('btn-primary');
    });
  }

  // ── Settings: engines, printer, bound artifacts ──
  function engineOptions(brief, present) {
    return brief.engines.map((e) => ({ value: e, label: e === 'reasoned' ? 'reasoned (no engine)' : `${e}${present[e] === false ? ' — absent on this swarm' : ''}` }));
  }
  function renderEngineRows(card, project, caps, present) {
    card.querySelectorAll('.row').forEach((r) => r.remove());
    for (const entry of project.phases) {
      const brief = caps.briefs[entry.kind];
      const row = el('div', { class: 'row', dataset: { kind: entry.kind } });
      const sel = el('select', { id: `engine-${entry.kind}` });
      for (const o of engineOptions(brief, present)) sel.append(el('option', { value: o.value, selected: o.value === entry.engine || undefined }, o.label));
      row.append(el('span', { class: 'kind' }, TITLES[entry.kind] || entry.kind), sel, el('span', { class: 'note' }, `${brief.produces} · closes when ${brief.closes}`));
      card.append(row);
    }
  }
  function renderPrinters(printersRead, entry) {
    const sel = $('set-printer'); sel.textContent = '';
    const help = $('printer-help');
    if (!printersRead || !printersRead.ok) { sel.append(el('option', { value: '' }, printersRead && printersRead.status !== 404 && printersRead.status !== 0 ? `print service: ${printersRead.error}` : 'no print service on this swarm')); sel.disabled = true; help.textContent = 'The print service (scan-to-print) registers printers; absent, the Fabricate phase makes the print set and you load the files into your own slicer.'; return; }
    sel.disabled = false; sel.append(el('option', { value: '' }, 'none chosen'));
    const printers = Array.isArray(printersRead.body.printers) ? printersRead.body.printers : [];
    for (const p of printers) { const id = p.printer_id || p.id; sel.append(el('option', { value: id, selected: entry && entry.printerId === id || undefined }, `${p.label || id} (${p.kind || 'printer'}${p.autoStart ? ', auto-start' : ''})`)); }
    help.textContent = printers.length ? 'Send to printer on the Fabricate poster sends one file of the made set to this printer through the print service, after you confirm; a print starts only when the printer\'s owner turned its auto-start on.' : 'No printer is registered with the print service yet.';
  }
  function bindingCard(kind, binding, options) {
    const card = el('div', { class: 'row', dataset: { bind: kind } });
    card.append(el('span', { class: 'kind' }, TITLES[kind] || kind));
    const a = binding && binding.artifact;
    if (options) { const sel = el('select', { id: `bind-${kind}`, multiple: options.multiple || undefined, size: options.multiple ? Math.min(6, Math.max(2, options.items.length)) : undefined }); if (!options.multiple) sel.append(el('option', { value: '' }, 'none')); for (const o of options.items) sel.append(el('option', { value: o.value, selected: o.selected || undefined }, o.label)); card.append(sel); }
    else card.append(el('span', null, a ? `${a.engine} · ${a.kind}${a.fit ? ` · ${a.fit}` : ''}${a.example ? ` · ${a.example}` : ''}${a.designId ? ` · ${a.designId}` : ''}${a.certificate ? ` · ${a.certificate}` : ''}` : 'nothing bound'));
    card.append(el('span', { class: 'note' }, a ? `revision ${binding.revision}, bound ${when(binding.bound_at)}${a.read ? ` · read ${when(a.read.readAt)}` : ' · not read yet'}` : 'the design partner binds through design-bind-artifact; the Product page binds on Close the phase'));
    return card;
  }
  function renderBindings(host, project, bindings, E) {
    host.textContent = '';
    for (const entry of project.phases) {
      if (entry.kind === 'brief' || entry.kind === 'build') continue;
      let options = null;
      if (entry.kind === 'design' && entry.engine === 'cad-studio' && E.reads.models && E.reads.models.ok) {
        const chosen = new Set((bindings.design && bindings.design.artifact.modelIds) || []);
        options = { multiple: true, items: (E.reads.models.body.models || []).map((m) => ({ value: m.model_id, label: `${m.title} (r${m.revision}, ${m.state})`, selected: chosen.has(m.model_id) })) };
      }
      if (entry.kind === 'electrical' && entry.engine === 'circuit-lab' && E.reads.circuits && E.reads.circuits.ok) {
        const chosen = bindings.electrical && bindings.electrical.artifact.designId;
        options = { multiple: false, items: (E.reads.circuits.body.designs || []).map((d) => ({ value: d.design_id, label: `${d.title} (${d.run_count ? `run ${d.run_count}` : 'not solved'})`, selected: chosen === d.design_id })) };
      }
      host.append(bindingCard(entry.kind, bindings[entry.kind] || null, options));
    }
  }
  function renderSettings(project, bindings, caps, E, present) {
    renderEngineRows($('settings-engines'), project, caps, present);
    const fab = project.phases.find((p) => p.kind === 'fabricate');
    $('settings-printer').hidden = !fab;
    if (fab) renderPrinters(E.reads.printers, fab);
    renderBindings($('bindings-list'), project, bindings, E);
  }
  function collectSettings(project) {
    const phases = project.phases.map((p) => {
      const next = { ...p, engine: $(`engine-${p.kind}`) ? $(`engine-${p.kind}`).value : p.engine };
      if (p.kind === 'fabricate') { const v = $('set-printer').disabled ? '' : $('set-printer').value; if (v) next.printerId = v; else delete next.printerId; }
      return next;
    });
    const binds = [];
    const cad = $('bind-design'); if (cad) { const ids = [...cad.selectedOptions].map((o) => o.value); binds.push({ phase: 'design', artifact: { engine: 'cad-studio', kind: 'cad-models', modelIds: ids } }); }
    const circuit = $('bind-electrical'); if (circuit && circuit.value) binds.push({ phase: 'electrical', artifact: { engine: 'circuit-lab', kind: 'circuit-design', designId: circuit.value } });
    return { phases, binds };
  }

  // ── Dialogs ──
  function dialogResult(dialog, form, read) {
    return new Promise((resolve) => {
      const onClose = () => { dialog.removeEventListener('close', onClose); resolve(dialog.returnValue === 'close' ? read() : null); };
      dialog.addEventListener('close', onClose);
      dialog.showModal();
    });
  }
  function openCloseDialog(entry, view) {
    const typed = !!(view.action && view.action.typed) || !view.evidence;
    const reasoned = !!view.reasonedOnly || (entry.engine === 'reasoned' && entry.kind !== 'brief' && entry.kind !== 'build');
    $('close-title').textContent = entry.kind === 'brief' ? 'Confirm the brief' : `Close the ${TITLES[entry.kind] || entry.kind} phase`;
    $('close-what').textContent = reasoned ? 'No engine measured this phase (reasoned only): write what closes it in your own words and name what it was read from. The closure will be recorded as reasoned/unmeasured.' : typed ? 'No engine on this swarm measured this phase: write what closes it, in your own words, and name what it was read from.' : `The engine's evidence line as read now, with the revision it was read at. ${view.line}`;
    $('close-evidence').value = view.evidence || ''; $('close-evidence').readOnly = !typed;
    $('close-revision').value = view.revision || ''; $('close-revision').readOnly = !typed;
    $('close-help').textContent = typed ? 'What was measured or decided, by whom, with what.' : 'The engine\'s evidence line, in its own numbers.';
    $('close-dialog').querySelector('button[value="close"]').textContent = entry.kind === 'brief' ? 'Confirm the brief' : 'Close the phase';
    return dialogResult($('close-dialog'), $('close-form'), () => ({ evidence: $('close-evidence').value.trim(), revision: $('close-revision').value.trim() }));
  }
  function openBuildDialog(steps, closures, onTick) {
    const list = $('build-steps'); list.textContent = '';
    const ticked = new Map(closures.filter((c) => c.phase === 'build' && c.step).map((c) => [c.step, c]));
    let group = null;
    for (const s of steps) {
      if (s.group !== group) { group = s.group; list.append(el('li', { class: 'group' }, group)); }
      const li = el('li', { dataset: { step: s.id } });
      const done = ticked.get(s.id);
      const cb = el('input', { type: 'checkbox', id: `step-${s.id}`, checked: !!done || undefined, disabled: !!done || undefined });
      const label = el('label', { for: `step-${s.id}` }); label.append(document.createTextNode(s.text));
      if (done) label.append(el('span', { class: 'when' }, `ticked ${when(done.closed_at)} by ${done.closed_by}`));
      cb.addEventListener('change', () => { if (cb.checked) { cb.disabled = true; onTick(s); } });
      li.append(cb, label); list.append(li);
    }
    if (!$('build-dialog').open) $('build-dialog').showModal();
  }

  /** Pre-click container liveness banner on the Product screen (B14): shown only when an engine container is stopped. */
  function renderLivenessBanner(host, issues) {
    if (!host) return;
    host.textContent = '';
    if (!Array.isArray(issues) || !issues.length) { host.hidden = true; return; }
    host.hidden = false;
    host.append(el('p', { class: 'liveness-title' }, `${issues.length === 1 ? 'An engine container is stopped' : `${issues.length} engine containers are stopped`} — actions using ${issues.length === 1 ? 'it' : 'them'} will not succeed until restarted:`));
    const ul = el('ul', { class: 'liveness-items' });
    for (const item of issues) ul.append(el('li', { dataset: { engine: item.engine, state: item.state } }, item.reason));
    host.append(ul);
  }
  /** Engine container status strip inside Settings (B14). */
  function renderSettingsLiveness(host, liveness) {
    if (!host) return;
    host.textContent = '';
    if (!liveness) return;
    for (const entry of Object.values(liveness)) {
      const pill = el('span', { class: 'liveness-pill', dataset: { engine: entry.engine, state: entry.state } }, `${entry.name}: ${entry.state === 'up' || entry.state === 'stopped' ? entry.reason : entry.state === 'waiting' ? 'not asked yet' : entry.state}`);
      host.append(pill);
    }
  }

  return { renderProducts, renderProposal, collectBrief, collectProposal, fillBrief, renderProduct, onePrimary, renderSettings, collectSettings, openCloseDialog, openBuildDialog, renderLivenessBanner, renderSettingsLiveness, TITLES };
}());
