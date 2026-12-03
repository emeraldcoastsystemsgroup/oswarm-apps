/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Retain the ADR-111 binary packing and bounds from the original spatial-mapping service.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Pack one record at a time into the bounded viewer buffer.
 */
/** Bytes per gaussian record in the .splat format. */
export const SPLAT_STRIDE = 32;

/**
 * @description One gaussian in world space. scale is the real std-dev per local
 * axis (NOT log-scale). color is 0-255 sRGB-ish direct. quat defaults to identity.
 */
export interface Gaussian {
  pos: [number, number, number];
  scale: [number, number, number];
  color: [number, number, number, number];
  quat?: [number, number, number, number];
}

/**
 * @description Clamp a number to a 0-255 integer byte.
 * @param n - Value to clamp
 * @returns Integer in [0, 255]
 */
function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

/**
 * @description Write one raw 32-byte .splat record into the viewer buffer.
 */
export function writeSplatRecord(buf: Buffer, o: number, g: Gaussian): void {
  buf.writeFloatLE(g.pos[0], o); buf.writeFloatLE(g.pos[1], o + 4); buf.writeFloatLE(g.pos[2], o + 8);
  buf.writeFloatLE(g.scale[0], o + 12); buf.writeFloatLE(g.scale[1], o + 16); buf.writeFloatLE(g.scale[2], o + 20);
  buf[o + 24] = clampByte(g.color[0]); buf[o + 25] = clampByte(g.color[1]);
  buf[o + 26] = clampByte(g.color[2]); buf[o + 27] = clampByte(g.color[3]);
  const q = g.quat ?? [255, 128, 128, 128];
  buf[o + 28] = clampByte(q[0]); buf[o + 29] = clampByte(q[1]);
  buf[o + 30] = clampByte(q[2]); buf[o + 31] = clampByte(q[3]);
}

/**
 * @description Axis-aligned bounding box + per-axis size of a packed .splat, read straight
 * from the gaussian POSITIONS (float32[3] @ offset 0 of each 32-byte record). For a metric
 * capture (iPhone/LiDAR import, or an ARKit/fiducial-anchored reconstruction) the numbers are
 * in METRES; for an un-anchored video/sim reconstruction they are relative units. Powers the
 * geometry-export API's real, to-scale footprint of the captured space.
 * @param buffer - The on-disk .splat bytes (length is a multiple of 32).
 * @returns min/max corners, per-axis size, and the gaussian count; null for an empty buffer.
 */
export function splatBounds(
  buffer: Buffer,
): { min: [number, number, number]; max: [number, number, number]; size: [number, number, number]; count: number } | null {
  const count = Math.floor(buffer.length / SPLAT_STRIDE);
  if (count <= 0) return null;
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < count; i++) {
    const o = i * SPLAT_STRIDE;
    for (let a = 0; a < 3; a++) {
      const v = buffer.readFloatLE(o + a * 4);
      if (!Number.isFinite(v)) continue;
      if (v < min[a]) min[a] = v;
      if (v > max[a]) max[a] = v;
    }
  }
  if (!Number.isFinite(min[0]) || !Number.isFinite(max[0])) return null;
  return { min, max, size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]], count };
}
