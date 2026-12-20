(function () {
  'use strict';

  const BASE = '/api/aero-lab';
  const REFERENCE_FLOATER_SNAPSHOT = {
    design_vector: { buoyancy_fraction: 0.8 },
    evaluation: {
      hybrid: { volume_m3: 1.369 },
      build: {
        massAllUpKg: 1.9981,
        massBreakdown: [
          { label: 'Structure + wing', kg: 1.12 },
          { label: 'Battery pack', kg: 0.3182 },
          { label: 'Propulsion + PV + payload', kg: 0.5599 },
        ],
      },
    },
  };

  function el(tag, attrs, kids) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k === 'text') node.textContent = v;
      else if (k === 'class') node.className = v;
      else if (v !== false && v !== null && v !== undefined) node.setAttribute(k, v === true ? '' : String(v));
    }
    for (const kid of kids || []) if (kid !== null && kid !== undefined) node.appendChild(typeof kid === 'string' ? document.createTextNode(kid) : kid);
    return node;
  }

  function collectDom() {
    const section = document.getElementById('certSection');
    if (!section) return null;
    return {
      section,
      runCertBtn: document.getElementById('btnRunCertify'),
      certOut: document.getElementById('certResults'),
      reliefEl: document.getElementById('bcRelief'),
      pressureEl: document.getElementById('bcPressurePa'),
      filmEl: document.getElementById('bcFilm'),
      densityEl: document.getElementById('bcDensity'),
      permEl: document.getElementById('bcPerm'),
      purityEl: document.getElementById('bcPurity'),
      massDeltaEl: document.getElementById('bcMassDeltaG'),
      checkBtn: document.getElementById('btnCheckBuildCert'),
      gateOut: document.getElementById('buildCertVerdict'),
    };
  }

  function renderPresetCertification(container, payload) {
    container.replaceChildren();
    const presets = Array.isArray(payload.presets) ? payload.presets : [];
    if (!presets.length) {
      container.appendChild(el('div', { class: 'note', text: 'Engine returned no preset records.' }));
      return;
    }
    const list = el('ul', { class: 'cert-list' });
    for (const p of presets) {
      const outcome = String(p.outcome || 'error');
      const codes = Array.isArray(p.reasons) && p.reasons.length ? p.reasons.join(', ') : (p.error || 'none');
      list.appendChild(el('li', { 'data-cert-preset': p.key, 'data-cert-outcome': outcome }, [
        el('span', { class: `v-chip ${outcome === 'pass' ? 'good' : 'fail'}`, text: `${p.key}: ${outcome.toUpperCase()}` }),
        el('span', { class: 'note', text: ` ${p.name || p.key} — reasons: ${codes}` }),
      ]));
    }
    container.appendChild(list);
    if (payload.fingerprint) {
      container.appendChild(el('div', { class: 'note', text: `Real-chain fingerprint: ${payload.fingerprint} (ideal /evaluate default unchanged).` }));
    }
  }

  function renderBuildGate(container, verdict) {
    container.replaceChildren();
    const ok = Boolean(verdict.certified);
    container.setAttribute('data-build-certified', ok ? 'true' : 'false');
    container.appendChild(el('div', { class: 'v-chips' }, [
      el('span', { class: `v-chip ${ok ? 'good' : 'fail'}`, text: ok ? 'CERTIFIED' : 'NOT CERTIFIED' }),
      ...Object.entries(verdict.classes || {}).map(([cls, st]) =>
        el('span', { class: `v-chip ${st === 'reconciled' || st === 'not-applicable' ? 'good' : 'fail'}`, text: `${cls}: ${st}` })),
    ]));
    if (Array.isArray(verdict.mismatches) && verdict.mismatches.length) {
      const ul = el('ul', { class: 'cert-list' });
      for (const m of verdict.mismatches) {
        ul.appendChild(el('li', { class: 'note', 'data-mismatch-code': m.code, text: `[${m.class}] ${m.code}` }));
      }
      container.appendChild(ul);
    } else {
      container.appendChild(el('div', { class: 'note', text: 'All applicable physical pressure, material, purity, and mass checks reconciled to the exported ledger.' }));
    }
  }

  function buildEvidencePayload(dom) {
    const relief = dom.reliefEl.value;
    const pVal = Number(dom.pressureEl.value);
    const deltaG = Number(dom.massDeltaEl.value || 0);
    const pressure = relief === 'superpressure_structure'
      ? { relief, rated_superpressure_Pa: pVal }
      : { relief, relief_setpoint_Pa: pVal };
    const lines = REFERENCE_FLOATER_SNAPSHOT.evaluation.build.massBreakdown.map((r, i) => ({
      label: r.label,
      mass_g: Math.round((r.kg * 1000 + (i === 0 ? deltaG : 0)) * 100) / 100,
    }));
    return {
      snapshot: REFERENCE_FLOATER_SNAPSHOT,
      evidence: {
        pressure,
        material: {
          film: dom.filmEl.value,
          areal_density_kg_m2: Number(dom.densityEl.value),
          he_permeability_25C_mol_m_s_Pa: Number(dom.permEl.value),
        },
        purity: { helium_purity_frac: Number(dom.purityEl.value) },
        mass: { weighed: lines },
      },
    };
  }

  async function runCertify(dom) {
    dom.runCertBtn.disabled = true;
    dom.certOut.replaceChildren(el('div', { class: 'note', text: 'Running real-chain preset certification on the engine…' }));
    try {
      const r = await fetch(`${BASE}/certify`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) {
        dom.certOut.replaceChildren(el('div', { class: 'note', text: data.reason || data.error || `Certify failed (HTTP ${r.status}).` }));
        return;
      }
      renderPresetCertification(dom.certOut, data);
    } catch (err) {
      dom.certOut.replaceChildren(el('div', { class: 'note', text: `Certify request failed: ${err.message}` }));
    } finally {
      dom.runCertBtn.disabled = false;
    }
  }

  async function runBuildGate(dom) {
    dom.checkBtn.disabled = true;
    try {
      const r = await fetch(`${BASE}/build-certification/reconcile`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(buildEvidencePayload(dom)),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) {
        dom.gateOut.replaceChildren(el('div', { class: 'note', text: data.message || data.error || `Gate check failed (HTTP ${r.status}).` }));
        return;
      }
      renderBuildGate(dom.gateOut, data);
    } catch (err) {
      dom.gateOut.replaceChildren(el('div', { class: 'note', text: `Build gate request failed: ${err.message}` }));
    } finally {
      dom.checkBtn.disabled = false;
    }
  }

  function initAeroCertUi() {
    const dom = collectDom();
    if (!dom) return;
    dom.runCertBtn.addEventListener('click', () => { void runCertify(dom); });
    dom.checkBtn.addEventListener('click', () => { void runBuildGate(dom); });
  }

  document.addEventListener('DOMContentLoaded', initAeroCertUi);
  window.AeroCertUi = { initAeroCertUi };
})();
