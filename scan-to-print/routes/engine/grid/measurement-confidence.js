"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.buildMeasurementConfidence = buildMeasurementConfidence;
const views_1 = require("./views");
function round3(n) { return Math.round(n * 1000) / 1000; }
function buildUnseenDetails(input, unseenViews, hasAssumed) {
    const notes = [];
    if (input.lane === 'pointcloud') {
        if (input.sealedBase)
            notes.push('Underside was not scanned: base face was capped by flat-plane assertion.');
        else
            notes.push('Any surface occluded from the point-cloud sensor remains unmeasured.');
    }
    else {
        if (unseenViews.length) {
            notes.push(`Unseen canonical views (${unseenViews.join(', ')}): hidden surfaces are bounded by visual hull rather than directly measured.`);
        }
        if (!input.depthViews?.length) {
            notes.push('Concavities, internal cavities, and non-axis-aligned undercuts are unseen without a depth range image.');
        }
    }
    if (hasAssumed) {
        const assumed = ['x', 'y', 'z'].filter((a) => input.sources[a] === 'assumed');
        notes.push(`Assumed depth on ${assumed.join(', ').toUpperCase()}: add a perpendicular view or scale entry to measure that axis.`);
    }
    if (input.mirrored)
        notes.push('Symmetry completion copied mirrored voxels rather than observing both halves directly.');
    return notes;
}
function buildCoverageConfidence(input, hasAssumedAxis) {
    const viewsObserved = [...new Set(input.viewsUsed)].filter((v) => views_1.VIEW_NAMES.includes(v));
    const depthViews = [...new Set(input.depthViews ?? [])].filter((v) => views_1.VIEW_NAMES.includes(v));
    const unseenViews = input.lane === 'pointcloud'
        ? (input.sealedBase ? ['bottom'] : [])
        : views_1.VIEW_NAMES.filter((v) => !viewsObserved.includes(v));
    const coveragePct = input.lane === 'pointcloud'
        ? (input.sealedBase ? 83 : 100)
        : Math.round((viewsObserved.length / views_1.VIEW_NAMES.length) * 100);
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
function buildScaleConfidence(input) {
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
function buildMeasurementConfidence(input) {
    const scale = buildScaleConfidence(input);
    const coverage = buildCoverageConfidence(input, scale.hasAssumedAxis);
    const requiresReview = Boolean(input.reconciliation.requiresReview || scale.hasAssumedAxis);
    const level = requiresReview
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
        manufacturingAccuracyClaimed: false,
        coverage,
        scale,
        uncertainty: Object.freeze({
            voxelMm: round3(input.voxelMm),
            quantizationBandMm,
            smoothingPasses: input.smoothIterations,
            voxelSpacingIsNotAccuracy: true,
            note: uncertaintyNote,
        }),
        summary,
    });
}
//# sourceMappingURL=measurement-confidence.js.map