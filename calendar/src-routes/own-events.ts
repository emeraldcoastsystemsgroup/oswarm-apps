/** Events a person adds in OSHAL: the caller's own rows, never written to Google Calendar. */
import { Router } from 'express';
import { randomUUID } from 'crypto';
import type { AppContext } from '@/app/composition/app-context';
import { createChildLogger } from '@/shared/logger';
import { hasOffset, localLabel, offsetOf, validZone, wallToInstant } from './event-time';
import { copyNote, GOOGLE_NOTE, liveGaps, readGoogleLive, readWords, type GoogleLive } from './google-live';
import { eventsToIcs, findEventConflicts } from './ical-export';
import { eventsToCsv, filterAgendaEvents, findFreeSlots, parseExportFilter, parseFreeSlotsQuery, type FreeSlotsOptions } from './free-slots';
import { agendaToJsonBundle, agendaToMarkdown, summarizeAgenda } from './agenda-summary';

const log = createChildLogger({ module: 'calendar.own-events' });

/** The most events one person keeps here; a full calendar answers 409 instead of growing without bound. */
export const MAX_OWN_EVENTS = 500;
/** Where a saved event lives, said in every answer so nobody reads it as a Google write. */
export const WHERE = 'Saved to your Open Swarm calendar in Calendar Preparation. It is not added to Google Calendar.';
const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** A repeat sent to this single-event store is refused, never saved as its first date alone (the 20-weeks defect). */
const REPEATS_ELSEWHERE = 'Your Open Swarm calendar keeps single events only, so nothing was saved. A repeating event is added to Google Calendar as one series.';
const NEEDS_ZONE = 'A start time needs the person\'s time zone: send "timeZone" (the IANA zone named on the Current time line, like America/Chicago) with a local start like 2026-11-06T18:00, or a start with its UTC offset like 2026-11-06T18:00:00-06:00.';

/** One saved event as the routes answer it. */
export interface OwnEvent { id: string; revision: string; title: string; start: string; end: string | null; allDay: boolean; timeZone: string | null; local: string; location: string | null; notes: string | null; createdAt: string }
/** The revision a row saved before revisions existed answers with (migration 006 adds the column, null for older rows). */
export const ORIGINAL = 'o.original';
/** The columns every read of an own event selects. */
export const COLUMNS = 'id,title,starts_at,ends_at,all_day,time_zone,location,notes,created_at,revision';
/** A fresh revision for a saved or changed row. */
export const freshRevision = () => `o.${randomUUID().replace(/-/g, '').slice(0, 16)}`;

/** A validated new event, or the reason it was refused. */
export type Parsed = { ok: true; title: string; startsAt: string; endsAt: string | null; allDay: boolean; zone: string | null; location: string | null; notes: string | null } | { ok: false; error: string };

/**
 * @description A calendar day as midnight UTC, only when the text is a real date (2026-02-30 is refused).
 * @param text - A 'YYYY-MM-DD' day.
 * @returns The instant, or null.
 */
export function dayInstant(text: string): string | null {
  if (!DAY.test(text)) return null;
  const at = new Date(`${text}T00:00:00.000Z`);
  return !Number.isNaN(at.getTime()) && at.toISOString().slice(0, 10) === text ? at.toISOString() : null;
}

/**
 * @description A timed start or end. With its own UTC offset (or Z) it names its instant; without one it is the person's
 * wall-clock time in their zone, converted with that zone's rules for that date. Without either the clock time is unknown
 * here, and guessing would put the event at the wrong hour.
 * @param text - An ISO 8601 date-time.
 * @param zone - The person's valid IANA zone, or null.
 * @returns The instant, or null.
 */
export function timedInstant(text: string, zone: string | null): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(text)) return null;
  if (!hasOffset(text)) return zone ? wallToInstant(text, zone) : null;
  const at = Date.parse(text);
  return Number.isFinite(at) ? new Date(at).toISOString() : null;
}

