
import type { Vec3 } from '../geometry/geometry-types';
import { formatFixed } from '../geometry/format-number';
import type { Axis, ViewName } from './views';
import { type DimensionSource, type KnownDimension, SCALE_DISAGREEMENT, type ViewResidual } from './silhouette-carver';

const AXES: readonly Axis[] = ['x', 'y', 'z'];

/** @description Per-axis comparison between requested/nominal dimensions and actual exported mesh bounds. */
export interface AxisReconciliation {
  /** World axis (`x` width, `y` depth, `z` height). */
  axis: Axis;
  /** Provenance of this extent (`known`, `fiducial`, `derived`, `assumed`). */
  source: DimensionSource;
  /** Exact millimetre dimension entered by the user for this axis, or null when not entered. */
  requestedMm: number | null;
  /** Nominal registration/grid extent along this axis, millimetres. */
  nominalMm: number;
  /** Actual extent of the exported STL/OBJ mesh (`max - min`), millimetres. */
  actualMeshMm: number;
  /** Signed difference (`actualMeshMm - referenceMm`) where reference is requestedMm ?? nominalMm. */
  deltaMm: number;
  /** Unsigned percentage difference relative to referenceMm. */
  deltaPct: number;
  /** True when `|deltaMm|` exceeds the axis reconciliation tolerance. */
  mismatch: boolean;
}

/** @description Per-view registration residual annotated with skew status for worst-first diagnostics (B10). */
export interface RankedViewResidual extends ViewResidual {
  /** `'skewed'` when `disagreement > SCALE_DISAGREEMENT` (10 %), otherwise `'ok'`. */
  status: 'ok' | 'skewed';
}

/** @description Complete measurement reconciliation carried on every reconstruction report and drawing. */
export interface MeasurementReconciliation {
  /** User-entered ruler dimensions per axis (null when omitted). */
  requestedMm: Record<Axis, number | null>;
  /** Nominal registration/grid extents used during carving, millimetres. */
  nominalMm: Vec3;
  /** Actual exported mesh bounds (`max - min`), millimetres. */
  actualMeshMm: Vec3;
  /** Per-axis reconciliation entries in X, Y, Z order. */
  axes: AxisReconciliation[];
  /** Per-view registration misfits ranked worst-first from joint silhouette registration. */
  viewResiduals: RankedViewResidual[];
  /** Views whose proportions disagreed past SCALE_DISAGREEMENT (10 %), ordered worst-first. */
  conflictingViews: ViewName[];
  /** View carrying the largest proportion residual when any view conflicts, else null. */
  worstView: ViewName | null;
  /** Plain-English note on joint-fit agreement, 3-view equal-loop sharing, or 4+-view skew localization. */
  loopNote: string;
  /** Base voxel-derived tolerance floor (`2 * voxelMm`), millimetres. */
  voxelToleranceMm: number;
  /** True whenever any axis disagrees past tolerance or any view has a proportion conflict. */
  requiresReview: boolean;
  /** Always false: a scan mesh is a visual-hull / capture estimate, never a manufacturing accuracy claim. */
  manufacturingAccuracyClaimed: false;
  /** Human-readable verdict explaining agreement or the exact discrepancy requiring review. */
  summary: string;
}

/** @description Inputs needed to reconcile requested/nominal dimensions against exported mesh bounds. */
export interface ReconciliationInput {
  /** Nominal registration/grid extents, millimetres. */
  sizeMm: Vec3;
  /** Exported mesh bounds, millimetres. */
  boundsMm: { min: Vec3; max: Vec3 };
  /** Provenance per axis. */
  sources: Record<Axis, DimensionSource>;
  /** Voxel edge size, millimetres. */
  voxelMm: number;
  /** Optional user-entered ruler dimensions from the photo/depth lanes. */
  knownDimensions?: KnownDimension[];
  /** Optional per-view registration residuals. */
  residuals?: ViewResidual[];
}

/** @description Round to 3 decimal places for clean deterministic JSON output. */
function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/** @description Format a 3-axis size vector as `X × Y × Z`. */
function fmtTriple(v: Vec3): string {
  return `${formatFixed(v.x, 1)} × ${formatFixed(v.y, 1)} × ${formatFixed(v.z, 1)}`;
}

/** @description Build one axis reconciliation row comparing reference extent against actual exported mesh extent. */
function reconcileAxis(
  axis: Axis,
  requestedMm: number | null,
  nominalMm: number,
  actualMeshMm: number,
  source: DimensionSource,
  voxelToleranceMm: number,
): AxisReconciliation {
  const referenceMm = requestedMm ?? nominalMm;
  const deltaMm = round3(actualMeshMm - referenceMm);
  const deltaPct = referenceMm > 0 ? round3((Math.abs(deltaMm) / referenceMm) * 100) : 0;
  const toleranceMm = Math.max(voxelToleranceMm, referenceMm * 0.03);
  return {
    axis,
    source,
    requestedMm,
    nominalMm: round3(nominalMm),
    actualMeshMm: round3(actualMeshMm),
    deltaMm,
    deltaPct,
    mismatch: Math.abs(deltaMm) > toleranceMm,
  };
}

