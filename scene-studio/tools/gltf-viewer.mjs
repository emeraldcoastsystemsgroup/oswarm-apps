
const GLB_MAGIC = 0x46546c67;
const CHUNK_JSON = 0x4e4f534a;
const CHUNK_BIN = 0x004e4942;
const COMP_BYTES = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
const TYPE_COMPS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
const DEFAULT_CAM = { yaw: 0.65, pitch: 0.42, dist: 2.8 };

/** @description Normalize ArrayBuffer or typed view to Uint8Array. */
function toBytes(input) {
  if (input instanceof Uint8Array) return input;
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  if (ArrayBuffer.isView(input)) return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  throw new Error('glTF input must be an ArrayBuffer or typed array.');
}

/** @description Parse a binary GLB or embedded-buffer JSON glTF 2.0 payload. */
export function parseGlb(input) {
  const bytes = toBytes(input);
  if (bytes.byteLength < 12) throw new Error('glTF data is too short.');
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (dv.getUint32(0, true) === GLB_MAGIC) return parseBinaryGlb(bytes, dv);
  const text = new TextDecoder().decode(bytes);
  let json;
  try { json = JSON.parse(text); } catch { throw new Error('Preview is neither a binary GLB nor valid glTF JSON.'); }
  if (!json || typeof json !== 'object' || !String(json.asset?.version || '').startsWith('2.')) {
    throw new Error('Unsupported glTF version; expected glTF 2.x.');
  }
  return { json, bin: null };
}

function parseBinaryGlb(bytes, dv) {
  const version = dv.getUint32(4, true);
  const total = dv.getUint32(8, true);
  if (version !== 2) throw new Error(`Unsupported GLB version ${version}; expected 2.`);
  if (total < 20 || total > bytes.byteLength) throw new Error('GLB length header is out of bounds.');
  let offset = 12;
  let json = null;
  let bin = null;
  while (offset + 8 <= total) {
    const chunkLen = dv.getUint32(offset, true);
    const chunkType = dv.getUint32(offset + 4, true);
    offset += 8;
    if (offset + chunkLen > total) throw new Error('GLB chunk extends past file length.');
    const slice = bytes.subarray(offset, offset + chunkLen);
    if (chunkType === CHUNK_JSON) json = JSON.parse(new TextDecoder().decode(slice));
    else if (chunkType === CHUNK_BIN && !bin) bin = slice;
    offset += chunkLen;
  }
  if (!json || typeof json !== 'object') throw new Error('GLB is missing its JSON chunk.');
  if (!String(json.asset?.version || '').startsWith('2.')) throw new Error('Unsupported glTF asset version.');
  return { json, bin };
}

function decodeDataUri(uri) {
  const match = /^data:([^;,]*);base64,([A-Za-z0-9+/=\s]+)$/.exec(String(uri || ''));
  if (!match) throw new Error('External glTF buffer URIs are not supported; expected embedded GLB or data URI.');
  const raw = typeof atob === 'function' ? atob(match[2].replace(/\s+/g, '')) : Buffer.from(match[2], 'base64').toString('binary');
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return { bytes: out, mimeType: match[1] || 'application/octet-stream' };
}

function resolveBuffers(json, bin) {
  const defs = Array.isArray(json.buffers) ? json.buffers : [];
  if (!defs.length && bin) return [bin];
  return defs.map((buf, idx) => {
    if (!buf.uri) {
      if (idx === 0 && bin) return bin;
      throw new Error(`glTF buffer ${idx} has no BIN chunk or URI.`);
    }
    return decodeDataUri(buf.uri).bytes;
  });
}

function readScalar(dv, byteOffset, compType, normalized) {
  let v = 0;
  if (compType === 5126) v = dv.getFloat32(byteOffset, true);
  else if (compType === 5123) v = dv.getUint16(byteOffset, true);
  else if (compType === 5125) v = dv.getUint32(byteOffset, true);
  else if (compType === 5121) v = dv.getUint8(byteOffset);
  else if (compType === 5122) v = dv.getInt16(byteOffset, true);
  else if (compType === 5120) v = dv.getInt8(byteOffset);
  else throw new Error(`Unsupported glTF componentType ${compType}.`);
  if (!normalized) return v;
  if (compType === 5121) return v / 255;
  if (compType === 5123) return v / 65535;
  if (compType === 5120) return Math.max(-1, v / 127);
  if (compType === 5122) return Math.max(-1, v / 32767);
  return v;
}

