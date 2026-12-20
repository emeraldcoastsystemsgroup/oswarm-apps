
import { ikSolutions } from '../arm/inverse-kinematics';
import { STOW_Q } from '../arm/arm-model';
import { fromPose, multiply, rotationRpy, translation } from '../math/transform';
import { type Pose2, type Pose6 } from '../math/vec';
import { isFree, planPath } from '../world/occupancy-grid';
import { doorDirection, doorNormal, doorSlices, handleGrasp, type Appliance, type ApplianceDoor } from '../world/scene';
import { ARM_MOUNT_X, type WorldSim } from '../sim/world-sim';
import { carryPose, driveLegs, gridWithDoors, stowSteps, toolLevel, WORK_LIFT_Z, type PlanStep, type StepIds } from './skill-planner';

/** @description First-stage handoff angle (48°, cleanly inside single-standoff `maxOpen = 0.87 rad`). */
export const WIDE_DOOR_STAGE1_RAD = 0.84;
/** @description Maximum door swing supported by the two-stage wide-swing planner (degrees). */
export const WIDE_DOOR_MAX_DEG = 90;

const STAGE2_ARC_STEP_RAD = 0.14;
const BASE_CLEARANCE_M = 0.42;
const MOUNT_CLEARANCE_M = 0.24;
const TUCK_CLEARANCE_M = 0.10;

/**
 * @description Validate an optional requested door opening angle in degrees against the door's
 * threshold and wide-swing capability, returning radians. Omitted defaults to `door.maxOpen`.
 */
export function parseDoorOpenAngle(door: ApplianceDoor, openAngleDeg?: number): number {
  if (openAngleDeg === undefined || openAngleDeg === null) return door.maxOpen;
  if (typeof openAngleDeg !== 'number' || !Number.isFinite(openAngleDeg)) {
    throw new Error('openAngleDeg must be a finite number in degrees');
  }
  const minDeg = Math.round((door.openThreshold * 180) / Math.PI);
  const maxRad = door.maxWideOpen ?? door.maxOpen;
  const maxDeg = Math.round((maxRad * 180) / Math.PI);
  if (openAngleDeg < minDeg || openAngleDeg > maxDeg) {
    throw new Error(`openAngleDeg must be between ${minDeg} and ${maxDeg} degrees for this door`);
  }
  return Math.min(maxRad, (openAngleDeg * Math.PI) / 180);
}

function worldToArmAt(standoff: Pose2, liftZ: number, pose: Pose6): ReturnType<typeof multiply> {
  const inv = multiply(translation(-ARM_MOUNT_X, 0, 0), multiply(rotationRpy(0, 0, -standoff.yaw), translation(-standoff.x, -standoff.y, -liftZ)));
  return multiply(inv, fromPose(pose));
}

function stage2Waypoints(door: ApplianceDoor, stage1Rad: number, targetRad: number, standoff: Pose2): Pose6[] {
  const pts: Pose6[] = [carryPose(standoff, WORK_LIFT_Z)];
  const addEnd = (ang: number): void => {
    const d = doorDirection(door, ang);
    const n = doorNormal(door, ang);
    const g = handleGrasp(door, ang);
    const fx = door.hinge.x + door.width * d[0];
    const fy = door.hinge.y + door.width * d[1];
    pts.push(
      toolLevel(fx + 0.12 * d[0] + 0.10 * n[0], fy + 0.12 * d[1] + 0.10 * n[1], door.handleZ, g.yaw),
      toolLevel(g.point[0] + 0.06 * n[0], g.point[1] + 0.06 * n[1], g.point[2], g.yaw),
      toolLevel(g.point[0], g.point[1], g.point[2], g.yaw),
    );
  };
  addEnd(stage1Rad);
  const nSteps = Math.max(2, Math.ceil(Math.abs(targetRad - stage1Rad) / STAGE2_ARC_STEP_RAD));
  for (let k = 1; k < nSteps; k += 1) {
    const ang = stage1Rad + ((targetRad - stage1Rad) * k) / nSteps;
    const g = handleGrasp(door, ang);
    pts.push(toolLevel(g.point[0], g.point[1], g.point[2], g.yaw));
  }
  addEnd(targetRad);
  return pts;
}