/** Optional text bounded to its column, or null. */
function bounded(value: unknown, max: number): string | null | undefined {
  if (value == null || value === '') return null;
  if (typeof value !== 'string') return undefined;
  const text = value.trim();
  return text.length <= max ? text || null : undefined;
}

/**
 * @description Validate a new event exactly as the add route stores it. A date-only start is an all-day event; a timed start
 * needs its UTC offset or the person's "timeZone"; an end may not precede the start. The saved zone is the named zone, else the
 * offset the start carried, so the event is shown later in the time the person meant.
 * @param body - The request body: { title, start, end?, allDay?, timeZone?, location?, notes? }.
 * @returns The stored values, or the refusal the person reads.
 */
export function parseEvent(body: any): Parsed {
  if (body?.repeat != null || body?.recurrence != null) return { ok: false, error: REPEATS_ELSEWHERE };
  const title = typeof body?.title === 'string' ? body.title.trim() : '';
  if (!title || title.length > 120) return { ok: false, error: 'A title of 1 to 120 characters is required.' };
  const zone = validZone(body?.timeZone);
  if (body?.timeZone != null && body.timeZone !== '' && !zone) return { ok: false, error: 'timeZone must be an IANA time zone such as America/Chicago.' };
  const start = typeof body?.start === 'string' ? body.start.trim() : '';
  const allDay = body?.allDay === true || DAY.test(start);
  const startsAt = allDay ? dayInstant(start.slice(0, 10)) : timedInstant(start, zone);
  if (!startsAt) return { ok: false, error: allDay ? 'An all-day start is a date like 2026-11-07.' : NEEDS_ZONE };
  const endText = typeof body?.end === 'string' ? body.end.trim() : '';
  const endsAt = !endText ? null : allDay ? dayInstant(endText.slice(0, 10)) : timedInstant(endText, zone);
  if (endText && !endsAt) return { ok: false, error: allDay ? 'An all-day end is a date like 2026-11-08.' : 'An end time is the same form as the start, like 2026-11-08T21:00 with the timeZone.' };
  if (endsAt && Date.parse(endsAt) < Date.parse(startsAt)) return { ok: false, error: 'The end is before the start.' };
  const location = bounded(body?.location, 200), notes = bounded(body?.notes, 2000);
  if (location === undefined) return { ok: false, error: 'A location is text of at most 200 characters.' };
  if (notes === undefined) return { ok: false, error: 'Notes are text of at most 2000 characters.' };
  return { ok: true, title, startsAt, endsAt, allDay, zone: allDay ? null : zone || offsetOf(start), location, notes };
}

/**
 * @description A stored row as the routes answer it: an all-day start is its 'YYYY-MM-DD' day (the shape a synced all-day
 * event has), a timed one an ISO instant, and "local" is the start in words in the zone it was entered in.
 * @param row - A calendar_own_events row.
 * @returns The event.
 */
export function ownEvent(row: any): OwnEvent {
  const iso = (value: any) => (value == null ? null : new Date(value).toISOString());
  const start = iso(row.starts_at) as string, end = iso(row.ends_at), allDay = row.all_day === true;
  const shown = allDay ? start.slice(0, 10) : start, timeZone = typeof row.time_zone === 'string' && row.time_zone ? row.time_zone : null;
  return { id: String(row.id), revision: typeof row.revision === 'string' && row.revision ? row.revision : ORIGINAL, title: String(row.title), start: shown, end: end && allDay ? end.slice(0, 10) : end,
    allDay, timeZone, local: localLabel(shown, allDay, timeZone), location: row.location ?? null, notes: row.notes ?? null, createdAt: iso(row.created_at) as string };
}

/**
 * @description The caller's own events from the start of today (UTC) on, soonest first.
 * @param ctx - The application context (its pool).
 * @param sub - The verified caller.
 * @param now - Clock seam.
 * @returns At most 100 events.
 */
