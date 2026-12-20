
import { ContractError, validateBase, validateFeatureList, type CadBase, type CadFeature } from './feature-contract';

export type PartTemplateId = 'mounting-plate' | 'l-bracket' | 'spacer' | 'enclosure';

export interface TemplateParamSpec {
  key: string;
  label: string;
  unit: 'mm';
  defaultValue: number;
  min: number;
  max: number;
  step: number;
  doc: string;
}

export interface PartTemplateDescriptor {
  id: PartTemplateId;
  name: string;
  defaultTitle: string;
  summary: string;
  params: readonly TemplateParamSpec[];
}

export interface BuiltPartTemplate {
  templateId: PartTemplateId;
  title: string;
  base: CadBase;
  features: CadFeature[];
  params: Record<string, number>;
  summary: {
    extentsMm: [number, number, number];
    minWallMm: number;
    featureCount: number;
    notes: string[];
  };
}

const r2 = (v: number): number => Math.round(v * 100) / 100;

export const PART_TEMPLATES: readonly PartTemplateDescriptor[] = Object.freeze([
  {
    id: 'mounting-plate',
    name: 'Mounting plate',
    defaultTitle: 'Mounting plate (4 holes)',
    summary: 'Rectangular plate with four symmetric corner mounting holes and optional vertical corner fillets.',
    params: [
      { key: 'widthMm', label: 'Width', unit: 'mm', defaultValue: 80, min: 16, max: 1000, step: 1, doc: 'Plate X extent' },
      { key: 'depthMm', label: 'Depth', unit: 'mm', defaultValue: 60, min: 16, max: 1000, step: 1, doc: 'Plate Y extent' },
      { key: 'thicknessMm', label: 'Thickness', unit: 'mm', defaultValue: 6, min: 1.5, max: 200, step: 0.5, doc: 'Plate Z thickness' },
      { key: 'holeDiameterMm', label: 'Hole diameter', unit: 'mm', defaultValue: 5.5, min: 1.5, max: 100, step: 0.5, doc: 'Four through-hole diameters' },
      { key: 'edgeOffsetMm', label: 'Hole edge offset', unit: 'mm', defaultValue: 10, min: 2, max: 400, step: 0.5, doc: 'Hole center distance from outer edges' },
      { key: 'cornerRadiusMm', label: 'Corner radius', unit: 'mm', defaultValue: 4, min: 0, max: 100, step: 0.5, doc: 'Vertical corner fillet radius (0 = sharp)' },
    ],
  },
  {
    id: 'l-bracket',
    name: 'L-Bracket',
    defaultTitle: 'L-Bracket',
    summary: 'Right-angle mounting bracket with base and upright flanges, paired mounting holes, and optional gusset-edge fillet.',
    params: [
      { key: 'widthMm', label: 'Width', unit: 'mm', defaultValue: 50, min: 16, max: 1000, step: 1, doc: 'Bracket X width' },
      { key: 'baseDepthMm', label: 'Base depth', unit: 'mm', defaultValue: 45, min: 16, max: 1000, step: 1, doc: 'Base leg Y length' },
      { key: 'uprightHeightMm', label: 'Upright height', unit: 'mm', defaultValue: 45, min: 16, max: 1000, step: 1, doc: 'Upright leg total Z height' },
      { key: 'thicknessMm', label: 'Wall thickness', unit: 'mm', defaultValue: 5, min: 2, max: 100, step: 0.5, doc: 'Leg thickness' },
      { key: 'holeDiameterMm', label: 'Hole diameter', unit: 'mm', defaultValue: 5.2, min: 1.5, max: 80, step: 0.2, doc: 'Base and upright mounting holes' },
      { key: 'holeInsetMm', label: 'Hole side inset', unit: 'mm', defaultValue: 12, min: 3, max: 400, step: 0.5, doc: 'Hole center distance from left/right edges' },
      { key: 'filletRadiusMm', label: 'Edge fillet', unit: 'mm', defaultValue: 1.5, min: 0, max: 40, step: 0.5, doc: 'Parallel-X bend/edge fillet (0 = sharp)' },
    ],
  },
  {
    id: 'spacer',
    name: 'Spacer / Bushing',
    defaultTitle: 'Cylindrical spacer',
    summary: 'Concentric cylindrical standoff or bushing with through bore and optional end chamfers.',
    params: [
      { key: 'outerDiameterMm', label: 'Outer diameter', unit: 'mm', defaultValue: 20, min: 5, max: 500, step: 0.5, doc: 'Outer cylinder diameter' },
      { key: 'innerDiameterMm', label: 'Inner bore', unit: 'mm', defaultValue: 8.4, min: 1, max: 490, step: 0.2, doc: 'Concentric through-hole diameter' },
      { key: 'heightMm', label: 'Height', unit: 'mm', defaultValue: 15, min: 1.5, max: 500, step: 0.5, doc: 'Spacer Z height' },
      { key: 'chamferMm', label: 'End chamfer', unit: 'mm', defaultValue: 0.8, min: 0, max: 50, step: 0.2, doc: 'Top and bottom edge chamfer (0 = none)' },
    ],
  },
  {
    id: 'enclosure',
    name: 'Enclosure box',
    defaultTitle: 'Project enclosure',
    summary: 'Open-top electronics enclosure with exact side walls, floor thickness, optional outer corner fillet, and rear cable port.',
    params: [
      { key: 'widthMm', label: 'Width', unit: 'mm', defaultValue: 90, min: 20, max: 1000, step: 1, doc: 'Outer X width' },
      { key: 'depthMm', label: 'Depth', unit: 'mm', defaultValue: 65, min: 20, max: 1000, step: 1, doc: 'Outer Y depth' },
      { key: 'heightMm', label: 'Height', unit: 'mm', defaultValue: 35, min: 10, max: 500, step: 1, doc: 'Outer Z height' },
      { key: 'wallMm', label: 'Wall thickness', unit: 'mm', defaultValue: 3, min: 1.2, max: 50, step: 0.5, doc: 'Side wall thickness' },
      { key: 'floorMm', label: 'Floor thickness', unit: 'mm', defaultValue: 3, min: 1.2, max: 50, step: 0.5, doc: 'Bottom floor thickness' },
      { key: 'cornerRadiusMm', label: 'Corner radius', unit: 'mm', defaultValue: 3, min: 0, max: 100, step: 0.5, doc: 'Outer vertical corner fillet (0 = sharp)' },
      { key: 'cableHoleDiameterMm', label: 'Rear cable hole', unit: 'mm', defaultValue: 10, min: 0, max: 150, step: 0.5, doc: 'Rear wall pass-through hole (0 = solid walls)' },
    ],
  },
]);

