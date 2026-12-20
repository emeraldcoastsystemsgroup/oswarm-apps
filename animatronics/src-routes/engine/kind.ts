
import fs from 'node:fs';
import path from 'node:path';

import type { RigSpec } from './rig-contract';

/** @description The kind name a rig enrols under. */
export const PROP_KIND = 'prop';

/**
 * @description The package that OWNS the `prop` vocabulary. Named in the capabilities response and
 * in every refusal, so a reader of this API can see that the senses and acts below are not this
 * package's invention — they are one row of the swarm's peripheral vocabulary, and the place to
 * change them is there.
 */
export const PROP_VOCABULARY_OWNER = 'embodied';

/** @description The exact data export Embodied admits for Animatronics. */
export const PROP_VOCABULARY_EXPORT = 'prop-vocabulary';

export type PropVocabularyReader = () => Promise<PropVocabularyBinding>;

function names(value: unknown): value is string[] {
  return Array.isArray(value) && value.length <= 64
    && value.every((entry) => typeof entry === 'string' && /^[a-z][a-z0-9-]{0,63}$/.test(entry))
    && new Set(value).size === value.length;
}

function nativeBinding(value: unknown, module: string): PropVocabularyBinding {
  const failure = { ok: false as const, reason: 'Embodied returned an invalid prop vocabulary.', module };
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return failure;
  const { senses, acts, minSafetyClass, confirmExempt } = value as Record<string, unknown>;
  if (!names(senses) || !names(acts) || !names(confirmExempt)
      || !senses.length || !acts.length || (minSafetyClass !== 1 && minSafetyClass !== 2)
      || confirmExempt.some((act) => !acts.includes(act))) return failure;
  const row = Object.freeze({ senses: Object.freeze([...senses]), acts: Object.freeze([...acts]), minSafetyClass });
  return { ok: true, row, confirmExempt: new Set(confirmExempt), module };
}

/** @description Native host calls recheck the current actor. A refusal never falls back to a sibling module. */
export function nativePropVocabularyReader(host: Record<string, unknown>): PropVocabularyReader | undefined {
  const intent = host.intent;
  if (typeof intent !== 'function') return undefined;
  const module = PROP_VOCABULARY_OWNER + ':' + PROP_VOCABULARY_EXPORT;
  return async () => {
    try {
      const value: unknown = await intent.call(host, 'package.data.read', {
        provider: PROP_VOCABULARY_OWNER, name: PROP_VOCABULARY_EXPORT,
      });
      return nativeBinding(value, module);
    } catch {
      return { ok: false, reason: 'Embodied did not provide the prop vocabulary for this session.', module };
    }
  };
}

/** @description The owner's compiled vocabulary module, relative to the packages root. */
export const EMBODIED_VOCABULARY_MODULE = 'routes/engine/nodes/capability-manifest.js';

/** @description One kind's row as embodied writes it. */
export interface PropVocabularyRow {
  senses: readonly string[];
  acts: readonly string[];
  minSafetyClass: number;
}

/** @description The shape this module reads out of embodied's compiled module. Nothing more. */
interface EmbodiedVocabularyModule {
  KIND_VOCABULARY?: Record<string, PropVocabularyRow | undefined>;
  CONFIRM_EXEMPT_ACTS?: unknown;
}

/**
 * @description The result of binding to embodied's row: the row itself and this kind's
 * confirm-exempt acts, or the reason there is no vocabulary on this box.
 */
export type PropVocabularyBinding =
  | { ok: true; row: PropVocabularyRow; confirmExempt: ReadonlySet<string>; module: string }
  | { ok: false; reason: string; module: string };

/**
 * @description Where store packages sit beside each other — this package's parent directory. The
 * compiled module lives at `<package>/routes/engine/kind.js`, so the packages root is three up.
 * @returns The absolute packages root.
 */
export function defaultPackagesRoot(): string {
  return path.resolve(__dirname, '..', '..', '..');
}

const bindings = new Map<string, PropVocabularyBinding>();

/**
 * @description Read embodied's compiled `prop` row. Fail-closed on every unhappy shape: a missing
 * package, a module that throws, a `KIND_VOCABULARY` without the row, a row missing its lists or
 * its class floor, or an owner module with no `CONFIRM_EXEMPT_ACTS` all refuse rather than
 * substitute a local guess — a vocabulary this package made up would be exactly the second
 * declaration this binding exists to remove.
 * @param packagesRoot - Where the packages are installed side by side (defaults to this package's parent).
 * @returns The binding, or the reason there is none.
 */
