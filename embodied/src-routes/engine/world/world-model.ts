
import type { Vec3 } from '../math/vec';
import { DEFAULT_DISCOVER, discoverObjects, discoverSurfaces, heightField, surfaceWallAdjacency, type DiscoverOptions, type RawObject, type RawSurface, type WallEdge } from './discover';
import { discoverDoors, type RawDoor } from './discover-doors';
import { FREE, VoxelMap, type MapBounds, type MapStats } from './voxel-map';

/** @description Provenance of an attached semantic label on a discovered entity (BACKLOG B11). */
export type LabelSource = 'human' | 'picture-guess' | 'geometry-guess';
/** @description Qualitative confidence reported with a semantic label guess. */
export type LabelConfidence = 'low' | 'medium' | 'high';

/** @description Options when attaching or clearing a semantic label via {@link WorldModel.setLabel}. */
export interface LabelOptions {
  guess?: boolean;
  source?: LabelSource;
  confidence?: LabelConfidence;
}

/** @description A tracked surface. */
export interface DiscoveredSurface {
  id: string;
  z: number;
  bbox: { minX: number; maxX: number; minY: number; maxY: number };
  centroid: [number, number];
  areaM2: number;
  columns: number[];
  firstSeenScan: number;
  lastSeenScan: number;
  /** A name a bot or person attached (the map itself has none). */
  label: string | null;
  /** True when the label is an unconfirmed concierge/model guess (BACKLOG B11). */
  labelGuess: boolean;
  /** How the label was attached (`human`, `picture-guess`, `geometry-guess`, or null when unlabelled). */
  labelSource: LabelSource | null;
  /** Confidence attached to a guess, or null when unlabelled or human-confirmed. */
  labelConfidence: LabelConfidence | null;
  /** True when at least one edge of this elevated surface lies within 15 cm of a mapped wall (B10). */
  nearWall: boolean;
  /** Cardinal edges within 15 cm of a mapped wall. */
  wallEdges: WallEdge[];
  /** Nearest gap to a mapped wall (m), or null when not near a wall. */
  wallGapM: number | null;
  /** Count of distinct rover standoffs (>= 25 cm apart) that took a low close wrist scan over this surface. */
  closeLookStandoffs: number;
  /** True once at least two distinct standoffs have completed a low close wrist scan over this surface. */
  closeLookDone: boolean;
}

/** @description A tracked object. */
export interface DiscoveredObject {
  id: string;
  centroid: Vec3;
  min: Vec3;
  max: Vec3;
  size: { l: number; w: number; h: number };
  surfaceId: string;
  supportZ: number;
  guess: RawObject['guess'];
  voxels: number;
  firstSeenScan: number;
  lastSeenScan: number;
  label: string | null;
  labelGuess: boolean;
  labelSource: LabelSource | null;
  labelConfidence: LabelConfidence | null;
}

/** @description A tracked vertical hinged door discovered from the map alone (BACKLOG B9). */
export interface DiscoveredDoor extends RawDoor {
  id: string;
  firstSeenScan: number;
  lastSeenScan: number;
  label: string | null;
  labelGuess: boolean;
  labelSource: LabelSource | null;
  labelConfidence: LabelConfidence | null;
}

/** @description The world model. */
/** @description The xy overlap of two object boxes as a fraction of the smaller footprint — a partial view of a plate and the whole plate share most of it. */
function footprintOverlap(a: { min: readonly number[]; max: readonly number[] }, b: { min: readonly number[]; max: readonly number[] }): number {
  const w = Math.min(a.max[0], b.max[0]) - Math.max(a.min[0], b.min[0]); const h = Math.min(a.max[1], b.max[1]) - Math.max(a.min[1], b.min[1]);
  if (w <= 0 || h <= 0) return 0;
  const areaA = (a.max[0] - a.min[0]) * (a.max[1] - a.min[1]); const areaB = (b.max[0] - b.min[0]) * (b.max[1] - b.min[1]);
  return (w * h) / Math.max(1e-9, Math.min(areaA, areaB));
}

export class WorldModel {
  readonly map: VoxelMap;
  surfaces: DiscoveredSurface[] = [];
  objects: DiscoveredObject[] = [];
  doors: DiscoveredDoor[] = [];
  private nextSurface = 1;
  private nextObject = 1;
  private nextDoor = 1;
  private refreshedAt = -1;
  private closeLookPoses: Record<string, [number, number][]> = {};

  constructor(bounds: MapBounds, readonly opts: DiscoverOptions = DEFAULT_DISCOVER, map?: VoxelMap) {
    this.map = map ?? new VoxelMap(bounds);
  }

