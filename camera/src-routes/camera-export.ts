/**
 * -----------------------------------------------------------------------------
 * @module camera-export
 */

import type { Request } from 'express';

export interface CameraCaptureRecord {
  seq?: number;
  ts?: number;
  kind?: string;
  path?: string;
  durationS?: number | null;
  sizeBytes?: number | null;
}

export interface CameraAuditRecord {
  log_id?: string;
  camera_id?: string;
  op?: string;
  outcome?: string;
  created_at?: string | Date | null;
}

export interface FleetSummaryRecord {
  cameraId?: string;
  kind?: string;
  online?: boolean;
  remote?: boolean;
  lastSeenMs?: number | null;
  telemetry?: {
    status?: string | null;
    mode?: string | null;
    recording?: boolean | null;
    batteryPct?: number | null;
    sdRemainingPhotos?: number | null;
    sdRemainingVideoS?: number | null;
    model?: string | null;
  } | null;
}

export interface CapturesFilter {
  ok: true;
  cameraId: string;
  kind: '' | 'photo' | 'video' | 'timelapse';
  q: string;
  since: number;
}

export interface AuditFilter {
  ok: true;
  cameraId: string;
  outcome: '' | 'ok' | 'rejected';
  op: string;
  q: string;
  limit: number;
}

export interface CameraFilterError {
  ok: false;
  error: string;
  message: string;
}

const FORMULA_LEAD = /^[=+\-@\t\r]/;
const OVERRIDE_HEADERS = ['x-user-id', 'x-user-sub', 'x-tenant-id'];
const CAPTURE_KEYS = new Set(['cameraId', 'kind', 'q', 'since']);
const AUDIT_KEYS = new Set(['cameraId', 'outcome', 'op', 'q', 'limit']);
const VALID_KINDS = new Set(['', 'photo', 'video', 'timelapse']);
const VALID_OUTCOMES = new Set(['', 'ok', 'rejected']);

/** Reject untrusted client identity override headers on read-only camera routes. */
export function rejectClientOverrideHeaders(req: Request, trustedServiceSub: string | null): CameraFilterError | null {
  if (trustedServiceSub) return null;
  const headers = (req && req.headers) || {};
  for (const name of OVERRIDE_HEADERS) {
    const raw = headers[name];
    if (raw !== undefined && String(raw).trim() !== '') {
      return {
        ok: false,
        error: 'identity_override_rejected',
        message: 'Caller identity override headers are not permitted.',
      };
    }
  }
  return null;
}

