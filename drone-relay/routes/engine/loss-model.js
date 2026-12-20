"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.LOSS_MODEL_LIMITS = void 0;
exports.validateLossModel = validateLossModel;
exports.deliveryProbability = deliveryProbability;
exports.mulberry32 = mulberry32;
exports.createLossChannel = createLossChannel;
const spec_error_1 = require("./spec-error");
/** @description Validated parameter limits for lossModel. */
exports.LOSS_MODEL_LIMITS = {
    kinds: ['logistic'],
    widthDb: { min: 0.25, max: 20, default: 2.5 },
    midpointDb: { min: -10, max: 20, default: 0 },
    seed: { min: 0, max: 0xffffffff, default: 1 },
};
/**
 * @description Validate an optional lossModel input; undefined/null/false leaves the hard link edge active.
 * @param input - Raw scenario.lossModel field.
 * @returns Validated LossModel, or undefined when off.
 */
function validateLossModel(input) {
    if (input === undefined || input === null || input === false)
        return undefined;
    if (typeof input !== 'object' || Array.isArray(input)) {
        throw new spec_error_1.SpecError('lossModel', 'lossModel must be an object');
    }
    const m = input;
    const L = exports.LOSS_MODEL_LIMITS;
    const kind = m.kind === undefined ? 'logistic' : m.kind;
    if (kind !== 'logistic') {
        throw new spec_error_1.SpecError('lossModel.kind', 'only "logistic" lossModel is supported');
    }
    const widthDb = (0, spec_error_1.numberIn)(m.widthDb, 'lossModel.widthDb', L.widthDb.min, L.widthDb.max, L.widthDb.default);
    const midpointDb = (0, spec_error_1.numberIn)(m.midpointDb, 'lossModel.midpointDb', L.midpointDb.min, L.midpointDb.max, L.midpointDb.default);
    const rawSeed = m.seed === undefined ? L.seed.default : m.seed;
    if (typeof rawSeed !== 'number' || !Number.isInteger(rawSeed) || rawSeed < L.seed.min || rawSeed > L.seed.max) {
        throw new spec_error_1.SpecError('lossModel.seed', `lossModel.seed must be an integer between ${L.seed.min} and ${L.seed.max}`);
    }
    return { kind: 'logistic', widthDb, midpointDb, seed: rawSeed };
}
/**
 * @description Logistic single-hop frame delivery probability from link margin in dB.
 * @param marginDb - Hop link margin above sensitivity, dB.
 * @param model - Validated logistic loss model.
 * @returns Probability in [0, 1].
 */
function deliveryProbability(marginDb, model) {
    if (!Number.isFinite(marginDb))
        return 0;
    const z = (marginDb - model.midpointDb) / model.widthDb;
    if (z >= 40)
        return 1;
    if (z <= -40)
        return 0;
    return 1 / (1 + Math.exp(-z));
}
/** @description Deterministic 32-bit PRNG (Mulberry32) yielding uniform samples in [0, 1). */
function mulberry32(seed) {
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
function createLossChannel(model, heartbeatS) {
    const rng = mulberry32(model.seed);
    const period = Math.max(0.1, heartbeatS);
    let currentSlot = -1;
    const cache = new Map();
    let framesAttempted = 0;
    let framesDropped = 0;
    let stalenessBeforeFailure = 0;
    return {
        beginTick(t) {
            const slot = Math.floor((t + 1e-9) / period);
            if (slot !== currentSlot) {
                currentSlot = slot;
                cache.clear();
            }
        },
        deliver(from, to, marginDb) {
            const key = `${from}->${to}`;
            const existing = cache.get(key);
            if (existing !== undefined)
                return existing;
            const ok = rng() < deliveryProbability(marginDb, model);
            framesAttempted += 1;
            if (!ok)
                framesDropped += 1;
            cache.set(key, ok);
            return ok;
        },
        noteStaleness(failuresSoFar) {
            if (failuresSoFar === 0)
                stalenessBeforeFailure += 1;
        },
        snapshot() {
            const deliveryRate = framesAttempted > 0
                ? Math.round(((framesAttempted - framesDropped) / framesAttempted) * 10000) / 10000
                : 1;
            return { model, framesAttempted, framesDropped, deliveryRate, stalenessBeforeFailure };
        },
    };
}
//# sourceMappingURL=loss-model.js.map