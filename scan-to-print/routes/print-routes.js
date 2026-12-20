"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.serviceDepsOf = serviceDepsOf;
exports.printJob = printJob;
exports.createPrintRoutes = createPrintRoutes;
const express_1 = require("express");
const node_fs_1 = __importDefault(require("node:fs"));
const node_child_process_1 = require("node:child_process");
const node_util_1 = require("node:util");
const logger_1 = require("@/shared/logger");
const personal_data_1 = require("@/features/personal-data");
const explicit_write_confirmation_1 = require("@/shared/security/explicit-write-confirmation");
const job_store_1 = require("./job-store");
const data_dir_1 = require("./data-dir");
const printer_adapters_1 = require("./engine/print/printer-adapters");
const slicer_engine_1 = require("./printing/slicer-engine");
const slicer_1 = require("./engine/print/slicer");
const export_stl_1 = require("./engine/geometry/export-stl");
const calibration_editor_1 = require("./calibration-editor");
const job_outputs_1 = require("./job-outputs");
const node_crypto_1 = require("node:crypto");
const print_service_1 = require("./print-service");
const printer_registration_1 = require("./printer-registration");
const print_prep_1 = require("./print-prep");
const logger = (0, logger_1.createChildLogger)({ module: 'scan-to-print-print-routes' });
const execFile = (0, node_util_1.promisify)(node_child_process_1.execFile);
/**
 * @description The shared print-service dependencies of this router.
 * @param deps - Router dependencies.
 * @returns What print-service.ts needs (pool, network client, slicer engine, printer sockets).
 */
