
import { canTopDownGrasp } from '../arm/grasp-geometry';
import type { DriveGoal } from '../base/diff-drive';
import type { Pose2, Vec3 } from '../math/vec';
import { DRONE_KNOWN_RING_M, type WorldSim } from '../sim/world-sim';
import { isFree, lineClear, planPath, simplifyPath, type Grid, type Point2 } from '../world/occupancy-grid';
import type { DiscoveredObject, DiscoveredSurface } from '../world/world-model';
import {
  discoveredPickSteps, discoveredPlaceSteps, discoveredSlots, findStandoff, reachableSlot,
  StepIds, stowSteps, surveySurfaceSteps, WORK_LIFT_Z,
  type PlanStep, type SkillPlan, type StandoffOptions,
} from './skill-planner';

/** @description Surfaces at or below this height (m) are treated as floor surfaces. */
export const FLOOR_MAX_Z = 0.15;

/** @description True when a discovered surface lies at floor height. */
export const isFloorSurface = (s: DiscoveredSurface): boolean => s.z <= FLOOR_MAX_Z;

/** @description Base lift height (m) for picking or placing at a given support height. */
export const liftZFor = (surfaceZ: number, sim: WorldSim): number => (surfaceZ <= FLOOR_MAX_Z ? sim.baseLimits.liftMin : WORK_LIFT_Z);

/** @description Closer standoff bounds for floor-level grasps where the arm reaches straight down. */
export const standoffOptsFor = (surfaceZ: number): StandoffOptions | undefined => (surfaceZ <= FLOOR_MAX_Z
  ? { preferredReach: 0.35, maxReach: 0.44, radii: [0.50, 0.55, 0.60, 0.64] }
  : undefined);

/** @description Every discovered object resting on a discovered floor surface, ordered deterministically. */
export function discoveredFloorObjects(sim: WorldSim): DiscoveredObject[] {
  return sim.world.objects
    .filter((o) => {
      const s = sim.world.surface(o.surfaceId);
      return o.supportZ <= FLOOR_MAX_Z || (s !== null && isFloorSurface(s));
    })
    .sort((a, b) => a.id.localeCompare(b.id));
}

/** @description One placed-slot reservation so multi-object plans keep clearance between drops. */
interface PlacedSlot { x: number; y: number; extent: number }

/** @description One source surface checked by the drone at the end of a plan. */
interface SourceCheck { surface: DiscoveredSurface; vantageTarget: Point2; maxObjects: number }

/** @description A flyable drone vantage near `target` inside the room fence at cruise altitude. */
function flyableVantage(sim: WorldSim, target: Point2): Vec3 {
  const room = sim.scene.room;
  const cruise = sim.droneLimits.cruiseAlt;
  const clampX = (v: number): number => Math.min(room.maxX - 0.55, Math.max(room.minX + 0.55, v));
  const clampY = (v: number): number => Math.min(room.maxY - 0.55, Math.max(room.minY + 0.55, v));
  const fg = sim.world.map.flightGrid(cruise, sim.droneClearanceM, DRONE_KNOWN_RING_M, sim.droneClearanceZM);
  const offsets: readonly [number, number][] = [
    [0, -0.3], [0, 0], [0, 0.3], [-0.3, 0], [0.3, 0],
    [-0.45, -0.45], [0.45, -0.45], [-0.45, 0.45], [0.45, 0.45], [0, -0.6], [0, 0.6],
  ];
  for (const [dx, dy] of offsets) {
    const x = clampX(target.x + dx); const y = clampY(target.y + dy);
    if (isFree(fg, { x, y })) return [x, y, cruise];
  }
  return [clampX(target.x), clampY(target.y), cruise];
}