function readAccessor(json, buffers, index) {
  const acc = (json.accessors || [])[index];
  if (!acc) throw new Error(`Missing glTF accessor ${index}.`);
  const comps = TYPE_COMPS[acc.type];
  const compSize = COMP_BYTES[acc.componentType];
  if (!comps || !compSize) throw new Error(`Unsupported accessor type ${acc.type}/${acc.componentType}.`);
  const count = Number(acc.count || 0);
  if (!Number.isInteger(count) || count < 0 || count > 2_000_000) throw new Error('glTF accessor count is out of bounds.');
  const out = new Float32Array(count * comps);
  if (acc.bufferView === undefined) return { data: out, count, comps };
  const view = (json.bufferViews || [])[acc.bufferView];
  if (!view) throw new Error(`Missing glTF bufferView ${acc.bufferView}.`);
  const buf = buffers[view.buffer ?? 0];
  if (!buf) throw new Error(`Missing glTF buffer ${view.buffer ?? 0}.`);
  const base = (view.byteOffset || 0) + (acc.byteOffset || 0);
  const stride = view.byteStride || comps * compSize;
  const needed = count > 0 ? base + (count - 1) * stride + comps * compSize : base;
  if (base < 0 || needed > buf.byteLength) throw new Error(`glTF accessor ${index} exceeds buffer bounds.`);
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  for (let i = 0; i < count; i += 1) {
    const row = base + i * stride;
    for (let c = 0; c < comps; c += 1) out[i * comps + c] = readScalar(dv, row + c * compSize, acc.componentType, !!acc.normalized);
  }
  return { data: out, count, comps };
}

function identity4() {
  return new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
}

function mul4(a, b) {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c += 1) {
    for (let r = 0; r < 4; r += 1) {
      out[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    }
  }
  return out;
}

function nodeLocalMatrix(node) {
  if (Array.isArray(node.matrix) && node.matrix.length === 16) return new Float32Array(node.matrix);
  const [tx, ty, tz] = node.translation || [0, 0, 0];
  const [qx, qy, qz, qw] = node.rotation || [0, 0, 0, 1];
  const [sx, sy, sz] = node.scale || [1, 1, 1];
  const x2 = qx + qx, y2 = qy + qy, z2 = qz + qz;
  const xx = qx * x2, xy = qx * y2, xz = qx * z2, yy = qy * y2, yz = qy * z2, zz = qz * z2;
  const wx = qw * x2, wy = qw * y2, wz = qw * z2;
  return new Float32Array([
    (1 - (yy + zz)) * sx, (xy + wz) * sx, (xz - wy) * sx, 0,
    (xy - wz) * sy, (1 - (xx + zz)) * sy, (yz + wx) * sy, 0,
    (xz + wy) * sz, (yz - wx) * sz, (1 - (xx + yy)) * sz, 0,
    tx, ty, tz, 1,
  ]);
}

function normalMatrix3(m) {
  const a00 = m[0], a01 = m[1], a02 = m[2], a10 = m[4], a11 = m[5], a12 = m[6], a20 = m[8], a21 = m[9], a22 = m[10];
  const b01 = a22 * a11 - a12 * a21, b11 = -a22 * a10 + a12 * a20, b21 = a21 * a10 - a11 * a20;
  const det = a00 * b01 + a01 * b11 + a02 * b21;
  if (!Number.isFinite(det) || Math.abs(det) < 1e-12) return new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);
  const inv = 1 / det;
  return new Float32Array([
    b01 * inv, b11 * inv, b21 * inv,
    (-a22 * a01 + a02 * a21) * inv, (a22 * a00 - a02 * a20) * inv, (-a21 * a00 + a01 * a20) * inv,
    (a12 * a01 - a02 * a11) * inv, (-a12 * a00 + a02 * a10) * inv, (a11 * a00 - a01 * a10) * inv,
  ]);
}

function decodeImages(json, buffers) {
  return (json.images || []).map((img) => {
    if (img.bufferView !== undefined) {
      const view = (json.bufferViews || [])[img.bufferView];
      if (!view) return null;
      const buf = buffers[view.buffer ?? 0];
      if (!buf) return null;
      const start = view.byteOffset || 0;
      const len = view.byteLength || 0;
      if (start < 0 || start + len > buf.byteLength) return null;
      return { bytes: buf.slice(start, start + len), mimeType: img.mimeType || 'image/png' };
    }
    if (img.uri && String(img.uri).startsWith('data:')) return decodeDataUri(img.uri);
    return null;
  });
}

function resolveMaterial(json, index) {
  const mat = index !== undefined ? (json.materials || [])[index] : null;
  const pbr = mat?.pbrMetallicRoughness || {};
  const baseColor = Array.isArray(pbr.baseColorFactor) && pbr.baseColorFactor.length === 4
    ? pbr.baseColorFactor.map((n) => Math.max(0, Math.min(1, Number(n))))
    : [0.8, 0.82, 0.86, 1];
  const emissive = Array.isArray(mat?.emissiveFactor) && mat.emissiveFactor.length === 3
    ? mat.emissiveFactor.map((n) => Math.max(0, Math.min(1, Number(n))))
    : [0, 0, 0];
  const texIdx = pbr.baseColorTexture?.index;
  const texDef = texIdx !== undefined ? (json.textures || [])[texIdx] : null;
  return {
    name: mat?.name || `material_${index ?? 'default'}`,
    baseColor,
    metallic: pbr.metallicFactor === undefined ? 0.1 : Math.max(0, Math.min(1, Number(pbr.metallicFactor))),
    roughness: pbr.roughnessFactor === undefined ? 0.7 : Math.max(0.05, Math.min(1, Number(pbr.roughnessFactor))),
    emissive,
    doubleSided: !!mat?.doubleSided,
    alphaMode: mat?.alphaMode || 'OPAQUE',
    alphaCutoff: mat?.alphaCutoff === undefined ? 0.5 : Number(mat.alphaCutoff),
    imageIndex: texDef?.source !== undefined ? texDef.source : null,
  };
}

