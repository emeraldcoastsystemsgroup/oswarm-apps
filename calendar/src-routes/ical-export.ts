
export interface IcalEventInput {
  id?: string;
  key?: string;
  title?: string;
  start?: string;
  end?: string;
  allDay?: boolean;
  location?: string;
  notes?: string;
  source?: string;
  calendar?: string;
}

export interface EventConflict {
  eventA: { id: string; title: string; start: string; end: string; source: string };
  eventB: { id: string; title: string; start: string; end: string; source: string };
  overlapStartUtc: string;
  overlapEndUtc: string;
  overlapMinutes: number;
}

const YMD = /^(\d{4})-(\d{2})-(\d{2})$/;

/** @description Escape RFC 5545 TEXT property values (\, ;, ,, newlines). */
export function escapeIcalText(value: unknown): string {
  return String(value ?? '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\n/g, '\\n');
}

/** @description Fold one iCalendar content line to <= 75 UTF-8 octets per RFC 5545 §3.1 without splitting multi-byte codepoints. */
export function foldIcalLine(line: string): string {
  if (Buffer.byteLength(line, 'utf8') <= 75) return line;
  const parts: string[] = [];
  let cur = '';
  let limit = 75;
  for (const ch of line) {
    const next = cur + ch;
    if (Buffer.byteLength(next, 'utf8') > limit && cur.length > 0) {
      parts.push(cur);
      cur = ch;
      limit = 74;
    } else {
      cur = next;
    }
  }
  if (cur.length > 0) parts.push(cur);
  return parts.join('\r\n ');
}

/** @description Format a UTC ISO instant or epoch ms as RFC 5545 YYYYMMDDTHHMMSSZ. */
export function utcStamp(value: string | number | undefined): string | null {
  if (value === undefined || value === null || value === '') return null;
  const ms = typeof value === 'number' ? value : Date.parse(String(value));
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

function nextCivilDay(ymd: string): string | null {
  const m = YMD.exec(ymd);
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + 1));
  return d.toISOString().slice(0, 10);
}

function dateStamp(ymd: string | undefined): string | null {
  const m = YMD.exec(String(ymd || '').slice(0, 10));
  return m ? `${m[1]}${m[2]}${m[3]}` : null;
}

function safeUid(ev: IcalEventInput, index: number): string {
  const raw = String(ev.id || ev.key || `event-${index + 1}`).replace(/[^A-Za-z0-9._-]/g, '-').slice(0, 120);
  return `${raw || `event-${index + 1}`}@calendar.oswarm.ai`;
}

function buildVeventLines(ev: IcalEventInput, index: number, stamp: string): string[] | null {
  const lines = ['BEGIN:VEVENT', `UID:${safeUid(ev, index)}`, `DTSTAMP:${stamp}`];
  if (ev.allDay) {
    const startDay = String(ev.start || '').slice(0, 10);
    const startVal = dateStamp(startDay);
    if (!startVal) return null;
    const endRaw = String(ev.end || '').slice(0, 10);
    const endDay = dateStamp(endRaw) && endRaw > startDay ? endRaw : nextCivilDay(startDay);
    const endVal = endDay ? dateStamp(endDay) : null;
    lines.push(`DTSTART;VALUE=DATE:${startVal}`);
    if (endVal) lines.push(`DTEND;VALUE=DATE:${endVal}`);
  } else {
    const startVal = utcStamp(ev.start);
    if (!startVal) return null;
    lines.push(`DTSTART:${startVal}`);
    const endVal = utcStamp(ev.end);
    if (endVal && Date.parse(String(ev.end)) > Date.parse(String(ev.start))) lines.push(`DTEND:${endVal}`);
  }
  lines.push(`SUMMARY:${escapeIcalText(ev.title || '(untitled)')}`);
  if (ev.location && String(ev.location).trim()) lines.push(`LOCATION:${escapeIcalText(ev.location)}`);
  if (ev.notes && String(ev.notes).trim()) lines.push(`DESCRIPTION:${escapeIcalText(ev.notes)}`);
  lines.push('STATUS:CONFIRMED', 'END:VEVENT');
  return lines;
}

/** @description Serialize an array of calendar events into a valid RFC 5545 CRLF iCalendar document. */
export function eventsToIcs(events: readonly IcalEventInput[], opts: { calName?: string; nowIso?: string } = {}): string {
  const stamp = utcStamp(opts.nowIso || new Date().toISOString()) || '20260101T000000Z';
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Open Swarm//Calendar//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
  ];
  if (opts.calName) lines.push(`X-WR-CALNAME:${escapeIcalText(opts.calName)}`);
  events.forEach((ev, idx) => {
    const vevent = buildVeventLines(ev, idx, stamp);
    if (vevent) lines.push(...vevent);
  });
  lines.push('END:VCALENDAR');
  return lines.map(foldIcalLine).join('\r\n') + '\r\n';
}

/** @description Detect all overlapping pairs of timed events (strictly excluding back-to-back events where end === start). */
export function findEventConflicts(events: readonly IcalEventInput[]): EventConflict[] {
  const timed = events
    .filter((e) => !e.allDay && e.start && e.end)
    .map((e, i) => ({
      id: String(e.id || e.key || `event-${i + 1}`),
      title: String(e.title || '(untitled)'),
      start: String(e.start),
      end: String(e.end),
      source: String(e.source || 'oshal'),
      startMs: Date.parse(String(e.start)),
      endMs: Date.parse(String(e.end)),
    }))
    .filter((e) => Number.isFinite(e.startMs) && Number.isFinite(e.endMs) && e.endMs > e.startMs)
    .sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs || a.id.localeCompare(b.id));

  const out: EventConflict[] = [];
  for (let i = 0; i < timed.length; i += 1) {
    const a = timed[i];
    for (let j = i + 1; j < timed.length; j += 1) {
      const b = timed[j];
      if (b.startMs >= a.endMs) break;
      const overlapStart = Math.max(a.startMs, b.startMs);
      const overlapEnd = Math.min(a.endMs, b.endMs);
      if (overlapEnd <= overlapStart) continue;
      out.push({
        eventA: { id: a.id, title: a.title, start: a.start, end: a.end, source: a.source },
        eventB: { id: b.id, title: b.title, start: b.start, end: b.end, source: b.source },
        overlapStartUtc: new Date(overlapStart).toISOString(),
        overlapEndUtc: new Date(overlapEnd).toISOString(),
        overlapMinutes: Math.max(1, Math.round((overlapEnd - overlapStart) / 60000)),
      });
    }
  }
  return out;
}
