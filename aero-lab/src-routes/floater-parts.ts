
import fs from 'node:fs';
import path from 'node:path';
import { listEnvelopes } from './force-model-envelopes';
import { designVectorFingerprint, type ReferenceDesign } from './floater-record';

/** The portable-object schema id every emitting lab declares identically (D8). */
export const PORTABLE_OBJECT_SCHEMA = 'oshal.portable-object/1';

/** The top-level keys of a portable object, in order: the five D8 blocks after the schema, and nothing more. */
export const PORTABLE_OBJECT_KEYS = ['schema', 'identity', 'geometry', 'massProperties', 'attachmentFrame', 'forceModel'] as const;

/** CAD Studio's world frame, word for word as its contract publishes it (cad-studio/src-routes/feature-contract.ts `worldFrame`). */
export const CAD_STUDIO_WORLD_FRAME = 'right-handed, Z up, millimetres; the footprint is centred on X = Y = 0, the part rests on Z = 0, the front faces −Y';

export type Vec3 = [number, number, number];
export type Mat3 = [Vec3, Vec3, Vec3];
export interface Provenance { source: 'published' | 'measured' | 'computed' | 'estimate' | 'reconstructed' | 'assumed' | 'unknown'; basis: string }
export interface AttachmentPoint { name: string; positionMm: Vec3; axis: Vec3 | null; why: string }
export type CadBaseProgram =
  | { kind: 'box'; sizeX: number; sizeY: number; sizeZ: number }
  | { kind: 'cylinder'; diameter: number; height: number };
export interface CadFeatureProgram { id: string; type: 'hole' | 'shell' | 'fillet' | 'chamfer'; params: Record<string, unknown>; label?: string }
export interface CadProgram { base: CadBaseProgram; features: CadFeatureProgram[] }

export interface PortableObject {
  schema: typeof PORTABLE_OBJECT_SCHEMA;
  identity: {
    lab: 'aero-lab'; kind: 'solar-dynastat'; partId: string; name: string;
    engine: { id: string; version: string };
    designVectorFingerprint: string;
    provenance: Provenance;
  };
  geometry: { form: 'cad-program'; units: 'mm'; program: CadProgram };
  massProperties: {
    mass: { valueKg: number | null; provenance: Provenance };
    centreOfMass: { valueMm: Vec3 | null; provenance: Provenance };
    inertia: { aboutCentreOfMassKgMm2: Mat3 | null; provenance: Provenance };
  };
  attachmentFrame: {
    convention: string; origin: string;
    axes: { x: string; y: string; z: string };
    points: AttachmentPoint[];
  };
  forceModel: { id: string; label: string; requires: string[]; validIn: string[]; declared: boolean } | null;
}

export interface PrintedPart {
  id: string;
  name: string;
  make: 'printed';
  qty: number;
  material: string;
  densityGcm3: number;
  printNotes: string;
  unitMassG: number;
  totalMassG: number;
  fabricationFile: string;
  geometry: { form: 'cad-program'; units: 'mm'; program: CadProgram };
  portableObject: PortableObject;
}

export interface BoughtPart {
  id: string;
  item: string;
  name: string;
  make: 'bought';
  qty: number;
  unitPriceUsd: number;
  totalPriceUsd: number;
  massG: number;
  source: string;
  honestyNote: string;
  alternative: boolean;
}

export interface FloaterPartsModel {
  schema: typeof PORTABLE_OBJECT_SCHEMA;
  engine: { id: string; version: string };
  vectorFingerprint: string;
  printed: PrintedPart[];
  bought: BoughtPart[];
  totals: {
    printedPartsCount: number;
    printedMassG: number;
    boughtBaselineCount: number;
    boughtAlternativesCount: number;
    boughtBaselineMassG: number;
    boughtCoreUsd: number;
    boughtHeliumBuildUsd: number;
  };
  fabrication: { defaultMaterial: string; densityGcm3: number; note: string };
  notes: string[];
}

const r1 = (n: number): number => Math.round(n * 10) / 10;
const r2 = (n: number): number => Math.round(n * 100) / 100;
const r4 = (n: number): number => Math.round(n * 1e4) / 1e4;

