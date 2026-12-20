/**
 * -----------------------------------------------------------------------------
 * @module rides-export
 */

import type { Request } from 'express';

export interface RideHistoryRow {
  pickup?: string | null;
  dropoff?: string | null;
  ride_type?: string | null;
  est_fare_low?: string | number | null;
  est_fare_high?: string | number | null;
  deep_link?: string | null;
  created_at?: string | Date | null;
}

export interface RidesTripsFilter {
  ok: true;
  q: string;
  rideType: string;
  limit: number;
}

export interface RidesTripsError {
  ok: false;
  error: string;
  message: string;
}

const FORMULA_LEAD = /^[=+\-@\t\r]/;
const OVERRIDE_HEADERS = [
  'x-user-id',
  'x-user-sub',
  'x-tenant-id',
  'x-forwarded-user',
  'x-remote-user',
  'x-auth-user',
];
const ALLOWED_FILTER_KEYS = new Set(['q', 'rideType', 'limit']);

/** Reject untrusted client identity override headers on read-only export routes. */
export function rejectClientOverrideHeaders(req: Request, trustedServiceSub: string | undefined): RidesTripsError | null {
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

/** Parse a finite fare value when explicitly present on a saved trip row, else null. */
export function parseSavedFare(value: unknown): number | null {
  if (value === null || value === undefined || String(value).trim() === '') return null;
  const num = Number(value);
  return Number.isFinite(num) && num >= 0 ? Math.round(num * 100) / 100 : null;
}

/** Validate query parameters for filtered Rides history and export routes. */
export function parseTripsFilter(query: Record<string, unknown> | undefined): RidesTripsFilter | RidesTripsError {
  const src = query && typeof query === 'object' ? query : {};
  for (const key of Object.keys(src)) {
    if (!ALLOWED_FILTER_KEYS.has(key)) {
      return { ok: false, error: 'invalid_trips_filter', message: `Unsupported filter parameter: ${key}` };
    }
  }
  if (Array.isArray(src.q) || Array.isArray(src.rideType) || Array.isArray(src.limit)) {
    return { ok: false, error: 'invalid_trips_filter', message: 'Filter parameters must be single values.' };
  }
  const q = src.q === undefined || src.q === null ? '' : String(src.q).trim();
  if (q.length > 120) {
    return { ok: false, error: 'invalid_trips_filter', message: 'Filter q must be 120 characters or fewer.' };
  }
  const rideType = src.rideType === undefined || src.rideType === null ? '' : String(src.rideType).trim().toLowerCase();
  if (rideType.length > 40) {
    return { ok: false, error: 'invalid_trips_filter', message: 'Filter rideType must be 40 characters or fewer.' };
  }
  let limit = 100;
  if (src.limit !== undefined && src.limit !== null && String(src.limit).trim() !== '') {
    const parsed = Number(src.limit);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 200) {
      return { ok: false, error: 'invalid_trips_filter', message: 'Filter limit must be an integer between 1 and 200.' };
    }
    limit = parsed;
  }
  return { ok: true, q, rideType, limit };
}

/** Filter saved trip rows by rideType (exact case-insensitive) and keyword q across pickup, dropoff, and ride_type. */
export function filterTripRows<T extends RideHistoryRow>(trips: T[], filter: { q?: string; rideType?: string }): T[] {
  const q = String(filter.q || '').trim().toLowerCase();
  const rideType = String(filter.rideType || '').trim().toLowerCase();
  return trips.filter((trip) => {
    if (rideType && String(trip.ride_type || '').trim().toLowerCase() !== rideType) return false;
    if (!q) return true;
    const hay = [trip.pickup, trip.dropoff, trip.ride_type].map((v) => String(v || '').toLowerCase()).join(' ');
    return hay.includes(q);
  });
}

