/**
 * Express route handlers for Little Monsters Read to Me tapes, Study Lens, bookmarks, and email watches.
 *
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                     | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1   | maintainer@emeraldcoastsystemsgroup.com    | Mount Read to Me UI assets, PDF/camera/artifact ingestion, incremental TTS chunk synthesis, sharp+ffmpeg MP4 generation with range streaming, bookmarks, and email watch sync endpoints.
 */

import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { promisify } from 'node:util';
import { Router, type Request, type RequestHandler, type Response } from 'express';
import type { AppContext } from '@/app/composition/app-context';
import { createChildLogger } from '@/shared/logger';
import {
  EducationAccessError,
  resolveAuthedStudent,
  type AuthedStudent,
} from './education-access';
import {
  buildTapeMp4Incremental,
  resolveContainedPath,
  resolveKernelVoice,
  resolveLastingRoot,
  synthesizeTapeChunks,
  tapeRelativeDir,
} from './education-read-to-me-media';
import {
  extractPdfPages,
  parseTextToPages,
  renderPdfPagePreviews,
  segmentPagesToTranscript,
} from './education-read-to-me-parser';
import {
  claimWatchHit,
  createBookmark,
  createTapeRecord,
  deleteBookmark,
  deleteTapeForStudent,
  deleteWatchForStudent,
  getTapeForStudent,
  listTapesForStudent,
  listWatchesForStudent,
  normalizeWatchId,
  stripInternalTape,
  updateTapeMediaState,
  upsertWatchForStudent,
  type PagePreviewMeta,
} from './education-read-to-me-store';

const execFileAsync = promisify(execFile);
const logger = createChildLogger({ module: 'education-read-to-me-routes' });
const CLASS_TUTOR_AGENT_ID = 'ed000000-0000-0000-0000-000000000007';
const MAX_PDF_BYTES = 10 * 1024 * 1024;
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const ALLOWED_IMAGE_MIME = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);

let cachedBotClient: any = null;

function botClient(): any {
  if (!cachedBotClient) {
    const { BotNodeClient, createRegistryEndpointResolver } = require('@/features/agent-management');
    cachedBotClient = new BotNodeClient(createRegistryEndpointResolver());
  }
  return cachedBotClient;
}

function sendErr(res: Response, err: unknown, fallback: string): void {
  if (err instanceof EducationAccessError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  logger.error({ err }, fallback);
  res.status(503).json({ error: fallback });
}

function actorSub(req: Request, actor: AuthedStudent): string {
  return String(req.oidc?.user?.sub || actor.studentId);
}

function servePackageTool(toolsDir: string, filename: string, contentType?: string): RequestHandler {
  return (_req, res) => {
    if (contentType) res.setHeader('Content-Type', contentType);
    res.sendFile(path.join(toolsDir, filename), (err) => {
      if (err) res.status(404).send('Asset not found');
    });
  };
}

/** Parse and stream one HTTP `Range` request against a validated local media file. */
function serveByteRange(res: Response, abs: string, size: number, range: string): void {
  const m = /^bytes=(\d*)-(\d*)$/.exec(range);
  if (!m) {
    res.setHeader('Content-Length', String(size));
    res.status(200);
    fs.createReadStream(abs).pipe(res as any);
    return;
  }
  const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
  const end = m[1] && m[2] ? Math.min(size - 1, Number(m[2])) : size - 1;
  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= size) {
    res.setHeader('Content-Range', `bytes */${size}`);
    res.status(416).end();
    return;
  }
  res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`);
  res.setHeader('Content-Length', String(end - start + 1));
  res.status(206);
  fs.createReadStream(abs, { start, end }).pipe(res as any);
}

/** Stream a lasting file using kernel `res.lastingFile` when present, else clean HTTP byte ranges. */
function streamContainedFile(
  res: Response,
  req: Request,
  dataDir: string,
  relpath: string,
  contentType: string,
  filename: string,
  inline: boolean,
): void {
  const abs = resolveContainedPath(dataDir, relpath);
  if (!abs || !fs.existsSync(abs)) {
    res.status(404).json({ error: 'Media file not found' });
    return;
  }
  res.setHeader('Content-Type', contentType);
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (typeof res.lastingFile === 'function') {
    res.lastingFile(relpath, { filename, inline });
    return;
  }
  const stat = fs.statSync(abs);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename="${filename.replace(/["\\/]/g, '')}"`);
  if (req.method === 'HEAD') {
    res.setHeader('Content-Length', String(stat.size));
    res.status(200).end();
    return;
  }
  serveByteRange(res, abs, stat.size, String(req.headers.range || ''));
}

