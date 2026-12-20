"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.stowSteps = exports.StepIds = exports.MAX_WORK_REACH = exports.SHELF_LIFT = exports.DOOR_ARC_STEP = exports.backOff = exports.toolLevel = exports.toolDown = exports.CARRY_CLEARANCE = exports.APPROACH_CLEARANCE = exports.WORK_LIFT_Z = void 0;
exports.gridWithDoors = gridWithDoors;
exports.driveLegs = driveLegs;
exports.placementSlots = placementSlots;
exports.slotsNearest = slotsNearest;
exports.planClearSceneSurface = planClearSceneSurface;
exports.findStandoff = findStandoff;
exports.discoveredSlots = discoveredSlots;
exports.planExplore = planExplore;
exports.discoveredPickSteps = discoveredPickSteps;
exports.surveySurfaceSteps = surveySurfaceSteps;
exports.discoveredPlaceSteps = discoveredPlaceSteps;
exports.planClearSurface = planClearSurface;
exports.reachableSlot = reachableSlot;
exports.towardArmBase = towardArmBase;
exports.lineSteps = lineSteps;
exports.carryPose = carryPose;
exports.planFetchFromAppliance = planFetchFromAppliance;
const arm_model_1 = require("../arm/arm-model");
const grasp_geometry_1 = require("../arm/grasp-geometry");
const world_sim_1 = require("../sim/world-sim");
const occupancy_grid_1 = require("../world/occupancy-grid");
const scene_1 = require("../world/scene");
const corner_survey_1 = require("./corner-survey");
const wide_door_1 = require("./wide-door");
/** @description The lift height the arm works from (m). */
exports.WORK_LIFT_Z = 0.85;
/** @description Approach height above an object before descending (m). */
exports.APPROACH_CLEARANCE = 0.15;
/** @description Lift height after a grasp before moving (m). */
exports.CARRY_CLEARANCE = 0.12;
/** @description Tool-down pose over a point: roll π makes the tool z point at the floor. */
const toolDown = (x, y, z, yaw) => ({ x, y, z, roll: Math.PI, pitch: 0, yaw });
exports.toolDown = toolDown;
/** @description Tool-level pose: roll −π/2 makes the tool z horizontal, pointing along (−sin yaw, cos yaw). */
const toolLevel = (x, y, z, yaw) => ({ x, y, z, roll: -Math.PI / 2, pitch: 0, yaw });
exports.toolLevel = toolLevel;
/** @description A level pose backed off along its own tool axis by `d` metres (positive = away from the target). */
const backOff = (p, d) => ({ ...p, x: p.x + d * Math.sin(p.yaw), y: p.y - d * Math.cos(p.yaw) });
exports.backOff = backOff;
/** @description Door-arc waypoint spacing (rad). */
exports.DOOR_ARC_STEP = Math.PI / 18;
/** @description Height above the shelf a fetched object is lifted before it is drawn out (m). */
exports.SHELF_LIFT = 0.03;
/** @description Farthest horizontal distance from the arm base a tool-down grasp is planned at (m); the solver converges reliably to here. */
exports.MAX_WORK_REACH = 0.56;
/** @description Sequential step ids. */
class StepIds {
    n = 0;
    next(prefix) { this.n += 1; return `${prefix}-${String(this.n).padStart(3, '0')}`; }
}
exports.StepIds = StepIds;
/**
 * @description The navigation grid as it will be with appliance doors at given angles — what a
 * plan must route against for the drives it makes AFTER it has opened a door.
 */
function gridWithDoors(sim, doorAngles) {
    const scene = JSON.parse(JSON.stringify(sim.scene));
    for (const a of scene.appliances)
        if (a.id in doorAngles)
            a.angle = doorAngles[a.id];
    return (0, occupancy_grid_1.buildGrid)(scene.room, (0, scene_1.sceneSolids)(scene));
}
/**
 * @description Straight driving legs from a pose to a zone standoff: A* over the grid, simplified
 * by line of sight; each leg ends facing the next, the last at the standoff heading. Pass the
 * door angles the plan will have set by then so the legs avoid an open door.
 * @param sim - The world (its grid).
 * @param from - Start pose.
 * @param to - The standoff.
 * @returns The legs.
 */
