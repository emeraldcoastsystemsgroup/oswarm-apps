
import { ContractError, axisMap, pulseFor, type RigSpec, type ServoChannel } from './rig-contract';
import { BUS_POS_MAX, BUS_POS_MIN, busPosToPulse, parseLine, pulseToBusPos, type BusChannelReading } from './protocol';

/** @description Thermal and load warning thresholds for serial-bus servo readback. */
export const BUS_TEMP_WARN_C = 65;
export const BUS_LOAD_WARN_PCT = 80;

/** @description One channel's live readback sample in a `channel-state` sense record. */
export interface ChannelStateEntry {
  id: string;
  busId: number;
  axis: string | null;
  pos: number;
  angleDeg: number;
  loadPct: number;
  tempC: number;
  warn: 'overtemp' | 'high-load' | null;
}

/** @description The `channel-state` sense payload produced by a `serial-bus` rig. */
export interface ChannelStateSense {
  sense: 'channel-state';
  board: 'serial-bus';
  observedAt: string;
  channels: ChannelStateEntry[];
}

/** @description Convert a channel's software limits into controller-side 12-bit bus position clamps. */
export function busLimitsForChannel(ch: ServoChannel): { minPos: number; maxPos: number } {
  const pMin = pulseFor(ch, ch.minDeg);
  const pMax = pulseFor(ch, ch.maxDeg);
  const lo = Math.max(BUS_POS_MIN, Math.min(BUS_POS_MAX - 1, pulseToBusPos(Math.min(pMin, pMax), ch.minUs, ch.maxUs)));
  const hi = Math.max(lo + 1, Math.min(BUS_POS_MAX, pulseToBusPos(Math.max(pMin, pMax), ch.minUs, ch.maxUs)));
  return { minPos: lo, maxPos: hi };
}

/** @description Map a 12-bit bus position word back to mechanism degrees using channel calibration. */
export function busPosToDeg(ch: ServoChannel, pos: number): number {
  const us = busPosToPulse(pos, ch.minUs, ch.maxUs);
  const sign = ch.reversed ? -1 : 1;
  const deg = ch.neutralDeg + ((us - ch.centerUs) / (sign * ch.usPerDeg));
  return Math.round(deg * 100) / 100;
}

function validateReading(raw: unknown, field: string): BusChannelReading {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new ContractError(`${field} must be an object`, field);
  const r = raw as Record<string, unknown>;
  const id = Number(r.id); const pos = Number(r.pos); const loadPct = Number(r.loadPct); const tempC = Number(r.tempC);
  if (!Number.isInteger(id) || id < 0 || id > 253) throw new ContractError(`${field}.id must be a bus id 0..253`, `${field}.id`);
  if (!Number.isInteger(pos) || pos < BUS_POS_MIN || pos > BUS_POS_MAX) throw new ContractError(`${field}.pos must be an integer 0..4095`, `${field}.pos`);
  if (!Number.isFinite(loadPct) || loadPct < -100 || loadPct > 100) throw new ContractError(`${field}.loadPct must be between -100 and 100`, `${field}.loadPct`);
  if (!Number.isFinite(tempC) || tempC < -20 || tempC > 150) throw new ContractError(`${field}.tempC must be between -20 and 150`, `${field}.tempC`);
  return { id, pos, loadPct: Math.round(loadPct * 10) / 10, tempC: Math.round(tempC * 10) / 10 };
}

/** @description Build a validated `channel-state` sense from bus servo readback readings on a `serial-bus` rig. */
export function buildChannelStateSense(rig: RigSpec, readings: BusChannelReading[], observedAt = new Date().toISOString()): ChannelStateSense {
  if (rig.controller.board !== 'serial-bus') {
    throw new ContractError(`channel-state telemetry requires controller.board = serial-bus (got ${rig.controller.board})`, 'controller.board');
  }
  if (!Array.isArray(readings) || !readings.length) {
    throw new ContractError('readings must list at least one bus servo sample', 'readings');
  }
  const byBusId = new Map(rig.channels.map((c) => [c.channel, c]));
  const axisByChannel = new Map<string, string>();
  for (const [axis, ch] of axisMap(rig)) axisByChannel.set(ch.id, axis);
  const seen = new Set<number>();
  const channels: ChannelStateEntry[] = readings.map((raw, i) => {
    const r = validateReading(raw, `readings[${i}]`);
    const ch = byBusId.get(r.id);
    if (!ch) throw new ContractError(`readings[${i}].id ${r.id} is not assigned to any channel on this rig`, `readings[${i}].id`);
    if (seen.has(r.id)) throw new ContractError(`readings[${i}].id ${r.id} is repeated`, `readings[${i}].id`);
    seen.add(r.id);
    const warn = r.tempC >= BUS_TEMP_WARN_C ? 'overtemp' : Math.abs(r.loadPct) >= BUS_LOAD_WARN_PCT ? 'high-load' : null;
    return {
      id: ch.id, busId: r.id, axis: axisByChannel.get(ch.id) ?? null,
      pos: r.pos, angleDeg: busPosToDeg(ch, r.pos), loadPct: r.loadPct, tempC: r.tempC, warn,
    };
  });
  return { sense: 'channel-state', board: 'serial-bus', observedAt, channels };
}

/** @description Parse a POST /channel-state payload (`{ line }` or `{ readings }`) fail-closed into a `ChannelStateSense`. */
export function parseChannelStateInput(rig: RigSpec, body: Record<string, unknown>, observedAt?: string): ChannelStateSense {
  if (typeof body.line === 'string') {
    const msg = parseLine(body.line);
    if (msg.kind !== 'channel-state') {
      throw new ContractError(msg.kind === 'invalid' ? msg.reason : `expected STATE line, got ${msg.kind}`, 'line');
    }
    return buildChannelStateSense(rig, msg.readings, observedAt);
  }
  if (Array.isArray(body.readings)) {
    return buildChannelStateSense(rig, body.readings as BusChannelReading[], observedAt);
  }
  throw new ContractError('give a checksummed STATE line or a readings array', 'readings');
}
