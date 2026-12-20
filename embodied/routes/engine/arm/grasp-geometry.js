"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.classifyApproach = classifyApproach;
exports.evaluateGraspGeometry = evaluateGraspGeometry;
exports.canTopDownGrasp = canTopDownGrasp;
exports.inspectBelievedGrasp = inspectBelievedGrasp;
/** @description 5 cm voxel discretization margin applied only to map-discovered extents. */
const VOXEL_QUANT_ALLOWANCE_M = 0.04;
/** @description Mount offset of the arm base ahead of the rover origin (m). */
const MOUNT_X_M = 0.20;
/** @description Classify the gripper approach direction from tool axis `toolZ`. */
function classifyApproach(toolZ) {
    if (toolZ[2] > 0.25)
        return 'upward';
    if (toolZ[2] <= -0.70)
        return 'top-down';
    if (toolZ[2] >= -0.35 && toolZ[2] <= 0.25)
        return 'level';
    return 'oblique';
}
/** @description Evaluate top-down grasp feasibility against gripper stroke and object class/extent. */
function checkTopDown(size, cls, fromMap, maxStrokeM) {
    const maxStrokeMm = Math.round(maxStrokeM * 1000);
    const quant = fromMap ? VOXEL_QUANT_ALLOWANCE_M : 0;
    // Open-rim vessels (mug) or flat/shallow dishes (plate, bowl) are pinched by their rim/height from above.
    if (cls === 'mug') {
        const rimM = Math.min(0.025, maxStrokeM);
        return { ok: true, approach: 'top-down', spanMm: Math.round(rimM * 1000), maxStrokeMm, jawWidthM: rimM, reason: null };
    }
    if ((cls === 'plate' || cls === 'bowl') && size.h <= maxStrokeM + 0.015) {
        const rimM = Math.max(0.015, Math.min(size.h, maxStrokeM));
        return { ok: true, approach: 'top-down', spanMm: Math.round(size.h * 1000), maxStrokeMm, jawWidthM: rimM, reason: null };
    }
    const narrowM = Math.min(size.l, size.w);
    const effectiveM = Math.max(0.01, narrowM - quant);
    const spanMm = Math.round(narrowM * 1000);
    if (effectiveM <= maxStrokeM + 1e-6) {
        return { ok: true, approach: 'top-down', spanMm, maxStrokeMm, jawWidthM: Math.min(narrowM, maxStrokeM), reason: null };
    }
    const dims = `${Math.round(size.l * 1000)}×${Math.round(size.w * 1000)}×${Math.round(size.h * 1000)} mm`;
    return {
        ok: false,
        approach: 'top-down',
        spanMm,
        maxStrokeMm,
        jawWidthM: maxStrokeM,
        reason: `refused: ${fromMap ? 'discovered' : 'object'} extent ${dims} exceeds gripper stroke ${maxStrokeMm} mm for top-down grasp`,
    };
}
/** @description Evaluate level (side) grasp feasibility against alignment and projected jaw span. */
function checkLevel(T, toolZ, basePose, size, fromMap, maxStrokeM) {
    const maxStrokeMm = Math.round(maxStrokeM * 1000);
    const quant = fromMap ? VOXEL_QUANT_ALLOWANCE_M : 0;
    const horizLen = Math.hypot(toolZ[0], toolZ[1]) || 1;
    const hx = toolZ[0] / horizLen;
    const hy = toolZ[1] / horizLen;
    const ax = basePose.x + MOUNT_X_M * Math.cos(basePose.yaw);
    const ay = basePose.y + MOUNT_X_M * Math.sin(basePose.yaw);
    const dx = T[3] - ax;
    const dy = T[7] - ay;
    const dist = Math.hypot(dx, dy);
    if (dist > 0.05) {
        const align = (hx * dx + hy * dy) / dist;
        if (align < 0.2) {
            return {
                ok: false,
                approach: 'level',
                spanMm: Math.round(Math.min(size.l, size.w) * 1000),
                maxStrokeMm,
                jawWidthM: maxStrokeM,
                reason: `refused: level grasp approach points away from the object (alignment ${align.toFixed(2)}) — point the tool toward the target`,
            };
        }
    }
    const jx = -hy;
    const jy = hx;
    const jawSpanM = Math.abs(jx) * size.l + Math.abs(jy) * size.w;
    const effectiveM = Math.max(0.01, jawSpanM - quant);
    const spanMm = Math.round(jawSpanM * 1000);
    if (effectiveM <= maxStrokeM + 1e-6) {
        return { ok: true, approach: 'level', spanMm, maxStrokeMm, jawWidthM: Math.min(jawSpanM, maxStrokeM), reason: null };
    }
    return {
        ok: false,
        approach: 'level',
        spanMm,
        maxStrokeMm,
        jawWidthM: maxStrokeM,
        reason: `refused: level grasp span ${spanMm} mm exceeds gripper stroke ${maxStrokeMm} mm — use top-down rim grasp or a narrower face`,
    };
}
/**
 * @description Check whether the gripper at world transform `T` can physically grasp the target
 * given gripper stroke, discovered extent (preferred when mapped), and tool approach direction.
 * @param T - World-from-TCP 4×4 rigid transform.
 * @param basePose - Rover planar pose `(x, y, yaw)`.
 * @param discovered - Discovered object under the tool (preferred source of extent/guess), or null.
 * @param fallbackSize - Fallback object extent when unmapped (e.g. taught enclosed fridge fixture).
 * @param fallbackClass - Fallback class label when unmapped.
 * @param maxStrokeM - Maximum jaw stroke in metres (default 0.085 m).
 * @returns Deterministic grasp geometry check verdict.
 */
