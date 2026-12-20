"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ANALYSIS_MATERIALS = exports.ANALYSIS_SOLVER_VERSION = exports.ANALYSIS_SOLVER_ID = void 0;
exports.computeScanDeviation = computeScanDeviation;
exports.validateAnalysisRequest = validateAnalysisRequest;
exports.runStructuralScreen = runStructuralScreen;
exports.buildCandidateComparison = buildCandidateComparison;
exports.buildWorkflowCompatibility = buildWorkflowCompatibility;
exports.createReviewAnalysisRoutes = createReviewAnalysisRoutes;
const node_crypto_1 = require("node:crypto");
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
const express_1 = require("express");
const feature_contract_1 = require("./feature-contract");
const model_store_1 = require("./model-store");
exports.ANALYSIS_SOLVER_ID = 'euler-bernoulli-screen-v1';
exports.ANALYSIS_SOLVER_VERSION = '1.0.0';
exports.ANALYSIS_MATERIALS = Object.freeze({
    pla: Object.freeze({ id: 'pla', label: 'PLA (printed)', yieldMpa: 45, elasticModulusMpa: 3200, densityGcm3: 1.24, source: 'Typical FDM PLA datasheet baseline' }),
    petg: Object.freeze({ id: 'petg', label: 'PETG (printed)', yieldMpa: 50, elasticModulusMpa: 2100, densityGcm3: 1.27, source: 'Typical FDM PETG datasheet baseline' }),
    abs: Object.freeze({ id: 'abs', label: 'ABS (printed)', yieldMpa: 40, elasticModulusMpa: 2000, densityGcm3: 1.04, source: 'Typical FDM ABS datasheet baseline' }),
    pa12: Object.freeze({ id: 'pa12', label: 'PA12 Nylon', yieldMpa: 48, elasticModulusMpa: 1700, densityGcm3: 1.01, source: 'Typical PA12 engineering polymer baseline' }),
    'al-6061-t6': Object.freeze({ id: 'al-6061-t6', label: '6061-T6 Aluminum', yieldMpa: 276, elasticModulusMpa: 68900, densityGcm3: 2.7, source: 'ASM 6061-T6 nominal yield and modulus' }),
    'ss-304': Object.freeze({ id: 'ss-304', label: '304 Stainless Steel', yieldMpa: 215, elasticModulusMpa: 193000, densityGcm3: 8.0, source: 'ASM 304 annealed nominal yield and modulus' }),
});
const LOAD_CASES = ['cantilever-tip', 'simply-supported-center', 'axial-tension', 'axial-compression'];
const BOUNDARIES = ['fixed-end', 'pinned-ends', 'clamped-base'];
const AXES = ['x', 'y', 'z'];
function round4(n) { return Math.round(n * 10000) / 10000; }
function round3(n) { return Math.round(n * 1000) / 1000; }
function sha256Hex(raw) { return (0, node_crypto_1.createHash)('sha256').update(raw, 'utf8').digest('hex'); }
function asRecord(v) {
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
}
function readExtentsMm(model) {
    const rep = asRecord(model.report);
    const ext = asRecord(rep.extentsMm);
    const size = Array.isArray(ext.size) ? ext.size.map(Number) : [];
    if (size.length === 3 && size.every((n) => Number.isFinite(n) && n > 0)) {
        return { x: round3(size[0]), y: round3(size[1]), z: round3(size[2]) };
    }
    const b = asRecord(model.base);
    const sx = Number(b.sizeX), sy = Number(b.sizeY), sz = Number(b.sizeZ);
    if (sx > 0 && sy > 0 && sz > 0)
        return { x: round3(sx), y: round3(sy), z: round3(sz) };
    return null;
}
function readReviewState(model) {
    const settings = asRecord(model.settings);
    const stored = asRecord(settings.cad10Review);
    const analyses = Array.isArray(stored.analyses) ? stored.analyses : [];
    const releases = Array.isArray(stored.releases) ? stored.releases : [];
    return { analyses, releases };
}
function parseVec3(raw) {
    if (Array.isArray(raw) && raw.length === 3) {
        const nums = raw.map(Number);
        if (nums.every((n) => Number.isFinite(n) && n > 0))
            return { x: round3(nums[0]), y: round3(nums[1]), z: round3(nums[2]) };
    }
    const obj = asRecord(raw);
    const x = Number(obj.x), y = Number(obj.y), z = Number(obj.z);
    if (Number.isFinite(x) && x > 0 && Number.isFinite(y) && y > 0 && Number.isFinite(z) && z > 0) {
        return { x: round3(x), y: round3(y), z: round3(z) };
    }
    return null;
}
/** @description Compute explicit axis-extents deviation against scan provenance when present. */
function computeScanDeviation(model) {
    const src = asRecord(model.source);
    const kind = String(src.kind || '');
    if (kind !== 'scan-reference' && kind !== 'scan')
        return null;
    const cadExtentsMm = readExtentsMm(model);
    if (!cadExtentsMm)
        return null;
    const prov = asRecord(src.provenance);
    const scanActualMm = parseVec3(src.scanActualMeshMm ?? prov.actualMeshMm ?? src.actualMeshMm);
    const scanNominalMm = parseVec3(src.scanNominalMm ?? prov.nominalMm ?? src.nominalMm);
    if (!scanActualMm && !scanNominalMm)
        return null;
    const diff = (ref) => ref ? { x: round3(cadExtentsMm.x - ref.x), y: round3(cadExtentsMm.y - ref.y), z: round3(cadExtentsMm.z - ref.z) } : null;
    const deltasVsActualMm = diff(scanActualMm);
    const deltasVsNominalMm = diff(scanNominalMm);
    const ref = scanActualMm ?? scanNominalMm;
    const d = (deltasVsActualMm ?? deltasVsNominalMm);
    const maxAbsDeviationMm = round3(Math.max(Math.abs(d.x), Math.abs(d.y), Math.abs(d.z)));
    const maxDeviationPct = round3(Math.max((Math.abs(d.x) / ref.x) * 100, (Math.abs(d.y) / ref.y) * 100, (Math.abs(d.z) / ref.z) * 100));
    const tag = typeof src.revisionTag === 'string' ? src.revisionTag : null;
    return {
        basis: 'axis-extents',
        surfacePointCloudRmsMeasured: false,
        scanRevisionTag: tag,
        cadExtentsMm,
        scanActualMm,
        scanNominalMm,
        deltasVsActualMm,
        deltasVsNominalMm,
        maxAbsDeviationMm,
        maxDeviationPct,
        summary: `Max axis-extent deviation ${maxAbsDeviationMm} mm (${maxDeviationPct}%) vs ${scanActualMm ? 'actual scan mesh' : 'nominal scan'} (bounding-extent comparison, not point-cloud RMS).`,
    };
}
/** @description Validate structural screening adapter request fail-closed. */
function validateAnalysisRequest(raw) {
    const b = asRecord(raw);
    const solverId = b.solverId === undefined ? exports.ANALYSIS_SOLVER_ID : String(b.solverId);
    if (solverId !== exports.ANALYSIS_SOLVER_ID) {
        throw new feature_contract_1.ContractError(`unsupported analysis adapter "${solverId}" — only validated adapter "${exports.ANALYSIS_SOLVER_ID}" is available`, 'solverId');
    }
    const materialId = String(b.materialId || 'pla');
    if (!exports.ANALYSIS_MATERIALS[materialId]) {
        throw new feature_contract_1.ContractError(`materialId must be one of ${Object.keys(exports.ANALYSIS_MATERIALS).join(', ')}`, 'materialId');
    }
    const loadCase = String(b.loadCase || 'cantilever-tip');
    if (!LOAD_CASES.includes(loadCase))
        throw new feature_contract_1.ContractError(`loadCase must be one of ${LOAD_CASES.join(', ')}`, 'loadCase');
    const forceN = Number(b.forceN);
    if (!Number.isFinite(forceN) || forceN < 0.01 || forceN > 1_000_000) {
        throw new feature_contract_1.ContractError('forceN must be a finite number between 0.01 and 1,000,000 N', 'forceN');
    }
    const spanAxis = String(b.spanAxis || 'x');
    const loadAxis = String(b.loadAxis || 'z');
    if (!AXES.includes(spanAxis))
        throw new feature_contract_1.ContractError('spanAxis must be x, y, or z', 'spanAxis');
    if (!AXES.includes(loadAxis))
        throw new feature_contract_1.ContractError('loadAxis must be x, y, or z', 'loadAxis');
    if ((loadCase === 'cantilever-tip' || loadCase === 'simply-supported-center') && spanAxis === loadAxis) {
        throw new feature_contract_1.ContractError('bending loadAxis must be perpendicular to spanAxis', 'loadAxis');
    }
    const defaultBc = loadCase === 'simply-supported-center' ? 'pinned-ends' : loadCase.startsWith('axial') ? 'clamped-base' : 'fixed-end';
    const boundaryCondition = String(b.boundaryCondition || defaultBc);
    if (!BOUNDARIES.includes(boundaryCondition))
        throw new feature_contract_1.ContractError(`boundaryCondition must be one of ${BOUNDARIES.join(', ')}`, 'boundaryCondition');
    let hollowWallMm = null;
    if (b.hollowWallMm !== undefined && b.hollowWallMm !== null && b.hollowWallMm !== '') {
        const w = Number(b.hollowWallMm);
        if (!Number.isFinite(w) || w <= 0 || w > 500)
            throw new feature_contract_1.ContractError('hollowWallMm must be > 0 and <= 500 mm', 'hollowWallMm');
        hollowWallMm = round3(w);
    }
    return { solverId: exports.ANALYSIS_SOLVER_ID, materialId, loadCase, forceN: round3(forceN), spanAxis, loadAxis, boundaryCondition, hollowWallMm };
}
function sectionProperties(extents, req) {
    const spanMm = extents[req.spanAxis];
    const otherAxes = AXES.filter((a) => a !== req.spanAxis);
    const depthAxis = req.loadCase.startsWith('axial') ? otherAxes[0] : req.loadAxis;
    const widthAxis = otherAxes.find((a) => a !== depthAxis) ?? otherAxes[1];
    const depthMm = extents[depthAxis];
    const widthMm = extents[widthAxis];
    let areaMm2 = widthMm * depthMm;
    let inertiaMm4 = (widthMm * Math.pow(depthMm, 3)) / 12;
    if (req.hollowWallMm !== null) {
        const bi = widthMm - 2 * req.hollowWallMm;
        const hi = depthMm - 2 * req.hollowWallMm;
        if (bi <= 0 || hi <= 0) {
            throw new feature_contract_1.ContractError(`hollowWallMm (${req.hollowWallMm} mm) must be less than half of cross-section width/depth (${widthMm}×${depthMm} mm)`, 'hollowWallMm');
        }
        areaMm2 -= bi * hi;
        inertiaMm4 -= (bi * Math.pow(hi, 3)) / 12;
    }
    return { spanMm: round3(spanMm), widthMm: round3(widthMm), depthMm: round3(depthMm), areaMm2: round4(areaMm2), inertiaMm4: round4(inertiaMm4) };
}
function computeStressAndDeflection(req, section, material) {
    let maxMomentNmm = 0, maxStressMpa = 0, maxDeflectionMm = 0;
    if (req.loadCase === 'cantilever-tip') {
        maxMomentNmm = req.forceN * section.spanMm;
        maxStressMpa = (maxMomentNmm * (section.depthMm / 2)) / section.inertiaMm4;
        maxDeflectionMm = (req.forceN * Math.pow(section.spanMm, 3)) / (3 * material.elasticModulusMpa * section.inertiaMm4);
    }
    else if (req.loadCase === 'simply-supported-center') {
        maxMomentNmm = (req.forceN * section.spanMm) / 4;
        maxStressMpa = (maxMomentNmm * (section.depthMm / 2)) / section.inertiaMm4;
        maxDeflectionMm = (req.forceN * Math.pow(section.spanMm, 3)) / (48 * material.elasticModulusMpa * section.inertiaMm4);
    }
    else {
        maxStressMpa = req.forceN / section.areaMm2;
        maxDeflectionMm = (req.forceN * section.spanMm) / (section.areaMm2 * material.elasticModulusMpa);
    }
    const safetyFactor = maxStressMpa > 0 ? material.yieldMpa / maxStressMpa : 999;
    const verdict = safetyFactor >= 2.0 ? 'pass' : safetyFactor >= 1.2 ? 'marginal' : 'fail';
    return { maxMomentNmm: round3(maxMomentNmm), maxStressMpa: round4(maxStressMpa), maxDeflectionMm: round4(maxDeflectionMm), safetyFactor: round3(safetyFactor), verdict };
}
/** @description Run closed-form Euler-Bernoulli / axial prismatic structural screening and sign evidence digest. */
function runStructuralScreen(model, req) {
    if (model.state !== 'built')
        throw new feature_contract_1.ContractError('model must be built before structural analysis', 'model');
    const extentsMm = readExtentsMm(model);
    if (!extentsMm)
        throw new feature_contract_1.ContractError('model has no valid bounding extents', 'model');
    const material = exports.ANALYSIS_MATERIALS[req.materialId];
    const section = sectionProperties(extentsMm, req);
    const results = computeStressAndDeflection(req, section, material);
    const canonicalPayload = JSON.stringify({
        solverId: req.solverId, solverVersion: exports.ANALYSIS_SOLVER_VERSION, modelId: model.model_id,
        modelRevision: model.revision, extentsMm, materialId: material.id, loadCase: req.loadCase,
        forceN: req.forceN, spanAxis: req.spanAxis, loadAxis: req.loadAxis,
        boundaryCondition: req.boundaryCondition, hollowWallMm: req.hollowWallMm, results,
    });
    return {
        solverId: req.solverId, solverVersion: exports.ANALYSIS_SOLVER_VERSION,
        scope: 'prismatic-envelope-screening', fullFeaClaimed: false,
        modelId: model.model_id, modelRevision: model.revision, extentsMm, material,
        loadCase: req.loadCase, forceN: req.forceN, spanAxis: req.spanAxis, loadAxis: req.loadAxis,
        boundaryCondition: req.boundaryCondition, hollowWallMm: req.hollowWallMm,
        section, results, evidenceSha256: sha256Hex(canonicalPayload), analyzedAt: new Date().toISOString(),
    };
}
/** @description Compare a baseline model against 1..3 peer candidates with signed deltas. */
function buildCandidateComparison(baseline, peers) {
    const all = [baseline, ...peers];
    const baseRep = asRecord(baseline.report);
    const baseMass = Number(baseRep.massG ?? 0);
    const baseVol = Number(baseRep.volumeMm3 ?? 0);
    const baseExt = readExtentsMm(baseline) ?? { x: 0, y: 0, z: 0 };
    const rows = all.map((m, idx) => {
        const rep = asRecord(m.report);
        const ext = readExtentsMm(m) ?? { x: 0, y: 0, z: 0 };
        const massG = round3(Number(rep.massG ?? 0));
        const volumeMm3 = round3(Number(rep.volumeMm3 ?? 0));
        const review = readReviewState(m);
        const latestForRev = [...review.analyses].reverse().find((a) => a.modelRevision === m.revision) ?? null;
        return {
            isBaseline: idx === 0,
            modelId: m.model_id,
            title: m.title,
            revision: m.revision,
            state: m.state,
            featureCount: Array.isArray(m.features) ? m.features.length : 0,
            extentsMm: ext,
            volumeMm3,
            massG,
            latestSafetyFactor: latestForRev ? latestForRev.results.safetyFactor : null,
            latestVerdict: latestForRev ? latestForRev.results.verdict : 'none',
            deltaMassG: round3(massG - baseMass),
            deltaVolumeMm3: round3(volumeMm3 - baseVol),
            deltaExtentsMm: { x: round3(ext.x - baseExt.x), y: round3(ext.y - baseExt.y), z: round3(ext.z - baseExt.z) },
        };
    });
    const built = rows.filter((r) => r.state === 'built' && r.massG > 0);
    const lightest = built.length ? built.reduce((a, b) => (b.massG < a.massG ? b : a)).modelId : null;
    const smallestEnv = built.length
        ? built.reduce((a, b) => ((b.extentsMm.x * b.extentsMm.y * b.extentsMm.z) < (a.extentsMm.x * a.extentsMm.y * a.extentsMm.z) ? b : a)).modelId
        : null;
    return { baselineModelId: baseline.model_id, count: rows.length, lightestModelId: lightest, smallestEnvelopeModelId: smallestEnv, candidates: rows };
}
/** @description Declared ADR-139 compatible artifacts & specialist lab handoff metadata (zero cross-package imports). */
function buildWorkflowCompatibility(model) {
    const rev = Math.max(model.revision, 1);
    const base = `/api/cad-studio/models/${encodeURIComponent(model.model_id)}/artifacts`;
    const compatibleArtifacts = model.state === 'built'
        ? [
            { key: 'step', mediaType: 'application/step', units: 'mm', revision: rev, sourceUrl: `${base}/step?revision=${rev}` },
            { key: 'stl', mediaType: 'model/stl', units: 'mm', revision: rev, sourceUrl: `${base}/stl?revision=${rev}` },
        ]
        : [];
    const specialistWorkflows = [
        { app: 'aero-lab', label: 'Aero Lab', contract: 'adr-139-artifact-only', acceptedMediaTypes: ['application/step', 'model/stl'], directRuntimeImport: false, ready: compatibleArtifacts.length > 0 },
        { app: 'ocean-lab', label: 'Ocean Lab', contract: 'adr-139-artifact-only', acceptedMediaTypes: ['application/step', 'model/stl'], directRuntimeImport: false, ready: compatibleArtifacts.length > 0 },
        { app: 'embodied', label: 'Embodied Swarm', contract: 'adr-139-artifact-only', acceptedMediaTypes: ['model/stl'], directRuntimeImport: false, ready: compatibleArtifacts.length > 0 },
    ];
    return { compatibleArtifacts, specialistWorkflows };
}
function handleGetReview(deps) {
    return async (req, res) => {
        const sub = deps.callerSub(req);
        if (!sub) {
            res.status(401).json({ error: 'authentication_required' });
            return;
        }
        const model = await (0, model_store_1.getModel)(deps.pool, sub, req.params.modelId);
        if (!model) {
            res.status(404).json({ error: 'model_not_found' });
            return;
        }
        const state = readReviewState(model);
        const latestAnalysis = [...state.analyses].reverse().find((a) => a.modelRevision === model.revision) ?? null;
        const compat = buildWorkflowCompatibility(model);
        res.json({
            review: {
                modelId: model.model_id,
                title: model.title,
                revision: model.revision,
                state: model.state,
                scanDeviation: computeScanDeviation(model),
                latestAnalysis,
                releases: state.releases,
                materials: Object.values(exports.ANALYSIS_MATERIALS),
                solvers: [{ id: exports.ANALYSIS_SOLVER_ID, version: exports.ANALYSIS_SOLVER_VERSION, scope: 'prismatic-envelope-screening', fullFeaClaimed: false }],
                ...compat,
            },
        });
    };
}
function handleCompare(deps) {
    return async (req, res) => {
        const sub = deps.callerSub(req);
        if (!sub) {
            res.status(401).json({ error: 'authentication_required' });
            return;
        }
        const baseline = await (0, model_store_1.getModel)(deps.pool, sub, req.params.modelId);
        if (!baseline) {
            res.status(404).json({ error: 'model_not_found' });
            return;
        }
        const rawIds = asRecord(req.body).candidateModelIds;
        if (!Array.isArray(rawIds) || rawIds.length < 1 || rawIds.length > 3) {
            res.status(400).json({ error: 'invalid_candidates', message: 'Provide 1 to 3 peer candidateModelIds to compare.' });
            return;
        }
        const peerIds = [...new Set(rawIds.map(String))].filter((id) => id !== baseline.model_id);
        if (!peerIds.length) {
            res.status(400).json({ error: 'invalid_candidates', message: 'Select at least one different candidate model.' });
            return;
        }
        const peers = [];
        for (const pid of peerIds) {
            const peer = await (0, model_store_1.getModel)(deps.pool, sub, pid);
            if (!peer) {
                res.status(404).json({ error: 'candidate_not_found', modelId: pid });
                return;
            }
            peers.push(peer);
        }
        res.json({ comparison: buildCandidateComparison(baseline, peers) });
    };
}
function handleAnalyze(deps) {
    return async (req, res) => {
        const sub = deps.callerSub(req);
        if (!sub) {
            res.status(401).json({ error: 'authentication_required' });
            return;
        }
        const model = await (0, model_store_1.getModel)(deps.pool, sub, req.params.modelId);
        if (!model) {
            res.status(404).json({ error: 'model_not_found' });
            return;
        }
        try {
            const parsed = validateAnalysisRequest(req.body);
            const analysis = runStructuralScreen(model, parsed);
            const state = readReviewState(model);
            const nextAnalyses = [...state.analyses.slice(-19), analysis];
            const nextSettings = { ...asRecord(model.settings), cad10Review: { analyses: nextAnalyses, releases: state.releases } };
            await (0, model_store_1.updateModel)(deps.pool, sub, model.model_id, { settings: nextSettings });
            res.status(201).json({ analysis });
        }
        catch (error) {
            if (error instanceof feature_contract_1.ContractError) {
                const status = error.field === 'model' ? 409 : 400;
                const code = error.field === 'solverId' ? 'unsupported_analysis_adapter' : error.field === 'model' ? 'model_not_built' : 'invalid_analysis_request';
                res.status(status).json({ error: code, field: error.field, message: error.message });
                return;
            }
            res.status(500).json({ error: 'analysis_failed' });
        }
    };
}
function handleRelease(deps) {
    return async (req, res) => {
        const sub = deps.callerSub(req);
        if (!sub) {
            res.status(401).json({ error: 'authentication_required' });
            return;
        }
        const body = asRecord(req.body);
        if (body.confirm !== true) {
            res.status(428).json({ error: 'confirmation_required', message: 'Pass confirm: true to release this CAD revision.' });
            return;
        }
        const model = await (0, model_store_1.getModel)(deps.pool, sub, req.params.modelId);
        if (!model) {
            res.status(404).json({ error: 'model_not_found' });
            return;
        }
        if (model.state !== 'built' || model.revision < 1) {
            res.status(409).json({ error: 'model_not_built', message: 'Build the model cleanly before releasing a revision.' });
            return;
        }
        const state = readReviewState(model);
        const latest = [...state.analyses].reverse().find((a) => a.modelRevision === model.revision) ?? null;
        if (latest && latest.results.verdict === 'fail') {
            res.status(409).json({ error: 'release_blocked_analysis_failed', message: `Revision ${model.revision} failed structural screening (SF ${latest.results.safetyFactor}); revise geometry or load case before release.` });
            return;
        }
        const notes = typeof body.notes === 'string' ? body.notes.trim().slice(0, 500) : '';
        const modelDigestSha256 = sha256Hex(JSON.stringify({ modelId: model.model_id, revision: model.revision, base: model.base, features: model.features, report: model.report }));
        const releaseTag = `rev-${model.revision}-rel-${state.releases.length + 1}`;
        const release = {
            releaseTag,
            modelId: model.model_id,
            revision: model.revision,
            title: model.title,
            units: 'mm',
            modelDigestSha256,
            analysisDigestSha256: latest ? latest.evidenceSha256 : null,
            analysisVerdict: latest ? latest.results.verdict : 'none',
            notes,
            releasedAt: new Date().toISOString(),
        };
        const dir = node_path_1.default.join(deps.dataRoot, sub.replace(/[^a-zA-Z0-9._-]/g, '_'), model.model_id, 'releases');
        node_fs_1.default.mkdirSync(dir, { recursive: true });
        node_fs_1.default.writeFileSync(node_path_1.default.join(dir, `${releaseTag}.json`), JSON.stringify({ release, analysis: latest, scanDeviation: computeScanDeviation(model) }, null, 2) + '\n', 'utf8');
        const nextSettings = { ...asRecord(model.settings), cad10Review: { analyses: state.analyses, releases: [...state.releases.slice(-19), release] } };
        await (0, model_store_1.updateModel)(deps.pool, sub, model.model_id, { settings: nextSettings });
        res.status(201).json({ release, ...buildWorkflowCompatibility(model) });
    };
}
/** @description Mount CAD-10 review, candidate comparison, structural screening, and release routes. */
function createReviewAnalysisRoutes(deps) {
    const router = (0, express_1.Router)();
    router.get('/models/:modelId/review', (req, res) => { void handleGetReview(deps)(req, res); });
    router.post('/models/:modelId/review/compare', (req, res) => { void handleCompare(deps)(req, res); });
    router.post('/models/:modelId/review/analyze', (req, res) => { void handleAnalyze(deps)(req, res); });
    router.post('/models/:modelId/review/release', (req, res) => { void handleRelease(deps)(req, res); });
    return router;
}
//# sourceMappingURL=review-analysis.js.map