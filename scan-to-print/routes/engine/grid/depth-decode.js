"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DEPTH_UPLOAD_LIMITS = void 0;
exports.parseDepthHeader = parseDepthHeader;
exports.depthMapFromFloat32 = depthMapFromFloat32;
exports.depthMapFromUint16 = depthMapFromUint16;
exports.cameraRotationFromEulerDeg = cameraRotationFromEulerDeg;
exports.parsePerspectiveDepthHeader = parsePerspectiveDepthHeader;
exports.perspectiveImageFromFloat32 = perspectiveImageFromFloat32;
exports.perspectiveImageFromUint16 = perspectiveImageFromUint16;
const depth_reproject_1 = require("./depth-reproject");
const views_1 = require("./views");
/** @description Published bounds for an uploaded range image. */
exports.DEPTH_UPLOAD_LIMITS = Object.freeze({
    /** Largest image accepted, pixels (4096 x 4096; a phone depth frame is a few hundred on a side). */
    maxPixels: 16_777_216,
    /** Millimetres per stored unit. */
    depthScale: { default: 1, min: 1e-6, max: 1e6 },
    /** The accepted encodings. */
    formats: ['png16', 'f32le'],
    /** Accepted projection models. */
    projections: ['orthographic', 'perspective'],
    /** Accepted perspective range measurements. */
    depthKinds: ['z', 'range'],
    /** Perspective re-projection bounds. */
    reprojection: depth_reproject_1.REPROJECTION_LIMITS,
});
/** @description A finite number from a multipart field (every field arrives as a string). */
function numberField(raw, key, fallback) {
    const value = raw[key];
    if (value === undefined || value === null || value === '') {
        if (fallback !== undefined)
            return fallback;
        throw new RangeError(`Depth header field ${key} is required`);
    }
    const n = typeof value === 'number' ? value : Number(String(value).trim());
    if (!Number.isFinite(n) || (typeof value === 'string' && value.trim() === ''))
        throw new RangeError(`Depth header field ${key} must be a finite number`);
    return n;
}
/**
 * @description Read and validate the header of a range-image upload.
 * @param raw - The multipart fields (or any object of the same shape).
 * @param size - The image size when the container carries it (PNG); must then agree with any sent.
 * @returns The validated header.
 * @throws RangeError naming the first field that is missing, malformed or out of bounds.
 */
function parseDepthHeader(raw, size) {
    const format = raw.format;
    if (!exports.DEPTH_UPLOAD_LIMITS.formats.includes(format))
        throw new RangeError(`Depth header field format must be one of ${exports.DEPTH_UPLOAD_LIMITS.formats.join(', ')}`);
    if (!(0, views_1.isViewName)(raw.view))
        throw new RangeError(`Depth header field view must be one of ${views_1.VIEW_NAMES.join(', ')}`);
    const width = size ? numberField(raw, 'width', size.width) : numberField(raw, 'width');
    const height = size ? numberField(raw, 'height', size.height) : numberField(raw, 'height');
    if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0)
        throw new RangeError('Depth header width and height must be positive integers');
    if (size && (width !== size.width || height !== size.height))
        throw new RangeError(`Depth header says ${width}x${height} but the image is ${size.width}x${size.height}`);
    if (width * height > exports.DEPTH_UPLOAD_LIMITS.maxPixels)
        throw new RangeError(`Depth image exceeds ${exports.DEPTH_UPLOAD_LIMITS.maxPixels} pixels`);
    const mmPerPx = numberField(raw, 'mmPerPx');
    if (!(mmPerPx > 0))
        throw new RangeError('Depth header field mmPerPx must be positive');
    const bound = exports.DEPTH_UPLOAD_LIMITS.depthScale;
    const depthScale = numberField(raw, 'depthScale', bound.default);
    if (depthScale < bound.min || depthScale > bound.max)
        throw new RangeError(`Depth header field depthScale must be between ${bound.min} and ${bound.max}`);
    return {
        format: format, view: raw.view, width, height, mmPerPx, depthScale,
        uCenterPx: numberField(raw, 'uCenterPx'), vCenterPx: numberField(raw, 'vCenterPx'),
        uCenterMm: numberField(raw, 'uCenterMm', 0), vCenterMm: numberField(raw, 'vCenterMm', 0), planeMm: numberField(raw, 'planeMm'),
    };
}
/** @description The map shell every decoder fills. */
function emptyMap(h) {
    return {
        view: h.view, width: h.width, height: h.height, mmPerPx: h.mmPerPx, uCenterPx: h.uCenterPx, vCenterPx: h.vCenterPx,
        uCenterMm: h.uCenterMm, vCenterMm: h.vCenterMm, planeMm: h.planeMm, data: new Float32Array(h.width * h.height),
    };
}
/**
 * @description Decode a little-endian float32 range image. NaN and +-Infinity are no return; every
 * finite value (zero included: the surface may sit on the sensor plane) is a range.
 * @param bytes - Exactly `width x height x 4` bytes.
 * @param header - From {@link parseDepthHeader} with `format: 'f32le'`.
 * @returns The depth map, millimetres.
 * @throws RangeError when the byte count does not match the header.
 */
