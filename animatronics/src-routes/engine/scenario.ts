
import { ContractError, FRAME_HZ, LIMITS, axisMap, requireWithinLimits, type RigSpec } from './rig-contract';

/** @description Easing curves a move may use. */
export const EASINGS = Object.freeze(['linear', 'in', 'out', 'in-out', 'snap'] as const);
export type Ease = (typeof EASINGS)[number];

/** @description Pose ids are upper-case words: LOOK_LEFT, BLINK, IDLE_03. */
export const BEHAVIOUR_ID = /^[A-Z][A-Z0-9_]{0,39}$/;

/** @description A pose: axis key → mechanism degrees. */
export type Pose = Record<string, number>;

/** @description A scenario step. */
export type Step =
  | { kind: 'move'; pose?: string; axes?: Record<string, number>; ms: number; ease: Ease }
  | { kind: 'hold'; ms: number }
  | { kind: 'talk'; envelopeHz: number; envelope: number[]; axis?: string }
  | { kind: 'together'; steps: Step[] }
  | { kind: 'run'; scenario: string }
  | { kind: 'repeat'; times: number; steps: Step[] };

/** @description Resolve the rig's primary jaw open axis (`<jawId>.open`), or null if none. */
export function jawAxisOf(rig: RigSpec): string | null {
  const axes = axisMap(rig);
  for (const mech of rig.mechanisms) {
    if (mech.kind === 'jaw' && mech.axes.open) {
      const key = `${mech.id}.open`;
      if (axes.has(key)) return key;
    }
  }
  return null;
}

/**
 * @description Extract a normalized [0, 1] RMS amplitude envelope at `envelopeHz` from mono PCM samples.
 */
export function extractAmplitudeEnvelope(
  samples: ArrayLike<number>,
  sampleRateHz: number,
  envelopeHz = 10,
): number[] {
  if (!samples || !samples.length || !Number.isFinite(sampleRateHz) || sampleRateHz <= 0) return [];
  const hz = Math.min(FRAME_HZ, Math.max(1, Math.round(envelopeHz)));
  const hop = Math.max(1, Math.round(sampleRateHz / hz));
  const rms: number[] = [];
  let peak = 0;
  for (let start = 0; start < samples.length && rms.length < LIMITS.frames; start += hop) {
    const end = Math.min(samples.length, start + hop);
    let sumSq = 0;
    for (let i = start; i < end; i += 1) {
      const v = Number(samples[i]) || 0;
      sumSq += v * v;
    }
    const level = Math.sqrt(sumSq / Math.max(1, end - start));
    rms.push(level);
    if (level > peak) peak = level;
  }
  if (peak <= 1e-6) return rms.map(() => 0);
  return rms.map((v) => Math.round(Math.min(1, v / peak) * 1000) / 1000);
}

/**
 * @description Synthesize a deterministic [0, 1] speech-cadence envelope from spoken text (e.g. a
 * Pumpkin speak hand-off carrying text only), ending at 0 so the jaw closes cleanly.
 */
export function speechEnvelopeForText(text: string, envelopeHz = 10): number[] {
  const clean = typeof text === 'string' ? text.trim() : '';
  if (!clean) return [0];
  const hz = Math.min(FRAME_HZ, Math.max(1, Math.round(envelopeHz)));
  const perChar = Math.max(1, Math.round(hz / 10));
  const out: number[] = [];
  for (const ch of clean.slice(0, 400)) {
    const level = /[aeiouy]/i.test(ch) ? 0.92 : /[a-z0-9]/i.test(ch) ? 0.42 : /[,;:.!?]/.test(ch) ? 0 : 0.1;
    for (let k = 0; k < perChar && out.length < LIMITS.frames - 1; k += 1) out.push(level);
  }
  out.push(0);
  return out;
}

/** @description A named scenario. */
export interface Scenario { steps: Step[]; description?: string }

/** @description What the validators need to know about the rig and its library. */
export interface Library { poses: Record<string, Pose>; scenarios: Record<string, Scenario> }

/**
 * @description Apply an easing to a normalised time.
 * @param ease - The curve.
 * @param u - 0…1.
 * @returns 0…1.
 */
export function ease(ease: Ease, u: number): number {
  const t = Math.min(1, Math.max(0, u));
  switch (ease) {
    case 'linear': return t;
    case 'in': return t * t * t;
    case 'out': return 1 - (1 - t) ** 3;
    case 'in-out': return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
    case 'snap': return t > 0 ? 1 : 0;
    default: return t;
  }
}

function behaviourId(value: unknown, field: string): string {
  if (typeof value !== 'string' || !BEHAVIOUR_ID.test(value)) throw new ContractError(`${field} must be an upper-case name like LOOK_LEFT`, field);
  return value;
}

/**
 * @description Validate a pose against the rig: every axis exists and every angle is within limits.
 * @param input - Untrusted pose.
 * @param rig - The rig.
 * @param field - Field prefix for refusals.
 * @returns The typed pose.
 */
