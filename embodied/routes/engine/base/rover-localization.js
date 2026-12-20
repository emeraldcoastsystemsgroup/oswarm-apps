"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ROVER_REGISTER = exports.ROVER_BACKOUT_M = exports.MAX_ROVER_UNREGISTERED_M = exports.DEFAULT_ROVER_ODOMETRY = void 0;
exports.roverLineClear = roverLineClear;
exports.gridWithBackout = gridWithBackout;
exports.initialRoverLocalization = initialRoverLocalization;
exports.roverPoseError = roverPoseError;
exports.propagateRoverTruth = propagateRoverTruth;
exports.registeredDriveLegs = registeredDriveLegs;
exports.registerRoverSweep = registerRoverSweep;
const vec_1 = require("../math/vec");
const register_1 = require("../sense/register");
const occupancy_grid_1 = require("../world/occupancy-grid");
/** @description 1.5 % along-track wheel slip, 0.4 % lateral scrub, 0.46°/m heading bias, 1.5 % turn slip. */
exports.DEFAULT_ROVER_ODOMETRY = {
    wheelSlipPerM: 0.015,
    lateralBiasPerM: 0.004,
    headingBiasRadPerM: 0.008,
    turnSlipPerRad: 0.015,
};
/** @description Maximum straight rover drive leg without a registration sweep (m). */
exports.MAX_ROVER_UNREGISTERED_M = 2.0;
/** @description A rover whose localization fix places it centimetres inside an obstacle's inflation margin may back out this far toward a free goal (floor counterpart of DRONE_BACKOUT_M). */
exports.ROVER_BACKOUT_M = 0.08;
/** @description Straight-line clearance check allowing a rover standing inside an inflated margin to back out within `backoutM` toward a free goal. */
function roverLineClear(grid, from, to, backoutM = exports.ROVER_BACKOUT_M) {
    if (!(0, occupancy_grid_1.isFree)(grid, to))
        return false;
    if ((0, occupancy_grid_1.isFree)(grid, from))
        return (0, occupancy_grid_1.lineClear)(grid, from, to);
    const len = Math.hypot(to.x - from.x, to.y - from.y);
    const steps = Math.max(1, Math.ceil(len / (grid.res * 0.5)));
    for (let i = 1; i <= steps; i += 1) {
        const t = i / steps;
        const p = { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
        if (len * t <= backoutM)
            continue;
        if (!(0, occupancy_grid_1.isFree)(grid, p))
            return false;
    }
    return true;
}
/** @description Copy `grid` with a small back-out bubble opened around `at` when `at` sits inside an inflated margin. */
function gridWithBackout(grid, at, backoutM = exports.ROVER_BACKOUT_M) {
    if ((0, occupancy_grid_1.isFree)(grid, at))
        return grid;
    const cells = new Uint8Array(grid.cells);
    const rCells = Math.ceil(backoutM / grid.res);
    const i0 = Math.floor((at.x - grid.originX) / grid.res);
    const j0 = Math.floor((at.y - grid.originY) / grid.res);
    for (let dj = -rCells; dj <= rCells; dj += 1) {
        for (let di = -rCells; di <= rCells; di += 1) {
            if (di * di + dj * dj > rCells * rCells)
                continue;
            const i = i0 + di, j = j0 + dj;
            if (i >= 0 && j >= 0 && i < grid.width && j < grid.height)
                cells[j * grid.width + i] = 0;
        }
    }
    return { ...grid, cells };
}
/** @description Planar registration rules for the rover's base LiDAR (x, y, yaw with z locked at floor). */
exports.ROVER_REGISTER = { ...register_1.PLANAR_REGISTER, stride: 1, minMatched: 80 };
/** @description Initial anchored localization at basePark before any motion. */
function initialRoverLocalization() {
    return {
        status: 'anchored',
        correctionM: 0,
        yawCorrectionRad: 0,
        matched: 0,
        residualM: 0,
        registrations: 0,
        observable: true,
        weakAxisRad: null,
        coverage: 0,
    };
}
/** @description Sim-only ground-truth pose gap between believed and true rover poses. */
function roverPoseError(belief, truth) {
    return {
        positionM: Math.hypot(belief.x - truth.x, belief.y - truth.y),
        yawRad: Math.abs((0, vec_1.wrapAngle)(belief.yaw - truth.yaw)),
    };
}
/**
 * @description Propagate the rover's true pose when the drive controller advances the believed pose
 * from `before` to `after`. The controller closes its loop on its own wheel-odometry estimate, so
 * the belief reaches the goal and the truth deviates by inverting the body-frame slip and bias model.
 */
function propagateRoverTruth(truth, before, after, odo) {
    const dx = after.x - before.x;
    const dy = after.y - before.y;
    const dyaw = (0, vec_1.wrapAngle)(after.yaw - before.yaw);
    const moved = Math.hypot(dx, dy);
    if (!odo || (moved < 1e-12 && Math.abs(dyaw) < 1e-12)) {
        return { x: truth.x + dx, y: truth.y + dy, yaw: (0, vec_1.wrapAngle)(truth.yaw + dyaw) };
    }
    const c = Math.cos(before.yaw), s = Math.sin(before.yaw);
    const bx = c * dx + s * dy;
    const by = -s * dx + c * dy;
    const k = 1 + odo.wheelSlipPerM;
    let tx = bx / k, ty = by / k;
    for (let pass = 0; pass < 2; pass += 1) {
        const h = Math.hypot(tx, ty);
        tx = bx / k;
        ty = (by - odo.lateralBiasPerM * h) / k;
    }
    const tDist = Math.hypot(tx, ty);
    const trueDyaw = dyaw / (1 + odo.turnSlipPerRad) - odo.headingBiasRadPerM * tDist;
    const yawMid = truth.yaw + trueDyaw * 0.5;
    const tc = Math.cos(yawMid), ts = Math.sin(yawMid);
    return {
        x: truth.x + tc * tx - ts * ty,
        y: truth.y + ts * tx + tc * ty,
        yaw: (0, vec_1.wrapAngle)(truth.yaw + trueDyaw),
    };
}
/** @description Split any straight rover leg longer than `maxLegM` so dead reckoning never outruns capture. */
function registeredDriveLegs(from, legs, maxLegM = exports.MAX_ROVER_UNREGISTERED_M) {
    const out = [];
    let cur = { x: from.x, y: from.y, yaw: from.yaw };
    for (const leg of legs) {
        const len = Math.hypot(leg.x - cur.x, leg.y - cur.y);
        const n = Math.max(1, Math.ceil(len / maxLegM));
        const heading = len > 1e-6 ? Math.atan2(leg.y - cur.y, leg.x - cur.x) : leg.yaw;
        for (let i = 1; i <= n; i += 1) {
            out.push({
                x: cur.x + ((leg.x - cur.x) * i) / n,
                y: cur.y + ((leg.y - cur.y) * i) / n,
                yaw: i === n ? leg.yaw : heading,
            });
        }
        cur = { x: leg.x, y: leg.y, yaw: leg.yaw };
    }
    return out;
}
/** @description Register a body-frame rover base-LiDAR sweep against the map (normal or wide relocalisation). */
function registerRoverSweep(map, body, guess, current, opts = {}) {
    if (map.anchorCount === 0) {
        return { pose: guess, localization: { ...current, status: 'anchored' }, note: null, warn: false };
    }
    const guess3 = { x: guess.x, y: guess.y, z: 0, yaw: guess.yaw };
    if (opts.wide)
        return relocalizeRoverSweep(map, body, guess, guess3, current);
    const reg = (0, register_1.registerSweep)(map, body, guess3, exports.ROVER_REGISTER);
    const richMap = map.anchorCount >= 500 && body.n >= 200;
    if (reg.unobservable && !richMap) {
        return {
            pose: guess,
            localization: { ...current, status: 'dead-reckoned', matched: reg.matched, residualM: reg.residualM },
            note: `rover registration: nothing to match yet (${reg.matched} usable matches) — dead reckoning`,
            warn: false,
        };
    }
    const badFit = !reg.converged || (richMap && (reg.unobservable || reg.coverage < 0.25 || reg.correctionM > 0.22));
    if (badFit) {
        return {
            pose: guess,
            localization: { ...current, status: 'lost', matched: reg.matched, residualM: reg.residualM, coverage: reg.coverage },
            note: `rover registration did not converge (${reg.matched} matches, ${Math.round(reg.coverage * 100)}% coverage) — rover localisation lost; re-localise before driving`,
            warn: true,
        };
    }
    const nextPose = { x: reg.pose.x, y: reg.pose.y, yaw: (0, vec_1.wrapAngle)(reg.pose.yaw) };
    const localization = {
        status: 'tracking',
        correctionM: reg.correctionM,
        yawCorrectionRad: reg.yawCorrectionRad,
        matched: reg.matched,
        residualM: reg.residualM,
        registrations: current.registrations + 1,
        observable: reg.observable,
        weakAxisRad: reg.weakAxisRad,
        coverage: reg.coverage,
    };
    const weakNote = !reg.observable
        ? `rover registration: shift along ${Math.round(((reg.weakAxisRad ?? 0) * 180) / Math.PI)}° was not observed — dead reckoning stands along it`
        : null;
    return { pose: nextPose, localization, note: weakNote, warn: false };
}
function relocalizeRoverSweep(map, body, guess, guess3, current) {
    const r = (0, register_1.relocalize)(map, body, guess3, exports.ROVER_REGISTER);
    const reg = r.registration;
    const detail = `best ${Math.round(r.best.score * 100)} % at (${r.best.pose.x.toFixed(2)}, ${r.best.pose.y.toFixed(2)}), runner-up ${r.second ? Math.round(r.second.score * 100) : 0} %`;
    if (!r.accepted) {
        return {
            pose: guess,
            localization: { ...current, status: 'lost', matched: reg.matched, residualM: reg.residualM, coverage: reg.coverage, observable: reg.observable, weakAxisRad: reg.weakAxisRad },
            note: `rover relocalisation refused: ${r.unique ? 'best pose did not refine to a fit' : 'no pose stood clearly above the rest'} (${detail}) — still lost`,
            warn: true,
        };
    }
    const moved = Math.hypot(reg.pose.x - guess.x, reg.pose.y - guess.y);
    const nextPose = { x: reg.pose.x, y: reg.pose.y, yaw: (0, vec_1.wrapAngle)(reg.pose.yaw) };
    return {
        pose: nextPose,
        localization: {
            status: 'tracking',
            correctionM: moved,
            yawCorrectionRad: (0, vec_1.wrapAngle)(reg.pose.yaw - guess.yaw),
            matched: reg.matched,
            residualM: reg.residualM,
            registrations: current.registrations + 1,
            observable: reg.observable,
            weakAxisRad: reg.weakAxisRad,
            coverage: reg.coverage,
        },
        note: `rover relocalised: belief moved ${(moved * 100).toFixed(1)} cm (${detail})`,
        warn: false,
    };
}
//# sourceMappingURL=rover-localization.js.map