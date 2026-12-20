export const VALID_FILE_CATEGORIES = ['all', 'notes', 'documents', 'media', 'other'] as const;
export const VALID_FILE_SORTS = ['name', 'size-desc', 'size-asc'] as const;

export type FileCategoryFilter = (typeof VALID_FILE_CATEGORIES)[number];
export type FileCategory = Exclude<FileCategoryFilter, 'all'>;
export type FileSortOrder = (typeof VALID_FILE_SORTS)[number];

export interface LocalInventoryFile {
  name: string;
  size: number;
  downloadUrl?: string;
}

export interface LocalInventoryFilters {
  q: string;
  ext: FileCategoryFilter;
  sort: FileSortOrder;
}

export interface LocalInventorySummary {
  totalFiles: number;
  matchedFiles: number;
  totalBytes: number;
  matchedBytes: number;
  limitBytes: number;
  usedPct: number;
  byCategory: Record<FileCategory, number>;
}

const VALID_EXT_SET = new Set<string>(VALID_FILE_CATEGORIES);
const VALID_SORT_SET = new Set<string>(VALID_FILE_SORTS);
const ALLOWED_FILTER_KEYS = new Set(['q', 'ext', 'sort']);
const OVERRIDE_HEADERS = ['x-oshal-tenant-id', 'x-tenant-id', 'x-oshal-owner', 'x-oshal-principal-id'];
const MAX_NOTES_EXPORT_COUNT = 50;
const MAX_NOTES_EXPORT_BYTES = 1024 * 1024;
const NOTE_EXT = /\.(txt|md)$/i;
const DOC_EXT = /\.(pdf|doc|docx|xls|xlsx|ppt|pptx|csv|tsv|json|yaml|yml|xml|html|rtf|odt|ods|odp)$/i;
const MEDIA_EXT = /\.(png|jpg|jpeg|webp|svg|gif)$/i;
const FORMULA_PREFIX = /^[\t\r ]*[=+\-@]|^[\t\r]/;

/** Classify a local file name into notes, documents, media, or other. */
export function fileCategory(name: unknown): FileCategory {
  const s = String(name || '').trim();
  if (NOTE_EXT.test(s)) return 'notes';
  if (DOC_EXT.test(s)) return 'documents';
  if (MEDIA_EXT.test(s)) return 'media';
  return 'other';
}

/** Validate and normalize q, ext, and sort query parameters for local inventory reads. */
export function parseInventoryFilters(
  query: Record<string, unknown> | undefined,
): { ok: true; filters: LocalInventoryFilters } | { ok: false; error: string } {
  const rawExt = query?.ext === undefined || query?.ext === null || query?.ext === ''
    ? 'all'
    : String(query.ext).trim().toLowerCase();
  if (!VALID_EXT_SET.has(rawExt)) {
    return { ok: false, error: `Invalid category filter. Allowed values: ${VALID_FILE_CATEGORIES.join(', ')}.` };
  }
  const rawSort = query?.sort === undefined || query?.sort === null || query?.sort === ''
    ? 'name'
    : String(query.sort).trim().toLowerCase();
  if (!VALID_SORT_SET.has(rawSort)) {
    return { ok: false, error: `Invalid sort order. Allowed values: ${VALID_FILE_SORTS.join(', ')}.` };
  }
  const q = typeof query?.q === 'string' ? query.q.trim().slice(0, 120) : '';
  return { ok: true, filters: { q, ext: rawExt as FileCategoryFilter, sort: rawSort as FileSortOrder } };
}