function readBinding(packagesRoot: string): PropVocabularyBinding {
  const file = path.join(packagesRoot, PROP_VOCABULARY_OWNER, ...EMBODIED_VOCABULARY_MODULE.split('/'));
  if (!fs.existsSync(file)) {
    return { ok: false, reason: `${PROP_VOCABULARY_OWNER} is not installed beside this package, so the ${PROP_KIND} vocabulary is unavailable`, module: file };
  }
  try {
    const owner = require(file) as EmbodiedVocabularyModule;
    const row = owner.KIND_VOCABULARY ? owner.KIND_VOCABULARY[PROP_KIND] : undefined;
    if (!row || !Array.isArray(row.senses) || !Array.isArray(row.acts) || typeof row.minSafetyClass !== 'number') {
      return { ok: false, reason: `${PROP_VOCABULARY_OWNER} carries no usable KIND_VOCABULARY.${PROP_KIND} row`, module: file };
    }
    const exempt = owner.CONFIRM_EXEMPT_ACTS;
    if (!(exempt instanceof Set)) {
      return { ok: false, reason: `${PROP_VOCABULARY_OWNER} carries no CONFIRM_EXEMPT_ACTS set`, module: file };
    }
    return {
      ok: true,
      row: Object.freeze({ senses: Object.freeze([...row.senses]), acts: Object.freeze([...row.acts]), minSafetyClass: row.minSafetyClass }),
      confirmExempt: new Set(row.acts.filter((act) => exempt.has(act))),
      module: file,
    };
  } catch (error) {
    return { ok: false, reason: `${PROP_VOCABULARY_OWNER}'s vocabulary module could not be read: ${(error as Error).message}`, module: file };
  }
}

/**
 * @description This package's binding to embodied's `prop` row. Successful bindings are cached
 * (the module is immutable once loaded); a refusal is NOT, so installing embodied later is picked
 * up without a restart.
 * @param packagesRoot - Where the packages are installed side by side (defaults to this package's parent).
 * @returns The binding, or the reason there is none.
 */
export function loadPropVocabulary(packagesRoot?: string): PropVocabularyBinding {
  const root = packagesRoot ?? defaultPackagesRoot();
  const cached = bindings.get(root);
  if (cached) return cached;
  const binding = readBinding(root);
  if (binding.ok) bindings.set(root, binding);
  return binding;
}

/** @description The manifest shape — embodied's `CapabilityManifest`, narrowed to kind `prop`. */
export interface PropCapabilityManifest {
  nodeId: string;
  kind: typeof PROP_KIND;
  model: string;
  safetyClass: 1 | 2;
  senses: string[];
  acts: string[];
  envelope: Record<string, number>;
}

/** @description Stall torque at or above this many kg·cm makes the rig kinetic (class 2), not low-energy. */
export const KINETIC_STALL_KGCM = 10;

/**
 * @description The capability manifest a rig would enrol with, built from the OWNER's row. This
 * package's own rail is stricter than the row's floor — it answers 428 to an unconfirmed `arm` at
 * every safety class, where the vocabulary only demands a confirm from class 2 up. A kind is a
 * minimum, never a ceiling.
 * @param nodeId - The rig's node id (short lowercase identifier).
 * @param rig - The rig.
 * @param stallKgCm - The strongest servo's stall torque, from the catalog (0 when unknown).
 * @param packagesRoot - Where the packages are installed side by side (defaults to this package's parent).
 * @returns The manifest, or null when the vocabulary's owner is not installed.
 */
export function capabilityManifestFor(nodeId: string, rig: RigSpec, stallKgCm: number, packagesRoot?: string): PropCapabilityManifest | null {
  return capabilityManifestFromBinding(nodeId, rig, stallKgCm, loadPropVocabulary(packagesRoot));
}

/** @description Build a manifest from the vocabulary already admitted to this call. */
export function capabilityManifestFromBinding(nodeId: string, rig: RigSpec, stallKgCm: number, binding: PropVocabularyBinding | null): PropCapabilityManifest | null {
  if (!binding?.ok) return null;
  return {
    nodeId,
    kind: PROP_KIND,
    model: `${rig.controller.board}/${rig.channels.length}ch`,
    safetyClass: binding.row.minSafetyClass === 2 || stallKgCm >= KINETIC_STALL_KGCM ? 2 : 1,
    senses: [...binding.row.senses],
    acts: [...binding.row.acts],
    envelope: {
      channels: rig.channels.length,
      maxDegPerS: rig.channels.reduce((m, c) => Math.max(m, c.maxDegPerS), 0),
      supplyVolts: rig.supply.volts,
      supplyAmps: rig.supply.amps,
      stallKgCm,
    },
  };
}
