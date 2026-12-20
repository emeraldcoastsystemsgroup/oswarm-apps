(function () {
  'use strict';

  const EXAMPLE_MASS_G = {
    'solar-panel': 180, 'electronics-enclosure': 140, gnss: 45, 'satellite-modem': 110, 'nav-light': 35,
    umbilical: 120, 'potted-termination': 25, 'wing-hinge': 15, 'rudder-actuator': 60,
    'spindle-generator': 160, battery: 420, 'flight-computer': 85, imu: 18, 'depth-sensor': 32, consumables: 55,
  };
  const EXAMPLE_CARRIER = {
    battery: 'float', 'flight-computer': 'float', imu: 'sub', 'depth-sensor': 'sub', consumables: 'float',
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
    const card = document.getElementById('displacement-check-card');
    if (!card) return null;
    return {
      card,
      rowsEl: document.getElementById('disp-check-rows'),
      loadExBtn: document.getElementById('disp-load-example'),
      runBtn: document.getElementById('disp-run-check'),
      verdictEl: document.getElementById('disp-verdict'),
      errorEl: document.getElementById('disp-error'),
    };
  }

  function renderOverrideRows(tbody, boughtRows) {
    tbody.replaceChildren();
    for (const row of boughtRows.filter((r) => r.derived !== 'ballast')) {
      const massInput = el('input', {
        type: 'number', min: '0.1', max: '50000', step: '0.1',
        placeholder: 'not published',
        'data-disp-mass': row.id,
        'aria-label': `${row.name} mass in grams`,
      });
      let carrierCell;
      if (row.carriedBy) {
        carrierCell = el('span', { class: 'note', text: row.carriedBy });
      } else {
        const sel = el('select', { 'data-disp-carrier': row.id, 'aria-label': `${row.name} body placement` }, [
          el('option', { value: '', text: 'Unplaced' }),
          el('option', { value: 'float', text: 'float' }),
          el('option', { value: 'sub', text: 'sub' }),
          el('option', { value: 'tether', text: 'tether' }),
        ]);
        carrierCell = sel;
      }
      tbody.appendChild(el('tr', { 'data-disp-row': row.id }, [
        el('td', { text: `${row.name} (×${row.qty})` }),
        el('td', {}, [carrierCell]),
        el('td', {}, [massInput]),
      ]));
    }
  }

  function renderVerdict(box, data) {
    box.replaceChildren();
    const b = data.budget || {};
    box.setAttribute('data-disp-status', String(b.status || 'unknown'));
    const statusText = String(b.status || 'unknown').toUpperCase();
    box.appendChild(el('p', {}, [
      el('span', { class: 'stage', text: statusText }),
      el('span', { class: 'note', text: ` ${b.why || ''}` }),
    ]));
    if (b.float && b.sub) {
      const figs = el('div', { class: 'figures' }, [
        el('div', { class: 'figure' }, [el('div', { class: 'v', text: `${b.float.demandsL.toFixed(2)} / ${b.float.enclosedL.toFixed(2)} L` }), el('div', { class: 'k', text: 'Float demand / enclosed' })]),
        el('div', { class: 'figure' }, [el('div', { class: 'v', text: `${b.float.reserveL.toFixed(2)} L` }), el('div', { class: 'k', text: 'Reserve buoyancy' })]),
        el('div', { class: 'figure' }, [el('div', { class: 'v', text: b.sub.ballastKg === null ? 'Too heavy' : `${b.sub.ballastKg.toFixed(2)} kg` }), el('div', { class: 'k', text: 'Derived lead ballast' })]),
        ...(b.sizing ? [el('div', { class: 'figure' }, [el('div', { class: 'v', text: `${Math.round(b.sizing.recomputedKmPerYear)} km/yr` }), el('div', { class: 'k', text: `Recomputed (sized ${Math.round(b.sizing.sizedKmPerYear)})` })])] : []),
      ]);
      box.appendChild(figs);
    }
  }

  function collectInputs(tbody) {
    const measuredMassG = {};
    const carriedBy = {};
    for (const inp of tbody.querySelectorAll('[data-disp-mass]')) {
      const v = inp.value.trim();
      if (v !== '') measuredMassG[inp.getAttribute('data-disp-mass')] = Number(v);
    }
    for (const sel of tbody.querySelectorAll('[data-disp-carrier]')) {
      if (sel.value) carriedBy[sel.getAttribute('data-disp-carrier')] = sel.value;
    }
    return { measuredMassG, carriedBy };
  }

  function applyExampleInputs(tbody) {
    for (const inp of tbody.querySelectorAll('[data-disp-mass]')) {
      const id = inp.getAttribute('data-disp-mass');
      if (EXAMPLE_MASS_G[id] !== undefined) inp.value = String(EXAMPLE_MASS_G[id]);
    }
    for (const sel of tbody.querySelectorAll('[data-disp-carrier]')) {
      const id = sel.getAttribute('data-disp-carrier');
      if (EXAMPLE_CARRIER[id]) sel.value = EXAMPLE_CARRIER[id];
    }
  }

  async function resolveVehicleAndParts() {
    const listRes = await fetch('/api/ocean-lab/vehicles');
    if (!listRes.ok) return null;
    const listData = await listRes.json();
    const vehicles = Array.isArray(listData.vehicles) ? listData.vehicles : [];
    if (!vehicles.length) return null;
    const vid = vehicles[0].vehicle?.vehicleId || vehicles[0].vehicleId;
    if (!vid) return null;
    const partsRes = await fetch(`/api/ocean-lab/vehicles/${encodeURIComponent(vid)}/parts`);
    if (!partsRes.ok) return null;
    const parts = await partsRes.json();
    return { vehicleId: vid, bought: Array.isArray(parts.bought) ? parts.bought : [] };
  }

  function initExplorerDisplacement() {
    const dom = collectDom();
    if (!dom) return;
    const local = { vehicleId: null, loaded: false };

    async function ensureLoaded() {
      const info = await resolveVehicleAndParts();
      if (!info) return;
      local.vehicleId = info.vehicleId;
      if (!local.loaded) {
        renderOverrideRows(dom.rowsEl, info.bought);
        local.loaded = true;
      }
    }

    dom.loadExBtn.addEventListener('click', () => {
      void ensureLoaded().then(() => { applyExampleInputs(dom.rowsEl); });
    });

    dom.runBtn.addEventListener('click', () => {
      dom.errorEl.hidden = true;
      void ensureLoaded().then(async () => {
        if (!local.vehicleId) { dom.errorEl.textContent = 'Create an Explorer vehicle first.'; dom.errorEl.hidden = false; return; }
        const body = collectInputs(dom.rowsEl);
        const r = await fetch(`/api/ocean-lab/vehicles/${encodeURIComponent(local.vehicleId)}/displacement-check`, {
          method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
        });
        const data = await r.json().catch(() => ({}));
        if (!r.ok) { dom.errorEl.textContent = data.message || data.error || `Check failed (HTTP ${r.status})`; dom.errorEl.hidden = false; return; }
        renderVerdict(dom.verdictEl, data);
      });
    });

    const partsTab = document.getElementById('tab-parts');
    if (partsTab) partsTab.addEventListener('click', () => { void ensureLoaded(); });
    void ensureLoaded();
  }

  window.ExplorerDisplacementUi = { initExplorerDisplacement };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initExplorerDisplacement);
  else initExplorerDisplacement();
})();