function depthMapFromFloat32(bytes, header) {
    if (bytes.length !== header.width * header.height * 4)
        throw new RangeError(`A ${header.width}x${header.height} float32 range image is ${header.width * header.height * 4} bytes, not ${bytes.length}`);
    const map = emptyMap(header);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    for (let i = 0; i < map.data.length; i += 1) {
        const value = view.getFloat32(i * 4, true);
        map.data[i] = Number.isFinite(value) ? value * header.depthScale : NaN;
    }
    return map;
}
/**
 * @description Decode 16-bit unsigned range values (a depth PNG's samples). 0 is no return, the
 * convention every 16-bit depth format shares; any other value is `value x depthScale` millimetres.
 * @param values - `width x height` samples, row-major.
 * @param header - From {@link parseDepthHeader} with `format: 'png16'`.
 * @returns The depth map, millimetres.
 * @throws RangeError when the sample count does not match the header.
 */
function depthMapFromUint16(values, header) {
    if (values.length !== header.width * header.height)
        throw new RangeError(`A ${header.width}x${header.height} 16-bit range image has ${header.width * header.height} samples, not ${values.length}`);
    const map = emptyMap(header);
    for (let i = 0; i < map.data.length; i += 1)
        map.data[i] = values[i] === 0 ? NaN : values[i] * header.depthScale;
    return map;
}
/** @description Multiply two row-major 3x3 matrices. */
function mul3(a, b) {
    const out = new Array(9);
    for (let r = 0; r < 3; r += 1)
        for (let c = 0; c < 3; c += 1) {
            out[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c];
        }
    return out;
}
/**
 * @description Build an exact proper orthonormal camera-to-world 3x3 rotation (row-major) from a
 * canonical view's camera basis plus local pitch (about camera +X), yaw (about camera +Y), and roll
 * (about camera +Z) tilts in degrees.
 */