export async function readOwnEvents(ctx: AppContext, sub: string, now = new Date()): Promise<OwnEvent[]> {
  const from = `${now.toISOString().slice(0, 10)}T00:00:00.000Z`;
  const q = await ctx.pool.query({ text: `SELECT ${COLUMNS} FROM calendar_own_events WHERE user_sub = $1 AND starts_at >= $2 ORDER BY starts_at ASC LIMIT 100`, values: [sub, from], query_timeout: 1800 } as any);
  return q.rows.map(ownEvent);
}

/** A closed civil-day window; timed events are projected into this viewer zone. */
export function agendaWindow(query: any): { from: string; to: string; tz: string } {
  if (!query || Object.keys(query).some(k => !['from', 'to', 'tz'].includes(k))) throw new Error('invalid_calendar_window');
  const { from, to, tz } = query;
  if (typeof from !== 'string' || typeof to !== 'string' || typeof tz !== 'string' || !dayInstant(from) || !dayInstant(to) || !validZone(tz)) throw new Error('invalid_calendar_window');
  const days = (Date.parse(to) - Date.parse(from)) / 86400000;
  if (days < 0 || days > 61) throw new Error('invalid_calendar_window');
  return { from, to, tz };
}
function civilDay(value: number, zone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(value));
  const field = (type: string) => parts.find(p => p.type === type)!.value;
  return `${field('year')}-${field('month')}-${field('day')}`;
}
/** Exclusive event ends never spill into the next civil day. All-day dates never shift zones. A Google event keeps the name of
 * the calendar it is on (null for the primary one). */
export function agendaEvent(event: any, source: 'oshal' | 'google', zone: string, index = 0): any {
  if (!event || typeof event.title !== 'string' || typeof event.start !== 'string') throw new Error('invalid_saved_event');
  const allDay = event.allDay === true;
  const start = allDay ? dayInstant(event.start) : hasOffset(event.start) ? Date.parse(event.start) : NaN;
  const startMs = typeof start === 'string' ? Date.parse(start) : start;
  const end = event.end == null ? null : allDay ? dayInstant(event.end) : typeof event.end === 'string' && hasOffset(event.end) ? Date.parse(event.end) : NaN;
  const endMs = typeof end === 'string' ? Date.parse(end) : end;
  if (!Number.isFinite(startMs) || (event.end != null && (!Number.isFinite(endMs) || Number(endMs) < startMs))) throw new Error('invalid_saved_event');
  const last = endMs != null && endMs > startMs ? endMs - 1 : startMs;
  return { id: String(event.id || ''), key: `${source}:${event.id || index}`, source, title: event.title.slice(0, 120),
    start: event.start, end: event.end ?? null, allDay, timeZone: event.timeZone ?? null,
    firstDay: allDay ? event.start : civilDay(startMs, zone), lastDay: allDay ? new Date(last).toISOString().slice(0, 10) : civilDay(last, zone),
    location: source === 'oshal' ? event.location ?? null : null, notes: source === 'oshal' ? event.notes ?? null : null, revision: source === 'oshal' ? event.revision ?? null : null,
    url: source === 'google' && typeof event.url === 'string' ? event.url : null, calendar: source === 'google' && typeof event.calendar === 'string' ? event.calendar : null };
}

/** The window's civil days in the viewer's zone as the instants Google is asked for (to's day included). */
function windowInstants(window: { from: string; to: string; tz: string }): { timeMin: string; timeMax: string } {
  const after = new Date(Date.parse(`${window.to}T00:00:00.000Z`) + 86400000).toISOString().slice(0, 10);
  return { timeMin: wallToInstant(`${window.from}T00:00`, window.tz) as string, timeMax: wallToInstant(`${after}T00:00`, window.tz) as string };
}

