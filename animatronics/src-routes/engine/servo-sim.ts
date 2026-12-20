
import { FRAME_MS, type RigSpec, type ServoChannel } from './rig-contract';
import type { ServoRow } from './catalog';
import type { Compiled } from './compile';

/** @description Electrical companion reference (Circuit Lab's `servo` part). */
export const ELECTRICAL_COMPANION = Object.freeze({
  package: 'circuit-lab',
  part: 'servo',
  note: 'Use Circuit Lab\'s servo part for electrical driver, rail voltage drop, and decoupling analysis.',
});

/** @description Per-channel rehearsal facts. */
export interface ChannelReport {
  id: string;
  output: number;
  maxDegPerS: number;
  demandDegPerS: number;
  maxLagDeg: number;
  saturatedFrames: number;
  settled: boolean;
  settleMs: number;
  travelDeg: number;
  peakTorqueKgCm: number;
  stallKgCm: number | null;
  torqueMarginPct: number | null;
  stalledFrames: number;
  stalled: boolean;
  peakAccelDegPerS2: number;
  deadbandDeg: number;
  warningFrames: number[];
}

/** @description The rehearsal report. */
export interface Rehearsal {
  durationMs: number;
  frames: number;
  channels: ChannelReport[];
  /** Simulated (rate- & torque-limited) angles per frame, per channel. */
  actual: number[][];
  warningFrames: number[];
  electricalCompanion: typeof ELECTRICAL_COMPANION;
  verdict: { followed: boolean; settled: boolean; noStall: boolean; ok: boolean; reasons: string[] };
}

/** @description Lag above this many degrees counts as "the servo could not follow". */
export const FOLLOW_TOLERANCE_DEG = 5;
/** @description Settled when within this many degrees of the final command. */
export const SETTLE_TOLERANCE_DEG = 1;

const GRAVITY_NM_PER_KGCM = 0.0980665;
const DT = FRAME_MS / 1000;

interface StepOutcome {
  nextPos: number;
  nextVel: number;
  stepAbs: number;
  saturated: boolean;
  stalled: boolean;
  torqueKgCm: number;
  accelDegPerS2: number;
}

function stepLoadedChannel(
  ch: ServoChannel,
  cmd: number,
  pos: number,
  prevVel: number,
  stallKgCm: number | null,
): StepOutcome {
  const load = ch.load!;
  const tauGravAbs = Math.abs(load.gravityKgCm * Math.cos(((pos - load.gravityPeakDeg) * Math.PI) / 180));
  const inertiaKgM2 = load.inertiaKgCm2 * 1e-4;
  if (stallKgCm !== null && tauGravAbs >= stallKgCm) {
    return { nextPos: pos, nextVel: 0, stepAbs: 0, saturated: true, stalled: true, torqueKgCm: tauGravAbs, accelDegPerS2: 0 };
  }
  const delta = cmd - pos;
  if (Math.abs(delta) <= load.deadbandDeg) {
    const accel = Math.abs(-prevVel / DT);
    return { nextPos: pos, nextVel: 0, stepAbs: 0, saturated: false, stalled: false, torqueKgCm: tauGravAbs, accelDegPerS2: accel };
  }
  const effSpeed = stallKgCm !== null ? ch.maxDegPerS * Math.max(0, 1 - tauGravAbs / stallKgCm) : ch.maxDegPerS;
  const tauAvail = stallKgCm !== null ? Math.max(0, stallKgCm - tauGravAbs) : Number.POSITIVE_INFINITY;
  const maxAccel = (inertiaKgM2 > 0 && Number.isFinite(tauAvail))
    ? ((tauAvail * GRAVITY_NM_PER_KGCM) / inertiaKgM2) * (180 / Math.PI)
    : Number.POSITIVE_INFINITY;
  const desiredVel = delta / DT;
  const velLimitedBySpeed = Math.sign(desiredVel) * Math.min(Math.abs(desiredVel), effSpeed);
  const velDelta = velLimitedBySpeed - prevVel;
  const velStep = Number.isFinite(maxAccel) ? Math.sign(velDelta) * Math.min(Math.abs(velDelta), maxAccel * DT) : velDelta;
  const nextVel = prevVel + velStep;
  const rawStep = nextVel * DT;
  const clampedStep = Math.sign(delta) === Math.sign(rawStep)
    ? Math.sign(delta) * Math.min(Math.abs(delta), Math.abs(rawStep))
    : rawStep;
  const actualVel = clampedStep / DT;
  const accel = Math.abs((actualVel - prevVel) / DT);
  const tauInertia = inertiaKgM2 > 0 ? (inertiaKgM2 * accel * (Math.PI / 180)) / GRAVITY_NM_PER_KGCM : 0;
  const totalTorque = tauGravAbs + tauInertia;
  const saturated = Math.abs(delta) > Math.abs(clampedStep) + 1e-9;
  return { nextPos: pos + clampedStep, nextVel: actualVel, stepAbs: Math.abs(clampedStep), saturated, stalled: false, torqueKgCm: totalTorque, accelDegPerS2: accel };
}

