
import { type Pt, distance } from './path';
import { SpecError, numberIn } from './spec-error';
import { type Transport, marginDb, rangeAtMarginM } from './transports';

/** @description One corridor leg's geometry and radio range under its own path-loss exponent. */
export interface LegPlan {
  index: number;
  fromM: number;
  toM: number;
  lengthM: number;
  pathLossExponent: number;
  designRangeM: number;
  hardRangeM: number;
}

interface LegSpan {
  index: number;
  fromM: number;
  toM: number;
  lengthM: number;
  exponent: number;
}

/**
 * @description Validate optional per-leg path-loss exponents (one per corridor leg).
 * @param raw - Candidate legExponents field.
 * @param pathPts - Validated corridor points.
 * @param min - Minimum legal path-loss exponent.
 * @param max - Maximum legal path-loss exponent.
 * @returns Validated per-leg exponents, or undefined when omitted.
 */
export function validateLegExponents(raw: unknown, pathPts: Pt[], min: number, max: number): number[] | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!Array.isArray(raw)) throw new SpecError('legExponents', 'legExponents must be a list of path-loss exponents, one per corridor leg');
  const expected = pathPts.length - 1;
  if (raw.length !== expected) {
    throw new SpecError('legExponents', `legExponents must carry ${expected} value${expected === 1 ? '' : 's'} (one per leg of path, got ${raw.length})`);
  }
  return raw.map((v, i) => {
    if (v === undefined || v === null) throw new SpecError(`legExponents[${i}]`, `legExponents[${i}] must be a finite number`);
    return numberIn(v, `legExponents[${i}]`, min, max, min);
  });
}

/** @description Build cumulative arc-length spans for every leg of a corridor. */
export function corridorLegs(pts: Pt[], exponents: number[]): LegSpan[] {
  const out: LegSpan[] = [];
  let cursor = 0;
  for (let i = 1; i < pts.length; i += 1) {
    const lengthM = distance(pts[i - 1], pts[i]);
    out.push({ index: i, fromM: cursor, toM: cursor + lengthM, lengthM, exponent: exponents[i - 1] });
    cursor += lengthM;
  }
  return out;
}

/** @description 1-based leg index containing arc length `s`. */
export function legIndexAt(pts: Pt[], exponents: number[], s: number): { index: number; exponent: number } {
  const legs = corridorLegs(pts, exponents);
  if (!legs.length) return { index: 1, exponent: 2.2 };
  for (const leg of legs) {
    if (s <= leg.toM + 1e-9) return { index: leg.index, exponent: leg.exponent };
  }
  const last = legs[legs.length - 1];
  return { index: last.index, exponent: last.exponent };
}

/**
 * @description Length-weighted effective path-loss exponent across the corridor segment [sA, sB].
 * @param pts - Corridor polyline.
 * @param legExponents - Optional per-leg exponents.
 * @param fallback - Scalar spec.pathLossExponent when legExponents is absent.
 * @param sA - Segment start arc length, m.
 * @param sB - Segment end arc length, m.
 * @returns Effective exponent for the link between sA and sB.
 */
export function effectiveExponentBetween(pts: Pt[], legExponents: number[] | undefined, fallback: number, sA: number, sB: number): number {
  if (!legExponents || !legExponents.length) return fallback;
  const lo = Math.min(sA, sB);
  const hi = Math.max(sA, sB);
  const legs = corridorLegs(pts, legExponents);
  if (hi - lo <= 1e-9) return legIndexAt(pts, legExponents, lo).exponent;
  let weighted = 0;
  let covered = 0;
  for (const leg of legs) {
    const start = Math.max(lo, leg.fromM);
    const end = Math.min(hi, leg.toM);
    if (end > start) {
      const span = end - start;
      weighted += span * leg.exponent;
      covered += span;
    }
  }
  return covered > 1e-9 ? weighted / covered : legIndexAt(pts, legExponents, lo).exponent;
}

/** @description Public per-leg budget summary attached to ChainPlan when legExponents is set. */
export function summarizeLegs(pts: Pt[], legExponents: number[], transport: Transport, requiredMarginDb: number): LegPlan[] {
  return corridorLegs(pts, legExponents).map((leg) => ({
    index: leg.index,
    fromM: round1(leg.fromM),
    toM: round1(leg.toM),
    lengthM: round1(leg.lengthM),
    pathLossExponent: leg.exponent,
    designRangeM: Math.round(rangeAtMarginM(transport, requiredMarginDb, leg.exponent)),
    hardRangeM: Math.round(rangeAtMarginM(transport, 0, leg.exponent)),
  }));
}

/** Piecewise radio-cost unit per metre along each leg: 1 / (spacingFactor * designRange(legExponent)). */
function costSegments(pts: Pt[], legExponents: number[], transport: Transport, marginTargetDb: number, spacingFactor: number, fromS: number, toS: number): Array<{ a: number; b: number; rate: number }> {
  const segs: Array<{ a: number; b: number; rate: number }> = [];
  for (const leg of corridorLegs(pts, legExponents)) {
    const a = Math.max(fromS, leg.fromM);
    const b = Math.min(toS, leg.toM);
    if (b <= a + 1e-9) continue;
    const hopM = Math.max(1, spacingFactor * rangeAtMarginM(transport, marginTargetDb, leg.exponent));
    segs.push({ a, b, rate: 1 / hopM });
  }
  return segs;
}

