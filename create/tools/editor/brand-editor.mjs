import { $, state, edit, commitDocument, notify, subscribe, handle, api, canEdit } from './editor-state.mjs';
import { BRAND_ROLES, BRAND_ROLE_LABELS, BRAND_FONTS, validateBrandKit, logoAssetId, applyBrandToProject } from './brand-kit.mjs';
import { FONT_CATALOG, registerUploadedFonts, registerUploadedFontFace, normalizeFontFamilyName } from './font-library.mjs';
import { LIMITS } from './model.mjs';

const brand = { kit: null, available: false, logo: null, signature: '' };
const customFontState = { uploaded: [], loaded: false };
const BASIC_FONTS = [['sans-serif', 'Sans serif'], ['serif', 'Serif'], ['monospace', 'Monospace']];

/** @description The saved kit, or null when the person has none or may not read it.
 * @returns {object|null} Validated kit. */
export function brandKit() { return brand.kit; }

/** @description The kit a template should wear: only while the gallery's "Show in my brand" switch is on.
 * @returns {object|null} Validated kit or null. */
export function templateBrandKit() { return brand.kit && $('brandTemplates')?.checked ? brand.kit : null; }

/** @description Decoded logo keyed by its asset ID, for painting branded thumbnails.
 * @returns {Map<string,HTMLImageElement>} Empty without a decoded logo. */
export function brandImages() { return brand.kit?.logo && brand.logo ? new Map([[logoAssetId(brand.kit), brand.logo]]) : new Map(); }

function navigate(tool, query = '') {
  const embedded = (() => { try { return window.parent && window.parent !== window; } catch { return false; } })();
  if (embedded) window.parent.postMessage({ type: 'app-navigate', tool, ...(query ? { query } : {}) }, window.location.origin);
  else window.location.assign('/api/create/brand');
}

function decodeLogo(logo) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => (image.naturalWidth === logo.width && image.naturalHeight === logo.height ? resolve(image) : reject(new Error('Logo size changed')));
    image.onerror = () => reject(new Error('Logo unavailable')); image.src = logo.src;
  });
}

function swatches(kit) {
  return [...BRAND_ROLES.map(role => ({ label: BRAND_ROLE_LABELS[role], hex: kit.colors[role] })), ...kit.extras.map(extra => ({ label: extra.name, hex: extra.hex }))];
}

/** A swatch recolors the selected text, shape or drawing; with nothing selected it fills the canvas. */
function applySwatch(hex) {
  const layer = state.project.layers.find(item => item.id === state.selected);
  if (!layer) { edit({ type: 'project', patch: { background: hex } }); return; }
  if (layer.locked) throw new Error('Unlock this layer before editing it.');
  if (layer.type === 'image') throw new Error('Choose a text, shape or drawing layer to recolor.');
  edit({ type: 'update', id: layer.id, patch: layer.type === 'freehand' ? { stroke: hex } : { fill: hex } });
}

/** The logo is already an image the person owns: it joins the canvas as a layer with no new upload. */
function addLogo() {
  const kit = brand.kit, project = state.project;
  if (!kit?.logo) return;
  if (!canEdit()) throw new Error('Your role does not allow adding images.');
  const id = logoAssetId(kit), known = Object.hasOwn(project.images, id);
  if (project.layers.length >= LIMITS.layers || (!known && Object.keys(project.images).length >= LIMITS.images)) throw new Error('This project has reached its layer or image limit.');
  const scale = Math.min(project.width * 0.22 / kit.logo.width, project.height * 0.18 / kit.logo.height, 1);
  const w = kit.logo.width * scale, h = kit.logo.height * scale, margin = Math.round(Math.min(project.width, project.height) * 0.05);
  const layer = { id: crypto.randomUUID(), type: 'image', name: 'Brand logo', assetId: id, x: project.width - w - margin, y: margin, w, h };
  edit({ type: 'add', layer, ...(known ? {} : { images: { [id]: { ...kit.logo } } }) });
  state.selected = layer.id; notify();
}

/** Apply the saved brand kit across canvas, shapes, text and logo in one undoable step. */
function applyBrand() {
  const kit = brand.kit;
  if (!kit) return;
  if (!canEdit()) throw new Error('Your role does not allow changing this project.');
  const { project } = applyBrandToProject(state.project, kit);
  commitDocument(project);
}