function stepChannel(ch: ServoChannel, cmd: number, pos: number, prevVel: number, stallKgCm: number | null): StepOutcome {
  if (ch.load) return stepLoadedChannel(ch, cmd, pos, prevVel, stallKgCm);
  const stepMax = ch.maxDegPerS * DT;
  const delta = cmd - pos;
  const step = Math.sign(delta) * Math.min(Math.abs(delta), stepMax);
  const vel = step / DT;
  const accel = Math.abs((vel - prevVel) / DT);
  return { nextPos: pos + step, nextVel: vel, stepAbs: Math.abs(step), saturated: Math.abs(delta) > stepMax + 1e-9, stalled: false, torqueKgCm: 0, accelDegPerS2: accel };
}

function buildChannelReports(
  rig: RigSpec,
  compiled: Compiled,
  stallCaps: Array<number | null>,
  acc: {
    maxLag: number[]; saturated: number[]; stalled: number[]; travel: number[];
    peakTorque: number[]; peakAccel: number[]; lastChange: number[]; settledAt: number[];
    warnFrames: number[][];
  },
): ChannelReport[] {
  return rig.channels.map((c, i) => {
    const stall = stallCaps[i];
    const peakT = Math.round(acc.peakTorque[i] * 100) / 100;
    const margin = c.load && stall !== null && stall > 0 ? Math.round((1 - peakT / stall) * 100) : null;
    return {
      id: c.id, output: c.channel, maxDegPerS: c.maxDegPerS, demandDegPerS: compiled.demandDegPerS[i],
      maxLagDeg: Math.round(acc.maxLag[i] * 100) / 100, saturatedFrames: acc.saturated[i],
      settled: acc.settledAt[i] >= 0, settleMs: acc.settledAt[i] >= 0 ? Math.max(0, (acc.settledAt[i] - acc.lastChange[i]) * FRAME_MS) : -1,
      travelDeg: Math.round(acc.travel[i]),
      peakTorqueKgCm: peakT, stallKgCm: stall, torqueMarginPct: margin,
      stalledFrames: acc.stalled[i], stalled: acc.stalled[i] > 0,
      peakAccelDegPerS2: Math.round(acc.peakAccel[i]),
      deadbandDeg: c.load ? c.load.deadbandDeg : 0,
      warningFrames: acc.warnFrames[i],
    };
  });
}

function buildVerdict(rig: RigSpec, channels: ChannelReport[]): Rehearsal['verdict'] {
  const reasons: string[] = [];
  const followed = channels.every((c) => c.maxLagDeg <= FOLLOW_TOLERANCE_DEG);
  const settled = channels.every((c) => c.settled);
  const noStall = channels.every((c) => !c.stalled);
  channels.forEach((c, i) => {
    if (c.stalled) reasons.push(`${c.id} stalls under load (${c.peakTorqueKgCm} kg·cm ≥ ${c.stallKgCm} kg·cm stall torque for ${rig.channels[i].model})`);
    if (c.maxLagDeg > FOLLOW_TOLERANCE_DEG) reasons.push(`${c.id} lags ${c.maxLagDeg}° (asked ${c.demandDegPerS}°/s, rated ${c.maxDegPerS}°/s)`);
    if (!c.settled) reasons.push(`${c.id} never settles within ${SETTLE_TOLERANCE_DEG}°`);
  });
  return { followed, settled, noStall, ok: followed && settled && noStall, reasons };
}