function fillFlatNormals(pos, nor) {
  for (let i = 0; i < pos.length; i += 9) {
    const ux = pos[i + 3] - pos[i], uy = pos[i + 4] - pos[i + 1], uz = pos[i + 5] - pos[i + 2];
    const vx = pos[i + 6] - pos[i], vy = pos[i + 7] - pos[i + 1], vz = pos[i + 8] - pos[i + 2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;
    for (let v = 0; v < 3; v += 1) { nor[i + v * 3] = nx; nor[i + v * 3 + 1] = ny; nor[i + v * 3 + 2] = nz; }
  }
}

function expandPrimitive(json, buffers, prim, world) {
  if (prim.mode !== undefined && prim.mode !== 4) return null;
  if (prim.attributes?.POSITION === undefined) return null;
  const posAcc = readAccessor(json, buffers, prim.attributes.POSITION);
  const norAcc = prim.attributes.NORMAL !== undefined ? readAccessor(json, buffers, prim.attributes.NORMAL) : null;
  const colAcc = prim.attributes.COLOR_0 !== undefined ? readAccessor(json, buffers, prim.attributes.COLOR_0) : null;
  const uvAcc = prim.attributes.TEXCOORD_0 !== undefined ? readAccessor(json, buffers, prim.attributes.TEXCOORD_0) : null;
  const idxAcc = prim.indices !== undefined ? readAccessor(json, buffers, prim.indices) : null;
  const vCount = idxAcc ? Math.floor(idxAcc.count / 3) * 3 : Math.floor(posAcc.count / 3) * 3;
  if (vCount < 3) return null;
  const positions = new Float32Array(vCount * 3);
  const normals = new Float32Array(vCount * 3);
  const colors = new Float32Array(vCount * 4);
  const uvs = new Float32Array(vCount * 2);
  const nm = normalMatrix3(world);
  for (let i = 0; i < vCount; i += 1) {
    const vi = idxAcc ? Math.round(idxAcc.data[i]) : i;
    if (vi < 0 || vi >= posAcc.count) throw new Error('glTF primitive index exceeds vertex count.');
    const px = posAcc.data[vi * 3], py = posAcc.data[vi * 3 + 1], pz = posAcc.data[vi * 3 + 2];
    const wx = world[0] * px + world[4] * py + world[8] * pz + world[12];
    const wy = world[1] * px + world[5] * py + world[9] * pz + world[13];
    const wz = world[2] * px + world[6] * py + world[10] * pz + world[14];
    if (!Number.isFinite(wx) || !Number.isFinite(wy) || !Number.isFinite(wz)) throw new Error('glTF vertex coordinate is not finite.');
    positions[i * 3] = wx; positions[i * 3 + 1] = wy; positions[i * 3 + 2] = wz;
    if (norAcc) {
      const nx = norAcc.data[vi * 3], ny = norAcc.data[vi * 3 + 1], nz = norAcc.data[vi * 3 + 2];
      let tx = nm[0] * nx + nm[3] * ny + nm[6] * nz, ty = nm[1] * nx + nm[4] * ny + nm[7] * nz, tz = nm[2] * nx + nm[5] * ny + nm[8] * nz;
      const len = Math.hypot(tx, ty, tz) || 1;
      normals[i * 3] = tx / len; normals[i * 3 + 1] = ty / len; normals[i * 3 + 2] = tz / len;
    }
    if (colAcc) {
      const cc = colAcc.comps;
      colors[i * 4] = colAcc.data[vi * cc]; colors[i * 4 + 1] = colAcc.data[vi * cc + 1]; colors[i * 4 + 2] = colAcc.data[vi * cc + 2];
      colors[i * 4 + 3] = cc === 4 ? colAcc.data[vi * cc + 3] : 1;
    } else { colors[i * 4] = 1; colors[i * 4 + 1] = 1; colors[i * 4 + 2] = 1; colors[i * 4 + 3] = 1; }
    if (uvAcc) { uvs[i * 2] = uvAcc.data[vi * 2]; uvs[i * 2 + 1] = uvAcc.data[vi * 2 + 1]; }
  }
  if (!norAcc) fillFlatNormals(positions, normals);
  return { positions, normals, colors, uvs, triangles: vCount / 3, material: resolveMaterial(json, prim.material) };
}

function collectRoots(json) {
  const scenes = Array.isArray(json.scenes) ? json.scenes : [];
  const active = scenes[json.scene ?? 0];
  if (active && Array.isArray(active.nodes) && active.nodes.length) return active.nodes;
  const nodes = Array.isArray(json.nodes) ? json.nodes : [];
  const children = new Set(nodes.flatMap((n) => n.children || []));
  return nodes.map((_, i) => i).filter((i) => !children.has(i));
}

function computeBounds(primitives) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const prim of primitives) {
    for (let i = 0; i < prim.positions.length; i += 3) {
      for (let a = 0; a < 3; a += 1) {
        if (prim.positions[i + a] < min[a]) min[a] = prim.positions[i + a];
        if (prim.positions[i + a] > max[a]) max[a] = prim.positions[i + a];
      }
    }
  }
  if (!Number.isFinite(min[0])) return { min: [0, 0, 0], max: [0, 0, 0], center: [0, 0, 0], radius: 1 };
  const center = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  const radius = Math.max(0.05, Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / 2);
  return { min, max, center, radius };
}