/**
 * @description The Google events of the agenda: read live; only when Google did not answer, the saved copy (more than 250
 * saved entries still refuses the read). What the screen must say rides in warnings (a gap in what is shown) or the note.
 * @param live - The live read.
 * @param row - The caller's saved snapshot row, or undefined.
 * @returns The events, warnings, the note and the `google` block.
 */
function agendaGoogle(live: GoogleLive, row: any): { rows: any[]; warnings: string[]; google: any } {
  const block = { state: live.state as string, readAt: null as string | null, syncedAt: null as string | null, calendars: [] as string[], unread: [] as string[], primaryOnly: null as boolean | null, note: '' };
  if (live.state === 'live') {
    const gaps = liveGaps(live), steady = live.unlisted === 'not-allowed' ? gaps.slice(0, 1) : [];
    Object.assign(block, { readAt: live.readAt, calendars: ['primary', ...live.read], unread: live.unread, primaryOnly: !live.listed, note: [readWords(live), ...gaps].join(' ') });
    return { rows: live.events, warnings: gaps.filter((g) => !steady.includes(g)), google: block };
  }
  if (live.state === 'no-answer' && row) {
    if (!Array.isArray(row.events) || row.events.length > 250) throw new Error('calendar_snapshot_invalid_or_overflow');
    const note = copyNote(new Date(row.synced_at));
    Object.assign(block, { state: 'saved-copy', syncedAt: new Date(row.synced_at).toISOString(), note });
    return { rows: row.events, warnings: [note], google: block };
  }
  block.note = GOOGLE_NOTE[live.state];
  return { rows: [], warnings: live.state === 'not-connected' ? [] : [block.note], google: block };
}

/** Read the complete bounded owned calendar, including history and events already underway, and Google Calendar live. */
export async function readAgenda(ctx: AppContext, sub: string, window: { from: string; to: string; tz: string }, budgetMs?: number): Promise<any> {
  const own = await ctx.pool.query({ text: `SELECT ${COLUMNS} FROM calendar_own_events WHERE user_sub = $1 ORDER BY starts_at ASC LIMIT 501`, values: [sub], query_timeout: 1800 } as any);
  if (own.rows.length > MAX_OWN_EVENTS) throw new Error('calendar_capacity_exceeded');
  const saved = await ctx.pool.query({ text: 'SELECT events,synced_at FROM calendar_preparation_snapshots WHERE user_sub = $1', values: [sub], query_timeout: 1800 } as any);
  const row = saved.rows[0], live = await readGoogleLive(ctx, sub, windowInstants(window), budgetMs);
  const google = agendaGoogle(live, row);
  const warnings: string[] = [...google.warnings], events: any[] = [];
  for (const [source, rows] of [['oshal', own.rows.map(ownEvent)], ['google', google.rows]] as any) {
    rows.forEach((event: any, index: number) => {
      try { const item = agendaEvent(event, source, window.tz, index); if (item.firstDay <= window.to && item.lastDay >= window.from) events.push(item); }
      catch (_) { warnings.push(`An invalid saved ${source} event could not be displayed.`); }
    });
  }
  const syncedAt = row ? new Date(row.synced_at).toISOString() : null;
  events.sort((a, b) => a.firstDay.localeCompare(b.firstDay) || Number(b.allDay) - Number(a.allDay) || Date.parse(a.start) - Date.parse(b.start) || a.key.localeCompare(b.key));
  return { window, events, partial: warnings.length > 0, warnings, google: google.google,
    snapshot: { state: row ? 'saved' : 'missing', syncedAt, coverageFrom: syncedAt, coverageTo: syncedAt ? new Date(Date.parse(syncedAt) + 30 * 86400000).toISOString() : null, primaryOnly: true, maxEvents: 250, complete: false } };
}

/** The verified caller, or null after answering 401. */
function caller(req: any, res: any): string | null {
  const o = req.oidc, sub = o?.user?.sub;
  if (!sub || o?.isAuthenticated?.() !== true) {
    res.status(401).json({ error: 'not_authenticated' });
    return null;
  }
  return String(sub);
}

