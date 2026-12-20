/**
 * -----------------------------------------------------------------------------
 * @module project-export
 */

import { isText, type WireFile } from './project-files';
import type { ProjectRow, RevisionRow } from './project-store';

export const VALID_PROJECT_KINDS = ['all', 'godot', 'blender'] as const;
export const VALID_PROJECT_SORTS = ['updated_desc', 'updated_asc', 'title_asc', 'revision_desc'] as const;

export type ProjectKindFilter = (typeof VALID_PROJECT_KINDS)[number];
export type ProjectSortOrder = (typeof VALID_PROJECT_SORTS)[number];

export interface SceneExportQuery {
  ok: true;
  q: string;
}

export interface SceneCatalogFilters {
  kind: ProjectKindFilter;
  q: string;
  sort: ProjectSortOrder;
}

export interface SceneCatalogQuery {
  ok: true;
  filters: SceneCatalogFilters;
}

export interface SceneCatalogSummary {
  total: number;
  matched: number;
  byKind: Record<'godot' | 'blender', number>;
  withPreview: number;
  withRun: number;
  totalRevisions: number;
  totalFiles: number;
  totalBytes: number;
}

export interface SceneExportError {
  ok: false;
  error: string;
  message: string;
}

const FORMULA_LEAD = /^[\t\r ]*[=+\-@]|^[\t\r]/;
const VALID_KIND_SET = new Set<string>(VALID_PROJECT_KINDS);
const VALID_SORT_SET = new Set<string>(VALID_PROJECT_SORTS);