/** @description Decode a binary GLB or JSON glTF 2.0 into world-space primitives, materials, bounds, and images. */
export function decodeGltfScene(input) {
  const { json, bin } = parseGlb(input);
  const buffers = resolveBuffers(json, bin);
  const images = decodeImages(json, buffers);
  const nodes = Array.isArray(json.nodes) ? json.nodes : [];
  const meshes = Array.isArray(json.meshes) ? json.meshes : [];
  const primitives = [];
  const visited = new Set();
  const walk = (nodeIdx, parent) => {
    if (visited.has(nodeIdx)) return;
    const node = nodes[nodeIdx];
    if (!node) return;
    visited.add(nodeIdx);
    const world = mul4(parent, nodeLocalMatrix(node));
    if (node.mesh !== undefined && meshes[node.mesh]) {
      for (const prim of meshes[node.mesh].primitives || []) {
        const built = expandPrimitive(json, buffers, prim, world);
        if (built) primitives.push(built);
      }
    }
    for (const child of node.children || []) walk(child, world);
    visited.delete(nodeIdx);
  };
  const roots = collectRoots(json);
  if (roots.length) {
    for (const r of roots) walk(r, identity4());
  } else {
    for (const mesh of meshes) {
      for (const prim of mesh.primitives || []) {
        const built = expandPrimitive(json, buffers, prim, identity4());
        if (built) primitives.push(built);
      }
    }
  }
  if (!primitives.length) throw new Error('glTF contains no renderable triangle meshes.');
  primitives.sort((a, b) => (a.material.alphaMode === 'BLEND' ? 1 : 0) - (b.material.alphaMode === 'BLEND' ? 1 : 0));
  const b = computeBounds(primitives);
  const triangleCount = primitives.reduce((sum, p) => sum + p.triangles, 0);
  return {
    primitives,
    bounds: { min: b.min, max: b.max },
    center: b.center,
    radius: b.radius,
    triangleCount,
    materialCount: (json.materials || []).length,
    images,
  };
}

// ── Camera math (Y-up column-major 4×4) ───────────────────────────────────

function perspective4(fov, aspect, near, far) {
  const f = 1 / Math.tan(fov / 2), nf = 1 / (near - far);
  return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0]);
}
const trans4 = (x, y, z) => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]);
const rotX4 = (a) => new Float32Array([1, 0, 0, 0, 0, Math.cos(a), Math.sin(a), 0, 0, -Math.sin(a), Math.cos(a), 0, 0, 0, 0, 1]);
const rotY4 = (a) => new Float32Array([Math.cos(a), 0, -Math.sin(a), 0, 0, 1, 0, 0, Math.sin(a), 0, Math.cos(a), 0, 0, 0, 0, 1]);

function cameraMatrices(cam, aspect) {
  const dist = cam.radius * cam.dist;
  const rot = mul4(rotX4(cam.pitch), rotY4(cam.yaw));
  const mv = mul4(trans4(cam.pan[0], cam.pan[1], -dist), mul4(rot, trans4(-cam.center[0], -cam.center[1], -cam.center[2])));
  const mvp = mul4(perspective4(0.75, aspect, Math.max(0.005, cam.radius * 0.02), Math.max(20, cam.radius * 60)), mv);
  return { mv, mvp };
}

function buildXzGrid(center, radius, floorY) {
  const step = Math.pow(10, Math.floor(Math.log10(Math.max(0.1, radius * 0.6))));
  const half = Math.ceil((radius * 1.8) / step) * step;
  const ticks = Math.min(24, Math.max(2, Math.round(half / step)));
  const span = ticks * step;
  const cx = Math.round(center[0] / step) * step, cz = Math.round(center[2] / step) * step;
  const lines = [];
  for (let i = -ticks; i <= ticks; i += 1) {
    const o = i * step;
    lines.push(cx - span, floorY, cz + o, cx + span, floorY, cz + o, cx + o, floorY, cz - span, cx + o, floorY, cz + span);
  }
  return new Float32Array(lines);
}

function buildWirePositions(pos) {
  const out = new Float32Array((pos.length / 9) * 18);
  let k = 0;
  for (let i = 0; i < pos.length; i += 9) {
    const a = i, b = i + 3, c = i + 6;
    out[k++] = pos[a]; out[k++] = pos[a + 1]; out[k++] = pos[a + 2]; out[k++] = pos[b]; out[k++] = pos[b + 1]; out[k++] = pos[b + 2];
    out[k++] = pos[b]; out[k++] = pos[b + 1]; out[k++] = pos[b + 2]; out[k++] = pos[c]; out[k++] = pos[c + 1]; out[k++] = pos[c + 2];
    out[k++] = pos[c]; out[k++] = pos[c + 1]; out[k++] = pos[c + 2]; out[k++] = pos[a]; out[k++] = pos[a + 1]; out[k++] = pos[a + 2];
  }
  return out;
}

