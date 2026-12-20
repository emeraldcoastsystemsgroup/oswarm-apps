
import { SpecError } from './spec-error';
import { type Transport, type TransportId } from './transports';

/** @description Allowed radio counts per airborne relay node. */
export type RadiosPerRelay = 1 | 2;

/** @description Allowed radio counts published by /capabilities. */
export const RADIOS_PER_RELAY: readonly RadiosPerRelay[] = [1, 2];

/** @description Per-transport dual-radio throughput factor with explicit provenance. */
export interface DualRadioCatalogEntry {
  /** Fraction of single-hop throughput retained across alternating channels (0 < factor <= 1). */
  factor: number;
  /** False until replaced by a recorded three-hop bench measurement (BACKLOG B2/B10). */
  measured: boolean;
  /** Provenance note explaining what must be measured before flight. */
  source: string;
}

/** @description Dual-radio throughput breakdown carried on ChainPlan when `radiosPerRelay === 2`. */
export interface DualRadioPlan {
  radiosPerRelay: 2;
  /** Throughput on one shared channel (`throughputKbps / hopFrames`), kbps. */
  singleRadioKbps: number;
  /** Modelled alternating-channel throughput with two radios per relay, kbps. */
  dualRadioKbps: number;
  /** Applied catalog factor. */
  factor: number;
  /** Multiplier over single-radio throughput (`dualRadioKbps / singleRadioKbps`). */
  gainRatio: number;
  /** False until backed by a real three-hop bench test (B2/B10). */
  measured: boolean;
  /** Explicit provenance and hardware note. */
  note: string;
}

const MODELED_NOTE = 'modeled alternating-channel planning factor (0.85, unmeasured) — replace with a three-hop bench measurement (BACKLOG B2/B10) before flight';

/** @description Catalog dual-radio factors per transport (all modeled until B2 hardware bench runs). */
export const DUAL_RADIO_FACTORS: Readonly<Record<TransportId, DualRadioCatalogEntry>> = {
  'esp-now': { factor: 0.85, measured: false, source: MODELED_NOTE },
  'esp-now-lr': { factor: 0.85, measured: false, source: MODELED_NOTE },
  'wifi-direct': { factor: 0.85, measured: false, source: MODELED_NOTE },
  'wifi-mesh': { factor: 0.85, measured: false, source: MODELED_NOTE },
  'ble-coded': { factor: 0.85, measured: false, source: MODELED_NOTE },
  'lora-915': { factor: 0.85, measured: false, source: MODELED_NOTE },
  'wifi-halow': { factor: 0.85, measured: false, source: MODELED_NOTE },
};

const round1 = (v: number): number => Math.round(v * 10) / 10;
const round2 = (v: number): number => Math.round(v * 100) / 100;

/**
 * @description Validate optional `radiosPerRelay` (1 or 2; omitted defaults to 1).
 * @param raw - Untrusted input value.
 * @returns `1` or `2`.
 */
export function validateRadiosPerRelay(raw: unknown): RadiosPerRelay {
  if (raw === undefined || raw === null) return 1;
  if (typeof raw !== 'number' || !Number.isInteger(raw) || (raw !== 1 && raw !== 2)) {
    throw new SpecError('radiosPerRelay', 'radiosPerRelay must be 1 or 2');
  }
  return raw;
}

/**
 * @description Compute end-to-end throughput per tip, kbps.
 * Single-radio (`1`) preserves `throughputKbps / hopFrames`. Dual-radio (`2`) places inward and
 * outward links on alternating channels so multi-hop chain contention collapses to the catalog
 * factor (divided by branch count on a tree where multiple tips share the trunk).
 */
export function computeEndToEndKbps(
  transport: Transport,
  hopFrames: number,
  radiosPerRelay: RadiosPerRelay,
  branchCount = 1,
): number {
  const single = transport.throughputKbps / hopFrames;
  if (radiosPerRelay === 1 || hopFrames <= 1) return single;
  const entry = DUAL_RADIO_FACTORS[transport.id];
  const dual = (transport.throughputKbps * entry.factor) / Math.max(1, branchCount);
  return Math.max(single, Math.min(transport.throughputKbps, dual));
}

/**
 * @description Build the optional `dualRadio` summary and honesty warning when `radiosPerRelay === 2`.
 */
export function buildDualRadioPlan(
  transport: Transport,
  hopFrames: number,
  radiosPerRelay: RadiosPerRelay,
  branchCount: number,
  warnings: string[],
): DualRadioPlan | undefined {
  if (radiosPerRelay !== 2) return undefined;
  const entry = DUAL_RADIO_FACTORS[transport.id];
  const single = transport.throughputKbps / hopFrames;
  const dual = computeEndToEndKbps(transport, hopFrames, 2, branchCount);
  if (!entry.measured) {
    warnings.push(`dual-radio throughput (factor ${entry.factor} on alternating channels) is modeled, not bench-measured: run a three-hop hardware bench test (B2/B10) to measure real adjacent-channel interference before flight`);
  }
  return {
    radiosPerRelay: 2,
    singleRadioKbps: round1(single),
    dualRadioKbps: round1(dual),
    factor: entry.factor,
    gainRatio: single > 0 ? round2(dual / single) : 1,
    measured: entry.measured,
    note: entry.source,
  };
}