/** @description Plain-language verdict naming exact mismatched axes and conflicting views without claiming manufacturing accuracy. */
function reconciliationSummary(
  nominalMm: Vec3,
  actualMeshMm: Vec3,
  axes: AxisReconciliation[],
  conflictingViews: ViewName[],
  requiresReview: boolean,
): string {
  if (!requiresReview) {
    return `Requested/nominal (${fmtTriple(nominalMm)} mm) and actual exported mesh (${fmtTriple(actualMeshMm)} mm) agree within voxel tolerance. Not a manufacturing accuracy claim.`;
  }
  const details: string[] = [];
  const mismatched = axes.filter((a) => a.mismatch);
  if (mismatched.length > 0) {
    details.push(mismatched.map((a) => `${a.axis.toUpperCase()} Δ${a.deltaMm >= 0 ? '+' : ''}${formatFixed(a.deltaMm, 1)} mm`).join(', '));
  }
  if (conflictingViews.length > 0) {
    details.push(`conflicting views: ${conflictingViews.join(', ')}`);
  }
  const detailText = details.length > 0 ? ` (${details.join('; ')})` : '';
  return `Review required: requested/nominal ${fmtTriple(nominalMm)} mm disagrees with actual exported mesh ${fmtTriple(actualMeshMm)} mm${detailText}. Not a manufacturing accuracy claim; uniform per-view scaling averages conflicting silhouettes and is not an exact CAD axis resize.`;
}

/** @description Sort per-view registration residuals worst-first and tag skewed views (> 10 %). */
function rankViewResiduals(residuals: readonly ViewResidual[]): RankedViewResidual[] {
  const ranked: RankedViewResidual[] = residuals.map((r) => ({
    ...r,
    status: r.disagreement > SCALE_DISAGREEMENT ? 'skewed' : 'ok',
  }));
  ranked.sort((a, b) => (
    (b.disagreement - a.disagreement)
    || (Math.max(Math.abs(b.u), Math.abs(b.v)) - Math.max(Math.abs(a.u), Math.abs(a.v)))
    || a.view.localeCompare(b.view)
  ));
  return ranked;
}

/** @description Plain-English diagnostic note explaining joint-fit agreement or skew localization (B10). */
function registrationLoopNote(ranked: readonly RankedViewResidual[], conflictingViews: readonly ViewName[]): string {
  if (!ranked.length) return '';
  if (!conflictingViews.length) {
    return `All ${ranked.length} silhouette view(s) agree with the joint fit within ${Math.round(SCALE_DISAGREEMENT * 100)}%.`;
  }
  const top = ranked[0];
  const skewed = ranked.filter((r) => r.status === 'skewed');
  const spread = skewed.length > 1 ? skewed[0].disagreement - skewed[skewed.length - 1].disagreement : 0;
  if (ranked.length === 3 && skewed.length === 3 && spread <= 0.01) {
    return `Three views form one loop and share the ${formatFixed(top.disagreement * 100, 1)}% misfit equally — add a fourth view (such as left or back) to pinpoint the skewed photo.`;
  }
  return `Ordered worst-first: ${top.view} carries the largest residual (${formatFixed(top.disagreement * 100, 1)}%). Least squares shares part of the error onto any view measuring the same axis pair.`;
}

/**
 * @description Reconcile requested/nominal dimensions against the actual exported mesh bounds.
 * @param input - Nominal extents, exported mesh bounds, dimension sources, voxel edge, known dimensions and view residuals.
 * @returns Deterministic reconciliation verdict flagging review whenever axes or views conflict.
 */
export function buildReconciliation(input: ReconciliationInput): MeasurementReconciliation {
  const requestedMm: Record<Axis, number | null> = { x: null, y: null, z: null };
  for (const dim of input.knownDimensions ?? []) {
    if (Number.isFinite(dim.mm) && dim.mm > 0) requestedMm[dim.axis] = round3(dim.mm);
  }
  const actualMeshMm: Vec3 = {
    x: round3(Math.max(0, input.boundsMm.max.x - input.boundsMm.min.x)),
    y: round3(Math.max(0, input.boundsMm.max.y - input.boundsMm.min.y)),
    z: round3(Math.max(0, input.boundsMm.max.z - input.boundsMm.min.z)),
  };
  const nominalMm: Vec3 = { x: round3(input.sizeMm.x), y: round3(input.sizeMm.y), z: round3(input.sizeMm.z) };
  const voxelToleranceMm = round3(Math.max(0.1, 2 * input.voxelMm));
  const axes = AXES.map((axis) => reconcileAxis(axis, requestedMm[axis], nominalMm[axis], actualMeshMm[axis], input.sources[axis], voxelToleranceMm));
  const viewResiduals = rankViewResiduals(input.residuals ?? []);
  const conflictingViews = viewResiduals.filter((r) => r.status === 'skewed').map((r) => r.view);
  const worstView = conflictingViews.length > 0 ? conflictingViews[0] : null;
  const loopNote = registrationLoopNote(viewResiduals, conflictingViews);
  const requiresReview = axes.some((a) => a.mismatch) || conflictingViews.length > 0;
  return {
    requestedMm,
    nominalMm,
    actualMeshMm,
    axes,
    viewResiduals,
    conflictingViews,
    worstView,
    loopNote,
    voxelToleranceMm,
    requiresReview,
    manufacturingAccuracyClaimed: false,
    summary: reconciliationSummary(nominalMm, actualMeshMm, axes, conflictingViews, requiresReview),
  };
}
