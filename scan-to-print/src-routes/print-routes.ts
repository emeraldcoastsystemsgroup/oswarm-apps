
import { Router, type Request, type Response, type NextFunction } from 'express';
import fs from 'node:fs';
import { execFile as execFileCb } from 'node:child_process';
import { promisify } from 'node:util';
import { createChildLogger } from '@/shared/logger';
import { encryptField, isEncrypted } from '@/features/personal-data';
import { confirmationRequiredPayload, hasExplicitWriteConfirmation } from '@/shared/security/explicit-write-confirmation';
import { deletePrinter, insertPrinter, listPrinters, listSubmissions, updateJob, updatePrinterSettings, type JobRow, type QueryablePool, updatePrinterKey } from './job-store';
import { artifactPath, jobDir, requireUuid } from './data-dir';
import { BAMBU_KIND, type FetchLike, PRINTER_KINDS } from './engine/print/printer-adapters';
import { type BambuIo } from './printing/bambu-lan';
import { type SlicerEngineOptions, SlicerEngineError, isEngineGcodeConfigured, sliceToGcode, slicerRequest } from './printing/slicer-engine';
import { type ExecFileLike, type GcodeSliceSettings, defaultGcodeProfileForKind, parseGcodeSliceSettings, resolveSlicerBackend, sliceStl } from './engine/print/slicer';
import { sanitizeSolidName } from './engine/geometry/export-stl';
import {assertCalibrationOwner,calibrationAccess} from './calibration-editor';
import { type JobRequest, requireCurrentOutput, withCurrentJob } from './job-outputs';
import { randomBytes } from 'node:crypto';
import { type PrintOutcome, type PrintServiceDeps, type StartDecision, attachLiveStatus, evaluateStart, loadPrinter, printerState, recordAttempt, sendToBambu, sendToHttpPrinter, PrinterKeyUnreadable } from './print-service';
import { type PrinterDraft, parseHttpPrinter, parseSettingsChange, registerBambuPrinter } from './printer-registration';
import {
  type SliceBinding, buildPrintPrepPreview, checkPrintBindingMatch, gcodeMatchesBinding,
  parsePrintProfile, readJobPrintProfile, writeGcodeBinding,
} from './print-prep';

const logger = createChildLogger({ module: 'scan-to-print-print-routes' });
const execFile = promisify(execFileCb);

/** @description What the print router needs from its host. */
export interface PrintRouteDeps {
  context?: import('@/app/composition/app-context').AppContext;
  /** The GUC-stamped pool. */
  pool: QueryablePool;
  /** Root directory for job files. */
  dataRoot: string;
  /** Environment for the slicer configuration. */
  env: Record<string, string | undefined>;
  /** Caller resolution. */
  callerSub: (req: Request) => string | null;
  /** How to reach and verify the slicer engine (Bambu printers). */
  slicer: SlicerEngineOptions;
  /** Network client for printer hosts; injectable for specs. */
  fetchImpl?: FetchLike;
  /** Process runner for the slicer; injectable for specs. */
  execFile?: ExecFileLike;
  /** Socket seam for Bambu printers; injectable for specs. */
  bambuIo?: BambuIo;
}

/** @description Request-local state. */
interface PrintRequest extends Request { scanSub?: string }

/**
 * @description The shared print-service dependencies of this router.
 * @param deps - Router dependencies.
 * @returns What print-service.ts needs (pool, network client, slicer engine, printer sockets).
 */
export function serviceDepsOf(deps: PrintRouteDeps): PrintServiceDeps {
  return { pool: deps.pool, fetchImpl: deps.fetchImpl ?? ((url, init) => fetch(url, init)), slicer: deps.slicer, bambuIo: deps.bambuIo };
}