/** Filter and sort local files without mutating the source array. */
export function filterAndSortLocalFiles(
  files: LocalInventoryFile[],
  filters: LocalInventoryFilters,
): Array<LocalInventoryFile & { category: FileCategory }> {
  const needle = filters.q.toLowerCase();
  const matched = (Array.isArray(files) ? files : [])
    .map((f) => ({
      name: String(f.name || ''),
      size: Number.isFinite(Number(f.size)) ? Math.max(0, Number(f.size)) : 0,
      ...(f.downloadUrl ? { downloadUrl: String(f.downloadUrl) } : {}),
      category: fileCategory(f.name),
    }))
    .filter((f) => {
      if (filters.ext !== 'all' && f.category !== filters.ext) return false;
      if (!needle) return true;
      return f.name.toLowerCase().includes(needle) || f.category.includes(needle);
    });

  return matched.sort((a, b) => {
    if (filters.sort === 'size-desc') return b.size - a.size || a.name.localeCompare(b.name);
    if (filters.sort === 'size-asc') return a.size - b.size || a.name.localeCompare(b.name);
    return a.name.toLowerCase().localeCompare(b.name.toLowerCase());
  });
}

/** Compute quota usage and per-category counts for Open Swarm local storage. */
export function summarizeLocalInventory(
  allFiles: LocalInventoryFile[],
  filteredFiles: LocalInventoryFile[],
  limitBytes: number,
): LocalInventorySummary {
  const byCategory: Record<FileCategory, number> = { notes: 0, documents: 0, media: 0, other: 0 };
  let totalBytes = 0;
  for (const file of Array.isArray(allFiles) ? allFiles : []) {
    byCategory[fileCategory(file.name)] += 1;
    totalBytes += Number.isFinite(Number(file.size)) ? Math.max(0, Number(file.size)) : 0;
  }
  const matchedBytes = (Array.isArray(filteredFiles) ? filteredFiles : []).reduce(
    (sum, f) => sum + (Number.isFinite(Number(f.size)) ? Math.max(0, Number(f.size)) : 0),
    0,
  );
  const safeLimit = limitBytes > 0 ? limitBytes : 1;
  const usedPct = Math.min(100, Math.round((totalBytes / safeLimit) * 1000) / 10);
  return {
    totalFiles: (allFiles || []).length,
    matchedFiles: (filteredFiles || []).length,
    totalBytes,
    matchedBytes,
    limitBytes,
    usedPct,
    byCategory,
  };
}

