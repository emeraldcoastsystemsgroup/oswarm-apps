// The package serves this exact module in the browser. Node receives its CommonJS export.
const { BladeStudioGL: geometry } = require('../tools/blade-studio-gl.js');

import type { Request, Response } from 'express';

const bounds = {
  tipRadiusM: [0.04, 0.4], hubFrac: [0.1, 0.45], bladeCount: [2, 7],
  rootChordM: [0.008, 0.09], tipChordM: [0.004, 0.06], rootTwistDeg: [-5, 45],
  tipTwistDeg: [-10, 25], pitchDeg: [-10, 15], rootThickness: [0.1, 0.3],
} as const;
const extensions = ['stl', 'obj', 'scad', 'dxf'] as const;
type Format = (typeof extensions)[number];
type Query = Record<string, unknown>;
type Design = Record<keyof typeof bounds, number> & { twistLaw: string; naca: string };

function bounded(value: unknown, min: number, max: number): number {
  if (typeof value !== 'string' || !value || value.length > 32 || !/^-?\d+(?:\.\d+)?$/.test(value)) {
    throw new Error('Enter a finite blade parameter.');
  }
  const number = Number(value);
  if (number < min || number > max) throw new Error('A blade parameter is outside the studio limits.');
  return number;
}

function readDesign(query: Query): Design {
  const values = Object.fromEntries(Object.entries(bounds).map(([key, [min, max]]) => [key, bounded(query[key], min, max)])) as Record<keyof typeof bounds, number>;
  const { twistLaw, naca } = query;
  if (!Number.isInteger(values.bladeCount) || typeof naca !== 'string' || !/^\d{1,4}$/.test(naca) ||
      typeof twistLaw !== 'string' || !['hyperbolic', 'linear', 'cosine'].includes(twistLaw)) {
    throw new Error('Choose a supported blade count, section and twist interpolation.');
  }
  return { ...values, twistLaw, naca };
}

function render(format: Format, design: Design, name: string, designCp: number): Buffer {
  const blade = geometry.buildBlade(design);
  if (format === 'dxf') return Buffer.from(geometry.toDxfR12(geometry.stationProfiles(blade)));
  const mesh = geometry.bladeToMesh(blade, geometry.DEFAULT_SECTION_STATIONS);
  if (format === 'stl') return Buffer.from(geometry.toStlBinary(mesh, 1000));
  if (format === 'obj') return Buffer.from(geometry.toObj(mesh, name, 1000));
  return Buffer.from(geometry.toOpenScad(mesh, { name, scale: 1000, parameters: {
    tip_radius_mm: blade.tipRadiusM * 1000, hub_radius_mm: blade.hubRadiusM * 1000,
    blade_count: blade.bladeCount, collective_pitch_deg: blade.pitchDeg,
    root_chord_mm: blade.stations[0].chordM * 1000,
    tip_chord_mm: blade.stations[blade.stations.length - 1].chordM * 1000,
    root_twist_deg: blade.stations[0].twistDeg, tip_twist_deg: blade.stations[blade.stations.length - 1].twistDeg,
    aerofoil: 'NACA ' + design.naca, design_cp: designCp,
  } }));
}

/** Use fixed station and facet counts and derive the file name entirely from the validated design. */
export function sendBladeAttachment(req: Request, res: Response): void {
  const format = req.query.format as Format;
  if (!extensions.includes(format)) {
    res.status(400).json({ error: 'Choose STL, OBJ, OpenSCAD or DXF.' });
    return;
  }
  let design: Design;
  let designCp = 0;
  try {
    design = readDesign(req.query);
    if (format === 'scad') designCp = bounded(req.query.designCp, -100, 100);
  } catch (error) {
    res.status(400).json({ error: (error as Error).message });
    return;
  }
  const name = `oshal_blade_R${Math.round(design.tipRadiusM * 1000)}mm_B${design.bladeCount}`;
  const filename = `${name}${format === 'dxf' ? '-stations' : ''}.${format}`;
  if (req.params.filename !== filename) {
    res.status(404).json({ error: 'Blade file name does not match this design.' });
    return;
  }
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req.method === 'HEAD') res.end();
  else res.send(render(format, design, name, designCp));
}

/** Validate Blade Studio CSV query parameters and construct the matching blade/flow request body. */
export function parseBladeCsvQuery(query: Query): { blade: unknown; flow: Record<string, number> } {
  const design = readDesign(query);
  const speed = bounded(query.speed, 0.05, 50);
  const lambda = bounded(query.lambda, 0.1, 50);
  const blade = geometry.buildBlade(design);
  return {
    blade,
    flow: {
      freeStreamMs: speed,
      rotationRadS: (lambda * speed) / blade.tipRadiusM,
      densityKgM3: 1025,
      kinematicViscosityM2S: 1.05e-6,
    },
  };
}
