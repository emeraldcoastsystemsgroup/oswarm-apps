
import { STOW_Q } from '../arm/arm-model';
import type { DriveGoal } from '../base/diff-drive';
import type { Pose2, Pose6 } from '../math/vec';
import { ARM_MOUNT_X, type WorldSim } from '../sim/world-sim';
import type { WallEdge } from '../world/discover';
import { isFree, planPath, simplifyPath, type Point2 } from '../world/occupancy-grid';
import { OCCUPIED } from '../world/voxel-map';
import type { DiscoveredSurface } from '../world/world-model';
import type { PlanStep, SkillPlan } from './skill-planner';

/** @description Minimal sequential step-id counter compatible with `StepIds`. */
export interface StepIdSource {
  next(prefix: string): string;
}

class LocalStepIds implements StepIdSource {
  private n = 0;
  next(prefix: string): string { this.n += 1; return `${prefix}-${String(this.n).padStart(3, '0')}`; }
}

/** @description Low wrist-camera height above the inspected surface plane (m). */
export const CLOSE_LOOK_HEIGHT_M = 0.31;
/** @description Minimum lateral separation between the two close-look standoffs (m). */
export const CLOSE_LOOK_MIN_SEPARATION_M = 0.28;
const MAX_REACH_M = 0.56;
const WORK_LIFT_MAX_M = 0.85;
const FALLBACK_EDGES: readonly WallEdge[] = ['north', 'south', 'east', 'west'];

/** @description Planar frame of a surface edge facing a wall: inward toward wall, along the edge. */
interface WallFrame {
  inward: [number, number];
  along: [number, number];
  yaw: number;
  spanMin: number;
  spanMax: number;
  openEdge: number;
  wallEdge: number;
  horiz: boolean;
}

/** @description Build planar geometry for a surface given the cardinal edge that sits near a wall. */
function wallFrame(surface: DiscoveredSurface, edge: WallEdge): WallFrame {
  const { minX, maxX, minY, maxY } = surface.bbox;
  if (edge === 'north') return { inward: [0, 1], along: [1, 0], yaw: Math.PI / 2, spanMin: minX, spanMax: maxX, openEdge: minY, wallEdge: maxY, horiz: true };
  if (edge === 'south') return { inward: [0, -1], along: [1, 0], yaw: -Math.PI / 2, spanMin: minX, spanMax: maxX, openEdge: maxY, wallEdge: minY, horiz: true };
  if (edge === 'east') return { inward: [1, 0], along: [0, 1], yaw: 0, spanMin: minY, spanMax: maxY, openEdge: minX, wallEdge: maxX, horiz: false };
  return { inward: [-1, 0], along: [0, 1], yaw: Math.PI, spanMin: minY, spanMax: maxY, openEdge: maxX, wallEdge: minX, horiz: false };
}

/** @description Convert `(alongPos, depthFromOpen)` in wall-frame coordinates to world `(x, y)`. */
function framePoint(f: WallFrame, alongPos: number, edgeCoord: number): Point2 {
  return f.horiz ? { x: alongPos, y: edgeCoord } : { x: edgeCoord, y: alongPos };
}

/** @description Low lift height that clears the surface rim while keeping the elbow compact under overhangs. */
export function closeLookLiftZ(sim: WorldSim, surface: DiscoveredSurface): number {
  return Math.min(WORK_LIFT_MAX_M, Math.max(sim.baseLimits.liftMin + 0.15, surface.z));
}

/** @description Wrist pose at `(camX, camY, camZ)` angled downward toward `target` on `surfaceZ`. */
export function angledWristPose(camX: number, camY: number, camZ: number, target: Point2, surfaceZ: number): Pose6 {
  const heading = Math.atan2(target.y - camY, target.x - camX);
  const horiz = Math.hypot(target.x - camX, target.y - camY);
  const tilt = Math.min(0.74, Math.max(0.55, Math.atan2(camZ - surfaceZ, Math.max(0.05, horiz))));
  return { x: camX, y: camY, z: camZ, roll: -Math.PI / 2 - tilt, pitch: 0, yaw: heading - Math.PI / 2 };
}