function serviceDepsOf(deps) {
    return { pool: deps.pool, fetchImpl: deps.fetchImpl ?? ((url, init) => fetch(url, init)), slicer: deps.slicer, bambuIo: deps.bambuIo };
}
/** @description Slice one STL into G-code via the package slicer engine (`slice_gcode`) and persist it at `gcode`. */
async function sliceWithEngine(deps, stl, gcode, printerKind, title, sliceSettings) {
    let completed = false;
    try {
        const settings = { profile: (0, slicer_1.defaultGcodeProfileForKind)(printerKind), ...sliceSettings };
        const sliced = await (0, slicer_engine_1.sliceToGcode)(deps.slicer, new Uint8Array(node_fs_1.default.readFileSync(stl)), (0, export_stl_1.sanitizeSolidName)(title, 'part'), settings);
        node_fs_1.default.writeFileSync(gcode, sliced.bytes);
        completed = true;
        return { ok: true, path: gcode };
    }
    catch (error) {
        if (error instanceof slicer_engine_1.SlicerEngineError) {
            const status = error.code === 'unavailable' || error.code === 'busy' ? 503 : error.code === 'refused' ? 422 : 502;
            const errCode = error.code === 'unavailable' || error.code === 'busy' ? 'slicer_unavailable' : error.code === 'refused' ? 'slicer_refused' : 'slicer_failed';
            return { ok: false, status, body: { error: errCode, message: error.reason ?? error.message, ...(error.code === 'unavailable' ? { installHint: deps.slicer.installHint } : {}) } };
        }
        throw error;
    }
    finally {
        if (!completed)
            node_fs_1.default.rmSync(gcode, { force: true });
    }
}
/** @description Ensure the requested file exists, slicing STL → G-code on demand via command or engine (HTTP hosts). */
async function resolvePrintFile(deps, dir, fileKind, printerKind, title, sliceSettings, binding) {
    const stl = (0, data_dir_1.artifactPath)(dir, 'stl');
    if (!node_fs_1.default.existsSync(stl))
        return { ok: false, status: 409, body: { error: 'not_reconstructed', message: 'Reconstruct the object before printing.' } };
    if (fileKind === 'stl')
        return { ok: true, path: stl };
    const gcode = (0, data_dir_1.artifactPath)(dir, 'gcode');
    const hasCustom = Object.keys(sliceSettings).length > 0;
    const freshGcode = binding ? (0, print_prep_1.gcodeMatchesBinding)(dir, binding.sliceBindingTag).matchesCurrent : node_fs_1.default.existsSync(gcode);
    if (!hasCustom && freshGcode)
        return { ok: true, path: gcode };
    const resolved = (0, slicer_1.resolveSlicerBackend)(deps.env, (0, slicer_engine_1.isEngineGcodeConfigured)(deps.slicer, deps.env));
    if (resolved.backend === 'none') {
        return { ok: false, status: 409, body: { error: 'needs_gcode', message: 'No slicer is configured on this swarm (SCAN_TO_PRINT_SLICER_CMD or slicer engine). Download the STL and slice it, or send the STL to an OctoPrint host that slices.' } };
    }
    if (resolved.backend === 'engine') {
        const out = await sliceWithEngine(deps, stl, gcode, printerKind, title, sliceSettings);
        if (out.ok && binding)
            (0, print_prep_1.writeGcodeBinding)(dir, { ...binding, slicedAt: new Date().toISOString(), backend: 'engine', bytes: node_fs_1.default.statSync(gcode).size });
        return out;
    }
    let completed = false;
    try {
        const result = await (0, slicer_1.sliceStl)(resolved.command, stl, gcode, deps.execFile ?? ((f, a, o) => execFile(f, a, o)), (p) => node_fs_1.default.existsSync(p));
        if (!result.ok)
            return { ok: false, status: 502, body: { error: 'slicer_failed', message: result.error, stderr: result.stderr } };
        completed = true;
        if (binding)
            (0, print_prep_1.writeGcodeBinding)(dir, { ...binding, slicedAt: new Date().toISOString(), backend: 'command', bytes: node_fs_1.default.statSync(gcode).size });
    }
    finally {
        if (!completed)
            node_fs_1.default.rmSync(gcode, { force: true });
    }
    return { ok: true, path: gcode };
}
/** @description Register guard routes with their existing caller and confirmation contracts. */
function registerGuard(router, deps) {
    router.use((req, res, next) => {
        const sub = deps.callerSub(req);
        if (!sub) {
            res.status(401).json({ error: 'unauthenticated' });
            return;
        }
        req.scanSub = sub;
        next();
    });
}
/** @description Encrypt a draft's secret and store the printer. */
async function storeDraft(deps, sub, draft) {
    const { secret, ...printer } = draft;
    const apiKeyCiphertext = await (0, personal_data_1.encryptField)(sub, secret);
    if (!apiKeyCiphertext || !(0, personal_data_1.isEncrypted)(apiKeyCiphertext))
        throw new Error('Printer key encryption failed closed');
    return (0, job_store_1.insertPrinter)(deps.pool, sub, { ...printer, apiKeyCiphertext });
}
/** @description Register printers routes with their existing caller and confirmation contracts. */
function registerPrinters(router, deps) {
    router.get('/printers', async (req, res) => {
        try {
            const slicer = (0, slicer_1.resolveSlicerBackend)(deps.env, (0, slicer_engine_1.isEngineGcodeConfigured)(deps.slicer, deps.env));
            res.json({ printers: await (0, job_store_1.listPrinters)(deps.pool, req.scanSub), kinds: printer_adapters_1.PRINTER_KINDS, slicerConfigured: slicer.configured, slicerBackend: slicer.backend });
        }
        catch (error) {
            logger.error({ err: error }, 'List printers failed');
            res.status(500).json({ error: 'list_failed' });
        }
    });
    router.post('/printers', async (req, res) => {
        const sub = req.scanSub;
        const body = (req.body ?? {});
        try {
            const draft = body.kind === printer_adapters_1.BAMBU_KIND ? await (0, printer_registration_1.registerBambuPrinter)(body, deps.bambuIo) : (0, printer_registration_1.parseHttpPrinter)(body);
            res.status(201).json({ printer: await storeDraft(deps, sub, draft) });
        }
        catch (error) {
            if (error instanceof RangeError) {
                res.status(400).json({ error: 'invalid_printer', message: error.message });
                return;
            }
            logger.error({ err: error }, 'Create printer failed');
            res.status(500).json({ error: 'create_failed' });
        }
    });
    router.delete('/printers/:printerId', async (req, res) => {
        try {
            const removed = await (0, job_store_1.deletePrinter)(deps.pool, req.scanSub, (0, data_dir_1.requireUuid)(req.params.printerId));
            if (!removed) {
                res.status(404).json({ error: 'printer_not_found' });
                return;
            }
            res.json({ deleted: true });
        }
        catch (error) {
            if (error instanceof RangeError) {
                res.status(400).json({ error: 'invalid_printer_id' });
                return;
            }
            logger.error({ err: error }, 'Delete printer failed');
            res.status(500).json({ error: 'delete_failed' });
        }
    });
}
/** @description Register the owner-only settings route (slice profile, auto-start). */
function registerSettings(router, deps) {
    router.patch('/printers/:printerId', async (req, res) => {
        const body = (req.body ?? {});
        try {
            const printerId = (0, data_dir_1.requireUuid)(req.params.printerId);
            if (body.accessCode !== undefined) {
                const code = typeof body.accessCode === 'string' ? body.accessCode.trim() : '';
                if (!code || code.length > 64)
                    throw new RangeError('accessCode is the code on the printer\'s screen');
                const ciphertext = await (0, personal_data_1.encryptField)(req.scanSub, code);
                if (!ciphertext || !(0, personal_data_1.isEncrypted)(ciphertext))
                    throw new Error('Printer key encryption failed closed');
                const replaced = await (0, job_store_1.updatePrinterKey)(deps.pool, req.scanSub, printerId, ciphertext);
                if (!replaced) {
                    res.status(404).json({ error: 'printer_not_found' });
                    return;
                }
                logger.info({ printerId }, 'Printer access code replaced');
                res.json({ printer: replaced });
                return;
            }
            const change = (0, printer_registration_1.parseSettingsChange)(body);
            if (change.needsConfirm) {
                res.status(428).json((0, explicit_write_confirmation_1.confirmationRequiredPayload)('scan-to-print.auto-start', 'Letting jobs sent by agents and apps start this printer without a click'));
                return;
            }
            const printer = await (0, job_store_1.updatePrinterSettings)(deps.pool, req.scanSub, printerId, { autoStart: change.autoStart, sliceProfile: change.sliceProfile });
            if (!printer) {
                res.status(404).json({ error: 'printer_not_found' });
                return;
            }
            logger.info({ printerId, autoStart: printer.auto_start }, 'Printer settings changed');
            res.json({ printer });
        }
        catch (error) {
            if (error instanceof RangeError) {
                res.status(400).json({ error: 'invalid_settings', message: error.message });
                return;
            }
            logger.error({ err: error }, 'Printer settings failed');
            res.status(500).json({ error: 'settings_failed' });
        }
    });
    router.get('/printers/profiles', async (_req, res) => {
        try {
            res.json({ engine: { address: `${deps.slicer.host}:${deps.slicer.port}`, ready: true }, ...await (0, slicer_engine_1.slicerRequest)({ ...deps.slicer, timeoutMs: 20_000 }, 'profiles', {}) });
        }
        catch (error) {
            if (error instanceof slicer_engine_1.SlicerEngineError && error.code === 'busy') {
                res.json({ engine: { address: `${deps.slicer.host}:${deps.slicer.port}`, ready: true, busy: true }, printers: [], plates: [], reason: error.reason ?? error.message });
                return;
            }
            if (error instanceof slicer_engine_1.SlicerEngineError) {
                res.json({ engine: { address: `${deps.slicer.host}:${deps.slicer.port}`, ready: false }, printers: [], plates: [], reason: error.reason ?? error.message, installHint: deps.slicer.installHint });
                return;
            }
            logger.error({ err: error }, 'Slicer profiles failed');
            res.status(500).json({ error: 'profiles_failed' });
        }
    });
}
/** @description Register status routes with their existing caller and confirmation contracts. */
function registerStatus(router, deps) {
    const readStatus = async (req, res) => {
        try {
            const loaded = await (0, print_service_1.loadPrinter)(deps.pool, req.scanSub, (0, data_dir_1.requireUuid)(req.params.printerId));
            if (!loaded) {
                res.status(404).json({ error: 'printer_not_found' });
                return;
            }
            const status = await (0, print_service_1.printerState)(serviceDepsOf(deps), loaded);
            res.status(status.ok ? 200 : 502).json({ printer: loaded.row, status });
        }
        catch (error) {
            if (error instanceof RangeError) {
                res.status(400).json({ error: 'invalid_printer_id', message: error.message });
                return;
            }
            if (error instanceof print_service_1.PrinterKeyUnreadable) {
                res.status(409).json({ error: 'printer_key_unreadable', message: error.message });
                return;
            }
            logger.error({ err: error }, 'Printer status failed');
            res.status(500).json({ error: 'status_failed' });
        }
    };
    router.get('/printers/:printerId/status', readStatus);
    router.post('/printers/:printerId/status', readStatus);
}
/** @description Register history routes with their existing caller and confirmation contracts. */
function registerHistory(router, deps) {
    router.get('/jobs/:jobId/submissions', async (req, res) => {
        try {
            const sub = req.scanSub;
            const jobId = (0, data_dir_1.requireUuid)(req.params.jobId);
            const rows = await (0, job_store_1.listSubmissions)(deps.pool, sub, jobId);
            res.json({ submissions: await (0, print_service_1.attachLiveStatus)(serviceDepsOf(deps), sub, rows) });
        }
        catch (error) {
            if (error instanceof RangeError) {
                res.status(400).json({ error: 'invalid_job_id' });
                return;
            }
            logger.error({ err: error }, 'List submissions failed');
            res.status(500).json({ error: 'list_failed' });
        }
    });
}
/** @description An HTTP host's outcome for a job's STL or (sliced) G-code. */
async function httpJobOutcome(deps, sub, job, printer, body, start, binding) {
    const fileKind = body.fileKind === 'stl' ? 'stl' : 'gcode';
    const sliceSettings = (0, slicer_1.parseGcodeSliceSettings)(body.sliceSettings !== undefined ? body.sliceSettings : body);
    const resolved = await resolvePrintFile(deps, (0, data_dir_1.jobDir)(deps.dataRoot, sub, job.job_id), fileKind, printer.row.kind, job.title, sliceSettings, binding);
    if (!resolved.ok)
        return { status: resolved.status, body: resolved.body };
    const fileName = `${(0, export_stl_1.sanitizeSolidName)(job.title, 'part')}-${job.job_id.slice(0, 8)}.${fileKind}`;
    // An HTTP host is told to start in the upload itself, so the decision is taken here, after slicing.
    const decision = await (0, print_service_1.evaluateStart)(start);
    const outcome = await (0, print_service_1.sendToHttpPrinter)(serviceDepsOf(deps), printer, { fileName, bytes: new Uint8Array(node_fs_1.default.readFileSync(resolved.path)) }, decision.go);
    if (outcome.uploaded && decision.error) {
        outcome.notStartedReason = `whether to start could not be read (${decision.error}); nothing was started`;
        outcome.message = `Uploaded, not started: ${outcome.notStartedReason}`;
    }
    else if (outcome.uploaded && !decision.go && typeof start === 'function') {
        outcome.message = 'Uploaded. Auto-start is off for this printer, so it waits on the printer for someone to start it.';
    }
    if (outcome.status === 409)
        return { status: 409, body: { error: 'unsupported_file', message: outcome.message } };
    return { outcome, fileKind };
}
/** @description A Bambu printer's outcome for a job's STL, sliced for that printer. */
async function bambuJobOutcome(deps, sub, job, printer, start, requestedBy) {
    const stl = (0, data_dir_1.artifactPath)((0, data_dir_1.jobDir)(deps.dataRoot, sub, job.job_id), 'stl');
    if (!node_fs_1.default.existsSync(stl))
        return { status: 409, body: { error: 'not_reconstructed', message: 'Reconstruct the object before printing.' } };
    // Unique per attempt: a re-print must never overwrite the file a printer is printing from.
    const name = `${(0, export_stl_1.sanitizeSolidName)(job.title, 'part').slice(0, 48)}-${job.job_id.slice(0, 8)}-${(0, node_crypto_1.randomBytes)(6).toString('hex')}`;
    return { outcome: await (0, print_service_1.sendToBambu)(serviceDepsOf(deps), printer, { kind: 'stl', bytes: new Uint8Array(node_fs_1.default.readFileSync(stl)), name }, start, requestedBy), fileKind: 'gcode.3mf' };
}
/**
 * @description Print a job's current model on one of the caller's printers and record the attempt.
 * Shared by the person's Print click and the print service.
 * @param deps - Router dependencies.
 * @param sub - Owner.
 * @param job - The current job.
 * @param body - `{ printerId, fileKind? }`.
 * @param start - The person's checkbox, or the service's last-moment re-read of the printer's auto-start.
 * @param requestedBy - Who asked.
 * @returns HTTP status and body.
 */
