/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Port the existing ADR-111 PLY and packed-splat conversion with the Native response size bound and finite coordinates.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Convert large valid PLY captures without a per-vertex heap allocation lasting for the whole conversion.
 */
import { writeSplatRecord, SPLAT_STRIDE as STRIDE, type Gaussian } from './native-splat-format';

export const MAX_MODEL_BYTES = 8 * 1024 * 1024;

/** Spherical-harmonics DC band-0 constant: rgb = 0.5 + SH_C0 * f_dc. */
const SH_C0 = 0.28209479177387814;
/** Maximum number of packed records the Native viewer can receive. */
const MAX_GAUSSIANS = MAX_MODEL_BYTES / STRIDE;
const MAX_ASCII_VERTEX_BYTES = 16 * 1024;
const FORMATS = new Map<string, PlyHeader['format']>([
  ['ascii', 'ascii'], ['binary_little_endian', 'binary_le'], ['binary_big_endian', 'binary_be'],
]);

/** A parsed PLY property (name + scalar type). */
interface PlyProperty {
  name: string;
  type: string;
}

/** Parsed PLY header: encoding, vertex count, vertex properties, data offset. */
interface PlyHeader {
  format: 'ascii' | 'binary_le' | 'binary_be';
  vertexCount: number;
  props: PlyProperty[];
  dataStart: number;
}

/** The result of a conversion: packed bytes + the gaussian count. */
export interface ImportedSplat {
  buffer: Buffer;
  count: number;
}

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const clamp01 = (v: number): number => clamp(v, 0, 1);
const sigmoid = (v: number): number => 1 / (1 + Math.exp(-v));

/** exp() of a log-scale, guarded against NaN/Inf and clamped to a sane world size. */
function expScale(v: number): number {
  if (!Number.isFinite(v)) return 0.01;
  return clamp(Math.exp(v), 0.0005, 3);
}

/** Byte size of a PLY scalar type. */
function typeSize(t: string): number {
  switch (t) {
    case 'char': case 'uchar': case 'int8': case 'uint8': return 1;
    case 'short': case 'ushort': case 'int16': case 'uint16': return 2;
    case 'int': case 'uint': case 'int32': case 'uint32': case 'float': case 'float32': return 4;
    case 'double': case 'float64': return 8;
    default: return 0;
  }
}

/** Read one PLY scalar from a DataView at an offset. */
function readScalar(view: DataView, off: number, type: string, le: boolean): number {
  switch (type) {
    case 'char': case 'int8': return view.getInt8(off);
    case 'uchar': case 'uint8': return view.getUint8(off);
    case 'short': case 'int16': return view.getInt16(off, le);
    case 'ushort': case 'uint16': return view.getUint16(off, le);
    case 'int': case 'int32': return view.getInt32(off, le);
    case 'uint': case 'uint32': return view.getUint32(off, le);
    case 'float': case 'float32': return view.getFloat32(off, le);
    case 'double': case 'float64': return view.getFloat64(off, le);
    default: return 0;
  }
}

/**
 * @description Parse a PLY header up to and including `end_header`.
 * @param buf - The full PLY file bytes
 * @returns The parsed header (format, vertex count, vertex properties, data offset)
 */
function parsePlyHeader(buf: Buffer): PlyHeader {
  const prefix = buf.subarray(0, 64 * 1024).toString('ascii');
  const end = /^end_header[ \t]*\r?\n/m.exec(prefix);
  if (!/^ply\r?\n/.test(prefix) || !end) {
    throw new Error('not a PLY file (missing ply magic / end_header)');
  }
  const dataStart = end.index + end[0].length;
  const lines = prefix.slice(0, end.index).split('\n');
  let format: PlyHeader['format'] | undefined;
  let vertexCount = 0;
  let inVertex = false;
  let elementSeen = false;
  const props: PlyProperty[] = [];
  for (const line of lines) {
    const [kind, value, argument] = line.trim().split(/\s+/);
    if (kind === 'format') format = FORMATS.get(value);
    if (kind === 'element') {
      inVertex = value === 'vertex';
      if (inVertex && elementSeen) throw new Error('PLY vertex must be the first element');
      if (inVertex) vertexCount = Number(argument);
      elementSeen = true;
    }
    if (kind === 'property' && inVertex) props.push({ type: value, name: argument });
  }
  if (!format) throw new Error('Unsupported PLY format');
  if (!Number.isSafeInteger(vertexCount) || vertexCount <= 0 || props.length === 0) throw new Error('PLY has no vertex element / properties');
  if (vertexCount > MAX_GAUSSIANS) throw new Error('PLY exceeds the Native viewer size limit');
  if (props.length > 64 || props.some(p => typeSize(p.type) === 0)) throw new Error('Unsupported PLY vertex properties');
  const names = new Set(props.map(property => property.name));
  if (names.size !== props.length || !['x', 'y', 'z'].every(axis => names.has(axis))) throw new Error('PLY must include unique x, y and z coordinates');
  return { format, vertexCount, props, dataStart };
}

