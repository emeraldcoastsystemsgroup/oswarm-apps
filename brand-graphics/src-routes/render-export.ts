import type { Request, Response } from 'express';
import { requireRenderOwner } from './render-auth';
import { listRenderJobs } from './render-store';
import {
  ASPECT_CHOICES,
  OPEN_SWARM_KIT,
  RenderError,
  type AspectRatio,
  type BrandStyle,
  type RenderJobRecord,
} from './render-types';

export const VALID_RENDER_STATUSES = ['done', 'failed'] as const;
export const VALID_RENDER_STYLES: readonly BrandStyle[] = ['my-brand', OPEN_SWARM_KIT.brandStyle];
export const VALID_EXPORT_FORMATS = ['csv', 'json'] as const;

export type RenderFilterStatus = (typeof VALID_RENDER_STATUSES)[number];
export type RenderExportFormat = (typeof VALID_EXPORT_FORMATS)[number];

export interface RenderExportFilters {
  status: RenderFilterStatus | '';
  aspect: AspectRatio | '';
  brandStyle: BrandStyle | '';
  q: string;
}

export interface RenderSummary {
  total: number;
  doneCount: number;
  failedCount: number;
  totalBytes: number;
  totalDurationSec: number;
  byStatus: Record<RenderFilterStatus, number>;
  byAspect: Record<AspectRatio, number>;
  byBrandStyle: Record<BrandStyle, number>;
}

const CSV_COLUMNS = [
  'id', 'title', 'status', 'brand_mode', 'brand_style', 'brand_name',
  'aspect', 'duration_sec', 'music', 'file_bytes', 'renderer', 'created_at', 'updated_at',
] as const;

function dataDirOf(ctx: any): string | undefined {
  return typeof ctx?.brandGraphicsDataDir === 'string' ? ctx.brandGraphicsDataDir : undefined;
}

/** Validate query filters for Brand Graphics render summary and export routes. */
export function parseRenderExportFilters(
  query: Record<string, unknown>,
): { ok: true; filters: RenderExportFilters } | { ok: false; error: string } {
  const statusRaw = String(query.status ?? '').trim().toLowerCase();
  if (statusRaw && !(VALID_RENDER_STATUSES as readonly string[]).includes(statusRaw)) {
    return { ok: false, error: 'invalid_status' };
  }
  const aspectRaw = String(query.aspect ?? '').trim();
  if (aspectRaw && !(ASPECT_CHOICES as readonly string[]).includes(aspectRaw)) {
    return { ok: false, error: 'invalid_aspect' };
  }
  const styleRaw = String(query.brandStyle ?? '').trim().toLowerCase();
  if (styleRaw && !(VALID_RENDER_STYLES as readonly string[]).includes(styleRaw)) {
    return { ok: false, error: 'invalid_brand_style' };
  }
  const q = String(query.q ?? '').trim().slice(0, 120);
  return {
    ok: true,
    filters: {
      status: statusRaw as RenderFilterStatus | '',
      aspect: aspectRaw as AspectRatio | '',
      brandStyle: styleRaw as BrandStyle | '',
      q,
    },
  };
}

/** Filter owner render jobs by status, aspect ratio, brand style, and search keyword. */
export function filterRenderJobs(jobs: RenderJobRecord[], filters: RenderExportFilters): RenderJobRecord[] {
  const needle = filters.q.toLowerCase();
  return jobs.filter((job) => {
    if (filters.status && job.status !== filters.status) return false;
    if (filters.aspect && job.aspect !== filters.aspect) return false;
    if (filters.brandStyle && job.brandStyle !== filters.brandStyle) return false;
    if (!needle) return true;
    const hay = `${job.title ?? ''} ${job.brief ?? ''} ${job.brandKit?.brandName ?? ''} ${job.music ?? ''} ${job.brandMode ?? ''} ${job.aspect ?? ''} ${job.status ?? ''}`.toLowerCase();
    return hay.includes(needle);
  });
}

/** Compute deterministic aggregate counts, byte total, and duration total over owner render jobs. */
export function summarizeRenderJobs(jobs: RenderJobRecord[]): RenderSummary {
  const byStatus: Record<RenderFilterStatus, number> = { done: 0, failed: 0 };
  const byAspect: Record<AspectRatio, number> = { '16:9': 0, '9:16': 0, '1:1': 0 };
  const byBrandStyle = Object.fromEntries(VALID_RENDER_STYLES.map((s) => [s, 0])) as Record<BrandStyle, number>;
  let totalBytes = 0;
  let totalDurationSec = 0;
  for (const job of jobs) {
    if (job.status === 'done' || job.status === 'failed') byStatus[job.status] += 1;
    if (job.aspect in byAspect) byAspect[job.aspect] += 1;
    if (job.brandStyle in byBrandStyle) byBrandStyle[job.brandStyle] += 1;
    totalBytes += Number.isFinite(job.fileBytes) ? Math.max(0, job.fileBytes) : 0;
    totalDurationSec += Number.isFinite(job.durationSec) ? Math.max(0, job.durationSec) : 0;
  }
  return {
    total: jobs.length,
    doneCount: byStatus.done,
    failedCount: byStatus.failed,
    totalBytes,
    totalDurationSec,
    byStatus,
    byAspect,
    byBrandStyle,
  };
}

