
import type { Vec3 } from '../math/vec';
import { FREE, OCCUPIED, type VoxelMap } from './voxel-map';

/** @description A vertical hinged door inferred purely from mapped voxels and a handle protrusion. */
export interface RawDoor {
  hinge: { x: number; y: number };
  width: number;
  thickness: number;
  height: number;
  closedHeading: number;
  outwardNormal: [number, number];
  swing: 1 | -1;
  handlePoint: Vec3;
  handleOffset: number;
  handleZ: number;
  bbox: { minX: number; maxX: number; minY: number; maxY: number; minZ: number; maxZ: number };
}

interface Orientation {
  /** Outward unit normal in grid cells (dnx, dny). */
  nx: number;
  ny: number;
  /** Panel tangent unit vector in grid cells (tx, ty). */
  tx: number;
  ty: number;
}

const ORIENTATIONS: readonly Orientation[] = [
  { nx: 0, ny: -1, tx: 1, ty: 0 },
  { nx: 0, ny: 1, tx: 1, ty: 0 },
  { nx: -1, ny: 0, tx: 0, ty: 1 },
  { nx: 1, ny: 0, tx: 0, ty: 1 },
];

interface Protrusion {
  uMin: number;
  uMax: number;
  kMin: number;
  kMax: number;
  uAvg: number;
  kAvg: number;
  pAvg: number;
  count: number;
}

function cellState(map: VoxelMap, i: number, j: number, k: number): number {
  if (!map.inside(i, j, k)) return -1;
  return map.cells[map.index(i, j, k)];
}

function cellIJ(o: Orientation, p: number, u: number): [number, number] {
  return o.ny !== 0 ? [u, p] : [p, u];
}

/** @description True when column (p, u) belongs to a tall vertical panel facing clear free space. */
function isPanelColumn(map: VoxelMap, o: Orientation, p: number, u: number): { ok: boolean; kMin: number; kMax: number } {
  const [i, j] = cellIJ(o, p, u);
  let occ = 0; let kMin = map.nz; let kMax = -1; let freeAhead = 0; let midChecks = 0;
  for (let k = 1; k < map.nz - 1; k += 1) {
    if (cellState(map, i, j, k) === OCCUPIED) {
      occ += 1;
      if (k < kMin) kMin = k;
      if (k > kMax) kMax = k;
    }
    const z = map.bounds.minZ + (k + 0.5) * map.res;
    if (z >= 0.4 && z <= 1.5) {
      midChecks += 1;
      const s2 = cellState(map, i + 2 * o.nx, j + 2 * o.ny, k);
      const s3 = cellState(map, i + 3 * o.nx, j + 3 * o.ny, k);
      if (s2 === FREE || s3 === FREE) freeAhead += 1;
    }
  }
  const spanM = kMax >= kMin ? (kMax - kMin + 1) * map.res : 0;
  const topZ = map.bounds.minZ + (kMax + 1) * map.res;
  const ok = occ >= 10 && spanM >= 1.05 && topZ >= 1.35 && midChecks > 0 && freeAhead / midChecks >= 0.45;
  return { ok, kMin, kMax };
}

/** @description Find handle-sized occupied protrusions 1–2 voxels proud of vertical panel plane `p`. */
function findHandleProtrusions(map: VoxelMap, o: Orientation, p: number, u0: number, u1: number): Protrusion[] {
  const kLo = Math.max(1, Math.floor((0.65 - map.bounds.minZ) / map.res));
  const kHi = Math.min(map.nz - 2, Math.ceil((1.55 - map.bounds.minZ) / map.res));
  const uLen = u1 - u0 + 1;
  const kLen = kHi - kLo + 1;
  if (uLen <= 0 || kLen <= 0) return [];
  const mask = new Uint8Array(uLen * kLen);
  const depth = new Float32Array(uLen * kLen);
  for (let du = 0; du < uLen; du += 1) {
    const u = u0 + du;
    const [pi, pj] = cellIJ(o, p, u);
    for (let dk = 0; dk < kLen; dk += 1) {
      const k = kLo + dk;
      const s1 = cellState(map, pi + o.nx, pj + o.ny, k);
      const s2 = cellState(map, pi + 2 * o.nx, pj + 2 * o.ny, k);
      const s3 = cellState(map, pi + 3 * o.nx, pj + 3 * o.ny, k);
      const sBack = cellState(map, pi, pj, k);
      if (s1 === OCCUPIED && sBack === OCCUPIED && (s2 === FREE || s3 === FREE)) {
        const idx = dk * uLen + du;
        mask[idx] = 1;
        depth[idx] = s2 === OCCUPIED ? 1.5 : 1.0;
      }
    }
  }
  return clusterProtrusions(mask, depth, u0, kLo, uLen, kLen, map.res);
}