/** @description Drone verification tail: scan the destination and every touched source surface, then land. */
function verifyDiscoveredMoves(
  ids: StepIds,
  sim: WorldSim,
  to: DiscoveredSurface,
  toTarget: Point2,
  toMinObjects: number,
  sources: readonly SourceCheck[],
): PlanStep[] {
  const name = (s: DiscoveredSurface): string => s.label ?? s.id;
  const steps: PlanStep[] = [
    { id: ids.next('drone'), kind: 'drone.takeoff', label: 'drone takes off to verify' },
    { id: ids.next('drone'), kind: 'drone.goto', label: `fly over ${name(to)}`, target: flyableVantage(sim, toTarget) },
    { id: ids.next('scan'), kind: 'drone.scan', label: 'scan the destination' },
    { id: ids.next('check'), kind: 'world.expect', label: `expect at least ${toMinObjects} object(s) on ${name(to)}`, surfaceId: to.id, minObjects: toMinObjects },
  ];
  for (const src of sources) {
    steps.push(
      { id: ids.next('drone'), kind: 'drone.goto', label: `fly over ${name(src.surface)}`, target: flyableVantage(sim, src.vantageTarget) },
      { id: ids.next('scan'), kind: 'drone.scan', label: `scan ${name(src.surface)}` },
      { id: ids.next('check'), kind: 'world.expect', label: src.maxObjects ? `expect at most ${src.maxObjects} object(s) left on ${name(src.surface)}` : `expect ${name(src.surface)} clear`, surfaceId: src.surface.id, maxObjects: src.maxObjects },
    );
  }
  steps.push(
    { id: ids.next('drone'), kind: 'drone.goto', label: 'return above the pad', target: [sim.scene.droneHome[0], sim.scene.droneHome[1], sim.droneLimits.cruiseAlt] },
    { id: ids.next('drone'), kind: 'drone.land', label: 'drone lands' },
  );
  return steps;
}

/** @description True when a straight leg from every free point within base arrival tolerance around `a` clears `b`. */
function legClearWithTolerance(grid: Grid, a: Point2, b: Point2): boolean {
  if (!lineClear(grid, a, b, true)) return false;
  for (const [dx, dy] of [[-0.035, 0], [0.035, 0], [0, -0.035], [0, 0.035], [-0.03, -0.03], [0.03, 0.03], [-0.03, 0.03], [0.03, -0.03]]) {
    const p = { x: a.x + dx, y: a.y + dy };
    if (isFree(grid, p) && !lineClear(grid, p, b)) return false;
  }
  return true;
}

/** @description Tolerance-safe drive legs so a 3 cm arrival offset at a standoff never grazes an obstacle corner. */
function safeDriveLegs(sim: WorldSim, from: Pose2, to: Pose2): DriveGoal[] {
  const grid = sim.grid;
  const path = planPath(grid, from, to);
  if (!path) throw new Error(`no drivable path from (${from.x.toFixed(2)}, ${from.y.toFixed(2)}) to (${to.x.toFixed(2)}, ${to.y.toFixed(2)})`);
  const pts: Point2[] = [path[0]];
  let i = 0;
  while (i < path.length - 1) {
    let j = path.length - 1;
    while (j > i + 1 && !legClearWithTolerance(grid, path[i], path[j])) j -= 1;
    pts.push(path[j]);
    i = j;
  }
  const simplified = pts.length > 2 ? pts : simplifyPath(grid, path, true);
  const legs: DriveGoal[] = [];
  for (let k = 1; k < simplified.length; k += 1) {
    const last = k === simplified.length - 1;
    const yaw = last ? to.yaw : Math.atan2(simplified[k + 1].y - simplified[k].y, simplified[k + 1].x - simplified[k].x);
    legs.push({ x: simplified[k].x, y: simplified[k].y, yaw });
  }
  if (!legs.length) legs.push({ x: to.x, y: to.y, yaw: to.yaw });
  return legs;
}

