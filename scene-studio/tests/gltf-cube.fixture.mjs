
/** @description Pack a valid binary GLB 2.0 from a JSON descriptor and BIN bytes. */
export function packGlb(json, binBytes) {
  const pad4 = (buf, fill) => {
    const rem = buf.length % 4;
    return rem === 0 ? buf : Buffer.concat([buf, Buffer.alloc(4 - rem, fill)]);
  };
  const jsonBuf = pad4(Buffer.from(JSON.stringify(json), 'utf8'), 0x20);
  const binBuf = binBytes && binBytes.length ? pad4(Buffer.from(binBytes), 0x00) : null;
  const total = 12 + 8 + jsonBuf.length + (binBuf ? 8 + binBuf.length : 0);
  const out = Buffer.alloc(total);
  out.writeUInt32LE(0x46546c67, 0);
  out.writeUInt32LE(2, 4);
  out.writeUInt32LE(total, 8);
  out.writeUInt32LE(jsonBuf.length, 12);
  out.writeUInt32LE(0x4e4f534a, 16);
  jsonBuf.copy(out, 20);
  if (binBuf) {
    const off = 20 + jsonBuf.length;
    out.writeUInt32LE(binBuf.length, off);
    out.writeUInt32LE(0x004e4942, off + 4);
    binBuf.copy(out, off + 8);
  }
  return out;
}

const CUBE_FACES = [
  { mat: 0, n: [0, 0, 1], v: [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]] },
  { mat: 0, n: [0, 0, -1], v: [[1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1]] },
  { mat: 1, n: [1, 0, 0], v: [[1, -1, 1], [1, -1, -1], [1, 1, -1], [1, 1, 1]] },
  { mat: 1, n: [-1, 0, 0], v: [[-1, -1, -1], [-1, -1, 1], [-1, 1, 1], [-1, 1, -1]] },
  { mat: 2, n: [0, 1, 0], v: [[-1, 1, 1], [1, 1, 1], [1, 1, -1], [-1, 1, -1]] },
  { mat: 2, n: [0, -1, 0], v: [[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]] },
];

/** @description Build a 2x2x2 coloured cube GLB with 3 vibrant PBR materials (red, green, blue). */
export function buildColoredCubeGlb(opts = {}) {
  const chunks = [], bufferViews = [], accessors = [], primitives = [];
  let byteOffset = 0;
  const pushView = (buf) => {
    const aligned = Buffer.alloc(Math.ceil(buf.length / 4) * 4);
    buf.copy(aligned);
    const idx = bufferViews.length;
    bufferViews.push({ buffer: 0, byteOffset, byteLength: buf.length });
    chunks.push(aligned);
    byteOffset += aligned.length;
    return idx;
  };
  for (let mat = 0; mat < 3; mat += 1) {
    const pos = [], nor = [], idx = [];
    for (const f of CUBE_FACES.filter((face) => face.mat === mat)) {
      const base = pos.length / 3;
      for (const p of f.v) { pos.push(...p); nor.push(...f.n); }
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    const pv = pushView(Buffer.from(new Float32Array(pos).buffer));
    const nv = pushView(Buffer.from(new Float32Array(nor).buffer));
    const iv = pushView(Buffer.from(new Uint16Array(idx).buffer));
    const pa = accessors.push({ bufferView: pv, componentType: 5126, count: pos.length / 3, type: 'VEC3' }) - 1;
    const na = accessors.push({ bufferView: nv, componentType: 5126, count: nor.length / 3, type: 'VEC3' }) - 1;
    const ia = accessors.push({ bufferView: iv, componentType: 5123, count: idx.length, type: 'SCALAR' }) - 1;
    primitives.push({ attributes: { POSITION: pa, NORMAL: na }, indices: ia, material: mat });
  }
  const bin = Buffer.concat(chunks);
  const node = { mesh: 0, ...(opts.translation ? { translation: opts.translation } : {}), ...(opts.scale ? { scale: opts.scale } : {}) };
  return packGlb({
    asset: { version: '2.0', generator: 'scene-studio-test' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [node],
    meshes: [{ name: 'ColoredCube', primitives }],
    materials: [
      { name: 'Crimson', pbrMetallicRoughness: { baseColorFactor: [0.95, 0.05, 0.05, 1], metallicFactor: 0.1, roughnessFactor: 0.5 } },
      { name: 'Emerald', pbrMetallicRoughness: { baseColorFactor: [0.05, 0.88, 0.12, 1], metallicFactor: 0.1, roughnessFactor: 0.5 } },
      { name: 'Cobalt', pbrMetallicRoughness: { baseColorFactor: [0.08, 0.22, 0.96, 1], metallicFactor: 0.1, roughnessFactor: 0.5 } },
    ],
    buffers: [{ byteLength: bin.length }],
    bufferViews,
    accessors,
  }, bin);
}