export function listPartTemplates(): readonly PartTemplateDescriptor[] {
  return PART_TEMPLATES;
}

function readParams(desc: PartTemplateDescriptor, raw: unknown): Record<string, number> {
  if (raw !== undefined && (!raw || typeof raw !== 'object' || Array.isArray(raw))) {
    throw new ContractError('templateParams must be an object', 'templateParams');
  }
  const input = (raw ?? {}) as Record<string, unknown>;
  const known = new Set(desc.params.map((p) => p.key));
  for (const key of Object.keys(input)) {
    if (!known.has(key)) throw new ContractError(`unknown template parameter '${key}' for ${desc.id}`, key);
  }
  const out: Record<string, number> = {};
  for (const spec of desc.params) {
    const val = input[spec.key] === undefined ? spec.defaultValue : input[spec.key];
    if (typeof val !== 'number' || !Number.isFinite(val)) {
      throw new ContractError(`${spec.key} must be a finite number`, spec.key);
    }
    if (val < spec.min || val > spec.max) {
      throw new ContractError(`${spec.key} must be between ${spec.min} and ${spec.max} mm`, spec.key);
    }
    out[spec.key] = r2(val);
  }
  return out;
}

function buildMountingPlate(p: Record<string, number>): { base: unknown; features: unknown[]; minWallMm: number; notes: string[] } {
  const edgeWall = p.edgeOffsetMm - p.holeDiameterMm / 2;
  if (edgeWall < 1.5) {
    throw new ContractError(`edgeOffsetMm (${p.edgeOffsetMm} mm) leaves only ${r2(edgeWall)} mm around the ${p.holeDiameterMm} mm hole (minimum 1.5 mm wall)`, 'edgeOffsetMm');
  }
  const spanX = p.widthMm - 2 * p.edgeOffsetMm;
  const spanY = p.depthMm - 2 * p.edgeOffsetMm;
  if (spanX < p.holeDiameterMm + 2) {
    throw new ContractError(`edgeOffsetMm (${p.edgeOffsetMm} mm) causes X holes to collide inside widthMm (${p.widthMm} mm)`, 'edgeOffsetMm');
  }
  if (spanY < p.holeDiameterMm + 2) {
    throw new ContractError(`edgeOffsetMm (${p.edgeOffsetMm} mm) causes Y holes to collide inside depthMm (${p.depthMm} mm)`, 'edgeOffsetMm');
  }
  const maxCorner = Math.min(p.widthMm, p.depthMm) / 2 - 0.5;
  if (p.cornerRadiusMm > maxCorner) {
    throw new ContractError(`cornerRadiusMm (${p.cornerRadiusMm} mm) must be <= ${r2(maxCorner)} mm for this plate`, 'cornerRadiusMm');
  }
  const hx = r2(p.widthMm / 2 - p.edgeOffsetMm);
  const hy = r2(p.depthMm / 2 - p.edgeOffsetMm);
  const features: unknown[] = [];
  if (p.cornerRadiusMm > 0) features.push({ type: 'fillet', params: { radius: p.cornerRadiusMm, edges: 'vertical' }, label: 'Corner fillets' });
  for (const [label, x, y] of [['Hole front-left', -hx, -hy], ['Hole front-right', hx, -hy], ['Hole back-left', -hx, hy], ['Hole back-right', hx, hy]] as const) {
    features.push({ type: 'hole', params: { diameter: p.holeDiameterMm, axis: 'z', x, y, through: true }, label });
  }
  return {
    base: { kind: 'box', sizeX: p.widthMm, sizeY: p.depthMm, sizeZ: p.thicknessMm },
    features,
    minWallMm: r2(Math.min(edgeWall, p.thicknessMm)),
    notes: [`4× Ø${p.holeDiameterMm} mm through-holes on ${r2(spanX)} × ${r2(spanY)} mm pitch`],
  };
}

