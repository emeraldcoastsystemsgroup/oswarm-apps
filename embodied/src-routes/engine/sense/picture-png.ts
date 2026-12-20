
import zlib from 'node:zlib';
import {
  DEFAULT_INTRINSICS,
  boxCorners,
  cameraToWorld,
  projectPoint,
  type CameraIntrinsics,
  type CameraPose,
} from '../drone/camera-model';
import type { Vec3 } from '../math/vec';
import type { LabelConfidence, LabelSource, WorldModel } from '../world/world-model';

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

/** @description Precomputed IEEE 802.3 CRC-32 lookup table for PNG chunk checksums. */
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = (c & 1) !== 0 ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeAndData = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(typeAndData), 0);
  return Buffer.concat([len, typeAndData, crc]);
}

/**
 * @description Encode a row-major 8-bit RGB pixel buffer into a standard PNG image (`image/png`).
 * @param width - Image width in pixels (> 0).
 * @param height - Image height in pixels (> 0).
 * @param rgb - Row-major RGB bytes (`width * height * 3`).
 * @returns Valid PNG bytes.
 */
export function encodeRgbPng(width: number, height: number, rgb: Uint8Array): Buffer {
  if (!Number.isInteger(width) || width <= 0 || !Number.isInteger(height) || height <= 0) {
    throw new RangeError('PNG dimensions must be positive integers');
  }
  if (rgb.length !== width * height * 3) {
    throw new RangeError(`RGB buffer length ${rgb.length} does not match ${width}x${height}x3`);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // 8-bit depth
  ihdr[9] = 2; // RGB color type
  ihdr[10] = 0; // deflate compression
  ihdr[11] = 0; // adaptive filtering
  ihdr[12] = 0; // non-interlaced

  const stride = width * 3;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const dst = y * (stride + 1);
    raw[dst] = 0; // filter type None
    raw.set(rgb.subarray(y * stride, (y + 1) * stride), dst + 1);
  }
  const idat = zlib.deflateSync(raw, { level: 6 });
  return Buffer.concat([
    PNG_SIGNATURE,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

/** @description One discovered world entity projected into a simulated camera picture. */
export interface VisiblePictureEntity {
  id: string;
  kind: 'surface' | 'object' | 'door';
  label: string | null;
  labelGuess: boolean;
  labelSource: LabelSource | null;
  labelConfidence: LabelConfidence | null;
  sizeGuess?: string;
  distM: number;
  centerPx: [number, number];
  bboxPx: [number, number, number, number];
}

function scaledIntrinsics(width: number, height: number, base: CameraIntrinsics = DEFAULT_INTRINSICS): CameraIntrinsics {
  const sx = width / base.width;
  const sy = height / base.height;
  return { width, height, fx: base.fx * sx, fy: base.fy * sy, cx: base.cx * sx, cy: base.cy * sy };
}

function projectBoxToView(
  intr: CameraIntrinsics,
  worldFromCamera: ReturnType<typeof cameraToWorld>,
  min: Vec3,
  max: Vec3,
  maxDistM = 6,
): { distM: number; centerPx: [number, number]; bboxPx: [number, number, number, number] } | null {
  const projected = boxCorners({ min, max })
    .map((c) => projectPoint(intr, worldFromCamera, c))
    .filter((p): p is NonNullable<typeof p> => p !== null && p.depth > 0.05 && p.depth <= maxDistM);
  if (!projected.length) return null;
  let minU = Infinity; let maxU = -Infinity; let minV = Infinity; let maxV = -Infinity; let minD = Infinity;
  for (const p of projected) {
    if (p.u < minU) minU = p.u;
    if (p.u > maxU) maxU = p.u;
    if (p.v < minV) minV = p.v;
    if (p.v > maxV) maxV = p.v;
    if (p.depth < minD) minD = p.depth;
  }
  if (maxU < 0 || minU > intr.width || maxV < 0 || minV > intr.height) return null;
  const clamp = (v: number, hi: number): number => Math.round(Math.max(0, Math.min(hi, v)));
  const x0 = clamp(minU, intr.width); const y0 = clamp(minV, intr.height);
  const x1 = clamp(maxU, intr.width); const y1 = clamp(maxV, intr.height);
  if (x1 - x0 < 1 && y1 - y0 < 1) return null;
  return {
    distM: Number(minD.toFixed(2)),
    centerPx: [Math.round((x0 + x1) / 2), Math.round((y0 + y1) / 2)],
    bboxPx: [x0, y0, x1, y1],
  };
}

/**
 * @description Project ONLY discovered entities in `WorldModel` into a camera picture frame so
 * the concierge can connect visual appearance to stable `surf-N` / `obj-N` / `door-N` ids
 * without ever reading the hidden scene.
 */
export function visibleEntitiesInPicture(
  world: WorldModel,
  camera: CameraPose,
  width: number,
  height: number,
  baseIntrinsics: CameraIntrinsics = DEFAULT_INTRINSICS,
): VisiblePictureEntity[] {
  const intr = scaledIntrinsics(width, height, baseIntrinsics);
  const T = cameraToWorld(camera);
  const out: VisiblePictureEntity[] = [];

  for (const o of world.objects) {
    const view = projectBoxToView(intr, T, o.min, o.max);
    if (!view) continue;
    out.push({
      id: o.id, kind: 'object', label: o.label, labelGuess: o.labelGuess,
      labelSource: o.labelSource, labelConfidence: o.labelConfidence, sizeGuess: o.guess, ...view,
    });
  }
  for (const sf of world.surfaces) {
    const view = projectBoxToView(intr, T, [sf.bbox.minX, sf.bbox.minY, sf.z], [sf.bbox.maxX, sf.bbox.maxY, sf.z + 0.04]);
    if (!view) continue;
    out.push({
      id: sf.id, kind: 'surface', label: sf.label, labelGuess: sf.labelGuess,
      labelSource: sf.labelSource, labelConfidence: sf.labelConfidence, ...view,
    });
  }
  for (const dr of world.doors) {
    const view = projectBoxToView(intr, T, [dr.bbox.minX, dr.bbox.minY, dr.bbox.minZ], [dr.bbox.maxX, dr.bbox.maxY, dr.bbox.maxZ]);
    if (!view) continue;
    out.push({
      id: dr.id, kind: 'door', label: dr.label, labelGuess: dr.labelGuess,
      labelSource: dr.labelSource, labelConfidence: dr.labelConfidence, ...view,
    });
  }
  return out.sort((a, b) => a.distM - b.distM);
}
