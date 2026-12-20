
export interface ExportablePass {
  riseUtcMs?: number;
  culminationUtcMs?: number;
  setUtcMs?: number;
  riseUtc?: string | null;
  culminationUtc?: string | null;
  setUtc?: string | null;
  durationS?: number;
  maxElevationDeg?: number;
  riseAzimuthDeg?: number;
  setAzimuthDeg?: number;
}

export interface ExportablePrediction {
  satnum?: number | string;
  satName?: string;
  startUtcMs?: number;
  startUtc?: string | null;
  horizonHours?: number;
  elevationMaskDeg?: number;
  station?: { latDeg?: number; lonDeg?: number; altKm?: number };
  passes?: readonly ExportablePass[];
}

export interface PassExportOptions {
  satId?: string;
  station?: { latDeg?: number; lonDeg?: number; altKm?: number };
  elevationMaskDeg?: number;
  nowIso?: string;
}

/** @description Escape a CSV text cell and neutralize leading spreadsheet formula triggers. */
export function csvCell(value: unknown): string {
  const s = String(value ?? '');
  const safe = /^[\s]*[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

function isoOf(iso: string | null | undefined, ms: number | undefined): string {
  if (typeof iso === 'string' && Number.isFinite(Date.parse(iso))) return new Date(Date.parse(iso)).toISOString();
  if (typeof ms === 'number' && Number.isFinite(ms)) return new Date(ms).toISOString();
  return '';
}

function numStr(v: unknown, places: number): string {
  return typeof v === 'number' && Number.isFinite(v) ? v.toFixed(places) : '';
}

/** @description Format SGP4 pass predictions as an RFC 4180 formula-safe CSV contact schedule. */
export function passesToCsv(prediction: ExportablePrediction, opts: PassExportOptions = {}): string {
  const st = opts.station || prediction.station || {};
  const satId = opts.satId || prediction.satName || (prediction.satnum !== undefined ? `NORAD-${prediction.satnum}` : 'satellite');
  const satnum = prediction.satnum !== undefined ? String(prediction.satnum) : '';
  const mask = opts.elevationMaskDeg ?? prediction.elevationMaskDeg;
  const header = 'pass_no,sat_id,satnum,rise_utc,culmination_utc,set_utc,duration_s,max_el_deg,rise_az_deg,set_az_deg,station_lat_deg,station_lon_deg,station_alt_km,elevation_mask_deg';
  const rows = (prediction.passes || []).map((p, idx) => [
    String(idx + 1),
    csvCell(satId),
    csvCell(satnum),
    isoOf(p.riseUtc, p.riseUtcMs),
    isoOf(p.culminationUtc, p.culminationUtcMs),
    isoOf(p.setUtc, p.setUtcMs),
    numStr(p.durationS, 1),
    numStr(p.maxElevationDeg, 2),
    numStr(p.riseAzimuthDeg, 1),
    numStr(p.setAzimuthDeg, 1),
    numStr(st.latDeg, 4),
    numStr(st.lonDeg, 4),
    numStr(st.altKm, 3),
    numStr(mask, 1),
  ].join(','));
  return [header, ...rows].join('\r\n') + '\r\n';
}

function escapeIcal(value: unknown): string {
  return String(value ?? '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\n/g, '\\n');
}

/** @description Fold one iCalendar line to <= 75 UTF-8 octets per RFC 5545 §3.1. */
export function foldIcalLine(line: string): string {
  if (Buffer.byteLength(line, 'utf8') <= 75) return line;
  const out: string[] = [];
  let cur = '';
  let limit = 75;
  for (const ch of line) {
    const next = cur + ch;
    if (Buffer.byteLength(next, 'utf8') > limit && cur.length > 0) {
      out.push(cur);
      cur = ch;
      limit = 74;
    } else {
      cur = next;
    }
  }
  if (cur.length > 0) out.push(cur);
  return out.join('\r\n ');
}

function utcStamp(iso: string): string {
  return iso.replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

/** @description Format SGP4 pass predictions as an RFC 5545 CRLF iCalendar (.ics) contact schedule. */
export function passesToIcs(prediction: ExportablePrediction, opts: PassExportOptions = {}): string {
  const st = opts.station || prediction.station || {};
  const satLabel = opts.satId || prediction.satName || (prediction.satnum !== undefined ? `NORAD ${prediction.satnum}` : 'Satellite');
  const satnumSafe = String(prediction.satnum ?? satLabel).replace(/[^A-Za-z0-9._-]/g, '-').slice(0, 64) || 'sat';
  const stamp = utcStamp(opts.nowIso ? new Date(Date.parse(opts.nowIso)).toISOString() : new Date().toISOString());
  const loc = Number.isFinite(st.latDeg) && Number.isFinite(st.lonDeg)
    ? `GS ${Number(st.latDeg).toFixed(2)}, ${Number(st.lonDeg).toFixed(2)} (${Number(st.altKm || 0).toFixed(2)} km)`
    : '';
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Open Swarm//Sat Ops//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcal(`${satLabel} Passes`)}`,
  ];
  (prediction.passes || []).forEach((p, idx) => {
    const rise = isoOf(p.riseUtc, p.riseUtcMs);
    const set = isoOf(p.setUtc, p.setUtcMs);
    const maxUtc = isoOf(p.culminationUtc, p.culminationUtcMs);
    if (!rise || !set || Date.parse(set) <= Date.parse(rise)) return;
    const maxEl = numStr(p.maxElevationDeg, 1);
    const durMin = typeof p.durationS === 'number' && Number.isFinite(p.durationS) ? Math.round(p.durationS / 60) : 0;
    const desc = [
      `AOS (rise): ${rise}`,
      maxUtc ? `Max elevation: ${maxEl} deg at ${maxUtc}` : `Max elevation: ${maxEl} deg`,
      `LOS (set): ${set}`,
      `Duration: ${durMin} min (${numStr(p.durationS, 0)} s)`,
      p.riseAzimuthDeg !== undefined ? `Azimuth: rise ${numStr(p.riseAzimuthDeg, 1)} deg -> set ${numStr(p.setAzimuthDeg, 1)} deg` : '',
    ].filter(Boolean).join('\n');
    lines.push(
      'BEGIN:VEVENT',
      `UID:${satnumSafe}-${utcStamp(rise)}-${idx + 1}@sat-ops.oswarm.ai`,
      `DTSTAMP:${stamp}`,
      `DTSTART:${utcStamp(rise)}`,
      `DTEND:${utcStamp(set)}`,
      `SUMMARY:${escapeIcal(`${satLabel} Pass #${idx + 1} (max ${maxEl || '?'} deg)`)}`,
      ...(loc ? [`LOCATION:${escapeIcal(loc)}`] : []),
      `DESCRIPTION:${escapeIcal(desc)}`,
      'STATUS:CONFIRMED',
      'END:VEVENT',
    );
  });
  lines.push('END:VCALENDAR');
  return lines.map(foldIcalLine).join('\r\n') + '\r\n';
}