function buildLBracket(p: Record<string, number>): { base: unknown; features: unknown[]; minWallMm: number; notes: string[] } {
  const clearBase = p.baseDepthMm - p.thicknessMm;
  const clearUpright = p.uprightHeightMm - p.thicknessMm;
  if (clearBase < p.holeDiameterMm + 4) {
    throw new ContractError(`baseDepthMm (${p.baseDepthMm} mm) minus thicknessMm (${p.thicknessMm} mm) is too short for a ${p.holeDiameterMm} mm mounting hole`, 'baseDepthMm');
  }
  if (clearUpright < p.holeDiameterMm + 4) {
    throw new ContractError(`uprightHeightMm (${p.uprightHeightMm} mm) minus thicknessMm (${p.thicknessMm} mm) is too short for a ${p.holeDiameterMm} mm mounting hole`, 'uprightHeightMm');
  }
  const sideWall = p.holeInsetMm - p.holeDiameterMm / 2;
  if (sideWall < 1.5) {
    throw new ContractError(`holeInsetMm (${p.holeInsetMm} mm) leaves less than 1.5 mm side wall around a ${p.holeDiameterMm} mm hole`, 'holeInsetMm');
  }
  if (p.widthMm - 2 * p.holeInsetMm < p.holeDiameterMm + 2) {
    throw new ContractError(`holeInsetMm (${p.holeInsetMm} mm) causes mounting holes to collide across widthMm (${p.widthMm} mm)`, 'holeInsetMm');
  }
  if (p.filletRadiusMm > p.thicknessMm * 0.45) {
    throw new ContractError(`filletRadiusMm (${p.filletRadiusMm} mm) must be <= ${r2(p.thicknessMm * 0.45)} mm (45% of thicknessMm)`, 'filletRadiusMm');
  }
  const hx = r2(p.widthMm / 2 - p.holeInsetMm);
  const baseHoleY = r2(-p.thicknessMm / 2);
  const uprightHoleZ = r2((p.thicknessMm + p.uprightHeightMm) / 2);
  const uprightY = r2(p.baseDepthMm / 2 - p.thicknessMm / 2);
  const features: unknown[] = [
    { type: 'box-add', params: { size: [p.widthMm, p.thicknessMm, p.uprightHeightMm], center: [0, uprightY, r2(p.uprightHeightMm / 2)] }, label: 'Upright flange' },
    { type: 'hole', params: { diameter: p.holeDiameterMm, axis: 'z', x: -hx, y: baseHoleY, through: true }, label: 'Base hole left' },
    { type: 'hole', params: { diameter: p.holeDiameterMm, axis: 'z', x: hx, y: baseHoleY, through: true }, label: 'Base hole right' },
    { type: 'hole', params: { diameter: p.holeDiameterMm, axis: 'y', x: -hx, z: uprightHoleZ, through: true }, label: 'Upright hole left' },
    { type: 'hole', params: { diameter: p.holeDiameterMm, axis: 'y', x: hx, z: uprightHoleZ, through: true }, label: 'Upright hole right' },
  ];
  if (p.filletRadiusMm > 0) features.push({ type: 'fillet', params: { radius: p.filletRadiusMm, edges: 'parallel-x' }, label: 'Bend/edge fillet' });
  return {
    base: { kind: 'box', sizeX: p.widthMm, sizeY: p.baseDepthMm, sizeZ: p.thicknessMm },
    features,
    minWallMm: r2(Math.min(p.thicknessMm, sideWall, (clearBase - p.holeDiameterMm) / 2, (clearUpright - p.holeDiameterMm) / 2)),
    notes: [`${p.thicknessMm} mm flanges · 2 base + 2 upright Ø${p.holeDiameterMm} mm holes`],
  };
}