/** @description Slice one STL into G-code via the package slicer engine (`slice_gcode`) and persist it at `gcode`. */
async function sliceWithEngine(
  deps: PrintRouteDeps,
  stl: string,
  gcode: string,
  printerKind: string,
  title: string,
  sliceSettings: GcodeSliceSettings,
): Promise<{ ok: true; path: string } | { ok: false; status: number; body: Record<string, unknown> }> {
  let completed = false;
  try {
    const settings: GcodeSliceSettings = { profile: defaultGcodeProfileForKind(printerKind), ...sliceSettings };
    const sliced = await sliceToGcode(deps.slicer, new Uint8Array(fs.readFileSync(stl)), sanitizeSolidName(title, 'part'), settings);
    fs.writeFileSync(gcode, sliced.bytes);
    completed = true;
    return { ok: true, path: gcode };
  } catch (error) {
    if (error instanceof SlicerEngineError) {
      const status = error.code === 'unavailable' || error.code === 'busy' ? 503 : error.code === 'refused' ? 422 : 502;
      const errCode = error.code === 'unavailable' || error.code === 'busy' ? 'slicer_unavailable' : error.code === 'refused' ? 'slicer_refused' : 'slicer_failed';
      return { ok: false, status, body: { error: errCode, message: error.reason ?? error.message, ...(error.code === 'unavailable' ? { installHint: deps.slicer.installHint } : {}) } };
    }
    throw error;
  } finally { if (!completed) fs.rmSync(gcode, { force: true }); }
}

/** @description Ensure the requested file exists, slicing STL → G-code on demand via command or engine (HTTP hosts). */
async function resolvePrintFile(
  deps: PrintRouteDeps,
  dir: string,
  fileKind: 'stl' | 'gcode',
  printerKind: string,
  title: string,
  sliceSettings: GcodeSliceSettings,
  binding?: SliceBinding,
): Promise<{ ok: true; path: string } | { ok: false; status: number; body: Record<string, unknown> }> {
  const stl = artifactPath(dir, 'stl');
  if (!fs.existsSync(stl)) return { ok: false, status: 409, body: { error: 'not_reconstructed', message: 'Reconstruct the object before printing.' } };
  if (fileKind === 'stl') return { ok: true, path: stl };
  const gcode = artifactPath(dir, 'gcode');
  const hasCustom = Object.keys(sliceSettings).length > 0;
  const freshGcode = binding ? gcodeMatchesBinding(dir, binding.sliceBindingTag).matchesCurrent : fs.existsSync(gcode);
  if (!hasCustom && freshGcode) return { ok: true, path: gcode };
  const resolved = resolveSlicerBackend(deps.env, isEngineGcodeConfigured(deps.slicer, deps.env));
  if (resolved.backend === 'none') {
    return { ok: false, status: 409, body: { error: 'needs_gcode', message: 'No slicer is configured on this swarm (SCAN_TO_PRINT_SLICER_CMD or slicer engine). Download the STL and slice it, or send the STL to an OctoPrint host that slices.' } };
  }
  if (resolved.backend === 'engine') {
    const out = await sliceWithEngine(deps, stl, gcode, printerKind, title, sliceSettings);
    if (out.ok && binding) writeGcodeBinding(dir, { ...binding, slicedAt: new Date().toISOString(), backend: 'engine', bytes: fs.statSync(gcode).size });
    return out;
  }
  let completed = false;
  try {
    const result = await sliceStl(resolved.command as NonNullable<typeof resolved.command>, stl, gcode, deps.execFile ?? ((f, a, o) => execFile(f, a, o)), (p) => fs.existsSync(p));
    if (!result.ok) return { ok: false, status: 502, body: { error: 'slicer_failed', message: result.error, stderr: result.stderr } };
    completed = true;
    if (binding) writeGcodeBinding(dir, { ...binding, slicedAt: new Date().toISOString(), backend: 'command', bytes: fs.statSync(gcode).size });
  } finally { if (!completed) fs.rmSync(gcode, { force: true }); }
  return { ok: true, path: gcode };
}