/** Write PDF page preview PNGs into lasting storage and return metadata descriptors. */
async function storePdfPreviews(
  dataDir: string,
  userSub: string,
  tapeId: string,
  pdfBuf: Buffer,
  pageCount: number,
): Promise<PagePreviewMeta[]> {
  const relDir = path.posix.join(tapeRelativeDir(userSub, tapeId), 'pages');
  const absDir = resolveContainedPath(dataDir, relDir);
  if (!absDir) return Array.from({ length: pageCount }, (_, i) => ({ page: i + 1, hasPreview: false }));
  const built = new Set(await renderPdfPagePreviews(pdfBuf, absDir, pageCount));
  return Array.from({ length: pageCount }, (_, i) => {
    const page = i + 1;
    return built.has(page)
      ? { page, hasPreview: true, previewRelpath: path.posix.join(relDir, `page-${page}.png`) }
      : { page, hasPreview: false };
  });
}

/** Run local tesseract OCR on a raw image buffer when vision reasoning is unavailable. */
async function ocrImageBuffer(buf: Buffer): Promise<string> {
  const tmpFile = path.join(os.tmpdir(), `lm-cam-${randomUUID()}.png`);
  try {
    fs.writeFileSync(tmpFile, buf, { flag: 'wx' });
    const out = await execFileAsync('tesseract', [tmpFile, 'stdout', '-l', 'eng'], {
      timeout: 15_000,
      maxBuffer: 8 * 1024 * 1024,
    });
    return String(out.stdout || '').trim();
  } catch {
    return '';
  } finally {
    try { if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile); } catch { /* ignore cleanup */ }
  }
}

/** Synthesize the initial batch of segments cleanly without breaching the 60s request cap. */
async function synthesizeInitialBatch(
  ctx: AppContext,
  actor: AuthedStudent,
  userSub: string,
  tape: Awaited<ReturnType<typeof createTapeRecord>>,
  maxNewSegments = 4,
): Promise<ReturnType<typeof stripInternalTape>> {
  if (typeof ctx.intent !== 'function' || tape.rawSegments.length === 0) {
    return stripInternalTape(tape);
  }
  try {
    const dataDir = resolveLastingRoot();
    const synth = await synthesizeTapeChunks({
      ctx,
      dataDir,
      userSub,
      tapeId: tape.tapeId,
      voice: tape.voice,
      segments: tape.rawSegments,
      maxNewSegments,
      budgetMs: 18_000,
    });
    const updated = await updateTapeMediaState(ctx.pool, actor, tape.tapeId, {
      segments: synth.segments,
      totalDurationSec: synth.totalDurationSec,
    });
    return stripInternalTape(updated || tape);
  } catch (err) {
    logger.warn({ err, tapeId: tape.tapeId }, 'Initial Read to Me TTS warm-up skipped; client can retry');
    return stripInternalTape(tape);
  }
}

type IngestDocOpts = {
  title: string;
  sourceKind: 'pdf' | 'camera' | 'email' | 'text';
  mode: 'read' | 'explain';
  voice: string;
  sourceName: string;
  sourceRef?: string;
  pdfBuffer?: Buffer;
  rawText?: string;
  watchHit?: { watchId: string; messageId: string; attachmentId: string; sender?: string; subject?: string };
};

/** Ingest a PDF or plain text payload into a tape record, previews, and optional watch dedup hit. */
async function ingestDocumentTape(
  ctx: AppContext,
  actor: AuthedStudent,
  userSub: string,
  opts: IngestDocOpts,
): Promise<ReturnType<typeof stripInternalTape>> {
  const dataDir = resolveLastingRoot();
  const tapeId = randomUUID();
  let pages = opts.rawText ? parseTextToPages(opts.rawText) : [];
  let pagesMeta: PagePreviewMeta[] = [];
  if (opts.pdfBuffer) {
    const extracted = await extractPdfPages(opts.pdfBuffer);
    pages = extracted.pages;
    pagesMeta = await storePdfPreviews(dataDir, userSub, tapeId, opts.pdfBuffer, extracted.pageCount);
  }
  const segments = segmentPagesToTranscript(pages);
  if (segments.length === 0) {
    throw new EducationAccessError('Could not read text from this document. Try a clearer PDF or Study Lens capture.', 422);
  }
  const tape = await createTapeRecord(ctx.pool, actor, userSub, {
    tapeId, title: opts.title || opts.sourceName || 'Reading Tape',
    sourceKind: opts.sourceKind, mode: opts.mode, voice: resolveKernelVoice(opts.voice) || 'default',
    sourceName: opts.sourceName || 'document', sourceRef: opts.sourceRef,
    pageCount: pages.length || 1, segments, pagesMeta,
  });
  if (opts.watchHit) {
    await claimWatchHit(ctx.pool, actor, userSub, { ...opts.watchHit, filename: opts.sourceName, tapeId: tape.tapeId });
  }
  return synthesizeInitialBatch(ctx, actor, userSub, tape, 4);
}

