"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.BUS_LOAD_WARN_PCT = exports.BUS_TEMP_WARN_C = void 0;
exports.busLimitsForChannel = busLimitsForChannel;
exports.busPosToDeg = busPosToDeg;
exports.buildChannelStateSense = buildChannelStateSense;
exports.parseChannelStateInput = parseChannelStateInput;
const rig_contract_1 = require("./rig-contract");
const protocol_1 = require("./protocol");
/** @description Thermal and load warning thresholds for serial-bus servo readback. */
exports.BUS_TEMP_WARN_C = 65;
exports.BUS_LOAD_WARN_PCT = 80;
/** @description Convert a channel's software limits into controller-side 12-bit bus position clamps. */
function busLimitsForChannel(ch) {
    const pMin = (0, rig_contract_1.pulseFor)(ch, ch.minDeg);
    const pMax = (0, rig_contract_1.pulseFor)(ch, ch.maxDeg);
    const lo = Math.max(protocol_1.BUS_POS_MIN, Math.min(protocol_1.BUS_POS_MAX - 1, (0, protocol_1.pulseToBusPos)(Math.min(pMin, pMax), ch.minUs, ch.maxUs)));
    const hi = Math.max(lo + 1, Math.min(protocol_1.BUS_POS_MAX, (0, protocol_1.pulseToBusPos)(Math.max(pMin, pMax), ch.minUs, ch.maxUs)));
    return { minPos: lo, maxPos: hi };
}
/** @description Map a 12-bit bus position word back to mechanism degrees using channel calibration. */
function busPosToDeg(ch, pos) {
    const us = (0, protocol_1.busPosToPulse)(pos, ch.minUs, ch.maxUs);
    const sign = ch.reversed ? -1 : 1;
    const deg = ch.neutralDeg + ((us - ch.centerUs) / (sign * ch.usPerDeg));
    return Math.round(deg * 100) / 100;
}
function validateReading(raw, field) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw))
        throw new rig_contract_1.ContractError(`${field} must be an object`, field);
    const r = raw;
    const id = Number(r.id);
    const pos = Number(r.pos);
    const loadPct = Number(r.loadPct);
    const tempC = Number(r.tempC);
    if (!Number.isInteger(id) || id < 0 || id > 253)
        throw new rig_contract_1.ContractError(`${field}.id must be a bus id 0..253`, `${field}.id`);
    if (!Number.isInteger(pos) || pos < protocol_1.BUS_POS_MIN || pos > protocol_1.BUS_POS_MAX)
        throw new rig_contract_1.ContractError(`${field}.pos must be an integer 0..4095`, `${field}.pos`);
    if (!Number.isFinite(loadPct) || loadPct < -100 || loadPct > 100)
        throw new rig_contract_1.ContractError(`${field}.loadPct must be between -100 and 100`, `${field}.loadPct`);
    if (!Number.isFinite(tempC) || tempC < -20 || tempC > 150)
        throw new rig_contract_1.ContractError(`${field}.tempC must be between -20 and 150`, `${field}.tempC`);
    return { id, pos, loadPct: Math.round(loadPct * 10) / 10, tempC: Math.round(tempC * 10) / 10 };
}
/** @description Build a validated `channel-state` sense from bus servo readback readings on a `serial-bus` rig. */
function buildChannelStateSense(rig, readings, observedAt = new Date().toISOString()) {
    if (rig.controller.board !== 'serial-bus') {
        throw new rig_contract_1.ContractError(`channel-state telemetry requires controller.board = serial-bus (got ${rig.controller.board})`, 'controller.board');
    }
    if (!Array.isArray(readings) || !readings.length) {
        throw new rig_contract_1.ContractError('readings must list at least one bus servo sample', 'readings');
    }
    const byBusId = new Map(rig.channels.map((c) => [c.channel, c]));
    const axisByChannel = new Map();
    for (const [axis, ch] of (0, rig_contract_1.axisMap)(rig))
        axisByChannel.set(ch.id, axis);
    const seen = new Set();
    const channels = readings.map((raw, i) => {
        const r = validateReading(raw, `readings[${i}]`);
        const ch = byBusId.get(r.id);
        if (!ch)
            throw new rig_contract_1.ContractError(`readings[${i}].id ${r.id} is not assigned to any channel on this rig`, `readings[${i}].id`);
        if (seen.has(r.id))
            throw new rig_contract_1.ContractError(`readings[${i}].id ${r.id} is repeated`, `readings[${i}].id`);
        seen.add(r.id);
        const warn = r.tempC >= exports.BUS_TEMP_WARN_C ? 'overtemp' : Math.abs(r.loadPct) >= exports.BUS_LOAD_WARN_PCT ? 'high-load' : null;
        return {
            id: ch.id, busId: r.id, axis: axisByChannel.get(ch.id) ?? null,
            pos: r.pos, angleDeg: busPosToDeg(ch, r.pos), loadPct: r.loadPct, tempC: r.tempC, warn,
        };
    });
    return { sense: 'channel-state', board: 'serial-bus', observedAt, channels };
}
/** @description Parse a POST /channel-state payload (`{ line }` or `{ readings }`) fail-closed into a `ChannelStateSense`. */
function parseChannelStateInput(rig, body, observedAt) {
    if (typeof body.line === 'string') {
        const msg = (0, protocol_1.parseLine)(body.line);
        if (msg.kind !== 'channel-state') {
            throw new rig_contract_1.ContractError(msg.kind === 'invalid' ? msg.reason : `expected STATE line, got ${msg.kind}`, 'line');
        }
        return buildChannelStateSense(rig, msg.readings, observedAt);
    }
    if (Array.isArray(body.readings)) {
        return buildChannelStateSense(rig, body.readings, observedAt);
    }
    throw new rig_contract_1.ContractError('give a checksummed STATE line or a readings array', 'readings');
}
