(function () {
  'use strict';

  function el(tag, attrs, kids) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k === 'text') node.textContent = v;
      else if (k === 'class') node.className = v;
      else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
      else if (v !== false && v !== null && v !== undefined) node.setAttribute(k, v === true ? '' : String(v));
    }
    for (const kid of kids || []) if (kid !== null && kid !== undefined) node.appendChild(typeof kid === 'string' ? document.createTextNode(kid) : kid);
    return node;
  }

  function renderInstanceList(container, instances, onRemove) {
    container.replaceChildren();
    for (const inst of instances) {
      const row = el('li', { class: 'bom-row', 'data-asm-instance': inst.instanceId }, [
        el('div', { class: 'bom-row-head' }, [
          el('span', { class: 'bom-kind bom-kind-printed', text: inst.instanceId }),
          el('strong', { text: `${inst.label} (r${inst.partRevision})` }),
          el('span', { class: 'small muted', text: `×${inst.qty}` }),
        ]),
        el('div', { class: 'small muted', text: `Pos (${inst.transformMm.tx}, ${inst.transformMm.ty}, ${inst.transformMm.tz}) mm · Size ${inst.extentsMm.x}×${inst.extentsMm.y}×${inst.extentsMm.z} mm · ${inst.massG} g` }),
      ]);
      if (instances.length > 1) {
        row.appendChild(el('div', { class: 'bom-row-actions' }, [
          el('button', { type: 'button', class: 'ghost', text: 'Remove instance', onclick: () => onRemove(inst.instanceId) }),
        ]));
      }
      container.appendChild(row);
    }
  }

  function renderConstraintVerdicts(container, verdicts, onRemove) {
    container.replaceChildren();
    if (!verdicts.length) {
      container.appendChild(el('li', { class: 'small muted', text: 'No assembly constraints yet — add a second part instance and a mate constraint below.' }));
      return;
    }
    for (const c of verdicts) {
      container.appendChild(el('li', { class: 'bom-row', 'data-asm-constraint': c.constraintId }, [
        el('div', { class: 'bom-row-head' }, [
          el('span', { class: `bom-kind ${c.satisfied ? 'bom-kind-bought' : 'bom-kind-printed'}`, text: c.satisfied ? 'PASS' : 'FAIL' }),
          el('strong', { text: `${c.constraintId}: ${c.partA} ↔ ${c.partB} (${c.kind})` }),
        ]),
        el('div', { class: 'small muted', text: `${c.targetLabel} · measured ${c.measuredMm} mm · ${c.detail}` }),
        el('div', { class: 'bom-row-actions' }, [
          el('button', { type: 'button', class: 'ghost', text: 'Remove constraint', onclick: () => onRemove(c.constraintId) }),
        ]),
      ]));
    }
  }

  function collectDom() {
    const sheet = document.getElementById('assembly-sheet');
    const openBtn = document.getElementById('open-assembly');
    if (!sheet || !openBtn) return null;
    return {
      sheet, openBtn,
      tolEl: document.getElementById('asm-tolerance'),
      partSel: document.getElementById('asm-part-select'),
      tzEl: document.getElementById('asm-part-tz'),
      addInstBtn: document.getElementById('asm-add-instance'),
      instList: document.getElementById('asm-instances'),
      mateKindEl: document.getElementById('asm-mate-kind'),
      addMateBtn: document.getElementById('asm-add-constraint'),
      conList: document.getElementById('asm-constraints'),
      summaryEl: document.getElementById('asm-summary'),
      drawingImg: document.getElementById('asm-drawing-img'),
      drawingDl: document.getElementById('asm-drawing-dl'),
      releaseBtn: document.getElementById('asm-release-btn'),
      releaseNote: document.getElementById('asm-release-note'),
      errorEl: document.getElementById('asm-error'),
    };
  }

  function populatePartSelect(dom, models) {
    dom.partSel.replaceChildren();
    for (const m of models) {
      dom.partSel.appendChild(el('option', { value: m.model_id, text: `${m.title} (r${Math.max(m.revision, 1)})` }));
    }
    dom.addInstBtn.disabled = !models.length;
  }

  function renderAssemblySheet(dom, local, modelId, saveAssembly) {
    const asm = local.assembly, ev = local.evaluation;
    if (!asm || !ev) return;
    dom.tolEl.value = asm.tolerance?.standard || 'iso2768-m';
    renderInstanceList(dom.instList, asm.instances, (id) => {
      const nextInst = asm.instances.filter((i) => i.instanceId !== id);
      const keep = new Set(nextInst.map((i) => i.instanceId));
      const nextCon = asm.constraints.filter((c) => keep.has(c.partA) && keep.has(c.partB));
      void saveAssembly({ ...asm, instances: nextInst, constraints: nextCon });
    });
    renderConstraintVerdicts(dom.conList, ev.constraints, (id) => {
      void saveAssembly({ ...asm, constraints: asm.constraints.filter((c) => c.constraintId !== id) });
    });
    dom.summaryEl.textContent = `Assembly hash ${ev.assemblyRevisionHash} · ${ev.totals.instanceCount} instance${ev.totals.instanceCount === 1 ? '' : 's'} · ${ev.boundsMm.x} × ${ev.boundsMm.y} × ${ev.boundsMm.z} mm · ${ev.totals.totalMassG} g · ${ev.readyToRelease ? 'Ready for release' : ev.reasons[0] || 'Review constraints'}`;
    dom.addMateBtn.disabled = asm.instances.length < 2;
    dom.releaseBtn.disabled = local.busy || !ev.readyToRelease;
    const baseDrawing = `/api/cad-studio/models/${encodeURIComponent(modelId)}/assembly/drawing.svg`;
    dom.drawingImg.src = `${baseDrawing}?h=${encodeURIComponent(ev.assemblyRevisionHash)}`;
    dom.drawingImg.hidden = false;
    dom.drawingDl.href = `${baseDrawing}?download=1`;
    dom.drawingDl.hidden = false;
    const latest = asm.releases && asm.releases.length ? asm.releases[asm.releases.length - 1] : null;
    dom.releaseNote.textContent = latest ? `Latest release: ${latest.releaseTag} (${latest.drawingSha256.slice(0, 12)})` : 'Not released yet.';
  }

  function buildNextConstraint(asm, kind) {
    const a = asm.instances[0].instanceId;
    const b = asm.instances[asm.instances.length - 1].instanceId;
    const cid = `mate-${asm.constraints.length + 1}`;
    if (kind === 'concentric-axis') return { constraintId: cid, kind, partA: a, partB: b, axis: 'z', toleranceMm: 0.1 };
    if (kind === 'clearance-gap') return { constraintId: cid, kind, partA: a, partB: b, minClearanceMm: 0, maxClearanceMm: 2 };
    return { constraintId: cid, kind: 'coincident-face', partA: a, faceA: 'top', partB: b, faceB: 'bottom', offsetMm: 0 };
  }

  async function runSaveAssembly(app, dom, local, draft) {
    const m = app.getModel();
    if (!m || local.busy) return;
    local.busy = true;
    dom.errorEl.textContent = '';
    dom.errorEl.hidden = true;
    try {
      const out = await app.api(`/models/${encodeURIComponent(m.model_id)}/assembly`, {
        method: 'PUT',
        json: { title: draft.title, tolerance: draft.tolerance, instances: draft.instances, constraints: draft.constraints },
      });
      local.assembly = out.assembly;
      local.evaluation = out.evaluation;
      renderAssemblySheet(dom, local, m.model_id, (d) => runSaveAssembly(app, dom, local, d));
    } catch (err) {
      dom.errorEl.textContent = err.message || 'Could not save assembly.';
      dom.errorEl.hidden = false;
    } finally {
      local.busy = false;
      dom.releaseBtn.disabled = !(local.evaluation && local.evaluation.readyToRelease);
    }
  }

  async function runReleaseExport(app, dom, local) {
    const m = app.getModel();
    if (!m || local.busy) return;
    local.busy = true;
    dom.releaseBtn.disabled = true;
    dom.errorEl.textContent = '';
    dom.errorEl.hidden = true;
    try {
      const out = await app.api(`/models/${encodeURIComponent(m.model_id)}/assembly/release`, {
        method: 'POST',
        json: { confirm: true },
      });
      dom.releaseNote.textContent = `Released ${out.release.releaseTag} (${out.release.drawingSha256.slice(0, 12)})`;
      app.toast(`Assembly ${out.release.releaseTag} released.`, 'ok');
    } catch (err) {
      dom.errorEl.textContent = err.message || 'Release refused.';
      dom.errorEl.hidden = false;
    } finally {
      local.busy = false;
      dom.releaseBtn.disabled = !(local.evaluation && local.evaluation.readyToRelease);
    }
  }

  async function loadAssemblyState(app, dom, local, saveAssembly) {
    const m = app.getModel();
    if (!m) { dom.errorEl.textContent = 'Open a CAD part first.'; dom.errorEl.hidden = false; return; }
    dom.errorEl.textContent = '';
    dom.errorEl.hidden = true;
    const [asmOut, modelsOut] = await Promise.all([
      app.api(`/models/${encodeURIComponent(m.model_id)}/assembly`),
      app.api('/models'),
    ]);
    local.assembly = asmOut.assembly;
    local.evaluation = asmOut.evaluation;
    local.models = Array.isArray(modelsOut.models) ? modelsOut.models : [m];
    populatePartSelect(dom, local.models);
    renderAssemblySheet(dom, local, m.model_id, saveAssembly);
  }

  function initCadAssembly(app) {
    const dom = collectDom();
    if (!dom || !app) return null;
    const local = { assembly: null, evaluation: null, models: [], busy: false };
    const saveAssembly = (draft) => runSaveAssembly(app, dom, local, draft);
    const loadAssembly = () => loadAssemblyState(app, dom, local, saveAssembly);

    dom.openBtn.addEventListener('click', () => {
      app.closeMenu();
      if (!dom.sheet.open) dom.sheet.showModal();
      loadAssembly().catch((err) => { dom.errorEl.textContent = err.message || 'Could not load assembly.'; dom.errorEl.hidden = false; });
    });
    dom.tolEl.addEventListener('change', () => {
      if (local.assembly) void saveAssembly({ ...local.assembly, tolerance: { standard: dom.tolEl.value } });
    });
    dom.addInstBtn.addEventListener('click', () => {
      const chosen = local.models.find((x) => x.model_id === dom.partSel.value);
      if (!local.assembly || !chosen) return;
      const next = {
        instanceId: `part-${local.assembly.instances.length + 1}`,
        partModelId: chosen.model_id,
        partRevision: Math.max(chosen.revision, 1),
        label: chosen.title,
        qty: 1,
        transformMm: { tx: 0, ty: 0, tz: Number(dom.tzEl.value || 0), rxDeg: 0, ryDeg: 0, rzDeg: 0 },
      };
      void saveAssembly({ ...local.assembly, instances: [...local.assembly.instances, next] });
    });
    dom.addMateBtn.addEventListener('click', () => {
      if (!local.assembly || local.assembly.instances.length < 2) return;
      const c = buildNextConstraint(local.assembly, dom.mateKindEl.value);
      void saveAssembly({ ...local.assembly, constraints: [...local.assembly.constraints, c] });
    });
    dom.releaseBtn.addEventListener('click', () => { void runReleaseExport(app, dom, local); });
    dom.sheet.addEventListener('click', (ev) => { if (ev.target === dom.sheet && dom.sheet.open) dom.sheet.close(); });
    dom.sheet.querySelector('[data-cs-close]')?.addEventListener('click', () => { if (dom.sheet.open) dom.sheet.close(); });

    return { open: () => dom.openBtn.click(), refresh: loadAssembly };
  }

  window.CadAssemblyUi = { initCadAssembly };
})();