/** Escape a CSV text cell per RFC 4180 and neutralize spreadsheet formula triggers. */
export function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? '' : String(value);
  if (FORMULA_LEAD.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

/** Format epoch ms or ISO timestamp safely as an ISO-8601 string. */
export function formatIsoTimestamp(value: unknown): string {
  if (value === null || value === undefined || value === '') return '';
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value.toISOString() : '';
  const num = typeof value === 'number' ? value : (/^\d+$/.test(String(value).trim()) ? Number(value) : NaN);
  const dt = Number.isFinite(num) ? new Date(num) : new Date(String(value));
  return Number.isFinite(dt.getTime()) ? dt.toISOString() : String(value);
}

/** Validate query parameters for read-only captures exports. */
export function parseCapturesFilter(
  query: Record<string, unknown> | undefined,
  defaultCameraId: string,
): CapturesFilter | CameraFilterError {
  const src = query && typeof query === 'object' ? query : {};
  for (const key of Object.keys(src)) {
    if (!CAPTURE_KEYS.has(key)) {
      return { ok: false, error: 'invalid_camera_filter', message: `Unsupported filter parameter: ${key}` };
    }
    if (Array.isArray(src[key])) {
      return { ok: false, error: 'invalid_camera_filter', message: `Filter ${key} must be a single value.` };
    }
  }
  const cameraId = String(src.cameraId || defaultCameraId).trim();
  if (!cameraId || cameraId.length > 64) {
    return { ok: false, error: 'invalid_camera_filter', message: 'cameraId must be 1 to 64 characters.' };
  }
  const kind = String(src.kind || '').trim().toLowerCase();
  if (!VALID_KINDS.has(kind)) {
    return { ok: false, error: 'invalid_camera_filter', message: 'kind must be photo, video, or timelapse.' };
  }
  const q = String(src.q || '').trim();
  if (q.length > 120) {
    return { ok: false, error: 'invalid_camera_filter', message: 'q must be 120 characters or fewer.' };
  }
  let since = 0;
  if (src.since !== undefined && src.since !== null && String(src.since).trim() !== '') {
    const parsed = Number(src.since);
    if (!Number.isInteger(parsed) || parsed < 0) {
      return { ok: false, error: 'invalid_camera_filter', message: 'since must be a non-negative integer.' };
    }
    since = parsed;
  }
  return { ok: true, cameraId, kind: kind as CapturesFilter['kind'], q, since };
}

/** Validate query parameters for read-only command audit routes. */
export function parseAuditFilter(query: Record<string, unknown> | undefined): AuditFilter | CameraFilterError {
  const src = query && typeof query === 'object' ? query : {};
  for (const key of Object.keys(src)) {
    if (!AUDIT_KEYS.has(key)) {
      return { ok: false, error: 'invalid_camera_filter', message: `Unsupported filter parameter: ${key}` };
    }
    if (Array.isArray(src[key])) {
      return { ok: false, error: 'invalid_camera_filter', message: `Filter ${key} must be a single value.` };
    }
  }
  const cameraId = String(src.cameraId || '').trim();
  if (cameraId.length > 64) {
    return { ok: false, error: 'invalid_camera_filter', message: 'cameraId must be 64 characters or fewer.' };
  }
  const outcome = String(src.outcome || '').trim().toLowerCase();
  if (!VALID_OUTCOMES.has(outcome)) {
    return { ok: false, error: 'invalid_camera_filter', message: 'outcome must be ok or rejected.' };
  }
  const op = String(src.op || '').trim();
  if (op.length > 32) {
    return { ok: false, error: 'invalid_camera_filter', message: 'op must be 32 characters or fewer.' };
  }
  const q = String(src.q || '').trim();
  if (q.length > 120) {
    return { ok: false, error: 'invalid_camera_filter', message: 'q must be 120 characters or fewer.' };
  }
  let limit = 50;
  if (src.limit !== undefined && src.limit !== null && String(src.limit).trim() !== '') {
    const parsed = Number(src.limit);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 200) {
      return { ok: false, error: 'invalid_camera_filter', message: 'limit must be an integer between 1 and 200.' };
    }
    limit = parsed;
  }
  return { ok: true, cameraId, outcome: outcome as AuditFilter['outcome'], op, q, limit };
}

/** Filter captures by normalized kind and case-insensitive substring q. */
export function filterCaptures<T extends CameraCaptureRecord>(
  captures: T[],
  filter: { kind?: string; q?: string },
): T[] {
  const kind = String(filter.kind || '').trim().toLowerCase();
  const q = String(filter.q || '').trim().toLowerCase();
  return captures.filter((c) => {
    const ck = String(c.kind || 'photo').trim().toLowerCase();
    if (kind && ck !== kind) return false;
    if (!q) return true;
    return [c.path, ck].map((v) => String(v || '').toLowerCase()).join(' ').includes(q);
  });
}

/** Filter command audit rows by cameraId, outcome, op, and substring q. */
export function filterAuditRows<T extends CameraAuditRecord>(
  rows: T[],
  filter: { cameraId?: string; outcome?: string; op?: string; q?: string },
): T[] {
  const cam = String(filter.cameraId || '').trim().toLowerCase();
  const outcome = String(filter.outcome || '').trim().toLowerCase();
  const op = String(filter.op || '').trim().toLowerCase();
  const q = String(filter.q || '').trim().toLowerCase();
  return rows.filter((row) => {
    if (cam && String(row.camera_id || '').trim().toLowerCase() !== cam) return false;
    if (outcome && String(row.outcome || '').trim().toLowerCase() !== outcome) return false;
    if (op && String(row.op || '').trim().toLowerCase() !== op) return false;
    if (!q) return true;
    return [row.camera_id, row.op, row.outcome].map((v) => String(v || '').toLowerCase()).join(' ').includes(q);
  });
}