/** @description Steps to pick one discovered object from `from` and place it onto `to`. */
function pickAndPlaceOne(
  ids: StepIds,
  sim: WorldSim,
  o: DiscoveredObject,
  from: DiscoveredSurface,
  to: DiscoveredSurface,
  basePose: Pose2,
  placed: PlacedSlot[],
  surveyFrom: boolean,
): { steps: PlanStep[]; basePose: Pose2; slot: Point2 } {
  const geom = canTopDownGrasp(o);
  if (!geom.ok) throw new Error(geom.reason ?? `${o.id} exceeds gripper stroke`);
  const pickStandoff = findStandoff(sim, { x: o.centroid[0], y: o.centroid[1] }, basePose, standoffOptsFor(o.supportZ));
  const pickLift = liftZFor(o.supportZ, sim);
  const placeLift = liftZFor(to.z, sim);
  const extent = Math.max(o.size.l, o.size.w);
  const candidates = discoveredSlots(sim, to, extent, pickStandoff)
    .filter((s) => !placed.some((p) => Math.hypot(p.x - s.x, p.y - s.y) < (extent + p.extent) / 2 + 0.14));
  const chosen = reachableSlot(sim, candidates, pickStandoff, standoffOptsFor(to.z));
  if (!chosen) throw new Error(`${to.label ?? to.id} has no free slot for ${o.id} that the arm can reach from the discovered map`);
  const { slot, standoff: toStandoff } = chosen;
  placed.push({ x: slot.x, y: slot.y, extent });
  const steps: PlanStep[] = [
    { id: ids.next('base'), kind: 'base.drive', label: `drive to ${o.label ?? o.id} (${o.guess})`, legs: safeDriveLegs(sim, basePose, pickStandoff) },
    { id: ids.next('scan'), kind: 'rover.scan', label: 'base LiDAR sweep at the standoff' },
    { id: ids.next('base'), kind: 'base.lift', label: pickLift <= sim.baseLimits.liftMin + 0.01 ? 'set lift low for floor pick' : 'raise the lift to work', z: pickLift },
    ...(surveyFrom && !isFloorSurface(from) ? surveySurfaceSteps(ids, from, { x: o.centroid[0], y: o.centroid[1] }) : []),
    ...discoveredPickSteps(ids, o, pickStandoff, pickLift),
    ...(placeLift > pickLift + 0.01 ? [{ id: ids.next('base'), kind: 'base.lift' as const, label: 'raise the lift to clear counters', z: placeLift }] : []),
    { id: ids.next('base'), kind: 'base.drive', label: `carry ${o.label ?? o.id} to ${to.label ?? to.id} (lifted: slow)`, legs: safeDriveLegs(sim, pickStandoff, toStandoff) },
    ...(placeLift < pickLift - 0.01 ? [{ id: ids.next('base'), kind: 'base.lift' as const, label: 'lower the lift to place', z: placeLift }] : []),
    ...discoveredPlaceSteps(ids, o, to, slot, toStandoff, placeLift),
    ...stowSteps(ids, sim),
  ];
  return { steps, basePose: toStandoff, slot };
}

/**
 * @description Plan "fetch one discovered object onto a discovered surface" (BACKLOG B3). Drafted
 * solely against the discovered map: standoffs, grasps and destination slots come from the voxel
 * map, siblings on the source surface remain untouched, and the drone verifies both surfaces.
 * @param sim - The current world.
 * @param objectId - A discovered object id (e.g. `obj-1`).
 * @param toId - A discovered destination surface id (e.g. `surf-3`).
 * @returns The plan.
 */
export function planFetchObject(sim: WorldSim, objectId: string, toId: string): SkillPlan {
  const world = sim.world;
  const o = world.object(objectId);
  if (!o) throw new Error(`no discovered object ${objectId || '(empty)'} — explore first`);
  const to = world.surface(toId);
  if (!to) throw new Error(`no discovered surface ${toId || '(empty)'} — explore first`);
  if (o.surfaceId === to.id) throw new Error(`${o.label ?? o.id} is already on ${to.label ?? to.id}`);
  const from = world.surface(o.surfaceId);
  if (!from) throw new Error(`source surface ${o.surfaceId} is no longer in the discovered map`);
  const fromCount = world.objectsOn(from.id).length;
  const toCount = world.objectsOn(to.id).length;
  const ids = new StepIds();
  const steps: PlanStep[] = [...stowSteps(ids, sim)];
  const move = pickAndPlaceOne(ids, sim, o, from, to, sim.basePose(), [], true);
  steps.push(...move.steps);
  steps.push(...verifyDiscoveredMoves(ids, sim, to, move.slot, toCount + 1, [
    { surface: from, vantageTarget: { x: o.centroid[0], y: o.centroid[1] }, maxObjects: Math.max(0, fromCount - 1) },
  ]));
  steps.push({ id: ids.next('base'), kind: 'base.drive', label: 'return to park', legs: safeDriveLegs(sim, move.basePose, sim.scene.basePark) });
  const label = o.label ?? o.id;
  const toName = to.label ?? to.id;
  return {
    task: 'fetch-object',
    title: `Fetch ${label} (${o.guess}) onto ${toName}`,
    steps,
    summary: [
      `1 discovered object planned: ${label} (${o.guess}) from ${from.label ?? from.id} → ${toName}.`,
      'Siblings on the source surface stay where they are; the wrist camera scans before and after the grasp and the drone verifies both surfaces.',
      `${steps.length} steps.`,
    ],
  };
}