export function validatePose(input: unknown, rig: RigSpec, field = 'pose'): Pose {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new ContractError(`${field} must map axis keys to degrees`, field);
  const axes = axisMap(rig);
  const out: Pose = {};
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    const ch = axes.get(key);
    if (!ch) throw new ContractError(`${field}.${key} is not an axis of this rig (${[...axes.keys()].join(', ') || 'none'})`, `${field}.${key}`);
    out[key] = requireWithinLimits(ch, Number(value), `${field}.${key}`);
  }
  if (!Object.keys(out).length) throw new ContractError(`${field} names no axes`, field);
  return out;
}

/** @description Validate the whole pose library. */
export function validatePoses(input: unknown, rig: RigSpec): Record<string, Pose> {
  if (input === undefined) return {};
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new ContractError('poses must be an object', 'poses');
  const entries = Object.entries(input as Record<string, unknown>);
  if (entries.length > LIMITS.poses) throw new ContractError(`poses is capped at ${LIMITS.poses}`, 'poses');
  const out: Record<string, Pose> = {};
  for (const [name, pose] of entries) out[behaviourId(name, `poses.${name}`)] = validatePose(pose, rig, `poses.${name}`);
  return out;
}

function ms(value: unknown, field: string): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0 || n > LIMITS.durationMs) throw new ContractError(`${field} must be 0…${LIMITS.durationMs} ms`, field);
  return Math.round(n);
}

function validateTalkStep(s: Record<string, unknown>, rig: RigSpec, field: string): Extract<Step, { kind: 'talk' }> {
  for (const k of Object.keys(s)) if (!['kind', 'envelopeHz', 'envelope', 'axis'].includes(k)) throw new ContractError(`${field}.${k} is not a talk property`, `${field}.${k}`);
  const hz = Number(s.envelopeHz);
  if (!Number.isFinite(hz) || hz < 1 || hz > FRAME_HZ) throw new ContractError(`${field}.envelopeHz must be 1…${FRAME_HZ} Hz`, `${field}.envelopeHz`);
  if (!Array.isArray(s.envelope) || !s.envelope.length) throw new ContractError(`${field}.envelope must be a non-empty list of 0…1 amplitudes`, `${field}.envelope`);
  if (s.envelope.length > LIMITS.frames) throw new ContractError(`${field}.envelope is capped at ${LIMITS.frames} samples`, `${field}.envelope`);
  const durationMs = Math.round((s.envelope.length / hz) * 1000);
  if (durationMs > LIMITS.durationMs) throw new ContractError(`${field}.envelope exceeds ${LIMITS.durationMs} ms`, `${field}.envelope`);
  const envelope = s.envelope.map((raw, idx) => {
    const n = Number(raw);
    if (!Number.isFinite(n) || n < 0 || n > 1) throw new ContractError(`${field}.envelope[${idx}] must be between 0 and 1`, `${field}.envelope[${idx}]`);
    return Math.round(n * 1000) / 1000;
  });
  const axes = axisMap(rig);
  let axis: string | undefined;
  if (s.axis !== undefined) {
    if (typeof s.axis !== 'string' || !axes.has(s.axis)) throw new ContractError(`${field}.axis ${String(s.axis)} is not an axis of this rig`, `${field}.axis`);
    axis = s.axis;
  } else if (!jawAxisOf(rig)) {
    throw new ContractError(`${field}.axis is required because this rig has no jaw mechanism`, `${field}.axis`);
  }
  return axis ? { kind: 'talk', envelopeHz: hz, envelope, axis } : { kind: 'talk', envelopeHz: hz, envelope };
}

function validateStep(input: unknown, rig: RigSpec, lib: Library, field: string, depth: number, count: { n: number }): Step {
  if (depth > LIMITS.depth) throw new ContractError(`${field} nests deeper than ${LIMITS.depth}`, field);
  if ((count.n += 1) > LIMITS.steps) throw new ContractError(`a scenario is capped at ${LIMITS.steps} steps`, field);
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new ContractError(`${field} must be a step object`, field);
  const s = input as Record<string, unknown>;
  switch (s.kind) {
    case 'move': {
      for (const k of Object.keys(s)) if (!['kind', 'pose', 'axes', 'ms', 'ease'].includes(k)) throw new ContractError(`${field}.${k} is not a move property`, `${field}.${k}`);
      const step: Step = { kind: 'move', ms: ms(s.ms, `${field}.ms`), ease: s.ease === undefined ? 'in-out' : (EASINGS.includes(s.ease as Ease) ? (s.ease as Ease) : (() => { throw new ContractError(`${field}.ease must be one of ${EASINGS.join(', ')}`, `${field}.ease`); })()) };
      if (s.pose !== undefined) { const p = behaviourId(s.pose, `${field}.pose`); if (!lib.poses[p]) throw new ContractError(`${field}.pose ${p} is not in the pose library`, `${field}.pose`); step.pose = p; }
      if (s.axes !== undefined) step.axes = validatePose(s.axes, rig, `${field}.axes`);
      if (!step.pose && !step.axes) throw new ContractError(`${field} must name a pose or give axes`, field);
      return step;
    }
    case 'hold': return { kind: 'hold', ms: ms(s.ms, `${field}.ms`) };
    case 'talk': return validateTalkStep(s, rig, field);
    case 'run': { const name = behaviourId(s.scenario, `${field}.scenario`); if (!lib.scenarios[name]) throw new ContractError(`${field}.scenario ${name} is not in the library`, `${field}.scenario`); return { kind: 'run', scenario: name }; }
    case 'together': case 'repeat': {
      if (!Array.isArray(s.steps) || !s.steps.length) throw new ContractError(`${field}.steps must be a non-empty list`, `${field}.steps`);
      const steps = s.steps.map((c, i) => validateStep(c, rig, lib, `${field}.steps[${i}]`, depth + 1, count));
      if (s.kind === 'together') return { kind: 'together', steps };
      const times = Number(s.times);
      if (!Number.isInteger(times) || times < 1 || times > LIMITS.repeat) throw new ContractError(`${field}.times must be 1…${LIMITS.repeat}`, `${field}.times`);
      return { kind: 'repeat', times, steps };
    }
    default: throw new ContractError(`${field}.kind must be move, hold, talk, together, run or repeat`, `${field}.kind`);
  }
}