/** Compute honest summary counts and estimated fare totals from saved trips without inventing missing fares. */
export function summarizeTrips(trips: RideHistoryRow[]): {
  totalTrips: number;
  pricedTrips: number;
  unpricedTrips: number;
  estTotalLow: number | null;
  estTotalHigh: number | null;
  rideTypes: string[];
  topDestinations: Array<{ dropoff: string; count: number }>;
} {
  let pricedTrips = 0;
  let sumLow = 0;
  let sumHigh = 0;
  const types = new Set<string>();
  const destMap = new Map<string, { dropoff: string; count: number }>();
  for (const trip of trips) {
    const low = parseSavedFare(trip.est_fare_low);
    const high = parseSavedFare(trip.est_fare_high);
    if (low !== null && high !== null) {
      pricedTrips += 1;
      sumLow += low;
      sumHigh += high;
    }
    const rt = String(trip.ride_type || '').trim();
    if (rt) types.add(rt);
    const dropoff = String(trip.dropoff || '').trim();
    if (dropoff) {
      const key = dropoff.toLowerCase();
      const entry = destMap.get(key) || { dropoff, count: 0 };
      entry.count += 1;
      destMap.set(key, entry);
    }
  }
  const topDestinations = [...destMap.values()]
    .sort((a, b) => b.count - a.count || a.dropoff.localeCompare(b.dropoff))
    .slice(0, 5);
  return {
    totalTrips: trips.length,
    pricedTrips,
    unpricedTrips: trips.length - pricedTrips,
    estTotalLow: pricedTrips > 0 ? Math.round(sumLow * 100) / 100 : null,
    estTotalHigh: pricedTrips > 0 ? Math.round(sumHigh * 100) / 100 : null,
    rideTypes: [...types].sort((a, b) => a.localeCompare(b)),
    topDestinations,
  };
}

/** Format an ISO timestamp safely from Date or string. */
function formatIsoTime(value: unknown): string {
  if (!value) return '';
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value.toISOString() : '';
  const raw = String(value).trim();
  const parsed = new Date(raw);
  return Number.isFinite(parsed.getTime()) ? parsed.toISOString() : raw;
}

