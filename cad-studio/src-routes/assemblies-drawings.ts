
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Router, type Request, type Response } from 'express';
import { ContractError } from './feature-contract';
import { modelDir, requireUuid } from './data-dir';
import { getModel, updateModel, type ModelRow, type QueryablePool } from './model-store';

export type FaceName = 'top' | 'bottom' | 'front' | 'back' | 'left' | 'right';
export type ToleranceClass = 'iso2768-f' | 'iso2768-m' | 'iso2768-c' | 'custom';

export interface InstanceTransformMm {
  readonly tx: number;
  readonly ty: number;
  readonly tz: number;
  readonly rxDeg: 0 | 90 | 180 | 270;
  readonly ryDeg: 0 | 90 | 180 | 270;
  readonly rzDeg: 0 | 90 | 180 | 270;
}

export interface AssemblyInstance {
  readonly instanceId: string;
  readonly partModelId: string;
  readonly partRevision: number;
  readonly label: string;
  readonly qty: number;
  readonly transformMm: InstanceTransformMm;
  readonly extentsMm: { readonly x: number; readonly y: number; readonly z: number };
  readonly massG: number;
}

export interface AssemblyConstraint {
  readonly constraintId: string;
  readonly kind: 'coincident-face' | 'concentric-axis' | 'clearance-gap';
  readonly partA: string;
  readonly partB: string;
  readonly faceA?: FaceName;
  readonly faceB?: FaceName;
  readonly offsetMm?: number;
  readonly axis?: 'x' | 'y' | 'z';
  readonly toleranceMm?: number;
  readonly minClearanceMm?: number;
  readonly maxClearanceMm?: number;
}

export interface ToleranceSpec {
  readonly standard: ToleranceClass;
  readonly linearTolMm: number;
  readonly note: string;
}

export interface AssemblyReleaseRecord {
  readonly releaseTag: string;
  readonly assemblyRevisionHash: string;
  readonly releasedAt: string;
  readonly drawingFile: string;
  readonly drawingSha256: string;
  readonly instanceCount: number;
  readonly constraintCount: number;
  readonly tolerance: ToleranceSpec;
  readonly partRevisions: readonly { readonly partModelId: string; readonly partRevision: number; readonly label: string }[];
}

export interface StoredAssembly {
  readonly title: string;
  readonly tolerance: ToleranceSpec;
  readonly instances: readonly AssemblyInstance[];
  readonly constraints: readonly AssemblyConstraint[];
  readonly releases: readonly AssemblyReleaseRecord[];
}

export interface WorldBox {
  readonly min: readonly [number, number, number];
  readonly max: readonly [number, number, number];
  readonly center: readonly [number, number, number];
  readonly size: readonly [number, number, number];
}

export interface ConstraintVerdict {
  readonly constraintId: string;
  readonly kind: AssemblyConstraint['kind'];
  readonly partA: string;
  readonly partB: string;
  readonly satisfied: boolean;
  readonly measuredMm: number;
  readonly targetLabel: string;
  readonly detail: string;
}

export interface AssemblyEvaluation {
  readonly assemblyRevisionHash: string;
  readonly valid: boolean;
  readonly readyToRelease: boolean;
  readonly reasons: readonly string[];
  readonly boundsMm: { readonly x: number; readonly y: number; readonly z: number };
  readonly boxes: Readonly<Record<string, WorldBox>>;
  readonly constraints: readonly ConstraintVerdict[];
  readonly interferences: readonly { readonly partA: string; readonly partB: string; readonly penetrationMm: number }[];
  readonly bom: readonly { readonly partModelId: string; readonly partRevision: number; readonly label: string; readonly qty: number; readonly unitMassG: number; readonly totalMassG: number }[];
  readonly totals: { readonly instanceCount: number; readonly totalQty: number; readonly totalMassG: number };
}

export const TOLERANCE_PRESETS: Readonly<Record<Exclude<ToleranceClass, 'custom'>, ToleranceSpec>> = Object.freeze({
  'iso2768-f': Object.freeze({ standard: 'iso2768-f', linearTolMm: 0.05, note: 'ISO 2768-f fine (±0.05 mm)' }),
  'iso2768-m': Object.freeze({ standard: 'iso2768-m', linearTolMm: 0.1, note: 'ISO 2768-m medium (±0.10 mm)' }),
  'iso2768-c': Object.freeze({ standard: 'iso2768-c', linearTolMm: 0.2, note: 'ISO 2768-c coarse (±0.20 mm)' }),
});