// ── WebGL backend ─────────────────────────────────────────────────────────

const VS_SRC = `
attribute vec3 aPos;
attribute vec3 aNor;
attribute vec4 aCol;
attribute vec2 aUv;
uniform mat4 uMvp;
uniform mat4 uMv;
varying vec3 vNor;
varying vec3 vViewPos;
varying vec4 vCol;
varying vec2 vUv;
void main() {
  gl_Position = uMvp * vec4(aPos, 1.0);
  vNor = mat3(uMv) * aNor;
  vViewPos = (uMv * vec4(aPos, 1.0)).xyz;
  vCol = aCol;
  vUv = aUv;
}`;

const FS_SRC = `
precision mediump float;
uniform vec4 uBaseColor;
uniform vec3 uEmissive;
uniform float uMetallic;
uniform float uRoughness;
uniform float uUnlit;
uniform float uHasTex;
uniform sampler2D uTex;
varying vec3 vNor;
varying vec3 vViewPos;
varying vec4 vCol;
varying vec2 vUv;
void main() {
  if (uUnlit > 0.5) {
    gl_FragColor = uBaseColor;
    return;
  }
  vec4 tex = uHasTex > 0.5 ? texture2D(uTex, vUv) : vec4(1.0);
  vec3 albedo = uBaseColor.rgb * vCol.rgb * tex.rgb;
  float alpha = uBaseColor.a * vCol.a * tex.a;
  vec3 n = normalize(vNor);
  if (!gl_FrontFacing) n = -n;
  vec3 v = normalize(-vViewPos);
  vec3 lKey = normalize(vec3(0.55, 0.78, 0.65));
  vec3 lFill = normalize(vec3(-0.65, 0.25, -0.45));
  float diffKey = max(dot(n, lKey), 0.0);
  float diffFill = max(dot(n, lFill), 0.0);
  float hemi = 0.26 + 0.14 * clamp(n.y * 0.5 + 0.5, 0.0, 1.0);
  vec3 h = normalize(lKey + v);
  float shininess = mix(48.0, 6.0, uRoughness);
  float spec = pow(max(dot(n, h), 0.0), shininess) * mix(0.18, 0.55, uMetallic) * (1.0 - uRoughness * 0.65);
  vec3 lit = albedo * (hemi + 0.68 * diffKey + 0.22 * diffFill) + mix(vec3(1.0), albedo, uMetallic) * spec + uEmissive;
  vec3 srgb = pow(clamp(lit, 0.0, 1.0), vec3(1.0 / 2.2));
  gl_FragColor = vec4(srgb, alpha);
}`;

function compileShader(gl, type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    const msg = gl.getShaderInfoLog(s) || 'shader compile failed';
    gl.deleteShader(s);
    throw new Error(msg);
  }
  return s;
}

function linkProgram(gl) {
  const prog = gl.createProgram();
  const vs = compileShader(gl, gl.VERTEX_SHADER, VS_SRC);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, FS_SRC);
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const msg = gl.getProgramInfoLog(prog) || 'program link failed';
    gl.deleteProgram(prog);
    throw new Error(msg);
  }
  return prog;
}

function uploadTexture(gl, imgDef, onReady) {
  if (!imgDef || typeof Blob === 'undefined' || typeof URL === 'undefined') return null;
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));
  const blobUrl = URL.createObjectURL(new Blob([imgDef.bytes], { type: imgDef.mimeType }));
  const img = new Image();
  img.onload = () => {
    URL.revokeObjectURL(blobUrl);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    onReady();
  };
  img.onerror = () => URL.revokeObjectURL(blobUrl);
  img.src = blobUrl;
  return tex;
}

function resizeCanvas(canvas) {
  const w = canvas.clientWidth || 320, h = canvas.clientHeight || 240;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const pw = Math.round(w * dpr), ph = Math.round(h * dpr);
  if (canvas.width !== pw || canvas.height !== ph) { canvas.width = pw; canvas.height = ph; }
  return { w, h, dpr };
}

function makeGlBuffer(gl, arr) {
  const b = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, b);
  gl.bufferData(gl.ARRAY_BUFFER, arr, gl.STATIC_DRAW);
  return b;
}