/** Read one vertex at a time. Consumers use each row before advancing the iterator. */
function readVertices(buf: Buffer, header: PlyHeader): Iterable<Record<string, number>> {
  return header.format === 'ascii'
    ? readAsciiVertices(buf, header)
    : readBinaryVertices(buf, header);
}

/** Read bounded ASCII vertex lines without splitting the entire upload. */
function* readAsciiVertices(buf: Buffer, header: PlyHeader): Iterable<Record<string, number>> {
  const record: Record<string, number> = Object.create(null);
  let start = header.dataStart;
  for (let i = 0; i < header.vertexCount; i++) {
    const newline = buf.indexOf(0x0a, start);
    const end = newline === -1 ? buf.length : newline;
    if (end <= start || end - start > MAX_ASCII_VERTEX_BYTES) throw new Error('Invalid ASCII PLY vertex row');
    const columns = buf.toString('ascii', start, end).trim().split(/\s+/);
    if (!columns[0] || columns.length !== header.props.length) throw new Error('Incomplete ASCII PLY vertex data');
    header.props.forEach((prop, k) => { record[prop.name] = Number(columns[k]); });
    start = end + 1;
    yield record;
  }
}

/** Read a binary record using the declared scalar property widths. */
function* readBinaryVertices(buf: Buffer, header: PlyHeader): Iterable<Record<string, number>> {
  const le = header.format === 'binary_le';
  const offs: number[] = [];
  let stride = 0;
  for (const pr of header.props) { offs.push(stride); stride += typeSize(pr.type); }
  if (header.dataStart + header.vertexCount * stride > buf.length) throw new Error('Incomplete binary PLY vertex data');
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const record: Record<string, number> = Object.create(null);
  for (let i = 0; i < header.vertexCount; i++) {
    const base = header.dataStart + i * stride;
    header.props.forEach((prop, k) => { record[prop.name] = readScalar(view, base + offs[k], prop.type, le); });
    yield record;
  }
}

/** Encode a (possibly unnormalized) quaternion to the .splat's 0-255 byte quad. */
function quatBytes(w: number, x: number, y: number, z: number): [number, number, number, number] {
  const n = Math.hypot(w, x, y, z) || 1;
  const b = (v: number): number => clamp(Math.round((v / n) * 128 + 128), 0, 255);
  return [b(w), b(x), b(y), b(z)];
}

/** Build a gaussian from a trained-3DGS vertex record. */
function gaussianFrom3dgs(v: Record<string, number>): Gaussian {
  const col = (f: number): number => clamp01(0.5 + SH_C0 * f) * 255;
  const alpha = v.opacity !== undefined ? sigmoid(v.opacity) * 255 : 255;
  return {
    pos: [v.x, v.y, v.z],
    scale: [expScale(v.scale_0), expScale(v.scale_1), expScale(v.scale_2)],
    color: [col(v.f_dc_0), col(v.f_dc_1), col(v.f_dc_2), alpha],
    quat: v.rot_0 !== undefined ? quatBytes(v.rot_0, v.rot_1, v.rot_2, v.rot_3) : undefined,
  };
}

/** How a point-cloud PLY carries per-vertex colour (name keys + 0-1 vs 0-255). */
interface ColorPlan { r: string; g: string; b: string; to255: boolean }

/** Resolve the colour source of a point cloud, or null if it is uncoloured. */
function resolveColorPlan(props: PlyProperty[]): ColorPlan | null {
  const byName = new Map(props.map((p) => [p.name, p.type]));
  const trip = (r: string, g: string, b: string): ColorPlan | null =>
    byName.has(r) && byName.has(g) && byName.has(b)
      ? { r, g, b, to255: (byName.get(r) || '').startsWith('float') || byName.get(r) === 'double' }
      : null;
  return trip('red', 'green', 'blue') ?? trip('r', 'g', 'b') ?? trip('diffuse_red', 'diffuse_green', 'diffuse_blue');
}

