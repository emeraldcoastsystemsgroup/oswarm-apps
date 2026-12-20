export const VALID_PRINT_STATES = [
  'awaiting_approval',
  'ingested',
  'partially_ingested',
  'rejected',
  'failed',
] as const;

export const VALID_PRINT_SOURCES = ['printer', 'artifact', 'direct'] as const;
export const PRINT_EXPORT_SCHEMA = 'oshal.print-ingest.documents.v1';
export const PRINT_SUMMARY_SCHEMA = 'oshal.print-ingest.summary.v1';
export const CALLER_OVERRIDE_HEADERS = [
  'x-oshal-user-sub',
  'x-user-sub',
  'x-owner-sub',
  'x-forwarded-user',
  'x-tenant-id',
  'x-act-as',
] as const;
const ALLOWED_QUERY_KEYS = new Set(['state', 'source', 'q']);

type Request = import('express').Request;
type Response = import('express').Response;
type Router = import('express').Router;

import fs from 'node:fs';

export type PrintDocState = (typeof VALID_PRINT_STATES)[number];
export type PrintDocSource = (typeof VALID_PRINT_SOURCES)[number];

export interface PrintExportFilters {
  state: PrintDocState | '';
  source: PrintDocSource | '';
  q: string;
}

export interface PresentedIntake {
  intakeId?: unknown;
  title?: unknown;
  state?: unknown;
  textChars?: unknown;
  sidecar?: Record<string, unknown> | null;
  fanout?: Array<{ label?: unknown; ok?: unknown; error?: unknown }> | null;
  createdAt?: unknown;
  decidedAt?: unknown;
}

export interface PrintInboxSummary {
  total: number;
  awaitingCount: number;
  filedCount: number;
  partialOrFailedCount: number;
  rejectedCount: number;
  printerSourceCount: number;
  totalChars: number;
  totalFiledCopies: number;
  byState: Record<PrintDocState | 'other', number>;
  bySource: Record<PrintDocSource, number>;
}

export interface PrintExportDeps {
  callerSub: (req: Request) => string | null;
  listOwnerDocuments: (ownerSub: string) => Promise<PresentedIntake[]>;
  resolveUiFile: (filename: string) => string | null;
}

const CSV_COLUMNS = [
  'intake_id', 'title', 'state', 'source', 'originating_computer', 'printer_name',
  'text_chars', 'destinations_filed', 'destinations_failed', 'created_at', 'decided_at',
] as const;

/** Normalize the intake source label from an untrusted sidecar payload. */
export function resolveIntakeSource(sidecar: Record<string, unknown> | null | undefined): PrintDocSource {
  if (!sidecar || typeof sidecar !== 'object') return 'direct';
  if (sidecar.source === 'printer') return 'printer';
  if (sidecar.source === 'artifact' || sidecar.artifactRef) return 'artifact';
  return 'direct';
}

/** Detect any caller-override header attempting to spoof owner or tenant scope. */
export function findCallerOverrideHeader(headers: Record<string, unknown> | undefined): string | null {
  if (!headers || typeof headers !== 'object') return null;
  const lowered = new Map<string, unknown>();
  for (const [key, val] of Object.entries(headers)) lowered.set(key.toLowerCase(), val);
  for (const forbidden of CALLER_OVERRIDE_HEADERS) {
    const val = lowered.get(forbidden);
    if (typeof val === 'string' && val.trim().length > 0) return forbidden;
    if (Array.isArray(val) && val.some((entry) => typeof entry === 'string' && entry.trim().length > 0)) {
      return forbidden;
    }
  }
  return null;
}

/** Parse and strictly validate allowlisted query parameters for inbox summary and exports. */
export function parsePrintExportFilters(
  query: Record<string, unknown>,
): { ok: true; filters: PrintExportFilters } | { ok: false; error: string } {
  if (query && typeof query === 'object') {
    for (const [key, val] of Object.entries(query)) {
      if (!ALLOWED_QUERY_KEYS.has(key)) return { ok: false, error: 'unsupported_query_param' };
      if (Array.isArray(val)) return { ok: false, error: 'invalid_query_param' };
    }
  }
  const stateRaw = String(query?.state ?? '').trim().toLowerCase();
  if (stateRaw && !(VALID_PRINT_STATES as readonly string[]).includes(stateRaw)) {
    return { ok: false, error: 'invalid_state' };
  }
  const sourceRaw = String(query?.source ?? '').trim().toLowerCase();
  if (sourceRaw && !(VALID_PRINT_SOURCES as readonly string[]).includes(sourceRaw)) {
    return { ok: false, error: 'invalid_source' };
  }
  const q = String(query?.q ?? '').trim().slice(0, 120);
  return {
    ok: true,
    filters: {
      state: stateRaw as PrintDocState | '',
      source: sourceRaw as PrintDocSource | '',
      q,
    },
  };
}