/**
 * @description Validate one scenario's steps against the rig and the library it may reference.
 * @param input - Untrusted scenario ({steps, description}).
 * @param rig - The rig.
 * @param lib - Poses and the OTHER scenarios (a scenario may run any that exists).
 * @param field - Field prefix.
 * @returns The typed scenario.
 */
export function validateScenario(input: unknown, rig: RigSpec, lib: Library, field = 'scenario'): Scenario {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new ContractError(`${field} must be an object with steps`, field);
  const s = input as Record<string, unknown>;
  for (const k of Object.keys(s)) if (!['steps', 'description'].includes(k)) throw new ContractError(`${field}.${k} is not a scenario property`, `${field}.${k}`);
  if (!Array.isArray(s.steps) || !s.steps.length) throw new ContractError(`${field}.steps must be a non-empty list`, `${field}.steps`);
  const count = { n: 0 };
  const out: Scenario = { steps: s.steps.map((c, i) => validateStep(c, rig, lib, `${field}.steps[${i}]`, 1, count)) };
  if (s.description !== undefined) out.description = String(s.description).slice(0, 400);
  return out;
}

/** @description Validate the scenario library (each may reference the others) and refuse cycles. */
export function validateScenarios(input: unknown, rig: RigSpec, poses: Record<string, Pose>): Record<string, Scenario> {
  if (input === undefined) return {};
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new ContractError('scenarios must be an object', 'scenarios');
  const raw = input as Record<string, unknown>;
  const names = Object.keys(raw);
  if (names.length > LIMITS.scenarios) throw new ContractError(`scenarios is capped at ${LIMITS.scenarios}`, 'scenarios');
  const placeholder: Record<string, Scenario> = Object.fromEntries(names.map((n) => [behaviourId(n, `scenarios.${n}`), { steps: [] }]));
  const out: Record<string, Scenario> = {};
  for (const name of names) out[name] = validateScenario(raw[name], rig, { poses, scenarios: placeholder }, `scenarios.${name}`);
  for (const name of names) assertAcyclic(name, out, [], `scenarios.${name}`);
  return out;
}

function referenced(steps: Step[]): string[] {
  const out: string[] = [];
  for (const s of steps) { if (s.kind === 'run') out.push(s.scenario); else if (s.kind === 'together' || s.kind === 'repeat') out.push(...referenced(s.steps)); }
  return out;
}

/** @description Refuse a scenario that (transitively) runs itself. */
export function assertAcyclic(name: string, lib: Record<string, Scenario>, trail: string[], field: string): void {
  if (trail.includes(name)) throw new ContractError(`${field} runs itself: ${[...trail, name].join(' → ')}`, field);
  const s = lib[name];
  if (!s) return;
  for (const r of referenced(s.steps)) assertAcyclic(r, lib, [...trail, name], field);
}

/** @description The behaviour contract as published. */
export function describeBehaviourContract(): Record<string, unknown> {
  return {
    poseId: BEHAVIOUR_ID.source,
    easings: EASINGS,
    steps: {
      move: '{kind:"move", pose?:POSE_ID, axes?:{axisKey:deg}, ms, ease?} — axes override the pose',
      hold: '{kind:"hold", ms}',
      talk: '{kind:"talk", envelopeHz, envelope:[0..1], axis?} — maps a normalized amplitude envelope onto the jaw axis within limits',
      together: '{kind:"together", steps:[…]} — children start at once; lasts as long as the longest',
      run: '{kind:"run", scenario:SCENARIO_ID}',
      repeat: '{kind:"repeat", times, steps:[…]}',
    },
    caps: { steps: LIMITS.steps, depth: LIMITS.depth, repeat: LIMITS.repeat, durationMs: LIMITS.durationMs },
  };
}