function driveLegs(sim, from, to, doorAngles = {}) {
    const grid = Object.keys(doorAngles).length ? gridWithDoors(sim, doorAngles) : sim.grid;
    const path = (0, occupancy_grid_1.planPath)(grid, from, to);
    if (!path)
        throw new Error(`no drivable path from (${from.x.toFixed(2)}, ${from.y.toFixed(2)}) to (${to.x.toFixed(2)}, ${to.y.toFixed(2)})`);
    const pts = (0, occupancy_grid_1.simplifyPath)(grid, path);
    const legs = [];
    for (let i = 1; i < pts.length; i += 1) {
        const last = i === pts.length - 1;
        const yaw = last ? to.yaw : Math.atan2(pts[i + 1].y - pts[i].y, pts[i + 1].x - pts[i].x);
        legs.push({ x: pts[i].x, y: pts[i].y, yaw });
    }
    if (!legs.length)
        legs.push({ x: to.x, y: to.y, yaw: to.yaw });
    return legs;
}
/** @description Free placement slots across a surface for a class, left to right, 15 cm pitch, avoiding occupied ones. */
function placementSlots(scene, surface, cls) {
    const size = scene_1.OBJECT_CLASSES[cls].size;
    const pitch = Math.max(size.l, 0.12) + 0.03;
    const y = (surface.area.minY + surface.area.maxY) / 2;
    const slots = [];
    for (let x = surface.area.minX + size.l / 2 + 0.01; x <= surface.area.maxX - size.l / 2; x += pitch)
        slots.push({ x, y });
    const occupied = (0, scene_1.objectsOn)(scene, surface.id);
    return slots.filter((p) => !occupied.some((o) => Math.hypot(o.pose.x - p.x, o.pose.y - p.y) < pitch * 0.9));
}
/** @description Slots ordered nearest-first to where the arm base sits at a standoff — the reachable ones come first. */
function slotsNearest(slots, standoff) {
    const ax = standoff.x + world_sim_1.ARM_MOUNT_X * Math.cos(standoff.yaw);
    const ay = standoff.y + world_sim_1.ARM_MOUNT_X * Math.sin(standoff.yaw);
    return [...slots].sort((p, q) => Math.hypot(p.x - ax, p.y - ay) - Math.hypot(q.x - ax, q.y - ay));
}
/** @description Steps that survey a zone from the drone with expectations. */
function surveySteps(ids, zone, present, absent, label) {
    return [
        { id: ids.next('drone'), kind: 'drone.goto', label: `fly to the ${zone.name} vantage`, target: zone.droneVantage },
        { id: ids.next('scan'), kind: 'drone.scan', label: 'register the drone against the map before it looks' },
        { id: ids.next('drone'), kind: 'drone.observe', label, zoneId: zone.id, pitch: zone.dronePitch, yaw: zone.droneYaw, expectPresent: present, expectAbsent: absent },
    ];
}
/** @description Steps that pick one object from above. */
function pickSteps(ids, o) {
    const yaw = o.pose.yaw;
    const size = scene_1.OBJECT_CLASSES[o.cls].size;
    const contact = Math.max(size.l, size.w) / 2 + 0.04;
    return [
        { id: ids.next('arm'), kind: 'arm.move', label: `approach above ${o.id}`, target: (0, exports.toolDown)(o.pose.x, o.pose.y, o.pose.z + exports.APPROACH_CLEARANCE, yaw), expectedForceN: 0 },
        { id: ids.next('arm'), kind: 'arm.move', label: `descend onto ${o.id}`, target: (0, exports.toolDown)(o.pose.x, o.pose.y, o.pose.z, yaw), expectedForceN: 0, contactRadius: contact },
        { id: ids.next('arm'), kind: 'arm.grasp', label: `grasp ${o.id}`, objectId: o.id },
        { id: ids.next('arm'), kind: 'arm.move', label: `lift ${o.id} clear`, target: (0, exports.toolDown)(o.pose.x, o.pose.y, o.pose.z + exports.CARRY_CLEARANCE, yaw), expectedForceN: 0, contactRadius: contact },
        { id: ids.next('arm'), kind: 'arm.joints', label: 'tuck for carrying', q: [...arm_model_1.READY_Q] },
    ];
}
/** @description Steps that place a held object at a slot. */
function placeSteps(ids, o, surface, slot) {
    const z = (0, scene_1.restingZ)(o.cls, surface.z) + 0.005;
    return [
        { id: ids.next('arm'), kind: 'arm.move', label: `approach above the ${surface.name} slot`, target: (0, exports.toolDown)(slot.x, slot.y, z + exports.APPROACH_CLEARANCE, 0), expectedForceN: 0 },
        { id: ids.next('arm'), kind: 'arm.move', label: `lower ${o.id} onto the ${surface.name}`, target: (0, exports.toolDown)(slot.x, slot.y, z, 0), expectedForceN: 0 },
        { id: ids.next('arm'), kind: 'arm.release', label: `release ${o.id}`, surfaceId: surface.id },
        { id: ids.next('arm'), kind: 'arm.move', label: 'retract', target: (0, exports.toolDown)(slot.x, slot.y, z + exports.APPROACH_CLEARANCE, 0), expectedForceN: 0, contactRadius: exports.APPROACH_CLEARANCE + scene_1.OBJECT_CLASSES[o.cls].size.h + 0.08 },
        { id: ids.next('arm'), kind: 'arm.joints', label: 'ready pose', q: [...arm_model_1.READY_Q] },
    ];
}
/**
 * @description Plan "clear every object on one SCENE surface onto another" by zone id — the
 * scripted kitchen variant kept for the appliance work and comparison; it reads the hidden
 * scene, so it is not what the discovered-world task does.
 * @param sim - The current world (read only; the plan is rehearsed on a clone by the validator).
 * @param fromZoneId - Zone whose surface is cleared.
 * @param toZoneId - Zone whose surface receives the objects.
 * @returns The plan.
 */