/** Escape a CSV text cell per RFC 4180 and neutralize spreadsheet formula triggers. */
export function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? '' : String(value);
  if (FORMULA_LEAD.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

/** Sanitize a project title into a safe attachment filename stem. */
export function safeSlug(title: string): string {
  return String(title || 'scene').replace(/[^A-Za-z0-9._-]/g, '_').replace(/_+/g, '_').slice(0, 64) || 'scene';
}

/** Validate query parameters for read-only Scene Studio export routes. */
export function parseExportQuery(
  query: Record<string, unknown> | undefined,
  allowSearch: boolean,
): SceneExportQuery | SceneExportError {
  const src = query && typeof query === 'object' ? query : {};
  const allowed = new Set(allowSearch ? ['q'] : []);
  for (const key of Object.keys(src)) {
    if (!allowed.has(key)) {
      return { ok: false, error: 'invalid_scene_export_query', message: `Unsupported query parameter: ${key}` };
    }
    if (Array.isArray(src[key])) {
      return { ok: false, error: 'invalid_scene_export_query', message: `Query ${key} must be a single value.` };
    }
  }
  const q = allowSearch ? String(src.q || '').trim() : '';
  if (q.length > 120) {
    return { ok: false, error: 'invalid_scene_export_query', message: 'Filter q must be 120 characters or fewer.' };
  }
  return { ok: true, q };
}

/** Format revision detail (JSONB object or string) cleanly without ever producing [object Object]. */
export function formatRevisionDetail(detail: unknown): string {
  if (detail === null || detail === undefined) return '';
  if (typeof detail === 'string') return detail;
  if (typeof detail === 'object') {
    return Object.entries(detail as Record<string, unknown>)
      .filter(([, v]) => v !== null && v !== undefined && v !== '')
      .map(([k, v]) => `${k}=${typeof v === 'object' ? JSON.stringify(v) : String(v)}`)
      .join('; ');
  }
  return String(detail);
}

/** Filter revision rows case-insensitively across action, detail, and r<revision>. */
export function filterRevisions<T extends { revision: number; action: string; detail?: unknown }>(
  revisions: T[],
  q: string,
): T[] {
  const needle = String(q || '').trim().toLowerCase();
  if (!needle) return [...revisions];
  return revisions.filter((r) => {
    const hay = [`r${r.revision}`, r.action, formatRevisionDetail(r.detail)].join(' ').toLowerCase();
    return hay.includes(needle);
  });
}

/** Format timestamp safely as ISO-8601. */
function formatIso(value: unknown): string {
  if (!value) return '';
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value.toISOString() : '';
  const dt = new Date(String(value));
  return Number.isFinite(dt.getTime()) ? dt.toISOString() : String(value);
}

/** Format project revisions as formula-safe RFC 4180 CSV with clean numeric Revision and File Count columns. */
export function revisionsToCsv(revisions: RevisionRow[]): string {
  const lines = ['Revision,Action,Detail,File Count,Timestamp'];
  for (const r of revisions) {
    const rev = Number.isFinite(Number(r.revision)) ? String(Math.floor(Number(r.revision))) : '';
    const fc = Number.isFinite(Number(r.file_count)) ? String(Math.max(0, Math.floor(Number(r.file_count)))) : '';
    lines.push([
      rev,
      csvCell(r.action || ''),
      csvCell(formatRevisionDetail(r.detail)),
      fc,
      csvCell(formatIso(r.created_at)),
    ].join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}

/** Normalize WireFile[] or Map<string, Buffer> into sorted [path, Buffer] pairs. */
function normalizeFileEntries(files: WireFile[] | Map<string, Buffer>): Array<[string, Buffer]> {
  const pairs: Array<[string, Buffer]> = files instanceof Map
    ? [...files.entries()]
    : (Array.isArray(files) ? files : []).map((f) => [f.path, Buffer.from(f.data || '', 'base64')]);
  return pairs.sort(([a], [b]) => a.localeCompare(b));
}

/** Build a strictly allowlisted, owner-secret-free and path-free JSON manifest for a Scene Studio project. */
export function buildProjectManifestJson(
  project: ProjectRow,
  files: WireFile[] | Map<string, Buffer>,
  revisions: RevisionRow[],
  exportedAt?: string,
): Record<string, unknown> {
  const fileEntries = normalizeFileEntries(files).map(([filePath, buf]) => ({
    path: filePath,
    bytes: buf.length,
    binary: !isText(buf),
  }));
  const totalBytes = fileEntries.reduce((sum, f) => sum + f.bytes, 0);
  const binaryFiles = fileEntries.filter((f) => f.binary).length;
  return {
    exportedAt: exportedAt || new Date().toISOString(),
    project: {
      projectId: project.project_id,
      title: project.title,
      kind: project.kind,
      template: project.template,
      revision: project.revision,
      createdAt: formatIso(project.created_at) || null,
      updatedAt: formatIso(project.updated_at) || null,
    },
    summary: {
      fileCount: fileEntries.length,
      totalBytes,
      textFiles: fileEntries.length - binaryFiles,
      binaryFiles,
      revisionCount: revisions.length,
    },
    files: fileEntries,
    revisions: revisions.map((r) => ({
      revision: r.revision,
      action: r.action,
      detail: formatRevisionDetail(r.detail) || null,
      fileCount: r.file_count,
      at: formatIso(r.created_at) || null,
    })),
  };
}

/** Validate query parameters for owner-scoped Scene Studio portfolio catalog endpoints. */
export function parseCatalogQuery(
  query: Record<string, unknown> | undefined,
): SceneCatalogQuery | SceneExportError {
  const src = query && typeof query === 'object' ? query : {};
  const allowed = new Set(['kind', 'q', 'sort']);
  for (const key of Object.keys(src)) {
    if (!allowed.has(key)) {
      return { ok: false, error: 'invalid_scene_catalog_query', message: `Unsupported query parameter: ${key}` };
    }
    if (Array.isArray(src[key])) {
      return { ok: false, error: 'invalid_scene_catalog_query', message: `Query ${key} must be a single value.` };
    }
  }
  const rawKind = src.kind === undefined || src.kind === null || String(src.kind).trim() === ''
    ? 'all'
    : String(src.kind).trim().toLowerCase();
  if (!VALID_KIND_SET.has(rawKind)) {
    return { ok: false, error: 'invalid_scene_catalog_query', message: `Kind must be one of: ${VALID_PROJECT_KINDS.join(', ')}.` };
  }
  const rawSort = src.sort === undefined || src.sort === null || String(src.sort).trim() === ''
    ? 'updated_desc'
    : String(src.sort).trim().toLowerCase();
  if (!VALID_SORT_SET.has(rawSort)) {
    return { ok: false, error: 'invalid_scene_catalog_query', message: `Sort must be one of: ${VALID_PROJECT_SORTS.join(', ')}.` };
  }
  const q = src.q === undefined || src.q === null ? '' : String(src.q).trim();
  if (q.length > 120) {
    return { ok: false, error: 'invalid_scene_catalog_query', message: 'Filter q must be 120 characters or fewer.' };
  }
  return {
    ok: true,
    filters: { kind: rawKind as ProjectKindFilter, q, sort: rawSort as ProjectSortOrder },
  };
}

/** Timestamp helper for deterministic project sorting. */
function updatedMillis(row: ProjectRow): number {
  const ms = Date.parse(String(row.updated_at || row.created_at || ''));
  return Number.isFinite(ms) ? ms : 0;
}

/** Filter and deterministically sort owned Scene Studio project rows. */
export function filterAndSortProjects(projects: ProjectRow[], filters: SceneCatalogFilters): ProjectRow[] {
  const needle = filters.q.toLowerCase();
  const filtered = (Array.isArray(projects) ? projects : []).filter((p) => {
    if (filters.kind !== 'all' && p.kind !== filters.kind) return false;
    if (!needle) return true;
    const hay = [p.title, p.kind, p.template || '', p.project_id].join(' ').toLowerCase();
    return hay.includes(needle);
  });
  return filtered.sort((a, b) => {
    if (filters.sort === 'updated_asc') {
      return updatedMillis(a) - updatedMillis(b) || a.title.localeCompare(b.title);
    }
    if (filters.sort === 'title_asc') {
      return a.title.localeCompare(b.title) || updatedMillis(b) - updatedMillis(a);
    }
    if (filters.sort === 'revision_desc') {
      return (Number(b.revision) || 0) - (Number(a.revision) || 0) || updatedMillis(b) - updatedMillis(a);
    }
    return updatedMillis(b) - updatedMillis(a) || a.title.localeCompare(b.title);
  });
}

/** Compute owner-scoped portfolio summary metrics across all and matched Scene Studio projects. */
export function summarizeProjectCatalog(allProjects: ProjectRow[], matchedProjects: ProjectRow[]): SceneCatalogSummary {
  const all = Array.isArray(allProjects) ? allProjects : [];
  const matched = Array.isArray(matchedProjects) ? matchedProjects : [];
  const byKind: Record<'godot' | 'blender', number> = { godot: 0, blender: 0 };
  let withPreview = 0;
  let withRun = 0;
  let totalRevisions = 0;
  let totalFiles = 0;
  let totalBytes = 0;
  for (const p of all) {
    if (p.kind === 'godot' || p.kind === 'blender') byKind[p.kind] += 1;
    if (p.preview) withPreview += 1;
    if (p.last_run) withRun += 1;
    totalRevisions += Math.max(0, Math.floor(Number(p.revision) || 0));
    totalFiles += Math.max(0, Math.floor(Number(p.file_count) || 0));
    totalBytes += Math.max(0, Math.floor(Number(p.total_bytes) || 0));
  }
  return { total: all.length, matched: matched.length, byKind, withPreview, withRun, totalRevisions, totalFiles, totalBytes };
}

/** Serialize owned Scene Studio projects as formula-safe RFC 4180 CSV without owner identifiers. */
export function projectsToCsv(projects: ProjectRow[]): string {
  const lines = ['Project ID,Title,Kind,Template,Revision,File Count,Total Bytes,Has Preview,Has Run,Created At,Updated At'];
  for (const p of Array.isArray(projects) ? projects : []) {
    const rev = Math.max(0, Math.floor(Number(p.revision) || 0));
    const files = Math.max(0, Math.floor(Number(p.file_count) || 0));
    const bytes = Math.max(0, Math.floor(Number(p.total_bytes) || 0));
    lines.push([
      csvCell(p.project_id),
      csvCell(p.title),
      csvCell(p.kind),
      csvCell(p.template || ''),
      String(rev),
      String(files),
      String(bytes),
      p.preview ? 'yes' : 'no',
      p.last_run ? 'yes' : 'no',
      csvCell(formatIso(p.created_at)),
      csvCell(formatIso(p.updated_at)),
    ].join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}

/** Build an allowlisted, owner-secret-free JSON catalog payload for Scene Studio projects. */
export function buildCatalogExportJson(
  allProjects: ProjectRow[],
  matchedProjects: ProjectRow[],
  filters: SceneCatalogFilters,
  exportedAt?: string,
): Record<string, unknown> {
  return {
    exportedAt: exportedAt || new Date().toISOString(),
    filters,
    summary: summarizeProjectCatalog(allProjects, matchedProjects),
    projects: (Array.isArray(matchedProjects) ? matchedProjects : []).map((p) => ({
      projectId: p.project_id,
      title: p.title,
      kind: p.kind,
      template: p.template || null,
      revision: Math.max(0, Math.floor(Number(p.revision) || 0)),
      fileCount: Math.max(0, Math.floor(Number(p.file_count) || 0)),
      totalBytes: Math.max(0, Math.floor(Number(p.total_bytes) || 0)),
      hasPreview: Boolean(p.preview),
      hasRun: Boolean(p.last_run),
      createdAt: formatIso(p.created_at) || null,
      updatedAt: formatIso(p.updated_at) || null,
    })),
  };
}