function drawWebGlBatch(gl, loc, b, textures, wireframe) {
  const m = b.material;
  const tex = m.imageIndex !== null ? textures[m.imageIndex] : null;
  if (m.doubleSided) gl.disable(gl.CULL_FACE); else gl.enable(gl.CULL_FACE);
  if (m.alphaMode === 'BLEND') { gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); } else gl.disable(gl.BLEND);
  gl.uniform1f(loc.uUnlit, 0);
  gl.uniform4fv(loc.uBaseColor, m.baseColor);
  gl.uniform3fv(loc.uEmissive, m.emissive);
  gl.uniform1f(loc.uMetallic, m.metallic);
  gl.uniform1f(loc.uRoughness, m.roughness);
  gl.uniform1f(loc.uHasTex, tex ? 1 : 0);
  if (tex) { gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(loc.uTex, 0); }
  gl.bindBuffer(gl.ARRAY_BUFFER, b.pos); gl.enableVertexAttribArray(loc.aPos); gl.vertexAttribPointer(loc.aPos, 3, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, b.nor); gl.enableVertexAttribArray(loc.aNor); gl.vertexAttribPointer(loc.aNor, 3, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, b.col); gl.enableVertexAttribArray(loc.aCol); gl.vertexAttribPointer(loc.aCol, 4, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, b.uv); gl.enableVertexAttribArray(loc.aUv); gl.vertexAttribPointer(loc.aUv, 2, gl.FLOAT, false, 0, 0);
  gl.drawArrays(gl.TRIANGLES, 0, b.vertexCount);
  if (!wireframe) return;
  gl.uniform1f(loc.uUnlit, 1);
  gl.uniform4f(loc.uBaseColor, 0.92, 0.96, 1, 0.65);
  gl.disableVertexAttribArray(loc.aNor); gl.disableVertexAttribArray(loc.aCol); gl.disableVertexAttribArray(loc.aUv);
  gl.bindBuffer(gl.ARRAY_BUFFER, b.wire); gl.vertexAttribPointer(loc.aPos, 3, gl.FLOAT, false, 0, 0);
  gl.drawArrays(gl.LINES, 0, b.wireCount);
}

function drawWebGlGrid(gl, loc, gridBuf, gridCount) {
  if (!gridCount) return;
  gl.disable(gl.BLEND);
  gl.uniform1f(loc.uUnlit, 1);
  gl.uniform4f(loc.uBaseColor, 0.45, 0.5, 0.6, 0.35);
  gl.disableVertexAttribArray(loc.aNor); gl.disableVertexAttribArray(loc.aCol); gl.disableVertexAttribArray(loc.aUv);
  gl.bindBuffer(gl.ARRAY_BUFFER, gridBuf); gl.enableVertexAttribArray(loc.aPos); gl.vertexAttribPointer(loc.aPos, 3, gl.FLOAT, false, 0, 0);
  gl.drawArrays(gl.LINES, 0, gridCount);
}

function createWebGlBackend(canvas, gl, state, invalidate) {
  const prog = linkProgram(gl);
  gl.useProgram(prog);
  const loc = {
    aPos: gl.getAttribLocation(prog, 'aPos'), aNor: gl.getAttribLocation(prog, 'aNor'),
    aCol: gl.getAttribLocation(prog, 'aCol'), aUv: gl.getAttribLocation(prog, 'aUv'),
    uMvp: gl.getUniformLocation(prog, 'uMvp'), uMv: gl.getUniformLocation(prog, 'uMv'),
    uBaseColor: gl.getUniformLocation(prog, 'uBaseColor'), uEmissive: gl.getUniformLocation(prog, 'uEmissive'),
    uMetallic: gl.getUniformLocation(prog, 'uMetallic'), uRoughness: gl.getUniformLocation(prog, 'uRoughness'),
    uUnlit: gl.getUniformLocation(prog, 'uUnlit'), uHasTex: gl.getUniformLocation(prog, 'uHasTex'),
    uTex: gl.getUniformLocation(prog, 'uTex'),
  };
  const gridBuf = gl.createBuffer();
  let batches = [], textures = [], gridCount = 0;

  const releaseScene = () => {
    for (const b of batches) { gl.deleteBuffer(b.pos); gl.deleteBuffer(b.nor); gl.deleteBuffer(b.col); gl.deleteBuffer(b.uv); gl.deleteBuffer(b.wire); }
    for (const t of textures) if (t) gl.deleteTexture(t);
    batches = []; textures = []; gridCount = 0;
  };
  const upload = (scene) => {
    releaseScene();
    textures = scene.images.map((img) => uploadTexture(gl, img, invalidate));
    batches = scene.primitives.map((p) => ({
      pos: makeGlBuffer(gl, p.positions), nor: makeGlBuffer(gl, p.normals), col: makeGlBuffer(gl, p.colors),
      uv: makeGlBuffer(gl, p.uvs), wire: makeGlBuffer(gl, buildWirePositions(p.positions)),
      vertexCount: p.triangles * 3, wireCount: p.triangles * 6, material: p.material,
    }));
    const grid = buildXzGrid(scene.center, scene.radius, scene.bounds.min[1]);
    gridCount = grid.length / 3;
    gl.bindBuffer(gl.ARRAY_BUFFER, gridBuf);
    gl.bufferData(gl.ARRAY_BUFFER, grid, gl.STATIC_DRAW);
  };
  const render = () => {
    const { w, h } = resizeCanvas(canvas);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.enable(gl.DEPTH_TEST);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const { mv, mvp } = cameraMatrices(state, w / h);
    gl.uniformMatrix4fv(loc.uMvp, false, mvp);
    gl.uniformMatrix4fv(loc.uMv, false, mv);
    drawWebGlGrid(gl, loc, gridBuf, gridCount);
    for (const b of batches) drawWebGlBatch(gl, loc, b, textures, state.wireframe);
  };
  const dispose = () => { releaseScene(); gl.deleteBuffer(gridBuf); gl.deleteProgram(prog); gl.useProgram(null); };
  return { name: 'webgl', upload, clear: releaseScene, render, dispose };
}

