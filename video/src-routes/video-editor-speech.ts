/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Caption uploaded speech with measured words and times from the installed recognizer.
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Routes for RP-VID-02 (auto-captions), RP-VID-07 (TTS voice narration clips), and RP-VID-10 (CC0-1.0 procedural music & sound-effects library).
 */
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Router } from 'express';
import { EditorError, type EditorMedia, type EditorOwner, type TimelineDocument } from './video-editor-types';
import { admit, bodyParser, confirm, handler, type RouteEnvironment } from './video-editor-http';
import { exactFields, isRecord } from './video-editor-validation';
import { discardUpload, incomingDirectory, mediaPath, openMedia, probeWithFfprobe, publishMedia } from './video-editor-media';
import { nativeEditor, nativeVideoCall } from './video-editor-native';
import {
  SOUND_LIBRARY, VOICES, extractMono16kPcm, synthesizeLibraryWav, synthesizeVoiceWav,
} from './video-editor-audio-synth';

const ownerTranscripts = new Map<string, string>();
const transcriptKey = (owner: EditorOwner, mediaId: string) => `${owner.issuer}|${owner.sub}|${mediaId}`;

async function publishAudioBuffer(env: RouteEnvironment, owner: EditorOwner, wav: Buffer, transcript?: string): Promise<EditorMedia> {
  if (nativeEditor(env) && typeof env.ctx.intent === 'function') {
    const begun = await env.ctx.intent('video.editor', { op: 'upload_begin', kind: 'audio', bytes: wav.length }) as Record<string, unknown>;
    const id = String(begun.id), chunkBytes = Number(begun.chunkBytes) || 131072;
    for (let offset = 0; offset < wav.length; offset += chunkBytes) {
      const part = wav.subarray(offset, offset + chunkBytes);
      await env.ctx.intent('video.editor', {
        op: 'upload_chunk', id, offset, data: part.toString('base64'), sha256: createHash('sha256').update(part).digest('hex'),
      });
    }
    const done = await env.ctx.intent('video.editor', { op: 'upload_finish', id }) as { media: EditorMedia };
    await env.store.addMedia(owner, done.media, confirm(env, 'upload', owner));
    if (transcript) ownerTranscripts.set(transcriptKey(owner, done.media.id), transcript);
    return done.media;
  }
  const dir = incomingDirectory(env.dataRoot);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const tmpFile = join(dir, `${randomUUID()}.wav`);
  await writeFile(tmpFile, wav, { mode: 0o600 });
  const prober = (env.prober as { fixtureName?: string }).fixtureName ? probeWithFfprobe : env.prober;
  try {
    const media = await publishMedia(env.dataRoot, env.store, owner, tmpFile, 'audio', prober, confirm(env, 'upload', owner));
    if (transcript) {
      ownerTranscripts.set(transcriptKey(owner, media.id), transcript);
      await writeFile(`${mediaPath(env.dataRoot, owner, media)}.caption.json`, JSON.stringify({ text: transcript, language: 'en' }), { mode: 0o600 }).catch(() => undefined);
    }
    return media;
  } finally { await discardUpload(tmpFile); }
}

async function readTranscriptSidecar(env: RouteEnvironment, owner: EditorOwner, media: EditorMedia): Promise<string | null> {
  const mem = ownerTranscripts.get(transcriptKey(owner, media.id));
  if (mem) return mem;
  if (nativeEditor(env)) return null;
  try {
    const raw = JSON.parse(await readFile(`${mediaPath(env.dataRoot, owner, media)}.caption.json`, 'utf8'));
    return typeof raw?.text === 'string' && raw.text.trim() ? raw.text.trim() : null;
  } catch { return null; }
}

interface AudioSpan { asset: string; tlStart: number; inFrame: number; outFrame: number; speed: number }