/** Save Study Lens camera frame into lasting storage and return initial page metadata. */
function persistLensCapturePreview(
  dataDir: string,
  userSub: string,
  tapeId: string,
  buffer: Buffer,
): PagePreviewMeta[] {
  const relDir = path.posix.join(tapeRelativeDir(userSub, tapeId), 'pages');
  const absDir = resolveContainedPath(dataDir, relDir);
  if (!absDir) return [{ page: 1, hasPreview: false }];
  fs.mkdirSync(absDir, { recursive: true });
  fs.writeFileSync(path.join(absDir, 'page-1.png'), buffer);
  return [{ page: 1, hasPreview: true, previewRelpath: path.posix.join(relDir, 'page-1.png') }];
}

/** Run `class-tutor` vision transcription/explanation on a Study Lens photo, falling back to OCR in `read` mode. */
async function extractCameraImageText(
  ctx: AppContext,
  studentId: string,
  userSub: string,
  opts: { buffer: Buffer; mimeType: string; mode: 'read' | 'explain'; question?: string },
): Promise<string> {
  const prompt = opts.mode === 'explain'
    ? `Look carefully at the captured worksheet or book page. ${opts.question ? `The learner asked: "${opts.question}". ` : ''}Explain step by step how to figure out and solve the problem shown (Step 1, Step 2, Check). Be encouraging, clear, and concise so it sounds natural read aloud. Never guess blurry numbers — ask for a closer photo if unreadable.`
    : `Read this captured worksheet or book page verbatim in natural reading order. Preserve numbered questions (Q1, Q2, etc.) and sections so the learner can follow along word for word. Return clean readable text only.`;
  let text = '';
  try {
    const { executeBotOrInline } = require('@/app/routes/inline-bot-execution');
    const reply = await executeBotOrInline(ctx, botClient(), CLASS_TUTOR_AGENT_ID, {
      text: prompt, taskId: `lm-read-lens-${studentId}`, workspaceFolderId: `lm-read-lens-${studentId}`,
      agentId: CLASS_TUTOR_AGENT_ID, agenticMode: false, direct: true, userSub,
      images: [{ kind: opts.mimeType, base64: opts.buffer.toString('base64') }],
    });
    text = String(reply?.response || reply?.reply || '').trim();
  } catch (err) {
    logger.warn({ err }, 'Study Lens bot vision call failed; falling back to local OCR');
  }
  if (!text && opts.mode === 'read') text = await ocrImageBuffer(opts.buffer);
  if (!text) {
    throw new EducationAccessError('Could not read text clearly from this photo. Hold steady with brighter light and try again.', 422);
  }
  return text;
}

/** Analyze a camera/Study Lens image using `class-tutor` vision (`read` or `explain`) with OCR fallback. */
async function analyzeCameraImage(
  ctx: AppContext,
  actor: AuthedStudent,
  userSub: string,
  opts: { buffer: Buffer; mimeType: string; mode: 'read' | 'explain'; question?: string; title?: string; voice: string },
): Promise<ReturnType<typeof stripInternalTape>> {
  const dataDir = resolveLastingRoot();
  const tapeId = randomUUID();
  const pagesMeta = persistLensCapturePreview(dataDir, userSub, tapeId, opts.buffer);
  const text = await extractCameraImageText(ctx, actor.studentId, userSub, opts);
  const segments = segmentPagesToTranscript(parseTextToPages(text));
  const defaultTitle = opts.mode === 'explain' ? 'Study Lens Explanation' : 'Study Lens Reading';
  const tape = await createTapeRecord(ctx.pool, actor, userSub, {
    tapeId, title: opts.title || defaultTitle, sourceKind: 'camera', mode: opts.mode,
    voice: resolveKernelVoice(opts.voice) || 'default', sourceName: 'study-lens.png',
    pageCount: 1, segments, pagesMeta,
    explanationSummary: opts.mode === 'explain' ? text.slice(0, 4000) : '',
  });
  return synthesizeInitialBatch(ctx, actor, userSub, tape, 4);
}

