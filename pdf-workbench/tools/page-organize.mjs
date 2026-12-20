/**
 * Page organization helpers for PDF Workbench (CREATE-TOOL-PDF-WORKBENCH-09):
 * selective 1-based page-range parsing, drag-and-drop reorder indexing,
 * positional source insertion, and bi-directional 90-degree rotation builders.
 *
 */

const MAX_DOCUMENT_PAGES = 32;

/** Parse 1-based page ranges like "2-3" or "1, 4-5" into 0-based indices, or undefined for all pages. */
export function parsePageRanges(spec, maxPages) {
  const text = String(spec ?? '').trim();
  if (!text || text.toLowerCase() === 'all') return undefined;
  const limit = Number.isInteger(maxPages) && maxPages > 0 ? maxPages : MAX_DOCUMENT_PAGES;
  const out = [];
  for (const rawPart of text.split(',')) {
    const part = rawPart.trim();
    if (!part) throw new Error('Enter page numbers like "2-3" or "1, 3-5".');
    const rangeMatch = /^([1-9][0-9]*)\s*-\s*([1-9][0-9]*)$/.exec(part);
    if (rangeMatch) {
      const start = Number(rangeMatch[1]), end = Number(rangeMatch[2]);
      if (start > end) throw new Error(`Page range "${part}" must go from lower to higher page.`);
      if (end > limit) throw new Error(`Page ${end} exceeds the source's ${limit} page(s).`);
      for (let p = start; p <= end; p++) out.push(p - 1);
      continue;
    }
    if (!/^[1-9][0-9]*$/.test(part)) throw new Error(`Invalid page selector "${part}". Use numbers like "2-3".`);
    const single = Number(part);
    if (single > limit) throw new Error(`Page ${single} exceeds the source's ${limit} page(s).`);
    out.push(single - 1);
  }
  if (!out.length) throw new Error('Choose at least one page to insert.');
  if (out.length > MAX_DOCUMENT_PAGES) throw new Error(`Cannot insert more than ${MAX_DOCUMENT_PAGES} pages at once.`);
  return out;
}

/** Move a page from fromIndex into toIndex (e.g., page 5 before page 2: fromIndex=4, toIndex=1). */
export function reorderPageIds(pageIds, fromIndex, toIndex) {
  if (!Array.isArray(pageIds) || !pageIds.length) throw new Error('No pages to reorder.');
  if (!Number.isInteger(fromIndex) || fromIndex < 0 || fromIndex >= pageIds.length) {
    throw new Error('Choose a valid source page to move.');
  }
  if (!Number.isInteger(toIndex) || toIndex < 0 || toIndex >= pageIds.length) {
    throw new Error('Choose a valid target position.');
  }
  const next = [...pageIds];
  if (fromIndex === toIndex) return next;
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

/** Resolve an insertion position selector into a 0..pageCount splice index. */
export function resolveInsertPosition(mode, pageCount, selectedIndices = []) {
  const total = Math.max(0, Number(pageCount) || 0);
  const spec = String(mode || 'end').trim();
  if (spec === 'start') return 0;
  if (spec === 'end') return total;
  if (spec === 'before-selected') return selectedIndices.length ? Math.max(0, selectedIndices[0]) : 0;
  if (spec === 'after-selected') return selectedIndices.length ? Math.min(total, selectedIndices[selectedIndices.length - 1] + 1) : total;
  const afterMatch = /^after:([1-9][0-9]*)$/.exec(spec);
  if (afterMatch) return Math.min(total, Number(afterMatch[1]));
  throw new Error(`Unsupported insertion position "${spec}".`);
}

/** Build closed rotate operations in either direction (right = 90° CW, left = 270° CCW). */
export function buildRotateOperations(pageIds, direction = 'right') {
  if (!Array.isArray(pageIds) || !pageIds.length) throw new Error('Select a page.');
  if (direction !== 'left' && direction !== 'right') throw new Error('Rotation direction must be left or right.');
  const degrees = direction === 'left' ? 270 : 90;
  return pageIds.map((page) => ({ op: 'rotate', page, degrees }));
}

/** Build a validated closed merge operation inserting chosen pages at a specific position. */
export function buildInsertSourceOperation({ sourceId, sourcePageCount, pageSpec = '', position, currentPageCount }) {
  if (typeof sourceId !== 'string' || !sourceId.trim()) throw new Error('Choose a source PDF to insert pages from.');
  const total = Math.max(0, Number(currentPageCount) || 0);
  if (!Number.isInteger(position) || position < 0 || position > total) {
    throw new Error('Choose a valid insertion position.');
  }
  const indices = parsePageRanges(pageSpec, sourcePageCount);
  const incomingCount = indices ? indices.length : (Number(sourcePageCount) || 1);
  if (total + incomingCount > MAX_DOCUMENT_PAGES) {
    throw new Error(`Inserting ${incomingCount} page(s) would exceed the ${MAX_DOCUMENT_PAGES}-page document limit.`);
  }
  return indices ? { op: 'merge', source: sourceId, indices, position } : { op: 'merge', source: sourceId, position };
}
