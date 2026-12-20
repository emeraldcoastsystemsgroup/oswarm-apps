
import type { Axis, ViewName } from './views';
import { VIEW_NAMES } from './views';
import type { DimensionSource } from './silhouette-carver';
import type { MeasurementReconciliation } from './reconciliation';

export type ConfidenceLevel = 'high' | 'moderate' | 'review-required';

export interface MeasurementConfidence {
  readonly level: ConfidenceLevel;
  readonly requiresReview: boolean;
  readonly manufacturingAccuracyClaimed: false;
  readonly coverage: {
    readonly lane: 'silhouettes' | 'depth' | 'pointcloud';
    readonly viewsObserved: readonly ViewName[];
    readonly unseenViews: readonly ViewName[];
    readonly depthViews: readonly ViewName[];
    readonly coveragePct: number;
    readonly unseenDetails: readonly string[];
  };
  readonly scale: {
    readonly sources: Readonly<Record<Axis, DimensionSource>>;
    readonly fiducialAnchored: boolean;
    readonly hasAssumedAxis: boolean;
    readonly worstResidualPct: number;
    readonly maxAxisMismatchMm: number;
  };
  readonly uncertainty: {
    readonly voxelMm: number;
    readonly quantizationBandMm: number;
    readonly smoothingPasses: number;
    readonly voxelSpacingIsNotAccuracy: true;
    readonly note: string;
  };
  readonly summary: string;
}

export interface ConfidenceInput {
  readonly lane: 'silhouettes' | 'depth' | 'pointcloud';
  readonly viewsUsed: readonly ViewName[];
  readonly depthViews?: readonly ViewName[];
  readonly sources: Record<Axis, DimensionSource>;
  readonly voxelMm: number;
  readonly smoothIterations: number;
  readonly reconciliation: MeasurementReconciliation;
  readonly sealedBase?: boolean;
  readonly mirrored?: boolean;
}

function round3(n: number): number { return Math.round(n * 1000) / 1000; }

function buildUnseenDetails(input: ConfidenceInput, unseenViews: readonly ViewName[], hasAssumed: boolean): string[] {
  const notes: string[] = [];
  if (input.lane === 'pointcloud') {
    if (input.sealedBase) notes.push('Underside was not scanned: base face was capped by flat-plane assertion.');
    else notes.push('Any surface occluded from the point-cloud sensor remains unmeasured.');
  } else {
    if (unseenViews.length) {
      notes.push(`Unseen canonical views (${unseenViews.join(', ')}): hidden surfaces are bounded by visual hull rather than directly measured.`);
    }
    if (!input.depthViews?.length) {
      notes.push('Concavities, internal cavities, and non-axis-aligned undercuts are unseen without a depth range image.');
    }
  }
  if (hasAssumed) {
    const assumed = (['x', 'y', 'z'] as const).filter((a) => input.sources[a] === 'assumed');
    notes.push(`Assumed depth on ${assumed.join(', ').toUpperCase()}: add a perpendicular view or scale entry to measure that axis.`);
  }
  if (input.mirrored) notes.push('Symmetry completion copied mirrored voxels rather than observing both halves directly.');
  return notes;
}

function buildCoverageConfidence(input: ConfidenceInput, hasAssumedAxis: boolean): MeasurementConfidence['coverage'] {
  const viewsObserved = [...new Set(input.viewsUsed)].filter((v) => VIEW_NAMES.includes(v));
  const depthViews = [...new Set(input.depthViews ?? [])].filter((v) => VIEW_NAMES.includes(v));
  const unseenViews: ViewName[] = input.lane === 'pointcloud'
    ? (input.sealedBase ? ['bottom'] : [])
    : VIEW_NAMES.filter((v) => !viewsObserved.includes(v));
  const coveragePct = input.lane === 'pointcloud'
    ? (input.sealedBase ? 83 : 100)
    : Math.round((viewsObserved.length / VIEW_NAMES.length) * 100);
  const unseenDetails = buildUnseenDetails(input, unseenViews, hasAssumedAxis);
  return Object.freeze({
    lane: input.lane,
    viewsObserved: Object.freeze(viewsObserved),
    unseenViews: Object.freeze(unseenViews),
    depthViews: Object.freeze(depthViews),
    coveragePct,
    unseenDetails: Object.freeze(unseenDetails),
  });
}

function buildScaleConfidence(input: ConfidenceInput): MeasurementConfidence['scale'] {
  const sourceValues = Object.values(input.sources);
  const residuals = input.reconciliation.viewResiduals ?? [];
  const worstResidualPct = residuals.length
    ? round3(Math.max(...residuals.map((r) => Math.abs(Number(r.disagreement ?? 0)) * 100)))
    : 0;
  const maxAxisMismatchMm = input.reconciliation.axes.length
    ? round3(Math.max(...input.reconciliation.axes.map((a) => Math.abs(Number(a.deltaMm ?? 0)))))
    : 0;
  return Object.freeze({
    sources: Object.freeze({ ...input.sources }),
    fiducialAnchored: sourceValues.includes('fiducial'),
    hasAssumedAxis: sourceValues.includes('assumed'),
    worstResidualPct,
    maxAxisMismatchMm,
  });
}

/** @description Build deterministic CAD-07 measurement confidence, coverage, scale error, and uncertainty metadata. */
export function buildMeasurementConfidence(input: ConfidenceInput): MeasurementConfidence {
  const scale = buildScaleConfidence(input);
  const coverage = buildCoverageConfidence(input, scale.hasAssumedAxis);
  const requiresReview = Boolean(input.reconciliation.requiresReview || scale.hasAssumedAxis);
  const level: ConfidenceLevel = requiresReview
    ? 'review-required'
    : coverage.coveragePct >= 50 && !input.sealedBase && !input.mirrored && scale.worstResidualPct <= 2
      ? 'high'
      : 'moderate';
  const quantizationBandMm = round3(input.voxelMm);
  const uncertaintyNote = `±${quantizationBandMm.toFixed(2)} mm voxel quantization band (${input.smoothIterations} smoothing pass${input.smoothIterations === 1 ? '' : 'es'}); voxel spacing is not measurement accuracy.`;
  const unseenTag = coverage.unseenViews.length ? `unseen views: ${coverage.unseenViews.join(', ')}` : 'all 6 canonical faces covered';
  const summary = `Confidence ${level}: ${coverage.coveragePct}% view coverage (${unseenTag}), worst scale residual ${scale.worstResidualPct.toFixed(1)}%, quantization ±${quantizationBandMm.toFixed(2)} mm — not a manufacturing accuracy claim.`;

  return Object.freeze({
    level,
    requiresReview,
    manufacturingAccuracyClaimed: false as const,
    coverage,
    scale,
    uncertainty: Object.freeze({
      voxelMm: round3(input.voxelMm),
      quantizationBandMm,
      smoothingPasses: input.smoothIterations,
      voxelSpacingIsNotAccuracy: true as const,
      note: uncertaintyNote,
    }),
    summary,
  });
}