const FACES: readonly FaceName[] = ['top', 'bottom', 'front', 'back', 'left', 'right'];
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,47}$/;
const MATE_EPS = 0.05;

function round3(n: number): number { return Math.round(n * 1000) / 1000; }

function parseRightAngle(raw: unknown, field: string): 0 | 90 | 180 | 270 {
  const n = raw === undefined ? 0 : Number(raw);
  if (n !== 0 && n !== 90 && n !== 180 && n !== 270) throw new ContractError(`${field} must be 0, 90, 180, or 270`, field);
  return n;
}

export function parseToleranceSpec(raw: unknown): ToleranceSpec {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return TOLERANCE_PRESETS['iso2768-m'];
  const o = raw as Record<string, unknown>;
  const std = String(o.standard ?? 'iso2768-m').trim().toLowerCase() as ToleranceClass;
  if (std !== 'custom') {
    const preset = TOLERANCE_PRESETS[std];
    if (!preset) throw new ContractError('tolerance.standard must be iso2768-f, iso2768-m, iso2768-c, or custom', 'tolerance.standard');
    return preset;
  }
  const tol = Number(o.linearTolMm);
  if (!Number.isFinite(tol) || tol < 0.01 || tol > 5) throw new ContractError('tolerance.linearTolMm must be between 0.01 and 5 mm', 'tolerance.linearTolMm');
  const note = String(o.note ?? `Custom linear tolerance (±${tol.toFixed(2)} mm)`).trim().slice(0, 120);
  return Object.freeze({ standard: 'custom', linearTolMm: round3(tol), note });
}

function parseTransform(raw: unknown, prefix: string): InstanceTransformMm {
  const o = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const coord = (k: 'tx' | 'ty' | 'tz') => {
    const v = o[k] === undefined ? 0 : Number(o[k]);
    if (!Number.isFinite(v) || Math.abs(v) > 5000) throw new ContractError(`${prefix}.${k} must be within ±5000 mm`, `${prefix}.${k}`);
    return round3(v);
  };
  return Object.freeze({
    tx: coord('tx'), ty: coord('ty'), tz: coord('tz'),
    rxDeg: parseRightAngle(o.rxDeg, `${prefix}.rxDeg`),
    ryDeg: parseRightAngle(o.ryDeg, `${prefix}.ryDeg`),
    rzDeg: parseRightAngle(o.rzDeg, `${prefix}.rzDeg`),
  });
}

function parseConstraint(raw: unknown, idx: number, instanceIds: Set<string>): AssemblyConstraint {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new ContractError(`constraints[${idx}] must be an object`, `constraints[${idx}]`);
  const c = raw as Record<string, unknown>;
  const constraintId = String(c.constraintId ?? `c${idx + 1}`).trim();
  if (!ID_RE.test(constraintId)) throw new ContractError('Invalid constraintId', `constraints[${idx}].constraintId`);
  const partA = String(c.partA ?? '').trim();
  const partB = String(c.partB ?? '').trim();
  if (!instanceIds.has(partA) || !instanceIds.has(partB) || partA === partB) {
    throw new ContractError('Constraint must reference two distinct instanceIds in this assembly', `constraints[${idx}]`);
  }
  if (c.kind === 'coincident-face') {
    const faceA = String(c.faceA ?? '') as FaceName;
    const faceB = String(c.faceB ?? '') as FaceName;
    if (!FACES.includes(faceA) || !FACES.includes(faceB)) throw new ContractError('faceA and faceB must be valid box faces', `constraints[${idx}]`);
    const offsetMm = c.offsetMm === undefined ? 0 : Number(c.offsetMm);
    if (!Number.isFinite(offsetMm) || Math.abs(offsetMm) > 1000) throw new ContractError('offsetMm must be within ±1000 mm', `constraints[${idx}].offsetMm`);
    return Object.freeze({ constraintId, kind: 'coincident-face', partA, partB, faceA, faceB, offsetMm: round3(offsetMm) });
  }
  if (c.kind === 'concentric-axis') {
    const axis = String(c.axis ?? 'z');
    if (axis !== 'x' && axis !== 'y' && axis !== 'z') throw new ContractError('axis must be x, y, or z', `constraints[${idx}].axis`);
    const toleranceMm = c.toleranceMm === undefined ? 0.1 : Number(c.toleranceMm);
    if (!Number.isFinite(toleranceMm) || toleranceMm < 0 || toleranceMm > 10) throw new ContractError('toleranceMm must be 0..10 mm', `constraints[${idx}].toleranceMm`);
    return Object.freeze({ constraintId, kind: 'concentric-axis', partA, partB, axis, toleranceMm: round3(toleranceMm) });
  }
  if (c.kind === 'clearance-gap') {
    const minClearanceMm = c.minClearanceMm === undefined ? 0.2 : Number(c.minClearanceMm);
    const maxClearanceMm = c.maxClearanceMm === undefined ? 5 : Number(c.maxClearanceMm);
    if (!Number.isFinite(minClearanceMm) || !Number.isFinite(maxClearanceMm) || minClearanceMm < 0 || maxClearanceMm < minClearanceMm) {
      throw new ContractError('clearance-gap requires 0 <= minClearanceMm <= maxClearanceMm', `constraints[${idx}]`);
    }
    return Object.freeze({ constraintId, kind: 'clearance-gap', partA, partB, minClearanceMm: round3(minClearanceMm), maxClearanceMm: round3(maxClearanceMm) });
  }
  throw new ContractError('kind must be coincident-face, concentric-axis, or clearance-gap', `constraints[${idx}].kind`);
}