function renderSwatches(kit) {
  const signature = JSON.stringify(kit);
  if (signature === brand.signature) return;
  brand.signature = signature;
  $('brandSwatches').replaceChildren(...swatches(kit).map(swatch => {
    const button = document.createElement('button'); button.type = 'button'; button.dataset.brandColor = swatch.hex;
    button.style.background = swatch.hex; button.title = `${swatch.label} · ${swatch.hex}`; button.setAttribute('aria-label', `Apply ${swatch.label} ${swatch.hex}`);
    button.onclick = handle(() => applySwatch(swatch.hex)); return button;
  }));
}

function renderPanel() {
  $('brandPanel').hidden = !brand.available;
  $('brandSetup').hidden = !brand.available || Boolean(brand.kit); $('brandTools').hidden = !brand.kit;
  if (!brand.kit) return;
  renderSwatches(brand.kit);
  for (const button of $('brandSwatches').children) button.disabled = !canEdit();
  if ($('applyBrandBtn')) $('applyBrandBtn').disabled = !canEdit() || state.loading || state.saving;
  $('addLogo').hidden = !brand.kit.logo; $('addLogo').disabled = !canEdit() || state.loading || state.saving;
}

/** @description The Font field's choices: uploaded custom fonts first, then brand faces, basic families, and the curated font library; the layer's own face always has an entry.
 * @param {string} current The selected text layer's font family.
 * @returns {{value:string,label:string}[]} Choices for the shared inspector's select. */
export function fontChoices(current) {
  const kit = brand.kit, brandFaces = kit ? [...new Set([kit.fonts.heading, kit.fonts.body])] : [];
  const label = face => (kit && face === kit.fonts.heading ? `${face} · brand heading` : `${face} · brand body`);
  const seen = new Set();
  const choices = [];
  const add = (value, text) => { if (!seen.has(value)) { seen.add(value); choices.push({ value, label: text }); } };
  for (const font of customFontState.uploaded) add(font.family, `${font.family} · uploaded`);
  for (const face of brandFaces) add(face, label(face));
  for (const [value, text] of BASIC_FONTS) add(value, text);
  for (const entry of FONT_CATALOG) add(entry.family, `${entry.family} · ${entry.category}`);
  for (const face of BRAND_FONTS) add(face, face);
  if (current && !seen.has(current)) choices.unshift({ value: current, label: current });
  return choices;
}

/** Return the caller's currently loaded uploaded custom fonts. */
export function uploadedFonts() { return customFontState.uploaded.slice(); }

function renderFontsDialog() {
  const upList = $('uploadedFontsList'), libList = $('builtinFontsList');
  if (!upList || !libList) return;
  if (!customFontState.uploaded.length) {
    const empty = document.createElement('p'); empty.className = 'hint'; empty.textContent = 'No custom fonts uploaded yet.';
    upList.replaceChildren(empty);
  } else {
    upList.replaceChildren(...customFontState.uploaded.map(font => {
      const row = document.createElement('div'); row.className = 'font-list-row';
      const name = document.createElement('span'); name.textContent = `${font.family} (${font.format.toUpperCase()})`;
      name.style.fontFamily = `"${font.family}", sans-serif`;
      const useBtn = document.createElement('button'); useBtn.type = 'button'; useBtn.textContent = 'Apply';
      useBtn.disabled = !canEdit();
      useBtn.onclick = handle(() => applyFontToSelected(font.family));
      const delBtn = document.createElement('button'); delBtn.type = 'button'; delBtn.textContent = 'Remove';
      delBtn.disabled = !state.permissions.delete;
      delBtn.onclick = handle(() => deleteUploadedFont(font.id));
      row.append(name, useBtn, delBtn);
      return row;
    }));
  }
  libList.replaceChildren(...FONT_CATALOG.map(entry => {
    const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'font-catalog-item';
    btn.textContent = `${entry.family} · ${entry.category}`;
    btn.style.fontFamily = `"${entry.family}", ${entry.fallback}`;
    btn.disabled = !canEdit();
    btn.onclick = handle(() => applyFontToSelected(entry.family));
    return btn;
  }));
}

function applyFontToSelected(family) {
  const layer = state.project.layers.find(item => item.id === state.selected);
  if (!layer || layer.type !== 'text') throw new Error('Select a text layer first to apply a font.');
  if (layer.locked) throw new Error('Unlock this layer before changing its font.');
  edit({ type: 'update', id: layer.id, patch: { fontFamily: family } });
  $('fontsDialog')?.close();
}

