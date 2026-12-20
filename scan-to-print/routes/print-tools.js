"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PRINT_TOOL_SPECS = exports.PrintToolError = void 0;
exports.readPrintToolInput = readPrintToolInput;
exports.createPrintToolHandlers = createPrintToolHandlers;
exports.registerPrintTools = registerPrintTools;
const logger_1 = require("@/shared/logger");
const data_dir_1 = require("./data-dir");
const calibration_editor_1 = require("./calibration-editor");
const job_outputs_1 = require("./job-outputs");
const job_store_1 = require("./job-store");
const print_routes_1 = require("./print-routes");
const print_service_1 = require("./print-service");
const service_routes_1 = require("./service-routes");
const logger = (0, logger_1.createChildLogger)({ module: 'scan-to-print-tools' });
const BASE64_RE = /^[A-Za-z0-9+/]*={0,2}$/;
/** @description A refused tool call: a stable code, an HTTP-like status and a sentence for the agent. */
class PrintToolError extends Error {
    code;
    status;
    constructor(code, status, message) {
        super(`${code}: ${message}`);
        this.code = code;
        this.status = status;
        this.name = 'PrintToolError';
    }
}
exports.PrintToolError = PrintToolError;
/**
 * @description Close a tool input: an object (or nothing) with only the named string fields.
 * @param spec - The tool.
 * @param input - What the agent sent.
 * @returns The fields, as strings.
 * @throws PrintToolError for anything else.
 */