function cameraRotationFromEulerDeg(view, pitchDeg = 0, yawDeg = 0, rollDeg = 0) {
    if (!(0, views_1.isViewName)(view))
        throw new RangeError(`Depth header field view must be one of ${views_1.VIEW_NAMES.join(', ')}`);
    if (![pitchDeg, yawDeg, rollDeg].every(Number.isFinite))
        throw new RangeError('Camera tilt angles (pitchDeg, yawDeg, rollDeg) must be finite numbers');
    const f = views_1.VIEW_FRAMES[view];
    const u = (0, views_1.axisVector)(f.u);
    const v = (0, views_1.axisVector)(f.v);
    const l = (0, views_1.axisVector)(f.look);
    const r0 = [u.x, v.x, l.x, u.y, v.y, l.y, u.z, v.z, l.z];
    const rad = (d) => (d * Math.PI) / 180;
    const [cp, sp] = [Math.cos(rad(pitchDeg)), Math.sin(rad(pitchDeg))];
    const [cy, sy] = [Math.cos(rad(yawDeg)), Math.sin(rad(yawDeg))];
    const [cr, sr] = [Math.cos(rad(rollDeg)), Math.sin(rad(rollDeg))];
    const rx = [1, 0, 0, 0, cp, -sp, 0, sp, cp];
    const ry = [cy, 0, sy, 0, 1, 0, -sy, 0, cy];
    const rz = [cr, -sr, 0, sr, cr, 0, 0, 0, 1];
    return mul3(r0, mul3(rz, mul3(ry, rx)));
}
/** @description Parse a 3D camera position in world mm from either `posePositionMm` or `posX`/`posY`/`posZ`. */
function parsePositionField(raw) {
    const pos = raw.posePositionMm;
    if (pos !== undefined && pos !== null && pos !== '') {
        let parsed = pos;
        if (typeof pos === 'string') {
            try {
                parsed = JSON.parse(pos);
            }
            catch {
                const parts = pos.split(',').map((s) => Number(s.trim()));
                if (parts.length === 3 && parts.every(Number.isFinite))
                    return { x: parts[0], y: parts[1], z: parts[2] };
                throw new RangeError('Depth header field posePositionMm must be [x, y, z] or {x, y, z} in mm');
            }
        }
        if (Array.isArray(parsed) && parsed.length === 3 && parsed.every((n) => typeof n === 'number' && Number.isFinite(n))) {
            return { x: parsed[0], y: parsed[1], z: parsed[2] };
        }
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            const o = parsed;
            if ([o.x, o.y, o.z].every((n) => typeof n === 'number' && Number.isFinite(n)))
                return { x: o.x, y: o.y, z: o.z };
        }
        throw new RangeError('Depth header field posePositionMm must be [x, y, z] or {x, y, z} in mm');
    }
    return { x: numberField(raw, 'posX'), y: numberField(raw, 'posY'), z: numberField(raw, 'posZ') };
}
/** @description Parse a 9-element row-major camera-to-world rotation, or derive it from view + Euler tilts. */
function parseRotationField(raw, viewHint) {
    const rot = raw.poseRotation;
    if (rot !== undefined && rot !== null && rot !== '') {
        let arr = rot;
        if (typeof rot === 'string') {
            const trimmed = rot.trim();
            if (trimmed.startsWith('[')) {
                try {
                    arr = JSON.parse(trimmed);
                }
                catch {
                    throw new RangeError('Depth header field poseRotation must be nine finite numbers');
                }
            }
            else {
                arr = trimmed.split(',').map((s) => Number(s.trim()));
            }
        }
        if (!Array.isArray(arr) || arr.length !== 9 || !arr.every((n) => typeof n === 'number' && Number.isFinite(n))) {
            throw new RangeError('Depth header field poseRotation must be nine finite numbers (row-major 3x3)');
        }
        return arr;
    }
    if (!viewHint)
        throw new RangeError('Perspective depth upload requires poseRotation (9 numbers) or a canonical view');
    return cameraRotationFromEulerDeg(viewHint, numberField(raw, 'pitchDeg', 0), numberField(raw, 'yawDeg', 0), numberField(raw, 'rollDeg', 0));
}
/** @description Optional positive integer pixel dimension defaulting to `fallback`. */
function positiveIntField(raw, key, fallback) {
    const v = numberField(raw, key, fallback);
    if (!Number.isInteger(v) || v <= 0)
        throw new RangeError(`Depth header field ${key} must be a positive integer`);
    return v;
}
/**
 * @description Read and validate the header of a perspective range-image upload (BACKLOG B2).
 * @param raw - Multipart form fields.
 * @param size - Image dimensions when read from a PNG container.
 * @returns Validated perspective image metadata and orthographic re-projection target.
 * @throws RangeError naming the first missing, malformed or out-of-bounds field.
 */
