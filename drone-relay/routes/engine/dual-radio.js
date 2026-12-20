"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DUAL_RADIO_FACTORS = exports.RADIOS_PER_RELAY = void 0;
exports.validateRadiosPerRelay = validateRadiosPerRelay;
exports.computeEndToEndKbps = computeEndToEndKbps;
exports.buildDualRadioPlan = buildDualRadioPlan;
const spec_error_1 = require("./spec-error");
/** @description Allowed radio counts published by /capabilities. */
exports.RADIOS_PER_RELAY = [1, 2];
const MODELED_NOTE = 'modeled alternating-channel planning factor (0.85, unmeasured) — replace with a three-hop bench measurement (BACKLOG B2/B10) before flight';
/** @description Catalog dual-radio factors per transport (all modeled until B2 hardware bench runs). */
exports.DUAL_RADIO_FACTORS = {
    'esp-now': { factor: 0.85, measured: false, source: MODELED_NOTE },
    'esp-now-lr': { factor: 0.85, measured: false, source: MODELED_NOTE },
    'wifi-direct': { factor: 0.85, measured: false, source: MODELED_NOTE },
    'wifi-mesh': { factor: 0.85, measured: false, source: MODELED_NOTE },
    'ble-coded': { factor: 0.85, measured: false, source: MODELED_NOTE },
    'lora-915': { factor: 0.85, measured: false, source: MODELED_NOTE },
    'wifi-halow': { factor: 0.85, measured: false, source: MODELED_NOTE },
};
const round1 = (v) => Math.round(v * 10) / 10;
const round2 = (v) => Math.round(v * 100) / 100;
/**
 * @description Validate optional `radiosPerRelay` (1 or 2; omitted defaults to 1).
 * @param raw - Untrusted input value.
 * @returns `1` or `2`.
 */
function validateRadiosPerRelay(raw) {
    if (raw === undefined || raw === null)
        return 1;
    if (typeof raw !== 'number' || !Number.isInteger(raw) || (raw !== 1 && raw !== 2)) {
        throw new spec_error_1.SpecError('radiosPerRelay', 'radiosPerRelay must be 1 or 2');
    }
    return raw;
}
/**
 * @description Compute end-to-end throughput per tip, kbps.
 * Single-radio (`1`) preserves `throughputKbps / hopFrames`. Dual-radio (`2`) places inward and
 * outward links on alternating channels so multi-hop chain contention collapses to the catalog
 * factor (divided by branch count on a tree where multiple tips share the trunk).
 */
function computeEndToEndKbps(transport, hopFrames, radiosPerRelay, branchCount = 1) {
    const single = transport.throughputKbps / hopFrames;
    if (radiosPerRelay === 1 || hopFrames <= 1)
        return single;
    const entry = exports.DUAL_RADIO_FACTORS[transport.id];
    const dual = (transport.throughputKbps * entry.factor) / Math.max(1, branchCount);
    return Math.max(single, Math.min(transport.throughputKbps, dual));
}
/**
 * @description Build the optional `dualRadio` summary and honesty warning when `radiosPerRelay === 2`.
 */
function buildDualRadioPlan(transport, hopFrames, radiosPerRelay, branchCount, warnings) {
    if (radiosPerRelay !== 2)
        return undefined;
    const entry = exports.DUAL_RADIO_FACTORS[transport.id];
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
//# sourceMappingURL=dual-radio.js.map