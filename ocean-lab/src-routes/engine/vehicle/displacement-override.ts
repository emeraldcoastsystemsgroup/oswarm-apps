
import { explorerPartsGate, type DisplacementBudget } from './displacement-budget';
import { explorerBoughtCatalog, type BoughtCatalog, type Carrier } from './explorer-parts';
import type { RunLike } from './stage';

export const CARRIER_OPTIONS: readonly Carrier[] = ['float', 'sub', 'tether'];
export const MAX_MEASURED_MASS_G = 50_000;

export interface DisplacementOverrideInput {
  measuredMassG: Record<string, number>;
  carriedBy: Record<string, Carrier>;
}

export interface MeasuredDisplacementResult {
  budget: DisplacementBudget;
  measuredAppliedCount: number;
  placedAppliedCount: number;
  remainingUnknownMassIds: string[];
  remainingUnplacedIds: string[];
  publishedCatalogUnchanged: true;
}

export class DisplacementOverrideError extends Error {
  readonly field: string;
  constructor(message: string, field: string) {
    super(message);
    this.name = 'DisplacementOverrideError';
    this.field = field;
  }
}

function asRecord(raw: unknown): Record<string, unknown> {
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
}

function validateMassEntries(rawMasses: Record<string, unknown>, byId: Map<string, BoughtCatalog['rows'][number]>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [id, val] of Object.entries(rawMasses)) {
    if (val === null || val === undefined || val === '') continue;
    const row = byId.get(id);
    if (!row) throw new DisplacementOverrideError(`unknown bought part id "${id}"`, `measuredMassG.${id}`);
    if (row.derived === 'ballast') {
      throw new DisplacementOverrideError(`"${id}" is derived by the displacement budget, not a user input`, `measuredMassG.${id}`);
    }
    const grams = Number(val);
    if (!Number.isFinite(grams) || grams <= 0 || grams > MAX_MEASURED_MASS_G) {
      throw new DisplacementOverrideError(`measuredMassG.${id} must be > 0 and <= ${MAX_MEASURED_MASS_G} g`, `measuredMassG.${id}`);
    }
    out[id] = Math.round(grams * 1000) / 1000;
  }
  return out;
}

function validateCarrierEntries(rawCarriers: Record<string, unknown>, byId: Map<string, BoughtCatalog['rows'][number]>): Record<string, Carrier> {
  const out: Record<string, Carrier> = {};
  for (const [id, val] of Object.entries(rawCarriers)) {
    if (val === null || val === undefined || val === '') continue;
    const row = byId.get(id);
    if (!row) throw new DisplacementOverrideError(`unknown bought part id "${id}"`, `carriedBy.${id}`);
    if (row.carriedBy !== null) {
      throw new DisplacementOverrideError(`"${id}" already has a published/reconstructed body placement ("${row.carriedBy}") and cannot be reassigned`, `carriedBy.${id}`);
    }
    const carrier = String(val) as Carrier;
    if (!CARRIER_OPTIONS.includes(carrier)) {
      throw new DisplacementOverrideError(`carriedBy.${id} must be one of ${CARRIER_OPTIONS.join(', ')}`, `carriedBy.${id}`);
    }
    out[id] = carrier;
  }
  return out;
}

/** @description Parse and validate user-measured bought-part masses and placements against the committed catalog. */
export function parseDisplacementOverrides(raw: unknown, baseCatalog: BoughtCatalog = explorerBoughtCatalog()): DisplacementOverrideInput {
  const body = asRecord(raw);
  const byId = new Map(baseCatalog.rows.map((r) => [r.id, r]));
  const rawMassG = asRecord(body.measuredMassG);
  const rawMassKg = asRecord(body.measuredMassKg);
  const mergedMassG: Record<string, unknown> = { ...rawMassG };
  for (const [id, kg] of Object.entries(rawMassKg)) {
    if (kg !== null && kg !== undefined && kg !== '' && mergedMassG[id] === undefined) {
      mergedMassG[id] = Number(kg) * 1000;
    }
  }
  return {
    measuredMassG: validateMassEntries(mergedMassG, byId),
    carriedBy: validateCarrierEntries(asRecord(body.carriedBy), byId),
  };
}

/** @description Clone the bought catalog and overlay validated user measurements without mutating committed fixtures. */
export function applyMeasuredBoughtOverrides(baseCatalog: BoughtCatalog, overrides: DisplacementOverrideInput) {
  let measuredAppliedCount = 0;
  let placedAppliedCount = 0;
  const rows = baseCatalog.rows.map((row) => {
    const next = { ...row };
    if (overrides.measuredMassG[row.id] !== undefined) {
      next.massG = overrides.measuredMassG[row.id];
      next.source = `${row.source} [user weighed: ${next.massG} g]`;
      measuredAppliedCount += 1;
    }
    if (overrides.carriedBy[row.id] !== undefined) {
      next.carriedBy = overrides.carriedBy[row.id];
      next.carriedByBasis = `user placed on ${next.carriedBy}`;
      placedAppliedCount += 1;
    }
    return next;
  });
  const nonBallast = rows.filter((r) => r.derived !== 'ballast');
  const remainingUnknownMassIds = nonBallast.filter((r) => r.massG === null).map((r) => r.id);
  const remainingUnplacedIds = nonBallast.filter((r) => r.carriedBy === null).map((r) => r.id);
  return {
    catalog: { ...baseCatalog, rows },
    measuredAppliedCount,
    placedAppliedCount,
    remainingUnknownMassIds,
    remainingUnplacedIds,
    publishedCatalogUnchanged: true as const,
  };
}

/** @description Evaluate the real seawater displacement budget with user-measured bought-part overrides. */
export function evaluateMeasuredDisplacement(
  designVector: unknown,
  sizedBy: RunLike | null,
  rawOverrides: unknown,
): MeasuredDisplacementResult {
  const baseCatalog = explorerBoughtCatalog();
  const parsed = parseDisplacementOverrides(rawOverrides, baseCatalog);
  const applied = applyMeasuredBoughtOverrides(baseCatalog, parsed);
  const gate = explorerPartsGate(designVector, sizedBy, applied.catalog);
  return {
    budget: gate.budget,
    measuredAppliedCount: applied.measuredAppliedCount,
    placedAppliedCount: applied.placedAppliedCount,
    remainingUnknownMassIds: applied.remainingUnknownMassIds,
    remainingUnplacedIds: applied.remainingUnplacedIds,
    publishedCatalogUnchanged: true,
  };
}