/** Summarize captures honestly without fabricating durations for photos or unknown lengths. */
export function summarizeCaptures(captures: CameraCaptureRecord[]): {
  total: number;
  photos: number;
  videos: number;
  timelapses: number;
  totalDurationS: number;
} {
  let photos = 0;
  let videos = 0;
  let timelapses = 0;
  let totalDurationS = 0;
  for (const c of captures) {
    const k = String(c.kind || 'photo').toLowerCase();
    if (k === 'video') videos += 1;
    else if (k === 'timelapse') timelapses += 1;
    else photos += 1;
    const d = Number(c.durationS);
    if (Number.isFinite(d) && d > 0) totalDurationS += d;
  }
  return { total: captures.length, photos, videos, timelapses, totalDurationS: Math.round(totalDurationS * 100) / 100 };
}

/** Summarize operator command audit rows by outcome. */
export function summarizeAudit(rows: CameraAuditRecord[]): { total: number; ok: number; rejected: number } {
  let ok = 0;
  let rejected = 0;
  for (const r of rows) {
    if (String(r.outcome || '').toLowerCase() === 'ok') ok += 1;
    else if (String(r.outcome || '').toLowerCase() === 'rejected') rejected += 1;
  }
  return { total: rows.length, ok, rejected };
}

/** Format camera captures as formula-safe RFC 4180 CSV with clean numeric duration/size columns. */
export function capturesToCsv(cameraId: string, captures: CameraCaptureRecord[]): string {
  const lines = ['Timestamp,Camera ID,Kind,Path,Duration (s),Size (bytes)'];
  for (const c of captures) {
    const dur = c.durationS !== null && c.durationS !== undefined && Number.isFinite(Number(c.durationS))
      ? Number(c.durationS).toFixed(2)
      : '';
    const bytes = c.sizeBytes !== null && c.sizeBytes !== undefined && Number.isFinite(Number(c.sizeBytes))
      ? String(Math.max(0, Math.floor(Number(c.sizeBytes))))
      : '';
    lines.push([
      csvCell(formatIsoTimestamp(c.ts)),
      csvCell(cameraId),
      csvCell(c.kind || 'photo'),
      csvCell(c.path || ''),
      dur,
      bytes,
    ].join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}

/** Format allowlisted command audit rows as formula-safe RFC 4180 CSV (never emits user_sub or raw secrets). */
export function auditToCsv(rows: CameraAuditRecord[]): string {
  const lines = ['Timestamp,Camera ID,Operation,Outcome'];
  for (const row of rows) {
    lines.push([
      csvCell(formatIsoTimestamp(row.created_at)),
      csvCell(row.camera_id || ''),
      csvCell(row.op || ''),
      csvCell(row.outcome || ''),
    ].join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}

/** Build a strictly allowlisted JSON export of camera captures (omitting untrusted local thumb URLs). */
export function buildCapturesJsonExport(
  cameraId: string,
  captures: CameraCaptureRecord[],
  filter: { kind: string; q: string; since: number },
  exportedAt?: string,
): Record<string, unknown> {
  return {
    exportedAt: exportedAt || new Date().toISOString(),
    cameraId,
    filter: { kind: filter.kind, q: filter.q, since: filter.since },
    summary: summarizeCaptures(captures),
    captures: captures.map((c) => ({
      seq: Number.isFinite(Number(c.seq)) ? Number(c.seq) : null,
      capturedAt: formatIsoTimestamp(c.ts) || null,
      kind: String(c.kind || 'photo'),
      path: c.path ? String(c.path) : null,
      durationS: c.durationS !== null && c.durationS !== undefined && Number.isFinite(Number(c.durationS)) ? Number(c.durationS) : null,
      sizeBytes: c.sizeBytes !== null && c.sizeBytes !== undefined && Number.isFinite(Number(c.sizeBytes)) ? Math.max(0, Math.floor(Number(c.sizeBytes))) : null,
    })),
  };
}

function finiteNonNeg(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function allowlistedCameraSummary(item: FleetSummaryRecord) {
  const t = item.telemetry || null;
  return {
    cameraId: String(item.cameraId || ''),
    kind: String(item.kind || ''),
    online: Boolean(item.online),
    remote: Boolean(item.remote),
    status: t?.status ? String(t.status) : (item.online ? 'online' : 'offline'),
    mode: t?.mode ? String(t.mode) : null,
    recording: Boolean(item.online && t?.recording === true),
    batteryPct: item.online ? finiteNonNeg(t?.batteryPct) : null,
    sdRemainingPhotos: item.online ? finiteNonNeg(t?.sdRemainingPhotos) : null,
    sdRemainingVideoS: item.online ? finiteNonNeg(t?.sdRemainingVideoS) : null,
    model: t?.model ? String(t.model) : null,
    lastSeenAt: formatIsoTimestamp(item.lastSeenMs) || null,
  };
}

/** Summarize camera fleet health and caller audit totals honestly without fabricating telemetry or leaking endpoint URLs. */
export function summarizeFleet(
  fleet: FleetSummaryRecord[],
  auditRows: CameraAuditRecord[] = [],
  generatedAt?: string,
): Record<string, unknown> {
  const cameras = (fleet || []).map(allowlistedCameraSummary);
  let onlineCameras = 0, recordingCameras = 0, simCameras = 0, realCameras = 0;
  let lowestBatteryPct: number | null = null;
  let totalSdRemainingPhotos: number | null = null;
  let totalSdRemainingVideoS: number | null = null;
  for (const cam of cameras) {
    if (cam.online) onlineCameras += 1;
    if (cam.recording) recordingCameras += 1;
    if (cam.kind.toLowerCase() === 'sim') simCameras += 1;
    else if (cam.kind) realCameras += 1;
    if (cam.batteryPct !== null) lowestBatteryPct = lowestBatteryPct === null ? cam.batteryPct : Math.min(lowestBatteryPct, cam.batteryPct);
    if (cam.sdRemainingPhotos !== null) totalSdRemainingPhotos = (totalSdRemainingPhotos ?? 0) + Math.floor(cam.sdRemainingPhotos);
    if (cam.sdRemainingVideoS !== null) totalSdRemainingVideoS = (totalSdRemainingVideoS ?? 0) + Math.floor(cam.sdRemainingVideoS);
  }
  return {
    generatedAt: generatedAt || new Date().toISOString(),
    summary: {
      totalCameras: cameras.length,
      onlineCameras,
      offlineCameras: cameras.length - onlineCameras,
      recordingCameras,
      simCameras,
      realCameras,
      lowestBatteryPct,
      totalSdRemainingPhotos,
      totalSdRemainingVideoS,
    },
    audit: summarizeAudit(auditRows || []),
    cameras,
  };
}

/** Build a strictly allowlisted JSON export of operator command audit rows (omitting user_sub and raw secrets). */
export function buildAuditJsonExport(
  rows: CameraAuditRecord[],
  filter: { cameraId: string; outcome: string; op: string; q: string; limit: number },
  exportedAt?: string,
): Record<string, unknown> {
  return {
    exportedAt: exportedAt || new Date().toISOString(),
    filter: {
      cameraId: filter.cameraId,
      outcome: filter.outcome,
      op: filter.op,
      q: filter.q,
      limit: filter.limit,
    },
    summary: summarizeAudit(rows || []),
    entries: (rows || []).map((row) => ({
      logId: row.log_id ? String(row.log_id) : null,
      cameraId: String(row.camera_id || ''),
      op: String(row.op || ''),
      outcome: String(row.outcome || ''),
      createdAt: formatIsoTimestamp(row.created_at) || null,
    })),
  };
}