/** Decode base64 (raw or data URL) cleanly into bounded Buffer. */
function decodeBase64Payload(raw: string, maxBytes: number): Buffer {
  const clean = raw.replace(/^data:[^;]+;base64,/i, '').replace(/\s+/g, '');
  const buf = Buffer.from(clean, 'base64');
  if (buf.length === 0 || buf.length > maxBytes) {
    throw new EducationAccessError(`File must be between 1 byte and ${Math.round(maxBytes / 1048576)} MB`, 400);
  }
  return buf;
}

/** Handle POST /read-to-me/tapes for uploaded PDFs, email PDFs, or plain text. */
async function handleCreateTape(ctx: AppContext, req: Request, res: Response): Promise<void> {
  try {
    const actor = await resolveAuthedStudent(req, ctx.pool);
    const body = (req.body || {}) as Record<string, any>;
    const fileObj = (req as Request & { file?: { buffer: Buffer; originalname?: string; mimetype?: string } }).file;
    const mode = body.mode === 'explain' ? 'explain' : 'read';
    const voice = resolveKernelVoice(body.voice) || 'default';
    const sourceKind = ['pdf', 'camera', 'email', 'text'].includes(body.sourceKind) ? body.sourceKind : (fileObj || body.pdfBase64 ? 'pdf' : 'text');
    let pdfBuffer: Buffer | undefined;
    if (fileObj?.buffer) {
      if (fileObj.buffer.length > MAX_PDF_BYTES) throw new EducationAccessError('PDF exceeds 10 MB limit', 413);
      pdfBuffer = fileObj.buffer;
    } else if (typeof body.pdfBase64 === 'string' && body.pdfBase64.trim()) {
      pdfBuffer = decodeBase64Payload(body.pdfBase64, MAX_PDF_BYTES);
    }
    const rawText = !pdfBuffer && typeof body.text === 'string' ? body.text.trim() : '';
    if (!pdfBuffer && !rawText) {
      res.status(400).json({ error: 'Provide a PDF or text to create a Read to Me tape' });
      return;
    }
    const watchHit = body.watchId && body.sourceMessageId && body.sourceAttachmentId ? {
      watchId: String(body.watchId),
      messageId: String(body.sourceMessageId),
      attachmentId: String(body.sourceAttachmentId),
      sender: String(body.sender || ''),
      subject: String(body.subject || ''),
    } : undefined;
    const tape = await ingestDocumentTape(ctx, actor, actorSub(req, actor), {
      title: String(body.title || fileObj?.originalname || body.sourceName || 'Reading Tape').trim(),
      sourceKind,
      mode,
      voice,
      sourceName: String(body.sourceName || fileObj?.originalname || 'assignment.pdf').trim(),
      sourceRef: body.sourceMessageId ? `email:${body.sourceMessageId}` : '',
      pdfBuffer,
      rawText,
      watchHit,
    });
    res.status(201).json({ tape });
  } catch (err) {
    sendErr(res, err, 'Failed to create Read to Me tape');
  }
}