/**
 * @description Add one event for the caller: confirm required, validated, at most MAX_OWN_EVENTS, and never a second copy of an
 * event already saved with the same title, start and all-day flag.
 * @param ctx - The application context (its pool).
 * @param sub - The verified caller.
 * @param body - The request body.
 * @returns The HTTP status and body to answer.
 */
async function addEvent(ctx: AppContext, sub: string, body: any): Promise<{ status: number; body: any }> {
  if (body?.confirm !== true) return { status: 400, body: { error: 'Confirm adding the event' } };
  const parsed = parseEvent(body);
  if (!parsed.ok) return { status: 400, body: { error: parsed.error } };
  const count = await ctx.pool.query({ text: 'SELECT COUNT(*) AS n FROM calendar_own_events WHERE user_sub = $1', values: [sub], query_timeout: 1800 } as any);
  if (Number(count.rows[0]?.n || 0) >= MAX_OWN_EVENTS) return { status: 409, body: { error: `Your Open Swarm calendar already holds ${MAX_OWN_EVENTS} events. Remove some before adding more.` } };
  const same = await ctx.pool.query({ text: `SELECT ${COLUMNS} FROM calendar_own_events WHERE user_sub = $1 AND title = $2 AND starts_at = $3 AND all_day = $4 LIMIT 1`, values: [sub, parsed.title, parsed.startsAt, parsed.allDay], query_timeout: 1800 } as any);
  if (same.rows.length) {
    const saved = ownEvent(same.rows[0]);
    return { status: 409, body: { error: `"${saved.title}" on ${saved.local} is already on your Open Swarm calendar; nothing was added.`, duplicate: true, event: saved, where: WHERE } };
  }
  const id = randomUUID(), createdAt = new Date().toISOString(), revision = freshRevision();
  await ctx.pool.query('INSERT INTO calendar_own_events(user_sub,id,title,starts_at,ends_at,all_day,time_zone,location,notes,created_at,revision) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
    [sub, id, parsed.title, parsed.startsAt, parsed.endsAt, parsed.allDay, parsed.zone, parsed.location, parsed.notes, createdAt, revision]);
  const event = ownEvent({ id, title: parsed.title, starts_at: parsed.startsAt, ends_at: parsed.endsAt, all_day: parsed.allDay, time_zone: parsed.zone, location: parsed.location, notes: parsed.notes, created_at: createdAt, revision });
  return { status: 201, body: { ok: true, event, where: WHERE } };
}

/**
 * @description Remove one of the caller's own events by id.
 * @param ctx - The application context (its pool).
 * @param sub - The verified caller.
 * @param id - The event id from the path.
 * @returns The HTTP status and body to answer.
 */
async function removeEvent(ctx: AppContext, sub: string, id: string): Promise<{ status: number; body: any }> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { status: 400, body: { error: 'An event id is required.' } };
  const gone = await ctx.pool.query('DELETE FROM calendar_own_events WHERE user_sub = $1 AND id = $2', [sub, id]);
  if (!gone.rowCount) return { status: 404, body: { error: 'No such event in your Open Swarm calendar.' } };
  return { status: 200, body: { ok: true, removed: id } };
}

/**
 * @description Mounted at /api/calendar/events: the caller's own events, never another person's, and the agenda that lists them
 * with the caller's Google calendars read live. Every GET only reads.
 * @param ctx - The application context.
 * @param options - `liveBudgetMs` shortens the agenda's Google budget for a test; the kernel mounts the factory with the context alone.
 * @returns The router.
 */
