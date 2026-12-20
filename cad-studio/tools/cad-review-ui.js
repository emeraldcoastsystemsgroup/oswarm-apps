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

  function collectDom() {
    const sheet = document.getElementById('review-sheet');
    const openBtn = document.getElementById('open-review');
    if (!sheet || !openBtn) return null;
    return {
      sheet, openBtn,
      scanDevEl: document.getElementById('rev-scan-dev'),
      peerSel: document.getElementById('rev-compare-select'),
      compareBtn: document.getElementById('rev-compare-btn'),
      compareList: document.getElementById('rev-compare-list'),
      matSel: document.getElementById('rev-material'),
      loadSel: document.getElementById('rev-load-case'),
      forceEl: document.getElementById('rev-force-n'),
      analyzeBtn: document.getElementById('rev-analyze-btn'),
      analysisBox: document.getElementById('rev-analysis-result'),
      compatList: document.getElementById('rev-compat-list'),
      notesEl: document.getElementById('rev-release-notes'),
      releaseBtn: document.getElementById('rev-release-btn'),
      releaseList: document.getElementById('rev-release-list'),
      errorEl: document.getElementById('rev-error'),
    };
  }

  function renderAnalysisBox(box, analysis) {
    box.replaceChildren();
    if (!analysis) {
      box.appendChild(el('p', { class: 'small muted', text: 'No structural screening run recorded for this revision yet.' }));
      return;
    }
    const r = analysis.results;
    box.appendChild(el('div', { class: 'bom-row', 'data-analysis-verdict': r.verdict }, [
      el('div', { class: 'bom-row-head' }, [
        el('span', { class: `bom-kind ${r.verdict === 'pass' ? 'bom-kind-bought' : 'bom-kind-printed'}`, text: r.verdict.toUpperCase() }),
        el('strong', { text: `${analysis.material.label} · ${analysis.loadCase} · ${analysis.forceN} N` }),
      ]),
      el('div', { class: 'small', text: `Max stress ${r.maxStressMpa} MPa · Deflection ${r.maxDeflectionMm} mm · Safety factor ${r.safetyFactor} (yield ${analysis.material.yieldMpa} MPa)` }),
      el('div', { class: 'small muted', text: `Solver ${analysis.solverId} (${analysis.scope}; not full FEA) · BC ${analysis.boundaryCondition} · Evidence ${analysis.evidenceSha256.slice(0, 12)}` }),
    ]));
  }

  function renderReviewLists(dom, review, models) {
    dom.scanDevEl.textContent = review.scanDeviation
      ? review.scanDeviation.summary
      : 'No scan-reference provenance attached to this part.';
    dom.peerSel.replaceChildren();
    for (const m of models) {
      if (m.model_id !== review.modelId) {
        dom.peerSel.appendChild(el('option', { value: m.model_id, text: `${m.title} (r${m.revision})` }));
      }
    }
    dom.compareBtn.disabled = dom.peerSel.options.length === 0;
    dom.matSel.replaceChildren();
    for (const mat of review.materials || []) {
      dom.matSel.appendChild(el('option', { value: mat.id, text: `${mat.label} (${mat.yieldMpa} MPa)` }));
    }
    renderAnalysisBox(dom.analysisBox, review.latestAnalysis);
    dom.compatList.replaceChildren();
    for (const wf of review.specialistWorkflows || []) {
      dom.compatList.appendChild(el('li', { class: 'small muted', text: `${wf.label}: ${wf.ready ? 'ready via ADR-139' : 'build part first'} (${wf.acceptedMediaTypes.join(', ')})` }));
    }
    dom.releaseList.replaceChildren();
    for (const rel of (review.releases || []).slice(-5).reverse()) {
      dom.releaseList.appendChild(el('li', { class: 'small', 'data-release-tag': rel.releaseTag, text: `${rel.releaseTag} (r${rel.revision}) · ${rel.analysisVerdict} · ${rel.modelDigestSha256.slice(0, 12)}` }));
    }
    const blocked = review.state !== 'built' || (review.latestAnalysis && review.latestAnalysis.results.verdict === 'fail');
    dom.releaseBtn.disabled = Boolean(blocked);
  }

  function renderComparison(list, comparison) {
    list.replaceChildren();
    for (const c of comparison.candidates || []) {
      const sign = c.deltaMassG > 0 ? '+' : '';
      list.appendChild(el('li', { class: 'bom-row', 'data-compare-id': c.modelId }, [
        el('div', { class: 'bom-row-head' }, [
          el('span', { class: 'bom-kind bom-kind-printed', text: c.isBaseline ? 'BASE' : 'PEER' }),
          el('strong', { text: `${c.title} (r${c.revision})` }),
        ]),
        el('div', { class: 'small muted', text: `${c.extentsMm.x}×${c.extentsMm.y}×${c.extentsMm.z} mm · ${c.massG} g (${sign}${c.deltaMassG} g) · SF ${c.latestSafetyFactor ?? '—'}` }),
      ]));
    }
  }

  async function loadReview(app, dom, local) {
    const m = app.getModel();
    if (!m) { dom.errorEl.textContent = 'Open a CAD part first.'; dom.errorEl.hidden = false; return; }
    dom.errorEl.textContent = '';
    dom.errorEl.hidden = true;
    const [revOut, modOut] = await Promise.all([
      app.api(`/models/${encodeURIComponent(m.model_id)}/review`),
      app.api('/models'),
    ]);
    local.review = revOut.review;
    local.models = Array.isArray(modOut.models) ? modOut.models : [m];
    dom.compareList.replaceChildren();
    renderReviewLists(dom, local.review, local.models);
  }

  async function runCompare(app, dom, local) {
    const m = app.getModel();
    if (!m || !dom.peerSel.value || local.busy) return;
    local.busy = true;
    dom.errorEl.textContent = '';
    dom.errorEl.hidden = true;
    try {
      const out = await app.api(`/models/${encodeURIComponent(m.model_id)}/review/compare`, {
        method: 'POST',
        json: { candidateModelIds: [dom.peerSel.value] },
      });
      renderComparison(dom.compareList, out.comparison);
    } catch (err) {
      dom.errorEl.textContent = err.message || 'Candidate comparison failed.';
      dom.errorEl.hidden = false;
    } finally {
      local.busy = false;
    }
  }

  async function runAnalyze(app, dom, local) {
    const m = app.getModel();
    if (!m || local.busy) return;
    local.busy = true;
    dom.errorEl.textContent = '';
    dom.errorEl.hidden = true;
    try {
      const out = await app.api(`/models/${encodeURIComponent(m.model_id)}/review/analyze`, {
        method: 'POST',
        json: { materialId: dom.matSel.value, loadCase: dom.loadSel.value, forceN: Number(dom.forceEl.value) },
      });
      if (local.review) local.review.latestAnalysis = out.analysis;
      renderAnalysisBox(dom.analysisBox, out.analysis);
      dom.releaseBtn.disabled = out.analysis.results.verdict === 'fail';
    } catch (err) {
      dom.errorEl.textContent = err.message || 'Structural screening failed.';
      dom.errorEl.hidden = false;
    } finally {
      local.busy = false;
    }
  }

  async function runRelease(app, dom, local) {
    const m = app.getModel();
    if (!m || local.busy) return;
    local.busy = true;
    dom.releaseBtn.disabled = true;
    dom.errorEl.textContent = '';
    dom.errorEl.hidden = true;
    try {
      const out = await app.api(`/models/${encodeURIComponent(m.model_id)}/review/release`, {
        method: 'POST',
        json: { confirm: true, notes: dom.notesEl.value },
      });
      app.toast(`Revision ${out.release.releaseTag} released.`, 'ok');
      await loadReview(app, dom, local);
    } catch (err) {
      dom.errorEl.textContent = err.message || 'Revision release refused.';
      dom.errorEl.hidden = false;
      dom.releaseBtn.disabled = false;
    } finally {
      local.busy = false;
    }
  }

  function initCadReview(app) {
    const dom = collectDom();
    if (!dom || !app) return null;
    const local = { review: null, models: [], busy: false };
    dom.openBtn.addEventListener('click', () => {
      app.closeMenu();
      if (!dom.sheet.open) dom.sheet.showModal();
      loadReview(app, dom, local).catch((err) => { dom.errorEl.textContent = err.message || 'Could not load review.'; dom.errorEl.hidden = false; });
    });
    dom.compareBtn.addEventListener('click', () => { void runCompare(app, dom, local); });
    dom.analyzeBtn.addEventListener('click', () => { void runAnalyze(app, dom, local); });
    dom.releaseBtn.addEventListener('click', () => { void runRelease(app, dom, local); });
    dom.sheet.addEventListener('click', (ev) => { if (ev.target === dom.sheet && dom.sheet.open) dom.sheet.close(); });
    dom.sheet.querySelector('[data-cs-close]')?.addEventListener('click', () => { if (dom.sheet.open) dom.sheet.close(); });
    return { open: () => dom.openBtn.click(), refresh: () => loadReview(app, dom, local) };
  }

  window.CadReviewUi = { initCadReview };
})();