/** Handle POST /read-to-me/from-artifact using owner-bound ADR-139 handle redemption. */
async function handleFromArtifact(ctx: AppContext, req: Request, res: Response): Promise<void> {
  try {
    const actor = await resolveAuthedStudent(req, ctx.pool);
    const ref = String(req.body?.ref || '').trim();
    if (!ref) { res.status(400).json({ error: 'artifact ref is required' }); return; }
    const userSub = actorSub(req, actor);
    const localPort = Number((req as any).socket?.localPort) || 0;
    const { redeemArtifactViaRelay } = require('@/shared/artifact-exchange');
    const redeemed = await redeemArtifactViaRelay({
      port: localPort,
      callerSub: userSub,
      ref,
      maxBytes: MAX_PDF_BYTES,
      request: req,
    });
    if (redeemed && redeemed.ok === false) {
      res.status(redeemed.status || 404).json({ error: redeemed.error || 'Artifact unavailable' });
      return;
    }
    const buf: Buffer = redeemed.buffer || redeemed.bytes;
    const mime = String(redeemed.type || 'application/pdf').split(';')[0].trim().toLowerCase();
    const name = String(redeemed.name || 'artifact');
    const mode = req.body?.mode === 'explain' ? 'explain' : 'read';
    const voice = resolveKernelVoice(req.body?.voice) || 'default';
    if (ALLOWED_IMAGE_MIME.has(mime)) {
      const tape = await analyzeCameraImage(ctx, actor, userSub, { buffer: buf, mimeType: mime, mode, title: name, voice });
      res.status(201).json({ tape });
      return;
    }
    const isPdf = mime === 'application/pdf' || buf.subarray(0, 5).toString('latin1') === '%PDF-';
    const tape = await ingestDocumentTape(ctx, actor, userSub, {
      title: name,
      sourceKind: isPdf ? 'pdf' : 'text',
      mode,
      voice,
      sourceName: name,
      sourceRef: `artifact:${ref}`,
      pdfBuffer: isPdf ? buf : undefined,
      rawText: isPdf ? undefined : buf.toString('utf8'),
    });
    res.status(201).json({ tape });
  } catch (err) {
    sendErr(res, err, 'Failed to import artifact into Read to Me');
  }
}

/** Handle POST /read-to-me/camera for live worksheet "Read this" and "Explain how to get the answer". */
async function handleCameraCapture(ctx: AppContext, req: Request, res: Response): Promise<void> {
  try {
    const actor = await resolveAuthedStudent(req, ctx.pool);
    const body = (req.body || {}) as Record<string, any>;
    const mimeType = String(body.mimeType || 'image/png').split(';')[0].trim().toLowerCase();
    if (!ALLOWED_IMAGE_MIME.has(mimeType)) {
      res.status(400).json({ error: 'Camera image must be PNG, JPEG, WebP, or GIF' });
      return;
    }
    if (typeof body.imageBase64 !== 'string' || !body.imageBase64.trim()) {
      res.status(400).json({ error: 'imageBase64 is required' });
      return;
    }
    const buffer = decodeBase64Payload(body.imageBase64, MAX_IMAGE_BYTES);
    const tape = await analyzeCameraImage(ctx, actor, actorSub(req, actor), {
      buffer,
      mimeType,
      mode: body.mode === 'explain' ? 'explain' : 'read',
      question: typeof body.question === 'string' ? body.question.slice(0, 400) : undefined,
      title: typeof body.title === 'string' ? body.title.slice(0, 140) : undefined,
      voice: resolveKernelVoice(body.voice) || 'default',
    });
    res.status(201).json({ tape });
  } catch (err) {
    sendErr(res, err, 'Study Lens analysis failed');
  }
}

/** Synthesize remaining audio segments incrementally for a caller's tape. */
async function handleSynthesize(ctx: AppContext, req: Request, res: Response): Promise<void> {
  try {
    const actor = await resolveAuthedStudent(req, ctx.pool);
    const tape = await getTapeForStudent(ctx.pool, actor, req.params.tapeId);
    if (!tape) { res.status(404).json({ error: 'Tape not found' }); return; }
    const dataDir = resolveLastingRoot();
    const maxNew = Math.min(20, Math.max(1, Number(req.body?.maxSegments) || 8));
    const synth = await synthesizeTapeChunks({
      ctx,
      dataDir,
      userSub: actorSub(req, actor),
      tapeId: tape.tapeId,
      voice: resolveKernelVoice(req.body?.voice) || tape.voice,
      segments: tape.rawSegments,
      maxNewSegments: maxNew,
    });
    const updated = await updateTapeMediaState(ctx.pool, actor, tape.tapeId, {
      segments: synth.segments,
      totalDurationSec: synth.totalDurationSec,
    });
    res.json({
      tape: stripInternalTape(updated || tape),
      synthesizedCount: synth.synthesizedCount,
      pendingCount: synth.pendingCount,
    });
  } catch (err) {
    sendErr(res, err, 'Audio synthesis failed');
  }
}

