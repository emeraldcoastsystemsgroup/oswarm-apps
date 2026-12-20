
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { artifactPath } from './data-dir';
import { artifactRevisionTag } from './exchange-routes';
import type { JobRow } from './job-store';

export type MaterialId = 'pla' | 'petg' | 'abs' | 'tpu';

export interface PrintProfile {
  readonly material: MaterialId;
  readonly printerProfile: string;
  readonly nozzleMm: number;
  readonly layerHeightMm: number;
  readonly infillPct: number;
  readonly wallLoops: number;
  readonly nozzleTempC: number;
  readonly bedTempC: number;
  readonly supports: boolean;
  readonly brim: boolean;
}

export interface MaterialPreset {
  readonly id: MaterialId;
  readonly label: string;
  readonly densityGcm3: number;
  readonly defaults: Omit<PrintProfile, 'printerProfile'>;
}

export interface SliceBinding {
  readonly geometryRevisionTag: string;
  readonly profileHash: string;
  readonly sliceBindingTag: string;
}

export interface GcodeBindingSidecar extends SliceBinding {
  readonly slicedAt: string;
  readonly backend: 'engine' | 'command';
  readonly bytes: number;
}

export interface GcodeFreshness {
  readonly present: boolean;
  readonly matchesCurrent: boolean;
  readonly stale: boolean;
  readonly boundTag: string | null;
  readonly slicedAt: string | null;
}

export interface PrintPrepPreview {
  readonly jobId: string;
  readonly profile: PrintProfile;
  readonly binding: SliceBinding;
  readonly gcode: GcodeFreshness;
  readonly estimate: {
    readonly estimatedFromMeshOnly: true;
    readonly filamentGrams: number | null;
    readonly volumeCm3: number | null;
    readonly densityGcm3: number;
  };
  readonly slicer: { readonly configured: boolean; readonly backend: 'engine' | 'command' | 'none' };
  readonly confirmationRequired: true;
  readonly presets: readonly MaterialPreset[];
}

export const MATERIAL_PRESETS: readonly MaterialPreset[] = Object.freeze([
  Object.freeze({
    id: 'pla', label: 'PLA (standard)', densityGcm3: 1.24,
    defaults: Object.freeze({ material: 'pla', nozzleMm: 0.4, layerHeightMm: 0.2, infillPct: 20, wallLoops: 2, nozzleTempC: 210, bedTempC: 60, supports: false, brim: false }),
  }),
  Object.freeze({
    id: 'petg', label: 'PETG (functional)', densityGcm3: 1.27,
    defaults: Object.freeze({ material: 'petg', nozzleMm: 0.4, layerHeightMm: 0.2, infillPct: 25, wallLoops: 3, nozzleTempC: 240, bedTempC: 80, supports: false, brim: false }),
  }),
  Object.freeze({
    id: 'abs', label: 'ABS (enclosure)', densityGcm3: 1.04,
    defaults: Object.freeze({ material: 'abs', nozzleMm: 0.4, layerHeightMm: 0.2, infillPct: 25, wallLoops: 3, nozzleTempC: 250, bedTempC: 100, supports: false, brim: true }),
  }),
  Object.freeze({
    id: 'tpu', label: 'TPU 95A (flexible)', densityGcm3: 1.21,
    defaults: Object.freeze({ material: 'tpu', nozzleMm: 0.4, layerHeightMm: 0.2, infillPct: 15, wallLoops: 3, nozzleTempC: 225, bedTempC: 45, supports: false, brim: false }),
  }),
]);

const PRESET_MAP = new Map<MaterialId, MaterialPreset>(MATERIAL_PRESETS.map((p) => [p.id, p]));
const BINDING_TAG_RE = /^[0-9a-f]{12,64}$/;
const SIDECAR_NAME = 'gcode.binding.json';

function clampNumber(raw: unknown, fallback: number, min: number, max: number, field: string, integer = false): number {
  if (raw === undefined || raw === null || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < min || n > max || (integer && !Number.isInteger(n))) {
    throw new RangeError(`${field} must be ${integer ? 'an integer' : 'a number'} between ${min} and ${max}`);
  }
  return integer ? n : Math.round(n * 1000) / 1000;
}

