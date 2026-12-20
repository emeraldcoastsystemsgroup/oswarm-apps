
export const MAX_SEARCH_QUERY = 128;
export const MAX_SEARCH_MATCHES = 200;
export const ANNOTATION_KINDS = Object.freeze(['text', 'highlight', 'underline', 'strikethrough', 'ink']);
const EXCERPT_RADIUS = 38;
const WORD_CHAR = /[A-Za-z0-9_]/;
const FORMULA_TRIGGER = /^[=+\-@\t\r]/;

/** Normalize a snippet around [start, end) into a clean single-line excerpt. */
export function buildExcerpt(text, start, end, radius = EXCERPT_RADIUS) {
  const from = Math.max(0, start - radius);
  const to = Math.min(text.length, end + radius);
  const body = text.slice(from, to).replace(/\s+/g, ' ').trim();
  return `${from > 0 ? '…' : ''}${body}${to < text.length ? '…' : ''}`;
}

/** Check whether a match span [start, end) sits on word boundaries when wholeWord is requested. */
function isWholeWordSpan(text, start, end) {
  const before = start > 0 ? text[start - 1] : '';
  const after = end < text.length ? text[end] : '';
  return !WORD_CHAR.test(before) && !WORD_CHAR.test(after);
}

/**
 * Search extracted PDF pages ({ page, text }) for literal occurrences of query.
 * Uses exact substring scanning (zero RegExp compilation of user input).
 */
export function searchDocumentPages(pages, rawQuery, options = {}) {
  const query = typeof rawQuery === 'string' ? rawQuery.trim() : '';
  if (!query || query.length > MAX_SEARCH_QUERY) {
    throw new TypeError(`Search query must be 1 to ${MAX_SEARCH_QUERY} characters`);
  }
  const caseSensitive = Boolean(options.caseSensitive);
  const wholeWord = Boolean(options.wholeWord);
  const maxMatches = Number.isInteger(options.maxMatches) && options.maxMatches > 0
    ? Math.min(options.maxMatches, MAX_SEARCH_MATCHES) : MAX_SEARCH_MATCHES;
  const needle = caseSensitive ? query : query.toLowerCase();
  const matches = [];
  const matchedPageSet = new Set();
  let totalMatches = 0;
  let truncated = false;

  for (const entry of Array.isArray(pages) ? pages : []) {
    const pageIndex = Number.isInteger(entry?.page) ? entry.page : 0;
    const text = typeof entry?.text === 'string' ? entry.text : '';
    const hay = caseSensitive ? text : text.toLowerCase();
    let pos = 0;
    while (pos <= hay.length - needle.length) {
      const idx = hay.indexOf(needle, pos);
      if (idx < 0) break;
      const end = idx + needle.length;
      pos = end;
      if (wholeWord && !isWholeWordSpan(text, idx, end)) continue;
      totalMatches += 1;
      matchedPageSet.add(pageIndex + 1);
      if (matches.length < maxMatches) {
        matches.push({
          page: pageIndex + 1, pageIndex, matchIndex: matches.length,
          start: idx, end, matchText: text.slice(idx, end), excerpt: buildExcerpt(text, idx, end),
        });
      } else {
        truncated = true;
      }
    }
  }
  return { query, caseSensitive, wholeWord, totalMatches, matchedPages: matchedPageSet.size, truncated, matches };
}