/** @description Straight simplified drive legs on the discovered grid. */
function surveyDriveLegs(sim: WorldSim, from: Pose2, to: Pose2): DriveGoal[] {
  const path = planPath(sim.grid, from, to);
  if (!path) throw new Error(`no drivable path from (${from.x.toFixed(2)}, ${from.y.toFixed(2)}) to (${to.x.toFixed(2)}, ${to.y.toFixed(2)})`);
  const pts: Point2[] = simplifyPath(sim.grid, path);
  const legs: DriveGoal[] = [];
  for (let i = 1; i < pts.length; i += 1) {
    const last = i === pts.length - 1;
    const yaw = last ? to.yaw : Math.atan2(pts[i + 1].y - pts[i].y, pts[i + 1].x - pts[i].x);
    legs.push({ x: pts[i].x, y: pts[i].y, yaw });
  }
  if (!legs.length) legs.push({ x: to.x, y: to.y, yaw: to.yaw });
  return legs;
}

/** @description Find a free reachable standoff facing `f.inward` near `anchor`, optionally separated from `avoid`. */
function pickStandoffFacing(sim: WorldSim, f: WallFrame, anchor: Point2, from: Pose2, avoid?: Pose2): Pose2 | null {
  const candidates: Pose2[] = [];
  for (const d of [0.64, 0.70, 0.76, 0.58, 0.82]) {
    for (const lat of [0, -0.06, 0.06, -0.12, 0.12, -0.18, 0.18, -0.24, 0.24]) {
      const x = anchor.x - f.inward[0] * d + f.along[0] * lat;
      const y = anchor.y - f.inward[1] * d + f.along[1] * lat;
      for (const dyaw of [0, -0.18, 0.18]) candidates.push({ x, y, yaw: f.yaw + dyaw });
    }
  }
  const reach = (p: Pose2): number => {
    const ax = p.x + ARM_MOUNT_X * Math.cos(p.yaw);
    const ay = p.y + ARM_MOUNT_X * Math.sin(p.yaw);
    return Math.hypot(anchor.x - ax, anchor.y - ay);
  };
  const valid = candidates.filter((p) => (
    isFree(sim.grid, p)
    && reach(p) >= 0.25 && reach(p) <= MAX_REACH_M
    && (!avoid || Math.hypot(p.x - avoid.x, p.y - avoid.y) >= CLOSE_LOOK_MIN_SEPARATION_M)
  ));
  valid.sort((a, b) => Math.abs(reach(a) - 0.46) - Math.abs(reach(b) - 0.46)
    || Math.hypot(a.x - from.x, a.y - from.y) - Math.hypot(b.x - from.x, b.y - from.y));
  for (const cand of valid) {
    if (planPath(sim.grid, from, cand)) return cand;
  }
  return null;
}

/**
 * @description Find two laterally separated reachable standoffs facing a surface's open edge
 * opposite its wall edge (BACKLOG B10).
 * @param sim - The current world (reads only the discovered grid).
 * @param surface - The discovered surface to inspect.
 * @param from - Starting rover pose (used to order standoffs nearest-first).
 * @returns The chosen wall edge and ordered pair of standoffs, or null if unreachable.
 */
export function twoLookStandoffs(
  sim: WorldSim,
  surface: DiscoveredSurface,
  from: Pose2,
): { edge: WallEdge; standoffs: [Pose2, Pose2] } | null {
  const edges: readonly WallEdge[] = surface.wallEdges.length ? surface.wallEdges : FALLBACK_EDGES;
  for (const edge of edges) {
    const f = wallFrame(surface, edge);
    const span = Math.max(0.1, f.spanMax - f.spanMin);
    const dir = f.inward[0] + f.inward[1];
    const openIn = f.openEdge + dir * 0.04;
    const leftAnchor = framePoint(f, f.spanMin + span * 0.18, openIn);
    const rightAnchor = framePoint(f, f.spanMin + span * 0.82, openIn);
    const first = pickStandoffFacing(sim, f, leftAnchor, from);
    if (!first) continue;
    const second = pickStandoffFacing(sim, f, rightAnchor, first, first);
    if (!second) continue;
    const ordered: [Pose2, Pose2] = Math.hypot(second.x - from.x, second.y - from.y) < Math.hypot(first.x - from.x, first.y - from.y)
      ? [second, first]
      : [first, second];
    return { edge, standoffs: ordered };
  }
  return null;
}

