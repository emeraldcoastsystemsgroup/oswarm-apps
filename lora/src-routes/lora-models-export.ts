export const VALID_MODEL_STATUSES = ['queued', 'training', 'trained', 'scored', 'failed'] as const;

type Request = import('express').Request;
type Response = import('express').Response;
type Router = import('express').Router;

export type LoraModelStatus = (typeof VALID_MODEL_STATUSES)[number];

export interface LoraModelExportFilters {
  subject: string;
  status: LoraModelStatus | '';
  activeOnly: boolean;
  minScore: number | null;
}

export interface LoraModelRow {
  subject?: unknown;
  display_name?: unknown;
  version?: unknown;
  status?: unknown;
  active?: unknown;
  overall?: unknown;
  identity_mean?: unknown;
  quality_mean?: unknown;
  min_cell?: unknown;
  weak_cells?: unknown;
  base_model?: unknown;
  dataset_count?: unknown;
  network_dim?: unknown;
  epochs?: unknown;
  steps?: unknown;
  final_loss?: unknown;
  duration_sec?: unknown;
  parent_version?: unknown;
  created_at?: unknown;
}

export interface LoraModelsSummary {
  subject: string | null;
  total: number;
  scoredCount: number;
  activeCount: number;
  byStatus: Record<LoraModelStatus | 'other', number>;
  bestVersion: { subject: string | null; version: number; overall: number } | null;
  averageOverall: number | null;
  averageIdentity: number | null;
  averageQuality: number | null;
  totalDurationSec: number;
}

export interface LoraModelsExportDeps {
  callerSub: (req: Request) => string | null;
  listOwnerModels: (ownerSub: string, subject: string) => Promise<{ subject: string | null; models: Array<Record<string, unknown>> } | null>;
  logger: { error: (meta: Record<string, unknown>, msg: string) => void };
}

const CSV_COLUMNS = [
  'subject', 'display_name', 'version', 'status', 'active',
  'overall', 'identity_mean', 'quality_mean', 'min_cell', 'weak_cells',
  'base_model', 'dataset_count', 'network_dim', 'epochs', 'steps',
  'final_loss', 'duration_sec', 'parent_version', 'created_at',
] as const;

function toFiniteNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function parseBoolParam(raw: unknown): boolean {
  const s = String(raw ?? '').trim().toLowerCase();
  return s === 'true' || s === '1' || s === 'yes';
}

/** Parse and validate query filters for model summary and CSV export. */
export function parseModelExportFilters(
  query: Record<string, unknown>,
): { ok: true; filters: LoraModelExportFilters } | { ok: false; error: string } {
  const subject = String(query.subject ?? '').trim();
  const statusRaw = String(query.status ?? '').trim().toLowerCase();
  if (statusRaw && !(VALID_MODEL_STATUSES as readonly string[]).includes(statusRaw)) {
    return { ok: false, error: 'invalid_status' };
  }
  const minRaw = String(query.minScore ?? '').trim();
  let minScore: number | null = null;
  if (minRaw) {
    const parsed = Number(minRaw);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1) {
      return { ok: false, error: 'invalid_min_score' };
    }
    minScore = parsed;
  }
  return {
    ok: true,
    filters: {
      subject,
      status: statusRaw as LoraModelStatus | '',
      activeOnly: parseBoolParam(query.activeOnly),
      minScore,
    },
  };
}

/** Filter owner model rows by status, active flag, and minimum overall score. */
export function filterLoraModels(
  models: LoraModelRow[],
  filters: LoraModelExportFilters,
): LoraModelRow[] {
  return models.filter((row) => {
    const status = String(row.status ?? '').trim().toLowerCase();
    if (filters.status && status !== filters.status) return false;
    if (filters.activeOnly && !row.active) return false;
    if (filters.minScore !== null) {
      const score = toFiniteNumber(row.overall);
      if (score === null || score < filters.minScore) return false;
    }
    return true;
  });
}

function meanOf(values: number[]): number | null {
  if (!values.length) return null;
  return round4(values.reduce((acc, n) => acc + n, 0) / values.length);
}