  /** @description A deep copy with the same ids. */
  clone(): WorldModel {
    const w = new WorldModel(this.map.bounds, this.opts, this.map.clone());
    w.surfaces = JSON.parse(JSON.stringify(this.surfaces)) as DiscoveredSurface[];
    w.objects = JSON.parse(JSON.stringify(this.objects)) as DiscoveredObject[];
    w.doors = JSON.parse(JSON.stringify(this.doors)) as DiscoveredDoor[];
    w.nextSurface = this.nextSurface; w.nextObject = this.nextObject; w.nextDoor = this.nextDoor; w.refreshedAt = this.refreshedAt;
    w.closeLookPoses = JSON.parse(JSON.stringify(this.closeLookPoses)) as Record<string, [number, number][]>;
    return w;
  }

  /** @description Re-run discovery when the map changed since the last refresh; match to tracked entities. */
  refresh(): void {
    if (this.refreshedAt === this.map.version) return;
    this.refreshedAt = this.map.version;
    const tops = heightField(this.map);
    const rawS = discoverSurfaces(this.map, this.opts, tops);
    const surfaceIds = rawS.map((s) => this.matchSurface(s));
    const rawO = discoverObjects(this.map, rawS, this.opts, tops);
    const seen = new Set<string>();
    for (const o of rawO) {
      const id = this.matchObject(o, surfaceIds[o.surface]);
      seen.add(id);
    }
    // Drop tracked objects whose space is now known free (they were moved or lifted), and partial
    // views superseded by a fuller detection over the same footprint.
    const current = this.objects.filter((o) => seen.has(o.id));
    this.objects = this.objects.filter((o) => seen.has(o.id) || (!this.spaceIsFree(o) && !current.some((c) => footprintOverlap(c, o) > 0.3)));
    for (const d of discoverDoors(this.map)) this.matchDoor(d);
  }

  private matchDoor(d: RawDoor): string {
    const hit = this.doors.find((t) => Math.hypot(t.handlePoint[0] - d.handlePoint[0], t.handlePoint[1] - d.handlePoint[1]) < 0.25);
    if (hit) { Object.assign(hit, d, { lastSeenScan: this.map.scans }); return hit.id; }
    const id = `door-${this.nextDoor}`; this.nextDoor += 1;
    this.doors.push({ ...d, id, firstSeenScan: this.map.scans, lastSeenScan: this.map.scans, label: null, labelGuess: false, labelSource: null, labelConfidence: null });
    return id;
  }

  private matchSurface(s: RawSurface): string {
    const adj = surfaceWallAdjacency(this.map, s);
    const hit = this.surfaces.find((t) => Math.abs(t.z - s.z) <= this.map.res * 1.5 && overlap(t.bbox, s.bbox) > 0.3);
    if (hit) {
      const standoffs = (this.closeLookPoses[hit.id] ?? []).length;
      Object.assign(hit, { z: s.z, bbox: s.bbox, centroid: s.centroid, areaM2: s.areaM2, columns: s.columns, lastSeenScan: this.map.scans, ...adj, closeLookStandoffs: standoffs, closeLookDone: standoffs >= 2 });
      return hit.id;
    }
    const id = `surf-${this.nextSurface}`; this.nextSurface += 1;
    this.surfaces.push({ id, z: s.z, bbox: s.bbox, centroid: s.centroid, areaM2: s.areaM2, columns: s.columns, firstSeenScan: this.map.scans, lastSeenScan: this.map.scans, label: null, labelGuess: false, labelSource: null, labelConfidence: null, ...adj, closeLookStandoffs: 0, closeLookDone: false });
    return id;
  }

  /**
   * @description Record a low, close wrist scan taken from `basePose` with the tool at `toolPose`
   * against any wall-adjacent surface directly under the camera (BACKLOG B10). Two distinct
   * standoffs (>= 25 cm apart) mark the surface `closeLookDone = true`.
   */
  recordCloseLook(basePose: { x: number; y: number }, toolPose: { x: number; y: number; z: number }): string[] {
    const updated: string[] = [];
    for (const sf of this.surfaces) {
      if (!sf.nearWall) continue;
      if (toolPose.z < sf.z + 0.05 || toolPose.z > sf.z + 0.55) continue;
      const nearBox = toolPose.x >= sf.bbox.minX - 0.35 && toolPose.x <= sf.bbox.maxX + 0.35
        && toolPose.y >= sf.bbox.minY - 0.35 && toolPose.y <= sf.bbox.maxY + 0.35;
      if (!nearBox) continue;
      const list = this.closeLookPoses[sf.id] ?? [];
      if (!list.some(([x, y]) => Math.hypot(x - basePose.x, y - basePose.y) < 0.25)) {
        list.push([basePose.x, basePose.y]);
        this.closeLookPoses[sf.id] = list;
      }
      sf.closeLookStandoffs = list.length;
      sf.closeLookDone = list.length >= 2;
      updated.push(sf.id);
    }
    return updated;
  }

