
import { Router, type Request, type Response } from 'express';
import type { AeroEngineAdapter } from './engine-adapter';

export const BUILD_CERT_SCHEMA = 'aero-lab.build-certification/1' as const;
export const BUILD_CERT_CLASSES = ['pressure', 'material', 'purity', 'mass'] as const;
export type BuildCertClass = (typeof BUILD_CERT_CLASSES)[number];

/** Exact constants pinned against engine/build_certification.py, buoyancy.py, and hull.py. */
export const LEDGER_FILM = 'lldpe_38um' as const;
export const LEDGER_FILM_AREAL_DENSITY_KG_M2 = 0.035;
export const LEDGER_FILM_HE_PERMEABILITY_25C = 1.46e-15;
export const HYBRID_PEAK_SUPERPRESSURE_PA = 12345.0;
export const VENT_SETPOINT_PA = 200.0;
export const HELIUM_PURITY_MIN_FRAC = 0.99995;
export const FILM_AREAL_DENSITY_BAND_FRAC = 0.10;
export const FILM_PERMEABILITY_ALLOWANCE_FRAC = 0.20;
export const MASS_TOTAL_BAND_FRAC = 0.02;
export const MASS_LINE_BAND_FRAC = 0.10;
export const MASS_LINE_FLOOR_G = 5.0;
export const VENTED_RELIEFS: readonly string[] = ['vented_ballonet', 'vent_valve'];
export const SUPERPRESSURE_RELIEFS: readonly string[] = ['superpressure_structure'];

export interface BuildCertMismatch {
  class: BuildCertClass;
  code: string;
  [detail: string]: unknown;
}

export interface BuildCertRequirement {
  class: BuildCertClass;
  applies: boolean;
  requires: Record<string, unknown>;
}

export interface BuildCertVerdict {
  schema: typeof BUILD_CERT_SCHEMA;
  certified: boolean;
  status: 'certified' | 'not certified';
  mismatches: BuildCertMismatch[];
  classes: Record<BuildCertClass, 'not-applicable' | 'missing' | 'mismatch' | 'reconciled'>;
}

export interface CertificationRouteDeps {
  adapter: Pick<AeroEngineAdapter, 'request'>;
  engineErrorTo: (res: Response, err: unknown, op: string) => void;
}

function asObj(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

function finiteNum(v: unknown): number | null {
  if (typeof v === 'boolean' || typeof v !== 'number') return null;
  return Number.isFinite(v) ? v : null;
}

function isHybridSnapshot(snapshot: Record<string, unknown>): boolean {
  const vector = asObj(snapshot.design_vector);
  const evaluation = asObj(snapshot.evaluation);
  return Boolean(evaluation.hybrid) || Number(vector.buoyancy_fraction ?? 0) > 0;
}

function extractLedger(snapshot: Record<string, unknown>): { lines: Array<{ label: string; mass_g: number }>; totalG: number } {
  const build = asObj(asObj(snapshot.evaluation).build);
  const rows = build.massBreakdown;
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new Error('snapshot has no evaluation.build.massBreakdown ledger');
  }
  const lines = rows.map((raw) => {
    const r = asObj(raw);
    const kg = Number(r.kg);
    if (!Number.isFinite(kg) || kg < 0) throw new Error('massBreakdown rows require finite non-negative kg');
    return { label: String(r.label ?? ''), mass_g: kg * 1000.0 };
  });
  const totalKg = Number(build.massAllUpKg);
  if (!Number.isFinite(totalKg) || totalKg <= 0) throw new Error('snapshot requires positive evaluation.build.massAllUpKg');
  return { lines, totalG: totalKg * 1000.0 };
}

/** @description Requirements each evidence class needs for a given exported snapshot. */
export function buildRequirements(rawSnapshot: unknown): BuildCertRequirement[] {
  const snapshot = asObj(rawSnapshot);
  const hybrid = isHybridSnapshot(snapshot);
  const { lines, totalG } = extractLedger(snapshot);
  return [
    {
      class: 'pressure',
      applies: hybrid,
      requires: {
        relief: [...VENTED_RELIEFS, ...SUPERPRESSURE_RELIEFS].sort(),
        vented_setpoint_max_Pa: VENT_SETPOINT_PA,
        superpressure_rating_min_Pa: HYBRID_PEAK_SUPERPRESSURE_PA,
      },
    },
    {
      class: 'material',
      applies: hybrid,
      requires: {
        film: LEDGER_FILM,
        areal_density_kg_m2: LEDGER_FILM_AREAL_DENSITY_KG_M2,
        areal_density_band_frac: FILM_AREAL_DENSITY_BAND_FRAC,
        he_permeability_25C_max_mol_m_s_Pa: LEDGER_FILM_HE_PERMEABILITY_25C * (1.0 + FILM_PERMEABILITY_ALLOWANCE_FRAC),
      },
    },
    {
      class: 'purity',
      applies: hybrid,
      requires: { helium_purity_min_frac: HELIUM_PURITY_MIN_FRAC },
    },
    {
      class: 'mass',
      applies: true,
      requires: {
        ledger: lines,
        total_g: totalG,
        total_band_frac: MASS_TOTAL_BAND_FRAC,
        line_band_frac: MASS_LINE_BAND_FRAC,
        line_floor_g: MASS_LINE_FLOOR_G,
      },
    },
  ];
}