function clearOfSweptDoor(door: ApplianceDoor, cand: Pose2, stage1Rad: number, targetRad: number): boolean {
  const ax = cand.x + ARM_MOUNT_X * Math.cos(cand.yaw);
  const ay = cand.y + ARM_MOUNT_X * Math.sin(cand.yaw);
  const tuck = carryPose(cand, WORK_LIFT_Z);
  for (let k = 0; k <= 6; k += 1) {
    const ang = stage1Rad + ((targetRad - stage1Rad) * k) / 6;
    for (const s of doorSlices(door, ang, 'door')) {
      const dist = (px: number, py: number): number => Math.hypot(px - Math.max(s.min[0], Math.min(px, s.max[0])), py - Math.max(s.min[1], Math.min(py, s.max[1])));
      if (dist(cand.x, cand.y) < BASE_CLEARANCE_M) return false;
      if (dist(ax, ay) < MOUNT_CLEARANCE_M || dist(tuck.x, tuck.y) < TUCK_CLEARANCE_M) return false;
    }
  }
  return true;
}

/** @description Handle-side signed clearance (metres) of arm mount and tucked tool pose from the door plane at `ang`. */
function handleSideMargin(door: ApplianceDoor, cand: Pose2, ang: number): number {
  const n = doorNormal(door, ang);
  const ax = cand.x + ARM_MOUNT_X * Math.cos(cand.yaw);
  const ay = cand.y + ARM_MOUNT_X * Math.sin(cand.yaw);
  const tuck = carryPose(cand, WORK_LIFT_Z);
  const mountClear = (ax - door.hinge.x) * n[0] + (ay - door.hinge.y) * n[1];
  const tuckClear = (tuck.x - door.hinge.x) * n[0] + (tuck.y - door.hinge.y) * n[1];
  return Math.min(mountClear, tuckClear);
}

function stage2Reachable(sim: WorldSim, door: ApplianceDoor, stage1Rad: number, targetRad: number, cand: Pose2): boolean {
  let qPrev = [...STOW_Q];
  for (const wp of stage2Waypoints(door, stage1Rad, targetRad, cand)) {
    const res = ikSolutions(sim.armSpec, worldToArmAt(cand, WORK_LIFT_Z, wp), qPrev);
    if (!res.solutions.length) return false;
    qPrev = res.solutions[0].q;
  }
  return true;
}

/**
 * @description Find a drivable, collision-free Stage 2 base standoff on the handle side of the
 * door from which the arm reaches every waypoint of the wide swing (`stage1Rad -> targetRad`)
 * with valid IK and without reaching across the open panel.
 */