/** Format saved trips as RFC 4180 CSV with formula-safe text cells and unquoted numeric fare columns. */
export function tripsToCsv(trips: RideHistoryRow[]): string {
  const lines = ['Planned At,Pickup,Dropoff,Ride Type,Est Fare Low USD,Est Fare High USD'];
  for (const trip of trips) {
    const low = parseSavedFare(trip.est_fare_low);
    const high = parseSavedFare(trip.est_fare_high);
    lines.push([
      csvCell(formatIsoTime(trip.created_at)),
      csvCell(trip.pickup || ''),
      csvCell(trip.dropoff || ''),
      csvCell(trip.ride_type || ''),
      low === null ? '' : low.toFixed(2),
      high === null ? '' : high.toFixed(2),
    ].join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}

/** Build a strictly allowlisted, credential-free and booking-link-free JSON export of saved trips. */
export function buildTripsJsonExport(
  trips: RideHistoryRow[],
  filter: { q: string; rideType: string; limit: number },
  exportedAt?: string,
): Record<string, unknown> {
  return {
    exportedAt: exportedAt || new Date().toISOString(),
    filter: { q: filter.q, rideType: filter.rideType, limit: filter.limit },
    summary: summarizeTrips(trips),
    trips: trips.map((trip) => ({
      createdAt: formatIsoTime(trip.created_at) || null,
      pickup: trip.pickup ? String(trip.pickup) : null,
      dropoff: trip.dropoff ? String(trip.dropoff) : null,
      rideType: trip.ride_type ? String(trip.ride_type) : null,
      estFareLow: parseSavedFare(trip.est_fare_low),
      estFareHigh: parseSavedFare(trip.est_fare_high),
    })),
  };
}

export interface DestinationSummaryRow {
  dropoff: string;
  tripCount: number;
  mostUsedRideType: string | null;
  lastPlannedAt: string | null;
  pricedTrips: number;
  avgEstFareLow: number | null;
  avgEstFareHigh: number | null;
}

/** Aggregate saved trips by dropoff destination with honest fare averages (never inventing missing fares). */
export function summarizeDestinations(trips: RideHistoryRow[]): DestinationSummaryRow[] {
  const groups = new Map<string, {
    dropoff: string;
    tripCount: number;
    rideTypes: Map<string, number>;
    lastPlannedMs: number;
    lastPlannedAt: string | null;
    pricedTrips: number;
    sumLow: number;
    sumHigh: number;
  }>();

  for (const trip of trips) {
    const dropoff = String(trip.dropoff || '').trim();
    if (!dropoff) continue;
    const key = dropoff.toLowerCase();
    let entry = groups.get(key);
    if (!entry) {
      entry = {
        dropoff,
        tripCount: 0,
        rideTypes: new Map(),
        lastPlannedMs: -1,
        lastPlannedAt: null,
        pricedTrips: 0,
        sumLow: 0,
        sumHigh: 0,
      };
      groups.set(key, entry);
    }
    entry.tripCount += 1;

    const rideType = String(trip.ride_type || '').trim().toLowerCase();
    if (rideType) {
      entry.rideTypes.set(rideType, (entry.rideTypes.get(rideType) || 0) + 1);
    }

    const iso = formatIsoTime(trip.created_at);
    if (iso) {
      const ms = Date.parse(iso);
      if (Number.isFinite(ms)) {
        if (ms > entry.lastPlannedMs) {
          entry.lastPlannedMs = ms;
          entry.lastPlannedAt = iso;
        }
      } else if (!entry.lastPlannedAt) {
        entry.lastPlannedAt = iso;
      }
    }

    const low = parseSavedFare(trip.est_fare_low);
    const high = parseSavedFare(trip.est_fare_high);
    if (low !== null && high !== null) {
      entry.pricedTrips += 1;
      entry.sumLow += low;
      entry.sumHigh += high;
    }
  }

  return [...groups.values()]
    .map((entry): DestinationSummaryRow => {
      let mostUsedRideType: string | null = null;
      let maxTypeCount = -1;
      for (const [rt, count] of entry.rideTypes.entries()) {
        if (count > maxTypeCount || (count === maxTypeCount && mostUsedRideType !== null && rt.localeCompare(mostUsedRideType) < 0)) {
          maxTypeCount = count;
          mostUsedRideType = rt;
        }
      }
      return {
        dropoff: entry.dropoff,
        tripCount: entry.tripCount,
        mostUsedRideType,
        lastPlannedAt: entry.lastPlannedAt,
        pricedTrips: entry.pricedTrips,
        avgEstFareLow: entry.pricedTrips > 0 ? Math.round((entry.sumLow / entry.pricedTrips) * 100) / 100 : null,
        avgEstFareHigh: entry.pricedTrips > 0 ? Math.round((entry.sumHigh / entry.pricedTrips) * 100) / 100 : null,
      };
    })
    .sort((a, b) => (
      b.tripCount - a.tripCount
      || String(b.lastPlannedAt || '').localeCompare(String(a.lastPlannedAt || ''))
      || a.dropoff.localeCompare(b.dropoff)
    ));
}

/** Format frequent destinations summary as formula-safe RFC 4180 CSV. */
export function destinationsToCsv(destinations: DestinationSummaryRow[]): string {
  const lines = ['Destination,Trip Count,Most Used Ride Type,Last Planned At,Priced Trips,Avg Est Fare Low USD,Avg Est Fare High USD'];
  for (const row of destinations) {
    lines.push([
      csvCell(row.dropoff),
      String(row.tripCount),
      csvCell(row.mostUsedRideType || ''),
      csvCell(row.lastPlannedAt || ''),
      String(row.pricedTrips),
      row.avgEstFareLow === null ? '' : row.avgEstFareLow.toFixed(2),
      row.avgEstFareHigh === null ? '' : row.avgEstFareHigh.toFixed(2),
    ].join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}

/** Build a strictly allowlisted, credential-free and booking-link-free JSON export of frequent destinations. */
export function buildDestinationsJsonExport(
  trips: RideHistoryRow[],
  filter: { q: string; rideType: string; limit: number },
  exportedAt?: string,
): Record<string, unknown> {
  const destinations = summarizeDestinations(trips);
  return {
    schema: 'rides-destinations-export.v1',
    exportedAt: exportedAt || new Date().toISOString(),
    filter: { q: filter.q, rideType: filter.rideType, limit: filter.limit },
    summary: summarizeTrips(trips),
    destinationCount: destinations.length,
    destinations,
  };
}

/** Build an owner-scoped Trips summary payload omitting raw saved addresses, user_sub, and booking links. */
export function buildTripsSummaryPayload(
  trips: RideHistoryRow[],
  filter: { q: string; rideType: string; limit: number },
  profile?: Record<string, unknown> | null,
  generatedAt?: string,
): Record<string, unknown> {
  const destinations = summarizeDestinations(trips);
  const p = profile || {};
  const defaultRideType = String(p.default_ride_type || '').trim();
  return {
    schema: 'rides-trips-summary.v1',
    generatedAt: generatedAt || new Date().toISOString(),
    filter: { q: filter.q, rideType: filter.rideType, limit: filter.limit },
    summary: summarizeTrips(trips),
    destinationCount: destinations.length,
    savedPlaces: {
      hasHome: Boolean(String(p.home_address || '').trim()),
      hasWork: Boolean(String(p.work_address || '').trim()),
      defaultRideType: defaultRideType || null,
    },
  };
}