/** Format byte sizes as readable text for CSV rows. */
export function formatInventoryBytes(bytes: number): string {
  const n = Number.isFinite(Number(bytes)) && Number(bytes) >= 0 ? Number(bytes) : 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

/** RFC-4180 CSV encoder neutralizing spreadsheet formula prefixes. */
export function csvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const safe = FORMULA_PREFIX.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** Serialize filtered Open Swarm local files to formula-safe RFC-4180 CSV. */
export function localFilesToCsv(files: Array<LocalInventoryFile & { category?: FileCategory }>): string {
  const header = ['File Name', 'Category', 'Size (Bytes)', 'Size', 'Download Path'].join(',');
  const lines = (Array.isArray(files) ? files : []).map((file) => {
    const category = file.category || fileCategory(file.name);
    const link = file.downloadUrl || `/api/storage/local/download?name=${encodeURIComponent(file.name)}`;
    return [
      csvCell(file.name),
      csvCell(category),
      csvCell(file.size),
      csvCell(formatInventoryBytes(file.size)),
      csvCell(link),
    ].join(',');
  });
  return [header, ...lines].join('\r\n') + '\r\n';
}

/** Resolve the signed-in caller subject from req.oidc. */
function authenticatedSub(req: any): string | null {
  const sub = req?.oidc?.user?.sub;
  return sub ? String(sub) : null;
}

/** Reject client-supplied identity override headers on read-only export routes. */
function hasOverrideHeader(req: any): boolean {
  const headers = req?.headers || {};
  return OVERRIDE_HEADERS.some((k) => headers[k] !== undefined && String(headers[k]).trim() !== '');
}

/** Reject unexpected query parameters on strict export endpoints. */
export function parseStrictInventoryFilters(
  query: Record<string, unknown> | undefined,
): { ok: true; filters: LocalInventoryFilters } | { ok: false; error: string } {
  for (const key of Object.keys(query || {})) {
    if (!ALLOWED_FILTER_KEYS.has(key)) return { ok: false, error: `Unsupported query parameter: ${key}.` };
  }
  return parseInventoryFilters(query);
}

/** Validate optional q query parameter for the Open Swarm local notes Markdown export. */
export function parseNotesExportQuery(
  query: Record<string, unknown> | undefined,
): { ok: true; q: string } | { ok: false; error: string } {
  for (const key of Object.keys(query || {})) {
    if (key !== 'q') return { ok: false, error: `Unsupported query parameter: ${key}.` };
  }
  const raw = query?.q;
  if (raw === undefined || raw === null || raw === '') return { ok: true, q: '' };
  if (typeof raw !== 'string' || raw.length > 120) return { ok: false, error: 'Search query must be 120 characters or fewer.' };
  return { ok: true, q: raw.trim() };
}

/** Build a strictly allowlisted JSON inventory snapshot for Open Swarm local files. */
export function buildLocalInventoryJson(
  allFiles: LocalInventoryFile[],
  filteredFiles: Array<LocalInventoryFile & { category?: FileCategory }>,
  filters: LocalInventoryFilters,
  limitBytes: number,
  exportedAt?: string,
) {
  return {
    exportedAt: exportedAt || new Date().toISOString(),
    filters,
    summary: summarizeLocalInventory(allFiles, filteredFiles, limitBytes),
    files: (filteredFiles || []).map((file) => {
      const category = file.category || fileCategory(file.name);
      return {
        name: String(file.name || ''),
        category,
        sizeBytes: Number.isFinite(Number(file.size)) ? Math.max(0, Number(file.size)) : 0,
        sizeLabel: formatInventoryBytes(file.size),
        downloadPath: file.downloadUrl || `/api/storage/local/download?name=${encodeURIComponent(file.name)}`,
      };
    }),
  };
}

/** Render caller-owned Open Swarm local text/Markdown notes into a single Markdown bundle. */
export function localNotesToMarkdown(
  notes: Array<{ name: string; size: number; text: string }>,
  opts: { q?: string; exportedAt?: string } = {},
): string {
  const lines: string[] = [
    '# Open Swarm Local Notes',
    '',
    `Exported: ${opts.exportedAt || new Date().toISOString()}`,
  ];
  const q = String(opts.q || '').trim();
  if (q) lines.push(`Filter: ${q}`);
  lines.push('');
  if (!Array.isArray(notes) || notes.length === 0) {
    lines.push(q ? '_No saved notes match this filter._' : '_No saved notes in your Open Swarm local store yet._', '');
    return `${lines.join('\n').trimEnd()}\n`;
  }
  for (const n of notes) {
    lines.push(`## ${n.name}`, '', `_Size: ${formatInventoryBytes(n.size)}_`, '', String(n.text || '').trimEnd(), '');
  }
  return `${lines.join('\n').trimEnd()}\n`;
}

export interface LocalInventoryExportDeps {
  listForCaller: (sub: string) => Promise<LocalInventoryFile[]>;
  readNoteForCaller?: (sub: string, name: string) => Promise<{ name: string; size: number; text: string }>;
}

function registerJsonExportRoute(
  router: { get: (path: string, handler: (req: any, res: any) => Promise<void>) => void },
  deps: LocalInventoryExportDeps,
  limitBytes: number,
): void {
  router.get('/local/export.json', async (req: any, res: any) => {
    const sub = authenticatedSub(req);
    if (!sub) { res.status(401).json({ error: 'not_authenticated' }); return; }
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (hasOverrideHeader(req)) { res.status(400).json({ error: 'caller_override_refused' }); return; }
    const parsed = parseStrictInventoryFilters(req.query);
    if (!parsed.ok) { res.status(400).json({ error: parsed.error }); return; }
    try {
      const allFiles = await deps.listForCaller(sub);
      const files = filterAndSortLocalFiles(allFiles, parsed.filters);
      const payload = buildLocalInventoryJson(allFiles, files, parsed.filters, limitBytes);
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="open-swarm-local-files.json"');
      res.status(200).send(`${JSON.stringify(payload, null, 2)}\n`);
    } catch {
      res.status(503).json({ error: 'Your Open Swarm local files cannot be exported right now.' });
    }
  });
}

function registerNotesMarkdownExportRoute(
  router: { get: (path: string, handler: (req: any, res: any) => Promise<void>) => void },
  deps: LocalInventoryExportDeps,
): void {
  router.get('/local/notes/export.md', async (req: any, res: any) => {
    const sub = authenticatedSub(req);
    if (!sub) { res.status(401).json({ error: 'not_authenticated' }); return; }
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (hasOverrideHeader(req)) { res.status(400).json({ error: 'caller_override_refused' }); return; }
    const parsed = parseNotesExportQuery(req.query);
    if (!parsed.ok) { res.status(400).json({ error: parsed.error }); return; }
    try {
      const allFiles = await deps.listForCaller(sub);
      const matched = filterAndSortLocalFiles(allFiles, { q: parsed.q, ext: 'notes', sort: 'name' }).slice(0, MAX_NOTES_EXPORT_COUNT);
      const notes: Array<{ name: string; size: number; text: string }> = [];
      let totalBytes = 0;
      for (const f of matched) {
        if (!deps.readNoteForCaller || totalBytes + f.size > MAX_NOTES_EXPORT_BYTES) continue;
        const note = await deps.readNoteForCaller(sub, f.name);
        totalBytes += note.size;
        notes.push(note);
      }
      res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="open-swarm-local-notes.md"');
      res.status(200).send(localNotesToMarkdown(notes, { q: parsed.q }));
    } catch {
      res.status(503).json({ error: 'Your Open Swarm local notes cannot be exported right now.' });
    }
  });
}

/** Mount read-only GET /local/summary, /local/export.csv, /local/export.json, and /local/notes/export.md on /api/storage. */
export function registerLocalInventoryExportRoutes(
  router: { get: (path: string, handler: (req: any, res: any) => Promise<void>) => void },
  depsOrList: ((sub: string) => Promise<LocalInventoryFile[]>) | LocalInventoryExportDeps,
  limitBytes: number,
): void {
  const deps: LocalInventoryExportDeps = typeof depsOrList === 'function' ? { listForCaller: depsOrList } : depsOrList;
  router.get('/local/summary', async (req: any, res: any) => {
    const sub = authenticatedSub(req);
    if (!sub) { res.status(401).json({ error: 'not_authenticated' }); return; }
    res.setHeader('Cache-Control', 'no-store');
    const parsed = parseInventoryFilters(req.query);
    if (!parsed.ok) { res.status(400).json({ error: parsed.error }); return; }
    try {
      const allFiles = await deps.listForCaller(sub);
      const files = filterAndSortLocalFiles(allFiles, parsed.filters);
      const summary = summarizeLocalInventory(allFiles, files, limitBytes);
      res.json({ files, summary, filters: parsed.filters });
    } catch {
      res.status(503).json({ error: 'Your Open Swarm local files cannot be summarized right now.' });
    }
  });

  router.get('/local/export.csv', async (req: any, res: any) => {
    const sub = authenticatedSub(req);
    if (!sub) { res.status(401).json({ error: 'not_authenticated' }); return; }
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const parsed = parseInventoryFilters(req.query);
    if (!parsed.ok) { res.status(400).json({ error: parsed.error }); return; }
    try {
      const allFiles = await deps.listForCaller(sub);
      const files = filterAndSortLocalFiles(allFiles, parsed.filters);
      const csv = localFilesToCsv(files);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="open-swarm-local-files.csv"');
      res.status(200).send(csv);
    } catch {
      res.status(503).json({ error: 'Your Open Swarm local files cannot be exported right now.' });
    }
  });

  registerJsonExportRoute(router, deps, limitBytes);
  registerNotesMarkdownExportRoute(router, deps);
}
