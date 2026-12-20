"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CAD_FEATURE_TYPES = exports.CAD_BASE_KINDS = void 0;
exports.normalizeCadBase = normalizeCadBase;
exports.normalizeCadFeature = normalizeCadFeature;
exports.normalizeCadCreatePayload = normalizeCadCreatePayload;
exports.cadContractHint = cadContractHint;
exports.CAD_BASE_KINDS = ['box', 'cylinder', 'sketch', 'contours', 'mesh'];
exports.CAD_FEATURE_TYPES = [
    'hole', 'boss', 'box-add', 'box-cut', 'sketch-extrude', 'revolve', 'sweep', 'loft',
    'fillet', 'chamfer', 'shell', 'cut-plane', 'scale', 'mirror', 'rotate', 'translate', 'thread', 'text',
];
const FEATURE_ALIASES = Object.freeze({
    square_cut: 'box-cut',
    'square-cut': 'box-cut',
    rect_cut: 'box-cut',
    'rect-cut': 'box-cut',
    rectangular_cut: 'box-cut',
    'rectangular-cut': 'box-cut',
    box_cut: 'box-cut',
    pocket: 'box-cut',
    cutout: 'box-cut',
    slot_cut: 'box-cut',
    box_add: 'box-add',
    cube_add: 'box-add',
    block_add: 'box-add',
    sketch_extrude: 'sketch-extrude',
    extrude: 'sketch-extrude',
    cut_plane: 'cut-plane',
    drill: 'hole',
    bore: 'hole',
    cylinder_add: 'boss',
    pin: 'boss',
});
const TOP_KEYS = new Set(['id', 'type', 'params', 'enabled', 'label']);
function isObj(v) {
    return !!v && typeof v === 'object' && !Array.isArray(v);
}
function finiteNum(v) {
    return typeof v === 'number' && Number.isFinite(v) ? v : null;
}
function tripleNums(a, b, c) {
    const x = finiteNum(a);
    const y = finiteNum(b);
    const z = finiteNum(c);
    return x !== null && y !== null && z !== null ? [x, y, z] : null;
}
function normalizeBoxBase(src) {
    if (finiteNum(src.sizeX) !== null && finiteNum(src.sizeY) !== null && finiteNum(src.sizeZ) !== null) {
        return { kind: 'box', sizeX: src.sizeX, sizeY: src.sizeY, sizeZ: src.sizeZ };
    }
    const arr = Array.isArray(src.size) && src.size.length === 3 ? tripleNums(src.size[0], src.size[1], src.size[2]) : null;
    const dims = arr
        || tripleNums(src.width, src.depth, src.height)
        || tripleNums(src.length, src.width, src.height)
        || tripleNums(src.x, src.y, src.z);
    if (dims)
        return { kind: 'box', sizeX: dims[0], sizeY: dims[1], sizeZ: dims[2] };
    return { ...src, kind: 'box' };
}
/**
 * @description Normalize common local-model base parameter aliases into CAD Studio's canonical base
 * shape without fabricating missing dimensions.
 */
function normalizeCadBase(raw) {
    if (!isObj(raw))
        return {};
    const src = isObj(raw.params) ? { ...raw.params, ...raw } : { ...raw };
    delete src.params;
    const kind = typeof src.kind === 'string' ? src.kind.trim().toLowerCase() : '';
    if (kind === 'box')
        return normalizeBoxBase(src);
    if (kind === 'cylinder') {
        const out = { ...src, kind: 'cylinder' };
        const rad = finiteNum(out.radius);
        if (out.diameter === undefined && rad !== null) {
            out.diameter = rad * 2;
            delete out.radius;
        }
        return out;
    }
    return kind ? { ...src, kind } : src;
}
function normalizeBoxFeatureParams(params) {
    if (params.size === undefined) {
        const dims = tripleNums(params.width, params.depth, params.height)
            || tripleNums(params.sizeX, params.sizeY, params.sizeZ)
            || tripleNums(params.dx, params.dy, params.dz);
        if (dims) {
            params.size = dims;
            for (const k of ['width', 'depth', 'height', 'sizeX', 'sizeY', 'sizeZ', 'dx', 'dy', 'dz'])
                delete params[k];
        }
    }
    if (params.center === undefined) {
        const pos = tripleNums(params.x, params.y, params.z)
            || tripleNums(params.centerX, params.centerY, params.centerZ)
            || tripleNums(params.cx, params.cy, params.cz);
        if (pos) {
            params.center = pos;
            for (const k of ['x', 'y', 'z', 'centerX', 'centerY', 'centerZ', 'cx', 'cy', 'cz'])
                delete params[k];
        }
    }
}
/**
 * @description Normalize one CAD feature into CAD Studio's canonical `{type, params}` shape:
 * maps unambiguous aliases (e.g. `square_cut` -> `box-cut`), lifts flat feature parameters into
 * `params`, and converts box `width`/`depth`/`height` + `x`/`y`/`z` into `size`/`center` vectors.
 */
function normalizeCadFeature(raw) {
    if (!isObj(raw))
        return {};
    const rawType = typeof raw.type === 'string' ? raw.type.trim() : '';
    const type = FEATURE_ALIASES[rawType.toLowerCase()] ?? rawType;
    const params = isObj(raw.params) ? { ...raw.params } : {};
    for (const [k, v] of Object.entries(raw)) {
        if (!TOP_KEYS.has(k) && params[k] === undefined)
            params[k] = v;
    }
    if (type === 'box-cut' || type === 'box-add')
        normalizeBoxFeatureParams(params);
    if ((type === 'hole' || type === 'boss') && params.diameter === undefined) {
        const rad = finiteNum(params.radius);
        if (rad !== null) {
            params.diameter = rad * 2;
            delete params.radius;
        }
    }
    const out = { type, params };
    if (raw.id !== undefined)
        out.id = raw.id;
    if (raw.enabled !== undefined)
        out.enabled = raw.enabled;
    if (raw.label !== undefined)
        out.label = raw.label;
    return out;
}
/**
 * @description Normalize a full cad-create payload (`base` + `features[]`).
 */
function normalizeCadCreatePayload(input) {
    const features = Array.isArray(input.features) ? input.features.map((f) => normalizeCadFeature(f)) : [];
    return { base: normalizeCadBase(input.base), features };
}
/**
 * @description Actionable CAD Studio part-program schema hint returned whenever CAD Studio refuses a
 * `cad-create` or `cad-edit` order with 400/422 so local models self-correct in one turn.
 */
function cadContractHint(engineBody) {
    return {
        rule: 'Put every feature measurement inside feature.params (never flat on the feature). Use exact CAD Studio base kinds and feature.type values.',
        bases: {
            box: { kind: 'box', sizeX: 60, sizeY: 40, sizeZ: 20 },
            cylinder: { kind: 'cylinder', diameter: 40, height: 20 },
            sketch: { kind: 'sketch', plane: 'XY', points: [[0, 0], [40, 0], [40, 20], [0, 20]], height: 10 },
        },
        featureTypes: [...exports.CAD_FEATURE_TYPES],
        example: {
            name: 'Bracket box',
            base: { kind: 'box', sizeX: 60, sizeY: 40, sizeZ: 20 },
            features: [
                { type: 'box-cut', params: { size: [20, 20, 10], center: [0, 0, 15] } },
                { type: 'hole', params: { diameter: 6, x: 18, y: 0, through: true } },
            ],
        },
        ...(engineBody !== undefined ? { engineError: engineBody } : {}),
    };
}
