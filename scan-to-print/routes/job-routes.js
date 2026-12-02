"use strict";
/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ                 | AUTHOR                      | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com   | Initial creation — the job API: create a job, add photos (or a
 *                     |                             | video that becomes frames), assign each photo one of the six
 *                     |                             | views, set the ruler measurement, reconstruct, download the
 *                     |                             | STL / OBJ / drawing / report, or feed a point cloud instead.
 *                     |                             | Every handler re-derives the caller and pins every read and
 *                     |                             | write to that owner; ids from the wire are UUID-validated
 *                     |                             | before they touch a path or a query. Reconstruction runs
 *                     |                             | synchronously on the request — the grid is bounded (≤ 200³)
 *                     |                             | and a 96³ visual hull takes well under a second — so the
 *                     |                             | person gets the report in the same response and nothing runs
 *                     |                             | detached under a borrowed identity.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Retire old outputs before input changes or rebuilds, guard same-job operations, and expose only current artifacts.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | Persist validated effective build settings so request overrides and later no-op comparisons describe the same output.
 * 4 | maintainer@emeraldcoastsystemsgroup.com | Bind multipart completion to the verified request context so post-upload freshness lookups retain current database and authorization identity.
 * 5 | maintainer@emeraldcoastsystemsgroup.com   | Persist the `contours` artifact on every reconstruction (the
 *                     |                             | front / top / right outlines in world mm — CAD Studio's bridge)
 *                     |                             | and serve it as JSON beside the other artifacts.
 * 6 | maintainer@emeraldcoastsystemsgroup.com | Retain verified upload identity and current-output guards when merging the CAD contour bridge.
 * 7 | maintainer@emeraldcoastsystemsgroup.com   | Expose `sealBase` on the point-cloud lane (BACKLOG B7) so a
 *                     |                             | one-sided phone LiDAR scan can close, and carry `sealedBase`
 *                     |                             | into the response and the report. The flag is parsed strictly —
 *                     |                             | an unrecognised spelling is refused, not read as false — because
 *                     |                             | silently declining to seal would report an assumed base as a
 *                     |                             | measured one.
 * 8 | maintainer@emeraldcoastsystemsgroup.com   | `POST /jobs/:id/depth` (BACKLOG B1/B8): a device range image (a
 *                     |                             | 16-bit PNG or float32 raw, plus the header that places it in the
 *                     |                             | world frame) refines the job's CURRENT photo hull in the same
 *                     |                             | request, so the report's lane reads `depth` and lists the
 *                     |                             | silhouette and the depth views. One range image per build, like
 *                     |                             | the point cloud; `source_kind` stays the hull's own source
 *                     |                             | (photos or video), which the migration's CHECK allows.
 *                     |                             | `GET /jobs/:id/frame-suggestions` (BACKLOG B12) ranks a video's
 *                     |                             | frames per unassigned view from the silhouette statistics already
 *                     |                             | stored at ingest; it only proposes, the person assigns.
 * 9 | maintainer@emeraldcoastsystemsgroup.com   | Orientation cube (BACKLOG B9): a photo upload reads the face
 *                     |                             | marker and assigns the view when exactly one known marker is
 *                     |                             | visible and no other photo already holds that view; anything
 *                     |                             | else stays for the person, and the image row keeps the reason.
 *                     |                             | Video frames are NOT auto-assigned: a turntable clip shows one
 *                     |                             | face marker, slightly turned, in several frames, and the first
 *                     |                             | would win by upload order rather than by being square-on.
 * 10 | maintainer@emeraldcoastsystemsgroup.com  | New object makes sure the data folder exists before it inserts
 *                     |                             | the job and deletes the row again when the job's folder cannot
 *                     |                             | be made, so an unwritable folder no longer leaves an orphan
 *                     |                             | 'capturing' job behind a 500. A photo or video that cannot be
 *                     |                             | stored (a filesystem error) answers 503 storage_unavailable
 *                     |                             | in words; the raw error, which named the data path, stays in
 *                     |                             | the log. A refused photo still answers 422 with its reason.
 * 11 | maintainer@emeraldcoastsystemsgroup.com  | A reconstruction fits one save and every output fits one
 *                     |                             | download. The native kernel commits a request's new file chunks
 *                     |                             | base64-encoded inside its 16 MiB transaction bound and answers at
 *                     |                             | most 8 MiB per response; at the default resolution (96) a round
 *                     |                             | object's OBJ alone was 8.3 MB, so the save exceeded the bound,
 *                     |                             | everything rolled back and the page showed only
 *                     |                             | "application_route_failed". The OBJ is now kept gzip-compressed
 *                     |                             | at rest (about 1/7 the size) and inflated on download; an OBJ too
 *                     |                             | large for one download is not kept and the report says why; a
 *                     |                             | mesh whose STL cannot fit one download, or whose outputs cannot
 *                     |                             | fit one save, is refused (422) in words naming a resolution that
 *                     |                             | fits (artifact-budget.ts). Guard: tests/reconstruct-save-bound.test.js.
 * 12 | maintainer@emeraldcoastsystemsgroup.com | Bind new jobs and source mutations to original-person calibration authority and expose closed durable calibration routes.
 * 13 | maintainer@emeraldcoastsystemsgroup.com | Pass scan.source.change to withCurrentJob on calibration, job patch/delete and photo upload/assign/delete routes so narrow source-editor roles match authorization.yaml.
 * 14 | maintainer@emeraldcoastsystemsgroup.com | Synthesize binary glTF 2.0 (.glb) and Apple USDZ (.usdz) downloads on demand from the job's current STL (RP-SCN-04) without inflating reconstruction commit size.
 * 15 | maintainer@emeraldcoastsystemsgroup.com | 0.10.2: expose opt-in `symmetry` (B11) and bounded `nozzleMm`/`layerHeightMm`/`perimeters` print-check parameters (B13) on job creation, patch, reconstruct, depth, and point-cloud settings.
 * 16 | maintainer@emeraldcoastsystemsgroup.com | 0.10.3: share deterministic square-on video frame suggestions (BACKLOG B12) across POST /jobs/:jobId/video and GET /jobs/:jobId/frame-suggestions without auto-assigning views.
 * 17 | maintainer@emeraldcoastsystemsgroup.com | 0.10.4: detect deterministic square fiducials on photo ingest (BACKLOG B3), exclude fiducials from object silhouettes if needed, accept optional `fiducialMm` setting, and anchor view registration scale without requiring manual ruler entry.
 * 18 | maintainer@emeraldcoastsystemsgroup.com | Validate the complete photo batch before any source or saved output changes.
 */
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.UPLOAD_LIMITS = void 0;
exports.parseSettings = parseSettings;
exports.createJobRoutes = createJobRoutes;
const express_1 = require("express");
const multer_1 = __importDefault(require("multer"));
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
const node_crypto_1 = require("node:crypto");
const node_async_hooks_1 = require("node:async_hooks");
const logger_1 = require("@/shared/logger");
const job_store_1 = require("./job-store");
const data_dir_1 = require("./data-dir");
const image_ingest_1 = require("./image-ingest");
const silhouette_1 = require("./engine/raster/silhouette");
const face_marker_1 = require("./engine/raster/face-marker");
const fiducial_1 = require("./engine/raster/fiducial");
const views_1 = require("./engine/grid/views");
const point_cloud_1 = require("./engine/grid/point-cloud");
const pipeline_1 = require("./engine/pipeline");
const print_checks_1 = require("./engine/grid/print-checks");
const depth_decode_1 = require("./engine/grid/depth-decode");
const frame_suggest_1 = require("./engine/grid/frame-suggest");
const job_outputs_1 = require("./job-outputs");
const calibration_editor_1 = require("./calibration-editor");
const contour_export_1 = require("./engine/drawing/contour-export");
const parse_stl_1 = require("./engine/geometry/parse-stl");
const export_glb_1 = require("./engine/geometry/export-glb");
const export_usdz_1 = require("./engine/geometry/export-usdz");
const artifact_budget_1 = require("./artifact-budget");
const logger = (0, logger_1.createChildLogger)({ module: 'scan-to-print-job-routes' });
/** @description Upload and count ceilings the surface pre-validates against. */
exports.UPLOAD_LIMITS = Object.freeze({
    imageBytes: 25 * 1024 * 1024, imagesPerRequest: 12, imagesPerJob: 24, videoBytes: 300 * 1024 * 1024, plyBytes: 200 * 1024 * 1024,
    depthBytes: depth_decode_1.DEPTH_UPLOAD_LIMITS.maxPixels * 4,
});
/** @description The file names the frame extractor writes; only these form a video sequence. */
const VIDEO_FRAME_NAME = /^frame-(\d{3})\.png$/;
/** @description Candidate views for frame suggestion, the three a solid needs first. */
const SUGGESTION_ORDER = ['front', 'right', 'top', 'back', 'left', 'bottom'];
/** @description Known-dimension body validation. */
function parseKnownDimensions(raw) {
    if (!Array.isArray(raw) || raw.length === 0 || raw.length > 3)
        throw new RangeError('knownDimensions must be a list of 1 to 3 {axis, mm} entries');
    const seen = new Set();
    return raw.map((entry) => {
        const axis = String(entry?.axis ?? '');
        const mm = Number(entry?.mm);
        if (!['x', 'y', 'z'].includes(axis) || seen.has(axis))
            throw new RangeError('knownDimensions axes must be distinct and one of x, y, z');
        if (!(mm > 0) || !Number.isFinite(mm) || mm > 100000)
            throw new RangeError('knownDimensions mm must be a positive number');
        seen.add(axis);
        return { axis: axis, mm };
    });
}
/** @description Parse bounded print-check machine fields from top-level or nested `printCheck`. */
function parsePrintCheckFields(body, out) {
    const nested = body.printCheck && typeof body.printCheck === 'object' && !Array.isArray(body.printCheck)
        ? body.printCheck : {};
    const read = (key) => (body[key] !== undefined ? body[key] : nested[key]);
    for (const key of ['nozzleMm', 'layerHeightMm']) {
        const raw = read(key);
        if (raw === undefined || raw === null || raw === '')
            continue;
        const bound = print_checks_1.PRINT_CHECK_LIMITS[key];
        const value = Number(raw);
        if (!Number.isFinite(value) || value < bound.min || value > bound.max) {
            throw new RangeError(`${key} must be a number between ${bound.min} and ${bound.max} mm`);
        }
        out[key] = value;
    }
    const rawPerim = read('perimeters');
    if (rawPerim !== undefined && rawPerim !== null && rawPerim !== '') {
        const bound = print_checks_1.PRINT_CHECK_LIMITS.perimeters;
        const value = Number(rawPerim);
        if (!Number.isInteger(value) || value < bound.min || value > bound.max) {
            throw new RangeError(`perimeters must be an integer between ${bound.min} and ${bound.max}`);
        }
        out.perimeters = value;
    }
    const effNozzle = out.nozzleMm ?? print_checks_1.PRINT_CHECK_LIMITS.nozzleMm.default;
    const effLayer = out.layerHeightMm ?? print_checks_1.PRINT_CHECK_LIMITS.layerHeightMm.default;
    if (effLayer > effNozzle)
        throw new RangeError('layerHeightMm must not exceed nozzleMm');
}
/** @description Settings body validation against the engine's published bounds (B11, B13). */
function parseSettings(raw) {
    const out = {};
    const body = (raw ?? {});
    for (const key of ['resolution', 'smoothIterations']) {
        if (body[key] === undefined || body[key] === null || body[key] === '')
            continue;
        const bound = pipeline_1.RECONSTRUCTION_LIMITS[key];
        const value = Number(body[key]);
        if (!Number.isInteger(value) || value < bound.min || value > bound.max)
            throw new RangeError(`${key} must be an integer between ${bound.min} and ${bound.max}`);
        out[key] = value;
    }
    if (body.symmetry !== undefined && body.symmetry !== null && body.symmetry !== '' && body.symmetry !== 'none') {
        if (body.symmetry !== 'x' && body.symmetry !== 'y')
            throw new RangeError('symmetry must be "x", "y", or "none"');
        out.symmetry = body.symmetry;
    }
    if (body.fiducialMm !== undefined && body.fiducialMm !== null && body.fiducialMm !== '') {
        const value = Number(body.fiducialMm);
        if (!Number.isFinite(value) || value < fiducial_1.FIDUCIAL_LIMITS.fiducialMmMin || value > fiducial_1.FIDUCIAL_LIMITS.fiducialMmMax) {
            throw new RangeError(`fiducialMm must be a number between ${fiducial_1.FIDUCIAL_LIMITS.fiducialMmMin} and ${fiducial_1.FIDUCIAL_LIMITS.fiducialMmMax} mm`);
        }
        out.fiducialMm = value;
    }
    parsePrintCheckFields(body, out);
    return out;
}
/** @description Build pipeline options (including printCheck) from validated JobSettings. */
function pipelineOptions(settings, partName) {
    const printCheck = {};
    if (settings.nozzleMm !== undefined)
        printCheck.nozzleMm = settings.nozzleMm;
    if (settings.layerHeightMm !== undefined)
        printCheck.layerHeightMm = settings.layerHeightMm;
    if (settings.perimeters !== undefined)
        printCheck.perimeters = settings.perimeters;
    return {
        ...(settings.resolution !== undefined ? { resolution: settings.resolution } : {}),
        ...(settings.smoothIterations !== undefined ? { smoothIterations: settings.smoothIterations } : {}),
        ...(settings.symmetry !== undefined ? { symmetry: settings.symmetry } : {}),
        ...(Object.keys(printCheck).length ? { printCheck } : {}),
        partName,
    };
}
/** @description Compare canonical geometry settings; labels also appear in the drawing and report. */
function changesOutput(job, patch) {
    const dimensions = (value) => JSON.stringify([...value].sort((a, b) => a.axis.localeCompare(b.axis)));
    const settings = (value) => JSON.stringify({
        resolution: pipeline_1.RECONSTRUCTION_LIMITS.resolution.default,
        smoothIterations: pipeline_1.RECONSTRUCTION_LIMITS.smoothIterations.default,
        symmetry: null,
        fiducialMm: null,
        nozzleMm: print_checks_1.PRINT_CHECK_LIMITS.nozzleMm.default,
        layerHeightMm: print_checks_1.PRINT_CHECK_LIMITS.layerHeightMm.default,
        perimeters: print_checks_1.PRINT_CHECK_LIMITS.perimeters.default,
        ...parseSettings(value),
    });
    return patch.title !== undefined && patch.title !== job.title
        || patch.known_dimensions !== undefined && dimensions(patch.known_dimensions) !== dimensions(job.known_dimensions)
        || patch.settings !== undefined && settings(patch.settings) !== settings(job.settings);
}
/** @description Persist the exact validated settings used by this guarded build, including request overrides. */
async function persistBuildSettings(deps, sub, job, raw) {
    const body = (raw ?? {});
    const base = parseSettings(job.settings);
    const override = parseSettings(raw);
    const merged = { ...base, ...override };
    if (body.symmetry === '' || body.symmetry === null || body.symmetry === 'none')
        delete merged.symmetry;
    if (body.fiducialMm === '' || body.fiducialMm === null)
        delete merged.fiducialMm;
    const effNozzle = merged.nozzleMm ?? print_checks_1.PRINT_CHECK_LIMITS.nozzleMm.default;
    const effLayer = merged.layerHeightMm ?? print_checks_1.PRINT_CHECK_LIMITS.layerHeightMm.default;
    if (effLayer > effNozzle)
        throw new RangeError('layerHeightMm must not exceed nozzleMm');
    if (!await (0, job_store_1.updateJob)(deps.pool, sub, job.job_id, { settings: merged }))
        throw new Error('Job disappeared before build settings were saved');
    return merged;
}
/**
 * @description Read an optional boolean flag from a multipart body, where every field arrives as a
 * string. An unrecognised spelling is refused rather than silently read as false: a caller who
 * wrote `sealBase=yes` asked for the seal and must not be told the base was measured.
 * @param raw - The body field.
 * @param label - Field name for the refusal message.
 * @returns The flag; `false` when absent.
 * @throws RangeError when the value is neither a boolean nor `true`/`false`/`1`/`0`.
 */
function readFlag(raw, label) {
    if (raw === undefined || raw === null || raw === '')
        return false;
    if (typeof raw === 'boolean')
        return raw;
    if (raw === 'true' || raw === '1')
        return true;
    if (raw === 'false' || raw === '0')
        return false;
    throw new RangeError(`${label} must be true or false`);
}
/** @description Persist one result's artifacts and the job report. */
async function saveResult(deps, sub, job, dir, result, sourceKind) {
    const artifacts = (0, pipeline_1.exportArtifacts)(result, `STP-${job.job_id.slice(0, 8).toUpperCase()}`);
    const contours = JSON.stringify((0, contour_export_1.exportContours)(result.grid, result.projections, result.report.sizeMm));
    const stl = Buffer.from(artifacts.stl.buffer, artifacts.stl.byteOffset, artifacts.stl.byteLength);
    const plan = (0, artifact_budget_1.planArtifacts)(stl, artifacts.obj, [['svg', Buffer.from(artifacts.svg)], ['contours', Buffer.from(contours)]], artifacts.report);
    artifacts.report.warnings.push(...plan.warnings);
    (0, data_dir_1.ensureDir)(node_path_1.default.join(dir, 'artifacts'));
    node_fs_1.default.rmSync((0, data_dir_1.artifactPath)(dir, 'obj'), { force: true });
    for (const [key, bytes] of plan.files)
        node_fs_1.default.writeFileSync((0, data_dir_1.artifactPath)(dir, key), bytes);
    node_fs_1.default.writeFileSync((0, data_dir_1.artifactPath)(dir, 'report'), JSON.stringify(artifacts.report, null, 2));
    node_fs_1.default.rmSync((0, data_dir_1.artifactPath)(dir, 'gcode'), { force: true });
    const updated = await (0, job_store_1.updateJob)(deps.pool, sub, job.job_id, {
        state: 'reconstructed', report: artifacts.report, failure_reason: null, source_kind: sourceKind,
    });
    logger.info({ jobId: job.job_id, lane: result.report.lane, triangles: result.report.triangleCount, printable: result.report.printable }, 'Reconstruction saved');
    if (!updated)
        throw new Error('Job disappeared before reconstruction publication');
    return updated;
}
/** @description Decide a photo's view from its face marker; a view another photo already holds is left to the person. */
function decideMarker(scan, taken) {
    const view = scan.view && !taken.has(scan.view) ? scan.view : null;
    const reason = scan.view && !view ? `The ${scan.view} face marker is visible, but another photo already holds the ${scan.view} view; assign this photo's view by hand.` : scan.reason;
    return { view, summary: { view, reason, unknown: scan.unknown, found: scan.markers.map((m) => ({ view: m.view, rotationDeg: m.rotationDeg, bitErrors: m.bitErrors })) } };
}
/** @description True when silhouette bbox `a` largely coincides with fiducial bbox `b`. */
function overlapsFiducial(a, b) {
    if (!a)
        return false;
    const ix0 = Math.max(a.minX, b.minX);
    const iy0 = Math.max(a.minY, b.minY);
    const ix1 = Math.min(a.maxX, b.maxX);
    const iy1 = Math.min(a.maxY, b.maxY);
    if (ix1 < ix0 || iy1 < iy0)
        return false;
    const inter = (ix1 - ix0 + 1) * (iy1 - iy0 + 1);
    const areaA = (a.maxX - a.minX + 1) * (a.maxY - a.minY + 1);
    return areaA > 0 && inter / areaA >= 0.8;
}
function decodePhoto(fileName, bytes) {
    return (0, image_ingest_1.decodeToRaster)(bytes).catch((cause) => {
        throw new Error(`Could not read "${fileName}" as a photo. Choose a readable PNG or JPEG and try again.`, { cause });
    });
}
/** Prepare the image, mask and optional view without changing stored source or geometry. */
async function prepareImage(fileName, bytes, taken) {
    const { raster, png } = await decodePhoto(fileName, bytes);
    const fiducialScan = (0, fiducial_1.detectFiducialSquare)(raster);
    let silhouette = (0, silhouette_1.extractSilhouette)(raster);
    if (fiducialScan.detected && fiducialScan.fiducial && overlapsFiducial(silhouette.stats.bbox, fiducialScan.fiducial.bbox)) {
        const separated = (0, silhouette_1.extractSilhouette)(raster, { excludeBoxes: [fiducialScan.fiducial.bbox] });
        if (separated.stats.pixels > 0)
            silhouette = separated;
    }
    const decision = taken ? decideMarker((0, face_marker_1.detectFaceMarkers)(raster), taken) : null;
    if (decision?.view)
        taken?.add(decision.view);
    const fiducialSummary = {
        detected: fiducialScan.detected,
        sidePx: fiducialScan.fiducial?.sidePx ?? null,
        bbox: fiducialScan.fiducial?.bbox ?? null,
        kind: fiducialScan.fiducial?.kind ?? null,
        reason: fiducialScan.reason,
    };
    const stored = { threshold: silhouette.threshold, background: silhouette.background, stats: silhouette.stats, warnings: silhouette.warnings, fiducial: fiducialSummary, ...(decision ? { marker: decision.summary } : {}) };
    return { fileName, png, mask: await (0, image_ingest_1.maskToPng)(silhouette.mask), width: raster.width, height: raster.height, stored, view: decision?.view };
}
async function storeImage(deps, sub, jobId, dir, image) {
    const imageId = (0, node_crypto_1.randomUUID)();
    (0, data_dir_1.ensureDir)(node_path_1.default.join(dir, 'images'));
    (0, data_dir_1.ensureDir)(node_path_1.default.join(dir, 'masks'));
    node_fs_1.default.writeFileSync((0, data_dir_1.imagePath)(dir, imageId, 'source'), image.png);
    node_fs_1.default.writeFileSync((0, data_dir_1.imagePath)(dir, imageId, 'mask'), image.mask);
    const row = await deps.pool.query('INSERT INTO scan_print_image (image_id, owner_sub, job_id, file_name, width, height, silhouette) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb) RETURNING image_id, job_id, file_name, view, width, height, silhouette, created_at', [imageId, sub, jobId, image.fileName, image.width, image.height, JSON.stringify(image.stored)]);
    const inserted = row.rows[0];
    if (!image.view)
        return inserted;
    return await (0, job_store_1.assignView)(deps.pool, sub, jobId, imageId, image.view) ?? inserted;
}
/** @description Load the assigned views' masks from disk, attaching fiducial scale anchors when configured. */
async function loadSilhouettes(dir, images, fiducialMm) {
    const assigned = images.filter((img) => img.view !== null);
    return Promise.all(assigned.map(async (img) => {
        const fid = img.silhouette?.fiducial;
        const fiducialMmPerPx = fiducialMm !== undefined && fid?.detected && typeof fid.sidePx === 'number' && fid.sidePx > 0
            ? (0, fiducial_1.fiducialScaleMmPerPx)(fid.sidePx, fiducialMm) : undefined;
        return {
            view: img.view,
            mask: await (0, image_ingest_1.pngToMask)(node_fs_1.default.readFileSync((0, data_dir_1.imagePath)(dir, img.image_id, 'mask'))),
            ...(fiducialMmPerPx !== undefined ? { fiducialMmPerPx } : {}),
        };
    }));
}
/** @description Parse known dimensions, allowing empty ruler entries when at least one view has a fiducial anchor. */
function resolveKnownForBuild(rawKnown, silhouettes) {
    if (Array.isArray(rawKnown) && rawKnown.length > 0)
        return parseKnownDimensions(rawKnown);
    if (silhouettes.some((s) => s.fiducialMmPerPx !== undefined))
        return [];
    return parseKnownDimensions(rawKnown);
}
/** @description Preserve the verified async context, including errors, across multipart completion. */
function preserveUploadContext(upload) {
    return (req, res, next) => upload(req, res, node_async_hooks_1.AsyncResource.bind(next));
}
/** @description Bound file uploads before entering the guarded job operation. */
function diskUpload(deps, limit) {
    return (0, multer_1.default)({
        storage: multer_1.default.diskStorage({
            destination: (req, _file, cb) => {
                const r = req;
                try {
                    cb(null, (0, data_dir_1.ensureDir)(node_path_1.default.join((0, data_dir_1.jobDir)(deps.dataRoot, r.scanSub, String(r.params.jobId)), 'uploads')));
                }
                catch (error) {
                    cb(error, '');
                }
            },
            filename: (_req, file, cb) => cb(null, `${(0, node_crypto_1.randomUUID)()}${node_path_1.default.extname(file.originalname).toLowerCase().replace(/[^a-z0-9.]/g, '').slice(0, 12)}`),
        }),
        limits: { fileSize: limit, files: 1 },
    });
}
/** @description Register guards routes with their existing owner and response contracts. */
function registerGuards(router, deps) {
    router.use((req, res, next) => {
        const sub = deps.callerSub(req);
        if (!sub) {
            res.status(401).json({ error: 'unauthenticated' });
            return;
        }
        req.scanSub = sub;
        next();
    });
    router.param('jobId', async (req, res, next, value) => {
        try {
            const jobId = (0, data_dir_1.requireUuid)(value);
            const job = await (0, job_store_1.getJob)(deps.pool, req.scanSub, jobId);
            if (!job) {
                res.status(404).json({ error: 'job_not_found' });
                return;
            }
            req.scanJob = job;
            next();
        }
        catch (error) {
            if (error instanceof RangeError) {
                res.status(400).json({ error: 'invalid_job_id' });
                return;
            }
            logger.error({ err: error }, 'Job lookup failed');
            res.status(500).json({ error: 'job_lookup_failed' });
        }
    });
}
/** @description The answer when the job's files cannot be written: what happened, never the path. */
const STORAGE_UNAVAILABLE = Object.freeze({
    error: 'storage_unavailable',
    message: 'Scan to Print could not save files on this installation (its data folder is not writable). Nothing was saved.',
});
/**
 * @description Whether an error came from the filesystem (it carries the failing syscall) rather
 * than from a photo or a request, so it is answered as storage, not as a refused photo.
 * @param error - The caught error.
 * @returns True for a filesystem error.
 */
function storageFailure(error) {
    return !!error && typeof error === 'object' && typeof error.syscall === 'string';
}
/** @description Register collection routes with their existing owner and response contracts. */
function registerCollection(router, deps) {
    router.get('/jobs', async (req, res) => {
        try {
            res.json({ jobs: await (0, job_store_1.listJobs)(deps.pool, req.scanSub) });
        }
        catch (error) {
            logger.error({ err: error }, 'List jobs failed');
            res.status(500).json({ error: 'list_failed' });
        }
    });
    router.post('/jobs', async (req, res) => {
        const body = (req.body ?? {});
        const title = String(body.title ?? '').trim().slice(0, 120);
        if (!title) {
            res.status(400).json({ error: 'title_required' });
            return;
        }
        let initialSettings = null;
        if (body.settings !== undefined || body.symmetry !== undefined || body.fiducialMm !== undefined) {
            try {
                initialSettings = parseSettings({
                    ...(typeof body.settings === 'object' && body.settings ? body.settings : {}),
                    ...(body.symmetry !== undefined ? { symmetry: body.symmetry } : {}),
                    ...(body.fiducialMm !== undefined ? { fiducialMm: body.fiducialMm } : {}),
                });
            }
            catch (error) {
                res.status(400).json({ error: 'invalid_settings', message: error.message });
                return;
            }
        }
        try {
            (0, data_dir_1.ensureDir)(deps.dataRoot);
        }
        catch (error) {
            logger.error({ err: error }, 'Scan data folder unavailable');
            res.status(503).json(STORAGE_UNAVAILABLE);
            return;
        }
        let job = null;
        try {
            job = deps.context ? await (0, calibration_editor_1.createOwnedJob)(deps.context, req.scanSub, title) : await (0, job_store_1.createJob)(deps.pool, req.scanSub, title, 'photos');
            if (initialSettings && Object.keys(initialSettings).length > 0) {
                const patched = await (0, job_store_1.updateJob)(deps.pool, req.scanSub, job.job_id, { settings: initialSettings });
                if (patched)
                    job = patched;
            }
            (0, data_dir_1.ensureDir)((0, data_dir_1.jobDir)(deps.dataRoot, req.scanSub, job.job_id));
            res.status(201).json({ job });
        }
        catch (error) {
            logger.error({ err: error }, 'Create job failed');
            if (job)
                await (0, job_store_1.deleteJob)(deps.pool, req.scanSub, job.job_id).catch((err) => logger.error({ err }, 'Orphan job cleanup failed'));
            if (error instanceof calibration_editor_1.CalibrationError)
                res.status(error.status).json({ error: 'calibration_refused', message: error.message });
            else if (storageFailure(error))
                res.status(503).json(STORAGE_UNAVAILABLE);
            else
                res.status(500).json({ error: 'create_failed' });
        }
    });
}
/** @description Register detail routes with their existing owner and response contracts. */
function registerDetail(router, deps) {
    const calibrationRoute = (write) => (0, job_outputs_1.withCurrentJob)(deps, async (req, res) => { try {
        if (!deps.context)
            throw new calibration_editor_1.CalibrationError('The calibration context is unavailable.', 503);
        res.json(write ? await (0, calibration_editor_1.updateCalibration)(deps.context, deps.dataRoot, req.scanSub, String(req.params.jobId), req.body) : await (0, calibration_editor_1.readCalibration)(deps.context, req.scanSub, String(req.params.jobId)));
    }
    catch (error) {
        const e = error;
        res.status(e.status ?? 500).json({ error: 'calibration_refused', message: e.message });
    } }, write ? 'write' : 'read', 'scan.source.change');
    router.get('/jobs/:jobId/calibration', calibrationRoute(false));
    router.patch('/jobs/:jobId/calibration', calibrationRoute(true));
    router.get('/jobs/:jobId', (0, job_outputs_1.withCurrentJob)(deps, async (req, res) => {
        const job = req.scanJob;
        try {
            const dir = (0, data_dir_1.jobDir)(deps.dataRoot, req.scanSub, job.job_id);
            res.json({ job, images: await (0, job_store_1.listImages)(deps.pool, req.scanSub, job.job_id), artifacts: (0, job_outputs_1.artifactPresence)(dir, job), views: views_1.VIEW_NAMES });
        }
        catch (error) {
            logger.error({ err: error, jobId: job.job_id }, 'Job detail failed');
            res.status(500).json({ error: 'detail_failed' });
        }
    }, 'read'));
    router.patch('/jobs/:jobId', (0, job_outputs_1.withCurrentJob)(deps, async (req, res) => {
        const job = req.scanJob;
        const body = (req.body ?? {});
        try {
            const patch = {};
            if (body.title !== undefined) {
                const title = String(body.title).trim().slice(0, 120);
                if (!title)
                    throw new RangeError('title cannot be empty');
                patch.title = title;
            }
            if (body.knownDimensions !== undefined)
                patch.known_dimensions = parseKnownDimensions(body.knownDimensions);
            if (body.settings !== undefined)
                patch.settings = { ...parseSettings(body.settings) };
            if (changesOutput(job, patch))
                await (0, job_outputs_1.retireOutput)(deps, req.scanSub, job);
            res.json({ job: await (0, job_store_1.updateJob)(deps.pool, req.scanSub, job.job_id, patch) });
        }
        catch (error) {
            if (error instanceof RangeError) {
                res.status(400).json({ error: 'invalid_patch', message: error.message });
                return;
            }
            logger.error({ err: error, jobId: job.job_id }, 'Patch job failed');
            res.status(500).json({ error: 'patch_failed' });
        }
    }, 'write', 'scan.source.change'));
    router.delete('/jobs/:jobId', (0, job_outputs_1.withCurrentJob)(deps, async (req, res) => {
        const job = req.scanJob;
        try {
            await (0, job_store_1.deleteJob)(deps.pool, req.scanSub, job.job_id);
            node_fs_1.default.rmSync((0, data_dir_1.jobDir)(deps.dataRoot, req.scanSub, job.job_id), { recursive: true, force: true });
            res.json({ deleted: true });
        }
        catch (error) {
            logger.error({ err: error, jobId: job.job_id }, 'Delete job failed');
            res.status(500).json({ error: 'delete_failed' });
        }
    }, 'write', 'scan.source.change'));
}
/** @description Register photos routes with their existing owner and response contracts. */
function registerPhotos(router, deps) {
    const memoryUpload = (0, multer_1.default)({ storage: multer_1.default.memoryStorage(), limits: { fileSize: exports.UPLOAD_LIMITS.imageBytes, files: exports.UPLOAD_LIMITS.imagesPerRequest } });
    router.post('/jobs/:jobId/images', preserveUploadContext(memoryUpload.array('images', exports.UPLOAD_LIMITS.imagesPerRequest)), (0, job_outputs_1.withCurrentJob)(deps, async (req, res) => {
        const job = req.scanJob;
        const files = req.files ?? [];
        if (files.length === 0) {
            res.status(400).json({ error: 'no_images' });
            return;
        }
        try {
            const existing = await (0, job_store_1.listImages)(deps.pool, req.scanSub, job.job_id);
            if (existing.length + files.length > exports.UPLOAD_LIMITS.imagesPerJob) {
                res.status(409).json({ error: 'too_many_images', limit: exports.UPLOAD_LIMITS.imagesPerJob });
                return;
            }
            const taken = new Set(existing.map((img) => img.view).filter((v) => v !== null));
            const prepared = [];
            for (const file of files)
                prepared.push(await prepareImage(file.originalname.slice(0, 200), file.buffer, taken));
            await (0, job_outputs_1.retireOutput)(deps, req.scanSub, job);
            const dir = (0, data_dir_1.jobDir)(deps.dataRoot, req.scanSub, job.job_id);
            const images = [];
            for (const image of prepared)
                images.push(await storeImage(deps, req.scanSub, job.job_id, dir, image));
            await (0, job_store_1.updateJob)(deps.pool, req.scanSub, job.job_id, { state: 'capturing' });
            const fiducialsDetected = images.filter((img) => Boolean(img.silhouette?.fiducial?.detected)).length;
            res.status(201).json({ images, viewsFromMarkers: images.filter((img) => img.view !== null).length, fiducialsDetected });
        }
        catch (error) {
            logger.error({ err: error, jobId: job.job_id }, 'Image ingest failed');
            if (storageFailure(error)) {
                res.status(503).json(STORAGE_UNAVAILABLE);
                return;
            }
            res.status(422).json({ error: 'image_ingest_failed', message: error instanceof Error ? error.message : String(error) });
        }
    }, 'write', 'scan.source.change'));
}
/** @description Register video routes with their existing owner and response contracts. */
function registerVideo(router, deps) {
    router.post('/jobs/:jobId/video', preserveUploadContext(diskUpload(deps, exports.UPLOAD_LIMITS.videoBytes).single('video')), (0, job_outputs_1.withCurrentJob)(deps, async (req, res) => {
        const job = req.scanJob;
        const file = req.file;
        if (!file) {
            res.status(400).json({ error: 'no_video' });
            return;
        }
        const dir = (0, data_dir_1.jobDir)(deps.dataRoot, req.scanSub, job.job_id);
        try {
            const existing = await (0, job_store_1.listImages)(deps.pool, req.scanSub, job.job_id);
            const config = (0, image_ingest_1.resolveFfmpeg)(deps.env);
            const room = exports.UPLOAD_LIMITS.imagesPerJob - existing.length;
            if (room <= 0) {
                res.status(409).json({ error: 'too_many_images', limit: exports.UPLOAD_LIMITS.imagesPerJob });
                return;
            }
            await (0, job_outputs_1.retireOutput)(deps, req.scanSub, job);
            const frames = await (0, image_ingest_1.extractFrames)(file.path, node_path_1.default.join(dir, 'frames', (0, node_crypto_1.randomUUID)()), { ...config, maxFrames: Math.min(config.maxFrames, room) }, deps.execFile);
            const images = [];
            for (const frame of frames) {
                const prepared = await prepareImage(node_path_1.default.basename(frame), node_fs_1.default.readFileSync(frame));
                images.push(await storeImage(deps, req.scanSub, job.job_id, dir, prepared));
            }
            await (0, job_store_1.updateJob)(deps.pool, req.scanSub, job.job_id, { state: 'capturing', source_kind: 'video' });
            const ranked = buildFrameSuggestions([...existing, ...images], job.known_dimensions);
            res.status(201).json({ images, frames: frames.length, suggestions: ranked.suggestions, unmatched: ranked.unmatched, proportionsKnown: ranked.proportionsKnown });
        }
        catch (error) {
            logger.error({ err: error, jobId: job.job_id }, 'Video ingest failed');
            if (storageFailure(error)) {
                res.status(503).json(STORAGE_UNAVAILABLE);
                return;
            }
            res.status(422).json({ error: 'video_ingest_failed', message: error instanceof Error ? error.message : String(error) });
        }
        finally {
            node_fs_1.default.rmSync(file.path, { force: true });
        }
    }));
}
/** @description Register imagemutations routes with their existing owner and response contracts. */
function registerImageMutations(router, deps) {
    router.patch('/jobs/:jobId/images/:imageId', (0, job_outputs_1.withCurrentJob)(deps, async (req, res) => {
        const job = req.scanJob;
        const view = (req.body ?? {}).view;
        if (view !== null && !(0, views_1.isViewName)(view)) {
            res.status(400).json({ error: 'invalid_view', views: views_1.VIEW_NAMES });
            return;
        }
        try {
            const imageId = (0, data_dir_1.requireUuid)(req.params.imageId);
            const original = (await (0, job_store_1.listImages)(deps.pool, req.scanSub, job.job_id)).find(image => image.image_id === imageId);
            if (!original) {
                res.status(404).json({ error: 'image_not_found' });
                return;
            }
            if (original.view !== view)
                await (0, job_outputs_1.retireOutput)(deps, req.scanSub, job);
            const image = await (0, job_store_1.assignView)(deps.pool, req.scanSub, job.job_id, imageId, view);
            if (!image) {
                res.status(404).json({ error: 'image_not_found' });
                return;
            }
            res.json({ image });
        }
        catch (error) {
            if (error instanceof RangeError) {
                res.status(400).json({ error: 'invalid_image_id' });
                return;
            }
            logger.error({ err: error, jobId: job.job_id }, 'Assign view failed');
            res.status(500).json({ error: 'assign_failed' });
        }
    }, 'write', 'scan.source.change'));
    router.delete('/jobs/:jobId/images/:imageId', (0, job_outputs_1.withCurrentJob)(deps, async (req, res) => {
        const job = req.scanJob;
        try {
            const imageId = (0, data_dir_1.requireUuid)(req.params.imageId);
            const exists = (await (0, job_store_1.listImages)(deps.pool, req.scanSub, job.job_id)).some(image => image.image_id === imageId);
            if (!exists) {
                res.status(404).json({ error: 'image_not_found' });
                return;
            }
            await (0, job_outputs_1.retireOutput)(deps, req.scanSub, job);
            const removed = await (0, job_store_1.deleteImage)(deps.pool, req.scanSub, job.job_id, imageId);
            if (!removed) {
                res.status(404).json({ error: 'image_not_found' });
                return;
            }
            const dir = (0, data_dir_1.jobDir)(deps.dataRoot, req.scanSub, job.job_id);
            node_fs_1.default.rmSync((0, data_dir_1.imagePath)(dir, imageId, 'source'), { force: true });
            node_fs_1.default.rmSync((0, data_dir_1.imagePath)(dir, imageId, 'mask'), { force: true });
            res.json({ deleted: true });
        }
        catch (error) {
            if (error instanceof RangeError) {
                res.status(400).json({ error: 'invalid_image_id' });
                return;
            }
            logger.error({ err: error, jobId: job.job_id }, 'Delete image failed');
            res.status(500).json({ error: 'delete_failed' });
        }
    }, 'write', 'scan.source.change'));
}
/** @description Register imageread routes with their existing owner and response contracts. */
function registerImageRead(router, deps) {
    router.get('/jobs/:jobId/images/:imageId/file', (0, job_outputs_1.withCurrentJob)(deps, async (req, res) => {
        const job = req.scanJob;
        try {
            const imageId = (0, data_dir_1.requireUuid)(req.params.imageId);
            const kind = req.query.kind === 'mask' ? 'mask' : 'source';
            const images = await (0, job_store_1.listImages)(deps.pool, req.scanSub, job.job_id);
            if (!images.some((img) => img.image_id === imageId)) {
                res.status(404).json({ error: 'image_not_found' });
                return;
            }
            const file = (0, data_dir_1.imagePath)((0, data_dir_1.jobDir)(deps.dataRoot, req.scanSub, job.job_id), imageId, kind);
            if (!node_fs_1.default.existsSync(file)) {
                res.status(404).json({ error: 'file_not_found' });
                return;
            }
            res.setHeader('Cache-Control', 'private, no-store');
            res.type('image/png').send(node_fs_1.default.readFileSync(file));
        }
        catch (error) {
            if (error instanceof RangeError) {
                res.status(400).json({ error: 'invalid_image_id' });
                return;
            }
            logger.error({ err: error, jobId: job.job_id }, 'Image file failed');
            res.status(500).json({ error: 'file_failed' });
        }
    }, 'read'));
}
/** @description Register reconstruction routes with their existing owner and response contracts. */
function registerReconstruction(router, deps) {
    router.post('/jobs/:jobId/reconstruct', (0, job_outputs_1.withCurrentJob)(deps, async (req, res) => {
        const job = req.scanJob;
        const sub = req.scanSub;
        const dir = (0, data_dir_1.jobDir)(deps.dataRoot, sub, job.job_id);
        try {
            await (0, job_outputs_1.retireOutput)(deps, sub, job);
            const settings = await persistBuildSettings(deps, sub, job, req.body);
            const silhouettes = await loadSilhouettes(dir, await (0, job_store_1.listImages)(deps.pool, sub, job.job_id), settings.fiducialMm);
            if (silhouettes.length === 0) {
                res.status(409).json({ error: 'no_views_assigned', message: 'Assign at least one photo to a view (front, top, right …) before reconstructing.' });
                return;
            }
            const known = resolveKnownForBuild(job.known_dimensions, silhouettes);
            const started = Date.now();
            const result = (0, pipeline_1.reconstructFromSilhouettes)(silhouettes, known, pipelineOptions(settings, job.title));
            const updated = await saveResult(deps, sub, job, dir, result, job.source_kind === 'video' ? 'video' : 'photos');
            res.json({ job: updated, report: result.report, durationMs: Date.now() - started });
        }
        catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            if (error instanceof RangeError) {
                await (0, job_store_1.updateJob)(deps.pool, sub, job.job_id, { state: 'failed', report: null, failure_reason: message }).catch(() => null);
                res.status(422).json({ error: 'reconstruction_refused', message });
                return;
            }
            logger.error({ err: error, jobId: job.job_id }, 'Reconstruction failed');
            await (0, job_store_1.updateJob)(deps.pool, sub, job.job_id, { state: 'failed', report: null, failure_reason: 'Reconstruction failed. Reconstruct before using outputs.' }).catch(() => null);
            res.status(500).json({ error: 'reconstruction_failed' });
        }
    }));
}
/** @description Register pointcloud routes with their existing owner and response contracts. */
function registerPointCloud(router, deps) {
    router.post('/jobs/:jobId/pointcloud', preserveUploadContext(diskUpload(deps, exports.UPLOAD_LIMITS.plyBytes).single('model')), (0, job_outputs_1.withCurrentJob)(deps, async (req, res) => {
        const job = req.scanJob;
        const sub = req.scanSub;
        const file = req.file;
        if (!file) {
            res.status(400).json({ error: 'no_model' });
            return;
        }
        const dir = (0, data_dir_1.jobDir)(deps.dataRoot, sub, job.job_id);
        try {
            await (0, job_outputs_1.retireOutput)(deps, sub, job);
            const body = (req.body ?? {});
            const voxelMm = Number(body.voxelMm ?? 1);
            const unitScale = Number(body.unitScale ?? 1);
            const up = body.up === 'y' ? 'y' : 'z';
            const sealBase = readFlag(body.sealBase, 'sealBase');
            if (!(voxelMm > 0) || !(unitScale > 0))
                throw new RangeError('voxelMm and unitScale must be positive numbers');
            const settings = await persistBuildSettings(deps, sub, job, body);
            const cloud = (0, point_cloud_1.parsePly)(new Uint8Array(node_fs_1.default.readFileSync(file.path)));
            const vox = (0, point_cloud_1.voxelizePointCloud)(cloud, { voxelMm, unitScale, up });
            const fill = (0, point_cloud_1.fillSolidFromSurface)(vox.grid, 1, { sealBase });
            const warnings = fill.closed ? [] : ['The scanned surface did not close at this voxel size: the interior was NOT filled. Increase voxelMm or capture the missing side.'];
            const result = (0, pipeline_1.finishFromGrid)(vox.grid, vox.sizeMm, {
                lane: 'pointcloud', viewsUsed: [], sources: { x: 'known', y: 'known', z: 'known' }, warnings, sealedBase: fill.sealedBase,
                method: `Point cloud (${cloud.count} points, ${vox.pointCount} in grid), voxel ${voxelMm} mm, ${up === 'y' ? 'Y-up' : 'Z-up'} ×${unitScale}${fill.sealedBase ? ', base sealed' : ''}`,
            }, pipelineOptions(settings, job.title));
            const updated = await saveResult(deps, sub, job, dir, result, 'pointcloud');
            res.json({ job: updated, report: result.report, closed: fill.closed, interiorFilled: fill.interiorFilled, sealedBase: fill.sealedBase });
        }
        catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            if (error instanceof RangeError) {
                await (0, job_store_1.updateJob)(deps.pool, sub, job.job_id, { state: 'failed', report: null, failure_reason: message }).catch(() => null);
                res.status(422).json({ error: 'pointcloud_refused', message });
                return;
            }
            await (0, job_store_1.updateJob)(deps.pool, sub, job.job_id, { state: 'failed', report: null, failure_reason: 'Point cloud reconstruction failed. Reconstruct before using outputs.' }).catch(() => null);
            logger.error({ err: error, jobId: job.job_id }, 'Point cloud lane failed');
            res.status(500).json({ error: 'pointcloud_failed' });
        }
        finally {
            node_fs_1.default.rmSync(file.path, { force: true });
        }
    }));
}
/** @description Register artifacts routes with their existing owner and response contracts. */
function registerArtifacts(router, deps) {
    router.get('/jobs/:jobId/artifacts/:key', (0, job_outputs_1.withCurrentJob)(deps, (req, res) => {
        const job = req.scanJob;
        const rawKey = req.params.key;
        const baseName = job.title.replace(/[^A-Za-z0-9_.-]+/g, '_').slice(0, 60) || 'part';
        if (rawKey === 'glb' || rawKey === 'usdz') {
            if (!(0, job_outputs_1.requireCurrentOutput)(job, res, false))
                return;
            const stlFile = (0, data_dir_1.artifactPath)((0, data_dir_1.jobDir)(deps.dataRoot, req.scanSub, job.job_id), 'stl');
            if (!node_fs_1.default.existsSync(stlFile)) {
                res.status(404).json({ error: 'artifact_not_found' });
                return;
            }
            const mesh = (0, parse_stl_1.fromStl)(new Uint8Array(node_fs_1.default.readFileSync(stlFile)));
            const payload = rawKey === 'glb' ? Buffer.from((0, export_glb_1.toGlb)(mesh, { name: baseName })) : Buffer.from((0, export_usdz_1.toUsdz)(mesh, baseName));
            if (payload.byteLength > artifact_budget_1.DOWNLOAD_LIMIT_BYTES) {
                res.status(422).json({ error: 'artifact_too_large', message: `The ${rawKey.toUpperCase()} export exceeds the single-download limit; crop or reconstruct at a lower resolution.` });
                return;
            }
            res.setHeader('Cache-Control', 'private, no-store');
            if (req.query.download !== undefined || rawKey === 'usdz') {
                res.setHeader('Content-Disposition', `${req.query.download !== undefined ? 'attachment' : 'inline'}; filename="${baseName}.${rawKey}"`);
            }
            res.type(rawKey === 'glb' ? 'model/gltf-binary' : 'model/vnd.usdz+zip').send(payload);
            return;
        }
        const key = rawKey;
        if (!(key in data_dir_1.ARTIFACT_FILES)) {
            res.status(400).json({ error: 'unknown_artifact', keys: [...Object.keys(data_dir_1.ARTIFACT_FILES), 'glb', 'usdz'] });
            return;
        }
        if (!(0, job_outputs_1.requireCurrentOutput)(job, res, key === 'gcode'))
            return;
        const file = (0, data_dir_1.artifactPath)((0, data_dir_1.jobDir)(deps.dataRoot, req.scanSub, job.job_id), key);
        if (!node_fs_1.default.existsSync(file)) {
            res.status(404).json({ error: 'artifact_not_found' });
            return;
        }
        const types = { stl: 'model/stl', obj: 'text/plain', svg: 'image/svg+xml', report: 'application/json', gcode: 'text/plain', contours: 'application/json' };
        res.setHeader('Cache-Control', 'private, no-store');
        if (req.query.download !== undefined)
            res.setHeader('Content-Disposition', `attachment; filename="${baseName}.${key === 'report' || key === 'contours' ? 'json' : key}"`);
        res.type(types[key]).send((0, artifact_budget_1.downloadBytes)(key, node_fs_1.default.readFileSync(file)));
    }, 'read'));
}
/** @description Decode an uploaded range image per its declared format into a map in the world frame. */
async function decodeDepthUpload(bytes, body) {
    if (body.format === 'png16') {
        const png = await (0, image_ingest_1.decodePng16)(bytes);
        return (0, depth_decode_1.depthMapFromUint16)(png.values, (0, depth_decode_1.parseDepthHeader)(body, { width: png.width, height: png.height }));
    }
    return (0, depth_decode_1.depthMapFromFloat32)(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength), (0, depth_decode_1.parseDepthHeader)(body));
}
/** @description Register the depth route: one range image refines the job's current photo hull. */
function registerDepth(router, deps) {
    router.post('/jobs/:jobId/depth', preserveUploadContext(diskUpload(deps, exports.UPLOAD_LIMITS.depthBytes).single('depth')), (0, job_outputs_1.withCurrentJob)(deps, async (req, res) => {
        const job = req.scanJob;
        const sub = req.scanSub;
        const file = req.file;
        if (!file) {
            res.status(400).json({ error: 'no_depth' });
            return;
        }
        const dir = (0, data_dir_1.jobDir)(deps.dataRoot, sub, job.job_id);
        try {
            await (0, job_outputs_1.retireOutput)(deps, sub, job);
            const body = (req.body ?? {});
            const map = await decodeDepthUpload(node_fs_1.default.readFileSync(file.path), body);
            const settings = await persistBuildSettings(deps, sub, job, body);
            const silhouettes = await loadSilhouettes(dir, await (0, job_store_1.listImages)(deps.pool, sub, job.job_id), settings.fiducialMm);
            if (silhouettes.length === 0) {
                res.status(409).json({ error: 'no_views_assigned', message: 'A range image refines the photo hull: assign at least one photo to a view first.' });
                return;
            }
            const started = Date.now();
            const result = (0, pipeline_1.reconstructHullWithDepth)(silhouettes, resolveKnownForBuild(job.known_dimensions, silhouettes), [map], pipelineOptions(settings, job.title));
            const updated = await saveResult(deps, sub, job, dir, result, job.source_kind === 'video' ? 'video' : 'photos');
            res.json({ job: updated, report: result.report, durationMs: Date.now() - started });
        }
        catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            if (error instanceof RangeError) {
                await (0, job_store_1.updateJob)(deps.pool, sub, job.job_id, { state: 'failed', report: null, failure_reason: message }).catch(() => null);
                res.status(422).json({ error: 'depth_refused', message });
                return;
            }
            await (0, job_store_1.updateJob)(deps.pool, sub, job.job_id, { state: 'failed', report: null, failure_reason: 'Depth reconstruction failed. Reconstruct before using outputs.' }).catch(() => null);
            logger.error({ err: error, jobId: job.job_id }, 'Depth lane failed');
            res.status(500).json({ error: 'depth_failed' });
        }
        finally {
            node_fs_1.default.rmSync(file.path, { force: true });
        }
    }));
}
/**
 * @description The job's video frames as one sample per frame, in capture order. A new clip starts
 * wherever the extractor's frame number stops increasing, and neighbours never cross a clip.
 */