// ── Software Canvas 2D fallback (zero GPU / headless safety) ──────────────

function projectPoint(m, x, y, z, w, h) {
  const cx = m[0] * x + m[4] * y + m[8] * z + m[12];
  const cy = m[1] * x + m[5] * y + m[9] * z + m[13];
  const cz = m[2] * x + m[6] * y + m[10] * z + m[14];
  const cw = m[3] * x + m[7] * y + m[11] * z + m[15];
  if (cw <= 1e-4) return null;
  return [(cx / cw * 0.5 + 0.5) * w, (0.5 - cy / cw * 0.5) * h, cz / cw];
}

function shadeTriColor(mat, nView, vc) {
  let nx = nView[0], ny = nView[1], nz = nView[2];
  const len = Math.hypot(nx, ny, nz) || 1;
  nx /= len; ny /= len; nz /= len;
  if (nz < 0) { nx = -nx; ny = -ny; nz = -nz; }
  const dKey = Math.max(0, nx * 0.47 + ny * 0.67 + nz * 0.56);
  const dFill = Math.max(0, -nx * 0.71 + ny * 0.27 - nz * 0.49);
  const hemi = 0.26 + 0.14 * Math.max(0, Math.min(1, ny * 0.5 + 0.5));
  const f = hemi + 0.68 * dKey + 0.22 * dFill;
  const ch = (i) => Math.round(Math.pow(Math.max(0, Math.min(1, mat.baseColor[i] * vc[i] * f + mat.emissive[i])), 1 / 2.2) * 255);
  return `rgba(${ch(0)},${ch(1)},${ch(2)},${(mat.baseColor[3] * vc[3]).toFixed(3)})`;
}

function draw2dGrid(ctx, grid, mvp, w, h) {
  ctx.strokeStyle = 'rgba(130,145,170,0.32)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = 0; i < grid.length; i += 6) {
    const a = projectPoint(mvp, grid[i], grid[i + 1], grid[i + 2], w, h);
    const b = projectPoint(mvp, grid[i + 3], grid[i + 4], grid[i + 5], w, h);
    if (a && b) { ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); }
  }
  ctx.stroke();
}

function collectProjectedTris(primitives, mv, mvp, w, h) {
  const tris = [];
  for (const p of primitives) {
    for (let i = 0; i < p.positions.length; i += 9) {
      const p0 = projectPoint(mvp, p.positions[i], p.positions[i + 1], p.positions[i + 2], w, h);
      const p1 = projectPoint(mvp, p.positions[i + 3], p.positions[i + 4], p.positions[i + 5], w, h);
      const p2 = projectPoint(mvp, p.positions[i + 6], p.positions[i + 7], p.positions[i + 8], w, h);
      if (!p0 || !p1 || !p2) continue;
      const area = (p1[0] - p0[0]) * (p2[1] - p0[1]) - (p2[0] - p0[0]) * (p1[1] - p0[1]);
      if (!p.material.doubleSided && area > 0) continue;
      const nx = (p.normals[i] + p.normals[i + 3] + p.normals[i + 6]) / 3;
      const ny = (p.normals[i + 1] + p.normals[i + 4] + p.normals[i + 7]) / 3;
      const nz = (p.normals[i + 2] + p.normals[i + 5] + p.normals[i + 8]) / 3;
      const nv = [mv[0] * nx + mv[4] * ny + mv[8] * nz, mv[1] * nx + mv[5] * ny + mv[9] * nz, mv[2] * nx + mv[6] * ny + mv[10] * nz];
      const ci = (i / 3) * 4;
      const vc = [p.colors[ci], p.colors[ci + 1], p.colors[ci + 2], p.colors[ci + 3]];
      tris.push({ p0, p1, p2, depth: (p0[2] + p1[2] + p2[2]) / 3, fill: shadeTriColor(p.material, nv, vc) });
    }
  }
  tris.sort((a, b) => b.depth - a.depth);
  return tris;
}

function createCanvas2dBackend(canvas, ctx, state) {
  let scene = null, grid = new Float32Array(0);
  const upload = (decoded) => { scene = decoded; grid = buildXzGrid(decoded.center, decoded.radius, decoded.bounds.min[1]); };
  const render = () => {
    const { w, h, dpr } = resizeCanvas(canvas);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (!scene) return;
    const { mv, mvp } = cameraMatrices(state, w / h);
    draw2dGrid(ctx, grid, mvp, w, h);
    for (const t of collectProjectedTris(scene.primitives, mv, mvp, w, h)) {
      ctx.beginPath();
      ctx.moveTo(t.p0[0], t.p0[1]); ctx.lineTo(t.p1[0], t.p1[1]); ctx.lineTo(t.p2[0], t.p2[1]);
      ctx.closePath();
      ctx.fillStyle = t.fill;
      ctx.fill();
      if (state.wireframe) { ctx.strokeStyle = 'rgba(235,245,255,0.65)'; ctx.stroke(); }
    }
  };
  return { name: 'canvas2d', upload, clear: () => { scene = null; grid = new Float32Array(0); }, render, dispose: () => { scene = null; } };
}