  private matchObject(o: RawObject, surfaceId: string): string {
    const size = { l: o.max[0] - o.min[0], w: o.max[1] - o.min[1], h: o.max[2] - o.supportZ };
    const probe = { min: o.min, max: o.max };
    const hit = this.objects.find((t) => Math.hypot(t.centroid[0] - o.centroid[0], t.centroid[1] - o.centroid[1], t.centroid[2] - o.centroid[2]) < 0.08 || footprintOverlap(t, probe) > 0.5);
    if (hit) { Object.assign(hit, { centroid: o.centroid, min: o.min, max: o.max, size, surfaceId, supportZ: o.supportZ, guess: o.guess, voxels: o.voxels, lastSeenScan: this.map.scans }); return hit.id; }
    const id = `obj-${this.nextObject}`; this.nextObject += 1;
    this.objects.push({ id, centroid: o.centroid, min: o.min, max: o.max, size, surfaceId, supportZ: o.supportZ, guess: o.guess, voxels: o.voxels, firstSeenScan: this.map.scans, lastSeenScan: this.map.scans, label: null, labelGuess: false, labelSource: null, labelConfidence: null });
    return id;
  }

  /** @description True when most of a tracked object's box now reads FREE. */
  private spaceIsFree(o: DiscoveredObject): boolean {
    const [i0, j0, k0] = this.map.toCell(o.min); const [i1, j1, k1] = this.map.toCell([o.max[0] - 1e-6, o.max[1] - 1e-6, o.max[2] - 1e-6]);
    let total = 0; let free = 0;
    for (let k = k0; k <= k1; k += 1) for (let j = j0; j <= j1; j += 1) for (let i = i0; i <= i1; i += 1) { if (!this.map.inside(i, j, k)) continue; total += 1; if (this.map.cells[this.map.index(i, j, k)] === FREE) free += 1; }
    return total > 0 && free / total > 0.6;
  }

  /** @description Forget an object (it is in the gripper) and free its voxels. */
  lift(objectId: string): DiscoveredObject | null {
    const o = this.objects.find((x) => x.id === objectId);
    if (!o) return null;
    this.map.clearBox([o.min[0], o.min[1], o.min[2] + this.map.res], o.max, o.supportZ);
    this.objects = this.objects.filter((x) => x.id !== objectId);
    this.refreshedAt = -1;
    return o;
  }

  /** @description Look-ups. */
  surface(id: string): DiscoveredSurface | null { return this.surfaces.find((s) => s.id === id) ?? null; }
  object(id: string): DiscoveredObject | null { return this.objects.find((o) => o.id === id) ?? null; }
  door(id: string): DiscoveredDoor | null { return this.doors.find((d) => d.id === id) ?? null; }

  /**
   * @description Attach or clear a semantic label with explicit guess provenance (BACKLOG B11).
   * Clearing `label` resets all guess metadata; human confirmation sets `labelGuess = false`.
   */
  setLabel(id: string, label: string | null, opts: LabelOptions = {}): DiscoveredSurface | DiscoveredObject | DiscoveredDoor | null {
    const target = this.surface(id) ?? this.object(id) ?? this.door(id);
    if (!target) return null;
    if (!label) {
      target.label = null;
      target.labelGuess = false;
      target.labelSource = null;
      target.labelConfidence = null;
      return target;
    }
    const isGuess = opts.guess !== undefined ? Boolean(opts.guess) : (opts.source === 'picture-guess' || opts.source === 'geometry-guess');
    target.label = label;
    target.labelGuess = isGuess;
    target.labelSource = opts.source ?? (isGuess ? 'picture-guess' : 'human');
    target.labelConfidence = isGuess ? (opts.confidence ?? 'medium') : null;
    return target;
  }
  objectsOn(surfaceId: string): DiscoveredObject[] { return this.objects.filter((o) => o.surfaceId === surfaceId); }
  stats(): MapStats { return this.map.stats(); }

  /** @description Plain data for the surface and the bots. */
  snapshot(): Record<string, unknown> {
    return { stats: this.stats(), surfaces: this.surfaces.map(({ columns, ...s }) => ({ ...s, cells: columns.length })), objects: this.objects, doors: this.doors };
  }
}

/** @description Fraction of the smaller box covered by the intersection. */
function overlap(a: { minX: number; maxX: number; minY: number; maxY: number }, b: { minX: number; maxX: number; minY: number; maxY: number }): number {
  const ix = Math.max(0, Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX));
  const iy = Math.max(0, Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY));
  const areaA = (a.maxX - a.minX) * (a.maxY - a.minY); const areaB = (b.maxX - b.minX) * (b.maxY - b.minY);
  return (ix * iy) / Math.max(1e-9, Math.min(areaA, areaB));
}
