import { $, state, canEdit, dirty, api, jsonRequest, notify, handle, setSelection } from './editor-state.mjs';
import { saveProject } from './editor-projects.mjs';
import { serializeProject } from './model.mjs';

let searchTimer = null;
let placing = false;

async function placeStockItem(item, btn) {
  if (placing) return;
  if (!canEdit()) throw new Error('Your role does not allow adding images.');
  placing = true;
  if (btn) btn.disabled = true;
  $('stockStatus').textContent = `Placing "${item.title}" (${item.attribution?.licenseCode || 'licensed'})…`;
  try {
    if (!state.id || dirty()) await saveProject();
    const { project, layerId } = await api(
      `/projects/${state.id}/place-stock`,
      jsonRequest('POST', { stockId: item.id, baseRevision: state.revision }),
    );
    state.project = state.history.commit(project.document);
    state.revision = project.revision;
    state.saved = serializeProject(project.document);
    state.conflict = false;
    state.saveFailed = false;
    setSelection([layerId]);
    notify();
    if ($('stockDialog')?.open) $('stockDialog').close();
  } catch (failure) {
    $('stockStatus').textContent = failure.message;
  } finally {
    placing = false;
    if (btn) btn.disabled = !canEdit();
  }
}

function stockCard(item) {
  const card = document.createElement('article');
  card.className = 'uploaded-image-card stock-card';
  card.dataset.stockId = item.id;

  const img = document.createElement('img');
  img.src = item.previewUrl;
  img.alt = `${item.title} (${item.width} by ${item.height})`;
  img.loading = 'lazy';

  const title = document.createElement('strong');
  title.className = 'stock-title';
  title.textContent = item.title;

  const meta = document.createElement('small');
  const badge = item.attribution?.licenseCode || item.attribution?.license || 'CC0-1.0';
  meta.textContent = `${item.width} × ${item.height} · ${badge} · ${item.attribution?.author || ''}`;

  const place = document.createElement('button');
  place.type = 'button';
  place.textContent = 'Place on canvas';
  place.disabled = !canEdit() || placing;
  place.onclick = handle(() => placeStockItem(item, place));

  card.append(img, title, meta, place);
  return card;
}

async function refreshStockGrid() {
  const q = $('stockSearch')?.value?.trim() || '';
  const category = $('stockCategory')?.value?.trim() || '';
  const params = new URLSearchParams();
  if (q) params.set('query', q);
  if (category) params.set('category', category);
  $('stockStatus').textContent = 'Searching licensed stock images…';
  try {
    const queryStr = params.toString();
    const { items, license } = await api(`/stock${queryStr ? `?${queryStr}` : ''}`);
    $('stockGrid').replaceChildren(...items.map(stockCard));
    $('stockStatus').textContent = items.length
      ? `${items.length} licensed ${items.length === 1 ? 'image' : 'images'} · ${license?.license || 'CC0 1.0 Public Domain'}.`
      : 'No matching stock images. Try another keyword or category.';
  } catch (failure) {
    $('stockStatus').textContent = failure.message;
  }
}

/** @description Open the licensed stock catalog dialog and fetch matching items.
 * @returns {Promise<void>} */
export async function showStockDialog() {
  const dialog = $('stockDialog');
  if (!dialog) return;
  if ($('documentMenu')) $('documentMenu').open = false;
  if ($('insertMenu') && matchMedia('(max-width:800px)').matches) $('insertMenu').open = false;
  if (!dialog.open) dialog.showModal();
  await refreshStockGrid();
  $('stockSearch')?.focus({ preventScroll: true });
}

/** @description Bind stock image trigger buttons, search/category filters, and dialog close button.
 * @returns {void} */
export function bindStockDialog() {
  for (const id of ['browseStock', 'browseStockMenu']) {
    if ($(id)) $(id).onclick = handle(showStockDialog);
  }
  if ($('closeStockDialog')) $('closeStockDialog').onclick = () => $('stockDialog')?.close();
  if ($('stockCategory')) $('stockCategory').onchange = handle(refreshStockGrid);
  if ($('stockSearch')) {
    $('stockSearch').addEventListener('input', () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => { void refreshStockGrid(); }, 120);
    });
  }
}