function worldBoxOf(inst: AssemblyInstance): WorldBox {
  let sx = inst.extentsMm.x, sy = inst.extentsMm.y, sz = inst.extentsMm.z;
  if (inst.transformMm.rxDeg === 90 || inst.transformMm.rxDeg === 270) [sy, sz] = [sz, sy];
  if (inst.transformMm.ryDeg === 90 || inst.transformMm.ryDeg === 270) [sx, sz] = [sz, sx];
  if (inst.transformMm.rzDeg === 90 || inst.transformMm.rzDeg === 270) [sx, sy] = [sy, sx];
  const cx = inst.transformMm.tx, cy = inst.transformMm.ty, cz = inst.transformMm.tz;
  return Object.freeze({
    min: Object.freeze([round3(cx - sx / 2), round3(cy - sy / 2), round3(cz - sz / 2)] as const),
    max: Object.freeze([round3(cx + sx / 2), round3(cy + sy / 2), round3(cz + sz / 2)] as const),
    center: Object.freeze([cx, cy, cz] as const),
    size: Object.freeze([round3(sx), round3(sy), round3(sz)] as const),
  });
}

function faceCoordinate(box: WorldBox, face: FaceName): { axis: 0 | 1 | 2; coord: number } {
  if (face === 'right') return { axis: 0, coord: box.max[0] };
  if (face === 'left') return { axis: 0, coord: box.min[0] };
  if (face === 'back') return { axis: 1, coord: box.max[1] };
  if (face === 'front') return { axis: 1, coord: box.min[1] };
  if (face === 'top') return { axis: 2, coord: box.max[2] };
  return { axis: 2, coord: box.min[2] };
}

function signedBoxGap(a: WorldBox, b: WorldBox): number {
  const gaps = [0, 1, 2].map((i) => Math.max(a.min[i] - b.max[i], b.min[i] - a.max[i]));
  const maxSep = Math.max(...gaps);
  if (maxSep >= 0) return round3(maxSep);
  const overlaps = [0, 1, 2].map((i) => Math.min(a.max[i], b.max[i]) - Math.max(a.min[i], b.min[i]));
  return round3(-Math.min(...overlaps));
}