/** @description Choose a clear low camera vantage point and overhang-safe height above the open edge. */
function closeLookCameraPose(sim: WorldSim, f: WallFrame, surface: DiscoveredSurface, standoff: Pose2): { x: number; y: number; z: number } {
  const ax = standoff.x + ARM_MOUNT_X * Math.cos(standoff.yaw);
  const ay = standoff.y + ARM_MOUNT_X * Math.sin(standoff.yaw);
  const margin = Math.min(0.12, Math.max(0.04, (f.spanMax - f.spanMin) * 0.2));
  const clampedAlong = Math.max(f.spanMin + margin, Math.min(f.spanMax - margin, f.horiz ? ax : ay));
  const dir = f.inward[0] + f.inward[1];
  const defaultZ = surface.z + CLOSE_LOOK_HEIGHT_M;
  let pt: Point2 = { x: ax + 0.28 * f.inward[0], y: ay + 0.28 * f.inward[1] };
  for (let step = 0; step < 5; step += 1) {
    const cand = framePoint(f, clampedAlong, f.openEdge + dir * (0.00 - step * 0.05));
    if (Math.hypot(cand.x - ax, cand.y - ay) <= 0.50 && sim.world.map.stateAt([cand.x, cand.y, defaultZ]) !== OCCUPIED) { pt = cand; break; }
  }
  let camZ = defaultZ;
  for (let z = surface.z + 0.28; z <= defaultZ + 0.18; z += sim.world.map.res) {
    if (sim.world.map.stateAt([pt.x, pt.y, z]) === OCCUPIED || sim.world.map.stateAt([pt.x + dir * 0.05 * Math.abs(f.inward[0]), pt.y + dir * 0.05 * Math.abs(f.inward[1]), z]) === OCCUPIED) {
      camZ = Math.max(surface.z + 0.29, Math.min(defaultZ, z - 0.08));
      break;
    }
  }
  return { x: pt.x, y: pt.y, z: camZ };
}

/** @description Steps taken at one close-look standoff: register base, raise low lift, sweep straight and slightly inward along the wall, stow. */
function standoffLookSteps(
  ids: StepIdSource,
  sim: WorldSim,
  surface: DiscoveredSurface,
  edge: WallEdge,
  standoff: Pose2,
  index: number,
): PlanStep[] {
  const f = wallFrame(surface, edge);
  const liftZ = closeLookLiftZ(sim, surface);
  const cam = closeLookCameraPose(sim, f, surface, standoff);
  const ax = standoff.x + ARM_MOUNT_X * Math.cos(standoff.yaw);
  const ay = standoff.y + ARM_MOUNT_X * Math.sin(standoff.yaw);
  const readyZ = Math.min(liftZ + 0.36, Math.max(liftZ + 0.15, cam.z));
  const readyLow: Pose6 = { x: ax + 0.22 * Math.cos(standoff.yaw), y: ay + 0.22 * Math.sin(standoff.yaw), z: readyZ, roll: -Math.PI / 2, pitch: 0, yaw: standoff.yaw - Math.PI / 2 };
  const dir = f.inward[0] + f.inward[1];
  const camAlong = f.horiz ? cam.x : cam.y;
  const targets = [
    framePoint(f, camAlong, f.wallEdge - dir * 0.12),
    framePoint(f, camAlong, f.wallEdge - dir * 0.04),
  ];
  const name = surface.label ?? surface.id;
  const steps: PlanStep[] = [
    { id: ids.next('scan'), kind: 'rover.scan', label: `base LiDAR sweep at close-look standoff ${index + 1}` },
    { id: ids.next('base'), kind: 'base.lift', label: 'set lift for low close look', z: liftZ },
    { id: ids.next('arm'), kind: 'arm.move', label: `ready low wrist view for ${name}`, target: readyLow, expectedForceN: 0 },
  ];
  targets.forEach((target, ci) => {
    steps.push(
      { id: ids.next('arm'), kind: 'arm.move', label: `low close look ${index + 1}.${ci + 1} into ${name} ${edge} wall corner`, target: angledWristPose(cam.x, cam.y, cam.z, target, surface.z), expectedForceN: 0 },
      { id: ids.next('scan'), kind: 'wrist.scan', label: `wrist depth picture ${index + 1}.${ci + 1} of ${name} along ${edge} wall` },
    );
  });
  steps.push(
    { id: ids.next('arm'), kind: 'arm.move', label: 'pull wrist camera back clear of rim', target: readyLow, expectedForceN: 0 },
    { id: ids.next('base'), kind: 'arm.joints', label: 'fold the arm', q: [...STOW_Q] },
    { id: ids.next('base'), kind: 'base.lift', label: 'stow the lift for travel', z: sim.baseLimits.liftMin },
  );
  return steps;
}