function parseBool(raw: unknown, fallback: boolean, field: string): boolean {
  if (raw === undefined || raw === null || raw === '') return fallback;
  if (typeof raw === 'boolean') return raw;
  throw new RangeError(`${field} must be a boolean`);
}

/** @description Parse and validate a material/printer profile with bounded slicer settings. */
export function parsePrintProfile(raw: unknown): PrintProfile {
  const input = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const matRaw = input.material === undefined || input.material === '' ? 'pla' : String(input.material).trim().toLowerCase();
  const preset = PRESET_MAP.get(matRaw as MaterialId);
  if (!preset) throw new RangeError(`material must be one of ${MATERIAL_PRESETS.map((p) => p.id).join(', ')}`);
  const d = preset.defaults;
  const printerProfile = String(input.printerProfile ?? 'generic-fdm').replace(/[^\w .-]+/g, '').trim().slice(0, 64) || 'generic-fdm';
  const nozzleMm = clampNumber(input.nozzleMm, d.nozzleMm, 0.2, 1.2, 'nozzleMm');
  const layerHeightMm = clampNumber(input.layerHeightMm, d.layerHeightMm, 0.08, 0.6, 'layerHeightMm');
  if (layerHeightMm > nozzleMm) throw new RangeError(`layerHeightMm (${layerHeightMm}) cannot exceed nozzleMm (${nozzleMm})`);
  return Object.freeze({
    material: preset.id,
    printerProfile,
    nozzleMm,
    layerHeightMm,
    infillPct: clampNumber(input.infillPct, d.infillPct, 0, 100, 'infillPct', true),
    wallLoops: clampNumber(input.wallLoops, d.wallLoops, 1, 10, 'wallLoops', true),
    nozzleTempC: clampNumber(input.nozzleTempC, d.nozzleTempC, 160, 320, 'nozzleTempC', true),
    bedTempC: clampNumber(input.bedTempC, d.bedTempC, 0, 130, 'bedTempC', true),
    supports: parseBool(input.supports, d.supports, 'supports'),
    brim: parseBool(input.brim, d.brim, 'brim'),
  });
}

/** @description Read the persisted print profile from job.settings (defaulting to PLA when unset). */
export function readJobPrintProfile(job: JobRow): PrintProfile {
  const stored = (job.settings as Record<string, unknown> | undefined)?.printProfile;
  if (!stored || typeof stored !== 'object') return parsePrintProfile({});
  try { return parsePrintProfile(stored); } catch { return parsePrintProfile({}); }
}

/** @description Deterministic 16-hex SHA-256 fingerprint of a PrintProfile. */
export function profileHash(profile: PrintProfile): string {
  const canonical = JSON.stringify({
    material: profile.material, printerProfile: profile.printerProfile,
    nozzleMm: profile.nozzleMm, layerHeightMm: profile.layerHeightMm,
    infillPct: profile.infillPct, wallLoops: profile.wallLoops,
    nozzleTempC: profile.nozzleTempC, bedTempC: profile.bedTempC,
    supports: profile.supports, brim: profile.brim,
  });
  return createHash('sha256').update(canonical).digest('hex').slice(0, 16);
}

/** @description Bind G-code to BOTH exact geometry revision and exact slicer/material profile. */
export function computeSliceBinding(job: JobRow, profile: PrintProfile): SliceBinding {
  const geometryRevisionTag = artifactRevisionTag(job);
  const pHash = profileHash(profile);
  const sliceBindingTag = createHash('sha256').update(`${geometryRevisionTag}:${pHash}`).digest('hex').slice(0, 16);
  return Object.freeze({ geometryRevisionTag, profileHash: pHash, sliceBindingTag });
}

export function gcodeBindingPath(dir: string): string {
  return path.join(path.dirname(artifactPath(dir, 'gcode')), SIDECAR_NAME);
}

export function readGcodeBinding(dir: string): GcodeBindingSidecar | null {
  const file = gcodeBindingPath(dir);
  if (!fs.existsSync(file)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<GcodeBindingSidecar>;
    if (!parsed || typeof parsed.sliceBindingTag !== 'string' || !BINDING_TAG_RE.test(parsed.sliceBindingTag)) return null;
    return parsed as GcodeBindingSidecar;
  } catch { return null; }
}

