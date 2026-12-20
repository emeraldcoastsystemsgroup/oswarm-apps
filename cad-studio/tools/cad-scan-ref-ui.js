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

  function groupScanArtifacts(items) {
    const byJob = new Map();
    for (const item of items || []) {
      const p = item && item.provenance;
      if (!p || !p.jobId || !p.revisionTag) continue;
      if (!byJob.has(p.jobId)) {
        byJob.set(p.jobId, {
          jobId: p.jobId,
          title: p.title || item.name || 'Scanned object',
          revisionTag: p.revisionTag,
          units: p.units || 'mm',
          nominalMm: p.nominalMm || null,
          actualMeshMm: p.actualMeshMm || null,
          dimensionSources: p.dimensionSources || {},
          warnings: Array.isArray(p.warnings) ? p.warnings : [],
          requiresReview: Boolean(p.requiresReview),
          artifactUrl: item.source,
          outputs: [],
        });
      }
      const rec = byJob.get(p.jobId);
      if (item.type === 'model/stl') rec.artifactUrl = item.source;
      rec.outputs.push(item.type);
    }
    return [...byJob.values()];
  }

  function computeConflicts(nom, act) {
    if (!nom || !act) return [];
    const out = [];
    for (const axis of ['x', 'y', 'z']) {
      const n = Number(nom[axis] || 0), a = Number(act[axis] || 0);
      const delta = Math.round(Math.abs(a - n) * 1000) / 1000;
      const pct = Math.round((delta / Math.max(n, 1e-6)) * 100000) / 1000;
      if (delta > 0.5 || pct > 2) out.push({ axis, nominalMm: n, actualMeshMm: a, deltaMm: delta, pctDiff: pct });
    }
    return out;
  }

  function fmtDims(d) {
    return d ? `${Number(d.x).toFixed(1)} × ${Number(d.y).toFixed(1)} × ${Number(d.z).toFixed(1)} mm` : '—';
  }

  function initCadScanRef(app) {
    const sheet = document.getElementById('scan-ref-sheet');
    const openBtn = document.getElementById('open-scan-ref');
    if (!sheet || !openBtn || !app) return null;

    const selectEl = document.getElementById('scan-ref-select');
    const provEl = document.getElementById('scan-ref-provenance');
    const conflictBox = document.getElementById('scan-ref-conflict');
    const reviewRow = document.getElementById('scan-ref-review-row');
    const reviewAck = document.getElementById('scan-ref-review-ack');
    const basisEl = document.getElementById('scan-ref-basis');
    const titleEl = document.getElementById('scan-ref-title-input');
    const xEl = document.getElementById('scan-ref-x');
    const yEl = document.getElementById('scan-ref-y');
    const zEl = document.getElementById('scan-ref-z');
    const upEl = document.getElementById('scan-ref-up');
    const originEl = document.getElementById('scan-ref-origin');
    const rotEl = document.getElementById('scan-ref-rot');
    const createBtn = document.getElementById('scan-ref-create-btn');
    const resizePanel = document.getElementById('scan-ref-resize-panel');
    const resizeX = document.getElementById('scan-ref-resize-x');
    const resizeY = document.getElementById('scan-ref-resize-y');
    const resizeZ = document.getElementById('scan-ref-resize-z');
    const resizeBtn = document.getElementById('scan-ref-resize-btn');
    const statusEl = document.getElementById('scan-ref-status');
    const errorEl = document.getElementById('scan-ref-error');

    const local = { scans: [], selectedId: null, busy: false };

    function setError(msg) { errorEl.textContent = msg || ''; errorEl.hidden = !msg; }
    function setStatus(msg) { statusEl.textContent = msg || ''; statusEl.hidden = !msg; }
    function activeScan() { return local.scans.find((s) => s.jobId === local.selectedId) || local.scans[0] || null; }

    function applyBasisInputs(scan) {
      if (!scan) return;
      const src = basisEl.value === 'actual' ? (scan.actualMeshMm || scan.nominalMm) : (scan.nominalMm || scan.actualMeshMm);
      if (!src) return;
      xEl.value = String(src.x);
      yEl.value = String(src.y);
      zEl.value = String(src.z);
    }

    function syncCreateGate(scan) {
      if (!scan) { createBtn.disabled = true; return; }
      const needsReview = scan.requiresReview || computeConflicts(scan.nominalMm, scan.actualMeshMm).length > 0;
      createBtn.disabled = local.busy || (needsReview && !reviewAck.checked);
    }

    function renderSelectedScan() {
      const scan = activeScan();
      setError('');
      if (!scan) {
        provEl.textContent = 'No reconstructed Scan to Print objects are available yet.';
        conflictBox.hidden = true;
        reviewRow.hidden = true;
        syncCreateGate(null);
        return;
      }
      titleEl.value = `${scan.title} (CAD)`;
      const conflicts = computeConflicts(scan.nominalMm, scan.actualMeshMm);
      const needsReview = scan.requiresReview || conflicts.length > 0;
      provEl.textContent = `rev ${scan.revisionTag} · units: ${scan.units} · nominal ${fmtDims(scan.nominalMm)} · actual mesh ${fmtDims(scan.actualMeshMm)} · not a manufacturing accuracy claim`;
      if (needsReview) {
        const detail = conflicts.map((c) => `${c.axis.toUpperCase()}: ${c.nominalMm} mm nominal vs ${c.actualMeshMm} mm actual (${c.pctDiff}%)`).join('; ');
        conflictBox.textContent = `Dimension conflict requires review: ${detail || 'scan marked requiresReview'}. Confirm your intended dimensions below before creating an editable part.`;
        conflictBox.hidden = false;
        reviewRow.hidden = false;
      } else {
        conflictBox.hidden = true;
        reviewRow.hidden = true;
      }
      reviewAck.checked = false;
      applyBasisInputs(scan);
      syncCreateGate(scan);
    }

    function syncResizePanel() {
      const m = app.getModel();
      const isScanRef = Boolean(m && m.source && m.source.kind === 'scan-reference');
      resizePanel.hidden = !isScanRef;
      if (!isScanRef) return;
      const ext = m.source.confirmedExtentsMm || { x: m.base?.sizeX || 60, y: m.base?.sizeY || 40, z: m.base?.sizeZ || 30 };
      resizeX.value = String(ext.x);
      resizeY.value = String(ext.y);
      resizeZ.value = String(ext.z);
    }

    async function loadScans() {
      syncResizePanel();
      selectEl.replaceChildren();
      try {
        const res = await fetch('/api/scan-to-print/artifacts', { credentials: 'same-origin' });
        if (!res.ok) throw new Error(`Scan to Print unavailable (HTTP ${res.status}).`);
        const body = await res.json();
        local.scans = groupScanArtifacts(body.items || []);
      } catch (err) {
        local.scans = [];
        setError(err.message || 'Could not load Scan to Print artifacts.');
      }
      if (!local.scans.length) {
        selectEl.appendChild(el('option', { value: '', text: 'No reference scans available' }));
        local.selectedId = null;
      } else {
        for (const s of local.scans) {
          selectEl.appendChild(el('option', { value: s.jobId, text: `${s.title} · rev ${s.revisionTag.slice(0, 8)} · ${fmtDims(s.actualMeshMm)}` }));
        }
        local.selectedId = local.scans[0].jobId;
      }
      renderSelectedScan();
    }

    async function createFromScan() {
      const scan = activeScan();
      if (!scan || local.busy) return;
      local.busy = true;
      syncCreateGate(scan);
      setError('');
      setStatus('');
      try {
        const out = await app.api('/models/from-scan-reference', {
          method: 'POST',
          json: {
            title: titleEl.value.trim() || `${scan.title} (CAD)`,
            artifactUrl: scan.artifactUrl,
            provenance: {
              jobId: scan.jobId,
              title: scan.title,
              revisionTag: scan.revisionTag,
              units: scan.units,
              nominalMm: scan.nominalMm,
              actualMeshMm: scan.actualMeshMm,
              dimensionSources: scan.dimensionSources,
              warnings: scan.warnings,
              requiresReview: scan.requiresReview,
            },
            alignment: { upAxis: upEl.value, origin: originEl.value, rotateZDeg: Number(rotEl.value), scaleFactor: 1 },
            dimensionBasis: basisEl.value,
            targetExtentsMm: { x: Number(xEl.value), y: Number(yEl.value), z: Number(zEl.value) },
            reviewConfirmed: reviewAck.checked,
          },
        });
        if (sheet.open) sheet.close();
        await app.openCreatedModel(out);
        app.toast('Created editable CAD part from reference scan.', 'ok');
      } catch (err) {
        setError(err.message || 'Could not create part from reference scan.');
      } finally {
        local.busy = false;
        syncCreateGate(activeScan());
      }
    }

    async function applyStructuredResize() {
      const m = app.getModel();
      if (!m || local.busy) return;
      local.busy = true;
      resizeBtn.disabled = true;
      setError('');
      setStatus('');
      try {
        const target = { x: Number(resizeX.value), y: Number(resizeY.value), z: Number(resizeZ.value) };
        const out = await app.api(`/models/${encodeURIComponent(m.model_id)}/scan-reference/resize`, {
          method: 'POST',
          json: { targetExtentsMm: target, reason: 'Structured axis resize from Reference Scan sheet' },
        });
        await app.openCreatedModel(out);
        const bc = out.boundsCheck;
        setStatus(bc && bc.ok
          ? `Rebuilt to ${bc.actualMm.x} × ${bc.actualMm.y} × ${bc.actualMm.z} mm (max delta ${bc.maxDeltaMm} mm ≤ ${bc.toleranceMm} mm tolerance).`
          : `Resized to ${target.x} × ${target.y} × ${target.z} mm.`);
        app.toast('Structured axis resize rebuilt cleanly.', 'ok');
      } catch (err) {
        setError(err.message || 'Structured axis resize failed.');
      } finally {
        local.busy = false;
        resizeBtn.disabled = false;
      }
    }

    openBtn.addEventListener('click', () => {
      app.closeMenu();
      setError('');
      setStatus('');
      if (!sheet.open) sheet.showModal();
      loadScans().catch((err) => setError(err.message || 'Could not load scans.'));
    });
    selectEl.addEventListener('change', () => { local.selectedId = selectEl.value; renderSelectedScan(); });
    basisEl.addEventListener('change', () => applyBasisInputs(activeScan()));
    reviewAck.addEventListener('change', () => syncCreateGate(activeScan()));
    createBtn.addEventListener('click', () => { void createFromScan(); });
    resizeBtn.addEventListener('click', () => { void applyStructuredResize(); });
    sheet.addEventListener('click', (ev) => { if (ev.target === sheet && sheet.open) sheet.close(); });
    sheet.querySelector('[data-cs-close]')?.addEventListener('click', () => { if (sheet.open) sheet.close(); });

    return { open: () => openBtn.click(), refresh: loadScans };
  }

  window.CadScanRefUi = { initCadScanRef, groupScanArtifacts, computeConflicts };
})();