/** Escape one CSV field per RFC-4180 while neutralizing spreadsheet formula triggers in strings. */
export function formatCsvCell(value) {
  if (value === null || value === undefined || value === '') return '';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  let text = String(value).replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  if (FORMULA_TRIGGER.test(text)) text = `'${text}`;
  if (/[",\n]/.test(text)) return `"${text.replaceAll('"', '""')}"`;
  return text;
}

/** Validate optional annotation kind and text filter query inputs. */
export function normalizeAnnotationFilter(options = {}) {
  const rawKind = typeof options?.kind === 'string' ? options.kind.trim().toLowerCase() : '';
  if (rawKind && !ANNOTATION_KINDS.includes(rawKind)) {
    throw new TypeError(`Annotation kind must be one of: ${ANNOTATION_KINDS.join(', ')}`);
  }
  const rawQ = typeof options?.q === 'string' ? options.q.trim() : '';
  if (rawQ.length > MAX_SEARCH_QUERY) {
    throw new TypeError(`Annotation filter query must be at most ${MAX_SEARCH_QUERY} characters`);
  }
  return { kind: rawKind, q: rawQ };
}

/** Filter document annotations by optional kind and case-insensitive text/page substring. */
export function filterAnnotations(annotations, pages, options = {}) {
  const { kind, q } = normalizeAnnotationFilter(options);
  const pageNumberById = new Map((Array.isArray(pages) ? pages : []).map((p, idx) => [p.id, idx + 1]));
  const needle = q.toLowerCase();
  return (Array.isArray(annotations) ? annotations : []).filter(ann => {
    if (kind && String(ann?.kind ?? '').toLowerCase() !== kind) return false;
    if (!needle) return true;
    const pageNum = pageNumberById.get(ann?.page);
    const haystack = `page ${pageNum ?? ''} ${ann?.kind ?? ''} ${ann?.text ?? ''}`.toLowerCase();
    return haystack.includes(needle);
  });
}

function formatRectTuple(rawRect) {
  const rect = Array.isArray(rawRect) ? rawRect : [0, 0, 0, 0];
  return [0, 1, 2, 3].map(idx => (Number.isFinite(rect[idx]) ? Number(rect[idx].toFixed(2)) : 0));
}

/** Build a credential-free owner-scoped summary of a PDF document and its annotations. */
export function summarizeDocumentAnnotations(doc, options = {}) {
  const filter = normalizeAnnotationFilter(options);
  const pages = Array.isArray(doc?.model?.pages) ? doc.model.pages : [];
  const all = Array.isArray(doc?.model?.annotations) ? doc.model.annotations : [];
  const pageNumberById = new Map(pages.map((p, idx) => [p.id, idx + 1]));
  const countsByKind = Object.fromEntries(ANNOTATION_KINDS.map(k => [k, 0]));
  const pageCountMap = new Map(pages.map((p, idx) => [p.id, { page: idx + 1, pageId: p.id, count: 0 }]));
  for (const ann of all) {
    const k = String(ann?.kind ?? '').toLowerCase();
    if (Object.hasOwn(countsByKind, k)) countsByKind[k] += 1;
    const bucket = pageCountMap.get(ann?.page);
    if (bucket) bucket.count += 1;
  }
  const matched = filterAnnotations(all, pages, filter);
  return {
    documentId: doc?.id ?? null,
    title: String(doc?.title ?? ''),
    revision: Number.isInteger(doc?.revision) ? doc.revision : null,
    pageCount: pages.length,
    totalAnnotations: all.length,
    filteredCount: matched.length,
    countsByKind,
    countsByPage: [...pageCountMap.values()].filter(entry => entry.count > 0),
    activeFilter: filter,
    annotations: matched.map(ann => ({
      pageNumber: pageNumberById.get(ann.page) ?? null,
      pageId: ann.page ?? '',
      id: ann.id ?? '',
      kind: ann.kind ?? '',
      color: ann.color ? `#${ann.color}` : '',
      text: ann.text ?? '',
      rect: formatRectTuple(ann.rect),
    })),
  };
}

/** Build a formula-safe RFC-4180 CSV audit report of annotations on a saved PDF document. */
export function buildAnnotationsCsv(doc, options = {}) {
  const header = 'page_number,page_id,annotation_id,kind,color,text,rect_x0,rect_y0,rect_x1,rect_y1';
  const pages = Array.isArray(doc?.model?.pages) ? doc.model.pages : [];
  const pageNumberById = new Map(pages.map((p, idx) => [p.id, idx + 1]));
  const annotations = filterAnnotations(doc?.model?.annotations, pages, options);
  const rows = annotations.map(ann => {
    const rect = formatRectTuple(ann.rect);
    return [
      pageNumberById.get(ann.page) ?? '',
      ann.page ?? '',
      ann.id ?? '',
      ann.kind ?? '',
      ann.color ? `#${ann.color}` : '',
      ann.text ?? '',
      rect[0], rect[1], rect[2], rect[3],
    ].map(formatCsvCell).join(',');
  });
  return `${[header, ...rows].join('\r\n')}\r\n`;
}

/** Render a credential-free UTF-8 JSON audit report of annotations on a saved PDF document. */
export function buildAnnotationsJson(doc, options = {}) {
  return `${JSON.stringify(summarizeDocumentAnnotations(doc, options), null, 2)}\n`;
}

function safeDocumentSlug(title) {
  return String(title ?? '')
    .toLowerCase()
    .replace(/\.pdf$/i, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'document';
}

/** Build a safe ASCII download filename for a PDF document's annotations CSV. */
export function annotationsCsvFilename(title) {
  return `${safeDocumentSlug(title)}-annotations.csv`;
}

/** Build a safe ASCII download filename for a PDF document's annotations JSON. */
export function annotationsJsonFilename(title) {
  return `${safeDocumentSlug(title)}-annotations.json`;
}
