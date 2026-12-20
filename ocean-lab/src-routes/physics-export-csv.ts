
// The package serves this exact module in the browser. Node receives its CommonJS export.
const harvestConsole = require('../tools/harvest-console.js') as {
  SITES: ReadonlyArray<{ id: string }>;
  SOILS: ReadonlyArray<{ id: string }>;
  DEFAULTS: Record<string, unknown>;
  serverSimulationRequest: (state: Record<string, unknown>) => Record<string, unknown>;
};

import type { EnergyBudgetSample } from './engine/energy';
import type { BemtResult, BladeSpec, BladeStation } from './engine/rotor-design';

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

/**
 * @description Format a numeric physics scalar cleanly while preserving both microwatt and megawatt precision.
 * @param value - Numeric value to format.
 * @returns Compact decimal/scientific string, or empty string when non-finite.
 */
function fmtNum(value: number): string {
  if (!Number.isFinite(value)) return '';
  if (Object.is(value, -0) || value === 0) return '0';
  return Number(value.toPrecision(7)).toString();
}

/**
 * @description Escape a single CSV cell per RFC 4180 while neutralizing spreadsheet formula injection on string cells.
 * @param value - Primitive cell value.
 * @returns Escaped CSV field string.
 */
export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return fmtNum(value);
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  let text = String(value);
  if (FORMULA_PREFIX.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

/**
 * @description Join CSV rows with RFC 4180 CRLF terminators.
 * @param headers - Column names.
 * @param rows - Data rows.
 * @returns Full CRLF-terminated CSV payload.
 */
function buildCsv(headers: readonly string[], rows: ReadonlyArray<ReadonlyArray<unknown>>): string {
  const lines = [headers.map(csvCell).join(',')];
  for (const row of rows) lines.push(row.map(csvCell).join(','));
  return `${lines.join('\r\n')}\r\n`;
}

/**
 * @description Linearly interpolate blade chord at a normalized radius fraction from design stations.
 * @param sorted - Stations sorted ascending by `radiusFrac`.
 * @param rFrac - Normalized radial coordinate `r / R`.
 * @returns Interpolated chord in metres.
 */
function interpolateChordM(sorted: readonly BladeStation[], rFrac: number): number {
  if (sorted.length === 0) return 0;
  if (rFrac <= sorted[0].radiusFrac) return sorted[0].chordM;
  const last = sorted[sorted.length - 1];
  if (rFrac >= last.radiusFrac) return last.chordM;
  for (let i = 1; i < sorted.length; i += 1) {
    const a = sorted[i - 1];
    const b = sorted[i];
    if (rFrac <= b.radiusFrac) {
      const span = b.radiusFrac - a.radiusFrac;
      const t = span > 0 ? (rFrac - a.radiusFrac) / span : 0;
      return a.chordM + t * (b.chordM - a.chordM);
    }
  }
  return last.chordM;
}

/**
 * @description Serialize an Ocean Lab harvest energy-budget time series as RFC 4180 CSV.
 * @param samples - Retained or downsampled energy-budget samples.
 * @returns RFC 4180 CSV text.
 */
export function harvestSeriesToCsv(samples: readonly EnergyBudgetSample[]): string {
  const headers = ['t_hours', 'harvest_w', 'draw_w', 'net_w', 'soc_wh', 'soc_pct'] as const;
  const rows = samples.map((s) => [
    s.tHours,
    s.harvestW,
    s.drawW,
    s.harvestW - s.drawW,
    s.socWh,
    s.socFraction * 100,
  ]);
  return buildCsv(headers, rows);
}

/**
 * @description Serialize a solved BEMT rotor's annular elements as RFC 4180 CSV.
 * @param blade - Validated blade geometry used for the solve.
 * @param bemt - Solved BEMT result containing per-element aerodynamic quantities.
 * @returns RFC 4180 CSV text.
 */
export function bladeStationsToCsv(blade: BladeSpec, bemt: BemtResult): string {
  const sorted = [...blade.stations].sort((a, b) => a.radiusFrac - b.radiusFrac);
  const headers = [
    'element_no', 'r_frac', 'radius_m', 'chord_m', 'alpha_deg', 'phi_deg',
    'cl', 'cd', 'cl_cd', 'reynolds', 'a', 'a_prime', 'd_thrust_n', 'd_torque_nm', 'converged',
  ] as const;
  const rows = bemt.elements.map((el, idx) => {
    const rFrac = blade.tipRadiusM > 0 ? el.radiusM / blade.tipRadiusM : 0;
    const chordM = interpolateChordM(sorted, rFrac);
    const clCd = el.cd > 0 ? el.cl / el.cd : 0;
    return [
      idx + 1, rFrac, el.radiusM, chordM, el.alphaDeg, el.phiDeg,
      el.cl, el.cd, clCd, el.reynolds, el.a, el.aPrime, el.dThrustN, el.dTorqueNm, el.converged,
    ];
  });
  return buildCsv(headers, rows);
}

function boundedQueryNum(query: Record<string, unknown>, key: string, min: number, max: number): number {
  const raw = query[key];
  if (typeof raw !== 'string' || !raw || raw.length > 32 || !/^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(raw)) {
    throw new Error(`query.${key} must be a finite number`);
  }
  const value = Number(raw);
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new Error(`query.${key} must be between ${min} and ${max}`);
  }
  return value;
}

/** Validate Harvest Console query parameters and construct the matching ground simulation request body. */
export function parseHarvestCsvQuery(query: Record<string, unknown>): Record<string, unknown> {
  const siteId = typeof query.siteId === 'string' ? query.siteId : '';
  const soilId = typeof query.soilId === 'string' ? query.soilId : '';
  const wiring = typeof query.wiring === 'string' ? query.wiring : '';
  if (!harvestConsole.SITES.some((s) => s.id === siteId)) throw new Error('query.siteId must name a supported harvest site');
  if (!harvestConsole.SOILS.some((s) => s.id === soilId)) throw new Error('query.soilId must name a supported soil profile');
  if (wiring !== 'shallow' && wiring !== 'deep' && wiring !== 'dual') throw new Error("query.wiring must be 'shallow', 'deep', or 'dual'");
  const shallowHotM = boundedQueryNum(query, 'shallowHotM', 0.01, 5);
  const shallowColdM = Math.max(shallowHotM + 0.05, boundedQueryNum(query, 'shallowColdM', 0.06, 10));
  const deepHotM = boundedQueryNum(query, 'deepHotM', 0.1, 10);
  const deepColdM = Math.max(deepHotM + 0.1, boundedQueryNum(query, 'deepColdM', 0.2, 20));
  const st = {
    ...harvestConsole.DEFAULTS,
    siteId,
    soilId,
    wiring,
    collectorAreaM2: boundedQueryNum(query, 'collectorAreaM2', 1e-3, 100),
    rTegKW: boundedQueryNum(query, 'rTegKW', 0.1, 1000),
    shallowHotM,
    shallowColdM,
    deepHotM,
    deepColdM,
    cutInMw: boundedQueryNum(query, 'cutInMw', 0, 1000),
    loadMw: boundedQueryNum(query, 'loadMw', 0, 10_000),
    capacityWh: boundedQueryNum(query, 'capacityWh', 1e-4, 1e6),
  };
  return harvestConsole.serverSimulationRequest(st);
}