export function findWideDoorStandoff(sim: WorldSim, a: Appliance, stage1Rad: number, targetRad: number, from: Pose2): Pose2 {
  const door = a.door as NonNullable<Appliance['door']>;
  const g1 = handleGrasp(door, stage1Rad);
  const g2 = handleGrasp(door, targetRad);
  const midX = (g1.point[0] + g2.point[0]) / 2;
  const midY = (g1.point[1] + g2.point[1]) / 2;
  const d2 = doorDirection(door, targetRad);
  const parallelYaw = Math.atan2(-d2[1], -d2[0]);
  const grid1 = gridWithDoors(sim, { [a.id]: stage1Rad });
  const grid2 = gridWithDoors(sim, { [a.id]: targetRad });

  let best: { pose: Pose2; score: number } | null = null;
  for (let dx = -1.14; dx <= 0.96; dx += 0.06) {
    for (let dy = -1.14; dy <= 0.66; dy += 0.06) {
      const x = Math.round((midX + dx) * 100) / 100;
      const y = Math.round((midY + dy) * 100) / 100;
      const dMid = Math.hypot(midX - x, midY - y);
      if (dMid < 0.45 || dMid > 1.00 || !isFree(grid1, { x, y }) || !isFree(grid2, { x, y })) continue;
      if (!planPath(grid1, from, { x, y })) continue;
      const aim = Math.atan2(midY - y, midX - x);
      for (const yaw of [parallelYaw, aim, aim + 0.15, aim + 0.30, aim + 0.45, aim - 0.20]) {
        const cand: Pose2 = { x, y, yaw };
        const margin = Math.min(handleSideMargin(door, cand, stage1Rad), handleSideMargin(door, cand, targetRad));
        if (margin < 0.08 || !clearOfSweptDoor(door, cand, stage1Rad, targetRad)) continue;
        if (!stage2Reachable(sim, door, stage1Rad, targetRad, cand)) continue;
        const score = Math.hypot(cand.x - from.x, cand.y - from.y) * 0.3 + Math.abs(dMid - 0.65) - Math.min(0.35, margin) * 2.0;
        if (!best || score < best.score) best = { pose: cand, score };
      }
    }
  }
  if (!best) throw new Error(`no reachable Stage 2 wide-swing standoff for ${a.id} (${Math.round((targetRad * 180) / Math.PI)}°)`);
  return best.pose;
}

type SwingFn = (ids: StepIds, a: Appliance, from: number, to: number, verb: string, standoff: Pose2) => PlanStep[];

/** @description Two-stage wide door open (`0 -> stage1 -> target`) with stowed base repositioning. */
export function wideSwingDoorSteps(
  ids: StepIds,
  sim: WorldSim,
  a: Appliance,
  doorStandoff: Pose2,
  stage2Standoff: Pose2,
  stage1Rad: number,
  targetRad: number,
  swing: SwingFn,
): PlanStep[] {
  return [
    ...swing(ids, a, 0, stage1Rad, 'pull', doorStandoff),
    ...stowSteps(ids, sim),
    { id: ids.next('base'), kind: 'base.drive', label: `reposition base for wide ${Math.round((targetRad * 180) / Math.PI)}° swing`, legs: driveLegs(sim, doorStandoff, stage2Standoff, { [a.id]: stage1Rad }) },
    { id: ids.next('base'), kind: 'base.lift', label: 'raise lift for Stage 2 wide pull', z: WORK_LIFT_Z },
    ...swing(ids, a, stage1Rad, targetRad, 'pull', stage2Standoff),
    ...stowSteps(ids, sim),
  ];
}

/** @description Two-stage wide door close (`target -> stage1 -> 0`) with stowed base repositioning. */
export function wideCloseDoorSteps(
  ids: StepIds,
  sim: WorldSim,
  a: Appliance,
  doorStandoff: Pose2,
  stage2Standoff: Pose2,
  stage1Rad: number,
  targetRad: number,
  fromPose: Pose2,
  swing: SwingFn,
): PlanStep[] {
  return [
    { id: ids.next('base'), kind: 'base.drive', label: `return to wide-swing standoff for ${a.name} door`, legs: driveLegs(sim, fromPose, stage2Standoff, { [a.id]: targetRad }) },
    { id: ids.next('base'), kind: 'base.lift', label: 'raise lift to close Stage 2', z: WORK_LIFT_Z },
    ...swing(ids, a, targetRad, stage1Rad, 'push', stage2Standoff),
    ...stowSteps(ids, sim),
    { id: ids.next('base'), kind: 'base.drive', label: `reposition beside ${a.name} door for final close`, legs: driveLegs(sim, stage2Standoff, doorStandoff, { [a.id]: stage1Rad }) },
    { id: ids.next('base'), kind: 'base.lift', label: 'raise lift to shut the door', z: WORK_LIFT_Z },
    ...swing(ids, a, stage1Rad, 0, 'push', doorStandoff),
    ...stowSteps(ids, sim),
  ];
}