/** Build a gaussian from a plain point-cloud vertex at a fixed isotropic scale. */
function gaussianFromPoint(v: Record<string, number>, scale: number, plan: ColorPlan | null): Gaussian {
  const s: [number, number, number] = [scale, scale, scale];
  if (!plan) return { pos: [v.x, v.y, v.z], scale: s, color: [200, 200, 200, 255] };
  const f = plan.to255 ? 255 : 1;
  return { pos: [v.x, v.y, v.z], scale: s, color: [v[plan.r] * f, v[plan.g] * f, v[plan.b] * f, 255] };
}

/** Isotropic gaussian size for a point cloud: a fraction of its bounding-box diagonal. */
function pointScaleFromBbox(verts: Iterable<Record<string, number>>): number {
  let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (const v of verts) {
    minX = Math.min(minX, v.x); maxX = Math.max(maxX, v.x);
    minY = Math.min(minY, v.y); maxY = Math.max(maxY, v.y);
    minZ = Math.min(minZ, v.z); maxZ = Math.max(maxZ, v.z);
  }
  const diag = Math.hypot(maxX - minX, maxY - minY, maxZ - minZ) || 1;
  return clamp(diag * 0.004, 0.004, 0.1);
}

/** Convert a PLY buffer (point cloud OR trained 3DGS) to a packed .splat. */
function convertPly(buf: Buffer): ImportedSplat {
  const header = parsePlyHeader(buf);
  const is3dgs = header.props.some((p) => p.name === 'f_dc_0');
  const scale = is3dgs ? 0 : pointScaleFromBbox(readVertices(buf, header));
  const plan = is3dgs ? null : resolveColorPlan(header.props);
  const output = Buffer.alloc(header.vertexCount * STRIDE);
  let offset = 0;
  for (const vertex of readVertices(buf, header)) {
    if (!Number.isFinite(vertex.x) || !Number.isFinite(vertex.y) || !Number.isFinite(vertex.z)) {
      throw new Error('PLY vertex coordinates must be finite');
    }
    const gaussian = is3dgs ? gaussianFrom3dgs(vertex) : gaussianFromPoint(vertex, scale, plan);
    writeSplatRecord(output, offset, gaussian);
    offset += STRIDE;
  }
  return { buffer: output, count: header.vertexCount };
}

/** Validate packed positions and scale while keeping the original bytes. */
function validateSplat(buf: Buffer): ImportedSplat {
  if (!buf.length || buf.length % STRIDE !== 0) throw new Error('Invalid .splat record length');
  for (let offset = 0; offset < buf.length; offset += STRIDE) {
    for (let axis = 0; axis < 6; axis++) {
      const value = buf.readFloatLE(offset + axis * 4);
      if (!Number.isFinite(value) || (axis >= 3 && value <= 0)) throw new Error('Invalid .splat coordinates or scale');
    }
  }
  return {buffer: buf, count: buf.length / STRIDE};
}

/**
 * @description Convert a user-supplied 3D capture file to the vendored viewer's
 * .splat format. Supports `.ply` (a colored point cloud OR a trained 3D gaussian
 * splat) and a raw `.splat` passthrough. Throws on an unsupported extension or
 * unparseable content — the caller wraps that into a ReconstructionError.
 * @param buf - The uploaded file bytes
 * @param ext - The lower-cased file extension including the dot (e.g. `.ply`)
 * @returns The packed .splat buffer and its gaussian count
 */
export function convertToSplat(buf: Buffer, ext: string): ImportedSplat {
  if (buf.length > MAX_MODEL_BYTES) throw new Error('Capture exceeds the Native import size limit');
  const e = ext.toLowerCase();
  if (e === '.splat') return validateSplat(buf);
  if (e === '.ply') return validateSplat(convertPly(buf).buffer);
  throw new Error(`unsupported import format "${ext}" — expected .ply or .splat`);
}

/** Extensions the import lane accepts (used by the route + the provider). */
export const IMPORT_EXTENSIONS = ['.ply', '.splat'] as const;