function planClearSceneSurface(sim, fromZoneId, toZoneId) {
    const scene = sim.scene;
    const from = (0, scene_1.zoneById)(scene, fromZoneId);
    const to = (0, scene_1.zoneById)(scene, toZoneId);
    const fromSurface = (0, scene_1.surfaceById)(scene, from.surfaceId);
    const toSurface = (0, scene_1.surfaceById)(scene, to.surfaceId);
    const objects = (0, scene_1.objectsOn)(scene, fromSurface.id).filter((o) => !(0, scene_1.isEnclosed)(scene, o)).sort((a, b) => a.id.localeCompare(b.id));
    if (!objects.length)
        throw new Error(`nothing to move: ${fromSurface.name} holds no reachable object`);
    const ids = new StepIds();
    const steps = [{ id: ids.next('drone'), kind: 'drone.takeoff', label: 'drone takes off' }];
    steps.push(...surveySteps(ids, from, objects.map((o) => o.id), [], `survey the ${from.name}: expect ${objects.length} object(s)`));
    steps.push({ id: ids.next('base'), kind: 'base.lift', label: 'stow the lift for travel', z: sim.baseLimits.liftMin });
    steps.push({ id: ids.next('base'), kind: 'arm.joints', label: 'fold the arm', q: [...arm_model_1.STOW_Q] });
    let basePose = sim.basePose();
    const slots = slotsNearest(placementSlots(scene, toSurface, objects[0].cls), to.standoff);
    if (slots.length < objects.length)
        throw new Error(`${toSurface.name} has ${slots.length} free slot(s) for ${objects.length} object(s)`);
    /** A standoff searched in the discovered grid for a point, falling back to the zone's declared one. */
    const standoffFor = (p, fallback) => { try {
        return findStandoff(sim, p, basePose);
    }
    catch {
        return fallback;
    } };
    objects.forEach((o, i) => {
        const pickAt = standoffFor({ x: o.pose.x, y: o.pose.y }, from.standoff);
        steps.push({ id: ids.next('base'), kind: 'base.drive', label: `drive to the ${from.name}`, legs: driveLegs(sim, basePose, pickAt) });
        basePose = pickAt;
        steps.push({ id: ids.next('base'), kind: 'base.lift', label: 'raise the lift to work', z: exports.WORK_LIFT_Z });
        steps.push({ id: ids.next('arm'), kind: 'arm.joints', label: 'ready pose', q: [...arm_model_1.READY_Q] });
        steps.push(...pickSteps(ids, o));
        const placeAt = standoffFor(slots[i], to.standoff);
        steps.push({ id: ids.next('base'), kind: 'base.drive', label: `carry ${o.id} to the ${to.name} (lifted: slow)`, legs: driveLegs(sim, basePose, placeAt) });
        basePose = placeAt;
        steps.push(...placeSteps(ids, o, toSurface, slots[i]));
        steps.push({ id: ids.next('arm'), kind: 'arm.joints', label: 'fold the arm', q: [...arm_model_1.STOW_Q] });
        steps.push({ id: ids.next('base'), kind: 'base.lift', label: 'stow the lift for travel', z: sim.baseLimits.liftMin });
    });
    steps.push(...surveySteps(ids, to, objects.map((o) => o.id), [], `verify the ${to.name}: expect ${objects.length} object(s)`));
    steps.push(...surveySteps(ids, from, [], objects.map((o) => o.id), `verify the ${from.name} is clear`));
    steps.push({ id: ids.next('drone'), kind: 'drone.goto', label: 'return above the pad', target: [scene.droneHome[0], scene.droneHome[1], sim.droneLimits.cruiseAlt] });
    steps.push({ id: ids.next('drone'), kind: 'drone.land', label: 'drone lands' });
    steps.push({ id: ids.next('base'), kind: 'base.drive', label: 'return to park', legs: driveLegs(sim, basePose, scene.basePark) });
    const summary = [
        `${objects.length} object(s) on the ${fromSurface.name} → ${toSurface.name}: ${objects.map((o) => o.id).join(', ')}.`,
        `Drone surveys first and verifies both surfaces at the end; the arm grasps from above and carries at the lifted speed limit.`,
        `${steps.length} steps; every kinetic step is re-validated live against the fence, the keep-out and the tip budget.`,
    ];
    return { task: 'clear-surface', title: `Clear the ${fromSurface.name} onto the ${toSurface.name}`, steps, summary };
}
/** @description Where a machine can park to work on a point: free in the discovered grid, facing it, within reach. */
function findStandoff(sim, target, from, opts = {}) {
    const radii = opts.radii ?? [0.55, 0.62, 0.70, 0.76, 0.80];
    const preferredReach = opts.preferredReach ?? 0.45;
    const maxReachM = opts.maxReach ?? exports.MAX_WORK_REACH;
    const candidates = [];
    for (const d of radii)
        for (let k = 0; k < 24; k += 1) {
            const yaw = (2 * Math.PI * k) / 24;
            candidates.push({ x: target.x - d * Math.cos(yaw), y: target.y - d * Math.sin(yaw), yaw });
        }
    const reach = (p) => {
        const ax = p.x + world_sim_1.ARM_MOUNT_X * Math.cos(p.yaw);
        const ay = p.y + world_sim_1.ARM_MOUNT_X * Math.sin(p.yaw);
        return Math.hypot(target.x - ax, target.y - ay);
    };
    const free = candidates.filter((p) => (0, occupancy_grid_1.isFree)(sim.grid, p) && reach(p) >= 0.25 && reach(p) <= maxReachM);
    // Comfortable reach first (the arm works best around 0.45 m out), then the shortest drive.
    free.sort((a, b) => Math.abs(reach(a) - preferredReach) - Math.abs(reach(b) - preferredReach) || Math.hypot(a.x - from.x, a.y - from.y) - Math.hypot(b.x - from.x, b.y - from.y));
    if (!free.length)
        throw new Error(`no free standoff around (${target.x.toFixed(2)}, ${target.y.toFixed(2)}) in the discovered map — explore more, or the area is blocked`);
    return free[0];
}
/** @description Free slots on a discovered surface for an object of a given extent, nearest a standoff first. */
function discoveredSlots(sim, surface, extent, near) {
    const margin = extent / 2 + 0.04;
    const columns = new Set(surface.columns);
    const map = sim.world.map;
    const others = sim.world.objectsOn(surface.id);
    const slots = [];
    for (let x = surface.bbox.minX + margin; x <= surface.bbox.maxX - margin; x += 0.10)
        for (let y = surface.bbox.minY + margin; y <= surface.bbox.maxY - margin; y += 0.10) {
            let inside = true;
            for (const [dx, dy] of [[-margin, -margin], [margin, -margin], [-margin, margin], [margin, margin], [0, 0]])
                if (!columns.has(map.column(x + dx, y + dy))) {
                    inside = false;
                    break;
                }
            if (!inside)
                continue;
            // Two clear columns between things, or the next scan reads them as one bump.
            if (others.some((o) => Math.hypot(o.centroid[0] - x, o.centroid[1] - y) < margin + Math.max(o.size.l, o.size.w) / 2 + 0.10))
                continue;
            slots.push({ x, y });
        }
    return slotsNearest(slots, near);
}
function planExplore(sim, maxScans = 12, opts = {}) {
    const ids = new StepIds();
    const home = sim.scene.droneHome;
    const steps = [
        ...(opts.droneFirst ? [] : [{ id: ids.next('scan'), kind: 'rover.scan', label: 'base LiDAR sweep' }]),
        { id: ids.next('scan'), kind: 'drone.scan', label: opts.droneFirst ? 'drone LiDAR sweep from the pad — the upward ranger clears the climb' : 'drone LiDAR sweep from the pad' },
        { id: ids.next('drone'), kind: 'drone.takeoff', label: 'drone takes off' },
        { id: ids.next('scan'), kind: 'drone.scan', label: 'drone LiDAR sweep at altitude' },
        { id: ids.next('drone'), kind: 'drone.explore', label: `explore frontier to frontier (up to ${maxScans} scans)`, maxScans },
        { id: ids.next('drone'), kind: 'drone.goto', label: 'return above the pad', target: [home[0], home[1], sim.droneLimits.cruiseAlt] },
        { id: ids.next('drone'), kind: 'drone.land', label: 'drone lands' },
    ];
    const opening = opts.droneFirst
        ? 'The machine starts knowing nothing and the rover stays parked: the drone maps the room alone. Its upward ranger clears the column it climbs through; every sweep is registered against the map it has already built before it is integrated, so its pose is an estimate kept honest by its own LiDAR; the rover\'s base LiDAR fills the low band later as it works.'
        : 'The machine starts knowing nothing. The base LiDAR and the drone map the room; surfaces and objects are discovered from the map, not from a file.';
    return { task: 'explore', title: opts.droneFirst ? 'Explore the room — drone first' : 'Explore the room', steps, summary: [opening, `Up to ${maxScans} drone scans, frontier to frontier; the drone only flies through space it has already seen free.`] };
}
/** @description Pick steps for a discovered object: look, scan, approach from above, descend (touching only the target), grasp, lift, tuck. */
function discoveredPickSteps(ids, o, standoff, liftZ = exports.WORK_LIFT_Z) {
    const [x, y, z] = o.centroid;
    const top = o.max[2];
    const graspZ = Math.max(z, 0.03);
    const contact = Math.max(o.size.l, o.size.w) / 2 + 0.04;
    return [
        { id: ids.next('arm'), kind: 'arm.move', label: `look at ${o.id} with the wrist camera`, target: (0, exports.toolDown)(x, y, top + 0.35, 0), expectedForceN: 0 },
        { id: ids.next('scan'), kind: 'wrist.scan', label: `wrist depth picture of ${o.id}` },
        { id: ids.next('arm'), kind: 'arm.move', label: `approach above ${o.id}`, target: (0, exports.toolDown)(x, y, top + exports.APPROACH_CLEARANCE, 0), expectedForceN: 0 },
        { id: ids.next('arm'), kind: 'arm.move', label: `descend onto ${o.id}`, target: (0, exports.toolDown)(x, y, graspZ, 0), expectedForceN: 0, contactRadius: contact },
        { id: ids.next('arm'), kind: 'arm.grasp', label: `grasp ${o.id}`, objectId: '*' },
        { id: ids.next('arm'), kind: 'arm.move', label: `lift ${o.id} clear`, target: (0, exports.toolDown)(x, y, top + exports.CARRY_CLEARANCE, 0), expectedForceN: 0, contactRadius: contact },
        { id: ids.next('arm'), kind: 'arm.move', label: 'tuck for carrying', target: carryPose(standoff, liftZ), expectedForceN: 0 },
    ];
}
/** @description Survey a discovered surface with the wrist camera from 45 cm above a reachable point on it, so what the drone missed is mapped before anything is picked. */
function surveySurfaceSteps(ids, s, at) {
    return [
        { id: ids.next('arm'), kind: 'arm.move', label: `look over ${s.label ?? s.id} with the wrist camera`, target: (0, exports.toolDown)(at.x, at.y, s.z + 0.45, 0), expectedForceN: 0 },
        { id: ids.next('scan'), kind: 'wrist.scan', label: `wrist depth picture of ${s.label ?? s.id}` },
    ];
}
/** @description Place steps onto a discovered surface slot, then look at what was placed. */
function discoveredPlaceSteps(ids, o, surface, slot, standoff, liftZ = exports.WORK_LIFT_Z) {
    const z = surface.z + o.size.h / 2 + 0.005;
    return [
        { id: ids.next('arm'), kind: 'arm.move', label: `approach above the ${surface.label ?? surface.id} slot`, target: (0, exports.toolDown)(slot.x, slot.y, z + exports.APPROACH_CLEARANCE, 0), expectedForceN: 0 },
        { id: ids.next('arm'), kind: 'arm.move', label: `lower ${o.id} onto ${surface.label ?? surface.id}`, target: (0, exports.toolDown)(slot.x, slot.y, z, 0), expectedForceN: 0 },
        { id: ids.next('arm'), kind: 'arm.release', label: `release ${o.id}`, surfaceId: '*' },
        { id: ids.next('arm'), kind: 'arm.move', label: 'retract', target: (0, exports.toolDown)(slot.x, slot.y, z + 0.35, 0), expectedForceN: 0, contactRadius: 0.35 + o.size.h + 0.08 },
        { id: ids.next('scan'), kind: 'wrist.scan', label: 'wrist depth picture of the placed object' },
        { id: ids.next('arm'), kind: 'arm.move', label: 'tool back ahead of the base', target: carryPose(standoff, liftZ), expectedForceN: 0 },
    ];
}
/**
 * @description Plan "clear every discovered object on one discovered surface onto another". Drafted
 * against the map: standoffs are searched in the discovered grid, slots on the discovered surface,
 * grasps at discovered centroids; each pick and place is preceded and followed by a wrist scan and
 * the drone verifies both surfaces by scanning at the end.
 * @param sim - The current world.
 * @param fromId - A discovered surface id (e.g. `surf-4`).
 * @param toId - A discovered surface id.
 * @returns The plan.
 */