/** Compute aggregate counts, score averages, best version, and total training time. */
export function summarizeLoraModels(
  models: LoraModelRow[],
  subject: string | null,
): LoraModelsSummary {
  const byStatus: Record<LoraModelStatus | 'other', number> = {
    queued: 0, training: 0, trained: 0, scored: 0, failed: 0, other: 0,
  };
  const overalls: number[] = [];
  const identities: number[] = [];
  const qualities: number[] = [];
  let activeCount = 0;
  let totalDurationSec = 0;
  let bestVersion: LoraModelsSummary['bestVersion'] = null;

  for (const row of models) {
    const st = String(row.status ?? '').trim().toLowerCase();
    if (st in byStatus && st !== 'other') byStatus[st as LoraModelStatus] += 1;
    else byStatus.other += 1;
    if (row.active) activeCount += 1;
    const duration = toFiniteNumber(row.duration_sec);
    if (duration !== null && duration >= 0) totalDurationSec += duration;
    const ov = toFiniteNumber(row.overall);
    const id = toFiniteNumber(row.identity_mean);
    const ql = toFiniteNumber(row.quality_mean);
    if (id !== null) identities.push(id);
    if (ql !== null) qualities.push(ql);
    if (ov !== null) {
      overalls.push(ov);
      const ver = Number(row.version);
      if (Number.isInteger(ver) && (!bestVersion || ov > bestVersion.overall)) {
        bestVersion = { subject: row.subject ? String(row.subject) : subject, version: ver, overall: round4(ov) };
      }
    }
  }

  return {
    subject,
    total: models.length,
    scoredCount: overalls.length,
    activeCount,
    byStatus,
    bestVersion,
    averageOverall: meanOf(overalls),
    averageIdentity: meanOf(identities),
    averageQuality: meanOf(qualities),
    totalDurationSec: Math.round(totalDurationSec),
  };
}

/** Format one RFC-4180 CSV cell and neutralize spreadsheet formula prefixes. */
export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let text = String(value);
  if (/^[\s]*[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

function formatWeakCells(raw: unknown): string {
  if (!Array.isArray(raw)) return '';
  return raw
    .map((entry) => {
      if (entry && typeof entry === 'object' && 'value' in entry) {
        return String((entry as { value?: unknown }).value ?? '').trim();
      }
      return String(entry ?? '').trim();
    })
    .filter(Boolean)
    .join('; ');
}

function rowToCsvLine(row: LoraModelRow): string {
  const values: Record<(typeof CSV_COLUMNS)[number], unknown> = {
    subject: row.subject ?? '',
    display_name: row.display_name ?? '',
    version: row.version ?? '',
    status: row.status ?? '',
    active: row.active ? 'true' : 'false',
    overall: row.overall ?? '',
    identity_mean: row.identity_mean ?? '',
    quality_mean: row.quality_mean ?? '',
    min_cell: row.min_cell ?? '',
    weak_cells: formatWeakCells(row.weak_cells),
    base_model: row.base_model ?? '',
    dataset_count: row.dataset_count ?? '',
    network_dim: row.network_dim ?? '',
    epochs: row.epochs ?? '',
    steps: row.steps ?? '',
    final_loss: row.final_loss ?? '',
    duration_sec: row.duration_sec ?? '',
    parent_version: row.parent_version ?? '',
    created_at: row.created_at instanceof Date ? row.created_at.toISOString() : (row.created_at ?? ''),
  };
  return CSV_COLUMNS.map((col) => csvCell(values[col])).join(',');
}

/** Serialize LoRA model rows to RFC-4180 CSV with CRLF line endings. */
export function loraModelsToCsv(models: LoraModelRow[]): string {
  const header = CSV_COLUMNS.join(',');
  const lines = models.map(rowToCsvLine);
  return `${[header, ...lines].join('\r\n')}\r\n`;
}

const OVERRIDE_HEADERS = [
  'x-oshal-owner', 'x-owner', 'x-user-sub', 'x-caller-sub',
  'x-actor-sub', 'x-forwarded-user', 'x-impersonate-user',
] as const;

const ALLOWED_QUERY_KEYS = new Set(['subject', 'status', 'activeOnly', 'minScore']);

/** Return true when a request carries any caller-impersonation override header. */
export function hasOverrideHeader(req: { headers?: Record<string, unknown> }): boolean {
  const headers = req && req.headers ? req.headers : {};
  return OVERRIDE_HEADERS.some((name) => {
    const value = headers[name];
    return value !== undefined && String(value).trim() !== '';
  });
}

/** Strictly validate query parameters for JSON export, rejecting unknown or duplicate keys. */
export function parseStrictModelExportFilters(
  query: Record<string, unknown>,
): { ok: true; filters: LoraModelExportFilters } | { ok: false; error: string } {
  for (const [key, value] of Object.entries(query || {})) {
    if (!ALLOWED_QUERY_KEYS.has(key)) return { ok: false, error: 'unsupported_query_param' };
    if (Array.isArray(value)) return { ok: false, error: 'duplicate_query_param' };
  }
  return parseModelExportFilters(query || {});
}

/** Scrub bearer tokens, Hugging Face token shapes, and worker/callback secrets from exported text. */
export function scrubLoraText(value: unknown): string {
  return String(value ?? '')
    .replace(/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [redacted]')
    .replace(/\bhf_[A-Za-z0-9_-]{8,}\b/g, '[redacted-token]')
    .replace(/\b(?:callback_token|worker_token|hf_token|api_key|psk)\s*[:=]\s*[^\s,;]+/gi, '[redacted-secret]');
}

function safeExportFilename(subject: string, ext: 'csv' | 'json' = 'csv'): string {
  const slug = subject.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);
  return slug ? `lora-models-${slug}.${ext}` : `lora-models.${ext}`;
}

/** Build an allowlisted, owner- and credential-free structured JSON snapshot of trained LoRA versions. */
export function buildLoraModelsJsonExport(
  models: LoraModelRow[],
  filters: LoraModelExportFilters,
  subject: string | null,
  exportedAt = new Date().toISOString(),
): Record<string, unknown> {
  return {
    exportedAt,
    subject,
    filters,
    summary: summarizeLoraModels(models, subject),
    models: models.map((row) => ({
      subject: scrubLoraText(row.subject ?? ''),
      displayName: scrubLoraText(row.display_name ?? ''),
      version: toFiniteNumber(row.version),
      status: String(row.status ?? ''),
      active: Boolean(row.active),
      overall: toFiniteNumber(row.overall),
      identityMean: toFiniteNumber(row.identity_mean),
      qualityMean: toFiniteNumber(row.quality_mean),
      minCell: toFiniteNumber(row.min_cell),
      weakCells: formatWeakCells(row.weak_cells).split('; ').filter(Boolean).map(scrubLoraText),
      baseModel: row.base_model ? scrubLoraText(row.base_model) : null,
      datasetCount: toFiniteNumber(row.dataset_count),
      networkDim: toFiniteNumber(row.network_dim),
      epochs: toFiniteNumber(row.epochs),
      steps: toFiniteNumber(row.steps),
      finalLoss: toFiniteNumber(row.final_loss),
      durationSec: toFiniteNumber(row.duration_sec),
      parentVersion: toFiniteNumber(row.parent_version),
      createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : (row.created_at ? String(row.created_at) : null),
    })),
  };
}

async function loadFilteredModels(
  req: Request,
  res: Response,
  deps: LoraModelsExportDeps,
  strict = false,
): Promise<{ filters: LoraModelExportFilters; subject: string | null; models: LoraModelRow[] } | null> {
  const sub = deps.callerSub(req);
  if (!sub) { res.status(401).json({ error: 'not_authenticated' }); return null; }
  if (strict && hasOverrideHeader(req)) { res.status(400).json({ error: 'caller_override_refused' }); return null; }
  const parsed = strict
    ? parseStrictModelExportFilters(req.query as Record<string, unknown>)
    : parseModelExportFilters(req.query as Record<string, unknown>);
  if (!parsed.ok) { res.status(400).json({ error: parsed.error }); return null; }
  const listed = await deps.listOwnerModels(sub, parsed.filters.subject);
  if (!listed) { res.status(404).json({ error: 'character not found' }); return null; }
  return {
    filters: parsed.filters,
    subject: listed.subject,
    models: filterLoraModels(listed.models, parsed.filters),
  };
}

function registerLoraModelsSummaryRoute(router: Router, deps: LoraModelsExportDeps): void {
  router.get('/models/summary', async (req: Request, res: Response) => {
    try {
      const loaded = await loadFilteredModels(req, res, deps);
      if (!loaded) return;
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        filters: loaded.filters,
        summary: summarizeLoraModels(loaded.models, loaded.subject),
        models: loaded.models,
      });
    } catch (err) {
      deps.logger.error({ err }, 'summarize models failed');
      res.status(502).json({ error: (err as Error).message });
    }
  });
}