/** Format one RFC-4180 CSV cell while neutralizing spreadsheet formula injection prefixes. */
export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let text = String(value);
  if (/^[\s]*[=+\-@\t\r]/.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

function renderRowToCsvLine(job: RenderJobRecord): string {
  const values: Record<(typeof CSV_COLUMNS)[number], unknown> = {
    id: job.id ?? '',
    title: job.title ?? '',
    status: job.status ?? '',
    brand_mode: job.brandMode ?? '',
    brand_style: job.brandStyle ?? '',
    brand_name: job.brandKit?.brandName ?? '',
    aspect: job.aspect ?? '',
    duration_sec: job.durationSec ?? 0,
    music: job.music ?? '',
    file_bytes: job.fileBytes ?? 0,
    renderer: job.renderer ?? '',
    created_at: job.createdAt ?? '',
    updated_at: job.updatedAt ?? '',
  };
  return CSV_COLUMNS.map((col) => csvCell(values[col])).join(',');
}

/** Serialize owner render records to RFC-4180 CRLF CSV. */
export function renderJobsToCsv(jobs: RenderJobRecord[]): string {
  const header = CSV_COLUMNS.join(',');
  return `${[header, ...jobs.map(renderRowToCsvLine)].join('\r\n')}\r\n`;
}

/** Build a credential-free JSON export document over owner render records. */
export function renderJobsToSafeJson(
  jobs: RenderJobRecord[],
  filters: RenderExportFilters,
  summary: RenderSummary,
  exportedAt: string = new Date().toISOString(),
): Record<string, unknown> {
  return {
    schema: 'brand-graphics-renders-export/1',
    exportedAt,
    filters,
    summary,
    renders: jobs.map((job) => ({
      id: job.id,
      title: job.title,
      status: job.status,
      brandMode: job.brandMode,
      brandStyle: job.brandStyle,
      brandName: job.brandKit?.brandName ?? '',
      aspect: job.aspect,
      width: job.width,
      height: job.height,
      durationSec: job.durationSec,
      music: job.music,
      format: job.format,
      fileName: job.fileName,
      fileBytes: job.fileBytes,
      renderer: job.renderer,
      createdAt: job.createdAt,
      updatedAt: job.updatedAt,
    })),
  };
}

/** Handle GET/HEAD /api/brand-graphics/render-summary for the authenticated owner. */
export async function handleRenderSummary(ctx: any, req: Request, res: Response): Promise<void> {
  const owner = await requireRenderOwner(ctx, req, ['app.open', 'legacy.read']);
  const parsed = parseRenderExportFilters(req.query as Record<string, unknown>);
  if (!parsed.ok) throw new RenderError(400, parsed.error, `Unsupported filter value (${parsed.error}).`);
  const jobs = filterRenderJobs(listRenderJobs(owner, dataDirOf(ctx)), parsed.filters);
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.json({ ok: true, filters: parsed.filters, summary: summarizeRenderJobs(jobs), jobs });
}

/** Handle GET/HEAD /api/brand-graphics/render-export?format=csv|json for the authenticated owner. */
export async function handleRenderExport(ctx: any, req: Request, res: Response): Promise<void> {
  const owner = await requireRenderOwner(ctx, req, ['app.open', 'legacy.read']);
  const formatRaw = String(req.query.format ?? 'csv').trim().toLowerCase() || 'csv';
  if (!(VALID_EXPORT_FORMATS as readonly string[]).includes(formatRaw)) {
    throw new RenderError(400, 'invalid_format', 'Export format must be csv or json.');
  }
  const parsed = parseRenderExportFilters(req.query as Record<string, unknown>);
  if (!parsed.ok) throw new RenderError(400, parsed.error, `Unsupported filter value (${parsed.error}).`);
  const jobs = filterRenderJobs(listRenderJobs(owner, dataDirOf(ctx)), parsed.filters);
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (formatRaw === 'json') {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="brand-graphics-renders.json"');
    res.send(`${JSON.stringify(renderJobsToSafeJson(jobs, parsed.filters, summarizeRenderJobs(jobs)), null, 2)}\n`);
    return;
  }
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="brand-graphics-renders.csv"');
  res.send(renderJobsToCsv(jobs));
}