/** Build seekable highlighted MP4 tape incrementally via sharp SVG->PNG + ffmpeg. */
async function handleRenderVideo(ctx: AppContext, req: Request, res: Response): Promise<void> {
  try {
    const actor = await resolveAuthedStudent(req, ctx.pool);
    const tape = await getTapeForStudent(ctx.pool, actor, req.params.tapeId);
    if (!tape) { res.status(404).json({ error: 'Tape not found' }); return; }
    const dataDir = resolveLastingRoot();
    const userSub = actorSub(req, actor);
    let currentSegments = tape.rawSegments;
    let totalDuration = tape.totalDurationSec;
    if (currentSegments.some((s) => !s.audioRelpath)) {
      const synth = await synthesizeTapeChunks({
        ctx, dataDir, userSub, tapeId: tape.tapeId, voice: tape.voice, segments: currentSegments, maxNewSegments: 6, budgetMs: 16_000,
      });
      currentSegments = synth.segments;
      totalDuration = synth.totalDurationSec;
    }
    const build = await buildTapeMp4Incremental({
      dataDir,
      userSub,
      tapeId: tape.tapeId,
      title: tape.title,
      mode: tape.mode,
      pageCount: tape.pageCount,
      totalDurationSec: totalDuration,
      segments: currentSegments,
      budgetMs: 22_000,
    });
    const updated = await updateTapeMediaState(ctx.pool, actor, tape.tapeId, {
      segments: currentSegments,
      totalDurationSec: totalDuration,
      videoStatus: build.videoStatus,
      videoRelpath: build.videoRelpath,
      videoRenderedSegments: build.renderedCount,
    });
    res.json({ tape: stripInternalTape(updated || tape), render: build });
  } catch (err) {
    sendErr(res, err, 'Video rendering failed');
  }
}

function mountAssetAndTapeRoutes(router: Router, ctx: AppContext, toolsDir: string, uploadMw: RequestHandler): void {
  router.get('/read-to-me', servePackageTool(toolsDir, 'read-to-me.html'));
  router.get('/read-to-me.js', servePackageTool(toolsDir, 'read-to-me.js', 'application/javascript; charset=utf-8'));
  router.get('/read-to-me.css', servePackageTool(toolsDir, 'read-to-me.css', 'text/css; charset=utf-8'));
  router.get('/read-to-me/tapes', async (req, res) => {
    try {
      const actor = await resolveAuthedStudent(req, ctx.pool, { readOnly: true });
      res.json({ tapes: await listTapesForStudent(ctx.pool, actor, Number(req.query.limit) || 40) });
    } catch (err) { sendErr(res, err, 'Failed to list Read to Me tapes'); }
  });
  router.post('/read-to-me/tapes', uploadMw, (req, res) => handleCreateTape(ctx, req, res));
  router.post('/read-to-me/from-artifact', (req, res) => handleFromArtifact(ctx, req, res));
  router.post('/read-to-me/camera', (req, res) => handleCameraCapture(ctx, req, res));
  router.get('/read-to-me/tapes/:tapeId', async (req, res) => {
    try {
      const actor = await resolveAuthedStudent(req, ctx.pool, { readOnly: true });
      const tape = await getTapeForStudent(ctx.pool, actor, req.params.tapeId);
      if (!tape) { res.status(404).json({ error: 'Tape not found' }); return; }
      res.json({ tape: stripInternalTape(tape) });
    } catch (err) { sendErr(res, err, 'Failed to read tape'); }
  });
  router.delete('/read-to-me/tapes/:tapeId', (req, res) => handleDeleteTape(ctx, req, res));
}

