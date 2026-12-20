
import { sourceLabel, type AgendaItem } from './free-slots';
import type { EventConflict } from './ical-export';

export interface CalendarBucketSummary {
  name: string;
  count: number;
  scheduledMinutes: number;
}

export interface DaySummaryRow {
  day: string;
  count: number;
  scheduledMinutes: number;
  titles: string[];
}

export interface AgendaSummary {
  totalEvents: number;
  timedEvents: number;
  allDayEvents: number;
  bySource: { local: number; google: number };
  byCalendar: CalendarBucketSummary[];
  totalScheduledMinutes: number;
  daysWithEvents: number;
  busiestDay: { day: string; count: number; scheduledMinutes: number } | null;
  conflictCount: number;
  conflicts: EventConflict[];
  days: DaySummaryRow[];
}

function eventDurationMinutes(ev: AgendaItem): number {
  if (ev.allDay || !ev.start || !ev.end) return 0;
  const startMs = Date.parse(ev.start);
  const endMs = Date.parse(ev.end);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return 0;
  return Math.round((endMs - startMs) / 60_000);
}

function cleanMdText(value: unknown): string {
  return String(value ?? '').replace(/\0/g, '').replace(/[\r\n]+/g, ' ').trim();
}

function findBusiestDay(days: readonly DaySummaryRow[]): { day: string; count: number; scheduledMinutes: number } | null {
  let best: { day: string; count: number; scheduledMinutes: number } | null = null;
  for (const d of days) {
    if (!best || d.count > best.count || (d.count === best.count && d.scheduledMinutes > best.scheduledMinutes)) {
      best = { day: d.day, count: d.count, scheduledMinutes: d.scheduledMinutes };
    }
  }
  return best;
}

/** @description Compute deterministic schedule counts, per-calendar totals, scheduled minutes, busiest day, and conflicts. */
export function summarizeAgenda(
  events: readonly AgendaItem[],
  conflicts: readonly EventConflict[] = [],
): AgendaSummary {
  const bySource = { local: 0, google: 0 };
  const calMap = new Map<string, CalendarBucketSummary>();
  const dayMap = new Map<string, DaySummaryRow>();
  let timedEvents = 0, allDayEvents = 0, totalScheduledMinutes = 0;

  for (const ev of events || []) {
    if (ev.source === 'google') bySource.google += 1;
    else bySource.local += 1;
    const mins = eventDurationMinutes(ev);
    if (ev.allDay) allDayEvents += 1; else timedEvents += 1;
    totalScheduledMinutes += mins;
    const calName = sourceLabel(ev);
    const cal = calMap.get(calName) || { name: calName, count: 0, scheduledMinutes: 0 };
    cal.count += 1; cal.scheduledMinutes += mins; calMap.set(calName, cal);
    const day = ev.firstDay || String(ev.start || '').slice(0, 10) || 'unknown';
    const dRow = dayMap.get(day) || { day, count: 0, scheduledMinutes: 0, titles: [] };
    dRow.count += 1; dRow.scheduledMinutes += mins;
    if (dRow.titles.length < 8) dRow.titles.push(String(ev.title || '(untitled)'));
    dayMap.set(day, dRow);
  }
  const byCalendar = [...calMap.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  const days = [...dayMap.values()].sort((a, b) => a.day.localeCompare(b.day));
  return {
    totalEvents: (events || []).length, timedEvents, allDayEvents, bySource, byCalendar,
    totalScheduledMinutes, daysWithEvents: days.length, busiestDay: findBusiestDay(days),
    conflictCount: conflicts.length, conflicts: [...conflicts], days,
  };
}

/** @description Serialize filtered agenda events and summary into a credential-free, allowlisted JSON document. */
export function agendaToJsonBundle(
  events: readonly AgendaItem[],
  summary: AgendaSummary,
  window: { from: string; to: string; tz: string },
  filter: { q: string; source: 'all' | 'google' | 'oshal' },
): string {
  const safeEvents = (events || []).map((ev) => ({
    id: String(ev.id || ''),
    source: ev.source,
    calendar: sourceLabel(ev),
    title: String(ev.title || '(untitled)'),
    start: String(ev.start || ''),
    end: ev.end ?? null,
    allDay: Boolean(ev.allDay),
    firstDay: String(ev.firstDay || ''),
    lastDay: String(ev.lastDay || ''),
    location: ev.location ?? null,
    notes: ev.notes ?? null,
  }));
  return JSON.stringify({
    schemaVersion: 1,
    product: 'Open Swarm Calendar',
    window,
    filter: { q: filter.q || null, source: filter.source },
    summary,
    events: safeEvents,
  }, null, 2) + '\n';
}

function formatHours(minutes: number): string {
  const hrs = Math.round((minutes / 60) * 10) / 10;
  return `${hrs} hr${hrs === 1 ? '' : 's'} (${minutes} min)`;
}

/** @description Render filtered agenda events and summary into a clean Markdown schedule digest. */
export function agendaToMarkdown(
  events: readonly AgendaItem[],
  summary: AgendaSummary,
  window: { from: string; to: string; tz: string },
): string {
  const lines = [
    `# Open Swarm Calendar — ${window.from} to ${window.to}`,
    '',
    `- **Time zone:** ${window.tz}`,
    `- **Events:** ${summary.totalEvents} (${summary.timedEvents} timed, ${summary.allDayEvents} all-day)`,
    `- **Scheduled time:** ${formatHours(summary.totalScheduledMinutes)}`,
    `- **Scheduling conflicts:** ${summary.conflictCount}`,
  ];
  if (summary.busiestDay) {
    lines.push(`- **Busiest day:** ${summary.busiestDay.day} (${summary.busiestDay.count} event${summary.busiestDay.count === 1 ? '' : 's'})`);
  }
  if (summary.conflicts.length) {
    lines.push('', '## Scheduling Conflicts', '');
    for (const c of summary.conflicts) {
      lines.push(`- **${cleanMdText(c.eventA.title)}** overlaps **${cleanMdText(c.eventB.title)}** (${c.overlapMinutes} min)`);
    }
  }
  lines.push('', '## Schedule', '');
  if (!events.length) {
    lines.push('_No events match this window and filter._', '');
    return lines.join('\n');
  }
  let currentDay = '';
  for (const ev of events) {
    const day = ev.firstDay || String(ev.start || '').slice(0, 10);
    if (day !== currentDay) {
      currentDay = day;
      lines.push(`### ${day}`, '');
    }
    const span = ev.allDay ? 'All day' : ev.end ? `${ev.start} → ${ev.end}` : ev.start;
    const parts = [`- **${cleanMdText(ev.title || '(untitled)')}** (${span}) — ${cleanMdText(sourceLabel(ev))}`];
    if (ev.location) parts.push(`  - Location: ${cleanMdText(ev.location)}`);
    if (ev.notes) parts.push(`  - Notes: ${cleanMdText(ev.notes)}`);
    lines.push(...parts);
  }
  lines.push('');
  return lines.join('\n');
}
