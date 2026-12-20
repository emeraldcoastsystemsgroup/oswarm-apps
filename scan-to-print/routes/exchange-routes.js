"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.artifactRevisionTag = artifactRevisionTag;
exports.artifactProvenance = artifactProvenance;
exports.checkArtifactHandoffGuards = checkArtifactHandoffGuards;
exports.sendJobArtifact = sendJobArtifact;
exports.orientationCubeSheetSvg = orientationCubeSheetSvg;
exports.createExchangeRoutes = createExchangeRoutes;
const express_1 = require("express");
const node_crypto_1 = require("node:crypto");
const node_fs_1 = __importDefault(require("node:fs"));
const logger_1 = require("@/shared/logger");
const job_store_1 = require("./job-store");
const data_dir_1 = require("./data-dir");
const job_outputs_1 = require("./job-outputs");
const views_1 = require("./engine/grid/views");
const face_marker_1 = require("./engine/raster/face-marker");
const parse_stl_1 = require("./engine/geometry/parse-stl");
const export_glb_1 = require("./engine/geometry/export-glb");
const export_usdz_1 = require("./engine/geometry/export-usdz");
const artifact_budget_1 = require("./artifact-budget");
const logger = (0, logger_1.createChildLogger)({ module: 'scan-to-print-exchange-routes' });
const PAGE_SIZE = 60;
const CURSOR_RE = /^\d{1,7}$/;
const REV_RE = /^[0-9a-f]{12,64}$/;
const EXCHANGED_KEYS = [
    { key: 'stl', mime: 'model/stl', ext: 'stl' },
    { key: 'svg', mime: 'image/svg+xml', ext: 'svg' },
    { key: 'obj', mime: 'model/obj', ext: 'obj' },
    { key: 'report', mime: 'application/json', ext: 'report.json' },
];
const SHEET_ORDER = ['front', 'right', 'top', 'back', 'left', 'bottom'];
const MARKER_MIN_MM = 10;
const MARKER_MAX_MM = 200;
const MARKER_DEFAULT_MM = 40;
/** @description Deterministic 16-hex revision fingerprint bound to the job's current reconstructed output. */
function artifactRevisionTag(job) {
    const rep = (job.report ?? {});
    const payload = JSON.stringify({
        jobId: job.job_id,
        updatedAt: String(job.updated_at ?? ''),
        sourceKind: job.source_kind ?? null,
        settings: job.settings ?? null,
        lane: rep.lane ?? null,
        sizeMm: rep.sizeMm ?? null,
        boundsMm: rep.boundsMm ?? null,
        triangleCount: rep.triangleCount ?? null,
    });
    return (0, node_crypto_1.createHash)('sha256').update(payload).digest('hex').slice(0, 16);
}
/** @description Build CAD-01 millimetre measurement provenance for a reconstructed scan job. */
function artifactProvenance(job) {
    const rep = (job.report ?? {});
    const recon = (rep.reconciliation ?? {});
    const settings = (job.settings ?? {});
    const nominalRaw = (recon.nominalMm ?? rep.sizeMm ?? null);
    const actualRaw = (recon.actualMeshMm ?? rep.boundsMm ?? null);
    const dimSources = (rep.dimensionSources && typeof rep.dimensionSources === 'object' ? rep.dimensionSources : {});
    const warnings = Array.isArray(rep.warnings) ? rep.warnings.map((w) => String(w)).slice(0, 20) : [];
    return {
        jobId: job.job_id,
        revisionTag: artifactRevisionTag(job),
        updatedAt: String(job.updated_at ?? ''),
        units: 'mm',
        lane: typeof rep.lane === 'string' ? rep.lane : String(job.source_kind || 'photos'),
        resolution: typeof settings.resolution === 'number' ? settings.resolution : null,
        nominalMm: nominalRaw,
        actualMeshMm: actualRaw,
        dimensionSources: dimSources,
        requiresReview: Boolean(recon.requiresReview),
        manufacturingAccuracyClaimed: false,
        printable: typeof rep.printable === 'boolean' ? rep.printable : null,
        warnings,
    };
}
/** @description Validate optional ?rev= and ?expiresAt= handoff guards on artifact reads (CAD-01). */
function checkArtifactHandoffGuards(job, query, nowMs = Date.now()) {
    const currentRev = artifactRevisionTag(job);
    if (query.rev !== undefined && query.rev !== '') {
        const expected = String(query.rev).trim().toLowerCase();
        if (!REV_RE.test(expected)) {
            return { ok: false, status: 400, body: { error: 'invalid_revision', message: 'rev must be a hexadecimal artifact revision tag.' } };
        }
        if (expected !== currentRev) {
            return {
                ok: false, status: 409,
                body: {
                    error: 'artifact_revision_changed',
                    expectedRevision: expected,
                    currentRevision: currentRev,
                    message: 'This scan changed since the artifact handoff was issued. Re-open or refresh the handoff to use the current output.',
                },
            };
        }
    }
    if (query.expiresAt !== undefined && query.expiresAt !== '') {
        const rawExp = String(query.expiresAt).trim();
        const expMs = /^\d{10,16}$/.test(rawExp) ? Number(rawExp) : Date.parse(rawExp);
        if (!Number.isFinite(expMs)) {
            return { ok: false, status: 400, body: { error: 'invalid_expiry', message: 'expiresAt must be a valid epoch millisecond timestamp or ISO-8601 date.' } };
        }
        if (nowMs > expMs) {
            return {
                ok: false, status: 410,
                body: {
                    error: 'artifact_handoff_expired',
                    expiredAt: new Date(expMs).toISOString(),
                    message: 'This artifact handoff has expired. Request a fresh handoff from Scan to Print.',
                },
            };
        }
    }
    return { ok: true, revisionTag: currentRev };
}
function stampProvenanceHeaders(res, rev) {
    res.setHeader('X-Oshal-Units', 'mm');
    res.setHeader('X-Oshal-Revision', rev);
    res.setHeader('X-Oshal-Manufacturing-Accuracy-Claimed', 'false');
}
function sendDerivedArArtifact(res, dataRoot, sub, job, rawKey, query) {
    if (!(0, job_outputs_1.requireCurrentOutput)(job, res, false))
        return;
    const guard = checkArtifactHandoffGuards(job, query);
    if (!guard.ok) {
        res.status(guard.status).json(guard.body);
        return;
    }
    const stlFile = (0, data_dir_1.artifactPath)((0, data_dir_1.jobDir)(dataRoot, sub, job.job_id), 'stl');
    if (!node_fs_1.default.existsSync(stlFile)) {
        res.status(404).json({ error: 'artifact_not_found' });
        return;
    }
    const baseName = job.title.replace(/[^A-Za-z0-9_.-]+/g, '_').slice(0, 60) || 'part';
    const mesh = (0, parse_stl_1.fromStl)(new Uint8Array(node_fs_1.default.readFileSync(stlFile)));
    const payload = rawKey === 'glb' ? Buffer.from((0, export_glb_1.toGlb)(mesh, { name: baseName })) : Buffer.from((0, export_usdz_1.toUsdz)(mesh, baseName));
    if (payload.byteLength > artifact_budget_1.DOWNLOAD_LIMIT_BYTES) {
        res.status(422).json({ error: 'artifact_too_large', message: `The ${rawKey.toUpperCase()} export exceeds the single-download limit; crop or reconstruct at a lower resolution.` });
        return;
    }
    res.setHeader('Cache-Control', 'private, no-store');
    stampProvenanceHeaders(res, guard.revisionTag);
    if (query.download !== undefined || rawKey === 'usdz') {
        res.setHeader('Content-Disposition', `${query.download !== undefined ? 'attachment' : 'inline'}; filename="${baseName}.${rawKey}"`);
    }
    res.type(rawKey === 'glb' ? 'model/gltf-binary' : 'model/vnd.usdz+zip').send(payload);
}
/** @description Deliver one current owner-authorized job artifact enforcing CAD-01 ?rev= and ?expiresAt= guards. */
function sendJobArtifact(res, dataRoot, sub, job, rawKey, query) {
    if (rawKey === 'glb' || rawKey === 'usdz') {
        sendDerivedArArtifact(res, dataRoot, sub, job, rawKey, query);
        return;
    }
    const key = rawKey;
    if (!(key in data_dir_1.ARTIFACT_FILES)) {
        res.status(400).json({ error: 'unknown_artifact', keys: [...Object.keys(data_dir_1.ARTIFACT_FILES), 'glb', 'usdz'] });
        return;
    }
    if (!(0, job_outputs_1.requireCurrentOutput)(job, res, key === 'gcode'))
        return;
    const guard = checkArtifactHandoffGuards(job, query);
    if (!guard.ok) {
        res.status(guard.status).json(guard.body);
        return;
    }
    const file = (0, data_dir_1.artifactPath)((0, data_dir_1.jobDir)(dataRoot, sub, job.job_id), key);
    if (!node_fs_1.default.existsSync(file)) {
        res.status(404).json({ error: 'artifact_not_found' });
        return;
    }
    const baseName = job.title.replace(/[^A-Za-z0-9_.-]+/g, '_').slice(0, 60) || 'part';
    const types = { stl: 'model/stl', obj: 'text/plain', svg: 'image/svg+xml', report: 'application/json', gcode: 'text/plain', contours: 'application/json' };
    res.setHeader('Cache-Control', 'private, no-store');
    stampProvenanceHeaders(res, guard.revisionTag);
    if (query.download !== undefined)
        res.setHeader('Content-Disposition', `attachment; filename="${baseName}.${key === 'report' || key === 'contours' ? 'json' : key}"`);
    res.type(types[key]).send((0, artifact_budget_1.downloadBytes)(key, node_fs_1.default.readFileSync(file)));
}
/** @description True when a file starts with the gzip header (compressed OBJ at rest). */
function isGzipFile(file) {
    const fd = node_fs_1.default.openSync(file, 'r');
    try {
        const head = Buffer.alloc(2);
        return node_fs_1.default.readSync(fd, head, 0, 2, 0) === 2 && head[0] === 0x1f && head[1] === 0x8b;
    }
    finally {
        node_fs_1.default.closeSync(fd);
    }
}
/** @description Safe display filename for one job artifact. */
function safeBaseName(title) {
    return title.replace(/[^A-Za-z0-9_.-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'part';
}
/** @description Collect caller-owned current STL/SVG/OBJ/report items with CAD-01 provenance. */
function collectJobArtifacts(dataRoot, sub, jobs) {
    const items = [];
    for (const job of jobs) {
        if (!(0, job_outputs_1.hasCurrentOutput)(job))
            continue;
        const dir = (0, data_dir_1.jobDir)(dataRoot, sub, job.job_id);
        const present = (0, job_outputs_1.artifactPresence)(dir, job);
        const base = safeBaseName(job.title);
        const provenance = artifactProvenance(job);
        for (const { key, mime, ext } of EXCHANGED_KEYS) {
            if (!present[key])
                continue;
            const file = (0, data_dir_1.artifactPath)(dir, key);
            const item = {
                name: `${base}.${ext}`,
                type: mime,
                source: `/api/scan-to-print/jobs/${encodeURIComponent(job.job_id)}/artifacts/${key}?rev=${provenance.revisionTag}`,
                provenance,
            };
            if (key !== 'obj' || !isGzipFile(file))
                item.size = node_fs_1.default.statSync(file).size;
            items.push(item);
        }
    }
    return items;
}
/** @description Render one marker face placed inside a printable sheet at (ox, oy) mm. */
function sheetFaceMarkup(view, ox, oy, sideMm) {
    const cells = (0, face_marker_1.faceMarkerCells)(view);
    const n = cells.length + 2;
    const cellMm = sideMm / n;
    const rects = [];
    cells.forEach((row, r) => row.forEach((bit, c) => {
        if (bit)
            rects.push(`<rect x="${(ox + (c + 1) * cellMm).toFixed(3)}" y="${(oy + (r + 1) * cellMm).toFixed(3)}" width="${cellMm.toFixed(3)}" height="${cellMm.toFixed(3)}"/>`);
    }));
    const cx = (ox + sideMm / 2).toFixed(2);
    const ty = (oy + sideMm + 5.5).toFixed(2);
    return `<g data-face="${view}"><rect x="${ox}" y="${oy}" width="${sideMm}" height="${sideMm}" fill="#fff" stroke="#888" stroke-width="0.3" stroke-dasharray="1.5 1.5"/><g fill="#000">${rects.join('')}</g><text x="${cx}" y="${ty}" text-anchor="middle" font-family="sans-serif" font-size="4" fill="#111">${view.toUpperCase()}</text></g>`;
}
/** @description Render all six orientation-cube faces on one printable 3x2 SVG sheet. */
function orientationCubeSheetSvg(sideMm) {
    const gap = 12;
    const margin = 12;
    const labelH = 8;
    const width = margin * 2 + sideMm * 3 + gap * 2;
    const height = margin * 2 + sideMm * 2 + labelH * 2 + gap + 10;
    const faces = SHEET_ORDER.map((view, idx) => {
        const col = idx % 3;
        const row = Math.floor(idx / 3);
        const ox = margin + col * (sideMm + gap);
        const oy = margin + 10 + row * (sideMm + labelH + gap);
        return sheetFaceMarkup(view, ox, oy, sideMm);
    });
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}mm" height="${height}mm" viewBox="0 0 ${width} ${height}" shape-rendering="crispEdges"><title>Scan to Print Orientation Cube Markers (${sideMm} mm)</title><rect width="${width}" height="${height}" fill="#fff"/><text x="${margin}" y="${margin + 4}" font-family="sans-serif" font-size="4.5" fill="#111">Scan to Print — Orientation Cube (${sideMm} mm faces, print at 100% scale, cut &amp; fold)</text>${faces.join('')}</svg>`;
}
/** @description Parse and bound the requested marker face side length in millimetres. */
function parseSideMm(raw) {
    if (raw === undefined || raw === null || raw === '')
        return MARKER_DEFAULT_MM;
    const n = Number(raw);
    if (!Number.isFinite(n) || n < MARKER_MIN_MM || n > MARKER_MAX_MM) {
        throw new RangeError(`sideMm must be a number between ${MARKER_MIN_MM} and ${MARKER_MAX_MM}`);
    }
    return n;
}
/** @description Register GET /artifacts (B4) and GET /markers (B9). */
function createExchangeRoutes(deps) {
    const router = (0, express_1.Router)();
    router.get('/artifacts', async (req, res) => {
        const sub = deps.callerSub(req);
        if (!sub) {
            res.status(401).json({ error: 'unauthenticated' });
            return;
        }
        const rawCursor = req.query.cursor === undefined ? '0' : String(req.query.cursor);
        if (!CURSOR_RE.test(rawCursor)) {
            res.status(400).json({ error: 'invalid_cursor', message: 'cursor must be a non-negative integer offset.' });
            return;
        }
        const offset = Number(rawCursor);
        try {
            const jobs = await (0, job_store_1.listJobs)(deps.pool, sub);
            const all = collectJobArtifacts(deps.dataRoot, sub, jobs);
            const items = all.slice(offset, offset + PAGE_SIZE);
            const nextCursor = offset + PAGE_SIZE < all.length ? String(offset + PAGE_SIZE) : null;
            res.setHeader('Cache-Control', 'private, no-store');
            res.json({ items, folders: [], nextCursor });
        }
        catch (error) {
            logger.error({ err: error }, 'Artifact picker listing failed');
            res.status(500).json({ error: 'artifacts_list_failed' });
        }
    });
    router.get('/markers', (req, res) => {
        const sub = deps.callerSub(req);
        if (!sub) {
            res.status(401).json({ error: 'unauthenticated' });
            return;
        }
        const rawView = req.query.view === undefined || req.query.view === '' ? 'all' : String(req.query.view);
        if (rawView !== 'all' && !(0, views_1.isViewName)(rawView)) {
            res.status(400).json({ error: 'invalid_view', views: ['all', ...views_1.VIEW_NAMES] });
            return;
        }
        let sideMm;
        try {
            sideMm = parseSideMm(req.query.sideMm);
        }
        catch (error) {
            res.status(400).json({ error: 'invalid_side_mm', message: error.message });
            return;
        }
        const svg = rawView === 'all' ? orientationCubeSheetSvg(sideMm) : (0, face_marker_1.faceMarkerSvg)(rawView, sideMm);
        const filename = rawView === 'all' ? 'orientation-cube-markers.svg' : `orientation-cube-${rawView}.svg`;
        res.setHeader('Cache-Control', 'private, no-store');
        if (req.query.download !== undefined)
            res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        res.type('image/svg+xml').send(svg);
    });
    return router;
}
//# sourceMappingURL=exchange-routes.js.map