async function deleteUploadedFont(fontId) {
  await api(`/fonts/${encodeURIComponent(fontId)}`, { method: 'DELETE' });
  customFontState.uploaded = customFontState.uploaded.filter(f => f.id !== fontId);
  renderFontsDialog(); notify();
}

async function uploadCustomFont() {
  const status = $('fontsDialogStatus'), fileInput = $('fontUploadFile'), nameInput = $('fontUploadName'), rights = $('fontUploadRights');
  const file = fileInput?.files?.[0];
  if (!file) throw new Error('Choose a .ttf, .otf, .woff, or .woff2 font file first.');
  if (!rights?.checked) throw new Error('Confirm that you have the right to use this font before uploading.');
  const fallbackName = file.name.replace(/\.[^.]+$/, '').replace(/[^A-Za-z0-9 _-]+/g, ' ').trim();
  const family = normalizeFontFamilyName(nameInput?.value?.trim() || fallbackName);
  const form = new FormData();
  form.append('font', file); form.append('family', family); form.append('rightsConfirmed', 'true');
  if (status) status.textContent = `Uploading ${family}…`;
  const { font } = await api('/fonts', { method: 'POST', body: form });
  await registerUploadedFontFace(font).catch(() => {});
  customFontState.uploaded = [font, ...customFontState.uploaded.filter(f => f.id !== font.id)];
  if (nameInput) nameInput.value = '';
  if (fileInput) fileInput.value = '';
  if (rights) rights.checked = false;
  if (status) status.textContent = `Uploaded ${font.family} (${font.format.toUpperCase()}) and loaded it into the editor.`;
  renderFontsDialog(); notify();
}

/** @description Load the signed-in person's uploaded custom fonts and register them as FontFaces. */
export async function loadCustomFonts() {
  if (!state.fontsEnabled || !state.permissions.read) return;
  try {
    const result = await api('/fonts');
    customFontState.uploaded = Array.isArray(result.uploaded) ? result.uploaded : [];
    customFontState.loaded = true;
    await registerUploadedFonts(customFontState.uploaded);
    renderFontsDialog(); notify();
  } catch (failure) {
    console.warn('[Create] Custom fonts are unavailable here; built-in fonts remain available.', failure?.status ?? '');
  }
}

/** @description Bind the accessible Manage fonts dialog (#manageFonts / #fontsDialog). */
export function bindFontsDialog() {
  const openBtn = $('manageFonts'), dialog = $('fontsDialog');
  if (!openBtn || !dialog) return;
  openBtn.onclick = () => {
    renderFontsDialog();
    if ($('fontsDialogStatus')) $('fontsDialogStatus').textContent = '';
    dialog.showModal();
  };
  if ($('closeFontsDialog')) $('closeFontsDialog').onclick = () => dialog.close();
  if ($('uploadFontBtn')) $('uploadFontBtn').onclick = handle(uploadCustomFont);
  subscribe(() => {
    const selected = state.project.layers.find(item => item.id === state.selected);
    openBtn.hidden = !state.fontsEnabled;
    openBtn.disabled = state.loading || state.saving;
    if ($('uploadFontBtn')) $('uploadFontBtn').disabled = !canEdit() || !state.fontsEnabled;
    if (selected?.type === 'text' && dialog.open) renderFontsDialog();
  });
}

/** @description Read the kit once per editor visit. A person without brand access, or a failed read,
 * leaves the editor exactly as it was.
 * @returns {Promise<void>} Settles after the panel, fonts and gallery switch reflect the kit. */
export async function loadBrand() {
  try {
    const result = await api('/brand-kit');
    brand.available = true; brand.kit = result.kit ? validateBrandKit(result.kit) : null;
    if (brand.kit?.logo) brand.logo = await decodeLogo(brand.kit.logo).catch(() => null);
  } catch (failure) {
    brand.available = false; brand.kit = null;
    console.warn('[Create] The brand kit is unavailable here; editing continues without it.', failure?.status ?? '');
  }
  $('brandTemplateToggle').hidden = !brand.kit;
  renderPanel(); notify();
}

/** @description Bind the brand panel once; it re-renders with every editor state change. */
export function bindBrand() {
  if ($('applyBrandBtn')) $('applyBrandBtn').onclick = handle(applyBrand);
  $('addLogo').onclick = handle(addLogo);
  $('editBrand').onclick = () => navigate('create-brand'); $('setupBrand').onclick = () => navigate('create-brand');
  subscribe(() => { if (brand.available) renderPanel(); });
}