/**
 * @description Build the full two-standoff low, close wrist-camera inspection sequence for a
 * wall-adjacent surface (BACKLOG B10). Returns null when two free standoffs cannot be found.
 */
export function closeLookSteps(
  ids: StepIdSource,
  sim: WorldSim,
  surface: DiscoveredSurface,
  fromPose: Pose2,
): { steps: PlanStep[]; endPose: Pose2; standoffs: [Pose2, Pose2]; edge: WallEdge } | null {
  const pair = twoLookStandoffs(sim, surface, fromPose);
  if (!pair) return null;
  const [st1, st2] = pair.standoffs;
  const name = surface.label ?? surface.id;
  const steps: PlanStep[] = [
    { id: ids.next('base'), kind: 'base.drive', label: `drive to close-look standoff 1 for ${name}`, legs: surveyDriveLegs(sim, fromPose, st1) },
    ...standoffLookSteps(ids, sim, surface, pair.edge, st1, 0),
    { id: ids.next('base'), kind: 'base.drive', label: `drive to close-look standoff 2 for ${name}`, legs: surveyDriveLegs(sim, st1, st2) },
    ...standoffLookSteps(ids, sim, surface, pair.edge, st2, 1),
  ];
  return { steps, endPose: st2, standoffs: pair.standoffs, edge: pair.edge };
}

/**
 * @description Plan "survey a discovered surface with a low, close wrist-camera look from two
 * standoffs" (BACKLOG B10). Designed to inspect wall-adjacent surfaces before drafting
 * `clear-surface` against them so corner objects missed by high-altitude drone LiDAR are mapped.
 * @param sim - The current world.
 * @param surfaceId - A discovered elevated surface id (e.g. `surf-10`).
 * @returns The skill plan.
 */
export function planSurfaceSurvey(sim: WorldSim, surfaceId: string): SkillPlan {
  const surface = sim.world.surface(surfaceId);
  if (!surface) throw new Error(`no discovered surface ${surfaceId || '(empty)'} — explore first`);
  if (surface.z <= 0.15) throw new Error(`cannot run an elevated close look over floor surface ${surface.label ?? surface.id}`);
  const ids = new LocalStepIds();
  const steps: PlanStep[] = [
    { id: ids.next('base'), kind: 'arm.joints', label: 'fold the arm', q: [...STOW_Q] },
    { id: ids.next('base'), kind: 'base.lift', label: 'stow the lift for travel', z: sim.baseLimits.liftMin },
  ];
  const look = closeLookSteps(ids, sim, surface, sim.basePose());
  if (!look) throw new Error(`no two free standoffs found around ${surface.label ?? surface.id} in the discovered map — explore more`);
  steps.push(...look.steps);
  steps.push({ id: ids.next('base'), kind: 'base.drive', label: 'return to park', legs: surveyDriveLegs(sim, look.endPose, sim.scene.basePark) });
  const name = surface.label ?? surface.id;
  const wallText = surface.nearWall
    ? `${name} sits within ${Math.round((surface.wallGapM ?? 0) * 100)} cm of the ${surface.wallEdges.join('/')} wall.`
    : `${name} is not flagged within 15 cm of a wall, running requested two-standoff close look along its ${look.edge} edge.`;
  return {
    task: 'survey-surface',
    title: `Close look over ${name} (2 standoffs)`,
    steps,
    summary: [
      wallText,
      'Schedules a low, close wrist-camera sweep from two laterally separated standoffs into both far-wall corners before drafting clear-surface.',
      `${steps.length} steps.`,
    ],
  };
}