function csvFields(line: string): string[] {
  const out: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') { field += '"'; i += 1; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { out.push(field); field = ''; }
    else field += c;
  }
  out.push(field);
  return out;
}

function slug(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'part';
}

function extractSourceHint(note: string, fallback: string): string {
  const m = /(?:verified|class:)\s*([^.;"]+)/i.exec(note);
  return m ? m[1].trim().slice(0, 120) : fallback;
}

/** @description Parse committed reference-design/BOM_v2.csv into structured bought parts (baseline vs alternatives). */
export function parseBoughtParts(csv: string): BoughtPart[] {
  const lines = csv.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const rows: BoughtPart[] = [];
  const seenIds = new Set<string>();
  for (const line of lines.slice(1)) {
    const [item = '', part = '', qtyRaw = '', priceRaw = '', massRaw = '', note = ''] = csvFields(line);
    if (!item || /^(TOTAL|HONEST)\b/i.test(item.trim())) continue;
    const qty = Number(qtyRaw);
    const unitPriceUsd = Number(priceRaw);
    const massG = Number(massRaw);
    if (!Number.isFinite(qty) || !Number.isFinite(unitPriceUsd) || !Number.isFinite(massG)) continue;
    const alternative = /^(battery pack B|HELIUM -- welding|GAS ALT)/i.test(item.trim());
    let id = slug(item);
    while (seenIds.has(id)) id += '-alt';
    seenIds.add(id);
    rows.push({
      id,
      item: item.trim(),
      name: part.trim(),
      make: 'bought',
      qty,
      unitPriceUsd: r2(unitPriceUsd),
      totalPriceUsd: r2(qty * unitPriceUsd),
      massG: r1(massG),
      source: extractSourceHint(note, part.trim()),
      honestyNote: note.trim(),
      alternative,
    });
  }
  return rows;
}

function boxInertiaKgMm2(massKg: number, lx: number, ly: number, lz: number): Mat3 {
  const k = massKg / 12;
  return [
    [r2(k * (ly * ly + lz * lz)), 0, 0],
    [0, r2(k * (lx * lx + lz * lz)), 0],
    [0, 0, r2(k * (lx * lx + ly * ly))],
  ];
}

function cylInertiaKgMm2(massKg: number, radiusMm: number, heightMm: number): Mat3 {
  const ixy = r2(massKg * (3 * radiusMm * radiusMm + heightMm * heightMm) / 12);
  const iz = r2(0.5 * massKg * radiusMm * radiusMm);
  return [[ixy, 0, 0], [0, ixy, 0], [0, 0, iz]];
}

function readChordAndSpanMm(designVector: Record<string, unknown>): { chordMm: number; spanMm: number } {
  const planform = (designVector.planform && typeof designVector.planform === 'object'
    ? designVector.planform
    : {}) as Record<string, unknown>;
  const chordM = Number(planform.chord_m);
  const spanM = Number(planform.span_m);
  return {
    chordMm: Number.isFinite(chordM) && chordM >= 0.08 && chordM <= 1.2 ? r1(chordM * 1000) : 208,
    spanMm: Number.isFinite(spanM) && spanM >= 0.8 && spanM <= 12 ? r1(spanM * 1000) : 2500,
  };
}

function forceModelEnvelope(id: string): PortableObject['forceModel'] {
  const env = listEnvelopes().find((e) => e.id === id);
  if (!env) return null;
  return { id: env.id, label: env.label, requires: [...env.requires], validIn: [...env.validIn], declared: true };
}

function makePortable(opts: {
  partId: string; name: string; version: string; fp: string; basis: string; program: CadProgram;
  massG: number; massBasis: string; comMm: Vec3; inertia: Mat3;
  origin: string; axes: { x: string; y: string; z: string }; points: AttachmentPoint[];
  forceModelId: string | null;
}): PortableObject {
  return {
    schema: PORTABLE_OBJECT_SCHEMA,
    identity: {
      lab: 'aero-lab', kind: 'solar-dynastat', partId: opts.partId, name: opts.name,
      engine: { id: 'aero-lab-parts', version: opts.version },
      designVectorFingerprint: opts.fp,
      provenance: { source: 'computed', basis: opts.basis },
    },
    geometry: { form: 'cad-program', units: 'mm', program: opts.program },
    massProperties: {
      mass: { valueKg: r4(opts.massG / 1000), provenance: { source: 'estimate', basis: opts.massBasis } },
      centreOfMass: { valueMm: opts.comMm, provenance: { source: 'computed', basis: 'geometric centroid of the CAD Studio parametric envelope' } },
      inertia: { aboutCentreOfMassKgMm2: opts.inertia, provenance: { source: 'computed', basis: 'principal rigid-body inertia tensor of the parametric bounding envelope' } },
    },
    attachmentFrame: { convention: CAD_STUDIO_WORLD_FRAME, origin: opts.origin, axes: opts.axes, points: opts.points },
    forceModel: opts.forceModelId ? forceModelEnvelope(opts.forceModelId) : null,
  };
}

function podAndMountParts(fp: string, version: string): PrintedPart[] {
  const podProg: CadProgram = {
    base: { kind: 'box', sizeX: 180, sizeY: 74, sizeZ: 54 },
    features: [
      { id: 'pod-cavity', type: 'shell', params: { thickness: 2.0, openFace: 'top' }, label: 'Hollow pod cavity' },
      { id: 'boom-bore', type: 'hole', params: { diameter: 10.4, axis: 'x', y: 0, z: 42, through: true }, label: '10 mm carbon boom bore' },
    ],
  };
  const fwProg: CadProgram = {
    base: { kind: 'cylinder', diameter: 42, height: 8 },
    features: [
      { id: 'shaft-bore', type: 'hole', params: { diameter: 10.2, axis: 'z', x: 0, y: 0, through: true }, label: 'Motor shaft clearance' },
      { id: 'bolt-1', type: 'hole', params: { diameter: 3.2, axis: 'z', x: 9.5, y: 0, through: true }, label: 'M3 mount bolt +X' },
      { id: 'bolt-2', type: 'hole', params: { diameter: 3.2, axis: 'z', x: -9.5, y: 0, through: true }, label: 'M3 mount bolt -X' },
      { id: 'bolt-3', type: 'hole', params: { diameter: 3.2, axis: 'z', x: 0, y: 8.0, through: true }, label: 'M3 mount bolt +Y' },
      { id: 'bolt-4', type: 'hole', params: { diameter: 3.2, axis: 'z', x: 0, y: -8.0, through: true }, label: 'M3 mount bolt -Y' },
    ],
  };
  return [
    {
      id: 'pod-shell', name: 'Avionics & battery pod shell', make: 'printed', qty: 1,
      material: 'PETG (1.27 g/cm³)', densityGcm3: 1.27,
      printNotes: '2 perimeters (0.8 mm wall), 15% gyroid infill, 0.20 mm layer height, flat base on Z = 0.',
      unitMassG: 34.0, totalMassG: 34.0, fabricationFile: 'vehicle_full.stl',
      geometry: { form: 'cad-program', units: 'mm', program: podProg },
      portableObject: makePortable({
        partId: 'pod-shell', name: 'Avionics & battery pod shell', version, fp,
        basis: 'Under-hull pod enclosure sized for Pack A (8x18650), Matek F405-WING, and 10 mm carbon boom from BOM.csv.',
        program: podProg, massG: 34.0, massBasis: '2 mm PETG shell volume estimate inside the 59.3 g pod+boom budget in BOM.csv',
        comMm: [0, 0, 24], inertia: boxInertiaKgMm2(0.034, 180, 74, 54),
        origin: 'bottom centre of the pod floor', axes: { x: 'fore-aft (+X nose)', y: 'port-starboard', z: 'up toward hull boom' },
        points: [{ name: 'boom-clamp', positionMm: [0, 0, 42], axis: [1, 0, 0], why: '10 mm OD carbon pod boom pass-through' }],
        forceModelId: null,
      }),
    },
    {
      id: 'motor-firewall', name: 'Outrunner motor firewall mount', make: 'printed', qty: 1,
      material: 'PETG-CF (1.30 g/cm³)', densityGcm3: 1.30,
      printNotes: '4 perimeters, 40% gyroid infill, 0.16 mm layers; heat-resistant PETG-CF or ASA for SunnySky X2212.',
      unitMassG: 11.5, totalMassG: 11.5, fabricationFile: 'vehicle_full.stl',
      geometry: { form: 'cad-program', units: 'mm', program: fwProg },
      portableObject: makePortable({
        partId: 'motor-firewall', name: 'Outrunner motor firewall mount', version, fp,
        basis: '19 mm / 16 mm cross-mount bulkhead for the 100 W outrunner on the 10 mm pod boom.',
        program: fwProg, massG: 11.5, massBasis: '42 mm x 8 mm PETG-CF bulkhead volume estimate at 40% infill',
        comMm: [0, 0, 4], inertia: cylInertiaKgMm2(0.0115, 21, 8),
        origin: 'rear face centre resting on boom collar', axes: { x: 'horizontal bolt axis', y: 'vertical bolt axis', z: 'thrust axis (+Z forward)' },
        points: [{ name: 'thrust-line', positionMm: [0, 0, 8], axis: [0, 0, 1], why: 'propeller hub thrust centreline' }],
        forceModelId: null,
      }),
    },
  ];
}

function wingStructuralParts(chordMm: number, spanMm: number, fp: string, version: string): PrintedPart[] {
  const ribLen = Math.max(120, Math.min(450, Math.round(chordMm)));
  const ribHeight = Math.max(16, Math.round(ribLen * 0.12));
  const joinerProg: CadProgram = {
    base: { kind: 'cylinder', diameter: 16, height: 90 },
    features: [{ id: 'spar-bore', type: 'hole', params: { diameter: 10.2, axis: 'z', x: 0, y: 0, through: true }, label: '10 mm main spar bore' }],
  };
  const ribProg: CadProgram = {
    base: { kind: 'box', sizeX: ribLen, sizeY: 3.2, sizeZ: ribHeight },
    features: [{ id: 'spar-pass', type: 'hole', params: { diameter: 10.3, axis: 'y', x: Math.round(-ribLen * 0.2), z: Math.round(ribHeight * 0.5), through: true }, label: '30% chord spar pass-through' }],
  };
  return [
    {
      id: 'spar-joiner-collar', name: 'Wing spar centre joiner collar', make: 'printed', qty: 1,
      material: 'PETG-CF (1.30 g/cm³)', densityGcm3: 1.30,
      printNotes: '4 perimeters, 100% infill around bore, print horizontally with support or split-sleeve for shear strength across the ' + r1(spanMm / 1000) + ' m span.',
      unitMassG: 13.8, totalMassG: 13.8, fabricationFile: 'wing.stl',
      geometry: { form: 'cad-program', units: 'mm', program: joinerProg },
      portableObject: makePortable({
        partId: 'spar-joiner-collar', name: 'Wing spar centre joiner collar', version, fp,
        basis: `Central joiner sleeve coupling two 10 mm OD carbon spar tubes for the ${r1(spanMm / 1000)} m wing span.`,
        program: joinerProg, massG: 13.8, massBasis: '16 mm OD x 10.2 mm ID x 90 mm PETG-CF sleeve estimate',
        comMm: [0, 0, 45], inertia: cylInertiaKgMm2(0.0138, 8, 90),
        origin: 'centre of left sleeve end face', axes: { x: 'chordwise', y: 'vertical', z: 'spanwise spar axis' },
        points: [{ name: 'spar-axis', positionMm: [0, 0, 45], axis: [0, 0, 1], why: '30% chord main wing spar centreline' }],
        forceModelId: null,
      }),
    },
    {
      id: 'wing-rib-jig', name: `Wing rib profile & alignment guide (${ribLen} mm chord)`, make: 'printed', qty: 12,
      material: 'LW-PLA (0.65 g/cm³)', densityGcm3: 0.65,
      printNotes: `1 perimeter (0.45 mm), 6% gyroid infill, 0.20 mm layers; scaled to chord ${ribLen} mm from designVector.planform.chord_m (ribs.dxf profile).`,
      unitMassG: r1(ribLen * 0.035), totalMassG: r1(ribLen * 0.035 * 12), fabricationFile: 'ribs.dxf',
      geometry: { form: 'cad-program', units: 'mm', program: ribProg },
      portableObject: makePortable({
        partId: 'wing-rib-jig', name: `Wing rib profile & alignment guide (${ribLen} mm chord)`, version, fp,
        basis: `Parametric rib envelope at chord ${ribLen} mm (designVector.planform.chord_m) matching ribs.dxf and airfoil_template.dxf.`,
        program: ribProg, massG: r1(ribLen * 0.035), massBasis: 'LW-PLA rib mass scaled linearly with chord inside the 738 g wing structure budget in BOM.csv',
        comMm: [0, 0, r1(ribHeight / 2)], inertia: boxInertiaKgMm2(r4(ribLen * 0.035 / 1000), ribLen, 3.2, ribHeight),
        origin: 'mid-chord bottom edge resting on Z = 0', axes: { x: 'chordwise (+X trailing edge)', y: 'spanwise thickness', z: 'profile thickness (+Z upper surface)' },
        points: [{ name: 'spar-30pct', positionMm: [Math.round(-ribLen * 0.2), 0, Math.round(ribHeight * 0.5)], axis: [0, 1, 0], why: '30% chord 10 mm main spar pass-through' }],
        forceModelId: 'aerosurface',
      }),
    },
  ];
}

/** @description Derive the Floater's printed/fabricated structural parts from the current design vector. */
export function buildPrintedParts(designVector: Record<string, unknown>, vectorFingerprint: string, version: string): PrintedPart[] {
  const { chordMm, spanMm } = readChordAndSpanMm(designVector);
  return [...podAndMountParts(vectorFingerprint, version), ...wingStructuralParts(chordMm, spanMm, vectorFingerprint, version)];
}

/** @description Build the full ADR-160 D8 Floater parts model (printed + bought) at the record's current design vector. */
export function floaterPartsModel(packageDir: string, designVector: Record<string, unknown>, packageVersion: string, ref?: ReferenceDesign): FloaterPartsModel {
  const bomV2Path = path.join(ref ? ref.dir : path.join(packageDir, 'reference-design'), 'BOM_v2.csv');
  const bought = parseBoughtParts(fs.readFileSync(bomV2Path, 'utf8'));
  const vectorFingerprint = designVectorFingerprint(designVector);
  const printed = buildPrintedParts(designVector, vectorFingerprint, packageVersion);
  const baselineBought = bought.filter((b) => !b.alternative);
  const coreBought = baselineBought.filter((b) => !/^HELIUM\b/i.test(b.item));
  return {
    schema: PORTABLE_OBJECT_SCHEMA,
    engine: { id: 'aero-lab-parts', version: packageVersion },
    vectorFingerprint,
    printed,
    bought,
    totals: {
      printedPartsCount: printed.length,
      printedMassG: r1(printed.reduce((s, p) => s + p.totalMassG, 0)),
      boughtBaselineCount: baselineBought.length,
      boughtAlternativesCount: bought.length - baselineBought.length,
      boughtBaselineMassG: r1(baselineBought.reduce((s, b) => s + b.massG, 0)),
      boughtCoreUsd: r2(coreBought.reduce((s, b) => s + b.totalPriceUsd, 0)),
      boughtHeliumBuildUsd: r2(baselineBought.reduce((s, b) => s + b.totalPriceUsd, 0)),
    },
    fabrication: {
      defaultMaterial: 'PETG / PETG-CF / LW-PLA',
      densityGcm3: 1.27,
      note: 'Printed part masses are parametric envelope estimates inside BOM.csv structural budgets; bought part masses and prices are parsed verbatim from reference-design/BOM_v2.csv.',
    },
    notes: [
      'Printed structural parts carry ADR-160 D8 portable objects (CAD Studio parametric programs + attachment frames + provenance).',
      'Bought components are parsed directly from reference-design/BOM_v2.csv; optional alternatives (Pack B, welding cylinder, H2 electrolyzer, barrier film) are flagged alternative: true and excluded from baseline totals.',
      'Recording this parts model does NOT clear the red +274.3 g as-built mass budget; parts-complete stays blocked until the vehicle is re-sized at real-parts mass and evaluated green.',
    ],
  };
}