/** @description Register guard routes with their existing caller and confirmation contracts. */
function registerGuard(router: Router, deps: PrintRouteDeps): void {
  router.use((req: PrintRequest, res: Response, next: NextFunction) => {
    const sub = deps.callerSub(req);
    if (!sub) { res.status(401).json({ error: 'unauthenticated' }); return; }
    req.scanSub = sub;
    next();
  });
}

/** @description Encrypt a draft's secret and store the printer. */
async function storeDraft(deps: PrintRouteDeps, sub: string, draft: PrinterDraft) {
  const { secret, ...printer } = draft;
  const apiKeyCiphertext = await encryptField(sub, secret);
  if (!apiKeyCiphertext || !isEncrypted(apiKeyCiphertext)) throw new Error('Printer key encryption failed closed');
  return insertPrinter(deps.pool, sub, { ...printer, apiKeyCiphertext });
}

/** @description Register printers routes with their existing caller and confirmation contracts. */
function registerPrinters(router: Router, deps: PrintRouteDeps): void {
  router.get('/printers', async (req: PrintRequest, res: Response) => {
    try {
      const slicer = resolveSlicerBackend(deps.env, isEngineGcodeConfigured(deps.slicer, deps.env));
      res.json({ printers: await listPrinters(deps.pool, req.scanSub as string), kinds: PRINTER_KINDS, slicerConfigured: slicer.configured, slicerBackend: slicer.backend });
    } catch (error) { logger.error({ err: error }, 'List printers failed'); res.status(500).json({ error: 'list_failed' }); }
  });

  router.post('/printers', async (req: PrintRequest, res: Response) => {
    const sub = req.scanSub as string;
    const body = (req.body ?? {}) as Record<string, unknown>;
    try {
      const draft = body.kind === BAMBU_KIND ? await registerBambuPrinter(body, deps.bambuIo) : parseHttpPrinter(body);
      res.status(201).json({ printer: await storeDraft(deps, sub, draft) });
    } catch (error) {
      if (error instanceof RangeError) { res.status(400).json({ error: 'invalid_printer', message: error.message }); return; }
      logger.error({ err: error }, 'Create printer failed'); res.status(500).json({ error: 'create_failed' });
    }
  });

  router.delete('/printers/:printerId', async (req: PrintRequest, res: Response) => {
    try {
      const removed = await deletePrinter(deps.pool, req.scanSub as string, requireUuid(req.params.printerId));
      if (!removed) { res.status(404).json({ error: 'printer_not_found' }); return; }
      res.json({ deleted: true });
    } catch (error) {
      if (error instanceof RangeError) { res.status(400).json({ error: 'invalid_printer_id' }); return; }
      logger.error({ err: error }, 'Delete printer failed'); res.status(500).json({ error: 'delete_failed' });
    }
  });
}