export function writeGcodeBinding(dir: string, record: GcodeBindingSidecar): void {
  const file = gcodeBindingPath(dir);
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  fs.writeFileSync(file, JSON.stringify(record, null, 2), 'utf8');
}

export function gcodeMatchesBinding(dir: string, expectedSliceBindingTag: string): GcodeFreshness {
  const present = fs.existsSync(artifactPath(dir, 'gcode'));
  const sidecar = readGcodeBinding(dir);
  const matchesCurrent = Boolean(present && sidecar && sidecar.sliceBindingTag === expectedSliceBindingTag);
  return {
    present,
    matchesCurrent,
    stale: present && !matchesCurrent,
    boundTag: sidecar?.sliceBindingTag ?? null,
    slicedAt: sidecar?.slicedAt ?? null,
  };
}

/** @description Enforce fail-closed geometry & profile binding before slicing or sending to a printer. */
export function checkPrintBindingMatch(
  job: JobRow,
  profile: PrintProfile,
  body: Record<string, unknown>,
): { ok: true; binding: SliceBinding } | { ok: false; status: number; body: Record<string, unknown> } {
  const binding = computeSliceBinding(job, profile);
  const expRev = typeof body.expectedRevision === 'string' && body.expectedRevision.trim() ? body.expectedRevision.trim() : null;
  if (expRev && expRev !== binding.geometryRevisionTag) {
    return {
      ok: false, status: 409,
      body: {
        error: 'print_binding_stale', reason: 'geometry_changed',
        expectedRevision: expRev, currentRevision: binding.geometryRevisionTag, currentSliceBinding: binding.sliceBindingTag,
        message: 'The scanned geometry changed after your print preview. Refresh Print preparation and re-confirm before printing.',
      },
    };
  }
  const expBind = typeof body.expectedSliceBinding === 'string' && body.expectedSliceBinding.trim() ? body.expectedSliceBinding.trim() : null;
  if (expBind && expBind !== binding.sliceBindingTag) {
    return {
      ok: false, status: 409,
      body: {
        error: 'print_binding_stale', reason: 'profile_or_geometry_changed',
        expectedSliceBinding: expBind, currentSliceBinding: binding.sliceBindingTag, currentRevision: binding.geometryRevisionTag,
        message: 'The geometry or material/printer profile changed after your print preview. Refresh Print preparation and re-confirm before printing.',
      },
    };
  }
  return { ok: true, binding };
}

/** @description Build the job settings preview returned by GET/PUT /jobs/:jobId/print-prep. */
export function buildPrintPrepPreview(
  job: JobRow,
  dir: string,
  slicer: { configured: boolean; backend: 'engine' | 'command' | 'none' },
): PrintPrepPreview {
  const profile = readJobPrintProfile(job);
  const binding = computeSliceBinding(job, profile);
  const gcode = gcodeMatchesBinding(dir, binding.sliceBindingTag);
  const preset = PRESET_MAP.get(profile.material) ?? MATERIAL_PRESETS[0];
  const rep = job.report as Record<string, unknown> | null;
  const volMm3 = typeof rep?.volumeMm3 === 'number' && Number.isFinite(rep.volumeMm3) && rep.volumeMm3 > 0 ? rep.volumeMm3 : null;
  const volumeCm3 = volMm3 !== null ? Math.round((volMm3 / 1000) * 100) / 100 : null;
  const fillFraction = 0.25 + 0.75 * (profile.infillPct / 100);
  const filamentGrams = volumeCm3 !== null ? Math.round(volumeCm3 * preset.densityGcm3 * fillFraction * 10) / 10 : null;
  return {
    jobId: job.job_id,
    profile,
    binding,
    gcode,
    estimate: { estimatedFromMeshOnly: true, filamentGrams, volumeCm3, densityGcm3: preset.densityGcm3 },
    slicer,
    confirmationRequired: true,
    presets: MATERIAL_PRESETS,
  };
}
