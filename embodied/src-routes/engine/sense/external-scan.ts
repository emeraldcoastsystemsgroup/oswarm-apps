
import { cameraToWorld, type CameraPose } from '../drone/camera-model';
import { applyToDirection } from '../math/transform';
import { add, scale, sub, type Vec3 } from '../math/vec';
import type { MapBounds } from '../world/voxel-map';
import type { LidarSweep, RayHit } from './raycast';

/** @description Hard upper bound on points accepted in one external scan or `.ply` payload. */
export const MAX_EXTERNAL_POINTS = 20_000;
/** @description Hard upper bound on ASCII `.ply` text length (bytes). */
export const MAX_PLY_BYTES = 2 * 1024 * 1024;

/** @description Validation refusal naming the exact field that failed. */
export class ExternalScanError extends Error {
  constructor(readonly field: string, message: string) {
    super(`${field}: ${message}`);
    this.name = 'ExternalScanError';
  }
}

function asVec3(raw: unknown, field: string): Vec3 {
  if (!Array.isArray(raw) || raw.length !== 3) throw new ExternalScanError(field, 'must be a [x, y, z] triple');
  const x = Number(raw[0]); const y = Number(raw[1]); const z = Number(raw[2]);
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) throw new ExternalScanError(field, 'coordinates must be finite numbers');
  return [x, y, z];
}

function insideBounds(p: Vec3, b: MapBounds, margin = 0.05): boolean {
  return p[0] >= b.minX - margin && p[0] <= b.maxX + margin
    && p[1] >= b.minY - margin && p[1] <= b.maxY + margin
    && p[2] >= b.minZ - margin && p[2] <= b.maxZ + margin;
}

function unitVec(v: Vec3): Vec3 {
  const l = Math.hypot(v[0], v[1], v[2]);
  return l > 1e-9 ? [v[0] / l, v[1] / l, v[2] / l] : [0, 0, 1];
}

function hitFromPoint(origin: Vec3, point: Vec3, explicitNormal?: Vec3 | null, source = 'external'): RayHit {
  const delta = sub(point, origin);
  const t = Math.hypot(delta[0], delta[1], delta[2]);
  const normal: Vec3 = explicitNormal && Math.hypot(explicitNormal[0], explicitNormal[1], explicitNormal[2]) > 1e-6
    ? unitVec(explicitNormal)
    : (t > 1e-6 ? unitVec([-delta[0], -delta[1], -delta[2]]) : [0, 0, 1]);
  return { t, point, name: source, paint: source, normal };
}

/**
 * @description Validate an external world-frame LiDAR sweep (`{origin, hits[], misses[]}`)
 * from a real node and convert it to a canonical {@link LidarSweep}.
 */
export function parseExternalSweep(raw: unknown, bounds: MapBounds): LidarSweep {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new ExternalScanError('body', 'external sweep must be a JSON object');
  const b = raw as Record<string, unknown>;
  const origin = asVec3(b.origin, 'origin');
  if (!insideBounds(origin, bounds, 0.25)) throw new ExternalScanError('origin', 'sensor origin lies outside room bounds');
  if (!Array.isArray(b.hits)) throw new ExternalScanError('hits', 'must be an array of world-frame points');
  const rawMisses = b.misses === undefined ? [] : b.misses;
  if (!Array.isArray(rawMisses)) throw new ExternalScanError('misses', 'must be an array of world-frame endpoints');
  if (b.hits.length + rawMisses.length === 0) throw new ExternalScanError('hits', 'sweep must carry at least one hit or miss');
  if (b.hits.length + rawMisses.length > MAX_EXTERNAL_POINTS) {
    throw new ExternalScanError('hits', `total rays (${b.hits.length + rawMisses.length}) exceeds limit ${MAX_EXTERNAL_POINTS}`);
  }
  const hits: RayHit[] = b.hits.map((item, i) => {
    if (Array.isArray(item)) return hitFromPoint(origin, asVec3(item, `hits[${i}]`), null, 'external');
    if (item && typeof item === 'object') {
      const obj = item as Record<string, unknown>;
      const pt = asVec3(obj.point, `hits[${i}].point`);
      const n = obj.normal !== undefined ? asVec3(obj.normal, `hits[${i}].normal`) : null;
      return hitFromPoint(origin, pt, n, 'external');
    }
    throw new ExternalScanError(`hits[${i}]`, 'must be [x, y, z] or { point, normal? }');
  });
  const misses: Vec3[] = rawMisses.map((item, i) => asVec3(item, `misses[${i}]`));
  return { origin, hits, misses };
}