function videoFrameSamples(images) {
    const frames = images.filter((img) => VIDEO_FRAME_NAME.test(img.file_name));
    let clip = 0;
    let previous = Infinity;
    return frames.map((img) => {
        const number = Number(VIDEO_FRAME_NAME.exec(img.file_name)[1]);
        if (number <= previous && previous !== Infinity)
            clip += 1;
        previous = number;
        const stats = (img.silhouette ?? {}).stats ?? {};
        return { id: img.image_id, pixels: Number.isInteger(stats.pixels) ? stats.pixels : 0, bbox: stats.bbox ?? null, sequence: clip };
    });
}
/** @description Compute read-only square-on view proposals for unassigned views from stored video frames. */
function buildFrameSuggestions(images, knownDimensions) {
    const frames = videoFrameSamples(images);
    const assigned = images.filter((img) => img.view !== null);
    const views = SUGGESTION_ORDER.filter((view) => !assigned.some((img) => img.view === view));
    const known = Array.isArray(knownDimensions) && knownDimensions.length > 0 ? parseKnownDimensions(knownDimensions) : [];
    const names = new Map(images.map((img) => [img.image_id, img.file_name]));
    const out = frames.length === 0 || views.length === 0 ? [] : (0, frame_suggest_1.suggestSquareOnFrames)(frames, [...views], known, { exclude: assigned.map((img) => img.image_id) });
    return {
        frames: frames.length,
        suggestions: out.filter((s) => s.best).map((s) => ({ view: s.view, imageId: s.best?.id, fileName: names.get(s.best?.id), score: s.best?.score, skew: s.best?.skew, turn: s.best?.turn })),
        unmatched: out.filter((s) => !s.best).map((s) => s.view),
        proportionsKnown: known.length,
    };
}
/** @description Register the frame-suggestion route: proposals for each view not yet assigned. */
function registerFrameSuggestions(router, deps) {
    router.get('/jobs/:jobId/frame-suggestions', (0, job_outputs_1.withCurrentJob)(deps, async (req, res) => {
        const job = req.scanJob;
        try {
            const images = await (0, job_store_1.listImages)(deps.pool, req.scanSub, job.job_id);
            const ranked = buildFrameSuggestions(images, job.known_dimensions);
            if (ranked.frames === 0) {
                res.status(409).json({ error: 'no_video_frames', message: 'Upload a video first: suggestions rank its frames.' });
                return;
            }
            res.json(ranked);
        }
        catch (error) {
            logger.error({ err: error, jobId: job.job_id }, 'Frame suggestion failed');
            res.status(500).json({ error: 'suggestion_failed' });
        }
    }, 'read'));
}
/** @description Compose bounded handlers; all same-job writes and output reads share the single-API guard. */
function createJobRoutes(deps) {
    const router = (0, express_1.Router)();
    registerGuards(router, deps);
    registerCollection(router, deps);
    registerDetail(router, deps);
    registerPhotos(router, deps);
    registerVideo(router, deps);
    registerImageMutations(router, deps);
    registerImageRead(router, deps);
    registerReconstruction(router, deps);
    registerPointCloud(router, deps);
    registerDepth(router, deps);
    registerFrameSuggestions(router, deps);
    registerArtifacts(router, deps);
    return router;
}