function collectAudioSpans(doc: TimelineDocument): { spans: AudioSpan[]; totalFrames: number } {
  const spans: AudioSpan[] = [];
  if (doc.version === 2 && Array.isArray(doc.tracks)) {
    let total = 0;
    for (const track of doc.tracks) {
      for (const clip of track.clips) {
        const speed = clip.speed ?? 100, dur = Math.max(1, Math.round(((clip.out - clip.in) * 100) / speed));
        total = Math.max(total, clip.start + dur);
        const src = doc.sources[clip.source];
        if (!track.muted && clip.volume > 0 && src && (track.kind === 'audio' || (src.audio === true && clip.audioEnabled !== false))) {
          spans.push({ asset: src.asset, tlStart: clip.start, inFrame: clip.in, outFrame: clip.out, speed });
        }
      }
    }
    return { spans, totalFrames: total };
  }
  let cursor = 0;
  for (const seg of doc.segments) {
    const speed = seg.speed ?? 100, dur = Math.max(1, Math.round(((seg.out - seg.in) * 100) / speed));
    const src = doc.sources[seg.source];
    if (src?.audio === true && seg.volume > 0) spans.push({ asset: src.asset, tlStart: cursor, inFrame: seg.in, outFrame: seg.out, speed });
    cursor += dur;
  }
  if (doc.audioBed && doc.audioBed.volume > 0 && doc.sources[doc.audioBed.source]) {
    const bed = doc.sources[doc.audioBed.source];
    spans.push({ asset: bed.asset, tlStart: 0, inFrame: 0, outFrame: Math.min(bed.frames, cursor), speed: 100 });
  }
  return { spans, totalFrames: cursor };
}

const MAX_SPEECH_FRAMES = 3300;
interface SpeechSegment { startTime: number; endTime: number; text: string }
interface CaptionCue { id: string; text: string; start: number; end: number; position: 'bottom'; size: 'small' }

function speechSegments(value: unknown): SpeechSegment[] {
  if (!isRecord(value) || !Array.isArray(value.segments)) throw new EditorError(503, 'video_edit_caption_service_unavailable');
  return value.segments.filter((row): row is SpeechSegment => isRecord(row) && typeof row.text === 'string'
    && typeof row.startTime === 'number' && Number.isFinite(row.startTime) && row.startTime >= 0
    && typeof row.endTime === 'number' && Number.isFinite(row.endTime) && row.endTime > row.startTime);
}