/** Invert normalized radio cost `targetCost` back to corridor arc length s within `segs`. */
function arcAtCost(segs: Array<{ a: number; b: number; rate: number }>, targetCost: number, fallbackS: number): number {
  let acc = 0;
  for (const seg of segs) {
    const segCost = (seg.b - seg.a) * seg.rate;
    if (acc + segCost >= targetCost - 1e-9) {
      return seg.a + Math.min(seg.b - seg.a, Math.max(0, (targetCost - acc) / seg.rate));
    }
    acc += segCost;
  }
  return fallbackS;
}

/**
 * @description Place `k` relays across [fromS, toS] at equal radio-cost increments (denser in high-exponent legs).
 * @param pts - Corridor polyline.
 * @param legExponents - Per-leg exponents.
 * @param transport - Radio transport.
 * @param requiredMarginDb - Target margin, dB.
 * @param spacingFactor - Spacing factor.
 * @param fromS - Segment start, m.
 * @param toS - Segment end, m.
 * @param count - Number of interior relays (count + 1 hops).
 * @returns Interior arc lengths in inner -> outer order.
 */
export function distributeWeighted(pts: Pt[], legExponents: number[], transport: Transport, requiredMarginDb: number, spacingFactor: number, fromS: number, toS: number, count: number): number[] {
  if (count <= 0) return [];
  const segs = costSegments(pts, legExponents, transport, requiredMarginDb, spacingFactor, fromS, toS);
  const totalCost = segs.reduce((sum, s) => sum + (s.b - s.a) * s.rate, 0);
  const out: number[] = [];
  for (let j = 1; j <= count; j += 1) {
    out.push(arcAtCost(segs, (totalCost * j) / (count + 1), toS));
  }
  return out;
}

/**
 * @description Size hops and place interior relay slots across [fromS, toS] honouring per-leg exponents.
 * @param pts - Corridor polyline.
 * @param legExponents - Per-leg exponents.
 * @param transport - Radio transport.
 * @param requiredMarginDb - Target design margin, dB.
 * @param spacingFactor - Spacing factor.
 * @param fromS - Segment start, m.
 * @param toS - Segment end, m.
 * @returns Interior slot arc lengths, hop count, longest hop, and worst hop margin.
 */
export function sizeWeightedSegment(pts: Pt[], legExponents: number[], transport: Transport, requiredMarginDb: number, spacingFactor: number, fromS: number, toS: number): { slotArcs: number[]; segHops: number; maxHopM: number; minMarginDb: number } {
  const segs = costSegments(pts, legExponents, transport, requiredMarginDb, spacingFactor, fromS, toS);
  const totalCost = segs.reduce((sum, s) => sum + (s.b - s.a) * s.rate, 0);
  let segHops = Math.max(1, Math.ceil(totalCost - 1e-9));
  let slotArcs: number[] = [];
  let maxHopM = 0;
  let minMarginDb = Number.POSITIVE_INFINITY;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    slotArcs = distributeWeighted(pts, legExponents, transport, requiredMarginDb, spacingFactor, fromS, toS, segHops - 1);
    const stops = [fromS, ...slotArcs, toS];
    maxHopM = 0;
    minMarginDb = Number.POSITIVE_INFINITY;
    for (let i = 1; i < stops.length; i += 1) {
      const a = stops[i - 1], b = stops[i];
      const nEff = effectiveExponentBetween(pts, legExponents, legExponents[0], a, b);
      const m = marginDb(transport, b - a, nEff);
      maxHopM = Math.max(maxHopM, b - a);
      minMarginDb = Math.min(minMarginDb, m);
    }
    if (minMarginDb >= requiredMarginDb - 0.05) break;
    segHops += 1;
  }
  return { slotArcs, segHops, maxHopM, minMarginDb };
}

/**
 * @description Maximum tip arc length reachable with `k` connected relays under per-leg exponents.
 * @param pts - Corridor polyline.
 * @param legExponents - Per-leg exponents.
 * @param transport - Radio transport.
 * @param marginTargetDb - Margin target for each hop (requiredMarginDb or degradedMarginDb).
 * @param spacingFactor - Spacing factor (1.0 when holding degraded to degradedRangeM).
 * @param k - Connected relays.
 * @param pathLengthM - Corridor length, m.
 * @returns Maximum allowed tip arc length, m.
 */
export function allowedTipWeighted(pts: Pt[], legExponents: number[], transport: Transport, marginTargetDb: number, spacingFactor: number, k: number, pathLengthM: number): number {
  const segs = costSegments(pts, legExponents, transport, marginTargetDb, spacingFactor, 0, pathLengthM);
  const totalCost = segs.reduce((sum, s) => sum + (s.b - s.a) * s.rate, 0);
  if (k + 1 >= totalCost - 1e-9) return pathLengthM;
  return Math.min(pathLengthM, arcAtCost(segs, k + 1, pathLengthM));
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}
