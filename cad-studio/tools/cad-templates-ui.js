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

  function initCadTemplates(app) {
    const sheet = document.getElementById('template-sheet');
    const openBtn = document.getElementById('open-templates');
    if (!sheet || !openBtn || !app) return null;

    const tabsEl = document.getElementById('template-tabs');
    const descEl = document.getElementById('template-desc');
    const titleEl = document.getElementById('template-title-input');
    const fieldsEl = document.getElementById('template-fields');
    const summaryEl = document.getElementById('template-summary');
    const errorEl = document.getElementById('template-error');
    const checkBtn = document.getElementById('template-preview-btn');
    const createBtn = document.getElementById('template-create-btn');

    const local = { templates: [], activeId: null, values: {}, busy: false };

    function setError(msg) {
      errorEl.textContent = msg || '';
      errorEl.hidden = !msg;
    }

    function setSummary(text) {
      summaryEl.textContent = text || '';
      summaryEl.hidden = !text;
    }

    function activeTemplate() {
      return local.templates.find((t) => t.id === local.activeId) || local.templates[0] || null;
    }

    function readFormParams(tpl) {
      const out = {};
      for (const p of tpl.params) {
        const input = fieldsEl.querySelector(`input[data-tpl-param="${p.key}"]`);
        out[p.key] = input ? Number(input.value) : p.defaultValue;
      }
      return out;
    }

    function renderFields(tpl) {
      descEl.textContent = tpl.summary;
      titleEl.value = tpl.defaultTitle;
      setError('');
      setSummary('');
      fieldsEl.replaceChildren();
      for (const p of tpl.params) {
        const val = local.values[tpl.id]?.[p.key] ?? p.defaultValue;
        const input = el('input', {
          type: 'number',
          step: String(p.step),
          min: String(p.min),
          max: String(p.max),
          value: String(val),
          'data-tpl-param': p.key,
          'aria-label': `${p.label} (${p.unit})`,
        });
        input.addEventListener('input', () => {
          local.values[tpl.id] = { ...(local.values[tpl.id] || {}), [p.key]: Number(input.value) };
          setError('');
        });
        const label = el('label', { class: 'tpl-field' }, [
          el('span', { class: 'small', text: `${p.label} (${p.unit})` }),
          input,
        ]);
        fieldsEl.appendChild(label);
      }
    }

    function renderTabs() {
      tabsEl.replaceChildren();
      for (const tpl of local.templates) {
        const selected = tpl.id === local.activeId;
        const btn = el('button', {
          type: 'button',
          class: 'ghost tpl-tab',
          role: 'tab',
          'aria-selected': selected ? 'true' : 'false',
          'data-template-id': tpl.id,
          text: tpl.name,
          onclick: () => selectTemplate(tpl.id),
        });
        tabsEl.appendChild(btn);
      }
    }

    function selectTemplate(id) {
      local.activeId = id;
      const tpl = activeTemplate();
      if (!tpl) return;
      renderTabs();
      renderFields(tpl);
    }

    async function loadTemplates() {
      const caps = app.getState().capabilities;
      if (caps && Array.isArray(caps.templates) && caps.templates.length) {
        local.templates = caps.templates;
      } else {
        const out = await app.api('/templates');
        local.templates = Array.isArray(out.templates) ? out.templates : [];
      }
      if (!local.templates.length) {
        setError('No part templates are available right now.');
        return;
      }
      if (!local.activeId || !local.templates.some((t) => t.id === local.activeId)) {
        local.activeId = local.templates[0].id;
      }
      selectTemplate(local.activeId);
    }

    async function previewActive() {
      const tpl = activeTemplate();
      if (!tpl || local.busy) return;
      setError('');
      try {
        const out = await app.api(`/templates/${encodeURIComponent(tpl.id)}/preview`, {
          method: 'POST',
          json: { title: titleEl.value.trim(), params: readFormParams(tpl) },
        });
        const ext = out.summary.extentsMm.join(' × ');
        const note = out.summary.notes.join(' · ');
        setSummary(`Valid: ${ext} mm · min wall ${out.summary.minWallMm} mm · ${out.summary.featureCount} feature${out.summary.featureCount === 1 ? '' : 's'} (${note}).`);
      } catch (err) {
        setSummary('');
        setError(err.message || 'Template parameters violate geometric constraints.');
      }
    }

    async function createActive() {
      const tpl = activeTemplate();
      if (!tpl || local.busy) return;
      local.busy = true;
      createBtn.disabled = true;
      createBtn.textContent = 'Creating…';
      setError('');
      try {
        const out = await app.api('/models', {
          method: 'POST',
          json: { title: titleEl.value.trim() || tpl.defaultTitle, templateId: tpl.id, templateParams: readFormParams(tpl) },
        });
        if (sheet.open) sheet.close();
        await app.openCreatedModel(out);
      } catch (err) {
        setError(err.message || 'Could not create part from template.');
      } finally {
        local.busy = false;
        createBtn.disabled = false;
        createBtn.textContent = 'Create part';
      }
    }

    openBtn.addEventListener('click', () => {
      app.closeMenu();
      setError('');
      setSummary('');
      if (!sheet.open) sheet.showModal();
      loadTemplates().catch((err) => setError(err.message || 'Could not load templates.'));
    });
    checkBtn.addEventListener('click', () => { void previewActive(); });
    createBtn.addEventListener('click', () => { void createActive(); });
    sheet.addEventListener('click', (ev) => { if (ev.target === sheet && sheet.open) sheet.close(); });
    sheet.querySelector('[data-cs-close]')?.addEventListener('click', () => { if (sheet.open) sheet.close(); });

    return { open: () => openBtn.click(), selectTemplate };
  }

  window.CadTemplatesUi = { initCadTemplates };
})();