/** @description Register the owner-only settings route (slice profile, auto-start). */
function registerSettings(router: Router, deps: PrintRouteDeps): void {
  router.patch('/printers/:printerId', async (req: PrintRequest, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    try {
      const printerId = requireUuid(req.params.printerId);
      if (body.accessCode !== undefined) {
        const code = typeof body.accessCode === 'string' ? body.accessCode.trim() : '';
        if (!code || code.length > 64) throw new RangeError('accessCode is the code on the printer\'s screen');
        const ciphertext = await encryptField(req.scanSub as string, code);
        if (!ciphertext || !isEncrypted(ciphertext)) throw new Error('Printer key encryption failed closed');
        const replaced = await updatePrinterKey(deps.pool, req.scanSub as string, printerId, ciphertext);
        if (!replaced) { res.status(404).json({ error: 'printer_not_found' }); return; }
        logger.info({ printerId }, 'Printer access code replaced');
        res.json({ printer: replaced }); return;
      }
      const change = parseSettingsChange(body);
      if (change.needsConfirm) { res.status(428).json(confirmationRequiredPayload('scan-to-print.auto-start', 'Letting jobs sent by agents and apps start this printer without a click')); return; }
      const printer = await updatePrinterSettings(deps.pool, req.scanSub as string, printerId, { autoStart: change.autoStart, sliceProfile: change.sliceProfile });
      if (!printer) { res.status(404).json({ error: 'printer_not_found' }); return; }
      logger.info({ printerId, autoStart: printer.auto_start }, 'Printer settings changed');
      res.json({ printer });
    } catch (error) {
      if (error instanceof RangeError) { res.status(400).json({ error: 'invalid_settings', message: error.message }); return; }
      logger.error({ err: error }, 'Printer settings failed'); res.status(500).json({ error: 'settings_failed' });
    }
  });

  router.get('/printers/profiles', async (_req: PrintRequest, res: Response) => {
    try {
      res.json({ engine: { address: `${deps.slicer.host}:${deps.slicer.port}`, ready: true }, ...(await slicerRequest({ ...deps.slicer, timeoutMs: 20_000 }, 'profiles', {}) as Record<string, unknown>) });
    } catch (error) {
      if (error instanceof SlicerEngineError && error.code === 'busy') { res.json({ engine: { address: `${deps.slicer.host}:${deps.slicer.port}`, ready: true, busy: true }, printers: [], plates: [], reason: error.reason ?? error.message }); return; }
      if (error instanceof SlicerEngineError) { res.json({ engine: { address: `${deps.slicer.host}:${deps.slicer.port}`, ready: false }, printers: [], plates: [], reason: error.reason ?? error.message, installHint: deps.slicer.installHint }); return; }
      logger.error({ err: error }, 'Slicer profiles failed'); res.status(500).json({ error: 'profiles_failed' });
    }
  });
}

/** @description Register status routes with their existing caller and confirmation contracts. */
function registerStatus(router: Router, deps: PrintRouteDeps): void {
  const readStatus = async (req: PrintRequest, res: Response) => {
    try {
      const loaded = await loadPrinter(deps.pool, req.scanSub as string, requireUuid(req.params.printerId));
      if (!loaded) { res.status(404).json({ error: 'printer_not_found' }); return; }
      const status = await printerState(serviceDepsOf(deps), loaded);
      res.status(status.ok ? 200 : 502).json({ printer: loaded.row, status });
    } catch (error) {
      if (error instanceof RangeError) { res.status(400).json({ error: 'invalid_printer_id', message: error.message }); return; }
      if (error instanceof PrinterKeyUnreadable) { res.status(409).json({ error: 'printer_key_unreadable', message: error.message }); return; }
      logger.error({ err: error }, 'Printer status failed'); res.status(500).json({ error: 'status_failed' });
    }
  };
  router.get('/printers/:printerId/status', readStatus);
  router.post('/printers/:printerId/status', readStatus);
}

/** @description Register history routes with their existing caller and confirmation contracts. */
function registerHistory(router: Router, deps: PrintRouteDeps): void {
  router.get('/jobs/:jobId/submissions', async (req: PrintRequest, res: Response) => {
    try {
      const sub = req.scanSub as string;
      const jobId = requireUuid(req.params.jobId);
      const rows = await listSubmissions(deps.pool, sub, jobId);
      res.json({ submissions: await attachLiveStatus(serviceDepsOf(deps), sub, rows) });
    } catch (error) {
      if (error instanceof RangeError) { res.status(400).json({ error: 'invalid_job_id' }); return; }
      logger.error({ err: error }, 'List submissions failed'); res.status(500).json({ error: 'list_failed' });
    }
  });
}

