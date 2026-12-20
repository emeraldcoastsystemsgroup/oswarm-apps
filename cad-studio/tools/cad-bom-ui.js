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

  function formatDims(dims) {
    if (!dims || typeof dims !== 'object') return '—';
    const entries = Object.entries(dims);
    if (!entries.length) return '—';
    return entries.map(([k, v]) => `${k}: ${v} mm`).join(' · ');
  }

  function readFileBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Could not read the selected STEP file.'));
      reader.onload = () => {
        const result = String(reader.result || '');
        const comma = result.indexOf(',');
        resolve(comma >= 0 ? result.slice(comma + 1) : result);
      };
      reader.readAsDataURL(file);
    });
  }

  function renderBomRow(row, handlers) {
    const badge = el('span', { class: `bom-kind bom-kind-${row.kind}`, text: row.kind === 'printed' ? 'Printed' : 'Bought' });
    const titleBits = [badge, el('strong', { text: row.name }), el('span', { class: 'small muted', text: `×${row.qty}` })];
    const meta = [
      `Dimensions: ${formatDims(row.dimensionsMm)}`,
      row.totalMassG !== null ? `Mass: ${row.totalMassG} g` : 'Mass: —',
      row.totalApproxUsd !== null ? `Est. $${row.totalApproxUsd.toFixed(2)}` : 'Printed in-house',
    ].join(' · ');
    const kids = [
      el('div', { class: 'bom-row-head' }, titleBits),
      el('div', { class: 'small muted', text: meta }),
      el('div', { class: 'small muted', text: row.source }),
    ];
    if (row.sourceUrl) {
      kids.push(el('a', { class: 'link bom-src-link', href: row.sourceUrl, target: '_blank', rel: 'noopener noreferrer', text: 'Reference source URL' }));
    }
    if (row.kind === 'bought') {
      const actions = [];
      if (row.stepAttached && row.step && row.stepUrl) {
        actions.push(el('span', { class: 'bom-step-badge', 'data-step-sha': row.step.sha256.slice(0, 12), text: `STEP: ${row.step.filename} (${row.step.sha256.slice(0, 8)})` }));
        actions.push(el('a', { class: 'link bom-step-dl', href: row.stepUrl, download: row.step.filename, text: 'Download STEP' }));
      } else {
        actions.push(el('span', { class: 'small muted', text: 'No STEP attached' }));
      }
      const fileInput = el('input', {
        type: 'file',
        accept: '.step,.stp',
        class: 'bom-step-input',
        'data-bom-step-part': row.id,
        'aria-label': `Attach STEP for ${row.name}`,
      });
      fileInput.addEventListener('change', () => {
        const file = fileInput.files && fileInput.files[0];
        fileInput.value = '';
        if (file) void handlers.attachStep(row.id, file);
      });
      actions.push(el('label', { class: 'ghost bom-upload-label' }, ['Attach STEP', fileInput]));
      actions.push(el('button', { type: 'button', class: 'ghost bom-remove-btn', 'data-bom-remove': row.id, text: 'Remove', onclick: () => void handlers.removeBought(row.id) }));
      kids.push(el('div', { class: 'bom-row-actions' }, actions));
    }
    return el('li', { class: 'bom-row', 'data-bom-kind': row.kind, 'data-bom-id': row.id }, kids);
  }

  function initCadBom(app) {
    const sheet = document.getElementById('bom-sheet');
    const openBtn = document.getElementById('open-bom');
    if (!sheet || !openBtn || !app) return null;

    const policyEl = document.getElementById('bom-policy');
    const selectEl = document.getElementById('bom-part-select');
    const qtyEl = document.getElementById('bom-qty-input');
    const addBtn = document.getElementById('bom-add-btn');
    const rowsEl = document.getElementById('bom-rows');
    const totalsEl = document.getElementById('bom-totals');
    const errorEl = document.getElementById('bom-error');

    const local = { catalog: null, bom: null, busy: false };

    function setError(msg) {
      errorEl.textContent = msg || '';
      errorEl.hidden = !msg;
    }

    function renderCatalogSelect(catalog) {
      selectEl.replaceChildren();
      if (!catalog || !catalog.available || !catalog.parts.length) {
        selectEl.appendChild(el('option', { value: '', text: catalog?.reason || 'Circuit Lab catalog unavailable' }));
        addBtn.disabled = true;
        return;
      }
      for (const part of catalog.parts) {
        selectEl.appendChild(el('option', { value: part.id, text: `${part.name} · ${part.massG} g · ~$${part.approxUsd.toFixed(2)}` }));
      }
      addBtn.disabled = false;
    }

    function renderBom(bom) {
      local.bom = bom;
      policyEl.textContent = bom.automatedRetrieval
        ? `Manual STEP upload (${bom.automatedRetrieval.vendor} API retrieval is off: ${bom.automatedRetrieval.reason})`
        : '';
      rowsEl.replaceChildren();
      const handlers = { attachStep, removeBought };
      for (const row of bom.rows || []) rowsEl.appendChild(renderBomRow(row, handlers));
      const t = bom.totals || { printedCount: 0, boughtLineCount: 0, boughtQty: 0, stepAttachedCount: 0, totalMassG: 0, totalApproxUsd: 0 };
      totalsEl.textContent = `${t.printedCount} printed · ${t.boughtLineCount} bought line${t.boughtLineCount === 1 ? '' : 's'} (${t.boughtQty} pcs, ${t.stepAttachedCount} STEP attached) · total mass ${t.totalMassG} g · bought est. $${Number(t.totalApproxUsd).toFixed(2)}`;
    }

    async function refresh() {
      const model = app.getModel();
      if (!model) { setError('Open a CAD part first.'); return; }
      setError('');
      const [catalog, bom] = await Promise.all([
        app.api('/bought-catalog'),
        app.api(`/models/${encodeURIComponent(model.model_id)}/bom`),
      ]);
      local.catalog = catalog;
      renderCatalogSelect(catalog);
      renderBom(bom);
    }

    async function addBought() {
      const model = app.getModel();
      if (!model || local.busy || !selectEl.value) return;
      local.busy = true;
      addBtn.disabled = true;
      setError('');
      try {
        const qty = Number(qtyEl.value || 1);
        const out = await app.api(`/models/${encodeURIComponent(model.model_id)}/bom/bought`, {
          method: 'POST',
          json: { partId: selectEl.value, qty },
        });
        renderBom(out.bom);
        app.toast('Bought part added to Bill of Materials.', 'ok');
      } catch (err) {
        setError(err.message || 'Could not add bought part.');
      } finally {
        local.busy = false;
        addBtn.disabled = !(local.catalog && local.catalog.available);
      }
    }

    async function removeBought(partId) {
      const model = app.getModel();
      if (!model || local.busy) return;
      local.busy = true;
      setError('');
      try {
        const out = await app.api(`/models/${encodeURIComponent(model.model_id)}/bom/bought/${encodeURIComponent(partId)}`, { method: 'DELETE' });
        renderBom(out.bom);
        app.toast('Bought part removed.', 'ok');
      } catch (err) {
        setError(err.message || 'Could not remove bought part.');
      } finally {
        local.busy = false;
      }
    }

    async function attachStep(partId, file) {
      const model = app.getModel();
      if (!model || local.busy) return;
      local.busy = true;
      setError('');
      try {
        const stepBase64 = await readFileBase64(file);
        const out = await app.api(`/models/${encodeURIComponent(model.model_id)}/bom/bought/${encodeURIComponent(partId)}/step`, {
          method: 'POST',
          json: { filename: file.name, stepBase64 },
        });
        renderBom(out.bom);
        app.toast(`Attached ${out.attachment.filename}.`, 'ok');
      } catch (err) {
        setError(err.message || 'Could not attach STEP file.');
      } finally {
        local.busy = false;
      }
    }

    openBtn.addEventListener('click', () => {
      app.closeMenu();
      setError('');
      if (!sheet.open) sheet.showModal();
      refresh().catch((err) => setError(err.message || 'Could not load Bill of Materials.'));
    });
    addBtn.addEventListener('click', () => { void addBought(); });
    sheet.addEventListener('click', (ev) => { if (ev.target === sheet && sheet.open) sheet.close(); });
    sheet.querySelector('[data-cs-close]')?.addEventListener('click', () => { if (sheet.open) sheet.close(); });

    return { open: () => openBtn.click(), refresh };
  }

  window.CadBomUi = { initCadBom };
})();