function checkPressure(req: BuildCertRequirement, ev: Record<string, unknown>): BuildCertMismatch[] {
  const relief = typeof ev.relief === 'string' ? ev.relief : null;
  if (relief && VENTED_RELIEFS.includes(relief)) {
    const setpoint = finiteNum(ev.relief_setpoint_Pa);
    const limit = Number(req.requires.vented_setpoint_max_Pa);
    return setpoint === null || setpoint > limit
      ? [{ class: 'pressure', code: 'relief_setpoint_above_film_limit', measured_Pa: setpoint, limit_Pa: limit }]
      : [];
  }
  if (relief && SUPERPRESSURE_RELIEFS.includes(relief)) {
    const rating = finiteNum(ev.rated_superpressure_Pa);
    const need = Number(req.requires.superpressure_rating_min_Pa);
    return rating === null || rating < need
      ? [{ class: 'pressure', code: 'superpressure_rating_below_peak', measured_Pa: rating, required_Pa: need }]
      : [];
  }
  return [{ class: 'pressure', code: 'relief_missing', relief }];
}

function checkMaterial(req: BuildCertRequirement, ev: Record<string, unknown>): BuildCertMismatch[] {
  const need = req.requires;
  if (ev.film !== need.film) {
    return [{ class: 'material', code: 'film_mismatch', measured: ev.film ?? null, required: need.film }];
  }
  const out: BuildCertMismatch[] = [];
  const density = finiteNum(ev.areal_density_kg_m2);
  const nominal = Number(need.areal_density_kg_m2);
  const bandFrac = Number(need.areal_density_band_frac);
  if (density === null || Math.abs(density - nominal) > bandFrac * nominal) {
    out.push({ class: 'material', code: 'film_areal_density_out_of_band', measured_kg_m2: density, ledger_kg_m2: nominal, band_frac: bandFrac });
  }
  const perm = finiteNum(ev.he_permeability_25C_mol_m_s_Pa);
  const ceiling = Number(need.he_permeability_25C_max_mol_m_s_Pa);
  if (perm === null || perm > ceiling) {
    out.push({ class: 'material', code: 'film_permeability_above_ledger', measured: perm, ceiling });
  }
  return out;
}

function checkPurity(req: BuildCertRequirement, ev: Record<string, unknown>): BuildCertMismatch[] {
  const purity = finiteNum(ev.helium_purity_frac);
  const need = Number(req.requires.helium_purity_min_frac);
  if (purity === null || purity < need) {
    return [{ class: 'purity', code: 'helium_purity_below_minimum', measured_frac: purity, required_frac: need }];
  }
  return [];
}

