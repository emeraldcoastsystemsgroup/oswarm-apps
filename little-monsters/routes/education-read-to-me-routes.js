"use strict";
/**
 * Express route handlers for Little Monsters Read to Me tapes, Study Lens, bookmarks, and email watches.
 *
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                     | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1   | maintainer@emeraldcoastsystemsgroup.com    | Mount Read to Me UI assets, PDF/camera/artifact ingestion, incremental TTS chunk synthesis, sharp+ffmpeg MP4 generation with range streaming, bookmarks, and email watch sync endpoints.
 */
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.createEducationReadToMeRoutes = createEducationReadToMeRoutes;
const node_child_process_1 = require("node:child_process");
const node_crypto_1 = require("node:crypto");
const fs = __importStar(require("node:fs"));
const os = __importStar(require("node:os"));
const path = __importStar(require("node:path"));
const node_util_1 = require("node:util");
const express_1 = require("express");
const logger_1 = require("@/shared/logger");
const education_access_1 = require("./education-access");
const education_read_to_me_media_1 = require("./education-read-to-me-media");
const education_read_to_me_parser_1 = require("./education-read-to-me-parser");
const education_read_to_me_store_1 = require("./education-read-to-me-store");
const execFileAsync = (0, node_util_1.promisify)(node_child_process_1.execFile);
const logger = (0, logger_1.createChildLogger)({ module: 'education-read-to-me-routes' });
const CLASS_TUTOR_AGENT_ID = 'ed000000-0000-0000-0000-000000000007';
const MAX_PDF_BYTES = 10 * 1024 * 1024;
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const ALLOWED_IMAGE_MIME = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
let cachedBotClient = null;
function botClient() {
    if (!cachedBotClient) {
        const { BotNodeClient, createRegistryEndpointResolver } = require('@/features/agent-management');
        cachedBotClient = new BotNodeClient(createRegistryEndpointResolver());
    }
    return cachedBotClient;
}
function sendErr(res, err, fallback) {
    if (err instanceof education_access_1.EducationAccessError) {
        res.status(err.status).json({ error: err.message });
        return;
    }
    logger.error({ err }, fallback);
    res.status(503).json({ error: fallback });
}
function actorSub(req, actor) {
    return String(req.oidc?.user?.sub || actor.studentId);
}
function servePackageTool(toolsDir, filename, contentType) {
    return (_req, res) => {
        if (contentType)
            res.setHeader('Content-Type', contentType);
        res.sendFile(path.join(toolsDir, filename), (err) => {
            if (err)
                res.status(404).send('Asset not found');
        });
    };
}
/** Parse and stream one HTTP `Range` request against a validated local media file. */
function serveByteRange(res, abs, size, range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (!m) {
        res.setHeader('Content-Length', String(size));
        res.status(200);
        fs.createReadStream(abs).pipe(res);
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
    fs.createReadStream(abs, { start, end }).pipe(res);
}
/** Stream a lasting file using kernel `res.lastingFile` when present, else clean HTTP byte ranges. */
function streamContainedFile(res, req, dataDir, relpath, contentType, filename, inline) {
    const abs = (0, education_read_to_me_media_1.resolveContainedPath)(dataDir, relpath);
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
async function storePdfPreviews(dataDir, userSub, tapeId, pdfBuf, pageCount) {
    const relDir = path.posix.join((0, education_read_to_me_media_1.tapeRelativeDir)(userSub, tapeId), 'pages');
    const absDir = (0, education_read_to_me_media_1.resolveContainedPath)(dataDir, relDir);
    if (!absDir)
        return Array.from({ length: pageCount }, (_, i) => ({ page: i + 1, hasPreview: false }));
    const built = new Set(await (0, education_read_to_me_parser_1.renderPdfPagePreviews)(pdfBuf, absDir, pageCount));
    return Array.from({ length: pageCount }, (_, i) => {
        const page = i + 1;
        return built.has(page)
            ? { page, hasPreview: true, previewRelpath: path.posix.join(relDir, `page-${page}.png`) }
            : { page, hasPreview: false };
    });
}
/** Run local tesseract OCR on a raw image buffer when vision reasoning is unavailable. */
async function ocrImageBuffer(buf) {
    const tmpFile = path.join(os.tmpdir(), `lm-cam-${(0, node_crypto_1.randomUUID)()}.png`);
    try {
        fs.writeFileSync(tmpFile, buf, { flag: 'wx' });
        const out = await execFileAsync('tesseract', [tmpFile, 'stdout', '-l', 'eng'], {
            timeout: 15_000,
            maxBuffer: 8 * 1024 * 1024,
        });
        return String(out.stdout || '').trim();
    }
    catch {
        return '';
    }
    finally {
        try {
            if (fs.existsSync(tmpFile))
                fs.unlinkSync(tmpFile);
        }
        catch { /* ignore cleanup */ }
    }
}
/** Synthesize the initial batch of segments cleanly without breaching the 60s request cap. */
async function synthesizeInitialBatch(ctx, actor, userSub, tape, maxNewSegments = 4) {
    if (typeof ctx.intent !== 'function' || tape.rawSegments.length === 0) {
        return (0, education_read_to_me_store_1.stripInternalTape)(tape);
    }
    try {
        const dataDir = (0, education_read_to_me_media_1.resolveLastingRoot)();
        const synth = await (0, education_read_to_me_media_1.synthesizeTapeChunks)({
            ctx,
            dataDir,
            userSub,
            tapeId: tape.tapeId,
            voice: tape.voice,
            segments: tape.rawSegments,
            maxNewSegments,
            budgetMs: 18_000,
        });
        const updated = await (0, education_read_to_me_store_1.updateTapeMediaState)(ctx.pool, actor, tape.tapeId, {
            segments: synth.segments,
            totalDurationSec: synth.totalDurationSec,
        });
        return (0, education_read_to_me_store_1.stripInternalTape)(updated || tape);
    }
    catch (err) {
        logger.warn({ err, tapeId: tape.tapeId }, 'Initial Read to Me TTS warm-up skipped; client can retry');
        return (0, education_read_to_me_store_1.stripInternalTape)(tape);
    }
}
/** Ingest a PDF or plain text payload into a tape record, previews, and optional watch dedup hit. */
async function ingestDocumentTape(ctx, actor, userSub, opts) {
    const dataDir = (0, education_read_to_me_media_1.resolveLastingRoot)();
    const tapeId = (0, node_crypto_1.randomUUID)();
    let pages = opts.rawText ? (0, education_read_to_me_parser_1.parseTextToPages)(opts.rawText) : [];
    let pagesMeta = [];
    if (opts.pdfBuffer) {
        const extracted = await (0, education_read_to_me_parser_1.extractPdfPages)(opts.pdfBuffer);
        pages = extracted.pages;
        pagesMeta = await storePdfPreviews(dataDir, userSub, tapeId, opts.pdfBuffer, extracted.pageCount);
    }
    const segments = (0, education_read_to_me_parser_1.segmentPagesToTranscript)(pages);
    if (segments.length === 0) {
        throw new education_access_1.EducationAccessError('Could not read text from this document. Try a clearer PDF or Study Lens capture.', 422);
    }
    const tape = await (0, education_read_to_me_store_1.createTapeRecord)(ctx.pool, actor, userSub, {
        tapeId, title: opts.title || opts.sourceName || 'Reading Tape',
        sourceKind: opts.sourceKind, mode: opts.mode, voice: (0, education_read_to_me_media_1.resolveKernelVoice)(opts.voice) || 'default',
        sourceName: opts.sourceName || 'document', sourceRef: opts.sourceRef,
        pageCount: pages.length || 1, segments, pagesMeta,
    });
    if (opts.watchHit) {
        await (0, education_read_to_me_store_1.claimWatchHit)(ctx.pool, actor, userSub, { ...opts.watchHit, filename: opts.sourceName, tapeId: tape.tapeId });
    }
    return synthesizeInitialBatch(ctx, actor, userSub, tape, 4);
}
/** Save Study Lens camera frame into lasting storage and return initial page metadata. */
function persistLensCapturePreview(dataDir, userSub, tapeId, buffer) {
    const relDir = path.posix.join((0, education_read_to_me_media_1.tapeRelativeDir)(userSub, tapeId), 'pages');
    const absDir = (0, education_read_to_me_media_1.resolveContainedPath)(dataDir, relDir);
    if (!absDir)
        return [{ page: 1, hasPreview: false }];
    fs.mkdirSync(absDir, { recursive: true });
    fs.writeFileSync(path.join(absDir, 'page-1.png'), buffer);
    return [{ page: 1, hasPreview: true, previewRelpath: path.posix.join(relDir, 'page-1.png') }];
}
/** Run `class-tutor` vision transcription/explanation on a Study Lens photo, falling back to OCR in `read` mode. */
async function extractCameraImageText(ctx, studentId, userSub, opts) {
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
    }
    catch (err) {
        logger.warn({ err }, 'Study Lens bot vision call failed; falling back to local OCR');
    }
    if (!text && opts.mode === 'read')
        text = await ocrImageBuffer(opts.buffer);
    if (!text) {
        throw new education_access_1.EducationAccessError('Could not read text clearly from this photo. Hold steady with brighter light and try again.', 422);
    }
    return text;
}
/** Analyze a camera/Study Lens image using `class-tutor` vision (`read` or `explain`) with OCR fallback. */
async function analyzeCameraImage(ctx, actor, userSub, opts) {
    const dataDir = (0, education_read_to_me_media_1.resolveLastingRoot)();
    const tapeId = (0, node_crypto_1.randomUUID)();
    const pagesMeta = persistLensCapturePreview(dataDir, userSub, tapeId, opts.buffer);
    const text = await extractCameraImageText(ctx, actor.studentId, userSub, opts);
    const segments = (0, education_read_to_me_parser_1.segmentPagesToTranscript)((0, education_read_to_me_parser_1.parseTextToPages)(text));
    const defaultTitle = opts.mode === 'explain' ? 'Study Lens Explanation' : 'Study Lens Reading';
    const tape = await (0, education_read_to_me_store_1.createTapeRecord)(ctx.pool, actor, userSub, {
        tapeId, title: opts.title || defaultTitle, sourceKind: 'camera', mode: opts.mode,
        voice: (0, education_read_to_me_media_1.resolveKernelVoice)(opts.voice) || 'default', sourceName: 'study-lens.png',
        pageCount: 1, segments, pagesMeta,
        explanationSummary: opts.mode === 'explain' ? text.slice(0, 4000) : '',
    });
    return synthesizeInitialBatch(ctx, actor, userSub, tape, 4);
}
/** Decode base64 (raw or data URL) cleanly into bounded Buffer. */
function decodeBase64Payload(raw, maxBytes) {
    const clean = raw.replace(/^data:[^;]+;base64,/i, '').replace(/\s+/g, '');
    const buf = Buffer.from(clean, 'base64');
    if (buf.length === 0 || buf.length > maxBytes) {
        throw new education_access_1.EducationAccessError(`File must be between 1 byte and ${Math.round(maxBytes / 1048576)} MB`, 400);
    }
    return buf;
}
/** Handle POST /read-to-me/tapes for uploaded PDFs, email PDFs, or plain text. */
async function handleCreateTape(ctx, req, res) {
    try {
        const actor = await (0, education_access_1.resolveAuthedStudent)(req, ctx.pool);
        const body = (req.body || {});
        const fileObj = req.file;
        const mode = body.mode === 'explain' ? 'explain' : 'read';
        const voice = (0, education_read_to_me_media_1.resolveKernelVoice)(body.voice) || 'default';
        const sourceKind = ['pdf', 'camera', 'email', 'text'].includes(body.sourceKind) ? body.sourceKind : (fileObj || body.pdfBase64 ? 'pdf' : 'text');
        let pdfBuffer;
        if (fileObj?.buffer) {
            if (fileObj.buffer.length > MAX_PDF_BYTES)
                throw new education_access_1.EducationAccessError('PDF exceeds 10 MB limit', 413);
            pdfBuffer = fileObj.buffer;
        }
        else if (typeof body.pdfBase64 === 'string' && body.pdfBase64.trim()) {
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
    }
    catch (err) {
        sendErr(res, err, 'Failed to create Read to Me tape');
    }
}
/** Handle POST /read-to-me/from-artifact using owner-bound ADR-139 handle redemption. */
async function handleFromArtifact(ctx, req, res) {
    try {
        const actor = await (0, education_access_1.resolveAuthedStudent)(req, ctx.pool);
        const ref = String(req.body?.ref || '').trim();
        if (!ref) {
            res.status(400).json({ error: 'artifact ref is required' });
            return;
        }
        const userSub = actorSub(req, actor);
        const localPort = Number(req.socket?.localPort) || 0;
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
        const buf = redeemed.buffer || redeemed.bytes;
        const mime = String(redeemed.type || 'application/pdf').split(';')[0].trim().toLowerCase();
        const name = String(redeemed.name || 'artifact');
        const mode = req.body?.mode === 'explain' ? 'explain' : 'read';
        const voice = (0, education_read_to_me_media_1.resolveKernelVoice)(req.body?.voice) || 'default';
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
    }
    catch (err) {
        sendErr(res, err, 'Failed to import artifact into Read to Me');
    }
}
/** Handle POST /read-to-me/camera for live worksheet "Read this" and "Explain how to get the answer". */
async function handleCameraCapture(ctx, req, res) {
    try {
        const actor = await (0, education_access_1.resolveAuthedStudent)(req, ctx.pool);
        const body = (req.body || {});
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
            voice: (0, education_read_to_me_media_1.resolveKernelVoice)(body.voice) || 'default',
        });
        res.status(201).json({ tape });
    }
    catch (err) {
        sendErr(res, err, 'Study Lens analysis failed');
    }
}
/** Synthesize remaining audio segments incrementally for a caller's tape. */
async function handleSynthesize(ctx, req, res) {
    try {
        const actor = await (0, education_access_1.resolveAuthedStudent)(req, ctx.pool);
        const tape = await (0, education_read_to_me_store_1.getTapeForStudent)(ctx.pool, actor, req.params.tapeId);
        if (!tape) {
            res.status(404).json({ error: 'Tape not found' });
            return;
        }
        const dataDir = (0, education_read_to_me_media_1.resolveLastingRoot)();
        const maxNew = Math.min(20, Math.max(1, Number(req.body?.maxSegments) || 8));
        const synth = await (0, education_read_to_me_media_1.synthesizeTapeChunks)({
            ctx,
            dataDir,
            userSub: actorSub(req, actor),
            tapeId: tape.tapeId,
            voice: (0, education_read_to_me_media_1.resolveKernelVoice)(req.body?.voice) || tape.voice,
            segments: tape.rawSegments,
            maxNewSegments: maxNew,
        });
        const updated = await (0, education_read_to_me_store_1.updateTapeMediaState)(ctx.pool, actor, tape.tapeId, {
            segments: synth.segments,
            totalDurationSec: synth.totalDurationSec,
        });
        res.json({
            tape: (0, education_read_to_me_store_1.stripInternalTape)(updated || tape),
            synthesizedCount: synth.synthesizedCount,
            pendingCount: synth.pendingCount,
        });
    }
    catch (err) {
        sendErr(res, err, 'Audio synthesis failed');
    }
}
/** Build seekable highlighted MP4 tape incrementally via sharp SVG->PNG + ffmpeg. */
async function handleRenderVideo(ctx, req, res) {
    try {
        const actor = await (0, education_access_1.resolveAuthedStudent)(req, ctx.pool);
        const tape = await (0, education_read_to_me_store_1.getTapeForStudent)(ctx.pool, actor, req.params.tapeId);
        if (!tape) {
            res.status(404).json({ error: 'Tape not found' });
            return;
        }
        const dataDir = (0, education_read_to_me_media_1.resolveLastingRoot)();
        const userSub = actorSub(req, actor);
        let currentSegments = tape.rawSegments;
        let totalDuration = tape.totalDurationSec;
        if (currentSegments.some((s) => !s.audioRelpath)) {
            const synth = await (0, education_read_to_me_media_1.synthesizeTapeChunks)({
                ctx, dataDir, userSub, tapeId: tape.tapeId, voice: tape.voice, segments: currentSegments, maxNewSegments: 6, budgetMs: 16_000,
            });
            currentSegments = synth.segments;
            totalDuration = synth.totalDurationSec;
        }
        const build = await (0, education_read_to_me_media_1.buildTapeMp4Incremental)({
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
        const updated = await (0, education_read_to_me_store_1.updateTapeMediaState)(ctx.pool, actor, tape.tapeId, {
            segments: currentSegments,
            totalDurationSec: totalDuration,
            videoStatus: build.videoStatus,
            videoRelpath: build.videoRelpath,
            videoRenderedSegments: build.renderedCount,
        });
        res.json({ tape: (0, education_read_to_me_store_1.stripInternalTape)(updated || tape), render: build });
    }
    catch (err) {
        sendErr(res, err, 'Video rendering failed');
    }
}
function mountAssetAndTapeRoutes(router, ctx, toolsDir, uploadMw) {
    router.get('/read-to-me', servePackageTool(toolsDir, 'read-to-me.html'));
    router.get('/read-to-me.js', servePackageTool(toolsDir, 'read-to-me.js', 'application/javascript; charset=utf-8'));
    router.get('/read-to-me.css', servePackageTool(toolsDir, 'read-to-me.css', 'text/css; charset=utf-8'));
    router.get('/read-to-me/tapes', async (req, res) => {
        try {
            const actor = await (0, education_access_1.resolveAuthedStudent)(req, ctx.pool, { readOnly: true });
            res.json({ tapes: await (0, education_read_to_me_store_1.listTapesForStudent)(ctx.pool, actor, Number(req.query.limit) || 40) });
        }
        catch (err) {
            sendErr(res, err, 'Failed to list Read to Me tapes');
        }
    });
    router.post('/read-to-me/tapes', uploadMw, (req, res) => handleCreateTape(ctx, req, res));
    router.post('/read-to-me/from-artifact', (req, res) => handleFromArtifact(ctx, req, res));
    router.post('/read-to-me/camera', (req, res) => handleCameraCapture(ctx, req, res));
    router.get('/read-to-me/tapes/:tapeId', async (req, res) => {
        try {
            const actor = await (0, education_access_1.resolveAuthedStudent)(req, ctx.pool, { readOnly: true });
            const tape = await (0, education_read_to_me_store_1.getTapeForStudent)(ctx.pool, actor, req.params.tapeId);
            if (!tape) {
                res.status(404).json({ error: 'Tape not found' });
                return;
            }
            res.json({ tape: (0, education_read_to_me_store_1.stripInternalTape)(tape) });
        }
        catch (err) {
            sendErr(res, err, 'Failed to read tape');
        }
    });
    router.delete('/read-to-me/tapes/:tapeId', (req, res) => handleDeleteTape(ctx, req, res));
}
async function handleDeleteTape(ctx, req, res) {
    try {
        const actor = await (0, education_access_1.resolveAuthedStudent)(req, ctx.pool);
        const userSub = await (0, education_read_to_me_store_1.deleteTapeForStudent)(ctx.pool, actor, req.params.tapeId);
        if (!userSub) {
            res.status(404).json({ error: 'Tape not found' });
            return;
        }
        try {
            const dir = (0, education_read_to_me_media_1.resolveContainedPath)((0, education_read_to_me_media_1.resolveLastingRoot)(), (0, education_read_to_me_media_1.tapeRelativeDir)(userSub, req.params.tapeId));
            if (dir && fs.existsSync(dir))
                fs.rmSync(dir, { recursive: true, force: true });
        }
        catch (cleanupErr) {
            logger.warn({ cleanupErr }, 'Read to Me folder cleanup warning');
        }
        res.json({ success: true });
    }
    catch (err) {
        sendErr(res, err, 'Failed to delete tape');
    }
}
function mountMediaAndBookmarkRoutes(router, ctx) {
    router.post('/read-to-me/tapes/:tapeId/synthesize', (req, res) => handleSynthesize(ctx, req, res));
    router.post('/read-to-me/tapes/:tapeId/video', (req, res) => handleRenderVideo(ctx, req, res));
    router.get('/read-to-me/tapes/:tapeId/audio/:chunkIndex', (req, res) => handleStreamChunk(ctx, req, res));
    router.get('/read-to-me/tapes/:tapeId/pages/:pageNum', (req, res) => handleStreamPage(ctx, req, res));
    router.get('/read-to-me/tapes/:tapeId/video', (req, res) => handleStreamVideo(ctx, req, res));
    router.get('/read-to-me/tapes/:tapeId/bookmarks', async (req, res) => {
        try {
            const actor = await (0, education_access_1.resolveAuthedStudent)(req, ctx.pool, { readOnly: true });
            const tape = await (0, education_read_to_me_store_1.getTapeForStudent)(ctx.pool, actor, req.params.tapeId);
            if (!tape) {
                res.status(404).json({ error: 'Tape not found' });
                return;
            }
            res.json({ bookmarks: tape.bookmarks });
        }
        catch (err) {
            sendErr(res, err, 'Failed to read bookmarks');
        }
    });
    router.post('/read-to-me/tapes/:tapeId/bookmarks', (req, res) => handleCreateBookmark(ctx, req, res));
    router.delete('/read-to-me/tapes/:tapeId/bookmarks/:bookmarkId', (req, res) => handleDeleteBookmark(ctx, req, res));
}
async function handleStreamChunk(ctx, req, res) {
    try {
        const actor = await (0, education_access_1.resolveAuthedStudent)(req, ctx.pool, { readOnly: true });
        const tape = await (0, education_read_to_me_store_1.getTapeForStudent)(ctx.pool, actor, req.params.tapeId);
        const idx = Math.trunc(Number(req.params.chunkIndex));
        const seg = tape?.rawSegments.find((s) => s.index === idx);
        if (!tape || !seg?.audioRelpath) {
            res.status(404).json({ error: 'Audio chunk not found' });
            return;
        }
        streamContainedFile(res, req, (0, education_read_to_me_media_1.resolveLastingRoot)(), seg.audioRelpath, 'audio/wav', `segment-${idx}.wav`, true);
    }
    catch (err) {
        sendErr(res, err, 'Audio stream failed');
    }
}
async function handleStreamPage(ctx, req, res) {
    try {
        const actor = await (0, education_access_1.resolveAuthedStudent)(req, ctx.pool, { readOnly: true });
        const tape = await (0, education_read_to_me_store_1.getTapeForStudent)(ctx.pool, actor, req.params.tapeId);
        const pageNum = Math.trunc(Number(req.params.pageNum));
        const meta = tape?.pagesMeta.find((p) => p.page === pageNum);
        if (!tape || !meta?.previewRelpath) {
            res.status(404).json({ error: 'Page preview not found' });
            return;
        }
        streamContainedFile(res, req, (0, education_read_to_me_media_1.resolveLastingRoot)(), meta.previewRelpath, 'image/png', `page-${pageNum}.png`, true);
    }
    catch (err) {
        sendErr(res, err, 'Page preview stream failed');
    }
}
async function handleStreamVideo(ctx, req, res) {
    try {
        const actor = await (0, education_access_1.resolveAuthedStudent)(req, ctx.pool, { readOnly: true });
        const tape = await (0, education_read_to_me_store_1.getTapeForStudent)(ctx.pool, actor, req.params.tapeId);
        if (!tape || !tape.videoRelpath) {
            res.status(404).json({ error: 'Video tape not rendered yet' });
            return;
        }
        const safeName = `${tape.title.replace(/[^A-Za-z0-9._-]+/g, '-').slice(0, 60) || 'read-to-me'}.mp4`;
        streamContainedFile(res, req, (0, education_read_to_me_media_1.resolveLastingRoot)(), tape.videoRelpath, 'video/mp4', safeName, req.query.download !== '1');
    }
    catch (err) {
        sendErr(res, err, 'Video stream failed');
    }
}
async function handleCreateBookmark(ctx, req, res) {
    try {
        const actor = await (0, education_access_1.resolveAuthedStudent)(req, ctx.pool);
        const bm = await (0, education_read_to_me_store_1.createBookmark)(ctx.pool, actor, actorSub(req, actor), req.params.tapeId, {
            pageNumber: Number(req.body?.pageNumber) || 1,
            sectionLabel: String(req.body?.sectionLabel || ''),
            segmentIndex: Number(req.body?.segmentIndex) || 0,
            timestampSec: Number(req.body?.timestampSec) || 0,
            phrase: String(req.body?.phrase || ''),
            note: String(req.body?.note || ''),
        });
        if (!bm) {
            res.status(404).json({ error: 'Tape not found' });
            return;
        }
        res.status(201).json({ bookmark: bm });
    }
    catch (err) {
        sendErr(res, err, 'Failed to save bookmark');
    }
}
async function handleDeleteBookmark(ctx, req, res) {
    try {
        const actor = await (0, education_access_1.resolveAuthedStudent)(req, ctx.pool);
        const removed = await (0, education_read_to_me_store_1.deleteBookmark)(ctx.pool, actor, req.params.tapeId, req.params.bookmarkId);
        if (!removed) {
            res.status(404).json({ error: 'Bookmark not found' });
            return;
        }
        res.json({ success: true });
    }
    catch (err) {
        sendErr(res, err, 'Failed to delete bookmark');
    }
}
function mountWatchRoutes(router, ctx) {
    router.get('/read-to-me/watches', async (req, res) => {
        try {
            const actor = await (0, education_access_1.resolveAuthedStudent)(req, ctx.pool, { readOnly: true });
            res.json(await (0, education_read_to_me_store_1.listWatchesForStudent)(ctx.pool, actor));
        }
        catch (err) {
            sendErr(res, err, 'Failed to load Read to Me email watches');
        }
    });
    router.post('/read-to-me/watches', async (req, res) => {
        try {
            const actor = await (0, education_access_1.resolveAuthedStudent)(req, ctx.pool);
            const label = String(req.body?.label || '').trim();
            const senderFilter = String(req.body?.senderFilter || '').trim();
            const subjectFilter = String(req.body?.subjectFilter || '').trim();
            if (!label && !senderFilter && !subjectFilter) {
                res.status(400).json({ error: 'Provide a watch label, sender, or subject filter' });
                return;
            }
            const watch = await (0, education_read_to_me_store_1.upsertWatchForStudent)(ctx.pool, actor, actorSub(req, actor), {
                watchId: req.body?.watchId ? (0, education_read_to_me_store_1.normalizeWatchId)(req.body.watchId) : undefined,
                label: label || `Assignments from ${senderFilter || subjectFilter}`,
                senderFilter,
                subjectFilter,
                filenameFilter: typeof req.body?.filenameFilter === 'string' ? req.body.filenameFilter : '.pdf',
                mode: req.body?.mode === 'explain' ? 'explain' : 'read',
                voice: (0, education_read_to_me_media_1.resolveKernelVoice)(req.body?.voice) || 'default',
                autoRender: req.body?.autoRender !== false,
                enabled: req.body?.enabled !== false,
            });
            res.status(201).json({ watch });
        }
        catch (err) {
            sendErr(res, err, 'Failed to save Read to Me email watch');
        }
    });
    router.delete('/read-to-me/watches/:watchId', async (req, res) => {
        try {
            const actor = await (0, education_access_1.resolveAuthedStudent)(req, ctx.pool);
            if (!(await (0, education_read_to_me_store_1.deleteWatchForStudent)(ctx.pool, actor, req.params.watchId))) {
                res.status(404).json({ error: 'Watch rule not found' });
                return;
            }
            res.json({ success: true });
        }
        catch (err) {
            sendErr(res, err, 'Failed to delete Read to Me watch');
        }
    });
    router.post('/read-to-me/watches/record-hit', (req, res) => handleRecordWatchHit(ctx, req, res));
}
async function handleRecordWatchHit(ctx, req, res) {
    try {
        const actor = await (0, education_access_1.resolveAuthedStudent)(req, ctx.pool);
        const watchId = String(req.body?.watchId || '').trim();
        const messageId = String(req.body?.messageId || '').trim();
        const attachmentId = String(req.body?.attachmentId || '').trim();
        if (!watchId || !messageId || !attachmentId) {
            res.status(400).json({ error: 'watchId, messageId, and attachmentId are required' });
            return;
        }
        const out = await (0, education_read_to_me_store_1.claimWatchHit)(ctx.pool, actor, actorSub(req, actor), {
            watchId, messageId, attachmentId,
            sender: String(req.body?.sender || ''),
            subject: String(req.body?.subject || ''),
            filename: String(req.body?.filename || ''),
            tapeId: req.body?.tapeId ? String(req.body.tapeId) : null,
        });
        res.json(out);
    }
    catch (err) {
        sendErr(res, err, 'Failed to check/record watch hit');
    }
}
/** Mount Read to Me static assets and JSON/media endpoints onto `/api/education`. */
function createEducationReadToMeRoutes(ctx) {
    const router = (0, express_1.Router)();
    const toolsDir = path.join(ctx.appPackageDir || process.cwd(), 'tools');
    let uploadMw = (_req, _res, next) => next && next();
    try {
        const multer = require('multer');
        uploadMw = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_PDF_BYTES, files: 1 } }).single('file');
    }
    catch { /* JSON base64 upload stays available in runtimes without multer */ }
    mountAssetAndTapeRoutes(router, ctx, toolsDir, uploadMw);
    mountMediaAndBookmarkRoutes(router, ctx);
    mountWatchRoutes(router, ctx);
    return router;
}
