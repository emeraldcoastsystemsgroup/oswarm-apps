export const VALID_MISSION_STATUSES = ['draft', 'ready', 'running', 'completed', 'flown', 'aborted', 'failed'] as const;

export const VALID_MISSION_SOURCES = ['manual', 'concierge', 'drone-relay', 'pattern', 'show'] as const;

type Request = import('express').Request;
type Response = import('express').Response;
type RequestHandler = import('express').RequestHandler;
type Router = import('express').Router;

import fs from 'node:fs';
import path from 'node:path';

export type DroneMissionStatus = (typeof VALID_MISSION_STATUSES)[number];
export type DroneMissionSource = (typeof VALID_MISSION_SOURCES)[number];
export type DroneMissionKind = 'single' | 'fleet' | 'show';

export interface DroneMissionExportFilters {
  status: DroneMissionStatus | '';
  source: DroneMissionSource | '';
  q: string;
}

export interface DroneMissionRow {
  mission_id?: unknown;
  name?: unknown;
  plan?: unknown;
  status?: unknown;
  source?: unknown;
  created_at?: unknown;
  updated_at?: unknown;
  last_flown_at?: unknown;
}

export interface DroneMissionShapeStats {
  kind: DroneMissionKind;
  droneCount: number;
  waypointCount: number;
}

export interface DroneMissionsSummary {
  total: number;
  singleCount: number;
  fleetCount: number;
  showCount: number;
  flownCount: number;
  totalWaypoints: number;
  byStatus: Record<DroneMissionStatus | 'other', number>;
  bySource: Record<DroneMissionSource | 'other', number>;
}

export interface DroneMissionsExportDeps {
  viewer: (fn: (req: Request, res: Response, sub: string) => Promise<void>) => RequestHandler;
  listOwnerMissions: (ownerSub: string) => Promise<DroneMissionRow[]>;
  surfaceDir: string;
  logger: { error: (meta: Record<string, unknown>, msg: string) => void };
}

const CSV_COLUMNS = [
  'mission_id', 'name', 'kind', 'status', 'source',
  'drone_count', 'waypoint_count', 'created_at', 'updated_at', 'last_flown_at',
] as const;

/** Inspect a stored single, fleet, or show mission plan to extract kind, drone count, and waypoint/cue count. */
export function classifyMissionPlan(plan: unknown): DroneMissionShapeStats {
  const obj = plan && typeof plan === 'object' ? (plan as Record<string, unknown>) : null;
  if (obj && obj.kind === 'show' && Array.isArray(obj.cues)) {
    const first = obj.cues[0] as { slots?: unknown[] } | undefined;
    const slots = first && Array.isArray(first.slots) ? first.slots.length : 0;
    return { kind: 'show', droneCount: slots, waypointCount: obj.cues.length };
  }
  if (obj && Array.isArray(obj.assignments)) {
    let wps = 0;
    for (const item of obj.assignments) {
      const a = item && typeof item === 'object' ? (item as { waypoints?: unknown[] }) : null;
      if (a && Array.isArray(a.waypoints)) wps += a.waypoints.length;
    }
    return { kind: 'fleet', droneCount: obj.assignments.length, waypointCount: wps };
  }
  const wps = obj && Array.isArray(obj.waypoints) ? obj.waypoints.length : 0;
  return { kind: 'single', droneCount: 1, waypointCount: wps };
}

const ALLOWED_QUERY_KEYS = new Set(['status', 'source', 'q']);

/** Validate query parameters for Drone Ops mission summary and CSV/JSON exports. */
export function parseMissionExportFilters(
  query: Record<string, unknown>,
): { ok: true; filters: DroneMissionExportFilters } | { ok: false; error: string } {
  const src = query && typeof query === 'object' ? query : {};
  for (const key of Object.keys(src)) {
    if (!ALLOWED_QUERY_KEYS.has(key)) return { ok: false, error: 'unsupported_query_param' };
    if (Array.isArray(src[key])) return { ok: false, error: 'invalid_query_value' };
  }
  const statusRaw = String(src.status ?? '').trim().toLowerCase();
  if (statusRaw && !(VALID_MISSION_STATUSES as readonly string[]).includes(statusRaw)) {
    return { ok: false, error: 'invalid_status' };
  }
  const sourceRaw = String(src.source ?? '').trim().toLowerCase();
  if (sourceRaw && !(VALID_MISSION_SOURCES as readonly string[]).includes(sourceRaw)) {
    return { ok: false, error: 'invalid_source' };
  }
  const q = String(src.q ?? '').trim().slice(0, 120);
  return {
    ok: true,
    filters: {
      status: statusRaw as DroneMissionStatus | '',
      source: sourceRaw as DroneMissionSource | '',
      q,
    },
  };
}