function checkMass(req: BuildCertRequirement, ev: Record<string, unknown>): BuildCertMismatch[] {
  const need = req.requires;
  const ledger = need.ledger as Array<{ label: string; mass_g: number }>;
  const rawWeighed = Array.isArray(ev.weighed) ? ev.weighed : [];
  const weighed = new Map<string, number>();
  let total = 0;
  for (const row of rawWeighed) {
    const r = asObj(row);
    const grams = finiteNum(r.mass_g);
    if (grams !== null) {
      weighed.set(String(r.label ?? ''), grams);
      total += grams;
    }
  }
  const out: BuildCertMismatch[] = [];
  for (const line of ledger) {
    const got = weighed.get(line.label);
    if (got === undefined) {
      out.push({ class: 'mass', code: 'mass_line_unweighed', label: line.label });
      continue;
    }
    weighed.delete(line.label);
    const band = Math.max(Number(need.line_floor_g), Number(need.line_band_frac) * line.mass_g);
    if (Math.abs(got - line.mass_g) > band) {
      out.push({ class: 'mass', code: 'mass_line_out_of_band', label: line.label, weighed_g: got, ledger_g: line.mass_g, band_g: band });
    }
  }
  for (const [label, grams] of [...weighed.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    out.push({ class: 'mass', code: 'mass_item_not_in_ledger', label, weighed_g: grams });
  }
  const ledgerTotal = Number(need.total_g);
  const totalBand = Number(need.total_band_frac) * ledgerTotal;
  if (Math.abs(total - ledgerTotal) > totalBand) {
    out.push({ class: 'mass', code: 'mass_total_out_of_band', weighed_g: total, ledger_g: ledgerTotal, delta_g: total - ledgerTotal, band_g: totalBand });
  }
  return out;
}

const CHECKERS: Record<BuildCertClass, (req: BuildCertRequirement, ev: Record<string, unknown>) => BuildCertMismatch[]> = {
  pressure: checkPressure,
  material: checkMaterial,
  purity: checkPurity,
  mass: checkMass,
};

/** @description Pure physical build-certification reconciliation matching engine/build_certification.py. */
export function reconcileBuildEvidence(snapshot: unknown, rawEvidence: unknown): BuildCertVerdict {
  const evidence = asObj(rawEvidence);
  const mismatches: BuildCertMismatch[] = [];
  const classes = {} as BuildCertVerdict['classes'];
  for (const req of buildRequirements(snapshot)) {
    if (!req.applies) { classes[req.class] = 'not-applicable'; continue; }
    const ev = evidence[req.class];
    if (!ev || typeof ev !== 'object' || Array.isArray(ev)) {
      mismatches.push({ class: req.class, code: 'evidence_missing' });
      classes[req.class] = 'missing';
      continue;
    }
    const found = CHECKERS[req.class](req, ev as Record<string, unknown>);
    mismatches.push(...found);
    classes[req.class] = found.length ? 'mismatch' : 'reconciled';
  }
  const certified = mismatches.length === 0;
  return { schema: BUILD_CERT_SCHEMA, certified, status: certified ? 'certified' : 'not certified', mismatches, classes };
}

/** @description Public build-certification specification & reference thresholds (no fabricated evidence). */
export function describeBuildCertificationSpec() {
  return {
    schema: BUILD_CERT_SCHEMA,
    classes: BUILD_CERT_CLASSES,
    rule: 'No build is certified until its pressure, material, purity and mass evidence reconciles to the exported design.',
    thresholds: {
      ledgerFilm: LEDGER_FILM,
      filmArealDensityKgM2: LEDGER_FILM_AREAL_DENSITY_KG_M2,
      filmArealDensityBandFrac: FILM_AREAL_DENSITY_BAND_FRAC,
      filmPermeability25CMaxMolMSPa: LEDGER_FILM_HE_PERMEABILITY_25C * (1.0 + FILM_PERMEABILITY_ALLOWANCE_FRAC),
      ventedReliefs: VENTED_RELIEFS,
      superpressureReliefs: SUPERPRESSURE_RELIEFS,
      ventedSetpointMaxPa: VENT_SETPOINT_PA,
      superpressureRatingMinPa: HYBRID_PEAK_SUPERPRESSURE_PA,
      heliumPurityMinFrac: HELIUM_PURITY_MIN_FRAC,
      massTotalBandFrac: MASS_TOTAL_BAND_FRAC,
      massLineBandFrac: MASS_LINE_BAND_FRAC,
      massLineFloorG: MASS_LINE_FLOOR_G,
    },
  };
}

/** @description Register POST /certify and build-certification routes directly on a router. */
export function mountCertificationRoutes(router: Router, deps: CertificationRouteDeps): Router {
  router.post('/certify', (_req: Request, res: Response) => {
    void (async () => {
      try {
        const result = await deps.adapter.request('certify', {});
        res.json(result);
      } catch (err) {
        deps.engineErrorTo(res, err, 'certify');
      }
    })();
  });
  router.get('/build-certification/spec', (_req: Request, res: Response) => {
    res.json(describeBuildCertificationSpec());
  });
  router.post('/build-certification/reconcile', (req: Request, res: Response) => {
    const body = asObj(req.body);
    try {
      const requirements = buildRequirements(body.snapshot);
      const verdict = reconcileBuildEvidence(body.snapshot, body.evidence);
      res.json({ ...verdict, requirements });
    } catch (err) {
      res.status(400).json({ error: 'invalid_snapshot', message: err instanceof Error ? err.message : 'Invalid build snapshot.' });
    }
  });
  return router;
}

/** @description Standalone Express Router for POST /certify and build-certification routes. */
export function createCertificationRoutes(deps: CertificationRouteDeps): Router {
  return mountCertificationRoutes(Router(), deps);
}