function readAccessGuard(req: any, res: any): string | null {
  res.setHeader('Cache-Control', 'no-store');
  const sub = caller(req, res);
  if (!sub) return null;
  if (['x-oshal-tenant-id', 'x-tenant-id', 'x-oshal-owner', 'x-oshal-principal-id'].some(k => req.headers[k] != null)) {
    res.status(400).json({ error: 'caller_override_refused' });
    return null;
  }
  return sub;
}

function agendaReadGuard(req: any, res: any): { sub: string; window: { from: string; to: string; tz: string } } | null {
  const sub = readAccessGuard(req, res);
  if (!sub) return null;
  try { return { sub, window: agendaWindow(req.query) }; }
  catch (_) { res.status(400).json({ error: 'invalid_calendar_window' }); return null; }
}

function exportReadGuard(req: any, res: any): { sub: string; window: { from: string; to: string; tz: string }; q: string; source: 'all' | 'google' | 'oshal' } | null {
  const sub = readAccessGuard(req, res);
  if (!sub) return null;
  try {
    const parsed = parseExportFilter(req.query);
    return { sub, window: agendaWindow(parsed.windowQuery), q: parsed.q, source: parsed.source };
  } catch (err) {
    res.status(400).json({ error: err instanceof Error && err.message === 'invalid_calendar_filter' ? 'invalid_calendar_filter' : 'invalid_calendar_window' });
    return null;
  }
}

function freeSlotsReadGuard(req: any, res: any): { sub: string; window: { from: string; to: string; tz: string }; options: FreeSlotsOptions } | null {
  const sub = readAccessGuard(req, res);
  if (!sub) return null;
  try {
    const parsed = parseFreeSlotsQuery(req.query);
    return { sub, window: agendaWindow(parsed.windowQuery), options: parsed.options };
  } catch (err) {
    res.status(400).json({ error: err instanceof Error && err.message === 'invalid_free_slots_params' ? 'invalid_free_slots_params' : 'invalid_calendar_window' });
    return null;
  }
}

function sendReadError(res: any, err: unknown, label: string): void {
  log.error({ err }, label);
  res.status(503).json({ error: err instanceof Error && /^calendar_/.test(err.message) ? err.message : 'calendar_read_unavailable' });
}

function sendAttachment(res: any, contentType: string, filename: string, payload: string, headOnly: boolean): void {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Content-Type', contentType);
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Length', String(Buffer.byteLength(payload, 'utf8')));
  if (headOnly) { res.status(200).end(); return; }
  res.send(payload);
}

function mountExportHandler(
  r: any,
  routePath: string,
  contentType: string,
  ext: string,
  ctx: AppContext,
  options: { liveBudgetMs?: number },
  render: (events: any[], g: { window: { from: string; to: string; tz: string }; q: string; source: 'all' | 'google' | 'oshal' }) => string,
): void {
  const handle = (headOnly: boolean) => async (req: any, res: any) => {
    const g = exportReadGuard(req, res);
    if (!g) return;
    try {
      const agenda = await readAgenda(ctx, g.sub, g.window, options.liveBudgetMs);
      const events = filterAgendaEvents(agenda.events || [], { q: g.q, source: g.source });
      sendAttachment(res, contentType, `calendar-${g.window.from}-to-${g.window.to}.${ext}`, render(events, g), headOnly);
    } catch (err) { sendReadError(res, err, `Calendar ${ext.toUpperCase()} export failed`); }
  };
  r.get(routePath, handle(false));
  if (typeof r.head === 'function') r.head(routePath, handle(true));
}