/** Filter presented intake documents by state, source, and keyword search. */
export function filterPrintDocuments(
  docs: PresentedIntake[],
  filters: PrintExportFilters,
): PresentedIntake[] {
  const needle = filters.q.toLowerCase();
  return docs.filter((doc) => {
    const st = String(doc.state ?? '').trim().toLowerCase();
    const src = resolveIntakeSource(doc.sidecar);
    if (filters.state && st !== filters.state) return false;
    if (filters.source && src !== filters.source) return false;
    if (!needle) return true;
    const sc = doc.sidecar || {};
    const labels = Array.isArray(doc.fanout) ? doc.fanout.map((c) => String(c.label ?? '')).join(' ') : '';
    const hay = `${doc.title ?? ''} ${doc.intakeId ?? ''} ${st} ${src} ${sc.printerName ?? ''} ${sc.originatingComputer ?? ''} ${labels}`.toLowerCase();
    return hay.includes(needle);
  });
}

/** Compute aggregate counts, character totals, and filed copy totals for the owner's inbox. */
export function summarizePrintDocuments(docs: PresentedIntake[]): PrintInboxSummary {
  const byState: Record<PrintDocState | 'other', number> = {
    awaiting_approval: 0, ingested: 0, partially_ingested: 0, rejected: 0, failed: 0, other: 0,
  };
  const bySource: Record<PrintDocSource, number> = { printer: 0, artifact: 0, direct: 0 };
  let totalChars = 0;
  let totalFiledCopies = 0;

  for (const doc of docs) {
    const st = String(doc.state ?? '').trim().toLowerCase();
    if (st in byState && st !== 'other') byState[st as PrintDocState] += 1;
    else byState.other += 1;
    bySource[resolveIntakeSource(doc.sidecar)] += 1;
    const chars = Number(doc.textChars);
    if (Number.isFinite(chars) && chars > 0) totalChars += Math.round(chars);
    if (Array.isArray(doc.fanout)) {
      totalFiledCopies += doc.fanout.filter((c) => c && c.ok === true).length;
    }
  }

  return {
    total: docs.length,
    awaitingCount: byState.awaiting_approval,
    filedCount: byState.ingested,
    partialOrFailedCount: byState.partially_ingested + byState.failed,
    rejectedCount: byState.rejected,
    printerSourceCount: bySource.printer,
    totalChars,
    totalFiledCopies,
    byState,
    bySource,
  };
}