/**
 * @description Validate a calibrated depth image with camera pose (`{camera, width, height, depthM[]}`)
 * and back-project pixels into a canonical world-frame {@link LidarSweep}.
 */
export function parseExternalDepthImage(raw: unknown, bounds: MapBounds): LidarSweep {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new ExternalScanError('body', 'depth image must be a JSON object');
  const b = raw as Record<string, unknown>;
  const camRaw = b.camera as Record<string, unknown> | undefined;
  if (!camRaw || typeof camRaw !== 'object') throw new ExternalScanError('camera', 'camera pose { position, yaw, pitch } is required');
  const position = asVec3(camRaw.position, 'camera.position');
  if (!insideBounds(position, bounds, 0.25)) throw new ExternalScanError('camera.position', 'camera position lies outside room bounds');
  const yaw = Number(camRaw.yaw); const pitch = Number(camRaw.pitch);
  if (!Number.isFinite(yaw) || !Number.isFinite(pitch)) throw new ExternalScanError('camera', 'yaw and pitch must be finite radians');
  const width = Number(b.width); const height = Number(b.height);
  if (!Number.isInteger(width) || width < 4 || width > 160) throw new ExternalScanError('width', 'must be an integer in 4..160');
  if (!Number.isInteger(height) || height < 4 || height > 120) throw new ExternalScanError('height', 'must be an integer in 4..120');
  const hfovDeg = b.hfovDeg === undefined ? 64 : Number(b.hfovDeg);
  if (!Number.isFinite(hfovDeg) || hfovDeg < 20 || hfovDeg > 140) throw new ExternalScanError('hfovDeg', 'must be in 20..140 degrees');
  const maxRangeM = b.maxRangeM === undefined ? 6 : Number(b.maxRangeM);
  if (!Number.isFinite(maxRangeM) || maxRangeM < 0.2 || maxRangeM > 15) throw new ExternalScanError('maxRangeM', 'must be in 0.2..15 m');
  if (!Array.isArray(b.depthM) || b.depthM.length !== width * height) {
    throw new ExternalScanError('depthM', `must be an array of ${width * height} depth values in metres`);
  }
  const cam: CameraPose = { position, yaw, pitch };
  const T = cameraToWorld(cam);
  const fx = (width / 2) / Math.tan(((hfovDeg * Math.PI) / 180) / 2);
  const fy = fx;
  const cx = width / 2; const cy = height / 2;
  const hits: RayHit[] = []; const misses: Vec3[] = [];
  for (let v = 0; v < height; v += 1) {
    for (let u = 0; u < width; u += 1) {
      const d = Number(b.depthM[v * width + u]);
      const dirCam: Vec3 = unitVec([(u + 0.5 - cx) / fx, (v + 0.5 - cy) / fy, 1]);
      const dirW = unitVec(applyToDirection(T, dirCam));
      if (Number.isFinite(d) && d > 0.05 && d < maxRangeM) {
        const zScale = d / Math.max(0.1, dirCam[2]);
        const pt = add(position, scale(dirW, zScale));
        hits.push(hitFromPoint(position, pt, null, 'external-depth'));
      } else {
        misses.push(add(position, scale(dirW, maxRangeM)));
      }
    }
  }
  return { origin: position, hits, misses };
}

interface PlyHeader {
  vertexCount: number;
  xIdx: number;
  yIdx: number;
  zIdx: number;
  nxIdx: number;
  nyIdx: number;
  nzIdx: number;
  dataStartLine: number;
}

