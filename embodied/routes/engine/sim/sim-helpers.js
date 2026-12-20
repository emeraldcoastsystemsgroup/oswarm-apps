"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.insetByFence = insetByFence;
exports.openBubble = openBubble;
exports.buildSensingSolids = buildSensingSolids;
exports.doorHandleSolids = doorHandleSolids;
exports.buildRaycastSolids = buildRaycastSolids;
exports.armBaseMatrix = armBaseMatrix;
exports.surfaceUnderPoint = surfaceUnderPoint;
exports.checkDroneClear = checkDroneClear;
exports.checkArmConfigurationCollision = checkArmConfigurationCollision;
exports.checkJointSweepCollision = checkJointSweepCollision;
exports.computeExplorationGoal = computeExplorationGoal;
exports.computeFlightLegs = computeFlightLegs;
exports.resolveAltitudeHoldZ = resolveAltitudeHoldZ;
const transform_1 = require("../math/transform");
const vec_1 = require("../math/vec");
const explore_1 = require("../world/explore");
const occupancy_grid_1 = require("../world/occupancy-grid");
const scene_1 = require("../world/scene");
const voxel_map_1 = require("../world/voxel-map");
/** @description Cells outside the fence are never flown to and never count as unknown. */
function insetByFence(flight, fence, unknown, buffer = 0.1) {
    for (let j = 0; j < flight.height; j += 1) {
        for (let i = 0; i < flight.width; i += 1) {
            const x = flight.originX + (i + 0.5) * flight.res;
            const y = flight.originY + (j + 0.5) * flight.res;
            if (x < fence.minX + buffer || x > fence.maxX - buffer || y < fence.minY + buffer || y > fence.maxY - buffer) {
                flight.cells[j * flight.width + i] = 1;
                if (unknown)
                    unknown.cells[j * flight.width + i] = 0;
            }
        }
    }
}
/** @description Mark cells within `r` of a point flyable so the drone can back out of a tightened map. */
function openBubble(flight, at, r) {
    const cells = Math.ceil(r / flight.res);
    const i0 = Math.floor((at.x - flight.originX) / flight.res);
    const j0 = Math.floor((at.y - flight.originY) / flight.res);
    for (let dj = -cells; dj <= cells; dj += 1) {
        for (let di = -cells; di <= cells; di += 1) {
            if (di * di + dj * dj > cells * cells)
                continue;
            const i = i0 + di;
            const j = j0 + dj;
            if (i >= 0 && j >= 0 && i < flight.width && j < flight.height)
                flight.cells[j * flight.width + i] = 0;
        }
    }
}
/** @description Build the full list of solids a sensor ray can hit in a scene. */
function buildSensingSolids(scene) {
    const paintOf = (o) => (o.name.endsWith('-door') ? 'door'
        : o.kind === 'counter' || o.kind === 'island' ? 'counter'
            : o.kind === 'fixture' ? 'fixture'
                : o.kind === 'table' ? 'table' : 'appliance');
    const out = (0, scene_1.sceneSolids)(scene).map((o) => ({ name: o.name, min: o.min, max: o.max, paint: paintOf(o) }));
    for (const o of scene.objects) {
        if (o.location.kind === 'gripper')
            continue;
        const s = scene_1.OBJECT_CLASSES[o.cls].size;
        out.push({
            name: o.id,
            min: [o.pose.x - s.l / 2, o.pose.y - s.w / 2, o.pose.z - s.h / 2],
            max: [o.pose.x + s.l / 2, o.pose.y + s.w / 2, o.pose.z + s.h / 2],
            paint: o.cls,
        });
    }
    const r = scene.room;
    out.push({ name: 'floor', min: [r.minX, r.minY, -0.05], max: [r.maxX, r.maxY, 0], paint: 'floor' });
    out.push({ name: 'wall-south', min: [r.minX, r.minY - 0.05, 0], max: [r.maxX, r.minY, r.ceiling], paint: 'wall' });
    out.push({ name: 'wall-north', min: [r.minX, r.maxY, 0], max: [r.maxX, r.maxY + 0.05, r.ceiling], paint: 'wall' });
    out.push({ name: 'wall-west', min: [r.minX - 0.05, r.minY, 0], max: [r.minX, r.maxY, r.ceiling], paint: 'wall' });
    out.push({ name: 'wall-east', min: [r.maxX, r.minY, 0], max: [r.maxX + 0.05, r.maxY, r.ceiling], paint: 'wall' });
    out.push({ name: 'ceiling', min: [r.minX, r.minY, r.ceiling], max: [r.maxX, r.maxY, r.ceiling + 0.05], paint: 'wall' });
    return out;
}
/** @description Physical protruding handle bars on appliance doors for sensor raycasting (BACKLOG B9). */
function doorHandleSolids(scene) {
    const out = [];
    for (const a of scene.appliances) {
        if (!a.door)
            continue;
        const door = a.door;
        const d = (0, scene_1.doorDirection)(door, a.angle);
        const n = (0, scene_1.doorNormal)(door, a.angle);
        const along = door.handleOffset;
        const halfW = 0.03;
        const proud = 0.05;
        const pts = [
            [along - halfW, door.thickness], [along + halfW, door.thickness],
            [along - halfW, door.thickness + proud], [along + halfW, door.thickness + proud],
        ].map(([al, ac]) => [door.hinge.x + al * d[0] + ac * n[0], door.hinge.y + al * d[1] + ac * n[1]]);
        const xs = pts.map((p) => p[0]);
        const ys = pts.map((p) => p[1]);
        out.push({
            name: `${a.id}-handle`,
            min: [Math.min(...xs), Math.min(...ys), door.handleZ - 0.14],
            max: [Math.max(...xs), Math.max(...ys), door.handleZ + 0.14],
            paint: 'fixture',
        });
    }
    return out;
}
/** @description Raycast solids: standard sensing solids plus protruding appliance door handles (BACKLOG B9). */
function buildRaycastSolids(scene) {
    return [...buildSensingSolids(scene), ...doorHandleSolids(scene)];
}
/** @description World-from-arm-base transform for a rover base pose, lift height, and forward mount offset. */
function armBaseMatrix(pose, liftZ, mountX) {
    return (0, transform_1.multiply)((0, transform_1.multiply)((0, transform_1.translation)(pose.x, pose.y, liftZ), (0, transform_1.rotationRpy)(0, 0, pose.yaw)), (0, transform_1.translation)(mountX, 0, 0));
}
/** @description Highest resting surface or solid top under (x, y) within 35 cm below z (doors excluded). */
function surfaceUnderPoint(surfaces, solids, x, y, z) {
    const declared = surfaces
        .filter((s) => (0, scene_1.pointOnSurface)(s, x, y) && s.z <= z + 0.005 && z - s.z <= 0.35)
        .map((s) => ({ id: s.id, name: s.name, z: s.z }));
    const tops = solids
        .filter((b) => !(b.name ?? '').endsWith('-door') && x >= b.min[0] && x <= b.max[0] && y >= b.min[1] && y <= b.max[1] && b.max[2] <= z + 0.005 && z - b.max[2] <= 0.35)
        .map((b) => ({ id: `top:${b.name ?? 'solid'}`, name: `the top of ${b.name ?? 'a solid'}`, z: b.max[2] }));
    const candidates = [...declared, ...tops].sort((a, b) => b.z - a.z);
    return candidates[0] ?? null;
}
/** @description Check whether a drone point is clear of mapped obstacles and (optionally) unknown side air. */
function checkDroneClear(map, p, clearanceM, clearanceZM, knownRingM, knownRing = true) {
    const s = map.stateAt(p);
    if (s === voxel_map_1.UNKNOWN)
        return 'unknown space';
    if (s === voxel_map_1.OCCUPIED)
        return 'a mapped obstacle';
    const cells = Math.ceil(clearanceM / map.res);
    const layers = Math.ceil(clearanceZM / map.res);
    const ring = Math.ceil(knownRingM / map.res);
    for (let dk = -layers; dk <= layers; dk += 1) {
        for (let dj = -cells; dj <= cells; dj += 1) {
            for (let di = -cells; di <= cells; di += 1) {
                if (di * di + dj * dj > cells * cells)
                    continue;
                const v = map.stateAt([p[0] + di * map.res, p[1] + dj * map.res, p[2] + dk * map.res]);
                if (v === voxel_map_1.OCCUPIED)
                    return 'a mapped obstacle';
                if (knownRing && dk === 0 && v === voxel_map_1.UNKNOWN && di * di + dj * dj <= ring * ring)
                    return 'unknown space beside the path';
            }
        }
    }
    return null;
}
/** @description Check whether any arm link segment passes through the floor, mapped obstacles, or unknown space. */
function checkArmConfigurationCollision(pts, map, heldDoor, contact, selfBubbleM) {
    const base = pts[0];
    const inHeldDoor = (p) => heldDoor.some((s) => p[0] >= s.min[0] - 0.06 && p[0] <= s.max[0] + 0.06 && p[1] >= s.min[1] - 0.06 && p[1] <= s.max[1] + 0.06 && p[2] >= s.min[2] && p[2] <= s.max[2]);
    for (let i = 1; i < pts.length; i += 1) {
        const a = pts[i - 1];
        const b = pts[i];
        const n = Math.max(1, Math.ceil((0, vec_1.distance)(a, b) / 0.05));
        for (let k = i === 1 ? n : 1; k <= n; k += 1) {
            const p = [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n, a[2] + ((b[2] - a[2]) * k) / n];
            if (p[2] < 0.02)
                return 'the floor';
            if (inHeldDoor(p))
                continue;
            if (contact && (0, vec_1.distance)(p, contact.center) <= contact.radius)
                continue;
            const s = map.stateAt(p);
            if (s === voxel_map_1.OCCUPIED)
                return `a mapped obstacle at (${(0, vec_1.round)(p[0], 2)}, ${(0, vec_1.round)(p[1], 2)}, ${(0, vec_1.round)(p[2], 2)})`;
            if (s === voxel_map_1.UNKNOWN && (0, vec_1.distance)(p, base) > selfBubbleM)
                return `unknown space at (${(0, vec_1.round)(p[0], 2)}, ${(0, vec_1.round)(p[1], 2)}, ${(0, vec_1.round)(p[2], 2)})`;
        }
    }
    return null;
}
/** @description Interpolate joint space between `from` and `to` and return the first colliding sample, if any. */
function checkJointSweepCollision(from, to, stepRad, check) {
    const span = Math.max(...to.map((v, i) => Math.abs(v - from[i])));
    const n = Math.max(1, Math.ceil(span / stepRad));
    for (let k = 1; k < n; k += 1) {
        const hit = check(from.map((v, i) => v + ((to[i] - v) * k) / n));
        if (hit)
            return hit;
    }
    return null;
}
/** @description Compute the next drone frontier exploration goal and flyable legs in the discovered map. */
function computeExplorationGoal(map, fence, here, alt, clearanceM, clearanceZM, knownRingM, backoutM, sensorSet, topsFootprintM, topsMinGainCells, scannedFrom) {
    const flight = map.flightGrid(alt, clearanceM, knownRingM, clearanceZM);
    const unknown = sensorSet.frontier === 'tops' ? map.topUnknownGrid() : map.unknownGrid(alt, knownRingM);
    insetByFence(flight, fence, unknown);
    openBubble(flight, here, backoutM);
    if (sensorSet.frontier === 'tops') {
        const gain = (0, explore_1.gainFrontier)(flight, unknown, here, Math.round(topsFootprintM / flight.res), topsMinGainCells, 2, scannedFrom.map((p) => ({ x: p[0], y: p[1] })));
        if (!gain)
            return null;
        const legs = (0, occupancy_grid_1.simplifyPath)(flight, gain.path, true).slice(1).map((q) => [q.x, q.y, alt]);
        return { point: [gain.goal.x, gain.goal.y, alt], legs: legs.length ? legs : [[gain.goal.x, gain.goal.y, alt]], frontierCount: gain.frontierCount };
    }
    const goal = (0, explore_1.nextFrontier)(flight, unknown, here);
    if (!goal)
        return null;
    const p = (0, explore_1.standBack)(goal);
    const end = goal.path.findIndex((q) => q.x === p.x && q.y === p.y);
    const legs = (0, occupancy_grid_1.simplifyPath)(flight, goal.path.slice(0, end + 1), true).slice(1).map((q) => [q.x, q.y, alt]);
    return { point: [p.x, p.y, alt], legs: legs.length ? legs : [[p.x, p.y, alt]], frontierCount: goal.frontierCount };
}
/** @description Compute flyable waypoints through known-free cells from `here` to `target`. */
function computeFlightLegs(map, fence, here, target, clearanceM, clearanceZM, knownRingM, backoutM) {
    const flight = map.flightGrid(target[2], clearanceM, knownRingM, clearanceZM);
    insetByFence(flight, fence);
    openBubble(flight, here, backoutM);
    const path = (0, occupancy_grid_1.planPath)(flight, here, { x: target[0], y: target[1] });
    if (!path)
        return [target];
    const pts = (0, occupancy_grid_1.simplifyPath)(flight, path, true).slice(1);
    if (!pts.length)
        return [target];
    const legs = pts.map((p) => [p.x, p.y, target[2]]);
    legs[legs.length - 1] = target;
    return legs;
}
/** @description Resolve the altitude-hold reading against floor or nearby discovered surface tops. */
function resolveAltitudeHoldZ(map, drone, hitT, drop) {
    const candidates = [0];
    const [i0, j0] = map.toCell([drone.x, drone.y, 0]);
    for (let dj = -1; dj <= 1; dj += 1)
        for (let di = -1; di <= 1; di += 1) {
            const i = i0 + di;
            const j = j0 + dj;
            if (i < 0 || j < 0 || i >= map.nx || j >= map.ny)
                continue;
            const t = map.topWithClearance(j * map.nx + i);
            if (Number.isFinite(t) && t > 0)
                candidates.push(t);
        }
    let best = Number.NaN;
    let bestGap = 0.5;
    for (const t of candidates) {
        const z = hitT + drop + t;
        const gap = Math.abs(z - drone.z);
        if (gap < bestGap) {
            bestGap = gap;
            best = z;
        }
    }
    return Number.isNaN(best) ? null : best;
}
//# sourceMappingURL=sim-helpers.js.map