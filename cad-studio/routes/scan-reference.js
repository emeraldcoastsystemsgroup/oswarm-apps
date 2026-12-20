"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.SCAN_REF_LIMITS = exports.ScanConflictError = void 0;
exports.parseExtentsMm = parseExtentsMm;
exports.parseAlignment = parseAlignment;
exports.detectScanDimensionConflicts = detectScanDimensionConflicts;
exports.validateScanReferenceRequest = validateScanReferenceRequest;
exports.checkBoundsWithinTolerance = checkBoundsWithinTolerance;
exports.parseStepBoundingBox = parseStepBoundingBox;
exports.verifyExportedBounds = verifyExportedBounds;
exports.createScanReferenceRoutes = createScanReferenceRoutes;
const node_fs_1 = __importDefault(require("node:fs"));
const express_1 = require("express");
const feature_contract_1 = require("./feature-contract");
const data_dir_1 = require("./data-dir");
const mesh_formats_1 = require("./mesh-formats");
const model_store_1 = require("./model-store");
const model_routes_1 = require("./model-routes");
const rebuild_service_1 = require("./rebuild-service");
class ScanConflictError extends Error {
    conflicts;
    nominalMm;
    actualMeshMm;
    constructor(message, conflicts, nominalMm, actualMeshMm) {
        super(message);
        this.name = 'ScanConflictError';
        this.conflicts = conflicts;
        this.nominalMm = nominalMm;
        this.actualMeshMm = actualMeshMm;
    }
}
exports.ScanConflictError = ScanConflictError;
exports.SCAN_REF_LIMITS = Object.freeze({
    minMm: 1,
    maxMm: 2000,
    conflictToleranceMm: 0.5,
    conflictTolerancePct: 2,
    exportToleranceMm: 0.05,
});
const REV_TAG_RE = /^[0-9a-f]{12,64}$/;
const ARTIFACT_URL_RE = /^\/api\/scan-to-print\/jobs\/[0-9a-f-]{36}\/artifacts\/(stl|obj|svg|report|contours)(\?[^\s#]*)?$/i;
function round3(n) { return Math.round(n * 1000) / 1000; }
function parseExtentsMm(raw, field) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw))
        throw new feature_contract_1.ContractError(`${field} must be an object with x, y, z in mm`, field);
    const o = raw;
    const out = { x: 0, y: 0, z: 0 };
    for (const axis of ['x', 'y', 'z']) {
        const v = Number(o[axis]);
        if (!Number.isFinite(v) || v < exports.SCAN_REF_LIMITS.minMm || v > exports.SCAN_REF_LIMITS.maxMm) {
            throw new feature_contract_1.ContractError(`${field}.${axis} must be between ${exports.SCAN_REF_LIMITS.minMm} and ${exports.SCAN_REF_LIMITS.maxMm} mm`, `${field}.${axis}`);
        }
        out[axis] = round3(v);
    }
    return Object.freeze(out);
}
function parseAlignment(raw) {
    const o = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    const origin = o.origin === undefined ? 'center' : o.origin;
    if (origin !== 'center' && origin !== 'min-corner')
        throw new feature_contract_1.ContractError('alignment.origin must be center or min-corner', 'alignment.origin');
    const upAxis = o.upAxis === undefined ? 'z' : o.upAxis;
    if (upAxis !== 'z' && upAxis !== 'y')
        throw new feature_contract_1.ContractError('alignment.upAxis must be z or y', 'alignment.upAxis');
    const rot = o.rotateZDeg === undefined ? 0 : Number(o.rotateZDeg);
    if (rot !== 0 && rot !== 90 && rot !== 180 && rot !== 270)
        throw new feature_contract_1.ContractError('alignment.rotateZDeg must be 0, 90, 180, or 270', 'alignment.rotateZDeg');
    const scaleFactor = o.scaleFactor === undefined ? 1 : Number(o.scaleFactor);
    if (!Number.isFinite(scaleFactor) || scaleFactor < 0.1 || scaleFactor > 10) {
        throw new feature_contract_1.ContractError('alignment.scaleFactor must be between 0.1 and 10', 'alignment.scaleFactor');
    }
    return Object.freeze({ origin, upAxis, rotateZDeg: rot, scaleFactor: round3(scaleFactor) });
}
/** @description Compare nominal scan dimensions against actual exported mesh bounds per axis. */
function detectScanDimensionConflicts(nominalMm, actualMeshMm) {
    const conflicts = [];
    for (const axis of ['x', 'y', 'z']) {
        const nom = nominalMm[axis];
        const act = actualMeshMm[axis];
        const delta = round3(Math.abs(act - nom));
        const pct = round3((delta / Math.max(nom, 1e-6)) * 100);
        if (delta > exports.SCAN_REF_LIMITS.conflictToleranceMm || pct > exports.SCAN_REF_LIMITS.conflictTolerancePct) {
            conflicts.push({ axis, nominalMm: nom, actualMeshMm: act, deltaMm: delta, pctDiff: pct });
        }
    }
    return { hasConflict: conflicts.length > 0, conflicts };
}
function parseBasis(raw) {
    if (raw === undefined)
        return 'custom';
    if (raw === 'nominal' || raw === 'actual' || raw === 'custom')
        return raw;
    throw new feature_contract_1.ContractError('dimensionBasis must be nominal, actual, or custom', 'dimensionBasis');
}
function parseSourcesMap(raw) {
    const out = {};
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
        for (const [k, v] of Object.entries(raw)) {
            if (['x', 'y', 'z'].includes(k) && typeof v === 'string' && v.trim())
                out[k] = v.trim().slice(0, 40);
        }
    }
    return Object.freeze(out);
}
/** @description Validate a CAD-04 scan-assisted reference modeling payload and enforce the conflict review gate. */
function validateScanReferenceRequest(body) {
    const prov = (body.provenance && typeof body.provenance === 'object' && !Array.isArray(body.provenance)
        ? body.provenance
        : body);
    const jobId = (0, data_dir_1.requireUuid)(String(prov.jobId ?? body.jobId ?? ''));
    const revisionTag = String(prov.revisionTag ?? body.revisionTag ?? '').trim();
    if (!REV_TAG_RE.test(revisionTag))
        throw new feature_contract_1.ContractError('provenance.revisionTag must be a 12-64 char hex revision tag', 'revisionTag');
    const artifactUrl = String(body.artifactUrl ?? prov.artifactUrl ?? `/api/scan-to-print/jobs/${jobId}/artifacts/stl?rev=${revisionTag}`).trim();
    if (!ARTIFACT_URL_RE.test(artifactUrl))
        throw new feature_contract_1.ContractError('artifactUrl must reference a Scan to Print job artifact path', 'artifactUrl');
    const units = String(prov.units ?? body.units ?? '').trim().toLowerCase();
    if (units !== 'mm')
        throw new feature_contract_1.ContractError('Scan reference units must be explicitly declared as "mm"', 'units');
    const nominalMm = parseExtentsMm(prov.nominalMm, 'nominalMm');
    const actualMeshMm = parseExtentsMm(prov.actualMeshMm, 'actualMeshMm');
    const alignment = parseAlignment(body.alignment);
    const basis = parseBasis(body.dimensionBasis);
    const rawTarget = body.targetExtentsMm !== undefined
        ? parseExtentsMm(body.targetExtentsMm, 'targetExtentsMm')
        : basis === 'actual' ? actualMeshMm : nominalMm;
    const confirmedExtentsMm = parseExtentsMm({
        x: rawTarget.x * alignment.scaleFactor,
        y: rawTarget.y * alignment.scaleFactor,
        z: rawTarget.z * alignment.scaleFactor,
    }, 'targetExtentsMm');
    const conflictReport = detectScanDimensionConflicts(nominalMm, actualMeshMm);
    const requiresReview = Boolean(prov.requiresReview) || conflictReport.hasConflict;
    const reviewConfirmed = body.reviewConfirmed === true;
    if (requiresReview && !reviewConfirmed) {
        const summary = conflictReport.conflicts.map((c) => `${c.axis.toUpperCase()}: ${c.nominalMm} mm nominal vs ${c.actualMeshMm} mm actual mesh (${c.pctDiff}%)`).join('; ');
        throw new ScanConflictError(`Scan measurement review required before creating an editable CAD part (${summary || 'requiresReview flag set'}). Confirm reviewConfirmed: true with your chosen targetExtentsMm.`, conflictReport.conflicts, nominalMm, actualMeshMm);
    }
    const scanTitle = String(body.title ?? prov.title ?? 'Reference scan part').replace(/\s+/g, ' ').trim().slice(0, 200) || 'Reference scan part';
    const warnings = Array.isArray(prov.warnings) ? prov.warnings.map((w) => String(w).slice(0, 240)).slice(0, 20) : [];
    const base = (0, feature_contract_1.validateBase)({ kind: 'box', sizeX: confirmedExtentsMm.x, sizeY: confirmedExtentsMm.y, sizeZ: confirmedExtentsMm.z });
    const features = body.features === undefined ? [] : (0, feature_contract_1.validateFeatureList)(body.features);
    const source = {
        kind: 'scan-reference', jobId, title: scanTitle, revisionTag, artifactUrl, units: 'mm', alignment,
        nominalMm, actualMeshMm, dimensionSources: parseSourcesMap(prov.dimensionSources), warnings,
        conflicts: conflictReport.conflicts, requiresReview, reviewConfirmed, dimensionBasis: basis,
        confirmedExtentsMm, manufacturingAccuracyClaimed: false, resizeHistory: [],
    };
    return { title: scanTitle, base, features, source };
}
/** @description Verify actual [x, y, z] bounding dimensions match targetExtentsMm within tolerance. */
function checkBoundsWithinTolerance(actualSize, targetMm, toleranceMm = exports.SCAN_REF_LIMITS.exportToleranceMm) {
    const actualMm = { x: round3(Number(actualSize[0] || 0)), y: round3(Number(actualSize[1] || 0)), z: round3(Number(actualSize[2] || 0)) };
    const deltasMm = {
        x: round3(Math.abs(actualMm.x - targetMm.x)),
        y: round3(Math.abs(actualMm.y - targetMm.y)),
        z: round3(Math.abs(actualMm.z - targetMm.z)),
    };
    const maxDeltaMm = round3(Math.max(deltasMm.x, deltasMm.y, deltasMm.z));
    return { ok: maxDeltaMm <= toleranceMm, toleranceMm, actualMm, targetMm, deltasMm, maxDeltaMm };
}
/** @description Independently compute the bounding box of ISO-10303-21 STEP CARTESIAN_POINT entities. */
function parseStepBoundingBox(stepText) {
    if (!stepText.includes('ISO-10303-21;') || !stepText.includes('END-ISO-10303-21;')) {
        throw new feature_contract_1.ContractError('Input is not a valid ISO-10303-21 STEP document', 'step');
    }
    const re = /CARTESIAN_POINT\s*\([^,]*,\s*\(\s*([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)\s*,\s*([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)\s*,\s*([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)\s*\)\s*\)/g;
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    let count = 0;
    let match;
    while ((match = re.exec(stepText))) {
        const x = Number(match[1]), y = Number(match[2]), z = Number(match[3]);
        if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z))
            continue;
        if (x < minX)
            minX = x;
        if (x > maxX)
            maxX = x;
        if (y < minY)
            minY = y;
        if (y > maxY)
            maxY = y;
        if (z < minZ)
            minZ = z;
        if (z > maxZ)
            maxZ = z;
        count += 1;
    }
    if (count < 2)
        throw new feature_contract_1.ContractError('STEP document contains fewer than 2 CARTESIAN_POINT vertices', 'step');
    return Object.freeze({ x: round3(maxX - minX), y: round3(maxY - minY), z: round3(maxZ - minZ) });
}
/** @description Independently verify exported STL and/or STEP geometry bounds against targetExtentsMm. */
function verifyExportedBounds(opts) {
    const tol = opts.toleranceMm ?? exports.SCAN_REF_LIMITS.exportToleranceMm;
    let stl = null;
    let step = null;
    if (opts.stlBytes) {
        const mesh = (0, mesh_formats_1.fromStl)(opts.stlBytes);
        let minX = Infinity, minY = Infinity, minZ = Infinity;
        let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
        for (const v of mesh.vertices) {
            if (v.x < minX)
                minX = v.x;
            if (v.x > maxX)
                maxX = v.x;
            if (v.y < minY)
                minY = v.y;
            if (v.y > maxY)
                maxY = v.y;
            if (v.z < minZ)
                minZ = v.z;
            if (v.z > maxZ)
                maxZ = v.z;
        }
        const size = mesh.vertices.length ? [maxX - minX, maxY - minY, maxZ - minZ] : [0, 0, 0];
        stl = checkBoundsWithinTolerance(size, opts.targetExtentsMm, tol);
    }
    if (opts.stepText !== undefined) {
        const box = parseStepBoundingBox(opts.stepText);
        step = checkBoundsWithinTolerance([box.x, box.y, box.z], opts.targetExtentsMm, tol);
    }
    const ok = Boolean((stl || step) && (!stl || stl.ok) && (!step || step.ok));
    return { stl, step, ok };
}
function reportBoundsCheck(model, target) {
    const size = model.report?.extentsMm?.size;
    if (!Array.isArray(size) || size.length !== 3)
        return null;
    return checkBoundsWithinTolerance(size, target);
}
function refuseScanRef(res, error) {
    if (error instanceof ScanConflictError) {
        res.status(409).json({
            error: 'scan_conflict_review_required',
            message: error.message,
            conflicts: error.conflicts,
            nominalMm: error.nominalMm,
            actualMeshMm: error.actualMeshMm,
        });
        return true;
    }
    if (error instanceof feature_contract_1.ContractError) {
        res.status(400).json({ error: 'invalid_input', field: error.field, message: error.message });
        return true;
    }
    if (error instanceof RangeError) {
        res.status(400).json({ error: 'invalid_id', message: error.message });
        return true;
    }
    return false;
}
async function handleCreateFromScan(deps, req, res) {
    const sub = deps.callerSub(req);
    if (!sub) {
        res.status(401).json({ error: 'not_authenticated' });
        return;
    }
    let createdId = null;
    try {
        const parsed = validateScanReferenceRequest((req.body ?? {}));
        const stored = await (0, model_store_1.createModel)(deps.pool, sub, {
            title: parsed.title,
            base: parsed.base,
            features: parsed.features,
            source: parsed.source,
            settings: {},
        });
        createdId = stored.model_id;
        const built = await (0, rebuild_service_1.rebuildModel)(deps, stored);
        if (!built.build.ok) {
            await (0, model_store_1.deleteModel)(deps.pool, sub, stored.model_id);
            node_fs_1.default.rmSync((0, data_dir_1.modelDir)(deps.dataRoot, sub, stored.model_id), { recursive: true, force: true });
            res.status((0, rebuild_service_1.buildStatus)(built.build)).json({ model: null, build: built.build });
            return;
        }
        const boundsCheck = reportBoundsCheck(built.model, parsed.source.confirmedExtentsMm);
        res.status(201).json({ model: (0, model_routes_1.publicModel)(built.model), build: built.build, provenance: parsed.source, boundsCheck });
    }
    catch (error) {
        if (createdId) {
            await (0, model_store_1.deleteModel)(deps.pool, sub, createdId).catch(() => { });
            node_fs_1.default.rmSync((0, data_dir_1.modelDir)(deps.dataRoot, sub, createdId), { recursive: true, force: true });
        }
        if (!refuseScanRef(res, error))
            res.status(500).json({ error: 'scan_reference_create_failed' });
    }
}
async function handleResizeScanRef(deps, req, res) {
    const sub = deps.callerSub(req);
    if (!sub) {
        res.status(401).json({ error: 'not_authenticated' });
        return;
    }
    try {
        const model = await (0, model_store_1.getModel)(deps.pool, sub, (0, data_dir_1.requireUuid)(String(req.params.modelId ?? '')));
        if (!model) {
            res.status(404).json({ error: 'model_not_found' });
            return;
        }
        const src = (model.source ?? {});
        if (src.kind !== 'scan-reference') {
            res.status(409).json({ error: 'not_scan_reference', message: 'Structured scan-reference resize applies only to parts created from a reference scan.' });
            return;
        }
        const body = (req.body ?? {});
        const target = parseExtentsMm(body.targetExtentsMm ?? body, 'targetExtentsMm');
        const reason = String(body.reason ?? 'Explicit structured axis resize').replace(/\s+/g, ' ').trim().slice(0, 200);
        const nextBase = (0, feature_contract_1.validateBase)({ kind: 'box', sizeX: target.x, sizeY: target.y, sizeZ: target.z });
        const prevHistory = Array.isArray(src.resizeHistory) ? src.resizeHistory : [];
        const nextSource = {
            ...src,
            confirmedExtentsMm: target,
            dimensionBasis: 'custom',
            resizeHistory: [...prevHistory.slice(-19), { targetExtentsMm: target, reason, resizedAt: new Date().toISOString() }],
        };
        const updated = (await (0, model_store_1.updateModel)(deps.pool, sub, model.model_id, { base: nextBase, source: nextSource })) ?? model;
        const built = await (0, rebuild_service_1.rebuildModel)(deps, updated);
        const boundsCheck = reportBoundsCheck(built.model, target);
        res.status((0, rebuild_service_1.buildStatus)(built.build)).json({ model: (0, model_routes_1.publicModel)(built.model), build: built.build, boundsCheck });
    }
    catch (error) {
        if (!refuseScanRef(res, error))
            res.status(500).json({ error: 'scan_reference_resize_failed' });
    }
}
/** @description Mount CAD-04 scan-assisted reference modeling routes under /api/cad-studio. */
function createScanReferenceRoutes(deps) {
    const router = (0, express_1.Router)();
    router.post('/models/from-scan-reference', (req, res) => { void handleCreateFromScan(deps, req, res); });
    router.post('/models/:modelId/scan-reference/resize', (req, res) => { void handleResizeScanRef(deps, req, res); });
    return router;
}
//# sourceMappingURL=scan-reference.js.map