function evaluateOneConstraint(c: AssemblyConstraint, boxes: Record<string, WorldBox>): ConstraintVerdict {
  const boxA = boxes[c.partA], boxB = boxes[c.partB];
  if (c.kind === 'coincident-face') {
    const fA = faceCoordinate(boxA, c.faceA as FaceName);
    const fB = faceCoordinate(boxB, c.faceB as FaceName);
    if (fA.axis !== fB.axis) {
      return { constraintId: c.constraintId, kind: c.kind, partA: c.partA, partB: c.partB, satisfied: false, measuredMm: 999, targetLabel: 'parallel faces', detail: `${c.faceA} and ${c.faceB} lie on perpendicular axes` };
    }
    const diff = round3(Math.abs((fB.coord - fA.coord) - (c.offsetMm ?? 0)));
    return { constraintId: c.constraintId, kind: c.kind, partA: c.partA, partB: c.partB, satisfied: diff <= MATE_EPS, measuredMm: diff, targetLabel: `${c.faceA}↔${c.faceB} (${c.offsetMm ?? 0} mm)`, detail: diff <= MATE_EPS ? 'Coincident mate satisfied' : `Face offset error ${diff} mm > ${MATE_EPS} mm` };
  }
  if (c.kind === 'concentric-axis') {
    const idx = c.axis === 'x' ? [1, 2] : c.axis === 'y' ? [0, 2] : [0, 1];
    const radial = round3(Math.hypot(boxA.center[idx[0]] - boxB.center[idx[0]], boxA.center[idx[1]] - boxB.center[idx[1]]));
    const tol = c.toleranceMm ?? 0.1;
    return { constraintId: c.constraintId, kind: c.kind, partA: c.partA, partB: c.partB, satisfied: radial <= tol, measuredMm: radial, targetLabel: `concentric ${String(c.axis).toUpperCase()} ≤ ${tol} mm`, detail: radial <= tol ? 'Axes concentric' : `Radial misalignment ${radial} mm > ${tol} mm` };
  }
  const gap = signedBoxGap(boxA, boxB);
  const lo = c.minClearanceMm ?? 0.2, hi = c.maxClearanceMm ?? 5;
  const ok = gap >= lo - 1e-6 && gap <= hi + 1e-6;
  return { constraintId: c.constraintId, kind: c.kind, partA: c.partA, partB: c.partB, satisfied: ok, measuredMm: gap, targetLabel: `${lo}..${hi} mm gap`, detail: ok ? `Clearance ${gap} mm in range` : gap < 0 ? `Interference ${Math.abs(gap)} mm` : `Gap ${gap} mm outside [${lo}, ${hi}] mm` };
}

/** @description Evaluate instances, constraints, interference, BOM, and deterministic assembly hash. */
export function evaluateAssembly(assembly: StoredAssembly): AssemblyEvaluation {
  const boxes: Record<string, WorldBox> = {};
  for (const inst of assembly.instances) boxes[inst.instanceId] = worldBoxOf(inst);
  const constraints = assembly.constraints.map((c) => evaluateOneConstraint(c, boxes));
  const interferences: { partA: string; partB: string; penetrationMm: number }[] = [];
  for (let i = 0; i < assembly.instances.length; i += 1) {
    for (let j = i + 1; j < assembly.instances.length; j += 1) {
      const a = assembly.instances[i], b = assembly.instances[j];
      const gap = signedBoxGap(boxes[a.instanceId], boxes[b.instanceId]);
      if (gap < -MATE_EPS) interferences.push({ partA: a.instanceId, partB: b.instanceId, penetrationMm: round3(-gap) });
    }
  }
  const allBoxes = Object.values(boxes);
  const boundsMm = allBoxes.length
    ? {
        x: round3(Math.max(...allBoxes.map((b) => b.max[0])) - Math.min(...allBoxes.map((b) => b.min[0]))),
        y: round3(Math.max(...allBoxes.map((b) => b.max[1])) - Math.min(...allBoxes.map((b) => b.min[1]))),
        z: round3(Math.max(...allBoxes.map((b) => b.max[2])) - Math.min(...allBoxes.map((b) => b.min[2]))),
      }
    : { x: 0, y: 0, z: 0 };

  const bomMap = new Map<string, { partModelId: string; partRevision: number; label: string; qty: number; unitMassG: number; totalMassG: number }>();
  let totalMassG = 0, totalQty = 0;
  for (const inst of assembly.instances) {
    const key = `${inst.partModelId}@r${inst.partRevision}`;
    const prev = bomMap.get(key);
    if (prev) { prev.qty += inst.qty; prev.totalMassG = round3(prev.unitMassG * prev.qty); }
    else bomMap.set(key, { partModelId: inst.partModelId, partRevision: inst.partRevision, label: inst.label, qty: inst.qty, unitMassG: inst.massG, totalMassG: round3(inst.massG * inst.qty) });
    totalQty += inst.qty;
    totalMassG += inst.massG * inst.qty;
  }

  const reasons: string[] = [];
  if (assembly.instances.length < 2) reasons.push('Assembly requires at least two part instances before release.');
  for (const cv of constraints) if (!cv.satisfied) reasons.push(`Constraint ${cv.constraintId} failed: ${cv.detail}`);
  for (const hit of interferences) reasons.push(`Interference between ${hit.partA} and ${hit.partB} (${hit.penetrationMm} mm).`);

  const hashPayload = JSON.stringify({ title: assembly.title, tolerance: assembly.tolerance, instances: assembly.instances, constraints: assembly.constraints });
  const assemblyRevisionHash = createHash('sha256').update(hashPayload).digest('hex').slice(0, 16);
  const valid = constraints.every((c) => c.satisfied) && interferences.length === 0;
  return {
    assemblyRevisionHash, valid, readyToRelease: valid && assembly.instances.length >= 2, reasons, boundsMm, boxes, constraints, interferences,
    bom: [...bomMap.values()], totals: { instanceCount: assembly.instances.length, totalQty, totalMassG: round3(totalMassG) },
  };
}