async function handleDeleteTape(ctx: AppContext, req: Request, res: Response): Promise<void> {
  try {
    const actor = await resolveAuthedStudent(req, ctx.pool);
    const userSub = await deleteTapeForStudent(ctx.pool, actor, req.params.tapeId);
    if (!userSub) { res.status(404).json({ error: 'Tape not found' }); return; }
    try {
      const dir = resolveContainedPath(resolveLastingRoot(), tapeRelativeDir(userSub, req.params.tapeId));
      if (dir && fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
    } catch (cleanupErr) { logger.warn({ cleanupErr }, 'Read to Me folder cleanup warning'); }
    res.json({ success: true });
  } catch (err) { sendErr(res, err, 'Failed to delete tape'); }
}

function mountMediaAndBookmarkRoutes(router: Router, ctx: AppContext): void {
  router.post('/read-to-me/tapes/:tapeId/synthesize', (req, res) => handleSynthesize(ctx, req, res));
  router.post('/read-to-me/tapes/:tapeId/video', (req, res) => handleRenderVideo(ctx, req, res));
  router.get('/read-to-me/tapes/:tapeId/audio/:chunkIndex', (req, res) => handleStreamChunk(ctx, req, res));
  router.get('/read-to-me/tapes/:tapeId/pages/:pageNum', (req, res) => handleStreamPage(ctx, req, res));
  router.get('/read-to-me/tapes/:tapeId/video', (req, res) => handleStreamVideo(ctx, req, res));
  router.get('/read-to-me/tapes/:tapeId/bookmarks', async (req, res) => {
    try {
      const actor = await resolveAuthedStudent(req, ctx.pool, { readOnly: true });
      const tape = await getTapeForStudent(ctx.pool, actor, req.params.tapeId);
      if (!tape) { res.status(404).json({ error: 'Tape not found' }); return; }
      res.json({ bookmarks: tape.bookmarks });
    } catch (err) { sendErr(res, err, 'Failed to read bookmarks'); }
  });
  router.post('/read-to-me/tapes/:tapeId/bookmarks', (req, res) => handleCreateBookmark(ctx, req, res));
  router.delete('/read-to-me/tapes/:tapeId/bookmarks/:bookmarkId', (req, res) => handleDeleteBookmark(ctx, req, res));
}

async function handleStreamChunk(ctx: AppContext, req: Request, res: Response): Promise<void> {
  try {
    const actor = await resolveAuthedStudent(req, ctx.pool, { readOnly: true });
    const tape = await getTapeForStudent(ctx.pool, actor, req.params.tapeId);
    const idx = Math.trunc(Number(req.params.chunkIndex));
    const seg = tape?.rawSegments.find((s) => s.index === idx);
    if (!tape || !seg?.audioRelpath) { res.status(404).json({ error: 'Audio chunk not found' }); return; }
    streamContainedFile(res, req, resolveLastingRoot(), seg.audioRelpath, 'audio/wav', `segment-${idx}.wav`, true);
  } catch (err) { sendErr(res, err, 'Audio stream failed'); }
}

async function handleStreamPage(ctx: AppContext, req: Request, res: Response): Promise<void> {
  try {
    const actor = await resolveAuthedStudent(req, ctx.pool, { readOnly: true });
    const tape = await getTapeForStudent(ctx.pool, actor, req.params.tapeId);
    const pageNum = Math.trunc(Number(req.params.pageNum));
    const meta = tape?.pagesMeta.find((p) => p.page === pageNum);
    if (!tape || !meta?.previewRelpath) { res.status(404).json({ error: 'Page preview not found' }); return; }
    streamContainedFile(res, req, resolveLastingRoot(), meta.previewRelpath, 'image/png', `page-${pageNum}.png`, true);
  } catch (err) { sendErr(res, err, 'Page preview stream failed'); }
}

async function handleStreamVideo(ctx: AppContext, req: Request, res: Response): Promise<void> {
  try {
    const actor = await resolveAuthedStudent(req, ctx.pool, { readOnly: true });
    const tape = await getTapeForStudent(ctx.pool, actor, req.params.tapeId);
    if (!tape || !tape.videoRelpath) { res.status(404).json({ error: 'Video tape not rendered yet' }); return; }
    const safeName = `${tape.title.replace(/[^A-Za-z0-9._-]+/g, '-').slice(0, 60) || 'read-to-me'}.mp4`;
    streamContainedFile(res, req, resolveLastingRoot(), tape.videoRelpath, 'video/mp4', safeName, req.query.download !== '1');
  } catch (err) { sendErr(res, err, 'Video stream failed'); }
}

async function handleCreateBookmark(ctx: AppContext, req: Request, res: Response): Promise<void> {
  try {
    const actor = await resolveAuthedStudent(req, ctx.pool);
    const bm = await createBookmark(ctx.pool, actor, actorSub(req, actor), req.params.tapeId, {
      pageNumber: Number(req.body?.pageNumber) || 1,
      sectionLabel: String(req.body?.sectionLabel || ''),
      segmentIndex: Number(req.body?.segmentIndex) || 0,
      timestampSec: Number(req.body?.timestampSec) || 0,
      phrase: String(req.body?.phrase || ''),
      note: String(req.body?.note || ''),
    });
    if (!bm) { res.status(404).json({ error: 'Tape not found' }); return; }
    res.status(201).json({ bookmark: bm });
  } catch (err) { sendErr(res, err, 'Failed to save bookmark'); }
}

async function handleDeleteBookmark(ctx: AppContext, req: Request, res: Response): Promise<void> {
  try {
    const actor = await resolveAuthedStudent(req, ctx.pool);
    const removed = await deleteBookmark(ctx.pool, actor, req.params.tapeId, req.params.bookmarkId);
    if (!removed) { res.status(404).json({ error: 'Bookmark not found' }); return; }
    res.json({ success: true });
  } catch (err) { sendErr(res, err, 'Failed to delete bookmark'); }
}

function mountWatchRoutes(router: Router, ctx: AppContext): void {
  router.get('/read-to-me/watches', async (req, res) => {
    try {
      const actor = await resolveAuthedStudent(req, ctx.pool, { readOnly: true });
      res.json(await listWatchesForStudent(ctx.pool, actor));
    } catch (err) { sendErr(res, err, 'Failed to load Read to Me email watches'); }
  });
  router.post('/read-to-me/watches', async (req, res) => {
    try {
      const actor = await resolveAuthedStudent(req, ctx.pool);
      const label = String(req.body?.label || '').trim();
      const senderFilter = String(req.body?.senderFilter || '').trim();
      const subjectFilter = String(req.body?.subjectFilter || '').trim();
      if (!label && !senderFilter && !subjectFilter) {
        res.status(400).json({ error: 'Provide a watch label, sender, or subject filter' });
        return;
      }
      const watch = await upsertWatchForStudent(ctx.pool, actor, actorSub(req, actor), {
        watchId: req.body?.watchId ? normalizeWatchId(req.body.watchId) : undefined,
        label: label || `Assignments from ${senderFilter || subjectFilter}`,
        senderFilter,
        subjectFilter,
        filenameFilter: typeof req.body?.filenameFilter === 'string' ? req.body.filenameFilter : '.pdf',
        mode: req.body?.mode === 'explain' ? 'explain' : 'read',
        voice: resolveKernelVoice(req.body?.voice) || 'default',
        autoRender: req.body?.autoRender !== false,
        enabled: req.body?.enabled !== false,
      });
      res.status(201).json({ watch });
    } catch (err) { sendErr(res, err, 'Failed to save Read to Me email watch'); }
  });
  router.delete('/read-to-me/watches/:watchId', async (req, res) => {
    try {
      const actor = await resolveAuthedStudent(req, ctx.pool);
      if (!(await deleteWatchForStudent(ctx.pool, actor, req.params.watchId))) {
        res.status(404).json({ error: 'Watch rule not found' });
        return;
      }
      res.json({ success: true });
    } catch (err) { sendErr(res, err, 'Failed to delete Read to Me watch'); }
  });
  router.post('/read-to-me/watches/record-hit', (req, res) => handleRecordWatchHit(ctx, req, res));
}

async function handleRecordWatchHit(ctx: AppContext, req: Request, res: Response): Promise<void> {
  try {
    const actor = await resolveAuthedStudent(req, ctx.pool);
    const watchId = String(req.body?.watchId || '').trim();
    const messageId = String(req.body?.messageId || '').trim();
    const attachmentId = String(req.body?.attachmentId || '').trim();
    if (!watchId || !messageId || !attachmentId) {
      res.status(400).json({ error: 'watchId, messageId, and attachmentId are required' });
      return;
    }
    const out = await claimWatchHit(ctx.pool, actor, actorSub(req, actor), {
      watchId, messageId, attachmentId,
      sender: String(req.body?.sender || ''),
      subject: String(req.body?.subject || ''),
      filename: String(req.body?.filename || ''),
      tapeId: req.body?.tapeId ? String(req.body.tapeId) : null,
    });
    res.json(out);
  } catch (err) { sendErr(res, err, 'Failed to check/record watch hit'); }
}

/** Mount Read to Me static assets and JSON/media endpoints onto `/api/education`. */
export function createEducationReadToMeRoutes(ctx: AppContext): Router {
  const router = Router();
  const toolsDir = path.join(ctx.appPackageDir || process.cwd(), 'tools');
  let uploadMw: RequestHandler = (_req, _res, next) => next && next();
  try {
    const multer = require('multer');
    uploadMw = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_PDF_BYTES, files: 1 } }).single('file');
  } catch { /* JSON base64 upload stays available in runtimes without multer */ }
  mountAssetAndTapeRoutes(router, ctx, toolsDir, uploadMw);
  mountMediaAndBookmarkRoutes(router, ctx);
  mountWatchRoutes(router, ctx);
  return router;
}