function parsePlyHeader(lines: string[]): PlyHeader {
  if ((lines[0] ?? '').trim() !== 'ply') throw new ExternalScanError('ply', 'missing "ply" magic line');
  let ascii = false; let vertexCount = -1; let inVertex = false;
  const props: string[] = [];
  let dataStartLine = -1;
  for (let i = 1; i < Math.min(lines.length, 200); i += 1) {
    const line = lines[i].trim();
    if (!line || line.startsWith('comment')) continue;
    if (line === 'end_header') { dataStartLine = i + 1; break; }
    const parts = line.split(/\s+/);
    if (parts[0] === 'format') {
      if (parts[1] !== 'ascii') throw new ExternalScanError('ply', `only ASCII .ply is supported (got ${parts[1] ?? 'unknown'})`);
      ascii = true;
    } else if (parts[0] === 'element') {
      inVertex = parts[1] === 'vertex';
      if (inVertex) vertexCount = Number(parts[2]);
    } else if (parts[0] === 'property' && inVertex) {
      if (parts[1] === 'list') throw new ExternalScanError('ply', 'vertex list properties are not supported');
      props.push(parts[2] ?? '');
    }
  }
  if (!ascii) throw new ExternalScanError('ply', 'missing "format ascii" header');
  if (dataStartLine < 0) throw new ExternalScanError('ply', 'missing "end_header"');
  if (!Number.isInteger(vertexCount) || vertexCount <= 0 || vertexCount > MAX_EXTERNAL_POINTS) {
    throw new ExternalScanError('ply', `vertex count (${vertexCount}) must be 1..${MAX_EXTERNAL_POINTS}`);
  }
  const xIdx = props.indexOf('x'); const yIdx = props.indexOf('y'); const zIdx = props.indexOf('z');
  if (xIdx < 0 || yIdx < 0 || zIdx < 0) throw new ExternalScanError('ply', 'vertex element must declare x, y, and z properties');
  return { vertexCount, xIdx, yIdx, zIdx, nxIdx: props.indexOf('nx'), nyIdx: props.indexOf('ny'), nzIdx: props.indexOf('nz'), dataStartLine };
}

/**
 * @description Parse an ASCII `.ply` point cloud (ADR-111 Spaces scan format) into a canonical
 * world-frame {@link LidarSweep} that seeds `VoxelMap.integrateSweep` directly.
 */
export function parsePlyPointCloud(
  text: unknown,
  bounds: MapBounds,
  opts: { origin?: unknown; scaleM?: unknown } = {},
): LidarSweep {
  if (typeof text !== 'string' || !text.trim()) throw new ExternalScanError('ply', 'non-empty ASCII .ply text is required');
  if (text.length > MAX_PLY_BYTES) throw new ExternalScanError('ply', `file exceeds ${MAX_PLY_BYTES} byte limit`);
  const scaleM = opts.scaleM === undefined || opts.scaleM === null || opts.scaleM === '' ? 1 : Number(opts.scaleM);
  if (!Number.isFinite(scaleM) || scaleM <= 0.0001 || scaleM > 10) throw new ExternalScanError('scaleM', 'must be in (0.0001, 10]');
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const hdr = parsePlyHeader(lines);
  const pts: { point: Vec3; normal: Vec3 | null }[] = [];
  let sumX = 0; let sumY = 0; let maxZ = bounds.minZ;
  for (let i = 0; i < hdr.vertexCount; i += 1) {
    const raw = (lines[hdr.dataStartLine + i] ?? '').trim();
    if (!raw) throw new ExternalScanError('ply', `unexpected EOF at vertex ${i} of ${hdr.vertexCount}`);
    const cols = raw.split(/\s+/);
    const x = Number(cols[hdr.xIdx]) * scaleM;
    const y = Number(cols[hdr.yIdx]) * scaleM;
    const z = Number(cols[hdr.zIdx]) * scaleM;
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) throw new ExternalScanError('ply', `non-finite vertex at row ${i}`);
    if (!insideBounds([x, y, z], bounds, 0.05)) continue;
    let normal: Vec3 | null = null;
    if (hdr.nxIdx >= 0 && hdr.nyIdx >= 0 && hdr.nzIdx >= 0) {
      const nx = Number(cols[hdr.nxIdx]); const ny = Number(cols[hdr.nyIdx]); const nz = Number(cols[hdr.nzIdx]);
      if (Number.isFinite(nx) && Number.isFinite(ny) && Number.isFinite(nz)) normal = [nx, ny, nz];
    }
    pts.push({ point: [x, y, z], normal });
    sumX += x; sumY += y; if (z > maxZ) maxZ = z;
  }
  if (!pts.length) throw new ExternalScanError('ply', 'no vertices fell inside room bounds');
  const defaultOrigin: Vec3 = [
    Math.min(bounds.maxX - 0.1, Math.max(bounds.minX + 0.1, sumX / pts.length)),
    Math.min(bounds.maxY - 0.1, Math.max(bounds.minY + 0.1, sumY / pts.length)),
    Math.min(bounds.maxZ - 0.1, Math.max(bounds.minZ + 0.3, maxZ + 0.4)),
  ];
  const origin = opts.origin !== undefined && opts.origin !== null ? asVec3(opts.origin, 'origin') : defaultOrigin;
  if (!insideBounds(origin, bounds, 0.25)) throw new ExternalScanError('origin', 'origin lies outside room bounds');
  return { origin, hits: pts.map((p) => hitFromPoint(origin, p.point, p.normal, 'ply')), misses: [] };
}
