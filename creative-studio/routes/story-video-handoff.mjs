import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fail } from './vendor/source-project-store.mjs';
import { buildStoryboardScenes, DEFAULT_PRODUCTION_OPTIONS, normalizeProductionOptions } from './story-library.mjs';
import { palette, renderStoryboard, sceneSpan } from './storyboard-render.mjs';

export const VIDEO_FPS = 30;
export const VIDEO_MAX_CLIP_SECONDS = 30;
const VIDEO_ASPECT_SIZES = Object.freeze({
  '16:9': [1280, 720],
  '9:16': [720, 1280],
  '1:1': [720, 720],
});
const UNSAFE_TEXT = /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g;

/** @description Sanitize plain text for Video Studio title and caption validation rules. */
export function sanitizeVideoText(raw, maxLen) {
  const clean = String(raw ?? '').replace(UNSAFE_TEXT, ' ').replace(/\s+/g, ' ').trim();
  return clean.slice(0, maxLen).trim();
}

/** @description Map Creative Studio aspect ratio to a Video Studio supported ratio. */
export function videoAspectRatio(shape) {
  if (shape === '9:16' || shape === '4:5') return '9:16';
  if (shape === '1:1') return '1:1';
  return '16:9';
}

/** @description Map Creative Studio caption preset to Video Studio editable caption style. */
export function captionStyleFor(captions) {
  if (!captions || captions === 'off') return null;
  if (captions === 'bold-highlight') return { position: 'bottom', size: 'large', color: '#fde047', background: '#111827' };
  if (captions === 'top-banner') return { position: 'top', size: 'medium', color: '#ffffff', background: '#0f172a' };
  return { position: 'bottom', size: 'medium' };
}

/** @description Fit scene durations into Video Studio's 30-second single-clip budget while keeping >= 1s per scene. */
export function fitSceneDurations(scenes, maxSeconds = VIDEO_MAX_CLIP_SECONDS) {
  const list = scenes.slice(0, 12).map((s) => Math.max(1, Math.round(sceneSpan(s) || s.duration || 4)));
  const total = list.reduce((sum, n) => sum + n, 0);
  if (total <= maxSeconds) return list;
  const scaled = list.map((n) => Math.max(1, Math.floor((n * maxSeconds) / total)));
  let current = scaled.reduce((sum, n) => sum + n, 0);
  let idx = 0;
  while (current > maxSeconds && idx < scaled.length * 4) {
    const pos = idx % scaled.length;
    if (scaled[pos] > 1) { scaled[pos] -= 1; current -= 1; }
    idx += 1;
  }
  return scaled;
}

function slugFileName(title, aspectRatio) {
  const stem = String(title || 'story').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'story';
  return `${stem}-${aspectRatio.replace(':', 'x')}.mp4`;
}

/** @description Build scene clip boundaries, editable caption cues, and FFmpeg render plan for Video Studio handoff. */
export function buildVideoPackageSpec(job, model) {
  const title = sanitizeVideoText(model?.title || job.title || 'Story video', 120) || 'Story video';
  const rawScenes = Array.isArray(model?.scenes) && model.scenes.length
    ? model.scenes
    : buildStoryboardScenes(title, job.script || title, Number(job.scene_count ?? job.sceneCount) || 4);
  const opts = normalizeProductionOptions(model?.productionOptions || job.productionOptions || DEFAULT_PRODUCTION_OPTIONS);
  const aspectRatio = videoAspectRatio(model?.aspectRatio || job.shape || '16:9');
  const [width, height] = VIDEO_ASPECT_SIZES[aspectRatio];
  const durations = fitSceneDurations(rawScenes, VIDEO_MAX_CLIP_SECONDS);
  const capStyle = captionStyleFor(opts.captions);
  const sceneClips = [];
  const captionCues = [];
  let frameCursor = 0;
  for (let i = 0; i < durations.length; i += 1) {
    const src = rawScenes[i];
    const seconds = durations[i];
    const frames = seconds * VIDEO_FPS;
    const inFrame = frameCursor;
    const outFrame = frameCursor + frames;
    frameCursor = outFrame;
    const sTitle = sanitizeVideoText(src.title || `Scene ${i + 1}`, 120) || `Scene ${i + 1}`;
    const sText = sanitizeVideoText(src.text || '', 240);
    sceneClips.push({ id: `s${i + 1}`, index: i, title: sTitle, text: sText, seconds, inFrame, outFrame });
    if (capStyle && (sText || sTitle)) {
      captionCues.push({ id: `c${i + 1}`, text: sText || sTitle, start: inFrame, end: outFrame, ...capStyle });
    }
  }
  const renderPlan = {
    aspectRatio, width, height, seconds: durations.reduce((a, b) => a + b, 0),
    scenes: sceneClips.map((c) => ({ title: c.title, text: c.text, seconds: c.seconds })),
    colors: palette(model?.brandKit),
    faces: model?.brandKit ? { heading: model.brandKit.headingFont, body: model.brandKit.bodyFont } : null,
    branded: Boolean(model?.brandKit),
    productionOptions: opts,
  };
  return {
    title, aspectRatio, width, height, fps: VIDEO_FPS, fileName: slugFileName(title, aspectRatio),
    totalSeconds: renderPlan.seconds, totalFrames: frameCursor,
    captionsEnabled: Boolean(capStyle), captionsStyle: opts.captions,
    sceneClips, captionCues, renderPlan,
  };
}

