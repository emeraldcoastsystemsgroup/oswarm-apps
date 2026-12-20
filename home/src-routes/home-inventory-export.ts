
import type { Request, Response, Router } from 'express';
import { readLan } from './home-lan-devices';
import { operationsGuideToMarkdown, type OperationsGuideDocument } from './home-operations-guide';

export interface ExportDeviceRecord {
  key?: string;
  name?: string;
  userName?: string | null;
  room?: string | null;
  category?: string | null;
  switch?: string | null;
  level?: number | null;
  temperatureF?: number | null;
  capabilities?: string[];
  sources?: Array<{ hub?: string }>;
}

export interface ExportTvRecord {
  id?: string;
  name?: string;
  kind?: string;
  room?: string | null;
  power?: string | null;
  controllable?: boolean;
  lastSeenAt?: string | null;
  front?: { name?: string | null; id?: string | null; inFront?: boolean | null } | null;
}

export interface InventoryRow {
  name: string;
  category: string;
  room: string;
  source: string;
  state: string;
  brightness: string;
  temperatureF: string;
  capabilities: string;
  lastRead: string;
}

const FILTER_KEYS = new Set(['room', 'category', 'q']);
const OVERRIDE_HEADERS = ['x-oshal-tenant-id', 'x-tenant-id', 'x-oshal-owner', 'x-oshal-principal-id'];