function escXml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function drawOrthoView(title: string, ox: number, oy: number, w: number, h: number, instances: readonly AssemblyInstance[], boxes: Record<string, WorldBox>, axU: 0 | 1 | 2, axV: 0 | 1 | 2, tol: number): string {
  const list = Object.values(boxes);
  if (!list.length) return `<g><rect x="${ox}" y="${oy}" width="${w}" height="${h}" fill="#fff" stroke="#ccc"/><text x="${ox + 10}" y="${oy + 20}" font-size="12" fill="#555">${escXml(title)}: empty</text></g>`;
  const minU = Math.min(...list.map((b) => b.min[axU])), maxU = Math.max(...list.map((b) => b.max[axU]));
  const minV = Math.min(...list.map((b) => b.min[axV])), maxV = Math.max(...list.map((b) => b.max[axV]));
  const spanU = Math.max(maxU - minU, 1), spanV = Math.max(maxV - minV, 1);
  const scale = Math.min((w - 80) / spanU, (h - 80) / spanV);
  const sx = (u: number) => ox + 40 + (u - minU) * scale;
  const sy = (v: number) => oy + h - 40 - (v - minV) * scale;
  const rects = instances.map((inst, idx) => {
    const b = boxes[inst.instanceId];
    const x1 = sx(b.min[axU]), y1 = sy(b.max[axV]);
    const rw = Math.max((b.max[axU] - b.min[axU]) * scale, 2), rh = Math.max((b.max[axV] - b.min[axV]) * scale, 2);
    const fill = idx % 2 === 0 ? '#e8f1fb' : '#edf7ed';
    return `<rect x="${x1.toFixed(1)}" y="${y1.toFixed(1)}" width="${rw.toFixed(1)}" height="${rh.toFixed(1)}" fill="${fill}" stroke="#1b3a5c" stroke-width="1.5"/><text x="${(x1 + rw / 2).toFixed(1)}" y="${(y1 + rh / 2 + 4).toFixed(1)}" text-anchor="middle" font-size="11" fill="#111">${escXml(inst.instanceId)} (r${inst.partRevision})</text>`;
  }).join('');
  const dimU = `${round3(maxU - minU).toFixed(1)} ±${tol.toFixed(2)} mm`;
  const dimV = `${round3(maxV - minV).toFixed(1)} ±${tol.toFixed(2)} mm`;
  return `<g><rect x="${ox}" y="${oy}" width="${w}" height="${h}" fill="#fff" stroke="#888" stroke-width="1"/><text x="${ox + 10}" y="${oy + 18}" font-size="12" font-weight="bold" fill="#111">${escXml(title)}</text>${rects}<text x="${ox + w / 2}" y="${oy + h - 10}" text-anchor="middle" font-size="11" font-family="monospace" fill="#111">${escXml(dimU)}</text><text x="${ox + 10}" y="${oy + h / 2}" font-size="11" font-family="monospace" fill="#111">${escXml(dimV)}</text></g>`;
}