function buildSpacer(p: Record<string, number>): { base: unknown; features: unknown[]; minWallMm: number; notes: string[] } {
  const radialWall = (p.outerDiameterMm - p.innerDiameterMm) / 2;
  if (radialWall < 1.2) {
    throw new ContractError(`innerDiameterMm (${p.innerDiameterMm} mm) leaves ${r2(radialWall)} mm radial wall inside outerDiameterMm (${p.outerDiameterMm} mm); minimum wall is 1.2 mm`, 'innerDiameterMm');
  }
  const maxChamfer = Math.min(radialWall * 0.45, p.heightMm * 0.4);
  if (p.chamferMm > maxChamfer) {
    throw new ContractError(`chamferMm (${p.chamferMm} mm) must be <= ${r2(maxChamfer)} mm so chamfers clear the bore and opposing face`, 'chamferMm');
  }
  const features: unknown[] = [{ type: 'hole', params: { diameter: p.innerDiameterMm, axis: 'z', x: 0, y: 0, through: true }, label: 'Center bore' }];
  if (p.chamferMm > 0) {
    features.push({ type: 'chamfer', params: { length: p.chamferMm, edges: 'top' }, label: 'Top chamfer' });
    features.push({ type: 'chamfer', params: { length: p.chamferMm, edges: 'bottom' }, label: 'Bottom chamfer' });
  }
  return {
    base: { kind: 'cylinder', diameter: p.outerDiameterMm, height: p.heightMm },
    features,
    minWallMm: r2(radialWall),
    notes: [`OD ${p.outerDiameterMm} mm / ID ${p.innerDiameterMm} mm (${r2(radialWall)} mm radial wall)`],
  };
}