/** Format one RFC-4180 CSV cell and neutralize leading whitespace/NUL spreadsheet formula prefixes. */
export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let text = String(value);
  if (/^[\s\u0000]*[=+\-@\t\r]/.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

function isoValue(raw: unknown): string {
  if (raw instanceof Date) return raw.toISOString();
  return raw == null ? '' : String(raw);
}

function fanoutNames(doc: PresentedIntake, okFlag: boolean): string {
  if (!Array.isArray(doc.fanout)) return '';
  return doc.fanout
    .filter((c) => Boolean(c && c.ok) === okFlag)
    .map((c) => String(c.label ?? '').trim())
    .filter(Boolean)
    .join('; ');
}

function rowToCsvLine(doc: PresentedIntake): string {
  const sc = doc.sidecar || {};
  const values: Record<(typeof CSV_COLUMNS)[number], unknown> = {
    intake_id: doc.intakeId ?? '',
    title: doc.title ?? '',
    state: doc.state ?? '',
    source: resolveIntakeSource(sc),
    originating_computer: sc.originatingComputer ?? '',
    printer_name: sc.printerName ?? '',
    text_chars: doc.textChars ?? '',
    destinations_filed: fanoutNames(doc, true),
    destinations_failed: fanoutNames(doc, false),
    created_at: isoValue(doc.createdAt),
    decided_at: isoValue(doc.decidedAt),
  };
  return CSV_COLUMNS.map((col) => csvCell(values[col])).join(',');
}

/** Serialize presented Print Inbox records to RFC-4180 CRLF CSV. */
export function printDocumentsToCsv(docs: PresentedIntake[]): string {
  const header = CSV_COLUMNS.join(',');
  return `${[header, ...docs.map(rowToCsvLine)].join('\r\n')}\r\n`;
}

/** Build a schema-versioned, credential-free JSON projection of Print Inbox filing metadata. */
export function buildPrintJsonExport(
  docs: PresentedIntake[],
  filters: PrintExportFilters,
  generatedAt = new Date().toISOString(),
) {
  return {
    schema: PRINT_EXPORT_SCHEMA,
    generatedAt,
    filters,
    summary: summarizePrintDocuments(docs),
    documents: docs.map((doc) => {
      const sc = doc.sidecar || {};
      return {
        intakeId: String(doc.intakeId ?? ''),
        title: String(doc.title ?? ''),
        state: String(doc.state ?? ''),
        source: resolveIntakeSource(sc),
        originatingComputer: String(sc.originatingComputer ?? ''),
        printerName: String(sc.printerName ?? ''),
        textChars: Number.isFinite(Number(doc.textChars)) ? Math.round(Number(doc.textChars)) : 0,
        destinationsFiled: fanoutNames(doc, true) ? fanoutNames(doc, true).split('; ') : [],
        destinationsFailed: fanoutNames(doc, false) ? fanoutNames(doc, false).split('; ') : [],
        createdAt: isoValue(doc.createdAt),
        decidedAt: isoValue(doc.decidedAt),
      };
    }),
  };
}

function guardPrintExportRead(
  req: Request,
  res: Response,
  deps: PrintExportDeps,
): { sub: string; filters: PrintExportFilters } | null {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  const sub = deps.callerSub(req);
  if (!sub) { res.status(401).json({ error: 'unauthenticated' }); return null; }
  const override = findCallerOverrideHeader(req.headers as Record<string, unknown>);
  if (override) { res.status(400).json({ error: 'caller_override_header_rejected', header: override }); return null; }
  const parsed = parsePrintExportFilters(req.query as Record<string, unknown>);
  if (!parsed.ok) { res.status(400).json({ error: parsed.error }); return null; }
  return { sub, filters: parsed.filters };
}

function createSummaryHandler(deps: PrintExportDeps, headOnly: boolean) {
  return async (req: Request, res: Response): Promise<void> => {
    const guard = guardPrintExportRead(req, res, deps);
    if (!guard) return;
    const filtered = filterPrintDocuments(await deps.listOwnerDocuments(guard.sub), guard.filters);
    const body = JSON.stringify({
      schema: PRINT_SUMMARY_SCHEMA,
      filters: guard.filters,
      summary: summarizePrintDocuments(filtered),
      documents: filtered,
    });
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('X-Export-Count', String(filtered.length));
    res.setHeader('Content-Length', String(Buffer.byteLength(body, 'utf8')));
    if (headOnly) { res.status(200).end(); return; }
    res.status(200).send(body);
  };
}

function createExportHandler(deps: PrintExportDeps, kind: 'csv' | 'json', headOnly: boolean) {
  return async (req: Request, res: Response): Promise<void> => {
    const guard = guardPrintExportRead(req, res, deps);
    if (!guard) return;
    const filtered = filterPrintDocuments(await deps.listOwnerDocuments(guard.sub), guard.filters);
    const body = kind === 'csv'
      ? printDocumentsToCsv(filtered)
      : JSON.stringify(buildPrintJsonExport(filtered, guard.filters), null, 2);
    res.setHeader('Content-Type', kind === 'csv' ? 'text/csv; charset=utf-8' : 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="print-inbox.${kind}"`);
    res.setHeader('X-Export-Count', String(filtered.length));
    res.setHeader('Content-Length', String(Buffer.byteLength(body, 'utf8')));
    if (headOnly) { res.status(200).end(); return; }
    res.status(200).send(body);
  };
}

/** Mount owner-scoped GET/HEAD /documents/summary, /documents/export.{csv,json}, and GET /ui/inbox-export.mjs. */
export function registerPrintExportRoutes(router: Router, deps: PrintExportDeps): void {
  router.get('/ui/inbox-export.mjs', (_req: Request, res: Response) => {
    const file = deps.resolveUiFile('inbox-export.mjs');
    if (!file || !fs.existsSync(file)) { res.status(404).send('module not installed'); return; }
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.type('application/javascript; charset=utf-8').send(fs.readFileSync(file, 'utf8'));
  });
  if (typeof router.head === 'function') {
    router.head('/documents/summary', createSummaryHandler(deps, true));
    router.head('/documents/export.csv', createExportHandler(deps, 'csv', true));
    router.head('/documents/export.json', createExportHandler(deps, 'json', true));
  }
  router.get('/documents/summary', createSummaryHandler(deps, false));
  router.get('/documents/export.csv', createExportHandler(deps, 'csv', false));
  router.get('/documents/export.json', createExportHandler(deps, 'json', false));
}
