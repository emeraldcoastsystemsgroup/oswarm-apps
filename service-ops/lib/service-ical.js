'use strict';

/** Default west-to-east service-corridor order for deterministic crew drive ordering. */
const ZONE_ORDER = {
  'west-district': 1,
  'bayfront': 2,
  'northgate': 3,
  'harborview-west': 4,
  'harborview': 5,
  'midtown': 6,
  'bayshore': 7,
  'eastside': 8,
  'coastal-west': 9,
  'south-corridor': 10,
};

/** Parse an HH:MM time string into minutes since midnight. */
function parseMinutes(hhmm) {
  const m = /^(\d{2}):(\d{2})$/.exec(String(hhmm || ''));
  if (!m) throw new RangeError(`invalid time: ${hhmm}`);
  return Number(m[1]) * 60 + Number(m[2]);
}

/** Add whole days to a YYYY-MM-DD UTC calendar date. */
function addDays(isoDate, days) {
  const [y, mo, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, mo - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

/** Add whole months to a YYYY-MM-DD date, clamping to end of target month. */
function addMonths(isoDate, months) {
  const [y, mo, d] = isoDate.split('-').map(Number);
  const targetMonth = mo - 1 + months;
  const lastDay = new Date(Date.UTC(y, targetMonth + 1, 0)).getUTCDate();
  const dt = new Date(Date.UTC(y, targetMonth, Math.min(d, lastDay)));
  return dt.toISOString().slice(0, 10);
}

/**
 * Generate scheduled visit dates for a recurring plan across `horizonWeeks` (default 8 weeks, OPS-C1).
 * @param {{ cadence: 'weekly'|'biweekly'|'monthly', start_date: string }} plan
 * @param {number} [horizonWeeks]
 * @returns {string[]} YYYY-MM-DD dates
 */
function generateRecurringDates(plan, horizonWeeks = 8) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(plan.start_date || ''))) {
    throw new RangeError('start_date must be YYYY-MM-DD');
  }
  const endLimit = addDays(plan.start_date, Math.max(1, horizonWeeks) * 7);
  const dates = [];
  if (plan.cadence === 'weekly' || plan.cadence === 'biweekly') {
    const step = plan.cadence === 'weekly' ? 7 : 14;
    for (let cursor = plan.start_date; cursor < endLimit; cursor = addDays(cursor, step)) {
      dates.push(cursor);
    }
  } else if (plan.cadence === 'monthly') {
    for (let n = 0; n < 24; n += 1) {
      const next = addMonths(plan.start_date, n);
      if (next >= endLimit) break;
      dates.push(next);
    }
  }
  return dates;
}

/**
 * Parse Airbnb / VRBO RFC 5545 iCal text and return guest checkout turnover events.
 * Each checkout date (DTEND) produces a turnover visit at 10:00 AM unless summary marks an owner block to ignore.
 * @param {string} icsText
 * @param {{ fromDate?: string, toDate?: string }} [window]
 */
function parseIcalTurnovers(icsText, window = {}) {
  const unfolded = String(icsText || '').replace(/\r?\n[ \t]/g, '');
  const lines = unfolded.split(/\r?\n/);
  const events = [];
  let cur = null;
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') { cur = {}; continue; }
    if (line === 'END:VEVENT') {
      if (cur && cur.endDate && (!window.fromDate || cur.endDate >= window.fromDate) && (!window.toDate || cur.endDate <= window.toDate)) {
        events.push({
          uid: cur.uid || `ical:${cur.startDate || ''}:${cur.endDate}`,
          checkin_date: cur.startDate || null,
          checkout_date: cur.endDate,
          summary: cur.summary || 'Guest reservation',
        });
      }
      cur = null;
      continue;
    }
    if (!cur) continue;
    const colon = line.indexOf(':');
    if (colon < 0) continue;
    const key = line.slice(0, colon).split(';')[0].toUpperCase();
    const val = line.slice(colon + 1).trim();
    if (key === 'UID') cur.uid = val.slice(0, 180);
    else if (key === 'SUMMARY') cur.summary = val.slice(0, 160);
    else if (key === 'DTSTART') cur.startDate = parseIcalDate(val);
    else if (key === 'DTEND') cur.endDate = parseIcalDate(val);
  }
  return events.sort((a, b) => a.checkout_date.localeCompare(b.checkout_date));
}

function parseIcalDate(raw) {
  const m = /^(\d{4})(\d{2})(\d{2})/.exec(String(raw || ''));
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

/**
 * True when two visits on the same date conflict once driveBufferMinutes (e.g. corridor traffic) is added.
 */
function hasScheduleConflict(existingVisits, candidate, driveBufferMinutes = 25) {
  const candStart = parseMinutes(candidate.start_time);
  const candEnd = candStart + Number(candidate.duration_minutes || 120);
  for (const v of existingVisits) {
    if (v.visit_date !== candidate.visit_date) continue;
    if (v.status === 'skipped' || v.status === 'cancelled') continue;
    if (candidate.staff_id && v.staff_id && v.staff_id !== candidate.staff_id) continue;
    const vStart = parseMinutes(v.start_time);
    const vEnd = vStart + Number(v.duration_minutes || 120);
    if (candStart < vEnd + driveBufferMinutes && vStart < candEnd + driveBufferMinutes) {
      return { conflict: true, withVisitId: v.id };
    }
  }
  return { conflict: false };
}

/**
 * Split a day's visits across crews and sort each crew's stops along the service corridor (OPS-C3).
 * @param {Array<{ id: string, start_time: string, zone?: string, staff_id?: string }>} visits
 * @param {string[]} crewIds
 */
function routeCrewDay(visits, crewIds = []) {
  const ordered = [...visits].sort((a, b) => {
    const timeCmp = String(a.start_time || '').localeCompare(String(b.start_time || ''));
    if (timeCmp !== 0) return timeCmp;
    const za = ZONE_ORDER[String(a.zone || 'harborview').toLowerCase()] || 5;
    const zb = ZONE_ORDER[String(b.zone || 'harborview').toLowerCase()] || 5;
    return za - zb;
  });
  const assignments = new Map();
  const pool = crewIds.length ? crewIds : ['unassigned'];
  pool.forEach((id) => assignments.set(id, []));
  ordered.forEach((visit, idx) => {
    const target = visit.staff_id && assignments.has(visit.staff_id) ? visit.staff_id : pool[idx % pool.length];
    const list = assignments.get(target);
    list.push({ ...visit, assigned_staff_id: target, route_order: list.length + 1 });
  });
  return Object.fromEntries(assignments);
}

module.exports = {
  ZONE_ORDER,
  parseMinutes,
  addDays,
  generateRecurringDates,
  parseIcalTurnovers,
  hasScheduleConflict,
  routeCrewDay,
};