function registerLoraModelsCsvRoute(router: Router, deps: LoraModelsExportDeps): void {
  router.get('/models/export.csv', async (req: Request, res: Response) => {
    try {
      const loaded = await loadFilteredModels(req, res, deps);
      if (!loaded) return;
      const filename = safeExportFilename(loaded.filters.subject, 'csv');
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.send(loraModelsToCsv(loaded.models));
    } catch (err) {
      deps.logger.error({ err }, 'export models csv failed');
      res.status(502).json({ error: (err as Error).message });
    }
  });
}

function registerLoraModelsJsonRoute(router: Router, deps: LoraModelsExportDeps): void {
  router.get('/models/export.json', async (req: Request, res: Response) => {
    try {
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      const loaded = await loadFilteredModels(req, res, deps, true);
      if (!loaded) return;
      const filename = safeExportFilename(loaded.filters.subject, 'json');
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.send(`${JSON.stringify(buildLoraModelsJsonExport(loaded.models, loaded.filters, loaded.subject), null, 2)}\n`);
    } catch (err) {
      deps.logger.error({ err }, 'export models json failed');
      res.status(502).json({ error: (err as Error).message });
    }
  });
}

/** Mount owner-scoped GET/HEAD /models/summary, /models/export.csv, and /models/export.json routes. */
export function registerLoraModelsExportRoutes(router: Router, deps: LoraModelsExportDeps): void {
  registerLoraModelsSummaryRoute(router, deps);
  registerLoraModelsCsvRoute(router, deps);
  registerLoraModelsJsonRoute(router, deps);
}