function planClearSurface(sim, fromId, toId) {
    const world = sim.world;
    const from = world.surface(fromId);
    const to = world.surface(toId);
    if (!from)
        throw new Error(`no discovered surface ${fromId} — explore first`);
    if (!to)
        throw new Error(`no discovered surface ${toId} — explore first`);
    const objects = [...world.objectsOn(fromId)].sort((a, b) => a.id.localeCompare(b.id));
    if (!objects.length)
        throw new Error(`nothing discovered on ${from.label ?? fromId}`);
    const ids = new StepIds();
    const steps = [...(0, exports.stowSteps)(ids, sim)];
    let basePose = sim.basePose();
    const placed = [];
    const skipped = [];
    const preLook = from.nearWall && !from.closeLookDone ? (0, corner_survey_1.closeLookSteps)(ids, sim, from, basePose) : null;
    if (preLook) {
        steps.push(...preLook.steps);
        basePose = preLook.endPose;
    }
    let surveyed = Boolean(preLook);
    objects.forEach((o) => {
        const geom = (0, grasp_geometry_1.canTopDownGrasp)(o);
        if (!geom.ok) {
            skipped.push({ id: o.id, reason: geom.reason ?? 'exceeds gripper stroke' });
            return;
        }
        let standoff;
        try {
            standoff = findStandoff(sim, { x: o.centroid[0], y: o.centroid[1] }, basePose);
        }
        catch (error) {
            skipped.push({ id: o.id, reason: error instanceof Error ? error.message : String(error) });
            return;
        }
        const index = surveyed ? 1 : 0;
        surveyed = true;
        steps.push({ id: ids.next('base'), kind: 'base.drive', label: `drive to ${o.id} (${o.guess})`, legs: driveLegs(sim, basePose, standoff) });
        basePose = standoff;
        steps.push({ id: ids.next('scan'), kind: 'rover.scan', label: 'base LiDAR sweep at the standoff' });
        steps.push({ id: ids.next('base'), kind: 'base.lift', label: 'raise the lift to work', z: exports.WORK_LIFT_Z });
        if (index === 0)
            steps.push(...surveySurfaceSteps(ids, from, { x: o.centroid[0], y: o.centroid[1] }), ...surveySurfaceSteps(ids, from, { x: (o.centroid[0] + from.centroid[0]) / 2, y: (o.centroid[1] + from.centroid[1]) / 2 }));
        steps.push(...discoveredPickSteps(ids, o, standoff));
        const extent = Math.max(o.size.l, o.size.w);
        const chosen = reachableSlot(sim, discoveredSlots(sim, to, extent, basePose).filter((s) => !placed.some((p) => Math.hypot(p.x - s.x, p.y - s.y) < (extent + p.extent) / 2 + 0.14)), basePose);
        if (!chosen)
            throw new Error(`${to.label ?? toId} has no free slot for ${o.id} that the arm can reach from the discovered map`);
        const { slot, standoff: toStandoff } = chosen;
        placed.push({ x: slot.x, y: slot.y, extent });
        steps.push({ id: ids.next('base'), kind: 'base.drive', label: `carry ${o.id} to ${to.label ?? toId} (lifted: slow)`, legs: driveLegs(sim, basePose, toStandoff) });
        basePose = toStandoff;
        steps.push(...discoveredPlaceSteps(ids, o, to, slot, toStandoff));
        steps.push(...(0, exports.stowSteps)(ids, sim));
    });
    const moved = objects.length - skipped.length;
    if (!moved)
        throw new Error(`no graspable reachable object on ${from.label ?? fromId}: ${skipped.map((s) => `${s.id} (${s.reason})`).join('; ')}`);
    steps.push(...verifyBySurveySteps(ids, sim, from, to, moved, skipped.length));
    steps.push({ id: ids.next('base'), kind: 'base.drive', label: 'return to park', legs: driveLegs(sim, basePose, sim.scene.basePark) });
    return { task: 'clear-surface', title: `Clear ${from.label ?? fromId} onto ${to.label ?? toId}`, steps, summary: clearSurfaceSummary(objects, skipped, steps.length, Boolean(preLook)) };
}
/** @description The first slot (nearest first) that has a standoff the base can reach in the discovered map — a slot at the back of a deep counter is free but useless. */
function reachableSlot(sim, slots, from, opts) {
    for (const slot of slots) {
        try {
            return { slot, standoff: findStandoff(sim, slot, from, opts) };
        }
        catch { /* try the next slot */ }
    }
    return null;
}
/** @description The verification tail of a discovered-id plan: the drone scans the destination and the source, the map must agree with the counts, then it returns and lands. */
function verifyBySurveySteps(ids, sim, from, to, moved, left) {
    const above = (s) => [s.centroid[0], s.centroid[1] - 0.3, sim.droneLimits.cruiseAlt];
    const name = (s) => s.label ?? s.id;
    return [
        { id: ids.next('drone'), kind: 'drone.takeoff', label: 'drone takes off to verify' },
        { id: ids.next('drone'), kind: 'drone.goto', label: `fly over ${name(to)}`, target: above(to) },
        { id: ids.next('scan'), kind: 'drone.scan', label: 'scan the destination' },
        { id: ids.next('check'), kind: 'world.expect', label: `expect ${moved} object(s) on ${name(to)}`, surfaceId: to.id, minObjects: moved },
        { id: ids.next('drone'), kind: 'drone.goto', label: `fly over ${name(from)}`, target: above(from) },
        { id: ids.next('scan'), kind: 'drone.scan', label: 'scan the source' },
        { id: ids.next('check'), kind: 'world.expect', label: left ? `expect at most ${left} object(s) left on ${name(from)}` : `expect ${name(from)} clear`, surfaceId: from.id, maxObjects: left },
        { id: ids.next('drone'), kind: 'drone.goto', label: 'return above the pad', target: [sim.scene.droneHome[0], sim.scene.droneHome[1], sim.droneLimits.cruiseAlt] },
        { id: ids.next('drone'), kind: 'drone.land', label: 'drone lands' },
    ];
}
/** @description The human-readable summary of a discovered-id clear-surface plan. */
function clearSurfaceSummary(objects, skipped, stepCount, closeLook = false) {
    const moved = objects.filter((o) => !skipped.some((s) => s.id === o.id));
    return [
        `${moved.length} of ${objects.length} discovered object(s) planned: ${moved.map((o) => `${o.id} (${o.guess})`).join(', ')}.`,
        ...(closeLook ? ['Wall-adjacent source surface: starts with a low, close wrist-camera look from two standoffs along the far edge.'] : []),
        ...(skipped.length ? [`Left where they are — ${skipped.map((s) => `${s.id} (${s.reason})`).join('; ')}.`] : []),
        'Every target is a mapped centroid; every standoff and slot was searched in the discovered map; the wrist camera looks before and after each grasp; the drone re-scans both surfaces at the end.',
        `${stepCount} steps.`,
    ];
}
/** @description After the delivery: back beside the door, push it shut (single- or two-stage), stow, verify the delivery by drone, bring the drone home. */
function closeDoorAndVerifySteps(ids, sim, a, o, to, doorStandoff, from, open, stage2) {
    const door = a.door;
    const steps = stage2
        ? (0, wide_door_1.wideCloseDoorSteps)(ids, sim, a, doorStandoff, stage2.standoff, stage2.stage1Rad, stage2.targetRad, from, swingDoorSteps)
        : [
            { id: ids.next('base'), kind: 'base.drive', label: `return beside the ${a.name} door`, legs: driveLegs(sim, from, doorStandoff, open) },
            { id: ids.next('base'), kind: 'base.lift', label: 'raise the lift to the handle', z: exports.WORK_LIFT_Z },
            ...swingDoorSteps(ids, a, open[a.id] ?? door.maxOpen, 0, 'push', doorStandoff),
            ...(0, exports.stowSteps)(ids, sim),
        ];
    steps.push(...surveySteps(ids, to, [o.id], [], `verify ${o.id} on the ${to.name}`));
    steps.push({ id: ids.next('drone'), kind: 'drone.goto', label: 'return above the pad', target: [sim.scene.droneHome[0], sim.scene.droneHome[1], sim.droneLimits.cruiseAlt] });
    steps.push({ id: ids.next('drone'), kind: 'drone.land', label: 'drone lands' });
    return steps;
}
/** @description The handle pose (tool level, pointing into the door) at a swing angle. */
function handlePose(a, angle) {
    const g = (0, scene_1.handleGrasp)(a.door, angle);
    return (0, exports.toolLevel)(g.point[0], g.point[1], g.point[2], g.yaw);
}
/**
 * @description Steps that swing a held door from one angle to another along the handle arc, one
 * waypoint per {@link DOOR_ARC_STEP}. The first waypoint off the seal carries the seal force;
 * every other waypoint the swing force — the numbers the tip budget is checked against.
 */
