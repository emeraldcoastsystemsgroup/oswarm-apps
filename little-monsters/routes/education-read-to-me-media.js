"use strict";
/**
 * Chunked neural audio synthesis, timing measurement, and MP4 highlighted tape rendering.
 *
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                     | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1   | maintainer@emeraldcoastsystemsgroup.com    | Synthesize per-segment WAV audio via kernel voice.speak (<3000 chars), measure exact RIFF WAV durations, render sharp SVG-to-PNG highlighted slides, and assemble range-streamable MP4 tapes inside budget.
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
exports.resolveKernelVoice = resolveKernelVoice;
exports.wavSeconds = wavSeconds;
exports.probeAudioSeconds = probeAudioSeconds;
exports.resolveLastingRoot = resolveLastingRoot;
exports.tapeRelativeDir = tapeRelativeDir;
exports.resolveContainedPath = resolveContainedPath;
exports.recomputeTimings = recomputeTimings;
exports.synthesizeTapeChunks = synthesizeTapeChunks;
exports.renderHighlightedSlidePng = renderHighlightedSlidePng;
exports.buildTapeMp4Incremental = buildTapeMp4Incremental;
const node_child_process_1 = require("node:child_process");
const node_crypto_1 = require("node:crypto");
const fs = __importStar(require("node:fs"));
const path = __importStar(require("node:path"));
const node_util_1 = require("node:util");
const logger_1 = require("@/shared/logger");
const execFileAsync = (0, node_util_1.promisify)(node_child_process_1.execFile);
const logger = (0, logger_1.createChildLogger)({ module: 'education-read-to-me-media' });
const VOICE_RE = /^[a-z][a-z0-9_]{0,31}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_SYNTH_BUDGET_MS = 35_000;
const MAX_VIDEO_BUDGET_MS = 38_000;
const TTS_SPEAK_CAP = 2800;
/** Validate or map a requested TTS voice into kernel-accepted lowercase names (`[a-z][a-z0-9_]{0,31}`). */
function resolveKernelVoice(raw) {
    const val = String(raw || '').trim();
    if (!val || val === 'default')
        return undefined;
    const lower = val.toLowerCase();
    if (lower === 'kore')
        return 'af_heart';
    return VOICE_RE.test(lower) ? lower : undefined;
}
/** Measure exact PCM WAV duration from RIFF `fmt ` + `data` chunks cleanly in Node. */
function wavSeconds(buf) {
    if (!Buffer.isBuffer(buf) || buf.length < 44)
        return 0;
    if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE')
        return 0;
    let byteRate = 0;
    let dataSize = 0;
    let offset = 12;
    while (offset + 8 <= buf.length) {
        const id = buf.toString('ascii', offset, offset + 4);
        const size = buf.readUInt32LE(offset + 4);
        if (id === 'fmt ' && offset + 20 <= buf.length)
            byteRate = buf.readUInt32LE(offset + 16);
        if (id === 'data')
            dataSize = Math.min(size, buf.length - offset - 8);
        offset += 8 + size + (size % 2);
    }
    if (byteRate <= 0 || dataSize <= 0)
        return 0;
    return Math.round((dataSize / byteRate) * 1000) / 1000;
}
/** Fallback ffprobe duration check for non-PCM RIFF payloads. */
async function probeAudioSeconds(filePath) {
    try {
        const buf = fs.readFileSync(filePath);
        const direct = wavSeconds(buf);
        if (direct > 0)
            return direct;
        const out = await execFileAsync('ffprobe', [
            '-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', filePath,
        ], { timeout: 10_000 });
        const parsed = Number.parseFloat(String(out.stdout || '').trim());
        return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed * 1000) / 1000 : 1.0;
    }
    catch {
        return 1.0;
    }
}
/** Resolve the package lasting storage root cleanly when running natively or in test harnesses. */
function resolveLastingRoot(env = process.env) {
    const dir = env.OSHAL_PACKAGE_DATA_DIR;
    if (!dir)
        throw new Error('OSHAL_PACKAGE_DATA_DIR is required for Read to Me media storage');
    return path.resolve(dir);
}
/** Build an owner-isolated directory path relative to OSHAL_PACKAGE_DATA_DIR for one tape. */
function tapeRelativeDir(userSub, tapeId) {
    if (!UUID_RE.test(tapeId))
        throw new Error('Invalid tape id');
    const ownerHash = (0, node_crypto_1.createHash)('sha256').update(String(userSub || 'anon')).digest('hex').slice(0, 16);
    return path.posix.join('read-to-me', ownerHash, tapeId.toLowerCase());
}
/** Resolve and validate a relative media path strictly beneath the package lasting directory. */
function resolveContainedPath(dataDir, relpath) {
    const norm = path.posix.normalize(String(relpath || '').replaceAll('\\', '/'));
    if (!norm || norm.startsWith('/') || norm === '..' || norm.startsWith('../'))
        return null;
    const root = path.resolve(dataDir);
    const full = path.resolve(root, norm);
    if (full !== root && !full.startsWith(root + path.sep))
        return null;
    return full;
}
/** Recompute cumulative startSec/endSec across segments from exact measured durations. */
function recomputeTimings(segments) {
    let cursor = 0;
    const out = segments.map((s) => {
        const dur = Number.isFinite(s.durationSec) && s.durationSec > 0 ? s.durationSec : Math.max(1.2, Math.round((s.text.length / 15) * 10) / 10);
        const next = { ...s, startSec: Math.round(cursor * 1000) / 1000, durationSec: dur, endSec: Math.round((cursor + dur) * 1000) / 1000 };
        cursor += dur;
        return next;
    });
    return { segments: out, totalDurationSec: Math.round(cursor * 1000) / 1000 };
}
/** Synthesize and measure one WAV segment via kernel `voice.speak`. */
async function synthesizeOneChunk(ctx, absPath, text, voice) {
    const payload = voice ? { text, voice } : { text };
    const result = await ctx.intent('voice.speak', payload);
    const wavBuf = Buffer.from(String(result?.audioBase64 || ''), 'base64');
    if (wavBuf.length <= 44)
        throw new Error('TTS returned empty audio payload');
    const tmpWav = `${absPath}.tmp`;
    fs.writeFileSync(tmpWav, wavBuf);
    fs.renameSync(tmpWav, absPath);
    return probeAudioSeconds(absPath);
}
/** Synthesize pending segment WAV files incrementally via kernel `voice.speak` inside request deadline. */
async function synthesizeTapeChunks(opts) {
    if (typeof opts.ctx.intent !== 'function') {
        throw new Error('Speech synthesis is not available on this host');
    }
    const relDir = tapeRelativeDir(opts.userSub, opts.tapeId);
    const absDir = resolveContainedPath(opts.dataDir, relDir);
    if (!absDir)
        throw new Error('Invalid tape media directory');
    fs.mkdirSync(absDir, { recursive: true });
    const voice = resolveKernelVoice(opts.voice);
    const deadline = Date.now() + (opts.budgetMs || MAX_SYNTH_BUDGET_MS);
    const maxNew = Math.max(1, Math.min(opts.maxNewSegments || opts.segments.length, opts.segments.length));
    const updated = opts.segments.map((s) => ({ ...s }));
    let added = 0;
    for (const seg of updated) {
        const rel = path.posix.join(relDir, `seg-${seg.index}.wav`);
        const abs = path.join(absDir, `seg-${seg.index}.wav`);
        if (seg.audioRelpath && fs.existsSync(abs) && fs.statSync(abs).size > 44)
            continue;
        if (added >= maxNew || Date.now() > deadline)
            break;
        const text = String(seg.spokenText || seg.text || '').trim().slice(0, TTS_SPEAK_CAP);
        if (!text)
            continue;
        seg.audioRelpath = rel;
        seg.durationSec = await synthesizeOneChunk(opts.ctx, abs, text, voice);
        added += 1;
    }
    const timed = recomputeTimings(updated);
    const synthesizedCount = timed.segments.filter((s) => Boolean(s.audioRelpath)).length;
    return {
        segments: timed.segments,
        totalDurationSec: timed.totalDurationSec,
        synthesizedCount,
        pendingCount: timed.segments.length - synthesizedCount,
    };
}
/** Escape XML special characters for safe SVG slide rendering via sharp. */
function escXml(s) {
    return String(s || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}
/** Word-wrap text into crisp slide display lines. */
function wrapSlideLines(text, maxCols = 46, maxLines = 7) {
    const words = String(text || '').replace(/\s+/g, ' ').trim().split(' ');
    const lines = [];
    let cur = '';
    for (const w of words) {
        const next = cur ? `${cur} ${w}` : w;
        if (next.length <= maxCols) {
            cur = next;
            continue;
        }
        if (cur)
            lines.push(cur);
        cur = w.slice(0, maxCols);
        if (lines.length >= maxLines) {
            cur = '';
            break;
        }
    }
    if (cur && lines.length < maxLines)
        lines.push(cur);
    return lines;
}
/** Resolve sharp from normal runtime or store-CI toolchain paths. */
function loadSharp() {
    try {
        return require('sharp');
    }
    catch {
        const tc = process.env.STORE_CI_TOOLCHAIN;
        if (tc) {
            try {
                return require(path.join(tc, 'sharp'));
            }
            catch { /* fall through */ }
        }
        return require(path.resolve(__dirname, '..', '..', 'scripts', 'toolchain', 'node_modules', 'sharp'));
    }
}
const sharpModule = (() => { try {
    return loadSharp();
}
catch {
    return null;
} })();
/** Render one 1280x720 highlighted Read to Me frame as PNG using sharp SVG rasterization. */
async function renderHighlightedSlidePng(opts) {
    const sharp = sharpModule || loadSharp();
    const { title, mode, pageCount, segment, prevSegment, nextSegment, totalDurationSec } = opts;
    const activeLines = wrapSlideLines(segment.text, 46, 6);
    const prevLines = wrapSlideLines(prevSegment?.text || '', 58, 2);
    const nextLines = wrapSlideLines(nextSegment?.text || '', 58, 2);
    const pct = totalDurationSec > 0 ? Math.min(100, Math.max(4, Math.round((segment.endSec / totalDurationSec) * 100))) : 10;
    const badge = mode === 'explain' ? 'Guided Tutor Tape' : 'Read to Me';
    const activeTspans = activeLines.map((l, i) => `<tspan x="318" dy="${i === 0 ? 0 : 42}">${escXml(l)}</tspan>`).join('');
    const prevTspans = prevLines.map((l, i) => `<tspan x="300" dy="${i === 0 ? 0 : 28}">${escXml(l)}</tspan>`).join('');
    const nextTspans = nextLines.map((l, i) => `<tspan x="300" dy="${i === 0 ? 0 : 28}">${escXml(l)}</tspan>`).join('');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720">
    <rect width="1280" height="720" fill="#fbf8f5"/>
    <rect width="248" height="720" fill="#2b1e3d"/>
    <text x="28" y="54" fill="#f2c94c" font-family="DejaVu Sans,sans-serif" font-size="18" font-weight="700">${escXml(badge)}</text>
    <text x="28" y="96" fill="#e9dff7" font-family="DejaVu Sans,sans-serif" font-size="22" font-weight="700">Page ${segment.page} of ${pageCount}</text>
    <rect x="24" y="132" width="200" height="58" rx="14" fill="#6c4f97" stroke="#f2c94c" stroke-width="2"/>
    <text x="44" y="168" fill="#ffffff" font-family="DejaVu Sans,sans-serif" font-size="22" font-weight="700">${escXml(segment.sectionLabel || `p.${segment.page}`)}</text>
    <text x="300" y="56" fill="#342845" font-family="DejaVu Sans,sans-serif" font-size="26" font-weight="700">${escXml(title.slice(0, 56))}</text>
    <text x="300" y="90" fill="#796694" font-family="DejaVu Sans,sans-serif" font-size="18">Segment ${segment.index + 1} · ${escXml(segment.sectionLabel)} · ${formatSec(segment.startSec)}</text>
    <text x="300" y="156" fill="#8e7da8" font-family="DejaVu Sans,sans-serif" font-size="21">${prevTspans}</text>
    <rect x="294" y="220" width="930" height="${Math.max(110, activeLines.length * 44 + 48)}" rx="18" fill="#fef3c7" stroke="#f59e0b" stroke-width="3"/>
    <rect x="294" y="220" width="10" height="${Math.max(110, activeLines.length * 44 + 48)}" rx="5" fill="#d97706"/>
    <text x="318" y="268" fill="#1f172b" font-family="DejaVu Sans,sans-serif" font-size="30" font-weight="700">${activeTspans}</text>
    <text x="300" y="575" fill="#796694" font-family="DejaVu Sans,sans-serif" font-size="21">${nextTspans}</text>
    <rect x="300" y="664" width="920" height="14" rx="7" fill="#ebdff5"/>
    <rect x="300" y="664" width="${Math.round((920 * pct) / 100)}" height="14" rx="7" fill="#6c4f97"/>
  </svg>`;
    return sharp(Buffer.from(svg, 'utf8')).png().toBuffer();
}
function formatSec(sec) {
    const s = Math.max(0, Math.floor(sec));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
/** Encode one slide PNG + WAV segment clip into H.264/AAC MP4. */
async function encodeSegmentClip(pngPath, wavPath, mp4Path) {
    const tmpMp4 = `${mp4Path}.tmp.mp4`;
    await execFileAsync('ffmpeg', [
        '-y', '-loop', '1', '-framerate', '10', '-i', pngPath, '-i', wavPath,
        '-threads', '4', '-map', '0:v:0', '-map', '1:a:0',
        '-c:v', 'libx264', '-tune', 'stillimage', '-preset', 'ultrafast',
        '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '96k', '-shortest', '-movflags', '+faststart', tmpMp4,
    ], { timeout: 25_000, maxBuffer: 4 * 1024 * 1024 });
    fs.renameSync(tmpMp4, mp4Path);
}
/** Render PNG slide and encode one MP4 segment clip if missing on disk. */
async function ensureSegmentClip(opts) {
    const clipAbs = path.join(opts.absDir, `seg-${opts.segment.index}.mp4`);
    if (fs.existsSync(clipAbs) && fs.statSync(clipAbs).size > 1024)
        return clipAbs;
    const pngAbs = path.join(opts.absDir, `slide-${opts.segment.index}.png`);
    const pngBuf = await renderHighlightedSlidePng({
        title: opts.title,
        mode: opts.mode,
        pageCount: opts.pageCount,
        segment: opts.segment,
        prevSegment: opts.prevSegment,
        nextSegment: opts.nextSegment,
        totalDurationSec: opts.totalDurationSec,
    });
    fs.writeFileSync(pngAbs, pngBuf);
    await encodeSegmentClip(pngAbs, opts.wavAbs, clipAbs);
    return clipAbs;
}
/** Incrementally render highlighted slide MP4 clips and concatenate into `tape.mp4` inside 60s cap. */
async function buildTapeMp4Incremental(opts) {
    const relDir = tapeRelativeDir(opts.userSub, opts.tapeId);
    const absDir = resolveContainedPath(opts.dataDir, relDir);
    if (!absDir)
        throw new Error('Invalid tape directory');
    fs.mkdirSync(absDir, { recursive: true });
    const deadline = Date.now() + (opts.budgetMs || MAX_VIDEO_BUDGET_MS);
    const videoRel = path.posix.join(relDir, 'tape.mp4');
    const videoAbs = path.join(absDir, 'tape.mp4');
    if (fs.existsSync(videoAbs) && fs.statSync(videoAbs).size > 1024) {
        return { videoStatus: 'ready', videoRelpath: videoRel, renderedCount: opts.segments.length, totalCount: opts.segments.length };
    }
    const clipPaths = [];
    for (let i = 0; i < opts.segments.length; i += 1) {
        const seg = opts.segments[i];
        const wavAbs = resolveContainedPath(opts.dataDir, seg.audioRelpath);
        if (!wavAbs || !fs.existsSync(wavAbs)) {
            return { videoStatus: 'pending', videoRelpath: '', renderedCount: clipPaths.length, totalCount: opts.segments.length };
        }
        const clipAbs = path.join(absDir, `seg-${seg.index}.mp4`);
        if (!fs.existsSync(clipAbs) && Date.now() > deadline && clipPaths.length > 0) {
            return { videoStatus: 'rendering', videoRelpath: '', renderedCount: clipPaths.length, totalCount: opts.segments.length };
        }
        clipPaths.push(await ensureSegmentClip({
            absDir, wavAbs, title: opts.title, mode: opts.mode, pageCount: opts.pageCount,
            segment: seg, prevSegment: opts.segments[i - 1], nextSegment: opts.segments[i + 1],
            totalDurationSec: opts.totalDurationSec,
        }));
    }
    const listPath = path.join(absDir, 'concat.txt');
    fs.writeFileSync(listPath, clipPaths.map((p) => `file '${path.basename(p)}'`).join('\n'), 'utf8');
    const tmpOut = path.join(absDir, 'tape.tmp.mp4');
    await execFileAsync('ffmpeg', ['-y', '-f', 'concat', '-safe', '0', '-i', listPath, '-c', 'copy', '-movflags', '+faststart', tmpOut], {
        timeout: 25_000,
        maxBuffer: 4 * 1024 * 1024,
    });
    fs.renameSync(tmpOut, videoAbs);
    logger.info({ tapeId: opts.tapeId, segments: clipPaths.length }, 'Rendered highlighted Read to Me MP4 tape');
    return { videoStatus: 'ready', videoRelpath: videoRel, renderedCount: clipPaths.length, totalCount: clipPaths.length };
}