/** @description An HTTP host's outcome for a job's STL or (sliced) G-code. */
async function httpJobOutcome(deps: PrintRouteDeps, sub: string, job: JobRow, printer: NonNullable<Awaited<ReturnType<typeof loadPrinter>>>, body: Record<string, unknown>, start: StartDecision, binding: SliceBinding): Promise<{ outcome: PrintOutcome; fileKind: string } | { status: number; body: Record<string, unknown> }> {
  const fileKind = body.fileKind === 'stl' ? 'stl' : 'gcode';
  const sliceSettings = parseGcodeSliceSettings(body.sliceSettings !== undefined ? body.sliceSettings : body);
  const resolved = await resolvePrintFile(deps, jobDir(deps.dataRoot, sub, job.job_id), fileKind, printer.row.kind, job.title, sliceSettings, binding);
  if (!resolved.ok) return { status: resolved.status, body: resolved.body };
  const fileName = `${sanitizeSolidName(job.title, 'part')}-${job.job_id.slice(0, 8)}.${fileKind}`;
  // An HTTP host is told to start in the upload itself, so the decision is taken here, after slicing.
  const decision = await evaluateStart(start);
  const outcome = await sendToHttpPrinter(serviceDepsOf(deps), printer, { fileName, bytes: new Uint8Array(fs.readFileSync(resolved.path)) }, decision.go);
  if (outcome.uploaded && decision.error) {
    outcome.notStartedReason = `whether to start could not be read (${decision.error}); nothing was started`;
    outcome.message = `Uploaded, not started: ${outcome.notStartedReason}`;
  } else if (outcome.uploaded && !decision.go && typeof start === 'function') {
    outcome.message = 'Uploaded. Auto-start is off for this printer, so it waits on the printer for someone to start it.';
  }
  if (outcome.status === 409) return { status: 409, body: { error: 'unsupported_file', message: outcome.message } };
  return { outcome, fileKind };
}