function buildEnclosure(p: Record<string, number>): { base: unknown; features: unknown[]; minWallMm: number; notes: string[] } {
  const innerX = p.widthMm - 2 * p.wallMm;
  const innerY = p.depthMm - 2 * p.wallMm;
  const innerZ = p.heightMm - p.floorMm;
  if (innerX < 8 || innerY < 8) {
    throw new ContractError(`wallMm (${p.wallMm} mm) leaves an interior smaller than 8 mm (${r2(innerX)} × ${r2(innerY)} mm)`, 'wallMm');
  }
  if (innerZ < 4) {
    throw new ContractError(`floorMm (${p.floorMm} mm) leaves less than 4 mm interior height inside heightMm (${p.heightMm} mm)`, 'floorMm');
  }
  const maxCorner = Math.min(p.widthMm, p.depthMm) * 0.25;
  if (p.cornerRadiusMm > maxCorner) {
    throw new ContractError(`cornerRadiusMm (${p.cornerRadiusMm} mm) must be <= ${r2(maxCorner)} mm`, 'cornerRadiusMm');
  }
  if (p.cableHoleDiameterMm > 0) {
    if (p.cableHoleDiameterMm < 2) throw new ContractError('cableHoleDiameterMm must be 0 or >= 2 mm', 'cableHoleDiameterMm');
    if (p.cableHoleDiameterMm > innerZ - 4 || p.cableHoleDiameterMm > innerX - 4) {
      throw new ContractError(`cableHoleDiameterMm (${p.cableHoleDiameterMm} mm) does not clear the rear wall cavity (${r2(innerX)} × ${r2(innerZ)} mm)`, 'cableHoleDiameterMm');
    }
  }
  const features: unknown[] = [];
  if (p.cornerRadiusMm > 0) features.push({ type: 'fillet', params: { radius: p.cornerRadiusMm, edges: 'vertical' }, label: 'Outer corner fillet' });
  features.push({ type: 'box-cut', params: { size: [r2(innerX), r2(innerY), r2(innerZ + 1)], center: [0, 0, r2(p.floorMm + (innerZ + 1) / 2)] }, label: 'Interior cavity' });
  if (p.cableHoleDiameterMm > 0) {
    features.push({ type: 'hole', params: { diameter: p.cableHoleDiameterMm, axis: 'y', x: 0, z: r2(p.floorMm + innerZ / 2), depth: r2(p.wallMm + 2), through: false }, label: 'Rear cable port' });
  }
  return {
    base: { kind: 'box', sizeX: p.widthMm, sizeY: p.depthMm, sizeZ: p.heightMm },
    features,
    minWallMm: r2(Math.min(p.wallMm, p.floorMm)),
    notes: [`Interior ${r2(innerX)} × ${r2(innerY)} × ${r2(innerZ)} mm · ${p.wallMm} mm walls, ${p.floorMm} mm floor`],
  };
}

/**
 * @description Validate template parameters and compile a practical CAD part into CAD Studio's bounded base + features contract.
 * @param templateId - One of mounting-plate, l-bracket, spacer, enclosure.
 * @param rawParams - Optional overrides for template parameters (mm).
 * @param rawTitle - Optional custom part title.
 * @returns Contract-validated base, features, normalized params, and geometric summary.
 */
export function buildPartTemplate(templateId: unknown, rawParams?: unknown, rawTitle?: unknown): BuiltPartTemplate {
  const desc = PART_TEMPLATES.find((t) => t.id === templateId);
  if (!desc) throw new ContractError(`templateId must be one of ${PART_TEMPLATES.map((t) => t.id).join(', ')}`, 'templateId');
  const params = readParams(desc, rawParams);
  const built = desc.id === 'mounting-plate' ? buildMountingPlate(params)
    : desc.id === 'l-bracket' ? buildLBracket(params)
    : desc.id === 'spacer' ? buildSpacer(params)
    : buildEnclosure(params);
  const base = validateBase(built.base);
  const features = validateFeatureList(built.features);
  const extentsMm: [number, number, number] = desc.id === 'spacer'
    ? [params.outerDiameterMm, params.outerDiameterMm, params.heightMm]
    : desc.id === 'l-bracket'
      ? [params.widthMm, params.baseDepthMm, params.uprightHeightMm]
      : desc.id === 'enclosure'
        ? [params.widthMm, params.depthMm, params.heightMm]
        : [params.widthMm, params.depthMm, params.thicknessMm];
  const customTitle = typeof rawTitle === 'string' ? rawTitle.replace(/\s+/g, ' ').trim().slice(0, 200) : '';
  return {
    templateId: desc.id,
    title: customTitle || desc.defaultTitle,
    base,
    features,
    params,
    summary: { extentsMm, minWallMm: built.minWallMm, featureCount: features.length, notes: built.notes },
  };
}