function doorArcSteps(ids, a, from, to, verb) {
    const door = a.door;
    const n = Math.max(1, Math.ceil(Math.abs(to - from) / exports.DOOR_ARC_STEP));
    const steps = [];
    for (let k = 1; k <= n; k += 1) {
        const angle = from + ((to - from) * k) / n;
        const force = k === 1 && from === 0 ? door.sealForceN : door.swingForceN;
        steps.push({ id: ids.next('arm'), kind: 'arm.move', label: `${verb} the ${a.name} door to ${Math.round((angle * 180) / Math.PI)}°`, target: handlePose(a, angle), expectedForceN: force });
    }
    return steps;
}
/**
 * @description A pose moved `d` metres toward the arm base of a parked machine (the arm base is
 * {@link ARM_MOUNT_X} ahead of the base origin). Approaching and retracting along this line always
 * shortens the reach, whatever way the door has swung.
 */
function towardArmBase(p, standoff, d) {
    const ax = standoff.x + world_sim_1.ARM_MOUNT_X * Math.cos(standoff.yaw);
    const ay = standoff.y + world_sim_1.ARM_MOUNT_X * Math.sin(standoff.yaw);
    const len = Math.hypot(ax - p.x, ay - p.y) || 1;
    return { ...p, x: p.x + ((ax - p.x) / len) * d, y: p.y + ((ay - p.y) / len) * d };
}
/**
 * @description The tool's way in to (and out from) a handle at a swing angle: a point just beyond
 * the door's free end on the handle side, then a point 6 cm off the handle, then the grasp. The
 * arm always rounds the free end — never the panel — whichever way the door has swung.
 */
