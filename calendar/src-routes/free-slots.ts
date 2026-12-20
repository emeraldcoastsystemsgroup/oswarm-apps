
export interface AgendaItem {
  id: string;
  key?: string;
  source: 'oshal' | 'google';
  title: string;
  start: string;
  end: string | null;
  allDay: boolean;
  firstDay: string;
  lastDay: string;
  location?: string | null;
  notes?: string | null;
  calendar?: string | null;
}

export interface FreeSlotsOptions {
  durationMin: number;
  dayStart: string;
  dayEnd: string;
  includeWeekends: boolean;
  blockAllDay: boolean;
  limit: number;
}

export interface FreeSlot {
  day: string;
  start: string;
  end: string;
  startLocal: string;
  endLocal: string;
  durationMinutes: number;
  allDayEvents: string[];
}

const HHMM = /^([01]\d|2[0-4]):([0-5]\d)$/;
const EXPORT_KEYS = new Set(['from', 'to', 'tz', 'q', 'source']);
const FREE_KEYS = new Set(['from', 'to', 'tz', 'durationMin', 'dayStart', 'dayEnd', 'includeWeekends', 'blockAllDay', 'limit']);

/** @description Escape one RFC 4180 CSV field and neutralize spreadsheet formula prefixes. */
export function csvCell(value: unknown): string {
  let text = String(value ?? '').replace(/\0/g, '');
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

/** @description Person-facing calendar label for an agenda event. */
export function sourceLabel(ev: Pick<AgendaItem, 'source' | 'calendar'>): string {
  if (ev.source === 'oshal') return 'Open Swarm';
  return ev.calendar ? `Google · ${ev.calendar}` : 'Google';
}

/** @description Parse optional export query filters (q, source) without relaxing window checks. */
export function parseExportFilter(query: any): { windowQuery: { from: unknown; to: unknown; tz: unknown }; q: string; source: 'all' | 'google' | 'oshal' } {
  if (!query || Object.keys(query).some((k) => !EXPORT_KEYS.has(k))) throw new Error('invalid_calendar_window');
  const rawSource = query.source == null || query.source === '' ? 'all' : String(query.source);
  if (rawSource !== 'all' && rawSource !== 'google' && rawSource !== 'oshal') throw new Error('invalid_calendar_filter');
  if (query.q != null && (typeof query.q !== 'string' || query.q.length > 120)) throw new Error('invalid_calendar_filter');
  return {
    windowQuery: { from: query.from, to: query.to, tz: query.tz },
    q: typeof query.q === 'string' ? query.q.trim() : '',
    source: rawSource,
  };
}

/** @description Filter agenda items by optional source ('google'|'oshal'|'all') and case-insensitive keyword q. */
export function filterAgendaEvents(events: AgendaItem[], filter: { q?: string; source?: 'all' | 'google' | 'oshal' } = {}): AgendaItem[] {
  const source = filter.source || 'all';
  const q = String(filter.q || '').trim().toLowerCase();
  return (events || []).filter((ev) => {
    if (source !== 'all' && ev.source !== source) return false;
    if (!q) return true;
    const hay = [ev.title, ev.location, ev.notes, ev.calendar, sourceLabel(ev)].filter(Boolean).join(' ').toLowerCase();
    return hay.includes(q);
  });
}

/** @description Serialize bounded agenda events into formula-safe RFC 4180 CSV with CRLF line endings. */
export function eventsToCsv(events: AgendaItem[]): string {
  const lines = ['Title,Start,End,All Day,Calendar,Location,Notes'];
  for (const ev of events || []) {
    lines.push([
      csvCell(ev.title || '(untitled)'),
      csvCell(ev.start || ''),
      csvCell(ev.end || ''),
      csvCell(ev.allDay ? 'Yes' : 'No'),
      csvCell(sourceLabel(ev)),
      csvCell(ev.location || ''),
      csvCell(ev.notes || ''),
    ].join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}

function parseMinutes(hhmm: unknown, fallback: string, allow2400: boolean): { text: string; minutes: number } {
  const raw = hhmm == null || hhmm === '' ? fallback : String(hhmm).trim();
  const m = HHMM.exec(raw);
  if (!m) throw new Error('invalid_free_slots_params');
  const h = Number(m[1]), min = Number(m[2]);
  if (h === 24 && (!allow2400 || min !== 0)) throw new Error('invalid_free_slots_params');
  return { text: raw, minutes: h * 60 + min };
}

function parseBoolParam(raw: unknown, fallback: boolean): boolean {
  if (raw == null || raw === '') return fallback;
  const s = String(raw).trim().toLowerCase();
  if (s === 'true' || s === '1') return true;
  if (s === 'false' || s === '0') return false;
  throw new Error('invalid_free_slots_params');
}

function parseIntParam(raw: unknown, fallback: number, min: number, max: number): number {
  if (raw == null || raw === '') return fallback;
  if (!/^\d+$/.test(String(raw).trim())) throw new Error('invalid_free_slots_params');
  const n = Number(String(raw).trim());
  if (!Number.isInteger(n) || n < min || n > max) throw new Error('invalid_free_slots_params');
  return n;
}

/** @description Validate query parameters for GET /api/calendar/events/free-slots. */
export function parseFreeSlotsQuery(query: any): { windowQuery: { from: unknown; to: unknown; tz: unknown }; options: FreeSlotsOptions } {
  if (!query || Object.keys(query).some((k) => !FREE_KEYS.has(k))) throw new Error('invalid_free_slots_params');
  const start = parseMinutes(query.dayStart, '09:00', false);
  const end = parseMinutes(query.dayEnd, '17:00', true);
  if (end.minutes <= start.minutes) throw new Error('invalid_free_slots_params');
  return {
    windowQuery: { from: query.from, to: query.to, tz: query.tz },
    options: {
      durationMin: parseIntParam(query.durationMin, 30, 15, 480),
      dayStart: start.text,
      dayEnd: end.text,
      includeWeekends: parseBoolParam(query.includeWeekends, true),
      blockAllDay: parseBoolParam(query.blockAllDay, false),
      limit: parseIntParam(query.limit, 50, 1, 200),
    },
  };
}

function nextCivilDay(day: string): string {
  return new Date(Date.parse(`${day}T00:00:00.000Z`) + 86400000).toISOString().slice(0, 10);
}

function isWeekendDay(day: string): boolean {
  const dow = new Date(`${day}T12:00:00.000Z`).getUTCDay();
  return dow === 0 || dow === 6;
}

/** @description Format an instant as YYYY-MM-DDTHH:MM in the target IANA time zone. */
export function formatLocalWall(ms: number, tz: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(new Date(ms));
  const f = (type: string) => parts.find((p) => p.type === type)?.value || '00';
  const hour = f('hour') === '24' ? '00' : f('hour');
  return `${f('year')}-${f('month')}-${f('day')}T${hour}:${f('minute')}`;
}

function mergeBusy(intervals: Array<[number, number]>): Array<[number, number]> {
  if (!intervals.length) return [];
  const sorted = intervals.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const out: Array<[number, number]> = [sorted[0].slice() as [number, number]];
  for (let i = 1; i < sorted.length; i++) {
    const prev = out[out.length - 1], cur = sorted[i];
    if (cur[0] <= prev[1]) prev[1] = Math.max(prev[1], cur[1]);
    else out.push([cur[0], cur[1]]);
  }
  return out;
}

function timedBusyIntervals(events: AgendaItem[], winStart: number, winEnd: number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (const ev of events || []) {
    if (ev.allDay || !ev.start) continue;
    const s = Date.parse(ev.start);
    const e = ev.end ? Date.parse(ev.end) : s + 3600000;
    if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s) continue;
    if (e <= winStart || s >= winEnd) continue;
    out.push([Math.max(s, winStart), Math.min(e, winEnd)]);
  }
  return mergeBusy(out);
}

function dayWorkingBounds(day: string, dayStart: string, dayEnd: string, tz: string, wallToInstantFn: (wall: string, zone: string) => string | null): [number, number] | null {
  const startIso = wallToInstantFn(`${day}T${dayStart}`, tz);
  const endWall = dayEnd === '24:00' ? `${nextCivilDay(day)}T00:00` : `${day}T${dayEnd}`;
  const endIso = wallToInstantFn(endWall, tz);
  if (!startIso || !endIso) return null;
  const s = Date.parse(startIso), e = Date.parse(endIso);
  return Number.isFinite(s) && Number.isFinite(e) && e > s ? [s, e] : null;
}

/** @description Find open availability windows inside each day's working hours across combined events. */
export function findFreeSlots(
  events: AgendaItem[],
  window: { from: string; to: string; tz: string },
  options: FreeSlotsOptions,
  wallToInstantFn: (wall: string, zone: string) => string | null,
): { slots: FreeSlot[]; truncated: boolean } {
  const minMs = options.durationMin * 60000;
  const slots: FreeSlot[] = [];
  let truncated = false;
  for (let day = window.from; day <= window.to; day = nextCivilDay(day)) {
    if (!options.includeWeekends && isWeekendDay(day)) continue;
    const allDayTitles = (events || []).filter((e) => e.allDay && e.firstDay <= day && e.lastDay >= day).map((e) => e.title);
    if (options.blockAllDay && allDayTitles.length) continue;
    const bounds = dayWorkingBounds(day, options.dayStart, options.dayEnd, window.tz, wallToInstantFn);
    if (!bounds) continue;
    const [winStart, winEnd] = bounds;
    const busy = timedBusyIntervals(events, winStart, winEnd);
    let cursor = winStart;
    const candidates: Array<[number, number]> = [];
    for (const [bStart, bEnd] of busy) {
      if (bStart - cursor >= minMs) candidates.push([cursor, bStart]);
      cursor = Math.max(cursor, bEnd);
    }
    if (winEnd - cursor >= minMs) candidates.push([cursor, winEnd]);
    for (const [s, e] of candidates) {
      if (slots.length >= options.limit) { truncated = true; return { slots, truncated }; }
      slots.push({
        day,
        start: new Date(s).toISOString(),
        end: new Date(e).toISOString(),
        startLocal: formatLocalWall(s, window.tz),
        endLocal: formatLocalWall(e, window.tz),
        durationMinutes: Math.round((e - s) / 60000),
        allDayEvents: allDayTitles,
      });
    }
  }
  return { slots, truncated };
}