interface SimAcc {
  maxLag: number[]; saturated: number[]; stalled: number[]; travel: number[];
  peakTorque: number[]; peakAccel: number[]; lastChange: number[]; settledAt: number[];
  warnFrames: number[][];
}

function makeSimAcc(n: number): SimAcc {
  return {
    maxLag: new Array<number>(n).fill(0), saturated: new Array<number>(n).fill(0),
    stalled: new Array<number>(n).fill(0), travel: new Array<number>(n).fill(0),
    peakTorque: new Array<number>(n).fill(0), peakAccel: new Array<number>(n).fill(0),
    lastChange: new Array<number>(n).fill(0), settledAt: new Array<number>(n).fill(-1),
    warnFrames: Array.from({ length: n }, () => [] as number[]),
  };
}

function advanceFrame(
  rig: RigSpec, compiled: Compiled, f: number, pos: number[], vel: number[],
  stallCaps: Array<number | null>, acc: SimAcc, allWarnFrames: Set<number>,
): { nextPos: number[]; nextVel: number[] } {
  const n = rig.channels.length;
  const cmd = compiled.angles[f];
  const nextPos = new Array<number>(n);
  const nextVel = new Array<number>(n);
  for (let i = 0; i < n; i += 1) {
    const out = stepChannel(rig.channels[i], cmd[i], pos[i], vel[i], stallCaps[i]);
    nextPos[i] = out.nextPos; nextVel[i] = out.nextVel; acc.travel[i] += out.stepAbs;
    if (out.saturated) acc.saturated[i] += 1;
    if (out.stalled) acc.stalled[i] += 1;
    if (out.saturated || out.stalled) { acc.warnFrames[i].push(f); allWarnFrames.add(f); }
    if (out.torqueKgCm > acc.peakTorque[i]) acc.peakTorque[i] = out.torqueKgCm;
    if (out.accelDegPerS2 > acc.peakAccel[i]) acc.peakAccel[i] = out.accelDegPerS2;
    const lag = Math.abs(cmd[i] - out.nextPos);
    if (lag > acc.maxLag[i]) acc.maxLag[i] = lag;
    if (f > 0 && Math.abs(cmd[i] - compiled.angles[f - 1][i]) > 1e-9) { acc.lastChange[i] = f; acc.settledAt[i] = -1; }
    if (acc.settledAt[i] < 0 && lag <= SETTLE_TOLERANCE_DEG && !out.stalled) acc.settledAt[i] = f;
  }
  return { nextPos, nextVel };
}

/**
 * @description Rehearse a compiled stream on rate-limited (and optionally load/torque-limited) servos.
 * @param rig - The rig (speeds and optional mechanical loads per channel).
 * @param compiled - The compiled stream.
 * @param startAngles - Where each servo actually is when the stream starts (defaults to frame 0's command).
 * @param catalog - Optional servo catalog map supplying stall torque (`stallKgCm`) for loaded channels.
 * @returns The report.
 */
export function rehearse(
  rig: RigSpec,
  compiled: Compiled,
  startAngles?: number[],
  catalog?: Map<string, ServoRow>,
): Rehearsal {
  const n = rig.channels.length;
  const stallCaps = rig.channels.map((c) => catalog?.get(c.model)?.stallKgCm ?? null);
  let pos = startAngles && startAngles.length === n ? startAngles.slice() : compiled.angles[0].slice();
  let vel = new Array<number>(n).fill(0);
  const actual: number[][] = [];
  const acc = makeSimAcc(n);
  const allWarnFrames = new Set<number>();

  for (let f = 0; f < compiled.angles.length; f += 1) {
    const step = advanceFrame(rig, compiled, f, pos, vel, stallCaps, acc, allWarnFrames);
    pos = step.nextPos;
    vel = step.nextVel;
    actual.push(pos.map((p) => Math.round(p * 100) / 100));
  }
  const channels = buildChannelReports(rig, compiled, stallCaps, acc);
  const warningFrames = [...allWarnFrames].sort((a, b) => a - b);
  return {
    durationMs: compiled.durationMs,
    frames: compiled.angles.length,
    channels,
    actual,
    warningFrames,
    electricalCompanion: ELECTRICAL_COMPANION,
    verdict: buildVerdict(rig, channels),
  };
}