function doorWaypoints(a, angle) {
    const door = a.door;
    const d = (0, scene_1.doorDirection)(door, angle);
    const n = (0, scene_1.doorNormal)(door, angle);
    const g = (0, scene_1.handleGrasp)(door, angle);
    const fx = door.hinge.x + door.width * d[0];
    const fy = door.hinge.y + door.width * d[1];
    return {
        beyond: (0, exports.toolLevel)(fx + 0.12 * d[0] + 0.10 * n[0], fy + 0.12 * d[1] + 0.10 * n[1], door.handleZ, g.yaw),
        near: (0, exports.toolLevel)(g.point[0] + 0.06 * n[0], g.point[1] + 0.06 * n[1], g.point[2], g.yaw),
        grasp: (0, exports.toolLevel)(g.point[0], g.point[1], g.point[2], g.yaw),
    };
}
/**
 * @description A straight Cartesian move broken into legs of at most `stepM`, so each joint-space
 * sweep between consecutive targets stays close to the line. Used for transitions beside
 * obstacles, where a single long joint interpolation would arc the tool through them.
 */
function lineSteps(ids, from, to, label, stepM = 0.10) {
    const n = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z) / stepM));
    const steps = [];
    for (let k = 1; k <= n; k += 1) {
        const t = k / n;
        const target = { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t, z: from.z + (to.z - from.z) * t, roll: to.roll, pitch: to.pitch, yaw: from.yaw + (to.yaw - from.yaw) * t };
        steps.push({ id: ids.next('arm'), kind: 'arm.move', label: n === 1 ? label : `${label} (${k}/${n})`, target, expectedForceN: 0 });
    }
    return steps;
}
/** @description Take the handle at the door's current angle, swing it to `to`, let go and back out around the free end, tucking the tool ahead of the base on the way in and out. */
function swingDoorSteps(ids, a, from, to, verb, standoff) {
    const start = doorWaypoints(a, from);
    const end = doorWaypoints(a, to);
    const tuck = carryPose(standoff, exports.WORK_LIFT_Z);
    return [
        { id: ids.next('arm'), kind: 'arm.move', label: 'tool ahead of the base', target: tuck, expectedForceN: 0 },
        ...lineSteps(ids, tuck, start.beyond, `round the ${a.name} door's free end`),
        { id: ids.next('arm'), kind: 'arm.move', label: `approach the ${a.name} handle`, target: start.near, expectedForceN: 0, contactRadius: 0.10 },
        { id: ids.next('arm'), kind: 'arm.move', label: `reach the ${a.name} handle`, target: start.grasp, expectedForceN: 0, contactRadius: 0.10 },
        { id: ids.next('arm'), kind: 'arm.grasp-handle', label: `take the ${a.name} handle`, applianceId: a.id },
        ...doorArcSteps(ids, a, from, to, verb),
        { id: ids.next('arm'), kind: 'arm.release-handle', label: `let go of the ${a.name} handle`, applianceId: a.id },
        { id: ids.next('arm'), kind: 'arm.move', label: 'back off the handle', target: end.near, expectedForceN: 0, contactRadius: 0.22 },
        { id: ids.next('arm'), kind: 'arm.move', label: `clear the ${a.name} door's free end`, target: end.beyond, expectedForceN: 0 },
        ...lineSteps(ids, end.beyond, tuck, 'tool back ahead of the base'),
    ];
}
/** @description A compact travelling pose for a level-held object: 0.25 m ahead of the arm base, 0.35 m above the carriage, tool pointing forward. */
function carryPose(standoff, liftZ) {
    const ax = standoff.x + world_sim_1.ARM_MOUNT_X * Math.cos(standoff.yaw);
    const ay = standoff.y + world_sim_1.ARM_MOUNT_X * Math.sin(standoff.yaw);
    return (0, exports.toolLevel)(ax + 0.25 * Math.cos(standoff.yaw), ay + 0.25 * Math.sin(standoff.yaw), liftZ + 0.35, standoff.yaw - Math.PI / 2);
}
/** @description Steps that take an object from a shelf with a level (front) grasp, draw it out and tuck it for travel. */
function shelfPickSteps(ids, o, standoff, liftZ) {
    const at = (0, exports.toolLevel)(o.pose.x, o.pose.y, o.pose.z, standoff.yaw - Math.PI / 2);
    const approach = (0, exports.backOff)(at, 0.15);
    return [
        { id: ids.next('arm'), kind: 'arm.move', label: `level the tool toward ${o.id}`, target: towardArmBase(approach, standoff, 0.30), expectedForceN: 0 },
        { id: ids.next('scan'), kind: 'wrist.scan', label: 'wrist depth picture into the opening' },
        // Tilt the wrist camera up (roll toward level lifts the tool axis): the arm will reach through the upper part of the opening.
        { id: ids.next('arm'), kind: 'arm.move', label: 'tilt the wrist camera up into the opening', target: { ...towardArmBase(approach, standoff, 0.30), roll: -Math.PI / 2 + 0.55 }, expectedForceN: 0 },
        { id: ids.next('scan'), kind: 'wrist.scan', label: 'wrist depth picture of the upper opening' },
        // And down: the space under the shelf lip behind the door line is where the forearm passes on the reach.
        { id: ids.next('arm'), kind: 'arm.move', label: 'tilt the wrist camera down into the opening', target: { ...towardArmBase(approach, standoff, 0.30), roll: -Math.PI / 2 - 0.55 }, expectedForceN: 0 },
        { id: ids.next('scan'), kind: 'wrist.scan', label: 'wrist depth picture of the lower opening' },
        { id: ids.next('arm'), kind: 'arm.move', label: `approach ${o.id} on the shelf`, target: approach, expectedForceN: 0 },
        { id: ids.next('scan'), kind: 'wrist.scan', label: `wrist depth picture of ${o.id} up close` },
        { id: ids.next('arm'), kind: 'arm.move', label: `reach ${o.id}`, target: at, expectedForceN: 0, contactRadius: 0.16 },
        { id: ids.next('arm'), kind: 'arm.grasp', label: `grasp ${o.id}`, objectId: o.id },
        { id: ids.next('arm'), kind: 'arm.move', label: `lift ${o.id} off the shelf`, target: { ...at, z: at.z + exports.SHELF_LIFT }, expectedForceN: 0, contactRadius: 0.12 },
        { id: ids.next('arm'), kind: 'arm.move', label: `draw ${o.id} out`, target: (0, exports.backOff)({ ...at, z: at.z + exports.SHELF_LIFT }, 0.30), expectedForceN: 0 },
        { id: ids.next('arm'), kind: 'arm.move', label: `tuck ${o.id} for travel`, target: carryPose(standoff, liftZ), expectedForceN: 0 },
    ];
}
/** @description Steps that set a level-held object down on a surface slot from the carry pose. */
function shelfPlaceSteps(ids, o, surface, slot, standoff) {
    const z = (0, scene_1.restingZ)(o.cls, surface.z) + 0.005;
    const yaw = standoff.yaw - Math.PI / 2;
    return [
        { id: ids.next('arm'), kind: 'arm.move', label: `approach above the ${surface.name} slot`, target: (0, exports.toolLevel)(slot.x, slot.y, z + exports.APPROACH_CLEARANCE, yaw), expectedForceN: 0 },
        { id: ids.next('arm'), kind: 'arm.move', label: `lower ${o.id} onto the ${surface.name}`, target: (0, exports.toolLevel)(slot.x, slot.y, z, yaw), expectedForceN: 0 },
        { id: ids.next('arm'), kind: 'arm.release', label: `release ${o.id}`, surfaceId: surface.id },
        { id: ids.next('arm'), kind: 'arm.move', label: 'retract', target: (0, exports.backOff)((0, exports.toolLevel)(slot.x, slot.y, z + exports.APPROACH_CLEARANCE, yaw), 0.15), expectedForceN: 0, contactRadius: 0.22 + scene_1.OBJECT_CLASSES[o.cls].size.h + 0.08 },
        { id: ids.next('arm'), kind: 'arm.move', label: 'draw the tool back', target: towardArmBase((0, exports.backOff)((0, exports.toolLevel)(slot.x, slot.y, z + exports.APPROACH_CLEARANCE, yaw), 0.15), standoff, 0.20), expectedForceN: 0 },
    ];
}
/** @description Park the machine for travel: arm folded, lift down. */
const stowSteps = (ids, sim) => [
    { id: ids.next('base'), kind: 'arm.joints', label: 'fold the arm', q: [...arm_model_1.STOW_Q] },
    { id: ids.next('base'), kind: 'base.lift', label: 'stow the lift for travel', z: sim.baseLimits.liftMin },
];
exports.stowSteps = stowSteps;
function resolveApplianceOrDoor(sim, id) {
    const found = sim.world.door(id);
    if (found) {
        const match = sim.scene.appliances.find((x) => {
            if (!x.door)
                return false;
            const g = (0, scene_1.handleGrasp)(x.door, x.angle).point;
            return Math.hypot(g[0] - found.handlePoint[0], g[1] - found.handlePoint[1]) <= 0.35
                && Math.hypot(x.door.hinge.x - found.hinge.x, x.door.hinge.y - found.hinge.y) <= 0.35;
        });
        if (!match)
            throw new Error(`discovered door ${id} does not match an openable appliance in this room`);
        return { appliance: match, discoveredDoor: found };
    }
    if (/^door-\d+$/.test(id))
        throw new Error(`door ${id} has not been discovered yet — explore the room first`);
    return { appliance: (0, scene_1.applianceById)(sim.scene, id), discoveredDoor: null };
}
function resolveDeliveryZone(sim, toId) {
    const direct = sim.scene.zones.find((z) => z.id === toId);
    if (direct)
        return direct;
    const sf = sim.world.surface(toId);
    if (sf) {
        const match = sim.scene.zones.find((z) => {
            const s = sim.scene.surfaces.find((x) => x.id === z.surfaceId);
            return s && !s.enclosedBy && Math.abs(s.z - sf.z) <= 0.08
                && sf.centroid[0] >= s.area.minX - 0.15 && sf.centroid[0] <= s.area.maxX + 0.15
                && sf.centroid[1] >= s.area.minY - 0.15 && sf.centroid[1] <= s.area.maxY + 0.15;
        });
        if (match)
            return match;
    }
    return (0, scene_1.zoneById)(sim.scene, toId);
}
/**
 * @description Plan "open an appliance (or discovered door id), fetch one object from inside it,
 * deliver it to a zone or discovered surface, and close the door". Supports optional `openAngleDeg`
 * up to 90° via coordinated two-stage base repositioning (BACKLOG B8).
 */