/** @description Escape an RFC 4180 CSV cell and neutralize leading spreadsheet formula characters. */
export function csvCell(value: unknown): string {
  let text = String(value ?? '').replace(/\0/g, '');
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

/** @description Plain-language category for a saved home device. */
export function inferDeviceCategory(device: ExportDeviceRecord): string {
  const raw = String(device.category || '').trim();
  if (raw) return raw;
  const name = String(device.userName || device.name || '');
  const caps = Array.isArray(device.capabilities) ? device.capabilities : [];
  if (/refrigerat|fridge|family\s*hub/i.test(name) || caps.some((c) => /viewInside|refrigeration|fridgeMode/i.test(c))) return 'Refrigerator';
  if (caps.includes('thermostat')) return 'Thermostat';
  if (caps.includes('lock')) return 'Lock';
  if (caps.includes('switch') || caps.includes('switchLevel')) return 'Light or switch';
  return 'Home device';
}

/** @description Honest state label; never fabricates Off when a switch state was not reported. */
export function deviceStateLabel(device: ExportDeviceRecord): string {
  if (device.switch === 'on') return 'On';
  if (device.switch === 'off') return 'Off';
  return 'State not reported';
}

function sourceNames(device: ExportDeviceRecord): string {
  const hubs = (device.sources || []).map((s) => String(s.hub || '').trim()).filter(Boolean);
  if (!hubs.length) return 'Saved hub';
  return Array.from(new Set(hubs)).map((h) => (
    h === 'smartthings' ? 'SmartThings' : h === 'swarm-local' ? 'This network' : h === 'google-home' ? 'Google Home' : h
  )).join('; ');
}

/** @description Normalize a person's saved devices and LAN TVs into exportable inventory rows. */
export function buildInventoryRows(
  index: { devices?: ExportDeviceRecord[]; generatedAt?: string | null },
  lanTvs: ExportTvRecord[] = [],
): InventoryRow[] {
  const rows: InventoryRow[] = [];
  const lastRead = typeof index?.generatedAt === 'string' ? index.generatedAt : '';
  const seenNames = new Set<string>();
  for (const d of index?.devices || []) {
    const name = String(d.userName || d.name || '(unnamed)').trim();
    seenNames.add(name.toLowerCase());
    const level = typeof d.level === 'number' && Number.isFinite(d.level) && d.level >= 0 && d.level <= 100 ? `${d.level}%` : '';
    const temp = typeof d.temperatureF === 'number' && Number.isFinite(d.temperatureF) ? String(d.temperatureF) : '';
    rows.push({
      name,
      category: inferDeviceCategory(d),
      room: String(d.room || '').trim(),
      source: sourceNames(d),
      state: deviceStateLabel(d),
      brightness: level,
      temperatureF: temp,
      capabilities: Array.isArray(d.capabilities) ? d.capabilities.slice(0, 20).join('; ') : '',
      lastRead,
    });
  }
  for (const tv of lanTvs || []) {
    const name = String(tv.name || '').trim();
    if (!name || seenNames.has(name.toLowerCase())) continue;
    const state = tv.power === 'on' ? 'On' : tv.power === 'off' ? 'Off' : 'State not reported';
    rows.push({
      name,
      category: 'TV',
      room: String(tv.room || '').trim(),
      source: tv.kind ? `TV (${tv.kind})` : 'TV',
      state,
      brightness: '',
      temperatureF: '',
      capabilities: tv.controllable ? 'remote-control' : 'read-only',
      lastRead: typeof tv.lastSeenAt === 'string' ? tv.lastSeenAt : '',
    });
  }
  return rows;
}

/** @description Parse and bound optional inventory export filters (room, category, q). */
export function parseInventoryFilter(query: Record<string, unknown>): { room: string; category: string; q: string } {
  for (const key of Object.keys(query || {})) {
    if (!FILTER_KEYS.has(key)) throw new Error('invalid_export_filter');
  }
  const bound = (val: unknown, max: number): string => {
    if (val == null || val === '') return '';
    if (typeof val !== 'string' || val.length > max) throw new Error('invalid_export_filter');
    return val.trim();
  };
  return {
    room: bound(query.room, 120),
    category: bound(query.category, 80),
    q: bound(query.q, 120),
  };
}

/** @description Filter inventory rows by optional room, category, and free-text query. */
export function filterInventoryRows(rows: InventoryRow[], filter: { room?: string; category?: string; q?: string } = {}): InventoryRow[] {
  const room = String(filter.room || '').trim().toLowerCase();
  const category = String(filter.category || '').trim().toLowerCase();
  const q = String(filter.q || '').trim().toLowerCase();
  return (rows || []).filter((r) => {
    if (room && r.room.toLowerCase() !== room) return false;
    if (category && r.category.toLowerCase() !== category) return false;
    if (!q) return true;
    const hay = [r.name, r.category, r.room, r.source, r.state, r.capabilities].join(' ').toLowerCase();
    return hay.includes(q);
  });
}

/** @description Serialize inventory rows to formula-safe RFC 4180 CSV with CRLF endings. */
export function inventoryToCsv(rows: InventoryRow[]): string {
  const lines = ['Name,Category,Room,Source,State,Brightness,Temperature F,Capabilities,Last Read'];
  for (const r of rows || []) {
    lines.push([
      csvCell(r.name), csvCell(r.category), csvCell(r.room), csvCell(r.source),
      csvCell(r.state), csvCell(r.brightness), csvCell(r.temperatureF),
      csvCell(r.capabilities), csvCell(r.lastRead),
    ].join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}

/** @description Build a credential-free diagnostics snapshot strictly from allowlisted device, scene, TV and guide fields. */
export function buildHomeDiagnosticsPayload(input: {
  index: { devices?: ExportDeviceRecord[]; generatedAt?: string | null; hubs?: string[] };
  scenes: Array<{ name?: string; key?: string; steps?: unknown[] }>;
  tvs: ExportTvRecord[];
  guide: { entries?: Array<{ id?: string; title?: string; device?: string; content?: string; updatedAt?: string }>; discoveredDevices?: unknown[] };
  now?: string;
}) {
  const devices = buildInventoryRows(input.index, []);
  const tvs = (input.tvs || []).map((tv) => ({
    id: String(tv.id || ''),
    name: String(tv.name || ''),
    kind: String(tv.kind || ''),
    controllable: Boolean(tv.controllable),
    power: tv.power === 'on' || tv.power === 'off' ? tv.power : null,
    frontApp: tv.front?.name || tv.front?.id || null,
    lastSeenAt: tv.lastSeenAt || null,
  }));
  const scenes = (input.scenes || []).map((s) => ({
    key: String(s.key || ''),
    name: String(s.name || ''),
    stepCount: Array.isArray(s.steps) ? s.steps.length : 0,
  }));
  const entries = (input.guide?.entries || []).map((e) => ({
    id: String(e.id || ''),
    title: String(e.title || ''),
    device: e.device ? String(e.device) : null,
    content: String(e.content || ''),
    updatedAt: e.updatedAt || null,
  }));
  return {
    exportedAt: input.now || new Date().toISOString(),
    summary: {
      deviceCount: devices.length,
      sceneCount: scenes.length,
      tvCount: tvs.length,
      runbookEntryCount: entries.length,
      hubs: Array.isArray(input.index?.hubs) ? input.index.hubs.map(String) : [],
      lastRead: input.index?.generatedAt || null,
    },
    devices,
    scenes,
    tvs,
    operationsGuide: {
      discoveredCount: Array.isArray(input.guide?.discoveredDevices) ? input.guide.discoveredDevices.length : 0,
      entries,
    },
  };
}

function countByKey(values: string[]): Record<string, number> {
  const counts = new Map<string, number>();
  for (const val of values) counts.set(val, (counts.get(val) || 0) + 1);
  return Object.fromEntries(Array.from(counts.entries()).sort(([a], [b]) => a.localeCompare(b)));
}

/** @description Summarize a person's filtered Smart Home inventory honestly without fabricating switch states or exposing credentials. */
export function summarizeHomeInventory(input: {
  rows: InventoryRow[];
  hubDeviceCount: number;
  tvCount: number;
  sceneCount: number;
  runbookEntryCount: number;
  discoveredDeviceCount: number;
  hubs?: string[];
  lastRead?: string | null;
}) {
  let on = 0, off = 0, unreported = 0;
  for (const r of input.rows || []) {
    if (r.state === 'On') on += 1;
    else if (r.state === 'Off') off += 1;
    else unreported += 1;
  }
  return {
    totalDevices: (input.rows || []).length,
    hubDeviceCount: input.hubDeviceCount,
    tvCount: input.tvCount,
    sceneCount: input.sceneCount,
    runbookEntryCount: input.runbookEntryCount,
    discoveredDeviceCount: input.discoveredDeviceCount,
    hubs: Array.isArray(input.hubs) ? input.hubs.map(String) : [],
    lastRead: input.lastRead || null,
    switches: { on, off, unreported },
    byCategory: countByKey((input.rows || []).map((r) => r.category || 'Home device')),
    byRoom: countByKey((input.rows || []).map((r) => r.room || 'Unassigned')),
  };
}

function parseRunbookQuery(query: Record<string, unknown>): string {
  for (const key of Object.keys(query || {})) {
    if (key !== 'q') throw new Error('invalid_export_query');
  }
  const raw = query?.q;
  if (raw == null || raw === '') return '';
  if (typeof raw !== 'string' || raw.length > 120) throw new Error('invalid_export_query');
  return raw.trim();
}

function guardExportRead(req: Request, res: Response, callerSub: (r: Request) => string | null): string | null {
  res.setHeader('Cache-Control', 'no-store');
  const sub = callerSub(req);
  if (!sub) { res.status(401).json({ error: 'not_authenticated' }); return null; }
  if (OVERRIDE_HEADERS.some((k) => req.headers[k] != null)) {
    res.status(400).json({ error: 'caller_override_refused' });
    return null;
  }
  return sub;
}

export interface HomeExportRouteDeps {
  callerSub: (req: Request) => string | null;
  readDeviceIndex: (sub: string) => { devices?: ExportDeviceRecord[]; generatedAt?: string | null; hubs?: string[] };
  readScenes: (sub: string) => Array<{ name?: string; key?: string; steps?: unknown[] }>;
  readOperationsGuide: (sub: string) => OperationsGuideDocument;
}

function registerSummaryAndRunbookRoutes(router: Router, deps: HomeExportRouteDeps): void {
  router.get('/export/summary', (req: Request, res: Response) => {
    const sub = guardExportRead(req, res, deps.callerSub);
    if (!sub) return;
    let filter: { room: string; category: string; q: string };
    try { filter = parseInventoryFilter((req.query || {}) as Record<string, unknown>); }
    catch { res.status(400).json({ error: 'invalid_export_filter' }); return; }
    const index = deps.readDeviceIndex(sub);
    const tvs = ((readLan(sub)?.tvs || []) as ExportTvRecord[]);
    const guide = deps.readOperationsGuide(sub);
    const rows = filterInventoryRows(buildInventoryRows(index, tvs), filter);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.json({
      exportedAt: new Date().toISOString(),
      filter,
      ...summarizeHomeInventory({
        rows,
        hubDeviceCount: (index?.devices || []).length,
        tvCount: tvs.length,
        sceneCount: deps.readScenes(sub).length,
        runbookEntryCount: (guide?.entries || []).length,
        discoveredDeviceCount: (guide?.discoveredDevices || []).length,
        hubs: index?.hubs,
        lastRead: index?.generatedAt || null,
      }),
    });
  });

  router.get('/export/runbook.md', (req: Request, res: Response) => {
    const sub = guardExportRead(req, res, deps.callerSub);
    if (!sub) return;
    let q = '';
    try { q = parseRunbookQuery((req.query || {}) as Record<string, unknown>); }
    catch { res.status(400).json({ error: 'invalid_export_query' }); return; }
    const md = operationsGuideToMarkdown(deps.readOperationsGuide(sub), { q });
    res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="smart-home-runbook.md"');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(md);
  });
}

/** @description Mount read-only per-person export routes (/export/inventory.csv, /export/diagnostics.json, /export/summary, /export/runbook.md). */
export function registerHomeExportRoutes(router: Router, deps: HomeExportRouteDeps): void {
  router.get('/export/inventory.csv', (req: Request, res: Response) => {
    const sub = guardExportRead(req, res, deps.callerSub);
    if (!sub) return;
    let filter: { room: string; category: string; q: string };
    try { filter = parseInventoryFilter((req.query || {}) as Record<string, unknown>); }
    catch { res.status(400).json({ error: 'invalid_export_filter' }); return; }
    const index = deps.readDeviceIndex(sub);
    const lan = readLan(sub);
    const rows = filterInventoryRows(buildInventoryRows(index, (lan?.tvs || []) as ExportTvRecord[]), filter);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="smart-home-inventory.csv"');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(inventoryToCsv(rows));
  });

  router.get('/export/diagnostics.json', (req: Request, res: Response) => {
    const sub = guardExportRead(req, res, deps.callerSub);
    if (!sub) return;
    if (Object.keys(req.query || {}).length > 0) {
      res.status(400).json({ error: 'invalid_export_query' });
      return;
    }
    const payload = buildHomeDiagnosticsPayload({
      index: deps.readDeviceIndex(sub),
      scenes: deps.readScenes(sub),
      tvs: ((readLan(sub)?.tvs || []) as ExportTvRecord[]),
      guide: deps.readOperationsGuide(sub),
    });
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="smart-home-diagnostics.json"');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(`${JSON.stringify(payload, null, 2)}\n`);
  });

  registerSummaryAndRunbookRoutes(router, deps);
}