/** Filter saved owner missions by status, source, and keyword search. */
export function filterDroneMissions(
  missions: DroneMissionRow[],
  filters: DroneMissionExportFilters,
): DroneMissionRow[] {
  const needle = filters.q.toLowerCase();
  return missions.filter((row) => {
    const status = String(row.status ?? '').trim().toLowerCase();
    const source = String(row.source ?? '').trim().toLowerCase();
    if (filters.status && status !== filters.status) return false;
    if (filters.source && source !== filters.source) return false;
    if (!needle) return true;
    const shape = classifyMissionPlan(row.plan);
    const hay = `${row.name ?? ''} ${row.mission_id ?? ''} ${status} ${source} ${shape.kind}`.toLowerCase();
    return hay.includes(needle);
  });
}

/** Compute aggregate counts across a filtered set of saved missions. */
export function summarizeDroneMissions(missions: DroneMissionRow[]): DroneMissionsSummary {
  const byStatus: Record<DroneMissionStatus | 'other', number> = {
    draft: 0, ready: 0, running: 0, completed: 0, flown: 0, aborted: 0, failed: 0, other: 0,
  };
  const bySource: Record<DroneMissionSource | 'other', number> = {
    manual: 0, concierge: 0, 'drone-relay': 0, pattern: 0, show: 0, other: 0,
  };
  let singleCount = 0;
  let fleetCount = 0;
  let showCount = 0;
  let flownCount = 0;
  let totalWaypoints = 0;

  for (const row of missions) {
    const st = String(row.status ?? '').trim().toLowerCase();
    if (st in byStatus && st !== 'other') byStatus[st as DroneMissionStatus] += 1;
    else byStatus.other += 1;
    const src = String(row.source ?? '').trim().toLowerCase();
    if (src in bySource && src !== 'other') bySource[src as DroneMissionSource] += 1;
    else bySource.other += 1;
    if (row.last_flown_at) flownCount += 1;
    const shape = classifyMissionPlan(row.plan);
    if (shape.kind === 'show') showCount += 1;
    else if (shape.kind === 'fleet') fleetCount += 1;
    else singleCount += 1;
    totalWaypoints += shape.waypointCount;
  }

  return { total: missions.length, singleCount, fleetCount, showCount, flownCount, totalWaypoints, byStatus, bySource };
}