function evaluateGraspGeometry(T, basePose, discovered, fallbackSize, fallbackClass, maxStrokeM = 0.085) {
    const toolZ = [T[2], T[6], T[10]];
    const approach = classifyApproach(toolZ);
    const maxStrokeMm = Math.round(maxStrokeM * 1000);
    const size = discovered ? discovered.size : fallbackSize;
    const cls = discovered ? discovered.guess : fallbackClass;
    const fromMap = discovered !== null;
    if (approach === 'upward') {
        return {
            ok: false,
            approach,
            spanMm: Math.round(Math.min(size.l, size.w) * 1000),
            maxStrokeMm,
            jawWidthM: maxStrokeM,
            reason: `refused: grasp approach points upward (tool axis z +${toolZ[2].toFixed(2)}) — approach from above or level`,
        };
    }
    if (approach === 'oblique') {
        const pitchDeg = Math.round((Math.asin(Math.max(-1, Math.min(1, toolZ[2]))) * 180) / Math.PI);
        return {
            ok: false,
            approach,
            spanMm: Math.round(Math.min(size.l, size.w) * 1000),
            maxStrokeMm,
            jawWidthM: maxStrokeM,
            reason: `refused: oblique grasp approach (pitch ${pitchDeg}°) — align tool vertical for top-down grasp or level for side grasp`,
        };
    }
    if (approach === 'top-down')
        return checkTopDown(size, cls, fromMap, maxStrokeM);
    return checkLevel(T, toolZ, basePose, size, fromMap, maxStrokeM);
}
/**
 * @description Planner-side check: can a discovered object be grasped from above (`toolDown`)
 * within `maxStrokeM`? Used by `planClearSurface`, `planFetchObject`, and `planTidyFloor`.
 */
function canTopDownGrasp(discovered, maxStrokeM = 0.085) {
    return checkTopDown(discovered.size, discovered.guess, true, maxStrokeM);
}
/**
 * @description Believed-world grasp check at a world-from-TCP transform `T` against the machine's
 * discovered objects within `radiusM` (never reads the hidden scene).
 */
function inspectBelievedGrasp(T, basePose, objects, maxStrokeM = 0.085, radiusM = 0.12) {
    const tx = T[3];
    const ty = T[7];
    const tz = T[11];
    let best = null;
    let bestD = radiusM;
    for (const o of objects) {
        const d = Math.hypot(tx - o.centroid[0], ty - o.centroid[1], tz - o.centroid[2]);
        if (d <= bestD) {
            bestD = d;
            best = o;
        }
    }
    if (!best) {
        return { ok: false, approach: classifyApproach([T[2], T[6], T[10]]), spanMm: 0, maxStrokeMm: Math.round(maxStrokeM * 1000), jawWidthM: maxStrokeM, reason: null, targetId: null };
    }
    return { ...evaluateGraspGeometry(T, basePose, best, best.size, best.guess, maxStrokeM), targetId: best.id };
}
//# sourceMappingURL=grasp-geometry.js.map