function parsePerspectiveDepthHeader(raw, size) {
    const format = raw.format;
    if (!exports.DEPTH_UPLOAD_LIMITS.formats.includes(format))
        throw new RangeError(`Depth header field format must be one of ${exports.DEPTH_UPLOAD_LIMITS.formats.join(', ')}`);
    const width = positiveIntField(raw, 'width', size?.width);
    const height = positiveIntField(raw, 'height', size?.height);
    if (size && (width !== size.width || height !== size.height))
        throw new RangeError(`Depth header says ${width}x${height} but the image is ${size.width}x${size.height}`);
    if (width * height > exports.DEPTH_UPLOAD_LIMITS.maxPixels)
        throw new RangeError(`Depth image exceeds ${exports.DEPTH_UPLOAD_LIMITS.maxPixels} pixels`);
    const depthScale = numberField(raw, 'depthScale', exports.DEPTH_UPLOAD_LIMITS.depthScale.default);
    if (depthScale < exports.DEPTH_UPLOAD_LIMITS.depthScale.min || depthScale > exports.DEPTH_UPLOAD_LIMITS.depthScale.max)
        throw new RangeError(`Depth header field depthScale must be between ${exports.DEPTH_UPLOAD_LIMITS.depthScale.min} and ${exports.DEPTH_UPLOAD_LIMITS.depthScale.max}`);
    const depthKindRaw = raw.depthKind === undefined || raw.depthKind === '' ? 'z' : String(raw.depthKind).trim();
    if (depthKindRaw !== 'z' && depthKindRaw !== 'range')
        throw new RangeError('Depth header field depthKind must be "z" or "range"');
    const fx = numberField(raw, 'fx');
    const fy = numberField(raw, 'fy');
    if (!(fx > 0) || !(fy > 0))
        throw new RangeError('Depth header fields fx and fy must be positive numbers of pixels');
    const cx = numberField(raw, 'cx', width / 2);
    const cy = numberField(raw, 'cy', height / 2);
    const rawView = raw.view === undefined || raw.view === '' || raw.view === 'auto' ? undefined : String(raw.view).trim();
    if (rawView !== undefined && !(0, views_1.isViewName)(rawView))
        throw new RangeError(`Depth header field view must be one of ${views_1.VIEW_NAMES.join(', ')} or auto`);
    const rawTargetView = raw.targetView === undefined || raw.targetView === '' || raw.targetView === 'auto' ? rawView : String(raw.targetView).trim();
    if (rawTargetView !== undefined && !(0, views_1.isViewName)(rawTargetView))
        throw new RangeError(`Depth header field targetView must be one of ${views_1.VIEW_NAMES.join(', ')} or auto`);
    const pose = { positionMm: parsePositionField(raw), rotation: parseRotationField(raw, rawView) };
    const mmPerPx = numberField(raw, 'mmPerPx');
    if (!(mmPerPx > 0))
        throw new RangeError('Depth header field mmPerPx must be positive');
    const targetWidth = positiveIntField(raw, 'targetWidth', width);
    const targetHeight = positiveIntField(raw, 'targetHeight', height);
    if (targetWidth * targetHeight > exports.DEPTH_UPLOAD_LIMITS.maxPixels)
        throw new RangeError(`Target depth map exceeds ${exports.DEPTH_UPLOAD_LIMITS.maxPixels} pixels`);
    const hasPlane = raw.planeMm !== undefined && raw.planeMm !== null && raw.planeMm !== '';
    const hasLean = raw.maxLeanDeg !== undefined && raw.maxLeanDeg !== null && raw.maxLeanDeg !== '';
    const target = {
        ...(rawTargetView ? { view: rawTargetView } : {}),
        mmPerPx, width: targetWidth, height: targetHeight,
        uCenterPx: numberField(raw, 'uCenterPx', targetWidth / 2), vCenterPx: numberField(raw, 'vCenterPx', targetHeight / 2),
        uCenterMm: numberField(raw, 'uCenterMm', 0), vCenterMm: numberField(raw, 'vCenterMm', 0),
        ...(hasPlane ? { planeMm: numberField(raw, 'planeMm') } : {}),
        ...(hasLean ? { maxLeanDeg: numberField(raw, 'maxLeanDeg') } : {}),
    };
    return { projection: 'perspective', format: format, width, height, depthScale, depthKind: depthKindRaw, intrinsics: { fx, fy, cx, cy }, pose, target };
}
/** @description Decode little-endian float32 perspective range bytes into a {@link PerspectiveRangeImage}. */
function perspectiveImageFromFloat32(bytes, header) {
    if (bytes.length !== header.width * header.height * 4)
        throw new RangeError(`A ${header.width}x${header.height} float32 range image is ${header.width * header.height * 4} bytes, not ${bytes.length}`);
    const data = new Float32Array(header.width * header.height);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    for (let i = 0; i < data.length; i += 1) {
        const value = view.getFloat32(i * 4, true);
        data[i] = Number.isFinite(value) ? value * header.depthScale : NaN;
    }
    return { width: header.width, height: header.height, intrinsics: header.intrinsics, pose: header.pose, depthKind: header.depthKind, data };
}
/** @description Decode 16-bit unsigned perspective range samples (0 = no return) into a {@link PerspectiveRangeImage}. */
function perspectiveImageFromUint16(values, header) {
    if (values.length !== header.width * header.height)
        throw new RangeError(`A ${header.width}x${header.height} 16-bit range image has ${header.width * header.height} samples, not ${values.length}`);
    const data = new Float32Array(header.width * header.height);
    for (let i = 0; i < data.length; i += 1)
        data[i] = values[i] === 0 ? NaN : values[i] * header.depthScale;
    return { width: header.width, height: header.height, intrinsics: header.intrinsics, pose: header.pose, depthKind: header.depthKind, data };
}
//# sourceMappingURL=depth-decode.js.map