async function printJob(deps, sub, job, body, start, requestedBy) {
    if (deps.context)
        await (0, calibration_editor_1.assertCalibrationOwner)(deps.context, job.job_id, await (0, calibration_editor_1.calibrationAccess)(deps.context, 'print.send'));
    const activeProfile = (0, print_prep_1.readJobPrintProfile)(job);
    const bindingCheck = (0, print_prep_1.checkPrintBindingMatch)(job, activeProfile, body);
    if (!bindingCheck.ok)
        return { status: bindingCheck.status, body: bindingCheck.body };
    const printer = await (0, print_service_1.loadPrinter)(deps.pool, sub, (0, data_dir_1.requireUuid)(body.printerId));
    if (!printer)
        return { status: 404, body: { error: 'printer_not_found' } };
    const result = printer.row.kind === printer_adapters_1.BAMBU_KIND
        ? await bambuJobOutcome(deps, sub, job, printer, start, requestedBy)
        : await httpJobOutcome(deps, sub, job, printer, body, start, bindingCheck.binding);
    if (!('outcome' in result))
        return result;
    const { outcome } = result;
    const submission = await (0, print_service_1.recordAttempt)(deps.pool, sub, { jobId: job.job_id, sourceName: null, printer, fileKind: result.fileKind, outcome, requestedBy });
    const failed = outcome.status >= 400 ? { error: 'print_not_sent', message: outcome.message, ...(outcome.installHint ? { installHint: outcome.installHint } : {}) } : {};
    const binding = { ...bindingCheck.binding, material: activeProfile.material, confirmedAt: new Date().toISOString() };
    return { status: outcome.status, body: { ...failed, submission, binding, outcome: { ok: outcome.uploaded, uploaded: outcome.uploaded, started: outcome.started, fileName: outcome.fileName, message: outcome.message, estimate: outcome.estimate, sliceProfile: outcome.sliceProfile, installHint: outcome.installHint } } };
}
/** @description Register CAD-08 print preparation preview and profile persistence routes. */
function registerPrintPrep(router, deps) {
    const slicerStatus = () => {
        const resolved = (0, slicer_1.resolveSlicerBackend)(deps.env, (0, slicer_engine_1.isEngineGcodeConfigured)(deps.slicer, deps.env));
        return { configured: resolved.backend !== 'none', backend: resolved.backend };
    };
    router.get('/jobs/:jobId/print-prep', (0, job_outputs_1.withCurrentJob)(deps, (req, res) => {
        const job = req.scanJob;
        res.setHeader('Cache-Control', 'private, no-store');
        res.json((0, print_prep_1.buildPrintPrepPreview)(job, (0, data_dir_1.jobDir)(deps.dataRoot, req.scanSub, job.job_id), slicerStatus()));
    }, 'read'));
    router.put('/jobs/:jobId/print-prep', (0, job_outputs_1.withCurrentJob)(deps, async (req, res) => {
        const job = req.scanJob;
        const sub = req.scanSub;
        try {
            const profile = (0, print_prep_1.parsePrintProfile)(req.body);
            const nextSettings = { ...(job.settings ?? {}), printProfile: profile };
            const updated = (await (0, job_store_1.updateJob)(deps.pool, sub, job.job_id, { settings: nextSettings })) ?? { ...job, settings: nextSettings };
            res.setHeader('Cache-Control', 'private, no-store');
            res.json((0, print_prep_1.buildPrintPrepPreview)(updated, (0, data_dir_1.jobDir)(deps.dataRoot, sub, job.job_id), slicerStatus()));
        }
        catch (error) {
            if (error instanceof RangeError) {
                res.status(400).json({ error: 'invalid_print_profile', message: error.message });
                return;
            }
            logger.error({ err: error, jobId: job.job_id }, 'Save print prep profile failed');
            res.status(500).json({ error: 'print_prep_save_failed' });
        }
    }, 'write'));
}
/** @description Register print routes with their existing caller and confirmation contracts. */
function registerPrint(router, deps) {
    router.post('/jobs/:jobId/print', (0, job_outputs_1.withCurrentJob)(deps, async (req, res) => {
        const sub = req.scanSub;
        const body = (req.body ?? {});
        if (!(0, explicit_write_confirmation_1.hasExplicitWriteConfirmation)(body)) {
            res.status(428).json((0, explicit_write_confirmation_1.confirmationRequiredPayload)('scan-to-print.print', 'Sending a job to a printer'));
            return;
        }
        const job = req.scanJob;
        try {
            if (!(0, job_outputs_1.requireCurrentOutput)(job, res, true))
                return;
            const result = await printJob(deps, sub, job, body, body.startPrint === true, 'person');
            res.status(result.status).json(result.body);
        }
        catch (error) {
            if (error instanceof RangeError) {
                res.status(400).json({ error: 'invalid_request', message: error.message });
                return;
            }
            if (error instanceof print_service_1.PrinterKeyUnreadable) {
                res.status(409).json({ error: 'printer_key_unreadable', message: error.message });
                return;
            }
            logger.error({ err: error, jobId: job?.job_id }, 'Print submission failed');
            res.status(500).json({ error: 'print_failed' });
        }
    }, 'write', 'print.send'));
}
/**
 * @description Compose printer management, owner settings and guarded current-model submission.
 * @param deps - Router dependencies.
 * @returns The router mounted under /api/scan-to-print (OIDC only).
 */
function createPrintRoutes(deps) {
    const router = (0, express_1.Router)();
    registerGuard(router, deps);
    registerPrinters(router, deps);
    registerSettings(router, deps);
    registerStatus(router, deps);
    registerHistory(router, deps);
    registerPrintPrep(router, deps);
    registerPrint(router, deps);
    return router;
}
//# sourceMappingURL=print-routes.js.map