/** @description Render a revision-tied dimensioned & toleranced engineering drawing SVG (CAD-09). */
export function renderAssemblyDrawingSvg(model: ModelRow, assembly: StoredAssembly, evaluation: AssemblyEvaluation): string {
  const tol = assembly.tolerance.linearTolMm;
  const front = drawOrthoView('FRONT VIEW (X-Z)', 20, 20, 480, 310, assembly.instances, evaluation.boxes, 0, 2, tol);
  const top = drawOrthoView('TOP VIEW (X-Y)', 520, 20, 480, 310, assembly.instances, evaluation.boxes, 0, 1, tol);
  const side = drawOrthoView('RIGHT VIEW (Y-Z)', 20, 350, 480, 240, assembly.instances, evaluation.boxes, 1, 2, tol);
  const bomRows = evaluation.bom.map((r, i) => `<text x="530" y="${392 + i * 18}" font-size="11" font-family="monospace" fill="#111">${i + 1}. ${escXml(r.label.slice(0, 26))} | r${r.partRevision} | x${r.qty} | ${r.totalMassG} g</text>`).join('');
  const conRows = evaluation.constraints.map((c, i) => `<text x="530" y="${505 + i * 16}" font-size="10.5" font-family="monospace" fill="${c.satisfied ? '#146c36' : '#b42318'}">${escXml(c.constraintId)} [${c.satisfied ? 'PASS' : 'FAIL'}] ${escXml(c.targetLabel)} (${c.measuredMm} mm)</text>`).join('');
  const titleBlock = [
    `<rect x="20" y="610" width="980" height="110" fill="#f8fafc" stroke="#1b3a5c" stroke-width="1.5"/>`,
    `<text x="34" y="636" font-size="15" font-weight="bold" fill="#111">${escXml(assembly.title || model.title)} — CAD Studio Assembly Drawing</text>`,
    `<text x="34" y="658" font-size="11" font-family="monospace" fill="#222">Model: ${escXml(model.model_id)} | Rev: r${model.revision} | Assembly Hash: ${evaluation.assemblyRevisionHash} | Units: mm | Third-Angle Projection</text>`,
    `<text x="34" y="678" font-size="11" font-family="monospace" fill="#222">General Tolerance: ${escXml(assembly.tolerance.note)} | Overall: ${evaluation.boundsMm.x.toFixed(1)} x ${evaluation.boundsMm.y.toFixed(1)} x ${evaluation.boundsMm.z.toFixed(1)} mm | Total Mass: ${evaluation.totals.totalMassG} g</text>`,
    `<text x="34" y="698" font-size="11" font-family="monospace" fill="${evaluation.readyToRelease ? '#146c36' : '#b42318'}">Status: ${evaluation.readyToRelease ? 'CONSTRAINTS SATISFIED — READY FOR RELEASE' : 'REVIEW REQUIRED — ' + escXml(evaluation.reasons[0] || 'Check constraints')}</text>`,
  ].join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1020" height="740" viewBox="0 0 1020 740"><rect width="1020" height="740" fill="#ffffff"/>${front}${top}${side}<rect x="520" y="350" width="480" height="240" fill="#fff" stroke="#888"/><text x="530" y="370" font-size="12" font-weight="bold" fill="#111">ASSEMBLY BOM (${evaluation.totals.totalQty} pcs, ${evaluation.totals.totalMassG} g)</text>${bomRows}<text x="530" y="485" font-size="12" font-weight="bold" fill="#111">ASSEMBLY CONSTRAINTS</text>${conRows}${titleBlock}</svg>`;
}

export function defaultAssemblyForModel(model: ModelRow): StoredAssembly {
  const saved = (model.settings as Record<string, unknown> | undefined)?.assembly as Partial<StoredAssembly> | undefined;
  if (saved && Array.isArray(saved.instances)) {
    return {
      title: String(saved.title || model.title),
      tolerance: parseToleranceSpec(saved.tolerance),
      instances: saved.instances,
      constraints: Array.isArray(saved.constraints) ? saved.constraints : [],
      releases: Array.isArray(saved.releases) ? saved.releases : [],
    };
  }
  const ext = (model.report?.extentsMm as { size?: number[] } | undefined)?.size;
  const extentsMm = Array.isArray(ext) && ext.length === 3 ? { x: round3(ext[0]), y: round3(ext[1]), z: round3(ext[2]) } : { x: 60, y: 40, z: 30 };
  const massG = typeof model.report?.massG === 'number' && Number.isFinite(model.report.massG) ? round3(model.report.massG) : 25;
  return {
    title: `${model.title} Assembly`,
    tolerance: TOLERANCE_PRESETS['iso2768-m'],
    instances: [{
      instanceId: 'part-1', partModelId: model.model_id, partRevision: Math.max(model.revision, 1),
      label: model.title, qty: 1,
      transformMm: { tx: 0, ty: 0, tz: 0, rxDeg: 0, ryDeg: 0, rzDeg: 0 }, extentsMm, massG,
    }],
    constraints: [],
    releases: [],
  };
}

export interface AssemblyRouteDeps {
  pool: QueryablePool;
  dataRoot: string;
  callerSub: (req: Request) => string | null;
}

function refuseAsm(res: Response, error: unknown): boolean {
  if (error instanceof ContractError) { res.status(400).json({ error: 'invalid_input', field: error.field, message: error.message }); return true; }
  if (error instanceof RangeError) { res.status(400).json({ error: 'invalid_id', message: error.message }); return true; }
  return false;
}