/** @description Build drone verification targets for every floor surface touched by `planTidyFloor`. */
function floorSourceChecks(
  sim: WorldSim,
  moved: readonly DiscoveredObject[],
): SourceCheck[] {
  const bySurface = new Map<string, DiscoveredObject[]>();
  for (const o of moved) {
    const list = bySurface.get(o.surfaceId) ?? [];
    list.push(o);
    bySurface.set(o.surfaceId, list);
  }
  const checks: SourceCheck[] = [];
  for (const [surfaceId, items] of bySurface) {
    const surface = sim.world.surface(surfaceId);
    if (!surface) continue;
    const total = sim.world.objectsOn(surfaceId).length;
    checks.push({
      surface,
      vantageTarget: { x: items[0].centroid[0], y: items[0].centroid[1] },
      maxObjects: Math.max(0, total - items.length),
    });
  }
  return checks;
}

/**
 * @description Plan "tidy every reachable object discovered on the floor back onto an elevated
 * discovered surface" (BACKLOG B3). Floor objects are picked at the stowed low lift height, lifted
 * clear before driving to the destination counter, placed into free slots with separation, and
 * verified by drone over both destination and floor.
 * @param sim - The current world.
 * @param toId - A discovered elevated surface id (e.g. `surf-3`).
 * @returns The plan.
 */
export function planTidyFloor(sim: WorldSim, toId: string): SkillPlan {
  const world = sim.world;
  const to = world.surface(toId);
  if (!to) throw new Error(`no discovered surface ${toId || '(empty)'} — explore first`);
  if (isFloorSurface(to)) throw new Error(`cannot tidy the floor onto a floor surface (${to.label ?? to.id}) — choose an elevated surface`);
  const objects = discoveredFloorObjects(sim);
  if (!objects.length) throw new Error('nothing discovered on the floor — explore first, or the floor is already tidy');
  const toCount = world.objectsOn(to.id).length;
  const ids = new StepIds();
  const steps: PlanStep[] = [...stowSteps(ids, sim)];
  let basePose: Pose2 = sim.basePose();
  const placed: PlacedSlot[] = [];
  const moved: DiscoveredObject[] = [];
  const skipped: { id: string; reason: string }[] = [];
  for (const o of objects) {
    const from = world.surface(o.surfaceId);
    if (!from) continue;
    try {
      const m = pickAndPlaceOne(ids, sim, o, from, to, basePose, placed, false);
      steps.push(...m.steps);
      basePose = m.basePose;
      moved.push(o);
    } catch (error) {
      skipped.push({ id: o.id, reason: error instanceof Error ? error.message : String(error) });
    }
  }
  if (!moved.length) throw new Error(`no floor object has a reachable standoff or destination slot: ${skipped.map((s) => `${s.id} (${s.reason})`).join('; ')}`);
  const toTarget = placed[0] ? { x: placed[0].x, y: placed[0].y } : { x: to.centroid[0], y: to.centroid[1] };
  steps.push(...verifyDiscoveredMoves(ids, sim, to, toTarget, toCount + moved.length, floorSourceChecks(sim, moved)));
  steps.push({ id: ids.next('base'), kind: 'base.drive', label: 'return to park', legs: safeDriveLegs(sim, basePose, sim.scene.basePark) });
  const toName = to.label ?? to.id;
  return {
    task: 'tidy-floor',
    title: `Tidy the floor onto ${toName}`,
    steps,
    summary: [
      `${moved.length} of ${objects.length} discovered floor object(s) planned → ${toName}: ${moved.map((o) => `${o.label ?? o.id} (${o.guess})`).join(', ')}.`,
      ...(skipped.length ? [`Skipped (no reachable standoff or slot): ${skipped.map((s) => s.id).join(', ')}.`] : []),
      'Every floor pick runs at low lift height, rises clear before carrying, scans with the wrist camera, and verifies destination and floor by drone.',
      `${steps.length} steps.`,
    ],
  };
}
