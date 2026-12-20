"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.MATERIAL_PRESETS = void 0;
exports.parsePrintProfile = parsePrintProfile;
exports.readJobPrintProfile = readJobPrintProfile;
exports.profileHash = profileHash;
exports.computeSliceBinding = computeSliceBinding;
exports.gcodeBindingPath = gcodeBindingPath;
exports.readGcodeBinding = readGcodeBinding;
exports.writeGcodeBinding = writeGcodeBinding;
exports.gcodeMatchesBinding = gcodeMatchesBinding;
exports.checkPrintBindingMatch = checkPrintBindingMatch;
exports.buildPrintPrepPreview = buildPrintPrepPreview;
const node_crypto_1 = require("node:crypto");
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
const data_dir_1 = require("./data-dir");
const exchange_routes_1 = require("./exchange-routes");
exports.MATERIAL_PRESETS = Object.freeze([
    Object.freeze({
        id: 'pla', label: 'PLA (standard)', densityGcm3: 1.24,
        defaults: Object.freeze({ material: 'pla', nozzleMm: 0.4, layerHeightMm: 0.2, infillPct: 20, wallLoops: 2, nozzleTempC: 210, bedTempC: 60, supports: false, brim: false }),
    }),
    Object.freeze({
        id: 'petg', label: 'PETG (functional)', densityGcm3: 1.27,
        defaults: Object.freeze({ material: 'petg', nozzleMm: 0.4, layerHeightMm: 0.2, infillPct: 25, wallLoops: 3, nozzleTempC: 240, bedTempC: 80, supports: false, brim: false }),
    }),
    Object.freeze({
        id: 'abs', label: 'ABS (enclosure)', densityGcm3: 1.04,
        defaults: Object.freeze({ material: 'abs', nozzleMm: 0.4, layerHeightMm: 0.2, infillPct: 25, wallLoops: 3, nozzleTempC: 250, bedTempC: 100, supports: false, brim: true }),
    }),
    Object.freeze({
        id: 'tpu', label: 'TPU 95A (flexible)', densityGcm3: 1.21,
        defaults: Object.freeze({ material: 'tpu', nozzleMm: 0.4, layerHeightMm: 0.2, infillPct: 15, wallLoops: 3, nozzleTempC: 225, bedTempC: 45, supports: false, brim: false }),
    }),
]);
const PRESET_MAP = new Map(exports.MATERIAL_PRESETS.map((p) => [p.id, p]));
const BINDING_TAG_RE = /^[0-9a-f]{12,64}$/;
const SIDECAR_NAME = 'gcode.binding.json';
function clampNumber(raw, fallback, min, max, field, integer = false) {
    if (raw === undefined || raw === null || raw === '')
        return fallback;
    const n = Number(raw);
    if (!Number.isFinite(n) || n < min || n > max || (integer && !Number.isInteger(n))) {
        throw new RangeError(`${field} must be ${integer ? 'an integer' : 'a number'} between ${min} and ${max}`);
    }
    return integer ? n : Math.round(n * 1000) / 1000;
}
function parseBool(raw, fallback, field) {
    if (raw === undefined || raw === null || raw === '')
        return fallback;
    if (typeof raw === 'boolean')
        return raw;
    throw new RangeError(`${field} must be a boolean`);
}
/** @description Parse and validate a material/printer profile with bounded slicer settings. */
function parsePrintProfile(raw) {
    const input = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    const matRaw = input.material === undefined || input.material === '' ? 'pla' : String(input.material).trim().toLowerCase();
    const preset = PRESET_MAP.get(matRaw);
    if (!preset)
        throw new RangeError(`material must be one of ${exports.MATERIAL_PRESETS.map((p) => p.id).join(', ')}`);
    const d = preset.defaults;
    const printerProfile = String(input.printerProfile ?? 'generic-fdm').replace(/[^\w .-]+/g, '').trim().slice(0, 64) || 'generic-fdm';
    const nozzleMm = clampNumber(input.nozzleMm, d.nozzleMm, 0.2, 1.2, 'nozzleMm');
    const layerHeightMm = clampNumber(input.layerHeightMm, d.layerHeightMm, 0.08, 0.6, 'layerHeightMm');
    if (layerHeightMm > nozzleMm)
        throw new RangeError(`layerHeightMm (${layerHeightMm}) cannot exceed nozzleMm (${nozzleMm})`);
    return Object.freeze({
        material: preset.id,
        printerProfile,
        nozzleMm,
        layerHeightMm,
        infillPct: clampNumber(input.infillPct, d.infillPct, 0, 100, 'infillPct', true),
        wallLoops: clampNumber(input.wallLoops, d.wallLoops, 1, 10, 'wallLoops', true),
        nozzleTempC: clampNumber(input.nozzleTempC, d.nozzleTempC, 160, 320, 'nozzleTempC', true),
        bedTempC: clampNumber(input.bedTempC, d.bedTempC, 0, 130, 'bedTempC', true),
        supports: parseBool(input.supports, d.supports, 'supports'),
        brim: parseBool(input.brim, d.brim, 'brim'),
    });
}
/** @description Read the persisted print profile from job.settings (defaulting to PLA when unset). */
function readJobPrintProfile(job) {
    const stored = job.settings?.printProfile;
    if (!stored || typeof stored !== 'object')
        return parsePrintProfile({});
    try {
        return parsePrintProfile(stored);
    }
    catch {
        return parsePrintProfile({});
    }
}
/** @description Deterministic 16-hex SHA-256 fingerprint of a PrintProfile. */
function profileHash(profile) {
    const canonical = JSON.stringify({
        material: profile.material, printerProfile: profile.printerProfile,
        nozzleMm: profile.nozzleMm, layerHeightMm: profile.layerHeightMm,
        infillPct: profile.infillPct, wallLoops: profile.wallLoops,
        nozzleTempC: profile.nozzleTempC, bedTempC: profile.bedTempC,
        supports: profile.supports, brim: profile.brim,
    });
    return (0, node_crypto_1.createHash)('sha256').update(canonical).digest('hex').slice(0, 16);
}
/** @description Bind G-code to BOTH exact geometry revision and exact slicer/material profile. */
function computeSliceBinding(job, profile) {
    const geometryRevisionTag = (0, exchange_routes_1.artifactRevisionTag)(job);
    const pHash = profileHash(profile);
    const sliceBindingTag = (0, node_crypto_1.createHash)('sha256').update(`${geometryRevisionTag}:${pHash}`).digest('hex').slice(0, 16);
    return Object.freeze({ geometryRevisionTag, profileHash: pHash, sliceBindingTag });
}
function gcodeBindingPath(dir) {
    return node_path_1.default.join(node_path_1.default.dirname((0, data_dir_1.artifactPath)(dir, 'gcode')), SIDECAR_NAME);
}
function readGcodeBinding(dir) {
    const file = gcodeBindingPath(dir);
    if (!node_fs_1.default.existsSync(file))
        return null;
    try {
        const parsed = JSON.parse(node_fs_1.default.readFileSync(file, 'utf8'));
        if (!parsed || typeof parsed.sliceBindingTag !== 'string' || !BINDING_TAG_RE.test(parsed.sliceBindingTag))
            return null;
        return parsed;
    }
    catch {
        return null;
    }
}
function writeGcodeBinding(dir, record) {
    const file = gcodeBindingPath(dir);
    node_fs_1.default.mkdirSync(node_path_1.default.dirname(file), { recursive: true, mode: 0o700 });
    node_fs_1.default.writeFileSync(file, JSON.stringify(record, null, 2), 'utf8');
}
function gcodeMatchesBinding(dir, expectedSliceBindingTag) {
    const present = node_fs_1.default.existsSync((0, data_dir_1.artifactPath)(dir, 'gcode'));
    const sidecar = readGcodeBinding(dir);
    const matchesCurrent = Boolean(present && sidecar && sidecar.sliceBindingTag === expectedSliceBindingTag);
    return {
        present,
        matchesCurrent,
        stale: present && !matchesCurrent,
        boundTag: sidecar?.sliceBindingTag ?? null,
        slicedAt: sidecar?.slicedAt ?? null,
    };
}
/** @description Enforce fail-closed geometry & profile binding before slicing or sending to a printer. */
function checkPrintBindingMatch(job, profile, body) {
    const binding = computeSliceBinding(job, profile);
    const expRev = typeof body.expectedRevision === 'string' && body.expectedRevision.trim() ? body.expectedRevision.trim() : null;
    if (expRev && expRev !== binding.geometryRevisionTag) {
        return {
            ok: false, status: 409,
            body: {
                error: 'print_binding_stale', reason: 'geometry_changed',
                expectedRevision: expRev, currentRevision: binding.geometryRevisionTag, currentSliceBinding: binding.sliceBindingTag,
                message: 'The scanned geometry changed after your print preview. Refresh Print preparation and re-confirm before printing.',
            },
        };
    }
    const expBind = typeof body.expectedSliceBinding === 'string' && body.expectedSliceBinding.trim() ? body.expectedSliceBinding.trim() : null;
    if (expBind && expBind !== binding.sliceBindingTag) {
        return {
            ok: false, status: 409,
            body: {
                error: 'print_binding_stale', reason: 'profile_or_geometry_changed',
                expectedSliceBinding: expBind, currentSliceBinding: binding.sliceBindingTag, currentRevision: binding.geometryRevisionTag,
                message: 'The geometry or material/printer profile changed after your print preview. Refresh Print preparation and re-confirm before printing.',
            },
        };
    }
    return { ok: true, binding };
}
/** @description Build the job settings preview returned by GET/PUT /jobs/:jobId/print-prep. */
function buildPrintPrepPreview(job, dir, slicer) {
    const profile = readJobPrintProfile(job);
    const binding = computeSliceBinding(job, profile);
    const gcode = gcodeMatchesBinding(dir, binding.sliceBindingTag);
    const preset = PRESET_MAP.get(profile.material) ?? exports.MATERIAL_PRESETS[0];
    const rep = job.report;
    const volMm3 = typeof rep?.volumeMm3 === 'number' && Number.isFinite(rep.volumeMm3) && rep.volumeMm3 > 0 ? rep.volumeMm3 : null;
    const volumeCm3 = volMm3 !== null ? Math.round((volMm3 / 1000) * 100) / 100 : null;
    const fillFraction = 0.25 + 0.75 * (profile.infillPct / 100);
    const filamentGrams = volumeCm3 !== null ? Math.round(volumeCm3 * preset.densityGcm3 * fillFraction * 10) / 10 : null;
    return {
        jobId: job.job_id,
        profile,
        binding,
        gcode,
        estimate: { estimatedFromMeshOnly: true, filamentGrams, volumeCm3, densityGcm3: preset.densityGcm3 },
        slicer,
        confirmationRequired: true,
        presets: exports.MATERIAL_PRESETS,
    };
}
//# sourceMappingURL=print-prep.js.map