async function resolveOwnerInstances(pool: QueryablePool, sub: string, rawList: unknown): Promise<AssemblyInstance[]> {
  if (!Array.isArray(rawList) || rawList.length < 1 || rawList.length > 32) {
    throw new ContractError('instances must contain between 1 and 32 part instances', 'instances');
  }
  const seen = new Set<string>();
  const out: AssemblyInstance[] = [];
  for (let i = 0; i < rawList.length; i += 1) {
    const item = rawList[i] as Record<string, unknown>;
    if (!item || typeof item !== 'object') throw new ContractError(`instances[${i}] must be an object`, `instances[${i}]`);
    const instanceId = String(item.instanceId ?? `part-${i + 1}`).trim();
    if (!ID_RE.test(instanceId) || seen.has(instanceId)) throw new ContractError(`Invalid or duplicate instanceId: ${instanceId}`, `instances[${i}].instanceId`);
    seen.add(instanceId);
    const partModelId = requireUuid(String(item.partModelId ?? ''));
    const owned = await getModel(pool, sub, partModelId);
    if (!owned) throw Object.assign(new Error(`Referenced part ${partModelId} not found`), { status: 404, code: 'part_model_not_found' });
    const reqRev = item.partRevision === undefined ? Math.max(owned.revision, 1) : Number(item.partRevision);
    if (!Number.isInteger(reqRev) || reqRev < 1 || (owned.revision > 0 && reqRev > owned.revision)) {
      throw new ContractError(`partRevision ${reqRev} is unavailable for ${owned.title}`, `instances[${i}].partRevision`);
    }
    const qty = item.qty === undefined ? 1 : Number(item.qty);
    if (!Number.isInteger(qty) || qty < 1 || qty > 100) throw new ContractError('qty must be 1..100', `instances[${i}].qty`);
    const size = (owned.report?.extentsMm as { size?: number[] } | undefined)?.size;
    const extentsMm = Array.isArray(size) && size.length === 3
      ? { x: round3(size[0]), y: round3(size[1]), z: round3(size[2]) }
      : { x: Number((owned.base as { sizeX?: number }).sizeX || 60), y: Number((owned.base as { sizeY?: number }).sizeY || 40), z: Number((owned.base as { sizeZ?: number }).sizeZ || 30) };
    const massG = typeof owned.report?.massG === 'number' && Number.isFinite(owned.report.massG) ? round3(owned.report.massG) : 25;
    out.push(Object.freeze({
      instanceId, partModelId, partRevision: reqRev,
      label: String(item.label ?? owned.title).trim().slice(0, 120) || owned.title,
      qty, transformMm: parseTransform(item.transformMm, `instances[${i}].transformMm`), extentsMm, massG,
    }));
  }
  return out;
}

async function loadOwned(deps: AssemblyRouteDeps, req: Request, res: Response): Promise<{ sub: string; model: ModelRow } | null> {
  const sub = deps.callerSub(req);
  if (!sub) { res.status(401).json({ error: 'not_authenticated' }); return null; }
  try {
    const model = await getModel(deps.pool, sub, requireUuid(String(req.params.modelId ?? '')));
    if (!model) { res.status(404).json({ error: 'model_not_found' }); return null; }
    return { sub, model };
  } catch (error) {
    if (!refuseAsm(res, error)) res.status(500).json({ error: 'load_failed' });
    return null;
  }
}

async function handleSaveAssembly(deps: AssemblyRouteDeps, req: Request, res: Response): Promise<void> {
  const ctx = await loadOwned(deps, req, res);
  if (!ctx) return;
  const body = (req.body ?? {}) as Record<string, unknown>;
  try {
    const existing = defaultAssemblyForModel(ctx.model);
    const instances = await resolveOwnerInstances(deps.pool, ctx.sub, body.instances);
    const idSet = new Set(instances.map((x) => x.instanceId));
    const rawConstraints = body.constraints === undefined ? [] : body.constraints;
    if (!Array.isArray(rawConstraints) || rawConstraints.length > 64) throw new ContractError('constraints must be an array of at most 64 items', 'constraints');
    const constraints = rawConstraints.map((c, idx) => parseConstraint(c, idx, idSet));
    const tolerance = parseToleranceSpec(body.tolerance);
    const title = String(body.title ?? existing.title).replace(/\s+/g, ' ').trim().slice(0, 160) || existing.title;
    const assembly: StoredAssembly = { title, tolerance, instances, constraints, releases: existing.releases };
    const updated = (await updateModel(deps.pool, ctx.sub, ctx.model.model_id, { settings: { ...ctx.model.settings, assembly } })) ?? ctx.model;
    const evaluation = evaluateAssembly(assembly);
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ assembly, evaluation, modelRevision: updated.revision, drawingUrl: `/api/cad-studio/models/${encodeURIComponent(updated.model_id)}/assembly/drawing.svg` });
  } catch (error) {
    const statusErr = error as { status?: number; code?: string };
    if (statusErr.status === 404) { res.status(404).json({ error: statusErr.code || 'part_model_not_found', message: (error as Error).message }); return; }
    if (!refuseAsm(res, error)) res.status(500).json({ error: 'assembly_save_failed' });
  }
}

