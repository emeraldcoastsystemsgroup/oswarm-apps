
export const SRT_FPS = 30;
export const SRT_MAX_BYTES = 65536;
export const SRT_MAX_CUES = 50;
export const SRT_MAX_TEXT = 240;

const TIMESTAMP_RE = /^(\d{1,2}):([0-5]\d):([0-5]\d)[,.](\d{3})$/;
const RANGE_RE = /^\s*(\d{1,2}:[0-5]\d:[0-5]\d[,.]\d{3})\s*-->\s*(\d{1,2}:[0-5]\d:[0-5]\d[,.]\d{3})(?:\s+.*)?$/;
const UNSAFE_CHARS = /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g;
const INLINE_TAGS = /<\/?(?:b|i|u|s|font|c|v|ruby|rt)(?:\s[^>]*)?>|\{\\[^}]*\}/gi;

/** Convert an SRT timestamp (HH:MM:SS,mmm or HH:MM:SS.mmm) into integer frames at fps. */
export function parseTimestampToFrames(token, fps = SRT_FPS) {
  const match = TIMESTAMP_RE.exec(String(token ?? '').trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);
  const millis = Number(match[4]);
  const totalMs = (((hours * 60 + minutes) * 60) + seconds) * 1000 + millis;
  return Math.round((totalMs * fps) / 1000);
}

/** Format an integer frame position at fps into canonical SubRip HH:MM:SS,mmm. */
export function formatFramesToTimestamp(frame, fps = SRT_FPS) {
  const safeFrame = Math.max(0, Math.round(Number(frame) || 0));
  const totalMs = Math.round((safeFrame * 1000) / fps);
  const ms = totalMs % 1000;
  const totalSec = Math.floor(totalMs / 1000);
  const sec = totalSec % 60;
  const totalMin = Math.floor(totalSec / 60);
  const min = totalMin % 60;
  const hours = Math.floor(totalMin / 60);
  const pad2 = n => String(n).padStart(2, '0');
  return `${pad2(hours)}:${pad2(min)}:${pad2(sec)},${String(ms).padStart(3, '0')}`;
}

/** Normalize one SRT cue's text lines into a single printable caption string. */
export function cleanCueText(rawLines) {
  const joined = rawLines.join(' ').replace(INLINE_TAGS, '').replace(UNSAFE_CHARS, ' ').replace(/\s+/g, ' ').trim();
  if (!joined) return '';
  return joined.slice(0, SRT_MAX_TEXT).trim();
}

/** Parse one blank-line-separated SubRip block into a raw frame range and clean text. */
function parseBlock(block, blockIndex, fps) {
  const lines = block.split('\n').map(line => line.trim()).filter(Boolean);
  if (!lines.length) return null;
  let timingIdx = 0;
  if (/^\d+$/.test(lines[0]) && lines.length >= 2 && RANGE_RE.test(lines[1])) timingIdx = 1;
  const match = RANGE_RE.exec(lines[timingIdx]);
  if (!match) throw new TypeError(`Cue ${blockIndex + 1} has an invalid SRT timestamp line`);
  const start = parseTimestampToFrames(match[1], fps);
  const end = parseTimestampToFrames(match[2], fps);
  if (start === null || end === null || end <= start) {
    throw new TypeError(`Cue ${blockIndex + 1} end time must be after start time`);
  }
  const text = cleanCueText(lines.slice(timingIdx + 1));
  if (!text) throw new TypeError(`Cue ${blockIndex + 1} has no caption text`);
  return { start, end, text };
}

/**
 * Parse SubRip (.srt) text into validated timeline caption cues bounded to [0, totalFrames].
 * Returns { cues, skippedAfterEnd, clampedCount }.
 */
export function parseSrtToCaptions(srtText, options = {}) {
  if (typeof srtText !== 'string') throw new TypeError('SRT content must be text');
  const utf8Bytes = new TextEncoder().encode(srtText).length;
  if (utf8Bytes > SRT_MAX_BYTES) throw new TypeError(`SRT file exceeds the ${SRT_MAX_BYTES}-byte limit`);
  const fps = Number.isInteger(options.fps) && options.fps > 0 ? options.fps : SRT_FPS;
  const totalFrames = Number.isInteger(options.totalFrames) ? options.totalFrames : 1800;
  if (totalFrames <= 0) throw new TypeError('Add a clip to the timeline before importing SRT captions.');
  const position = ['top', 'center', 'bottom'].includes(options.position) ? options.position : 'bottom';
  const size = ['small', 'medium', 'large'].includes(options.size) ? options.size : 'small';
  const idPrefix = typeof options.idPrefix === 'string' && /^[a-z][a-z0-9-]{0,16}$/.test(options.idPrefix) ? options.idPrefix : 'srt';

  const normalized = srtText.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!normalized) throw new TypeError('SRT content is empty');
  const blocks = normalized.split(/\n{2,}/);
  const cues = [];
  let skippedAfterEnd = 0;
  let clampedCount = 0;
  for (let i = 0; i < blocks.length; i += 1) {
    const parsed = parseBlock(blocks[i], i, fps);
    if (!parsed) continue;
    if (parsed.start >= totalFrames) { skippedAfterEnd += 1; continue; }
    const end = Math.min(parsed.end, totalFrames);
    if (end <= parsed.start) { skippedAfterEnd += 1; continue; }
    if (end < parsed.end) clampedCount += 1;
    cues.push({ id: `${idPrefix}-${cues.length + 1}`, text: parsed.text, start: parsed.start, end, position, size });
  }
  if (!cues.length) {
    throw new TypeError(skippedAfterEnd > 0
      ? 'All SRT cues start past the end of the current timeline.'
      : 'No valid SRT caption cues found');
  }
  if (cues.length > SRT_MAX_CUES) throw new TypeError(`SRT import supports at most ${SRT_MAX_CUES} caption cues`);
  cues.sort((a, b) => (a.start - b.start) || (a.end - b.end));
  return { cues, skippedAfterEnd, clampedCount };
}

/** Merge newly imported cues with existing cues according to mode ('replace' | 'append'). */
export function mergeImportedCaptions(existingCues, importedCues, mode = 'replace') {
  if (mode !== 'append') return importedCues;
  const used = new Set((existingCues ?? []).map(c => c.id));
  let seq = used.size + 1;
  const renamed = importedCues.map(cue => {
    let id = cue.id;
    while (used.has(id)) { id = `srt-${seq}`; seq += 1; }
    used.add(id);
    return { ...cue, id };
  });
  const combined = [...(existingCues ?? []), ...renamed].sort((a, b) => (a.start - b.start) || (a.end - b.end));
  if (combined.length > SRT_MAX_CUES) {
    throw new TypeError(`Appending exceeds the ${SRT_MAX_CUES}-cue captions limit (${combined.length} total)`);
  }
  return combined;
}

/** Format timeline caption cues into canonical SubRip (.srt) UTF-8 text. */
export function formatCaptionsAsSrt(captions, fps = SRT_FPS) {
  const list = Array.isArray(captions) ? [...captions] : [];
  if (!list.length) return '';
  list.sort((a, b) => (a.start - b.start) || (a.end - b.end));
  return `${list.map((cue, idx) => `${idx + 1}\n${formatFramesToTimestamp(cue.start, fps)} --> ${formatFramesToTimestamp(cue.end, fps)}\n${String(cue.text ?? '').trim()}`).join('\n\n')}\n`;
}

/** Build a safe ASCII download filename for a project's SRT captions. */
export function srtFilename(projectName) {
  const slug = String(projectName ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return `${slug || 'video'}-captions.srt`;
}