function mountExportAndSummaryRoutes(r: any, ctx: AppContext, options: { liveBudgetMs?: number }): void {
  r.get('/summary', async (req: any, res: any) => {
    const g = exportReadGuard(req, res);
    if (!g) return;
    try {
      const agenda = await readAgenda(ctx, g.sub, g.window, options.liveBudgetMs);
      const events = filterAgendaEvents(agenda.events || [], { q: g.q, source: g.source });
      const conflicts = findEventConflicts(events);
      res.setHeader('Cache-Control', 'private, no-store');
      res.json({
        window: g.window,
        filter: { q: g.q || null, source: g.source },
        summary: summarizeAgenda(events, conflicts),
        partial: Boolean(agenda.partial),
        warnings: agenda.warnings || [],
      });
    } catch (err) { sendReadError(res, err, 'Calendar summary read failed'); }
  });
  mountExportHandler(r, '/export.ics', 'text/calendar; charset=utf-8', 'ics', ctx, options,
    (events) => eventsToIcs(events, { calName: 'Open Swarm Calendar' }));
  mountExportHandler(r, '/export.csv', 'text/csv; charset=utf-8', 'csv', ctx, options,
    (events) => eventsToCsv(events));
  mountExportHandler(r, '/export.json', 'application/json; charset=utf-8', 'json', ctx, options,
    (events, g) => agendaToJsonBundle(events, summarizeAgenda(events, findEventConflicts(events)), g.window, { q: g.q, source: g.source }));
  mountExportHandler(r, '/export.md', 'text/markdown; charset=utf-8', 'md', ctx, options,
    (events, g) => agendaToMarkdown(events, summarizeAgenda(events, findEventConflicts(events)), g.window));
}

export function createOwnEventsRoutes(ctx: AppContext, options: { liveBudgetMs?: number } = {}) {
  const r = Router();
  r.get('/agenda', async (req, res) => {
    const g = agendaReadGuard(req, res);
    if (!g) return;
    try { res.json(await readAgenda(ctx, g.sub, g.window, options.liveBudgetMs)); }
    catch (err) { sendReadError(res, err, 'Personal calendar read failed'); }
  });
  mountExportAndSummaryRoutes(r, ctx, options);
  r.get('/free-slots', async (req, res) => {
    const g = freeSlotsReadGuard(req, res);
    if (!g) return;
    try {
      const agenda = await readAgenda(ctx, g.sub, g.window, options.liveBudgetMs);
      const result = findFreeSlots(agenda.events || [], g.window, g.options, wallToInstant);
      res.json({
        window: g.window, options: g.options, count: result.slots.length, truncated: result.truncated,
        slots: result.slots, partial: Boolean(agenda.partial), warnings: agenda.warnings || [],
      });
    } catch (err) { sendReadError(res, err, 'Calendar free slots read failed'); }
  });
  r.get('/conflicts', async (req, res) => {
    const g = agendaReadGuard(req, res);
    if (!g) return;
    try {
      const agenda = await readAgenda(ctx, g.sub, g.window, options.liveBudgetMs);
      const conflicts = findEventConflicts(agenda.events || []);
      res.json({ window: g.window, count: conflicts.length, conflicts });
    } catch (err) { sendReadError(res, err, 'Calendar conflict check failed'); }
  });
  r.get('/', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const sub = caller(req, res);
    if (!sub) return;
    try {
      res.json({ events: await readOwnEvents(ctx, sub), where: WHERE });
    } catch (err) {
      log.error({ err }, 'Own calendar events read failed');
      res.status(503).json({ error: 'Your saved events cannot be read right now.' });
    }
  });
  r.post('/', async (req, res) => {
    const sub = caller(req, res);
    if (!sub) return;
    try {
      const out = await addEvent(ctx, sub, req.body);
      res.status(out.status).json(out.body);
    } catch (err) {
      log.error({ err }, 'Own calendar event add failed');
      res.status(503).json({ error: 'The event was not saved. Try again.' });
    }
  });
  r.delete('/:id', async (req, res) => {
    const sub = caller(req, res);
    if (!sub) return;
    try {
      const out = await removeEvent(ctx, sub, String(req.params.id || ''));
      res.status(out.status).json(out.body);
    } catch (err) {
      log.error({ err }, 'Own calendar event removal failed');
      res.status(503).json({ error: 'The event was not removed. Try again.' });
    }
  });
  return r;
}
