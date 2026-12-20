"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.buildReconciliation = buildReconciliation;
const format_number_1 = require("../geometry/format-number");
const silhouette_carver_1 = require("./silhouette-carver");
const AXES = ['x', 'y', 'z'];
/** @description Round to 3 decimal places for clean deterministic JSON output. */
function round3(value) {
    return Math.round(value * 1000) / 1000;
}
/** @description Format a 3-axis size vector as `X × Y × Z`. */
function fmtTriple(v) {
    return `${(0, format_number_1.formatFixed)(v.x, 1)} × ${(0, format_number_1.formatFixed)(v.y, 1)} × ${(0, format_number_1.formatFixed)(v.z, 1)}`;
}
/** @description Build one axis reconciliation row comparing reference extent against actual exported mesh extent. */
function reconcileAxis(axis, requestedMm, nominalMm, actualMeshMm, source, voxelToleranceMm) {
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
function reconciliationSummary(nominalMm, actualMeshMm, axes, conflictingViews, requiresReview) {
    if (!requiresReview) {
        return `Requested/nominal (${fmtTriple(nominalMm)} mm) and actual exported mesh (${fmtTriple(actualMeshMm)} mm) agree within voxel tolerance. Not a manufacturing accuracy claim.`;
    }
    const details = [];
    const mismatched = axes.filter((a) => a.mismatch);
    if (mismatched.length > 0) {
        details.push(mismatched.map((a) => `${a.axis.toUpperCase()} Δ${a.deltaMm >= 0 ? '+' : ''}${(0, format_number_1.formatFixed)(a.deltaMm, 1)} mm`).join(', '));
    }
    if (conflictingViews.length > 0) {
        details.push(`conflicting views: ${conflictingViews.join(', ')}`);
    }
    const detailText = details.length > 0 ? ` (${details.join('; ')})` : '';
    return `Review required: requested/nominal ${fmtTriple(nominalMm)} mm disagrees with actual exported mesh ${fmtTriple(actualMeshMm)} mm${detailText}. Not a manufacturing accuracy claim; uniform per-view scaling averages conflicting silhouettes and is not an exact CAD axis resize.`;
}
/** @description Sort per-view registration residuals worst-first and tag skewed views (> 10 %). */
function rankViewResiduals(residuals) {
    const ranked = residuals.map((r) => ({
        ...r,
        status: r.disagreement > silhouette_carver_1.SCALE_DISAGREEMENT ? 'skewed' : 'ok',
    }));
    ranked.sort((a, b) => ((b.disagreement - a.disagreement)
        || (Math.max(Math.abs(b.u), Math.abs(b.v)) - Math.max(Math.abs(a.u), Math.abs(a.v)))
        || a.view.localeCompare(b.view)));
    return ranked;
}
/** @description Plain-English diagnostic note explaining joint-fit agreement or skew localization (B10). */
function registrationLoopNote(ranked, conflictingViews) {
    if (!ranked.length)
        return '';
    if (!conflictingViews.length) {
        return `All ${ranked.length} silhouette view(s) agree with the joint fit within ${Math.round(silhouette_carver_1.SCALE_DISAGREEMENT * 100)}%.`;
    }
    const top = ranked[0];
    const skewed = ranked.filter((r) => r.status === 'skewed');
    const spread = skewed.length > 1 ? skewed[0].disagreement - skewed[skewed.length - 1].disagreement : 0;
    if (ranked.length === 3 && skewed.length === 3 && spread <= 0.01) {
        return `Three views form one loop and share the ${(0, format_number_1.formatFixed)(top.disagreement * 100, 1)}% misfit equally — add a fourth view (such as left or back) to pinpoint the skewed photo.`;
    }
    return `Ordered worst-first: ${top.view} carries the largest residual (${(0, format_number_1.formatFixed)(top.disagreement * 100, 1)}%). Least squares shares part of the error onto any view measuring the same axis pair.`;
}
/**
 * @description Reconcile requested/nominal dimensions against the actual exported mesh bounds.
 * @param input - Nominal extents, exported mesh bounds, dimension sources, voxel edge, known dimensions and view residuals.
 * @returns Deterministic reconciliation verdict flagging review whenever axes or views conflict.
 */
function buildReconciliation(input) {
    const requestedMm = { x: null, y: null, z: null };
    for (const dim of input.knownDimensions ?? []) {
        if (Number.isFinite(dim.mm) && dim.mm > 0)
            requestedMm[dim.axis] = round3(dim.mm);
    }
    const actualMeshMm = {
        x: round3(Math.max(0, input.boundsMm.max.x - input.boundsMm.min.x)),
        y: round3(Math.max(0, input.boundsMm.max.y - input.boundsMm.min.y)),
        z: round3(Math.max(0, input.boundsMm.max.z - input.boundsMm.min.z)),
    };
    const nominalMm = { x: round3(input.sizeMm.x), y: round3(input.sizeMm.y), z: round3(input.sizeMm.z) };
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
//# sourceMappingURL=reconciliation.js.map