function clusterProtrusions(
  mask: Uint8Array,
  depth: Float32Array,
  u0: number,
  kLo: number,
  uLen: number,
  kLen: number,
  res: number,
): Protrusion[] {
  const visited = new Uint8Array(mask.length);
  const out: Protrusion[] = [];
  for (let dk = 0; dk < kLen; dk += 1) {
    for (let du = 0; du < uLen; du += 1) {
      const start = dk * uLen + du;
      if (!mask[start] || visited[start]) continue;
      const q: [number, number][] = [[du, dk]];
      visited[start] = 1;
      let uMin = du; let uMax = du; let kMin = dk; let kMax = dk;
      let uSum = 0; let kSum = 0; let pSum = 0; let count = 0;
      while (q.length) {
        const [cu, ck] = q.pop() as [number, number];
        const idx = ck * uLen + cu;
        uMin = Math.min(uMin, cu); uMax = Math.max(uMax, cu);
        kMin = Math.min(kMin, ck); kMax = Math.max(kMax, ck);
        uSum += u0 + cu; kSum += kLo + ck; pSum += depth[idx]; count += 1;
        for (let ok = -1; ok <= 1; ok += 1) for (let ou = -1; ou <= 1; ou += 1) {
          const nu = cu + ou; const nk = ck + ok;
          if (nu < 0 || nu >= uLen || nk < 0 || nk >= kLen) continue;
          const nIdx = nk * uLen + nu;
          if (mask[nIdx] && !visited[nIdx]) { visited[nIdx] = 1; q.push([nu, nk]); }
        }
      }
      const wM = (uMax - uMin + 1) * res;
      const hM = (kMax - kMin + 1) * res;
      if (count >= 2 && wM <= 0.25 && hM >= 0.10 && hM <= 0.55) {
        out.push({ uMin: u0 + uMin, uMax: u0 + uMax, kMin: kLo + kMin, kMax: kLo + kMax, uAvg: uSum / count, kAvg: kSum / count, pAvg: pSum / count, count });
      }
    }
  }
  return out;
}

function buildRawDoor(
  map: VoxelMap,
  o: Orientation,
  p: number,
  u0: number,
  u1: number,
  kMin: number,
  kMax: number,
  h: Protrusion,
): RawDoor | null {
  const res = map.res;
  const uMid = (u0 + u1) / 2;
  const panelSpanCells = u1 - u0 + 1;
  if (Math.abs(h.uAvg - uMid) < panelSpanCells * 0.15) return null;
  const handleNearHi = h.uAvg > uMid;
  const hingeU = handleNearHi ? u0 : u1 + 1;
  const dirSign = handleNearHi ? 1 : -1;
  const dx = o.tx * dirSign;
  const dy = o.ty * dirSign;
  const closedHeading = Math.atan2(dy, dx);
  const cross = dx * o.ny - dy * o.nx;
  const swing: 1 | -1 = cross >= 0 ? 1 : -1;

  // Panel inner edge sits at p + (o.n < 0 ? 1 : 0) in grid coordinates along normal.
  const backPlane = p + (o.nx + o.ny < 0 ? 1 : 0);
  const toWorld = (pCoord: number, uCoord: number): [number, number] => (
    o.ny !== 0
      ? [map.bounds.minX + uCoord * res, map.bounds.minY + pCoord * res]
      : [map.bounds.minX + pCoord * res, map.bounds.minY + uCoord * res]
  );
  const [hx, hy] = toWorld(backPlane, hingeU);
  const [px, py] = toWorld(p + 0.5 + h.pAvg * (o.nx + o.ny), h.uAvg + 0.5);
  const handleZ = map.bounds.minZ + (h.kAvg + 0.5) * res;
  const width = panelSpanCells * res;
  const height = (kMax - kMin + 1) * res;
  const handleOffset = Math.max(0.1, Math.min(width, Math.abs((h.uAvg + 0.5) - hingeU) * res));
  const [b0x, b0y] = toWorld(p, u0);
  const [b1x, b1y] = toWorld(p + 1, u1 + 1);
  return {
    hinge: { x: hx, y: hy },
    width,
    thickness: res,
    height,
    closedHeading,
    outwardNormal: [o.nx, o.ny],
    swing,
    handlePoint: [px, py, handleZ],
    handleOffset,
    handleZ,
    bbox: {
      minX: Math.min(b0x, b1x), maxX: Math.max(b0x, b1x),
      minY: Math.min(b0y, b1y), maxY: Math.max(b0y, b1y),
      minZ: map.bounds.minZ + kMin * res, maxZ: map.bounds.minZ + (kMax + 1) * res,
    },
  };
}

/**
 * @description Discover vertical door panels carrying a handle-sized protrusion purely from the
 * occupancy voxel map (never reading the hidden scene).
 */
export function discoverDoors(map: VoxelMap): RawDoor[] {
  const raw: RawDoor[] = [];
  for (const o of ORIENTATIONS) {
    const pMax = o.ny !== 0 ? map.ny : map.nx;
    const uMax = o.ny !== 0 ? map.nx : map.ny;
    for (let p = 2; p < pMax - 2; p += 1) {
      let runStart = -1; let runKMin = map.nz; let runKMax = -1;
      for (let u = 1; u <= uMax - 1; u += 1) {
        const col = u < uMax - 1 ? isPanelColumn(map, o, p, u) : { ok: false, kMin: map.nz, kMax: -1 };
        if (col.ok) {
          if (runStart < 0) { runStart = u; runKMin = col.kMin; runKMax = col.kMax; }
          else { runKMin = Math.min(runKMin, col.kMin); runKMax = Math.max(runKMax, col.kMax); }
        } else if (runStart >= 0) {
          const uEnd = u - 1;
          const wM = (uEnd - runStart + 1) * map.res;
          if (wM >= 0.45 && wM <= 1.35) {
            const handles = findHandleProtrusions(map, o, p, runStart, uEnd);
            if (handles.length === 1) {
              const door = buildRawDoor(map, o, p, runStart, uEnd, runKMin, runKMax, handles[0]);
              if (door) raw.push(door);
            }
          }
          runStart = -1;
        }
      }
    }
  }
  // Deduplicate detections whose handle points lie within 25 cm of each other (keep wider panel).
  const kept: RawDoor[] = [];
  for (const d of raw.sort((a, b) => b.width - a.width)) {
    if (!kept.some((k) => Math.hypot(k.handlePoint[0] - d.handlePoint[0], k.handlePoint[1] - d.handlePoint[1]) < 0.25)) kept.push(d);
  }
  return kept;
}