async function handleReleaseAssembly(deps: AssemblyRouteDeps, req: Request, res: Response): Promise<void> {
  const ctx = await loadOwned(deps, req, res);
  if (!ctx) return;
  const body = (req.body ?? {}) as Record<string, unknown>;
  if (body.confirm !== true) {
    res.status(428).json({ error: 'confirmation_required', message: 'Releasing an assembly drawing export requires confirm: true.' });
    return;
  }
  const assembly = defaultAssemblyForModel(ctx.model);
  const evaluation = evaluateAssembly(assembly);
  if (!evaluation.readyToRelease) {
    res.status(409).json({ error: 'assembly_not_ready', reasons: evaluation.reasons, evaluation, message: evaluation.reasons[0] || 'Assembly is not ready for release.' });
    return;
  }
  const svg = renderAssemblyDrawingSvg(ctx.model, assembly, evaluation);
  const drawingSha256 = createHash('sha256').update(svg, 'utf8').digest('hex');
  const releaseTag = `rel-${evaluation.assemblyRevisionHash.slice(0, 8)}-${assembly.releases.length + 1}`;
  const outDir = path.join(modelDir(deps.dataRoot, ctx.sub, ctx.model.model_id), 'assemblies');
  fs.mkdirSync(outDir, { recursive: true, mode: 0o700 });
  const drawingFile = `${releaseTag}.svg`;
  fs.writeFileSync(path.join(outDir, drawingFile), svg, { encoding: 'utf8', mode: 0o600 });
  const record: AssemblyReleaseRecord = {
    releaseTag, assemblyRevisionHash: evaluation.assemblyRevisionHash, releasedAt: new Date().toISOString(),
    drawingFile, drawingSha256, instanceCount: assembly.instances.length, constraintCount: assembly.constraints.length,
    tolerance: assembly.tolerance,
    partRevisions: assembly.instances.map((inst) => ({ partModelId: inst.partModelId, partRevision: inst.partRevision, label: inst.label })),
  };
  const nextAssembly: StoredAssembly = { ...assembly, releases: [...assembly.releases.slice(-19), record] };
  await updateModel(deps.pool, ctx.sub, ctx.model.model_id, { settings: { ...ctx.model.settings, assembly: nextAssembly } });
  res.status(201).json({ release: record, evaluation, drawingUrl: `/api/cad-studio/models/${encodeURIComponent(ctx.model.model_id)}/assembly/drawing.svg?download=1` });
}

/** @description Mount CAD-09 assemblies, constraints, dimensioned drawing SVG, and release routes under /api/cad-studio. */
export function createAssemblyRoutes(deps: AssemblyRouteDeps): Router {
  const router = Router();
  router.get('/models/:modelId/assembly', async (req, res) => {
    const ctx = await loadOwned(deps, req, res);
    if (!ctx) return;
    const assembly = defaultAssemblyForModel(ctx.model);
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ assembly, evaluation: evaluateAssembly(assembly), drawingUrl: `/api/cad-studio/models/${encodeURIComponent(ctx.model.model_id)}/assembly/drawing.svg` });
  });
  router.put('/models/:modelId/assembly', (req, res) => { void handleSaveAssembly(deps, req, res); });
  router.get('/models/:modelId/assembly/drawing.svg', async (req, res) => {
    const ctx = await loadOwned(deps, req, res);
    if (!ctx) return;
    const assembly = defaultAssemblyForModel(ctx.model);
    const evaluation = evaluateAssembly(assembly);
    const svg = renderAssemblyDrawingSvg(ctx.model, assembly, evaluation);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Oshal-Assembly-Hash', evaluation.assemblyRevisionHash);
    res.setHeader('X-Oshal-Revision', String(ctx.model.revision));
    if (req.query.download !== undefined) {
      res.setHeader('Content-Disposition', `attachment; filename="assembly-r${ctx.model.revision}-${evaluation.assemblyRevisionHash.slice(0, 8)}.svg"`);
    }
    res.type('image/svg+xml').send(svg);
  });
  router.post('/models/:modelId/assembly/release', (req, res) => { void handleReleaseAssembly(deps, req, res); });
  return router;
}