// ── Interactive controls & public mount API ───────────────────────────────

function bindOrbitControls(canvas, state, invalidate, resetView) {
  const offs = [];
  const on = (el, type, fn, opts) => { el.addEventListener(type, fn, opts); offs.push(() => el.removeEventListener(type, fn, opts)); };
  let drag = null;
  on(canvas, 'pointerdown', (ev) => {
    drag = { x: ev.clientX, y: ev.clientY, pan: ev.shiftKey || ev.button === 2 };
    if (canvas.setPointerCapture) try { canvas.setPointerCapture(ev.pointerId); } catch {}
  });
  on(canvas, 'pointermove', (ev) => {
    if (!drag) return;
    const dx = ev.clientX - drag.x, dy = ev.clientY - drag.y;
    drag.x = ev.clientX; drag.y = ev.clientY;
    if (drag.pan) {
      state.pan[0] += dx * state.radius * 0.0035 * state.dist;
      state.pan[1] -= dy * state.radius * 0.0035 * state.dist;
    } else {
      state.yaw += dx * 0.01;
      state.pitch = Math.max(-1.48, Math.min(1.48, state.pitch + dy * 0.01));
    }
    invalidate();
  });
  on(canvas, 'pointerup', () => { drag = null; });
  on(canvas, 'pointercancel', () => { drag = null; });
  on(canvas, 'wheel', (ev) => {
    ev.preventDefault();
    state.dist = Math.max(1.1, Math.min(12, state.dist * (ev.deltaY > 0 ? 1.1 : 0.9)));
    invalidate();
  }, { passive: false });
  on(canvas, 'dblclick', resetView);
  on(canvas, 'contextmenu', (ev) => ev.preventDefault());
  on(window, 'resize', invalidate);
  return () => offs.forEach((off) => off());
}

function initialViewerState() {
  return {
    center: [0, 0, 0], radius: 1, yaw: DEFAULT_CAM.yaw, pitch: DEFAULT_CAM.pitch,
    dist: DEFAULT_CAM.dist, pan: [0, 0], wireframe: false, triangles: 0,
    materials: 0, primitives: 0, dirty: false, frame: 0, disposed: false,
  };
}

function selectBackend(canvas, state, invalidate) {
  const opts = { antialias: true, alpha: true, preserveDrawingBuffer: true };
  const gl = canvas.getContext('webgl', opts) || canvas.getContext('experimental-webgl', opts);
  if (gl) return createWebGlBackend(canvas, gl, state, invalidate);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Neither WebGL nor 2D canvas context is available.');
  return createCanvas2dBackend(canvas, ctx, state);
}

/** @description Mount an interactive colour glTF 2.0 / GLB viewer onto a canvas. */
export function mountGltfViewer(canvas) {
  const state = initialViewerState();
  let backend = null;
  const draw = () => { state.frame = 0; state.dirty = false; if (!state.disposed && backend) backend.render(); };
  const invalidate = () => { if (!state.dirty && !state.disposed) { state.dirty = true; state.frame = requestAnimationFrame(draw); } };
  backend = selectBackend(canvas, state, invalidate);
  const resetView = () => { state.yaw = DEFAULT_CAM.yaw; state.pitch = DEFAULT_CAM.pitch; state.dist = DEFAULT_CAM.dist; state.pan = [0, 0]; invalidate(); };
  const load = (buffer) => {
    if (state.disposed) throw new Error('The glTF viewer has been disposed.');
    const decoded = decodeGltfScene(buffer);
    Object.assign(state, { center: [...decoded.center], radius: decoded.radius, triangles: decoded.triangleCount, materials: decoded.materialCount, primitives: decoded.primitives.length });
    backend.upload(decoded);
    resetView();
    return { triangles: decoded.triangleCount, materials: decoded.materialCount, primitives: decoded.primitives.length, backend: backend.name, bounds: decoded.bounds };
  };
  const clear = () => { Object.assign(state, { triangles: 0, materials: 0, primitives: 0 }); backend.clear(); invalidate(); };
  const setWireframe = (on) => { state.wireframe = !!on; invalidate(); };
  const unbind = bindOrbitControls(canvas, state, invalidate, resetView);
  const dispose = () => { if (state.disposed) return; state.disposed = true; cancelAnimationFrame(state.frame); unbind(); backend.dispose(); };
  invalidate();
  return {
    apiVersion: 1, backend: backend.name, load, clear, resize: invalidate, resetView, setWireframe, dispose,
    getCamera: () => ({ yaw: state.yaw, pitch: state.pitch, dist: state.dist, pan: [...state.pan] }),
    stats: () => ({ backend: backend.name, triangles: state.triangles, materials: state.materials, primitives: state.primitives, wireframe: state.wireframe }),
  };
}
