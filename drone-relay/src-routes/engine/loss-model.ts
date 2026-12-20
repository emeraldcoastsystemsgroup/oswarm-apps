
import { SpecError, numberIn } from './spec-error';

/** @description Probabilistic frame delivery model on link margin (logistic sigmoid). */
export interface LossModel {
  kind: 'logistic';
  /** Transition width of the logistic curve on link margin, dB (0.25..20, default 2.5). */
  widthDb: number;
  /** Margin in dB where single-hop frame delivery probability equals 0.5 (-10..20, default 0). */
  midpointDb: number;
  /** Deterministic 32-bit unsigned PRNG seed (0..4294967295, default 1). */
  seed: number;
}

/** @description Frame-loss statistics attached to SimMetrics when a lossModel is active. */
export interface LossMetrics {
  model: LossModel;
  framesAttempted: number;
  framesDropped: number;
  deliveryRate: number;
  stalenessBeforeFailure: number;
}

/** @description Validated parameter limits for lossModel. */
export const LOSS_MODEL_LIMITS = {
  kinds: ['logistic'] as const,
  widthDb: { min: 0.25, max: 20, default: 2.5 },
  midpointDb: { min: -10, max: 20, default: 0 },
  seed: { min: 0, max: 0xffffffff, default: 1 },
} as const;

/** @description Stateful per-run hop delivery channel driven by a seeded PRNG. */
export interface LossChannel {
  beginTick(t: number): void;
  deliver(from: string, to: string, marginDb: number): boolean;
  noteStaleness(failuresSoFar: number): void;
  snapshot(): LossMetrics;
}

/**
 * @description Validate an optional lossModel input; undefined/null/false leaves the hard link edge active.
 * @param input - Raw scenario.lossModel field.
 * @returns Validated LossModel, or undefined when off.
 */
export function validateLossModel(input: unknown): LossModel | undefined {
  if (input === undefined || input === null || input === false) return undefined;
  if (typeof input !== 'object' || Array.isArray(input)) {
    throw new SpecError('lossModel', 'lossModel must be an object');
  }
  const m = input as Record<string, unknown>;
  const L = LOSS_MODEL_LIMITS;
  const kind = m.kind === undefined ? 'logistic' : m.kind;
  if (kind !== 'logistic') {
    throw new SpecError('lossModel.kind', 'only "logistic" lossModel is supported');
  }
  const widthDb = numberIn(m.widthDb, 'lossModel.widthDb', L.widthDb.min, L.widthDb.max, L.widthDb.default);
  const midpointDb = numberIn(m.midpointDb, 'lossModel.midpointDb', L.midpointDb.min, L.midpointDb.max, L.midpointDb.default);
  const rawSeed = m.seed === undefined ? L.seed.default : m.seed;
  if (typeof rawSeed !== 'number' || !Number.isInteger(rawSeed) || rawSeed < L.seed.min || rawSeed > L.seed.max) {
    throw new SpecError('lossModel.seed', `lossModel.seed must be an integer between ${L.seed.min} and ${L.seed.max}`);
  }
  return { kind: 'logistic', widthDb, midpointDb, seed: rawSeed };
}

/**
 * @description Logistic single-hop frame delivery probability from link margin in dB.
 * @param marginDb - Hop link margin above sensitivity, dB.
 * @param model - Validated logistic loss model.
 * @returns Probability in [0, 1].
 */
export function deliveryProbability(marginDb: number, model: LossModel): number {
  if (!Number.isFinite(marginDb)) return 0;
  const z = (marginDb - model.midpointDb) / model.widthDb;
  if (z >= 40) return 1;
  if (z <= -40) return 0;
  return 1 / (1 + Math.exp(-z));
}

/** @description Deterministic 32-bit PRNG (Mulberry32) yielding uniform samples in [0, 1). */
export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * @description Create a deterministic per-heartbeat-period frame delivery sampler for one simulation run.
 * @param model - Validated logistic loss model.
 * @param heartbeatS - Heartbeat period in seconds.
 * @returns Stateful channel sampler.
 */
export function createLossChannel(model: LossModel, heartbeatS: number): LossChannel {
  const rng = mulberry32(model.seed);
  const period = Math.max(0.1, heartbeatS);
  let currentSlot = -1;
  const cache = new Map<string, boolean>();
  let framesAttempted = 0;
  let framesDropped = 0;
  let stalenessBeforeFailure = 0;

  return {
    beginTick(t: number): void {
      const slot = Math.floor((t + 1e-9) / period);
      if (slot !== currentSlot) {
        currentSlot = slot;
        cache.clear();
      }
    },
    deliver(from: string, to: string, marginDb: number): boolean {
      const key = `${from}->${to}`;
      const existing = cache.get(key);
      if (existing !== undefined) return existing;
      const ok = rng() < deliveryProbability(marginDb, model);
      framesAttempted += 1;
      if (!ok) framesDropped += 1;
      cache.set(key, ok);
      return ok;
    },
    noteStaleness(failuresSoFar: number): void {
      if (failuresSoFar === 0) stalenessBeforeFailure += 1;
    },
    snapshot(): LossMetrics {
      const deliveryRate = framesAttempted > 0
        ? Math.round(((framesAttempted - framesDropped) / framesAttempted) * 10000) / 10000
        : 1;
      return { model, framesAttempted, framesDropped, deliveryRate, stalenessBeforeFailure };
    },
  };
}