/** @description A Bambu printer's outcome for a job's STL, sliced for that printer. */
async function bambuJobOutcome(deps: PrintRouteDeps, sub: string, job: JobRow, printer: NonNullable<Awaited<ReturnType<typeof loadPrinter>>>, start: StartDecision, requestedBy: 'person' | 'service'): Promise<{ outcome: PrintOutcome; fileKind: string } | { status: number; body: Record<string, unknown> }> {
  const stl = artifactPath(jobDir(deps.dataRoot, sub, job.job_id), 'stl');
  if (!fs.existsSync(stl)) return { status: 409, body: { error: 'not_reconstructed', message: 'Reconstruct the object before printing.' } };
  // Unique per attempt: a re-print must never overwrite the file a printer is printing from.
  const name = `${sanitizeSolidName(job.title, 'part').slice(0, 48)}-${job.job_id.slice(0, 8)}-${randomBytes(6).toString('hex')}`;
  return { outcome: await sendToBambu(serviceDepsOf(deps), printer, { kind: 'stl', bytes: new Uint8Array(fs.readFileSync(stl)), name }, start, requestedBy), fileKind: 'gcode.3mf' };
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
export async function printJob(deps: PrintRouteDeps, sub: string, job: JobRow, body: Record<string, unknown>, start: StartDecision, requestedBy: 'person' | 'service'): Promise<{ status: number; body: Record<string, unknown> }> {
  if(deps.context)await assertCalibrationOwner(deps.context,job.job_id,await calibrationAccess(deps.context,'print.send'));
  const activeProfile = readJobPrintProfile(job);
  const bindingCheck = checkPrintBindingMatch(job, activeProfile, body);
  if (!bindingCheck.ok) return { status: bindingCheck.status, body: bindingCheck.body };
  const printer = await loadPrinter(deps.pool, sub, requireUuid(body.printerId));
  if (!printer) return { status: 404, body: { error: 'printer_not_found' } };
  const result = printer.row.kind === BAMBU_KIND
    ? await bambuJobOutcome(deps, sub, job, printer, start, requestedBy)
    : await httpJobOutcome(deps, sub, job, printer, body, start, bindingCheck.binding);
  if (!('outcome' in result)) return result;
  const { outcome } = result;
  const submission = await recordAttempt(deps.pool, sub, { jobId: job.job_id, sourceName: null, printer, fileKind: result.fileKind, outcome, requestedBy });
  const failed = outcome.status >= 400 ? { error: 'print_not_sent', message: outcome.message, ...(outcome.installHint ? { installHint: outcome.installHint } : {}) } : {};
  const binding = { ...bindingCheck.binding, material: activeProfile.material, confirmedAt: new Date().toISOString() };
  return { status: outcome.status, body: { ...failed, submission, binding, outcome: { ok: outcome.uploaded, uploaded: outcome.uploaded, started: outcome.started, fileName: outcome.fileName, message: outcome.message, estimate: outcome.estimate, sliceProfile: outcome.sliceProfile, installHint: outcome.installHint } } };
}

/** @description Register CAD-08 print preparation preview and profile persistence routes. */
function registerPrintPrep(router: Router, deps: PrintRouteDeps): void {
  const slicerStatus = () => {
    const resolved = resolveSlicerBackend(deps.env, isEngineGcodeConfigured(deps.slicer, deps.env));
    return { configured: resolved.backend !== 'none', backend: resolved.backend };
  };
  router.get('/jobs/:jobId/print-prep', withCurrentJob(deps, (req: JobRequest, res: Response) => {
    const job = req.scanJob as JobRow;
    res.setHeader('Cache-Control', 'private, no-store');
    res.json(buildPrintPrepPreview(job, jobDir(deps.dataRoot, req.scanSub as string, job.job_id), slicerStatus()));
  }, 'read'));
  router.put('/jobs/:jobId/print-prep', withCurrentJob(deps, async (req: JobRequest, res: Response) => {
    const job = req.scanJob as JobRow;
    const sub = req.scanSub as string;
    try {
      const profile = parsePrintProfile(req.body);
      const nextSettings = { ...(job.settings ?? {}), printProfile: profile };
      const updated = (await updateJob(deps.pool, sub, job.job_id, { settings: nextSettings })) ?? { ...job, settings: nextSettings };
      res.setHeader('Cache-Control', 'private, no-store');
      res.json(buildPrintPrepPreview(updated, jobDir(deps.dataRoot, sub, job.job_id), slicerStatus()));
    } catch (error) {
      if (error instanceof RangeError) { res.status(400).json({ error: 'invalid_print_profile', message: error.message }); return; }
      logger.error({ err: error, jobId: job.job_id }, 'Save print prep profile failed');
      res.status(500).json({ error: 'print_prep_save_failed' });
    }
  }, 'write'));
}

/** @description Register print routes with their existing caller and confirmation contracts. */
function registerPrint(router: Router, deps: PrintRouteDeps): void {
  router.post('/jobs/:jobId/print', withCurrentJob(deps, async (req: JobRequest, res: Response) => {
    const sub = req.scanSub as string;
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (!hasExplicitWriteConfirmation(body)) { res.status(428).json(confirmationRequiredPayload('scan-to-print.print', 'Sending a job to a printer')); return; }
    const job = req.scanJob as JobRow;
    try {
      if (!requireCurrentOutput(job, res, true)) return;
      const result = await printJob(deps, sub, job, body, body.startPrint === true, 'person');
      res.status(result.status).json(result.body);
    } catch (error) {
      if (error instanceof RangeError) { res.status(400).json({ error: 'invalid_request', message: error.message }); return; }
      if (error instanceof PrinterKeyUnreadable) { res.status(409).json({ error: 'printer_key_unreadable', message: error.message }); return; }
      logger.error({ err: error, jobId: job?.job_id }, 'Print submission failed'); res.status(500).json({ error: 'print_failed' });
    }
  },'write','print.send'));
}

/**
 * @description Compose printer management, owner settings and guarded current-model submission.
 * @param deps - Router dependencies.
 * @returns The router mounted under /api/scan-to-print (OIDC only).
 */
export function createPrintRoutes(deps: PrintRouteDeps): Router {
  const router = Router();
  registerGuard(router, deps);
  registerPrinters(router, deps);
  registerSettings(router, deps);
  registerStatus(router, deps);
  registerHistory(router, deps);
  registerPrintPrep(router, deps);
  registerPrint(router, deps);
  return router;
}