function waveForSpeech(pcm: Int16Array): Buffer {
  const size = pcm.length * 2, wav = Buffer.alloc(44 + size);
  wav.write('RIFF', 0); wav.writeUInt32LE(36 + size, 4); wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(16000, 24); wav.writeUInt32LE(32000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
  wav.write('data', 36); wav.writeUInt32LE(size, 40);
  for (let i = 0; i < pcm.length; i += 1) wav.writeInt16LE(pcm[i], 44 + 2 * i);
  return wav;
}

async function transcribeSlice(
  env: RouteEnvironment, span: AudioSpan, startFrame: number, endFrame: number, pcm: Int16Array | null,
): Promise<SpeechSegment[]> {
  if (pcm === null) {
    return speechSegments(await nativeVideoCall(env, {
      op: 'transcribe_media', id: span.asset, start_frame: startFrame, end_frame: endFrame,
    }));
  }
  const samples = pcm.subarray(Math.floor(startFrame * 16000 / 30), Math.ceil(endFrame * 16000 / 30));
  if (!samples.some(value => Math.abs(value) > 16)) return [];
  if (!env.ctx.intent) throw new EditorError(503, 'video_edit_caption_service_unavailable');
  let recognized: unknown;
  try {
    recognized = await env.ctx.intent('voice.transcribe', { mimeType: 'audio/wav', audioBase64: waveForSpeech(samples).toString('base64') });
  } catch {
    throw new EditorError(503, 'video_edit_caption_service_unavailable');
  }
  return speechSegments(recognized);
}

function captionCue(span: AudioSpan, speech: SpeechSegment, offset: number, total: number, index: number): CaptionCue | null {
  const text = speech.text.replace(/[\s\u0000-\u001f\u007f-\u009f]+/g, ' ').trim().slice(0, 120);
  const first = Math.min(span.outFrame, offset + Math.round(speech.startTime * 30));
  const last = Math.min(span.outFrame, offset + Math.round(speech.endTime * 30));
  if (!text || last <= first) return null;
  const frame = (sourceFrame: number) => span.tlStart + Math.round(((sourceFrame - span.inFrame) * 100) / span.speed);
  const start = Math.min(total - 1, frame(first)), end = Math.max(start + 1, Math.min(total, frame(last)));
  return { id: `cap${index}`, text, start, end, position: 'bottom', size: 'small' };
}

async function spanCaptions(env: RouteEnvironment, owner: EditorOwner, span: AudioSpan): Promise<Array<{ speech: SpeechSegment; offset: number }>> {
  const media = await env.store.getMedia(owner, span.asset);
  const transcript = await readTranscriptSidecar(env, owner, media);
  if (transcript && span.inFrame === 0 && span.outFrame >= media.frames) {
    return [{ speech: { text: transcript, startTime: 0, endTime: span.outFrame / 30 }, offset: 0 }];
  }
  const pcm = nativeEditor(env) ? null : await extractMono16kPcm((await openMedia(env.dataRoot, env.store, owner, span.asset)).file);
  const result: Array<{ speech: SpeechSegment; offset: number }> = [];
  for (let first = span.inFrame; first < span.outFrame && result.length < 50; first += MAX_SPEECH_FRAMES) {
    const end = Math.min(span.outFrame, first + MAX_SPEECH_FRAMES);
    const pieces = await transcribeSlice(env, span, first, end, pcm);
    result.push(...pieces.slice(0, 50 - result.length).map(speech => ({ speech, offset: first })));
  }
  return result;
}

async function generateAutoCaptions(env: RouteEnvironment, owner: EditorOwner, rawDoc: unknown) {
  let doc: TimelineDocument;
  try { doc = (await env.validator)(rawDoc); } catch { throw new EditorError(400, 'invalid_video_edit_document'); }
  const { spans, totalFrames } = collectAudioSpans(doc), cues: CaptionCue[] = [];
  let unavailable: EditorError | undefined;
  for (const span of spans) {
    if (cues.length >= 50 || totalFrames < 1) break;
    await confirm(env, 'read', owner)();
    try {
      for (const { speech, offset } of await spanCaptions(env, owner, span)) {
        const cue = captionCue(span, speech, offset, totalFrames, cues.length + 1);
        if (cue) cues.push(cue);
        if (cues.length >= 50) break;
      }
    } catch (error) {
      if (!(error instanceof EditorError) || error.status !== 503) throw error;
      unavailable ??= error;
    }
  }
  await confirm(env, 'read', owner)();
  if (!cues.length && unavailable) throw unavailable;
  return { engine: 'local-stt', hasAudio: totalFrames > 0 && spans.length > 0, partial: Boolean(unavailable), cues: cues.sort((a, b) => a.start - b.start) };
}

export function registerSpeechRoutes(router: Router, env: RouteEnvironment): void {
  router.get('/editor/sound-library', admit(env, 'view'), handler(env, 'view', async (_req, res) => {
    res.json({ items: SOUND_LIBRARY, voices: VOICES });
  }));
  router.get('/editor/sound-library/:itemId/preview', admit(env, 'view'), handler(env, 'view', async (req, res) => {
    const wav = synthesizeLibraryWav(String(req.params.itemId));
    if (!wav) throw new EditorError(404, 'video_edit_sound_not_found');
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.type('audio/wav').send(wav);
  }));
  router.post('/editor/sound-library/:itemId/import', admit(env, 'upload'), bodyParser, handler(env, 'upload', async (req, res, owner) => {
    exactFields(req.body ?? {}, []);
    const itemId = String(req.params.itemId), item = SOUND_LIBRARY.find(entry => entry.id === itemId);
    const wav = synthesizeLibraryWav(itemId);
    if (!item || !wav) throw new EditorError(404, 'video_edit_sound_not_found');
    const media = await publishAudioBuffer(env, owner, wav);
    res.status(201).json({ media, item });
  }));
  router.post('/editor/voice', admit(env, 'upload'), bodyParser, handler(env, 'upload', async (req, res, owner) => {
    exactFields(req.body ?? {}, ['text', 'voice']);
    if (!isRecord(req.body) || typeof req.body.text !== 'string') throw new EditorError(400, 'invalid_video_edit_voice_text');
    const text = req.body.text.trim();
    if (!text || text.length > 400 || /[\u0000-\u001f\u007f-\u009f]/.test(text)) throw new EditorError(400, 'invalid_video_edit_voice_text');
    const voice = req.body.voice === undefined ? 'slt' : String(req.body.voice);
    if (!VOICES.some(entry => entry.id === voice)) throw new EditorError(400, 'invalid_video_edit_voice_id');
    const wav = await synthesizeVoiceWav(text, voice);
    const media = await publishAudioBuffer(env, owner, wav, text);
    res.status(201).json({ media, voice, text });
  }));
  router.post('/editor/auto-captions', admit(env, 'read'), bodyParser, handler(env, 'read', async (req, res, owner) => {
    exactFields(req.body ?? {}, ['document']);
    res.json(await generateAutoCaptions(env, owner, req.body?.document));
  }));
}