function readPrintToolInput(spec, input) {
    const value = input === undefined || input === null ? {} : input;
    if (typeof value !== 'object' || Array.isArray(value))
        throw new PrintToolError('invalid_tool_input', 400, `${spec.name} takes an object`);
    const fields = value;
    const unknown = Object.keys(fields).filter((key) => !spec.allowed.includes(key));
    if (unknown.length)
        throw new PrintToolError('invalid_tool_input', 400, `${spec.name} does not take ${unknown.join(', ')}`);
    const out = {};
    for (const key of spec.allowed) {
        const v = fields[key];
        if (v === undefined || v === null || v === '') {
            if (spec.required.includes(key))
                throw new PrintToolError('invalid_tool_input', 400, `${spec.name} needs ${key}`);
            continue;
        }
        if (typeof v !== 'string')
            throw new PrintToolError('invalid_tool_input', 400, `${key} must be a string`);
        out[key] = v;
    }
    return out;
}
/** @description The person's printers, without addresses or secrets. */
async function printers(deps, sub) {
    const rows = await (0, job_store_1.listPrinters)(deps.pool, sub);
    return { printers: rows.map((p) => ({ printerId: p.printer_id, label: p.label, kind: p.kind, model: p.device_model, autoStart: p.auto_start, sliceProfile: p.slice_profile })) };
}
/** @description The person's scan jobs, with whether each current model is printable. */
async function jobs(deps, sub) {
    const rows = await (0, job_store_1.listJobs)(deps.pool, sub);
    return { jobs: rows.map((j) => ({ jobId: j.job_id, title: j.title, state: j.state, source: j.source_kind, printable: j.state === 'reconstructed' && j.report?.printable === true, updatedAt: j.updated_at })) };
}
/** @description One printer's live state, read from the printer. */
async function status(deps, sub, input) {
    const printer = await (0, print_service_1.loadPrinter)(deps.pool, sub, (0, data_dir_1.requireUuid)(input.printerId));
    if (!printer)
        throw new PrintToolError('printer_not_found', 404, 'no printer with that id belongs to this person');
    const state = await (0, print_service_1.printerState)((0, print_routes_1.serviceDepsOf)(deps), printer);
    return { ok: state.ok, printer: { printerId: printer.row.printer_id, label: printer.row.label, kind: printer.row.kind, autoStart: printer.row.auto_start }, status: state };
}
/** @description Print one scan job's current model, holding the job's write lock for the whole attempt. */
async function printScanJob(deps, sub, input) {
    const jobId = (0, data_dir_1.requireUuid)(input.jobId);
    const claim = (0, job_outputs_1.claimJobOperation)(deps, sub, jobId, 'write');
    if (!('release' in claim))
        return { ok: false, status: claim.status, ...claim.body };
    try {
        const job = await (0, job_store_1.getJob)(deps.pool, sub, jobId);
        if (!job)
            return { ok: false, status: 404, error: 'job_not_found' };
        if (deps.context)
            await (0, calibration_editor_1.assertCalibrationOwner)(deps.context, jobId, await (0, calibration_editor_1.calibrationAccess)(deps.context, 'print.send'));
        const refusal = (0, job_outputs_1.currentOutputRefusal)(job, true);
        if (refusal)
            return { ok: false, status: refusal.status, ...refusal.body };
        const chosen = await (0, service_routes_1.choosePrinter)(deps, sub, input.printerId);
        if (!('printerId' in chosen))
            return { ok: false, status: chosen.status, ...chosen.body };
        const printer = await (0, print_service_1.loadPrinter)(deps.pool, sub, chosen.printerId);
        if (!printer)
            return { ok: false, status: 404, error: 'printer_not_found' };
        const result = await (0, print_routes_1.printJob)(deps, sub, job, { printerId: chosen.printerId, fileKind: 'gcode' }, (0, service_routes_1.autoStartNow)(deps, sub, chosen.printerId), 'service');
        const autoStart = await (0, service_routes_1.autoStartForReply)(deps, sub, chosen.printerId);
        return { ...result.body, ok: result.status < 400, status: result.status, printer: { printerId: printer.row.printer_id, label: printer.row.label, kind: printer.row.kind, autoStart } };
    }
    finally {
        claim.release();
    }
}
/** @description Decode and bound a base64-encoded posted model payload. */
function decodeModelBase64(raw) {
    const clean = raw.replace(/\s+/g, '');
    if (!clean || clean.length % 4 !== 0 || !BASE64_RE.test(clean)) {
        throw new PrintToolError('invalid_tool_input', 400, 'modelBase64 must be valid non-empty base64');
    }
    const estimated = Math.floor((clean.length * 3) / 4);
    if (estimated > service_routes_1.SERVICE_MODEL_MAX_BYTES) {
        throw new PrintToolError('model_too_large', 413, `posted model exceeds ${service_routes_1.SERVICE_MODEL_MAX_BYTES} bytes`);
    }
    const buf = Buffer.from(clean, 'base64');
    if (!buf.length)
        throw new PrintToolError('invalid_tool_input', 400, 'modelBase64 decoded to zero bytes');
    if (buf.length > service_routes_1.SERVICE_MODEL_MAX_BYTES) {
        throw new PrintToolError('model_too_large', 413, `posted model exceeds ${service_routes_1.SERVICE_MODEL_MAX_BYTES} bytes`);
    }
    return new Uint8Array(buf);
}
/** @description Lazily load the kernel artifact-exchange relay only when `artifactRef` is used. */
function defaultRedeemArtifact() {
    try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const mod = require('@/shared/artifact-exchange');
        return typeof mod.redeemArtifactViaRelay === 'function' ? mod.redeemArtifactViaRelay : undefined;
    }
    catch {
        return undefined;
    }
}
/** @description Redeem a caller-owned ADR-139 artifact handle into a validated {@link PrintModel}. */
async function resolveArtifactModel(deps, sub, ref, explicitName) {
    const redeem = deps.redeemArtifact ?? defaultRedeemArtifact();
    if (!redeem)
        return { ok: false, reply: { ok: false, status: 503, error: 'artifact_exchange_unavailable', message: 'Artifact exchange is not available in this runtime.' } };
    const rawPort = deps.relayPort ?? Number(deps.env?.PORT || process.env.PORT || 0);
    const port = Number.isFinite(rawPort) && rawPort > 0 ? rawPort : undefined;
    const redeemed = await redeem({ port, callerSub: sub, ref, maxBytes: service_routes_1.SERVICE_MODEL_MAX_BYTES });
    if (!redeemed.ok) {
        return { ok: false, reply: { ok: false, status: redeemed.status, error: redeemed.error || 'artifact_redeem_failed', message: `Could not redeem artifact reference (${redeemed.error || redeemed.status}).` } };
    }
    let name = (explicitName || redeemed.name || 'model').trim();
    if (!/\.(gcode\.3mf|stl|gcode|gco|g|bgcode)$/i.test(name) && /^model\/stl\b/i.test(redeemed.type || ''))
        name = `${name}.stl`;
    const model = (0, service_routes_1.modelFromBytes)(new Uint8Array(redeemed.buffer), name);
    if (!model)
        return { ok: false, reply: { ok: false, status: 415, error: 'unsupported_model', message: 'The print service takes .stl, .gcode.3mf or .gcode.' } };
    return { ok: true, model, sourceName: name };
}
/** @description Send a resolved posted or redeemed model to the caller's chosen printer. */
async function printExternalModel(deps, sub, model, sourceName, printerId) {
    const chosen = await (0, service_routes_1.choosePrinter)(deps, sub, printerId);
    if (!('printerId' in chosen))
        return { ok: false, status: chosen.status, ...chosen.body };
    const printer = await (0, print_service_1.loadPrinter)(deps.pool, sub, chosen.printerId);
    if (!printer)
        return { ok: false, status: 404, error: 'printer_not_found' };
    try {
        return await (0, service_routes_1.printPostedModel)(deps, sub, printer, model, sourceName);
    }
    catch (error) {
        if (error instanceof Error && error.name === 'PrinterKeyUnreadable') {
            return { ok: false, status: 409, error: 'printer_key_unreadable', message: error.message };
        }
        throw error;
    }
}
/** @description Print a scan job (`jobId`), a posted model (`modelBase64` + `modelName`), or an artifact handle (`artifactRef`). */
async function print(deps, sub, input) {
    const sources = [input.jobId, input.modelBase64, input.artifactRef].filter(Boolean).length;
    if (sources === 0)
        throw new PrintToolError('invalid_tool_input', 400, 'print-to-3d-printer needs jobId, modelBase64 (with modelName), or artifactRef');
    if (sources > 1)
        throw new PrintToolError('invalid_tool_input', 400, 'print-to-3d-printer takes only one of jobId, modelBase64, or artifactRef');
    if (input.jobId)
        return printScanJob(deps, sub, input);
    if (input.modelBase64) {
        if (!input.modelName)
            throw new PrintToolError('invalid_tool_input', 400, 'print-to-3d-printer needs modelName when modelBase64 is provided');
        const bytes = decodeModelBase64(input.modelBase64);
        const model = (0, service_routes_1.modelFromBytes)(bytes, input.modelName);
        if (!model)
            return { ok: false, status: 415, error: 'unsupported_model', message: 'The print service takes .stl, .gcode.3mf or .gcode.' };
        return printExternalModel(deps, sub, model, input.modelName, input.printerId);
    }
    const resolved = await resolveArtifactModel(deps, sub, input.artifactRef, input.modelName);
    if (!resolved.ok)
        return resolved.reply;
    return printExternalModel(deps, sub, resolved.model, resolved.sourceName, input.printerId);
}
/** @description The five package tools, in manifest order. */
exports.PRINT_TOOL_SPECS = [
    { name: 'scan-to-print-capabilities', allowed: [], required: [], run: async (deps) => deps.capabilities() },
    { name: 'print-service-jobs', allowed: [], required: [], run: (deps, sub) => jobs(deps, sub) },
    { name: 'print-service-printers', allowed: [], required: [], run: (deps, sub) => printers(deps, sub) },
    { name: 'print-service-printer-status', allowed: ['printerId'], required: ['printerId'], run: status },
    { name: 'print-to-3d-printer', allowed: ['jobId', 'modelBase64', 'modelName', 'artifactRef', 'printerId'], required: [], run: print },
];
/** @description Run one tool for the current actor; refuse before any query when there is none. */
async function runTool(spec, deps, currentActor, input) {
    const actor = currentActor();
    if (!actor || actor.isActive !== true || !actor.sub || !actor.issuer) {
        logger.warn({ tool: spec.name }, 'Scan to Print tool refused: no verified signed-in owner');
        throw new PrintToolError('signed_in_owner_required', 401, `${spec.name} runs only for a verified, active, signed-in person`);
    }
    const started = Date.now();
    try {
        const args = readPrintToolInput(spec, input);
        logger.info({ tool: spec.name, jobId: args.jobId ?? null, printerId: args.printerId ?? null }, 'Scan to Print tool started');
        const reply = await spec.run(deps, actor.sub, args);
        logger.info({ tool: spec.name, durationMs: Date.now() - started, ok: reply.ok ?? true, status: reply.status ?? 200 }, 'Scan to Print tool finished');
        return reply;
    }
    catch (error) {
        if (error && error.code === 'personal_data_reentry_required') {
            logger.warn({ tool: spec.name, durationMs: Date.now() - started }, 'Scan to Print tool: saved credential needs re-entry');
            return { ok: false, status: 409, error: 'credential_reentry_required', message: "This printer's saved access code was sealed by the earlier platform and cannot be opened here. Re-enter it for this printer on the Scan to Print screen; nothing is wrong with the person's permissions." };
        }
        const failure = error instanceof PrintToolError ? error
            : error instanceof RangeError ? new PrintToolError('invalid_tool_input', 400, error.message)
                : new PrintToolError('tool_failed', 500, `${spec.name} failed`);
        if (failure.status >= 500)
            logger.error({ err: error, tool: spec.name, durationMs: Date.now() - started }, 'Scan to Print tool failed');
        else
            logger.warn({ tool: spec.name, durationMs: Date.now() - started, error: failure.code }, 'Scan to Print tool refused');
        throw failure;
    }
}
/**
 * @description Build the tool handlers. The actor is read from `currentActor` on every call and is never
 * taken from the input; the owner key is `actor.sub`, the same value the routes use.
 * @param deps - Print dependencies and the capabilities reader.
 * @param currentActor - The kernel's current application actor.
 * @returns Tool name → handler, in manifest order.
 */
function createPrintToolHandlers(deps, currentActor) {
    return new Map(exports.PRINT_TOOL_SPECS.map((spec) => [spec.name, (input) => runTool(spec, deps, currentActor, input)]));
}
/**
 * @description Register every tool on the kernel's activation-scoped package-tool port. Only the route
 * entry factory calls this (the kernel refuses a duplicate name); a context without the port — an
 * isolated route test — registers nothing. In production a missing handler fails the activation.
 * @param ctx - Package context from the route mounter (`tools`, `authorization`).
 * @param deps - What the handlers need.
 * @returns Nothing.
 */
function registerPrintTools(ctx, deps) {
    const port = ctx.tools;
    if (!port)
        return;
    const handlers = createPrintToolHandlers(deps, () => ctx.authorization?.currentActor());
    for (const [name, handler] of handlers)
        port.register(name, handler);
    logger.info({ tools: handlers.size }, 'Registered the Scan to Print package tools');
}
//# sourceMappingURL=print-tools.js.map