/** Format one RFC-4180 CSV cell and neutralize spreadsheet formula prefixes. */
export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let text = String(value);
  if (/^[\s]*[=+\-@\t\r]/.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

function isoValue(raw: unknown): string {
  if (raw instanceof Date) return raw.toISOString();
  return raw == null ? '' : String(raw);
}

function rowToCsvLine(row: DroneMissionRow): string {
  const shape = classifyMissionPlan(row.plan);
  const values: Record<(typeof CSV_COLUMNS)[number], unknown> = {
    mission_id: row.mission_id ?? '',
    name: row.name ?? '',
    kind: shape.kind,
    status: row.status ?? '',
    source: row.source ?? '',
    drone_count: shape.droneCount,
    waypoint_count: shape.waypointCount,
    created_at: isoValue(row.created_at),
    updated_at: isoValue(row.updated_at),
    last_flown_at: isoValue(row.last_flown_at),
  };
  return CSV_COLUMNS.map((col) => csvCell(values[col])).join(',');
}

/** Serialize saved drone missions into RFC-4180 CRLF CSV. */
export function droneMissionsToCsv(missions: DroneMissionRow[]): string {
  const header = CSV_COLUMNS.join(',');
  return `${[header, ...missions.map(rowToCsvLine)].join('\r\n')}\r\n`;
}

function sanitizeSummaryRow(row: DroneMissionRow): DroneMissionRow {
  return {
    mission_id: row.mission_id ?? null,
    name: row.name ?? null,
    plan: row.plan ?? null,
    status: row.status ?? null,
    source: row.source ?? null,
    created_at: row.created_at ?? null,
    updated_at: row.updated_at ?? null,
    last_flown_at: row.last_flown_at ?? null,
  };
}

/** Build an allowlisted, owner-secret-free JSON attachment export of saved drone missions. */
export function buildMissionsJsonExport(
  missions: DroneMissionRow[],
  filters: DroneMissionExportFilters,
  exportedAt?: string,
): {
  schema: 'oshal.drone.missions.v1';
  exportedAt: string;
  filters: DroneMissionExportFilters;
  summary: DroneMissionsSummary;
  missions: Array<{
    missionId: string;
    name: string;
    kind: DroneMissionKind;
    status: string;
    source: string;
    droneCount: number;
    waypointCount: number;
    createdAt: string | null;
    updatedAt: string | null;
    lastFlownAt: string | null;
    plan: unknown;
  }>;
} {
  return {
    schema: 'oshal.drone.missions.v1',
    exportedAt: exportedAt || new Date().toISOString(),
    filters: { status: filters.status, source: filters.source, q: filters.q },
    summary: summarizeDroneMissions(missions),
    missions: missions.map((row) => {
      const shape = classifyMissionPlan(row.plan);
      return {
        missionId: String(row.mission_id ?? ''),
        name: String(row.name ?? ''),
        kind: shape.kind,
        status: String(row.status ?? ''),
        source: String(row.source ?? ''),
        droneCount: shape.droneCount,
        waypointCount: shape.waypointCount,
        createdAt: isoValue(row.created_at) || null,
        updatedAt: isoValue(row.updated_at) || null,
        lastFlownAt: isoValue(row.last_flown_at) || null,
        plan: row.plan ?? null,
      };
    }),
  };
}

function sendMissionPayload(
  req: Request,
  res: Response,
  contentType: string,
  body: string,
  count: number,
  attachmentFilename?: string,
): void {
  res.setHeader('Content-Type', contentType);
  if (attachmentFilename) {
    res.setHeader('Content-Disposition', `attachment; filename="${attachmentFilename}"`);
  }
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Export-Count', String(count));
  res.setHeader('Content-Length', String(Buffer.byteLength(body, 'utf8')));
  if (req.method === 'HEAD') { res.status(200).end(); return; }
  res.send(body);
}

function mountGetAndHead(router: Router, routePath: string, handler: RequestHandler): void {
  router.get(routePath, handler);
  if (typeof router.head === 'function') router.head(routePath, handler);
}

/** Mount GET/HEAD /missions/{summary,export.csv,export.json} and GET /ui/missions-export.mjs. */
export function registerDroneMissionsExportRoutes(router: Router, deps: DroneMissionsExportDeps): void {
  router.get('/ui/missions-export.mjs', (_req: Request, res: Response) => {
    const file = path.join(deps.surfaceDir, 'drone-missions-export.mjs');
    if (!fs.existsSync(file)) { res.status(404).send('Module not found'); return; }
    res.type('application/javascript; charset=utf-8').send(fs.readFileSync(file, 'utf8'));
  });

  mountGetAndHead(router, '/missions/summary', deps.viewer(async (req, res, sub) => {
    const parsed = parseMissionExportFilters(req.query as Record<string, unknown>);
    if (!parsed.ok) { res.status(400).json({ error: parsed.error }); return; }
    const filtered = filterDroneMissions(await deps.listOwnerMissions(sub), parsed.filters);
    const safeRows = filtered.map(sanitizeSummaryRow);
    const body = JSON.stringify({ filters: parsed.filters, summary: summarizeDroneMissions(filtered), missions: safeRows });
    sendMissionPayload(req, res, 'application/json; charset=utf-8', body, filtered.length);
  }));

  mountGetAndHead(router, '/missions/export.csv', deps.viewer(async (req, res, sub) => {
    const parsed = parseMissionExportFilters(req.query as Record<string, unknown>);
    if (!parsed.ok) { res.status(400).json({ error: parsed.error }); return; }
    const filtered = filterDroneMissions(await deps.listOwnerMissions(sub), parsed.filters);
    const body = droneMissionsToCsv(filtered);
    sendMissionPayload(req, res, 'text/csv; charset=utf-8', body, filtered.length, 'drone-missions.csv');
  }));

  mountGetAndHead(router, '/missions/export.json', deps.viewer(async (req, res, sub) => {
    const parsed = parseMissionExportFilters(req.query as Record<string, unknown>);
    if (!parsed.ok) { res.status(400).json({ error: parsed.error }); return; }
    const filtered = filterDroneMissions(await deps.listOwnerMissions(sub), parsed.filters);
    const body = JSON.stringify(buildMissionsJsonExport(filtered, parsed.filters), null, 2);
    sendMissionPayload(req, res, 'application/json; charset=utf-8', body, filtered.length, 'drone-missions.json');
  }));
}