function planFetchFromAppliance(sim, applianceOrDoorId, objectId, toZoneId, opts) {
    const scene = sim.scene;
    const { appliance: a, discoveredDoor } = resolveApplianceOrDoor(sim, applianceOrDoorId);
    if (!a.door)
        throw new Error(`${a.name} has no door to open`);
    if (a.angle > 0.01)
        throw new Error(`${a.name} is already open (${Math.round((a.angle * 180) / Math.PI)}°); close it first`);
    const targetAngle = (0, wide_door_1.parseDoorOpenAngle)(a.door, opts?.openAngleDeg);
    const wide = targetAngle > a.door.maxOpen + 1e-6;
    const enclosedSurfaceIds = new Set(scene.surfaces.filter((s) => s.enclosedBy === a.id).map((s) => s.id));
    const o = (!objectId || objectId === 'auto')
        ? scene.objects.find((x) => x.location.kind === 'surface' && enclosedSurfaceIds.has(x.location.surfaceId))
        : (0, scene_1.objectById)(scene, objectId);
    if (!o || o.location.kind !== 'surface' || (0, scene_1.surfaceById)(scene, o.location.surfaceId).enclosedBy !== a.id) {
        throw new Error(`${objectId || 'no object'} is not inside the ${a.name}`);
    }
    const doorZone = scene.zones.find((z) => z.id === `${a.id}-door`);
    const insideZone = scene.zones.find((z) => z.id === a.id);
    if (!doorZone || !insideZone)
        throw new Error(`no standoffs declared for the ${a.name}`);
    const to = resolveDeliveryZone(sim, toZoneId);
    const toSurface = (0, scene_1.surfaceById)(scene, to.surfaceId);
    const slot = slotsNearest(placementSlots(scene, toSurface, o.cls), to.standoff)[0];
    if (!slot)
        throw new Error(`${toSurface.name} has no free slot`);
    const stage2 = wide ? { standoff: (0, wide_door_1.findWideDoorStandoff)(sim, a, wide_door_1.WIDE_DOOR_STAGE1_RAD, targetAngle, doorZone.standoff), stage1Rad: wide_door_1.WIDE_DOOR_STAGE1_RAD, targetRad: targetAngle } : undefined;
    const ids = new StepIds();
    const steps = [{ id: ids.next('drone'), kind: 'drone.takeoff', label: 'drone takes off' }];
    steps.push(...surveySteps(ids, to, [], [o.id], `survey the ${to.name}: ${o.id} not there yet`));
    steps.push(...(0, exports.stowSteps)(ids, sim));
    let basePose = sim.basePose();
    steps.push({ id: ids.next('base'), kind: 'base.drive', label: `drive beside the ${a.name} door`, legs: driveLegs(sim, basePose, doorZone.standoff) });
    basePose = doorZone.standoff;
    steps.push({ id: ids.next('base'), kind: 'base.lift', label: 'raise the lift to the handle', z: exports.WORK_LIFT_Z });
    if (stage2) {
        steps.push(...(0, wide_door_1.wideSwingDoorSteps)(ids, sim, a, doorZone.standoff, stage2.standoff, stage2.stage1Rad, stage2.targetRad, swingDoorSteps));
        basePose = stage2.standoff;
    }
    else {
        steps.push(...swingDoorSteps(ids, a, 0, targetAngle, 'pull', doorZone.standoff));
        steps.push(...(0, exports.stowSteps)(ids, sim));
    }
    const open = { [a.id]: targetAngle };
    if (stage2) {
        steps.push({ id: ids.next('base'), kind: 'base.drive', label: `square up outside the open ${a.name}`, legs: driveLegs(sim, basePose, doorZone.standoff, open) });
        basePose = doorZone.standoff;
    }
    steps.push({ id: ids.next('base'), kind: 'base.drive', label: `drive in front of the open ${a.name}`, legs: driveLegs(sim, basePose, insideZone.standoff, open) });
    basePose = insideZone.standoff;
    steps.push({ id: ids.next('scan'), kind: 'rover.scan', label: 'base LiDAR sweep at the opening' });
    steps.push({ id: ids.next('base'), kind: 'base.lift', label: 'raise the lift to the shelf', z: exports.WORK_LIFT_Z });
    steps.push(...shelfPickSteps(ids, o, insideZone.standoff, exports.WORK_LIFT_Z));
    steps.push({ id: ids.next('base'), kind: 'base.drive', label: `carry ${o.id} to the ${to.name} (lifted: slow)`, legs: driveLegs(sim, basePose, to.standoff, open) });
    basePose = to.standoff;
    steps.push(...shelfPlaceSteps(ids, o, toSurface, slot, to.standoff));
    steps.push(...(0, exports.stowSteps)(ids, sim));
    steps.push(...closeDoorAndVerifySteps(ids, sim, a, o, to, doorZone.standoff, basePose, open, stage2));
    basePose = doorZone.standoff;
    steps.push({ id: ids.next('base'), kind: 'base.drive', label: 'return to park', legs: driveLegs(sim, basePose, scene.basePark) });
    const doorTag = discoveredDoor
        ? `discovered door ${discoveredDoor.label ?? discoveredDoor.id} (estimated hinge (${discoveredDoor.hinge.x.toFixed(2)}, ${discoveredDoor.hinge.y.toFixed(2)}), handle z ${discoveredDoor.handleZ.toFixed(2)} m)`
        : `the ${a.name}`;
    const deg = Math.round((targetAngle * 180) / Math.PI);
    const summary = [
        `Open ${doorTag} (pull ${deg}°${stage2 ? ' via two-stage base repositioning' : ''} against a ${a.door.sealForceN} N seal at ${a.door.handleZ} m), take ${o.id} from the shelf, deliver it to the ${toSurface.name}, push the door shut.`,
        `Every pull waypoint is checked against the live tip budget; the door is a moving obstacle for the base, the arm and the drone.`,
        `${steps.length} steps; the drone verifies the delivery at the end.`,
    ];
    return { task: 'fetch-from-appliance', title: `Fetch ${o.id} via ${discoveredDoor ? (discoveredDoor.label ?? discoveredDoor.id) : a.name} (${deg}°) to the ${toSurface.name}`, steps, summary };
}
//# sourceMappingURL=skill-planner.js.map