/** @description Build a Video Studio v1 timeline document with separate per-scene segments and editable captions. */
export function buildVideoTimelineDocument({ title, aspectRatio, media, sceneClips, captionCues = [] }) {
  const maxFrames = Math.max(1, Number(media?.frames) || VIDEO_FPS);
  const name = sanitizeVideoText(title || 'Story video', 160) || 'Story video';
  const sourceName = sanitizeVideoText(media?.name || 'story.mp4', 120) || 'story.mp4';
  const segments = [];
  for (const clip of sceneClips || []) {
    const inFrame = Math.min(maxFrames - 1, Math.max(0, Math.round(clip.inFrame)));
    const outFrame = Math.min(maxFrames, Math.max(inFrame + 1, Math.round(clip.outFrame)));
    if (inFrame >= outFrame) continue;
    segments.push({ id: clip.id, source: 'v1', in: inFrame, out: outFrame, volume: 100 });
  }
  if (!segments.length) segments.push({ id: 's1', source: 'v1', in: 0, out: maxFrames, volume: 100 });
  const timelineTotal = segments.reduce((sum, s) => sum + (s.out - s.in), 0);
  const captions = (captionCues || [])
    .map((cue) => {
      const start = Math.min(timelineTotal - 1, Math.max(0, Math.round(cue.start)));
      const end = Math.min(timelineTotal, Math.max(start + 1, Math.round(cue.end)));
      const text = sanitizeVideoText(cue.text, 240);
      if (!text || start >= end) return null;
      return {
        id: cue.id, text, start, end, position: cue.position, size: cue.size,
        ...(cue.color ? { color: cue.color } : {}), ...(cue.background ? { background: cue.background } : {}),
      };
    })
    .filter(Boolean);
  return {
    title: name,
    document: {
      version: 1, name, profile: 'hd720p30', aspectRatio: videoAspectRatio(aspectRatio),
      sources: {
        v1: {
          kind: 'video', asset: media.id, name: sourceName, frames: maxFrames,
          width: Number(media.width) || 1280, height: Number(media.height) || 720, audio: Boolean(media.audio),
        },
      },
      segments, titles: [], audioBed: null,
      ...(captions.length ? { captions } : {}),
    },
  };
}

function handoffDir(ownerKey) {
  const root = process.env.OSHAL_PACKAGE_DATA_DIR || join(tmpdir(), 'creative-studio-dev');
  return join(root, 'story-video-handoffs', ownerKey.slice(0, 40));
}

/** @description Render and store an owner-scoped 30 fps MP4 package for opening a story in Video Studio. */
export async function saveStoryVideoPackage(ownerKey, jobId, row, linkedModel) {
  const spec = buildVideoPackageSpec(row, linkedModel);
  const bytes = await renderStoryboard(spec.renderPlan, { fps: VIDEO_FPS, omitCaptions: spec.captionsEnabled });
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const dir = handoffDir(ownerKey);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const clipPath = join(dir, `${jobId}.mp4`);
  const metaPath = join(dir, `${jobId}.meta.json`);
  await writeFile(clipPath, bytes, { mode: 0o600 });
  await writeFile(metaPath, JSON.stringify({ sha256, bytes: bytes.length, fileName: spec.fileName }), { mode: 0o600 });
  return {
    ok: true,
    jobId,
    title: spec.title,
    aspectRatio: spec.aspectRatio,
    width: spec.width,
    height: spec.height,
    fps: spec.fps,
    durationSeconds: spec.totalSeconds,
    totalFrames: spec.totalFrames,
    bytes: bytes.length,
    sha256,
    fileName: spec.fileName,
    mediaUrl: `/api/creative-studio/stories/jobs/${jobId}/video-package/clip.mp4`,
    captionsEnabled: spec.captionsEnabled,
    captionsStyle: spec.captionsStyle,
    sceneClips: spec.sceneClips,
    captionCues: spec.captionCues,
  };
}

/** @description Stream a previously prepared owner-scoped MP4 clip with integrity verification and attachment headers. */
export async function streamStoryVideoClip(ownerKey, jobId, res) {
  const dir = handoffDir(ownerKey);
  const metaRaw = await readFile(join(dir, `${jobId}.meta.json`), 'utf8').catch(() => fail(404, 'video_package_missing'));
  const meta = JSON.parse(metaRaw);
  const bytes = await readFile(join(dir, `${jobId}.mp4`)).catch(() => fail(410, 'video_package_file_missing'));
  if (bytes.length !== Number(meta.bytes) || createHash('sha256').update(bytes).digest('hex') !== meta.sha256) {
    fail(410, 'video_package_changed');
  }
  const safeName = String(meta.fileName || 'story.mp4').replace(/[^A-Za-z0-9._-]/g, '-');
  res.set({
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
    'Content-Type': 'video/mp4',
    'Content-Length': String(bytes.length),
    'Content-Disposition': `attachment; filename="${safeName}"`,
  });
  res.status(200).end(bytes);
}
